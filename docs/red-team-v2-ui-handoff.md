# Red Team v2 — Backend Flow & UI/UX Handoff

Audience: the UI/UX designer and frontend engineer redesigning AntFlow's screens for the new red-team
backend. You do not need to read backend code. This document explains what the system does, what
objects exist, which states they move through, what the API serves today, and what each screen
should show.

Source of truth for intent: [`red-team-engine-design.md`](red-team-engine-design.md) (the approved
spec). This document was written against `feature/red-team-v2` on 2026-11-30 and **updated on
2026-12-01** after the completion plan (phases 0–8, PR #42): the deterministic differential oracle
was replaced by the `arbiter-judge` (§5), campaigns run on whole multi-service systems, and the
engineer features in §9 plus the Campaigns / Playbooks screens are built. §5 and §9–§12 were
rewritten; the other sections were corrected where they named removed pieces (Trust Gate, held-out
variants, invariant operationalization).

---

## 1. The one-minute mental model

Before: "8 AI workers, each does its step in order, Recon's guesses become incidents."

Now:

1. Something **triggers** a red-team run on one onboarded repo (**target**): a security audit, a
   new CVE advisory, or suspicious live traffic.
2. That run is a **Campaign**. Inside it, an orchestrator agent (`red-lead`) **spawns specialist
   agents** that read the code graph, get test identities, form attack hypotheses and try real HTTP
   attacks against a sandboxed copy of the app. Everything they do is written to a shared
   **blackboard**.
3. When an agent believes it found a bug, it submits a **Candidate**. A deterministic judge (the
   **Arbiter**, not an AI) re-runs the attack on a fresh sandbox together with **controls** (for
   example "same request as the real owner", "same request with no login"). Only if the attack works
   *and* every control fails is it **confirmed**.
4. Only confirmed candidates become **Incidents**. Incidents go to the Blue team (AI patch +
   regression test), are re-attacked, canary-tested in staging, and end as a **Draft PR that a human
   must approve**. Nothing auto-merges or touches production.
5. Humans steer quality: they declare **business invariants**, mark findings true/false positive,
   report **missed bugs**, review **VEX** statements, and approve **skill upgrades** the agents
   propose for themselves.

Key principle to make visible in the UI: **"AI decides what to try, code decides what counts, a
human decides what ships."**

---

## 2. Glossary (every object the UI will show)

| Object | What it is | Where it lives |
| :--- | :--- | :--- |
| **Target** | An onboarded Git repo + its pipeline YAML + vaulted sandbox `.env`. The only way a target exists. | Repositories page |
| **Code graph** | AST map of the target: HTTP entrypoints, sinks, guards, attack paths, cross-service links. Input to every campaign. | Repo card stats, Knowledge Graph view |
| **Worker** (8, fixed) | An accountable identity: owner human, model, IAM grants, lifecycle. **Governance unit.** Never created/deleted by users. | Response Team |
| **Agent** (18 definitions) | A runtime session **spawned under a worker**, using that worker's model and permissions. **Execution unit.** Many per campaign. | Campaign view (today: blackboard notes only) |
| **Signal** | What starts work: Audit (manual/scheduled), Advisory (OSV/CVE), Runtime (traffic anomaly). | Signal Sources |
| **Campaign** | One red-team run on one target. Has status, step budget, playbook coverage, blackboard, candidates. | Today: inside the repo "Pipeline & .env" modal |
| **Playbook** | A versioned attack methodology (e.g. OWASP API1 BOLA). Code decides which ones *must* run on a target; each expands into **cells**. | Campaign view (coverage list) |
| **Cell** | One concrete test case of a playbook (e.g. route × principal × object). Must end with an evidenced outcome. | Campaign view |
| **Test principal** | A test identity an agent acquired *by itself* (signed up, logged in, minted/signed a token). Shown only as a placeholder like `{{principal:partner_acme}}` — never the credential. | Blackboard notes |
| **Hypothesis** | An attack idea the `threat-modeler` agent formed from the code (any CWE). Becomes a dynamic cell of the `open-hunt` playbook. | Blackboard notes / coverage |
| **Blackboard entry** | A note on the campaign's shared board: `note`, `hypothesis`, `probe_result`, `hint`, `escalation`, `human_hint`. Includes per-agent run digests and the final scope report. | Campaign view |
| **Candidate** | A claimed finding submitted for Arbiter judgment: exploit scenario + oracle + controls. | Campaign view |
| **Arbiter / arbiter-judge** | The worker and its judge agent. Confirms a candidate only in a judge session on a fresh system instance, citing requests it recorded itself (§5). | Judge session per candidate (verdict, reasoning, cited requests) |
| **System** | Repos that run together (microservices); a campaign attacks the whole system. Findings carry entry service, exposure and fix repo. | Repositories (system badge), campaign header, incident Finding scope |
| **Incident** | A confirmed issue moving through containment → fix → staging canary → approval → Draft PR. | Incidents, Incident Command |
| **Finding** | The vulnerability record inside an incident, with its own fix lifecycle. | Incident Command |
| **VEX statement** | For advisories: "this CVE does / does not affect this target, because …", with evidence. Exportable as OpenVEX. | Signal Sources (VEX panel) |
| **Business invariant** | A rule written in plain language by a human ("a wallet balance never goes negative"), passed verbatim to hunters and the judge. | Target settings |
| **Finding feedback** | Human verdict on an incident: true positive / false positive / accepted risk / duplicate. | Incident view |
| **Missed bug** | A bug a human found that the campaigns missed; feeds agent self-improvement. | Target settings |
| **Skill version** | A proposed upgrade to an agent's knowledge pack, written by an improver agent; must pass regression and human approval. | Approvals |
| **Approval request** | Human gate for risky actions (push branch, open PR, apply patch, approve containment). | Approvals |

---

## 3. End-to-end flow

```text
                ┌─────────────── SIGNALS ───────────────┐
  Flow B Audit  │ Flow A Advisory (OSV/CVE)  │ Flow C Runtime traffic anomaly
  (manual or    │                            │
   schedule)    │ Advisory chain (§6):       │ Triage worker classifies anomaly
       │        │ installed? → called? →     │ → hypothesis → Incident(runtime)
       │        │ triggerable?               │          │
       │        │   │ no → VEX statement     │          │
       ▼        │   ▼ yes                    │          ▼
  ┌──────────────────────────── CAMPAIGN (kind: audit | advisory | runtime) ─────────────┐
  │ red-lead plans; code forces every applicable playbook to run                          │
  │   surface-mapper ─ inventory of routes/objects                                        │
  │   identity-provisioner ─ acquires test principals itself                              │
  │   threat-modeler ─ any-CWE hypotheses (audit only, open-hunt)                         │
  │   hunters per playbook ─ authz-prober · state-race-hunter · open-hunter · path-verifier│
  │   exploit-author ─ minimal PoC                                                        │
  │ all activity → BLACKBOARD          claimed bug → CANDIDATE                            │
  └───────────────────────────────────────────┬──────────────────────────────────────────┘
                                              ▼
                         ARBITER: fresh sandbox, exploit + derived controls
                          confirmed │                     │ rejected / needs evidence
                                    ▼                     ▼
                       INCIDENT (one per confirmed)   stays on blackboard
                                    │
         Containment proposal (always waits for human approval, ≤ 7 days)
                                    │
         Blue engagement: root-cause-analyst → patch-author → regression-writer
           re-attacked by patch-breaker; checks: repo tests → judge `patch` session → integrity
           Security Gatekeeper review (can only make it stricter)
                                    │
         Staging canary (never production)
                                    │
         Human approval → Draft PR  →  human merges → resolved
```

### 3.1 Which playbooks run for which campaign kind

| Playbook | Basis | Runs on | Hunter agent | What it tests |
| :--- | :--- | :--- | :--- | :--- |
| `api1-bola` | OWASP API1:2023 | Any kind, when the graph has guarded routes with id-like params | `authz-prober` | User A reads/modifies user B's object |
| `api6-flow-race` | OWASP API6:2023, CWE-362 | Any kind, when the graph has state-changing flows | `state-race-hunter` | Concurrent requests → double credit/refund |
| `open-hunt` | CWE, ASVS, WSTG | `audit` | `open-hunter` (cells come from `threat-modeler` hypotheses, max 40) | Anything the threat model suggests (injection, SSRF, missing auth, …) |
| `advisory-verify` | OSV/CVE/OpenVEX | `advisory` | `path-verifier` | Is this CVE exploitable through the app's real entrypoint? |
| `hypothesis-verify` | WSTG, CWE | `runtime` | `path-verifier` | Does the suspicious traffic pattern really exploit the code? |

"Coverage is mandatory, creativity is not": code refuses to close a campaign as clean while an
applicable playbook has unevidenced cells. Inside that, `red-lead` chooses order, depth and extras.

---

## 4. Campaign lifecycle in detail

### 4.1 Statuses

| Status | Meaning | Suggested UI semantics |
| :--- | :--- | :--- |
| `planning` | red-lead is choosing playbooks/budget | neutral, spinner |
| `running` | agents are working | live/active |
| `awaiting_confirmation` | candidates are with the Arbiter | amber |
| `closed_confirmed` | ≥ 1 candidate confirmed → incident(s) opened | red (real finding) |
| `closed_clean` | every applicable cell has negative evidence, nothing confirmed | green |
| `closed_inconclusive` | nothing confirmed, **but** some cells were never evidenced or were blocked | grey/amber — **must not look like green** |
| `failed` | the run broke (e.g. provider rate limit) | red outline, show error |
| `cancelled` | stopped | grey |

Design rule: `closed_inconclusive` and `closed_clean` must be visually distinct. "We couldn't get
past the login" is an honest result, not a clean bill of health. This distinction is a core trust
feature of the product.

### 4.2 Step-by-step (what the user would watch)

1. **Brief** — orchestrator posts the campaign brief: target, applicable playbooks, cell counts,
   whether any test identity exists yet.
2. **Surface mapping** — `surface-mapper` posts the route/object/guard inventory.
3. **Identity acquisition** — `identity-provisioner` reads the auth code and registers a
   *principal recipe* (http signup/login, env header, JWT mint with a sandbox secret, HMAC signing).
   The recipe is live-verified (works with the credential, rejected without) before others may use
   it. Blackboard shows e.g. "registered `{{principal:partner_attacker}}`".
4. **Threat modeling** (audit only) — `threat-modeler` registers hypotheses ("CWE-918 SSRF in
   webhook preview, file X line Y"). Each becomes an `open-hunt` cell.
5. **Hunting** — per playbook, the hunter probes the exploration sandbox and records a result per
   cell (§4.3). Unexpected responses go to the blackboard.
6. **Candidate** — `exploit-author` builds a minimal PoC; the candidate goes to the Arbiter (§5).
7. **Escalations** — if a playbook is still uncovered, the orchestrator re-runs hunters; agent
   failures are posted as `escalation` entries.
8. **Agent run digests** — after every agent run, a note: model, steps, why it stopped, tokens,
   tool-call tally, refused/failed calls, the agent's own summary.
9. **Scope report** — final note: identities acquired, HTTP entrypoints touched vs never touched,
   per-playbook evidenced cells (negative / blocked / n/a / candidate), hypotheses by CWE.
10. **Close** — status set by the rules above.

Budget: each campaign has `budgetStepsUsed / budgetStepsMax` (default 400 agent steps). Show it as a
meter.

### 4.3 Cell outcomes (honesty rules enforced by code)

| Outcome | Meaning | Accepted only if |
| :--- | :--- | :--- |
| `probed_negative` | Attack tried, didn't work | Real probes reached the route past auth |
| `candidate_submitted` | Looked exploitable → sent to Arbiter | Linked candidate exists |
| `blocked` | Couldn't get past a guard (no identity/signature) | — but it **prevents** `closed_clean` |
| `not_applicable` | Cell doesn't apply to this route | Someone got past the guard and saw what the route does |

A hunter's word alone never counts; the orchestrator checks evidence against the probes it saw.

### 4.4 Candidate statuses

`submitted` → `confirmed` (→ incident linked) | `rejected` (with reason) | `needs_more_evidence`.
`confidence: lower` = Red wrote its own oracle with no playbook/invariant backing; show a badge.

---

## 5. Arbiter: what "confirmed" means (worth a dedicated visual)

Only the **arbiter-judge** (an LLM agent owned by the Arbiter worker) confirms. Red's candidate is a
claim, never evidence. For each candidate (at most 5 per campaign):

1. The harness boots a **fresh instance of the whole system** (every member, new internal network);
   the hunters' exploration instance is never reused.
2. The judge sees only the claim (title, class, entry service, PoC requests, claimed effect, owner
   principal), the playbook's criteria and the business invariants. It never sees Red's notes or
   blackboard.
3. Every request the judge sends is recorded with a `requestId` and labelled `poc_replay`, `control`
   or `observe`. Every judge tool call goes through the runtime IAM gate and is audited.
4. Verdict `confirmed` (or `fixed` for a patch session) is accepted only if it cites at least one
   recorded `poc_replay` **and** one recorded `control` from this session; otherwise code downgrades
   it to `needs_more_evidence` (shown as "downgraded" on the session).
5. With `confirmed`, the judge also writes measured impact facts (auth required, exposed field
   classes, affected routes/services, what it enables); severity is computed from those facts.

Example, BOLA on `GET /wallets/:id`:

| Request (purpose) | Returned | Shows |
| :--- | :--- | :--- |
| A's token, B's wallet (`poc_replay`) | 200 with B's data | A can read B's wallet |
| A's token, A's own wallet (`control`) | 200 | the route isn't simply broken |
| no token, B's wallet (`control`) | 401 | the route isn't public by design |

Suggested UI (built in phase 7 as a first version): per candidate, the judge session with verdict,
reasoning, "downgraded" flag and the cited requests, each with its purpose chip and response
status. Patch sessions (`fixed` / `not_fixed`) appear on the incident's verification report.

---

## 6. Advisory chain and VEX (Flow A)

Never "here's a CVE, go find it". Four steps, each with evidence and an early exit:

| Step | Question | Exit → VEX status |
| :--- | :--- | :--- |
| 1 | Is the vulnerable package version installed? (lockfile) | `not_present` |
| 2 | Is the vulnerable function reachable from an entrypoint? (code graph) | `present_not_reachable` |
| 3 | Can app input satisfy the trigger? (upstream fix-commit diff + `advisory-analyst`) | `reachable_not_triggerable` |
| 4 | Exploitable through the real app? (advisory campaign + Arbiter) | `exploitable` → Incident |

- One VEX statement per (target, advisory). Unreviewed negatives export as `under_investigation`.
- Humans review a statement (`POST /vex/:id/review`) and export OpenVEX (`GET /vex/export`).
- Suggested UI: a horizontal 4-step chain per advisory × target, the exit step highlighted, evidence
  expandable, review button.

---

## 7. Incident lifecycle (after confirmation)

Incident status (`incident.status`):

```text
received → triaging → exploiting → contained_remediating ⇄ rolling_out
                │           │              │
                │           │              ├→ awaiting_approval → pr_opened → resolved
                │           │              └→ escalated
                │           ├→ not_exploitable | inconclusive      (terminal)
                ├→ not_affected | not_reachable | unsupported_runtime (terminal)
   any → failed | cancelled
```

Finding status (inside an incident): `confirmed → engaging → verified → rolling_out → published →
merged`, with `reverted`, `escalated`, `rejected` side exits.

Incident `source`: `audit` | `cve` | `runtime` — show it as a chip (which signal started it).

What happens in each phase:

- **Containment** — Containment Officer proposes a temporary block rule from a human-signed
  playbook. Always `pending_approval` until a human approves; expires within 7 days; lifted by an
  org admin or when the incident resolves.
- **Blue engagement** — `root-cause-analyst` explains and picks the repo to fix (a system member),
  `patch-author` fixes on an isolated worktree, `regression-writer` adds a test encoding **both** the
  PoC and the control. Red re-attacks with `patch-breaker`. Three checks grade each patch: the fix
  repo's tests, an arbiter-judge `patch` session on a fresh system with the patched member (replays
  the PoC plus variants it chooses; Blue never sees them), and diff integrity. Security Gatekeeper's
  review can only make autonomy stricter.
- **Staging canary** — the patch runs as a candidate replica beside stable in local Docker; a fail
  escalates, a pass proceeds. Rollback never lifts containment.
- **Publish** — push/PR require human approval (Approvals page). Output is a Draft PR. A human
  merges.

Live data: incidents stream events (`GET /incidents/:id/events`). Useful event types:
`NODE_STARTED`, `AGENT_ATTEMPT_TRACE` (payload: agent name, `workerId`, model, steps),
`IMPACT_ORACLE_FROZEN`, `CONTAINMENT_ACTIVATED/LIFTED/EXPIRED`, `ROLLOUT_STEP_PASSED`,
`DRAFT_PR_AUTO_OPENED`, `PR_MERGED`, `FINDING_FEEDBACK_RECORDED`, `COST_RECORDED`.

---

## 8. Workers vs agents (how to present the team)

The 8 workers stay. They are **who is accountable**; agents are **what runs**. Every agent declares
an `owner_worker`, runs on that worker's model, and every tool call is IAM-checked against that
worker's grants. Editing an agent file can never grant new power.

| Worker | Agents it owns | When they run |
| :--- | :--- | :--- |
| Recon & Threat Modeler | `red-lead` (orchestrator), `surface-mapper`, `threat-modeler` | campaign |
| Red Team Operator | `identity-provisioner`, `authz-prober`, `state-race-hunter`, `open-hunter`, `path-verifier`, `exploit-author`, `patch-breaker`, `skill-improver` | campaign; engagement; self-improvement |
| Blue Team Engineer | `root-cause-analyst`, `patch-author`, `regression-writer`, `patch-strategy-improver` | engagement; self-improvement |
| Threat Intel Analyst | `advisory-analyst` | advisory chain step 3 |
| Triage & Hunt Analyst | (no spawned agents; classifies runtime anomalies) | Flow C |
| Arbiter | `arbiter-judge` | every candidate (campaign) and every patch (engagement) |
| Containment Officer | (proposes containment) | after confirmation |
| Security Gatekeeper | (advisory patch review) | before publish |

Every agent runs on its owner worker's model and declares only an `effort` (`low`/`medium`/`high`/
`xhigh`/`max`). If an org admin pinned an effort on the worker's model, that is a ceiling the agent
cannot exceed. Workers likewise show a default `effort` (Arbiter shows `deterministic`).

UI implications:
- Response Team cards = workers. Inside a worker profile, list **"Agents under this worker"**.
- In a campaign, render agents as a **tree under red-lead**, each node tagged with its owner worker
  (color/avatar of the worker), model, steps, tokens, stop reason, refused calls.
- 3D Office: the worker avatar is "busy" whenever any of its agents runs, with a speech bubble naming
  the agent and its current action (e.g. "identity-provisioner: signing HMAC requests").

---

## 9. Engineer-in-the-loop features (built)

"Engineer" = role `org_admin` or `security_engineer`.

| Feature | User action | API |
| :--- | :--- | :--- |
| Live steering | Pause / resume / stop a campaign, stop one agent kind, send a hint red-lead reads next turn | `POST /campaigns/:id/{pause,resume,stop,hints}`, `POST /campaigns/:id/agents/:agent/stop` |
| Business invariants | Declare a plain-language sentence; it is passed verbatim to hunters and the judge. Delete. | `GET/POST /targets/:id/invariants`, `DELETE /invariants/:id` |
| Rules of engagement | Per repo: in/out-of-scope routes, requests/minute, intensity, fallback test accounts (env var names only) | `GET/PUT /targets/:id/rules-of-engagement` |
| Finding feedback | true positive / false positive / accepted risk / duplicate + reason. A false positive proposes a suppression rule. | `GET/POST /incidents/:id/feedback` |
| Suppression rules | Activated by a second engineer; revoke | `GET /suppression-rules`, `POST /suppression-rules/:id/revoke` |
| Missed bugs | Report a bug the system missed (feeds `skill-improver`) | `GET/POST /targets/:id/missed-bugs` |
| Playbook versions | Propose an edit of a playbook's markdown; a second engineer activates it. Regression: not available. | `GET /playbooks`, `POST /playbooks/:id/versions` |
| Skill versions | Review an improver's proposal (trigger `finding_confirmed` / `judge_bypass` / `missed_bug`). Activation still needs a passed regression, which has no runner today. | `GET /skill-versions?status=`, `POST /skill-versions/:id/{regression,approve,reject}` |
| Four-eyes activation | Pending requests for suppression rules, skill and playbook versions; a human cannot decide their own | `GET /activation-requests`, `POST /activation-requests/:id/decide` |
| Systems | See which repos form one system; `org_admin` overrides grouping; per-repo system `.env` overlay (write-only) | `GET /systems`, `PUT /systems/overrides`, `PUT /targets/:id/config` (`systemEnvText`) |
| VEX review/export | §6 | `GET /vex`, `GET /vex/export`, `POST /vex/:id/review` |

Roles: `org_admin`, `approver`, `security_engineer`, `member` (`org_admin` assigns roles via
`/api/v1/auth/members`).

---

## 10. State/enum reference

| Enum | Values |
| :--- | :--- |
| Campaign kind | `audit`, `advisory`, `runtime` |
| Campaign status | `planning`, `running`, `awaiting_confirmation`, `closed_confirmed`, `closed_clean`, `closed_inconclusive`, `failed`, `cancelled` |
| Campaign control | `run`, `paused`, `stop_requested` |
| Judge purpose / verdict | `candidate`: `confirmed`, `rejected`, `needs_more_evidence`; `patch`: `fixed`, `not_fixed`, `needs_more_evidence` |
| Judge request purpose | `poc_replay`, `control`, `observe` |
| Verification check | `tests`, `judge_fixed`, `integrity` (old reports: `G1`–`G7`) |
| Activation request | kind `suppression_rule`, `skill_version`, `playbook_version`; status `pending`, `approved`, `rejected`, `expired`, `consumed` |
| Suppression rule status | `proposed`, `active`, `rejected`, `revoked` |
| Playbook version status | `proposed`, `active`, `superseded`, `rejected` |
| Playbook run status | `pending`, `running`, `done` (+ `cellsRun / cellsGenerated`) |
| Cell outcome | `probed_negative`, `candidate_submitted`, `blocked`, `not_applicable` |
| Candidate status | `submitted`, `confirmed`, `rejected`, `needs_more_evidence` |
| Candidate confidence | `standard`, `lower` |
| Control derivation | `owner_principal`, `anonymous_principal`, `sequential_replay`, `benign_replay`, `custom` |
| Blackboard kind | `note`, `hypothesis`, `probe_result`, `hint`, `escalation`, `human_hint` |
| Audit run status | `running`, `completed`, `inconclusive`, `failed`, `unsupported_runtime` (trigger `manual`, `scheduled`, `runtime`, `watchdog`) |
| Incident source | `cve`, `audit`, `runtime` |
| Incident status | see §7 |
| Finding status | `confirmed`, `engaging`, `verified`, `rolling_out`, `reverted`, `published`, `merged`, `escalated`, `rejected` |
| VEX status | `not_present`, `present_not_reachable`, `reachable_not_triggerable`, `exploitable`, `under_investigation` |
| Feedback verdict | `true_positive`, `false_positive`, `accepted_risk`, `duplicate` |
| Skill version status | `proposed`, `approved`, `rejected`, `superseded` |
| Agent / worker effort | `low`, `medium`, `high`, `xhigh`, `max` (worker telemetry adds `deterministic` for the Arbiter) |

---

## 11. API available today, per screen

All under `/api/v1/security` unless noted; Bearer auth; responses are secret-redacted.

| Screen | Endpoints |
| :--- | :--- |
| Repositories / target detail | `GET /targets`, `GET /targets/:id`, `POST /targets/onboard`, `GET/PUT /targets/:id/config`, `POST /targets/:id/resync`, `GET /targets/:id/code-graph`, `GET/POST /targets/:id/audit-schedule`, `DELETE /targets/:id` |
| Campaigns | `GET /campaigns?kind=&limit=` (org-wide), `GET /targets/:id/campaigns`, `GET /campaigns/:id` → campaign + entries + candidates + agentRuns + principals + hypotheses + judgeSessions; steering §9; `GET /agent-costs` |
| Playbooks & agents | `GET /playbooks`, `GET /agents`, `POST /playbooks/:id/versions` |
| Systems | `GET /systems`, `GET /systems/:id`, `PUT /systems/overrides` |
| Audits (Signal Sources) | `POST /audits`, `GET /audits`, `GET /audits/:id` |
| Advisories / VEX | `GET/POST /advisories`, `GET /watchdog/*`, `GET /vex`, `GET /vex/export`, `POST /vex/:id/review` |
| Incidents | `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/events` (stream), `/cost`, `/metrics`, `/containment`, `/rollouts`, `/feedback`, `POST /incidents/:id/{close,rerun,publish,feedback}` |
| Approvals | `GET /approvals`, `POST /approvals/:id/decision`, `GET /containment/pending`, `POST /containment/:id/decision`, `GET /activation-requests`, `POST /activation-requests/:id/decide`, `GET /suppression-rules` |
| Skill versions | §9 |
| Response Team | `/api/v1/workers` (`GET /`, `GET/PATCH /:workerId`, grants, JD versions, lifecycle) |
| LLM providers (admin) | `/api/v1/integrations/llm/providers*` |

---

## 12. Gaps the UI must know about

### 12.1 Resolved since 2026-11-30

Org-wide campaign list, structured principals / hypotheses / agent runs / judge sessions, the
agent/playbook catalog, per-agent cost (judge and failed runs included), the campaign ↔ audit run
link (`audit_runs.campaign_id`), live steering, playbooks `api5-bfla` / `api3-bopla` /
`api2-broken-auth`, measured severity, playbook version management, `security_engineer` and four-eyes
activation, the rules-of-engagement editor, and a grey-box tier (T2: `language: other` +
`sandboxBuild.baseImage`, surface from OpenAPI or crawl).

### 12.2 Still not built

- Live updates are polling only (the campaign view polls every 4 s while active); no stream.
- The agent tree lists finished agent runs only; a running agent appears once it ends.
- Agents `impact-analyst`, `input-parser-hunter`, `logic-hunter` from the spec.
- Regression runners: skill versions cannot be activated; playbook versions show "regression: not
  available".
- Benchmarks (the in-repo benchmark was removed).

### 12.3 Built but not in the original spec (do design for these)

- `identity-provisioner` (self-acquired test identities), `threat-modeler` + `open-hunt`
  (any-CWE hunting), `path-verifier`, `patch-breaker`.
- Per-agent run digests and the scope report on the blackboard.
- `closed_inconclusive` campaign status; focused runtime campaigns started by Flow C and the threat
  watchdog.

### 12.4 UI defects from 2026-11-30

- Fixed in phase 7: campaign view buried in the repo modal (now its own route); per-agent cost on
  Response Team (`WorkerAgentCostsPanel`); incident verification report and telemetry schema.
- Not re-checked in phase 7: Response Team "Standby · 0 runs" status for workers whose agents run
  inside campaigns; 3D Office following only incidents and ignoring `AGENT_ATTEMPT_TRACE`; stale
  worker descriptions.

---

## 13. Recommended information architecture

```text
Sidebar
├── Overview          KPIs: active campaigns, confirmed findings, inconclusive rate, MTTR, cost
├── Campaigns   [NEW] all campaigns, filter by target/kind/status → Campaign detail
├── Incidents         confirmed issues only → Incident Command
├── Signal Sources    audits (start/schedule), advisories + VEX chain, runtime anomalies
├── Repositories      targets → Target detail (tabs: Overview · Code graph · Campaigns ·
│                     Invariants · Missed bugs · Pipeline & .env)
├── Approvals         PR/push gates, containment, skill versions
├── Policies
├── Response Team     8 workers → profile incl. "Agents under this worker"
├── Fleet Graph / 3D Office
└── Settings / Admin  LLM providers & models
```

### 13.1 Campaign detail (the new centerpiece)

- **Header**: target, kind chip, status (with the clean vs inconclusive distinction), started/closed,
  step budget meter, tokens/cost, link to audit run / incident(s).
- **Agent tree**: `red-lead` → spawned agents, each with owner-worker avatar, model, steps, stop
  reason, tokens, refused calls (expandable). Failed agents (e.g. rate limit) clearly marked.
- **Playbook coverage**: one row per playbook: `cellsRun/cellsGenerated`, outcome breakdown
  (negative / blocked / n/a / candidate), expandable cell grid with evidence text.
- **Identities**: acquired test principals as placeholders + how they were obtained (no secrets).
- **Hypotheses**: list with CWE, location, linked cell and outcome.
- **Candidates**: title, class, severity, confidence badge, status, proof table (§5), link to incident.
- **Scope report**: entrypoints touched vs never touched (this is how a reviewer sees blind spots).
- **Blackboard timeline**: filterable by agent / kind / playbook.

### 13.2 Design principles for this product

1. **Evidence over claims** — every verdict links to the requests/controls that produced it.
2. **Honest negatives** — inconclusive, blocked and failed are first-class states, never hidden or
   colored like success.
3. **Human gate is visible** — anything that will touch code or traffic shows who must approve.
4. **Secrets never render** — credentials appear only as `{{principal:name}}`; API keys and `.env`
   values show as masked hints.
5. **Workers accountable, agents ephemeral** — always show which worker an agent acted for.
