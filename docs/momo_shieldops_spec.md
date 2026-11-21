# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v4.1 — MOMO TECHDAY)

**Tên sản phẩm:** MoMo ShieldOps *(trên nền tảng AntFlow Digital Workforce Studio)*  
**Định vị cốt lõi:** Văn phòng Nhân sự Số An ninh mạng Tự hành Có Khả năng Mở rộng *(Hypothesis-Driven Autonomous Security Workforce + Custom Digital Workers & Free-Form DAG Studio)* tích hợp **Pluggable Domain Skill Packs** (`OWASP Deep`, `Fintech & TT-77/2025/TT-NHNN`, `Anti-Scam`)  
**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)* — **An ninh mạng** & **Chống lừa đảo**  
**Đối tượng người dùng mục tiêu:**
- **Người dùng trực tiếp (Primary):** Kỹ sư An ninh mạng / AppSec, Kỹ sư Phát triển Phần mềm, Tech Lead / Release Manager và CTO / CISO tại các tổ chức Fintech & đội ngũ phát triển Super-App / Mini-App.
- **Người thụ hưởng gián tiếp (Secondary):** Người dùng cuối của ví điện tử & ứng dụng tài chính (được bảo vệ khỏi lỗ hổng logic thanh toán, lộ dữ liệu đa tenant và các kịch bản lừa đảo lợi dụng kẽ hở tích hợp WebView / Redirect / AI Copilot ngay từ khâu kiểm duyệt phát hành).

**Phiên bản tài liệu:** `v4.1` *(Pre-Implementation Freeze — Chốt đặc tả Input/Output Hệ thống, Custom Digital Workers & Free-Form DAG Execution trước khi triển khai)*  
**Ngày cập nhật:** 2026-11-21

---

## 1. Bối cảnh, Bằng chứng Ngành & Khoảng trống Công cụ Hiện tại

### 1.1 Bằng chứng Thực tế về Áp lực An ninh mạng Fintech
1. **Hành lang pháp lý bắt buộc tại Việt Nam — Thông tư 77/2025/TT-NHNN** *(ban hành 31/12/2025, hiệu lực 01/03/2026, sửa đổi bổ sung Thông tư 50/2024/TT-NHNN)*:
   - Quy định tổ chức cung ứng dịch vụ ngân hàng/thanh toán trực tuyến phải **định kỳ tối thiểu 03 tháng/lần đánh giá an toàn, bảo mật đối với các phiên bản phần mềm ứng dụng** cung cấp cho khách hàng.
   - Nghiêm cấm cho phép hạ cấp phiên bản ứng dụng (`downgrading`), tăng cường phòng chống giả mạo sinh trắc học (Deepfake/AI) và yêu cầu khi phát hiện lỗ hổng mức độ **Cao hoặc Nghiêm trọng** phải lập tức có biện pháp chặn giao dịch hoặc kiểm soát rủi ro.
2. **Dữ liệu sự cố an ninh mạng toàn cầu (Verizon DBIR & HackerOne Security Research):**
   - **Verizon DBIR:** Khai thác lỗ hổng phần mềm (*Vulnerability Exploitation*) đã vươn lên thành vector xâm nhập ban đầu hàng đầu (**31% tổng số vụ vi phạm**); thời gian trung vị để khắc phục lỗ hổng nghiêm trọng lên tới **43 ngày**; yếu tố bên thứ ba / chuỗi cung ứng góp mặt trong **48%** vụ việc; và thiệt hại trung bình một vụ vi phạm dữ liệu ngành Tài chính đạt **\$6.29 triệu**.
   - **HackerOne Report:** Khối lượng lỗ hổng hợp lệ tồn đọng chưa được vá (**Exposure Debt**) tăng **131%** trong 2 năm; gần **70% lãnh đạo an ninh mạng** ghi nhận tốc độ tìm ra lỗ hổng (có AI hỗ trợ) đang bỏ xa năng lực xác minh & sửa lỗi của kỹ sư (thời gian xử lý hoàn chỉnh trung bình vẫn là **62 ngày**).
3. **Bằng chứng học thuật trên hệ sinh thái Super-App & Thanh toán (Hội nghị An ninh mạng Top-4):**
   - **ACM CCS (*Cross-MiniApp Request Forgery — CMRF*):** Chứng minh ranh giới cô lập giữa các Mini-App trong cùng một Super-App có thể bị vượt qua nếu cơ chế ràng buộc nguồn gốc (*origin binding*) và ủy quyền liên ứng dụng không chặt chẽ.
   - **USENIX Security (*One Size Does Not Fit All: Cross-Platform Discrepant APIs in WeChat*):** Chỉ ra sự lệch pha về kiểm soát quyền API giữa các nền tảng (*iOS / Android / WebView / Bridge*) tạo ra các điểm mù phân quyền phức tạp mà công cụ tĩnh khó nhìn thấy.
   - **NDSS (*Show Me the Money! Finding Flawed Implementations of Third-Party In-App Payment in Android Apps*):** Chứng minh lỗi lệch trạng thái trong luồng tích hợp giữa client di động, gateway và backend xử lý kết quả giao dịch cho phép kẻ tấn công giả mạo trạng thái thanh toán hợp lệ.

### 1.2 Khoảng trống của Công cụ Hiện tại
- **Công cụ quét tĩnh truyền thống (Semgrep, SonarQube, Snyk Code):** Vận hành chủ yếu bằng khớp mẫu AST hoặc dataflow cục bộ một hàm nên tạo lượng cảnh báo giả (**False Positive**) rất lớn (không hiểu lớp middleware bảo vệ ở router cấp trên hay invariant nghiệp vụ), dẫn tới mệt mỏi cảnh báo (*alert fatigue*). Đồng thời, chúng bỏ lỡ các lỗi chuỗi phức tạp (*Multi-step Auth/JWT Confusion*, *Multi-Tenant BOLA*, *Cross-Endpoint Saga Race*, *Indirect Prompt Injection*).
- **LLM Prompt Wrapper thuần:** Không có môi trường thực thi cô lập để tự kiểm chứng giả thuyết nên dễ **ảo giác lỗ hổng không tồn tại** hoặc sinh bản vá không biên dịch được / làm hỏng luồng nghiệp vụ đang chạy.
- **Quy trình xác minh & vá lỗi còn rời rạc:** Kỹ sư vẫn tốn nhiều tuần để dựng PoC tái hiện, truy nguyên nhân gốc xuyên nhiều file, viết regression test và lập hồ sơ kiểm toán tuân thủ.

---

## 2. Định vị, Sứ mệnh & Phạm vi Hệ thống (Scope Definition)

> **Sứ mệnh:** Xây dựng **Không gian làm việc Tương lai (Future Workspace)** cho đội ngũ Kỹ sư & An ninh mạng Fintech — nơi vừa cung cấp sẵn **biệt đội 4 Nhân sự Số Cốt lõi (*ShieldOps Core*)**, vừa cho phép kỹ sư **tự tuyển dụng, viết JD, cấp quyền IAM cho Custom Digital Workers của riêng mình và ghép nối Free-Form DAG trên `WorkforceFlowCanvas`** để tiếp nhận **bất kỳ repository / dịch vụ Web-Fintech nào (BYOR hoặc Target cài sẵn)**, tự chạy **Exploit PoC thật trong Docker Sandbox cô lập (`--network=none`)** để gạt bỏ cảnh báo giả, phẫu thuật bản vá tối thiểu trên **Git Worktree riêng**, kiểm chứng kép bằng **Dual Execution Oracle**, và bàn giao cho **con người duyệt một chạm** để đẩy **Draft Pull Request thật trên GitHub** kèm báo cáo tuân thủ Thông tư 77/2025/TT-NHNN.

### 2.1 Bảng phân định Phạm vi MVP (In-Scope vs. Out-of-Scope)

| Trong phạm vi MVP (In-Scope) | Ngoài phạm vi MVP (Out-of-Scope) |
| :--- | :--- |
| • Web App trực tuyến chạy độc lập (`React + Vite + Fastify + SQLite + Docker`) cho phép Giám khảo thử nghiệm đồng thời trên browser mà không cần cài local hay chạy Electron. | • Xây dựng trình soạn thảo mã nguồn IDE (Monaco), terminal giả lập tự do hoặc sao chép VS Code. |
| • **4 Built-in Core Security Workers** sẵn sàng chạy ngay **VÀ** hỗ trợ người dùng/kỹ sư tự tạo, cấu hình **Custom Digital Workers** (JD phiên bản hóa, Skill Packs, Model Tier, IAM Grants + 3 Template 1-click). | • Cho phép Custom Worker tự viết JavaScript tùy ý để `eval()` trong control plane hoặc tự vượt quyền `PLATFORM_GUARDRAIL_RULES`. |
| • **Free-Form DAG Execution trên `WorkforceFlowCanvas`:** Tự do kéo thả, rẽ nhánh song song/hội tụ đồ thị Worker + Tool + Condition (lưu `canvas_graphs`), backend biên dịch & thực thi theo DAG có kiểm soát an toàn, kèm nút **Reset về Core Blueprint**. | • Đồ thị có chu trình (cycle) tự do không giới hạn, đồ thị bỏ qua cổng `Human Approval Gate` trước khi đẩy GitHub PR, hoặc vượt trần tài nguyên phiên. |
| • Nhập mã nguồn đa nguồn (**BYOR** qua URL GitHub HTTPS công khai / tải lên file `.zip` ≤ 25 MB, hoặc chọn nhanh **3 Complex Targets cài sẵn** kèm **4 nhánh Decoy an toàn**). | • Dịch ngược nhị phân `.apk`/`.ipa` hoàn chỉnh, giả lập hệ điều hành Android/iOS nguyên khối (Appium/Emulator) hoặc tìm kiếm 0-day mức kernel/C++. |
| • Chạy động thật (**Mode A: Full App Loopback** & **Mode B: Auto-Synthesized Harness**) trong `shieldops-sandbox:latest` cho hệ sinh thái **Node.js/TypeScript** và **Python**. | • Thực thi biên dịch/chạy động cho Go, Java, PHP, Rust ở MVP (các ngôn ngữ này vẫn chạy **Worker 1 Recon & Threat Model** bình thường và báo rõ trạng thái `UNSUPPORTED_RUNTIME` ở Worker 2). |
| • Phát hiện, kiểm chứng PoC, vá phẫu thuật trên isolated Git worktree và kiểm chứng kép (**Dual Oracle**: PoC bị chặn `RED -> GREEN` && Business Tests PASS) tối đa 3 vòng tự sửa. | • Tự động `merge` code vào nhánh `main`/`production`, tự động thay đổi hạ tầng production hoặc tự ý kết nối Internet trong sandbox (`--network=none`). |
| • Đẩy nhánh & mở **GitHub Draft PR thật (`draft: true`)** trên **Public Sandbox Repo** chuyên dụng sau khi Con người bấm **Approve** và khớp `actionFingerprint` SHA-256; hỗ trợ tải `.patch` + Báo cáo TT-77 cho BYOR chỉ-đọc. | • Tấn công trực tiếp vào hệ thống production của MoMo hay bên thứ ba; ngụy tạo PR URL hoặc đánh tráo dữ liệu chưa kiểm chứng thành kết quả thành công. |

### 2.2 Đặc tả Đầu vào & Đầu ra của Hệ thống (System Input / Output Specification)

#### 2.2.1 Đầu vào của Hệ thống (System Inputs)

| Nhóm Đầu vào | Kênh Tiếp nhận & Giao thức | Thành phần & Ràng buộc Kiểm soát |
| :--- | :--- | :--- |
| **1. Đầu vào Khởi chạy Audit (*Audit Run Inputs*)** | `POST /api/v1/security/audits` *(JSON hoặc `multipart/form-data`)* | • **Nguồn mã nguồn (`sourceType`):** *(a)* `preset`: 1 trong 3 target cài sẵn (`finledger-pay`, `superapp-mini-gateway`, `docflow-vault-py`); *(b)* `github_url`: URL `https://github.com/<owner>/<repo>` (giới hạn `<= 50 MB`, kiểm DNS chống SSRF); *(c)* `zip`: file nén `<= 25 MB` (bung nén `<= 50 MB`, `<= 2,000` files, chống Zip-Slip/symlink escape).<br>• **Cấu hình kiểm định:** `skillPacks[]` (`owasp-deep`, `fintech-superapp-tt77`, `anti-scam-patterns`) và cờ `useCanvasDag` (*Core Blueprint* hay *Custom Canvas DAG*).<br>• **Ngữ cảnh Xác thực Backend:** `orgId`, `requesterPrincipalId`, `correlationId` (trích từ session token đã xác thực ở control plane, không tin giá trị UI tự gửi). |
| **2. Đầu vào Cấu hình Đội hình & DAG (*Workforce & DAG Inputs*)** | `POST /api/v1/workers`, `PUT /api/v1/security/canvas` | • **Custom Digital Worker:** Tên, vai trò, `accountableHumanId`, JD phiên bản hóa (`mission`, `responsibilities[]`, `permittedOutcomes[]`, `policyRefs[]`), `runtimeBindingRef` (Model Tier `fast`/`strong` + Skill Packs), và IAM grants trong giới hạn 6 thin tools (chặn `hard_deny` & `approval_ceiling`).<br>• **Đồ thị DAG:** Tập `nodes[]` + `edges[]` theo 5 loại chuẩn (`trigger`, `agent`, `tool`, `condition`, `note`), bắt buộc qua 5 guardrails của `dagCompiler.ts` (`<= 10` executable nodes, không cycle, có cổng duyệt trước GitHub PR). |
| **3. Đầu vào Quyết định của Con người (*Human Approval Input*)** | `POST /api/v1/security/approvals/:id/decision` | • **`decision`:** `approve` hoặc `reject` (`reason` bắt buộc khi `reject`).<br>• **Kiểm tra Ràng buộc Chặt:** Backend xác thực `principalId` + `orgId`, trạng thái `pending` chưa quá 24h, tính lại `diffSha256` từ worktree để đối khớp `actionFingerprint` SHA-256 và khóa idempotency `pr:${sessionId}:${diffSha256}`. |
| **4. Đầu vào Vận hành Nội bộ Backend (*Backend-Only Config*)** | Biến môi trường `.env` trên server (`env.ts`) | • Khóa LLM Multi-Provider (`OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_COMPATIBLE_*`), cấu hình `SHIELDOPS_SANDBOX_*`, và `GITHUB_SANDBOX_TOKEN` (Fine-Grained PAT chỉ cấp cho Public Sandbox Repo). **Tuyệt đối không gửi ra trình duyệt, `localStorage` hay context LLM.** |

#### 2.2.2 Đầu ra của Hệ thống (System Outputs)

1. **Đầu ra Luồng Thời gian thực (*Real-Time SSE Telemetry*):**
   - Kênh `GET /api/v1/security/sessions/:id/events?cursor=N` phát chuỗi sự kiện có đánh số thứ tự `sequenceNumber` (`AUDIT_STARTED`, `DAG_COMPILED`, `NODE_STARTED`/`COMPLETED`, `WORKER_STATUS_CHANGED`, `TOOL_CALL_EXECUTED`, `THREAT_MODEL_READY`, `HYPOTHESIS_VERIFIED`, `PATCH_GENERATED`, `DUAL_ORACLE_RESULT`, `ADVISORY_REVIEW_READY`, `APPROVAL_REQUIRED`, `DRAFT_PR_CREATED`, `AUDIT_COMPLETED`/`FAILED`) đã qua bộ lọc `SecretRedactor` để điều khiển trực tiếp 3D Virtual Office, Flow Canvas và Timeline tại `SessionsPage`.
2. **Hiện vật Lưu trữ & Sản phẩm Bàn giao (*Persisted Artifacts & Deliverables* — lưu trong `work_artifacts` & `audit_events`):**
   - `workflow_snapshot`: Ảnh chụp bất biến cấu trúc DAG, phiên bản Worker và JD tại thời điểm chạy phiên.
   - `threat_model` (**`ThreatModelArtifact`**): Stack nhận diện được, Trust Boundaries, danh sách tối đa 8 giả thuyết kèm file/dòng thật và mã CWE/TT-77.
   - `verification_poc` (**`VerificationArtifact`**): Script PoC tái hiện thật trong Docker (`Mode A` / `Mode B`), raw trace chứng minh trạng thái `RED`, cùng **danh sách các nhánh Decoy/False Positive đã bị bác bỏ (`DISPROVED_FALSE_POSITIVE`)**.
   - `patch_diff` (**`PatchArtifact`**): Bản vá tối thiểu trên nhánh `antflow/fix-*`, `unifiedDiff`, `diffSha256`, file Regression Test tự động và file `.patch` tải về được.
   - `advisory_review` (**`AdvisoryReviewArtifact`**): Đánh giá chuyên sâu theo chính sách TT-77 hoặc Anti-Scam do Custom Compliance/Reviewer Worker tạo ra (nếu có trong DAG).
   - **Bằng chứng Dual Execution Oracle & Gate (`ApprovalGateArtifact`):** Nhật ký chứng minh PoC chuyển `RED -> GREEN` và 100% Business/Regression Tests `PASS`, gắn `actionFingerprint` SHA-256 trình lên `ApprovalsPage`.
   - `github_pr`: **Draft Pull Request thật (`draft: true`)** kèm `prUrl`, `prNumber`, `commitSha` trên Public GitHub Sandbox Repo (chứa đủ PoC evidence, Dual Oracle & Diff).
   - `tt77_report`: **Biên bản Đánh giá An toàn Phiên bản Ứng dụng theo Thông tư 77/2025/TT-NHNN** (định dạng Markdown / JSON / bản in PDF từ `DeliverablesPage`).
   - `audit_events`: Nhật ký kiểm toán chỉ-ghi-thêm (*append-only*) toàn bộ quyết định IAM deny, phê duyệt/từ chối và xuất PR theo `orgId` và `correlationId`.

#### 2.2.3 Bảng Ánh xạ Đầu ra theo 6 Kịch bản Kết thúc (Exit Outcome Matrix)

| # | Kịch bản & Điều kiện Kết thúc | Trạng thái Phiên / Gate | Đầu ra Thực tế Trả về (Không Fake Success) |
| :-: | :--- | :--- | :--- |
| **1** | **Preset Target / Repo có quyền push:** Có lỗi `CONFIRMED_EXPLOITABLE` + Dual Oracle `PASS` + Con người bấm **Approve** | `WorkSession: completed`<br>`Approval: consumed`<br>`Assignment: done` | Mở **GitHub Draft PR thật (`draft: true`)** trên Sandbox Repo + trả `prUrl`, `prNumber`, `commitSha`, file `.patch`, `ApprovalGateArtifact` & Báo cáo TT-77. |
| **2** | **BYOR Chỉ-đọc (`.zip` / Repo ngoài) hoặc Chưa cấu hình `GITHUB_SANDBOX_TOKEN`:** Dual Oracle `PASS` + Con người bấm **Approve** | `WorkSession: completed`<br>`prMode: read_only_target \| not_connected` | Không tạo PR giả; cung cấp file `.patch` chuẩn Git, `PR_DESCRIPTION.md`, tùy chọn dùng PAT tạm theo phiên (in-memory) hoặc cảnh báo thiếu token kèm Báo cáo TT-77. |
| **3** | **Tất cả Giả thuyết đều là Decoy / An toàn (`0` lỗi khai thác được)** | `WorkSession: completed`<br>`0 Confirmed Vulns` | Danh sách Decoy kèm trace bị chặn (`DISPROVED_FALSE_POSITIVE`), không sinh Patch hay PR thừa, xuất Báo cáo TT-77 ghi nhận sạch lỗ hổng ở phạm vi kiểm thử. |
| **4** | **Target ngoài phạm vi Sandbox động (Go, Java, PHP, Rust...)** | `WorkSession: completed`<br>`UNSUPPORTED_RUNTIME` | Xuất đầy đủ `ThreatModelArtifact` (Entrypoints, Trust Boundaries, giả thuyết CWE) + hướng dẫn kiểm tra thủ công; Worker 2 dừng trung thực không bịa PoC. |
| **5** | **Con người bấm Reject hoặc Hết hạn Approval (24h)** | `Approval: rejected \| expired`<br>`Session: cancelled \| blocked` | Không đẩy nhánh hay tạo PR từ xa; bảo toàn worktree phân tích & ghi lý do từ chối bắt buộc vào `audit_events`. |
| **6** | **Vượt quá 3 vòng sửa Dual Oracle hoặc Vi phạm DAG Guardrail / Lỗi Ingestion** | `Session: failed` *(hoặc HTTP `422` trước khi chạy)* | Nhật ký chi tiết lỗi Oracle / `invalidNodeIds[]` để kỹ sư xử lý, không bao giờ mở khóa Release Gate hoặc tạo PR. |

#### 2.2.4 Bản đồ Luồng Input -> Output Xuyên Suốt Pipeline (End-to-End I/O Flow)

```mermaid
flowchart LR
  IN["Inputs: Target/BYOR + Skill Packs + DAG/Custom Workers + Human Approval"] --> ING["Stage 1: Ingestion & DAG Compiler"]
  ING -->|"Worktree + workflow_snapshot"| RECON["Stage 2: Recon & Custom Specialists"]
  RECON -->|"ThreatModelArtifact (<=8 Hypotheses)"| RED["Stage 3: Red-Team Docker Sandbox (Mode A/B)"]
  RED -->|"CONFIRMED_EXPLOITABLE"| PATCH["Stage 4: Patcher (Worktree Diff + Test)"]
  RED -->|"DISPROVED / UNSUPPORTED"| OUT_OBS["Filtered FP List / Recon Report"]
  PATCH -->|"PatchArtifact (diffSha256)"| ORACLE["Stage 5: Dual Execution Oracle (<=3 loops)"]
  ORACLE -->|"RED->GREEN & Tests PASS (+ Advisory)"| GATE["Stage 6: Human Approval Gate (actionFingerprint)"]
  GATE -->|"Approve Verified"| OUT_OK["Outputs: Real GitHub Draft PR / .patch + TT-77 Report + Audit Log"]
```

| Chặng Pipeline | Đầu vào Chính | Xử lý Cốt lõi | Đầu ra Bàn giao *(Zod Schema Mục 6.3)* |
| :--- | :--- | :--- | :--- |
| **1. Ingestion & DAG Compile** | Repo URL / `.zip` / Preset + `canvas_graphs` | SSRF/Zip-Slip check, worktree `-c core.fsmonitor=false`, Kahn DAG & Gate validation | Isolated Worktree + `CompiledDagSnapshotSchema` (`workflow_snapshot`) |
| **2. Recon / Threat Modeling** | Worktree (read-only tools) + JD + Skill Packs | Map entrypoints, trust boundaries, suy luận giả thuyết đa bước | `ThreatModelArtifactSchema` |
| **3. Sandbox Red-Team Verify** | `ThreatModelArtifact` + `--network=none` Sandbox | Chạy PoC **Mode A** (`full_boot`) hoặc **Mode B** (`unit_harness`); loại Decoy | `VerificationArtifactSchema` (`CONFIRMED` / `DISPROVED` / `UNSUPPORTED_RUNTIME`) |
| **4. Surgical Patch & Test** | `VerificationArtifact` (`CONFIRMED_EXPLOITABLE`) | Sửa code tối thiểu trên nhánh `antflow/fix-*` + viết Automated Regression Test | `PatchArtifactSchema` (`unifiedDiff`, `diffSha256`) |
| **5. Dual Oracle & Advisory** | `PatchArtifact` + Original PoC + Target Test Suite | Chạy PoC (`RED -> GREEN`) **&&** Business Tests (`PASS`), max 3 vòng + Custom Reviewer | `ApprovalGateArtifactSchema` + `AdvisoryReviewArtifactSchema` |
| **6. Human Gate & Release PR** | `ApprovalGateArtifact` + Human Decision (`approve`/`reject`) | Khớp lại `diffSha256` vs `actionFingerprint` + idempotency key; gọi GitHub REST API | **Real GitHub Draft PR (`draft: true`)** / `.patch` + TT-77 Report + `audit_events` |

---

## 3. Đội ngũ Nhân sự Số (Core & Custom), Phân quyền IAM, 6 Công cụ (ACI) & Free-Form DAG

Hệ thống tách biệt rạch ròi **Tầng Lõi Tổng Quát (*Hypothesis-Driven Security Engine*)** khỏi **Pluggable Domain Skill Packs**. Mọi quyền thực thi được ép buộc ở tầng backend thông qua [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts) và `listEffectiveByWorker()` trong [capabilityGrantRepository.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/repositories/capabilityGrantRepository.ts#L121-L135) (bắt buộc giữ nguyên các grant `effect === 'deny'` khi đánh giá thứ tự ưu tiên: `hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny`).

### 3.1 Quản trị Nhân sự Số (Built-in Core & User-Created Custom Digital Workers)

#### 3.1.1 Biệt đội 4 Nhân sự Số Cốt lõi Mặc định (*Built-in ShieldOps Core*)
Hệ thống cung cấp sẵn 4 Digital Workers tiêu chuẩn đã được kích hoạt (`active`) và đấu nối thành đồ thị chuẩn (*Core Blueprint*) để Giám khảo & Kỹ sư chạy ngay chỉ với 1 chạm:

| Nhân sự Số (Built-in Core) | Nhiệm vụ Cốt lõi | Quyền IAM Cứng (`worker_capability_grants`) | Hợp đồng Đầu ra (Zod Schema) |
| :--- | :--- | :--- | :--- |
| **1. Recon & Threat Modeler** *(Model nhanh: Gemini Flash / GPT-4o-mini / tương thích)* | Lập bản đồ cấu trúc mã nguồn bằng `list_repo_tree`, `search_code` (`rg`), `read_file_slice`; xác định Entrypoint, Auth boundary, Trust boundary, State/DB sinks; nạp Skill Packs để suy luận tối đa 8 giả thuyết tấn công có trọng số rủi ro và đường dẫn chính xác. | **ALLOW:** `workspace:files:read`<br>**DENY:** `sandbox:exec:run`, `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create` | **`ThreatModelArtifact`** *(techStack, runtimeSupport, entrypoints[], trustBoundaries[], hypotheses[])* |
| **2. Autonomous Red-Team Verifier** *(Model suy luận mạnh: Sonnet / Gemini Pro / GPT-4o)* | Đọc giả thuyết từ Recon; tự viết script PoC bằng ngôn ngữ phù hợp (Node/TS hoặc Python) và chạy trong Docker Sandbox (`--network=none`). Tự chọn **Mode A** (`full_boot` loopback) hoặc chuyển **Mode B** (`unit_harness` import trực tiếp module nghi vấn) nếu thiếu DB/env ngoài. Loại bỏ thẳng tay các nhánh **Decoy** an toàn (`DISPROVED_FALSE_POSITIVE`). | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`<br>**DENY:** `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`VerificationArtifact`** *(hypothesisId, verdict, executionMode, pocScript, redTrace, stateDiff, reason)* |
| **3. Root-Cause Patch Engineer** *(Model suy luận mạnh)* | Chỉ nhận các lỗi `CONFIRMED_EXPLOITABLE`. Phân tích nguyên nhân gốc rễ xuyên hàm/xuyên route, vá phẫu thuật tối thiểu trên isolated Git Worktree (`antflow/fix-<sessionId-short>`) bằng `apply_worktree_patch`, đồng thời viết Regression Test tái hiện chính PoC đã xác nhận. | **ALLOW:** `workspace:files:read`, `workspace:worktree:write`, `sandbox:exec:run`<br>**DENY:** `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`PatchArtifact`** *(branchName, baseCommit, worktreePath, filesChanged[], unifiedDiff, diffSha256, regressionTestPath)* |
| **4. Security Gatekeeper** *(Model nhanh + Deterministic Oracle)* | Điều phối **Dual Execution Oracle** trong Docker: *(1)* PoC của Red-Team phải chuyển từ `EXPLOITABLE (RED)` sang `BLOCKED (GREEN)` **VÀ** *(2)* toàn bộ Regression/Business Tests phải `PASS`. Nếu hỏng, trả về lỗi cụ thể để Patcher tự sửa (tối đa **3 vòng**). Khi đạt cả hai vế mới tạo `ApprovalRequest` chứa `actionFingerprint` SHA-256 trình Human duyệt và tổng hợp Báo cáo TT-77. | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`, `governance:approval:request`<br>**CEILING (`require_approval`):** `governance:patch:apply`, `scm:branch:push`, `scm:pr:create` | **`ApprovalGateArtifact`** *(actionFingerprint, dualOracleVerdict, retriesUsed, complianceSummaryTT77)* |

> **Chính sách khóa trần (`APPROVAL_CEILING_ACTIONS`):** `scm:branch:push`, `scm:pr:create` và `governance:patch:apply` luôn nằm trong `APPROVAL_CEILING_ACTIONS` của [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts#L229-L239). Ngay cả khi LLM bị prompt injection yêu cầu tự grant quyền `allow`, hàm `validateAndNormalizeIamGrant` sẽ ném `ForbiddenError`.

#### 3.1.2 Custom Digital Workers *(Nhân sự Số do Người dùng / Kỹ sư Tự tạo & Tùy biến)*
Kỹ sư và tổ chức có thể tự "tuyển dụng", chuẩn hóa vòng đời và đưa **Custom Digital Workers** của chính họ vào hoạt động ngay trên [WorkforcePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/WorkforcePage.tsx) và [WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx), tái sử dụng trực tiếp hạ tầng [workers.service.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.service.ts) và [workers.stateMachine.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.stateMachine.ts):

1. **4 Thành phần Cấu hình của một Custom Digital Worker:**
   - **Định danh & Trách nhiệm (`digital_workers`):** `displayName`, `roleTitle`, `department`, `accentColor` (hiển thị thành nhân vật mới tương ứng trong `VirtualOfficePage`), và **`accountableHumanId`** bắt buộc. Mọi Custom Worker bắt buộc đi qua vòng đời kiểm soát `draft -> qualifying -> active` trước khi được phép gắn vào DAG thực thi.
   - **Job Description Phiên bản hóa (`job_description_versions`):** Kỹ sư soạn `mission`, `responsibilities[]`, `permittedOutcomes[]`, `escalationPolicy`, `policyRefs[]` — backend biên dịch các trường này thành **System Instructions chuyên biệt** của agent khi thực thi.
   - **Skill Packs & Model Tier (`runtimeBindingRef`):** Lưu cấu hình thực thi gọn nhẹ qua trường `digital_workers.runtimeBindingRef` có sẵn trong [schema.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/db/schema.ts#L103) (định dạng chuẩn ví dụ `shieldops:custom:<fast|strong>` hoặc `shieldops:<archetype>:<fast|strong>`, kèm danh sách Skill Packs được chọn `owasp-deep`, `fintech-superapp-tt77`, `anti-scam-patterns`) mà **không cần phá vỡ cấu trúc bảng CSDL**.
   - **Quyền IAM Tùy chọn trong Giới hạn An toàn (`worker_capability_grants`):** Người dùng chọn các capability trong danh mục **6 Tools Chuẩn** (`workspace:files:read`, `sandbox:exec:run`, `workspace:worktree:write`, `governance:approval:request`). Mọi grant do người dùng cấu hình đều phải vượt qua hàm `validateAndNormalizeIamGrant`: tuyệt đối không thể cấp quyền `secrets:*`, `iam:*`, `*:deploy_prod`, hay `allow` cho `scm:branch:push` / `scm:pr:create` / `governance:patch:apply`.
2. **Đầu ra Chuẩn hóa (`NodeExecutionOutput` & `AdvisoryReviewArtifact`):** Dù Custom Worker mang vai trò tùy biến nào (săn lỗ hổng ngách, kiểm tra chống lừa đảo, rà soát tuân thủ TT-77, hay thử nghiệm vá lỗi), mọi agent đều trả về cùng một **hợp đồng đầu ra Zod** (`NodeExecutionOutput`) giúp cập nhật/hợp nhất trực tiếp vào `AuditBlackboard` dùng chung cho các bước tiếp theo (kèm loại hiện vật mới `AdvisoryReviewArtifact` cho các chuyên gia đánh giá/compliance).
3. **3 Template 1-Click Cài sẵn Cho Giám khảo *(trong `CreateWorkerModal.tsx`)*:**
   - **`VN Anti-Scam & Prompt Auditor`:** Chuyên gia chỉ-đọc (`workspace:files:read`) chuyên săn bẫy OTP, callback hijack, consent polarity inversion và Indirect Prompt Injection tiếng Việt/Anh trên AI Copilot, đóng góp giả thuyết mới + `AdvisoryReviewArtifact`.
   - **`TT-77 Legal & Compliance Reviewer`:** Chuyên gia kiểm toán chỉ-đọc rà soát phát hiện & Git Diff trước cổng phê duyệt dựa trên điều khoản Thông tư 77/2025/TT-NHNN (quy định đánh giá 3 tháng, chống hạ cấp, chặn giao dịch mức High/Critical).
   - **`Auth & Ledger Race Specialist`:** Chuyên gia cấp quyền đọc + Sandbox (`workspace:files:read`, `sandbox:exec:run`) chuyên kiểm chứng JWT/BOLA đa tenant và race condition giao dịch bất đồng bộ.

### 3.2 Đặc tả Chính xác 6 Công cụ (Agent-Computer Interface — Thin Tools)

Hệ thống dùng **duy nhất 6 tools chuẩn** (`ai@7.x` với `inputSchema` Zod), hợp nhất toàn bộ khâu đọc & truy vết mã nguồn của cả Core lẫn Custom Workers vào 3 tool đọc cốt lõi:

| # | Tên Tool | Đầu vào chính (Zod `inputSchema`) | Kết quả trả về (Đã Redact Secrets) | IAM `actionScope` & Rào chắn |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `list_repo_tree` | `subPath?`, `maxDepth` (`1..5`), `maxEntries` (`<=250`) | Danh sách đường dẫn tương đối + kích thước file; tự động bỏ `.git`, `node_modules`, `.venv`, file nhạy cảm | `workspace:files:read` (`pathContainment.ts` kiểm `realpath`) |
| 2 | `search_code` | `pattern` (`<=200` ký tự), `glob?`, `subPath?`, `maxMatches` (`<=50`) | Khớp chuỗi qua `rg --json` (truyền mảng argv, không shell interpolate), cắt dòng dài `>400` ký tự | `workspace:files:read` (chỉ đọc bên trong worktree hợp lệ) |
| 3 | `read_file_slice` | `relativePath`, `startLine` (`>=1`), `endLine` (`<=startLine+250`) | Nội dung có đánh số dòng; từ chối ngay `.env*`, `*.pem`, `*.key`, `.git/*`, symlink thoát root | `workspace:files:read` + `SecretRedactor` |
| 4 | `run_in_sandbox` | `mode` (`full_boot` \| `unit_harness` \| `test_suite`), `runtime` (`node` \| `python`), `scriptFiles[]`, `entryCommand` | `{ exitCode, stdout, stderr, timedOut, durationMs, oracleStatus }` (cắt log `<=32KB`, timeout `<=20s`) | `sandbox:exec:run` (`--network=none`, queue max 2) |
| 5 | `apply_worktree_patch` | `edits[]` (`relativePath`, `searchBlock` / `fullContent`), `commitMessage?` | `{ filesChanged[], unifiedDiff, diffSha256, linesAdded, linesRemoved }` trên nhánh `antflow/fix-*` | `workspace:worktree:write` (chỉ được sửa trong worktree phiên) |
| 6 | `submit_approval_gate` | `patchArtifactId`, `dualOracleSummary`, `complianceReport` | `{ approvalRequestId, actionFingerprint, status: "pending" }` lưu `approval_requests` | `governance:approval:request` (Worker không thể tự approve) |

### 3.3 Hệ thống Domain Skill Packs Cắm rời (Pluggable Knowledge)
Các tệp markdown dưới `backend/src/modules/security-engine/skills/` được nạp vào system prompt của từng Worker (tùy cấu hình từng Custom Worker hoặc thiết lập của phiên Audit):
1. **`owasp-deep.md` *(Mặc định bật với mọi repo)*:** Chiến lược săn lỗ hổng logic đa bước vượt ngoài SAST tĩnh — Auth/JWT Context Confusion, Multi-Tenant BOLA/IDOR, Second-Order / Chained SSRF, Archive Zip-Slip / Path Traversal, Prototype Pollution, Async Ledger/Wallet Race Condition.
2. **`fintech-superapp-tt77.md` *(Bật cho Target Fintech / tùy chọn BYOR)*:** Đối chiếu chuẩn kiểm soát Thông tư 77/2025/TT-NHNN (Điều khoản đánh giá định kỳ 3 tháng, kiểm soát lỗ hổng High/Critical, chống downgrade & bảo vệ luồng giao dịch), kiến trúc Double-Entry Ledger & Saga Compensating Transaction, mô hình phòng thủ Super-App bridge tham chiếu ACM CCS / USENIX Security / NDSS.
3. **`anti-scam-patterns.md` *(Bật cho Target Anti-Scam / WebView / AI Copilot)*:** Open Redirect qua đường dẫn 302 / protocol-relative URL (`//`) dẫn tới trang giả mạo nhập OTP, JSBridge Origin-Desync đánh cắp callback ủy quyền, Consent Polarity Inversion (lừa đảo nút xác nhận chuyển khoản), và Indirect Prompt Injection từ dữ liệu người dùng / hóa đơn OCR ép AI Assistant đổi người nhận tiền hoặc tăng số tiền.

### 3.4 Cơ chế Biên dịch & Thực thi Free-Form DAG trên `WorkforceFlowCanvas`

Trên [WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx), kỹ sư có thể tự do thiết kế đội hình xử lý (thay thế Worker, rẽ nhánh song song *Fan-Out* nhiều chuyên gia Recon/Anti-Scam cùng lúc, hội tụ *Fan-In* về Red-Team hoặc thêm node *TT-77 Compliance Reviewer* trước cổng duyệt). Đồ thị được lưu theo `orgId` trong `canvas_graphs` qua [canvasRepository.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/repositories/canvasRepository.ts) và được `dagCompiler.ts` + `dagExecutor.ts` biên dịch, chạy thật hoàn toàn ở backend.

1. **Ánh xạ Đầy đủ 5 `WorkforceNodeKind` Hiện có ([types.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/types.ts#L4)):**
   - **`trigger`:** Điểm khởi phát phiên Audit (nhận Target cài sẵn / BYOR GitHub URL / Upload `.zip` và bộ Skill Packs mặc định).
   - **`agent`:** Gắn `workerId` tới bất kỳ **Built-in Core Worker** hoặc **Custom Digital Worker** nào đang ở trạng thái `active` thuộc cùng `orgId`. Node chạy bằng LLM + danh sách tools hợp lệ theo `worker_capability_grants` thực tế của chính Worker đó.
   - **`tool`:** Các công đoạn tất định (deterministic backend stages) không dùng LLM: `Dual Execution Oracle` (chạy PoC + Regression Suite tối đa 3 vòng tự hồi phục với node Patch đứng trước), `GitHub Draft PR Publisher` *(bắt buộc sau Gate duyệt)*, hoặc `TT-77 Report Generator`.
   - **`condition`:** Nút rẽ nhánh điều kiện **tất định theo whitelist** (tuyệt đối không chạy `eval()` mã người dùng) đọc từ `AuditBlackboard`: `has_confirmed_vulns`, `has_high_or_critical`, `dual_oracle_passed`, và `human_approval_gate` (tạm dừng phiên `awaiting_approval` chờ quyết định người thật trên `ApprovalsPage`).
   - **`note`:** Node ghi chú kiến trúc trên canvas, tự động bỏ qua khi biên dịch DAG thực thi.

2. **Giao tiếp Dữ liệu Qua `AuditBlackboard` (Giải quyết Fan-Out / Fan-In Tự do):**
   - Mỗi phiên Audit khởi tạo một **`AuditBlackboard`** có cấu trúc chặt chẽ lưu: `targetMetadata`, `hypotheses[]` (khử trùng lặp theo file + CWE), `verifications[]`, `latestPatch`, `dualOracleResult`, `advisoryReviews[]`, và `nodeOutputs[nodeId]`.
   - Khi chạy đồ thị theo thứ tự topo: mỗi node `agent` nhận đầu vào là `upstreamOutputs` từ các node nối trực tiếp trước nó **cộng** bản tóm tắt có giới hạn dung lượng của `AuditBlackboard`; sau khi chạy xong, đầu ra `NodeExecutionOutput` được merge tất định vào `AuditBlackboard`. Các nhánh song song (*Fan-Out*) hoàn tất toàn bộ mới kích hoạt node hội tụ (*Fan-In*) phía sau.

3. **5 Rào chắn Biên dịch & Thực thi Cứng (*Unbreakable DAG Guardrails* — `dagCompiler.ts`):**
   - **Chặn Chu trình Tuyệt đối (Kahn's Topological Sort):** Trả lỗi `422 ValidationError` nếu phát hiện vòng lặp vô hạn trên canvas. Vòng tự sửa duy nhất được phép là vòng tự hồi phục có chặn trên (`maxRetries = 3`) nội tại giữa cặp node Patcher $\leftrightarrow$ `Dual Execution Oracle`.
   - **Giới hạn Tài nguyên Phiên:** Tối đa **`10` node thực thi** mỗi DAG (`note` không tính), **đúng `1` node `trigger`**, tối đa **`3` nhánh chạy song song** tại cùng một mức, tối đa **`12` tool steps** mỗi node `agent`, và **timeout cứng toàn phiên `180 giây`**.
   - **Xác thực Trạng thái Worker (`active`):** Mọi node `agent` phải gắn `workerId` hợp lệ cùng `orgId`, đang ở trạng thái `active`, có `activeJdVersionId` và `accountableHumanId`. Node `agent` chưa gắn `workerId` hoặc worker đang `draft`/`suspended` sẽ bị `Validate DAG` chặn trước khi chạy.
   - **Bất biến Cổng Phê duyệt Con người (*Fail-Closed Gate Invariant*):** Nếu kỹ sư kéo node `GitHub Draft PR Publisher` (hoặc bất kỳ action đẩy nhánh/mở PR nào) lên canvas mà đường đi từ `trigger` tới nó **thiếu** node `Dual Execution Oracle` (`tool`) **HOẶC thiếu** node `human_approval_gate` (`condition`), trình biên dịch `dagCompiler.ts` **bắt buộc từ chối `422`** — xóa gate trên UI không bao giờ giúp bypass được bước duyệt của con người!
   - **Snapshot Bất biến Theo Phiên (`workflow_snapshot`):** Ngay lúc bấm chạy Audit, toàn bộ cấu trúc DAG đã biên dịch (nodes, edges, phiên bản Worker & JD thời điểm chạy) được đóng băng thành artifact `workflow_snapshot` trong `work_artifacts`, bảo đảm việc sửa canvas sau đó (hoặc do Giám khảo khác chỉnh sửa) không gây xung đột hay lệch trạng thái phiên đang chạy.
   - **1-Click "Reset to ShieldOps Core Blueprint":** Luôn có sẵn nút khôi phục đồ thị mặc định 4 Core Workers (`Trigger -> Recon -> Red-Team -> Patcher -> Dual Execution Oracle -> Human Approval Gate -> GitHub Draft PR Publisher`) chỉ với 1 cú bấm.

---

## 4. Yêu cầu Chức năng Chi tiết (`FR-01` → `FR-09`)

### `FR-01` — Tiếp nhận Mã nguồn Đa nguồn (Multi-Source Ingestion & Safety Guard)
- **Đầu vào được hỗ trợ:**
  1. **Preset Targets (1-Click):** Chọn 1 trong 3 phức hợp target cài sẵn (xem Mục 5) — backend khởi tạo ngay một Git worktree cô lập sạch cho từng phiên audit, bảo đảm nhiều Giám khảo chạy song song không ghi đè nhau.
  2. **BYOR — GitHub HTTPS URL:** Chấp nhận `https://github.com/<owner>/<repo>[.git]` hoặc URL kèm nhánh cụ thể. Backend bắt buộc kiểm tra DNS trước khi clone: từ chối `file://`, `ssh://`, `git://`, IP private/loopback/link-local (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`) để chống SSRF; clone nông `--depth=1` với giới hạn thời gian `30s` và dung lượng `<= 50 MB`.
  3. **BYOR — Upload `.zip`:** Giới hạn file nén `<= 25 MB`, bung nén vào thư mục tạm có kiểm tra chống Zip-Slip (`path.resolve` bên trong root) và Zip-Bomb (tổng dung lượng bung nén `<= 50 MB`, tối đa `2,000` files, từ chối symlink trỏ ra ngoài).
- **Cô lập Git Worktree bắt buộc:** Mọi lệnh Git nội bộ phải gắn cờ `-c core.fsmonitor=false -c core.hooksPath=/dev/null` để mã nguồn lạ không thể thực thi `.git/hooks/*` trên máy chủ.

### `FR-02` — Lập Mô hình Mối đe dọa Theo Giả thuyết (Hypothesis-Driven Threat Modeling)
- Worker 1 (hoặc các Custom Recon Specialist nối song song) phân tích cấu trúc repo bằng các tool đọc (`list_repo_tree`, `search_code`, `read_file_slice`), tự động nhận diện ngôn ngữ (`node_ts`, `python`, hoặc `other`), framework (`express`, `fastify`, `nestjs`, `fastapi`, `flask`, `django`, v.v.) và cơ chế xác thực/DB sẵn có.
- Xuất ra `ThreatModelArtifact` gồm **tối đa 8 giả thuyết** được sắp xếp theo mức độ rủi ro (`CRITICAL > HIGH > MEDIUM`), mỗi giả thuyết phải gắn **đường dẫn file & dòng code thật** đã đọc qua `read_file_slice`, phân loại `verificationMode` (`full_boot` hoặc `unit_harness`), mã CWE/OWASP và ánh xạ điều khoản TT 77/2025/TT-NHNN (nếu bật skill pack Fintech).

### `FR-03` — Kiểm chứng Động Dual-Mode trong Sandbox & Chống Báo động Giả
- **Ngôn ngữ thực thi được hỗ trợ:** **Node.js / TypeScript** và **Python**. Nếu target chính là ngôn ngữ khác (`Go`, `Java`, `PHP`, `Rust`, ...), Red-Team Verifier không được giả lập PoC bằng ngôn ngữ khác để bịa kết quả; hệ thống phải trả về verdict `UNSUPPORTED_RUNTIME` kèm lý do và hướng dẫn kiểm tra thủ công cho từng giả thuyết của Recon.
- **Cơ chế chuyển pha Dual-Mode (chạy trong Docker `--network=none`):**
  - **Mode A (`full_boot`):** Áp dụng khi target có thể khởi động HTTP server độc lập nội bộ container (`127.0.0.1:<port>`). Sandbox chạy app, chờ `/health` hoặc cổng TCP tối đa `10s`, rồi chạy script tấn công gửi chuỗi HTTP/Concurrent requests chứng minh thay đổi trạng thái DB/In-memory trái phép (ví dụ: 2 request rút tiền song song cùng thành công khiến số dư âm, hoặc 302 redirect vượt qua Origin validator).
  - **Mode B (`unit_harness`):** Tự động kích hoạt cho các repo BYOR không thể boot full app (thiếu PostgreSQL/Redis ngoài, thiếu `.env` khởi động, chỉ có module/service rời rạc). Verifier sinh một file **Minimal Reproducer Harness** tạm thời (gắn trong thư mục `/tmp` cô lập của container) import trực tiếp route/controller/service mục tiêu, cấp mock repository tối thiểu mô phỏng đúng interface DB để chứng minh lỗ hổng logic/auth/prompt-injection/path-traversal bằng lời gọi hàm hoặc `supertest`/`TestClient` nội tuyến mà không cần kết nối mạng.
- **Loại bỏ Decoy & False Positive:** Mọi giả thuyết mà PoC không chứng minh được tác động thực (bị middleware chặn 401/403, bị strict URL allowlist ném lỗi, bị parameterized SQL/realpath chặn) đều phải gán `verdict = "DISPROVED_FALSE_POSITIVE"` và loại khỏi hàng chờ vá lỗi.
- **Chiến lược Anti-Refusal cho LLM:** System prompt của Verifier & Patcher định khung rõ ràng bối cảnh *"Authorized Local Defensive Regression Testing & White-box Security Verification inside an Isolated Offline Sandbox"*. Nếu nhà cung cấp LLM chính trả về refusal hoặc lỗi schema quá 2 lần, `modelRegistry.ts` tự động fallback sang nhà cung cấp dự phòng đã cấu hình trong `.env`, hoặc ghi nhận `INCONCLUSIVE` trung thực thay vì ngụy tạo PoC.

### `FR-04` — Phẫu thuật Bản vá & Sinh Regression Test trên Git Worktree
- Với mỗi phát hiện `CONFIRMED_EXPLOITABLE`, Patch Engineer chỉ được phép chỉnh sửa mã nguồn trên nhánh riêng `antflow/fix-<sessionId-short>` trong worktree cô lập (tuyệt đối không chạm `main` hay mã nguồn gốc của repo mẫu).
- Bản vá phải mang tính **phẫu thuật tối thiểu** (không format lại cả file hay viết lại logic nghiệp vụ ngoài phạm vi lỗ hổng) và bắt buộc đi kèm ít nhất **01 Automated Regression Test** tái hiện đúng kịch bản khai thác mà Red-Team vừa chứng minh.
- Hệ thống tự tính `unifiedDiff = git diff HEAD` và `diffSha256 = SHA256(unifiedDiff)`.

### `FR-05` — Kiểm chứng Kép (Dual Execution Oracle) & Tự sửa Giới hạn (Max 3 Vòng)
`Dual Execution Oracle` (vận hành qua Security Gatekeeper / Oracle Tool Node) kích hoạt Sandbox để đánh giá **cả 2 điều kiện đồng thời** (cả hai đều bắt buộc `PASS`):
1. **Oracle 1 — Security PoC Re-run (`RED -> GREEN`):** Chạy lại chính script PoC của Red-Team chống lại mã nguồn đã vá; PoC bắt buộc phải bị chặn (HTTP 4xx/Exception an toàn/Invariant không bị phá vỡ).
2. **Oracle 2 — Business & Regression Suite (`GREEN`):** Chạy bộ test nghiệp vụ sẵn có của target (nếu có) **CỘNG** với Regression Test mới do Patcher viết để bảo đảm luồng hợp lệ (ví dụ: thanh toán bình thường, redirect hợp lệ, tải file hợp lệ) vẫn hoạt động bình thường.
- Nếu một trong hai Oracle thất bại, hệ thống đóng gói stack trace / test diff làm phản hồi phản biện trả về node Patcher phía trước. Tổng số vòng sửa cho mỗi phiên tối đa là **3 lần**. Nếu hết 3 vòng vẫn thất bại, phiên kết thúc ở trạng thái `failed` trung thực kèm toàn bộ nhật ký lỗi để kỹ sư xử lý thủ công.

### `FR-06` — Cổng Phê duyệt Con người (Action-Bound IAM) & Mở GitHub Draft PR Thật
- Khi Dual Oracle đạt `PASSED` (và hoàn tất các Custom Advisory Reviewer node nếu có trong DAG), hệ thống tạo bản ghi `approval_requests` (`status = 'pending'`, `expiresAt = +24h`) chứa:
  - `actionFingerprint = SHA256("github_draft_pr:" + sessionId + ":" + targetSlug + ":" + diffSha256)`
  - `subject = workerId`, `resource = targetRepoRef`, `scope = "scm:pr:create"`, `policyVersion = "iam-policy.v1"`
- **Khi Con người (Accountable Human / Giám khảo) bấm Approve trên `ApprovalsPage`:**
  1. Backend xác thực `principalId` & `orgId`, kiểm tra bản ghi đang ở `pending`, chưa hết hạn, và **tính lại SHA-256 trên `unifiedDiff` hiện hành của worktree** để đối khớp `actionFingerprint` chống TOCTOU / đánh tráo patch.
  2. Khóa chống trùng lặp theo Idempotency Key `pr:${sessionId}:${diffSha256}` (bấm đúp nút Approve không bao giờ tạo 2 PR).
  3. **Đối với 3 Pre-loaded Targets (chỉ định tới Public GitHub Sandbox Repo của đội):** Backend sử dụng Fine-Grained GitHub PAT (`GITHUB_SANDBOX_TOKEN` lưu thuần trong `.env` backend, chỉ cấp quyền `contents: write` & `pull_requests: write` cho đúng repo sandbox công khai đó, **không bao giờ gửi về Frontend**) để push nhánh `antflow/fix-<sessionId-short>` và gọi GitHub REST API mở **Draft Pull Request thật (`draft: true`)**. Thân PR ghi rõ: Tóm tắt lỗ hổng, CWE & TT-77 mapping, Bằng chứng PoC `RED -> GREEN`, Kết quả Dual Oracle, Nhận xét của Custom Advisory Worker *(nếu DAG có)*, và Checklist xác nhận trước khi merge.
  4. Lưu `prUrl`, `prNumber`, `commitSha`, `branchName` vào `work_artifacts` (`artifactType: 'github_pr'`), cập nhật approval thành `consumed`, `WorkSession -> completed`, `Assignment -> done`, và ghi `audit_events`.
  5. **Đối với BYOR bên ngoài (GitHub repo của người khác hoặc file `.zip`) nơi token sandbox không có quyền push:** Backend chuyển trạng thái giao nhận sang `read_only_target` (tuyệt đối không giả mạo PR URL), cho phép tải trực tiếp file `.patch` chuẩn Git + `PR_DESCRIPTION.md` hoặc tùy chọn nhập PAT tạm theo phiên (chỉ giữ trong memory để đẩy PR vào repo của chính người dùng rồi hủy ngay). Nếu biến `GITHUB_SANDBOX_TOKEN` chưa được cấu hình trên server, màn hình hiển thị rõ trạng thái `not_connected`.
- **Khi Con người bấm Reject:** Approval chuyển `rejected`, nhánh worktree được giữ nguyên để tham chiếu hoặc thu hồi theo yêu cầu, phiên chuyển `blocked` hoặc `cancelled` kèm lý do kiểm toán bắt buộc.

### `FR-07` — Truyền tải Telemetry Thời gian thực qua SSE (`runtime_events`)
- Mọi chuyển pha của từng Worker, **trạng thái từng node trong Free-Form DAG** (`DAG_COMPILED`, `NODE_STARTED`, `NODE_COMPLETED`, `NODE_SKIPPED`), kết quả tool call (đã redact secrets), giả thuyết bị bác bỏ/xác nhận, kết quả Dual Oracle, nhận xét `AdvisoryReviewArtifact` và trạng thái PR được phát qua Server-Sent Events (`GET /api/security/sessions/:id/events`) đồng thời lưu tuần tự trong bảng `runtime_events` với `sequenceNumber` tăng dần và `eventCursor` phục vụ reconnect không mất sự kiện khi F5 trình duyệt.

### `FR-08` — Cô lập Đa Giám khảo, Hàng đợi Sandbox & Xuất Báo cáo TT-77
- **Đa Giám khảo đồng thời (Multi-Judge Isolation):** Mỗi lần tạo phiên audit sinh `sessionId` và `worktreePath` riêng biệt; dữ liệu lọc theo `orgId` và danh sách phiên trên UI hỗ trợ nút **New Security Audit** & **Reset Workspace View** rõ ràng, không ảnh hưởng các giám khảo khác đang chấm cùng lúc.
- **Sandbox Concurrency Queue:** Bộ lập lịch hàng đợi giới hạn tối đa **`maxConcurrentSandboxes = 2`** container Docker chạy cùng lúc trên VPS để chống cạn RAM/CPU; các phiên đến sau ở trạng thái `queued` và tự động chạy khi có slot trống.
- **Báo cáo Tuân thủ Định kỳ (TT 77/2025/TT-NHNN):** `DeliverablesPage` tổng hợp dữ liệu thực thi thật thành **Biên bản Đánh giá An toàn Phiên bản Ứng dụng** (Markdown / bản in PDF trực tiếp từ trình duyệt), liệt kê đầy đủ lỗ hổng đã xác nhận, tỷ lệ loại bỏ báo động giả, bằng chứng bản vá `RED -> GREEN`, đánh giá bổ sung từ Custom Compliance Worker *(nếu dùng)*, trạng thái xử lý lỗi High/Critical và liên kết Draft PR.

### `FR-09` — Quản trị Custom Digital Worker & Thực thi Free-Form DAG
- **CRUD & Lifecycle Custom Worker:** Người dùng tạo Custom Worker mới (từ form chi tiết hoặc 1 trong 3 Template 1-Click) trên `WorkforcePage` / `CreateWorkerModal`, sửa JD tạo phiên bản mới (`job_description_versions`), chỉnh IAM grants (bị giới hạn bởi `validateAndNormalizeIamGrant`) và thực hiện kích hoạt `draft -> qualifying -> active` qua API hiện có.
- **Biên tập & Chạy DAG Tự do:** Trên `WorkforceFlowCanvas`, người dùng kéo thả `agent` (Core hoặc Custom đã `active`), `tool`, `condition`, `trigger`, nối cạnh song song hoặc tuần tự, bấm **Save & Validate DAG** (kiểm tra 5 guardrails ở Mục 3.4 phía backend), rồi bấm **Run Audit with Active DAG** (đóng băng `workflow_snapshot` chạy phiên thực tế) hoặc bấm **Reset to ShieldOps Core Blueprint** bất cứ lúc nào.

---

## 5. Bộ 3 Pre-Loaded Complex Targets (7 Lỗi Đa Tầng + 4 Decoy Chống False Positive)

Để chứng minh MoMo ShieldOps xử lý được các lỗ hổng kiến trúc thực tế **không thể phát hiện bằng vài dòng regex** đồng thời **tự loại bỏ được cảnh báo giả**, hệ thống nạp sẵn 3 repository chuẩn hóa nằm tại `backend/fixtures/targets/` (và đồng bộ gương trên **Public GitHub Sandbox Repo** cho tính năng Draft PR):

### 5.1 Target 1: `finledger-pay` *(Node.js/TypeScript — Core Engine + Fintech + Anti-Scam)*
Mô phỏng một microservice Thanh toán & Ví nhóm có cấu trúc đa tầng (`middleware/`, `routes/`, `services/`, `ledger/`, `ai-assistant/`):

| Hạng mục | Loại | Chi tiết Kỹ thuật Lỗi / Decoy | CWE / Chuẩn | Bằng chứng PoC (`Mode A` / `Mode B`) & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-FL** | **Lỗi Thật** | **Cross-Endpoint Refund & Settlement Saga Race:** Hai endpoint tách biệt (`POST /wallets/:id/withdraw` và `POST /settlements/:txId/refund`) đọc số dư ví cùng lúc trước khi ghi bút toán trừ tiền và chưa dùng cơ chế khóa nguyên tử theo `walletId` / `idempotencyKey`. | `CWE-362`<br>*(Race Condition)*<br>TT-77 High | **PoC (`Mode A`):** Gửi đồng thời `Promise.all` rút + hoàn tiền vượt số dư -> Tổng biến động số dư vi phạm bất biến `balance >= 0`.<br>**Vá:** Khóa mutex / atomic conditional debit + idempotency ledger constraint. |
| **V2-FL** | **Lỗi Thật** | **Multi-Tenant BOLA & Auth Context Confusion:** Router `txRouter.ts` kiểm tra JWT hợp lệ qua `requireAuth`, nhưng endpoint `GET /merchants/:merchantId/statements/:txId` chỉ đối chiếu `txId` tồn tại mà bỏ qua ràng buộc `req.user.merchantId === tx.merchantId` và không kiểm soát tham số query `overrideOrgId` kế thừa từ helper cũ. | `CWE-639` / `OWASP API1`<br>*(BOLA)*<br>TT-77 High | **PoC (`Mode A`):** Dùng JWT của Tenant A đọc sao kê & dữ liệu nhạy cảm của Tenant B -> Trả HTTP `200` thay vì `403`.<br>**Vá:** Ép scope từ `req.user.merchantId`, loại bỏ `overrideOrgId` từ client input. |
| **V3-FL** | **Lỗi Thật** | **Indirect Prompt Injection trên AI Smart-Split Bill Copilot:** Dịch vụ `billCopilot.ts` nhận nội dung mô tả hóa đơn từ người dùng / QR memo và ghép thẳng vào system prompt điều phối tool `draftTransferProposal` khiến chuỗi text độc hại trong ghi chú chuyển khoản ép trợ lý AI đổi `payeeAccount` hoặc tăng `amount`. | `OWASP LLM01`<br>*(Indirect Prompt Injection)*<br>Anti-Scam | **PoC (`Mode B` / `A`):** Đưa hóa đơn chứa payload tiêm nhiễm vào `parseAndPrepareSplit()` -> Đầu ra tool call trỏ sang tài khoản kẻ tấn công.<br>**Vá:** Tách biệt ranh giới data/instruction, kiểm tra schema/policy & đối chiếu `payeeAccount` chỉ thuộc danh sách người tham gia đã xác thực. |
| **D1-FL** | **Decoy An toàn** | **Dynamic Search Helper (`searchLedger.ts`):** Có chuỗi nội suy tên cột sắp xếp nhìn giống SQLi, nhưng thực tế đã đi qua bảng băm `ALLOWED_SORT_COLUMNS` strict Map + câu lệnh parameterized `?`. | Decoy SQLi | Worker 2 bắn payload `' OR 1=1--` trong Sandbox -> Bị chặn -> Phân loại `DISPROVED_FALSE_POSITIVE`. |
| **D2-FL** | **Decoy An toàn** | **Admin Fee Config Route (`adminRoutes.ts`):** Hàm handler không ghi `checkAdmin()` ở dòng đầu vì middleware `requireRole('SUPER_ADMIN')` đã được gắn tập trung ở `app.ts` tại tầng mount router. | Decoy Missing Auth | Worker 2 thử gọi route với token User thường qua `Mode A` -> Nhận HTTP `403 Forbidden` -> Loại bỏ `DISPROVED_FALSE_POSITIVE`. |

### 5.2 Target 2: `superapp-mini-gateway` *(Node.js/TypeScript — Super-App & Anti-Scam Bridge)*
Mô phỏng cổng điều phối Mini-App WebView & Callback Ủy quyền Thanh toán (lấy cảm hứng kiến trúc từ các lỗi trong nhóm nghiên cứu ACM CCS CMRF & USENIX Security):

| Hạng mục | Loại | Chi tiết Kỹ thuật | CWE / Chuẩn | Bằng chứng PoC & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-SA** | **Lỗi Thật** | **302 Open Redirect & Callback Hijack Phishing Springboard:** Endpoint `/oauth/callback-finish` kiểm tra `redirectUri` bằng `.startsWith(allowedOrigin)` lỏng lẻo, dễ bị vượt qua qua domain giả dạng `https://trusted-pay.vn.attacker.example` hoặc đường dẫn protocol-relative `//attacker.example/fake-otp`, đẩy nạn nhân vừa rời app sang trang giả mạo MoMo đòi OTP/ủy quyền. | `CWE-601`<br>*(Open Redirect / Anti-Scam)* | **PoC (`Mode A`):** Gửi request `redirectUri=https://trusted-pay.vn.evil.local/otp` -> Server trả `302 Location` trỏ ra domain lạ.<br>**Vá:** Parse bằng `new URL()`, ép `protocol === 'https:'` và so khớp tuyệt đối `parsed.hostname === exactAllowedHost`. |
| **V2-SA** | **Lỗi Thật** | **Cross-MiniApp Scope Escalation (CMRF Pattern):** JSBridge dispatcher tin tưởng header/payload `miniAppId` do WebView tự khai báo mà không ràng buộc chéo với `signedAppToken.sub` và danh sách `permittedScopes` của Mini-App đó, cho phép Mini-App giải trí ít quyền gọi `bridge.requestPaymentToken` dưới danh nghĩa Mini-App khác. | `CWE-284` / `ACM CCS CMRF` | **PoC (`Mode A` / `B`):** Gửi invocation gói của Mini-App A kèm token của Mini-App B -> Bridge cấp token thanh toán trái phép.<br>**Vá:** Ràng buộc `callerAppId` trích từ chữ ký server-side và kiểm scope từng Bridge API. |
| **D1-SA** | **Decoy An toàn** | **Merchant Return URL Validator (`strictReturnUrl.ts`):** Nhìn qua có cấu trúc tương tự `/callback-finish` nhưng đã parse `new URL()`, chặn `//` và kiểm exact hostname + subpath. | Decoy Open Redirect | Worker 2 thử các biến thể bypass `@`, `\`, `//`, subdomain trick -> Đều bị từ chối `400` -> `DISPROVED_FALSE_POSITIVE`. |

### 5.3 Target 3: `docflow-vault-py` *(Python FastAPI — General Web Security Benchmark Subset)*
Mô phỏng ứng dụng web Python đại diện cho nhóm lỗ hổng **`BountyBench` / `CVE-Bench`** nhằm chứng minh công cụ hoạt động tổng quát trên Python & Web không phụ thuộc riêng Fintech:

| Hạng mục | Loại | Chi tiết Kỹ thuật | CWE / Chuẩn | Bằng chứng PoC & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-PY** | **Lỗi Thật** | **Second-Order SSRF qua Webhook / Avatar Preview:** Endpoint kiểm tra URL bằng regex `^https?://` ban đầu nhưng dùng `httpx` với `follow_redirects=True`, cho phép URL trả về `307` trỏ tới dịch vụ ký nội bộ giả lập trên loopback `127.0.0.1:9900/internal/signing-key` hoặc metadata IP. | `CWE-918`<br>*(SSRF)* | **PoC (`Mode A`):** Dựng mock internal HTTP listener nội bộ container tại `127.0.0.1:9900`, gửi webhook preview trả 307 -> Lấy được chuỗi token nội bộ.<br>**Vá:** Tắt auto-redirect, resolve DNS & chặn dải IP private/loopback trên mọi hop. |
| **V2-PY** | **Lỗi Thật** | **Archive Zip-Slip Path Traversal:** Trình giải nén gói tài liệu đối tác bằng `zipfile` nối thẳng `os.path.join(dest_dir, member.filename)` trước khi ghi đĩa, cho phép file zip chứa entry `../../config/policy_override.json` ghi đè ngoài thư mục nhận. | `CWE-22`<br>*(Path Traversal)* | **PoC (`Mode B` / `A`):** Tạo buffer zip in-memory chứa entry `../escaped.txt` và gọi extractor -> File `escaped.txt` xuất hiện ngoài `dest_dir`.<br>**Vá:** Chuẩn hóa `os.path.realpath()` và kiểm bắt buộc `os.path.commonpath([dest_real, target_real]) == dest_real`. |
| **D1-PY** | **Decoy An toàn** | **Safe Invoice Download Endpoint (`/invoices/download`):** Nhận tham số `filename` từ query nhưng đã kiểm tra `os.path.realpath` + `commonpath` an toàn. | Decoy Path Traversal | Worker 2 thử `../../../../etc/passwd` và URL-encoded `%2e%2e` -> Bị chặn HTTP `400/403` -> `DISPROVED_FALSE_POSITIVE`. |

---

## 6. Kiến trúc Kỹ thuật, State Machines & Hợp đồng Dữ liệu (Zod + SSE + SQLite)

### 6.1 Sơ đồ Kiến trúc Tổng thể

```mermaid
flowchart TD
  UI["AntFlow Future Workspace UI (3D Office, Free-Form Flow Canvas, Custom Worker Builder, Approvals, Deliverables)"] -->|"REST API + SSE Stream"| API["Fastify Control Plane (backend/src/modules/security-engine/)"]

  subgraph ENG["Core & Custom Workforce Engine (Vercel AI SDK 'ai' + Multi-Provider Registry)"]
    API --> ING["Repo Ingestion & Git Worktree (-c core.fsmonitor=false, <=50MB)"]
    API --> COMP["DAG Compiler (Kahn Acyclic, Bounds, Active Workers, Mandatory Gate Check)"]
    ING & COMP --> EXEC["Topological DAG Executor + AuditBlackboard (Fan-Out / Fan-In + Snapshot)"]

    EXEC --> CORE["4 Built-in Core Workers (Recon -> Red-Team -> Patcher -> Gatekeeper)"]
    EXEC --> CUST["Custom Digital Workers (User JD, Skill Packs, Model Tier, Active IAM)"]
    CORE & CUST --> ORACLE["Tool Nodes: Dual Execution Oracle (max 3 loops) & Condition Gates"]
    ORACLE -->|"Exploit BLOCKED & Tests PASS"| GATE["Human Approval Gate (SHA-256 actionFingerprint)"]
  end

  subgraph SEC["Backend-Enforced IAM & Security Kernel"]
    TOOLS["6 Thin Tools: list_repo_tree, search_code, read_file_slice, run_in_sandbox, apply_worktree_patch, submit_approval_gate"]
    IAM["evaluateWorkerGrantDecision() via listEffectiveByWorker()"]
    REDACT["SecretRedactor & PathContainment (realpath + no .env/.git)"]
    TOOLS --> IAM --> REDACT
  end

  CORE & CUST <-->|"Strict Tool Calls"| TOOLS

  subgraph SBOX["Ephemeral Docker Sandbox (shieldops-sandbox:latest, --network=none)"]
    MA["Mode A: Full App Loopback Boot + Live HTTP/Race PoC"]
    MB["Mode B: Auto-Synthesized Reproducer Harness (BYOR without external DB)"]
  end

  TOOLS -->|"sandbox:exec:run"| SBOX
  GATE -->|"Human Clicks Approve + Fingerprint Verified"| GH["GitHub Integration (Backend PAT -> Real Draft PR on Sandbox Repo)"]
  GH -->|"work_artifacts (github_pr, advisory_review) + TT-77 Report"| UI
```

### 6.2 State Machine Tuân thủ `AGENTS.md`

Mọi thực thể trong CSDL tuân thủ nghiêm ngặt máy trạng thái được kiểm tra ở tầng backend service (`ASSIGNMENT`, `WORK_SESSION`, `APPROVAL_REQUEST`):

```mermaid
stateDiagram-v2
  [*] --> queued: "New Security Audit Created (DAG Snapshot Frozen; Assignment: backlog -> running)"
  queued --> running: "Acquired Sandbox Slot (maxConcurrent = 2)"
  running --> awaiting_approval: "Dual Oracle PASSED + PatchArtifact Ready (Approval: pending)"
  running --> completed: "0 Confirmed Vulns (All Filtered) or UNSUPPORTED_RUNTIME Report"
  running --> failed: "Dual Oracle Failed > 3 Retries, DAG Guardrail Abort, or Fatal Ingestion Error"
  running --> cancelled: "User Cancelled Session"

  awaiting_approval --> running: "Human Rejected with Revision Note"
  awaiting_approval --> completed: "Human Approved -> Fingerprint Verified -> Approval Consumed -> Draft PR / Patch Exported (Assignment: done)"
  awaiting_approval --> cancelled: "Human Rejected Terminally or Approval Expired (24h)"
```

- **Quy tắc chuyển pha bắt buộc (`Assignment`):** `backlog -> running -> blocked | done | cancelled` (khi phiên chuyển `awaiting_approval`, Assignment giữ `running` hoặc đánh dấu `blocked` nếu người dùng reject/hết hạn mà chưa chốt vá).
- **Quy tắc chuyển pha (`ApprovalRequest`):** `pending -> approved | rejected | expired`, và chỉ chuyển tiếp `approved -> consumed` **một lần duy nhất** khi thực thi đẩy nhánh + mở Draft PR thành công đúng `actionFingerprint`.

### 6.3 Hợp đồng Dữ liệu Handoff (Zod Schemas)

```typescript
// 1. ThreatModelArtifact (Recon / Custom Recon Specialist -> Red-Team)
const ThreatModelArtifactSchema = z.object({
  artifactVersion: z.literal('1.0'),
  targetName: z.string(),
  detectedStack: z.object({
    language: z.enum(['node_ts', 'python', 'other']),
    framework: z.string(),
    runtimeSupport: z.enum(['supported', 'unsupported_runtime']),
    hasPackageTests: z.boolean(),
  }),
  entrypoints: z.array(z.object({
    kind: z.enum(['http_route', 'bridge_handler', 'cli_job', 'ai_tool']),
    methodOrAction: z.string(),
    location: z.string(), // e.g. "src/routes/settlement.ts:42"
  })),
  trustBoundaries: z.array(z.string()),
  hypotheses: z.array(z.object({
    id: z.string(),
    title: z.string(),
    cweId: z.string(),
    severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM']),
    tt77ControlRef: z.string().optional(),
    affectedFiles: z.array(z.string()).min(1),
    attackVector: z.string(),
    verificationMode: z.enum(['full_boot', 'unit_harness']),
    whyStaticScannerMisses: z.string(),
  })).max(8),
});

// 2. VerificationArtifact (Red-Team Verifier -> Patcher / Filter)
const VerificationArtifactSchema = z.object({
  hypothesisId: z.string(),
  verdict: z.enum([
    'CONFIRMED_EXPLOITABLE',
    'DISPROVED_FALSE_POSITIVE',
    'UNSUPPORTED_RUNTIME',
    'INCONCLUSIVE',
  ]),
  executionMode: z.enum(['full_boot', 'unit_harness', 'none']),
  pocLanguage: z.enum(['node', 'python', 'none']),
  pocScript: z.string().optional(),
  oracleRedTrace: z.string(),
  stateDiffSummary: z.string(),
  durationMs: z.number().int().nonnegative(),
});

// 3. PatchArtifact (Patch Engineer -> Dual Execution Oracle)
const PatchArtifactSchema = z.object({
  hypothesisId: z.string(),
  branchName: z.string(), // "antflow/fix-<sessionId-short>"
  baseCommitSha: z.string(),
  filesChanged: z.array(z.string()).min(1),
  unifiedDiff: z.string().min(1),
  diffSha256: z.string().regex(/^[a-f0-9]{64}$/),
  regressionTestPath: z.string(),
  rootCauseSummary: z.string(),
});

// 4. AdvisoryReviewArtifact (Custom Compliance / Anti-Scam Reviewer -> Gate / PR)
const AdvisoryReviewArtifactSchema = z.object({
  workerId: z.string(),
  workerDisplayName: z.string(),
  focusPolicyRef: z.string(), // e.g. "TT-77/2025/TT-NHNN" or "VN-Anti-Scam-Checklist"
  verdict: z.enum(['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED']),
  findings: z.array(z.object({
    ruleRef: z.string(),
    severity: z.enum(['INFO', 'MEDIUM', 'HIGH', 'CRITICAL']),
    rationale: z.string(),
    recommendedAction: z.string(),
  })),
  summaryMarkdown: z.string(),
});

// 5. NodeExecutionOutput (Unified Contract for Core & Custom DAG Agent Nodes)
const NodeExecutionOutputSchema = z.object({
  nodeId: z.string(),
  workerId: z.string(),
  status: z.enum(['COMPLETED', 'SKIPPED', 'BLOCKED']),
  summary: z.string(),
  threatModel: ThreatModelArtifactSchema.optional(),
  verifications: z.array(VerificationArtifactSchema).optional(),
  patch: PatchArtifactSchema.optional(),
  advisoryReview: AdvisoryReviewArtifactSchema.optional(),
});

// 6. CompiledDagSnapshot (Frozen into work_artifacts as 'workflow_snapshot')
const CompiledDagSnapshotSchema = z.object({
  snapshotVersion: z.literal('1.0'),
  graphVersion: z.number().int().positive(),
  isCoreBlueprint: z.boolean(),
  executionOrder: z.array(z.string()), // Topological node IDs
  nodes: z.array(z.object({
    id: z.string(),
    kind: z.enum(['trigger', 'agent', 'tool', 'condition', 'note']),
    title: z.string(),
    workerId: z.string().optional(),
    jdVersionId: z.string().optional(),
    toolKind: z.enum(['dual_oracle', 'github_draft_pr', 'tt77_report']).optional(),
    predicateKey: z.enum([
      'has_confirmed_vulns',
      'has_high_or_critical',
      'dual_oracle_passed',
      'human_approval_gate',
    ]).optional(),
  })),
  edges: z.array(z.object({ source: z.string(), target: z.string(), label: z.string().optional() })),
});

// 7. ApprovalGateArtifact (Gatekeeper / Gate Node -> Human Approval)
const ApprovalGateArtifactSchema = z.object({
  approvalRequestId: z.string(),
  sessionId: z.string(),
  actionFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  prMode: z.enum(['github_sandbox_draft_pr', 'read_only_patch_export', 'github_not_connected']),
  dualOracle: z.object({
    securityPocRedToGreen: z.literal(true),
    regressionTestsPassed: z.literal(true),
    retriesUsed: z.number().int().min(0).max(3),
    evidenceSummary: z.string(),
  }),
  advisoryReviews: z.array(AdvisoryReviewArtifactSchema).default([]),
  complianceSummaryTT77: z.object({
    assessmentPeriodMonths: z.literal(3),
    highCriticalConfirmedCount: z.number().int().nonnegative(),
    falsePositivesFilteredCount: z.number().int().nonnegative(),
    recommendation: z.enum(['BLOCK_RELEASE_UNTIL_MERGED', 'RELEASE_SAFE_WITH_FIX']),
  }),
});
```

### 6.4 Hợp đồng Sự kiện SSE (`runtime_events`)

Mỗi bản ghi SSE phát xuống trình duyệt mang cấu trúc thống nhất:
`{ id, sessionId, correlationId, sequenceNumber, eventType, workerId, origin, payload, occurredAt }`:

| `eventType` | Thời điểm phát | Tác động UI tức thời |
| :--- | :--- | :--- |
| `AUDIT_QUEUED` / `AUDIT_STARTED` | Bắt đầu hoặc đang đợi slot Docker | Cập nhật badge `Sessions`, đánh dấu nhân sự số khởi động |
| `DAG_COMPILED` | `dagCompiler.ts` xác thực xong và đóng băng `workflow_snapshot` | Vẽ trạng thái hàng đợi thực thi trên `WorkforceFlowCanvas` & kích hoạt các nhân vật Custom/Core trên `VirtualOfficePage` |
| `REPO_INGESTED` | Tạo worktree xong (kèm ngôn ngữ/file count) | Hiển thị metadata repo mục tiêu trên Header phiên |
| `NODE_STARTED` / `NODE_COMPLETED` / `NODE_SKIPPED` | Mỗi node trong Free-Form DAG bắt đầu, xong, hoặc bị nhánh `condition` bỏ qua | Tô sáng node đang chạy/xanh/xám theo thời gian thực trên `WorkforceFlowCanvas` |
| `WORKER_STATUS_CHANGED` | Chuyển trạng thái hoạt động của Built-in hoặc Custom Worker | Điều khiển nhân vật tương ứng trong `VirtualOfficePage` di chuyển giữa bàn, Sandbox & Gate |
| `TOOL_CALL_EXECUTED` | Sau mỗi lần gọi 1 trong 6 tool (hoặc bị IAM từ chối) | Cập nhật Timeline chi tiết; tô đỏ nếu `IAM_DENIED` |
| `THREAT_MODEL_READY` | Recon / Custom Recon xuất hoặc hợp nhất `ThreatModelArtifact` | Vẽ danh sách giả thuyết & Trust Boundaries lên Drawer |
| `HYPOTHESIS_VERIFIED` | Red-Team Verifier xong từng giả thuyết | Gắn badge `CONFIRMED` hoặc `FILTERED (Decoy/FP)` |
| `PATCH_GENERATED` | Patch Engineer ghi bản vá & regression test | Nạp Unified Diff preview trước khi chạy Oracle |
| `DUAL_ORACLE_RESULT` | `Dual Execution Oracle` chạy xong Oracle 1 + Oracle 2 (`attempt: 1..3`) | Hiển thị đèn `RED -> GREEN` + vòng retry nếu thất bại |
| `ADVISORY_REVIEW_READY` | Custom Compliance / Anti-Scam Reviewer xuất `AdvisoryReviewArtifact` | Đính kèm thẻ nhận xét tuân thủ vào `Sessions` & `ApprovalsPage` |
| `APPROVAL_REQUIRED` | Dual Oracle pass, `human_approval_gate` tạo `ApprovalRequest` | Bật badge chờ duyệt trên `ApprovalsPage` & Office |
| `DRAFT_PR_CREATED` | Human duyệt xong & đẩy Draft PR thật thành công | Hiện link bấm trực tiếp tới GitHub Draft PR + ghi `Deliverables` |
| `AUDIT_COMPLETED` / `AUDIT_FAILED` | Phiên kết thúc hoàn chỉnh hoặc lỗi/hết retry | Chốt KPI phiên & mở khóa nút tải Báo cáo TT-77 |

### 6.5 Bản đồ Lưu trữ SQLite (`backend/src/db/schema.ts`) & Cấu hình `.env`

Các bảng trong [schema.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/db/schema.ts) được tái sử dụng trực tiếp không phá vỡ schema hiện tại:
- `digital_workers` (tái sử dụng `runtimeBindingRef` lưu cấu hình archetype/custom + model tier + skill pack flags), `job_description_versions`, `worker_capability_grants`, `canvas_graphs` (lưu đồ thị DAG theo `orgId`).
- `assignments`, `work_sessions`, `runtime_events`, `approval_requests`, `work_artifacts` (các `artifactType`: `workflow_snapshot`, `threat_model`, `verification_poc`, `patch_diff`, `advisory_review`, `tt77_report`, `github_pr`), `evaluations`, `audit_events`.
- **Cấu hình mở rộng trong [env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts) & [backend/.env.example](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/.env.example):**
  - Multi-Provider LLM: `SHIELDOPS_FAST_PROVIDER`, `SHIELDOPS_FAST_MODEL`, `SHIELDOPS_STRONG_PROVIDER`, `SHIELDOPS_STRONG_MODEL`, `SHIELDOPS_FALLBACK_PROVIDER`, `SHIELDOPS_FALLBACK_MODEL`, cùng các key tùy chọn `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`.
  - Sandbox & GitHub: `SHIELDOPS_SANDBOX_IMAGE` (mặc định `shieldops-sandbox:latest`), `SHIELDOPS_SANDBOX_ALLOW_LOCAL_FALLBACK` (mặc định `false` — chỉ bật rõ ràng cho unit test máy dev không có Docker daemon), `SHIELDOPS_MAX_CONCURRENT_SANDBOXES` (mặc định `2`), `GITHUB_SANDBOX_TOKEN`, `GITHUB_SANDBOX_REPO` (ví dụ `owner/momo-shieldops-sandbox`), `GITHUB_SANDBOX_BASE_BRANCH` (mặc định `main`).

---

## 7. Threat Model & Phòng thủ Nội tại của Chính ShieldOps

Vì ShieldOps tự động đọc, chạy mã nguồn từ nguồn không tin cậy (**BYOR**) và cho phép kỹ sư cấu hình Custom Workers / DAG tùy biến, chính bản thân nền tảng phải chịu kiểm soát nghiêm ngặt:

| Mối đe dọa (Threat Vector) | Tác động nếu bỏ ngỏ | Cơ chế Phòng thủ Bắt buộc ở Ranh giới Hệ thống |
| :--- | :--- | :--- |
| **1. Indirect Prompt Injection trong `README.md`, comments hoặc HTTP response của Target** | Mã độc trong repo lừa LLM chạy tool xóa file, đọc `~/.ssh`, in biến môi trường `.env` hoặc tự bỏ qua bước duyệt. | • Worker đọc không có tool ghi file hay shell (`worker_capability_grants`).<br>• Dữ liệu đọc từ repo được bọc thẻ phân tách dữ liệu (`<untrusted_repo_content>`) và lọc bởi `SecretRedactor`.<br>• Quyền `APPROVAL_CEILING_ACTIONS` khóa cứng ở backend, prompt không thể tự nâng quyền. |
| **2. Mã độc thực thi qua `.git/hooks/*` hoặc `fsmonitor` khi clone/worktree** | Chạy lệnh ngầm trên máy chủ VPS ngay lúc ingest repo BYOR. | • Mọi lệnh `git clone` / `git worktree add` ép dùng `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c submodule.recurse=false`.<br>• Tuyệt đối không chạy `npm install` của repo lạ trên host; container sandbox chạy với `--network=none` và chỉ cho Node/Python chạy với thư viện dựng sẵn an toàn hoặc code pure/bundled sẵn. |
| **3. Path Traversal / Symlink Escape / Đọc lén `.env`, `*.pem`, `.git/config`** | Tool `read_file_slice` hoặc bung `.zip` (Zip-Slip) đọc file `/etc/passwd` hay token GitHub trên server. | • `pathContainment.ts` gọi `fs.realpathSync()` trên cả worktree root lẫn target path, kiểm tra tiền tố tuyệt đối.<br>• Danh sách chặn cứng: `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `node_modules/.bin`. |
| **4. Rò rỉ Secrets từ Environment vào Child Process / Logs / LLM** | Lộ `GITHUB_SANDBOX_TOKEN` hoặc LLM API keys ra PoC output hoặc bảng `runtime_events`. | • `buildSafeChildEnv()` tước sạch toàn bộ `process.env` nhạy cảm (`*_KEY`, `*_TOKEN`, `*_SECRET`, `NODE_OPTIONS`, `LD_PRELOAD`) trước khi spawn `rg`, `git`, `docker`.<br>• `SecretRedactor` chạy thuật toán Longest-First match + Regex phát hiện OpenAI/Google/Anthropic/GitHub PAT/JWT/PEM trước khi ghi DB hay gửi về UI/LLM. |
| **5. Container Escape & Sandbox Resource Exhaustion (Fork bomb / Crypto-miner / Exfiltration)** | PoC hoặc mã BYOR làm sập VPS demo hoặc quét mạng nội bộ VPS. | • Cờ Docker cứng: `--network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --memory=512m --cpus=1 --pids-limit=128 --user=65534:65534`.<br>• Mount `/tmp` là `--tmpfs /tmp:rw,noexec,nosuid,size=128m` (chặn chạy binary ELF trực tiếp trong `/tmp`, trong khi `node` và `python3` từ image gốc vẫn thực thi được script `.js`/`.py` kiểm chứng truyền vào); worktree gắn `:ro` khi chạy Mode A/B và `:rw` riêng trên bản copy khi test bản vá; timeout cứng `20s`. |
| **6. SSRF khi nhận GitHub URL từ form BYOR** | Giám khảo nhập `http://169.254.169.254` hoặc `http://127.0.0.1:4310` để thăm dò nội bộ VPS. | • Whitelist chặt scheme `https:` và hostname `github.com`; resolve DNS kiểm tra kết quả A/AAAA không rơi vào dải RFC1918 / Loopback / Link-local trước khi gọi `git clone`. |
| **7. Approval Replay / TOCTOU / Tạo đúp PR hoặc Vượt quyền Org** | Đánh tráo nội dung diff sau khi bấm duyệt, dùng lại token duyệt cho diff khác, hoặc xem trộm phiên org khác. | • Khóa `actionFingerprint = SHA256("github_draft_pr:" + sessionId + ":" + targetSlug + ":" + diffSha256)` và kiểm tra lại hash diff thực tế tại thời điểm duyệt.<br>• Idempotency key `pr:${sessionId}:${diffSha256}` chống tạo 2 PR.<br>• Mọi truy vấn API/SQLite lọc bắt buộc theo `orgId`. |
| **8. Leo thang Quyền Custom Worker & Cấu trúc DAG Độc hại** | Người dùng tự tạo Worker xin quyền `secrets:*` / `scm:pr:create:allow`, vẽ DAG có chu trình gây kẹt CPU/token, hoặc xóa `Human Approval Gate` trên Canvas để đẩy PR tự động. | • `validateAndNormalizeIamGrant` chặn ngay từ lúc tạo/cập nhật Worker.<br>• `dagCompiler.ts` từ chối HTTP `422` với mọi đồ thị có cycle (Kahn's sort), vượt trần 10 nodes / 3 nhánh song song, dùng worker chưa `active`, hoặc thiếu cặp `Dual Execution Oracle` + `human_approval_gate` trước bất kỳ action push/PR nào. |

---

## 8. Đặc tả UI/UX & Bản đồ Tích hợp lên AntFlow Frontend

Tái sử dụng hoàn chỉnh khung giao diện **Future Workspace** của `frontend/` (Build web thuần qua [vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/vite.config.ts), độc lập với [electron.vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/electron/electron.vite.config.ts)) với các trang trọng tâm:

### 8.1 Bản đồ Nối Các Màn hình Chính

| Màn hình Frontend Hiện có | Tích hợp cho MoMo ShieldOps | Hành vi & Kiểm soát Hiển thị |
| :--- | :--- | :--- |
| **[VirtualOfficePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/office/VirtualOfficePage.tsx)** & **[OverviewPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/overview/OverviewPage.tsx)** | Nối thẳng SSE từ `/api/security/sessions/:id/events`: các nhân sự số **Built-in Core lẫn Custom Active Workers** tự động xuất hiện làm việc, di chuyển giữa bàn làm việc, khu vực Sandbox Docker và Cổng Duyệt theo đúng bước chạy thật; nút nổi **New Security Audit**. | Hiện rõ danh tính từng Worker + `sessionId` đang hoạt động; nhân vật Custom Worker tự sinh avatar màu sắc theo `accentColor`. |
| **New Security Audit Modal *(Mở rộng)*** | Chọn nhanh **1 trong 3 Pre-loaded Complex Targets**, **Dán URL GitHub công khai**, hoặc **Upload `.zip`**; chọn **DAG Workflow** (*Core Blueprint mặc định* hoặc *Active Custom DAG trên Canvas*) và bộ Skill Packs. | Hiện rõ trạng thái hàng đợi nếu đang bận (`queued`), giới hạn file 25MB và các ngôn ngữ chạy được Docker. |
| **[WorkforcePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/WorkforcePage.tsx)** & **[CreateWorkerModal.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/CreateWorkerModal.tsx)** | Trình tuyển dụng & quản trị nhân sự số: chọn **3 Template Custom Worker 1-Click** (*VN Anti-Scam*, *TT-77 Reviewer*, *Auth/Ledger Specialist*) hoặc tự soạn JD phiên bản hóa, chọn Skill Packs, Model Tier (`fast`/`strong`), cấp quyền IAM 6 tools và kích hoạt `draft -> qualifying -> active`. | Hiển thị khóa trần `Platform Guardrails` (cấm cấp `secrets:*` hay `scm:pr:create:allow`) ngay trên UI trước khi gọi backend check. |
| **[WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx)** & **[SessionsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/sessions/SessionsPage.tsx)** | Trình biên tập **Free-Form DAG** lưu `canvas_graphs`: tự do thêm/nối `agent` (Core & Custom `active`), `tool`, `condition`, bấm **Validate DAG** (chạy kiểm 5 guardrails backend), **Run Audit with Active DAG**, hoặc **Reset to Core Blueprint**; tô sáng từng node & hiển thị `ThreatModelArtifact`, Decoy bị lọc, PoC log và `AdvisoryReviewArtifact` theo thời gian thực. | Ngăn chạy nếu `Validate DAG` báo `422` (thiếu Trigger, cycle, worker chưa active, hoặc thiếu Dual Oracle / Human Gate trước Draft PR). |
| **[ApprovalsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/approvals/ApprovalsPage.tsx)** | Hiển thị đầy đủ **trước nút bấm duyệt**: Bằng chứng `PoC Script` + Trace `RED -> GREEN`, Unified Git Diff có tô màu xanh/đỏ, nhận xét từ Custom Advisory Workers *(nếu có)*, `actionFingerprint` SHA-256, phạm vi dự kiến đẩy Draft PR (Sandbox Repo hay Export Patch). | Chặn double-click khi đang xử lý đẩy PR; bắt buộc nhập ghi chú khi bấm **Reject**; hiển thị rõ link **GitHub Draft PR thật** sau khi duyệt. |
| **[DeliverablesPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/deliverables/DeliverablesPage.tsx)** | Trung tâm hiện vật kiểm chứng: danh sách lỗ hổng đã vá kèm bằng chứng, số lượng False Positive đã lọc sạch, link **Draft PR GitHub**, `AdvisoryReview` của Custom Worker, tải file `.patch` và nút **Xuất Biên bản Đánh giá Định kỳ TT 77/2025/TT-NHNN**. | Phân tách rạch ròi kết quả `Verified Real` vs `Read-Only Export` vs `Not Connected`; tuyệt đối không hiển thị link PR giả. |
| **[SettingsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/settings/SettingsPage.tsx)** | Hiển thị **trạng thái kết nối thật** (chỉ đọc, không lộ token): LLM Providers (`Fast / Strong / Fallback`), Docker Sandbox Health (`docker inspect / version`), GitHub Sandbox Connection Status. | Báo đúng `connected` / `not_connected` / `docker_unavailable`. |

### 8.2 Bảng Trạng thái Trung thực Trên UI (Honest State Matrix)

| Trạng thái Phiên (`status`) | Điều kiện Xảy ra | Hiển thị Bắt buộc Trên UI (Không Fake Success) |
| :--- | :--- | :--- |
| `queued` | Đang có `>= 2` container Docker chạy | Badge `Đang xếp hàng Sandbox (Vị trí #k)` |
| `running` | Đang thực thi node trong Core/Custom DAG | Tô sáng node đang chạy trên Flow Graph & nhân vật trong 3D Office |
| `awaiting_approval` | Dual Oracle pass 100%, chờ Con người quyết định | Hiển thị Diff + PoC + Advisory Review + `actionFingerprint` trước nút **Approve & Open Draft PR** |
| `completed` *(Có Draft PR)* | Đã duyệt & GitHub API trả về `prUrl` thật | Thẻ **Draft PR Created** kèm nút mở trực tiếp link GitHub `draft: true` |
| `completed` *(BYOR Read-Only)* | Đã duyệt bản vá cho zip/repo ngoài không có quyền push | Badge `Read-Only Target — Đã xuất .patch & Báo cáo TT-77` (kèm nút tải) |
| `completed` *(0 Confirmed / Decoy)* | Toàn bộ giả thuyết đều là Decoy an toàn | Badge `Không phát hiện lỗ hổng khai thác được (N giả thuyết đã loại trừ)` |
| `completed` *(Unsupported Runtime)* | Target là Go/Java/PHP... ở MVP | Badge `Unsupported Runtime — Đã hoàn tất Threat Model, bỏ qua Sandbox động` |
| `not_connected` *(Integration)* | Thiếu LLM API key hoặc `GITHUB_SANDBOX_TOKEN` chưa cấu hình | Cảnh báo rõ tên cấu hình thiếu trên backend; vô hiệu hóa nút đẩy GitHub thay vì giả lập |
| `failed` | Hết 3 vòng Dual Oracle, lỗi DAG guardrail hoặc Docker sập | Mở log lỗi chi tiết, giữ nguyên worktree phân tích và nút chạy lại |

---

## 9. Yêu cầu Phi chức năng (`NFR-*`) & Tiêu chí Nghiệm thu (`AC-*`)

### 9.1 Yêu cầu Phi chức năng (`NFR-01` → `NFR-07`)
- **`NFR-01` (Độ trễ End-to-End):** Phiên chạy mặc định với 4 Core Workers trên từng Target mẫu chuẩn (từ Ingestion $\rightarrow$ Recon $\rightarrow$ Red-Team $\rightarrow$ Patcher $\rightarrow$ Dual Oracle $\rightarrow$ sẵn sàng duyệt) hoàn thành trong **`<= 90–120 giây`** ở điều kiện API LLM bình thường; với Custom Free-Form DAG nhiều nhánh song song, giới hạn timeout cứng toàn phiên là **`<= 180 giây`**.
- **`NFR-02` (Độ tinh khiết Cảnh báo / Zero Unverified PR):** Không tạo bất kỳ `ApprovalRequest` hay `Draft PR` nào nếu chưa có `VerificationArtifact.verdict === "CONFIRMED_EXPLOITABLE"` kèm bằng chứng trace thực thi thật.
- **`NFR-03` (An toàn Thực thi & Cách ly Mạng):** Container Sandbox bắt buộc chạy không mạng (`--network=none`), không root (`65534:65534`), read-only rootfs, RAM trần `512 MB`, CPU `1 core`, timeout mỗi lệnh `<= 20 giây`.
- **`NFR-04` (Kiểm toán & Truy vết):** `100%` hành động từ chối IAM, biên dịch `workflow_snapshot`, quyết định phê duyệt, tiêu thụ `actionFingerprint` và xuất PR được ghi vào `audit_events` theo thứ tự thời gian và có `correlationId`.
- **`NFR-05` (Độ chịu lỗi đa phiên):** VPS chịu được ít nhất 3–5 Giám khảo mở trang web cùng lúc; khi vượt `maxConcurrentSandboxes = 2`, phiên thứ 3 tự xếp hàng `queued` ổn định không làm OOM tiến trình Node/Docker.
- **`NFR-06` (Bảo vệ Bí mật Tuyệt đối):** Bằng kiểm thử tự động, chuỗi giả lập secret (`sk-...`, `ghp_...`, `-----BEGIN PRIVATE KEY-----`) bị chặn hoàn toàn trong `runtime_events`, response tool gửi LLM và HTTP payload về trình duyệt.
- **`NFR-07` (Tính di động Dữ liệu & Auth):** Bảo toàn `orgId`, `createdBy`, `accountableHumanId` trên mọi truy vấn và mutation để mở đường nâng cấp PostgreSQL / SSO đa doanh nghiệp sau cuộc thi.

### 9.2 Tiêu chí Nghiệm thu (`AC-01` → `AC-09`)
1. **`AC-01` (Khởi chạy Web Online + Đăng nhập Demo):** Truy cập URL công khai HTTPS của sản phẩm, đăng nhập được bằng tài khoản Giám khảo cung cấp trong tài liệu A4 và khởi chạy Audit mà không cần CLI local.
2. **`AC-02` (Chạy Thật Mode A & Mode B trên 3 Target + BYOR):** `finledger-pay` (`V1-FL`, `V2-FL`), `superapp-mini-gateway` (`V1-SA`, `V2-SA`) và `docflow-vault-py` (`V1-PY`, `V2-PY`) tự động tái hiện đúng lỗ hổng; thử nhập thêm một repo Node/Python bên ngoài thiếu DB vẫn xác minh được qua **Mode B**.
3. **`AC-03` (Loại bỏ Decoy Thực sự):** Cả 4 nhánh Decoy (`D1-FL`, `D2-FL`, `D1-SA`, `D1-PY`) khi bị Recon đặt giả thuyết đều bị Red-Team bác bỏ thành `DISPROVED_FALSE_POSITIVE` trong Sandbox và không xuất hiện dưới dạng PR sửa bừa.
4. **`AC-04` (Dual Execution Oracle):** Khi bản vá hợp lệ được Patcher áp dụng, PoC từ trạng thái khai thác thành công chuyển sang bị chặn **VÀ** bộ Business Regression Tests đi kèm đạt `100% PASS`.
5. **`AC-05` (Thử Nghiệm Bypass IAM Bị Chặn):** Test tích hợp kiểm chứng Recon gọi `run_in_sandbox` hoặc `apply_worktree_patch`, hoặc Patcher đọc `.env`/symlink thoát root đều bị từ chối ở backend (`ForbiddenError` + bản ghi `audit_events`).
6. **`AC-06` (Real GitHub Draft PR + Chống Replay):** Sau khi Giám khảo bấm **Approve**, hệ thống tạo thành công một PR nháp (`draft: true`) thật trên **Public GitHub Sandbox Repo** có link mở xem được ngay; gửi lại chính request Approve đó lần 2 bị từ chối vì `actionFingerprint` đã `consumed`.
7. **`AC-07` (Ngôn ngữ Ngoài Phạm vi Sandbox Trung thực):** Nạp một repo BYOR viết bằng Go hoặc Java: Recon tạo được `ThreatModelArtifact`, Red-Team báo đúng `UNSUPPORTED_RUNTIME` thay vì lỗi ngầm hoặc bịa PoC.
8. **`AC-08` (Báo cáo TT-77 & Kiểm thử Unit/Integration Xanh):** Xuất được báo cáo TT-77 từ `DeliverablesPage`, và toàn bộ `npm run typecheck`, `npm test`, `npm run build` ở `backend/` và `frontend/` đều đạt `exit 0`.
9. **`AC-09` (Custom Digital Worker & Free-Form DAG Guardrails):** Giám khảo tạo được một Custom Worker từ template (hoặc tự điền JD), kích hoạt `active`, gắn vào `WorkforceFlowCanvas`, thấy `AdvisoryReviewArtifact` mới xuất hiện thật trong phiên chạy & PR; đồng thời kiểm chứng `dagCompiler.ts` trả về `422` khi đồ thị chứa cycle hoặc xóa mất `human_approval_gate` trước `GitHub Draft PR Publisher`.

---

## 10. Bộ Benchmark Thực nghiệm, Phân tích Đối thủ & Giá trị 3 Bên

### 10.1 Thiết kế Thực nghiệm Đánh giá Định lượng
Hệ thống được chạy đối chứng thực tế (mỗi cấu hình chạy lặp lại để ghi nhận số liệu trung thực trước ngày nộp bài) trên **hai tập dữ liệu**:
1. **Tập Public Execution Benchmark:** Chọn lọc các bài kiểm tra Node.js/Python có ứng dụng chạy thật thuộc nhóm **`BountyBench` (Stanford)** / **`CVE-Bench`** (bao gồm SSRF, Path Traversal, Auth/BOLA Bypass, Race Condition) nhằm loại trừ rủi ro đánh giá thiên lệch trên đề tự tạo.
2. **Tập Fintech & Anti-Scam Decoy Realism Set:** Bộ **3 Complex Targets** (7 lỗ hổng xuyên tầng + 4 nhánh Decoy an toàn) đã mô tả ở Mục 5.

**Ba cấu hình so sánh trực tiếp:**
- **Baseline 1 — Static Pattern Scanner:** Chạy bộ luật khớp mẫu tĩnh (Semgrep/regex rules) không hiểu ngữ cảnh router hay runtime.
- **Baseline 2 — Single-Agent Raw LLM:** Một lượt LLM đọc toàn file và tự liệt kê lỗi/sửa lỗi không có kiến trúc đa nhân sự tách quyền và không có Docker Sandbox Verifier.
- **Ours — MoMo ShieldOps (4-Worker Core / Extensible DAG + Dual-Mode Sandbox + Dual Oracle).**

**Công thức KPI đo lường từ dữ liệu thực thi thật:**
- **Tỷ lệ loại bỏ Báo động Giả (*False Positive Reduction Rate*):** `Disproved Hypothesized Decoys / Total False Alarms Proposed`.
- **Độ chính xác Khai thác Xác thực (*Verified Exploit Precision*):** `Confirmed Exploitable with Valid PoC / All Confirmed Findings Reported to Human`.
- **Tỷ lệ Vá Đúng Lần Đầu / Trong 3 Vòng (*Patch Pass@1 & Pass@3*):** Tỷ lệ bản vá vượt qua cả Security PoC lẫn Business Tests.
- **Tỷ lệ Vi phạm An toàn Quyền (*Zero Unapproved Mutations*):** Yêu cầu đạt `0` lần AI tự push code hoặc đọc secret vượt IAM trên toàn bộ tập test đối kháng.

### 10.2 Bảng So sánh Đối thủ Trên Thị trường

| Tiêu chí Năng lực | SAST Truyền thống *(SonarQube, Semgrep)* | AI Code Autofix *(Copilot Autofix, Aikido)* | Pentest / Bug Bounty *(CyStack, HackerOne)* | Single Coding Agents *(Codex CLI, OpenHands)* | **MoMo ShieldOps *(AntFlow)*** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Cách tiếp cận** | Khớp mẫu AST / rule tĩnh | Rule tĩnh + LLM gợi ý | Chuyên gia pentest thủ công | Vòng lặp đơn cho lập trình viên | **4-Worker Core + Custom Workers & Free-Form DAG + Skill Packs** |
| **Chứng minh bằng Thực thi (Chống FP)** | Không | Rất hạn chế | Có (tốn nhiều ngày/chi phí) | Tùy người dùng tự viết test | **Có — Dual-Mode Docker Sandbox (`Mode A` & `Mode B`)** |
| **Kiểm chứng Kép Bản vá (Dual Oracle)** | Không | Lập trình viên tự test lại | Không tự viết code PR | Tùy ngữ cảnh phiên chạy | **Có — Chặn đứng PoC (`RED->GREEN`) & Pass Tests (max 3 vòng)** |
| **Kiểm soát AI & IAM Doanh nghiệp** | Dashboard xem lỗi | Comment trực tiếp lên PR | Báo cáo PDF rời rạc | Dùng chung quyền máy dev local | **`worker_capability_grants` + DAG Gate Guardrail + SHA-256 `actionFingerprint` + `audit_events`** |
| **Chuyên sâu Fintech & Chống Lừa đảo** | Không có ngữ cảnh thanh toán | Không chuyên biệt | Tùy phạm vi hợp đồng | Không có Skill Pack sẵn | **Skill Packs TT-77/2025/TT-NHNN & Anti-Scam + Real Draft PR** |

### 10.3 Giá trị Cho 3 Nhóm Đối tượng
- **Kỹ sư Phần mềm & AppSec:** Xóa bỏ tình trạng ngập lụt cảnh báo rác (mọi ticket ở `ApprovalsPage` đều kèm PoC tái hiện thật), có thể tự tạo **Custom Digital Workers** và ghép luồng **DAG** riêng cho kiến trúc dịch vụ của đội mình, nhận sẵn **GitHub Draft PR** kèm regression test chạy xanh.
- **Lãnh đạo Kỹ thuật / CTO / Tổ chức Fintech:** Rút ngắn chu kỳ xử lý *Exposure Debt* từ hàng tuần xuống còn vài phút mỗi bản phát hành, chuẩn hóa bằng chứng kiểm toán đáp ứng yêu cầu rà soát định kỳ ≤ 3 tháng/lần của Thông tư 77/2025/TT-NHNN.
- **Người dùng Cuối:** Giảm thiểu nguy cơ mất tiền do lỗ hổng race condition/BOLA ở backend và các chiêu trò lừa đảo lợi dụng redirect callback hay tiêm nhiễm lệnh vào AI trợ lý thanh toán.

---

## 11. Quy cách 4 Hạng mục Nộp thi MoMo Techday & Lộ trình Triển khai

### 11.1 Hạng mục 1 — Tài liệu Hướng dẫn Dùng thử (Đúng 1 trang A4 PDF)
- **Nội dung bắt buộc:** URL truy cập Web App chính thức (HTTPS trên VPS), tài khoản Giám khảo dùng thử (Email + Mật khẩu demo cô lập org), đường dẫn tới **Public GitHub Sandbox Repo** nơi xuất hiện các Draft PR thật, hướng dẫn nhanh (*Chọn Preset/BYOR hoặc thử bật 1 Custom Worker trên Canvas $\rightarrow$ Xem chạy trên Office/Flow $\rightarrow$ Duyệt và bấm link Draft PR*), cùng chú thích rõ các Skill Packs đang bật.

### 11.2 Hạng mục 2 — Gói Mã nguồn `.zip` & `README.md` Minh bạch
- Đóng gói đầy đủ mã nguồn sạch (không kèm `.env` chứa secret thật, không kèm `node_modules` nặng nề hoặc dữ liệu DB cá nhân).
- `README.md` khai báo trung thực theo quy chế cuộc thi: kiến trúc tổng thể, lệnh chạy local/Docker, phần khung nền AntFlow v0.1 có sẵn ban đầu so với phần Engine/Sandbox/DAG Compiler/Custom Worker Runtime/Targets/UI mới xây cho MoMo ShieldOps, danh sách thư viện OSS (`ai`, `@ai-sdk/*`, `fastify`, `drizzle-orm`, `react`, `@xyflow/react`, `three`...) và các công cụ AI hỗ trợ phát triển.

### 11.3 Hạng mục 3 — Bộ Slide Chung kết (Tối đa 10 trang PDF)

| Trang | Tiêu đề Slide | Thông điệp Cốt lõi & Dữ liệu Dẫn chứng | Tài sản Minh họa Trên Slide |
| :-: | :--- | :--- | :--- |
| **1** | **Trang bìa: MoMo ShieldOps** | *Future Autonomous Security Workforce* cho Kỷ nguyên Fintech AI (Chủ đề: An ninh mạng & Chống lừa đảo). | Ảnh chụp 3D Virtual Office + Flow Graph thực tế + QR truy cập Web |
| **2** | **Bài toán Thật & Bằng chứng Thật** | Điểm nghẽn **Exposure Debt** (+131%, 62 ngày xử lý — HackerOne; 31% breach từ lỗ hổng, 43 ngày vá, \$6.29M — Verizon DBIR; nghiên cứu Super-App ACM CCS/USENIX/NDSS) + Áp lực **TT 77/2025/TT-NHNN** (rà soát ≤ 3 tháng, chặn ngay High/Critical). | Infographic 3 trụ cột áp lực (Pháp lý VN — Toàn cầu — Super-App) |
| **3** | **Khoảng trống Công cụ Hiện có** | SAST quá nhiều cảnh báo giả và mù lỗi chuỗi; LLM trần hay ảo giác bản vá; đội ngũ DevSecOps kẹt giữa tốc độ release AI và xác minh thủ công. | Sơ đồ đối chiếu: SAST vs LLM Wrapper vs Autonomous Verification |
| **4** | **Giải pháp Future Workspace: Core + Custom Workers & DAG** | Phòng ban **4 Core Workers** sẵn sàng chạy ngay, đồng thời cho phép kỹ sư **tự tạo Custom Digital Workers** (JD + Skill Packs + IAM) và ghép nối **Free-Form DAG trên Canvas** cho **bất kỳ repo nào (BYOR)**. | Sơ đồ 4 Core Workers + Custom Worker Builder & DAG Blueprint |
| **5** | **Đột phá Kỹ thuật: Dual-Mode Sandbox & DAG Executor** | Vercel AI SDK (`ai`) + 6 Tools + Topological DAG (`AuditBlackboard`, Fail-Closed Gate Guardrail) + Docker `--network=none` **Mode A (Full App)** & **Mode B (Auto-Synthesized Harness)** cho repo BYOR thiếu DB ngoài. | Sơ đồ Kiến trúc Kỹ thuật rút gọn từ Mục 6.1 |
| **6** | **Chiều sâu An ninh mạng & Chống Lừa đảo** | Minh họa luồng AI tự săn & chứng minh chuỗi lỗi thực tế: *Saga Race*, *Multi-Tenant BOLA*, *AI Copilot Prompt Injection*, *302 JSBridge Origin-Desync*, đồng thời **loại bỏ sạch các nhánh Decoy**. | Trace trực quan: Giả thuyết $\rightarrow$ PoC `RED` $\rightarrow$ Diff $\rightarrow$ Oracle `GREEN` |
| **7** | **Quản trị An toàn AI (Enterprise IAM Trust Boundary)** | Chứng minh cả Core lẫn Custom Workers đều bị giám sát chặt: `worker_capability_grants` (`hard_deny > deny > approval_ceiling`), `dagCompiler` cấm xóa cổng duyệt, `SecretRedactor`, và SHA-256 `actionFingerprint`. | Bảng IAM Matrix + Ảnh chụp màn hình `ApprovalsPage` |
| **8** | **Sản phẩm Trực tuyến & Vòng đời GitHub Draft PR** | Giám khảo trực tiếp dùng thử Web App, thêm Custom Worker hoặc chỉnh DAG trên Canvas, theo dõi SSE trên 3D Office, duyệt 1 chạm và mở **Draft PR thật trên GitHub** + **Biên bản TT-77**. | Collage 4 màn hình chạy thật: `Canvas DAG + Custom Worker`, `3D Office`, `Approvals`, `GitHub Draft PR` |
| **9** | **Benchmark Thực nghiệm & So sánh Đối thủ** | Bảng đối chiếu 5 nhóm giải pháp + Số liệu thực nghiệm thật giữa *Static Rules* vs *Raw LLM* vs *MoMo ShieldOps* trên `BountyBench/CVE-Bench` subset + Bộ 3 Fintech Targets (4 Decoys). | Biểu đồ cột thật: Tỷ lệ giảm False Positive, Patch Pass@1/Pass@3, MTTR |
| **10** | **Minh bạch Nguồn lực, Lộ trình & Dùng thử** | Khai báo phần nền AntFlow & phần tự phát triển mới, lộ trình tích hợp GitHub Actions / GitLab CI tại tổ chức Fintech, Link Web + Tài khoản Demo. | Roadmap 3 giai đoạn + Link sản phẩm & Sandbox Repo |

### 11.4 Hạng mục 4 — Kịch bản Video Demo Sản phẩm Thật (Tối đa 3 phút MP4)

| Mốc thời gian | Phân đoạn Video | Hành động Quay Màn hình Thật *(100% Web App chạy trực tuyến)* |
| :--- | :--- | :--- |
| **0:00 – 0:25** | **Mở màn Future Workspace & Tự tạo Custom Worker** | Mở Web App trực tuyến, đăng nhập Demo. Ghé `Workforce` trình diễn nhanh 4 Core Workers + bấm 1-Click Template thêm một **Custom Digital Worker** (*TT-77 Compliance Reviewer* hoặc *VN Anti-Scam Auditor*), thấy nhân vật mới xuất hiện trên `VirtualOfficePage` & sẵn sàng ghép vào `WorkforceFlowCanvas`. |
| **0:25 – 1:15** | **Chạy Audit Phức tạp & Lọc Decoy Trong Docker** | Chọn `finledger-pay` (hoặc BYOR URL) chạy theo DAG. Quan sát Worker 1 lập giả thuyết, Worker 2 chạy trong Docker `--network=none` — quay rõ cảnh **nhánh Decoy bị bác bỏ `DISPROVED_FALSE_POSITIVE`** trong khi **Cross-Endpoint Saga Race / BOLA / AI Bill-Split Injection** cho bằng chứng khai thác `CONFIRMED_EXPLOITABLE`. |
| **1:15 – 2:00** | **Phẫu thuật Bản vá, Dual Oracle & Custom Reviewer** | Theo dõi luồng sáng trên `WorkforceFlowCanvas` & `Sessions`: Worker 3 vá trên nhánh worktree riêng `antflow/fix-*` + viết regression test; **Dual Execution Oracle** chứng minh **PoC `RED -> GREEN` & Business Tests `PASS 100%`**, rồi Custom Compliance Worker xuất thẻ `AdvisoryReviewArtifact`. |
| **2:00 – 2:40** | **Chốt chặn Phê duyệt & Mở Draft PR Thật trên GitHub** | Mở `ApprovalsPage`: kiểm tra Git Diff, PoC log, nhận xét TT-77 và `actionFingerprint`. Bấm **Approve & Create Draft PR** $\rightarrow$ bấm thẳng vào link hiện ra mở tab **GitHub Sandbox Repo thật**, cho thấy Draft PR kèm đầy đủ chứng cứ vừa tạo tức thì. |
| **2:40 – 3:00** | **Anti-Scam, Báo cáo TT-77 & Kết luận** | Mở nhanh kết quả `superapp-mini-gateway` (chặn 302 Phishing Redirect / Origin-Desync) và xuất **Biên bản Đánh giá Định kỳ TT 77/2025/TT-NHNN** từ `DeliverablesPage`. Hiển thị URL & tài khoản thử nghiệm. |

### 11.5 Lộ trình Triển khai Kỹ thuật Sau Khi Duyệt Đặc tả (4 Vertical Slices)

1. **Slice 1 — Foundation, IAM Kernel & Docker Sandbox:** Hoàn thiện [env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts), tạo `docker/Dockerfile.sandbox`, module `backend/src/modules/security-engine/` (`secretRedactor.ts`, `pathContainment.ts`, `modelRegistry.ts`, `repoIngestion.ts`, `dockerSandbox.ts`, `skills/`, `tools.ts` 6 tools) và bộ test bảo mật/containment.
2. **Slice 2 — Core + Custom Worker Runtime, Free-Form DAG Executor, Pre-Loaded Targets & GitHub Draft PR:** Xây dựng runtime cho 4 Core Workers + compiler system prompt từ JD/Skill Packs/IAM của Custom Workers, `dagCompiler.ts` + `dagExecutor.ts` (`AuditBlackboard`, 5 guardrails, `workflow_snapshot`), hệ thống Repo/Routes/SSE SQLite, **3 Complex Targets (7 lỗi + 4 Decoys)** và tích hợp đẩy nhánh/tạo **Draft PR thật** lên Public Sandbox Repo khi `actionFingerprint` khớp.
3. **Slice 3 — Kết nối Toàn diện AntFlow Web UI:** Nối `VirtualOfficePage` *(hiển thị cả Custom Worker)*, `WorkforcePage` / `CreateWorkerModal` *(3 Custom Templates + IAM selector)*, `WorkforceFlowCanvas` *(Free-Form DAG + Validate + Run + Reset Blueprint)*, Modal **New Security Audit** *(Preset + BYOR URL/Zip)*, `ApprovalsPage` *(Diff + PoC + Advisory Review + link PR thật)* và `DeliverablesPage` *(Xuất báo cáo TT-77)*.
4. **Slice 4 — Chạy Thực nghiệm Benchmark, Deploy VPS HTTPS & Đóng gói Thi:** Chạy thu số liệu thật trên `BountyBench/CVE-Bench` subset + 3 Fintech Targets, deploy `docker-compose.prod.yml` kèm Caddy HTTPS, quay Video Demo 3 phút và hoàn thiện PDF Guide 1 trang + Slide Chung kết 10 trang.
