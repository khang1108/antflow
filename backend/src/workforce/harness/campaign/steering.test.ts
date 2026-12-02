import { tool, type ToolSet } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { CampaignControl } from '../../../contracts/campaign';
import { awaitSteering, gateTools, MAX_PAUSE_MS, SteeringStop, steeringDecision } from './steering';

const state = (control: CampaignControl, stoppedAgents: string[] = []) => ({ control, stoppedAgents });

describe('live steering (design §10 row 4): humans can only delay or stop work', () => {
  it('maps control state to continue / wait / stop, campaign stop first', () => {
    expect(steeringDecision(state('run'), 'authz-prober')).toEqual({ kind: 'continue' });
    expect(steeringDecision(state('paused'), 'authz-prober')).toEqual({ kind: 'wait' });
    expect(steeringDecision(state('paused', ['authz-prober']), 'authz-prober')).toMatchObject({ kind: 'stop', scope: 'agent' });
    expect(steeringDecision(state('run', ['authz-prober']), 'red-lead')).toEqual({ kind: 'continue' });
    expect(steeringDecision(state('stop_requested'), 'red-lead')).toMatchObject({ kind: 'stop', scope: 'campaign' });
  });

  it('waits while paused, resumes on run, and ends a pause that outlives the cap', async () => {
    const reads = [state('paused'), state('paused'), state('run')];
    let slept = 0;
    await awaitSteering({ read: async () => reads.shift() ?? state('run'), nowMs: () => 0, sleep: async () => void (slept += 1) }, 'a');
    expect(slept).toBe(2);

    let now = 0;
    await expect(
      awaitSteering({ read: async () => state('paused'), nowMs: () => now, sleep: async () => void (now += MAX_PAUSE_MS) }, 'a'),
    ).rejects.toBeInstanceOf(SteeringStop);
  });

  it('a stopped gate never runs the tool and aborts the agent run', async () => {
    let ran = false;
    const tools: ToolSet = {
      probe: tool({ description: 'p', inputSchema: z.object({}), execute: async () => void (ran = true) }),
    };
    const abort = new AbortController();
    const gated = gateTools(tools, async () => { throw new SteeringStop('agent', 'stopped'); }, abort);
    await expect(gated.probe!.execute!({} as never, { toolCallId: 't', messages: [], context: undefined } as never)).rejects.toBeInstanceOf(SteeringStop);
    expect(ran).toBe(false);
    expect(abort.signal.aborted).toBe(true);
  });
});
