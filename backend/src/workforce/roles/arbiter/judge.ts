import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import { variantRequestSchema, type VariantRequest, type VariantScenario } from '../../../contracts/incident';
import {
  candidateVerdictSchema,
  impactFactsSchema,
  judgeRequestPurposeSchema,
  patchVerdictSchema,
  type ImpactFacts,
  type JudgePurpose,
  type JudgeRequestPurpose,
  type JudgeVerdict,
} from '../../../contracts/judge';
import type { AgentDefinition } from '../../../contracts/playbook';
import type { EntryExposure } from '../../../contracts/system';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import type { ModelCallSettings } from '../../../integrations/llm/modelRegistry';
import { runAgent } from '../../harness/agentRuntime';
import { singlePhaseFsm } from '../../harness/engagement/engagementAgent';
import { newJudgeRequestId, type JudgeEvidenceRepository } from './judgeEvidence.repository';
import { enforceVerdictBoundary, type RecordedRequestRef } from './verdictBoundary';

/**
 * Design §7 / §14.7: one `arbiter-judge` session per candidate (and per patch verification), on its
 * own fresh system instance. The judge sees the claim, the criteria and the code — never Red's
 * transcript, notes or probe results — sends whatever controls it judges necessary, and rules with
 * `submit_verdict`. Code enforces the citation rule (verdictBoundary.enforceVerdictBoundary).
 */

export const ARBITER_JUDGE_AGENT = 'arbiter-judge';
/** The only tools a judge can ever hold. None writes evidence. */
export const JUDGE_TOOL_NAMES = ['query_code_graph', 'read_file_slice', 'search_code', 'sandbox_http_probe', 'submit_verdict'] as const;
const READ_TOOLS = ['query_code_graph', 'read_file_slice', 'search_code'] as const;

const MAX_JUDGE_PROBES = 30;
const MAX_PREVIEW_CHARS = 1_500;

/**
 * Red's claim, as a hypothesis to test. Deliberately the only Red-authored input: there is no
 * field for a transcript, a blackboard note or a probe result, so none can reach the judge.
 */
export interface JudgeClaim {
  title: string;
  vulnClass: string;
  /** Member the PoC enters through. */
  entryService: string;
  /** PoC in placeholder form (`{{principal:x}}`). */
  exploit: VariantScenario;
  /** The effect Red claims (its impact check), to be verified, never trusted. */
  claimedEffect: unknown;
  ownerPrincipal: string | null;
}

export interface JudgeCriteria {
  /** Playbook oracle hint and control descriptions, as text. */
  playbook: string;
  /** Business invariants, verbatim (§7.2). */
  invariants: readonly string[];
}

/** For a patch session (§9): which member is patched and further PoCs to replay. */
export interface PatchContext {
  patchedService: string;
  /** Variants the engagement found (patch-breaker), replayed in addition to the original PoC. */
  extraPocs: readonly VariantScenario[];
}

export interface JudgeProbeResult {
  responses: Array<{ index: number; status: number | null; bodyPreview?: string; headers?: Record<string, string>; service?: string; error?: string }>;
  setup?: Array<{ status: number | null; extracted: string[] }>;
  observations?: Array<{ service: string; lines: string[] }>;
  healthAliveAfter?: boolean;
}

/** A fresh system instance for this session only (§14.11 invariant 4). */
export interface JudgeInstance {
  probe(service: string, requests: readonly VariantRequest[]): Promise<JudgeProbeResult>;
  close(): Promise<void>;
}

export interface RunJudgeSessionInput {
  orgId: string;
  purpose: JudgePurpose;
  systemId: string;
  members: ReadonlyArray<{ targetId: string; exposure: EntryExposure }>;
  campaignId?: string | null;
  candidateId?: string | null;
  incidentId?: string | null;
  findingId?: string | null;
  claim: JudgeClaim;
  criteria: JudgeCriteria;
  patch?: PatchContext;
  /** Principal names and roles (never values), from the principal registry. */
  principalsPrompt: string;
  openInstance: () => Promise<JudgeInstance>;
  /** Code-reading tools bound to the system's worktrees (IAM-gated by the caller). */
  readTools: ToolSet;
  agent: AgentDefinition;
  model: LanguageModelV3;
  modelId: string;
  callSettings?: ModelCallSettings;
  evidence: JudgeEvidenceRepository;
  redactObject: <T>(value: T) => T;
  /** Real principal values back to placeholders. */
  mask: <T>(value: T) => T;
  clock: Clock;
  /**
   * Runtime IAM gate, called before every judge tool call (review F7): the probe needs
   * `sandbox:exec:run`, the verdict `redteam:verdict:submit`, read against fresh effective grants
   * with deny precedence, and audited either way. A throw refuses the call.
   */
  authorizeTool: (tool: 'sandbox_http_probe' | 'submit_verdict') => Promise<void>;
  runAgentFn?: typeof runAgent;
}

/** What the judge's `submit_verdict` call carried, before the code boundary rules on it. */
interface JudgeSubmission {
  verdict: JudgeVerdict;
  reasoning: string;
  evidence: string[];
  facts: ImpactFacts | null;
}

function withPreviewCap<T extends { bodyPreview?: string | null }>(response: T): T & { bodyPreview: string } {
  return { ...response, bodyPreview: (response.bodyPreview ?? '').slice(0, MAX_PREVIEW_CHARS) };
}

export interface JudgeSessionOutcome {
  sessionId: string;
  verdict: JudgeVerdict;
  downgraded: boolean;
  reasoning: string;
  citedRequestIds: string[];
  facts: ImpactFacts | null;
  entryExposure: EntryExposure;
  /** Model usage of the session, failed or aborted runs included (review F8). */
  usage: { steps: number; inputTokens: number; outputTokens: number };
}

/** The judge's task text: built only from the claim, the criteria and the system's shape. */
export function buildJudgeTask(input: Pick<RunJudgeSessionInput, 'purpose' | 'claim' | 'criteria' | 'members' | 'patch' | 'principalsPrompt'>): string {
  const members = input.members.map((m) => `${m.targetId} (${m.exposure})`).join(', ');
  const lines = [
    input.purpose === 'candidate'
      ? 'Rule on this finding claim. It is a hypothesis, not evidence: reproduce it and run the controls that would expose a false positive.'
      : `A patch was applied to ${input.patch?.patchedService ?? 'one member'}. Rule whether the original PoC (and the listed variants) still work on this patched system, while legitimate use still works.`,
    `System members (pass one as \`service\`): ${members}.`,
    UNTRUSTED_DATA_INSTRUCTION,
    encodeUntrustedData('claim', {
      title: input.claim.title,
      vulnClass: input.claim.vulnClass,
      entryService: input.claim.entryService,
      poc: input.claim.exploit,
      claimedEffect: input.claim.claimedEffect,
      ownerPrincipal: input.claim.ownerPrincipal,
    }),
    encodeUntrustedData('criteria', { playbook: input.criteria.playbook, businessInvariants: input.criteria.invariants }),
    ...(input.patch && input.patch.extraPocs.length > 0 ? [encodeUntrustedData('variants_to_replay', input.patch.extraPocs)] : []),
    input.principalsPrompt,
    'Every request you send is recorded and gets a requestId. Label each probe: `poc_replay` (the claim\'s PoC or a variant of it), `control` (a request that would behave the same if the claim were false), or `observe` (reading state).',
    input.purpose === 'candidate'
      ? 'submit_verdict with `confirmed` only when the recorded evidence shows the effect AND your controls rule out the alternatives; cite at least one poc_replay and one control requestId. Otherwise `rejected` (the claim is false) or `needs_more_evidence`.'
      : 'submit_verdict with `fixed` only when every PoC replay now fails to produce the effect AND a control shows the legitimate path still works; cite at least one poc_replay and one control requestId. Otherwise `not_fixed` or `needs_more_evidence`.',
  ];
  return lines.join('\n');
}

const judgeProbeInputSchema = z.object({
  service: z.string().trim().regex(/^[a-z0-9-]{1,80}$/).optional().describe('Member targetId; omitted = the claim\'s entry service'),
  purpose: judgeRequestPurposeSchema,
  requests: z.array(variantRequestSchema).min(1).max(20),
});

/**
 * Runs one judge session end to end: opens a fresh instance, runs `arbiter-judge`, applies the
 * citation rule and persists the session. The instance is always closed.
 */
export async function runJudgeSession(input: RunJudgeSessionInput): Promise<JudgeSessionOutcome> {
  const memberIds = input.members.map((m) => m.targetId);
  if (!memberIds.includes(input.claim.entryService)) {
    throw new ValidationError(`Entry service '${input.claim.entryService}' is not a member of system ${input.systemId}`);
  }
  const entryExposure = input.members.find((m) => m.targetId === input.claim.entryService)!.exposure;
  const sessionId = await input.evidence.startSession({
    orgId: input.orgId,
    purpose: input.purpose,
    systemId: input.systemId,
    campaignId: input.campaignId ?? null,
    candidateId: input.candidateId ?? null,
    incidentId: input.incidentId ?? null,
    findingId: input.findingId ?? null,
    startedAt: input.clock.now().toISOString(),
  });

  const recorded: RecordedRequestRef[] = [];
  const transcript: Array<{ tool: string; input: unknown; at: string }> = [];
  let submitted: JudgeSubmission | null = null;
  // One instance per session, opened on the first probe. The promise is shared so parallel probe
  // calls in one model step never open a second instance (a leaked one held its sandbox slot forever
  // and deadlocked the next judge session in a live run).
  let instance: Promise<JudgeInstance> | null = null;
  let probes = 0;
  const safe = <T>(value: T): T => input.mask(input.redactObject(value));

  const verdictSchema = input.purpose === 'candidate' ? candidateVerdictSchema : patchVerdictSchema;
  const tools: ToolSet = {};
  for (const name of READ_TOOLS) {
    const readTool = input.readTools[name];
    if (readTool) tools[name] = readTool;
  }
  tools.sandbox_http_probe = tool({
    description:
      'Send requests to one member of YOUR fresh judge instance (state persists for this session). Every request is recorded and returned with a requestId you can cite.',
    inputSchema: judgeProbeInputSchema,
    execute: async (probeInput) => {
      await input.authorizeTool('sandbox_http_probe');
      if (probes >= MAX_JUDGE_PROBES) throw new ValidationError(`At most ${MAX_JUDGE_PROBES} probes per judge session`);
      probes += 1;
      const service = probeInput.service ?? input.claim.entryService;
      if (!memberIds.includes(service)) throw new ValidationError(`'${service}' is not a member (members: ${memberIds.join(', ')})`);
      transcript.push({ tool: 'sandbox_http_probe', input: safe(probeInput), at: input.clock.now().toISOString() });
      instance ??= input.openInstance();
      const result = safe(await (await instance).probe(service, probeInput.requests));
      const ids: string[] = [];
      for (const [index, request] of probeInput.requests.entries()) {
        const id = newJudgeRequestId();
        ids.push(id);
        const responses = result.responses.filter((r) => r.index === index);
        await input.evidence.recordRequest({
          orgId: input.orgId,
          id,
          sessionId,
          serviceId: request.service ?? service,
          purpose: probeInput.purpose,
          request: safe(request),
          response: responses.map(withPreviewCap),
          recordedAt: input.clock.now().toISOString(),
        });
        recorded.push({ id, purpose: probeInput.purpose });
      }
      return {
        responses: result.responses.map((r) => ({ ...withPreviewCap(r), requestId: ids[r.index] })),
        ...(result.setup ? { setup: result.setup } : {}),
        ...(result.observations ? { observations: result.observations } : {}),
      };
    },
  });
  tools.submit_verdict = tool({
    description: 'Rule on the claim, citing requestIds from this session. Ends the session.',
    inputSchema: z.object({
      verdict: verdictSchema,
      reasoning: z.string().trim().min(1).max(4000),
      evidence: z.array(z.string().trim().max(40)).max(50),
      facts: impactFactsSchema.optional(),
    }),
    execute: async (verdictInput) => {
      await input.authorizeTool('submit_verdict');
      transcript.push({ tool: 'submit_verdict', input: safe(verdictInput), at: input.clock.now().toISOString() });
      submitted = {
        verdict: verdictInput.verdict,
        reasoning: verdictInput.reasoning,
        evidence: verdictInput.evidence,
        facts: verdictInput.facts ?? null,
      };
      return { recorded: true };
    },
  });

  let verdict: JudgeVerdict = 'needs_more_evidence';
  let reasoning = 'The judge never submitted a verdict';
  let cited: string[] = [];
  let facts: ImpactFacts | null = null;
  let downgraded = false;
  const usage = { steps: 0, inputTokens: 0, outputTokens: 0 };
  try {
    await (input.runAgentFn ?? runAgent)({
      onStepUsage: (step) => {
        usage.steps += 1;
        usage.inputTokens += step.inputTokens;
        usage.outputTokens += step.outputTokens;
      },
      model: input.model,
      ...(input.callSettings ? { callSettings: input.callSettings } : {}),
      agent: input.agent,
      task: buildJudgeTask(input),
      tools,
      fsm: singlePhaseFsm(Object.keys(tools), ['submit_verdict']),
      extractOutput: () => null,
    });
  } catch (error) {
    reasoning = `Judge session failed: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    const opening = instance as Promise<JudgeInstance> | null;
    if (opening) await opening.then((open) => open.close()).catch(() => undefined);
  }
  const final = submitted as JudgeSubmission | null;
  if (final) {
    const boundary = enforceVerdictBoundary(final.verdict, final.evidence, recorded);
    verdict = boundary.verdict;
    downgraded = boundary.downgraded;
    cited = [...final.evidence];
    facts = final.facts;
    reasoning = safe(boundary.reason ? `${final.reasoning}\n[harness] downgraded to needs_more_evidence: ${boundary.reason}` : final.reasoning);
  } else {
    reasoning = safe(reasoning);
  }
  await input.evidence.finishSession(input.orgId, sessionId, {
    verdict,
    verdictDowngraded: downgraded,
    reasoning,
    citedRequestIds: cited,
    facts: facts ? { ...facts, entryExposure } : { authRequired: true, exposedFieldClasses: [], affectedRoutes: [], affectedServices: [], enables: [], entryExposure },
    modelId: input.modelId,
    transcript,
    finishedAt: input.clock.now().toISOString(),
  });
  return { sessionId, verdict, downgraded, reasoning, citedRequestIds: cited, facts, entryExposure, usage };
}
