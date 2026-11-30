import { tool } from 'ai';
import { z } from 'zod';
import type { DatabaseClient } from '../../../db/client';
import type { VariantScenario, VulnClass } from '../../../contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import {
  countAdversaryVariants,
  MAX_ADVERSARY_VARIANTS,
  saveAdversaryVariants,
  type AdversaryVariantKey,
} from '../../roles/arbiter/variants/adversary/adversaryWriter';
import { successfulCalls, type EngagementAgentDeps, type EngagementAgentRuntime } from './engagementRuntime';
import { maskForAgent, runEngagementAgent, unmaskAgentScenario } from './engagementAgent';
import { variantScenarioSchema } from '../../../contracts/incident';

const submitSchema = z.object({
  variants: z.array(z.unknown()).min(1).max(MAX_ADVERSARY_VARIANTS),
});

export interface RunVariantAdversaryInput {
  deps: EngagementAgentDeps;
  runtime: EngagementAgentRuntime;
  accountableHumanId: string;
  db: DatabaseClient;
  key: AdversaryVariantKey;
  originalExploit: VariantScenario;
  vulnClass: VulnClass;
  timeoutMs: number;
}

/**
 * Design §9: `variant-adversary` writes held-out variants for one confirmed finding before Blue
 * patches anything. Idempotent per finding (a re-run keeps the first set). The scenarios go
 * straight into the write-only store; this function returns only how many were kept, so nothing
 * about them can flow back into a Blue or Red prompt from here.
 */
export async function runVariantAdversary(input: RunVariantAdversaryInput): Promise<number> {
  const existing = await countAdversaryVariants(input.db, input.key);
  if (existing > 0) return existing;

  let workerId = '';
  const steps = await runEngagementAgent({
    deps: input.deps,
    runtime: input.runtime,
    slug: 'red-team-verifier',
    agentName: 'variant-adversary',
    accountableHumanId: input.accountableHumanId,
    prompt: [
      UNTRUSTED_DATA_INSTRUCTION,
      `Finding "${input.key.findingKey}" (${input.vulnClass}) was confirmed by the Arbiter with the exploit below. ` +
        `Write 2-${MAX_ADVERSARY_VARIANTS} held-out variants that reach the same flaw differently, then call submit_held_out_variants once.`,
      encodeUntrustedData('confirmed_exploit', maskForAgent(input.runtime, input.originalExploit)),
    ].join('\n\n'),
    extraTools: {
      submit_held_out_variants: tool({
        description: `Submit ${MAX_ADVERSARY_VARIANTS} or fewer held-out variant scenarios ({id, description, requests}); no impactCheck. Call exactly once.`,
        inputSchema: submitSchema,
        // The tool result never echoes the scenarios back into the conversation.
        execute: async (submitted) => ({ received: submitted.variants.length }),
      }),
    },
    terminalTools: ['submit_held_out_variants'],
    round: 0,
    findingKey: input.key.findingKey,
    timeoutMs: input.timeoutMs,
    onWorker: (id) => {
      workerId = id;
    },
  });
  if (!steps) return 0;

  const submitted = successfulCalls(steps, 'submit_held_out_variants').flatMap((call) => {
    const parsed = submitSchema.safeParse(call.input);
    return parsed.success ? parsed.data.variants : [];
  });
  const runnable = submitted.flatMap((raw) => {
    const scenario = variantScenarioSchema.safeParse(raw);
    const unmasked = scenario.success ? unmaskAgentScenario(input.runtime, scenario.data) : null;
    return unmasked ? [unmasked] : [];
  });
  return saveAdversaryVariants(input.db, input.key, {
    scenarios: runnable,
    workerId,
    nowIso: input.deps.clock.now().toISOString(),
  });
}
