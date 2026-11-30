import { describe, expect, it } from 'vitest';
import type { SandboxExecutor, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import type { VariantScenario } from '../../../contracts/incident';
import { operationalizeInvariant } from './invariants';

const RESULT_MARKER = 'ANTFLOW_SCENARIO_RESULT:';
const NOW = '2026-11-29T10:00:00.000Z';

const spec = {
  combinator: 'all',
  probes: [{ method: 'GET', path: '/wallets/balance', jsonPath: '$.conserved', op: 'eq', value: true }],
};

const legitimateScenario: VariantScenario = {
  id: 'legit-1',
  description: 'A single legitimate transfer',
  requests: [{ method: 'GET', path: '/wallets/balance' }],
};

const violatingScenario: VariantScenario = {
  id: 'violate-1',
  description: 'A double-credit replay',
  requests: [{ method: 'GET', path: '/wallets/balance' }],
};

function sandboxWithSequence(impactAfters: readonly boolean[]): SandboxExecutor {
  let callIndex = 0;
  return {
    async checkHealth() {
      return { status: 'ok' };
    },
    async run(): Promise<SandboxRunResult> {
      const impactAfter = impactAfters[callIndex] ?? false;
      callIndex += 1;
      const payload = { ok: true, impactBefore: false, impactAfter, responses: [] };
      return {
        exitCode: 0,
        stdout: `${RESULT_MARKER}${JSON.stringify(payload)}\n`,
        stderr: '',
        timedOut: false,
        durationMs: 1,
        isolated: true,
      };
    },
  };
}

const baseInput = {
  invariantId: 'inv_1',
  composedByAgent: 'invariant-operationalizer',
  spec,
  legitimateScenario,
  violatingScenario,
  runtime: { startCommand: 'node server.js' },
  worktreePath: '/tmp/does-not-matter',
  nowIso: NOW,
};

describe('operationalizeInvariant — §7.2 freeze-when-discriminating reuse', () => {
  it('freezes the check once it reads false on the legitimate state and true on the violation', async () => {
    const result = await operationalizeInvariant({
      ...baseInput,
      sandbox: sandboxWithSequence([false, true]),
    });

    expect(result.accepted).toBe(true);
    if (result.accepted) {
      expect(result.frozenCheck.composedByAgent).toBe('invariant-operationalizer');
      expect(result.frozenCheck.scriptSha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it('rejects a check that reads true on a legitimate state (does not discriminate)', async () => {
    const result = await operationalizeInvariant({
      ...baseInput,
      sandbox: sandboxWithSequence([true, true]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/legitimate state/);
    }
  });

  it('rejects a check that reads false even on the violating state (does not discriminate)', async () => {
    const result = await operationalizeInvariant({
      ...baseInput,
      sandbox: sandboxWithSequence([false, false]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/violating state/);
    }
  });
});
