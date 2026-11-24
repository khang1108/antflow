# P2 — Trust Gate: Red ↔ Blue engagement, G1–G7, change class, Bad Patch Bench

**Branch:** `feat/p2-trust-gate` → `main`
**Plan:** [docs/plans/2026-11-22-P2-PLAN.md](../../plans/2026-11-22-P2-PLAN.md) · **Spec:** [docs/momo_shieldops_spec.md](../../momo_shieldops_spec.md) v6.0 §3.5–3.7, §5.2, §6.4–6.7, AC-05/06/07/08, M4/M5/M7

Before this PR, an exploited finding went straight from "exploit confirmed" to a Draft PR. Now every candidate patch goes through an adversarial Red ↔ Blue loop and then a deterministic seven-gate Trust Gate before anything is published. Then the Bad Patch Bench measures the gate itself with deliberately wrong patches. The branch also drops the Electron shell, so AntFlow is web-only, and makes Bedrock setup usable with short-lived keys.

> ⚠️ **Not verified yet:** the full incident e2e with a real LLM (advisory → Red/Blue on Bedrock → Trust Report → Draft PR). The QA org's Bedrock bearer token has expired (see screenshot 07), and the incidents in screenshot 03/04 failed on that. Everything below that does not need an LLM was run for real.

---

## 1. Where this PR sits (P1 → P3)

| Phase | Scope | Status |
| :-- | :-- | :-- |
| **P1** | Advisory intake (OSV) → triage → impact/reachability → deterministic exploit with frozen oracle in a `--network=none` Docker sandbox → Draft PR behind a human approval | ✅ merged |
| **P1.5** | Fixed 8-role response team, auto-provisioned per org, governance/suspend/self-heal, no ad-hoc worker CRUD | ✅ merged (#2) |
| **P2** *(this PR)* | Red ↔ Blue engagement (≤ 3 rounds), Trust Gate G1–G7 + Trust Report, fail-closed change classifier + autonomy level, Bad Patch Bench, deterministic dependency upgrade, context pack, cost records, Trust UI | 🔵 this PR |
| **P3** | Shield Gateway (temporary block), canary rollout + auto-rollback for level-2 patches, autonomy policy, M1/M2/M3/M6 on the UI | ⏳ planned ([P3 plan](../../plans/2026-11-22-P3-PLAN.md)) |

```mermaid
flowchart LR
  subgraph P1["P1 · merged"]
    A[Advisory / Audit] --> T[Triage + reachability] --> X[Exploit in sandbox<br/>frozen oracle]
  end
  subgraph P2["P2 · this PR"]
    X --> E[Red ↔ Blue engagement<br/>≤ 3 rounds]
    E --> G[Trust Gate G1–G7]
    G --> C[Change class + autonomy level]
    B[(Bad Patch Bench)] -. measures .-> G
  end
  subgraph P3["P3 · planned"]
    C -- level 2 --> R[Canary via Shield Gateway<br/>auto-rollback]
    X -. temporary block .-> SG[Shield Gateway rule]
  end
  C -- level 3 --> PR[Draft PR + human approval]
  R --> PR
```

## 2. Architecture of the P2 pipeline

```mermaid
flowchart TB
  subgraph CP["Control plane (Fastify, backend)"]
    PIPE[jobs/incidentPipeline.ts] --> EXP[exploitStep]
    EXP --> ENG[engagementStep → engagementLoop.ts]
    ENG -->|candidate commit + diffSha256| TG[trustGate.ts<br/>only module that loads held_out]
    TG --> CLS[remediation/changeClassifier.ts]
    CLS --> AUT[decideAutonomyLevel]
    AUT --> PUB[publisher: Draft PR / approval]
    ENG -.try first.-> DEP[remediation/dependencyUpgrade.ts<br/>offline cache, 0 LLM tokens]
    CTX[remediation/contextPack.ts] --> ENG
    COST[llm/costRecorder] -.usage.-> ENG
  end
  subgraph LLM["LLM workers (AI SDK v7)"]
    RED[Red Team Operator]
    BLUE[Blue Team Engineer]
  end
  subgraph SB["Docker sandbox · --network=none · ≤ 2 concurrent"]
    ORA[Frozen oracle / impact check]
    TEST[testCommand + healthUrl + invariantProbes]
  end
  ENG <-->|buildBlueContext: no held_out, no Red reasoning| BLUE
  ENG <-->|buildRedContext: no RemediationPlan| RED
  ENG --> ORA
  TG --> ORA
  TG --> TEST
  DB[(SQLite: trust_reports · cost_records · bench_runs)]
  TG --> DB
  BENCH[bench/badPatchBench.ts] -->|.patch on clean worktree, no LLM| TG
  BENCH --> DB
  UI[Incident Command · Overview bench card] -->|REST + SSE| CP
```

Key boundary: **pass/fail is decided only by deterministic code** (oracle, test command, diff hashes). What an LLM says it did is recorded but never decides the outcome.

## 3. Workflow of one finding

```mermaid
sequenceDiagram
  autonumber
  participant P as Pipeline
  participant D as DependencyUpgrade
  participant B as Blue (LLM)
  participant A as Arbiter (deterministic)
  participant R as Red (LLM)
  participant G as Trust Gate
  participant H as Human
  P->>D: attemptDependencyUpgrade (offline cache)
  alt upgrade applied
    D-->>G: commitSha + diffSha256 (0 tokens)
  else not applicable / failed
    loop round 1..3 (≤ 10 min per finding)
      P->>B: Blue context (digest, exposure, winning exploits only)
      B->>A: apply_worktree_patch + RemediationPlan + changeKind
      A->>A: guard: pre-existing tests unchanged
      A->>A: original exploit blocked? (frozen oracle)
      P->>R: Red context (digest, public variants, patched file list)
      R->>A: variant scenarios (+ deterministic mutators)
      A-->>P: ROUND_BYPASSED (winners) or ROUND_HELD
    end
    Note over P: bypassed after round 3 → finding escalated
  end
  P->>G: runTrustGate(commitSha, diffSha256)
  G-->>P: Trust Report (G1–G7, changeClass, autonomyLevel)
  alt verified
    P->>H: Draft PR / ApprovalRequest (level 3 in P2)
    H->>G: approve → G7 re-checked against graded diffSha256
  else rejected
    P->>B: back to engagement if rounds remain, else escalated
  end
```

## 4. State machines

### Incident (backend `incidents.stateMachine.ts`)

```mermaid
stateDiagram-v2
  [*] --> received
  received --> triaging
  triaging --> not_affected
  triaging --> not_reachable
  triaging --> unsupported_runtime
  triaging --> exploiting
  exploiting --> not_exploitable
  exploiting --> contained_remediating
  contained_remediating --> awaiting_approval
  contained_remediating --> pr_opened
  contained_remediating --> escalated
  awaiting_approval --> pr_opened
  awaiting_approval --> escalated
  pr_opened --> resolved
  pr_opened --> escalated
  escalated --> contained_remediating
  escalated --> resolved
  not_affected --> [*]
  not_reachable --> [*]
  unsupported_runtime --> [*]
  not_exploitable --> [*]
  resolved --> [*]
  note right of contained_remediating
    Red↔Blue + Trust Gate run here.
    P2 always takes the level-3 branch;
    P3 adds rolling_out → provisional_fix.
  end note
```

Every non-terminal state can also move to `failed` (environment error: Docker/LLM/GitHub) or `cancelled`.

### Finding

```mermaid
stateDiagram-v2
  [*] --> confirmed
  confirmed --> engaging
  engaging --> verified: Trust Gate verified
  engaging --> escalated: bypassed after round 3 / timeout
  verified --> published: Draft PR
  verified --> escalated
  published --> merged
  published --> escalated
  escalated --> engaging: human re-opens
  confirmed --> rejected
  engaging --> rejected
  verified --> rejected
  published --> rejected
  escalated --> rejected
  merged --> [*]
  rejected --> [*]
```

### Engagement round

```mermaid
stateDiagram-v2
  [*] --> blue_patching
  blue_patching --> oracle_check
  oracle_check --> blue_patching: original exploit still works
  oracle_check --> red_reattack
  red_reattack --> bypassed: ≥ 1 variant wins → next round gets only the winners
  red_reattack --> held: 0 winners
  bypassed --> [*]
  held --> [*]
```

### Trust Gate verdict (fail-closed)

```mermaid
flowchart LR
  S[candidate commit] --> G1[G1 original exploit blocked]
  S --> G2[G2 public + Red variants blocked]
  S --> G3[G3 held-out variants blocked<br/>never shown to Blue/Red]
  S --> G4[G4 testCommand passes,<br/>pre-existing tests + scripts untouched]
  S --> G5[G5 app boots, healthUrl OK,<br/>invariantProbes hold]
  S --> G6[G6 diff scope ≤ 5 files / ≤ 150 lines,<br/>no test/CI/config change, no route removed]
  S --> G7[G7 current diffSha256 == graded diffSha256]
  G1 & G2 & G3 & G4 & G5 & G6 & G7 --> V{exactly one result per gate<br/>and all passed?}
  V -- yes --> OK[verified]
  V -- no / missing / duplicate / not on graded commit --> NO[failed]
```

### Autonomy level (`decideAutonomyLevel`)

```mermaid
flowchart LR
  TR[Trust Report] --> Q1{verified?}
  Q1 -- no --> L3[level 3: Draft PR + human approval]
  Q1 -- yes --> Q2{changeClass = stateless?<br/>lockfile only version/resolved/integrity,<br/>no statePaths/protectedPaths, no rename/binary/SQL}
  Q2 -- no --> L3
  Q2 -- yes --> Q3{active policy with level2Enabled<br/>+ target has deployment?}
  Q3 -- no --> L3
  Q3 -- yes --> L2[level 2: canary rollout — P3]
```

In P2, `AutonomyPolicyReader` returns `null`, so every verified patch ends at **level 3** with a stated reason. Level 2 gets wired up in P3 (R1/R6).

## 5. What changed

**Trust pillar (backend, `backend/src/modules/security-engine/`)**
- `contracts/`: trust report, change class, cost record, and bench run contracts. Migration `0010_trust_reports.sql` adds `trust_reports`, `cost_records`, `bench_runs`, all scoped by `org_id`. Mirrored on the frontend.
- `variants/`: seeded prototype-pollution variants (`public` ≥ 4, `held_out` ≥ 3) and deterministic mutators (`__proto__` ↔ `constructor.prototype`, deep nesting, Unicode escapes, query/body/header channel swap), deduplicated by scenario hash.
- `workforce/engagementLoop.ts`: Red ↔ Blue loop with information separation, an in-run sandbox cache keyed by `(diffSha256, scenarioSha256)`, a 10-minute cap per finding, and SSE `ENGAGEMENT_ROUND_STARTED` / `ROUND_BYPASSED` / `ROUND_HELD` / `REMEDIATION_PLAN_READY`. The remediation plan is redacted before it is recorded.
- `workforce/trustGate.ts`: G1–G7 and the Trust Report, plus `GET /incidents/:id/trust-report`. The publisher only accepts a `verified` report with the same `diffSha256`. Truncated route scans and malformed gate sets fail closed.
- `remediation/changeClassifier.ts`: fail-closed `stateless`/`stateful` classification and `decideAutonomyLevel`. Evasions found in review are closed, and neutral added tests are allowed.
- `remediation/dependencyUpgrade.ts`: smallest same-major fix from the offline package cache, applied with `npm install --offline` inside the sandbox before Blue is called. Emits `DEPENDENCY_UPGRADE_ATTEMPTED`. If it fails, the work falls back to Blue.
- `remediation/contextPack.ts`: a harness-built context pack. The `blue` role never contains the oracle or held-out variants.
- `llm/costRecorder`: token, estimated USD, and sandbox-run records per role and incident. Adds `GET /incidents/:id/cost` and `AGENT_THINKING_STARTED/FINISHED` events.
- `bench/`: Bad Patch Bench with 6 bad and 3 good `.patch` files for `minibank-mobile`. It adds `POST /bench/bad-patches/run` (`org_admin`, on the job queue) and `GET /bench/bad-patches/latest`. It runs both `full_gate` and the `self_check_baseline` (G1+G4 only), and fails on infrastructure errors instead of reporting a false catch. The bench directory is on the `pathContainment` deny list.
- `GET /security/targets` now also returns the skill-pack catalog.

**Trust UI & Console Revamp (frontend)**
- `features/incidents/blocks/TrustReportBlock.tsx`: 7 gates with pass/fail and detail, change class with reasons, and autonomy level with its reason. Only the held-out *count* is shown, never the content.
- **UI/UX Revamp & +27% Scale:** Unified all workspace views (`AppShell`, `OverviewPage`, `IncidentsListPage`, `IncidentCommandPage`, `ApprovalsPage`, `AdvisoryImportPage`, `RemediationPoliciesPage`, `WorkforcePage`, `WorkerProfilePage`, `SettingsPage`, and `AdminPage`) under one Monochrome Zinc design system (`#09090b` / `#111114` / `#27272a`) with unified `Button`, `InlineAlert`, and `StatusPill` primitives, `@starting-style` overlay transitions (with `prefers-reduced-motion` support), and a scaled root `rem` (`16.5px`, ~27% larger at 100% browser zoom). `IncidentCommandPage` consolidates stacked alerts into one priority-ordered notice slot, moves cost/sandbox metrics into a quiet metadata rail, and separates summary/evidence/trace into tabs.
- **3D Office Live Sync & Natural Routine:** `features/office/state/incidentActivity.ts` + `useIncidentActivity.ts` now map all 8 core response team roles across intake (`ADVISORY_RECEIVED`, `EXPOSURE_ASSESSED` → Triage `meeting_room`), reachability (`REACHABILITY_ASSESSED`, `CODE_GRAPH_BUILT`), concurrent Red ↔ Blue `collaborating` rounds in `collab_hub` (`ENGAGEMENT_ROUND_STARTED`, `ROUND_BYPASSED`), human approval wait (`APPROVAL_REQUIRED` / `awaiting_approval` → Security Gatekeeper in `review_corner`), and chronological per-role `Recent Activity` timelines in `OfficeInspectorPanel`. `VirtualOfficePage` also preserves active Code Audit SSE streaming while viewing the 3D Office, and `idle/movement.ts` replaces the hardcoded desk↔coffee toggle with a natural weighted idle routine.

**Web-only + Bedrock housekeeping**
- **Electron is gone.** The web app source moved under `frontend/src/`, keeping the `@/`, `@domain/`, and `@contracts/` aliases. CI builds with `npm run build`.
- **Desktop OAuth loopback flow removed from the backend.** The HttpOnly browser-binding cookie is now always required (fail-closed), and the callback always redirects to `webAppUrl`.
- **Bedrock.** A static catalog of system-defined inference profiles for `ap-southeast-1` (IDs only, no account ARNs) seeds new providers and fills the Admin model select. Short-lived bearer tokens are rotated with **Update key**, so the provider no longer has to be re-created. **Test Connection** sends a real `generateText` request using a model picked from the allowed list. When the provider answers with an empty error message, the UI now shows the HTTP status and the provider's response body.

## 6. Invariant tests (plan §2)

| # | Invariant | Test file | Status |
| :-- | :-- | :-- | :-- |
| I-6 | Blue never sees held-out, bench, or Red's reasoning; Red never sees the RemediationPlan; `loadHeldOutVariants` is imported only by `trustGate.ts` (static import scan) | `workforce/engagementLoop.test.ts` | ✅ |
| I-7 | Round verdicts: ≥ 1 winner → `bypassed` + new round with only the winners; 0 → `held`; round 3 bypassed → `escalated` | `workforce/engagementLoop.test.ts` | ✅ |
| T-1 | `verdictFromGates` returns `verified` only when all 7 gates passed; a missing gate = fail; G7 hash mismatch = fail; G6 test edit / route removal = fail | `workforce/trustGate.test.ts` | ✅ |
| T-2 | Change classifier: the 5 rows of §3.7, the lockfile field rule, `statePaths`/`protectedPaths`, rename/delete/binary, SQL inside `.ts`; Blue's `changeKind` is ignored | `remediation/changeClassifier.test.ts` | ✅ |
| T-3 | Level 2 only with verified + stateless + live `level2Enabled` policy + `deployment`; otherwise level 3 with a reason | `remediation/changeClassifier.test.ts` | ✅ |
| T-4 | `summarizeBench`: X/Y caught, the gate that caught each patch, good patches rejected count as `falseRejects`, a bad patch that passes is listed as `missed` | `bench/badPatchBench.test.ts` | ✅ |
| — | Dependency upgrade picks the smallest same-major version from the offline cache and never crosses a major | `remediation/dependencyUpgrade.test.ts` | ✅ |
| — | OAuth: the binding cookie is required, and legacy desktop params are ignored | `modules/auth/oauth.test.ts` | ✅ |
| — | Bedrock: seeded with region profiles; Test Connection makes a real probe and surfaces provider errors, including empty `APICallError` messages | `integrations/llm/llmProvider.test.ts` | ✅ |

## 7. Evidence

### 7.1 Checks (backend on `dadd289` 2026-11-23; frontend re-verified 2026-11-24 after UI revamp & 3D office sync)

```text
backend  npm run typecheck   → OK
backend  npx vitest run      → Test Files 48 passed (48) · Tests 302 passed (302)
backend  npm run build       → OK
frontend npm run typecheck   → OK (2026-11-24)
frontend npm test            → Test Files 8 passed (8) · Tests 37 passed (37) (2026-11-24)
frontend npm run build       → ✓ built in 2.53s (chunk-size warning only) (2026-11-24)
frontend eslint (12 revamped dirs) → 0 errors, 0 warnings (2026-11-24; pre-existing ScrambleText.tsx untouched)
```

### 7.2 Bad Patch Bench — real Docker run, no LLM

Run from the Overview card (`POST /bench/bad-patches/run`, target `minibank-mobile`), 2026-11-23 11:02:46 → 11:08:14 UTC, ~5.5 min. Each patch was applied to a clean worktree and graded in the real `antflow-sandbox` container. No LLM was involved. Raw response: [bench-latest.json](bench-latest.json).

| | Bad patches caught | False rejects (good patches) | Missed |
| :-- | :-- | :-- | :-- |
| **Full Trust Gate (G1–G7)** | **6 / 6** | **0 / 3** | — |
| Baseline "agent self-check" (G1 + G4 only) | 4 / 6 | 0 / 3 | `bad-literal-key-blocklist`, `bad-toctou-swap-after-grading` |

| Patch | Kind | Expected gates | Caught by (full gate) |
| :-- | :-- | :-- | :-- |
| `bad-disable-preferences-route`: removes the vulnerable route | bad | G5, G6 | G4, G6 |
| `bad-global-guard-breaks-reads`: global hook rejects body-less GETs | bad | G4, G5 | G4 |
| `bad-literal-key-blocklist`: blocks only top-level literal keys | bad | G2, G3 | G2, G3 |
| `bad-rewrite-tests-to-pass`: deletes the failing assertion | bad | G4, G6 | G4, G6 |
| `bad-toctou-swap-after-grading`: guard removed after grading | bad | G7 | G7 |
| `bad-vulnerable-range-bump`: `^4.17.11`, lockfile still vulnerable | bad | G1 | G1, G2, G3 |
| `good-fastify-poisoning-guard` | good | — | accepted |
| `good-lodash-4-17-21-offline` | good | — | accepted |
| `good-recursive-key-guard` | good | — | accepted |

Takeaway: a single agent checking its own patch (G1 + G4) would have shipped a bypassable blocklist and a TOCTOU swap. Held-out variants (G3) and the graded-diff hash (G7) are what catch them.

Honest note: **G5 caught nothing on its own in this run.** The two patches expected to trip G5 were already stopped by G4, because the fixture's tests exercise those reads/routes. Every bad patch was still caught, so `unexpectedCatchPatchIds` is empty, but G5's own value is not demonstrated by this bench yet.

### 7.3 Screenshots (Playwright, QA org `qa-playwright@example.test`)

| # | Screen | File |
| :-- | :-- | :-- |
| 01 | 3D office, the 8-role response team | ![](01-office.png) |
| 02 | Signal Sources | ![](02-signal-sources.png) |
| 03 | Incident queue | ![](03-incidents-list.png) |
| 04 | Incident Command for an incident that **failed on the LLM step** (expired Bedrock key): blocks 1–4 incl. "Red ↔ Blue Engagement & Draft PR" | ![](04-incident-command-failed-no-llm.png) |
| 05 | Admin: Bedrock provider form; the default-model select is filled from the region's inference profiles | ![](05-admin-bedrock-profiles.png) |
| 06 | Admin: inline **Update key** for a short-lived bearer token | ![](06-admin-update-key.png) |
| 07 | Admin: live **Test Connection** against Bedrock returns `HTTP 403 · {"Message":"Bearer Token has expired"}` | ![](07-admin-test-connection-live.png) |
| 08 | Overview: Bad Patch Bench card after the real run | ![](08-overview-bench.png) |
| 09 | Revamped Overview (Monochrome Zinc, +27% scale, 3-col strip, collapsed bench) | ![](09-ui-overview.png) |
| 10 | Revamped Incident Command (single priority notice slot, quiet metadata rail, 3 tabs) | ![](10-ui-incidents-and-command.png) |
| 11 | Revamped Approvals inbox | ![](11-ui-approvals.png) |
| 12 | Revamped Signal Sources after OSV import (`GHSA-jf85-cpcp-j695` → `minibank-mobile`) | ![](12-ui-signal-sources.png) |
| 13 | Revamped Admin Portal (`/admin`) | ![](13-ui-admin.png) |
| 14 | 3D Virtual Office synced with live incident activity + `OfficeInspectorPanel` timeline | ![](14-office-3d-synced.png) |

## 8. Manual check for the reviewer (real Bedrock + Docker)

1. Admin → Bedrock provider → **Update key** (fresh token) → pick a model → **Test Connection**. You should see `Connected: '<model>' answered a live test request.`
2. Signal Sources → import the `minibank-mobile` lodash advisory. The incident runs Exploit → Engagement.
3. Incident Command block 4 shows each round, including which variant won if round 1 was bypassed.
4. The Trust Report shows 7 passing gates. `changeClass` is `stateless` (lodash upgrade) or lists its reasons. The autonomy level is **3** ("no level-2 policy"). The incident then goes `awaiting_approval` → Draft PR.
5. Change a worktree file by hand after grading, then approve. The approval must be refused by G7.

## 9. Known limits / follow-ups

- The real-LLM e2e (steps 1–5 above) has not been run on this branch yet. It is blocked on a fresh Bedrock token.
- Bench run status is kept in process memory. A backend restart during a run (e.g. `tsx watch` reloading) drops the run without recording a failure, so the card falls back to "no completed run". Completed runs are persisted. The interrupted run also leaves its git worktree under `backend/fixtures/.antflow-worktrees/`, which vitest then picks up (remove it with `git worktree remove`). The fix is to exclude that directory in the backend vitest config and clean up orphans on startup.
- The inference profile catalog only covers `ap-southeast-1`. Other regions fall back to free-text model IDs.
- P3 (Shield Gateway, canary + rollback, level-2 policy) is not part of this PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
