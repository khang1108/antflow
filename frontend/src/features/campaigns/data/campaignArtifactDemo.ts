import { ARTIFACT_GATE_IDS, type RemediationArtifact } from '../model/campaignArtifacts';

export function createDemoRemediationArtifacts(branch: 'a' | 'b', findingId: string): readonly RemediationArtifact[] {
  const patchRef = `${findingId}:demo-patch-v1`;
  const recordedAt = branch === 'a' ? 10 : 9;
  return [
    { id: `demo-diff-${branch}`, kind: 'diff_summary', label: `Redacted patch summary ${branch.toUpperCase()}`, recordedAt: 8,
      diff: { recordedAt: 8, patchRef, summary: 'Synthetic summary only; no real diff or protected source contents are supplied.', files: [{ path: 'src/handlers/resource.ts', summary: 'Example boundary check isolated to this finding.' }] } },
    { id: `demo-regression-${branch}`, kind: 'regression', label: `Functional regression ${branch.toUpperCase()} · synthetic`, recordedAt: 9,
      regression: { recordedAt: 9, findingId, patchRef, outcome: branch === 'a' ? 'passed' : 'failed', summary: 'Fixed sample outcome; no target tests executed by this frontend.', sourceRef: `demo-regression-source-${branch}` } },
    { id: `demo-trust-${branch}`, kind: 'trust_report', label: `Trust Report ${branch.toUpperCase()} · synthetic`, recordedAt: 8,
      trust: { recordedAt, findingId, patchRef, verdict: branch === 'a' ? 'verified' : 'failed', sourceRef: `demo-trust-source-${branch}`, gates: ARTIFACT_GATE_IDS.map((id) => ({ id, recordedAt, passed: branch === 'a' || id !== 'G4', detail: 'Synthetic recorded gate outcome, not a real oracle/test run.' })) } },
    { id: `demo-heldout-${branch}`, kind: 'heldout_summary', label: `Permitted held-out summary ${branch.toUpperCase()}`, recordedAt,
      ...(branch === 'a' ? { heldout: { recordedAt, outcome: 'passed' as const, publicSummary: 'Synthetic public result only. Variants, seeds and payloads are withheld; no real held-out tests executed.', sourceRef: 'demo-public-heldout-summary-a' } } : {}) },
  ];
}
