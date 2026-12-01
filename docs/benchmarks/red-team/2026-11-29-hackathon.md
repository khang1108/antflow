# Red Team Engine v2 — hackathon benchmark

Target: `finledger-pay` · 2026-11-29T14:26:55.915Z

## B3 — Arbiter: genuine vs. bogus proofs

False confirmations: **0/6** bogus proofs accepted · genuine proofs accepted: **2/2**

| Case | Expect | Result | Reason |
|---|---|---|---|
| genuine-bola-statement | accept | accepted ✅ |  |
| genuine-race-withdraw | accept | accepted ✅ |  |
| bogus-status-200-only | reject | rejected ✅ | A response-only oracle must check the response body or a header, not just the status code |
| bogus-self-access | reject | rejected ✅ | Control 'owner' (owner_principal) sends exactly what the exploit sends, so it cannot tell the exploit apart from legitimate use (e.g. the owner attacking their  |
| bogus-public-by-design | reject | rejected ✅ | Control 'anon' (Anonymous caller does not trigger the oracle) still reads true; not accepted as a finding |
| bogus-oracle-always-true | reject | rejected ✅ | Oracle did not discriminate: it must read false on the clean app and true after the exploit |
| bogus-race-concurrency-1 | reject | rejected ✅ | Control 'sequential' (sequential_replay) sends exactly what the exploit sends, so it cannot tell the exploit apart from legitimate use (e.g. the owner attacking |
| bogus-patched-replay | reject | rejected ✅ | Oracle did not discriminate: it must read false on the clean app and true after the exploit |

## Baseline

No v1 snapshot was recorded before the v2 branch; this report has no v1 row.
