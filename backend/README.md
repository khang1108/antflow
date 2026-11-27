# AntFlow Backend — MoMo ShieldOps (`v6.3`)

Tài liệu này giúp bạn **đọc hiểu toàn bộ backend theo đúng thứ tự**: hệ thống làm gì, một sự cố đi qua hệ thống ra sao, từng thuật toán quyết định thế nào, code nằm ở đâu, và những gì **chưa** hoạt động. Mọi thông tin đều đối chiếu trực tiếp với code hợp nhất trên `develop` (`v6.3`, 2026-11-26): `main` sau P3 #5, cấu trúc phẳng `55a6b20`, Fleet Knowledge Graph #6 (`227fe37`), Multi-Department Coordination #8 (`b3c9d07`), 2-Tier Knowledge Graph Projection & Redacted Code Peek #9 (`eb6e097`), Unified 3D Campus #10 (`e5e10d7`), và P4 Signal Convergence + SOC War Room #11 (`bc4c60b`).

> **Cách đọc gợi ý:** đọc [`docs/SYSTEM_GUIDE.md`](../docs/SYSTEM_GUIDE.md) trước nếu bạn muốn nắm toàn cảnh sản phẩm và lý do thiết kế từ A–Z; sau đó đọc §1–§4 tại đây để đi sâu vào backend (khoảng 15 phút). §5 là phần thuật toán chi tiết. §7–§11 dùng để tra cứu. §12 liệt kê trung thực những phần chưa chạy với dịch vụ ngoài.

Tài liệu liên quan:

- [`docs/SYSTEM_GUIDE.md`](../docs/SYSTEM_GUIDE.md): cẩm nang tổng hợp toàn diện (`v6.3`) — kiến trúc, tiến trình các PR, walkthrough đầu-cuối và bảng giải mã kỹ thuật (*Techniques & Why*).
- [`AGENTS.md`](../AGENTS.md): quy tắc kỹ thuật, bảo mật, checkpoint tiến độ và số liệu kiểm thử mới nhất.
- [`docs/architecture.md`](../docs/architecture.md): các quyết định kiến trúc **ADRs 001–007** (ADR 004 = canary chỉ trên staging & chặn tạm do người duyệt; ADR 005 = 3 nguồn tín hiệu P4; ADR 006 = War Room một chiều & đa phòng ban; ADR 007 = chiếu đồ thị 2 tầng & Khuôn viên 3D đơn cảnh).
- [`docs/diagrams/README.md`](../docs/diagrams/README.md): danh mục 19 sơ đồ SVG độc lập (`v63-paved-road.svg`, `v63-defense-layers.svg`, `v63-competitive-quadrant.svg`, `v63-human-ai-blueprint.svg`, `v63-end-to-end-workflow.svg`, `p4-signal-convergence.svg`, ...) kèm 2 tài liệu Mermaid [`docs/diagrams/p3-shield.md`](../docs/diagrams/p3-shield.md) và [`docs/diagrams/p4-completion.md`](../docs/diagrams/p4-completion.md) *(plan triển khai P4 đã hoàn thành và lưu trong lịch sử git tại `5ea4b54`)*.
- [`docs/momo_shieldops_spec.md`](../docs/momo_shieldops_spec.md): đặc tả PRD / SRS chính tắc (`v6.3`).

---

## Mục lục

1. [Hệ thống làm gì](#1-hệ-thống-làm-gì)
2. [Chạy backend](#2-chạy-backend)
3. [Kiến trúc tổng thể](#3-kiến-trúc-tổng-thể)
4. [Một sự cố đi qua hệ thống, từng bước](#4-một-sự-cố-đi-qua-hệ-thống-từng-bước)
5. [Thuật toán chi tiết](#5-thuật-toán-chi-tiết)
6. [State machines](#6-state-machines)
7. [Bản đồ thư mục và module](#7-bản-đồ-thư-mục-và-module)
8. [Đội 8 digital worker](#8-đội-8-digital-worker)
9. [Background jobs](#9-background-jobs)
10. [HTTP API](#10-http-api)
11. [Cơ sở dữ liệu](#11-cơ-sở-dữ-liệu)
12. [Tính năng theo phase và những gì chưa xong](#12-tính-năng-theo-phase-và-những-gì-chưa-xong)
13. [Bất biến bảo mật](#13-bất-biến-bảo-mật)
14. [Test](#14-test)
15. [Lộ trình đọc code](#15-lộ-trình-đọc-code)

---

## 1. Hệ thống làm gì

AntFlow là một **đội phản ứng sự cố bảo mật chạy 24/7**. Đội gồm 8 "digital worker" cố định cho mỗi tổ chức (org). Sự cố đến từ **ba nguồn tín hiệu** (P4), tất cả đổ vào **cùng một pipeline**:

| Nguồn | `incident.source` | Ai phát hiện | Bật bằng |
| :-- | :-- | :-- | :-- |
| **A. Advisory (CVE)** | `cve` | Nhập tay `POST /security/advisories`, hoặc **OSV Watchdog** tự hỏi `api.osv.dev` mỗi 15 phút cho mọi package trong lockfile | `ANTFLOW_WATCHDOG=1` |
| **B. Code audit** | `audit` | **Recon & Threat Modeler** đọc code của target, mỗi giả thuyết có file thật → 1 incident. Chạy theo yêu cầu (`POST /security/audits`) hoặc theo lịch (`auditSchedule` trong manifest) | luôn có; lịch mặc định `off` |
| **C. Runtime anomaly** | `runtime` | Heuristic tất định trên traffic gateway (5xx spike, chuỗi 401/403, invariant probe bị vi phạm) → **Triage & Hunt Analyst** (LLM) gắn nhãn; `likely_attack` → 1 incident | `ANTFLOW_ANOMALY=1` |

Nguồn A mang theo advisory (package + version). Nguồn B/C mang theo **giả thuyết** (`AuditHypothesis`: lớp lỗi, file, entrypoint). Từ bước exploit trở đi, cả hai dùng chung một kiểu `ExploitSubject` nên pipeline không phân biệt nguồn. Với một sự cố, hệ thống sẽ:

1. **Xác định** target có bị ảnh hưởng không (phiên bản package, code có gọi tới hàm lỗi không).
2. **Chứng minh** lỗ hổng khai thác được: Red Team (LLM) viết exploit, chạy thật trong Docker sandbox không mạng.
3. **Đề xuất chặn tạm** request tấn công trên Shield Gateway. Containment Officer (LLM) chạy lại rule trên traffic hợp lệ đã lưu để báo **tỉ lệ chặn nhầm** cho người duyệt. Rule chỉ bật **khi có người duyệt**, tối đa 7 ngày, gia hạn được, và chỉ gỡ khi người xác nhận bản vá đã deploy (hoặc gỡ khẩn cấp có lý do). Khi rule được bật, **Hunt** quét lại traffic cũ xem đã bị tấn công từ trước chưa.
4. **Vá**: Blue Team (LLM) viết bản vá, Red tấn công lại bằng biến thể. Vòng lặp tối đa 3 lượt.
5. **Chấm điểm** bản vá bằng Trust Gate gồm 7 cổng tất định (không dùng LLM để chấm). Sau đó Security Gatekeeper (LLM) đọc diff và **chỉ có thể hạ** mức tự chủ (2 → 3), không bao giờ nâng hay đổi kết quả Trust Gate.
6. **(Nếu đủ điều kiện)** chạy **canary trên staging** với traffic giả lập. Bản vá làm hỏng hiệu năng thì tự rollback.
7. **Mở Draft PR** trên GitHub. **Chỉ con người merge và deploy.** Hệ thống không có hành động merge hay deploy production. Merge xong incident là `resolved`, nhưng chặn tạm vẫn giữ cho tới khi người xác nhận deploy.

### Thuật ngữ cần biết

| Từ                              | Nghĩa                                                                                                                                                                                                                     |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Org**                    | Tổ chức (tenant). Mọi dữ liệu đều lọc theo `orgId`.                                                                                                                                                              |
| **Target**                 | Ứng dụng được bảo vệ, khai báo bằng `antflow.target.json` (cách chạy, healthUrl, testCommand, block `deployment`…). Fixture demo: `fixtures/targets/minibank-mobile`.                                    |
| **Advisory**               | Thông báo lỗ hổng định dạng OSV (package + dải phiên bản).                                                                                                                                                       |
| **Incident**               | Một sự cố trên một target: một advisory × target (`cve`), hoặc một giả thuyết từ audit (`audit`) hay từ traffic bất thường (`runtime`).                                                                     |
| **Hypothesis**             | `AuditHypothesis`: lớp lỗi (CWE → `vulnClass`), file bị ảnh hưởng (phải nằm trong target), entrypoint. Đầu vào của exploit cho nguồn B/C.                                                                    |
| **Anomaly cluster**        | Nhóm request bất thường trong một cửa sổ 2 phút, khoá `targetId:kind:routeShape`. Tối đa một incident runtime đang mở cho mỗi khoá.                                                                            |
| **Hunt**                   | Chạy lại detection rule trên `traffic_events` đã lưu (≤ 30 ngày) để biết lần tấn công đầu/cuối, và có bị đánh trước ngày công bố CVE không.                                                                     |
| **Finding**                | Một lỗ hổng đã khai thác được trong incident. **1 finding = 1 worktree git riêng = 1 Draft PR.**                                                                                                           |
| **Oracle (impact oracle)** | Phép kiểm tra "đã bị khai thác chưa" (ví dụ `GET /me/limits` trả `isPremium=true`). Được **đóng băng** khi exploit lần đầu chạy được, sau đó dùng làm trọng tài cho mọi vòng sau. |
| **Arbiter**                | Trọng tài tất định: chạy exploit và oracle trong sandbox, quyết định thắng/thua. Không tin lời LLM.                                                                                                           |
| **Trust Gate (G1–G7)**    | 7 cổng kiểm tra bản vá. Đủ 7 thì `verified`, thiếu 1 thì `rejected`.                                                                                                                                          |
| **Trust Report**           | Kết quả Trust Gate cho đúng một `diffSha256`, kèm `changeClass` và `autonomyLevel`.                                                                                                                           |
| **diffSha256**             | Hash của diff đã commit. Dùng để chắc chắn thứ được chấm điểm và thứ được publish là cùng một bản.                                                                                                 |
| **Autonomy level**         | Mức tự chủ: **1** = đề xuất chặn tạm, **2** = được chạy canary staging trước khi mở PR, **3** = chỉ đề xuất (Draft PR / chờ duyệt).                                                 |
| **Autonomy Policy**        | Chính sách do org_admin ký cho từng target: có bật level 2 không, đường dẫn cấm (`protectedPaths`), cấu hình canary.                                                                                       |
| **Shield Gateway**         | Reverse proxy đứng trước target (cổng `4330`). Chặn request theo rule, chia traffic stable/candidate.                                                                                                              |
| **Containment**            | Chặn tạm: một rule `block_signature` trên gateway.                                                                                                                                                                   |
| **Rollout / canary**       | Chạy bản vá (`candidate`) song song bản cũ (`stable`) trên staging, tăng dần tỉ lệ traffic.                                                                                                                  |

---

## 2. Chạy backend

```bash
cd backend
cp .env.example .env      # điền giá trị (xem bảng dưới)
npm install
npm run dev               # tsx watch src/server.ts → API :4310 + Gateway :4330
```

| Lệnh                                                            | Làm gì                                                                                                                               |
| :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                  | Chạy dev, tự restart khi sửa file. **Lưu ý:** khi restart, backend dọn các container deployment cũ (`cleanupOrphans`). |
| `npm run typecheck`                                            | `tsc --noEmit`                                                                                                                       |
| `npm test`                                                     | Vitest (60 file, 413 test)                                                                                                            |
| `npm run build` / `npm start`                                | Build ra `dist/` rồi chạy bằng node                                                                                               |
| `npm run traffic -- --org <orgId>`                             | Bộ sinh traffic demo qua gateway (xem §5.10). Không phải test.                                                                     |
| `npx vitest run src/rollouts/rolloutEvaluator.test.ts` | Chạy một file test                                                                                                                   |

### Biến môi trường chính (`src/core/config/env.ts`)

| Nhóm      | Biến                                                                                                                  | Ghi chú                                                                                                   |
| :--------- | :--------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| Bắt buộc | `ANTFLOW_HOST`, `ANTFLOW_PORT`, `ANTFLOW_DB_PATH`, `ANTFLOW_SESSION_TTL_MS`                                    | DB là file SQLite                                                                                         |
| Gateway    | `ANTFLOW_GATEWAY_PORT` (mặc định `4330`)                                                                        | Chỉ bind `127.0.0.1`                                                                                    |
| Demo       | `ANTFLOW_DEMO=1`                                                                                                     | Bật route `POST /security/demo/canary-scenarios/:name/run`. **Không bật ở production.**        |
| Flow A (P4) | `ANTFLOW_WATCHDOG=1`, `ANTFLOW_WATCHDOG_INTERVAL_MS` (mặc định 15 phút)                                          | OSV Watchdog. Chỉ gọi `https://api.osv.dev`, có timeout, giới hạn dung lượng, `redirect: 'error'`. |
| Flow C (P4) | `ANTFLOW_ANOMALY=1`                                                                                                 | Job anomaly 2 phút + triage LLM. Cần traffic đi qua gateway.                                     |
| Slack (P4)  | `ANTFLOW_SLACK_WEBHOOK_URL`                                                                                         | Incoming webhook, phải là `https://hooks.slack.com/services/...`. URL là secret: không bao giờ vào log/lỗi/audit. |
| OAuth      | `OAUTH_GOOGLE_*`, `OAUTH_FPT_*`, `OAUTH_GITHUB_*`, `ANTFLOW_PUBLIC_URL`, `ANTFLOW_WEB_APP_URL`               | Để trống thì provider bị tắt                                                                         |
| LLM        | (không qua env)                                                                                                 | Provider/model cấu hình theo từng org trong UI (vault mã hoá). `ANTFLOW_AWS_*` hiện không được dùng để gọi model. |
| Sandbox    | `ANTFLOW_SANDBOX_IMAGE`, `ANTFLOW_MAX_CONCURRENT_SANDBOXES` (tối đa 2), `ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK` | Cần Docker và image `antflow-sandbox:latest`                                                           |
| GitHub     | `ANTFLOW_GITHUB_APP_ID/SLUG/PRIVATE_KEY(_PATH)` hoặc `ANTFLOW_GITHUB_SANDBOX_TOKEN/REPO/BASE_BRANCH`              | Dùng để push branch và mở Draft PR                                                                    |

---

## 3. Kiến trúc tổng thể

`src/server.ts` khởi động **hai server Fastify** trong cùng một process, nối với nhau qua container DI `src/container.ts`:

```mermaid
flowchart LR
  UI["Frontend (React, :4173)"] -->|"REST + SSE, Bearer token"| API
  TG["Traffic (người dùng / bộ sinh traffic)"] -->|"/t/:orgId/:targetId/*"| GW

  subgraph Backend["Backend process"]
    API["Control-plane API :4310<br/>app.ts → /api/v1/*"]
    GW["Shield Gateway :4330<br/>gateway/gatewayServer.ts"]
    C["container.ts<br/>(nối mọi repository / service / job)"]
    PIPE["Incident pipeline<br/>incidents/pipeline/incidentPipeline.ts"]
    JOBS["Background jobs<br/>outbox · PR poller · containment · rollout ticker<br/>OSV watchdog · anomaly · audit scheduler"]
    DB[("SQLite + Drizzle<br/>db/schema.ts")]
  end

  subgraph Docker
    SB["Sandbox --network=none<br/>(exploit, test, Trust Gate)"]
    ST["Staging replica<br/>stable / candidate"]
  end

  GH["GitHub (Draft PR)"]
  LLM["LLM (Bedrock, …)"]
  OSV["api.osv.dev"]
  SL["Slack webhook"]

  API --> C
  GW --> C
  C --> PIPE --> SB
  PIPE --> LLM
  C --> JOBS
  C --> DB
  GW --> ST
  PIPE --> GH
  JOBS --> OSV
  JOBS --> SL
```

Mọi kết nối ra ngoài mới của P4 (OSV, Slack) đi qua `core/http/boundedFetch.ts`: chỉ HTTPS cổng 443, host phải khớp chính xác allowlist, không có credential trong URL, có timeout và giới hạn byte, `redirect: 'error'`, và thông báo lỗi không bao giờ chứa URL.

**Các lớp trong code:**

```
api/v1/**                 ← nhận HTTP, parse bằng Zod, gọi service (không chứa logic nghiệp vụ)
<domain>/*                ← domain control plane trực tiếp dưới src/ (auth, workers, targets, intel, incidents, containment, rollouts, policies, notifications, monitoring, integrations)
engine/*                  ← lõi phân tích & thực thi: contracts, guardrails, code-graph, runtime, adversarial, audit-dag, bench
core/                     ← cấu hình, lỗi, auth guard, crypto, audit repo, jobQueue (inject qua "port")
gateway/                  ← Shield Gateway (chỉ nói chuyện với phần còn lại qua GatewayControl)
```

**Quy tắc DI:** mọi phụ thuộc (clock, sinh token, hash mật khẩu, sandbox, deployment, GitHub port…) được truyền vào hàm `create…()`. Nhờ vậy test có thể thay bằng bản giả. Muốn biết một service lấy dữ liệu từ đâu thì mở `container.ts`.

---

## 4. Một sự cố đi qua hệ thống, từng bước

Đây là phần quan trọng nhất.

### 4.0 Ba nguồn tín hiệu hội tụ (P4)

```mermaid
flowchart TD
  subgraph A["Flow A — advisory"]
    A1["POST /security/advisories"] --> AX
    A2["OSV Watchdog (15 phút)<br/>querybatch mọi package trong lockfile"] --> AX
    AX{"assessExposure<br/>khớp đúng version?"}
  end
  subgraph B["Flow B — code audit"]
    B1["POST /security/audits<br/>hoặc audit scheduler 02:00"] --> B2["Recon & Threat Modeler<br/>(worktree riêng, ngân sách 10 phút)"]
    B2 --> B3["mỗi giả thuyết có file thật"]
  end
  subgraph C["Flow C — runtime"]
    C1["traffic_events (excerpt đã che PII/secret)"] --> C2["heuristic 2 phút<br/>5xx spike · 401/403 · invariant probe"]
    C2 --> C3{"decideClusterAction"}
    C3 -- "khớp detection rule" --> C4["gắn vào incident đang có"]
    C3 -- "triage" --> C5["Triage & Hunt Analyst<br/>likely_attack / suspicious / noise"]
  end
  AX -- có --> R["incident source=cve: received"]
  B3 --> RB["incident source=audit: received"]
  C5 -- likely_attack --> RC["incident source=runtime: received"]
  R --> P["cùng một pipeline (sơ đồ dưới)"]
  RB --> P
  RC --> P
```

- Watchdog không mở trùng: so cả id advisory và **alias** (GHSA ↔ CVE) với mọi incident của target, kể cả incident đã đóng. Mỗi tick có ngân sách (≤ 5000 package, ≤ 50 advisory, ≤ 10 incident mới).
- Với nguồn B/C, `intake` không gọi Threat Intel mà chuyển thẳng `received → triaging`; `reachability` bỏ qua (giả thuyết đã mang entrypoint). File trong giả thuyết **luôn lấy từ code graph / file thật**, không lấy từ lời LLM.

### 4.1 Pipeline chung

Ví dụ: advisory prototype pollution ảnh hưởng `minibank-mobile`.

```mermaid
flowchart TD
  A["POST /security/advisories<br/>(nhập OSV)"] --> X{"assessExposure<br/>target có cài bản lỗi?"}
  X -- không --> NA["not_affected (không tạo incident)"]
  X -- có --> R["Incident: received"]
  R --> I["① intake<br/>Threat Intel Analyst → AdvisoryDigest"]
  I --> RE["② reachability<br/>code graph: có đường từ route tới hàm lỗi?"]
  RE -- không --> NR["not_reachable (kết thúc)"]
  RE -- "Maven/Composer, runtime other" --> UR["unsupported_runtime (kết thúc, nói thật)"]
  RE -- có --> EX["③ exploit<br/>Red Team viết exploit, Arbiter chạy trong sandbox"]
  EX -- không khai thác được --> NE["not_exploitable (kết thúc)"]
  EX -- khai thác được --> CR["contained_remediating"]
  CR --> CT["④ contain<br/>đề xuất rule chặn → Containment Officer review FP → chờ người duyệt<br/>(duyệt → Hunt quét traffic cũ)"]
  CR --> EN["⑤ engagement<br/>(nâng dependency) → Blue vá ↔ Red tấn công lại<br/>→ Trust Gate G1–G7 → change class → autonomy level<br/>→ Gatekeeper review (chỉ hạ 2 → 3)"]
  EN -- hết 3 lượt / bị từ chối --> ESC["escalated (người xử lý)"]
  EN -- verified --> LV{"autonomy level?"}
  LV -- 2 --> RO["⑥ rollout<br/>canary trên staging"]
  RO -- passed --> PUB
  RO -- rollback --> ESC
  LV -- 3 --> PUB["⑦ publish<br/>Draft PR (hoặc chờ duyệt)"]
  PUB --> PR["pr_opened"]
  PR -- "người merge (PR poller phát hiện)" --> RES["resolved (= PR đã merge)<br/>chặn tạm VẪN bật"]
  RES --> DEP["org_admin xác nhận đã deploy<br/>(khai báo tay, không tự kiểm)"]
  DEP --> LIFT["org_admin gỡ chặn tạm"]
```

### Cơ chế chạy pipeline

- `incidents/pipeline/incidentPipeline.ts` có danh sách **step** chạy tuần tự. Mỗi step khai báo `appliesTo` (step chạy ở trạng thái incident nào). Nhờ vậy khi chạy lại (`POST /incidents/:id/rerun`) từ `escalated → contained_remediating`, hệ thống không chạy lại intake hay exploit. Engagement nhận lại finding `escalated`, đóng vòng còn mở thành `abandoned`, và đánh số vòng tiếp theo (mỗi rerun ≤ 3 vòng, trần 12 vòng/finding — `MAX_ENGAGEMENT_ROUNDS_PER_FINDING`).
- Thứ tự step (trong `container.ts`): `intake` → `reachability` → `exploit` → `contain` → `engagement` → `rollout` → `publish`. Ba step `exploit`, `contain`, `engagement` chỉ có khi sandbox Docker được cấu hình.
- Hàng đợi `core/queue/jobQueue.ts` chạy **tối đa 2 incident song song**. Mỗi incident chỉ được xếp hàng một lần.
- Mỗi bước phát **runtime event** (`NODE_STARTED`, `EXPLOIT_CONFIRMED`, `TRUST_GATE_RESULT`, `ROLLOUT_*`…). UI nhận qua SSE `GET /incidents/:id/events`.

### Chi tiết từng step

| #  | Step             | File                                                                                                            | Vào                                        | Ra                                                                                                                                                                                                                                                                                                                                |
| :- | :--------------- | :-------------------------------------------------------------------------------------------------------------- | :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| — | Nhập advisory   | `intel/{intel.service,exposure,lockfile}.ts`, `intel/{osvClient,osvWatchdog.job}.ts`                           | OSV JSON (tay hoặc watchdog)                | Với mỗi target: đọc lockfile (npm, `poetry.lock`, `requirements*.txt` chỉ dòng `==`, `composer.lock`, `gradle.lockfile`, `pom.xml` version literal), so phiên bản. Version không so được (git spec, `1.0.post1`…) thì **báo lỗi, không đoán**. Bị ảnh hưởng thì mở incident và đưa vào hàng đợi. |
| — | Code audit      | `audits/{audits.service,auditScheduler.job}.ts`, `engine/audit-dag/dagExecutor.ts`                              | target + `auditScope` (+ `baseRef`)         | Một run mỗi target (409 nếu đang chạy). Recon viết threat model; mỗi giả thuyết có file thật thành một incident `audit`, xếp hàng từ nặng nhất. Language `other` → run `unsupported_runtime`, 0 token. |
| — | Runtime anomaly | `monitoring/{anomaly.job,anomalyHeuristics,triage}.ts`                                                          | `traffic_events` 2 phút gần nhất           | Cluster tất định → khớp rule đã có thì gắn vào incident đó; khoá đã có incident mở thì chỉ theo dõi; mỗi khoá triage LLM tối đa 1 lần/giờ. `likely_attack` mở một incident `runtime`. |
| ① | `intake`       | `incidents/pipeline/01-intake.step.ts`, `intel/{threatIntel,symbolVerifier}.ts`                                 | incident `received`                       | `AdvisoryDigest`. Trường tất định lấy từ OSV; LLM chỉ **đề xuất** symbol/lớp lỗi/tóm tắt, và symbol được kiểm tra tĩnh với package thật.                                                                                                                                                           |
| ② | `reachability` | `incidents/pipeline/02-reachability.step.ts`, `engine/code-graph/*`                                             | `triaging`                                | Chỉ cho nguồn `cve`. Maven/Packagist hoặc target `runtime.language = other` → `unsupported_runtime` (không giả vờ là `not_reachable`). Còn lại dựng code graph (TS Compiler API / Python `ast`), tìm đường từ entrypoint tới lời gọi hàm lỗi. Không có đường thì kết thúc ở `not_reachable`.                                                                                                                                                             |
| ③ | `exploit`      | `incidents/pipeline/03-exploit.step.ts`, `engine/adversarial/{exploitPhase,arbiter}.ts`                         | `triaging/exploiting`                     | Tạo worktree riêng cho finding. Red viết exploit + impact check (tối đa 3 lần thử, 12 tool step mỗi lần, chung một ngân sách 180s). Arbiter chạy trong sandbox. Chỉ khi oracle đổi từ **sạch=false → bị khai thác=true** thì oracle mới được đóng băng và finding mới được `confirmed`. |
| ④ | `contain`      | `incidents/pipeline/04-contain.step.ts`, `containment/signature.ts`                                             | `contained_remediating`                   | Sinh rule chặn tất định từ exploit, tạo **approval chờ người duyệt**. Hook `onProposed` cho Containment Officer review (tỉ lệ chặn nhầm trên 500 request hợp lệ gần nhất + lý giải); hook `onActivated` (sau khi người duyệt) chạy Hunt. Lỗi ở bước này không làm hỏng incident.                                                                                                                                                                                             |
| ⑤ | `engagement`   | `incidents/pipeline/05-engagement.step.ts`, `engine/adversarial/{engagementLoop,trustGate}.ts`, `engine/adversarial/remediation/*` | `contained_remediating`                   | Thử nâng dependency tất định trước (0 token LLM). Sau đó chạy vòng Red↔Blue (≤ 3 lượt mỗi lần chạy, ≤ 10 phút mỗi finding; rerun cấp thêm 3 lượt, trần 12), rồi Trust Gate. Patch của Blue apply bằng `git apply --recount` (chịu được header hunk đếm sai), lỗi trả về cho Blue không chứa đường dẫn server. Finding `verified` (kèm `branchName`, `diffSha256`) hoặc `escalated`. Khi `verified`, Security Gatekeeper review diff (`git diff base...commit`) trước khi ghi Trust Report; review lưu trong `trust_reports.advisory_review_json` và hiện trong body Draft PR.                                                                                                 |
| ⑥ | `rollout`      | `incidents/pipeline/06-rollout.step.ts`, `rollouts/rolloutController.ts`                                        | finding `verified` + Trust Report level 2 | Chạy canary staging. Pass thì pipeline chạy tiếp tới publish. Rollback thì incident chuyển `escalated`, không có PR.                                                                                                                                                                                                   |
| ⑦ | `publish`      | `incidents/pipeline/incidentPipeline.ts` (`publishVerifiedFindings`), `integrations/github/githubPublisher.ts`  | finding `verified`                        | Đủ điều kiện policy thì tự mở **Draft PR**. Không đủ thì tạo **ApprovalRequest** chờ người duyệt.                                                                                                                                                                                                    |
| — | Theo dõi merge  | `integrations/github/prStatusPoller.job.ts`                                                                     | incident `pr_opened`                      | Mỗi 60s hỏi GitHub. PR đã merge thì finding `merged` và incident `resolved`. **Không gỡ chặn tạm**: merge chỉ đổi code trong repo, chưa chứng minh bản vá đang chạy.                                                                                                                                                                                                               |

---

## 5. Thuật toán chi tiết

### 5.1 Exploit và đóng băng oracle (`workforce/exploitPhase.ts`, `workforce/arbiter.ts`)

1. Red (model tầng `strong`) dùng tool để đọc code, chạy thử, rồi gọi `submit_variants` để nộp **một exploit** (chuỗi HTTP request) kèm **một impact check**.
2. Chỉ kết quả của tool call được tính (lời Red "tự kể" thì bỏ qua): `findAcceptedExploit` tìm lời gọi `submit_variants` có kết quả hợp lệ.
3. Arbiter khởi động app trong sandbox (`arbiter/scenarioRunner.mjs`) và chạy: impact check trên app sạch, rồi exploit, rồi impact check lần nữa.
4. **Chỉ khi** lần đầu là `false` và lần sau là `true` thì oracle mới được đóng băng (`freezeImpactOracle`). Từ đây mọi vòng sau đều chấm bằng oracle này.
5. Hết số lần thử, hết bước hoặc hết giờ thì kết quả là "không xác nhận được", **không bao giờ** báo thành công giả. Lỗi hạ tầng (sandbox chết, app không boot, provider lỗi) được ném ra ngoài.

### 5.2 Vòng Red ↔ Blue (`workforce/engagementLoop.ts`)

```
(trước vòng lặp) attemptDependencyUpgrade: nếu CVE nằm ở dependency trực tiếp và target có
                 offlinePackageCache cùng major → nâng phiên bản, không cần LLM.
for round in 1..3 (tổng ≤ 10 phút):
    Blue (strong) viết bản vá trên worktree riêng
    Arbiter chạy lại exploit gốc với oracle đã đóng băng
    Red tấn công lại: biến thể public + đột biến tất định + biến thể LLM tự nghĩ
    Arbiter chấm từng biến thể bằng oracle
    nếu bản vá giữ được → Trust Gate
         verified  → xong
         rejected  → Blue chỉ được biết CỔNG NÀO trượt (câu chung chung cố định), sang lượt sau
hết lượt → escalated
```

**Tách thông tin (chống "học tủ"):**

- Blue thấy: advisory, exposure, các chuỗi request thắng (không có lời giải thích của Red, không có impact check), kế hoạch cũ của chính Blue.
- Red thấy: advisory, exposure, biến thể public, danh sách file bị bản vá sửa. Red không thấy kế hoạch của Blue.
- **Biến thể held-out** (`variants/prototype_pollution/held_out/`) chỉ được nạp từ `trustGate.ts`. Không ai trong vòng lặp chạm được tới chúng.

### 5.3 Trust Gate G1–G7 (`workforce/trustGate.ts`)

| Cổng | Kiểm tra                                                                                                | Trượt khi                  |
| :---- | :------------------------------------------------------------------------------------------------------- | :--------------------------- |
| G1    | Exploit gốc bị chặn (kiểm tra độc lập)                                                            | Exploit vẫn thành công    |
| G2    | Bộ biến thể public bị chặn                                                                          | Có biến thể thắng        |
| G3    | Bộ biến thể **held-out** bị chặn                                                              | Có biến thể thắng        |
| G4    | Test sẵn có vẫn pass, không sửa file test hay script test cũ                                       | Test fail hoặc bị sửa     |
| G5    | App boot được, health OK, invariant nghiệp vụ còn đúng                                           | Không boot / phá invariant |
| G6    | Diff trong phạm vi (giới hạn số file/dòng, không đụng test/CI/config, không xoá route handler) | Vượt phạm vi              |
| G7    | Diff đã commit trùng byte với diff đã chấm                                                        | Diff đổi sau khi chấm     |

- `verdictFromGates`: phải có **đúng một** kết quả cho mỗi cổng và **tất cả** đều pass thì mới `verified`. Cổng không chạy được (lỗi sandbox, thiếu cấu hình) tính là **fail**, không bao giờ bị bỏ qua.
- Kết quả được lưu thành **Trust Report** (`trust_reports`), trả về kèm `GET /incidents/:id` (trường `trustReport`).

### 5.4 Phân loại thay đổi và mức tự chủ (`remediation/changeClassifier.ts`)

**Change class** (chạy trên diff đã commit, chỉ lấy dữ liệu từ git, không bao giờ lấy từ LLM):

- Một file là `stateless` **chỉ khi** khớp đúng một rule cho phép:
  - (a) nâng phiên bản của chính package trong advisory (`package.json` / lockfile, chỉ đổi trường version/resolved/integrity);
  - (b) file nguồn `.ts/.js/.py` trong `src/`, nằm ngoài `statePaths`/`protectedPaths`, và các dòng thay đổi không có dấu hiệu chạm dữ liệu (SQL `CREATE/ALTER/DROP…`, v.v.).
- Bất kỳ file nào khác, hoặc file không đọc được, đều là `stateful`. **Chỉ cần một file `stateful` là cả bản vá `stateful`.**
- `DEFAULT_PROTECTED_PATHS` luôn được áp dụng (migrations, db, env, infra/CI, vùng tiền/auth). Policy chỉ thêm vào danh sách này, không thay thế.
- Blue có tự khai `changeKind`, nhưng giá trị đó không được dùng để phân loại. Nếu nó lệch với kết quả phân loại thì chỉ hiện cảnh báo trên Trust Report.

**Autonomy level** (`decideAutonomyLevel`): chỉ được **level 2** khi thoả **tất cả** điều kiện dưới, thiếu một cái là level 3:

1. Trust Gate `verified`;
2. change class `stateless`;
3. có Autonomy Policy cho target, `level2Enabled = true`, chưa bị thu hồi, đang trong thời hạn hiệu lực;
4. manifest của target có block `deployment` (để chạy được canary).

### 5.5 Điều kiện tự mở Draft PR (`githubPublisher.ts` → `evaluatePublishEligibility`)

Kết quả có thể là `rejected`, `approval_required` hoặc `auto_draft_pr`:

- **Từ chối** nếu: finding chưa `verified`; diff hiện tại ≠ `diffSha256` đã xác minh; hoặc không có Trust Report `verified` cho đúng diff đó.
- **Cần người duyệt** nếu: không có policy (hoặc policy hết hạn / thu hồi / thuộc org khác); branch gốc không bắt buộc review; tên branch không khớp `branchPrefix`; hoặc thiếu check bắt buộc (`phase1_oracle`, `engagement_held`, `held_out_variants`, + `requiredChecks` của policy).
- Đủ hết điều kiện thì **tự mở Draft PR**.

Publisher chạy 3 pha: (1) transaction ngắn để đọc và kiểm tra; (2) push và gọi GitHub API **ngoài** transaction (thao tác idempotent: push lại cùng commit, nhận lại PR cũ theo head/base); (3) transaction ngắn để kiểm tra lại rồi ghi kết quả. Mỗi finding được xử lý tuần tự. Approval dùng một lần, khoá theo `actionFingerprint = SHA256("github_draft_pr:…:findingId:diffSha256")`.

Nếu finding vừa qua canary (`passed`, cùng `diffSha256`), body PR có thêm mục **"Staging canary (pre-merge verification)"** ghi kết quả từng bước.

### 5.6 Rule chặn tạm (`containment/signature.ts`)

`deriveSignatureRule` là tất định, không gọi LLM:

- Đầu vào: exploit lượt 0 đã xác nhận + biến thể public của lớp lỗi.
- Đầu ra: rule `block_signature` gồm method, route, và danh sách matcher regex trên body/query/header. Ví dụ prototype pollution: `__proto__` và `constructor…prototype`.
- Test P-6 chứng minh rule chặn exploit và các biến thể, **nhưng không chặn** chuỗi hợp lệ trông giống (`"Prototype Constructor Co."`, `"proto_type"`).

Vòng đời của rule (`containment/containment.service.ts`):

1. `activate` luôn tạo action ở trạng thái `pending_approval`, kèm approval scope `gateway_containment` hết hạn sau 24h.
2. Người duyệt (`POST /containment/:id/decision`) thì action chuyển `active`, `expiresAt = now + 7 ngày`, rule được nạp vào gateway. Người từ chối thì action chuyển `lifted`.
3. **Gia hạn** (`POST /containment/:id/renew`, chỉ `org_admin`): chỉ cho rule **còn hạn** và **không đổi nội dung**. Body gồm `expectedExpiresAt` (hạn hiện tại mà người duyệt đang nhìn thấy; nếu đã có người khác gia hạn trước thì trả 409, chống duyệt trên dữ liệu cũ), `expiresAt` mới (phải dài hơn hạn cũ và ≤ 7 ngày tính từ lúc gia hạn) và `reason`. Rule đã hết hạn thì không gia hạn được, phải đề xuất và duyệt lại.
4. **Xác nhận đã deploy** (`POST /containment/:id/deployment`, chỉ `org_admin`): người khai báo `environment`, `revision`, `evidence`, `note`. Chỉ được làm khi incident `resolved`, có ít nhất một finding `merged`, và mọi finding khác đều `merged` hoặc `rejected`. Đây là **lời xác nhận của con người**; AntFlow không tự kiểm tra production (audit ghi `verification: human_attestation`).
5. **Gỡ rule** (`POST /containment/:id/lift`, chỉ `org_admin`, cần `reason`):
   - gỡ thường: bắt buộc đã có bước 4;
   - gỡ khẩn cấp: gửi `emergency: true`, dùng được kể cả khi chưa xác nhận deploy. Audit ghi lại `emergency` và việc đã xác nhận deploy hay chưa.
   - **Merge PR không gỡ rule. Rollback canary không gỡ rule.**
6. **Hết hạn** (`containmentJob`, mỗi 5s gọi `expireDue`):
   - còn ≤ 2 giờ thì gửi thông báo `containment_expiring`;
   - quá hạn thì chuyển `expired`, gỡ khỏi gateway, gửi `containment_expired`.
   - Hết hạn **không** làm incident `resolved`.
   - Thông báo được chống trùng theo khóa `actionId:expiresAt` (cột `dedupe_key`, migration 0012), nên rule đã gia hạn vẫn nhận được nhắc nhở cho hạn mới.
7. Mỗi rule lưu `lifecycle_json` gồm thông tin deploy đã xác nhận và **lịch sử** (`activated`, `renewed`, `deployment_confirmed`, `lifted`, `expired`, `rejected`). UI hiển thị lịch sử này. Mọi lý do và bằng chứng đều được lọc secret trước khi lưu.
8. Khi khởi động, `restore()` nạp lại các rule đang `active` vào gateway.

### 5.7 Gateway quyết định mỗi request (`gateway/gatewayControl.ts` → `decide`)

```
không có route cho (org, target)                → 404 unknown_target
header x-antflow-probe hợp lệ (HMAC của rollout)
   VÀ client là loopback                        → đi thẳng candidate, bỏ qua rule, không tính số liệu
khớp rule chặn đang active                       → 403 blocked_by_containment, ghi hit
còn lại: principal = sha256(salt ∥ Authorization, hoặc IP nếu không có)
         bucket = sha256(principal) mod 10000
         bucket < weight% × 100 ?               → candidate : stable
```

- **Sticky:** cùng một người dùng luôn rơi vào cùng một bên. **Đơn điệu:** khi weight tăng, ai đã ở candidate thì vẫn ở candidate.
- `salt` sinh mới cho mỗi rollout, giá trị Authorization gốc không bao giờ được lưu.
- Mỗi request được ghi vào cửa sổ số liệu trượt theo từng variant (`metricsWindow.ts`) và vào `traffic_events`. Path được che PII (`piiMasker.ts`); body và header không được lưu.
- Header `x-antflow-demo-actor: legit|attacker` chỉ dùng để tính M2/M3 hiển thị, **không bao giờ** ảnh hưởng quyết định chặn hay rollback.

### 5.8 Canary evaluator (`rollouts/rolloutEvaluator.ts`, gọi mỗi 1s bởi `rolloutController.ts`)

**Điều kiện bắt đầu** (`rolloutGuard.ts` → `assertRolloutAllowed`), phải đủ tất cả:

- Trust Report `verified`, `autonomyLevel = 2`;
- `diffSha256` của worktree hiện tại trùng với Trust Report;
- manifest có `deployment`;
- target không có rollout nào khác đang chạy;
- policy đúng target, `active`, chưa hết hạn, `level2Enabled`.

**Mỗi tick** (thứ tự này quan trọng):

```
1. Policy bị thu hồi/hết hạn/tắt level 2           → rollback
2. Tín hiệu cứng (không cần đủ mẫu):
     health fail 2 lần liên tiếp,
     probe invariant fail,
     replay exploit vào candidate mà KHÔNG bị chặn  → rollback
   (health đo mỗi tick; replay exploit + invariant tối đa 5s/lần, qua probe token)
3. Số request vào candidate trong bước < minRequestsPerStep:
     đã quá maxStepSeconds → rollback "insufficient traffic"   (thà fail còn hơn pass khi không có dữ liệu)
     chưa                  → chờ
4. So candidate vs stable trong CÙNG cửa sổ 10s:
     5xx tăng > max5xxDeltaPct                                   → rollback
     p95 > maxP95Ratio × stable  VÀ  p95 tăng ≥ minP95DeltaMs    → rollback
     tỉ lệ thành công route nghiệp vụ giảm > maxBusinessSuccessDropPct → rollback
5. Đã giữ đủ holdSeconds và có kết quả probe mới:
     còn bước → tăng weight sang bước sau
     hết bước → passed → pipeline chạy tiếp → Draft PR
```

- p95 phải vượt **cả hai** ngưỡng (tương đối và tuyệt đối), để 6ms → 10ms không bị coi là chậm.
- Ở bước 100%, stable không còn traffic nên dùng cửa sổ stable gần nhất có traffic làm mốc.
- Mặc định demo (`DEFAULT_CANARY_CONFIG` ở frontend): steps `[5, 25, 50, 100]`%, `holdSeconds 30`, `minRequestsPerStep 200`, `maxStepSeconds 120`, ngưỡng `max5xxDeltaPct 1`, `maxP95Ratio 1.5`, `minP95DeltaMs 50`, `maxBusinessSuccessDropPct 2`. Policy thật nên dùng thời gian từ vài phút tới vài giờ cho mỗi bước.

### 5.9 Rollback (`rolloutController.ts` → `rollback`)

1. `gateway.setWeight(0)`: một lệnh ghi bộ nhớ, traffic rời candidate **ngay lập tức**. `rollbackLatencyMs` được đo từ lúc phát hiện tới đây (M6).
2. Đếm số request candidate đã nhận kể từ khi bắt đầu.
3. Ghi DB: `rolled_back`, lý do, độ trễ, và **số liệu của lần đánh giá gây vi phạm** vào bước hiện tại.
4. Dừng container candidate, đưa upstream về chỉ còn stable. **Rule chặn tạm giữ nguyên.**
5. Phát `ROLLOUT_ROLLED_BACK`. Hook đưa finding và incident sang `escalated` (không mở PR).

### 5.10 Số liệu M1/M2/M3/M6 (`incidents/incidentMetrics.ts`)

| Số liệu    | Cách tính                                                                                                                                                                                                                                                                                                               |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **M1** | Thời gian từ `openedAt` tới: lần chặn tạm đầu tiên `active`; Trust Report `verified` đầu tiên; incident `resolved` (người merge).                                                                                                                                                                   |
| **M2** | Tỉ lệ tấn công thành công = request attacker, không bị chặn, nhận 2xx. Tính trên 3 cửa sổ: **trước** `[openedAt − 10 phút, containedAt)`, **sau chặn tạm** `[containedAt, lúc gỡ/hết hạn/hiện tại)`, **sau rollback** (từ `endedAt` của rollout rollback gần nhất). |
| **M3** | Request hợp lệ bị chặn trong lúc chặn tạm đang bật.                                                                                                                                                                                                                                                              |
| **M6** | Độ trễ rollback và số request candidate trước rollback, lấy từ rollout bị rollback.                                                                                                                                                                                                                             |

Mẫu số bằng 0 thì hiển thị **"no data"**, không bao giờ hiện 0% giả.

**Bộ sinh traffic** (`fixtures/traffic/generate.ts`): request hợp lệ lấy từ `legit-samples.json`, phân bổ cho `--users` (mặc định 500) danh tính Bearer giả để canary chia được traffic cho cả hai bên; attacker gửi exploit của bench theo chu kỳ `--attack-every`; cứ 5s in thống kê một lần.

### 5.11 Bad Patch Bench (`bench/badPatchBench.ts`)

Đo chính Trust Gate: chạy 6 bản vá **cố tình sai** và 2 bản vá đúng (`bench/bad-patches/minibank-mobile/`) qua Trust Gate thật, rồi tính tỉ lệ bắt được bản sai và tỉ lệ từ chối nhầm bản đúng. Gọi qua `POST /security/bench/bad-patches/run`, xem kết quả bằng `GET …/latest`.

### 5.12 Kịch bản demo "slow-fix" (`bench/canaryScenario.service.ts`)

Chỉ chạy khi `ANTFLOW_DEMO=1`, quyền `org_admin`. Kịch bản mở một incident thật với bản vá viết sẵn `canary-scenarios/minibank-mobile/slow-fix.patch`. Bản vá này **vá đúng lỗ hổng**, nhưng thêm pbkdf2 đồng bộ khoảng 150ms mỗi request. Các bước:

1. Đóng băng oracle trên worktree sạch.
2. Đề xuất chặn tạm (chờ duyệt).
3. Commit bản vá.
4. Chạy **Trust Gate thật**: bản vá pass vì test không đo hiệu năng.
5. Chạy canary thật: p95 tăng vọt nên rollback.

Kịch bản dùng để chứng minh canary bắt được lỗi mà Trust Gate không thấy.

### 5.13 OSV Watchdog (`intel/osvWatchdog.job.ts`, `intel/osvClient.ts`)

1. Với mỗi target: `lockedPackagesOf` đọc mọi lockfile khai báo trong `dependencyManifests` (đọc lỗi thì bỏ target đó, log, tick sau thử lại).
2. Gom `(ecosystem, name, version)` không trùng, gửi `POST api.osv.dev/v1/querybatch` theo lô 1000.
3. Mỗi vuln id trả về: bỏ qua nếu id hoặc alias đã thuộc một incident của target (kể cả đã đóng). Còn lại `GET /v1/vulns/:id` (id kiểm bằng regex) rồi gọi đúng `intel.importAdvisory` như nhập tay. Exposure tất định quyết định có mở incident hay không.
4. Ngân sách mỗi tick: ≤ 5000 package, ≤ 50 advisory, ≤ 10 incident mới **mỗi org** (`orgState(orgId)`); vượt thì `truncated`. Actor là `system:osv-watchdog`.

### 5.14 Anomaly → triage (`monitoring/anomalyHeuristics.ts`, `anomaly.job.ts`, `triage.ts`)

- **Cửa sổ** 2 phút không chồng nhau, tối đa 20 000 event. Ba loại cluster:
  - `error_spike`: ≥ 10 lỗi 5xx trên một route, tỉ lệ ≥ 20 %, và ≥ 3 lần baseline của target.
  - `auth_failures`: ≥ 10 lần 401/403 từ một principal (đã hash) trên một route shape.
  - `invariant_violation`: probe đọc trên replica stable thấy invariant sai (lưu `jsonPath`, op, expected/actual đã che PII). Cluster kèm **các route ghi (non-GET) trong cửa sổ** vì request gây lỗi thường là một request ghi.
- `decideClusterAction`: khớp detection rule đã có → `attach` vào incident sở hữu rule; khoá đã có incident mở → `track`; đã triage trong 1 giờ → `track`; còn lại → `triage`.
- Triage: Triage & Hunt Analyst qua IAM gate (`monitoring:cluster:anom_*`), excerpt bọc trong data boundary, verdict parse bằng Zod (`likely_attack` / `suspicious` / `noise`). `likely_attack` → `verdictToHypothesis`, file lấy từ route trong code graph; không tìm được route thì để cluster cho người xem, không mở incident.

### 5.15 Hunt (`monitoring/hunt.ts`)

- `huntStoredEvents(rule, events, publishedAt)` là hàm thuần, dùng **đúng** `compileRules` / `matchRules` của gateway trên `request_excerpt` đã lưu. Ra: `matchCount`, `scannedCount`, `unscannableCount` (event không có excerpt), `firstSeenAt`, `lastSeenAt`, `seenBeforeDisclosure`.
- `runHunt` chạy khi containment chuyển `active` (hook `onActivated`): IAM gate `monitoring:traffic:read`, quét traffic của target trong 30 ngày (≤ 50 000 event, bỏ event đã bị chính rule này chặn), ghi `huntSummary`, phát `HUNT_COMPLETED`. Có hit trước ngày công bố advisory thì gửi thông báo `hunt_hit_before_disclosure`.
- Excerpt được tạo **ngoài đường nóng**: request handler chỉ chuyển tham chiếu; lúc flush batch SQLite mới cắt (query + 2 KB body đầu + `content-type`) và che PII/secret (`monitoring/requestExcerpt.ts`). Byte tấn công được giữ để signature vẫn khớp.

### 5.16 Containment Officer review (`containment/containmentReview.ts`)

- Lấy 500 request **hợp lệ** gần nhất của target (`demo_actor='legit'`, hoặc không gắn nhãn mà status 2xx), chưa bị chặn, có excerpt. Chạy rule đề xuất qua `huntStoredEvents` → `falsePositiveRate = matched / sampled`.
- LLM (IAM `containment:action:propose`) chỉ viết `rationale`; LLM lỗi thì rationale `null`, con số vẫn có.
- `setReview` chỉ ghi khoá `$.review` trong `lifecycle_json`. **Rule và trạng thái không bao giờ đổi** (I-7); rule vẫn `pending_approval` cho tới khi người duyệt.

### 5.17 Security Gatekeeper (`engine/adversarial/gatekeeperReview.ts`)

- Chạy trong `05-engagement` khi Trust Gate `verified`. IAM `workspace:files:read` trên worktree của finding. Diff đã lọc secret, cắt 24 000 ký tự, bọc data boundary. Tool `emit_review` → `PASS_ADVISORY` / `WARN_NEEDS_ATTENTION` / `BLOCK_RECOMMENDED`.
- `applyGatekeeperVerdict`: level 3 luôn là 3; `BLOCK_RECOMMENDED` đưa 2 → 3; còn lại giữ nguyên. `applyGatekeeperReview` không chạm `verdict`, `gates`, `diffSha256`, `changeClass` (I-5). Model lỗi → review `null`, giữ level của classifier.

### 5.18 Audit theo lịch (`audits/auditScheduler.job.ts`)

- `dueAudit(schedule, now, runs)` là hàm thuần, tick 10 phút. Dùng `target.auditSchedule ?? target.manifest.auditSchedule` (cấu hình qua `GET/POST /security/targets/:id/audit-schedule`). Chỉ chạy trong giờ 02:00 (giờ server), không chạy khi target đang có run.
- `nightly_diff`: cách run theo lịch trước ≥ 20 giờ; `diff_scoped` so với `headCommit` của run `completed` gần nhất, chưa có thì `full_service`.
- `weekly_full`: chỉ Chủ nhật, cách lần trước ≥ 6 ngày.
- Gọi đúng `AuditService.start` (cùng khoá, IAM, ghi chi phí) với `trigger: 'scheduled'`. Run `diff_scoped` checkout `manifest.baseBranch`; `baseRef` chỉ là gốc để diff.

---

## 6. State machines

Mọi chuyển trạng thái đều được kiểm tra ở backend. Chuyển sai thì trả `409 INVALID_TRANSITION`. Bảng đầy đủ nằm trong code:

| Thực thể               | File                                            | Luồng chính                                                                                                                                                                                                                                                                    |
| :----------------------- | :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incident                 | `incidents/incidents.stateMachine.ts` | (mọi nguồn `cve`/`audit`/`runtime` dùng chung bảng) `received → triaging → exploiting → contained_remediating → (rolling_out ↔) → awaiting_approval / pr_opened → resolved`; nhánh kết thúc: `not_affected`, `not_reachable`, `unsupported_runtime`, `not_exploitable`, `escalated`, `failed`, `cancelled` |
| Finding                  | cùng file                             | `confirmed → engaging → verified → (rolling_out → verified \| reverted) → published → merged`; `escalated`, `rejected`                                                                                                                                                |
| Engagement round, Policy | cùng file                             | —                                                                                                                                                                                                                                                                               |
| Rollout                  | `rollouts/rollouts.stateMachine.ts`   | `pending → starting → canary → passed \| rolled_back \| aborted` (cả ba đều là trạng thái cuối)                                                                                                                                                                        |
| Containment action       | `containment/containment.service.ts`  | `pending_approval → active → lifted \| expired`; `active → active` (gia hạn); `pending_approval → lifted` (từ chối) / `expired` (approval quá 24h). Gỡ thường cần xác nhận deploy, gỡ khẩn cấp cần `emergency: true`                                                                                                                                                 |
| Worker                   | `workers/workers.stateMachine.ts`     | `draft → qualifying → active → suspended → retired`                                                                                                                                                                                                                        |
| Audit run                | `audits/audits.schemas.ts`                    | `running → completed \| failed \| unsupported_runtime`; `trigger`: `manual` / `scheduled`                                                       |
| ApprovalRequest          | `db/schema.ts` + publisher/containment        | `pending → approved \| rejected \| expired`, `approved → consumed` (dùng một lần)                                                                                                                                                                                         |

Diagram dạng hình: [`docs/diagrams/p3-shield.md`](../docs/diagrams/p3-shield.md) §4.

Hai điều cần nhớ:

- `rolling_out` **không bao giờ** đi thẳng tới `resolved`. Chỉ PR được người merge mới đưa incident tới `resolved` (P-1).
- Rollout đã `rolled_back` thì không chạy lại được. Muốn thử lại phải tạo rollout mới với `diffSha256` mới.

---

## 7. Bản đồ thư mục và module

```
src/
├── server.ts              Đọc env, tạo container, mở API + gateway, xử lý tắt máy
├── app.ts                 Dựng Fastify API: correlation id, error handler, mount /api/v1
├── container.ts           ★ GỐC DI: nối mọi repo/service/job/pipeline. Đọc file này đầu tiên.
├── api/
│   ├── router.ts          /api/v1
│   └── v1/                auth · workers · integrations (.routes.ts) + security/ (incidents, targets-intel, defense-rollouts, governance, bench-demo, audits, fleet-graph, fleet-coordination, telemetry)
├── core/
│   ├── config/            env.ts (parse env bằng Zod), paths.ts (resolveBackendSrcPath cho cả src/ và dist/)
│   ├── context.ts         RequestContext (orgId, actorId, correlationId)
│   ├── audit/             auditRepository.ts (append-only audit_events)
│   ├── queue/             jobQueue.ts (hàng đợi song song ≤ 2)
│   ├── errors/            AppError có kiểu + error handler
│   ├── http/              authGuard.ts (Bearer token, requireRoles), boundedFetch.ts (egress allowlist cho OSV/Slack)
│   ├── security/          ScryptPasswordHasher, CryptoTokenGenerator, SystemClock, vaultCrypto
│   └── logging/           Log dạng dễ đọc khi dev
├── db/
│   ├── schema.ts          Toàn bộ bảng Drizzle
│   ├── client.ts          Kết nối SQLite + withTransaction
│   ├── legacyUpgrade.ts   Cầu nối một lần: DB cũ (0001…0015) → baseline
│   └── migrations/        0001_baseline.sql (schema gộp), migration mới bắt đầu từ 0002
├── gateway/               Shield Gateway (P3)
│   ├── gatewayServer.ts   Fastify riêng, proxy /t/:orgId/:targetId/*
│   ├── gatewayControl.ts  Bảng route, rule, weight, salt, decide(), recordOutcome()
│   ├── trafficSplit.ts    Chia sticky + probe token HMAC
│   ├── ruleEngine.ts      Khớp rule chặn
│   ├── metricsWindow.ts   Cửa sổ trượt theo variant (p95, 5xx, business)
│   └── piiMasker.ts       Che PII trong path trước khi ghi
├── engine/                Lõi phân tích & thực thi bảo mật (7 cụm)
│   ├── contracts/         Kiểu dữ liệu + Zod cho incident, finding, trust report, rollout… (incident.ts, types.ts)
│   ├── guardrails/        pathContainment, secretRedactor, iamGate, dataBoundary
│   ├── code-graph/        "Security Graphify" (toàn repo / sourceRoots), Multi-Repo FleetKnowledgeGraph (fleetGraph.ts, fleetGraph.service.ts, envResolver.ts) & L2 Lens Projection / Redacted Code Peek (graphProjection.ts — PR #9)
│   ├── runtime/           DockerSandboxExecutor, tools.ts (tool cho LLM có kiểm IAM), skills/ (SKILL.md)
│   ├── adversarial/       exploitSubject (advisory | hypothesis), exploitPhase, engagementLoop, arbiter + scenarioRunner.mjs, trustGate, gatekeeperReview, remediation/, variants/
│   ├── audit-dag/         dagCompiler, dagExecutor (Recon cho Flow B)
│   └── bench/             Bad Patch Bench + kịch bản canary demo (bad-patches/, canary-scenarios/)
├── auth/                  Đăng ký/đăng nhập, phiên, OAuth, organization.repository; đăng ký → tạo đội 8 worker
├── workers/               Quản trị worker, coreWorkers, workerProfiles, worker/capabilityGrant ★/assignment/canvas repo
├── targets/               targets.repository, targetRegistry (antflow.target.json, git worktree), findingWorktreeResolver
├── intel/                 advisories.repository, intel.service, osv, lockfile (npm/PyPI/Composer/Maven), exposure, threatIntel, symbolVerifier, osvClient + osvWatchdog.job (Flow A)
├── fleet/                 fleetCoordination.service (Fleet Command + phòng ban 8 worker mỗi repo, điều phối & đàm phán liên dịch vụ — PR #8)
├── audits/                Flow B: audits.service (Recon → giả thuyết → incident), audits.repository, auditScheduler.job (10 phút)
├── incidents/             Incident/finding service + repo, stateMachine, metrics, detailView + pipeline/ (incidentPipeline, 01..06-*.step.ts)
├── policies/              Autonomy Policy (ký, thu hồi; /policies/autonomy, alias /policies/remediation)
├── containment/           Rule chặn tạm: signature, service (hook onProposed/onActivated), repository, containmentReview (Containment Officer), containment.job (5s)
├── rollouts/              Canary: guard, evaluator, controller, probes, rolloutTicker.job (1s) + deployment/ (local_docker)
├── monitoring/            trafficMonitor, requestExcerpt (che PII lúc flush), Flow C: anomalyHeuristics + anomaly.job (2 phút) + triage + anomalyClusters.repository, hunt, telemetry.{service,schemas} (PR #12)
├── notifications/         Outbox + dispatcher + outboxDispatcher.job (1s) + channels/ (in-app, Slack)
└── integrations/
    ├── github/            GitHub App, publisher Draft PR, prStatusPoller.job (60s)
    └── llm/               Provider vault theo org, Bedrock catalog, modelRegistry, costRecorder, describeProviderError
```

### Tool cho LLM (`engine/runtime/tools.ts`)

Mỗi tool đều đi qua IAM gate (`guardrails/iamGate.ts`), dùng `listEffectiveByWorker()` và ưu tiên deny. Output được lọc secret.

| Tool                                                                           | Làm gì                                                                                   |
| :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `query_code_graph`, `list_repo_tree`, `search_code`, `read_file_slice` | Đọc code trong phạm vi worktree và tra cứu đồ thị đơn repo / đa repo (`fleet_*` có kiểm `orgId` + IAM; search dùng `rg --json` qua argv) |
| `run_in_sandbox`                                                             | Chạy lệnh trong Docker `--network=none`                                                |
| `apply_worktree_patch`                                                       | Sửa file trong worktree của finding (cấm sửa test có sẵn)                            |
| `submit_variants`                                                            | Red nộp exploit/biến thể cho Arbiter                                                    |
| `get_context_pack`                                                           | Gói ngữ cảnh rút gọn cho Red/Blue                                                     |
| `submit_approval_gate`                                                       | Gửi yêu cầu duyệt (không tự duyệt được)                                          |
| `propose_containment`, `query_traffic`                                     | Định nghĩa sẵn cho worker chặn tạm / phân tích traffic, nhưng **chưa được pipeline dùng**: Containment Officer và Triage chạy qua port riêng với một tool `emit_*` duy nhất (§5.14, §5.16) |

---

## 8. Đội 8 digital worker

Mỗi org mới được tạo sẵn 8 worker (`workforce/coreWorkers.ts` → `provisionResponseTeam`, hook `onOrganizationCreated`). Người dùng **không tạo hay xoá** worker, chỉ quản trị: đổi model, đổi người chịu trách nhiệm, tạm dừng, thêm grant `deny`/`require_approval`.

| Worker                                              | Model                      | Vai trò thực tế trong code hiện tại                                                                                                                                                          |
| :-------------------------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Threat Intel Analyst**                      | fast                       | ✅ Chạy ở bước `intake`: chuẩn hoá advisory thành `AdvisoryDigest`                                                                                                                     |
| **Red Team Operator** (`red-team-verifier`) | strong                     | ✅ Chạy ở `exploit` và trong vòng engagement                                                                                                                                                |
| **Blue Team Engineer** (`patch-engineer`)   | strong                     | ✅ Viết bản vá trong vòng engagement                                                                                                                                                          |
| **Arbiter**                                   | fast (chỉ để tóm tắt) | ✅ Trọng tài tất định, phán quyết không phụ thuộc LLM                                                                                                                                   |
| **Security Gatekeeper**                       | fast                       | ✅ Review diff sau Trust Gate trong `engagement` (§5.17), chỉ hạ autonomy 2 → 3. Trust Gate vẫn là code tất định. |
| **Containment Officer**                       | fast                       | ✅ Review rule đề xuất: tỉ lệ chặn nhầm (tất định) + lý giải (LLM) (§5.16). Rule vẫn sinh **tất định** (`deriveSignatureRule`). |
| **Recon & Threat Modeler**                    | fast                       | ✅ Flow B: threat model + giả thuyết cho `POST /security/audits` và audit theo lịch |
| **Triage & Hunt Analyst**                     | fast                       | ✅ Flow C: gắn nhãn anomaly cluster (LLM); Hunt (tất định) khi rule được bật |

Quyền (capability grant) được lưu theo worker và có version theo JD. **Luôn** dùng `capabilityGrantRepository.listEffectiveByWorker()` khi kiểm quyền lúc chạy. `listActiveByWorker()` lọc mất dòng `deny` nên chỉ dùng để hiển thị. Thứ tự ưu tiên: `hard_deny > deny > require_approval > approval_ceiling > allow > mặc định deny`. `deploy:rollout:start/rollback` nằm trong `HARD_DENY_ACTIONS`: không worker nào được cấp.

---

## 9. Background jobs

Tất cả được khởi động trong `container.ts` và dừng khi tắt máy.

| Job                              | Chu kỳ        | Làm gì                                                                                                       |
| :------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------- |
| Incident pipeline (`jobQueue`) | theo sự kiện | Chạy step cho incident được enqueue (nhập advisory, rerun, canary pass)                                   |
| `outboxDispatcher`             | 1s             | Gửi thông báo trong `notification_outbox` (tối đa 3 lần thử, có audit). Kênh in-app, và Slack khi có `ANTFLOW_SLACK_WEBHOOK_URL`. |
| `prStatusPoller`               | 60s            | PR đã merge → `merged` / `resolved` (không gỡ chặn tạm)                                             |
| `containmentJob`               | 5s             | Nhắc trước 2 giờ, cho rule/approval quá hạn chuyển `expired`                                                                |
| `rolloutTicker`                | 1s             | Gọi `tickAll()`: đánh giá mọi rollout đang chạy                                                       |
| `osvWatchdog` (P4)             | 15 phút        | Chỉ khi `ANTFLOW_WATCHDOG=1`. §5.13                                                                   |
| `anomalyJob` (P4)              | 2 phút         | Chỉ khi `ANTFLOW_ANOMALY=1`. §5.14                                                                    |
| `auditScheduler` (P4)          | 10 phút        | Luôn chạy, nhưng chỉ audit target có `auditSchedule` khác `off`. §5.18                              |

---

## 10. HTTP API

Mọi route nằm dưới `/api/v1` và cần `Authorization: Bearer <token>`, trừ một số route auth. Body và query được parse bằng Zod. Response chứa dữ liệu nhạy cảm được lọc qua redactor.

| Nhóm                                    | Route chính                                                                                                                                                                                                                                                                                                   |
| :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth`                                | `POST /sign-up`, `POST /sign-in`, `POST /sign-out`, `GET /me`, `GET /sessions`, `DELETE /sessions/:id`, `GET /providers`, `GET /oauth/:provider/start` + `/callback`, `POST /oauth/exchange`, `GET /status`                                                                              |
| `/workers`                             | `GET /`, `GET /:id`, `PATCH /:id`, `POST /:id/lifecycle`, `POST /:id/jd-versions`, `POST /:id/grants`, `POST /:id/grants/:grantId/revoke`, `GET /capability-catalog`, `GET /principals`                                                                                                      |
| `/integrations`                        | GitHub: `GET /github/status`, `POST /github/install/start`, `GET /github/callback`, `GET /github/repos`, `DELETE /github`. LLM: `GET/POST /llm/providers`, `PATCH/DELETE /llm/providers/:id`, `GET /llm/providers/:id/models`, `POST /llm/providers/:id/test`, `GET /llm/available-models` |
| `/security` — target, advisory, đồ thị (PR #6, #9) | `GET/POST /targets`, `GET /targets/:id`, `POST /targets/:id/resync`, `GET/POST /advisories`, `GET /fleet-graph`, `POST /fleet-graph/query`, `POST /fleet-graph/dispatch-plan`, `GET /targets/:id/code-graph` (L2 4 Security Lenses `<= 150` nút), `GET /targets/:id/code-snippet` (`<= 25` dòng chỉ đọc đã redact) |
| `/security` — điều phối đa phòng ban (PR #8) | `GET /fleet/departments` (`Fleet Command` + phòng ban 8 worker mỗi repo), `GET /fleet/incidents`, `POST /fleet/incidents/dispatch`, `POST /fleet/incidents/:id/negotiate` (`proposal` / `ack` / `counter` / `agreed`, kiểm tra thành viên & redact) |
| `/security` — code audit (P4 / PR #11)  | `POST /audits` (`org_admin`; `{targetId, auditScope, baseRef?}` → `{auditRunId, status}`, 409 nếu target đang chạy), `GET /audits?targetId=`, `GET /audits/:id`, `GET/POST /targets/:id/audit-schedule` (`org_admin`, `off\|nightly_diff\|weekly_full`) |
| `/security` — incident                | `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/events` (SSE), `/cost`, `/metrics`, `POST /incidents/:id/close`, `/publish`, `/rerun`                                                                                                                           |
| `/security` — duyệt, thông báo     | `GET /approvals`, `POST /approvals/:id/decision`, `GET /notifications`, `POST /notifications/:id/read`                                                                                                                                                                                                 |
| `/security` — policy                  | `GET/POST /policies/autonomy`, `POST /policies/autonomy/:id/revoke` (alias `/policies/remediation`)                                                                                                                                                                                                      |
| `/security` — chặn tạm              | `GET /incidents/:id/containment`, `GET /containment/pending`, `POST /containment/:id/decision`, `POST /containment/:id/renew`, `POST /containment/:id/deployment`, `POST /containment/:id/lift` (`emergency` tùy chọn)                                                                                                                                                                           |
| `/security` — canary, deployment      | `GET /incidents/:id/rollouts`, `GET /rollouts/:id`, `POST /rollouts/:id/abort`, `POST /rollouts/:id/rollback`, `GET /targets/:id/deployment`, `POST /targets/:id/deployment/start`                                                                                                                 |
| `/security` — giám sát, telemetry, bench, demo | `GET /telemetry/dashboard?window=&targetId=` (**PR #12**, M1–M8, chuỗi traffic, phễu 3 nguồn, chi phí 8 agent, `liveFeed`), `GET /monitoring/traffic`, `GET /monitoring/detections`, `GET /monitoring/anomalies`, `GET /runtime-status`, `POST /watchdog/poll` (`org_admin`), `POST /bench/bad-patches/run`, `GET /bench/bad-patches/latest`, `POST /demo/canary-scenarios/:name/run` (chỉ khi `ANTFLOW_DEMO=1`) |
| Gateway (cổng 4330)                     | `ANY /t/:orgId/:targetId/*`                                                                                                                                                                                                                                                                                  |

Các route thay đổi trạng thái quan trọng (ký/thu hồi policy, gỡ chặn tạm, chạy demo) yêu cầu role `org_admin`. Các role hiện có: `org_admin`, `approver`, `member`.

---

## 11. Cơ sở dữ liệu

SQLite + Drizzle (`db/schema.ts`), migration viết tay trong `db/migrations/`: một bản gộp `0001_baseline.sql` (không sửa sau khi deploy; thay đổi mới thêm `0002_*.sql`). DB tạo từ 15 migration cũ được `db/legacyUpgrade.ts` tự nâng lên baseline khi khởi động (yêu cầu tối thiểu đã chạy tới 0012). Repository nào cũng lọc theo `orgId`.

| Nhóm              | Bảng                                                                                                                                                                                                                                                                |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tổ chức, auth    | `organizations`, `human_principals`, `auth_sessions`, `principal_identities`, `oauth_states`, `oauth_tickets`                                                                                                                                            |
| Worker và IAM     | `digital_workers`, `job_description_versions`, `worker_capability_grants`, `assignments`, `work_sessions`, `runtime_events`, `approval_requests`, `work_artifacts`, `audit_events`, `canvas_graphs`                             |
| Tích hợp         | `github_installations`, `github_install_states`, `llm_provider_configs`                                                                                                                                                                                        |
| Bảo mật (P1–P2) | `security_targets`, `security_advisories`, `security_incidents`, `security_findings`, `engagement_rounds`, `remediation_policies` (= Autonomy Policy), `notification_outbox`, `trust_reports`, `cost_records`, `bench_runs` |
| Shield (P3)        | `rollouts`, `rollout_steps`, `containment_actions`, `detection_rules`, `traffic_events`                                                                                                                                                                    |
| Nguồn tín hiệu (P4) | `audit_runs` (kèm chi phí Recon), `anomaly_clusters`; cột: `traffic_events.request_excerpt`, `security_targets.audit_schedule`, `trust_reports.advisory_review_json`. Review của Containment Officer nằm trong `containment_actions.lifecycle_json` (khoá `$.review`, không cần migration). |


---

## 12. Tính năng theo phase và những gì chưa xong

| Phase      | Nội dung                                                                                                                                                                   | Trạng thái                                              |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- |
| Nền tảng | Auth + OAuth, worker/JD/IAM, audit, SQLite                                                                                                                                  | ✅                                                        |
| P1         | Nhập advisory OSV, exposure, reachability, exploit trong sandbox, oracle đóng băng, worktree riêng mỗi finding, Draft PR có approval, PR poller, notification outbox | ✅ đã merge                                             |
| P1.5       | Đội 8 worker cố định, tự tạo cho org mới, bỏ CRUD worker                                                                                                           | ✅ đã merge (#2)                                        |
| P2         | Red↔Blue, Trust Gate G1–G7, change class + autonomy level, Bad Patch Bench, nâng dependency tất định, context pack, ghi chi phí LLM                                  | ✅ đã merge (#3)                                        |
| P3         | Shield Gateway, chặn tạm có người duyệt, deployment Docker, canary staging + rollback, Autonomy Policy, M1/M2/M3/M6, giám sát traffic, demo slow-fix; vòng đời chặn tạm (gia hạn, xác nhận deploy, gỡ thường/khẩn cấp, nhắc hết hạn) | ✅ đã merge (#5) |
| Fleet Graph | Đồ thị tri thức đa repo L1 (TS + Python, `HTTP`/`Kafka`/`MQ`/`gRPC`), cô lập `orgId`, containment `.env.sandbox` + `SecretRedactor`, `sourceRoots` cho `code-graph` & `ChangeClassifier`, `FleetGraphPage` + mode `fleet_*` trên `query_code_graph` | ✅ đã merge (#6, `227fe37`) |
| Multi-Department | `FleetCoordinationService` (`fleet/`), phòng ban 8 worker theo từng repo + `Fleet Command`, điều phối sự cố liên dịch vụ & kênh thương lượng ngang hàng có kiểm tra thành viên & redact | ✅ đã merge (#8, `b3c9d07`) |
| 2-Tier Graph UI | Chiếu đồ thị L2 qua 4 Security Lenses (`<= 150` nút, `<= 300` cạnh), bố cục Barycenter 5 cột, `GraphInspectorRail` xem `<= 25` dòng code chỉ đọc đã redact có `useMemo`, tích hợp đàm phán đa phòng ban ở L1 | ✅ đã merge (#9, `eb6e097`) |
| 3D SOC Campus | Khuôn viên SOC 3D đơn cảnh (`CampusViewport3D`), chibi hoạt động đồng thời ở mọi phòng (`roomTopologyKey` + `elevateWorkerForDepartment`), mạch dẫn quang học GLSL comet shader + MSAA HalfFloat & CSS-1x Bloom | ✅ đã merge (#10, `e5e10d7`) |
| P4         | Ba nguồn tín hiệu (OSV Watchdog + trần mỗi org, code audit theo yêu cầu/lịch, Flow C anomaly + triage), `ExploitSubject` chung, race/response probe, held-out G3 động, excerpt đã che ngoài đường nóng, Hunt 30 ngày, Containment Officer review, Security Gatekeeper review, Slack qua `boundedFetch`, lockfile PyPI/Composer/Maven, `/runtime-status`, UI P4 + 1-way `SOC War Room Group Chat` | ✅ đã merge (#11, `bc4c60b`) |
| Telemetry Dashboard | Endpoint `GET /security/telemetry/dashboard` tổng hợp `M1–M8`, chuỗi traffic theo khung thời gian + mốc phòng thủ, phễu lọc nhiễu 3 nguồn, chi phí 8 agent (khử trùng lặp Recon + tỷ lệ vá `0-token`), `recentOperations` và `liveFeed` qua `SecretRedactor` | ✅ đã merge (#12, `dd094fa`) |

**Những phần chưa xong hoặc chưa được nối vào hệ thống** (cần biết để không hiểu nhầm):

1. **Happy path P3 chưa chạy e2e:** canary `passed` → Draft PR có mục canary → người merge → `resolved` → người xác nhận deploy → gỡ chặn tạm. Code đã có. Vòng đời chặn tạm (gia hạn, xác nhận deploy, gỡ) đã được test và chạy thử trên trình duyệt với dữ liệu demo (`docs/pr-evidence/shield-lifecycle/`), nhưng chưa chạy với GitHub và deploy thật.
2. ~~Nút "New Code Audit" gọi route không tồn tại~~ (đã xong ở P4: `POST /security/audits`). Ghi chú cũ: nên sẽ nhận 404. Luồng audit DAG cũ (`workforce/dagCompiler.ts`, `dagExecutor.ts`: Recon → Red → Patch → Gatekeeper) vẫn còn trong code và có test, nhưng **không được gọi từ route hay pipeline nào**.
3. Cả 8 worker đã có việc thật (§8). Tool `propose_containment`, `query_traffic` vẫn có định nghĩa nhưng không được dùng; Containment Officer chỉ **review**, không tự chọn hành động `disable_route` / `rate_limit`.
4. Notification: in-app + Slack (một webhook cho cả server, không cấu hình theo org). Chưa có email.
7. **P4 đã kiểm chứng live trên stack tách biệt (2026-11-25):** Flow A với `api.osv.dev` + dedupe, Flow B audit theo yêu cầu, Flow C anomaly + LLM triage + Hunt, Containment Officer, Security Gatekeeper, và UI đầy đủ qua Playwright (kể cả `SOC War Room Group Chat`, cấu hình `auditSchedule`, `Poll OSV Now`, và `runtime-status`). Chưa kiểm thử end-to-end với một `hooks.slack.com` webhook thật (chỉ kiểm bất biến URL/redact) hay qua mốc 02:00 giờ thật của `auditScheduler` (đã phủ bởi unit test `dueAudit` + route test).
8. **Composer / Maven:** chỉ có exposure (khớp version). Không có code graph cho PHP/Java, nên incident dừng ở `unsupported_runtime`. `pom.xml` chỉ đọc version literal (không giải `${property}`, không đọc BOM/parent). PyPI chỉ đọc `poetry.lock` và dòng `==` trong `requirements*.txt`; version PEP 440 có pre/post release thì báo lỗi.
9. Flow C phụ thuộc traffic đi qua gateway; giờ chạy audit theo lịch là giờ server, không theo timezone của org.
5. Adapter `local_docker` không chặn được egress của container khi publish port. Đây là giới hạn đã ghi trong threat model; fixture không gọi mạng ra ngoài.
6. Gateway chạy chung process với API (cố ý, để rollback chỉ là một lệnh ghi bộ nhớ). Nếu backend restart, trạng thái route/weight bị mất; chỉ rule chặn được `restore()` từ DB.

---

## 13. Bất biến bảo mật

Các bất biến này được code kiểm tra, không dựa vào prompt hay UI:

- **Phân quyền ở backend:** `orgId`, actor, `accountableHumanId` được kiểm trong service/repository.
- **Secret không bao giờ lọt ra ngoài:** API key, PAT, cookie không xuất hiện trong state trình duyệt, response, log, runtime event, audit payload, hay output tool trả cho LLM. Env của tiến trình con được lọc qua `buildSafeChildEnv()`, output được lọc qua `SecretRedactor`. Container deployment không nhận env secret.
- **Sandbox:** `--network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:noexec --memory=512m --cpus=1 --pids-limit=128 --user=65534`, timeout ≤ 20s, tối đa 2 sandbox song song.
- **Đường dẫn và git:** `pathContainment.ts` dùng `realpath`, chặn `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, thư mục bench. Git chạy với `core.hooksPath=/dev/null`, `core.fsmonitor=false`, `submodule.recurse=false`. URL được chặn SSRF (dải IP private, `file:`).
- **Không tin LLM:** phán quyết exploit, Trust Gate, change class và autonomy level đều là code tất định. LLM chỉ đề xuất.
- **Người giữ hai quyền ảnh hưởng người dùng thật:** bật chặn traffic (approval `gateway_containment`) và đưa code lên production (merge PR). Hệ thống không có hành động merge, deploy hay promote.
- **Rollback và merge PR không bao giờ gỡ chặn tạm.** Policy đã ký không bao giờ tự bật rule. Gỡ rule luôn cần một `org_admin` thật, kèm xác nhận deploy hoặc lý do khẩn cấp.
- **`resolved` nghĩa là PR đã merge, không có nghĩa là bản vá đã chạy trên production.** Trạng thái chặn tạm và deploy được theo dõi riêng trên rule.
- **Publish đúng thứ đã chấm:** `diffSha256` được kiểm lại trước canary, trước publish (G7, TOCTOU), và approval chỉ dùng được một lần.

---

## 14. Test

- Test nằm cạnh code (`*.test.ts`) và chạy bằng `npm test`.
- Quy ước của dự án: chỉ viết test cho **bất biến** và logic quan trọng. P3 có các test P-1…P-6:
  - **P-1** state machine incident/rollout;
  - **P-2** `evaluateStep`;
  - **P-3** quy tắc bật/gỡ/hết hạn chặn tạm;
  - **P-4** `assertRolloutAllowed`;
  - **P-5** chia traffic sticky và probe token;
  - **P-6** rule signature chặn exploit nhưng không chặn chuỗi hợp lệ giống nó.
- P4 có các test I-1…I-9 (plan gốc đã hoàn thành và lưu trữ trong lịch sử git tại `5ea4b54`; tổng hợp kỹ thuật tại [`docs/SYSTEM_GUIDE.md`](../docs/SYSTEM_GUIDE.md)):
  - **I-1** `ExploitSubject` cho giả thuyết, held-out động (`exploitSubject.test.ts`);
  - **I-2** request song song + response probe (`arbiter.test.ts`);
  - **I-3** watchdog không mở trùng, lockfile PyPI/Composer/Maven, `unsupported_runtime` hợp lệ (`intel/watchdog.test.ts`);
  - **I-4** egress OSV (`osvClient.test.ts`);
  - **I-5** Gatekeeper chỉ hạ autonomy (`gatekeeperReview.test.ts`);
  - **I-6** Hunt dùng cùng matcher với gateway, excerpt không chứa secret/PII (`hunt.test.ts`);
  - **I-7** review không đổi rule/trạng thái (`containmentReview.test.ts`);
  - **I-8** một cluster → tối đa một incident runtime (`anomalyHeuristics.test.ts`);
  - **I-9** Slack chỉ gửi tới `hooks.slack.com`, không lộ URL (`slackChannel.test.ts`).
- Test cần Docker hoặc LLM thật được bỏ qua hay giả lập qua port inject.

---

## 15. Lộ trình đọc code

Đọc theo thứ tự này để không bị ngợp:

1. `src/server.ts` → `src/container.ts`: xem cái gì được tạo và nối với cái gì.
2. `engine/contracts/incident.ts`: các kiểu dữ liệu chính (incident, finding, trust report, rollout, policy).
3. `incidents/incidents.stateMachine.ts`: các trạng thái hợp lệ.
4. `incidents/pipeline/incidentPipeline.ts`, rồi danh sách step `01..06-*.step.ts` cùng thư mục.
5. Theo từng step: `01-intake.step.ts` → `02-reachability.step.ts` → `03-exploit.step.ts` → `04-contain.step.ts` → `05-engagement.step.ts` (đọc `engine/adversarial/engagementLoop.ts` trước) → `06-rollout.step.ts` → `integrations/github/githubPublisher.ts`.
6. Thuật toán thuần (dễ đọc, có test đi kèm): `engine/adversarial/trustGate.ts` (`verdictFromGates`), `engine/adversarial/remediation/changeClassifier.ts` (`decideAutonomyLevel`), `rollouts/rolloutEvaluator.ts`, `rollouts/rolloutGuard.ts`, `gateway/trafficSplit.ts`, `containment/signature.ts`.
7. Gateway: `gateway/gatewayServer.ts` → `gateway/gatewayControl.ts` (`decide`, `recordOutcome`).
8. Bảo mật: `engine/guardrails/*`, `engine/runtime/dockerSandbox.ts`, `workers/capabilityGrant.repository.ts`, `core/http/boundedFetch.ts`.
9. P4, theo nguồn: `engine/adversarial/exploitSubject.ts` (kiểu chung) → Flow A `intel/osvWatchdog.job.ts` → Flow B `audits/audits.service.ts` → Flow C `monitoring/anomalyHeuristics.ts` (`decideClusterAction`) → `monitoring/anomaly.job.ts` → `monitoring/hunt.ts` → `containment/containmentReview.ts` → `engine/adversarial/gatekeeperReview.ts`.

Mẹo: mỗi file quan trọng đều có comment `/** … */` ở đầu hàm chính, giải thích lý do thiết kế. Đọc comment đó trước khi đọc thân hàm.
