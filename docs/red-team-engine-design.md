# Red Team Engine — Orchestrated, Playbook-Driven, Engineer-Tunable

Status: **design of record** (approved 2026-11-29; §14 multi-service systems + LLM judge approved
2026-11-30). Owner: core team. What is actually built, and what is not yet, is tracked in
`AGENTS.md` §8 and the plan `docs/plans/2026-11-30-red-team-v2-completion-plan.md`; this document
describes the target design only. History of earlier drafts lives in git.

Where code still differs from this design (until §14.12 step 4 lands): the Arbiter is a
deterministic differential oracle (`roles/arbiter/differentialOracle.ts`, `controlDerivation.ts`,
`invariants.ts`) and patches are verified by Trust Gate G1–G7 (`trustGate.ts`, held-out variants).

---

## 1. Why

The single-loop Recon → Red flow had Red write **both** the exploit and the oracle, so Red graded
its own exam: a "request 0 returns 200" check could pass as proof, guard *names* were taken as
guards that actually reject, hypotheses were "grounded" only by the cited files existing, and all
end-to-end evidence was on code the team wrote. This design fixes that by separating who tries
(Red), who judges (an independent Arbiter on harness-recorded evidence) and who ships (a human),
and by measuring discovery on code the team did not write (§11).

## 2. Principles

1. **LLM decides what to try; an independent LLM judge decides what counts, only on evidence the
   harness itself recorded; a human decides what ships.**
2. **Methodology over prompting.** Red runs versioned *playbooks* derived from industry standards
   (OWASP API Security Top 10 2023, OWASP WSTG), not "look at the code and find bugs".
3. **Deterministic for scoping, not for discovering.** Graph and matrices give coverage and scope;
   the LLM instantiates and goes beyond them.
4. **Every claim is measured on code we did not write.**
5. **The customer's security engineers tune the system**, and every tuning is itself measured.
6. **Governance is unchanged**: worker-first identity, IAM per tool call, sandbox only, human gate
   before any PR, no production access.
7. **No rule is hard-coded where the LLM can reason instead.** Code fixes only *what counts as
   proof* (recorded evidence, a discriminating control); it never fixes what a check says about a
   specific app. Inputs are only the signal (OSV/audit/runtime) and the code graph; the LLM
   hypothesizes any CWE and acquires test identities itself. Playbooks are a floor, not a ceiling.

## 3. Architecture

```text
 Signals (CVE / audit / runtime)
          │
          ▼
 ┌──────────────────────── Red Lead (orchestrator agent) ───────────────────────┐
 │ reads campaign blackboard + tool results; decides spawn_agent / stop /       │
 │ escalate. Hard limits enforced in code: budget, parallelism, roles allowed   │
 │ per phase, termination, rules of engagement. MUST run every playbook whose   │
 │ applies_when matches (§3.1); free to choose order, depth and extra agents.   │
 └───────┬──────────────────────────────────────────────────────────────────────┘
         ▼
 threat-modeler · surface-mapper · identity-provisioner → authz-prober · state-race-hunter ·
 open-hunter · path-verifier · advisory-analyst → exploit-author
         │                    (shared campaign blackboard)
         ▼
 ┌──── arbiter-judge (LLM, independent of Red; §7) ───────────────┐
 │ replays the PoC + its own controls on a fresh system; rules     │
 │ only on harness-recorded requests · invariants · rules of eng.  │
 └──────────────────────────────┬─────────────────────────────────┘
                                ▼
   Confirmed finding → Incident → Blue team → tests + judge "fixed" + canary → human → Draft PR

 The unit under test is a **system**: one or more onboarded services that call each other (§14).
```

### 3.1 Campaigns are the unit of red work

- A **Campaign** (`audit`, `advisory`, `runtime`) is the red-team run against one system (§14; a
  repo with no links is a system of one).
- Hypotheses, probes and partial results live on the campaign blackboard.
- **Only Arbiter-confirmed findings become Incidents.**
- Advisory campaigns that end in `not_present` / `not_reachable` / `not_triggerable` produce a
  **VEX statement** instead of an incident (§6).
- **Coverage is mandatory, creativity is not.** `red-lead` must run every playbook whose
  `applies_when` matches the code graph; code will not let the campaign close `closed_clean` while
  an applicable playbook never ran, or when every cell was refused at the auth layer
  (`closed_inconclusive`). Within that, `red-lead` freely chooses order, depth and extra agents.

### 3.2 Sandbox instance lifecycle

| Lifetime | Used for | State | Reset |
| :--- | :--- | :--- | :--- |
| **Exploration instance** | Playbook cells, `techniques`, live route/principal discovery. In system mode: all members booted once on one internal network (§14.4) | May drift across one campaign | Torn down at campaign end |
| **Judge instance** | One candidate's whole judge session (PoC replay + every control the judge chooses) | Starts clean | **Fresh boot per candidate**; not rebooted between the judge's own requests |

A finding is never confirmed on the exploration instance. Readiness: every member's health path
must answer before the first probe; a member that never becomes healthy fails the instance with its
redacted log tail.

### 3.3 Agents and the 8 workers

The 8 workers remain the accountable, IAM-scoped identities. Agents are **runtime sessions owned by
a worker**; every session records `RuntimeEvent`s against that `workerId`, which is never aliased to
an agent session. Files: `backend/src/workforce/agents/{red,blue}/*.md`.

| Agent | Team | Owner worker | Job |
| :--- | :--- | :--- | :--- |
| `red-lead` | red | Recon & Threat Modeler | Plan and drive the campaign; must cover every applicable playbook |
| `threat-modeler` | red | Recon & Threat Modeler | Open-hunt hypotheses (any CWE) from the code graph |
| `surface-mapper` | red | Recon & Threat Modeler | Graph + live route discovery; object inventory |
| `identity-provisioner` | red | Red Team Operator | Acquire test principals via the app's real flows (signup, JWT mint, HMAC sign from env); falls back to engineer-declared accounts |
| `authz-prober` | red | Red Team Operator | Authorization playbooks (BOLA, BFLA, broken auth) |
| `state-race-hunter` | red | Red Team Operator | Race / business-flow abuse |
| `open-hunter` | red | Red Team Operator | Verify `threat-modeler` hypotheses beyond the playbook floor |
| `path-verifier` | red | Red Team Operator | Confirm an ambiguous graph path experimentally |
| `advisory-analyst` | red | Threat Intel Analyst | Advisory + upstream fix diff → trigger conditions (§6) |
| `exploit-author` | red | Red Team Operator | Minimal PoC for a candidate |
| `patch-breaker` | red | Red Team Operator | Attack a Blue patch in the engagement loop |
| `skill-improver` | red | Red Team Operator | Propose a new skill version (§10.2) |
| `arbiter-judge` | judge | Arbiter | Independent judge of every candidate and every patch (§7, §9) |
| `root-cause-analyst` | blue | Blue Team Engineer | Explain the flaw from the PoC + code; propose `fixTargetId` (§14.8) |
| `patch-author` | blue | Blue Team Engineer | Minimal fix on the worktree |
| `regression-writer` | blue | Blue Team Engineer | Test that encodes the PoC and the control |
| `patch-strategy-improver` | blue | Blue Team Engineer | Propose a new skill version (§10.2) |

`variant-adversary` and `invariant-operationalizer` are removed by §14.12 step 4. Impact analysis
(§8) is done by the judge from recorded evidence. Containment Officer and Security Gatekeeper keep
their roles (advisory reviews only).

## 4. Agent and skill definitions (markdown)

```text
backend/src/workforce/
├── agents/{red,blue}/<name>.md
├── skills/<id>/SKILL.md
├── playbooks/<id>.playbook.md     # §5
└── harness/                       # definitions/ loaders, campaign/, engagement/, IAM-gated tools
```

```markdown
---
name: authz-prober
team: red
owner_worker: Red Team Operator
effort: low                     # reasoning effort on the owner worker's model; no model names
tools: [query_code_graph, read_file_slice, sandbox_http_probe, blackboard_read, blackboard_write, submit_candidate]
skills: [owasp-deep]
playbooks: [api1-bola]
max_steps: 30
output: findingCandidateSchema  # Zod schema name; output validated
---
<system prompt>
```

Invariants:

- An agent runs on its **owner worker's model** and declares a required `effort` (`low` … `max`);
  an effort pinned on the worker's model binding caps it.
- `tools:` is a **request**, not a grant. The loader rejects any tool outside the owner worker's
  effective grants (`listEffectiveByWorker`), and every call is still IAM-gated at runtime. Editing
  markdown cannot add power. Campaign capability strings (`blackboard_read`, `blackboard_write`,
  `spawn_agent` for red-lead only, `submit_candidate`, `submit_verdict` for the judge only,
  `propose_skill_edit`) live in `platform/workers/workers.capabilities.ts`.
- Agent/skill/playbook files are Zod-validated at startup; an invalid file fails boot. Loaders use
  `resolveBackendSrcPath`, so `dist/` builds read the same files.
- Skill content is written from public standards (OWASP WSTG, API Top 10); bug-bounty-derived
  material is background only, never copied.
- `AgentRuntime` (`run(agentDef, task, tools)`) wraps `runWorkerLoop`.

## 5. Playbooks

A playbook is a versioned inspection checklist:

| Part | Content | Executed by |
| :--- | :--- | :--- |
| `basis` | Standard references (OWASP API Top 10, WSTG ids) | — |
| `applies_when` | Code-graph query selecting candidate routes/stores | code |
| `setup` | Accounts, objects, tokens needed | LLM (app-specific) |
| `matrix` | Dimensions whose cross product is the test set | code generates, LLM fills values |
| `techniques` | Tricks beyond the matrix | LLM, from skills |
| `oracle` + `control` | Plain-language criteria: what counts as a finding, and which controls rule it out | read by `arbiter-judge` (§7) |
| `impact` | What to measure once confirmed | judge, from recorded evidence (§8) |

### 5.1 Set

| Id | Basis | Status |
| :--- | :--- | :--- |
| `api1-bola` | API1:2023, WSTG-ATHZ-04 | built |
| `api6-flow-race` | API6:2023, WSTG-BUSL-07 | built |
| `advisory-verify` | OSV/CVE + upstream fix (§6) | built |
| `open-hunt` | Any CWE from `threat-modeler` hypotheses | built |
| `hypothesis-verify` | One hypothesis → candidate | built |
| `cross-service-trust` | Fleet-graph attack paths / trust gaps (§14.6) | implemented (plan 3.5) |
| `api5-bfla`, `api3-bopla`, `api2-broken-auth` | API5 / API3 / API2:2023 | planned |

### 5.2 Example: `api1-bola`

```yaml
id: api1-bola
version: 1
basis: [OWASP-API1:2023, WSTG-ATHZ-04]
applies_when:
  graph: entry_http where path has id-like param (":id", "{id}", "*Id") and guards non-empty
setup:
  principals: [user_a, user_b]          # acquired by identity-provisioner
  objects: one owned object per principal for each candidate route
matrix:
  route: <applies_when>
  principal: [owner, other_user, anonymous]
  object: [own, foreign]
techniques: [id-in-body, uuid-harvest-from-other-responses, method-swap, nested-resource]
oracle:
  finding_when: principal=other_user & object=foreign returns owner-only data or mutates it
control:
  - same request as owner          → must succeed      (route works)
  - same request as anonymous      → must be rejected  (route is not public)
impact: [access_mode(read|write), exposed_field_classes, affected_route_count]
```

### 5.3 Execution loop per playbook

1. Code evaluates `applies_when` and expands the `matrix` into cells.
2. The agent performs `setup`, fills cells and runs them through `sandbox_http_probe` on the
   exploration instance.
3. Unexpected responses go to the blackboard; the agent may explore beyond the matrix.
4. A candidate goes to `exploit-author`, then to `arbiter-judge` on a fresh judge instance.
5. Coverage (cells run / generated, playbooks run / applicable) is recorded per campaign.

## 6. Advisory entry: verification chain with VEX output

Never "here is an OSV, find the bug". Four steps, each with evidence and an early exit:

| Step | Question | Evidence | Exit status |
| :--- | :--- | :--- | :--- |
| 1 | Installed? | Lockfile + affected range (`lockfile.ts`, `osvClient.ts`) | `not_present` |
| 2 | Called? | Code graph path entry → vulnerable symbol (`dependencyReachability.ts`) | `present_not_reachable` |
| 3 | Triggerable? | **Upstream fix commit diff** gives the trigger condition; `advisory-analyst` checks whether input from the app's entry can satisfy it | `reachable_not_triggerable` |
| 4 | Exploitable? | PoC through the app's real entry, confirmed by the judge (on the target's system) | `exploitable` → `cve` Incident |

- Fix commits are fetched from OSV references via `boundedFetch` (exact-host allowlist).
- Every exit writes one VEX statement per (target, advisory) with its evidence chain
  (`vex.service.ts`, `GET /security/vex`, OpenVEX export; unreviewed negatives export as
  `under_investigation`).

## 7. Arbiter: independent LLM judge

**Agent `arbiter-judge`** (owner worker Arbiter, `effort: medium`), run once per submitted
candidate on its own judge instance (§3.2):

- **Sees**: the candidate's claim (vuln class, entry service, claimed effect, PoC requests), the
  playbook criteria, business invariants (§7.2), the fleet graph and code (read-only tools).
- **Never sees**: Red's transcript, reasoning, blackboard notes or Red's own probe results. A claim
  is a hypothesis to test, not evidence.
- **Does**: replays the PoC and runs **whatever controls it judges necessary** (same request as the
  owner, without credentials, without the payload, sequentially instead of in parallel, directly
  against the consumer service, reading another member's state…) through `sandbox_http_probe`.
- **Rules** via `submit_verdict { verdict: confirmed | rejected | needs_more_evidence, reasoning,
  evidence: [requestIds] }`.

**The one code boundary** (what stops "Red grades its own exam"):

1. Every request the judge sends is recorded by the harness with an id (request, response, service,
   timestamp; redacted).
2. A `confirmed` verdict is accepted only if it cites **at least one recorded PoC replay and at least
   one recorded control request from this judge session**; anything else is stored as
   `needs_more_evidence`.
3. The judge has no tool that writes or edits evidence. It runs on the Arbiter worker's model; the
   UI advises (does not enforce) binding it to a different model family than Red Team Operator.

Stored per finding: claim, verdict + reasoning, cited request/response pairs, judge transcript, so a
human (and a replay) can re-check it.

Accepted trade-offs: verdicts are not bit-for-bit reproducible and a judge can be wrong. Both are
measured: false-confirmation rate on bogus candidates (B3, §11) and engineer feedback verdicts
(§10 row 1).

### 7.1 What a judge must check, concretely

These worked examples are part of the judge's prompt.

**BOLA on `GET /wallets/:id`** — all three on the same fresh instance:

| # | Request | Required result | Proves |
| :--- | :--- | :--- | :--- |
| 1 (exploit) | User A, token A, `GET /wallets/{B's id}` | `200` with B's data | A can read B's wallet |
| 2 (control, owner) | User A, token A, `GET /wallets/{A's id}` | `200` with A's data | The route is not simply broken |
| 3 (control, anonymous) | No token, `GET /wallets/{B's id}` | `401`/`403` | The route is not public by design |

Without #2 a dead route passes as "BOLA"; without #3 an intentionally public route (`/v1/rates`)
passes as a vulnerability.

**Race on `POST /compensate`:**

| # | Request | Required result |
| :--- | :--- | :--- |
| 1 (exploit) | `n` parallel `POST /compensate` | balance increases by more than one refund |
| 2 (control) | Same `n` requests, sequential | balance increases by exactly one refund |

If both show the over-credit, it is an idempotency flaw, not a race: a different class that Blue
fixes differently. A race verdict should cite how many of the bursts reproduced.

General rules for a judge: "status 200" alone is never proof; a response-only claim must
discriminate between exploit and control on the same request; a PoC that also succeeds against the
patched version is not proof of the patched bug.

### 7.2 Business invariants: plain-language criteria

A security engineer declares invariants in business language in the target manifest
(`businessInvariants`), e.g. "total wallet balance is conserved across every transaction", "a user
can only read their own wallet", "one refund per order". No technical structure is required, and no
check is derived or frozen from them: the sentence is passed verbatim to `arbiter-judge` and to
hunters as a criterion. One invariant can back several playbooks. The engineer reviews judge
verdicts (§10 row 1), not derived checks.

## 8. Impact assessment

After confirmation, impact is written by the judge **from recorded evidence**, in three directions:

1. **Breadth:** routes sharing the guard, sink or lock pattern (graph query), replayed with the PoC.
2. **Depth:** what the primitive enables next (foreign-wallet read → PII; double credit →
   withdrawal).
3. **Quantification, measured not guessed:** auth required, success rate (e.g. 7/20 bursts), money
   at risk (VND delta per request × achievable rate), exposed field classes (PII detectors shared
   with the secret redactor), affected routes/users, entry exposure (public vs internal, §14.2 D3),
   TT-77 control mapping.

Severity is computed from these facts, not chosen by the LLM.

## 9. Blue team

Engagement loop (`pipeline/05-engagement.step.ts`), split into `root-cause-analyst` →
`patch-author` → `regression-writer`; `patch-breaker` attacks each patch.

- Blue never sees Red's reasoning or the judge's chosen variants; it may not edit existing tests.
- The regression test encodes **both** the PoC and the control, so a fix cannot "block everything".
- Blue patches **one repo per finding** (`fixTargetId`, §14.8).
- **Verification**: (1) the fix repo's own test suite passes (deterministic); (2) `arbiter-judge`
  runs a new session on a fresh system **with the patched member**, replays the original PoC plus
  variants it chooses, and must rule `fixed`, citing recorded requests; (3) the staging canary
  (product spec §3.8). The verified `diffSha256` is the one that is rolled out and published.
- ≤ 3 rounds per run; a human rerun adds 3, capped at 12 per finding.
- A patch the judge bypasses is one of the two triggers for `patch-strategy-improver` (§10.2).

## 10. Security engineer in the loop

| # | Feature | Engineer action | System effect |
| :--- | :--- | :--- | :--- |
| 1 | Finding feedback | Mark true positive / false positive / accepted risk / duplicate (+reason); report missed bugs | Suppression rules, red counterexamples, eval data; the triggers for §10.2 |
| 2 | Rules of engagement | Per target: in/out-of-scope routes, rate limits, fallback test accounts (vault), intensity | Enforced by orchestrator and judge in code |
| 3 | Business invariants | Declare in business terms | Passed verbatim to judge and hunters (§7.2) |
| 4 | Live campaign steering | Watch blackboard; send hints; pause/stop an agent; prioritize a direction | Hints enter the blackboard as authenticated human guidance |
| 5 | Playbook management | View/edit/add playbooks; regression before activation | Versioned playbooks, like `JobDescriptionVersion` |
| 6 | Skill version activation | Review a version proposed by `skill-improver` / `patch-strategy-improver` | Same activation gate as row 5 (§10.2) |

### 10.1 Governance

- Org role `security_engineer` (today only `org_admin`, `approver`, `member` exist): edits
  playbooks, invariants, scope, hints, skill versions; cannot approve merges.
- Activating a playbook version, skill version or suppression rule needs a second person
  (`ApprovalRequest`); the proposer cannot approve; every change emits an `AuditEvent`. Until the
  role exists, `org_admin` activates.
- Hints never relax guardrails: sandbox/staging only, scope enforced, no production.
- Feedback text passes the secret redactor before entering any prompt.

### 10.2 Self-improvement loop (skills, Red and Blue)

- **Only two triggers count**: (1) a finding is confirmed, or a patch is bypassed by the judge;
  (2) an engineer reports a missed bug (row 1).
- **Authors**: `skill-improver` (red) and `patch-strategy-improver` (blue) only **propose** a
  version; neither can edit a skill file.
- **Two memory layers**:
  - *Global skill* (all targets, changes rarely): a new version must pass regression on answer-key
    targets (§11) without dropping recall or precision, then needs approval (row 5 gate).
    No runner exists until the benchmark is reintroduced outside the repo.
  - *Per-target notes* (cheap, isolated to one customer): `platform/targets/architectureMemory.ts`,
    keyed by `(orgId, targetId, commitSha)`.
- A new global version must be grounded in public standards; "the prompt felt wrong" is not a basis.

## 11. Benchmark: proof that the system runs, with real numbers

Rule: **no number appears in the pitch unless it is produced by this benchmark, on code we did not
write, and is reproducible by a judge.** There is no in-repo benchmark or fixture target; a
benchmark runner, if reintroduced, lives outside the source tree and onboards targets by repo link
like any customer.

### 11.1 What the benchmark must prove

| Question | Suite | Headline metric |
| :--- | :--- | :--- |
| Does Red find real bugs in code you didn't write? | **B1 Discovery** | Recall vs official answer key, precision |
| Is a "confirmed" finding actually real? | **B3 Judge soundness** | False-confirmation rate on bogus candidates |
| Does the CVE chain cut noise without missing real cases? | **B2 Advisory chain** | VEX status accuracy, missed-exploitable rate |
| Do the fixes hold? | **B4 Fix** | Verified-fix rate, judge-bypass rate, functional preservation |
| Does engineer feedback make it better, not just quieter? | **B5 Feedback loop** | FP rate before/after with recall unchanged |
| Is the methodology the reason, or just the model? | **Ablations** | Delta vs naive prompt agent, same model and budget |

### 11.2 Suites

**Language tiers.** Only the code graph is language-specific (TS/JS and Python). Playbooks, the
judge and the sandbox work over HTTP against the running app, so coverage degrades by tier:

| Tier | Condition | What works | Can confirm? |
| :--- | :--- | :--- | :--- |
| **T1** | Graph-supported language, app runs in sandbox | Everything | yes |
| **T2** | Any language that runs in a container; no graph extractor | Playbooks, judge, impact; surface from OpenAPI / Gateway traffic / crawling; every source reading cross-checked with a live request | yes |
| **T3** | App cannot run in the sandbox | Hypotheses only | **no** (reported unverified) |

Results are always reported per tier.

**B1 Discovery.** Intentionally vulnerable apps with official public vulnerability lists:

| Target | Stack | Tier | Answer key | Split |
| :--- | :--- | :--- | :--- | :--- |
| OWASP VAmPI | Python/Flask | T1 | README list | dev |
| OWASP NodeGoat | Node | T1 | Tutorial (Top 10 mapping) | dev |
| OWASP Juice Shop | Node/TS | T1 | Challenge list (API/server-side) | **test** |
| OWASP crAPI | Java + Go + Python | T2 (Python T1) | Challenge list | **test** |

**B2 Advisory chain.** Positives: CVE-Bench / SecBench cases. Negatives: real apps whose lockfiles
contain a vulnerable version that is never called, or called with inputs that cannot meet the
trigger; each labeled by two people. Scored as a confusion matrix over the VEX statuses;
**missed exploitable** reported separately.

**B3 Judge soundness.** Feed the judge bogus candidates ("status 200" on a non-vulnerable route,
the real PoC against the patched version, a race PoC with `concurrency: 1`, a BOLA where the
foreign object is public by design) and real PoCs from B1. False-confirmation rate must be ~0.

**B4 Fix.** Confirmed B1/B2 findings → Blue → §9 verification. Verified-fix rate, functional
preservation (app's own tests + controls), judge-bypass rate.

**B5 Feedback loop.** Split findings into feedback and evaluation halves; apply feedback from the
first, measure FP and recall on the second. Lower FP with lower recall is a regression. Reused to
validate §10.2 skill versions.

### 11.3 Protocol

1. **Pre-registered answer keys**, from official lists only, committed with a SHA-256 before the
   first scored run; later changes logged with a reason.
2. **Dev/test split.** Develop on `dev` only; headline numbers come from `test`.
3. **Pinned everything**: target commit SHAs, model id, reasoning settings, playbook versions,
   budgets.
4. **≥ 3 runs** per (target, model); mean and Wilson 95% interval.
5. **Matching** on (vuln class, normalized route); duplicates once; findings outside the key are
   triaged by a person into *real but undocumented* or *false positive*, reported in their own column.
6. **Baselines and ablations**, same model and budget: `naive` (one agent, "find vulnerabilities"),
   `v2`, `v2 − graph`, `v2 − playbooks`. (A `v1` baseline was never captured before v1 was deleted.)
7. **Model-agnostic**: repeat `test` on at least two providers.
8. **Cost and time** per run and per confirmed finding.

### 11.4 Reproducibility and evidence

Each confirmed finding stores an evidence bundle: claim, PoC, the judge's recorded requests/responses
(redacted), verdict + reasoning, impact facts. A replay re-runs a finding on a fresh instance so a
reviewer can watch it. Reports go to `docs/benchmarks/red-team/<date>-<suite>.{md,json}`; pitch
tables are generated from the JSON, never typed by hand.

### 11.5 Report shape

| Target | Split | System | Recall (95% CI) | Precision | Undocumented-real | Cost / confirmed | Time |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Juice Shop | test | naive | … | … | … | … | … |
| Juice Shop | test | v2 | … | … | … | … | … |

Bad numbers are published as they are.

## 12. Directory structure

Current layout: `CLAUDE.md` "Backend layout" and `backend/src/workflow/README.md`. Campaign code is
in `workforce/harness/campaign/` (red-lead runner, blackboard, tools, cell coverage, sandbox
lifecycle) and `workflow/campaign/` (driver, advisory chain, VEX). Frontend campaign UI lives in
`features/repositories/` (`CampaignBlackboardPanel`, `BusinessInvariantsPanel`, `MissedBugsPanel`),
`features/approvals/SkillVersionProposals.tsx` and `features/incidents/blocks/FindingFeedbackBlock.tsx`.
Additions for §14 are listed in §14.14.

## 13. Migration

Done on `feature/red-team-v2`: Recon → one-incident-per-hypothesis, `01-intake`, `02-reachability`,
`03-exploit` and the v1 Red/Blue agents are deleted; the pipeline starts at `03-campaign`; advisory
campaigns emit VEX; Blue is split into agents.

Still open:

- **Flow C** still opens an incident before a campaign; target: triage verdict → focused campaign
  (playbook chosen by anomaly kind).
- **Merge criterion**: `feature/red-team-v2` merges once it meets the benchmark bar on the `test`
  split (§11.3). With no `v1` baseline, the bar is the `naive` baseline plus B3 ≈ 0 false
  confirmations.

## 14. Multi-service systems and the LLM judge (approved 2026-11-30)

### 14.1 Why

A campaign that boots one repo with `--network=none` sees its peers only as whatever stub the repo
ships. Bugs that live *between* services (an edge that forwards an identity header the ledger trusts
blindly, a shared HMAC, an internal route reachable from outside) can only be found if the stub
models the real peer, and can never be confirmed. The fleet graph already finds these paths
statically (`crossServiceAttackPaths`, `trustGaps` in `engine/code-graph/fleetGraph.ts`); what is
missing is running the services together.

### 14.2 Decisions

| # | Question | Decision |
| :--- | :--- | :--- |
| D1 | What is a system? | **Derived from the fleet graph**: onboarded targets connected by cross-service links (connected component). The UI can override a wrong grouping. |
| D2 | Env that differs in system mode | A per-target **system env overlay**, vaulted like `.env`, applied on top only inside a system. Peer hostnames are mapped by the harness (§14.4). |
| D3 | Which services may the attacker call? | **All.** Every finding records its entry service and whether it is public-facing or internal (assume-breach). Severity uses entry exposure. |
| D4 | Single-repo campaigns | **Unified**: a target with no links is a system of one. |
| D5 | Who decides a finding is real? | **An LLM judge** (§7) replaces the deterministic oracle, control derivation and oracle freezing. |

### 14.3 System derivation

- Input: `FleetKnowledgeGraph.crossServiceLinks` over all onboarded targets of the org.
- A system = one connected component (links undirected for grouping). Stable id: `sys-` + hash of
  sorted member `targetId`s.
- An org admin can split or merge components (stored override); an override never adds a target
  that is not onboarded.
- A campaign snapshots the system at start (members, commit SHAs, overlays); onboarding or resyncing
  mid-campaign does not change it.
- Cap: 8 services per system; a larger component is refused with an error asking the admin to split.

### 14.4 Sandbox: one isolated network per system instance

- Per instance the harness runs `docker network create --internal antflow-sys-<random>`: a shared
  network with **no route out**. Removed on teardown, swept on boot.
- Members keep every hardened flag (`--cap-drop=ALL`, read-only root, no-new-privileges, uid 65534,
  memory/CPU/pids caps); only `--network=none` becomes `--network=<internal network>`. The name is
  validated against the harness pattern and never accepted from a tool call.
- **Hostnames**: for each URL-valued env var of each member (`.env` + overlay), find the fleet-graph
  link whose producer is that member and whose call site uses the var (or whose path matches); the
  URL host becomes an alias of that link's consumer. Unresolved hosts are reported on the blackboard
  and scope report; the overlay may pin `ANTFLOW_ALIAS_<HOST>=<targetId>`.
- Each member listens on its declared port. The probe runner joins the same network.
- HTTP between services only; brokers and datastores as containers are out of scope (§14.13).

### 14.5 Lifetimes

Folded into §3.2.

### 14.6 Campaign and agents

- `campaign.systemId` + `members[]` (targetId, commitSha, role in graph).
- Agents get the **fleet view** of the code graph (every member + cross-service links, attack paths,
  trust gaps); `read_file_slice` takes a `service` argument.
- `sandbox_http_probe` takes a required `service` (member `targetId`). A response may include
  **observations from other members** collected by the harness ("request to edge → ledger received a
  debit").
- `identity-provisioner` acquires principals **per service**; `PrincipalRecipe` gets a `service`
  field and reads only that member's env. Placeholders stay `{{principal:<name>}}`.
- Coverage (§3.1) applies per member and to the system, including the playbook
  **`cross-service-trust`**: `applies_when` = a `crossServiceAttackPath` or `trustGap` exists;
  matrix = path × {via producer entry, direct to consumer} × principal; criterion = the consumer
  shows an effect the producer's authorization should have prevented. `open-hunt` hypotheses may
  span services.
- Scope report per member: routes touched / never touched, identities held, cross-service links
  exercised / never exercised.

### 14.7 Arbiter becomes an LLM judge

Folded into §7. Removed: `differentialOracle.ts`, `controlDerivation.ts`, executable playbook
`oracle`/`control` rules, oracle freezing, the `invariant-operationalizer` step.

### 14.8 From finding to fix

- A confirmed finding carries `systemId`, `entryServiceId`, `entryExposure` and **`fixTargetId`**:
  the member whose code must change, proposed by `root-cause-analyst` (often the consumer, not the
  entry); the judge does not choose it.
- Verification: §9. Trust Gate G1–G7 and the `variant-adversary` held-out store are removed.
- The Draft PR goes to the `fixTargetId` repo; the body links the system, entry path and every
  member's commit SHA used for verification. Multi-repo fixes are out of scope.

### 14.9 Resources and limits

- `ANTFLOW_MAX_CONCURRENT_SANDBOXES` (cap 2) counts runs; a system instance is one run, with a hard
  cap of 8 member containers.
- Per-member limits unchanged (512 MB, 1 CPU, 128 pids); a 3-service system needs ~1.5 GB RAM.
- One audit per system at a time (409 if running).

### 14.10 Data, API, UI

- Migration `0011_systems.sql`: `system_overrides`, per-target `encrypted_system_env_text` +
  `system_env_keys_json`, campaigns `system_id` + `members_json`, findings `system_id` /
  `entry_service_id` / `entry_exposure` / `fix_target_id`, and `judge_sessions` (candidate, verdict,
  reasoning, cited request ids, recorded requests, transcript).
- API: `GET /security/systems`, `GET /security/systems/:id`, `PUT /security/systems/overrides`
  (org_admin); `POST /security/audits` accepts `systemId` (a `targetId` resolves to its system);
  target config accepts `systemEnvText`.
- UI: Repositories shows each repo's system and a "System .env overlay" field; Signal Sources starts
  an audit per system; the campaign view shows members, entry service per finding, per-member scope.

### 14.11 Security invariants added

1. The internal network is created, named and deleted only by the harness; always `--internal`; no
   member or runner ever gets a non-internal or host network.
2. No agent tool can choose a network, alias or container; tools only name a member `targetId`,
   which the harness resolves.
3. A member's secrets (`.env` + overlay) go only into that member's container and its own principal
   recipes; the redactor masks the union of all members' secrets in every agent-facing output.
4. Membership is frozen per campaign; the judge rules only on a fresh, complete system.
5. A verdict can only cite requests the harness recorded in that judge session; the judge cannot
   write or edit evidence and never receives Red's transcript.

### 14.12 Build order

1. System derivation + overrides + `0011` + `GET /systems` (no runtime change).
2. Internal-network sandbox mode + alias derivation + system instances, with invariant tests (no
   egress, harness-only network names, per-member secret isolation).
3. Campaign/tools/principals on `systemId`; single repo = system of one (existing tests still pass).
4. `arbiter-judge` + evidence recorder + `submit_verdict` boundary; delete the deterministic
   oracle/control/freeze code, Trust Gate and `variant-adversary`; `cross-service-trust`; per-member
   scope report.
5. Finding → `fixTargetId` → Blue → §9 verification → PR to the fix repo.
6. UI and an end-to-end run on a real 3-service system.

### 14.13 Out of scope

Brokers and datastores as dependency containers; multi-repo patches in one finding; systems larger
than 8 services; advisory reachability across services (step 4 does run on the target's system);
Flow C anomalies spanning services.

### 14.14 Directory changes

```text
backend/src/
├── contracts/system.ts                       [NEW] system, member, judge verdict, recorded request
├── platform/systems/                         [NEW] systemDerivation.ts, systems.repository.ts, systems.service.ts
├── engine/sandbox/systemNetwork.ts           [NEW] harness-only `--internal` network + alias derivation
├── workforce/harness/campaign/
│   ├── systemInstance.ts                     [NEW] boot/teardown all members on one network
│   ├── evidenceRecorder.ts                   [NEW] records every judge request with an id
│   └── judge.ts                              [NEW] runs arbiter-judge, enforces the citation boundary
├── workforce/agents/red/arbiter-judge.md     [NEW]
├── workforce/playbooks/cross-service-trust.playbook.md [NEW]
├── workforce/roles/arbiter/
│   ├── differentialOracle.ts, controlDerivation.ts, invariants.ts      [DELETED]
│   ├── trustGate.ts, variants/                                         [DELETED]
│   └── arbiter.ts                            [CHANGED] scenario runner/probe only
├── workforce/agents/red/variant-adversary.md, invariant-operationalizer.md [DELETED]
├── workforce/harness/engagement/variantAdversary.ts                    [DELETED]
├── api/v1/security/systems.routes.ts         [NEW]
└── db/migrations/0011_systems.sql            [NEW]
frontend/src/features/repositories/           [CHANGED] system membership, overlay, campaign view
```
