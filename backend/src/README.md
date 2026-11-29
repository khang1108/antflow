# AntFlow Backend (`backend/src/`) — Tài Liệu Kiến Trúc, Workflow & Hướng Dẫn Review

> Tài liệu này tổng hợp toàn bộ kiến trúc, luồng xử lý (workflows), cấu trúc module, state machines, các rào chắn bảo mật (invariants) và lộ trình đọc/review mã nguồn trong `backend/src/`.
>
> Mục tiêu: giúp bạn nắm bắt nhanh bức tranh tổng thể và đi sâu vào từng phân hệ mà không bị "ngợp" trước tốc độ code của AI.

---

## Mục Lục

1. [Tổng quan kiến trúc (High-Level Architecture)](#1-tổng-quan-kiến-trúc-high-level-architecture)
2. [Bản đồ cấu trúc thư mục &amp; Modules (`backend/src/`)](#2-bản-đồ-cấu-trúc-thư-mục--modules-backendsrc)
3. [Đội ngũ 8 Digital Workers cố định &amp; Cơ chế IAM](#3-đội-ngũ-8-digital-workers-cố-định--cơ-chế-iam)
4. [Workflow chính: End-to-End Incident Response Pipeline](#4-workflow-chính-end-to-end-incident-response-pipeline)
   - [4.1 Luồng 7 bước tuần tự trong `incidentPipeline.ts`](#41-luồng-7-bước-tuần-tự-trong-incidentpipelinets)
   - [4.2 Vòng lặp đối kháng Red ↔ Blue &amp; Trust Gate G1–G7](#42-vòng-lặp-đối-kháng-red--blue--trust-gate-g1g7)
   - [4.3 State Machines (Incident, Finding, Rollout)](#43-state-machines-incident-finding-rollout)
5. [Deep Dive các phân hệ kỹ thuật quan trọng](#5-deep-dive-các-phân-hệ-kỹ-thuật-quan-trọng)
   - [5.1 Native Security Graphify (`code-graph/`)](#51-native-security-graphify-code-graph)
   - [5.2 Docker Sandbox, Guardrails &amp; 7+ IAM-Gated Tools](#52-docker-sandbox-guardrails--7-iam-gated-tools)
   - [5.3 Shield Gateway, Level-1 Containment &amp; Level-2 Staging Canary](#53-shield-gateway-level-1-containment--level-2-staging-canary)
   - [5.4 Bad Patch Bench &amp; Cost Recorder](#54-bad-patch-bench--cost-recorder)
   - [5.5 Luồng Audit DAG (`dagCompiler` / `dagExecutor`)](#55-luồng-audit-dag-dagcompiler--dagexecutor)
6. [Background Jobs &amp; HTTP API Surface](#6-background-jobs--http-api-surface)
7. [Mô hình dữ liệu SQLite (`db/schema.ts`)](#7-mô-hình-dữ-liệu-sqlite-dbschemats)
8. [Lộ trình đọc &amp; Checklist Review Code](#8-lộ-trình-đọc--checklist-review-code)

---

## 1. Tổng quan kiến trúc (High-Level Architecture)

Khi chạy [`server.ts`](./server.ts), backend khởi động **hai Fastify HTTP server tách biệt hoàn toàn** và kết nối qua một Dependency Injection container tập trung tại [`container.ts`](./container.ts):

1. **Control Plane API ([`app.ts`](./app.ts))**

   - Phục vụ Frontend Web (`http://127.0.0.1:4173`) qua `/health` và `/api/v1/*`.
   - Gắn `x-correlation-id` cho mọi request (`onRequest` hook), xử lý lỗi tập trung qua [`registerErrorHandler`](./core/errors/errorHandler.ts).
   - Toàn bộ route nghiệp vụ đều chạy xác thực opaque Bearer token qua [`authGuard.ts`](./core/http/authGuard.ts) và kiểm soát quyền theo `orgId` + role (`org_admin`, `member`, ...).
2. **Shield Gateway ([`gateway/gatewayServer.ts`](./shield/gateway/gatewayServer.ts))**

   - Một instance Fastify độc lập, mặc định lắng nghe loopback (`127.0.0.1:4330`), **không bao giờ** mount các route của Control Plane.
   - Đứng làm reverse proxy trước ứng dụng mục tiêu tại đường dẫn `/t/:orgId/:targetId/*`:
     - Chặn request khớp **Level-1 Containment Rule** (`403 blocked_by_containment`).
     - Chia traffic giữa `stable` và `candidate` trong giai đoạn **Level-2 Staging Canary** (`x-antflow-variant`).
     - Thu thập latency, status code, hit rule vào cửa sổ trượt 10s ([`metricsWindow.ts`](./shield/gateway/metricsWindow.ts)) và ghi [`traffic_events`](./db/schema.ts).
3. **DI Container & Persistence ([`container.ts`](./container.ts), [`db/client.ts`](./db/client.ts))**

   - SQLite + Drizzle ORM (36 bảng, một migration baseline `0001_baseline.sql`), mọi repository đều lọc theo `orgId`.
   - Graceful shutdown: khi nhận `SIGINT`/`SIGTERM`, `app.close()` tự động dừng toàn bộ background jobs (`outboxDispatcher`, `prStatusPoller`, `containmentJob`, `rolloutTicker`), dừng `gateway`, dừng các staging containers của `deployment`, và đóng DB.

![Hai server Fastify dùng chung một container.ts](../../docs/diagrams/backend-runtime.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/backend-runtime.html`](../../docs/diagrams/src/backend-runtime.html). API và Gateway không gọi trực tiếp lẫn nhau — cả hai chỉ gọi vào qua `container.ts`. Job nền (outbox, PR poller, containment, rollout ticker, OSV watchdog, anomaly, audit scheduler) coi như một phần của `container.ts` trong sơ đồ; xem chi tiết pipeline 7 bước ở §4.1.*

---

## 2. Bản đồ cấu trúc thư mục & Modules (`backend/src/`)

Thư mục được chia theo **luồng**: `workflow/` trả lời *khi nào* chạy, `workforce/` trả lời *ai* chạy và *nghĩ thế nào*, `shield/` là lớp bảo vệ runtime, `platform/` là governance của AntFlow. Chiều import chủ đạo đi xuống: `api/container → workflow (signals, pipeline) → workforce/shield → platform/integrations → engine → contracts/core/db`. Đây là quy ước, chưa có lint kiểm tra. Ngoại lệ đã biết: `workflow/incident/` là aggregate dùng chung mà mọi tầng đọc; các role import dữ liệu tín hiệu mà chúng phân tích (`signals/intel/osv`, `signals/runtime/{anomalyHeuristics,hunt}`); và một vài điểm nối ngang, liệt kê ở [`../README.md` §3.2](../README.md#32-các-tầng-trong-code).

| Đường dẫn                                                | Vai trò chính                                                                                                                                                                                                                                       | Các file trọng tâm                                                                                                                                                                                                                                                                                                                                                                                                            |
| :----------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Root**                                               | Bootstrap server, Fastify app và DI container                                                                                                                                                                                                        | [`server.ts`](./server.ts), [`app.ts`](./app.ts), [`container.ts`](./container.ts)                                                                                                                                                                                                                                                                                                                                            |
| [`workflow/`](./workflow/README.md)                         | **Đọc đầu tiên.** 3 nguồn tín hiệu sinh incident + pipeline 6 bước + publish                                                                                                                                                          | [`README.md`](./workflow/README.md), [`pipeline/incidentPipeline.ts`](./workflow/pipeline/incidentPipeline.ts), [`incident/incidents.service.ts`](./workflow/incident/incidents.service.ts)                                                                                                                                                                                                                                   |
| `workflow/signals/`                                        | Flow A [`intel/`](./workflow/signals/intel/intel.service.ts) (OSV/CVE, watchdog), Flow B [`audit/`](./workflow/signals/audit/audits.service.ts) (Recon), Flow C [`runtime/`](./workflow/signals/runtime/anomaly.job.ts) (telemetry, anomaly, hunt) | [`osvWatchdog.job.ts`](./workflow/signals/intel/osvWatchdog.job.ts), [`threatWatchdog.service.ts`](./workflow/signals/intel/threatWatchdog.service.ts), [`auditScheduler.job.ts`](./workflow/signals/audit/auditScheduler.job.ts), [`hunt.ts`](./workflow/signals/runtime/hunt.ts)                                                                                                                                           |
| [`workforce/`](./workforce/README.md)                       | 8 core workers: `roles/<slug>/` (profile + agent code), harness dùng chung                                                                                                                                                                         | [`registry.ts`](./workforce/registry.ts), [`harness/agentHarness.ts`](./workforce/harness/agentHarness.ts), [`harness/tools.ts`](./workforce/harness/tools.ts), [`roles/arbiter/trustGate.ts`](./workforce/roles/arbiter/trustGate.ts)                                                                                                                                                                                       |
| `shield/`                                                  | Shield Gateway `:4330`, Level-1 containment, Level-2 staging canary, local Docker deployment                                                                                                                                                        | [`gateway/gatewayServer.ts`](./shield/gateway/gatewayServer.ts), [`containment/containment.service.ts`](./shield/containment/containment.service.ts), [`rollouts/rolloutController.ts`](./shield/rollouts/rolloutController.ts), [`deployment/localDockerDeployment.ts`](./shield/deployment/localDockerDeployment.ts)                                                                                                       |
| `platform/`                                                | Governance AntFlow: auth/OAuth, vòng đời Worker + IAM, policies, targets, notifications, fleet                                                                                                                                                     | [`auth/auth.service.ts`](./platform/auth/auth.service.ts), [`workers/workers.service.ts`](./platform/workers/workers.service.ts), [`workers/iamGate.ts`](./platform/workers/iamGate.ts), [`workers/coreWorkers.ts`](./platform/workers/coreWorkers.ts), [`policies/policies.service.ts`](./platform/policies/policies.service.ts), [`targets/targetOnboarding.service.ts`](./platform/targets/targetOnboarding.service.ts) |
| `engine/`                                                  | Năng lực kỹ thuật thuần, không biết domain: code graph (0 LLM token), Docker sandbox, guardrails                                                                                                                                               | [`code-graph/index.ts`](./engine/code-graph/index.ts), [`sandbox/dockerSandbox.ts`](./engine/sandbox/dockerSandbox.ts), [`guardrails/pathContainment.ts`](./engine/guardrails/pathContainment.ts), [`guardrails/secretRedactor.ts`](./engine/guardrails/secretRedactor.ts)                                                                                                                                                   |
| [`contracts/`](./contracts/incident.ts)                     | Kiểu domain + Zod schema dùng chung (incident, target manifest)                                                                                                                                                                                     | [`incident.ts`](./contracts/incident.ts), [`types.ts`](./contracts/types.ts)                                                                                                                                                                                                                                                                                                                                                   |
| [`integrations/`](./integrations/github/githubPublisher.ts) | GitHub App + Draft PR Publisher, LLM Provider Vault + cost recorder                                                                                                                                                                                   | [`github/githubPublisher.ts`](./integrations/github/githubPublisher.ts), [`github/prStatusPoller.job.ts`](./integrations/github/prStatusPoller.job.ts), [`llm/llmProvider.service.ts`](./integrations/llm/llmProvider.service.ts)                                                                                                                                                                                             |
| [`bench/`](./bench/badPatchBench.ts)                        | Bad Patch Bench, canary scenarios, A/B benchmark v2                                                                                                                                                                                                   | [`badPatchBench.ts`](./bench/badPatchBench.ts), [`canaryScenario.service.ts`](./bench/canaryScenario.service.ts), [`ab-v2/cli.ts`](./bench/ab-v2/cli.ts)                                                                                                                                                                                                                                                                      |
| [`api/`](./api/router.ts)                                   | Mount `/health` và `/api/v1/*` routes                                                                                                                                                                                                            | [`v1/router.ts`](./api/v1/router.ts), [`v1/security/index.ts`](./api/v1/security/index.ts)                                                                                                                                                                                                                                                                                                                                     |
| [`core/`](./core/config/env.ts)                             | Env parser, AppError, HTTP auth guard, bounded fetch, crypto/vault, job queue + semaphore, audit repository                                                                                                                                           | [`config/env.ts`](./core/config/env.ts), [`http/authGuard.ts`](./core/http/authGuard.ts), [`queue/jobQueue.ts`](./core/queue/jobQueue.ts), [`audit/auditRepository.ts`](./core/audit/auditRepository.ts)                                                                                                                                                                                                                     |
| [`db/`](./db/schema.ts)                                     | Kết nối SQLite, schema, migrations (DB tạo trước baseline bị từ chối khi khởi động)                                                                                                                                                        | [`client.ts`](./db/client.ts), [`schema.ts`](./db/schema.ts), [`migrations/`](./db/migrations/0001_baseline.sql)                                                                                                                                                                                                                                                                                                              |

---

## 3. Đội ngũ 8 Digital Workers cố định & Cơ chế IAM

Từ bản P1.5, người dùng **không tự tạo custom worker** nữa. Khi một tổ chức (`orgId`) được tạo qua sign-up hoặc OAuth lần đầu, [`provisionResponseTeam`](./platform/workers/coreWorkers.ts) tự động seed **đúng 8 Core Workers cố định** (và [`ensureResponseTeam`](./platform/workers/coreWorkers.ts) tự heal nếu thiếu):

| Slug (`CoreWorkerSlug`) | Tên hiển thị        | Model Tier | Vai trò chính trong hệ thống                                                                              |
| :------------------------ | :--------------------- | :--------- | :------------------------------------------------------------------------------------------------------------ |
| `recon-threat-modeler`  | Recon & Threat Modeler | `fast`   | Đọc `CodeGraphArtifact` (`ENTRY -> GUARD -> SINK`), đề xuất tối đa 8 giả thuyết tấn công       |
| `red-team-verifier`     | Red Team Operator      | `strong` | Boot app thật trong Docker sandbox `--network=none`, chạy PoC & gửi `FrozenImpactOracle` (GET-only)    |
| `patch-engineer`        | Blue Team Engineer     | `strong` | Viết `RemediationPlan` và sửa code trong worktree riêng của từng finding                              |
| `security-gatekeeper`   | Security Gatekeeper    | `fast`   | Rà soát patch, bằng chứng Trust Gate & đệ trình `ApprovalRequest` (luồng Audit DAG)                 |
| `threat-intel-analyst`  | Threat Intel Analyst   | `fast`   | Phân tích Advisory (OSV/CVE), đối chiếu lockfile & mức độ phơi nhiễm                                |
| `containment-officer`   | Containment Officer    | `fast`   | Đề xuất rule chặn Level-1 trên Shield Gateway sau khi exploit được xác nhận                         |
| `triage-hunt-analyst`   | Triage & Hunt Analyst  | `fast`   | Đối chiếu mã nguồn, loại bỏ false positive và phân loại reachability                                |
| `arbiter`               | Arbiter                | `fast`   | Trọng tài độc lập đánh giá `FrozenImpactOracle` (`false` trước exploit → `true` sau exploit) |

### Quy tắc IAM & Bảo vệ leo thang đặc quyền

- **Anti-privilege escalation ([`assertGrantsWithinProfile`](./platform/workers/coreWorkers.ts)):** Nếu trong DB có sẵn worker trùng `roleTitle` nhưng giữ grant rộng hơn profile chuẩn, hệ thống throw `ConflictError` chứ không bao giờ tin mù quáng theo tên.
- **Thứ tự ưu tiên IAM ([`workers.capabilities.ts`](./platform/workers/workers.capabilities.ts)):**
  ```text
  hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny
  ```
- **Lưu ý sống còn khi đọc code IAM:** Khi kiểm tra quyền lúc runtime ([`iamGate.ts`](./platform/workers/iamGate.ts)), **bắt buộc phải gọi `listEffectiveByWorker()`** (giữ nguyên các dòng `effect === 'deny'`), tuyệt đối **không dùng `listActiveByWorker()`** (vì hàm đó lọc bỏ dòng `deny`).
- **Hard Deny (`HARD_DENY_ACTIONS` / Domains):** Mọi hành động thuộc domain `secrets`, `iam`, `policy`, `audit`, các verb `delete`, `force_push`, `deploy_prod`, `admin`, và các action `scm:pr:merge`, `deploy:rollout:start`, `deploy:rollout:rollback` đều bị chặn cứng.
- **Approval Ceiling (`APPROVAL_CEILING_ACTIONS`):** `scm:branch:push`, `scm:pr:create`, `scm:pr:update`, `governance:patch:apply`, `containment:action:apply`, v.v. luôn bị ép trần tối đa là `require_approval`.
- **Worker Lifecycle ([`workers.stateMachine.ts`](./platform/workers/workers.stateMachine.ts)):** `draft -> qualifying -> active -> suspended -> retired`.

---

## 4. Workflow chính: End-to-End Incident Response Pipeline

### 4.1 Luồng 7 bước tuần tự trong `incidentPipeline.ts`

Khi có advisory mới hoặc rerun một incident, `incidentPipeline.enqueue(orgId, incidentId)` đẩy job vào `jobQueue` (chống chạy trùng theo key `incident:${incidentId}`, concurrency = `2`). Mỗi step khai báo `appliesTo?: IncidentStatus[]` để khi resume từ giữa chừng (ví dụ sau khi staging canary pass hoặc human retry từ `escalated`), các bước trước đó tự động bỏ qua mà không replay sai trạng thái.

![Pipeline 8 bước từ nhận tín hiệu tới gỡ chặn tạm](../../docs/diagrams/pipeline.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/pipeline.html`](../../docs/diagrams/src/pipeline.html). Các nhánh dừng sớm (`not_affected`, `not_reachable`, `unsupported_runtime`, `not_exploitable`) và việc resume từ `escalated` theo `appliesTo?: IncidentStatus[]` được mô tả bằng lời ở trên; sơ đồ chỉ vẽ đường đi chính.*

### 4.2 Vòng lặp đối kháng Red ↔ Blue & Trust Gate G1–G7

Đây là trái tim của P2 ([`engagementLoop.ts`](./workforce/roles/arbiter/engagementLoop.ts) + [`trustGate.ts`](./workforce/roles/arbiter/trustGate.ts)). Mục tiêu: không bao giờ tin lời LLM tự nhận *"tôi đã vá xong"*; mọi patch đều bị chấm bởi **Frozen Oracle** (được đóng băng từ lúc exploit ban đầu) và **7 cổng xác thực G1–G7 (fail-closed)**.

**Nguyên tắc Tách Biệt Thông Tin (Information Separation):**

- **Blue Team Engineer** chỉ nhận: Advisory, ExposureReport, chuỗi HTTP request thắng cuộc (`BlueWinningExploit` — không có free text của Red, không có impact check spec), và `RemediationPlan` vòng trước của chính mình. Nếu Trust Gate từ chối, Blue chỉ nhận **ID cổng lỗi + câu mô tả chung cố định** (`TRUST_GATE_FEEDBACK`), tuyệt đối không thấy held-out payload, bench data hay số lượng variant.
- **Red Team Operator** chỉ nhận: Advisory, ExposureReport, public variants và danh sách file patch vừa sửa — **không bao giờ thấy `RemediationPlan` của Blue**.
- **Held-out variants** ([`variants/heldOut.ts`](./workforce/roles/arbiter/variants/heldOut.ts)) chỉ được import duy nhất bởi [`trustGate.ts`](./workforce/roles/arbiter/trustGate.ts).

![Blue vá, Red tấn công lại, Trust Gate chấm fail-closed](../../docs/diagrams/engagement-loop.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/engagement-loop.html`](../../docs/diagrams/src/engagement-loop.html). 7 gate `G1`–`G7` được gộp vào một ô Trust Gate duy nhất trên sơ đồ, danh sách đầy đủ ở ngay dưới đây.*

7 gate của Trust Gate (fail-closed, chạy tuần tự tại ô "Trust Gate G1–G7"):

1. **G1** — Original exploit bị chặn (Frozen Oracle).
2. **G2** — Public & Red variants bị chặn.
3. **G3** — Held-out variants bị chặn (chỉ `trustGate.ts` đọc).
4. **G4** — Pre-existing tests PASS & file test/script không bị sửa.
5. **G5** — Target app boot & pass `runtime.healthUrl`.
6. **G6** — Diff Scope Guard (≤ 5 file trừ lockfile, ≤ 150 dòng, cấm đụng CI/config/binary/xóa route).
7. **G7** — Worktree HEAD & `diffSha256` khớp byte-for-byte bản đã chấm.

### 4.3 State Machines (Incident, Finding, Rollout)

Định nghĩa tại [`incidents.stateMachine.ts`](./workflow/incident/incidents.stateMachine.ts) và [`rollouts.stateMachine.ts`](./shield/rollouts/rollouts.stateMachine.ts). Mọi chuyển trạng thái trái phép đều ném `InvalidTransition` (`409 Conflict`).

#### A. Incident Lifecycle (`INCIDENT_TRANSITIONS`)

![Incident Lifecycle: một đường ray chung cho cả 3 nguồn tín hiệu](../../docs/diagrams/incident-lifecycle.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/incident-lifecycle.html`](../../docs/diagrams/src/incident-lifecycle.html). `rolling_out`, `awaiting_approval`, `pr_opened` được gộp vào sublabel của `contained_remediating`; 4 nhánh dừng sớm (`not_affected`, `not_reachable`, `unsupported_runtime`, `not_exploitable`) gộp vào một ô; `failed`/`cancelled` chỉ vẽ đại diện một mũi tên từ `received` — thực tế `triaging` và `exploiting` cũng có thể chuyển sang hai trạng thái này.*

#### B. Finding Lifecycle (`FINDING_TRANSITIONS`)

![Finding Lifecycle: xác nhận → vá → kiểm chứng → Draft PR → merge](../../docs/diagrams/finding-lifecycle.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/finding-lifecycle.html`](../../docs/diagrams/src/finding-lifecycle.html). `rolling_out`/`reverted` gộp vào sublabel của `verified` và vào ô "escalated / reverted" — chi tiết canary ở Rollout Lifecycle bên dưới. Mọi state trừ `merged` có thể chuyển sang `rejected`; sơ đồ chỉ vẽ một mũi tên đại diện từ ô "escalated / reverted" để tránh rối.*

#### C. Staging Canary Rollout Lifecycle (`ROLLOUT_TRANSITIONS`)

![Rollout Lifecycle: canary chạy trên staging, rollback không bao giờ gỡ containment](../../docs/diagrams/rollout-lifecycle.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/rollout-lifecycle.html`](../../docs/diagrams/src/rollout-lifecycle.html). `rolled_back` và `aborted` gộp vào một ô vì cùng ý nghĩa vận hành: cả hai đều giữ nguyên Level-1 Containment.*

---

## 5. Deep Dive các phân hệ kỹ thuật quan trọng

### 5.1 Native Security Graphify (`code-graph/`)

Tài liệu chi tiết riêng có tại [`engine/code-graph/README.md`](./engine/code-graph/README.md).

- **Pipeline 0 LLM tokens:** `detect()` (lọc path an toàn, hỗ trợ `diff_scoped` theo `git diff`) → `extract` (TypeScript Compiler API trong [`extractTs.ts`](./engine/code-graph/extractTs.ts) và Python `ast` qua subprocess trong [`extractPy.ts`](./engine/code-graph/extractPy.ts)) → `mergeAndEnrichExtractions()` ([`securityEnricher.ts`](./engine/code-graph/securityEnricher.ts)) → `analyze` ([`analyze.ts`](./engine/code-graph/analyze.ts)).
- **Security Overlay:** Tạo các node `entry_http`, `middleware`, `state_store`, `sink` và cạnh `guarded_by`, `reads_state`, `writes_state`, `reaches_sink`. Từ đó tính `godNodes`, `attackPaths`, `sharedStateContention` (phát hiện race condition giữa nhiều endpoint), `surprisingConnections`, `diffBlastRadiusFiles`.
- **7 chế độ query (`query_code_graph`):** `overview`, `attack_paths`, `middleware_chain`, `shared_state`, `god_nodes`, `blast_radius`, `search_symbol`.

### 5.2 Docker Sandbox, Guardrails & 7+ IAM-Gated Tools

- **Hardened Docker Sandbox ([`dockerSandbox.ts`](./engine/sandbox/dockerSandbox.ts)):**
  - Mọi lệnh `docker run` luôn ép cứng `HARDENED_DOCKER_FLAGS`: `--rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m --memory=512m --cpus=1 --pids-limit=128 --user 65534:65534`.
  - Giới hạn đồng thời qua `AsyncSemaphore` (`maxConcurrentSandboxes <= 2`), cắt output ở 64KB, timeout mặc định `20s`.
  - Chỉ đọc `.env.sandbox` (dummy values) của target và chặn các biến nguy hiểm (`NODE_OPTIONS`, `LD_PRELOAD`, `PYTHONSTARTUP`, ...).
- **Path Containment & Secret Redaction (`guardrails/`):**
  - [`pathContainment.ts`](./engine/guardrails/pathContainment.ts): Dùng `fs.realpathSync` chống symlink escape, chặn truy cập `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, và thư mục [`bench/bad-patches/`](./bench/bad-patches/minibank-mobile).
  - [`secretRedactor.ts`](./engine/guardrails/secretRedactor.ts): `buildSafeChildEnv()` xóa toàn bộ biến môi trường nhạy cảm khi spawn child process; `SecretRedactor` che toàn bộ token/key trước khi trả về LLM hoặc ghi log/event.
  - [`dataBoundary.ts`](./engine/guardrails/dataBoundary.ts): Bọc untrusted repo content với `encodeUntrustedData` để chống indirect prompt injection.
- **Công cụ dành cho Agent ([`tools.ts`](./workforce/harness/tools.ts)):**
  - 7 công cụ cốt lõi (ACI): `query_code_graph`, `list_repo_tree`, `search_code` (`rg --json` qua argv, không shell interpolation), `read_file_slice`, `run_in_sandbox`, `apply_worktree_patch` (cấm sửa file test có sẵn), `submit_approval_gate`.
  - Mở rộng P2/P3 cho workflow chuyên biệt: `get_context_pack`, `submit_variants`, `query_traffic`, `propose_containment`.
  - Mọi tool call đều đi qua `runGated()` → `enforceWorkerGate()` → ghi `audit_events` dù thành công hay bị từ chối.

### 5.3 Shield Gateway, Level-1 Containment & Level-2 Staging Canary

- **Shield Gateway ([`gatewayServer.ts`](./shield/gateway/gatewayServer.ts), [`gatewayControl.ts`](./shield/gateway/gatewayControl.ts)):**
  - Chuyển tiếp body từng byte (`Buffer`), loại bỏ hop-by-hop headers (`HOP_BY_HOP` + `x-antflow-probe`, `x-antflow-demo-actor`), không tự follow redirect (`redirect: 'manual'`), timeout upstream `30s`, mask PII nếu cần ([`piiMasker.ts`](./shield/gateway/piiMasker.ts)).
  - Rule engine ([`ruleEngine.ts`](./shield/gateway/ruleEngine.ts)) so khớp path/method/query/header/body từ `DetectionRule` / `GatewayRule`.
- **Level-1 Containment ([`containStep.ts`](./workflow/pipeline/04-contain.step.ts), [`containment.service.ts`](./shield/containment/containment.service.ts)):**
  - Sau khi Red Team xác nhận exploit Round 0, [`signature.ts`](./shield/containment/signature.ts) sinh `GatewayRule` chặn đường dẫn/mẫu tấn công và tạo `ApprovalRequest` (`scope: 'gateway_containment'`, TTL 24h).
  - **Chỉ khi con người duyệt**, rule mới chuyển sang `active` trên Gateway (TTL tối đa 7 ngày).
  - **Bất biến quan trọng:** Rollback canary **không bao giờ** gỡ containment. Containment chỉ được gỡ khi `org_admin` bấm lift hoặc khi PR đã merge khiến incident chuyển sang `resolved` (`prStatusPoller` gọi `containment.liftForResolvedIncident`).
- **Level-2 Pre-Merge Staging Canary ([`rolloutController.ts`](./shield/rollouts/rolloutController.ts), [`rolloutEvaluator.ts`](./shield/rollouts/rolloutEvaluator.ts)):**
  - Chỉ kích hoạt khi đủ 4 điều kiện trong [`decideAutonomyLevel`](./workforce/roles/patch-engineer/changeClassifier.ts):
    1. Trust Gate đạt `verified`
    2. [`classifyChange`](./workforce/roles/patch-engineer/changeClassifier.ts) phân loại diff là `stateless` (chỉ sửa version dependency hoặc code trong `src/` không chạm `DEFAULT_PROTECTED_PATHS` như `src/ledger/**`, `src/auth/**`, `src/transfer/**`, `migrations/**`, và không chứa `DATA_MARKERS` SQL/ORM/Redis/FS writes)
    3. Target có `AutonomyPolicy` đang hiệu lực với `level2Enabled === true`
    4. Target manifest có `deployment` block và backend có `DeploymentPort` (Docker staging runner)
  - Chạy **chỉ trên staging replicas** (`stable` vs `candidate` qua `localDockerDeployment.ts`), chia tỷ lệ traffic dần theo từng bước ([`trafficSplit.ts`](./shield/gateway/trafficSplit.ts)).
  - Mỗi tick (1s bởi `rolloutTicker`) và mỗi 5s probe (`rolloutProbes.ts`), `rolloutEvaluator.ts` kiểm tra:
    - **Hard signals:** health check fail 2 lần liên tiếp, invariant probes fail, hoặc exploit replay thành công trên `candidate` → **Auto-rollback ngay lập tức**.
    - **Statistical signals (cửa sổ trượt 10s):** so sánh error rate / p95 latency của `candidate` với `stable`.
  - Nếu canary `passed`: resume `incidentPipeline` để mở Draft PR kèm bằng chứng canary; nếu `rolled_back` / `aborted`: escalate lên con người, không mở Draft PR.

### 5.4 Bad Patch Bench & Cost Recorder

- **Bad Patch Bench ([`badPatchBench.ts`](./bench/badPatchBench.ts), [`badPatchBench.service.ts`](./bench/badPatchBench.service.ts)):**
  - Chạy bộ patch mẫu (patch lỗi cố ý và patch chuẩn trong `bench/bad-patches/<targetId>/`) trực tiếp qua Trust Gate `G1–G7` (không gọi LLM) để đo **catch rate** vs **agent self-check baseline (`G1 + G4`)** và **false-reject rate**.
- **Cost Recorder ([`costRecorder.ts`](./integrations/llm/costRecorder.ts)):**
  - Ghi nhận `inputTokens`, `outputTokens`, `estimatedUsd`, `sandboxRuns`, `sandboxMs` theo từng `(incidentId, role, modelId)` vào bảng `cost_records` và phát runtime event `COST_RECORDED`.

### 5.5 Recon phase (`reconRunner.runReconPhase`)

Flow B (`POST /security/audits`) chạy Recon & Threat Modeler qua [`reconRunner.ts`](./workforce/roles/recon-threat-modeler/reconRunner.ts) `runReconPhase` (đơn hoặc phân cấp qua [`hierarchicalRecon.ts`](./workforce/roles/recon-threat-modeler/hierarchicalRecon.ts)): dựng code graph rồi gọi `runWorkerLoop` (Hybrid-FSM, mọi tool call qua IAM gate) để sinh `ThreatModelArtifact`. [`audits.service.ts`](./workflow/signals/audit/audits.service.ts) biến mỗi giả thuyết bám được vào file thật thành một incident `source: 'audit'` và đẩy vào `workflow/pipeline/*`.

---

## 6. Background Jobs & HTTP API Surface

### 6.1 Background Jobs (`*.job.ts`)

| Job                                                                        | Chu kỳ / Cơ chế            | Nhiệm vụ                                                                                                                               |
| :------------------------------------------------------------------------- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| [`jobQueue.ts`](./core/queue/jobQueue.ts)                                 | On-demand (concurrency `2`) | Hàng đợi in-memory chống chạy trùng theo key (`incident:<id>`, bench run)                                                        |
| [`incidentPipeline.ts`](./workflow/pipeline/incidentPipeline.ts)          | Chạy qua `jobQueue`        | Điều phối 7 bước xử lý incident từ `intake` đến `publish`                                                                  |
| [`outboxDispatcher.ts`](./platform/notifications/outboxDispatcher.job.ts) | Mỗi `1000ms`               | Đọc `notification_outbox`, gửi qua channel (hiện có `inAppChannel`), retry tối đa 3 lần                                      |
| [`prStatusPoller.ts`](./integrations/github/prStatusPoller.job.ts)        | Polling định kỳ            | Quét các incident đang `pr_opened`; khi PR được merge trên GitHub, chuyển incident sang `resolved` và auto-lift containment |
| [`containmentJob.ts`](./shield/containment/containment.job.ts)            | Mỗi `5000ms`               | Flush bộ đếm rule hits xuống `detection_rules` và expire các containment hết hạn                                               |
| [`rolloutTicker.ts`](./shield/rollouts/rolloutTicker.job.ts)              | Mỗi `1000ms`               | Đánh giá liên tục các staging canary rollout đang hoạt động (`starting` / `canary`)                                        |

### 6.2 HTTP API Endpoints ([`api/v1/`](./api/v1/router.ts))

Tất cả endpoint dưới `/api/v1` yêu cầu Bearer token trừ các endpoint public auth (`/status`, `/providers`, `/sign-up`, `/sign-in`, OAuth start/callback/exchange) và GitHub install callback.

| Nhóm Prefix                         | Các Endpoints chính                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Ghi chú quyền & Chức năng                                                                                                                           |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/health`                          | `GET /health`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Health check Control Plane (`persistenceMode: 'sqlite'`)                                                                                              |
| `/api/v1/auth`                     | `GET /status`, `GET /providers`, `GET /oauth/:provider/start`, `GET /oauth/:provider/callback`, `POST /oauth/exchange`, `POST /sign-up`, `POST /sign-in`, `GET /me`, `POST /sign-out`, `GET /sessions`, `DELETE /sessions/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Đăng ký/đăng nhập local & OAuth/OIDC, quản lý session                                                                                           |
| `/api/v1/workers`                  | `GET /capability-catalog`, `GET /principals`, `GET /`, `GET /:workerId`, `PATCH /:workerId`, `POST /:workerId/lifecycle`, `POST /:workerId/jd-versions`, `POST /:workerId/grants`, `POST /:workerId/grants/:grantId/revoke`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Xem 8 core workers (tự self-heal khi `GET /`), sửa JD, lifecycle, cấp/thu hồi capability grants                                                   |
| `/api/v1/integrations`             | **GitHub:** `GET /github/status`, `POST /github/install/start` (`org_admin`), `GET /github/callback`, `GET /github/repos`, `DELETE /github` (`org_admin`)**LLM:** `GET /llm/available-models`, `GET/POST /llm/providers`, `PATCH/DELETE /llm/providers/:id`, `GET /llm/providers/:id/models`, `POST /llm/providers/:id/test` (các route quản trị provider yêu cầu `org_admin`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Cài đặt GitHub App cho org, cấu hình & kiểm tra kết nối Bedrock/LLM provider (API key mã hóa AES-GCM)                                         |
| `/api/v1/security`                 | **Policies:** `GET /policies`, `POST /policies` (`org_admin`), `POST /policies/:id/revoke` (`org_admin`) *(kèm alias `/remediation-policies`)***Targets & Advisories:** `GET/POST /targets`, `GET /targets/:id`, `POST /targets/:id/resync` (`org_admin`), `GET/POST /advisories`**Incidents:** `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/cost`, `GET /incidents/:id/events` (**SSE stream**), `POST /incidents/:id/close`, `POST /incidents/:id/publish`, `POST /incidents/:id/rerun`**Approvals & Notifications:** `GET /approvals`, `POST /approvals/:id/decision`, `GET /notifications`, `POST /notifications/:id/read`**Containment & Rollouts:** `GET /incidents/:id/containment`, `POST /containment/:id/decision`, `POST /containment/:id/lift` (`org_admin`), `GET /incidents/:id/rollouts`, `GET /rollouts/:id`, `POST /rollouts/:id/abort` (`org_admin`), `POST /rollouts/:id/rollback` (`org_admin`), `GET /targets/:id/deployment`, `POST /targets/:id/deployment/start` (`org_admin`)**Bench:** `POST /bench/bad-patches/run` (`org_admin`), `GET /bench/bad-patches/latest` | Toàn bộ điều phối Security Operations, duyệt hành động, theo dõi sự kiện real-time qua SSE, containment, canary rollout và Bad Patch Bench |
| **Shield Gateway** (`:4330`) | `GET /healthz`, `ALL /t/:orgId/:targetId/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Proxy dữ liệu vào target/staging, áp rule chặn & chia traffic canary                                                                               |

---

## 7. Mô hình dữ liệu SQLite ([`db/schema.ts`](./db/schema.ts))

Toàn bộ **36 bảng** trong SQLite đều gắn `org_id` (ngoại trừ bảng state tạm `oauth_states`) và chia thành 8 nhóm miền:

1. **Identity & Auth (6 bảng):** `organizations`, `human_principals`, `auth_sessions`, `principal_identities`, `oauth_states`, `oauth_tickets`.
2. **Digital Workforce & IAM (6 bảng):** `digital_workers`, `job_description_versions`, `worker_capability_grants`, `assignments`, `work_sessions`, `canvas_graphs`.
3. **Runtime Telemetry & Artifacts (2 bảng):** `runtime_events` (idempotent theo `sequenceNumber`), `work_artifacts`.
4. **Integrations (3 bảng):** `github_installations`, `github_install_states`, `llm_provider_configs` (lưu `encrypted_api_key` + `allowed_models_json`).
5. **Incidents, Targets & Advisories (4 bảng):** `security_targets`, `security_advisories`, `security_incidents`, `security_findings` (unique `published_idempotency_key` chống mở trùng PR).
6. **Engagement, Trust Gate, Cost & Bench (4 bảng):** `engagement_rounds`, `trust_reports`, `cost_records`, `bench_runs`.
7. **Governance, Containment, Rollouts & Audit (9 bảng):** `remediation_policies`, `approval_requests` (chứa `action_fingerprint` & `consumed_at` single-use), `notification_outbox`, `audit_events` (append-only), `rollouts`, `rollout_steps`, `containment_actions`, `detection_rules`, `traffic_events`.
8. **P4 Signal Sources (2 bảng):** `audit_runs` (Flow B), `anomaly_clusters` (Flow C).

*(Tổng cộng: 6 + 6 + 2 + 3 + 4 + 4 + 9 + 2 = **36 bảng** Drizzle định nghĩa trong [`db/schema.ts`](./db/schema.ts)).*

---

## 8. Lộ trình đọc & Checklist Review Code

### 8.1 Thứ tự đọc code hiệu quả nhất (6 bước)

1. **Luồng tổng:** [`workflow/README.md`](./workflow/README.md) → [`container.ts`](./container.ts) (chỗ ghép các step) → [`api/v1/security/index.ts`](./api/v1/security/index.ts)
2. **State Machines & Data Contracts:** [`contracts/incident.ts`](./contracts/incident.ts) → [`workflow/incident/incidents.stateMachine.ts`](./workflow/incident/incidents.stateMachine.ts) → [`shield/rollouts/rollouts.stateMachine.ts`](./shield/rollouts/rollouts.stateMachine.ts)
3. **Đường đi chính của một Incident:** [`incidentPipeline.ts`](./workflow/pipeline/incidentPipeline.ts) → [`01-intake`](./workflow/pipeline/01-intake.step.ts) → [`02-reachability`](./workflow/pipeline/02-reachability.step.ts) → [`03-exploit`](./workflow/pipeline/03-exploit.step.ts) → [`04-contain`](./workflow/pipeline/04-contain.step.ts) → [`05-engagement`](./workflow/pipeline/05-engagement.step.ts) → [`06-rollout`](./workflow/pipeline/06-rollout.step.ts)
4. **Lõi chống AI gian lận:** [`arbiter.ts`](./workforce/roles/arbiter/arbiter.ts) → [`engagementLoop.ts`](./workforce/roles/arbiter/engagementLoop.ts) → [`trustGate.ts`](./workforce/roles/arbiter/trustGate.ts) → [`changeClassifier.ts`](./workforce/roles/patch-engineer/changeClassifier.ts)
5. **Ranh giới bảo mật & Sandbox:** [`iamGate.ts`](./platform/workers/iamGate.ts) → [`pathContainment.ts`](./engine/guardrails/pathContainment.ts) → [`secretRedactor.ts`](./engine/guardrails/secretRedactor.ts) → [`dockerSandbox.ts`](./engine/sandbox/dockerSandbox.ts) → [`tools.ts`](./workforce/harness/tools.ts)
6. **Gateway, Canary & GitHub PR:** [`gatewayServer.ts`](./shield/gateway/gatewayServer.ts) → [`containment.service.ts`](./shield/containment/containment.service.ts) → [`rolloutController.ts`](./shield/rollouts/rolloutController.ts) → [`githubPublisher.ts`](./integrations/github/githubPublisher.ts) → [`findingWorktreeResolver.ts`](./platform/targets/findingWorktreeResolver.ts)

### 8.2 Checklist Invariants Bắt Buộc Khi Review

- [ ] **IAM Deny Precedence:** Mọi điểm kiểm tra quyền runtime đều dùng `listEffectiveByWorker()` chứ không phải `listActiveByWorker()`.
- [ ] **Secret-Blind Execution:** Không có API key, GitHub installation token, cookie hay private key nào lọt vào `runtime_events`, `audit_events`, LLM prompt, hoặc API response (đã qua `SecretRedactor` và `buildSafeChildEnv()`).
- [ ] **Sandbox Isolation:** `HARDENED_DOCKER_FLAGS` giữ nguyên `--network=none`, `--read-only`, `--cap-drop=ALL`, `--user 65534:65534`; không có tham số nào cho phép tool call tự tắt các cờ này.
- [ ] **Information Separation:** Blue Team không bao giờ nhận `variants/heldOut` hay `bench/bad-patches`; Red Team không nhận `RemediationPlan`.
- [ ] **Fail-Closed Trust Gate:** `verdictFromGates` chỉ trả `verified` khi đủ 7 cổng `G1`–`G7` đều `passed === true`. Thiếu hoặc lỗi sandbox = `failed`.
- [ ] **TOCTOU & Single-Use Approval:** `githubPublisher` tính lại `diffSha256` từ commit thực tế qua `WorktreeResolver` và đối chiếu khớp với `TrustReport` + `ApprovalRequest.actionFingerprint` trước khi push; approval chỉ tiêu thụ 1 lần (`consumedAt`).
- [ ] **No Auto-Merge & Independent Findings:** Mỗi finding có worktree branch riêng (`antflow/fix-...`), `ApprovalRequest` riêng, và chỉ mở `draft: true` PR. Không tồn tại hàm merge PR tự động.
- [ ] **Containment Safety:** Rollback canary (`rolloutController`) không bao giờ gỡ containment rule; chỉ `org_admin` hoặc PR merged (`prStatusPoller` -> `resolved`) mới lift containment.
