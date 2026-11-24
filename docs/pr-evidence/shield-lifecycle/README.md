# Shield lifecycle — implementation and browser review

## Evidence boundary

These are actual Chrome screenshots of the application, not HTML mockups. The workspace is explicitly named **Shield Review — DEMO DATA**. The backend ran at `127.0.0.1:4410` with an in-memory database; the frontend ran at `127.0.0.1:4473`. No existing database, live incident, GitHub repository, deployment, or production traffic was changed.

The target, incidents, merged finding, rule deadlines, and deployment reference were synthetic fixtures. The merge state was seeded, not observed from GitHub. The browser submitted renewal, manual deployment attestation, and normal removal through the real control-plane APIs. The emergency override was displayed but not submitted in this browser review. Its authorization and behavior are covered by backend tests.

No credentials, bearer tokens, or real-user PII appear in the screenshots. The visible account uses `example.test`. Runtime metrics with no samples remain `no data`; no canary or benchmark result was fabricated.

## Latest UI consistency review

See [updated evidence and Before/After table](ui-consistency/README.md). Five new Chrome screenshots cover desktop, tablet and mobile. The original nine images below are retained as the earlier implementation baseline. After styling alignment, frontend typecheck, 42 tests, build and targeted ESLint passed.

## Screenshots

| File | What it shows |
| --- | --- |
| [01](01-active-merged-not-deployed.png) | PR merged, deployment unconfirmed, Shield still blocking; renewed deadline |
| [02](02-renewal-form.png) | Expiring-soon warning; new deadline and mandatory renewal reason |
| [03](03-manual-deployment-form.png) | Environment, deployed revision, evidence reference and notes; explicit manual-attestation disclaimer |
| [04](04-emergency-removal-warning.png) | No deployment confirmation; exposure warning and explicit emergency override; removal disabled until override |
| [05](05-confirmed-deployment-removal.png) | Recorded human attestation and normal removal confirmation with reason |
| [06](06-removed-audit-history.png) | Lifted status and activation → renewal → deployment confirmation → removal timeline |
| [07](07-expired-no-protection.png) | Expired rule, explicit loss-of-protection warning; incident remains remediating |
| [08](08-pending-not-protected.png) | Pending human approval is explicitly not protected |
| [09](09-expiry-notifications.png) | In-app inbox with separate expiring and expired messages |

## Implemented

- Merge no longer triggers automatic Shield removal.
- Backend enforces active human org-admin authorization for renewal, deployment attestation and removal.
- Renewal extends only an unexpired, unchanged rule, up to seven days from approval time; expected current expiry prevents stale/concurrent approvals.
- Expiry job creates a reminder within two hours of expiry and an expired warning. Notification deduplication is scoped to the action and expiry so renewed rules can receive another reminder.
- Normal removal requires a manual deployment attestation after all applicable findings are merged; emergency removal requires an explicit override and reason.
- Reasons and evidence are redacted before persistence; audit entries and per-rule history preserve decisions.
- Migration `0012_shield_lifecycle.sql` retains existing notification delivery/read state while adding lifecycle storage and expiry-scoped deduplication.
- Incident UI provides renewal/deployment/removal forms, expiry-aware states, manual-verification disclosure and history. Exposure Clock no longer labels a PR merge as proof of protection/deployment.

## Verification and limitations

Backend: typecheck, 355 tests and build passed before this browser review. Frontend: typecheck, 40 tests, build and targeted ESLint passed before review; after the final Exposure Clock wording adjustment, frontend typecheck, all 40 tests, build and targeted ESLint passed again.

Browser: real UI form submissions against the isolated backend succeeded for renewal → attestation → normal removal; the persisted history is visible in screenshot 06. Expired, pending and notification states were also inspected.

Not verified: real GitHub merge detection, a real deployment, production traffic protection, email/Slack delivery, or end-to-end expiry timing on a live system. Notifications remain organization-wide in-app notifications, not individually targeted messages. The legacy incident `resolved` status denotes merge completion, not automatically verified deployment. The staging canary behavior is unchanged.

No commit or push performed.
