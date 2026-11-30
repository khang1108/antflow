import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../core/errors';
import type { SandboxExecutor, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import type { VariantScenario } from '../../../contracts/incident';
import type { CandidateControl } from '../../../contracts/campaign';
import { deriveControlScenarios } from './controlDerivation';
import { runDifferentialOracle } from './differentialOracle';

const RESULT_MARKER = 'ANTFLOW_SCENARIO_RESULT:';
const NOW = '2026-11-29T10:00:00.000Z';

const spec = {
  combinator: 'all',
  probes: [{ method: 'GET', path: '/debug/state', jsonPath: '$.polluted', op: 'eq', value: true }],
};

const exploit: VariantScenario = {
  id: 'exploit-1',
  description: 'BOLA exploit',
  requests: [{ method: 'GET', path: '/wallets/b', headers: { Authorization: 'Bearer attacker-token' } }],
};

const ownerControl: CandidateControl = {
  id: 'owner-control',
  description: 'Owner can read their own wallet',
  derivation: 'owner_principal',
};

const anonControl: CandidateControl = {
  id: 'anon-control',
  description: 'Anonymous caller is rejected',
  derivation: 'anonymous_principal',
};

interface FakeRun {
  impactAfter: boolean;
  status?: number;
}

/** Builds a fake sandbox whose verdict for each successive `run()` call comes from `runs`. */
function sandboxWithSequence(runs: readonly FakeRun[]): SandboxExecutor {
  let callIndex = 0;
  return {
    async checkHealth() {
      return { status: 'ok' };
    },
    async run(): Promise<SandboxRunResult> {
      const { impactAfter, status = 200 } = runs[callIndex] ?? { impactAfter: false };
      callIndex += 1;
      const payload = { ok: true, impactBefore: false, impactAfter, responses: [{ index: 0, status, bodyPreview: '{}' }] };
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
  findingId: 'fnd_1',
  spec,
  exploit,
  runtime: { startCommand: 'node server.js' },
  worktreePath: '/tmp/does-not-matter',
  controlContext: { ownerAuthHeaders: { Authorization: 'Bearer owner-token' } },
  nowIso: NOW,
};

describe('runDifferentialOracle — §7 three-point acceptance rule', () => {
  it('accepts and freezes the oracle when clean=false, exploit=true, every control=false', async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      controls: [ownerControl, anonControl],
      // exploit flips the oracle; the owner legitimately sees its own data (oracle true) with a 2xx;
      // the anonymous caller is rejected (oracle false).
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: true, status: 200 }, { impactAfter: false, status: 401 }]),
    });

    expect(result.accepted).toBe(true);
    if (result.accepted) {
      expect(result.oracle.cleanResult).toBe(false);
      expect(result.oracle.exploitedResult).toBe(true);
      expect(result.controlResults).toHaveLength(2);
      expect(result.controlResults.every((c) => c.passed)).toBe(true);
    }
  });

  it('rejects when the owner control does not get a 2xx (route broken for everyone)', async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      controls: [ownerControl, anonControl],
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: false, status: 500 }]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/owner-control/);
      expect(result.controlResults[0]?.passed).toBe(false);
    }
  });

  it("rejects when the owner gets a 2xx but not its own data (oracle false for the owner)", async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      controls: [ownerControl, anonControl],
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: false, status: 200 }]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/owner-control.*not the data/);
      expect(result.controlResults[0]?.passed).toBe(false);
    }
  });

  it('rejects when the anonymous control still reads true (public by design)', async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      controls: [ownerControl, anonControl],
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: true }, { impactAfter: true, status: 200 }]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/anon-control/);
    }
  });

  it('rejects a status-only response oracle', async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      spec: { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, status: 200 }] },
      controls: [anonControl],
      sandbox: sandboxWithSequence([{ impactAfter: true }]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/not just the status/);
    }
  });

  it('rejects when the oracle does not discriminate clean vs. exploited', async () => {
    const result = await runDifferentialOracle({
      ...baseInput,
      controls: [ownerControl],
      // exploit run itself never flips to true
      sandbox: sandboxWithSequence([{ impactAfter: false }]),
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.reason).toMatch(/did not discriminate/);
    }
  });

  it('rejects a candidate with zero declared controls before touching the sandbox', () => {
    expect(() => deriveControlScenarios([], exploit)).toThrow(ValidationError);
  });

  it('rejects a control that sends exactly what the exploit sends, before running any control', async () => {
    const sandbox = sandboxWithSequence([{ impactAfter: true }, { impactAfter: true }, { impactAfter: false }]);
    // The "attacker" is the owner: the owner control derives to the exploit itself.
    const selfAccess = await runDifferentialOracle({
      ...baseInput,
      controlContext: { ownerAuthHeaders: { Authorization: 'Bearer attacker-token' } },
      controls: [ownerControl, anonControl],
      sandbox,
    });
    expect(selfAccess.accepted).toBe(false);
    if (!selfAccess.accepted) expect(selfAccess.reason).toMatch(/cannot tell the exploit apart/);

    // No credentials to drop: the anonymous control is the exploit.
    const anonymousExploit = await runDifferentialOracle({
      ...baseInput,
      exploit: { ...exploit, requests: [{ method: 'GET', path: '/wallets/b' }] },
      controls: [anonControl],
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: true }]),
    });
    expect(anonymousExploit.accepted).toBe(false);

    // A "race" with no parallel copies: sequential replay changes nothing.
    const fakeRace = await runDifferentialOracle({
      ...baseInput,
      controls: [{ id: 'seq', description: 'Sequential replay', derivation: 'sequential_replay' }],
      sandbox: sandboxWithSequence([{ impactAfter: true }, { impactAfter: true }]),
    });
    expect(fakeRace.accepted).toBe(false);
    if (!fakeRace.accepted) expect(fakeRace.controlResults).toEqual([]);
  });
});
