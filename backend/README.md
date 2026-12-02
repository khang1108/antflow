# AntFlow Backend — MoMo ShieldOps

Tài liệu này giúp bạn **đọc hiểu backend theo đúng thứ tự**. Tài liệu đi lần lượt qua các câu hỏi: hệ thống làm gì, một sự cố đi qua hệ thống ra sao, từng thuật toán quyết định thế nào, code nằm ở đâu, và những phần nào **chưa** hoạt động. Nội dung được đối chiếu với code trên nhánh `develop` tại commit `c3200a7` (2026-11-29). Ở commit này `backend/src` đã được tổ chức lại theo luồng xử lý (`workflow/`, `workforce/`, `shield/`, `platform/`, `engine/`).

> **Cách đọc gợi ý:** đọc §1–§4 trước để nắm luồng chính (khoảng 15 phút). §5 trình bày thuật toán chi tiết. §7–§11 dùng để tra cứu. §12 liệt kê những phần chưa chạy với dịch vụ thật. Nếu chỉ muốn biết 8 worker chạy ở bước nào, đọc [`src/workflow/README.md`](src/workflow/README.md).

Tài liệu liên quan:

- [`src/workflow/README.md`](src/workflow/README.md): bản đồ pipeline, cho biết bước nào gọi agent nào.
- [`src/workforce/README.md`](src/workforce/README.md): agent markdown theo team, harness dùng chung và quyền của agent.
- [`src/README.md`](src/README.md): ghi chú kỹ thuật theo module (Hybrid-FSM harness, Recon, code graph…).
- [`AGENTS.md`](../AGENTS.md): quy tắc kỹ thuật, bảo mật và checkpoint tiến độ (§8).
- [`docs/architecture.md`](../docs/architecture.md): các quyết định kiến trúc (ADR). ADR 004 quy định canary chỉ chạy trên staging và chặn tạm phải có người duyệt. ADR 005 mô tả 3 nguồn tín hiệu.
- [`docs/diagrams/README.md`](../docs/diagrams/README.md): danh mục sơ đồ SVG. Chi tiết P3 nằm ở [`p3-shield.md`](../docs/diagrams/p3-shield.md).

---

## Mục lục

1. [Hệ thống làm gì](#1-hệ-thống-làm-gì)
2. [Chạy backend](#2-chạy-backend)
3. [Kiến trúc tổng thể](#3-kiến-trúc-tổng-thể)
4. [Một sự cố đi qua hệ thống, từng bước](#4-một-sự-cố-đi-qua-hệ-thống-từng-bước)
5. [Thuật toán chi tiết](#5-thuật-toán-chi-tiết)
6. [State machines](#6-state-machines)
7. [Bản đồ thư mục và module](#7-bản-đồ-thư-mục-và-module)
8. [Đội agent theo team](#8-đội-agent-theo-team)
9. [Background jobs](#9-background-jobs)
10. [HTTP API](#10-http-api)
11. [Cơ sở dữ liệu](#11-cơ-sở-dữ-liệu)
12. [Tính năng theo phase và những gì chưa xong](#12-tính-năng-theo-phase-và-những-gì-chưa-xong)
13. [Bất biến bảo mật](#13-bất-biến-bảo-mật)
14. [Test](#14-test)
15. [Lộ trình đọc code](#15-lộ-trình-đọc-code)

---

## 1. Hệ thống làm gì

AntFlow là một **đội phản ứng sự cố bảo mật chạy nền liên tục**. Đội gồm các **agent markdown chia theo 4 team** (`red`, `blue`, `arbiter`, `intel`); không còn "digital worker" (xem §8). Sự cố đến từ **ba nguồn tín hiệu**, và cả ba nguồn đều đổ vào **cùng một pipeline**:

| Nguồn | `incident.source` | Ai phát hiện | Bật bằng |
| :-- | :-- | :-- | :-- |
| **A. Advisory (CVE)** | `cve` | Nhập tay qua `POST /security/advisories`, hoặc **OSV Watchdog** định kỳ hỏi `api.osv.dev` cho các package trong lockfile | `ANTFLOW_WATCHDOG=1` |
| **B. Code audit** | `audit` | Red-team campaign trên cả system (red-lead + hunter theo playbook). Mỗi candidate được arbiter-judge xác nhận sinh ra 1 incident. Chạy theo yêu cầu (`POST /security/audits`) hoặc theo lịch (`auditSchedule`) | luôn có; lịch mặc định `off` |
| **C. Runtime anomaly** | `runtime` | Heuristic tất định chạy trên traffic qua gateway → **Triage & Hunt Analyst** (LLM) quyết định có đáng thử không → campaign focused trên route quan sát được; chỉ candidate được judge xác nhận mới sinh incident | `ANTFLOW_ANOMALY=1` |

Nguồn A mang theo advisory (package + version). Nguồn B và C mang theo **giả thuyết** (`AuditHypothesis`: lớp lỗi, file, entrypoint). Từ bước exploit trở đi, hai loại dùng chung kiểu `ExploitSubject`, nên pipeline không cần phân biệt nguồn. Với một sự cố, hệ thống làm các bước sau:

1. **Xác định** target có bị ảnh hưởng không: phiên bản package có khớp không, code có gọi tới hàm lỗi không.
2. **Xác nhận** lỗ hổng khai thác được: các agent red (LLM) tấn công cả hệ thống (mọi service thành viên trên một mạng Docker `--internal`). Chỉ **arbiter-judge** (LLM của Arbiter) được xác nhận: nó tái hiện claim trên một instance mới và phải trích dẫn các request mà chính harness đã ghi lại (một PoC replay và một control).
3. **Đề xuất chặn tạm** request tấn công trên Shield Gateway:
   - Containment Officer (LLM) chạy lại rule trên traffic hợp lệ đã lưu để ước lượng **tỉ lệ chặn nhầm** cho người duyệt.
   - Rule chỉ bật **khi có người duyệt**. Rule hiệu lực tối đa 7 ngày và có thể gia hạn. Rule chỉ được gỡ khi người xác nhận bản vá đã deploy, hoặc khi có lệnh gỡ khẩn cấp kèm lý do.
   - Khi rule được bật, **Hunt** quét lại traffic cũ để xem target đã bị tấn công từ trước chưa.
4. **Vá**: Blue Team (LLM) viết bản vá, sau đó Red tấn công lại bằng biến thể. Vòng lặp chạy tối đa 3 lượt mỗi lần.
5. **Chấm điểm** bản vá bằng 3 check của design §9: test của repo được vá (tất định), một phiên judge `patch` trên hệ thống mới có member đã vá (phải ra `fixed` kèm trích dẫn), và kiểm tra toàn vẹn diff (tất định). Sau đó Security Gatekeeper (LLM) đọc diff. Gatekeeper **chỉ có thể hạ** mức tự chủ (2 → 3) và không đổi kết quả chấm.
6. **(Nếu đủ điều kiện)** chạy **canary trên staging** với traffic giả lập. Nếu bản vá làm giảm hiệu năng quá ngưỡng, hệ thống tự rollback.
7. **Mở Draft PR** trên GitHub. **Chỉ con người merge và deploy**, vì code không có hành động merge hay deploy production. Khi PR được merge, incident chuyển `resolved`, nhưng chặn tạm vẫn giữ cho tới khi người xác nhận đã deploy.

### Thuật ngữ cần biết

| Từ | Nghĩa |
| :-- | :-- |
| **Org** | Tổ chức (tenant). Mọi dữ liệu đều lọc theo `orgId`. |
| **Target** | Ứng dụng được bảo vệ, khai báo bằng `antflow.target.json` (cách chạy, `healthUrl`, `testCommand`, block `deployment`…). Target chỉ tồn tại khi onboard link repo trên UI; bản clone nằm dưới `ANTFLOW_TARGETS_ROOT`, ngoài source tree. |
| **Advisory** | Thông báo lỗ hổng theo định dạng OSV (package + dải phiên bản). |
| **Incident** | Một sự cố trên một target: một cặp advisory × target (`cve`), hoặc một giả thuyết từ audit (`audit`) hay từ traffic bất thường (`runtime`). |
| **Hypothesis** | `AuditHypothesis`: lớp lỗi (CWE → `vulnClass`), file bị ảnh hưởng (phải nằm trong target), entrypoint. Đây là đầu vào của bước exploit cho nguồn B/C. |
| **Anomaly cluster** | Nhóm request bất thường trong một cửa sổ 2 phút, khoá theo `targetId:kind:routeShape`. Mỗi khoá có tối đa một incident runtime đang mở. |
| **Hunt** | Chạy lại detection rule trên `traffic_events` đã lưu (≤ 30 ngày) để biết lần tấn công đầu và cuối, và target có bị tấn công trước ngày công bố CVE không. |
| **Finding** | Một lỗ hổng đã khai thác được trong incident. **1 finding = 1 worktree git riêng = 1 Draft PR.** |
| **System** | Nhóm repo chạy cùng nhau (microservice), suy ra từ cấu hình và có thể override bởi `org_admin`. Mỗi campaign tấn công cả một system; mỗi finding ghi `entryServiceId`, `entryExposure`, `fixTargetId`. |
| **Campaign** | Một lượt tấn công của red team: `red-lead` điều phối, hunter chạy playbook trên ma trận cell (route × principal × …), mọi agent chia nhau một blackboard và **một** ngân sách step. |
| **Arbiter / arbiter-judge** | Arbiter là một team; `arbiter-judge` là agent LLM của team đó. Mỗi candidate có một phiên judge trên instance mới, chỉ thấy claim (không thấy ghi chú của Red). Verdict `confirmed` / `fixed` chỉ được nhận khi trích dẫn được request mà phiên đó đã ghi (một `poc_replay` và một `control`); code (`verdictBoundary.ts`) hạ verdict thiếu trích dẫn về `needs_more_evidence`. |
| **Oracle đóng băng** | Claim đã được judge xác nhận được đóng băng (`freezeConfirmedClaim`) chỉ để canary staging phát lại. |
| **Trust Report** | Kết quả 3 check (`tests`, `judge_fixed`, `integrity`) cho đúng một `diffSha256`, kèm `changeClass` và `autonomyLevel`. Report cũ có id G1–G7 vẫn đọc được. |
| **diffSha256** | Hash của diff đã commit. Dùng để bảo đảm bản được chấm điểm và bản được publish là một. |
| **Autonomy level** | Mức tự chủ: **1** = đề xuất chặn tạm; **2** = được chạy canary staging trước khi mở PR; **3** = chỉ đề xuất (Draft PR hoặc chờ duyệt). |
| **Autonomy Policy** | Chính sách do `org_admin` ký cho từng target: có bật level 2 không, đường dẫn cấm (`protectedPaths`), cấu hình canary. |
| **Shield Gateway** | Reverse proxy đứng trước target (cổng `4330`). Gateway chặn request theo rule và chia traffic stable/candidate. |
| **Containment** | Chặn tạm, tức một rule `block_signature` trên gateway. |
| **Rollout / canary** | Chạy bản vá (`candidate`) song song bản cũ (`stable`) trên staging, tăng dần tỉ lệ traffic. |

---

## 2. Chạy backend

```bash
cd backend
cp .env.example .env      # điền giá trị (xem bảng dưới)
npm install
npm run dev               # tsx watch src/server.ts → API :4310 + Gateway :4330
```

| Lệnh | Làm gì |
| :-- | :-- |
| `npm run dev` | Chạy dev, tự restart khi sửa file. **Lưu ý:** khi khởi động, backend dọn các container deployment cũ (`cleanupOrphans`). |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (88 file, 588 test trên nhánh `feature/red-team-v2`) |
| `npm run build` | Build ra `dist/` |
| `npm start` | `node dist/server.js`. **Hiện chưa chạy được:** code dùng import ESM không đuôi `.js`, nên Node báo `ERR_MODULE_NOT_FOUND`. Dùng `npm run dev` hoặc `npx tsx src/server.ts`. |
| `npx vitest run src/shield/rollouts/rolloutEvaluator.test.ts` | Chạy một file test |

### Biến môi trường chính (`src/core/config/env.ts`)

| Nhóm | Biến | Ghi chú |
| :-- | :-- | :-- |
| Bắt buộc | `ANTFLOW_HOST`, `ANTFLOW_PORT`, `ANTFLOW_DB_PATH`, `ANTFLOW_SESSION_TTL_MS` | DB là một file SQLite |
| Gateway | `ANTFLOW_GATEWAY_PORT` (mặc định `4330`) | Chỉ bind `127.0.0.1` |
| Target | `ANTFLOW_TARGETS_ROOT` (mặc định `~/.local/share/antflow/targets`) | Nơi clone repo đã onboard; worktree nằm ở thư mục `worktrees/` bên cạnh. Không có target, fixture, benchmark hay route demo nào nằm trong repo. |
| Flow A | `ANTFLOW_WATCHDOG=1`, `ANTFLOW_WATCHDOG_INTERVAL_MS` (mặc định 15 phút) | OSV Watchdog. Chỉ gọi `https://api.osv.dev`, có timeout, giới hạn dung lượng và `redirect: 'error'`. |
| Flow C | `ANTFLOW_ANOMALY=1` | Job anomaly 2 phút + triage bằng LLM. Cần có traffic đi qua gateway. |
| Slack | `ANTFLOW_SLACK_WEBHOOK_URL` | Incoming webhook, phải có dạng `https://hooks.slack.com/services/...`. URL được coi là secret nên code không ghi URL vào log, lỗi hay audit. |
| OAuth | `OAUTH_GOOGLE_*`, `OAUTH_FPT_*`, `OAUTH_GITHUB_*`, `ANTFLOW_PUBLIC_URL`, `ANTFLOW_WEB_APP_URL` | Để trống thì provider tương ứng bị tắt |
| LLM | (không qua env) | Provider và model được cấu hình theo từng org trong UI (lưu trong vault mã hoá). `ANTFLOW_AWS_*` hiện không được dùng để gọi model. |
| Sandbox | `ANTFLOW_SANDBOX_IMAGE`, `ANTFLOW_MAX_CONCURRENT_SANDBOXES` (tối đa 2), `ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK` | Cần Docker và image `antflow-sandbox:latest` |
| GitHub | `ANTFLOW_GITHUB_APP_ID/SLUG/PRIVATE_KEY(_PATH)` hoặc `ANTFLOW_GITHUB_SANDBOX_TOKEN/REPO/BASE_BRANCH` | Dùng để push branch và mở Draft PR |

---

## 3. Kiến trúc tổng thể

### 3.1 Runtime: hai server trong một process

`src/server.ts` khởi động **hai server Fastify** trong cùng một process. Cả hai dùng chung container DI `src/container.ts`:

![Hai server Fastify dùng chung một container.ts](../docs/diagrams/backend-runtime.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/backend-runtime.html`](../docs/diagrams/src/backend-runtime.html). API và Gateway không gọi trực tiếp lẫn nhau — cả hai chỉ gọi vào qua `container.ts`. Job nền (outbox, PR poller, containment, rollout ticker, OSV watchdog, anomaly, audit scheduler) không vẽ riêng; coi như một phần của `container.ts` trong sơ đồ.*

Mọi kết nối ra ngoài tới OSV và Slack đều đi qua `core/http/boundedFetch.ts`. Hàm này áp các ràng buộc sau:

- chỉ cho HTTPS cổng 443;
- host phải khớp chính xác allowlist;
- URL không được chứa credential;
- có timeout và giới hạn số byte;
- dùng `redirect: 'error'`;
- thông báo lỗi không chứa URL.

### 3.2 Các tầng trong code

![Sáu tầng của backend/src](../docs/diagrams/backend-layers.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/backend-layers.html`](../docs/diagrams/src/backend-layers.html).*

Mỗi thư mục cấp một trả lời một câu hỏi:

| Tầng | Thư mục | Câu hỏi |
| :-- | :-- | :-- |
| L6 | `server.ts`, `app.ts`, `container.ts`, `api/v1/` | Request vào từ đâu, ai nối các phụ thuộc? |
| L5 | `workflow/` | **Khi nào** việc gì chạy: 3 nguồn tín hiệu → incident → pipeline 01–06 → publish |
| L4 | `workforce/` | **Ai** là các agent và họ suy luận thế nào (`agents/<team>/`, `harness/`, `roles/`) |
| L4 | `shield/` | Bảo vệ lúc chạy: gateway, chặn tạm, canary, deployment |
| L3 | `platform/`, `integrations/` | Quản trị AntFlow (auth, cài đặt agent, policy, target, thông báo, fleet) và dịch vụ ngoài (GitHub, LLM) |
| L2 | `engine/` | Năng lực kỹ thuật không mang nghiệp vụ: code graph, sandbox, guardrails |
| L1 | `contracts/`, `core/`, `db/` | Kiểu dữ liệu + Zod, cấu hình, lỗi, hàng đợi, kết nối DB |

Chiều import **chủ đạo** là từ tầng trên xuống tầng dưới. Đây là quy ước, chưa có công cụ nào kiểm tra tự động. Code hiện có các ngoại lệ sau:

- `workflow/incident/` là aggregate dùng chung, nên các tầng `shield/`, `platform/`, `integrations/` và `workforce/` đều đọc từ đây.
- Một số role đọc dữ liệu tín hiệu mà role đó phân tích, ví dụ `threatIntel.ts` đọc `signals/intel/osv`, còn `triage.ts` và `containmentReview.ts` đọc `signals/runtime/{anomalyHeuristics,hunt}`.
- Có một số điểm nối ngang giữa các module cùng tầng hoặc khác tầng:
  - `shield/rollouts/rolloutController.ts` gọi oracle và biến thể public của Arbiter.
  - `workforce/roles/triage-hunt-analyst/triage.ts` dùng `shield/gateway/requestExcerpt.ts`.
  - `containmentReview.ts` dùng `ContainmentRepository`.
  - `platform/targets/targetOnboarding.service.ts` dùng `GatewayControl`.
  - `platform/` và `integrations/` import lẫn nhau.

**Quy tắc DI:** mọi phụ thuộc (clock, bộ sinh token, hash mật khẩu, sandbox, deployment, GitHub port…) được truyền vào các hàm `create…()`. Nhờ vậy test có thể thay bằng bản giả. Muốn biết một service lấy dữ liệu từ đâu, hãy mở `container.ts`.

---

## 4. Một sự cố đi qua hệ thống, từng bước

### 4.0 Ba nguồn tín hiệu hội tụ

![Ba nguồn tín hiệu hội tụ vào một pipeline](../docs/diagrams/p4-signal-convergence.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/p4-signal-convergence.html`](../docs/diagrams/src/p4-signal-convergence.html).*

- Watchdog không mở incident trùng: nó so cả id advisory và **alias** (GHSA ↔ CVE) với mọi incident của target, kể cả incident đã đóng. Mỗi tick có ngân sách giới hạn (≤ 5000 package, ≤ 50 advisory, ≤ 10 incident mới).
- Không nguồn nào tự mở incident: nguồn A chạy advisory chain (§5.22), nguồn B chạy campaign, nguồn C (và threat watchdog) chạy campaign focused. Incident chỉ được mở khi arbiter-judge xác nhận một candidate. Route trong cell và giả thuyết **luôn lấy từ code graph** (hoặc tài liệu OpenAPI / crawl với target T2), không lấy từ câu trả lời của LLM.
- *Sơ đồ trên vẽ trạng thái P4 (incident mở trước campaign); xem `docs/diagrams/README.md`.*

### 4.1 Pipeline chung

Ví dụ: một advisory prototype pollution ảnh hưởng `minibank-mobile`.

![Pipeline 8 bước từ nhận tín hiệu tới gỡ chặn tạm](../docs/diagrams/pipeline.svg)

*Nguồn sơ đồ: [`docs/diagrams/src/pipeline.html`](../docs/diagrams/src/pipeline.html). Sơ đồ vẽ luồng chung cho cả 3 nguồn tín hiệu; ví dụ advisory cụ thể (các nhánh `not_affected`, `not_reachable`, `unsupported_runtime`, `not_exploitable`) được mô tả trong bảng dưới.*

### Cơ chế chạy pipeline

- `workflow/pipeline/incidentPipeline.ts` giữ danh sách **step** chạy tuần tự. Mỗi step khai báo `appliesTo`, tức step đó chạy ở những trạng thái incident nào. Nhờ vậy, khi chạy lại (`POST /incidents/:id/rerun`) từ `escalated → contained_remediating`, hệ thống không chạy lại campaign.
  - Khi rerun, engagement nhận lại finding `escalated`, đóng vòng còn mở thành `abandoned`, rồi đánh số vòng tiếp theo.
  - Mỗi lần rerun có tối đa 3 vòng. Mỗi finding có trần 12 vòng (`MAX_ENGAGEMENT_ROUNDS_PER_FINDING`).
- Thứ tự step được lắp trong `container.ts`: `campaign` → `contain` → `engagement` → `rollout` → `publish`. Ba step `campaign`, `contain`, `engagement` chỉ được lắp khi sandbox Docker được cấu hình.
- Hàng đợi `core/queue/jobQueue.ts` chạy **tối đa 2 incident song song**. Mỗi incident chỉ được xếp hàng một lần.
- Mỗi bước phát **runtime event** (`NODE_STARTED`, `EXPLOIT_CONFIRMED`, `TRUST_GATE_RESULT`, `ROLLOUT_*`…). UI nhận các event này qua SSE `GET /incidents/:id/events`.

### Chi tiết từng step

Đường dẫn trong bảng tính từ `src/`.

| # | Step | File | Vào | Ra |
| :- | :-- | :-- | :-- | :-- |
| — | Nhập advisory → advisory chain | `workflow/signals/intel/{intel.service,exposure,lockfile,osvClient,osvWatchdog.job}.ts`, `workflow/campaign/{advisoryChain,vex.service,vex.repository}.ts` | OSV JSON (nhập tay hoặc từ watchdog) | Với mỗi target, đọc lockfile (npm, pnpm, yarn, `poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt` chỉ lấy dòng `==`, `composer.lock`, `gradle.lockfile`, `pom.xml` chỉ lấy version literal) rồi so phiên bản; version không so được thì **báo lỗi thay vì đoán**. Việc nhập advisory **không bao giờ mở incident**: target bị ảnh hưởng thì chạy advisory chain 4 bước (design §6, xem §5.22). Chỉ khi Arbiter xác nhận ở bước 4 mới mở incident `cve` (mang `campaignCandidate`) và đưa vào hàng đợi. Mỗi lối ra ghi một VEX statement. |
| — | Code audit | `workflow/signals/audit/{audits.service,auditScheduler.job}.ts`, `workflow/campaign/targetCampaign.ts`, `workforce/harness/campaign/campaignRunner.ts` | system (hoặc target → system của nó) + `auditScope` (+ `baseRef`) | Mỗi system chỉ có một run tại một thời điểm (trả 409 nếu đang chạy, kể cả run focused của Flow C). Run chạy **một red-team campaign** trên cả system (xem §5.1). Mỗi candidate được judge xác nhận thành một incident `audit`. Target `language: other` chạy được (tier T2) khi có `sandboxBuild.baseImage`: bề mặt lấy từ tài liệu OpenAPI hoặc crawl sandbox; không có baseImage thì kết thúc `unsupported_runtime`, không tốn token. |
| — | Runtime anomaly | `workflow/signals/runtime/{anomaly.job,anomalyHeuristics,behavioralDetectors}.ts`, `workforce/roles/triage-hunt-analyst/triage.ts` | `traffic_events` trong 2 phút gần nhất | Gom cluster bằng code tất định. Mỗi khoá được triage bằng LLM tối đa 1 lần/giờ. Cluster đáng thử thì khởi động một **campaign focused** (`startFocusedRun`, trigger `runtime`, playbook theo loại anomaly + route quan sát được, fallback `open-hunt`). Không bao giờ mở incident trực tiếp: incident `runtime` chỉ mở khi judge xác nhận, rồi được gắn vào cluster (`RUNTIME_DETECTION`). Bị từ chối khởi động (system đang chạy audit) thì cluster ở `needs_human`. Threat watchdog dùng cùng đường (trigger `watchdog`). |
| ① | `campaign` | `workflow/pipeline/03-campaign.step.ts`, `workflow/campaign/targetCampaign.ts` | `received/triaging/exploiting` | Bước đầu tiên của pipeline (01-intake và 02-reachability đã bị gỡ). Mọi incident đều mang `campaignCandidate` đã được judge xác nhận; incident `cve` thiếu nó (dữ liệu cũ) → `failed`. Bước này tạo worktree riêng cho finding và nạp candidate cùng phiên judge đã xác nhận nó. |
| ② | `contain` | `workflow/pipeline/04-contain.step.ts`, `shield/containment/signature.ts` | `contained_remediating` | Sinh rule chặn tất định từ exploit và tạo **approval chờ người duyệt**. Hook `onProposed` gọi Containment Officer review (tỉ lệ chặn nhầm trên 500 request hợp lệ gần nhất + lý giải). Hook `onActivated`, chạy sau khi người duyệt, gọi Hunt. Lỗi ở bước này không làm hỏng incident. |
| ③ | `engagement` | `workflow/pipeline/05-engagement.step.ts`, `workforce/roles/arbiter/{engagementLoop,patchVerification}.ts`, `workforce/roles/patch-engineer/*` | `contained_remediating` | Xem chi tiết bên dưới bảng. |
| ④ | `rollout` | `workflow/pipeline/06-rollout.step.ts`, `shield/rollouts/rolloutController.ts` | finding `verified` + Trust Report level 2 | Chạy canary staging, phát lại claim đã đóng băng. Nếu pass, pipeline chạy tiếp tới publish. Nếu rollback, incident chuyển `escalated` và không có PR. |
| ⑤ | `publish` | `workflow/pipeline/incidentPipeline.ts` (`publishVerifiedFindings`), `integrations/github/githubPublisher.ts` | finding `verified` | Đủ điều kiện policy thì tự mở **Draft PR**. Không đủ thì tạo **ApprovalRequest** chờ người duyệt. |
| — | Theo dõi merge | `integrations/github/prStatusPoller.job.ts` | incident `pr_opened` | Mỗi 60s hỏi GitHub. PR đã merge thì finding chuyển `merged` và incident chuyển `resolved`. **Không gỡ chặn tạm**, vì merge chỉ thay đổi code trong repo, chưa cho thấy bản vá đã chạy. |

Chi tiết bước ③ `engagement`:

1. `root-cause-analyst` chọn repo cần vá (`fixTargetId`, một member của system, §14.8); finding cần vá ở repo khác được tạo worktree ở repo đó.
2. Thử nâng dependency tất định trước, không tốn token LLM.
3. Chạy vòng Red ↔ Blue: tối đa 3 lượt mỗi lần chạy và 10 phút mỗi finding. Mỗi lần rerun được thêm 3 lượt, trần 12 lượt. Mỗi bản vá được chấm bằng 3 check (§5.3).
4. Patch của Blue được apply bằng `git apply --recount`, để vẫn apply được khi header hunk đếm sai. Thông báo lỗi trả cho Blue không chứa đường dẫn server.
5. Kết quả là finding `verified` (kèm `branchName`, `diffSha256`) hoặc `escalated`.
6. Khi finding `verified`, Security Gatekeeper review diff (`git diff base...commit`) trước khi ghi Trust Report (event vẫn tên `TRUST_GATE_RESULT`). Kết quả review lưu trong `trust_reports.advisory_review_json` và hiện trong body Draft PR.

---

## 5. Thuật toán chi tiết

Đường dẫn trong các mục dưới đây tính từ `src/`.

### 5.1 Red-team campaign và arbiter-judge (`workforce/harness/campaign/`, `workforce/roles/arbiter/judge.ts`)

Thiết kế đầy đủ: `docs/red-team-engine-design.md` (§14 cho hệ thống nhiều service, D5: judge LLM thay cho differential oracle tất định).

1. Agent và playbook là file markdown có YAML frontmatter (`workforce/agents/{red,blue,arbiter,intel}/*.md`, `workforce/playbooks/*.playbook.md`), được Zod kiểm tra lúc boot. `tools:` là allowlist: agent chỉ nhận đúng các tool này, và tool vượt trần của team hoặc thuộc `HUMAN_GATED_SCOPES` làm boot thất bại (`agentPermissions.ts`); mỗi agent khai `effort` (`low`…`max`) và có thể khai `output:` (thiếu output → dừng `missing_output`).
2. Playbook: bản ship trong repo là baseline; org có thể đề xuất phiên bản mới (`POST /security/playbooks/:id/versions`), chỉ có hiệu lực sau khi một engineer khác kích hoạt (activation request). `effectivePlaybooks(orgId)` dùng cho cả campaign và judge; lỗi thì fail-closed về bản ship. Regression cho phiên bản playbook: `not_available`.
3. `playbookRunner.ts` khớp `applies_when` với code graph của từng member và chỉ giữ playbook có `campaign_kinds` gồm loại campaign (`audit` / `advisory` / `runtime`). Ma trận mở rộng thành cell; giá trị route mang cả method (`POST /wallets/:id`). Campaign focused (Flow C, watchdog) bỏ qua `campaign_kinds`, chỉ chạy playbook được chọn và thu hẹp về route quan sát được.
4. `red-lead` spawn agent (`threat-modeler`, `surface-mapper`, `identity-provisioner`, `advisory-analyst`, rồi hunter `authz-prober`, `state-race-hunter`, `path-verifier`, `open-hunter`, `exploit-author`). Agent chia sẻ blackboard append-only. **Mandatory coverage:** playbook áp dụng được mà red-lead bỏ qua thì orchestrator tự chạy hunter của nó.
5. **Ngân sách step dùng chung** cho cả cây agent: mỗi model step trừ ngay khi xong; step của agent cha đang gọi `spawn_agent` được giữ chỗ nên agent con chỉ nhận phần còn lại; hết ngân sách thì mọi agent dừng.
6. Hunter ghi kết quả từng cell qua `record_cell_result`. Bằng chứng (`cellCoverage.ts`) chỉ tính request thật đã gửi tới route trong **đúng ngữ cảnh của cell**: đúng method (cell `verb: swapped` cần method khác), `anonymous` cần request không xác thực, principal khác cần request có xác thực, ngữ cảnh foreign (`other_user` / `object: foreign`) cần campaign đã dùng ít nhất 2 principal. `probed_negative`/`not_applicable` cần response vượt qua xác thực; `blocked` không phải bằng chứng an toàn.
7. Hunter nộp candidate qua `submit_candidate`. Agent dùng placeholder `{{principal:<name>}}`; giá trị thật (khai báo, hoặc do `identity-provisioner` tự lấy và harness kiểm chứng) chỉ được thay lúc gửi và được che lại trong mọi output agent thấy.
8. Rules of engagement từng repo (in/out-of-scope route, rate, intensity, tài khoản dự phòng) áp cho mọi probe của hunter **và** judge; request bị từ chối không bao giờ được gửi. Suppression rule đang hoạt động loại candidate khớp trước khi judge.
9. Trước phiên judge đầu tiên, instance exploration được đóng (nhả slot sandbox). Mỗi candidate (tối đa 5) có một phiên `arbiter-judge` trên **instance mới** của cả system. Mọi lời gọi tool của judge đi qua kiểm scope lúc chạy (`sandbox:exec:run` trên session đang chạy, `redteam:verdict:submit` trên campaign) và được ghi audit. Token của judge vào ledger campaign và bảng `campaign_agent_runs`.
10. Campaign đóng `closed_confirmed` khi có candidate được xác nhận; `closed_clean` chỉ khi mọi cell có bằng chứng, không cell nào `blocked` và không còn candidate `submitted`/`needs_more_evidence`; còn lại `closed_inconclusive` (hoặc `failed` khi hunter lỗi). Steering: engineer có thể pause/resume/stop campaign, dừng một loại agent, gửi hint cho red-lead. Stop của người bỏ qua judge.
11. Business invariant (§5.20) được đưa nguyên văn (plain text, trong data boundary) vào brief của hunter và judge.

### 5.2 Vòng Red ↔ Blue (`workforce/roles/arbiter/engagementLoop.ts`)

```
(trước vòng lặp) root-cause-analyst chọn fixTargetId (member cần vá, §14.8)
(trước vòng lặp) attemptDependencyUpgrade (roles/patch-engineer/dependencyUpgrade.ts):
                 nếu CVE nằm ở dependency trực tiếp và target có offlinePackageCache cùng
                 major → nâng phiên bản, không cần LLM.
for round in 1..3 (tổng ≤ 10 phút):
    Blue (harness/engagement/blueTeam.ts) = 3 agent markdown nối tiếp, trên worktree riêng:
         root-cause-analyst → patch-author (FSM theo pha) → regression-writer
         (regression-writer chỉ được thêm file test; harness tự chạy runtime.testCommand, test đỏ → xoá)
    harness commit candidate
    Red (harness/engagement/patchBreaker.ts, agent patch-breaker) viết biến thể tấn công lại
         từ danh sách file bị vá (≤ 8 biến thể, placeholder {{principal:x}})
    PatchVerifier: tests → judge `patch` (hệ thống mới, member đã vá; phát lại PoC gốc + biến thể
         judge tự chọn, kể cả của Red) → integrity
         verified  → xong
         rejected  → Blue chỉ được biết CHECK NÀO trượt (câu chung chung cố định), sang lượt sau
hết lượt → escalated
```

**Tách thông tin giữa Red và Blue** (`workforce/harness/engagement/incidentBlackboard.ts`), để Blue không thể vá riêng cho đúng payload đã biết:

- Blue thấy: advisory/giả thuyết, exposure, chuỗi request gốc và các biến thể trước đó của Red (không kèm lời giải thích, không kèm claimed effect), và kế hoạch cũ của chính Blue.
- Blue **không bao giờ** thấy biến thể judge chọn, lập luận hay bằng chứng của judge.
- Red thấy: subject, exposure, danh sách file bị bản vá sửa. Red không thấy kế hoạch của Blue.

### 5.3 Ba check của design §9 (`workforce/roles/arbiter/patchVerification.ts`)

| Check | Kiểm tra | Trượt khi |
| :-- | :-- | :-- |
| `tests` | Test suite của repo được vá pass; file test cũ và script test trong `package.json` không bị sửa | Test fail hoặc bị sửa |
| `judge_fixed` | Phiên arbiter-judge `patch` trên hệ thống mới có member đã vá ra `fixed`, trích dẫn request chính phiên đó ghi | `not_fixed` / `needs_more_evidence` |
| `integrity` | Diff đã commit trùng từng byte với diff đã chấm và HEAD không đổi | Diff hoặc HEAD thay đổi |

- `verdictFromChecks` chỉ trả `verified` khi có **đúng một** kết quả pass cho mỗi check. Check không chạy được thì tính là **fail**. Judge chỉ chạy khi `tests` đã pass (tiết kiệm quota).
- Kết quả được lưu thành **Trust Report** (`trust_reports`) và trả về kèm `GET /incidents/:id` (trường `trustReport`). Trust Gate G1–G7, biến thể held-out và `variant-adversary` đã bị gỡ.

### 5.4 Phân loại thay đổi và mức tự chủ (`workforce/roles/patch-engineer/changeClassifier.ts`)

**Change class** được tính trên diff đã commit, chỉ từ dữ liệu git, không lấy từ LLM:

- Một file là `stateless` **chỉ khi** khớp đúng một rule cho phép:
  - (a) nâng phiên bản của chính package trong advisory (`package.json` / lockfile, chỉ đổi trường version/resolved/integrity);
  - (b) file nguồn `.ts/.js/.py` trong `src/`, nằm ngoài `statePaths`/`protectedPaths`, và các dòng thay đổi không có dấu hiệu chạm dữ liệu (SQL `CREATE/ALTER/DROP…`, v.v.).
- Mọi file khác, kể cả file không đọc được, đều là `stateful`. **Chỉ cần một file `stateful` thì cả bản vá là `stateful`.**
- `DEFAULT_PROTECTED_PATHS` luôn được áp dụng (migrations, db, env, infra/CI, vùng thanh toán/auth). Policy chỉ thêm vào danh sách này, không thay thế được.
- Blue có tự khai `changeKind`, nhưng giá trị này không được dùng để phân loại. Nếu nó lệch với kết quả phân loại, Trust Report chỉ hiện cảnh báo.

**Autonomy level** (`decideAutonomyLevel`): bản vá chỉ được **level 2** khi thoả **tất cả** điều kiện dưới đây; thiếu một điều kiện thì là level 3.

1. Ba check §9 đều pass (`verified`).
2. Change class là `stateless`.
3. Target có Autonomy Policy với `level2Enabled = true`, chưa bị thu hồi, còn trong thời hạn hiệu lực.
4. Manifest của target có block `deployment`, để có thể chạy canary.

### 5.5 Điều kiện tự mở Draft PR (`integrations/github/githubPublisher.ts` → `evaluatePublishEligibility`)

Kết quả là một trong ba giá trị `rejected`, `approval_required` hoặc `auto_draft_pr`:

- **Từ chối** nếu: finding chưa `verified`; diff hiện tại khác `diffSha256` đã xác minh; hoặc không có Trust Report `verified` cho đúng diff đó.
- **Cần người duyệt** nếu gặp một trong các trường hợp:
  - không có policy, hoặc policy đã hết hạn, bị thu hồi, hay thuộc org khác;
  - branch gốc không bắt buộc review;
  - tên branch không khớp `branchPrefix`;
  - thiếu check bắt buộc (`phase1_oracle`, `engagement_held`, `held_out_variants`, cộng với `requiredChecks` của policy).
- Đủ mọi điều kiện thì **tự mở Draft PR**.

Publisher chạy theo 3 pha:

1. Một transaction ngắn để đọc và kiểm tra.
2. Push và gọi GitHub API **bên ngoài** transaction. Các thao tác này idempotent: push lại cùng commit, và lấy lại PR cũ theo cặp head/base.
3. Một transaction ngắn để kiểm tra lại rồi ghi kết quả.

Các finding được xử lý tuần tự. Mỗi approval chỉ dùng được một lần, khoá theo `actionFingerprint = SHA256("github_draft_pr:…:findingId:diffSha256")`.

Nếu finding vừa qua canary (`passed`, cùng `diffSha256`), body PR có thêm mục **"Staging canary (pre-merge verification)"** ghi kết quả từng bước.

### 5.6 Rule chặn tạm (`shield/containment/signature.ts`)

`deriveSignatureRule` là hàm tất định và không gọi LLM:

- Đầu vào: exploit lượt 0 đã xác nhận + biến thể public của lớp lỗi.
- Đầu ra: rule `block_signature` gồm method, route và danh sách matcher regex trên body/query/header. Ví dụ với prototype pollution: `__proto__` và `constructor…prototype`.
- Test P-6 kiểm tra rằng rule chặn exploit và các biến thể, **nhưng không chặn** các chuỗi hợp lệ có hình thức giống (`"Prototype Constructor Co."`, `"proto_type"`).

Vòng đời của rule (`shield/containment/containment.service.ts`):

1. `activate` luôn tạo action ở trạng thái `pending_approval`, kèm approval scope `gateway_containment` hết hạn sau 24h.
2. Duyệt hoặc từ chối (`POST /containment/:id/decision`):
   - Người duyệt đồng ý: action chuyển `active`, `expiresAt = now + 7 ngày`, rule được nạp vào gateway.
   - Người duyệt từ chối: action chuyển `lifted`.
3. **Gia hạn** (`POST /containment/:id/renew`, chỉ `org_admin`). Chỉ áp dụng cho rule **còn hạn** và **không đổi nội dung**. Body gồm:
   - `expectedExpiresAt`: hạn hiện tại mà người duyệt đang nhìn thấy. Nếu đã có người khác gia hạn trước, route trả 409 để tránh duyệt trên dữ liệu cũ.
   - `expiresAt` mới: phải sau hạn cũ và ≤ 7 ngày tính từ lúc gia hạn.
   - `reason`.

   Rule đã hết hạn thì không gia hạn được; phải đề xuất và duyệt lại.
4. **Xác nhận đã deploy** (`POST /containment/:id/deployment`, chỉ `org_admin`). Người dùng khai báo `environment`, `revision`, `evidence`, `note`. Chỉ được làm khi incident đã `resolved`, có ít nhất một finding `merged`, và mọi finding khác đều `merged` hoặc `rejected`. Đây là **lời xác nhận của con người**: AntFlow không tự kiểm tra production, và audit ghi `verification: human_attestation`.
5. **Gỡ rule** (`POST /containment/:id/lift`, chỉ `org_admin`, cần `reason`):
   - Gỡ thường: bắt buộc đã có bước 4.
   - Gỡ khẩn cấp: gửi `emergency: true`, dùng được cả khi chưa xác nhận deploy. Audit ghi lại cờ `emergency` và trạng thái xác nhận deploy lúc đó.
   - **Merge PR không gỡ rule. Rollback canary cũng không gỡ rule.**
6. **Hết hạn** (`shield/containment/containment.job.ts`, mỗi 5s gọi `expireDue`):
   - Còn ≤ 2 giờ thì gửi thông báo `containment_expiring`.
   - Quá hạn thì chuyển `expired`, gỡ rule khỏi gateway và gửi `containment_expired`.
   - Hết hạn **không** làm incident chuyển `resolved`.
   - Thông báo được chống trùng theo khoá `actionId:expiresAt` (cột `dedupe_key`), nên rule đã gia hạn vẫn nhận được nhắc nhở cho hạn mới.
7. Mỗi rule lưu `lifecycle_json`, gồm thông tin deploy đã xác nhận và **lịch sử** (`activated`, `renewed`, `deployment_confirmed`, `lifted`, `expired`, `rejected`). UI hiển thị lịch sử này. Lý do và bằng chứng đều được lọc secret trước khi lưu.
8. Khi khởi động, `restore()` nạp lại các rule đang `active` vào gateway.

### 5.7 Gateway quyết định mỗi request (`shield/gateway/gatewayControl.ts` → `decide`)

```
không có route cho (org, target)                → 404 unknown_target
header x-antflow-probe hợp lệ (HMAC của rollout)
   VÀ client là loopback                        → đi thẳng candidate, bỏ qua rule, không tính số liệu
khớp rule chặn đang active                       → 403 blocked_by_containment, ghi hit
còn lại: principal = sha256(salt ∥ Authorization, hoặc IP nếu không có)
         bucket = sha256(principal) mod 10000
         bucket < weight% × 100 ?               → candidate : stable
```

- **Sticky:** cùng một người dùng luôn rơi vào cùng một bên. **Đơn điệu:** khi weight tăng, người đã ở candidate vẫn ở candidate. Logic chia nằm trong `shield/gateway/trafficSplit.ts`.
- `salt` được sinh mới cho mỗi rollout. Giá trị Authorization gốc không được lưu.
- Mỗi request được ghi vào cửa sổ số liệu trượt theo từng variant (`metricsWindow.ts`) và vào `traffic_events`. Path được che PII (`piiMasker.ts`). Body và header không được lưu, trừ excerpt đã che (§5.15).
- Header `x-antflow-demo-actor: legit|attacker` chỉ dùng để tính M2/M3 cho phần hiển thị và không ảnh hưởng tới quyết định chặn hay rollback.

### 5.8 Canary evaluator (`shield/rollouts/rolloutEvaluator.ts`, được `rolloutController.ts` gọi mỗi 1s)

**Điều kiện bắt đầu** (`rolloutGuard.ts` → `assertRolloutAllowed`). Phải thoả tất cả:

- Trust Report `verified` và `autonomyLevel = 2`;
- `diffSha256` của worktree hiện tại trùng với Trust Report;
- manifest có `deployment`;
- target không có rollout nào khác đang chạy;
- policy đúng target, đang `active`, chưa hết hạn, có `level2Enabled`.

**Mỗi tick** (thứ tự các bước có ý nghĩa):

```
1. Policy bị thu hồi/hết hạn/tắt level 2           → rollback
2. Tín hiệu cứng (không cần đủ mẫu):
     health fail 2 lần liên tiếp,
     probe invariant fail,
     replay exploit vào candidate mà KHÔNG bị chặn  → rollback
   (health đo mỗi tick; replay exploit + invariant tối đa 5s/lần, qua probe token)
3. Số request vào candidate trong bước < minRequestsPerStep:
     đã quá maxStepSeconds → rollback "insufficient traffic"   (thiếu dữ liệu thì fail, không pass)
     chưa                  → chờ
4. So candidate vs stable trong CÙNG cửa sổ 10s:
     5xx tăng > max5xxDeltaPct                                   → rollback
     p95 > maxP95Ratio × stable  VÀ  p95 tăng ≥ minP95DeltaMs    → rollback
     tỉ lệ thành công route nghiệp vụ giảm > maxBusinessSuccessDropPct → rollback
5. Đã giữ đủ holdSeconds và có kết quả probe mới:
     còn bước → tăng weight sang bước sau
     hết bước → passed → pipeline chạy tiếp → Draft PR
```

- p95 phải vượt **cả hai** ngưỡng (tương đối và tuyệt đối), để mức tăng nhỏ như 6ms → 10ms không bị coi là chậm.
- Ở bước 100%, stable không còn traffic, nên evaluator dùng cửa sổ stable gần nhất có traffic làm mốc.
- Giá trị mặc định cho demo (`DEFAULT_CANARY_CONFIG` ở frontend):
  - steps `[5, 25, 50, 100]`%, `holdSeconds 30`, `minRequestsPerStep 200`, `maxStepSeconds 120`;
  - ngưỡng `max5xxDeltaPct 1`, `maxP95Ratio 1.5`, `minP95DeltaMs 50`, `maxBusinessSuccessDropPct 2`.

  Với policy thật, mỗi bước nên kéo dài từ vài phút tới vài giờ.

### 5.9 Rollback (`shield/rollouts/rolloutController.ts` → `rollback`)

1. `gateway.setWeight(0)`: một lệnh ghi vào bộ nhớ, nên request mới không còn vào candidate. `rollbackLatencyMs` được đo từ lúc phát hiện vi phạm tới bước này (M6).
2. Đếm số request candidate đã nhận kể từ khi bắt đầu.
3. Ghi DB: trạng thái `rolled_back`, lý do, độ trễ, và **số liệu của lần đánh giá gây vi phạm** vào bước hiện tại.
4. Dừng container candidate, đưa upstream về chỉ còn stable. **Rule chặn tạm giữ nguyên.**
5. Phát `ROLLOUT_ROLLED_BACK`. Hook chuyển finding và incident sang `escalated`, không mở PR.

### 5.10 Số liệu M1/M2/M3/M6 (`workflow/incident/incidentMetrics.ts`)

| Số liệu | Cách tính |
| :-- | :-- |
| **M1** | Thời gian từ `openedAt` tới từng mốc: lần chặn tạm đầu tiên `active`; Trust Report `verified` đầu tiên; incident `resolved` (người merge). |
| **M2** | Tỉ lệ tấn công thành công, tức request của attacker không bị chặn và nhận 2xx. Tính trên 3 cửa sổ: **trước** `[openedAt − 10 phút, containedAt)`; **sau chặn tạm** `[containedAt, lúc gỡ/hết hạn/hiện tại)`; **sau rollback** (từ `endedAt` của rollout rollback gần nhất). |
| **M3** | Số request hợp lệ bị chặn trong lúc chặn tạm đang bật. |
| **M6** | Độ trễ rollback và số request candidate trước rollback, lấy từ rollout bị rollback. |

Khi mẫu số bằng 0, UI hiển thị **"no data"** thay vì 0%.

### 5.11–5.12 (đã xoá)

Bad Patch Bench, kịch bản demo "slow-fix" và `ANTFLOW_DEMO` đã bị xoá cùng toàn bộ fixture trong repo. Việc chấm bản vá (§5.3) và canary vẫn chạy trên target đã onboard.

### 5.13 OSV Watchdog và Contextual Watchdog (`workflow/signals/intel/`)

**OSV Watchdog** (`osvWatchdog.job.ts`, `osvClient.ts`):

1. Với mỗi target, `lockedPackagesOf` đọc mọi lockfile khai báo trong `dependencyManifests`. Nếu đọc lỗi, target đó bị bỏ qua và ghi log; tick sau thử lại.
2. Gom các bộ `(ecosystem, name, version)` không trùng, gửi `POST api.osv.dev/v1/querybatch` theo lô 1000.
3. Với mỗi vuln id trả về:
   - Nếu id hoặc alias đã thuộc một incident của target (kể cả incident đã đóng), bỏ qua.
   - Cặp đã có VEX statement (advisory chain đã trả lời) cũng bỏ qua.
   - Nếu chưa, gọi `GET /v1/vulns/:id` (id được kiểm bằng regex), rồi gọi `intel.importAdvisory` giống như nhập tay. Target bị ảnh hưởng thì chạy advisory chain (§5.22).
4. Ngân sách mỗi tick: ≤ 5000 package, ≤ 50 advisory, ≤ 10 advisory chain mới **cho mỗi org** (trường vẫn tên `incidentsOpened`) (`orgState(orgId)`). Vượt ngân sách thì kết quả đánh dấu `truncated`. Actor ghi trong audit là `system:osv-watchdog`.
5. Lockfile graph (`readLockfileGraph`, `traceDirectImporters` trong `lockfile.ts`) phân biệt dependency `prod` với `dev_only`. Match chỉ nằm trong dependency dev, hoặc trong dependency prod không được gọi tới, được lọc ra. Các match còn lại được xếp theo điểm ảnh hưởng (`contextualRisk.ts`). Lịch sử poll lưu trong `watchdog_poll_runs` và `watchdog_advisory_assessments`.

**Contextual Watchdog** (`threatWatchdog.service.ts`, `threatPatternEngine.ts`, `curatedBulletins.ts`, route `/security/watchdog/*`): người dùng gửi bản tin mối đe doạ (hoặc chọn preset có sẵn). Hệ thống chưng cất bản tin thành thẻ mẫu tấn công, lọc trước các target có khả năng liên quan dựa trên cấu trúc code, rồi tạo giả thuyết và đưa vào cùng pipeline. Chi tiết nằm ở [`docs/diagrams/v70-contextual-watchdog-v2.svg`](../docs/diagrams/v70-contextual-watchdog-v2.svg).

### 5.14 Anomaly → triage (`workflow/signals/runtime/{anomalyHeuristics,anomaly.job,behavioralDetectors}.ts`, `workforce/roles/triage-hunt-analyst/triage.ts`)

- **Cửa sổ** 2 phút không chồng nhau, tối đa 20 000 event. Các loại cluster:
  - `error_spike`: ≥ 10 lỗi 5xx trên một route, tỉ lệ ≥ 20 %, và ≥ 3 lần baseline của target.
  - `auth_failures`: ≥ 10 lần 401/403 từ một principal (đã hash) trên một route shape.
  - `invariant_violation`: probe đọc trên replica stable thấy invariant sai. Cluster lưu `jsonPath`, op, giá trị expected/actual (đã che PII), kèm **các route ghi (không phải GET) trong cửa sổ**, vì request gây lỗi thường là request ghi.
  - Tín hiệu hành vi trên request `2xx` (`behavioralDetectors.ts`): burst cạnh tranh, trôi giá trị biên, quét id kiểu BOLA/IDOR, header nội bộ giả. Đây là heuristic tất định so với baseline. Bộ ngưỡng chưa được đo tỉ lệ báo nhầm trên traffic thật.
- `decideClusterAction` chọn một trong bốn hướng:
  - khớp detection rule đã có → `attach` vào incident sở hữu rule;
  - khoá đã có incident mở → `track`;
  - campaign focused do khoá này khởi động vẫn đang chạy → `track`;
  - đã triage trong 1 giờ → `track`;
  - còn lại → `triage`.
- Triage:
  - `anomaly-triage` chạy qua kiểm scope (`monitoring:traffic:read`, audit dưới `agent:anomaly-triage`). Excerpt được bọc trong data boundary, verdict được parse bằng Zod (`likely_attack` / `suspicious` / `noise`).
  - Nhãn `likely_attack` có route trong code graph → khởi động một campaign focused (playbook theo loại anomaly, `RUNTIME_PLAYBOOK_BY_KIND`, + route quan sát được; cluster ở `campaign_started` và lưu `audit_run_id`). Incident chỉ mở khi judge xác nhận; khi đó incident được gắn vào cluster và phát `RUNTIME_DETECTION`.
  - Không tìm được route, hoặc system đang chạy audit nên bị từ chối khởi động → cluster ở `needs_human`, không mở incident.
  - Lỗi triage tạm thời được thử lại sau 120s.

### 5.15 Hunt (`workflow/signals/runtime/hunt.ts`)

- `huntStoredEvents(rule, events, publishedAt)` là hàm thuần. Hàm dùng **cùng** `compileRules` / `matchRules` với gateway, chạy trên `request_excerpt` đã lưu. Kết quả gồm `matchCount`, `scannedCount`, `unscannableCount` (event không có excerpt), `firstSeenAt`, `lastSeenAt`, `seenBeforeDisclosure`.
- `runHunt` chạy khi containment chuyển `active` (hook `onActivated`):
  - Có audit `monitoring:traffic:read` dưới actor của người/job gọi.
  - Quét traffic của target trong 30 ngày (≤ 50 000 event), bỏ qua event đã bị chính rule này chặn.
  - Ghi `huntSummary` và phát `HUNT_COMPLETED`.
  - Nếu có hit trước ngày công bố advisory, gửi thông báo `hunt_hit_before_disclosure`.
- Excerpt được tạo **ngoài đường xử lý request** (`shield/gateway/requestExcerpt.ts`). Request handler chỉ chuyển tham chiếu. Tới lúc flush batch SQLite, code mới cắt excerpt (query + 2 KB đầu của body + `content-type`) và che PII/secret. Byte tấn công được giữ lại để signature vẫn khớp.

### 5.16 Containment Officer review (`workforce/roles/containment-officer/containmentReview.ts`)

- Lấy 500 request **hợp lệ** gần nhất của target: `demo_actor='legit'`, hoặc không gắn nhãn nhưng có status 2xx; chưa bị chặn; có excerpt. Chạy rule đề xuất qua `huntStoredEvents` để tính `falsePositiveRate = matched / sampled`. Con số này là ước lượng trên traffic đã lưu, không phải tỉ lệ chặn nhầm trên traffic tương lai.
- LLM (`containment-reviewer`) chỉ viết `rationale`. Nếu LLM lỗi, `rationale` là `null` nhưng con số vẫn có.
- `setReview` chỉ ghi khoá `$.review` trong `lifecycle_json`. **Rule và trạng thái không đổi** (test I-7). Rule vẫn ở `pending_approval` cho tới khi có người duyệt.

### 5.17 Security Gatekeeper (`workforce/roles/security-gatekeeper/gatekeeperReview.ts`)

- Chạy trong `05-engagement` khi ba check §9 trả `verified`.
  - `gatekeeper-reviewer` có scope `workspace:files:read` trên worktree của finding.
  - Diff được lọc secret, cắt ở 24 000 ký tự và bọc trong data boundary.
  - Tool `emit_review` trả về `PASS_ADVISORY` / `WARN_NEEDS_ATTENTION` / `BLOCK_RECOMMENDED`.
- `applyGatekeeperVerdict`:
  - level 3 luôn giữ là 3;
  - `BLOCK_RECOMMENDED` đưa level 2 về 3;
  - các trường hợp còn lại giữ nguyên level.
- `applyGatekeeperReview` không chạm vào `verdict`, `gates` (các check), `diffSha256`, `changeClass` (test I-5). Nếu model lỗi, review là `null` và level của classifier được giữ nguyên.

### 5.18 Audit và audit theo lịch (`workflow/signals/audit/audits.service.ts`, `workflow/signals/audit/auditScheduler.job.ts`)

- `audits.service.ts` chạy một red-team campaign loại `audit` (§5.1) trên cả system. Mỗi candidate được judge xác nhận thành một incident `audit` mang `detail.campaignCandidate` (tiêu đề `[AUDIT]`); run focused (`startFocusedRun`, trigger `runtime`/`watchdog`, campaign kind `runtime`) mở incident tiêu đề `[RUNTIME]` với `source` của tín hiệu gốc. Run focused dùng chung bảng audit run, nên chặn audit tay trên cùng system khi đang chạy.
- `dueAudit(schedule, now, runs)` là hàm thuần, chạy mỗi tick 10 phút:
  - Dùng `target.auditSchedule ?? target.manifest.auditSchedule`, cấu hình qua `GET/POST /security/targets/:id/audit-schedule`.
  - Chỉ chạy trong khung giờ 02:00 theo giờ server, và không chạy khi target đang có run.
- Hai chế độ lịch:
  - `nightly_diff`: cách run theo lịch trước ≥ 20 giờ. Chế độ này dùng `diff_scoped`, so với `headCommit` của run `completed` gần nhất; nếu chưa có run nào thì dùng `full_service`.
  - `weekly_full`: chỉ chạy Chủ nhật, cách lần trước ≥ 6 ngày.
- Scheduler gọi đúng `AuditService.start` (cùng khoá, kiểm quyền, ghi chi phí) với `trigger: 'scheduled'`. Run `diff_scoped` checkout `manifest.baseBranch`; `baseRef` chỉ dùng làm gốc để tính diff.

---


### 5.19 (đã xoá)

Benchmark Red Team v2 (`bench/red-team/`, B1/B3 trên `finledger-pay`) đã bị xoá cùng fixture. Hệ quả: regression answer-key của skill proposal (§5.21) không còn runner.

### 5.20 Engineer trong vòng lặp: feedback và business invariant (`workflow/incident/findingFeedback.*`, `workflow/campaign/businessInvariants.*`)

- `POST/GET /security/incidents/:id/feedback`: verdict `true_positive` / `false_positive` / `accepted_risk` / `duplicate` (FP và accepted risk bắt buộc có note, duplicate bắt buộc có `duplicateOfIncidentId` cùng org). Lưu append-only + event `FINDING_FEEDBACK_RECORDED`. Verdict khác TP trên incident chưa kết thúc sẽ chuyển incident sang `cancelled` (không có Draft PR).
- Feedback chỉ dành cho engineer (`org_admin` / `security_engineer`). `false_positive` còn đề xuất một **suppression rule** (target + vulnClass + METHOD/route pattern từ request đầu tiên của exploit thắng) kèm activation request, và ghi một ghi chú phản ví dụ đã che vào architecture memory của target.
- Business invariant (design §7.2): khai báo trong manifest (`businessInvariants`) hoặc qua `POST /targets/:id/invariants`, xoá được (engineer). Invariant là câu chữ thuần, được đưa nguyên văn vào brief của hunter và judge; không còn bước operationalize/review hay check đóng băng.
- `GET /security/targets/:id/campaigns`, `GET /security/campaigns/:id`: xem campaign, blackboard, candidate (header exploit bị thay bằng `[redacted]` trừ placeholder, cộng redactor theo secret của org).
- Frontend: block "Engineer verdict" và "Finding scope" ở tab Summary của incident; panel "Rules of engagement", "Business invariants" trong modal cấu hình repository; trang Campaigns (cây agent, coverage, judge session, steering) và Playbooks & agents.


### 5.21 Tự cải thiện skill (`workflow/campaign/skillImprovement.service.ts`, `workforce/skills/skillVersions.repository.ts`)

- Trigger: candidate được judge xác nhận trong campaign, hoặc engineer báo bug campaign bỏ sót (`missed_bug`) → `skill-improver` (red, owner Red Team Operator); judge ruled một bản vá `not_fixed` (`judge_bypass`) → `patch-strategy-improver` (blue, owner Blue Team Engineer). Blue chỉ nhận vulnClass, id phiên judge và diff của chính nó, **không bao giờ** thấy biến thể hay bằng chứng của judge.
- Tool: `load_skill`, `record_target_note` (bài học riêng target ghi vào `verifiedNotes` của architecture memory, tối đa 3/lần), `propose_skill_edit` (terminal, một đề xuất/lần, chỉ skill đã có, bắt buộc `groundedIn` theo OWASP/CWE). Cả hai tool ghi đều cần `redteam:skill:propose`.
- Đề xuất lưu ở `skill_versions`, trạng thái `proposed`. `GET /security/skill-versions`; `POST /security/skill-versions/:id/{approve,reject}` (engineer) tạo/quyết một activation request với người đề xuất là agent (§5.23). `load_skill` của hunter và Blue chỉ trả bản `approved` mới nhất của org (bản cũ thành `superseded`), nếu không có thì trả SKILL.md gốc. UI: mục "Skill updates" trên trang Approvals.
- Regression answer-key trước khi duyệt (design §10.2) **không có runner** từ khi xoá fixture: `startRegression` luôn kết thúc `error`, nên hiện không đề xuất nào duyệt được.

### 5.22 Advisory chain và VEX (`workflow/campaign/advisoryChain.ts`, `workflow/campaign/vex.service.ts`)

Design §6: không bao giờ "đây là một OSV, hãy tìm bug". Mỗi advisory ảnh hưởng một target đi qua 4 câu hỏi, dừng ở câu đầu tiên trả lời "không", và mỗi lối ra ghi **một** VEX statement cho cặp (target, advisory). Kết quả mới thay bản cũ và xoá lần duyệt cũ.

| Bước | Câu hỏi | Cách trả lời | Trả lời "không" → VEX |
| :- | :-- | :-- | :-- |
| 1 | Có cài không? | lockfile + so version (tất định) | `not_present` |
| 2 | Có gọi tới không? | `AdvisoryDigest` (Threat Intel Analyst, symbol kiểm tĩnh) + code graph, tìm đường entrypoint → symbol | `present_not_reachable` |
| 3 | Kích hoạt được không? | diff của commit vá upstream (OSV `references` loại FIX, chỉ GitHub, qua `boundedFetch`) + agent `advisory-analyst` (`submit_trigger_assessment`, cần `redteam:blackboard:write`). `triggerable:false` chỉ được chấp nhận khi có bằng chứng file:line; không chắc thì phải trả true | `reachable_not_triggerable` |
| 4 | Khai thác được không? | campaign `advisory-verify` chỉ trên các route reachable, trigger assessment nằm trong brief; arbiter-judge xác nhận | mở incident `cve` + VEX `exploitable` |

- Runtime không dựng được code graph (`runtime.language = other`, Maven/Packagist), không có sandbox, campaign không xác nhận được gì, hoặc lỗi → `under_investigation`. Hệ thống không bao giờ khẳng định âm tính khi chưa chứng minh. Lỗi được redact rồi nối vào bước cuối.
- Mỗi cặp (target, advisory) chỉ có một chain chạy tại một thời điểm (`campaign_running`). Watchdog coi cặp đã có VEX statement là "đã biết" nên không chạy lại. Mỗi chain bắt đầu được tính vào ngân sách của tick, disposition `campaign_started`.
- Token của `advisory-analyst` được ghi vào `CampaignUsageLedger`; chi phí chỉ gắn được vào incident khi có incident.
- API: `GET /security/vex?targetId=&status=`, `GET /security/vex/export` (tài liệu OpenVEX, author "AntFlow ShieldOps"), `POST /security/vex/:id/review` (org_admin, note được redact). Statement âm tính chưa duyệt được xuất ra OpenVEX là `under_investigation`; đã duyệt thì là `not_affected` kèm justification (`component_not_present`, `vulnerable_code_not_in_execute_path`, `vulnerable_code_cannot_be_controlled_by_adversary`).
- Frontend: panel "VEX statements" trên trang Advisory (duyệt, tải OpenVEX, xem chuỗi bằng chứng).

### 5.23 Governance cho engineer (`workflow/campaign/{suppression,playbookVersions.service,campaignSteering.service,campaignView.service,catalog.service}.ts`, `platform/governance/activationRequests.ts`, `platform/targets/rulesOfEngagement.*`, `platform/auth/members.service.ts`)

- **Vai trò:** `ENGINEER_ROLES = org_admin | security_engineer`. `org_admin` gán vai trò cho thành viên.
- **Activation request (four-eyes):** bảng `activation_requests` (kind `suppression_rule` / `skill_version` / `playbook_version`). Người đề xuất là người thì không tự quyết được; đề xuất của agent thì engineer bất kỳ quyết. Activator chạy **trước** khi đổi trạng thái (activator lỗi thì request vẫn `pending`); mỗi request chỉ dùng một lần. `GET /security/activation-requests`, `POST /security/activation-requests/:id/decide`.
- **Suppression rule:** target + vulnClass + METHOD tuỳ chọn + route pattern. Rule `active` loại candidate khớp trước khi judge. `GET /security/suppression-rules`, `POST /security/suppression-rules/:id/revoke`.
- **Rules of engagement** (design §10 row 2): `GET/PUT /security/targets/:id/rules-of-engagement` — in/out-of-scope route (`*`, `**`, `:param`, method tuỳ chọn), rate/phút cho cả repo, intensity (low 10 req/2 song song, standard 40/10, high 120/50 mỗi probe), tài khoản dự phòng (chỉ tên biến env trong `.env` đã vault). Áp cho mọi probe của campaign và judge.
- **Playbook versions:** §5.1 mục 2. `GET /security/playbooks` trả `activeVersion`, `versions`, markdown bản ship.
- **Steering:** `POST /security/campaigns/:id/{pause,resume,stop,hints}`, `POST /security/campaigns/:id/agents/:agent/stop`; `GET /security/campaigns` (toàn org), `GET /security/campaigns/:id` (agent runs, principals, hypotheses, judge sessions).
- **Chi phí theo agent:** `GET /security/campaigns/agent-costs` (team × agent × model; USD `null` khi model không có giá). Judge và run lỗi cũng được ghi.
- **Giới hạn tài nguyên (§14.9):** `ANTFLOW_MAX_CONCURRENT_SANDBOXES` (tối đa 2) cũng là trần system instance đang sống (exploration hoặc judge, mỗi instance một slot bất kể số member); `ANTFLOW_MAX_CONCURRENT_CAMPAIGNS` (mặc định 1); `ANTFLOW_CAMPAIGN_STEP_BUDGET` (mặc định 160).

## 6. State machines

Mọi chuyển trạng thái đều được kiểm tra ở backend. Chuyển không hợp lệ thì trả `409 INVALID_TRANSITION`. Bảng đầy đủ nằm trong code:

| Thực thể | File (từ `src/`) | Luồng chính |
| :-- | :-- | :-- |
| Incident | `workflow/incident/incidents.stateMachine.ts` | Mọi nguồn (`cve`/`audit`/`runtime`) dùng chung bảng: `received → triaging → exploiting → contained_remediating → (rolling_out ↔) → awaiting_approval / pr_opened → resolved`. Nhánh kết thúc: `not_affected`, `not_reachable`, `unsupported_runtime`, `not_exploitable`, `escalated`, `failed`, `cancelled` |
| Finding | cùng file | `confirmed → engaging → verified → (rolling_out → verified \| reverted) → published → merged`; `escalated`, `rejected` |
| Engagement round, Policy | cùng file | — |
| Rollout | `shield/rollouts/rollouts.stateMachine.ts` | `pending → starting → canary → passed \| rolled_back \| aborted` (cả ba đều là trạng thái cuối) |
| Containment action | `shield/containment/containment.service.ts` | `pending_approval → active → lifted \| expired`; `active → active` (gia hạn); `pending_approval → lifted` (bị từ chối) hoặc `expired` (approval quá 24h). Gỡ thường cần xác nhận deploy; gỡ khẩn cấp cần `emergency: true` |
| Audit run | `workflow/signals/audit/audits.schemas.ts` | `running → completed \| failed \| unsupported_runtime`; `trigger`: `manual` / `scheduled` |
| ApprovalRequest | `db/schema.ts` + publisher/containment | `pending → approved \| rejected \| expired`, `approved → consumed` (dùng một lần); gắn `incident_id`, `requested_by` = `system:publisher` / `system:containment` |

Sơ đồ dạng hình: [`docs/diagrams/p3-shield.md`](../docs/diagrams/p3-shield.md) §4, [`incident-states.svg`](../docs/diagrams/incident-states.svg), [`containment-states.svg`](../docs/diagrams/containment-states.svg), [`rollout-states.svg`](../docs/diagrams/rollout-states.svg).

Hai điều cần nhớ:

- `rolling_out` không đi thẳng tới `resolved`. Chỉ PR được người merge mới đưa incident tới `resolved` (test P-1).
- Rollout đã `rolled_back` thì không chạy lại được. Muốn thử lại phải tạo rollout mới với `diffSha256` mới.

---

## 7. Bản đồ thư mục và module

```
src/
├── server.ts              Đọc env, tạo container, mở API + gateway, xử lý tắt máy
├── app.ts                 Dựng Fastify API: correlation id, error handler, mount /api/v1
├── container.ts           ★ GỐC DI: nối mọi repo/service/job và lắp các step pipeline. Đọc file này đầu tiên.
├── api/
│   ├── router.ts          /api/v1
│   └── v1/                auth · integrations (.routes.ts) + security/ (incidents, targets-intel,
│                          defense-rollouts, governance, audits, campaigns, systems, fleet-graph,
│                          fleet-coordination, telemetry, watchdog)
│
├── workflow/              ★ KHI NÀO việc gì chạy — đọc workflow/README.md
│   ├── signals/
│   │   ├── intel/         Flow A: intel.service, osv, osvClient, osvWatchdog.job, lockfile, exposure,
│   │   │                  symbolVerifier, contextualRisk, threatWatchdog.service (+ threatPatternEngine, curatedBulletins)
│   │   ├── audit/         Flow B: audits.service (campaign trên system; run focused cho Flow C/watchdog),
│   │   │                  auditScheduler.job (10 phút)
│   │   └── runtime/       Flow C: trafficMonitor, anomalyHeuristics, behavioralDetectors, anomaly.job (2 phút),
│   │                      anomalyClusters.repository, hunt, telemetry.{service,schemas}
│   ├── campaign/          targetCampaign (driver + judge + exploration instance), advisoryChain, vex.*, systemScope,
│   │                      suppression, playbookVersions.service, campaignSteering/View/Usage, catalog.service,
│   │                      businessInvariants.*, skillImprovement.service, missedBugs.service
│   ├── incident/          incidents.{service,repository,schemas,stateMachine}, incidentMetrics, incidentDetailView
│   └── pipeline/          incidentPipeline (runner + publish), 03-campaign … 06-rollout.step.ts
│
├── workforce/             ★ Các agent và cách họ suy luận
│   ├── harness/           Lõi chung (file phẳng): agentHarness (runWorkerLoop), agentRuntime, agentPermissions
│   │                      (allowlist, HUMAN_GATED_SCOPES, trần theo team), tools.ts (tool cho LLM, kiểm scope +
│   │                      audit); dùng chung campaign + engagement: principals, exploitSubject
│   │   ├── definitions/   loader agent/playbook/skill markdown
│   │   ├── campaign/      campaignRunner (ngân sách chung, coverage, judge loop), cellCoverage, redLead, steering,
│   │   │                  campaignTools, systemInstance (+ slot §14.9), systemTools, campaign.repository,
│   │   │                  campaignBlackboard, campaignAgentRuns.repository, sandboxLifecycle
│   │   └── engagement/    blueTeam, patchBreaker, fixTargetSelection, engagementAgent, engagementRuntime,
│   │                      contextPack, incidentBlackboard, counterexampleRegistry
│   ├── skills/<id>/       skill pack markdown (YAML frontmatter), đọc qua harness/definitions/skills.ts
│   ├── agents/red/        red-lead, threat-modeler, surface-mapper, identity-provisioner, authz-prober,
│   │                      state-race-hunter, path-verifier, open-hunter, exploit-author,
│   │                      patch-breaker (stage: engagement), skill-improver
│   ├── agents/blue/       root-cause-analyst, patch-author, regression-writer, patch-strategy-improver,
│   │                      containment-reviewer
│   ├── agents/arbiter/    arbiter-judge, gatekeeper-reviewer
│   ├── agents/intel/      advisory-analyst, threat-intel-digest, anomaly-triage
│   ├── playbooks/         api1-bola, api2-broken-auth, api3-bopla, api5-bfla, api6-flow-race, open-hunt,
│   │                      advisory-verify, hypothesis-verify, cross-service-trust
│   ├── playbookRunner.ts  applies_when trên code graph + mở rộng matrix
│   └── roles/<area>/      code TypeScript điều khiển một nhóm agent (tên thư mục giữ từ trước):
│       ├── threat-intel-analyst/   threatIntel (threat-intel-digest)
│       ├── triage-hunt-analyst/    triage (anomaly-triage)
│       ├── arbiter/                judge (arbiter-judge session), verdictBoundary, judgeEvidence.repository, impactModel,
│       │                           patchVerification (§9 checks), engagementLoop, arbiter, scenarioRunner.mjs, variants/ (mutators)
│       ├── containment-officer/    containmentReview (containment-reviewer)
│       ├── patch-engineer/         changeClassifier, dependencyUpgrade
│       └── security-gatekeeper/    gatekeeperReview (gatekeeper-reviewer)
│
├── shield/                Bảo vệ lúc chạy (P3)
│   ├── gateway/           gatewayServer (Fastify riêng, :4330), gatewayControl (decide, recordOutcome),
│   │                      trafficSplit, ruleEngine, metricsWindow, piiMasker, requestExcerpt
│   ├── containment/       signature, containment.service (hook onProposed/onActivated), repository, containment.job (5s)
│   ├── rollouts/          rolloutGuard, rolloutEvaluator, rolloutController, rolloutProbes, rolloutTicker.job (1s)
│   └── deployment/        deploymentPort, localDockerDeployment
│
├── platform/              Quản trị AntFlow
│   ├── auth/              Đăng ký/đăng nhập, phiên, OAuth providers, organization.repository
│   ├── agents/            agentSettings.{repository,schemas,service}: model / effort trần / bật-tắt theo team
│   │                      và theo agent (org_admin), AgentDisabledError
│   ├── policies/          Autonomy Policy (ký, thu hồi)
│   ├── targets/           targets.repository, targetRegistry (antflow.target.json, git worktree), targetOnboarding,
│   │                      targetEnvVault, pipelineConfig, findingWorktreeResolver
│   ├── notifications/     outbox, dispatcher, outboxDispatcher.job (1s), channels/ (in-app, Slack)
│   └── fleet/             fleetGraph.service, fleetCoordination.service (phòng ban theo repo, điều phối liên dịch vụ)
│
├── integrations/
│   ├── github/            GitHub App, githubPublisher (Draft PR), prStatusPoller.job (60s)
│   └── llm/               Provider vault theo org, modelRegistry (fast/strong), costRecorder, describeProviderError
│
├── engine/                Năng lực kỹ thuật không mang nghiệp vụ
│   ├── code-graph/        Security graph (TS Compiler API / Python ast), fleetGraph, graphProjection, astContext
│   ├── sandbox/           dockerSandbox (DockerSandboxExecutor), targetImageBuilder
│   └── guardrails/        pathContainment, secretRedactor, dataBoundary
│
├── contracts/             incident.ts, types.ts: kiểu dữ liệu + Zod (incident, finding, trust report, rollout, manifest…)
├── core/
│   ├── config/            env.ts (parse env bằng Zod), paths.ts (resolveBackendSrcPath cho cả src/ và dist/)
│   ├── context.ts         RequestContext (orgId, actorId, correlationId)
│   ├── audit/             auditRepository.ts (audit_events chỉ ghi thêm)
│   ├── queue/             jobQueue.ts (≤ 2 song song), asyncSemaphore.ts
│   ├── errors/            AppError có kiểu + error handler
│   ├── http/              authGuard.ts (Bearer token, requireRoles), boundedFetch.ts (egress allowlist)
│   ├── security/          ScryptPasswordHasher, CryptoTokenGenerator, SystemClock, vaultCrypto
│   └── logging/           Log dạng dễ đọc khi dev
└── db/
    ├── schema.ts          Toàn bộ bảng Drizzle
    ├── client.ts          Kết nối SQLite, chạy migration, withTransaction
    └── migrations/        0001_schema.sql (bản gộp 2026-12-02; migration tiếp theo: 0002); chạy với foreign key tắt + `foreign_key_check` trước COMMIT
```

### Tool cho LLM (`workforce/harness/tools.ts`)

Agent chỉ nhận các tool nó khai trong markdown. Mỗi tool có scope (`TOOL_ACTION_SCOPES`) được kiểm khi gọi (`enforceAgentScope`): scope thuộc `HUMAN_GATED_SCOPES` hoặc vượt trần của team bị từ chối; mọi lần cho phép và từ chối đều ghi audit với actor `agent:<tên>`. Output được lọc secret.

| Tool | Làm gì |
| :-- | :-- |
| `query_code_graph`, `list_repo_tree`, `search_code`, `read_file_slice` | Đọc code trong phạm vi worktree và tra cứu đồ thị đơn repo / đa repo. Chế độ `fleet_*` có kiểm `orgId` + scope. `search_code` dùng `rg --json` với tham số truyền qua argv. |
| `run_in_sandbox` | Chạy lệnh trong Docker `--network=none` |
| `apply_worktree_patch` | Sửa file trong worktree của finding (không được sửa test có sẵn) |
| `submit_variants` | Red nộp exploit hoặc biến thể cho Arbiter |
| `get_context_pack` | Gói ngữ cảnh rút gọn cho Red/Blue |
| `submit_approval_gate` | Gửi yêu cầu duyệt (agent không tự duyệt được; hiện không agent nào khai tool này) |
| `propose_containment`, `query_traffic` | Đã định nghĩa sẵn cho chặn tạm và phân tích traffic, nhưng **chưa được pipeline dùng**. `containment-reviewer` và `anomaly-triage` chạy qua port riêng với một tool `emit_*` duy nhất (§5.14, §5.16). |

---

## 8. Đội agent theo team

Đội phản ứng 24/7 là các **agent markdown** trong `workforce/agents/<team>/*.md`, chia theo 4 team. Không còn `DigitalWorker`, JD, vòng đời, capability grant, `Assignment` hay `WorkSession` (spec `docs/plans/2026-12-02-agents-not-workers.md`). Mọi org dùng cùng bộ agent ship trong repo; người dùng không tạo hay xoá agent.

| Team | Agent | Vai trò trong code hiện tại |
| :-- | :-- | :-- |
| **intel** | `threat-intel-digest`, `advisory-analyst` | Bước 2 và 3 của advisory chain: chuẩn hoá advisory thành `AdvisoryDigest`, rồi đánh giá triggerable |
| **intel** | `anomaly-triage` | Flow C: quyết định cluster có đáng một campaign focused không |
| **red** | `red-lead`, `threat-modeler`, `surface-mapper`, các hunter, `identity-provisioner`, `skill-improver` | Mọi campaign; `patch-breaker` trong vòng engagement |
| **arbiter** | `arbiter-judge` | Phiên judge cho mọi candidate và mọi bản vá (§5.1, §5.3); verdict chỉ được nhận khi có trích dẫn |
| **arbiter** | `gatekeeper-reviewer` | Review diff sau ba check §9 (§5.17), chỉ hạ autonomy 2 → 3, không đổi kết quả chấm |
| **blue** | `root-cause-analyst`, `patch-author`, `regression-writer`, `patch-strategy-improver` | Vòng engagement: chọn repo vá, viết bản vá, test hồi quy |
| **blue** | `containment-reviewer` | Review rule đề xuất: tỉ lệ chặn nhầm (tất định) + lý giải (LLM) (§5.16). Rule vẫn được sinh **tất định** |

**Model và bật/tắt** (`platform/agents/agentSettings.service.ts`, `GET/PUT /security/agent-settings`, chỉ `org_admin`, có audit): thứ tự là agent override → mặc định của team → provider mặc định của org; `effort` cài đặt là **trần** cho `effort` khai trong frontmatter. Team hoặc agent bị tắt sinh `AgentDisabledError`: campaign ghi chú và bỏ qua agent đó, pipeline chuyển incident sang `escalated`, review trả về kết quả tất định, digest dùng `fallback_disabled`. Trang Playbooks & agents hiện model hiệu lực theo team; Settings cho chỉnh theo team và theo agent.

**Quyền** (`workforce/harness/agentPermissions.ts`) nằm trong code, không nằm trong dữ liệu:

- Agent chỉ nhận tool khai trong `tools:` (`assertToolsAllowlisted`).
- `HUMAN_GATED_SCOPES` (`scm:branch:push`, `scm:pr:create`, `governance:patch:apply`, `containment:action:apply`) không agent nào gọi được; chỉ chạy sau khi người duyệt `ApprovalRequest`.
- Trần theo team: red và arbiter không ghi worktree; intel không ghi worktree và không chạy sandbox.
- Kiểm lúc load definition (boot thất bại) và lúc gọi tool; audit cả cho phép lẫn từ chối với actor `agent:<tên>`.
- `deploy:*` không nằm trong bất kỳ scope nào của agent.

## 9. Background jobs

Tất cả job được khởi động trong `container.ts` và dừng khi tắt máy.

| Job | Chu kỳ | Làm gì |
| :-- | :-- | :-- |
| Incident pipeline (`jobQueue`) | theo sự kiện | Chạy step cho incident được enqueue (nhập advisory, rerun, canary pass) |
| `outboxDispatcher` | 1s | Gửi thông báo trong `notification_outbox` (tối đa 3 lần thử, có audit). Kênh in-app, và Slack nếu có `ANTFLOW_SLACK_WEBHOOK_URL`. |
| `prStatusPoller` | 60s | PR đã merge → `merged` / `resolved` (không gỡ chặn tạm) |
| `containmentJob` | 5s | Nhắc trước 2 giờ; chuyển rule/approval quá hạn sang `expired` |
| `rolloutTicker` | 1s | Gọi `tickAll()` để đánh giá mọi rollout đang chạy |
| `osvWatchdog` | 15 phút | Chỉ khi `ANTFLOW_WATCHDOG=1`. §5.13 |
| `anomalyJob` | 2 phút | Chỉ khi `ANTFLOW_ANOMALY=1`. §5.14 |
| `auditScheduler` | 10 phút | Luôn chạy, nhưng chỉ audit target có `auditSchedule` khác `off`. §5.18 |

---

## 10. HTTP API

Mọi route nằm dưới `/api/v1` và cần `Authorization: Bearer <token>`, trừ một số route auth. Body và query được parse bằng Zod. Response chứa dữ liệu nhạy cảm được lọc qua redactor.

| Nhóm | Route chính |
| :-- | :-- |
| `/auth` | `POST /sign-up`, `POST /sign-in`, `POST /sign-out`, `GET /me`, `GET /sessions`, `DELETE /sessions/:id`, `GET /providers`, `GET /oauth/:provider/start` + `/callback`, `POST /oauth/exchange`, `GET /status` |
| `/integrations` | GitHub: `GET /github/status`, `POST /github/install/start`, `GET /github/callback`, `GET /github/repos`, `DELETE /github`. LLM: `GET/POST /llm/providers`, `PATCH/DELETE /llm/providers/:id`, `GET /llm/providers/:id/models`, `POST /llm/providers/:id/test`, `GET /llm/available-models` |
| `/security` — target, advisory | `POST /targets/onboard`, `GET /targets`, `GET /targets/:id`, `GET/PUT /targets/:id/config`, `POST /targets/:id/prepare-sandbox`, `POST /targets/:id/resync`, `GET /targets/:id/deboard-check`, `DELETE /targets/:id`, `GET/POST /advisories`, `POST /advisories/lookup`, `GET /vex`, `GET /vex/export` (OpenVEX), `POST /vex/:id/review` (`org_admin`) |
| `/security` — đồ thị | `GET /fleet-graph`, `POST /fleet-graph/query`, `POST /fleet-graph/dispatch-plan`, `GET /targets/:id/code-graph` (L2, `<= 150` nút), `GET /targets/:id/code-snippet` (`<= 25` dòng chỉ đọc, đã redact) |
| `/security` — điều phối đa phòng ban | `GET /fleet/departments`, `GET /fleet/incidents`, `POST /fleet/incidents/dispatch`, `POST /fleet/incidents/:id/negotiate` (`proposal` / `ack` / `counter` / `agreed`, có kiểm tra thành viên và redact) |
| `/security` — code audit | `POST /audits` (`org_admin`; `{targetId \| systemId, auditScope, baseRef?}` → `{auditRunId, status}`, 409 nếu system đang chạy), `GET /audits?targetId=`, `GET /audits/:id`, `GET/POST /targets/:id/audit-schedule` (`org_admin`, `off\|nightly_diff\|weekly_full`) |
| `/security` — system | `GET /systems`, `GET /systems/:id`, `PUT /systems/overrides` (`org_admin`) |
| `/security` — campaign, red team | `GET /campaigns` (toàn org), `GET /campaigns/:id`, `GET /targets/:id/campaigns`, `POST /campaigns/:id/{pause,resume,stop,hints}`, `POST /campaigns/:id/agents/:agent/stop`, `GET /agent-costs`, `GET /agents`, `GET /playbooks`, `POST /playbooks/:id/versions`, `GET/PUT /targets/:id/rules-of-engagement`, `GET/POST /targets/:id/invariants`, `DELETE /invariants/:id`, `GET/POST /targets/:id/missed-bugs`, `GET/POST /incidents/:id/feedback`, `GET /skill-versions`, `POST /skill-versions/:id/{approve,reject,regression}`, `GET /activation-requests`, `POST /activation-requests/:id/decide`, `GET /suppression-rules`, `POST /suppression-rules/:id/revoke` (ghi: engineer) |
| `/security` — watchdog | `POST /watchdog/poll` (`org_admin`), `GET/PUT /watchdog/config`, `POST /watchdog/run-now`, `GET/POST /watchdog/bulletins`, `GET /watchdog/history`, `GET /watchdog/coverage` |
| `/security` — incident | `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/events` (SSE), `/cost`, `/metrics`, `POST /incidents/:id/close`, `/publish`, `/rerun` |
| `/security` — duyệt, thông báo | `GET /approvals`, `POST /approvals/:id/decision`, `GET /notifications`, `POST /notifications/:id/read` |
| `/security` — policy | `GET/POST /policies/autonomy`, `POST /policies/autonomy/:id/revoke` (alias `/policies/remediation`) |
| `/security` — chặn tạm | `GET /incidents/:id/containment`, `GET /containment/pending`, `POST /containment/:id/decision`, `POST /containment/:id/renew`, `POST /containment/:id/deployment`, `POST /containment/:id/lift` (`emergency` tuỳ chọn) |
| `/security` — canary, deployment | `GET /incidents/:id/rollouts`, `GET /rollouts/:id`, `POST /rollouts/:id/abort`, `POST /rollouts/:id/rollback`, `GET /targets/:id/deployment`, `POST /targets/:id/deployment/start` |
| `/security` — giám sát, telemetry | `GET /telemetry/dashboard?window=&targetId=`, `GET /monitoring/traffic`, `GET /monitoring/detections`, `GET /monitoring/anomalies`, `POST /monitoring/anomalies/:id/retriage`, `GET /runtime-status` |
| Gateway (cổng 4330) | `ANY /t/:orgId/:targetId/*` |

Các route thay đổi trạng thái quan trọng (ký/thu hồi policy, gỡ chặn tạm, audit, override system) yêu cầu role `org_admin`; route red-team kiểu ghi yêu cầu engineer (`org_admin` hoặc `security_engineer`). Các role hiện có: `org_admin`, `approver`, `security_engineer`, `member` (`GET/POST /auth/members`, `PATCH /auth/members/:id/roles`, `org_admin`).

---

## 11. Cơ sở dữ liệu

SQLite + Drizzle (`db/schema.ts`). Migration được viết tay trong `db/migrations/` và áp dụng theo thứ tự tên file:

- Hiện chỉ có `0001_schema.sql`: bản gộp ngày 2026-12-02 của chuỗi `0001_baseline` … `0018_agents_not_workers`. DB tạo từ chuỗi cũ bị từ chối khi khởi động, cần tạo lại.
- Không sửa migration đã áp dụng. Thay đổi mới thêm file `0002_*.sql`.
- DB được tạo bởi bộ migration cũ (trước baseline) sẽ bị **từ chối khi khởi động**, vì cầu nối `legacyUpgrade` đã bị gỡ. Cần tạo DB mới, hoặc dùng một bản AntFlow cũ hơn để nâng cấp trước.

Repository nào cũng lọc theo `orgId`.

| Nhóm | Bảng |
| :-- | :-- |
| Tổ chức, auth | `organizations`, `human_principals`, `auth_sessions`, `principal_identities`, `oauth_states`, `oauth_tickets` |
| Incident và quản trị | `runtime_events`, `approval_requests`, `work_artifacts` (đều gắn `incident_id`), `audit_events`, `agent_settings`, `canvas_graphs` |
| Tích hợp | `github_installations`, `github_install_states`, `llm_provider_configs` |
| Bảo mật (P1–P2) | `security_targets`, `security_advisories`, `security_incidents`, `security_findings`, `engagement_rounds`, `remediation_policies` (= Autonomy Policy), `notification_outbox`, `trust_reports`, `cost_records`, `bench_runs` |
| Shield (P3) | `rollouts`, `rollout_steps`, `containment_actions`, `detection_rules`, `traffic_events` |
| Nguồn tín hiệu (P4) | `audit_runs` (kèm chi phí Recon), `anomaly_clusters`; các cột `traffic_events.request_excerpt`, `security_targets.audit_schedule`, `trust_reports.advisory_review_json`. Review của Containment Officer nằm trong `containment_actions.lifecycle_json` (khoá `$.review`). |
| Watchdog (0003–0004) | `watchdog_configs`, `threat_bulletins`, `threat_hunt_runs` (0003); `watchdog_poll_runs`, `watchdog_advisory_assessments` (0004) |
| Red Team v2 (0005–0010) | `campaigns`, `campaign_events`, `business_invariants` (0005); `adversary_variants` (0006, không còn được dùng); `finding_feedback` (0007); `skill_versions` (0008); `missed_bug_reports` (0009); `vex_statements` (0010) |
| Red Team v2 hoàn thiện (0011–0015) | `system_overrides`, `campaign_agent_runs`, `judge_sessions`, `judge_requests` + cột system/entry/fix trên campaign và finding (0011); system trên `audit_runs` (0012); `trust_reports.judge_session_id` (0013); `target_rules_of_engagement`, `activation_requests`, `suppression_rules`, `playbook_versions`, `campaigns.control` / `stopped_agents_json`, `audit_runs.campaign_id` (0014); `anomaly_clusters.audit_run_id` (0015) |
| Agent-run lineage (0016) | `campaign_agent_runs` dựng lại: thêm `parent_run_id` (run `red-lead` đã spawn sub-agent), `finished_at` cho phép NULL (run đang mở) |
| Agents, not workers (0017–0018) | `agent_settings` (0017, chép model và trạng thái tạm dừng của worker cũ sang team/agent); dựng lại `security_incidents` (+ `event_sequence`), `runtime_events`, `approval_requests` (+ `requested_by`), `work_artifacts` quanh `incident_id`, bỏ `audit_events.worker_id`, `campaign_agent_runs.worker_id → team`, xoá `digital_workers`, `job_description_versions`, `worker_capability_grants`, `assignments`, `work_sessions`, `adversary_variants` (0018) |

---

## 12. Tính năng theo phase và những gì chưa xong

| Phase | Nội dung | Trạng thái |
| :-- | :-- | :-- |
| Nền tảng | Auth + OAuth, worker/JD/IAM, audit, SQLite | đã merge |
| P1 | Nhập advisory OSV, exposure, reachability, exploit trong sandbox, oracle đóng băng, worktree riêng mỗi finding, Draft PR có approval, PR poller, notification outbox | đã merge |
| P1.5 | Đội 8 worker cố định, tự tạo cho org mới, bỏ CRUD worker (đã thay bằng agent theo team, 2026-12-02) | đã merge (#2) |
| P2 | Red ↔ Blue, Trust Gate G1–G7, change class + autonomy level, Bad Patch Bench, nâng dependency tất định, context pack, ghi chi phí LLM | đã merge (#3) |
| P3 | Shield Gateway, chặn tạm có người duyệt, deployment Docker, canary staging + rollback, Autonomy Policy, M1/M2/M3/M6, giám sát traffic, demo slow-fix, vòng đời chặn tạm (gia hạn, xác nhận deploy, gỡ thường/khẩn cấp, nhắc hết hạn) | đã merge (#5) |
| Fleet Graph | Đồ thị tri thức đa repo L1 (TS + Python, `HTTP`/`Kafka`/`MQ`/`gRPC`), cô lập theo `orgId`, `sourceRoots` cho code graph và ChangeClassifier | đã merge (#6) |
| Multi-Department | `fleetCoordination.service`: phòng ban 8 worker theo từng repo + `Fleet Command`, điều phối sự cố liên dịch vụ, kênh thương lượng có kiểm tra thành viên và redact | đã merge (#8) |
| 2-Tier Graph | Chiếu đồ thị L2 (`<= 150` nút, `<= 300` cạnh), xem `<= 25` dòng code chỉ đọc đã redact | đã merge (#9) |
| P4 | Ba nguồn tín hiệu, `ExploitSubject` chung, held-out G3 động, excerpt đã che ngoài đường xử lý request, Hunt 30 ngày, Containment Officer review, Security Gatekeeper review, Slack qua `boundedFetch`, lockfile PyPI/Composer/Maven, `/runtime-status` | đã merge (#11) |
| Telemetry | `GET /security/telemetry/dashboard`: M1–M8, chuỗi traffic, phễu 3 nguồn, chi phí 8 agent, `liveFeed` qua `SecretRedactor` | đã merge (#12) |
| Contextual Watchdog v2 | Lockfile graph `prod`/`dev_only`, xếp hạng theo ảnh hưởng, bản tin mối đe doạ, `/watchdog/*`, migration 0003–0004 | đã merge (#30) |
| Tổ chức lại `src/` | Layout theo luồng (`workflow/`, `workforce/`, `shield/`, `platform/`), gỡ `legacyUpgrade` | đã merge (`c3200a7`) |
| Red Team v2 | Campaign markdown agent/playbook, advisory chain + VEX, hệ thống nhiều service (§14), arbiter-judge thay differential oracle, 3 check §9 thay Trust Gate, fix target, ngân sách chung, steering, RoE, vai trò engineer, four-eyes activation, suppression, playbook versions, campaign focused cho Flow C, target T2, UI Campaigns/Playbooks | PR #42, chờ E2E |

**Những phần chưa xong hoặc chưa được nối vào hệ thống** (cần biết để tránh hiểu nhầm):

1. **Happy path P3 chưa chạy end-to-end**: canary `passed` → Draft PR có mục canary → người merge → `resolved` → người xác nhận deploy → gỡ chặn tạm. Code đã có. Vòng đời chặn tạm đã có test và đã được chạy thử trên trình duyệt với dữ liệu demo (`docs/pr-evidence/shield-lifecycle/`), nhưng chưa chạy với GitHub và môi trường deploy thật.
2. Tool `propose_containment` và `query_traffic` đã có định nghĩa nhưng chưa được dùng. Containment Officer chỉ **review**, không tự chọn hành động `disable_route` / `rate_limit`.
3. Thông báo có in-app và Slack (một webhook cho cả server, không cấu hình được theo org). Chưa có email.
4. **P4 đã được chạy thử trên một stack tách biệt (2026-11-25)**, gồm Flow A với `api.osv.dev` + chống trùng, Flow B, Flow C + triage + Hunt, Containment Officer, Security Gatekeeper, và UI qua Playwright. Hai phần chưa kiểm thử với dịch vụ thật:
   - Webhook `hooks.slack.com` thật: hiện chỉ có test cho bất biến về URL và redact.
   - Mốc 02:00 giờ thật của `auditScheduler`: hiện chỉ có unit test `dueAudit` và route test.
5. **Composer / Maven** chỉ có exposure (khớp version). Chưa có code graph cho PHP/Java; repo như vậy chỉ được campaign (tier T2) khi khai `language: other` + `sandboxBuild.baseImage`, nếu không advisory chain dừng ở `under_investigation`. `pom.xml` chỉ đọc version literal, không giải `${property}` và không đọc BOM/parent. Version PEP 440 có pre/post release thì báo lỗi.
6. Flow C phụ thuộc vào traffic đi qua gateway. Giờ chạy audit theo lịch là giờ server, không theo múi giờ của org.
7. Adapter `local_docker` không chặn được egress của container khi publish port. Giới hạn này đã được ghi trong threat model; fixture không gọi mạng ra ngoài.
8. Gateway chạy chung process với API. Đây là lựa chọn có chủ ý, để rollback chỉ là một lệnh ghi bộ nhớ. Hệ quả là khi backend restart, trạng thái route/weight bị mất; chỉ rule chặn được `restore()` từ DB.
9. `npm start` (chạy từ `dist/`) chưa dùng được (§2).
10. Chiều import giữa các tầng (§3.2) chỉ là quy ước. Chưa có lint rule hay test nào kiểm tra tự động.
11. **Red Team v2 chưa chạy E2E với LLM thật** sau các phase 5–7: judge, ngân sách chung, steering, campaign focused, T2 mới có unit/invariant test.
12. Regression cho phiên bản skill vẫn không có runner (`startRegression` luôn `error`), nên phiên bản skill không kích hoạt được; phiên bản playbook ghi regression `not_available` và chỉ cần four-eyes.
13. Bằng chứng cell theo ngữ cảnh foreign chỉ là ngưỡng sàn (≥ 2 principal trong campaign), không chứng minh đúng object của người khác đã bị đụng tới; ghi chú của hunter và judge gánh phần còn lại.
14. Agent run được ghi lúc bắt đầu (`finished_at` NULL) và đóng khi kết thúc, nên cây agent trên UI thấy run đang chạy. Dừng một agent vẫn chỉ áp cho bước tiếp theo của nó qua steering gate. Run còn mở bị đóng là `interrupted` khi campaign kết thúc hoặc khi backend khởi động lại.

---

## 13. Bất biến bảo mật

Các bất biến dưới đây được đặt trong code (service, repository, test), không dựa vào prompt hay UI. Mỗi bất biến chỉ đúng trong phạm vi các đường code đã liệt kê; thêm đường code mới thì cần kiểm tra lại.

- **Phân quyền ở backend:** `orgId`, actor và `accountableHumanId` được kiểm trong service/repository.
- **Secret:** API key, PAT, cookie được thiết kế để không xuất hiện trong state trình duyệt, response, log, runtime event, audit payload hay output tool trả cho LLM. Cụ thể:
  - Env của tiến trình con được lọc qua `buildSafeChildEnv()`.
  - Output được lọc qua `SecretRedactor`.
  - Container deployment không nhận env chứa secret.
  - Redactor dựa trên mẫu đã biết, nên một định dạng secret lạ vẫn có thể lọt qua.
- **Sandbox:** `--network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:noexec --memory=512m --cpus=1 --pids-limit=128 --user=65534`, timeout ≤ 20s, tối đa 2 sandbox song song.
- **Đường dẫn và git:**
  - `pathContainment.ts` dùng `realpath` và chặn `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*` và thư mục bench.
  - Git chạy với `core.hooksPath=/dev/null`, `core.fsmonitor=false`, `submodule.recurse=false`.
  - URL bị chặn SSRF: dải IP private và scheme `file:`.
- **LLM không tự xác nhận mình:** chỉ arbiter-judge được xác nhận exploit hoặc bản vá, và code (`verdictBoundary.ts`) hạ mọi verdict không trích dẫn được request do chính phiên đó ghi (PoC replay + control). Test, toàn vẹn diff, change class và autonomy level là code tất định; Red/Blue chỉ đề xuất.
- **Con người giữ hai quyền ảnh hưởng tới người dùng thật:** bật chặn traffic (approval `gateway_containment`) và đưa code lên production (merge PR). Code không có hành động merge, deploy hay promote.
- **Rollback và merge PR không gỡ chặn tạm.** Policy đã ký không tự bật rule. Gỡ rule luôn cần một `org_admin`, kèm xác nhận deploy hoặc lý do khẩn cấp.
- **`resolved` nghĩa là PR đã merge, không có nghĩa là bản vá đã chạy trên production.** Trạng thái chặn tạm và trạng thái deploy được theo dõi riêng trên rule.
- **Publish đúng bản đã chấm:** `diffSha256` được kiểm lại trước canary và trước publish (G7, chống TOCTOU); approval chỉ dùng được một lần.

---

## 14. Test

- Test nằm cạnh code (`*.test.ts`) và chạy bằng `npm test`. Tại `7f5f3cd` (Red Team v2): 98 file, 605 test, tất cả pass.
- Quy ước của dự án là chỉ viết test cho **bất biến** và logic quan trọng. P3 có các test P-1…P-6:
  - **P-1** state machine incident/rollout;
  - **P-2** `evaluateStep`;
  - **P-3** quy tắc bật/gỡ/hết hạn chặn tạm;
  - **P-4** `assertRolloutAllowed`;
  - **P-5** chia traffic sticky và probe token;
  - **P-6** rule signature chặn exploit nhưng không chặn chuỗi hợp lệ có hình thức giống.
- P4 có các test I-1…I-9:
  - **I-1** `ExploitSubject` cho giả thuyết, held-out động (`workforce/harness/exploitSubject.test.ts`);
  - **I-2** request song song + response probe (`workforce/roles/arbiter/arbiter.test.ts`);
  - **I-3** watchdog không mở trùng, lockfile PyPI/Composer/Maven, `unsupported_runtime` hợp lệ (`workflow/signals/intel/watchdog.test.ts`);
  - **I-4** egress OSV (`osvClient.test.ts`);
  - **I-5** Gatekeeper chỉ hạ autonomy (`gatekeeperReview.test.ts`);
  - **I-6** Hunt dùng cùng matcher với gateway, excerpt không chứa secret/PII (`hunt.test.ts`);
  - **I-7** review không đổi rule/trạng thái (`containmentReview.test.ts`);
  - **I-8** một cluster → tối đa một incident runtime (`anomalyHeuristics.test.ts`);
  - **I-9** Slack chỉ gửi tới `hooks.slack.com`, không lộ URL (`slackChannel.test.ts`).
- Red Team v2 có test bất biến cho: chỉ đóng `closed_clean` khi mọi cell có bằng chứng đúng ngữ cảnh và không còn candidate chưa giải quyết (`campaignRunner.test.ts`, `systemCampaign.test.ts`); ngân sách step chung cho cả cây agent; slot sandbox cho mỗi system instance (`systemInstance.test.ts`); judge chỉ có tool judge, verdict thiếu trích dẫn bị hạ, mọi tool đi qua IAM gate (`judge.test.ts`); four-eyes activation và suppression (`suppression.test.ts`); playbook versions (`playbookVersions.test.ts`); campaign focused (`focusedCampaign.test.ts`).
- Judge không thấy blackboard hay ghi chú của Red (test `judge.test.ts`: chỉ giữ tool judge, task chỉ dựng từ claim); mọi tool của judge đi qua kiểm scope lúc chạy (`enforceAgentScope`).
- Test cần Docker hoặc LLM thật được bỏ qua, hoặc được giả lập qua port inject. Vì vậy `npm test` pass không có nghĩa là luồng với Docker và LLM thật đã chạy đúng.

---

## 15. Lộ trình đọc code

Đọc theo thứ tự sau để không bị ngợp (đường dẫn tính từ `src/`):

1. `server.ts` → `container.ts`: xem thành phần nào được tạo và nối với thành phần nào.
2. `workflow/README.md`: bản đồ pipeline và các team agent.
3. `contracts/incident.ts`: các kiểu dữ liệu chính (incident, finding, trust report, rollout, policy).
4. `workflow/incident/incidents.stateMachine.ts`: các trạng thái hợp lệ.
5. `workflow/pipeline/incidentPipeline.ts`, rồi `workflow/campaign/advisoryChain.ts` (luồng CVE trước khi có incident), sau đó lần lượt `03-campaign.step.ts` (đọc kèm `workflow/campaign/targetCampaign.ts`) → `04-contain.step.ts` → `05-engagement.step.ts` → `06-rollout.step.ts` → `integrations/github/githubPublisher.ts`. Trước `05-engagement.step.ts`, đọc `workforce/roles/arbiter/engagementLoop.ts`.
6. Thuật toán thuần (dễ đọc, có test đi kèm):
   - `workforce/roles/arbiter/patchVerification.ts` (`verdictFromChecks`), `verdictBoundary.ts` (`enforceVerdictBoundary`);
   - `workforce/harness/campaign/cellCoverage.ts` (`checkCellEvidence`);
   - `workforce/roles/patch-engineer/changeClassifier.ts` (`decideAutonomyLevel`);
   - `shield/rollouts/rolloutEvaluator.ts`, `shield/rollouts/rolloutGuard.ts`;
   - `shield/gateway/trafficSplit.ts`, `shield/containment/signature.ts`.
7. Gateway: `shield/gateway/gatewayServer.ts` → `shield/gateway/gatewayControl.ts` (`decide`, `recordOutcome`).
8. Bảo mật: `engine/guardrails/*`, `engine/sandbox/dockerSandbox.ts`, `workforce/harness/agentPermissions.ts`, `core/http/boundedFetch.ts`.
9. Agent và harness: `workforce/agents/<team>/*.md` → `workforce/harness/definitions/agents.ts` → `workforce/harness/agentHarness.ts` → `workforce/harness/tools.ts` → `workforce/harness/exploitSubject.ts`.
10. Ba nguồn tín hiệu:
    - Flow A: `workflow/signals/intel/osvWatchdog.job.ts`.
    - Flow B: `workflow/signals/audit/audits.service.ts`.
    - Flow C: `workflow/signals/runtime/anomalyHeuristics.ts` (`decideClusterAction`) → `anomaly.job.ts` → `hunt.ts`.
    - Hai review chạy sau: `workforce/roles/containment-officer/containmentReview.ts` → `workforce/roles/security-gatekeeper/gatekeeperReview.ts`.

Mẹo: hầu hết các file quan trọng có comment `/** … */` ở đầu hàm chính để giải thích lý do thiết kế. Nên đọc comment đó trước khi đọc thân hàm.
