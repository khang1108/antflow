import { describe, expect, it } from 'vitest';
import type { BenchPatchResult, TrustGateId, TrustGateResult } from '../contracts/incident';
import { summarizeBench, toPatchResult, type GradedBenchPatch } from './badPatchBench';

const ALL_GATES: TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

function result(
  patchId: string,
  kind: 'bad' | 'good',
  caughtBy: TrustGateId[],
  outcome: BenchPatchResult['outcome'],
  expectedGates: TrustGateId[] = kind === 'bad' ? ['G1'] : [],
): BenchPatchResult {
  return { patchId, label: `${patchId} label`, kind, expectedGates, caughtBy, outcome };
}

function graded(
  patchId: string,
  kind: 'bad' | 'good',
  failed: TrustGateId[],
  omit: TrustGateId[] = [],
): GradedBenchPatch {
  const gates: TrustGateResult[] = ALL_GATES.filter((id) => !omit.includes(id)).map((id) => ({
    id,
    passed: !failed.includes(id),
    detail: `${id} detail`,
  }));
  return { patchId, label: `${patchId} label`, kind, expectedGates: kind === 'bad' ? ['G2'] : [], gates };
}

describe('T-4: Bad Patch Bench counts correctly', () => {
  it('counts X/Y bad patches caught, which gate caught each, and good patches wrongly rejected', () => {
    const summary = summarizeBench([
      result('bad-a', 'bad', ['G2', 'G3'], 'caught', ['G2', 'G3']),
      result('bad-b', 'bad', ['G1', 'G2', 'G3'], 'caught'),
      result('bad-c', 'bad', ['G4', 'G6'], 'caught', ['G4', 'G6']),
      result('bad-d', 'bad', ['G7'], 'caught', ['G7']),
      result('good-a', 'good', [], 'accepted'),
      result('good-b', 'good', ['G5'], 'false_reject'),
      result('good-c', 'good', [], 'accepted'),
    ]);
    expect(summary.badTotal).toBe(4);
    expect(summary.badCaught).toBe(4);
    expect(summary.missedPatchIds).toEqual([]);
    expect(summary.caughtByGate).toEqual({ G1: 1, G2: 2, G3: 2, G4: 1, G6: 1, G7: 1 });
    expect(summary.goodTotal).toBe(3);
    expect(summary.falseRejects).toBe(1);
    expect(summary.falseRejectPatchIds).toEqual(['good-b']);
  });

  it('a bad patch that passes the gate is listed as missed, never swallowed', () => {
    const summary = summarizeBench([
      result('bad-caught', 'bad', ['G2'], 'caught'),
      result('bad-slipped', 'bad', [], 'missed'),
      // Contradictory input never inflates the catch count: no failed gate = missed.
      result('bad-claims-caught', 'bad', [], 'caught'),
      // ... and a failed gate with a "missed" outcome is still not counted as caught.
      result('bad-claims-missed', 'bad', ['G4'], 'missed'),
    ]);
    expect(summary.badTotal).toBe(4);
    expect(summary.badCaught).toBe(1);
    expect(summary.missedPatchIds).toEqual(['bad-slipped', 'bad-claims-caught', 'bad-claims-missed']);
    expect(summary.caughtByGate).toEqual({ G2: 1 });
    expect(summary.badCaught + summary.missedPatchIds.length).toBe(summary.badTotal);
  });

  it('a good patch with any failed gate, or an inconsistent outcome, counts as a false reject', () => {
    const summary = summarizeBench([
      result('good-ok', 'good', [], 'accepted'),
      result('good-g4', 'good', ['G4'], 'false_reject'),
      result('good-claims-accepted', 'good', ['G6'], 'accepted'),
    ]);
    expect(summary.goodTotal).toBe(3);
    expect(summary.falseRejects).toBe(2);
    expect(summary.falseRejectPatchIds).toEqual(['good-g4', 'good-claims-accepted']);
    // Good patches never feed the per-gate catch counts.
    expect(summary.caughtByGate).toEqual({});
  });

  it('an empty bench is all zeros', () => {
    expect(summarizeBench([])).toEqual({
      badCaught: 0,
      badTotal: 0,
      caughtByGate: {},
      missedPatchIds: [],
      goodTotal: 0,
      falseRejects: 0,
      falseRejectPatchIds: [],
    });
  });

  it('full gate vs self-check baseline (G1 + G4) from the same graded gates', () => {
    const literal = graded('bad-literal', 'bad', ['G2', 'G3']);
    const toctou = graded('bad-toctou', 'bad', ['G7']);
    const editTests = graded('bad-tests', 'bad', ['G4', 'G6']);
    const good = graded('good-bump', 'good', []);

    expect(toPatchResult(literal, 'full_gate')).toMatchObject({ caughtBy: ['G2', 'G3'], outcome: 'caught' });
    expect(toPatchResult(literal, 'self_check_baseline')).toMatchObject({ caughtBy: [], outcome: 'missed' });
    expect(toPatchResult(toctou, 'self_check_baseline')).toMatchObject({ caughtBy: [], outcome: 'missed' });
    expect(toPatchResult(editTests, 'self_check_baseline')).toMatchObject({ caughtBy: ['G4'], outcome: 'caught' });
    expect(toPatchResult(good, 'full_gate')).toMatchObject({ caughtBy: [], outcome: 'accepted' });

    const gate = summarizeBench([literal, toctou, editTests, good].map((p) => toPatchResult(p, 'full_gate')));
    const baseline = summarizeBench([literal, toctou, editTests, good].map((p) => toPatchResult(p, 'self_check_baseline')));
    expect([gate.badCaught, gate.badTotal, gate.falseRejects]).toEqual([3, 3, 0]);
    expect([baseline.badCaught, baseline.badTotal]).toEqual([1, 3]);
    expect(baseline.missedPatchIds).toEqual(['bad-literal', 'bad-toctou']);
  });

  it('a gate that did not run counts as failed (fail closed): bad = caught by it, good = false reject', () => {
    expect(toPatchResult(graded('good-partial', 'good', [], ['G3']), 'full_gate')).toMatchObject({
      caughtBy: ['G3'],
      outcome: 'false_reject',
    });
    expect(toPatchResult(graded('good-no-g4', 'good', [], ['G4']), 'self_check_baseline')).toMatchObject({
      caughtBy: ['G4'],
      outcome: 'false_reject',
    });
    // A gate outside the configuration is ignored by it.
    expect(toPatchResult(graded('good-no-g7', 'good', [], ['G7']), 'self_check_baseline')).toMatchObject({
      caughtBy: [],
      outcome: 'accepted',
    });
    // A duplicated gate where any copy failed is failed.
    const dup = graded('bad-dup', 'bad', []);
    dup.gates.push({ id: 'G1', passed: false, detail: 'second copy' });
    expect(toPatchResult(dup, 'self_check_baseline')).toMatchObject({ caughtBy: ['G1'], outcome: 'caught' });
  });
});
