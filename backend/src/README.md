# AntFlow Backend (`backend/src/`) — Tài Liệu Kiến Trúc, Workflow & Hướng Dẫn Review

> Tài liệu này tổng hợp toàn bộ kiến trúc, luồng xử lý (workflows), cấu trúc module, state machines, các rào chắn bảo mật (invariants) và lộ trình đọc/review mã nguồn trong `backend/src/`.
>
> Mục tiêu: giúp bạn nắm bắt nhanh bức tranh tổng thể và đi sâu vào từng phân hệ mà không bị "ngợp" trước tốc độ code của AI.

---

## Mục Lục

1. [Tổng quan kiến trúc (High-Level Architecture)](#1-tổng-quan-kiến-trúc-high-level-architecture)
2. [Bản đồ cấu trúc thư mục & Modules (`backend/src/`)](#2-bản-đồ-cấu-trúc-thư-mục--modules-backendsrc)
3. [Đội ngũ 8 Digital Workers cố định & Cơ chế IAM](#3-đội-ngũ-8-digital-workers-cố-định--cơ-chế-iam)
4. [Workflow chính: End-to-End Incident Response Pipeline](#4-workflow-chính-end-to-end-incident-response-pipeline)
   - [4.1 Luồng 7 bước tuần tự trong `incidentPipeline.ts`](#41-luồng-7-bước-tuần-tự-trong-incidentpipelinets)
   - [4.2 Vòng lặp đối kháng Red ↔ Blue & Trust Gate G1–G7](#42-vòng-lặp-đối-kháng-red--blue--trust-gate-g1g7)
   - [4.3 State Machines (Incident, Finding, Rollout)](#43-state-machines-incident-finding-rollout)
5. [Deep Dive các phân hệ kỹ thuật quan trọng](#5-deep-dive-các-phân-hệ-kỹ-thuật-quan-trọng)
   - [5.1 Native Security Graphify (`code-graph/`)](#51-native-security-graphify-code-graph)
   - [5.2 Docker Sandbox, Guardrails & 7+ IAM-Gated Tools](#52-docker-sandbox-guardrails--7-iam-gated-tools)
   - [5.3 Shield Gateway, Level-1 Containment & Level-2 Staging Canary](#53-shield-gateway-level-1-containment--level-2-staging-canary)
   - [5.4 Bad Patch Bench & Cost Recorder](#54-bad-patch-bench--cost-recorder)
   - [5.5 Luồng Audit DAG (`dagCompiler` / `dagExecutor`)](#55-luồng-audit-dag-dagcompiler--dagexecutor)
6. [Background Jobs & HTTP API Surface](#6-background-jobs--http-api-surface)
7. [Mô hình dữ liệu SQLite (`db/schema.ts`)](#7-mô-hình-dữ-liệu-sqlite-dbschemats)
8. [Lộ trình đọc & Checklist Review Code](#8-lộ-trình-đọc--checklist-review-code)

---

## 1. Tổng quan kiến trúc (High-Level Architecture)

Khi chạy [`server.ts`](./server.ts), backend khởi động **hai Fastify HTTP server tách biệt hoàn toàn** và kết nối qua một Dependency Injection container tập trung tại [`container.ts`](./container.ts):

1. **Control Plane API ([`app.ts`](./app.ts))**
   - Phục vụ Frontend Web (`http://127.0.0.1:4173`) qua `/health` và `/api/v1/*`.
   - Gắn `x-correlation-id` cho mọi request (`onRequest` hook), xử lý lỗi tập trung qua [`registerErrorHandler`](./core/errors/errorHandler.ts).
   - Toàn bộ route nghiệp vụ đều chạy xác thực opaque Bearer token qua [`authGuard.ts`](./core/http/authGuard.ts) và kiểm soát quyền theo `orgId` + role (`org_admin`, `member`, ...).

2. **Shield Gateway ([`gateway/gatewayServer.ts`](./gateway/gatewayServer.ts))**
   - Một instance Fastify độc lập, mặc định lắng nghe loopback (`127.0.0.1:4330`), **không bao giờ** mount các route của Control Plane.
   - Đứng làm reverse proxy trước ứng dụng mục tiêu tại đường dẫn `/t/:orgId/:targetId/*`:
     - Chặn request khớp **Level-1 Containment Rule** (`403 blocked_by_containment`).
     - Chia traffic giữa `stable` và `candidate` trong giai đoạn **Level-2 Staging Canary** (`x-antflow-variant`).
     - Thu thập latency, status code, hit rule vào cửa sổ trượt 10s ([`metricsWindow.ts`](./gateway/metricsWindow.ts)) và ghi [`traffic_events`](./db/schema.ts).

3. **DI Container & Persistence ([`container.ts`](./container.ts), [`db/client.ts`](./db/client.ts))**
   - SQLite + Drizzle ORM (36 bảng, migrations `0001`–`0011`), mọi repository đều lọc theo `orgId`.
   - Graceful shutdown: khi nhận `SIGINT`/`SIGTERM`, `app.close()` tự động dừng toàn bộ background jobs (`outboxDispatcher`, `prStatusPoller`, `containmentJob`, `rolloutTicker`), dừng `gateway`, dừng các staging containers của `deployment`, và đóng DB.

```mermaid
flowchart TD
    UI["Frontend Web / Client"] -->|"REST + SSE (/api/v1/*)"| CP["Control Plane API (app.ts)"]
    Traffic["Demo / Probe Traffic"] -->|"/t/:orgId/:targetId/*"| GW["Shield Gateway (gatewayServer.ts :4330)"]

    subgraph Core["Container & Domain Services (container.ts)"]
        CP --> Auth["Auth & OAuth/OIDC (modules/auth)"]
        CP --> Workers["Workers & IAM (modules/workers)"]
        CP --> IncSvc["Incidents, Targets, Advisories (modules/incidents)"]
        CP --> Pol["Remediation Policies (modules/policies)"]
        CP --> Int["Integrations: GitHub App & LLM Vault (modules/integrations)"]
        CP --> Jobs["Background Jobs (jobs/)"]
    end

    subgraph Engine["Security Engine (modules/security-engine/)"]
        Jobs --> Pipeline["IncidentPipeline (jobQueue concurrency=2)"]
        Pipeline --> Intel["1. Intel & Exposure (intel/)"]
        Pipeline --> Graph["2. Security Graphify (code-graph/)"]
        Pipeline --> Exploit["3. Exploit & Frozen Oracle (workforce/exploitPhase + arbiter)"]
        Pipeline --> Engage["5. Red <-> Blue Engagement + Trust Gate G1-G7"]
        Exploit --> Sandbox["Docker Sandbox (--network=none)"]
        Engage --> Sandbox
        Engage --> Classifier["ChangeClassifier (stateless vs stateful)"]
    end

    subgraph RuntimeControl["Runtime Defense & Delivery"]
        Pipeline --> Contain["4. Level-1 Containment (modules/containment)"]
        Pipeline --> Rollout["6. Level-2 Staging Canary (modules/rollouts)"]
        Pipeline --> Pub["7. GitHub Draft PR Publisher (integrations/github)"]
        Contain <-->|"Sync Rules / Rule Hits"| GW
        Rollout <-->|"Traffic Split / Probes / Metrics"| GW
        Rollout --> Deploy["LocalDockerDeployment (modules/deployment)"]
    end

    Core --> DB[("SQLite + Drizzle ORM (db/schema.ts)")]
    Engine --> DB
    RuntimeControl --> DB
```

---

## 2. Bản đồ cấu trúc thư mục & Modules (`backend/src/`)

| Đường dẫn | Vai trò chính | Các file trọng tâm |
| :--- | :--- | :--- |
| **Root** | Bootstrap server, Fastify app và DI container | [`server.ts`](./server.ts), [`app.ts`](./app.ts), [`container.ts`](./container.ts) |
| [`api/`](./api/router.ts) | Mount `/health` và `/api/v1/*` routes | [`router.ts`](./api/router.ts), [`v1/router.ts`](./api/v1/router.ts), [`auth.routes.ts`](./api/v1/auth.routes.ts), [`workers.routes.ts`](./api/v1/workers.routes.ts), [`integrations.routes.ts`](./api/v1/integrations.routes.ts), [`security.routes.ts`](./api/v1/security.routes.ts) |
| [`core/`](./core/config/env.ts) | Env parser (Zod), AppError hierarchy, HTTP auth guard, crypto & Vault AES-GCM, Pino pretty logger | [`config/env.ts`](./core/config/env.ts), [`errors/appErrors.ts`](./core/errors/appErrors.ts), [`http/authGuard.ts`](./core/http/authGuard.ts), [`security/vaultCrypto.ts`](./core/security/vaultCrypto.ts) |
| [`db/`](./db/schema.ts) | Kết nối SQLite, schema 36 bảng và 11 file SQL migrations | [`client.ts`](./db/client.ts), [`schema.ts`](./db/schema.ts), [`migrations/`](./db/migrations/0001_initial.sql) |
| [`repositories/`](./repositories/types.ts) | Drizzle repositories lõi (luôn scoped theo `orgId`) | [`organizationRepository.ts`](./repositories/organizationRepository.ts), [`workerRepository.ts`](./repositories/workerRepository.ts), [`capabilityGrantRepository.ts`](./repositories/capabilityGrantRepository.ts), [`assignmentRepository.ts`](./repositories/assignmentRepository.ts), [`auditRepository.ts`](./repositories/auditRepository.ts), [`canvasRepository.ts`](./repositories/canvasRepository.ts) |
| [`gateway/`](./gateway/gatewayServer.ts) | Reverse proxy Shield Gateway tách biệt Control Plane | [`gatewayServer.ts`](./gateway/gatewayServer.ts), [`gatewayControl.ts`](./gateway/gatewayControl.ts), [`ruleEngine.ts`](./gateway/ruleEngine.ts), [`trafficSplit.ts`](./gateway/trafficSplit.ts), [`metricsWindow.ts`](./gateway/metricsWindow.ts), [`piiMasker.ts`](./gateway/piiMasker.ts) |
| [`jobs/`](./jobs/incidentPipeline.ts) | Hàng đợi job và 4 background pollers/dispatchers | [`jobQueue.ts`](./jobs/jobQueue.ts), [`incidentPipeline.ts`](./jobs/incidentPipeline.ts), [`outboxDispatcher.ts`](./jobs/outboxDispatcher.ts), [`prStatusPoller.ts`](./jobs/prStatusPoller.ts), [`containmentJob.ts`](./jobs/containmentJob.ts), [`rolloutTicker.ts`](./jobs/rolloutTicker.ts) |
| [`modules/auth/`](./modules/auth/auth.service.ts) | Local auth (scrypt + opaque session token) & OAuth/OIDC (Google, FPT SSO, GitHub) | [`auth.service.ts`](./modules/auth/auth.service.ts), [`providers/oidc.provider.ts`](./modules/auth/providers/oidc.provider.ts), [`providers/github.provider.ts`](./modules/auth/providers/github.provider.ts) |
| [`modules/workers/`](./modules/workers/workers.service.ts) | Quản lý vòng đời Worker, JD versions, capability catalog & IAM guardrails | [`workers.service.ts`](./modules/workers/workers.service.ts), [`workers.capabilities.ts`](./modules/workers/workers.capabilities.ts), [`workers.stateMachine.ts`](./modules/workers/workers.stateMachine.ts) |
| [`modules/incidents/`](./modules/incidents/incidents.service.ts) | Quản lý Security Incidents, Findings, Advisories, Targets, State Machines & Metrics | [`incidents.service.ts`](./modules/incidents/incidents.service.ts), [`incidents.stateMachine.ts`](./modules/incidents/incidents.stateMachine.ts), [`incidentDetailView.ts`](./modules/incidents/incidentDetailView.ts), [`incidentMetrics.ts`](./modules/incidents/incidentMetrics.ts), [`securityTargets.repository.ts`](./modules/incidents/securityTargets.repository.ts), [`securityAdvisories.repository.ts`](./modules/incidents/securityAdvisories.repository.ts) |
| [`modules/monitoring/`](./modules/monitoring/trafficMonitor.ts) | Tổng hợp chỉ số traffic & phát hiện bị chặn trên Shield Gateway (chỉ đọc `traffic_events`) | [`trafficMonitor.ts`](./modules/monitoring/trafficMonitor.ts) |
| [`modules/policies/`](./modules/policies/policies.service.ts) | Ký & thu hồi `RemediationPolicy` (Draft PR eligibility + `AutonomyPolicyReader` cho Level 2) | [`policies.service.ts`](./modules/policies/policies.service.ts), [`policies.repository.ts`](./modules/policies/policies.repository.ts) |
| [`modules/containment/`](./modules/containment/containment.service.ts) | Level 1: sinh rule chặn từ Round-0 exploit, xin duyệt tay, sync sang Shield Gateway | [`containment.service.ts`](./modules/containment/containment.service.ts), [`signature.ts`](./modules/containment/signature.ts), [`containStep.ts`](./modules/containment/containStep.ts) |
| [`modules/deployment/`](./modules/deployment/localDockerDeployment.ts) | Chạy container `stable` và `candidate` trên Docker nội bộ phục vụ staging canary | [`deploymentPort.ts`](./modules/deployment/deploymentPort.ts), [`localDockerDeployment.ts`](./modules/deployment/localDockerDeployment.ts) |
| [`modules/rollouts/`](./modules/rollouts/rolloutController.ts) | Level 2: Staging Canary pre-merge (traffic ramp, replay exploit, invariant probes, auto-rollback) | [`rolloutController.ts`](./modules/rollouts/rolloutController.ts), [`rolloutEvaluator.ts`](./modules/rollouts/rolloutEvaluator.ts), [`rolloutGuard.ts`](./modules/rollouts/rolloutGuard.ts), [`rolloutProbes.ts`](./modules/rollouts/rolloutProbes.ts), [`rolloutStep.ts`](./modules/rollouts/rolloutStep.ts) |
| [`modules/notifications/`](./modules/notifications/notifications.outbox.ts) | Transactional Outbox + retry dispatcher (3 lần) + In-App channel | [`notifications.outbox.ts`](./modules/notifications/notifications.outbox.ts), [`notifications.dispatcher.ts`](./modules/notifications/notifications.dispatcher.ts), [`channels/inAppChannel.ts`](./modules/notifications/channels/inAppChannel.ts) |
| [`modules/integrations/`](./modules/integrations/github/githubPublisher.ts) | GitHub App integration, Draft PR Publisher, TOCTOU Worktree Resolver, LLM Provider Vault | [`github/githubPublisher.ts`](./modules/integrations/github/githubPublisher.ts), [`github/findingWorktreeResolver.ts`](./modules/integrations/github/findingWorktreeResolver.ts), [`llm/llmProvider.service.ts`](./modules/integrations/llm/llmProvider.service.ts), [`llm/bedrockInferenceProfiles.ts`](./modules/integrations/llm/bedrockInferenceProfiles.ts) |
| [`modules/security-engine/`](./modules/security-engine/index.ts) | Lõi phân tích & AI Agents (xem chi tiết bên dưới) | `intel/`, `code-graph/`, `sandbox/`, `tools/`, `guardrails/`, `targets/`, `skills/`, `variants/`, `remediation/`, `workforce/`, `arbiter/`, `bench/`, `llm/`, `contracts/` |

---

## 3. Đội ngũ 8 Digital Workers cố định & Cơ chế IAM

Từ bản P1.5, người dùng **không tự tạo custom worker** nữa. Khi một tổ chức (`orgId`) được tạo qua sign-up hoặc OAuth lần đầu, [`provisionResponseTeam`](./modules/security-engine/workforce/coreWorkers.ts) tự động seed **đúng 8 Core Workers cố định** (và [`ensureResponseTeam`](./modules/security-engine/workforce/coreWorkers.ts) tự heal nếu thiếu):

| Slug (`CoreWorkerSlug`) | Tên hiển thị | Model Tier | Vai trò chính trong hệ thống |
| :--- | :--- | :--- | :--- |
| `recon-threat-modeler` | Recon & Threat Modeler | `fast` | Đọc `CodeGraphArtifact` (`ENTRY -> GUARD -> SINK`), đề xuất tối đa 8 giả thuyết tấn công |
| `red-team-verifier` | Red Team Operator | `strong` | Boot app thật trong Docker sandbox `--network=none`, chạy PoC & gửi `FrozenImpactOracle` (GET-only) |
| `patch-engineer` | Blue Team Engineer | `strong` | Viết `RemediationPlan` và sửa code trong worktree riêng của từng finding |
| `security-gatekeeper` | Security Gatekeeper | `fast` | Rà soát patch, bằng chứng Trust Gate & đệ trình `ApprovalRequest` (luồng Audit DAG) |
| `threat-intel-analyst` | Threat Intel Analyst | `fast` | Phân tích Advisory (OSV/CVE), đối chiếu lockfile & mức độ phơi nhiễm |
| `containment-officer` | Containment Officer | `fast` | Đề xuất rule chặn Level-1 trên Shield Gateway sau khi exploit được xác nhận |
| `triage-hunt-analyst` | Triage & Hunt Analyst | `fast` | Đối chiếu mã nguồn, loại bỏ false positive và phân loại reachability |
| `arbiter` | Arbiter | `fast` | Trọng tài độc lập đánh giá `FrozenImpactOracle` (`false` trước exploit → `true` sau exploit) |

### Quy tắc IAM & Bảo vệ leo thang đặc quyền

- **Anti-privilege escalation ([`assertGrantsWithinProfile`](./modules/security-engine/workforce/coreWorkers.ts)):** Nếu trong DB có sẵn worker trùng `roleTitle` nhưng giữ grant rộng hơn profile chuẩn, hệ thống throw `ConflictError` chứ không bao giờ tin mù quáng theo tên.
- **Thứ tự ưu tiên IAM ([`workers.capabilities.ts`](./modules/workers/workers.capabilities.ts)):**
  ```text
  hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny
  ```
- **Lưu ý sống còn khi đọc code IAM:** Khi kiểm tra quyền lúc runtime ([`iamGate.ts`](./modules/security-engine/guardrails/iamGate.ts)), **bắt buộc phải gọi `listEffectiveByWorker()`** (giữ nguyên các dòng `effect === 'deny'`), tuyệt đối **không dùng `listActiveByWorker()`** (vì hàm đó lọc bỏ dòng `deny`).
- **Hard Deny (`HARD_DENY_ACTIONS` / Domains):** Mọi hành động thuộc domain `secrets`, `iam`, `policy`, `audit`, các verb `delete`, `force_push`, `deploy_prod`, `admin`, và các action `scm:pr:merge`, `deploy:rollout:start`, `deploy:rollout:rollback` đều bị chặn cứng.
- **Approval Ceiling (`APPROVAL_CEILING_ACTIONS`):** `scm:branch:push`, `scm:pr:create`, `scm:pr:update`, `governance:patch:apply`, `containment:action:apply`, v.v. luôn bị ép trần tối đa là `require_approval`.
- **Worker Lifecycle ([`workers.stateMachine.ts`](./modules/workers/workers.stateMachine.ts)):** `draft -> qualifying -> active -> suspended -> retired`.

---

## 4. Workflow chính: End-to-End Incident Response Pipeline

### 4.1 Luồng 7 bước tuần tự trong `incidentPipeline.ts`

Khi có advisory mới hoặc rerun một incident, `incidentPipeline.enqueue(orgId, incidentId)` đẩy job vào `jobQueue` (chống chạy trùng theo key `incident:${incidentId}`, concurrency = `2`). Mỗi step khai báo `appliesTo?: IncidentStatus[]` để khi resume từ giữa chừng (ví dụ sau khi staging canary pass hoặc human retry từ `escalated`), các bước trước đó tự động bỏ qua mà không replay sai trạng thái.

```mermaid
flowchart TD
    Start(["POST /api/v1/security/advisories hoặc /rerun"]) --> Q["JobQueue (concurrency=2, dedupe per incident)"]
    Q --> S1["Step 1: intakeStep (intel/) - Parse Advisory & Lockfile Exposure"]
    S1 --> S2["Step 2: reachabilityStep (code-graph/) - AST Security Graphify (0 LLM tokens)"]

    S2 -->|"Không cài pkg / không reachable / runtime ngoài Node-Py"| Term1(["Terminal: not_affected / not_reachable / unsupported_runtime"])
    S2 -->|"Reachable"| S3["Step 3: exploitStep (exploitPhase + arbiter) - Docker Sandbox PoC"]

    S3 -->|"Không khai thác được"| Term2(["Terminal: not_exploitable"])
    S3 -->|"Exploit thành công -> Freeze Impact Oracle"| S4["Step 4: containStep (containment/) - Đề xuất Rule chặn trên Shield Gateway"]

    S4 -->|"Pending Human Approval"| S5["Step 5: engagementStep (engagementLoop + trustGate + changeClassifier)"]
    S5 -->|"Rejected / Escalated sau 3 rounds"| Esc(["Incident: escalated (Human review)"])
    S5 -->|"Trust Gate G1-G7 PASSED -> Verified"| S6{"Step 6: rolloutStep - Autonomy Level?"}

    S6 -->|"Level 2: verified + stateless + AutonomyPolicy + deployment"| Canary["Staging Canary (localDockerDeployment + Gateway Traffic Split)"]
    Canary -->|"Canary FAILED -> Auto Rollback (giữ nguyên Containment)"| Esc
    Canary -->|"Canary PASSED -> Resume Pipeline"| S7["Step 7: publishStep (githubPublisher)"]

    S6 -->|"Level 3: Mặc định / stateful / thiếu policy"| S7
    S7 -->|"Chờ duyệt tay (ApprovalRequest) hoặc đã có Policy"| PR["1 Finding = 1 Worktree = 1 GitHub Draft PR (draft: true)"]
    PR --> Poller["prStatusPoller (theo dõi GitHub PR)"]
    Poller -->|"Human Merge PR trên GitHub"| Resolved(["Incident: resolved -> Auto-lift Gateway Containment"])
```

### 4.2 Vòng lặp đối kháng Red ↔ Blue & Trust Gate G1–G7

Đây là trái tim của P2 ([`engagementLoop.ts`](./modules/security-engine/workforce/engagementLoop.ts) + [`trustGate.ts`](./modules/security-engine/workforce/trustGate.ts)). Mục tiêu: không bao giờ tin lời LLM tự nhận *"tôi đã vá xong"*; mọi patch đều bị chấm bởi **Frozen Oracle** (được đóng băng từ lúc exploit ban đầu) và **7 cổng xác thực G1–G7 (fail-closed)**.

**Nguyên tắc Tách Biệt Thông Tin (Information Separation):**
- **Blue Team Engineer** chỉ nhận: Advisory, ExposureReport, chuỗi HTTP request thắng cuộc (`BlueWinningExploit` — không có free text của Red, không có impact check spec), và `RemediationPlan` vòng trước của chính mình. Nếu Trust Gate từ chối, Blue chỉ nhận **ID cổng lỗi + câu mô tả chung cố định** (`TRUST_GATE_FEEDBACK`), tuyệt đối không thấy held-out payload, bench data hay số lượng variant.
- **Red Team Operator** chỉ nhận: Advisory, ExposureReport, public variants và danh sách file patch vừa sửa — **không bao giờ thấy `RemediationPlan` của Blue**.
- **Held-out variants** ([`variants/heldOut.ts`](./modules/security-engine/variants/heldOut.ts)) chỉ được import duy nhất bởi [`trustGate.ts`](./modules/security-engine/workforce/trustGate.ts).

```mermaid
flowchart TD
    Start(["Finding Confirmed + FrozenImpactOracle"]) --> DepTry["Thử dependencyUpgrade (offline cache) trước khi gọi LLM"]
    DepTry --> RoundLoop["Bắt đầu Round r (1..3, timeout tổng 10 phút)"]
    RoundLoop --> Blue["Blue Team Engineer: Lập RemediationPlan + Patch trong worktree riêng"]
    Blue --> Arb1["Arbiter: Chạy lại Round-0 Exploit trên Frozen Oracle"]

    Arb1 -->|"Exploit vẫn thắng"| RoundCheck{"r < 3?"}
    Arb1 -->|"Round-0 bị chặn"| Red["Red Team Operator: Re-attack (Public + Mutators + LLM variants, tối đa 24 kịch bản)"]
    Red --> Arb2["Arbiter: Chấm các biến thể trên Frozen Oracle"]

    Arb2 -->|"Có biến thể vượt qua (bypassed)"| RoundCheck
    Arb2 -->|"Giữ vững (held)"| TG["Trust Gate G1-G7 (Fail-Closed)"]

    TG --> G1["G1: Original exploit bị chặn (Frozen Oracle)"]
    G1 --> G2["G2: Public & Red variants bị chặn"]
    G2 --> G3["G3: Held-out variants bị chặn (chỉ TrustGate đọc)"]
    G3 --> G4["G4: Pre-existing tests PASS & file test/script không bị sửa"]
    G4 --> G5["G5: Target app boot & pass runtime.healthUrl"]
    G5 --> G6["G6: Diff Scope Guard (<=5 files trừ lockfile, <=150 dòng, cấm đụng CI/config/binary/xóa route)"]
    G6 --> G7["G7: Worktree HEAD & diffSha256 khớp byte-for-byte bản đã chấm"]

    G7 -->|"Bất kỳ Gate nào FAIL"| RoundCheck
    RoundCheck -->|"Còn lượt (gửi phản hồi generic nếu fail TG)"| RoundLoop
    RoundCheck -->|"Hết 3 lượt / Timeout"| Escalate(["Finding -> escalated"])

    G7 -->|"7/7 Gate PASSED"| Classify["ChangeClassifier (diff-only): stateless vs stateful + decideAutonomyLevel"]
    Classify --> Verified(["Finding -> verified + Lưu TrustReport"])
```

### 4.3 State Machines (Incident, Finding, Rollout)

Định nghĩa tại [`incidents.stateMachine.ts`](./modules/incidents/incidents.stateMachine.ts) và [`rollouts.stateMachine.ts`](./modules/rollouts/rollouts.stateMachine.ts). Mọi chuyển trạng thái trái phép đều ném `InvalidTransition` (`409 Conflict`).

#### A. Incident Lifecycle (`INCIDENT_TRANSITIONS`)

```mermaid
stateDiagram-v2
    [*] --> received
    received --> triaging
    received --> failed
    received --> cancelled

    triaging --> not_affected
    triaging --> not_reachable
    triaging --> unsupported_runtime
    triaging --> exploiting
    triaging --> failed
    triaging --> cancelled

    exploiting --> not_exploitable
    exploiting --> contained_remediating
    exploiting --> failed
    exploiting --> cancelled

    contained_remediating --> rolling_out
    rolling_out --> contained_remediating
    contained_remediating --> awaiting_approval
    contained_remediating --> pr_opened
    contained_remediating --> escalated

    awaiting_approval --> pr_opened
    awaiting_approval --> escalated

    escalated --> contained_remediating
    escalated --> resolved

    pr_opened --> resolved
    pr_opened --> escalated

    not_affected --> [*]
    not_reachable --> [*]
    unsupported_runtime --> [*]
    not_exploitable --> [*]
    resolved --> [*]
    failed --> [*]
    cancelled --> [*]
```

#### B. Finding Lifecycle (`FINDING_TRANSITIONS`)

```mermaid
stateDiagram-v2
    [*] --> confirmed
    confirmed --> engaging
    confirmed --> rejected

    engaging --> verified
    engaging --> escalated
    engaging --> rejected

    verified --> rolling_out
    rolling_out --> verified
    rolling_out --> reverted
    rolling_out --> rejected

    reverted --> engaging
    reverted --> escalated
    reverted --> rejected

    verified --> published
    verified --> escalated
    verified --> rejected

    published --> merged
    published --> escalated
    published --> rejected

    escalated --> engaging
    escalated --> rejected

    merged --> [*]
    rejected --> [*]
```

#### C. Staging Canary Rollout Lifecycle (`ROLLOUT_TRANSITIONS`)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> starting
    pending --> aborted

    starting --> canary
    starting --> rolled_back
    starting --> aborted

    canary --> passed
    canary --> rolled_back
    canary --> aborted

    passed --> [*]
    rolled_back --> [*]
    aborted --> [*]
```

---

## 5. Deep Dive các phân hệ kỹ thuật quan trọng

### 5.1 Native Security Graphify (`code-graph/`)

Tài liệu chi tiết riêng có tại [`modules/security-engine/code-graph/README.md`](./modules/security-engine/code-graph/README.md).
- **Pipeline 0 LLM tokens:** `detect()` (lọc path an toàn, hỗ trợ `diff_scoped` theo `git diff`) → `extract` (TypeScript Compiler API trong [`extractTs.ts`](./modules/security-engine/code-graph/extractTs.ts) và Python `ast` qua subprocess trong [`extractPy.ts`](./modules/security-engine/code-graph/extractPy.ts)) → `mergeAndEnrichExtractions()` ([`securityEnricher.ts`](./modules/security-engine/code-graph/securityEnricher.ts)) → `analyze` ([`analyze.ts`](./modules/security-engine/code-graph/analyze.ts)).
- **Security Overlay:** Tạo các node `entry_http`, `middleware`, `state_store`, `sink` và cạnh `guarded_by`, `reads_state`, `writes_state`, `reaches_sink`. Từ đó tính `godNodes`, `attackPaths`, `sharedStateContention` (phát hiện race condition giữa nhiều endpoint), `surprisingConnections`, `diffBlastRadiusFiles`.
- **7 chế độ query (`query_code_graph`):** `overview`, `attack_paths`, `middleware_chain`, `shared_state`, `god_nodes`, `blast_radius`, `search_symbol`.

### 5.2 Docker Sandbox, Guardrails & 7+ IAM-Gated Tools

- **Hardened Docker Sandbox ([`dockerSandbox.ts`](./modules/security-engine/sandbox/dockerSandbox.ts)):**
  - Mọi lệnh `docker run` luôn ép cứng `HARDENED_DOCKER_FLAGS`: `--rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m --memory=512m --cpus=1 --pids-limit=128 --user 65534:65534`.
  - Giới hạn đồng thời qua `AsyncSemaphore` (`maxConcurrentSandboxes <= 2`), cắt output ở 64KB, timeout mặc định `20s`.
  - Chỉ đọc `.env.sandbox` (dummy values) của target và chặn các biến nguy hiểm (`NODE_OPTIONS`, `LD_PRELOAD`, `PYTHONSTARTUP`, ...).
- **Path Containment & Secret Redaction (`guardrails/`):**
  - [`pathContainment.ts`](./modules/security-engine/guardrails/pathContainment.ts): Dùng `fs.realpathSync` chống symlink escape, chặn truy cập `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, và thư mục [`bench/bad-patches/`](./modules/security-engine/bench/bad-patches/minibank-mobile).
  - [`secretRedactor.ts`](./modules/security-engine/guardrails/secretRedactor.ts): `buildSafeChildEnv()` xóa toàn bộ biến môi trường nhạy cảm khi spawn child process; `SecretRedactor` che toàn bộ token/key trước khi trả về LLM hoặc ghi log/event.
  - [`dataBoundary.ts`](./modules/security-engine/guardrails/dataBoundary.ts): Bọc untrusted repo content với `encodeUntrustedData` để chống indirect prompt injection.
- **Công cụ dành cho Agent ([`tools.ts`](./modules/security-engine/tools/tools.ts)):**
  - 7 công cụ cốt lõi (ACI): `query_code_graph`, `list_repo_tree`, `search_code` (`rg --json` qua argv, không shell interpolation), `read_file_slice`, `run_in_sandbox`, `apply_worktree_patch` (cấm sửa file test có sẵn), `submit_approval_gate`.
  - Mở rộng P2/P3 cho workflow chuyên biệt: `get_context_pack`, `submit_variants`, `query_traffic`, `propose_containment`.
  - Mọi tool call đều đi qua `runGated()` → `enforceWorkerGate()` → ghi `audit_events` dù thành công hay bị từ chối.

### 5.3 Shield Gateway, Level-1 Containment & Level-2 Staging Canary

- **Shield Gateway ([`gatewayServer.ts`](./gateway/gatewayServer.ts), [`gatewayControl.ts`](./gateway/gatewayControl.ts)):**
  - Chuyển tiếp body từng byte (`Buffer`), loại bỏ hop-by-hop headers (`HOP_BY_HOP` + `x-antflow-probe`, `x-antflow-demo-actor`), không tự follow redirect (`redirect: 'manual'`), timeout upstream `30s`, mask PII nếu cần ([`piiMasker.ts`](./gateway/piiMasker.ts)).
  - Rule engine ([`ruleEngine.ts`](./gateway/ruleEngine.ts)) so khớp path/method/query/header/body từ `DetectionRule` / `GatewayRule`.
- **Level-1 Containment ([`containStep.ts`](./modules/containment/containStep.ts), [`containment.service.ts`](./modules/containment/containment.service.ts)):**
  - Sau khi Red Team xác nhận exploit Round 0, [`signature.ts`](./modules/containment/signature.ts) sinh `GatewayRule` chặn đường dẫn/mẫu tấn công và tạo `ApprovalRequest` (`scope: 'gateway_containment'`, TTL 24h).
  - **Chỉ khi con người duyệt**, rule mới chuyển sang `active` trên Gateway (TTL tối đa 7 ngày).
  - **Bất biến quan trọng:** Rollback canary **không bao giờ** gỡ containment. Containment chỉ được gỡ khi `org_admin` bấm lift hoặc khi PR đã merge khiến incident chuyển sang `resolved` (`prStatusPoller` gọi `containment.liftForResolvedIncident`).
- **Level-2 Pre-Merge Staging Canary ([`rolloutController.ts`](./modules/rollouts/rolloutController.ts), [`rolloutEvaluator.ts`](./modules/rollouts/rolloutEvaluator.ts)):**
  - Chỉ kích hoạt khi đủ 4 điều kiện trong [`decideAutonomyLevel`](./modules/security-engine/remediation/changeClassifier.ts):
    1. Trust Gate đạt `verified`
    2. [`classifyChange`](./modules/security-engine/remediation/changeClassifier.ts) phân loại diff là `stateless` (chỉ sửa version dependency hoặc code trong `src/` không chạm `DEFAULT_PROTECTED_PATHS` như `src/ledger/**`, `src/auth/**`, `src/transfer/**`, `migrations/**`, và không chứa `DATA_MARKERS` SQL/ORM/Redis/FS writes)
    3. Target có `AutonomyPolicy` đang hiệu lực với `level2Enabled === true`
    4. Target manifest có `deployment` block và backend có `DeploymentPort` (Docker staging runner)
  - Chạy **chỉ trên staging replicas** (`stable` vs `candidate` qua `localDockerDeployment.ts`), chia tỷ lệ traffic dần theo từng bước ([`trafficSplit.ts`](./gateway/trafficSplit.ts)).
  - Mỗi tick (1s bởi `rolloutTicker`) và mỗi 5s probe (`rolloutProbes.ts`), `rolloutEvaluator.ts` kiểm tra:
    - **Hard signals:** health check fail 2 lần liên tiếp, invariant probes fail, hoặc exploit replay thành công trên `candidate` → **Auto-rollback ngay lập tức**.
    - **Statistical signals (cửa sổ trượt 10s):** so sánh error rate / p95 latency của `candidate` với `stable`.
  - Nếu canary `passed`: resume `incidentPipeline` để mở Draft PR kèm bằng chứng canary; nếu `rolled_back` / `aborted`: escalate lên con người, không mở Draft PR.

### 5.4 Bad Patch Bench & Cost Recorder

- **Bad Patch Bench ([`badPatchBench.ts`](./modules/security-engine/bench/badPatchBench.ts), [`badPatchBench.service.ts`](./modules/security-engine/bench/badPatchBench.service.ts)):**
  - Chạy bộ patch mẫu (patch lỗi cố ý và patch chuẩn trong `bench/bad-patches/<targetId>/`) trực tiếp qua Trust Gate `G1–G7` (không gọi LLM) để đo **catch rate** vs **agent self-check baseline (`G1 + G4`)** và **false-reject rate**.
- **Cost Recorder ([`costRecorder.ts`](./modules/security-engine/llm/costRecorder.ts)):**
  - Ghi nhận `inputTokens`, `outputTokens`, `estimatedUsd`, `sandboxRuns`, `sandboxMs` theo từng `(incidentId, role, modelId)` vào bảng `cost_records` và phát runtime event `COST_RECORDED`.

### 5.5 Luồng Audit DAG (`dagCompiler` / `dagExecutor`)

Song song với `incidentPipeline` (dùng cho Advisory / Incident Response), hệ thống vẫn duy trì engine biên dịch và thực thi Audit DAG cho workflow tổng quát tại [`dagCompiler.ts`](./modules/security-engine/workforce/dagCompiler.ts) và [`dagExecutor.ts`](./modules/security-engine/workforce/dagExecutor.ts) với 5 rào chắn cứng:
1. Kiểm tra đồ thị có hướng không chu trình (Kahn topological sort — lỗi trả `422`).
2. Giới hạn cấu trúc (`DAG_LIMITS`): tối đa `10` executable nodes, `3` nhánh song song, `12` tool steps/node, timeout `180s`/node.
3. Mọi node gán worker phải thuộc cùng `orgId` và ở trạng thái `active`.
4. Bắt buộc có `Dual Execution Oracle` + `human_approval_gate` trước bất kỳ node xuất GitHub Draft PR nào.
5. Biên dịch thành `CompiledDagSnapshot` bất biến; condition node chỉ dùng whitelist predicate (không bao giờ `eval()`).

---

## 6. Background Jobs & HTTP API Surface

### 6.1 Background Jobs ([`jobs/`](./jobs/incidentPipeline.ts))

| Job | Chu kỳ / Cơ chế | Nhiệm vụ |
| :--- | :--- | :--- |
| [`jobQueue.ts`](./jobs/jobQueue.ts) | On-demand (concurrency `2`) | Hàng đợi in-memory chống chạy trùng theo key (`incident:<id>`, bench run) |
| [`incidentPipeline.ts`](./jobs/incidentPipeline.ts) | Chạy qua `jobQueue` | Điều phối 7 bước xử lý incident từ `intake` đến `publish` |
| [`outboxDispatcher.ts`](./jobs/outboxDispatcher.ts) | Mỗi `1000ms` | Đọc `notification_outbox`, gửi qua channel (hiện có `inAppChannel`), retry tối đa 3 lần |
| [`prStatusPoller.ts`](./jobs/prStatusPoller.ts) | Polling định kỳ | Quét các incident đang `pr_opened`; khi PR được merge trên GitHub, chuyển incident sang `resolved` và auto-lift containment |
| [`containmentJob.ts`](./jobs/containmentJob.ts) | Mỗi `5000ms` | Flush bộ đếm rule hits xuống `detection_rules` và expire các containment hết hạn |
| [`rolloutTicker.ts`](./jobs/rolloutTicker.ts) | Mỗi `1000ms` | Đánh giá liên tục các staging canary rollout đang hoạt động (`starting` / `canary`) |

### 6.2 HTTP API Endpoints ([`api/v1/`](./api/v1/router.ts))

Tất cả endpoint dưới `/api/v1` yêu cầu Bearer token trừ các endpoint public auth (`/status`, `/providers`, `/sign-up`, `/sign-in`, OAuth start/callback/exchange) và GitHub install callback.

| Nhóm Prefix | Các Endpoints chính | Ghi chú quyền & Chức năng |
| :--- | :--- | :--- |
| `/health` | `GET /health` | Health check Control Plane (`persistenceMode: 'sqlite'`) |
| `/api/v1/auth` | `GET /status`, `GET /providers`, `GET /oauth/:provider/start`, `GET /oauth/:provider/callback`, `POST /oauth/exchange`, `POST /sign-up`, `POST /sign-in`, `GET /me`, `POST /sign-out`, `GET /sessions`, `DELETE /sessions/:id` | Đăng ký/đăng nhập local & OAuth/OIDC, quản lý session |
| `/api/v1/workers` | `GET /capability-catalog`, `GET /principals`, `GET /`, `GET /:workerId`, `PATCH /:workerId`, `POST /:workerId/lifecycle`, `POST /:workerId/jd-versions`, `POST /:workerId/grants`, `POST /:workerId/grants/:grantId/revoke` | Xem 8 core workers (tự self-heal khi `GET /`), sửa JD, lifecycle, cấp/thu hồi capability grants |
| `/api/v1/integrations` | **GitHub:** `GET /github/status`, `POST /github/install/start` (`org_admin`), `GET /github/callback`, `GET /github/repos`, `DELETE /github` (`org_admin`)<br>**LLM:** `GET /llm/available-models`, `GET/POST /llm/providers`, `PATCH/DELETE /llm/providers/:id`, `GET /llm/providers/:id/models`, `POST /llm/providers/:id/test` (các route quản trị provider yêu cầu `org_admin`) | Cài đặt GitHub App cho org, cấu hình & kiểm tra kết nối Bedrock/LLM provider (API key mã hóa AES-GCM) |
| `/api/v1/security` | **Policies:** `GET /policies`, `POST /policies` (`org_admin`), `POST /policies/:id/revoke` (`org_admin`) *(kèm alias `/remediation-policies`)*<br>**Targets & Advisories:** `GET/POST /targets`, `GET /targets/:id`, `POST /targets/:id/resync` (`org_admin`), `GET/POST /advisories`<br>**Incidents:** `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/trust-report`, `GET /incidents/:id/cost`, `GET /incidents/:id/events` (**SSE stream**), `POST /incidents/:id/close`, `POST /incidents/:id/publish`, `POST /incidents/:id/rerun`<br>**Approvals & Notifications:** `GET /approvals`, `POST /approvals/:id/decision`, `GET /notifications`, `POST /notifications/:id/read`<br>**Containment & Rollouts:** `GET /incidents/:id/containment`, `POST /containment/:id/decision`, `POST /containment/:id/lift` (`org_admin`), `GET /incidents/:id/rollouts`, `GET /rollouts/:id`, `POST /rollouts/:id/abort` (`org_admin`), `POST /rollouts/:id/rollback` (`org_admin`), `GET /targets/:id/deployment`, `POST /targets/:id/deployment/start` (`org_admin`)<br>**Bench:** `POST /bench/bad-patches/run` (`org_admin`), `GET /bench/bad-patches/latest` | Toàn bộ điều phối Security Operations, duyệt hành động, theo dõi sự kiện real-time qua SSE, containment, canary rollout và Bad Patch Bench |
| **Shield Gateway** (`:4330`) | `GET /healthz`, `ALL /t/:orgId/:targetId/*` | Proxy dữ liệu vào target/staging, áp rule chặn & chia traffic canary |

---

## 7. Mô hình dữ liệu SQLite ([`db/schema.ts`](./db/schema.ts))

Toàn bộ **36 bảng** trong SQLite đều gắn `org_id` (ngoại trừ bảng state tạm `oauth_states`) và chia thành 7 nhóm miền:

1. **Identity & Auth (6 bảng):** `organizations`, `human_principals`, `auth_sessions`, `principal_identities`, `oauth_states`, `oauth_tickets`.
2. **Digital Workforce & IAM (6 bảng):** `digital_workers`, `job_description_versions`, `worker_capability_grants`, `assignments`, `work_sessions`, `canvas_graphs`.
3. **Runtime Telemetry & Artifacts (3 bảng):** `runtime_events` (idempotent theo `sequenceNumber`), `work_artifacts`, `evaluations`.
4. **Integrations (3 bảng):** `github_installations`, `github_install_states`, `llm_provider_configs` (lưu `encrypted_api_key` + `allowed_models_json`).
5. **Incidents, Targets & Advisories (4 bảng):** `security_targets`, `security_advisories`, `security_incidents`, `security_findings` (unique `published_idempotency_key` chống mở trùng PR).
6. **Engagement, Trust Gate, Cost & Bench (5 bảng):** `engagement_rounds`, `variant_results`, `trust_reports`, `cost_records`, `bench_runs`.
7. **Governance, Containment, Rollouts & Audit (9 bảng):** `remediation_policies`, `approval_requests` (chứa `action_fingerprint` & `consumed_at` single-use), `notification_outbox`, `audit_events` (append-only), `rollouts`, `rollout_steps`, `containment_actions`, `detection_rules`, `traffic_events`.

*(Tổng cộng: 6 + 6 + 3 + 3 + 4 + 5 + 9 = **36 bảng** Drizzle định nghĩa trong [`db/schema.ts`](./db/schema.ts)).*

---

## 8. Lộ trình đọc & Checklist Review Code

### 8.1 Thứ tự đọc code hiệu quả nhất (6 bước)

Nếu bạn muốn tự kiểm tra lại toàn bộ những gì AI đã viết, hãy đọc theo đúng thứ tự từ ngoài vào trong dưới đây:

1. **Khung xương & DI:** [`server.ts`](./server.ts) → [`app.ts`](./app.ts) → [`container.ts`](./container.ts) → [`api/v1/security.routes.ts`](./api/v1/security.routes.ts)
   - *Mục đích:* Thấy cách mọi service ghép với nhau và endpoint nào làm gì.
2. **State Machines & Data Contracts:** [`modules/security-engine/contracts/incident.ts`](./modules/security-engine/contracts/incident.ts) → [`modules/incidents/incidents.stateMachine.ts`](./modules/incidents/incidents.stateMachine.ts) → [`modules/rollouts/rollouts.stateMachine.ts`](./modules/rollouts/rollouts.stateMachine.ts)
   - *Mục đích:* Nắm toàn bộ trạng thái hợp lệ trước khi đọc logic xử lý.
3. **Đường đi chính của một Incident:** [`jobs/incidentPipeline.ts`](./jobs/incidentPipeline.ts) → [`intel/intakeStep.ts`](./modules/security-engine/intel/intakeStep.ts) → [`code-graph/reachabilityStep.ts`](./modules/security-engine/code-graph/reachabilityStep.ts) → [`workforce/exploitStep.ts`](./modules/security-engine/workforce/exploitStep.ts) → [`containment/containStep.ts`](./modules/containment/containStep.ts) → [`workforce/engagementStep.ts`](./modules/security-engine/workforce/engagementStep.ts) → [`rollouts/rolloutStep.ts`](./modules/rollouts/rolloutStep.ts)
   - *Mục đích:* Hiểu dòng chảy end-to-end theo từng bước tuần tự.
4. **Lõi xác thực chống AI gian lận (Anti-Reward-Hacking):** [`workforce/arbiter.ts`](./modules/security-engine/workforce/arbiter.ts) → [`workforce/engagementLoop.ts`](./modules/security-engine/workforce/engagementLoop.ts) → [`workforce/trustGate.ts`](./modules/security-engine/workforce/trustGate.ts) → [`remediation/changeClassifier.ts`](./modules/security-engine/remediation/changeClassifier.ts)
   - *Mục đích:* Kiểm tra xem Frozen Oracle, tách biệt thông tin Blue/Red/Held-out, và G1–G7 có bị lách ở đâu không.
5. **Ranh giới bảo mật & Sandbox:** [`guardrails/iamGate.ts`](./modules/security-engine/guardrails/iamGate.ts) → [`guardrails/pathContainment.ts`](./modules/security-engine/guardrails/pathContainment.ts) → [`guardrails/secretRedactor.ts`](./modules/security-engine/guardrails/secretRedactor.ts) → [`sandbox/dockerSandbox.ts`](./modules/security-engine/sandbox/dockerSandbox.ts) → [`tools/tools.ts`](./modules/security-engine/tools/tools.ts)
   - *Mục đích:* Đảm bảo LLM không thể đọc `.env`, thoát khỏi worktree, hoặc chạy container có mạng.
6. **Gateway, Canary & Xuất GitHub PR:** [`gateway/gatewayServer.ts`](./gateway/gatewayServer.ts) → [`modules/containment/containment.service.ts`](./modules/containment/containment.service.ts) → [`modules/rollouts/rolloutController.ts`](./modules/rollouts/rolloutController.ts) → [`modules/integrations/github/githubPublisher.ts`](./modules/integrations/github/githubPublisher.ts) → [`modules/integrations/github/findingWorktreeResolver.ts`](./modules/integrations/github/findingWorktreeResolver.ts)
   - *Mục đích:* Kiểm tra an toàn lúc đẩy code lên GitHub thật và cơ chế staging canary.

### 8.2 Checklist Invariants Bắt Buộc Khi Review

- [ ] **IAM Deny Precedence:** Mọi điểm kiểm tra quyền runtime đều dùng `listEffectiveByWorker()` chứ không phải `listActiveByWorker()`.
- [ ] **Secret-Blind Execution:** Không có API key, GitHub installation token, cookie hay private key nào lọt vào `runtime_events`, `audit_events`, LLM prompt, hoặc API response (đã qua `SecretRedactor` và `buildSafeChildEnv()`).
- [ ] **Sandbox Isolation:** `HARDENED_DOCKER_FLAGS` giữ nguyên `--network=none`, `--read-only`, `--cap-drop=ALL`, `--user 65534:65534`; không có tham số nào cho phép tool call tự tắt các cờ này.
- [ ] **Information Separation:** Blue Team không bao giờ nhận `variants/heldOut` hay `bench/bad-patches`; Red Team không nhận `RemediationPlan`.
- [ ] **Fail-Closed Trust Gate:** `verdictFromGates` chỉ trả `verified` khi đủ 7 cổng `G1`–`G7` đều `passed === true`. Thiếu hoặc lỗi sandbox = `failed`.
- [ ] **TOCTOU & Single-Use Approval:** `githubPublisher` tính lại `diffSha256` từ commit thực tế qua `WorktreeResolver` và đối chiếu khớp với `TrustReport` + `ApprovalRequest.actionFingerprint` trước khi push; approval chỉ tiêu thụ 1 lần (`consumedAt`).
- [ ] **No Auto-Merge & Independent Findings:** Mỗi finding có worktree branch riêng (`antflow/fix-...`), `ApprovalRequest` riêng, và chỉ mở `draft: true` PR. Không tồn tại hàm merge PR tự động.
- [ ] **Containment Safety:** Rollback canary (`rolloutController`) không bao giờ gỡ containment rule; chỉ `org_admin` hoặc PR merged (`prStatusPoller` -> `resolved`) mới lift containment.
