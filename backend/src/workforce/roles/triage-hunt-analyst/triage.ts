import { createHash } from 'node:crypto';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import type { SecurityCodeGraph } from '../../../engine/code-graph';
import { createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { runWorkerLoop } from '../../harness/agentHarness';
import type { SecurityToolSet } from '../../harness/tools';
import { advisorySeveritySchema, auditHypothesisSchema, type AuditHypothesis } from '../../../contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import { invokeTelemetryHook } from '../../../integrations/llm/costRecorder';
import type { ModelCallSettings } from '../../../integrations/llm/modelRegistry';
import { routeShape, type AnomalyCluster, type WindowEvent } from '../../../workflow/signals/runtime/anomalyHeuristics';
import { parseRequestExcerpt } from '../../../shield/gateway/requestExcerpt';

/**
 * Flow C, LLM half: the Triage & Hunt Analyst labels one anomaly cluster from redacted telemetry.
 * The label is advisory input to a deterministic decision; it never arms, lifts or changes
 * containment, and the files of a resulting hypothesis come from the code graph, not the model.
 */

export const triageLabelSchema = z.enum(['likely_attack', 'suspicious', 'noise']);
export type TriageLabel = z.infer<typeof triageLabelSchema>;

export const triageVerdictSchema = z.object({
  label: triageLabelSchema,
  rationale: z.string().trim().min(1).max(1000),
  title: z.string().trim().min(1).max(240).optional(),
  cweId: z.string().trim().regex(/^CWE-\d{1,5}$/).optional(),
  severity: advisorySeveritySchema.optional(),
  attackVector: z.string().trim().min(1).max(2000).optional(),
});
export type TriageVerdict = z.infer<typeof triageVerdictSchema>;

const SYSTEM_PROMPT = [
  'You are the Triage & Hunt Analyst of a security response team.',
  'You receive ONE anomaly cluster detected on an application gateway inside <anomaly_data> tags:',
  'its kind (error_spike, auth_failures, invariant_violation, concurrency_race_burst, schema_payload_drift, bola_enumeration, trust_sequence_drift),',
  'route, counts, behavioral/graph evidence, and PII-redacted request excerpts with occurredAt timestamps.',
  UNTRUSTED_DATA_INSTRUCTION,
  'For invariant_violation, evidence.violations shows what a business invariant expected and what the live service returned,',
  'and evidence.suspectWrites lists the state-changing routes of the same window: the reads of the violated route are the symptom,',
  'a crafted write among the samples is the likely cause.',
  'For 2xx behavioral kinds: concurrency_race_burst reports raceBurstCount, minInterArrivalMs, behavioralSignals, and unprotectedWriteInGraph (use CWE-362);',
  'schema_payload_drift reports behavioralSignals and driftFields for undeclared privilege fields, prototype/operator injection, scalar->object type confusion, or negative/NaN numeric abuse (use CWE-915, CWE-1321, CWE-843, or CWE-20);',
  'bola_enumeration reports distinctTargets and behavioralSignals for high-cardinality cross-object 2xx sweeps (use CWE-639);',
  'trust_sequence_drift reports bypassReason and behavioralSignals for prerequisite workflow bypasses or spoofed internal trust headers/keys (use CWE-841 or CWE-290).',
  'Label it: likely_attack (requests look crafted to exploit a weakness), suspicious (unusual, not clearly hostile),',
  'or noise (load, outage, client bug). Prefer suspicious over likely_attack when unsure.',
  'For likely_attack give the most specific CWE id, a severity and a one-paragraph attack vector.',
  'Never include values from the excerpts that look like personal data or credentials.',
  'Finish by calling emit_verdict exactly once.',
].join(' ');

const MAX_SAMPLES = 8;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Writes first (they carry payloads and, for invariants, the cause), then the most recent reads. */
function pickSamples(samples: readonly WindowEvent[]): WindowEvent[] {
  const writes = samples.filter((event) => !READ_METHODS.has(event.method.toUpperCase()));
  const reads = samples.filter((event) => READ_METHODS.has(event.method.toUpperCase()));
  const pickedWrites = writes.slice(-Math.min(writes.length, MAX_SAMPLES - Math.min(reads.length, 2)));
  return [...pickedWrites, ...reads.slice(-(MAX_SAMPLES - pickedWrites.length))];
}

export interface RunTriageOptions {
  callSettings?: ModelCallSettings;
  maxSteps?: number;
  timeoutMs?: number;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => Promise<void> | void;
  tools?: Partial<SecurityToolSet>;
  redactor?: SecretRedactor;
}

export async function runTriage(
  model: LanguageModelV3,
  cluster: AnomalyCluster,
  samples: readonly WindowEvent[],
  options: RunTriageOptions = {},
): Promise<TriageVerdict> {
  const redactor = options.redactor ?? createSecretRedactor();
  const emitVerdict = tool({
    description: 'Submit the triage verdict. Call exactly once.',
    inputSchema: triageVerdictSchema,
    execute: async (input) => input,
  });

  const exposedTools: ToolSet = {
    ...(options.tools?.query_traffic ? { query_traffic: options.tools.query_traffic } : {}),
    ...(options.tools?.query_code_graph ? { query_code_graph: options.tools.query_code_graph } : {}),
    emit_verdict: emitVerdict,
  };
  const triageAllowedTools = Object.keys(exposedTools);

  const anomalyData = encodeUntrustedData('anomaly_data', {
    kind: cluster.kind,
    route: cluster.path,
    method: cluster.method,
    eventCount: cluster.eventCount,
    firstSeenAt: cluster.firstSeenAt,
    lastSeenAt: cluster.lastSeenAt,
    evidence: cluster.evidence,
    // Excerpts are already PII-masked and secret-redacted at gateway flush time; principals are hashes.
    samples: pickSamples(samples).map((event) => {
      const excerpt = parseRequestExcerpt(event.requestExcerpt);
      return {
        occurredAt: event.occurredAt,
        method: event.method,
        path: event.path,
        status: event.status,
        query: excerpt?.query ?? '',
        contentType: excerpt?.contentType ?? null,
        ...(excerpt?.headers && Object.keys(excerpt.headers).length > 0
          ? { headers: excerpt.headers }
          : {}),
        body: excerpt?.body.slice(0, 600) ?? '',
      };
    }),
  });

  const { onUsage } = options;
  const loopResult = await runWorkerLoop({
    model,
    callSettings: options.callSettings,
    instructions: SYSTEM_PROMPT,
    prompt: `${anomalyData}\nInspect traffic/graph context if available, then call emit_verdict once.`,
    tools: exposedTools,
    fsm: {
      initialPhase: 'TRIAGE',
      phases: {
        TRIAGE: {
          allowedTools: triageAllowedTools,
          nextPhaseOnSuccess: { emit_verdict: 'FINALIZE' },
        },
        FINALIZE: {
          allowedTools: ['emit_verdict'],
        },
      },
      terminalTools: ['emit_verdict'],
      submitRunwaySteps: 2,
    },
    maxSteps: options.maxSteps ?? 4,
    timeoutMs: options.timeoutMs ?? 60_000,
    redactor,
    keepLastObservations: 5,
    includeAuthorizedSecurityFraming: true,
    onStepUsage: onUsage
      ? async ({ inputTokens, outputTokens }) => {
          await invokeTelemetryHook('triage.onUsage', () =>
            onUsage({ inputTokens, outputTokens }),
          );
        }
      : undefined,
    extractOutput: ({ toolResults }) => {
      const match = [...toolResults].reverse().find((r) => r.toolName === 'emit_verdict' && !r.isError);
      return match?.output;
    },
  });

  const parsed = triageVerdictSchema.safeParse(loopResult.output);
  if (!parsed.success) throw new Error(`Triage analyst returned an invalid verdict: ${parsed.error.message}`);
  return parsed.data;
}

function routePatternShape(routePath: string): string {
  return routeShape(routePath.replace(/\/(?::[A-Za-z_][\w]*|\{[^/}]+\}|<[^/>]+>)/g, '/:id'));
}

/**
 * Handler files of the cluster's route, read from the code graph (exact shape, or a mounted router
 * whose route is a suffix of it). Empty when the graph has no such route.
 */
export function resolveRouteFiles(graph: Pick<SecurityCodeGraph, 'nodes'>, method: string | null, path: string): string[] {
  const files = new Set<string>();
  for (const node of graph.nodes) {
    const routePath = node.metadata?.routePath;
    if (!routePath || !node.kind.startsWith('entry_')) continue;
    const httpMethod = node.metadata?.httpMethod?.toUpperCase();
    if (method && httpMethod && httpMethod !== 'ALL' && httpMethod !== 'USE' && httpMethod !== method.toUpperCase()) continue;
    const shape = routePatternShape(routePath);
    if (shape === path || (shape !== '/' && path.endsWith(shape))) files.add(node.sourceFile);
  }
  return [...files].sort().slice(0, 20);
}

function defaultCweForKind(kind: AnomalyCluster['kind']): string {
  switch (kind) {
    case 'concurrency_race_burst':
      return 'CWE-362';
    case 'bola_enumeration':
      return 'CWE-639';
    case 'trust_sequence_drift':
      return 'CWE-841';
    case 'schema_payload_drift':
      return 'CWE-20';
    default:
      return 'CWE-20';
  }
}

/** The hypothesis a `likely_attack` verdict hands to the exploit step (same entry as Flow B). */
export function verdictToHypothesis(cluster: AnomalyCluster, verdict: TriageVerdict, files: readonly string[]): AuditHypothesis {
  const id = `triage-${createHash('sha256').update(`${cluster.key}\u0000${cluster.lastSeenAt}`).digest('hex').slice(0, 16)}`;
  const route = `${cluster.method ?? 'ANY'} ${cluster.path}`;
  return auditHypothesisSchema.parse({
    id,
    origin: 'triage',
    title: (verdict.title ?? `Suspected attack on ${route} (${cluster.kind})`).slice(0, 240),
    cweId: verdict.cweId ?? defaultCweForKind(cluster.kind),
    severity: verdict.severity ?? 'MEDIUM',
    attackVector: (verdict.attackVector ?? verdict.rationale).slice(0, 2000),
    affectedFiles: files,
    entrypoints: [
      { kind: 'http_route', methodOrAction: route.slice(0, 200), location: files[0] ?? cluster.path },
      ...(cluster.evidence.suspectWrites ?? []).map((write) => ({
        kind: 'http_route' as const,
        methodOrAction: `${write.method} ${write.path}`.slice(0, 200),
        location: write.path.slice(0, 500),
      })),
    ].slice(0, 20),
  });
}
