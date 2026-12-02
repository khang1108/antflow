import { tool } from 'ai';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { z } from 'zod';
import { vulnClassSchema, type AdvisoryDigest } from '../../../contracts/incident';
import { encodeUntrustedData } from '../../../engine/guardrails/dataBoundary';
import type { AgentDefinition } from '../../../contracts/playbook';
import { assertToolsAllowlisted } from '../../harness/agentPermissions';
import { requireAgent } from '../../harness/definitions/agents';
import { runWorkerLoop } from '../../harness/agentHarness';
import type { ModelCallSettings } from '../../../integrations/llm/modelRegistry';
import type { OsvAdvisoryCore } from '../../../workflow/signals/intel/osv';
import { invokeTelemetryHook } from '../../../integrations/llm/costRecorder';

export const threatIntelOutputSchema = z.object({
  rationale: z.string().trim().min(1).max(2000),
  vulnerableSymbols: z
    .array(z.string().trim().regex(/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/).max(120))
    .max(20),
  vulnClass: vulnClassSchema,
  summary: z.string().trim().min(1).max(2000),
});
export type ThreatIntelOutput = z.infer<typeof threatIntelOutputSchema>;
export type ThreatIntelFields = Pick<AdvisoryDigest, 'vulnerableSymbols' | 'vulnClass' | 'summary'>;

/** The agent that reads advisories; its markdown body is the system prompt. */
export const THREAT_INTEL_AGENT = 'threat-intel-digest';

export interface RunThreatIntelOptions {
  /** Defaults to the shipped `threat-intel-digest` definition. */
  agent?: AgentDefinition;
  /** The analyst's reasoning effort (see buildModelCallSettings). */
  callSettings?: ModelCallSettings;
  maxSteps?: number;
  timeoutMs?: number;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => Promise<void> | void;
}

/** Conservative fields used when the LLM is unavailable or returns something invalid. */
export function deterministicThreatIntelFallback(core: OsvAdvisoryCore): ThreatIntelFields {
  return { vulnerableSymbols: [], vulnClass: 'other', summary: core.summary.slice(0, 2000) };
}

/**
 * Asks threat-intel-digest to fill the three non-deterministic digest fields. Package, ranges,
 * severity etc. are never taken from the model. The advisory text is JSON-encoded inside a
 * data boundary and the output is validated with Zod before use.
 */
export async function runThreatIntel(
  model: LanguageModelV3,
  core: OsvAdvisoryCore,
  options: RunThreatIntelOptions = {},
): Promise<ThreatIntelFields> {
  const emitDigest = tool({
    description: 'Submit the final structured digest with IRIS rationale before verdict fields. Call exactly once.',
    inputSchema: threatIntelOutputSchema,
    execute: async (input) => input,
  });

  const advisoryData = encodeUntrustedData('advisory_data', {
    id: core.advisoryId,
    package: core.package,
    ecosystem: core.ecosystem,
    summary: core.summary,
    details: core.details,
  });

  const { onUsage } = options;
  const agent = options.agent ?? requireAgent(THREAT_INTEL_AGENT, 'signal');
  assertToolsAllowlisted(agent, ['emit_digest']);
  const loopResult = await runWorkerLoop({
    model,
    callSettings: options.callSettings,
    instructions: agent.systemPrompt,
    prompt: `${advisoryData}\nProvide your rationale first, then call emit_digest once.`,
    tools: { emit_digest: emitDigest },
    fsm: {
      initialPhase: 'ANALYZE',
      phases: {
        ANALYZE: {
          allowedTools: ['emit_digest'],
        },
      },
      terminalTools: ['emit_digest'],
      submitRunwaySteps: 1,
    },
    maxSteps: options.maxSteps ?? agent.frontmatter.max_steps,
    timeoutMs: options.timeoutMs ?? 60_000,
    includeAuthorizedSecurityFraming: true,
    onStepUsage: onUsage
      ? async ({ inputTokens, outputTokens }) => {
          // Telemetry only: a failing hook must never turn valid LLM output into the fallback.
          await invokeTelemetryHook('threatIntel.onUsage', () =>
            onUsage({ inputTokens, outputTokens }),
          );
        }
      : undefined,
    extractOutput: ({ toolResults }) => {
      const match = [...toolResults].reverse().find((r) => r.toolName === 'emit_digest' && !r.isError);
      return match?.output;
    },
  });

  const parsed = threatIntelOutputSchema.safeParse(loopResult.output);
  if (!parsed.success) {
    throw new Error(`Threat intel analyst returned an invalid digest: ${parsed.error.message}`);
  }
  return {
    vulnerableSymbols: parsed.data.vulnerableSymbols,
    vulnClass: parsed.data.vulnClass,
    summary: parsed.data.summary,
  };
}
