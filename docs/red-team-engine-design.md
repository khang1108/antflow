# Red Team Engine Redesign — Orchestrated, Playbook-Driven, Engineer-Tunable

Status: **Approved design** (grilled to a closed decision tree on 2026-11-29) · Owner: core team ·
Supersedes the single-loop Recon → Red flow described in `backend/src/workflow/README.md` once
implemented. See §13 for the migration plan this status authorizes.

---

## 1. Why: an honest look at today's backend

What is genuinely real today:

- **Code graph** (`engine/code-graph/`) is a real AST extractor (TypeScript compiler API, Python
  `ast`). It maps routes, attached middleware, sink calls, state writes and cross-repo HTTP/Kafka/
  RabbitMQ links. No fixture names are hard-coded in `engine/`.
- **Recon** (`workforce/roles/recon-threat-modeler/hierarchicalRecon.ts`) is a real tool-using LLM
  loop over up to 4 deterministically planned tracks.
- **Red + Arbiter** run LLM-authored HTTP scenarios (incl. parallel bursts) against the target in a
  sandbox and freeze an oracle only on a clean-false → exploited-true flip (`arbiter.ts:149`).

What does not hold up under a technical judge:

| Claim | Reality | Where |
| :--- | :--- | :--- |
| "Graph finds sinks" | Name allow-list (`fetch`, `axios.*`, `jwt.verify`, `query`…); custom wrappers are invisible | `extractTs.ts` `classifySinkFromCall` |
| "Route is guarded" | A guard *name* is attached; whether it actually rejects is unknown | `extractTs.ts` `guarded_by` edges |
| "Hypotheses are grounded" | Only check: the cited files exist | `hierarchicalRecon.ts` `groundHypothesisFiles` |
| "Exploit is proven" | Red writes **both** the exploit and the oracle. Response probes are always false before the scenario runs, so "request 0 returns 200" passes the clean-false check | `contracts/incident.ts` `responseProbeSchema` |
| "Held-out variants stop overfit patches" | Hand-written only for `prototype_pollution`; other classes get byte perturbations (header case, nonce, key order) | `arbiter/variants/heldOut.ts` |
| "Works on real systems" | All end-to-end evidence is on fixtures we wrote, whose READMEs describe the bugs. `bench/ab-v2` measures harness engineering, not discovery recall on foreign code | `docs/paymesh-2026-benchmark/`, `.bench-cache/track*-result.json` |
| Attacker knowledge | 154 lines of skill markdown in total | `workforce/harness/skills/` |

The core problem: Red is "an agent with a custom prompt" that grades its own exam.

## 2. Principles

1. **LLM decides what to try; code decides what counts; a human decides what ships.**
2. **Methodology over prompting.** Red runs versioned *playbooks* derived from industry standards
   (OWASP API Security Top 10 2023, OWASP WSTG), not "look at the code and find bugs".
3. **Deterministic for judging, not for discovering.** Graph and matrices give coverage and scope;
   the LLM instantiates and goes beyond them; the Arbiter judges with controls it derives itself.
4. **Every claim is measured on code we did not write.**
5. **The customer's security engineers tune the system**, and every tuning is itself measured.
6. **Governance is unchanged**: worker-first identity, IAM per tool call, sandbox only, human gate
   before any PR, no production access.
7. **No rule is hard-coded where the LLM can reason instead.** Where an earlier draft of this design
   fixed a structure (a single GET-only probe shape, a fixed language allow-list) it was itself an
   instance of the fixture-thinking §1 criticizes. Code fixes only *what counts as proof*
   (discrimination between a true and a false state); it never fixes *what the check says* about a
   specific app. See §7.2 for the concrete resolution.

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
 surface-mapper → authz-prober · state-race-hunter · input-parser-hunter ·
                  logic-hunter · advisory-analyst → exploit-author → impact-analyst
         │                    (shared campaign blackboard)
         ▼
 ┌──────────── Arbiter (deterministic, not an agent) ────────────┐
 │ differential oracle · business invariants · rules of engagement │
 └──────────────────────────────┬─────────────────────────────────┘
                                ▼
            Confirmed finding → Incident → Blue team → Trust Gate → human → Draft PR
```

### 3.1 Campaigns become the unit of red work

Today Flow B creates **one incident per unverified hypothesis**. New model:

- A **Campaign** (`audit`, `advisory`, `runtime`) is the red-team run against one target.
- Hypotheses, probes and partial results live on the campaign blackboard.
- **Only Arbiter-confirmed findings become Incidents.** Incident noise drops to proven issues.
- Advisory campaigns that end in `not_present` / `not_reachable` / `not_triggerable` produce a
  **VEX statement** instead of an incident (§6).
- **Coverage is mandatory, creativity is not.** `red-lead` must run every playbook whose
  `applies_when` matches the target's code graph — code checks this and will not let the campaign
  close "clean" while an applicable playbook never ran. Within that, `red-lead` freely chooses
  order, how deep to go on a lead, and whether to spawn an extra agent to chase something odd found
  on the blackboard.

### 3.2 Sandbox instance lifecycle

Two different sandbox lifetimes serve two different jobs; conflating them was a real risk (a fresh
boot per request is too slow for matrix-scale probing, a single long-lived instance is too dirty to
judge an exploit from):

| Lifetime | Used for | State | Reset |
| :--- | :--- | :--- | :--- |
| **Exploration instance** | Playbook matrix cells, `techniques` probing, live route/principal discovery | Allowed to drift (accounts created, objects written) across one campaign | Never mid-campaign; torn down at campaign end |
| **Confirmation instance** | Arbiter running a candidate's exploit + every derived control | Must start clean | Fresh boot **every run** (today's behavior in `runScenario`, kept as-is) |

A playbook never confirms a finding on the exploration instance; a candidate always graduates to a
fresh confirmation run before it can become `CONFIRMED`.

### 3.3 Agents and the 8 workers

The 8 workers remain the accountable, IAM-scoped identities. Agents are **runtime sessions owned by
a worker**; every session records `RuntimeEvent`s against that `workerId`. A `workerId` is never
aliased to an agent session.

| Agent | Team | Owner worker | Job |
| :--- | :--- | :--- | :--- |
| `red-lead` | red | Recon & Threat Modeler | Plan the campaign: which playbooks, order, budget; stop/escalate; must cover every applicable playbook |
| `surface-mapper` | red | Recon & Threat Modeler | Graph + live route discovery; build principal/token/object inventory; self-registers test accounts via the app's real signup flow (falls back to engineer-declared vault accounts, §10, when self-registration is unavailable) |
| `advisory-analyst` | red | Threat Intel Analyst | Advisory + upstream fix diff → trigger conditions (§6) |
| `authz-prober` | red | Red Team Operator | Playbooks API1 BOLA, API5 BFLA, API2 broken auth |
| `state-race-hunter` | red | Red Team Operator | Playbook API6 race / business-flow abuse |
| `input-parser-hunter` | red | Red Team Operator | Playbook API3 property-level authz + parser differentials |
| `logic-hunter` | red | Red Team Operator | Workflow step-skipping, replay, limit splitting, rounding |
| `exploit-author` | red | Red Team Operator | Minimal PoC scenario for a candidate |
| `impact-analyst` | red | Triage & Hunt Analyst | Variant hunting, chaining, business impact (§8) |
| `variant-adversary` | red | Red Team Operator | Generates held-out variants Blue never sees |
| `invariant-operationalizer` | red | Recon & Threat Modeler | Turns one human-declared business invariant into a concrete, frozen check (§7.2); runs once per declaration/edit, not per campaign |
| `skill-improver` | red | Red Team Operator | Proposes a new skill version from a confirmed finding or an engineer-reported miss (§10.2) |
| `root-cause-analyst` | blue | Blue Team Engineer | Explain the flaw from the PoC + code |
| `patch-author` | blue | Blue Team Engineer | Minimal fix on the worktree |
| `regression-writer` | blue | Blue Team Engineer | Test that encodes the PoC and the control |
| `patch-strategy-improver` | blue | Blue Team Engineer | Proposes a new skill version from a held-out bypass or a confirmed regression (§10.2) |

Arbiter, Containment Officer and Security Gatekeeper keep their current roles.

## 4. Agent and skill definitions (markdown)

Organization borrowed from coding-agent tools; location is inside the backend:

```text
backend/src/workforce/
├── agents/
│   ├── red/red-lead.md, surface-mapper.md, authz-prober.md, invariant-operationalizer.md,
│   │       skill-improver.md, …
│   └── blue/root-cause-analyst.md, patch-author.md, regression-writer.md,
│           patch-strategy-improver.md
├── skills/<id>/SKILL.md           # moved up from harness/skills/
├── playbooks/<id>.playbook.md     # §5
└── harness/                       # loaders, runWorkerLoop, IAM-gated tools
```

Loaders resolve paths with `resolveBackendSrcPath` (as `harness/skills/index.ts` does today), so
`dist/` builds read the same files.

```markdown
---
name: authz-prober
team: red
owner_worker: red-team-verifier
model_tier: frontier            # resolved via modelRegistry; no model names in files
tools: [query_code_graph, read_file_slice, sandbox_http_probe, blackboard_read, blackboard_write, submit_candidate]
skills: [authz-patterns, jwt-patterns]
playbooks: [api1-bola, api5-bfla, api2-broken-auth]
max_steps: 30
output: findingCandidateSchema  # Zod schema name; output validated
---
<system prompt>
```

Invariants:

- `tools:` is a **request**, not a grant. The loader rejects any tool outside the owner worker's
  effective grants (`listEffectiveByWorker`), and every call is still IAM-gated at runtime.
  Editing markdown cannot add power. New tool/capability strings this redesign introduces:
  `blackboard_read`, `blackboard_write`, `spawn_agent` (red-lead only), `submit_candidate`,
  `operationalize_invariant`, `propose_skill_edit` — all added to
  `platform/workers/workers.capabilities.ts` and granted only to the owner workers listed in §3.3.
- Agent/skill/playbook files are validated with Zod at startup; an invalid file fails boot.
- Skill content is written fresh from public standards (OWASP WSTG, OWASP API Security Top 10) and
  from a survey of how other agent tooling structures skills (public GitHub repos,
  `agentskill.sh`-style catalogs); bug-bounty-report-derived sources (`.agents/skills/hunt-*`) are
  consulted only as background inspiration, never copied — this removes the license question the
  earlier draft of this design left open.
- An `AgentRuntime` interface (`run(agentDef, task, tools)`) wraps `runWorkerLoop`. Other runtimes
  can be added later without touching the orchestrator.

## 5. Playbooks

A playbook is a versioned inspection checklist with a fixed 7-part shape:

| Part | Content | Executed by |
| :--- | :--- | :--- |
| `basis` | Standard references (OWASP API Top 10, WSTG ids) | — |
| `applies_when` | Code-graph query selecting candidate routes/stores | code |
| `setup` | Accounts, objects, tokens needed | LLM (app-specific) |
| `matrix` | Dimensions whose cross product is the test set | code generates, LLM fills values |
| `techniques` | Advanced tricks beyond the matrix | LLM, from skills |
| `oracle` + `control` | What counts as a finding, and how the Arbiter derives controls, preferring any frozen business invariant check that already covers the route (§7.2) | **Arbiter** |
| `impact` | What to measure once confirmed | `impact-analyst` |

### 5.1 Initial set

| Id | Basis | Wallet relevance |
| :--- | :--- | :--- |
| `api1-bola` | API1:2023, WSTG-ATHZ-04 | Read or move money from another user's wallet |
| `api5-bfla` | API5:2023, WSTG-ATHZ-02 | Regular user calls admin/treasury functions |
| `api3-bopla` | API3:2023 | Extra body fields accepted (`fee: 0`, `role: admin`) |
| `api6-flow-race` | API6:2023, WSTG-BUSL-07 | Concurrent refund/compensate → double credit |
| `api2-broken-auth` | API2:2023, WSTG-ATHN, WSTG-SESS | Forged, `alg=none`, expired tokens accepted |
| `advisory-verify` | OSV/CVE + upstream fix | §6 |

### 5.2 Example: `api1-bola`

```yaml
id: api1-bola
version: 1
basis: [OWASP-API1:2023, WSTG-ATHZ-04]
applies_when:
  graph: entry_http where path has id-like param (":id", "{id}", "*Id") and guards non-empty
setup:
  principals: [user_a, user_b]          # LLM registers/logs in per the app's flow
  objects: one owned object per principal for each candidate route
matrix:
  route: <applies_when>
  principal: [owner, other_user, anonymous]
  object: [own, foreign]
techniques: [id-in-body, uuid-harvest-from-other-responses, method-swap, nested-resource]
oracle:
  finding_when: principal=other_user & object=foreign returns owner-only data or mutates it
control:                                 # derived by Arbiter, not Red
  - same request as owner          → must succeed      (proves route works)
  - same request as anonymous      → must be rejected  (proves route is not public)
impact: [access_mode(read|write), exposed_field_classes, affected_route_count]
```

### 5.3 Execution loop per playbook

1. Code evaluates `applies_when` and expands the `matrix` into concrete cells.
2. The agent performs `setup`, fills cells, runs them through `sandbox_http_probe` against the
   campaign's **exploration instance** (§3.2).
3. Unexpected responses are written to the blackboard; the agent may explore beyond the matrix
   using `techniques` (this is where LLM creativity matters).
4. A candidate is sent to `exploit-author`, who hands it to the Arbiter for confirmation on a fresh
   **confirmation instance** (§7).
5. Coverage (cells run / cells generated, playbooks run / playbooks applicable) is recorded per
   campaign.

## 6. Advisory entry: verification chain with VEX output

Never "here is an OSV, find the bug". Four steps, each with evidence and an early exit:

| Step | Question | Evidence | Exit status |
| :--- | :--- | :--- | :--- |
| 1 | Installed? | Lockfile + affected range (`lockfile.ts`, `osvClient.ts`) | `not_present` |
| 2 | Called? | Code graph path entry → vulnerable symbol (`dependencyReachability.ts`) | `present_not_reachable` |
| 3 | Triggerable? | **Upstream fix commit diff** gives the trigger condition; `advisory-analyst` checks whether input from the app's entry can satisfy it | `reachable_not_triggerable` |
| 4 | Exploitable? | PoC through the app's real entry, confirmed by the Arbiter | `exploitable` → Incident |

- Fix commits are fetched from OSV references via `boundedFetch` (exact-host allowlist).
- Steps 1–3 exits produce a **VEX statement** with its evidence chain: a reviewed "this CVE does
  not affect us, because …" is as valuable to a bank as a PoC.
- Steps 3–4 are new work; 1–2 reuse existing code.

## 7. Arbiter: differential oracle

Fixes the self-graded exam. An `ExploitProof` is accepted only if, each run from a reset state
(the confirmation instance, §3.2):

1. `oracle(clean) = false`
2. `oracle(after exploit) = true`
3. `oracle(after each control) = false`

Rules:

- **Controls are derived by the Arbiter from the playbook's `control` rules**, not authored by Red
  (swap principal to owner, drop credentials, set `concurrency: 1`, canonical `Content-Type`, …).
- **Oracle precedence**: frozen business invariant check (§7.2) > playbook oracle > Red-authored
  check. A Red-authored check is only accepted with at least one Arbiter-derived control and is
  labeled `confidence: lower`.
- A response-only oracle must discriminate between exploit and control on the same
  `requestIndex`; "status 200" alone can no longer pass.
- Race findings must reproduce at least `k` of `n` bursts; the measured rate is stored.
- Reset-per-run is a hard requirement of the confirmation instance.

### 7.1 What "confirmed" means, concretely

Two worked examples, because "proof" is otherwise an abstract word.

**BOLA on `GET /wallets/:id`.** Same campaign, same reset confirmation instance, three real HTTP
calls:

| # | Request | Required result | Proves |
| :--- | :--- | :--- | :--- |
| 1 (exploit) | User A, token A, `GET /wallets/{B's id}` | `200` with B's data | A can read B's wallet |
| 2 (control, owner) | User A, token A, `GET /wallets/{A's id}` | `200` with A's own data | The route is not simply broken for everyone |
| 3 (control, anonymous) | No token, `GET /wallets/{B's id}` | `401`/`403` | The route is not public by design |

All three must hold in the same run before the finding is `CONFIRMED`. Missing #2 would let a
dead/broken route pass as "BOLA". Missing #3 would let an intentionally public route (e.g.
`/v1/rates`) pass as a vulnerability — this is exactly the self-graded-exam hole from §1.

**Race condition on `POST /compensate`.** Fire `n` parallel copies on the confirmation instance,
then the Arbiter-derived control re-runs the *same* `n` requests sequentially with a short delay:

| # | Request | Required result |
| :--- | :--- | :--- |
| 1 (exploit) | `n` parallel `POST /compensate` | wallet balance increases by more than one refund's worth |
| 2 (control) | Same `n` requests, sequential | balance increases by exactly one refund's worth |

If *both* runs show the over-credit, the bug is a business-logic/idempotency flaw, not a race — a
different vuln class that Blue must fix differently. The control is what tells the two apart.

### 7.2 Business invariants: human intent, LLM-derived checks (no fixed schema)

An earlier draft of this section proposed a rigid probe shape (`asPrincipal` + GET-only). That was
rejected: it hard-codes a structure the way §1 criticizes the code graph for hard-coding sink names.
The resolution keeps nothing new fixed except the acceptance rule that already exists:

1. A **security engineer declares the invariant in plain business language** in the target
   manifest — e.g. "total wallet balance is conserved across every transaction" or "a user can only
   read their own wallet". No technical structure is required from them.
2. A dedicated agent, **`invariant-operationalizer`**, reads that sentence together with the live
   code graph and routes, and composes a concrete check using the machinery Red already has for
   exploits — `variantScenarioSchema` + `impactCheckSpecSchema` (arbitrary requests, methods,
   tokens/principals via headers, concurrency, value extraction and chaining). Nothing new is added
   to these schemas; the flexibility they already have for writing exploits is reused for writing
   invariant checks.
3. The candidate check is accepted as a usable oracle only by the **existing freeze-when-
   discriminating rule** (`freezeImpactOracle`): it must be observed `false` on a legitimate state
   and `true` on a violating state before it is frozen. A check that cannot demonstrate this is
   rejected and `invariant-operationalizer` must compose another.
4. Before a frozen check is used to judge a real finding, a **`security_engineer` reviews it in
   plain language** (e.g. "this check calls `/wallets/{id}` once as A and once as B and compares the
   two responses") and confirms it matches their intent (§10, row 3). This runs once per invariant
   declaration or edit — not once per campaign — and its result is reused by every playbook and
   every later campaign on that target.
5. `invariant-operationalizer` is owned by Recon & Threat Modeler (it is a one-time semantic
   analysis task, the same kind of work Recon already does when synthesizing an architecture
   profile) and is separate from any single playbook — one invariant can back controls for several
   playbooks (a conservation invariant matters to `api6-flow-race` and to `api3-bopla` alike).

## 8. Impact assessment

After confirmation, `impact-analyst` works in three directions:

1. **Breadth (variant hunting):** routes sharing the guard, sink pattern or lock pattern (graph
   query) → replay the PoC on each.
2. **Depth (chaining):** what the primitive enables next (foreign-wallet read → PII; double credit
   → withdrawal).
3. **Quantification, measured not guessed:**
   - exploitability: auth required, user interaction, success rate (e.g. 7/20 bursts)
   - money at risk: VND delta per request (from invariant checks, §7.2) × achievable rate
   - data exposure: field classes in responses (PII detectors shared with the secret redactor)
   - scope: affected routes, users or records; TT-77 control mapping

Severity is computed from these facts, not chosen by the LLM.

## 9. Blue team

Mostly the existing engagement loop (`05-engagement.step.ts`, Trust Gate G1–G7), split into
`root-cause-analyst` → `patch-author` → `regression-writer`. Changes:

- Patches are re-attacked with the winning exploit, the playbook's variants, and
  `variant-adversary` held-out variants Blue never sees (stored behind the existing
  `trustGate.ts`-only import rule).
- The regression test encodes **both** the PoC and the control, so the fix cannot "block
  everything".
- A patch bypassed by a held-out variant is one of the two triggers feeding
  `patch-strategy-improver` (§10.2).

## 10. Security engineer in the loop

| # | Feature | Engineer action | System effect |
| :--- | :--- | :--- | :--- |
| 1 | Finding feedback | Mark true positive / false positive / accepted risk / duplicate (+reason); report missed bugs | Suppression rules, red counterexamples, new playbook/skill test cases, eval data; the two triggers for §10.2 |
| 2 | Rules of engagement | Per target: in/out-of-scope routes, rate limits, fallback test accounts (vault) for when self-registration is unavailable, intensity | Enforced by orchestrator and Arbiter in code |
| 3 | Business invariants | Declare in business terms ("total balance conserved", "user reads only own wallet", "one refund per order"); review the derived check in plain language before it is used to judge a real finding | `invariant-operationalizer` + freeze rule (§7.2) |
| 4 | Live campaign steering | Watch attack tree/blackboard; send hints; pause/stop an agent; prioritize a direction | Hints enter the blackboard as authenticated human guidance |
| 5 | Playbook management | View/edit/add playbooks; run regression on answer-key targets before activation | Versioned playbooks, like `JobDescriptionVersion` |
| 6 | Skill version activation | Review a skill version proposed by `skill-improver`/`patch-strategy-improver`; approve only if regression does not drop recall/precision | Same activation gate as row 5 (§10.2) |

### 10.1 Governance

- New org role `security_engineer` (today: `org_admin`, `approver`, `member`): edits playbooks,
  invariants, scope, hints, skill versions; cannot approve merges.
- Activating a playbook version, a skill version, an invariant check, or a suppression rule needs a
  second person (`ApprovalRequest`), and the same person who proposed it cannot approve it; every
  change emits an `AuditEvent`.
- Hints never relax guardrails: sandbox/staging only, scope enforced, no production.
- Feedback text passes the secret redactor before entering any prompt.

### 10.2 Self-improvement loop (skills, Red and Blue)

Both teams can improve their own skill packs, through the same mechanism, gated the same way:

- **Trigger — only two signals count**, not every campaign run:
  1. A finding is `CONFIRMED` (what technique found it is worth generalizing), or a patch is
     bypassed by a held-out variant (what Blue missed is worth generalizing).
  2. An engineer reports a bug the system missed (`finding feedback`, row 1): the gap in the current
     skill/playbook is itself the lesson.
- **Authors, one per team**: `skill-improver` (red, owned by Red Team Operator) proposes a new
  skill version from trigger 1/2 on the red side; `patch-strategy-improver` (blue, owned by Blue
  Team Engineer) does the same on the blue side. Neither can edit a skill file directly — both only
  **propose** a version.
- **Two memory layers**, reusing what already exists instead of inventing a new store:
  - *Global skill* (shared across every target, changes rarely): a new version must pass regression
    on the answer-key targets (§12) without dropping recall or precision, then needs
    `security_engineer` approval — identical gate to playbook activation (row 5).
  - *Per-target notes* (cheap, safe to update often, isolated to one customer): reuses the existing
    `architectureMemory` store, keyed by `(orgId, targetId, commitSha)` exactly as Recon already
    uses it — e.g. "on this target, the `fee` field is never validated" is written here, not into
    the global skill.
- Before writing a new global skill, both agents are expected to ground it in public standards
  (OWASP WSTG/API Top 10) and a survey of how other agent tooling structures skills, per §4 —
  "rewrite the prompt because it felt wrong" is not an accepted basis for a version bump.

## 11. Benchmark: proof that the system runs, with real numbers

> **Status (2026-11-30):** the in-repo benchmark (`src/bench/`, `npm run bench:redteam`) and every in-repo fixture target were removed. Targets are only onboarded by repo link in the UI with YAML/JSON config, so nothing about a target ships in the source tree. This section is the design of record, not current code; the §10.2 skill-proposal regression has no runner until a benchmark is reintroduced outside the repo.

This section is where every pitch claim comes from. Rule: **no number appears in the pitch unless
it is produced by this benchmark, on code we did not write, and is reproducible by a judge.**

### 11.1 What the benchmark must prove

| Question a judge will ask | Suite | Headline metric |
| :--- | :--- | :--- |
| Does Red find real bugs in code you didn't write? | **B1 Discovery** | Recall vs official answer key, precision |
| Is a "confirmed" finding actually real? | **B3 Oracle soundness** | False-confirmation rate on bogus exploits |
| Does the CVE chain cut alert noise without missing real cases? | **B2 Advisory chain** | VEX status accuracy, missed-exploitable rate |
| Do the fixes hold? | **B4 Fix** | Verified-fix rate, held-out bypass rate, functional preservation |
| Does engineer feedback make it better, not just quieter? | **B5 Feedback loop** | FP rate before/after with recall unchanged |
| Is the methodology the reason, or just the model? | **Ablations** (all suites) | Delta vs naive prompt agent, same model and budget |

### 11.2 Suites

**Language coverage tiers.** Only the code graph is language-specific (TS/JS and Python today).
Playbooks, the Arbiter, oracles and the sandbox work over HTTP against the *running* app, and the
source-reading tools (`read_file_slice`, `search_code`) are plain text. So coverage degrades by
tier instead of stopping, and — because real customers always have a full, running codebase (§3.3
assumption) — "no source" is not a case the system needs to handle at all; T2 only means "this
language has no graph extractor yet", never "no source available":

| Tier | Condition | Attack surface from | What works | Can confirm findings? |
| :--- | :--- | :--- | :--- | :--- |
| **T1 white + black box** | Graph-supported language, app runs in sandbox | Code graph + live discovery | Everything | yes |
| **T2 grey/black box** | Any language, app runs in a container (`sandboxBuild.baseImage` + `startCommand`); full source exists but has no graph extractor | OpenAPI spec if present, else Shield Gateway traffic + in-scope crawling; LLM reads the real source directly and **cross-verifies every reading with a live request against the sandboxed app** — never source-reading alone | All playbooks, Arbiter, impact; no graph scoping, variant hunting by route pattern only | yes |
| **T3 static only** | App cannot run in the sandbox at all (rare: e.g. a dependency only available in a real third-party environment) | LLM source reading | Hypotheses only | **no**, reported as unverified |

This requires one change: `runtime.language: 'other'` must no longer force
`runtimeSupport: 'unsupported_runtime'` when a runnable container is declared (§12.1
`contracts/types.ts`). Adding a graph extractor for a new language (e.g. Java/Go via tree-sitter)
moves it from T2 to T1; it is an accelerator, not a prerequisite.

**B1 Discovery (audit campaigns).** Intentionally vulnerable apps with *official, public* lists of
their vulnerabilities, chosen so **both T1 and T2 are measured**:

| Target | Stack | Tier | Answer key source | Split |
| :--- | :--- | :--- | :--- | :--- |
| OWASP VAmPI | Python/Flask | T1 | Project README vulnerability list | dev |
| OWASP NodeGoat | Node | T1 | Project tutorial (OWASP Top 10 mapping) | dev |
| OWASP Juice Shop | Node/TS | T1 | Official challenge list (filtered to API/server-side, in-scope classes) | **test** |
| OWASP crAPI | Java + Go + Python services | T2 (Python service T1) | Official challenge list | **test** |

Results are always reported **per tier**. The T1 → T2 drop is a published number, so the answer to
"what about language X?" is "it runs at T2, here is how much worse T2 is, and here is the cost of
moving X to T1".

**B2 Advisory chain (§6).** Real advisories on real packages, balanced across expected outcomes:

- *Positives* (`exploitable`): CVE-Bench / SecBench cases already cached in `.bench-cache/`.
- *Negatives*: real open-source apps whose lockfiles contain a vulnerable version but never call the
  vulnerable symbol (`present_not_reachable`), or call it with inputs that cannot meet the trigger
  (`reachable_not_triggerable`). Each negative is labeled by two people before the run.
- Scored as a confusion matrix over the four VEX statuses. **Missed exploitable** (a real positive
  closed as not affected) is reported separately: it is the dangerous error.

**B3 Oracle soundness.** Directly tests the hole found in §1.

- Feed the Arbiter *bogus* proofs: "status 200" on a non-vulnerable route, the real PoC against the
  patched version, a race PoC with `concurrency: 1`, a BOLA PoC where the "foreign" object is
  public by design.
- Feed it *real* PoCs from B1.
- Metrics: false-confirmation rate (must be ~0), true-confirmation rate. Run against both the old
  Arbiter and Arbiter v2 so the improvement is shown, not asserted. Also covers the §7.2 invariant
  path: a deliberately wrong `invariant-operationalizer` candidate must fail to freeze.

**B4 Fix (Blue).** Confirmed B1/B2 findings → Blue → Trust Gate. Metrics: verified-fix rate (the
current baseline is 50% on `ab-v2` track 1), functional preservation (app's own test suite +
controls), bypass rate under `variant-adversary` held-out variants.

**B5 Feedback loop.** Split confirmed + rejected findings into feedback and evaluation halves.
Apply engineer feedback from the first half; measure FP rate and recall on the second. A tuning
that lowers FP but lowers recall is reported as a regression. The same split is reused to validate
a `skill-improver`/`patch-strategy-improver` version (§10.2) before activation.

### 11.3 Protocol (what makes the numbers credible)

1. **Pre-registered answer keys.** Keys are written only from official public lists, committed with
   a SHA-256 *before* the first scored run. Changes after that are logged with a reason.
2. **Dev/test split.** Playbooks and prompts are developed against `dev` targets only. `test`
   targets are not opened by the team until a scored run. Headline numbers come from `test`.
3. **Pinned everything.** Target commit SHAs (`targets.lock.json`), model id, reasoning settings,
   playbook versions, budgets. Targets are fetched into `.bench-cache/`, not vendored.
4. **Repeats and intervals.** ≥3 runs per (target, model); report mean and Wilson 95% interval
   (reuse `bench/ab-v2/stats.ts`).
5. **Matching rule.** A finding matches a key entry on (vuln class, normalized route). Duplicates
   count once. Findings outside the key are triaged by a person into *real but undocumented* or
   *false positive*, with the triage note stored; they are reported in their own column and never
   silently counted as true positives.
6. **Baselines and ablations, same model and budget:**
   - `naive`: one agent, prompt "find security vulnerabilities in this repo", same tools.
   - `v1`: the current Recon → Red pipeline — **scored and archived before its code is deleted**
     (§13 step 0), since the migration deletes `v1` outright rather than keeping it runnable
     alongside `v2`.
   - `v2`: full system; and `v2 − graph`, `v2 − playbooks`, `v2 − controls`.
7. **Model-agnostic check.** Repeat the `test` split on at least two providers (the team already
   has frontier-model access across OpenAI, Anthropic and Google; no vendor lock-in is required or
   assumed anywhere in this design).
8. **Cost and time.** Tokens, USD and wall-clock per run and per confirmed finding.
9. **Demo fixtures excluded.** `finledger-pay`, `paymesh-*`, `minibank-mobile` stay as demo
   targets; they never contribute to headline numbers.

### 11.4 Reproducibility and evidence

- `npm run bench:redteam -- --suite b1 --target juice-shop --model <id> --runs 3`
- `npm run bench:redteam -- --replay <findingId>` replays one confirmed finding (PoC, controls,
  frozen oracle hash) against a fresh sandbox, so a judge can watch it flip.
- Each confirmed finding stores an evidence bundle: PoC scenario, Arbiter-derived controls, oracle
  spec + SHA-256, sandbox request/response log (redacted), impact facts.
- Reports go to `docs/benchmarks/red-team/<date>-<suite>.{md,json}`. The pitch table is generated
  from the JSON, never typed by hand.

### 11.5 Report shape

| Target | Split | System | Recall (95% CI) | Precision | Undocumented-real | Cost / confirmed | Time |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Juice Shop | test | naive | … | … | … | … | … |
| Juice Shop | test | v1 (archived) | … | … | … | … | … |
| Juice Shop | test | v2 | … | … | … | … | … |

Bad numbers are published as they are. A judge trusts "62% recall, here is every miss and why"
more than an unverifiable "finds all vulnerabilities".

## 12. Directory structure

Legend: **[NEW]** added · **[MOVED]** relocated · **[CHANGED]** rewritten or extended ·
**[DELETED]** removed on the rebuild branch before the new code is written (§13 step 0–1) ·
unmarked = kept as is.

### 12.1 Target layout (backend, affected parts only)

```text
backend/src/
├── contracts/
│   ├── campaign.ts                     [NEW] campaign, blackboard entry, finding candidate
│   ├── playbook.ts                     [NEW] playbook + agent-definition schemas
│   ├── vex.ts                          [NEW] VEX statement + evidence chain
│   ├── incident.ts                     [CHANGED] ExploitProof with controls, oracle source
│   └── types.ts                        [CHANGED] manifest: businessInvariants (free-text list),
│                                                 rules of engagement, custom sinks/guards,
│                                                 surface source (graph | openapi | traffic),
│                                                 'other' language runnable under T2 (§11.2)
├── workforce/
│   ├── agents/                         [NEW]
│   │   ├── red/  red-lead.md, surface-mapper.md, advisory-analyst.md, authz-prober.md,
│   │   │         state-race-hunter.md, input-parser-hunter.md, logic-hunter.md,
│   │   │         exploit-author.md, impact-analyst.md, variant-adversary.md,
│   │   │         invariant-operationalizer.md, skill-improver.md
│   │   └── blue/ root-cause-analyst.md, patch-author.md, regression-writer.md,
│   │             patch-strategy-improver.md
│   ├── playbooks/                      [NEW] api1-bola, api5-bfla, api3-bopla, api6-flow-race,
│   │                                         api2-broken-auth, advisory-verify (.playbook.md)
│   ├── skills/                         [MOVED from harness/skills/ + NEW packs, written per §4]
│   ├── harness/
│   │   ├── definitions/                [NEW] loaders + Zod validation for agents/skills/playbooks, IAM check
│   │   ├── agentRuntime.ts             [NEW] AgentRuntime interface over runWorkerLoop
│   │   ├── orchestrator/               [NEW] red-lead runtime: spawn_agent, budgets, phase limits,
│   │   │                                     mandatory-coverage check (§3.1)
│   │   ├── playbookRunner.ts           [NEW] applies_when query + matrix expansion + coverage
│   │   ├── sandboxLifecycle.ts         [NEW] exploration vs confirmation instance (§3.2)
│   │   ├── campaignBlackboard.ts       [CHANGED from incidentBlackboard.ts]
│   │   ├── tools.ts                    [CHANGED] blackboard_*, spawn_agent, submit_candidate,
│   │   │                                     operationalize_invariant, propose_skill_edit
│   │   └── agentHarness.ts             (kept: runWorkerLoop)
│   └── roles/
│       ├── arbiter/
│       │   ├── differentialOracle.ts   [NEW]
│       │   ├── controlDerivation.ts    [NEW]
│       │   ├── invariants.ts           [NEW] invariant-operationalizer flow + freeze reuse (§7.2)
│       │   ├── arbiter.ts              [CHANGED] v2 acceptance rule (§7)
│       │   └── variants/adversary/     [NEW] held-out store for variant-adversary output
│       ├── triage-hunt-analyst/impact/ [NEW] impactModel.ts (severity from measured facts)
│       ├── recon-threat-modeler/       profile.ts only (agent logic moves to agents/*.md)
│       ├── red-team-verifier/          profile.ts only
│       └── patch-engineer/             profile.ts, changeClassifier.ts, dependencyUpgrade.ts
├── workflow/
│   ├── campaign/                       [NEW] service, repository, state machine, runner job,
│   │                                         advisoryChain.ts (§6), vex.service.ts
│   ├── feedback/                       [NEW] finding feedback, suppression rules, red counterexamples
│   ├── skillVersions/                  [NEW] shared activation gate for skill versions (§10.2),
│   │                                         same pattern as platform/playbooks
│   ├── signals/audit/audits.service.ts [CHANGED] starts an audit campaign
│   ├── signals/intel/                  [CHANGED] advisory → advisory campaign
│   ├── signals/runtime/anomaly.job.ts  [CHANGED] verdict → focused campaign
│   └── pipeline/                       [CHANGED] starts from a confirmed finding (04 → 06 + publish)
├── platform/
│   ├── playbooks/                      [NEW] playbook version activation (4-eyes), like JD versions
│   ├── auth/                           [CHANGED] role security_engineer
│   ├── workers/workers.capabilities.ts [CHANGED] new capability strings (§4)
│   └── targets/                        [CHANGED] businessInvariants + rules of engagement editing
├── api/v1/security/
│   ├── campaigns.routes.ts             [NEW] start/view/steer (hints, pause, stop)
│   ├── feedback.routes.ts              [NEW]
│   ├── playbooks.routes.ts             [NEW]
│   ├── skillVersions.routes.ts         [NEW]
│   └── vex.routes.ts                   [NEW]
├── bench/
│   ├── red-team/                       [NEW] cli.ts, suites/b1..b5, answer-keys/*.yaml (+SHA-256),
│   │                                         targets.lock.json, baselines/naive.ts, baselines/v1-archive.json,
│   │                                         scorer.ts, report.ts
│   └── ab-v2/                          [CHANGED] PTT track removed; kept as harness benchmark
└── db/
    ├── schema.ts                       [CHANGED]
    └── migrations/0005_red_team_campaigns.sql [NEW] campaigns, campaign_events, finding_feedback,
                                         suppression_rules, playbook_versions, skill_versions,
                                         business_invariants, vex_statements
```

`backend/package.json` gets `"bench:redteam": "tsx src/bench/red-team/cli.ts"`.

### 12.2 Deleted outright, on the rebuild branch, before the new code is written

Per §13 step 0–1: the current state is committed/pushed as a revert point and benchmarked as the
`v1` baseline first; a new branch then deletes these files outright and the system is rebuilt to
this spec — no parallel flag, no phased coexistence in the working tree.

| File(s) | Replaced by | Current importers to rewire |
| :--- | :--- | :--- |
| `roles/recon-threat-modeler/hierarchicalRecon.ts` (+test) | `agents/red/red-lead.md`, `surface-mapper.md`, `harness/campaign/` | `reconRunner.ts` |
| `roles/recon-threat-modeler/reconRunner.ts` (+test) | `workflow/campaign/` | `signals/audit/audits.service.ts` |
| `roles/red-team-verifier/exploitPhase.ts` (+test) | `playbookRunner.ts` + `exploit-author.md` + Arbiter v2 | `pipeline/03-exploit.step.ts` |
| `roles/red-team-verifier/pttAttackTree.ts` (+test) | `playbooks/` + campaign blackboard | `incidentBlackboard.ts`, `exploitPhase.ts`, `redEngagementAgent.ts`, `bench/ab-v2/tracks.ts`, `pipeline/05-engagement.step.ts` |
| `roles/red-team-verifier/redEngagementAgent.ts` | red agents via `AgentRuntime` | `pipeline/05-engagement.step.ts` |
| `roles/patch-engineer/blueEngagementAgent.ts` | `agents/blue/*.md` via `AgentRuntime` | `pipeline/05-engagement.step.ts` |
| `pipeline/01-intake.step.ts`, `02-reachability.step.ts`, `03-exploit.step.ts`, `03_05_pipelineHarness.test.ts` | `workflow/campaign/` (advisory chain steps 1–4, confirmation) | `pipeline/incidentPipeline.ts`, `container.ts` |
| `harness/skills/index.ts` | `harness/definitions/` skill loader | `tools.ts`, `workerProfiles` |

`engagementLoop.ts`, `engagementRuntime.ts` and `contextPack.ts` are **[CHANGED]**, not deleted:
Trust Gate, Blue and the 05 step depend on them; they are adapted to call agents via `AgentRuntime`.

### 12.3 Dropped claims and roles (no file deletion, behavior removed)

- "One incident per Recon hypothesis" → hypotheses stay on the campaign blackboard.
- Red-authored oracle accepted on its own → needs an Arbiter-derived control (§7).
- A fixed, narrow business-invariant probe schema → rejected; invariants reuse the existing
  flexible scenario machinery instead (§7.2).
- "Graph finds vulnerabilities with 0 LLM tokens" in `docs/paymesh-2026-benchmark/README.md` and the
  pitch deck → rewritten as "graph scopes where to look".
- Demo fixtures as evidence → demo only (§11.3 rule 9).

### 12.4 Kept unchanged

`engine/` (code graph, sandbox, guardrails), `shield/` (gateway, containment, rollouts, deployment),
`roles/arbiter/trustGate.ts` and the `heldOut` import rule, `roles/containment-officer/`,
`roles/security-gatekeeper/`, `roles/threat-intel-analyst/threatIntel.ts` (called by
`advisory-analyst`), `signals/intel/` parsers (`osv`, `lockfile`, `symbolVerifier`),
`integrations/`, `core/`, `fixtures/targets/*` (demo).

### 12.5 Frontend (`frontend/src/`)

| Path | Status | Purpose |
| :--- | :--- | :--- |
| `features/campaigns/` | [NEW] | Live campaign view: attack tree, blackboard, agents, steering (hints, pause, stop) |
| `features/incidents/` | [CHANGED] | Evidence bundle, impact facts, feedback actions (TP / FP / accepted risk / duplicate) |
| `features/playbooks/` | [NEW] | List, version history (incl. skill versions), regression results, activation request |
| `features/settings/` (targets) | [CHANGED] | Business invariants (free text), rules of engagement, fallback test accounts |
| `features/benchmarks/` | [NEW] | Renders `docs/benchmarks/red-team/*.json` for the demo |
| `shared/api/campaignsApi.ts`, `playbooksApi.ts`, `feedbackApi.ts` | [NEW] | Typed clients |
| `contracts/` | [CHANGED] | Zod schemas for the new payloads |

This part of the plan, with the API contracts frontend can start mocking against immediately, is
mirrored in the shared Eraser workspace (`MoMo ShieldOps — Red Team Redesign`) so backend and
frontend work from the same picture without blocking on each other.

## 13. Migration from the current pipeline

| Today | After |
| :--- | :--- |
| Flow B: Recon emits hypotheses → one incident each | Audit campaign → only confirmed findings become incidents |
| `02-reachability` + `03-exploit` for advisories | Advisory campaign §6 (steps 1–4), VEX on early exit |
| Flow C: Triage verdict → hypothesis → incident | Triage verdict → focused campaign (playbook chosen by anomaly kind) |
| Red authors exploit + oracle | Red authors exploit; Arbiter derives controls; invariants preferred (§7.2) |
| `05-engagement`, `06-rollout`, publish | Kept; Blue split into 3 agents + `patch-strategy-improver`; held-out from `variant-adversary` |

### 13.0 Branch and baseline (do this before any new code)

1. Commit and push the current state in full, so it is a clean revert point.
2. Run B1 (§11.2) on `dev` targets (VAmPI, NodeGoat) against the **current** system once; store the
   result as the fixed `v1` baseline (`bench/red-team/baselines/v1-archive.json`). This is the only
   chance to measure `v1` — it will not exist in the working tree after the next step.
3. Open one long-lived branch, `feature/red-team-v2`. Delete the files in §12.2 outright on this
   branch, then build the system to this spec on it.
4. `develop` stays on the current, working system for the whole build — frontend keeps working from
   the API contracts in §12.5 / the Eraser workspace, not from a live `develop`.
5. Merge `feature/red-team-v2` into `develop` **only** once the new system meets or beats the
   archived `v1` baseline on the `test` split (§11.3). This is a single merge, not a sequence of
   partial merges.

### 13.1 Build order inside the branch

0. **Benchmark harness**: `bench/red-team/` runner, pinned targets, answer keys committed with
   SHA-256, B3 bogus-proof set — needed to produce the `v1` baseline in 13.0 step 2 before anything
   else is deleted.
1. **Foundations**: markdown loaders (agents/skills/playbooks) + IAM check; `AgentRuntime`;
   campaign entity + blackboard; sandbox lifecycle split (§3.2); DB migration `0005`.
2. **Arbiter v2**: differential oracle, control derivation; `invariant-operationalizer` + freeze
   reuse (§7.2); B3 re-run (old vs new Arbiter, incl. invariant-path cases).
3. **First playbook end-to-end**: `api1-bola` with `red-lead`, `surface-mapper`, `authz-prober`,
   `exploit-author`; B1 on VAmPI (dev).
4. **Remaining playbooks** (`api5`, `api3`, `api6`, `api2`) + `impact-analyst`.
5. **Advisory chain** with VEX output; B2.
6. **Engineer features**: feedback + invariants + scope (MVP), then live steering, then playbook
   editor with regression (§10); B5.
7. **Self-improvement loop**: `skill-improver`, `patch-strategy-improver`, shared activation gate
   (§10.2).
8. **Blue split** + `variant-adversary`; B4.
9. **Scored run on the `test` split**, merge per 13.0 step 5; pitch claims rebuilt from the
   generated report.
