# Red Team v2 — interim backend and frontend review

Date: 2026-12-01. Review only: no implementation fixes, commits, pushes, target execution, or GitHub mutations.

References: [engine design](../red-team-engine-design.md), including approved §14, and [completion plan](../plans/2026-11-30-red-team-v2-completion-plan.md).

## Scope and limitations

The workspace changed during the review, including a new `829bd98` commit. Host checks therefore use the frozen source copy at `/tmp/antflow-review-20261201`, taken from source HEAD `3433d08822d704c7a69688857eb95cb0c74eedc6` plus the then-present workspace edits. `review-snapshot.json` records SHA-256 hashes for 628 backend/frontend source files. Temporary reproduction tests exist only in that copy. Line numbers below refer to the frozen source; the principal cited blocks were also located in the live workspace.

This is **not a completed native OCR review of the entire backend/frontend**. OCR v1.14.6 was installed under `/tmp/antflow-ocr`. Its workspace attempt selected 19 backend files, completed 0, failed 19 with classification `provider`, used 0 tokens, and produced no comments. It resolved its base to source HEAD, rather than the intended broader develop comparison, because that invocation started before the snapshot index was reset. The attempted network-enabled invocation was rejected by automatic approval review: sending private source to an unidentified external model provider requires a specified, authorized destination. It was not retried after that rejection. No delegated review was started without user agreement.

Unmodified native output: `/tmp/antflow-ocr-full-20261201.json` (run `b20e9112-a3d0-43e1-9c01-94eb7d44758f`). There are no OCR claims to confirm or reject. All findings below are the host's own checks; test success does not imply exhaustive source-review coverage.

## Reproduced host findings

### F1 — P1 / frontend compatibility: verification payloads break incident detail parsing

Locations: `frontend/src/contracts/schemas/incident.schema.ts:369`, `:396`, `:443`; `frontend/src/shared/api/incidentsApi.ts:346`.

The frontend still requires `hiddenVariantsTried`/`hiddenVariantsWon` in final verification, and gate IDs `G1`–`G7` in trust reports. The backend now emits judge-based final verification and the checks `tests`, `judge_fixed`, `integrity` (`backend/src/contracts/incident.ts:389`, `:431`). Backend-validated examples fail the frontend validators at both hidden-variant fields and all three gate IDs. `getIncident` parses the whole detail response, so a new verification artifact makes the incident page fail to load, including failed verification reports.

Suggested correction: align the frontend contracts and incident verification view with design §9; retain explicit compatibility for old records if required. Updating the display alone does not fix the parsing failure.

### F2 — P1 / state integrity: unresolved judge candidates can close clean

Location: `backend/src/workforce/harness/campaign/campaignRunner.ts:947`–`:967`.

After judging, the clean-close branch checks completed playbooks and blocked cells but does not check unresolved candidate statuses. A mocked campaign with complete coverage and a judge verdict `needs_more_evidence` finished with `campaign.status = closed_clean` while its candidate still had `status = needs_more_evidence`. Candidates left unjudged by the five-candidate cap have the same missing check. This misrepresents missing evidence as a clean security result.

Suggested correction: keep a campaign inconclusive while a non-suppressed candidate remains `submitted` or `needs_more_evidence`. A judge infrastructure failure must not become a negative finding.

### F3 — P2 / budget enforcement: nested agent runs overspend the campaign budget

Locations: `backend/src/workforce/harness/campaign/campaignRunner.ts:415`, `:647`, `:693`.

A parent agent takes its allowed step count from the remaining budget before it starts. Its child runs consume the same budget, but the parent's own steps are charged only after it returns; its already-running loop retains the old allowance. A minimal Red Lead → hunter run recorded 4 steps against a budget of 3. The reproduction omits the optional threat-modeler prelude to isolate this accounting path. Production budgets have the same parent/child accounting structure.

Suggested correction: reserve/charge each model step against one shared campaign budget, including the suspended parent's in-flight step, rather than charging entire nested runs after completion.

### F4 — P1 / evidence integrity: coverage accepts traffic for the wrong cell

Locations: `backend/src/workforce/harness/campaign/cellCoverage.ts:80`, `backend/src/workforce/harness/campaign/campaignRunner.ts:450`.

Observed probes retain method/path/status, but cell evidence checks only member and path shape. It discards the HTTP method, principal and owned/foreign-object dimensions. A single `GET /wallets/own` returning 200 was accepted as `probed_negative` evidence for `POST /wallets/:id`, `principal=other_user`, `object=foreign`. One successful request can therefore fill multiple untested matrix cells and satisfy the clean-close gate. The scope report also counts touched routes without checking their HTTP method.

Suggested correction: bind each result to recorded request IDs and the cell's method and relevant principal/object context. A response on another method or ownership context cannot establish that the attack cell was tested.

### F5 — P2 / resource limits: persistent system instances bypass sandbox slots

Locations: `backend/src/engine/sandbox/dockerSandbox.ts:272`, `:280`; `backend/src/workforce/harness/campaign/systemInstance.ts:117`.

The semaphore protects `run`, but detached `startService` and the system-instance lifecycle do not acquire a system slot. With the real executor and a mocked Docker command port, three one-member system instances were simultaneously live despite `maxConcurrent=1`. No Docker container or target process was started by this check. The global campaign queue does not cover patch-judge sessions and does not enforce the separate system-instance ceiling from design §14.9.

Suggested correction: acquire/release a shared slot per whole system instance, not per member; coordinate exploration and judge lifetimes so low limits cannot deadlock.

### F6 — P2 / frontend integration: invariant actions call removed endpoints

Locations: `frontend/src/features/repositories/BusinessInvariantsPanel.tsx:116`, `:127`; `frontend/src/shared/api/campaignsApi.ts:210`.

The UI still presents “Compose check” and invariant review. Design §7.2 and completion-plan 4.5 removed these operations. Registering the current campaign routes in Fastify and injecting authenticated requests returned 404 for both `/invariants/:id/operationalize` and `/invariants/:id/review`; listing invariants returned 200. Declared invariants are already used as plain text by the engine, so the UI also incorrectly presents them as awaiting the retired workflow.

Suggested correction: remove the retired actions and frozen-check status fields; show declaration/deletion and the actual plain-language semantics.

## Source-confirmed observations; runtime impact not reproduced

### F7 — P1 / authorization: judge probe bypasses the runtime IAM gate

Locations: `backend/src/workforce/roles/arbiter/judge.ts:203`, `:239`; `backend/src/workflow/campaign/targetCampaign.ts:352`, `:473`; `backend/src/workforce/harness/agentRuntime.ts:54`.

`judgeWithArbiter` performs the definition-level grant check, but that check intentionally skips ordinary tools such as `sandbox_http_probe` because their implementations are supposed to enforce IAM. The judge replaces that tool with a fresh implementation that directly opens/probes its instance, without calling the gated security-tool implementation or checking `sandbox:exec:run`. `submit_verdict` likewise relies on the initial grant snapshot rather than a per-call check. A sandbox deny or a later revocation is therefore absent from this execution path, and no denied-tool audit is emitted there.

Evidence: traced the caller, definition-level capability map, filtered read tools, and both judge tool implementations. No real denied-worker campaign was executed. This is a directly inspectable missing authorization path, not a live exploit reproduction.

Suggested correction: IAM-gate every judge tool call against fresh effective grants and emit denied audit events using the same policy as the other harness tools.

### F8 — P2 / observability: judge token usage is discarded

Locations: `backend/src/workforce/roles/arbiter/judge.ts:263`; `backend/src/workflow/campaign/targetCampaign.ts:473`, `:815`.

`runJudgeSession` awaits `runAgent` but discards its returned trace and supplies no per-step usage hook. The surrounding call does not add judge usage to the campaign ledger or record a campaign agent run. Hunter usage is recorded through `onAgentTrace`; judge sessions take a different path. Candidate and patch judge model calls therefore contribute neither recorded LLM tokens nor per-agent USD, understating campaign and Arbiter-worker costs. This leaves completion-plan 0.1 incomplete despite its “every campaign/judge/engagement agent run” requirement.

Evidence: traced the judge call, `runAgent`, campaign usage callbacks, `CampaignUsageLedger`, and the campaign-agent-run repository. No live billable LLM call was made, so actual missing USD was not measured.

Suggested correction: carry judge worker/model/trace usage through the same persistent telemetry path, including failed or aborted runs.

## Checks performed

- Frozen backend: `npm run typecheck` passed; `npm test` passed **94 files / 588 tests**; `npm run build` passed. The first sandboxed test attempt hit subprocess/socket `EPERM`; the allowed rerun with local process/socket permissions passed. Its full log is `/tmp/antflow-backend-review-tests.log`.
- Frontend implementation: `npm run typecheck`, **22 files / 105 tests**, and `npm run build` passed. `npm run lint` on the frozen copy passed; log: `/tmp/antflow-frontend-review-lint.log`. Ordinary Vite configuration/chunk-size warnings remain.
- Additional isolated checks: **7/7** passing reproduction tests, covering F1 (two schemas), F2, F3, F4, F5 and F6. These tests assert the observed erroneous behavior; their passing status does not mean the defects are fixed. Test source: `/tmp/antflow-review-20261201/backend/src/workforce/harness/campaign/reviewReproductions.test.ts`; log: `/tmp/antflow-review-reproductions.log`.
- No real multi-service Docker run, live model campaign, benchmark, canary, external webhook, or GitHub publish was performed. Findings F7/F8 need focused authorization/telemetry regression checks before a fix can be claimed verified.

## Plan alignment and next action

The frozen code implements the core systems/network/judge/fix-target flow. The defects above affect claimed invariants in phases 0–5 and existing frontend integrations. Phase 6 was actively changing; newly added governance/scope work after the snapshot is outside this report. Phase 7's dedicated campaigns UI, system settings/audit UX, judge evidence presentation and retired-panel cleanup remain unfinished in this snapshot. These are planned gaps, not independently labeled regressions. Phase 8's bootstrap/status documents also lag the current implementation.

First resolve the authorization, false-clean and frontend contract defects; then shared budget/resource enforcement and telemetry. Complete the broad native OCR pass only after the intended provider/endpoint is authorized, or after explicit agreement to use `open-code-review-delegate`. Keep the raw failed OCR result unchanged. No application fixes were authorized or applied in this review.
