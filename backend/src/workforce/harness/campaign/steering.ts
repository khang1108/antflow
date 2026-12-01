import type { ToolSet } from 'ai';
import type { Campaign } from '../../../contracts/campaign';

/**
 * Design §10 row 4: live steering. A human pauses, resumes or stops a campaign, or stops one agent.
 * The runner reads the campaign's control before every tool call of every agent (between steps):
 * paused waits, stopped aborts that agent's run. Steering can only stop or delay work; it never
 * grants a tool, widens scope or changes a guardrail.
 */

export const STEERING_POLL_MS = 2_000;
/** A pause longer than this ends the campaign as if a human had stopped it. */
export const MAX_PAUSE_MS = 30 * 60_000;

export class SteeringStop extends Error {
  constructor(
    readonly scope: 'campaign' | 'agent',
    message: string,
  ) {
    super(message);
    this.name = 'SteeringStop';
  }
}

export type SteeringDecision = { kind: 'continue' } | { kind: 'wait' } | { kind: 'stop'; scope: 'campaign' | 'agent'; reason: string };

/** Pure: what one agent must do given the campaign's current control state. */
export function steeringDecision(campaign: Pick<Campaign, 'control' | 'stoppedAgents'>, agentName: string): SteeringDecision {
  if (campaign.control === 'stop_requested') return { kind: 'stop', scope: 'campaign', reason: 'A human stopped the campaign' };
  if (campaign.stoppedAgents.includes(agentName)) return { kind: 'stop', scope: 'agent', reason: `A human stopped agent ${agentName}` };
  if (campaign.control === 'paused') return { kind: 'wait' };
  return { kind: 'continue' };
}

export interface SteeringGateDeps {
  read: () => Promise<Pick<Campaign, 'control' | 'stoppedAgents'>>;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** Resolves when the agent may take its next step; throws SteeringStop when it must not. */
export async function awaitSteering(deps: SteeringGateDeps, agentName: string): Promise<void> {
  const deadline = deps.nowMs() + MAX_PAUSE_MS;
  for (;;) {
    const decision = steeringDecision(await deps.read(), agentName);
    if (decision.kind === 'continue') return;
    if (decision.kind === 'stop') throw new SteeringStop(decision.scope, decision.reason);
    if (deps.nowMs() >= deadline) throw new SteeringStop('campaign', `Paused longer than ${MAX_PAUSE_MS / 60_000} minutes`);
    await deps.sleep(STEERING_POLL_MS);
  }
}

/** Wraps every tool so it first passes the steering gate; a stop also aborts the agent's run. */
export function gateTools(tools: ToolSet, gate: () => Promise<void>, abort: AbortController): ToolSet {
  const gated: ToolSet = {};
  for (const [name, implementation] of Object.entries(tools)) {
    const original = implementation.execute?.bind(implementation);
    if (!original) {
      gated[name] = implementation;
      continue;
    }
    gated[name] = {
      ...implementation,
      execute: async (input: unknown, options: Parameters<typeof original>[1]) => {
        try {
          await gate();
        } catch (error) {
          if (error instanceof SteeringStop) abort.abort(error);
          throw error;
        }
        return original(input, options);
      },
    };
  }
  return gated;
}
