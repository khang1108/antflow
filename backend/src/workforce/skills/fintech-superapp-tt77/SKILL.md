---
id: fintech-superapp-tt77
label: "Fintech Super-App & Thông tư 77/2025/TT-NHNN"
description: "Compliance and double-entry-ledger reasoning for Vietnamese fintech super-app targets, referencing Circular 77/2025/TT-NHNN (State Bank of Vietnam) plus the peer-reviewed literature on payment-ledger and super-app-bridge security (ACM CCS,…"
---

# Skill Pack: Fintech Super-App & Thông tư 77/2025/TT-NHNN

Compliance and double-entry-ledger reasoning for Vietnamese fintech super-app
targets, referencing Circular 77/2025/TT-NHNN (State Bank of Vietnam) plus the
peer-reviewed literature on payment-ledger and super-app-bridge security
(ACM CCS, USENIX Security, NDSS).

## Thông tư 77/2025/TT-NHNN controls to check against

- **Audit cadence:** a `full_service` audit is expected on a 3-month cycle —
  when writing `complianceSummaryTT77`, flag a target whose last full audit is
  older than 3 months rather than silently treating it as compliant.
- **High/Critical severity gate:** any `CONFIRMED_EXPLOITABLE` finding at
  High or Critical severity blocks a clean compliance verdict until patched
  and re-verified — don't let a passing Dual Oracle on unrelated findings
  mask an unresolved High/Critical one.
- **No silent downgrade.** A finding's severity must not be lowered between
  audit runs without an explicit, recorded justification — a `fintech-superapp-tt77`
  reviewer should treat an unexplained severity decrease as itself suspicious.
- Reference the specific `tt77ControlRef` clause in every `ThreatModelArtifact`
  hypothesis and `AdvisoryReviewArtifact` note this pack touches, not just
  "TT-77" generically.

## Double-entry ledger & super-app bridge patterns

- **Double-entry invariant breaks.** Every balance-affecting operation should
  produce a matching debit/credit pair; a code path that updates one side of
  the ledger (e.g. deducts a wallet) without the corresponding entry is a
  reconciliation gap, not just a race condition.
- **Settlement/refund saga races.** Cross-endpoint sagas (withdraw + refund,
  transfer + reversal) that read-then-write the same ledger row without a
  lock keyed on the ledger entity id can be exploited with concurrent calls
  to drain balance below zero — this is the same signal class as
  `sharedStateContention` in the OWASP Deep pack, but evaluated here against
  the ledger-consistency angle specifically.
- **Super-app bridge trust boundary.** A super-app's embedded mini-app
  JSBridge/WebView boundary is a trust boundary like any network API — a
  native-side handler that trusts whatever origin/postMessage payload the
  mini-app sends, without re-validating against the authenticated session, is
  a bridge-confusion vulnerability even though no HTTP request is involved.
