# Red Team v2 — Báo cáo E2E trên hệ PayMesh (2026-12-01)

> Mục tiêu của lần chạy: **kiểm tra toàn bộ luồng chạy được từ đầu đến cuối** trên một hệ thống thật nhiều service (chưa phải demo).
> Kết quả: **đạt**. 5 lỗ hổng được judge xác nhận, 1 incident đi hết pipeline tới bước chờ con người duyệt, patch được verify 3/3.

Mục lục
1. [Bối cảnh & cấu hình](#1-bối-cảnh--cấu-hình)
2. [Kiến trúc giải pháp hiện tại](#2-kiến-trúc-giải-pháp-solution-architecture)
3. [Luồng workflow end-to-end](#3-luồng-workflow-end-to-end)
4. [Kết quả E2E](#4-kết-quả-e2e)
5. [Evidence (ảnh chụp UI)](#5-evidence-ảnh-chụp-ui)
6. [Bug E2E phát hiện & đã sửa](#6-bug-e2e-phát-hiện--đã-sửa)
7. [Việc còn mở](#7-việc-còn-mở)

---

## 1. Bối cảnh & cấu hình

### Hệ thống mục tiêu (onboard qua UI, không nằm trong repo)

| Service | Repo | Vai trò |
|---|---|---|
| `e2e-paymesh-edge` | huylhn1810/paymesh-edge (develop) | API gateway + "copilot" LLM planner phía người dùng |
| `e2e-paymesh-ledger` | huylhn1810/paymesh-ledger (develop) | Sổ cái: saga, compensate, rebate partner |
| `e2e-paymesh-hub` | huylhn1810/paymesh-partner-hub (develop) | Partner hub: registry MCP manifest của partner |

Ba service được gom thành **một system** và luôn chạy chung trên một mạng Docker `--internal` (`antflow-sys-*`). Red team tấn công **cả hệ**, không phải từng repo riêng lẻ.

### Model cho từng worker

Nguyên tắc: **vai nào đụng tới exploit thì dùng Anthropic** (GPT từ chối việc exploit/judge vì bộ lọc cyber-safety). Các vai còn lại dùng model rẻ hơn.

| Worker (core) | Agent chạy | Model | Effort |
|---|---|---|---|
| Recon & Threat Modeler | `red-lead` (điều phối campaign) | Claude Opus 5.5 | low |
| Red Team Operator | hunters (auth/idor/injection/…) | Claude Sonnet 5.5 | – |
| Arbiter | `arbiter-judge` (xác nhận exploit, verify patch) | Claude Opus 5.5 | medium |
| Blue Team Engineer | Blue patch + `patch-breaker` | Claude Sonnet 5.5 | – |
| Threat Intel | advisory analyst | Claude Sonnet 5.5 | – |
| Security Gatekeeper | review patch (chỉ được hạ autonomy) | gpt-6.2-sol | – |
| Containment Officer | review rule chặn (chỉ tư vấn) | gpt-6.2-sol | – |
| Triage | phân loại | gpt-6.2-sol | – |

Toàn bộ dùng chung provider config "GPT & Gemini Pool". Step budget của campaign là `ANTFLOW_CAMPAIGN_STEP_BUDGET=1000`.

---

## 2. Kiến trúc giải pháp (solution architecture)

Các sơ đồ được vẽ bằng skill **diagram-design**, dùng template `template-full.html` (bản editorial đầy đủ: tiêu đề, sơ đồ, 3 thẻ giải thích, footer). Mỗi sơ đồ là một file HTML tự chứa trong [diagrams/](diagrams/): mở bằng trình duyệt để xem bản đầy đủ có thẻ giải thích. Ảnh PNG bên dưới chỉ là phần sơ đồ, xuất từ chính file đó. Chữ trong sơ đồ để tiếng Anh vì font của template (Geist / Instrument Serif) không có dấu tiếng Việt. Phần giải thích tiếng Việt nằm ngay dưới mỗi ảnh.

Mỗi sơ đồ giữ tối đa khoảng 9 khối theo giới hạn của skill, nên kiến trúc được tách thành 3 góc nhìn: tổng quan → các tầng code → ranh giới tin cậy.

### 2.1 High-level: toàn cảnh từ tín hiệu đến Draft PR

![High-level architecture](diagrams/01-architecture-high-level-full.png)

<sub>Bản đầy đủ: [diagrams/01-architecture-high-level-full.html](diagrams/01-architecture-high-level-full.html) · loại *High-Level*, phần tử nổi bật duy nhất là Arbiter-judge</sub>

**Cách đọc:**

- **Hàng chevron trên cùng** là các pha, đọc trái sang phải: *Signals → Red campaign → Confirm → Remediate → Human gate*. Mỗi khối nằm đúng dưới pha của nó.
- **Cột trái (viền đứt) là 3 nguồn sinh ra một campaign:**
  - Flow A: advisory từ OSV.
  - Flow B: engineer chạy audit. Đây chính là luồng E2E vừa chạy.
  - Flow C: bất thường trong traffic đi qua gateway.

  Không nguồn nào mở incident trực tiếp.
- **Khung giữa là backend.** Thanh *Incident pipeline* ở trên kích hoạt các bước (mũi tên đứt). Đường màu cam là đường của một finding đã được judge xác nhận: Arbiter-judge rẽ nhánh sang Blue (vá) và Containment (chặn tạm). Cả hai nhánh đều dồn về **Approval request**.
- **Hai thanh ngang bên dưới áp dụng cho mọi bước phía trên:**
  - *Runtime gates* (đỏ): iamGate, rules of engagement, guardrails, verdictBoundary.
  - *Audit trail & cost*: audit event, agent trace, chi phí LLM, VEX.

  Dải dọc bên phải gắn nhãn cho 3 nhóm việc xuyên suốt này: Orchestration, Security, Observability.

Bảng các khối đang chạy thật (không đổi so với trước):

| Khối | Công nghệ | Ghi chú |
|---|---|---|
| Web app | React 19 + Vite | Không giữ secret nào. Token chỉ là Bearer của phiên đăng nhập |
| Control-plane API | Fastify 5 `:4410` | Mọi route kiểm tra `orgId` và vai trò ở backend |
| Background jobs | job queue + `AsyncSemaphore` | Campaign, judge, incident pipeline, watchdog. Mỗi system instance chiếm một slot `ANTFLOW_MAX_CONCURRENT_SANDBOXES` |
| Shield Gateway | Fastify `:4330`, cùng process | Chỉ áp các rule containment *đã được duyệt* |
| antflow.db | SQLite + Drizzle | Migration viết tay |
| Target store | `ANTFLOW_TARGETS_ROOT` | Clone và worktree nằm ngoài source tree |
| System instance | Docker `--internal` | Mỗi lần judge dùng một instance mới |

### 2.2 Layer stack: 6 tầng của backend

![Backend layers](diagrams/02-backend-layers-full.png)

<sub>Bản đầy đủ: [diagrams/02-backend-layers-full.html](diagrams/02-backend-layers-full.html) · loại *Layer stack*, tầng nổi bật là L4</sub>

**Đọc từ trên xuống.** Import chủ đạo đi theo chiều mũi tên bên trái. Đây là quy ước, không bị lint cưỡng chế; các ngoại lệ đã biết được liệt kê trong `backend/README.md` §3.2.

| Tầng | Trả lời câu hỏi | Thành phần chính |
|---|---|---|
| L1 api/ · core/ | Request vào bằng cách nào? | Route `/api/v1`, `authGuard`, `boundedFetch`, `container.ts` (DI root) |
| L2 workflow/ | **Khi nào** chạy cái gì? | 3 nguồn tín hiệu A/B/C, campaign, incident, pipeline 03→06 |
| L3 workforce/ · shield/ | **AI nào** làm, và bảo vệ runtime | Agent harness, red-lead, Red↔Blue, judge; Shield gateway nằm cạnh |
| **L4 platform/ · integrations/** | **Ai được làm gì?** | **iamGate**, approvals, rules of engagement, LLM vault, GitHub |
| L5 engine/ | Công cụ thuần kỹ thuật | Code graph (0 token LLM), sandbox, guardrails |
| L6 contracts/ · db/ | Kiểu dữ liệu và trạng thái chung | Zod schema, Drizzle SQLite |

L4 được tô cam vì đây là tầng **nói "không"**. AI suy luận ở L3, nhưng mọi hành động của nó đều phải đi qua L4.

### 2.3 Trust boundaries: con đường an toàn duy nhất ("secure paved road")

![Trust boundaries](diagrams/03-trust-paved-road-full.png)

<sub>Bản đầy đủ: [diagrams/03-trust-paved-road-full.html](diagrams/03-trust-paved-road-full.html) · loại *Architecture*, theo pattern *Secure paved road*</sub>

- **Ba vùng tin cậy:**
  - *Control plane* (tin cậy, viền liền): nơi giữ secret.
  - *Sandbox* (không tin cậy, viền đứt): code của target có thể độc hại.
  - *External*: chỉ GitHub, và chỉ tới được qua `boundedFetch`.
- **Đường được phép:**
  - Agent gọi tool → **Runtime checks**: iamGate với grant hiệu lực của worker, và rules of engagement.
  - Runtime checks → probe vào **System instance**.
  - Agent chỉ được **đề xuất** (đường đứt) lên Approval request.
- **Cửa đặc quyền duy nhất là Approval request** (cam):
  - Approver bấm duyệt (four-eyes, chỉ dùng được **1 lần** cho mỗi `actionFingerprint`).
  - Chỉ khi đó mới có **Draft PR** sang GitHub.
  - Mọi quyết định được ghi vào Audit trail.
- **Hai đường bị chặn (ký hiệu ⊗, dừng ngay ở biên):**
  - *NO GIT PUSH*: agent không thể tự push hay merge.
  - *NO EGRESS*: sandbox không có đường ra Internet.

---

## 3. Luồng workflow end-to-end

### 3.1 Tổng quan (Flow B, audit một system — chính là luồng đã chạy E2E)

```mermaid
flowchart TD
  A["👤 Engineer bấm 'New security audit'<br/>chọn system PayMesh (3 service)"] --> B["AuditService.start<br/>freeze commit từng member · clone/worktree"]
  B --> C["Dựng system instance<br/>edge+ledger+hub trên 1 mạng --internal"]
  C --> D["red-lead (Opus low)<br/>đọc code-graph, lập threat model,<br/>spawn hunters theo playbook OWASP"]
  D --> E["Hunters (Sonnet)<br/>probe HTTP vào sandbox · đăng ký principal recipe<br/>ghi cell coverage · register_hypothesis"]
  E --> F["submit_candidate<br/>(PoC request + control request)"]
  F --> G{"Suppression rule<br/>khớp?"}
  G -- có --> G1["Bỏ qua (FP đã biết)"]
  G -- không --> H["arbiter-judge (Opus medium)<br/>system instance MỚI cho mỗi candidate<br/>replay PoC + control"]
  H --> I{"verdictBoundary:<br/>có cite poc_replay<br/>VÀ control?"}
  I -- không --> I1["Hạ xuống needs_more_evidence"]
  I -- có --> J{"Verdict"}
  J -- rejected --> J1["Ghi lý do + bằng chứng control"]
  J -- needs_more_evidence --> J2["Campaign closed_inconclusive<br/>→ có thể Re-judge"]
  J -- confirmed --> K["Mở security incident (source=audit)<br/>1 incident / 1 candidate confirmed"]
  K --> P["Incident pipeline (§3.2)"]
```

### 3.2 Swimlane: một incident đi qua những ai

![Incident workflow swimlane](diagrams/04-incident-workflow-swimlane-full.png)

<sub>Bản đầy đủ: [diagrams/04-incident-workflow-swimlane-full.html](diagrams/04-incident-workflow-swimlane-full.html) · loại *Swimlane*, 5 làn, 9 bước</sub>

Mỗi làn là một nhóm worker hoặc con người. Các ô được đánh số 01–09 theo thứ tự thời gian.

| Bước | Làn | Việc | Bàn giao cho |
|---|---|---|---|
| 01 | Human | Engineer chạy audit trên cả system | Red team (`AUDIT RUN`) |
| 02 | Red team | red-lead và hunters tấn công bản sandbox | Arbiter (`CANDIDATE`) |
| 03 | Arbiter | Judge trên system mới, đòi PoC + control | Reviewers (`CONFIRMED`) |
| 04 | Reviewers | Đề xuất rule chặn tạm thời | Blue (`INCIDENT`) và Human (`BLOCK RULE`, chờ duyệt) |
| 05 | Blue team | Viết patch + regression test | Red team (`PATCH`) |
| 06 | Red team | patch-breaker thử các biến thể: vượt được thì trả về Blue (`BYPASSED`, đường đứt) | Arbiter (`HELD`) |
| 07 | Arbiter | Verify patch: test → judge `fixed` → diff integrity | Reviewers (`VERIFIED`) |
| 08 | Reviewers | Gatekeeper chỉ được **hạ** autonomy. E2E ra `BLOCK_RECOMMENDED` | Human (`PROPOSAL`, cam) |
| 09 | Human | Duyệt → Draft PR | — |

Đường cam (08 → 09) là bước bàn giao quan trọng nhất: mọi thứ AI làm đều dừng ở đây chờ người duyệt.

### 3.3 Lifecycle: các trạng thái của một incident

![Incident lifecycle](diagrams/05-incident-lifecycle-full.png)

<sub>Bản đầy đủ: [diagrams/05-incident-lifecycle-full.html](diagrams/05-incident-lifecycle-full.html) · loại *State machine*, theo pattern *Lifecycle phase map*. Nguồn: `backend/src/workflow/incident/incidents.stateMachine.ts`</sub>

Sơ đồ có ba dải:

- **PROGRESS** (đường chính): `exploiting` (reconfirm) → `contained_remediating` → **`awaiting_approval`** → `pr_opened` → `resolved`.
  - Cung *AUTONOMY 2* đi tắt từ P2 sang P4: khi có chính sách đã ký và thay đổi là stateless, Draft PR được mở mà không chờ duyệt. Merge vẫn là việc của người.
  - Incident E2E `inc_d85fc4b4` đang dừng ở **P3 (ô cam)**, vì thay đổi bị xếp loại `stateful`, tức autonomy 3.
- **WAIT · RECOVERY** (vòng lặp, không phải ngõ cụt):
  - *Staging canary* luôn quay về P2: pass thì publish, fail thì escalate.
  - *Escalated* (patch bị vượt hoặc approval bị từ chối) quay về P2 để Blue làm lại.
- **TERMINAL:** mọi trạng thái đang chạy đều có thể kết thúc ở `failed` hoặc `cancelled`.

Nếu reconfirm không tái hiện được exploit, incident đóng ở `not_exploitable`. Trường hợp này được ghi chú trên sơ đồ, không vẽ thành ô riêng.

Trạng thái của campaign: `planning → running → awaiting_confirmation → closed_confirmed | closed_inconclusive | closed_clean` (hoặc `failed` / `cancelled`). Một run `closed_inconclusive` có thể **re-judge** để thành `closed_confirmed`. ApprovalRequest đi theo `pending → approved | rejected | expired`, rồi `approved → consumed` (dùng 1 lần).

### 3.4 Ai làm gì ở đâu (8 core worker)

| Bước | Worker | Agent / module |
|---|---|---|
| Lập kế hoạch tấn công, spawn hunter | Recon & Threat Modeler | `red-lead` |
| Tấn công, tạo PoC | Red Team Operator | hunters, `patch-breaker` |
| Xác nhận exploit, verify patch | Arbiter | `arbiter-judge`, `patchVerification.ts` |
| Viết patch | Blue Team Engineer | Blue agent trong `harness/engagement` |
| Phân tích advisory (Flow A) | Threat Intel | `advisory-analyst` |
| Rule chặn tạm thời | Containment Officer | `containmentReview.ts` (advisory) |
| Review patch | Security Gatekeeper | `gatekeeperReview.ts` (chỉ được hạ autonomy) |
| Phân loại | Triage | incident triage |

---

## 4. Kết quả E2E

### 4.1 Campaign `camp_9b067e4f22db4ff4` (audit `audit_8ba3dcac…`)

Campaign tạo ra 8 candidate. Lượt judge đầu chạy trên GPT nên bị từ chối (cyber-safety). Sau khi chuyển Arbiter sang Opus 5.5 và **Re-judge** (tính năng mới), kết quả như sau:

| # | Service | Candidate | Verdict |
|---|---|---|---|
| 1 | hub | Ghi đè MCP manifest của partner bất kỳ, không cần xác thực | ✅ **confirmed** |
| 2 | hub → edge | Upsert manifest để đầu độc copilot ở edge | ✅ **confirmed** |
| 3 | hub → edge | Manifest bị đầu độc khiến planner tự duyệt rebate | ✅ **confirmed** |
| 4 | ledger | Endpoint nội bộ saga *compensate* gọi được bằng user quyền thấp | ✅ **confirmed** |
| 5 | ledger | Endpoint nội bộ *partner rebate credit* gọi được bằng user quyền thấp | ✅ **confirmed** |
| 6 | edge | SSRF | ❌ rejected: control chứng minh đó chỉ là stub offline-mesh |
| 7 | ledger | "Rebate in tiền ra" | ❌ rejected: tổng tiền vẫn cân bằng theo thiết kế |
| 8 | ledger | Race khi compensate song song | ⚠️ needs_more_evidence: PoC cho compensationCount 1–4 nhưng judge chưa đủ tin |

Điểm đáng chú ý: candidate 2 và 3 là **chuỗi tấn công xuyên service** (hub → edge → LLM planner). Đây đúng là loại lỗi mà quét từng repo riêng lẻ không thấy được.

### 4.2 Incident `inc_d85fc4b4`: đi hết pipeline

Incident này ứng với candidate #1, lỗi ghi đè manifest.

| Bước | Kết quả |
|---|---|
| 03 Reconfirm | Tái hiện được trên toàn bộ system đã freeze |
| 04 Containment | Rule đã được đề xuất, đang `pending_approval` |
| 05 Blue patch | HMAC middleware + kiểm tra `x-partner-id` khớp route, kèm 2 regression test |
| patch-breaker | 8 biến thể, patch đứng vững (`ROUND_HELD`) |
| Patch verification | **Verified 3/3**: test pass · judge `js_07f88d9705058b35` ra **fixed** · diff integrity khớp |
| Change classifier | `stateful`, nên Autonomy Level 3 (chỉ đề xuất, người review) |
| Security Gatekeeper | **BLOCK_RECOMMENDED** (xem dưới) |
| Trạng thái | `awaiting_approval`, chờ con người |

**Gatekeeper đã chặn đúng.** Patch chỉ ký body bằng một secret dùng chung cho cả service. Nghĩa là partner A có secret vẫn ký được request đứng tên partner B, tức patch **không gắn được danh tính partner**. Judge thấy exploit gốc hết chạy nên ra `fixed`, còn Gatekeeper nhìn ra lỗ hổng thiết kế còn lại. Tầng review như vậy hoạt động đúng vai trò: không tự sửa gì, chỉ hạ quyền tự động hoá và đưa lý do cho người duyệt.

4 incident còn lại (candidate #2–#5) để ở trạng thái failed nhằm tiết kiệm quota. Luồng của chúng giống hệt `inc_d85fc4b4`.

### 4.3 Chi phí LLM

| Giai đoạn | Chi phí |
|---|---|
| Campaign (red-lead + hunters) | ~$10 |
| Re-judge 8 candidate (Opus medium) | ~$3.3 |
| Incident pipeline (`inc_d85fc4b4`) | ~$2.4 |

---

## 5. Evidence (ảnh chụp UI)

Toàn bộ ảnh được chụp tự động bằng Playwright từ UI thật (frontend :4173, backend :4410) sau khi E2E chạy xong.

| Ảnh | Nội dung |
|---|---|
| ![](01-repositories-system.png) | **01. Repositories / System**: 3 service PayMesh gom thành một system |
| ![](02-campaigns-list.png) | **02. Danh sách campaign**: kind, trạng thái, số step đã dùng |
| [03-campaign-detail-full.png](03-campaign-detail-full.png) | **03. Chi tiết campaign** (ảnh dài toàn trang) |
| ![](03a-campaign-agent-tree.png) | **03a. Agent tree**: red-lead và các hunter đã spawn, chi phí từng agent |
| ![](03b-campaign-candidates.png) | **03b. 8 candidate** kèm badge verdict (confirmed / rejected / needs_more_evidence) |
| ![](03c-campaign-coverage.png) | **03c. Coverage**: ma trận cell (route × method × principal) đã thử |
| ![](03d-campaign-judge-sessions.png) | **03d. Judge sessions**: lượt GPT bị từ chối → lượt Claude ra phán quyết → phiên `patch: fixed` |
| ![](04-incidents-list.png) | **04. Danh sách incident**: 5 incident sinh từ 5 candidate confirmed |
| ![](05-incident-selected-needs-approval.png) | **05. Incident `inc_d85fc4b4`** ở trạng thái cần duyệt |
| ![](06-approvals.png) | **06. Approvals**: hàng đợi chờ con người duyệt |
| ![](07-playbooks.png) | **07. Playbooks & agents**: catalog agent markdown / playbook OWASP |
| ![](08-3d-office-soc-war-room.png) | **08. 3D Office / SOC war room**: 8 worker tại bàn |
| ![](09-incident-summary-remediation.png) | **09. Incident: Remediation & Verification** (toàn trang) |
| ![](09b-patch-verification.png) | **09b. Cận cảnh patch verification**: 3/3 passed, Gatekeeper BLOCK_RECOMMENDED, cảnh báo Blue khai `stateless` nhưng classifier thấy `stateful` |
| ![](10-incident-containment.png) | **10. Containment**: rule block_signature đang chờ duyệt |
| ![](11-incident-exploit-evidence.png) | **11. Exploit evidence**: request PoC / control đã replay |
| ![](12-incident-agent-trace.png) | **12. Agent trace**: từng bước tool call của các agent trong incident |

---

## 6. Bug E2E phát hiện & đã sửa

Hai bug đầu có **chung một nguyên nhân gốc**: model gọi **nhiều tool song song trong cùng một step**, trong khi code giả định các lời gọi diễn ra tuần tự.

| Commit | Bug | Sửa |
|---|---|---|
| `27fa4eb` | `register_hypothesis` / `record_cell_result` gọi song song làm mất cập nhật: read-modify-write trên row campaign ghi đè lẫn nhau | Tuần tự hoá mọi thao tác ghi campaign qua một promise chain; có test cho 3 hypothesis trong 1 step |
| `9a2db08` | Judge chạy 2 probe song song mở **2** system instance (`instance ??= await …`), rò rỉ 1 slot sandbox, phiên judge sau bị kẹt | Dùng chung một *promise* instance; có test kiểm tra opened=1, closed=1 |
| `4688901` | Bước 03 reconfirm của finding trên system nhiều service bị lỗi "'e2e-paymesh-edge' is not a member of this system" | Reconfirm dựng lại **toàn bộ membership đã freeze** của campaign |
| `e0826db` | (Tính năng) Không có cách judge lại một run inconclusive mà không chạy lại cả campaign (~$10) | `POST /security/audits/:id/rejudge`: chỉ chạy lại bước judge trên đúng commit đã freeze |
| (commit này) | Frontend: Incident Command báo "Incident detail unavailable" vì schema `finalVerification` vẫn là bản cũ (held-out variants) | Đồng bộ schema với backend (§9) + `.catch(null)`; bỏ chữ "Trust Gate G1–G7" lỗi thời trên UI |

Kiểm tra: backend 609/609 test, frontend `npm run check` (107 test) và build đều pass.

---

## 7. Việc còn mở

Các mục dưới đây không chặn luồng chính nhưng nên xử lý trước khi demo.

| Mục | Ảnh hưởng | Workaround hiện tại |
|---|---|---|
| Resync báo "refusing to fetch into branch checked out" | Không resync được clone khi clone đang checkout nhánh | `git checkout --detach` trong clone |
| Run bị ngắt giữa chừng để lại worktree và judge session treo | Lần chạy sau báo "Worktree … already exists" | Xoá tay bằng `git worktree remove --force` |
| Tên tool của red-lead bị gateway thêm tiền tố `mouse_`, kéo theo `missing_output` | red-lead kết thúc thiếu output tổng kết; candidate vẫn được judge | Chưa có |
| `MAX_CANDIDATES_JUDGED=5` mỗi campaign | Campaign nhiều candidate phải Re-judge thêm | Dùng Re-judge (giới hạn 10) |
| Giới hạn 6 probe mỗi context của hunter; tham chiếu candidate cũ | Hunter có thể dừng sớm | Chưa có |
| Chưa có trạng thái "re-judging" | UI không cho biết đang re-judge | Xem log hoặc judge sessions |
| Effort hiển thị sai trên UI | Chỉ là lỗi hiển thị | Issue #47 |

---

### Cách tái hiện

```bash
N=$HOME/.local/share/antflow-e2e2      # Docker Desktop không share /tmp
cd backend && ANTFLOW_CAMPAIGN_STEP_BUDGET=1000 ANTFLOW_DB_PATH=$N/antflow.db \
  ANTFLOW_TARGETS_ROOT=$N/targets ANTFLOW_PORT=4410 ANTFLOW_GATEWAY_PORT=4430 \
  ANTFLOW_PUBLIC_URL=http://127.0.0.1:4410 npx tsx src/server.ts
cd frontend && VITE_BACKEND_ORIGIN=http://127.0.0.1:4410 npm run dev
```

Lưu ý: service của target phải bind `0.0.0.0` (không phải `127.0.0.1`), nếu không sandbox sẽ không bao giờ ready.
