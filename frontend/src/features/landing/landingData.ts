export interface TrustGateItem {
  code: string;
  name: string;
  detail: string;
}

export const TRUST_GATES: TrustGateItem[] = [
  { code: 'G1', name: 'Original Exploit', detail: 'Original exploit blocked on patched worktree.' },
  { code: 'G2', name: 'Public & Red Variants', detail: 'Public & Red re-attack variants blocked.' },
  { code: 'G3', name: 'Held-Out Variants', detail: 'Hidden held-out variants & fuzzer blocked.' },
  { code: 'G4', name: 'Target Tests', detail: 'Full target testCommand passes cleanly.' },
  { code: 'G5', name: 'App Health & Invariants', detail: 'Health endpoint & invariant probes hold.' },
  { code: 'G6', name: 'Diff Scope', detail: 'Authorized files only; existing tests untouched.' },
  { code: 'G7', name: 'Diff Integrity', detail: 'Verified clean git commit & diffSha256.' },
];
