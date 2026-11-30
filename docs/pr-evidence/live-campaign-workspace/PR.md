# PR Evidence — Opt-In Live Campaign Workspace (`feat/live-campaign-workspace` → `develop`)

**Base:** `develop` (`9f74516`) · **Feature Branch:** `feat/live-campaign-workspace`

---

## 1. Summary of Changes

- **Opt-In `Live Campaign` Workspace in `3D Office` ([`VirtualOfficePage.tsx`](../../../frontend/src/features/office/VirtualOfficePage.tsx)):**
  - Preserves the `3D Office` campus by default with zero fabricated active campaigns; users explicitly opt in via `Preview campaigns` and can exit cleanly via `Exit demo`.
  - Unmounts the WebGL Campus while inspecting campaigns to save GPU budget and renders exact-`ownerWorkerId` Demo session badges (`CampaignWorkerBadges`) when returning to `3D Office`.
- **Replaceable Observation-Only `CampaignSource` ([`campaignSource.ts`](../../../frontend/src/features/campaigns/data/campaignSource.ts), [`CampaignSourceState.tsx`](../../../frontend/src/features/campaigns/components/CampaignSourceState.tsx)):**
  - `useSyncExternalStore` snapshot boundary supporting `loading`, `empty`, `unavailable`, `stale`, `disconnected`, and `ready` states without falling back to unrelated campaigns.
  - Streamlined single-row `Load scenario…` preset selector + `Exit demo` control.
- **Two Focused Perspectives ([`CampaignWorkspace.tsx`](../../../frontend/src/features/campaigns/components/CampaignWorkspace.tsx)):**
  - **`Swarm`:** ReactFlow delegation lineage (`SessionGraph`) + `Completed Agents` disclosure.
  - **`Findings & Evidence`:** Multi-candidate selection (`CandidateEvidence`), retry `Attempts`, `Deterministic Arbiter` (`Clean → Exploit → Independent controls`), 4-stage `AdvisoryChain` / VEX summary, and provenance-bound `ImpactPanel`.
- **3-Tab Right Inspector & Unified Bottom `Timeline`:**
  - `Activity` (handoff feed + `CampaignThreadViewer` modal + `Follow Live focus` lock), `Board` (Blackboard provenance & consumer tracking), and `Coverage` (6-playbook applicability/completion inspector).
  - Single unified bottom `Timeline` scrubber (`Play/Pause` local `900ms` replay clock + slider + newer-record counter + `Back to Live`) enforcing strict cursor projection isolation (`projectCampaign`) so future sessions, observations, attempts, and Arbiter confirmations never leak during replay.
- **UI Streamlining:**
  - Removed misplaced governance modals (`PlaybookManager`, `TargetSecuritySettings`, `BenchmarkReportViewer`, `MissedBugReporter`), QA command simulation harness, duplicate `Execution`/`Replay`/`History` views, and repetitive disclaimer copy.

---

## 2. Honest Scope & Backend Boundaries

- Campaign data in this PR is synthetic/FE-first (`S7-05` real backend Campaign stream/DTO integration awaits finalized backend contracts).
- Zero backend routes, database schemas, or real worker/Incident stores are modified or mutated.
- No fake GitHub PR URLs or real security verdicts are fabricated.

---

## 3. Verification Summary

- **`cd frontend && npm run typecheck`:** `0` errors.
- **`cd frontend && npm test`:** **40/40 test files, 218/218 tests passed**.
- **`cd frontend && npx eslint --config ../configs/eslint.config.mjs src/features/campaigns src/features/office src/features/incidents --max-warnings=0`:** `0` errors, `0` warnings.
- **`cd frontend && npm run build`:** succeeded (`2,463` modules).
- **`git diff --check`:** clean.
- **Playwright MCP Desktop Verification (`1440×900`, isolated Vite preview `:4481`, synthetic auth/API fixtures):**
  - `overflow: 0` (`0px` horizontal overflow), `timelineBottom: 861.8125 <= 900`, `pageErrors: []`, `consoleErrors: []`, `apiMutations: []`.

---

## 4. Screenshots (`1440×900`)

| View | Capture |
| :--- | :--- |
| `3D Office` Opt-In Entry (`Preview campaigns` button, no fake active tab) | ![Office Opt-In Entry](./01-office-opt-in-entry-1440.png) |
| `Swarm` Delegation Lineage Graph & Unified Bottom `Timeline` | ![Swarm Delegation Graph](./02-swarm-delegation-graph-1440.png) |
| `Swarm` Session Focus (`authz-prober`) & `Completed Agents` Disclosure | ![Swarm Session Focus and Completed](./03-swarm-session-focus-and-completed-1440.png) |
| `Findings & Evidence` — Candidate Selection & `Deterministic Arbiter` | ![Findings and Arbiter Evidence](./04-findings-and-arbiter-evidence-1440.png) |
| `Timeline` Replay Cursor Isolation (`Replay · read-only`, `4 newer records`, no future confirmation) | ![Timeline Replay Cursor Isolation](./05-timeline-replay-cursor-isolation-1440.png) |
| `Advisory` 4-Stage Evidence Chain, `VEX · present_not_reachable` & `Measured impact` | ![Advisory VEX and Impact](./06-advisory-vex-and-impact-1440.png) |
