import { tool } from 'ai';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import type { EntryExposure } from '../../../contracts/system';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import type { BlueContext } from '../../roles/arbiter/engagementLoop';
import { maskForAgent, runEngagementAgent } from './engagementAgent';
import { successfulCalls, type EngagementAgentDeps, type EngagementAgentRuntime } from './engagementRuntime';

/**
 * Design §14.8: `root-cause-analyst` proposes `fixTargetId`, the member whose code must change
 * (often the consumer that trusts a forwarded identity, not the entry). The judge never chooses
 * it, and code accepts only a member of the finding's system. Multi-repo fixes are out of scope.
 */

export interface FixTargetMember {
  targetId: string;
  exposure: EntryExposure;
}

export interface FixTargetProposal {
  fixTargetId: string;
  rationale: string;
  proposedBy: 'single_member' | 'root-cause-analyst' | 'fallback_entry';
}

/** The one rule: a fix target is a member of the finding's (frozen) system. */
export function assertFixTargetMember(fixTargetId: string, members: readonly FixTargetMember[]): string {
  if (!members.some((m) => m.targetId === fixTargetId)) {
    throw new ValidationError(`Fix target '${fixTargetId}' is not a member of the finding's system (${members.map((m) => m.targetId).join(', ')})`);
  }
  return fixTargetId;
}

const SELECTION_TIMEOUT_MS = 120_000;

export async function proposeFixTarget(input: {
  deps: EngagementAgentDeps;
  /** Runtime on the entry member's worktree (where the exploit entered). */
  runtime: EngagementAgentRuntime;
  accountableHumanId: string;
  findingKey: string;
  members: readonly FixTargetMember[];
  entryServiceId: string;
  context: BlueContext;
  timeoutMs?: number;
}): Promise<FixTargetProposal> {
  const { members, entryServiceId } = input;
  assertFixTargetMember(entryServiceId, members);
  if (members.length <= 1) {
    return { fixTargetId: entryServiceId, rationale: 'The system has one member', proposedBy: 'single_member' };
  }
  const ids = members.map((m) => m.targetId) as [string, ...string[]];
  const submissionSchema = z.object({
    fixTargetId: z.enum(ids),
    rationale: z.string().trim().min(1).max(1200),
  });
  const steps = await runEngagementAgent({
    deps: input.deps,
    runtime: input.runtime,
    slug: 'patch-engineer',
    accountableHumanId: input.accountableHumanId,
    agentName: 'root-cause-analyst',
    prompt: [
      UNTRUSTED_DATA_INSTRUCTION,
      `Finding "${input.findingKey}" was confirmed on a system of ${members.length} services. The exploit entered through ` +
        `"${entryServiceId}". Decide which ONE service's code must change so the flaw is fixed at its cause.`,
      encodeUntrustedData('system_members', members),
      encodeUntrustedData('blue_context', maskForAgent(input.runtime, input.context)),
      'You can read the entry service\'s code; query_code_graph `fleet_trust_gaps` / `fleet_attack_paths` shows how the services ' +
        'call each other and which forwarded identity a consumer trusts. Often the fix belongs in the consumer that ' +
        'trusts unverified input, not in the entry. Then call submit_root_cause exactly once with fixTargetId and why.',
    ].join('\n\n'),
    extraTools: {
      submit_root_cause: tool({
        description: 'Name the one system member whose code must change (fixTargetId) and why. Call exactly once.',
        inputSchema: submissionSchema,
        execute: async (submission) => submission,
      }),
    },
    terminalTools: ['submit_root_cause'],
    round: 0,
    findingKey: input.findingKey,
    timeoutMs: input.timeoutMs ?? SELECTION_TIMEOUT_MS,
  }).catch(() => null);
  const call = steps ? successfulCalls(steps, 'submit_root_cause').at(-1) : undefined;
  const parsed = call ? submissionSchema.safeParse(call.input) : null;
  if (parsed?.success) {
    return {
      fixTargetId: assertFixTargetMember(parsed.data.fixTargetId, members),
      rationale: input.runtime.redactor.redact(parsed.data.rationale),
      proposedBy: 'root-cause-analyst',
    };
  }
  return {
    fixTargetId: entryServiceId,
    rationale: 'root-cause-analyst did not name a fix target; defaulting to the entry service',
    proposedBy: 'fallback_entry',
  };
}
