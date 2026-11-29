import type { TrustGateId, TrustVerdict } from '@contracts/index';
import type { RemediationBranch } from './campaignRemediation';

export const ARTIFACT_GATE_IDS: readonly TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];
export const ARTIFACT_GATE_LABELS: Record<TrustGateId, string> = { G1: 'Original exploit', G2: 'Public & Red variants', G3: 'Held-out variants (summary only)', G4: 'Target tests', G5: 'App health & invariants', G6: 'Diff scope', G7: 'Diff integrity' };
export interface RemediationArtifact {
  id: string; kind: 'diff_summary' | 'regression' | 'trust_report' | 'heldout_summary'; label: string; recordedAt: number;
  diff?: { recordedAt: number; patchRef: string; summary: string; files: readonly { path: string; summary: string }[] };
  regression?: { recordedAt: number; findingId: string; patchRef: string; outcome: 'passed' | 'failed' | 'not_run' | 'unavailable'; summary: string; sourceRef: string };
  trust?: { recordedAt: number; findingId: string; patchRef: string; verdict: TrustVerdict; sourceRef: string; gates: readonly { recordedAt: number; id: TrustGateId; passed: boolean; detail: string }[] };
  heldout?: { recordedAt: number; outcome: 'passed' | 'failed' | 'not_run' | 'unavailable'; publicSummary: string; sourceRef: string };
}

// Only explicitly public fields survive projection. No raw diff, held-out payload, seed or reasoning fields.
export function projectRemediationArtifact(artifact: RemediationArtifact, sequence: number): RemediationArtifact {
  const { diff, regression, trust, heldout } = artifact;
  return {
    id: artifact.id, kind: artifact.kind, label: artifact.label, recordedAt: artifact.recordedAt,
    ...(artifact.kind === 'diff_summary' && diff && diff.recordedAt <= sequence ? { diff: { recordedAt: diff.recordedAt, patchRef: diff.patchRef, summary: diff.summary, files: diff.files.map((file) => ({ path: file.path, summary: file.summary })) } } : {}),
    ...(artifact.kind === 'regression' && regression && regression.recordedAt <= sequence ? { regression: { recordedAt: regression.recordedAt, findingId: regression.findingId, patchRef: regression.patchRef, outcome: regression.outcome, summary: regression.summary, sourceRef: regression.sourceRef } } : {}),
    ...(artifact.kind === 'trust_report' && trust && trust.recordedAt <= sequence ? { trust: { recordedAt: trust.recordedAt, findingId: trust.findingId, patchRef: trust.patchRef, verdict: trust.verdict, sourceRef: trust.sourceRef, gates: trust.gates.filter((gate) => gate.recordedAt <= sequence).map((gate) => ({ recordedAt: gate.recordedAt, id: gate.id, passed: gate.passed, detail: gate.id === 'G3' ? 'Private variants withheld; only the recorded gate result/public summary is exposed.' : gate.detail })) } } : {}),
    ...(artifact.kind === 'heldout_summary' && heldout && heldout.recordedAt <= sequence ? { heldout: { recordedAt: heldout.recordedAt, outcome: heldout.outcome, publicSummary: heldout.publicSummary, sourceRef: heldout.sourceRef } } : {}),
  };
}

function latestPayload<T extends { recordedAt: number }>(values: readonly (T | undefined)[]): T | undefined {
  return values.reduce<T | undefined>((latest, value) => value && (!latest || value.recordedAt >= latest.recordedAt) ? value : latest, undefined);
}

// Completeness check for displaying a supplied verdict, not a frontend Trust Gate or test executor.
export function verifiedFixDisplayIssue(branch: Pick<RemediationBranch, 'findingId' | 'artifacts' | 'updates'> & { findingConfirmed: boolean; isolationIssue: string | null }): string | null {
  if (!branch.findingConfirmed || branch.isolationIssue) return branch.isolationIssue ?? 'Confirmed finding mapping unavailable.';
  if (['reverted', 'failed', 'cancelled'].includes(branch.updates.at(-1)?.state ?? '')) return 'Current branch is failed/reverted/cancelled; previous verification is historical, not an active fix.';
  const trust = latestPayload(branch.artifacts.filter((artifact) => artifact.kind === 'trust_report').map((artifact) => artifact.trust));
  const regression = latestPayload(branch.artifacts.filter((artifact) => artifact.kind === 'regression').map((artifact) => artifact.regression));
  const diff = latestPayload(branch.artifacts.filter((artifact) => artifact.kind === 'diff_summary').map((artifact) => artifact.diff));
  if (!trust || trust.verdict !== 'verified') return 'No recorded verified Trust Report is supplied.';
  if (!trust.sourceRef || !trust.patchRef || trust.findingId !== branch.findingId || !diff || diff.patchRef !== trust.patchRef) return 'Exact finding/patch/diff provenance is unavailable or inconsistent.';
  if (trust.gates.length !== 7 || !ARTIFACT_GATE_IDS.every((id) => trust.gates.some((gate) => gate.id === id && gate.passed === true))) return 'G1–G7 are incomplete/failed; verified-fix display is withheld.';
  if (!regression || regression.outcome !== 'passed' || !regression.sourceRef || regression.findingId !== branch.findingId || regression.patchRef !== trust.patchRef) return 'Passing functional regression for this exact finding/patch is unavailable.';
  return null;
}
