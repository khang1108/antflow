# P4 Completion & Unified SOC War Room — Architecture & Workflow Diagrams

Companion diagrams to [`docs/SYSTEM_GUIDE.md`](../SYSTEM_GUIDE.md), [`docs/[SPEC] - General.md`](../%5BSPEC%5D%20-%20General.md) (`v6.3`), [`docs/architecture.md`](../architecture.md) (ADRs 005–007), and [`backend/README.md`](../../backend/README.md). Standalone SVG counterparts live in `docs/diagrams/p4-signal-convergence.svg`, `docs/diagrams/p4-worker-swimlane.svg`, `docs/diagrams/v63-end-to-end-workflow.svg`, and `docs/diagrams/soc-war-room-chat.svg`.

---

## 1. End-to-End P4 Signal Convergence & Governance Architecture

```mermaid
flowchart LR
  subgraph Sources["Three Signal Sources (P4)"]
    direction TB
    SA["Flow A · OSV Watchdog<br/>15m tick + POST /watchdog/poll<br/>per-org maxNewIncidents cap<br/>npm · PyPI · Composer · Maven"]
    SB["Flow B · Code Audit<br/>POST /security/audits<br/>+ GET/POST /targets/:id/audit-schedule<br/>(off | nightly_diff | weekly_full)"]
    SC["Flow C · Runtime Anomaly<br/>2m gateway heuristic window<br/>5xx · 401/403 · invariant probe<br/>GET /monitoring/anomalies"]
  end

  subgraph Core["Unified Control-Plane Pipeline (:4310)"]
    direction TB
    SUBJ["ExploitSubject<br/>(Advisory | AuditHypothesis)"]
    EXP["03-exploit · Red Team<br/>Docker --network=none<br/>FrozenImpactOracle (SHA-256)"]
    CONT["04-contain · Signature Rule<br/>+ Containment Officer<br/>(500-legit FP replay + rationale)"]
    HUNT["Historical Hunt<br/>30d redacted request_excerpt replay<br/>firstSeenAt · lastSeenAt · pre-disclosure"]
    ENG["05-engagement · Red ↔ Blue<br/>≤3 rounds/run (rerun ceiling 12)<br/>Trust Gate G1–G7 (deterministic)"]
    GK["Security Gatekeeper<br/>Advisory diff review<br/>(can only lower Autonomy 2 → 3)"]
    OUT["06-rollout & Publish<br/>Staging Canary (:4330)<br/>or Single-Use Human Approval → Draft PR"]
  end

  subgraph Surfaces["Human-Centered SOC Workspace (:4173)"]
    direction TB
    SIG["Signal Sources & Admin<br/>Watchdog Poll · Audit Schedules<br/>Anomaly Clusters · Secret-Blind Runtime Status"]
    CMD["Incident Command & Approvals<br/>Hypothesis View · Hunt Summary<br/>Containment FP Review · Gatekeeper Card"]
    CAMP["3D Multi-Department Campus<br/>All Departments + Per-Repo Rooms<br/>+ Right-Dock Telegram SOC War Room<br/>(1-Way Redacted SSE Projection)"]
  end

  SA --> SUBJ
  SB --> SUBJ
  SC --> SUBJ
  SUBJ --> EXP
  EXP --> CONT
  EXP --> ENG
  CONT -- "Human approves block_signature" --> HUNT
  ENG --> GK --> OUT

  Core -- "Redacted REST + SSE (1-way)" --> SIG
  Core -- "Redacted REST + SSE (1-way)" --> CMD
  Core -- "Redacted runtime_events SSE (1-way)" --> CAMP
```

---

## 2. P4 Multi-Worker Sequence Workflow (Advisory-Only AI · Deterministic Verification)

```mermaid
sequenceDiagram
  autonumber
  actor Admin as Human Admin / Approver
  participant Src as Signal Source (A: OSV / B: Audit / C: Anomaly)
  participant Pipe as Incident Pipeline (:4310)
  participant Red as Red Team + Arbiter (Sandbox)
  participant CO as Containment Officer
  participant GW as Shield Gateway (:4330) + Hunt
  participant Blue as Blue Team + Trust Gate (G1–G7)
  participant GK as Security Gatekeeper
  participant War as 3D Campus & Telegram War Room (SSE)

  Src->>Pipe: Open incident (source: cve | audit | runtime) + ExploitSubject
  Pipe-->>War: SSE INCIDENT_OPENED / RUNTIME_DETECTION
  Pipe->>Red: Run PoC against target inside --network=none Docker
  Red-->>Pipe: EXPLOIT_CONFIRMED + FrozenImpactOracle
  Pipe-->>War: SSE EXPLOIT_CONFIRMED

  par Propose Containment & FP Replay
    Pipe->>CO: Derive deterministic block_signature + replay 500 legit excerpts
    CO-->>Pipe: lifecycle_json.$.review (falsePositiveRate + rationale, rule stays pending_approval)
    Admin->>GW: POST /containment/:id/decision (Approve)
    GW->>GW: Arm rule + run 30-day Historical Hunt over request_excerpt
    GW-->>War: SSE CONTAINMENT_ACTIVATED + HUNT_COMPLETED
  and Adversarial Patch & Verification
    Pipe->>Blue: ContextPack (isolated from Red internal reasoning & held-out variants)
    Blue-->>Pipe: Worktree patch + G1–G7 deterministic TrustReport (verified)
    Pipe-->>War: SSE REMEDIATION_PLAN_READY + ROUND_HELD + TRUST_GATE_RESULT
    Pipe->>GK: Read redacted git diff (advisory review)
    GK-->>Pipe: PASS_ADVISORY | WARN_NEEDS_ATTENTION | BLOCK_RECOMMENDED (2 → 3 only)
  end

  Pipe-->>Admin: Staging Canary (Level 2) or Awaiting Human Approval → GitHub Draft PR
  Note over War,Blue: One-Way Boundary: buildRedContext / buildBlueContext NEVER read War Room chat
```

---

## 3. Unified 3D Multi-Department Campus & Right-Dock Telegram SOC War Room Dataflow

```mermaid
flowchart TD
  SSE["Backend SSE Stream<br/>GET /api/v1/security/incidents/:id/events<br/>(SecretRedactor + piiMasker)"]
  FLEET["Fleet Coordination & Graph APIs<br/>GET /fleet/departments · GET /fleet-graph"]

  SSE --> ACT["useIncidentActivity.ts<br/>Maps INCIDENT_OPENED, RUNTIME_DETECTION,<br/>HUNT_COMPLETED, ROUND_BYPASSED, TRUST_GATE_RESULT..."]
  ACT --> GROUP["warRoomChat.ts · groupWarRoomMessages()<br/>5-min same-role runs · chibi avatar · SVG tail<br/>incident Reply header · @role & text filters"]

  FLEET --> SWITCH["VirtualOfficePage.tsx<br/>Department Switcher: All Departments (N) | Fleet Command (1) | Repo (8)"]

  SWITCH -- "activeDepartmentId === 'all'" --> CAMPUS["CampusViewport3D.tsx<br/>Isometric Multi-Repo Campus + Glowing Conduits"]
  SWITCH -- "single department" --> ROOM["OfficeViewport3D.tsx + OfficeRosterPanel<br/>Department-scoped workers & desks"]

  ROOM -- "Select worker" --> INSP["OfficeInspectorPanel.tsx<br/>(Right edge: 404px)"]
  GROUP --> WAR["WarRoomChatPanel.tsx<br/>Floating Right-Bottom Dock (right-3 bottom-3)<br/>Auto-slides translate3d(-404px,0,0) when Inspector opens"]
```
