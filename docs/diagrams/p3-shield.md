# P3 diagrams — Shield Gateway, human-approved containment, staging canary

Mermaid sources (GitHub renders them inline). They describe the code on `feat/p3-shield-gateway`
after the pivot in `d8a4917`: the canary runs **only on a staging replica with synthetic traffic**
and is evidence for the Draft PR; containment **always** waits for a human. Nothing here deploys to
production or merges code.

## 1. Architecture

```mermaid
flowchart LR
  subgraph Clients
    T["Client traffic<br/>legit + attacker"]
    UI["Web UI (AntFlow)"]
  end

  subgraph Backend["Backend process"]
    direction TB
    API["Control-plane API :4310<br/>Fastify /api/v1"]
    GW["Shield Gateway :4330<br/>separate Fastify instance<br/>/t/:orgId/:targetId/*"]
    GC["GatewayControl (in memory)<br/>routes · rules · weight · salt<br/>per-variant metrics window"]
    CS["ContainmentService<br/>propose → approve → arm"]
    RC["RolloutController<br/>ticker 1s · evaluator"]
    DP["DeploymentPort (local_docker)"]
    DB[("SQLite<br/>traffic_events (PII-masked)<br/>containment_actions · rollouts")]
  end

  subgraph Docker["Staging replica (Docker, 127.0.0.1 only)"]
    S["stable<br/>target root"]
    C["candidate<br/>finding worktree @ verified commit"]
  end

  T -->|HTTP| GW
  UI -->|Bearer| API
  GW -->|decide| GC
  GW -->|forward| S
  GW -->|forward, weight %| C
  GW -->|batched, masked| DB
  API --> CS --> GC
  API --> RC --> GC
  RC --> DP --> S
  DP --> C
  CS --> DB
  RC --> DB
```

The gateway shares the backend process but only talks to the rest through `GatewayControl`, so a
rollback is one in-memory write (`setWeight(0)`).

## 2. Gateway request decision

```mermaid
flowchart TD
  R["Request /t/:org/:target/*"] --> K{"route registered?"}
  K -- no --> U["404 unknown target"]
  K -- yes --> P{"x-antflow-probe valid HMAC<br/>for this rollout<br/>AND client is loopback?"}
  P -- yes --> PC["forward to candidate<br/>(skips rules, excluded from metrics)"]
  P -- no --> M{"matches an ARMED<br/>containment rule?"}
  M -- yes --> B["403 blocked_by_containment<br/>record hit"]
  M -- no --> H["principal = sha256(salt ∥ Authorization or IP)"]
  H --> V{"bucket(principal) below weight%?"}
  V -- yes --> FC["forward to candidate"]
  V -- no --> FS["forward to stable"]
```

`x-antflow-demo-actor` (legit / attacker) is only stored for the M2/M3 display metrics; it never
feeds a block or rollback decision.

## 3. Incident pipeline (v6 after the pivot)

```mermaid
flowchart TD
  A["Advisory / audit"] --> TR["triaging"]
  TR --> EX["exploiting<br/>Red replays exploit in sandbox"]
  EX -->|confirmed| CR["contained_remediating"]
  CR --> CT["contain step<br/>deriveSignatureRule → pending_approval"]
  CT -.->|human approves| ARM["rule armed on gateway<br/>(expires ≤ 7 days)"]
  CR --> EN["Red ↔ Blue engagement"]
  EN --> TG["§9 checks: tests, judge patch session, integrity<br/>+ change class + autonomy level"]
  TG -->|level 3 or not verified| PUB
  TG -->|level 2: verified, stateless,<br/>policy.level2Enabled| RO["rollout step<br/>staging canary"]
  RO -->|passed| PUB["publish step<br/>Draft PR (+ canary evidence)"]
  RO -->|rolled back / aborted| ESC["escalated<br/>no Draft PR, human review"]
  PUB --> HM{"human merges PR?"}
  HM -- yes --> RES["resolved (PR merged)<br/>containment stays armed"]
  RES --> DEP["Human deployment attestation<br/>(not automatically verified)"]
  DEP --> LIFT["org_admin approves removing Shield"]
```

## 4. State machines

### Incident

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
  contained_remediating --> rolling_out
  contained_remediating --> awaiting_approval
  contained_remediating --> pr_opened
  contained_remediating --> escalated
  rolling_out --> contained_remediating: canary ended
  awaiting_approval --> pr_opened
  awaiting_approval --> escalated
  pr_opened --> resolved: human merge
  pr_opened --> escalated
  escalated --> contained_remediating
  escalated --> resolved
  resolved --> [*]
  note right of rolling_out
    Staging only. Never goes to resolved
    directly (invariant P-1).
  end note
```

`failed` and `cancelled` are reachable from every non-terminal state and are omitted.

### Finding

```mermaid
stateDiagram-v2
  [*] --> confirmed
  confirmed --> engaging
  engaging --> verified
  engaging --> escalated
  verified --> rolling_out
  verified --> published
  verified --> escalated
  rolling_out --> verified: canary passed
  rolling_out --> reverted: canary failed
  reverted --> engaging
  reverted --> escalated
  published --> merged
  published --> escalated
  escalated --> engaging
  merged --> [*]
```

`rejected` is reachable from every non-terminal state and is omitted.

### Rollout (staging canary)

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> starting: assertRolloutAllowed
  pending --> aborted
  starting --> canary: candidate healthy, weight = step 1
  starting --> rolled_back
  starting --> aborted
  canary --> canary: step passed, next weight
  canary --> passed: last step passed
  canary --> rolled_back: violation / manual
  canary --> aborted: human stop
  passed --> [*]
  rolled_back --> [*]
  aborted --> [*]
```

There is no way back from `rolled_back`: a retry is a new rollout with a new `diffSha256`.

### Containment action

```mermaid
stateDiagram-v2
  [*] --> pending_approval: contain step proposes rule
  pending_approval --> active: human approves
  pending_approval --> lifted: human rejects
  pending_approval --> expired: approval TTL 24h
  active --> active: org_admin renewal, unexpired only
  active --> lifted: org_admin, deployment attested or emergency
  active --> expired: expiresAt (7 days)
  lifted --> [*]
  expired --> [*]
```

A signed Autonomy Policy never arms a rule by itself, and neither a canary rollback nor a PR merge lifts one (P-3). Deployment confirmation is a manual human attestation; normal removal needs this attestation. Emergency removal requires an explicit override and reason. Expiry stops protection without resolving the incident.

## 5. Containment approval flow

```mermaid
sequenceDiagram
  autonumber
  participant P as Pipeline (contain step)
  participant CS as ContainmentService
  participant AR as approval_requests
  participant H as Human (Incident / Approvals page)
  participant GC as GatewayControl
  P->>CS: activate(incident, rule)
  CS->>AR: insert scope=gateway_containment, ttl 24h
  CS-->>P: action pending_approval
  H->>CS: decide(action, approved)
  CS->>AR: pending → approved → consumed
  CS->>CS: pending_approval → active, expiresAt = now + 7d
  CS->>GC: setRules(target, armed rules)
  Note over GC: next matching request → 403
  CS-->>H: CONTAINMENT_ACTIVATED
```

## 6. Canary evaluator (one tick, every 1s)

```mermaid
flowchart TD
  T["tick(rollout in canary)"] --> POL{"policy still active<br/>and level2Enabled?"}
  POL -- no --> RB["rollback"]
  POL -- yes --> HS["hard signals<br/>health every tick<br/>exploit replay + invariants ≤ every 5s<br/>(probe token → candidate)"]
  HS --> H1{"health failed ×2, invariant failed,<br/>or exploit NOT blocked?"}
  H1 -- yes --> RB
  H1 -- no --> N{"candidate requests this step<br/>≥ minRequestsPerStep?"}
  N -- no --> CE{"elapsed ≥ maxStepSeconds?"}
  CE -- yes --> RBI["rollback: insufficient traffic"]
  CE -- no --> W["wait"]
  N -- yes --> ST{"same 10s window, candidate vs stable:<br/>5xx delta above max5xxDeltaPct<br/>OR (p95 above ratio × stable AND Δp95 ≥ minP95DeltaMs)<br/>OR business success drop above max"}
  ST -- yes --> RB
  ST -- no --> HO{"elapsed ≥ holdSeconds<br/>and fresh probe results?"}
  HO -- no --> W
  HO -- yes --> ADV{"last step?"}
  ADV -- no --> NX["next weight, reset window"]
  ADV -- yes --> PASS["passed → resume pipeline → Draft PR"]
```

The p95 rule needs **both** bounds so a 6ms → 10ms jitter on a fast route is not a regression.
At 100% the stable side has no traffic, so the last stable window that had traffic is the baseline.

## 7. Rollback ordering

```mermaid
sequenceDiagram
  autonumber
  participant RC as RolloutController
  participant GC as GatewayControl
  participant DB as rollouts table
  participant DP as DeploymentPort
  participant I as Incident
  RC->>GC: setWeight(0)  (t0, in memory)
  Note over RC: rollbackLatencyMs = now − detectedAt
  RC->>GC: countSince(candidate, startedAt) → M6
  RC->>DB: status rolled_back, reason, latency, step metrics
  RC->>DP: stop candidate, keep stable
  RC->>GC: setUpstreams(stable only) — rules untouched
  RC->>I: ROLLOUT_ROLLED_BACK → finding & incident escalated
```

Traffic leaves the candidate before anything is persisted; containment is never touched.

## 8. Metric windows (`GET /incidents/:id/metrics`)

```mermaid
gantt
  dateFormat HH:mm
  axisFormat %H:%M
  title Windows over traffic_events for one incident
  section Incident
  openedAt − 10 min → containedAt      :before, 10:00, 10m
  containedAt → lifted/expired/now     :after, 10:10, 20m
  section Canary
  latest rolled_back endedAt → end     :rb, 10:22, 8m
```

- **M1** time from `openedAt` to containment, first verified Trust Report, and resolved (human merge).
- **M2** attacker success = attacker request, not blocked, 2xx; computed for each window above.
  "no data" means the denominator is 0, never a fake 0%.
- **M3** legit requests blocked while containment is active.
- **M6** rollback latency and candidate requests before rollback, from the rolled-back rollout.
