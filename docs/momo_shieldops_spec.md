# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v4.2 — MOMO TECHDAY)

**Tên sản phẩm:** MoMo ShieldOps *(trên nền tảng AntFlow Digital Workforce Studio)*  
**Định vị cốt lõi:** Văn phòng An ninh mạng Nội bộ Tự hành Cho Đội ngũ Sản phẩm *(Product-Bound Autonomous Security Workforce + Native `Security Graphify` Code Graph + Custom Digital Workers & Free-Form DAG + 1-Finding-1-Draft-PR)* tích hợp **Pluggable Domain Skill Packs** (`OWASP Deep`, `Fintech & TT-77/2025/TT-NHNN`, `Anti-Scam`)  
**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)* — **An ninh mạng** & **Chống lừa đảo**  
**Đối tượng người dùng mục tiêu:**
- **Người dùng trực tiếp (Primary):** Kỹ sư Phát triển Sản phẩm, Kỹ sư AppSec / DevSecOps, Tech Lead / Release Manager và CTO / CISO tại tổ chức Fintech vận hành kiểm tra liên tục trên **chính các dịch vụ/repository đang phát triển của tổ chức**.
- **Người thụ hưởng gián tiếp (Secondary):** Người dùng cuối của ví điện tử & ứng dụng tài chính (được bảo vệ khỏi lỗ hổng logic thanh toán, lộ dữ liệu đa tenant và các bẫy lừa đảo lợi dụng WebView / Redirect / AI Copilot ngay trước khi phát hành phiên bản mới).

**Phiên bản tài liệu:** `v4.2` *(Architecture Deep-Dive Freeze — Tích hợp Native Security Graphify, Registered Product Targets, 1-Finding-1-Draft-PR & Phased Dual Execution Oracle)*  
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
- **LLM dùng `grep`/`rg` mò mẫm tự do & Prompt Wrapper thuần:** Không có đồ thị tri thức mã nguồn nên AI dễ lạc đường giữa hàng chục file, tốn token đọc lặp, bỏ sót middleware chặn ở file gốc `app.ts`, hoặc không có môi trường thực thi thật để kiểm chứng khiến bản vá làm gãy luồng nghiệp vụ.
- **Quy trình xác minh & vá lỗi còn rời rạc:** Kỹ sư vẫn tốn nhiều tuần để dựng PoC tái hiện, truy nguyên nhân gốc xuyên nhiều file, viết regression test và lập hồ sơ kiểm toán tuân thủ.

---

## 2. Định vị, Sứ mệnh, Phạm vi & Đầu vào / Đầu ra Hệ thống

> **Sứ mệnh:** Xây dựng **Văn phòng An ninh mạng Số Nội bộ (Future Workspace)** cho chính đội ngũ kỹ sư đang phát triển sản phẩm Fintech — nơi mỗi dịch vụ được đăng ký qua manifest môi trường chuẩn (`shieldops.target.json`), được **Native `Security Graphify` Engine** lập bản đồ tri thức tấn công xuyên file bằng thuật toán tất định, rồi giao cho **Built-in Core Workers** hoặc **Custom Digital Workers trên Free-Form DAG (`WorkforceFlowCanvas`)** tiến hành **khai thác PoC thật trên toàn bộ ứng dụng khởi động trong Docker (`--network=none`)**, tách **mỗi lỗ hổng đã xác nhận ra 1 Git Worktree riêng**, kiểm chứng kép qua **Dual Execution Oracle**, và bàn giao cho **con người duyệt mở từng GitHub Draft PR độc lập** kèm biên bản tuân thủ Thông tư 77/2025/TT-NHNN.

### 2.1 Bảng phân định Phạm vi MVP (In-Scope vs. Out-of-Scope)

| Trong phạm vi MVP (In-Scope) | Ngoài phạm vi MVP (Out-of-Scope) |
| :--- | :--- |
| • Web App trực tuyến chạy độc lập (`React + Vite + Fastify + SQLite + Docker`) cho phép Giám khảo và Kỹ sư vận hành trên trình duyệt. | • Xây dựng trình soạn thảo mã nguồn IDE (Monaco), terminal giả lập tự do hoặc sao chép VS Code. |
| • **Registered Product Targets (`shieldops.target.json`):** Khai báo rõ repo sản phẩm nội bộ, `startCommand`, `healthUrl`, `testCommand`, và `.env.sandbox` an toàn; cài sẵn **3 dịch vụ phức tạp** kèm **4 nhánh Decoy** + API/UI đăng ký dịch vụ mới; hỗ trợ **Full Service Audit** & **Diff-Scoped Audit**. | • Quét đại trà repository ngẫu nhiên trên Internet, tải file `.zip` thiếu môi trường chạy hoặc dùng harness giả lập/đoán mock từ suy diễn thuần. |
| • **Native `Security Graphify` Engine (`code-graph/`):** Tham khảo kiến trúc `detect -> extract -> build_graph -> analyze -> export` của `Graphify-Labs/graphify`, triển khai gốc bằng TypeScript Compiler API + Python `ast` phủ lớp Security Overlay (`ENTRY_*`, `GUARDED_BY`, `SINK_*`, `attackPaths`, `sharedStateContention`, `diffBlastRadius`). | • Phụ thuộc vào tiến trình Python CLI/MCP rời bên ngoài hoặc gọi LLM để xây đồ thị cấu trúc code (khâu xây đồ thị phải chạy tất định `0` LLM tokens). |
| • **4 Built-in Core Workers** + **Custom Digital Workers** (JD phiên bản hóa, Skill Packs, Model Tier, IAM Grants + 3 Template 1-click) & **Free-Form DAG Execution** lưu `canvas_graphs`. | • Cho phép Custom Worker chạy mã `eval()`, vẽ đồ thị có chu trình tự do hoặc xóa cổng `Human Approval Gate` trước khi đẩy GitHub PR. |
| • Thực thi PoC thật **100% Full App Boot (`full_boot`)** trong `shieldops-sandbox:latest` (`--network=none`) cho **Node.js/TypeScript** và **Python**; ngôn ngữ khác (Go/Java/PHP/Rust) vẫn chạy Code Graph + Recon và báo rõ `UNSUPPORTED_RUNTIME`. | • Dịch ngược nhị phân `.apk`/`.ipa`, giả lập Android/iOS emulator, hoặc tự ý mở Internet trong Docker sandbox (`--network=none`). |
| • **1 Finding = 1 Isolated Worktree = 1 ApprovalRequest = 1 Real GitHub Draft PR (`draft: true`):** Mỗi lỗ hổng vá & kiểm chứng độc lập trên nhánh `antflow/fix-<sessionShort>-<findingId>` thông qua **Dual Execution Oracle** (Pha 1 tất định cho PoC; Pha 2 chống gian lận nghiên cứu sau PoC). | • Gộp nhiều lỗ hổng không liên quan vào cùng một PR lớn khó review, tự động `merge` vào `main`/`production`, hoặc ngụy tạo URL GitHub PR. |

### 2.2 Đặc tả Đầu vào & Đầu ra của Hệ thống (System Input / Output Specification)

#### 2.2.1 Đầu vào của Hệ thống (System Inputs)

| Nhóm Đầu vào | Kênh Tiếp nhận & Giao thức | Thành phần & Ràng buộc Kiểm soát |
| :--- | :--- | :--- |
| **1. Đăng ký Sản phẩm Mục tiêu (*Target Manifest Input*)** | File `shieldops.target.json` *(cài sẵn hoặc đăng ký qua `POST /api/v1/security/targets`)* | • Khai báo `targetId`, `displayName`, `repoRef`, `githubSandboxRepo`, `baseBranch`, `runtime` (`language`: `node_ts` \| `python` \| `other`, `startCommand`, `healthUrl`, `testCommand`, `envFile`: `.env.sandbox`), `defaultSkillPacks[]`.<br>• Mọi đường dẫn kiểm tra bởi `pathContainment`; nếu `repoRef` là URL Git HTTPS nội bộ, backend kiểm tra DNS chặn dải SSRF không được cấp phép; `.env.sandbox` chỉ chứa dữ liệu test tổng hợp phi-production. |
| **2. Đầu vào Khởi chạy Audit (*Audit Run Inputs*)** | `POST /api/v1/security/audits` | • **`targetId`:** Chọn dịch vụ đã đăng ký (`finledger-pay`, `superapp-mini-gateway`, `docflow-vault-py`, hoặc dịch vụ nội bộ vừa đăng ký).<br>• **`auditScope`:** `full_service` *(kiểm định toàn diện định kỳ 3 tháng theo TT-77)* hoặc `diff_scoped` *(kèm `baseRef` để khoanh vùng blast radius các file sắp release)*.<br>• **`skillPacks[]` & `useCanvasDag`:** Chọn gói tri thức (`owasp-deep`, `fintech-superapp-tt77`, `anti-scam-patterns`) và chạy theo Core Blueprint hay Custom Canvas DAG.<br>• **Ngữ cảnh Xác thực Backend:** `orgId`, `requesterPrincipalId`, `correlationId` lấy từ auth session đã xác thực. |
| **3. Cấu hình Đội hình & DAG (*Workforce & DAG Inputs*)** | `POST /api/v1/workers`, `PUT /api/v1/security/canvas` | • **Custom Digital Worker:** Tên, `accountableHumanId`, JD phiên bản hóa, `runtimeBindingRef` (Model Tier `fast`/`strong` + Skill Packs), và IAM grants trong giới hạn **7 thin tools** (chặn `hard_deny` & `approval_ceiling`).<br>• **Đồ thị DAG:** `nodes[]` + `edges[]` theo 5 loại chuẩn (`trigger`, `agent`, `tool`, `condition`, `note`), kiểm soát bởi 5 guardrails của `dagCompiler.ts`. |
| **4. Quyết định của Con người (*Human Approval Input*)** | `POST /api/v1/security/approvals/:id/decision` | • **`decision`:** `approve` hoặc `reject` theo **từng Finding Approval riêng biệt** (`reason` bắt buộc khi `reject`).<br>• Backend xác thực `principalId` + `orgId`, trạng thái `pending` chưa quá 24h, tính lại `diffSha256` của worktree finding đó để khớp `actionFingerprint` và khóa idempotency `pr:${sessionId}:${findingId}:${diffSha256}`. |
| **5. Cấu hình Vận hành Backend (*Backend-Only Env*)** | `.env` trên server ([env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts)) | • LLM Multi-Provider keys, cấu hình Docker Sandbox, và Fine-Grained `GITHUB_SANDBOX_TOKEN` *(chỉ giữ ở backend, tuyệt đối không xuất ra UI hay LLM)*. |

#### 2.2.2 Đầu ra của Hệ thống (System Outputs)

1. **Đầu ra Luồng Thời gian thực (*Real-Time SSE Telemetry*):**
   - Kênh `GET /api/v1/security/sessions/:id/events?cursor=N` phát chuỗi sự kiện có `sequenceNumber` (`AUDIT_STARTED`, `DAG_COMPILED`, `REPO_INGESTED`, `CODE_GRAPH_BUILT`, `NODE_STARTED`/`COMPLETED`/`SKIPPED`, `WORKER_STATUS_CHANGED`, `TOOL_CALL_EXECUTED`, `THREAT_MODEL_READY`, `HYPOTHESIS_VERIFIED`, `PATCH_GENERATED`, `DUAL_ORACLE_RESULT`, `ADVISORY_REVIEW_READY`, `APPROVAL_REQUIRED`, `DRAFT_PR_CREATED`, `AUDIT_COMPLETED`/`FAILED`) đã qua `SecretRedactor`.
2. **Hiện vật Lưu trữ & Sản phẩm Bàn giao (*Persisted Artifacts & Per-Finding Deliverables*):**
   - `workflow_snapshot`: Ảnh chụp bất biến cấu trúc DAG, phiên bản Worker & JD tại thời điểm chạy phiên.
   - `code_graph` (**`CodeGraphArtifact`**): Đồ thị tri thức từ `Security Graphify` chứa danh sách Entrypoints, chuỗi Middleware `GUARDED_BY`, Sensitive Sinks, `attackPaths`, `sharedStateContention`, `godNodes` và `diffBlastRadius`.
   - `threat_model` (**`ThreatModelArtifact`**): Tối đa 8 giả thuyết có đường dẫn file/dòng thật, CWE & đối chiếu TT-77.
   - `verification_poc` (**`VerificationArtifact`**): Script PoC tái hiện thật trên ứng dụng chạy trong Docker (`full_boot`), raw trace chứng minh trạng thái `RED`, cùng danh sách Decoy đã bị loại bỏ (`DISPROVED_FALSE_POSITIVE`).
   - `patch_diff` (**`PatchArtifact` — mỗi finding 1 bản**): Nhánh worktree riêng `antflow/fix-<sessionShort>-<findingId>`, `unifiedDiff`, `diffSha256`, file Regression Test tự động và file `.patch` tải về độc lập.
   - `advisory_review` (**`AdvisoryReviewArtifact`**): Nhận xét tuân thủ TT-77 / Anti-Scam của Custom Reviewer Worker (nếu DAG có).
   - **Bằng chứng Dual Execution Oracle & Cổng Duyệt (`ApprovalGateArtifact` — mỗi finding 1 gate):** Log chứng minh `PoC: RED -> GREEN` && `Full Test Suite: PASS`, gắn `actionFingerprint` SHA-256 riêng cho finding đó.
   - `github_pr` (**1 Draft PR độc lập cho mỗi lỗ hổng được duyệt**): **Real GitHub Draft PR (`draft: true`)** trên `githubSandboxRepo` kèm `prUrl`, `prNumber`, `commitSha`, `branchName`.
   - `tt77_report`: **Biên bản Đánh giá An toàn Phiên bản Ứng dụng theo Thông tư 77/2025/TT-NHNN** (Markdown / JSON / Print-to-PDF) tổng hợp trạng thái toàn bộ lỗ hổng và các PR liên kết.
   - `audit_events`: Nhật ký kiểm toán *append-only* mọi từ chối IAM, quyết định duyệt/từ chối và xuất PR theo `orgId` & `correlationId`.

#### 2.2.3 Bảng Ánh xạ Đầu ra theo 6 Kịch bản Kết thúc (Exit Outcome Matrix)

| # | Kịch bản & Điều kiện Kết thúc | Trạng thái Phiên / Gate | Đầu ra Thực tế Trả về (Không Fake Success) |
| :-: | :--- | :--- | :--- |
| **1** | **Target có quyền push Sandbox Repo:** Các finding `V1, V2` pass Dual Oracle + Con người **Approve từng finding** | `WorkSession: completed`<br>`Approval[V_i]: consumed`<br>`Assignment: done` | Mở **1 GitHub Draft PR thật (`draft: true`) cho mỗi finding được duyệt** + trả `prUrl`, `prNumber`, `commitSha`, `.patch`, & Báo cáo TT-77. *(Nếu reject `V2`, `V1` vẫn mở PR bình thường).* |
| **2** | **Target chỉ-đọc (`githubSandboxRepo` chưa cấu hình write / thiếu `GITHUB_SANDBOX_TOKEN`):** Dual Oracle `PASS` + **Approve** | `WorkSession: completed`<br>`prMode: read_only_target \| not_connected` | Không tạo PR giả; cung cấp file `.patch` riêng từng finding, `PR_DESCRIPTION.md`, và Báo cáo TT-77 kèm thông báo rõ lý do chưa push. |
| **3** | **Tất cả Giả thuyết đều là Decoy / An toàn (`0` lỗi khai thác được)** | `WorkSession: completed`<br>`0 Confirmed Vulns` | Danh sách Decoy đã chứng minh an toàn (`GUARDED_BY` / `DISPROVED_FALSE_POSITIVE`), không sinh Patch hay PR thừa, xuất Báo cáo TT-77 sạch. |
| **4** | **Registered Target thuộc ngôn ngữ ngoài Sandbox động (Go, Java, PHP, Rust...)** | `WorkSession: completed`<br>`UNSUPPORTED_RUNTIME` | Xuất đầy đủ **`CodeGraphArtifact`** + **`ThreatModelArtifact`** + checklist kiểm tra thủ công; Red-Team dừng trung thực không bịa PoC. |
| **5** | **Con người bấm Reject toàn bộ Finding hoặc Hết hạn Approval (24h)** | `Approval: rejected \| expired`<br>`Session: cancelled \| blocked` | Không đẩy nhánh hay tạo PR nào; bảo toàn worktree phân tích & ghi lý do từ chối bắt buộc vào `audit_events`. |
| **6** | **Finding vượt quá 3 vòng sửa Dual Oracle hoặc Lỗi DAG `422` / Môi trường** | `Finding: NEEDS_HUMAN_REMEDIATION` hoặc `Session: failed` | Nếu 1 finding fail quá 3 vòng, đóng băng nhánh lỗi đó để kỹ sư xem log (không ảnh hưởng finding khác đã pass); lỗi DAG dừng ngay ở `422` trước khi chạy. |

#### 2.2.4 Bản đồ Luồng Input -> Output Xuyên Suốt Pipeline (End-to-End I/O Flow)

```mermaid
flowchart LR
  IN["Inputs: Target (shieldops.target.json) + Audit Scope + DAG/Workers"] --> COMP["Stage 1: Security Graphify & DAG Compiler"]
  COMP -->|"code_graph + workflow_snapshot"| RECON["Stage 2: Recon & Custom Specialists (query_code_graph)"]
  RECON -->|"ThreatModelArtifact (<=8 Hypotheses)"| RED["Stage 3: Full-App Docker Sandbox Verification"]
  RED -->|"DISPROVED / UNSUPPORTED"| OBS["Filtered Decoy List / Recon Report"]
  RED -->|"CONFIRMED V1..Vk"| PATCH["Stage 4: Isolated Worktree per Finding + Phase 1 Dual Oracle"]
  PATCH -->|"V_i Pass (RED->GREEN & Tests PASS)"| GATE["Stage 5: Per-Finding Human Approval Gate"]
  GATE -->|"Human Approves V_i"| OUT["Outputs: 1 Real Draft PR per Finding + .patch + TT-77 Report"]
```

| Chặng Pipeline | Đầu vào Chính | Xử lý Cốt lõi (Tất định vs AI) | Đầu ra Bàn giao *(Zod Schema Mục 6.3)* |
| :--- | :--- | :--- | :--- |
| **1. Target & `Security Graphify` + DAG** | `shieldops.target.json` + `auditScope` + `canvas_graphs` | *Tất định (`0` token):* AST Graph + Security Overlay (`ENTRY/GUARD/SINK/AttackPaths`), kiểm 5 DAG guardrails | `CodeGraphArtifactSchema` + `CompiledDagSnapshotSchema` |
| **2. Graph-Guided Recon** | `CodeGraphArtifact` + `query_code_graph` + Skill Packs | *AI Agent:* Truy vết đường đi đa file đã map sẵn, bỏ qua nhánh bị middleware chặn | `ThreatModelArtifactSchema` |
| **3. Full-App Sandbox Verify** | `ThreatModelArtifact` + `.env.sandbox` + `--network=none` | *AI + Docker:* Boot app thật (`startCommand`), chạy PoC HTTP/Concurrent thật chứng minh trạng thái `RED` | `VerificationArtifactSchema` (`CONFIRMED` / `DISPROVED` / `UNSUPPORTED_RUNTIME`) |
| **4. Per-Finding Worktree & Dual Oracle** | Mỗi lỗi `CONFIRMED` `V_i` tách worktree riêng | *AI + Oracle Pha 1:* Vá tối thiểu + viết Regression Test; Backend tự chạy PoC (`RED->GREEN`) && `testCommand` (`PASS`) + cấm sửa test gốc | `PatchArtifactSchema` (`antflow/fix-<sess>-<findingId>`) + `ApprovalGateArtifactSchema` |
| **5. Per-Finding Human Gate & PR** | Từng `ApprovalGateArtifact` (`V_i`) + Human Decision | *Tất định:* Kiểm `diffSha256` == `actionFingerprint` + idempotency key; push nhánh & gọi GitHub API | **1 Real GitHub Draft PR (`draft: true`) cho mỗi `V_i`** + `.patch` + Báo cáo TT-77 |

---

## 3. Đội ngũ Nhân sự Số, Phân quyền IAM, 7 Công cụ (ACI), `Security Graphify` & Free-Form DAG

Hệ thống tách biệt rạch ròi **Tầng Tất định (*Security Graphify, Sandbox, Oracle, IAM Kernel*)** khỏi **Tầng Suy luận (*Core & Custom Digital Workers*)**. Mọi quyền công cụ bị ép buộc tại backend qua [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts) và `listEffectiveByWorker()` trong [capabilityGrantRepository.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/repositories/capabilityGrantRepository.ts#L121-L135) (`hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny`).

### 3.1 Quản trị Nhân sự Số (Built-in Core & User-Created Custom Digital Workers)

#### 3.1.1 Biệt đội 4 Nhân sự Số Cốt lõi Mặc định (*Built-in ShieldOps Core*)

| Nhân sự Số (Built-in Core) | Nhiệm vụ Cốt lõi | Quyền IAM Cứng (`worker_capability_grants`) | Hợp đồng Đầu ra |
| :--- | :--- | :--- | :--- |
| **1. Recon & Threat Modeler** *(Fast Model)* | Dùng **`query_code_graph`** đọc bản đồ `ENTRY -> GUARD -> SINK` và `sharedStateContention` từ `Security Graphify`, kết hợp `read_file_slice` & Skill Packs để xuất tối đa 8 giả thuyết tấn công có đường dẫn/dòng code thật. | **ALLOW:** `workspace:files:read`<br>**DENY:** `sandbox:exec:run`, `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create` | **`ThreatModelArtifact`** |
| **2. Autonomous Red-Team Verifier** *(Strong Model)* | Nhận giả thuyết từ Recon; viết script PoC chạy chống lại **ứng dụng khởi động thật (`full_boot`)** kèm `.env.sandbox` trong Docker `--network=none`. Bác bỏ ngay Decoy (`DISPROVED_FALSE_POSITIVE`). | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`<br>**DENY:** `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`VerificationArtifact`** |
| **3. Root-Cause Patch Engineer** *(Strong Model)* | Xử lý **từng lỗi `CONFIRMED_EXPLOITABLE` trên worktree riêng** (`antflow/fix-<sessionShort>-<findingId>`): sửa nguyên nhân gốc tối thiểu + viết Regression Test mới *(tuyệt đối không sửa file test gốc của target)*. | **ALLOW:** `workspace:files:read`, `workspace:worktree:write`, `sandbox:exec:run`<br>**DENY:** `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`PatchArtifact`** *(per finding)* |
| **4. Security Gatekeeper** *(Fast Model + Deterministic Oracle)* | Chạy **Dual Execution Oracle (Pha 1)** riêng cho từng finding worktree (`PoC: RED -> GREEN` && `Full Test Suite: PASS`, tối đa `3` vòng); tổng hợp nhận xét từ Custom Workers (nếu có), tạo `ApprovalRequest` riêng mỗi finding với `actionFingerprint` SHA-256 và xuất Báo cáo TT-77. | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`, `governance:approval:request`<br>**CEILING (`require_approval`):** `governance:patch:apply`, `scm:branch:push`, `scm:pr:create` | **`ApprovalGateArtifact`** *(per finding)* |

> **Khóa trần `APPROVAL_CEILING_ACTIONS`:** `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` luôn nằm trong `APPROVAL_CEILING_ACTIONS` của [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts#L229-L239) — không AI hay Custom Worker nào có thể tự cấp quyền `allow`.

#### 3.1.2 Custom Digital Workers *(Nhân sự Số do Kỹ sư Tự tạo & Tùy biến)*
Tái sử dụng [workers.service.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.service.ts), [workers.stateMachine.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.stateMachine.ts), [WorkforcePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/WorkforcePage.tsx) và [CreateWorkerModal.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/CreateWorkerModal.tsx):
1. **4 Thành phần Cấu hình:** Định danh + `accountableHumanId` + vòng đời `draft -> qualifying -> active`; JD phiên bản hóa (`job_description_versions`) biên dịch thành system instruction; Model Tier (`fast`/`strong`) + Skill Packs lưu qua `digital_workers.runtimeBindingRef`; và IAM grants tự chọn trong bộ **7 Tools Chuẩn** (luôn bị chặn bởi `validateAndNormalizeIamGrant`).
2. **Đầu ra Chuẩn hóa:** Trả về **`NodeExecutionOutputSchema`** (`AdvisoryReviewArtifact` nếu là chuyên gia tuân thủ/chống lừa đảo, hoặc góp giả thuyết/xác minh/vá lỗi vào `AuditBlackboard`).
3. **3 Template 1-Click Cài sẵn Cho Giám khảo:**
   - **`VN Anti-Scam & Prompt Auditor`** *(Read-only: `workspace:files:read`)* — chuyên săn bẫy OTP, 302 redirect giả mạo, CMRF & Indirect Prompt Injection.
   - **`TT-77 Legal & Compliance Reviewer`** *(Read-only: `workspace:files:read`)* — rà soát phát hiện & Git Diff theo Thông tư 77/2025/TT-NHNN trước cổng duyệt.
   - **`Auth & Ledger Race Specialist`** *(Sandbox-capable: `workspace:files:read`, `sandbox:exec:run`)* — chuyên săn JWT/BOLA đa tenant & race condition giao dịch bất đồng bộ.

### 3.2 Đặc tả Chính xác 7 Công cụ (Agent-Computer Interface — Thin Tools)

Hệ thống chuẩn hóa đúng **7 thin tools** (`ai@^7.0.179` dùng `inputSchema` Zod):

| # | Tên Tool | Đầu vào chính (Zod `inputSchema`) | Kết quả trả về (Đã Redact Secrets) | IAM `actionScope` & Rào chắn |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `query_code_graph` | `query` (`attack_paths` \| `middleware_chain` \| `shared_state` \| `god_nodes` \| `blast_radius`), `filter?` | Subgraph, danh sách `ENTRY -> GUARD -> SINK`, bảng/store dùng chung hoặc blast radius của git diff | `workspace:files:read` *(Đọc từ `security_graph.json` đã dựng sẵn)* |
| 2 | `list_repo_tree` | `subPath?`, `maxDepth` (`1..5`), `maxEntries` (`<=250`) | Danh sách đường dẫn tương đối + kích thước; bỏ `.git`, `node_modules`, `.venv`, secrets | `workspace:files:read` (`pathContainment.ts`) |
| 3 | `search_code` | `pattern` (`<=200` ký tự), `glob?`, `subPath?`, `maxMatches` (`<=50`) | Kết quả `rg --json` (argv array, không shell interpolate), cắt dòng `>400` ký tự | `workspace:files:read` (chỉ trong worktree hợp lệ) |
| 4 | `read_file_slice` | `relativePath`, `startLine` (`>=1`), `endLine` (`<=startLine+250`) | Nội dung đánh số dòng; chặn `.env*`, `*.pem`, `*.key`, `.git/*`, symlink thoát root | `workspace:files:read` + `SecretRedactor` |
| 5 | `run_in_sandbox` | `mode` (`full_boot` \| `test_suite`), `runtime` (`node` \| `python`), `findingId?`, `scriptFiles[]`, `entryCommand` | `{ exitCode, stdout, stderr, timedOut, durationMs, oracleStatus }` (cắt log `<=32KB`, timeout `<=20s`) | `sandbox:exec:run` (`--network=none`, queue `<=2`) |
| 6 | `apply_worktree_patch` | `findingId`, `edits[]` (`relativePath`, `searchBlock` / `fullContent`), `commitMessage?` | `{ branchName, filesChanged[], unifiedDiff, diffSha256 }` trên nhánh `antflow/fix-<sess>-<findingId>` | `workspace:worktree:write` *(Cấm sửa file test gốc của target)* |
| 7 | `submit_approval_gate` | `findingId`, `patchArtifactId`, `dualOracleSummary`, `complianceReport` | `{ approvalRequestId, findingId, actionFingerprint, status: "pending" }` | `governance:approval:request` (Worker không thể tự duyệt) |

### 3.3 Hệ thống Domain Skill Packs Cắm rời (`skills/`)
1. **`owasp-deep.md`:** Multi-step Auth/JWT Confusion, Multi-Tenant BOLA, Chained SSRF, Archive Zip-Slip, Prototype Pollution, Async Ledger Saga Race.
2. **`fintech-superapp-tt77.md`:** Đối chiếu Thông tư 77/2025/TT-NHNN (chu kỳ 3 tháng, kiểm soát lỗi High/Critical, chống downgrade), Double-Entry Ledger & Super-App bridge tham chiếu ACM CCS CMRF / USENIX Security / NDSS.
3. **`anti-scam-patterns.md`:** 302 Open Redirect / Callback Hijack, JSBridge Origin-Desync, Consent Polarity Inversion, Indirect Prompt Injection trên AI Payment Copilot.

### 3.4 Cơ chế Biên dịch & Thực thi Free-Form DAG trên `WorkforceFlowCanvas`

Trên [WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx), đồ thị lưu trong `canvas_graphs` qua [canvasRepository.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/repositories/canvasRepository.ts) sử dụng đúng 5 `WorkforceNodeKind` ([types.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/types.ts#L4)): `trigger`, `agent` (Core hoặc Custom `active`), `tool` (`Dual Execution Oracle`, `GitHub Draft PR Publisher`, `TT-77 Report Generator`), `condition` (predicate tất định whitelist `has_confirmed_vulns`, `has_high_or_critical`, `dual_oracle_passed`, `human_approval_gate` — tuyệt đối không `eval()`), và `note`.

- **Giao tiếp qua `AuditBlackboard`:** Fan-Out nhiều chuyên gia song song rồi Fan-In hội tụ kết quả (`NodeExecutionOutputSchema`) vào `AuditBlackboard` dùng chung trước bước kế tiếp.
- **5 Guardrails Biên dịch Cứng (`dagCompiler.ts`):** *(1)* Kahn topological sort chặn mọi cycle (`422`); *(2)* Tối đa `10` executable nodes, đúng `1` trigger, `<= 3` nhánh song song, `<= 12` tool steps/node, timeout cứng `180s`; *(3)* Mọi `agent` phải gắn Worker `active` cùng `orgId`; *(4)* Mọi đường dẫn tới `GitHub Draft PR Publisher` **bắt buộc** đi qua cả `Dual Execution Oracle` lẫn `human_approval_gate` (`422` nếu xóa gate); *(5)* Đóng băng `workflow_snapshot` bất biến khi bắt đầu chạy phiên, kèm nút **1-Click Reset to Core Blueprint**.

### 3.5 Kiến trúc Native `Security Graphify` Engine (`code-graph/`)

Tham khảo trực tiếp thuật toán và tổ chức mô-đun của `Graphify-Labs/graphify` (`detect -> extract -> build_graph -> analyze -> export`), ta xây dựng mô-đun **Native `Security Graphify`** thuần trong `backend/src/modules/security-engine/code-graph/` (`0` LLM tokens ở bước dựng đồ thị):

1. **`detect.ts`:** Quét danh sách file mã nguồn trong worktree (tôn trọng `pathContainment`, bỏ `node_modules`/`.venv`/file test khi dựng attack surface), nhận diện `git diff --name-only <baseRef>...HEAD` nếu phiên chạy ở chế độ `diff_scoped`.
2. **`extractTs.ts` & `extractPy.ts`:**
   - Với **Node.js / TypeScript**: Dùng chính `typescript` Compiler API đã cài sẵn trong project để trích AST (`imports`, `exports`, `calls`, route registration `app.use/get/post`, middleware arguments, shared store/table identifiers).
   - Với **Python**: Gọi script extractor gọn dùng module chuẩn `ast` có sẵn của `python3` trích router decorators (`@app.get/post`, `@router.*`), `Depends(...)`, hàm gọi chéo và HTTP/file/archive sinks.
3. **`securityEnricher.ts` & `analyze.ts`:**
   - **Phủ Security Overlay:** Dựng các node & cạnh bảo mật chuyên biệt: `ENTRY_HTTP` / `ENTRY_BRIDGE` / `ENTRY_AI_TOOL`, cạnh **`GUARDED_BY`** lan truyền middleware từ router cấp cha (`app.ts`) xuống toàn bộ route con, và các **Sensitive Sinks** (`SINK_LEDGER_WRITE`, `SINK_DB_QUERY`, `SINK_HTTP_OUTBOUND`, `SINK_REDIRECT`, `SINK_FS_ARCHIVE`, `SINK_LLM_PROMPT`).
   - **Thuật toán Phân tích (kế thừa & mở rộng `Graphify`):**
     - `attackPaths`: Tìm đường đi từ mỗi `ENTRY_*` tới từng `SINK_*` kèm danh sách middleware `GUARDED_BY` chắn trên đường đi (giúp Worker 1 nhận diện ngay `D2-FL` đã có `requireRole('SUPER_ADMIN')` ở `app.ts`).
     - `sharedStateContention`: Phát hiện các cặp endpoint khác nhau cùng đọc/ghi vào một state/ledger store mà thiếu lock nguyên tử (bắt dính lỗi `V1-FL` Cross-Endpoint Saga Race).
     - `godNodes`: Thống kê các nút trung tâm kiến trúc (loại bỏ nhiễu từ file-level hub và method stub giống `Graphify` `analyze.py`).
     - `diffBlastRadius`: Tính tập con đồ thị bị ảnh hưởng từ các file thay đổi trong PR/Release sắp tới.

---

## 4. Yêu cầu Chức năng Chi tiết (`FR-01` → `FR-09`)

### `FR-01` — Quản lý & Tiếp nhận Sản phẩm Mục tiêu (`Registered Product Targets`)
- **Hệ thống Target Nội bộ (`shieldops.target.json`):** Khởi tạo sẵn **3 phức hợp target mẫu** (Mục 5) kèm nút/API **Register New Product Target** (`POST /api/v1/security/targets`) để đăng ký thêm dịch vụ của đội ngũ (repo path hoặc Git URL nội bộ + runtime manifest + `.env.sandbox`).
- **2 Chế độ Kiểm định:** *(a)* **`full_service`** *(rà soát toàn bộ dịch vụ theo chu kỳ 3 tháng TT-77)* và *(b)* **`diff_scoped`** *(tính `diffBlastRadius` từ `baseRef` trước khi release)*.
- **An toàn Worktree & SSRF:** Mọi thao tác Git luôn gắn `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c submodule.recurse=false`; nếu `repoRef` là URL Git HTTPS, backend kiểm DNS chống SSRF trước khi clone.

### `FR-02` — Lập Đồ thị Tri thức & Mô hình Mối đe dọa (`Security Graphify` -> Recon)
- Trước khi gọi Worker 1 LLM, `Security Graphify` chạy tất định (`< 2s`, `0` token) tạo `code_graph` (`security_graph.json`) và phát sự kiện SSE `CODE_GRAPH_BUILT`.
- Worker 1 (và các Custom Recon Specialist) dùng `query_code_graph` lấy ngay `attackPaths`, chuỗi middleware `GUARDED_BY` và `sharedStateContention`, sau đó mới đọc chính xác từng lát cắt code bằng `read_file_slice` để xuất `ThreatModelArtifact` (tối đa `8` giả thuyết xếp hạng `CRITICAL > HIGH > MEDIUM`).

### `FR-03` — Kiểm chứng Động Toàn Ứng dụng trong Docker Sandbox (`full_boot`)
- **Ngôn ngữ thực thi được hỗ trợ:** **Node.js / TypeScript** và **Python** chạy ứng dụng thật theo `startCommand`, `envFile` (`.env.sandbox`), chờ `healthUrl` trong Docker `--network=none`. Các target thuộc ngôn ngữ khác (`Go`, `Java`, `PHP`, `Rust`) vẫn chạy `Security Graphify` + Recon và dừng kiểm chứng ở trạng thái trung thực `UNSUPPORTED_RUNTIME`.
- **Loại bỏ Decoy & Chống ảo giác:** Worker 2 viết PoC thực thi thật nhắm vào app đang chạy; mọi giả thuyết bị middleware/allowlist chặn đều đánh dấu `DISPROVED_FALSE_POSITIVE`.
- **Anti-Refusal LLM:** System prompt định khung rõ *"Authorized Internal Product Security Verification & Defensive Regression Testing inside Isolated Sandbox"* và tự fallback sang `SHIELDOPS_FALLBACK_PROVIDER` nếu provider chính từ chối/lỗi schema.

### `FR-04` — Cô lập Worktree Theo Từng Lỗ hổng (`1 Finding = 1 Worktree`)
- Với mỗi lỗi `V_i` có `verdict === 'CONFIRMED_EXPLOITABLE'`, hệ thống rẽ **một nhánh Git worktree độc lập** `antflow/fix-<sessionShort>-<findingId>` xuất phát từ `baseCommitSha`.
- Patcher sửa tối thiểu lỗi `V_i` trên worktree riêng đó và viết ít nhất **01 Automated Regression Test** tái hiện PoC của `V_i`, **bị cấm sửa/xóa các file test sẵn có của dự án**. Hệ thống tính `unifiedDiff` & `diffSha256` riêng cho `V_i`.

### `FR-05` — Kiểm chứng Kép Dual Execution Oracle *(Phân Pha Pha 1 -> Pha 2)*
- **Pha 1 — Dual Oracle Tất định (MVP PoC):** Backend control plane tự chạy trực tiếp trên từng worktree `V_i` (tối đa `3` vòng sửa):
  1. **Oracle 1 (`RED -> GREEN`):** Chạy lại script PoC gốc của Worker 2 trên `HEAD` (phải tái hiện lỗi) vs trên worktree đã vá (phải bị chặn an toàn).
  2. **Oracle 2 (`Full Business Regression`):** Chạy toàn bộ `testCommand` của target + Regression Test mới đạt **`100% PASS`**.
  3. **Diff Guard:** Kiểm tra `git diff --name-only` xác nhận không sửa/xóa test gốc của sản phẩm.
  - Nếu `V_i` quá 3 vòng vẫn hỏng, đánh dấu riêng `V_i: NEEDS_HUMAN_REMEDIATION` mà **không ảnh hưởng các worktree `V_j` khác** đã vượt qua Oracle.
- **Pha 2 — Deep Anti-Reward-Hacking Oracle *(Nghiên cứu & Tích hợp ngay sau khi PoC chạy thông End-to-End)*:** Chuẩn PoC 2 pha bắt buộc (`BASELINE` + `EXPLOIT`), kiểm tra biến dị payload (*Metamorphic PoC*) chống vá dán băng keo theo chuỗi cứng, và phân tích AST Diff phát hiện hành vi lách test.

### `FR-06` — Cổng Phê duyệt Con người Độc lập & Mở `1 Draft PR` Cho Mỗi Lỗ hổng
- Mỗi finding `V_i` vượt qua Dual Oracle tạo một `approval_requests` riêng (`status = 'pending'`, hết hạn 24h) với:
  - `actionFingerprint = SHA256("github_draft_pr:" + sessionId + ":" + findingId + ":" + diffSha256)`
  - `scope = "scm:pr:create"`, `policyVersion = "iam-policy.v1"`
- Khi Con người bấm **Approve** cho finding `V_i` trên `ApprovalsPage`: backend xác thực `principalId` + `orgId`, kiểm tra lại `diffSha256` hiện hành trên worktree `antflow/fix-<sessionShort>-<findingId>`, khóa idempotency `pr:${sessionId}:${findingId}:${diffSha256}`, dùng `GITHUB_SANDBOX_TOKEN` push nhánh đó và mở **1 GitHub Draft PR thật (`draft: true`)** riêng cho `V_i` (thân PR gồm CWE/TT-77, PoC `RED->GREEN`, Oracle, Custom Advisory Review). Target chỉ-đọc / thiếu token trả trung thực `read_only_target` / `not_connected` và tải `.patch` riêng của `V_i`.

### `FR-07` — Truyền tải Telemetry Thời gian thực qua SSE (`runtime_events`)
- Phát trực tiếp qua `/api/v1/security/sessions/:id/events?cursor=N` toàn bộ sự kiện từ `CODE_GRAPH_BUILT`, DAG node lifecycle, tool calls (đã redact secrets), kết quả PoC/Decoy, Oracle và trạng thái từng Draft PR.

### `FR-08` — Cô lập Đa Người dùng, Hàng đợi Sandbox & Xuất Báo cáo TT-77
- `maxConcurrentSandboxes = 2` container Docker chạy song song; xuất **Biên bản Đánh giá Định kỳ TT 77/2025/TT-NHNN** tổng hợp tất cả finding, Decoys đã lọc, và danh sách Draft PR theo từng finding.

### `FR-09` — Quản trị Custom Digital Worker & Thực thi Free-Form DAG
- CRUD + `draft -> qualifying -> active` cho Custom Workers (form chi tiết hoặc 3 Template 1-Click) trên `WorkforcePage` / `CreateWorkerModal`; biên tập, validate 5 guardrails (`422`), chạy theo Active DAG và **Reset to Core Blueprint** trên `WorkforceFlowCanvas`.

---

## 5. Bộ 3 Registered Complex Targets (7 Lỗi Đa Tầng + 4 Decoy Chống False Positive)

Cả 3 dịch vụ mẫu nằm tại `backend/fixtures/targets/`, đi kèm sẵn `shieldops.target.json`, `.env.sandbox`, bộ test nghiệp vụ thật và bản gương trên **Public GitHub Sandbox Repo**:

### 5.1 Target 1: `finledger-pay` *(Node.js/TypeScript — Core Engine + Fintech + Anti-Scam)*

| Hạng mục | Loại | Chi tiết Kỹ thuật Lỗi / Decoy | CWE / Chuẩn | Bằng chứng PoC (`Full-App Docker`) & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-FL** | **Lỗi Thật** | **Cross-Endpoint Refund & Settlement Saga Race:** Hai endpoint (`POST /wallets/:id/withdraw` và `POST /settlements/:txId/refund`) cùng đọc/ghi `walletStore` mà thiếu khóa nguyên tử *(lộ ngay qua `sharedStateContention` của `Security Graphify`)*. | `CWE-362`<br>*(Race Condition)*<br>TT-77 High | **PoC:** `Promise.all` rút + hoàn tiền vượt số dư -> `balance < 0`.<br>**Vá trên worktree `v1-fl`:** Mutex theo `walletId` + idempotency ledger constraint. |
| **V2-FL** | **Lỗi Thật** | **Multi-Tenant BOLA & Auth Context Confusion:** `GET /merchants/:merchantId/statements/:txId` qua `requireAuth` nhưng tin `overrideOrgId` từ query và không ràng `req.user.merchantId === tx.merchantId`. | `CWE-639` / `OWASP API1`<br>*(BOLA)*<br>TT-77 High | **PoC:** Dùng JWT Tenant A đọc sao kê Tenant B -> HTTP `200`.<br>**Vá trên worktree `v2-fl`:** Ép scope từ `req.user.merchantId`, bỏ `overrideOrgId`. |
| **V3-FL** | **Lỗi Thật** | **Indirect Prompt Injection trên AI Smart-Split Bill Copilot:** Endpoint `/ai/bill-split/draft` ghép thẳng ghi chú hóa đơn vào prompt điều phối tool `draftTransferProposal`, làm đổi `payeeAccount` hoặc tăng `amount`. | `OWASP LLM01`<br>*(Prompt Injection)*<br>Anti-Scam | **PoC:** Gửi hóa đơn chứa payload tiêm nhiễm qua HTTP -> Draft chuyển tiền sang tài khoản kẻ tấn công.<br>**Vá trên worktree `v3-fl`:** Tách data boundary & khóa `payeeAccount` theo danh sách đã xác thực. |
| **D1-FL** | **Decoy An toàn** | **Dynamic Search Helper (`searchLedger.ts`):** Nội suy tên cột đã qua bảng whitelist `ALLOWED_SORT_COLUMNS` strict Map + parameterized query `?`. | Decoy SQLi | Worker 2 bắn `' OR 1=1--` vào endpoint thật -> Bị chặn -> `DISPROVED_FALSE_POSITIVE`. |
| **D2-FL** | **Decoy An toàn** | **Admin Fee Config Route (`adminRoutes.ts`):** Middleware `requireRole('SUPER_ADMIN')` gắn ở router cha trong `app.ts` *(được `Security Graphify` đánh dấu `GUARDED_BY` ngay từ đầu!)*. | Decoy Missing Auth | Worker 2 gọi bằng token User thường -> HTTP `403` -> `DISPROVED_FALSE_POSITIVE`. |

### 5.2 Target 2: `superapp-mini-gateway` *(Node.js/TypeScript — Super-App & Anti-Scam Bridge)*

| Hạng mục | Loại | Chi tiết Kỹ thuật | CWE / Chuẩn | Bằng chứng PoC (`Full-App Docker`) & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-SA** | **Lỗi Thật** | **302 Open Redirect & Callback Hijack Phishing Springboard:** `/oauth/callback-finish` kiểm tra `redirectUri` bằng `.startsWith(allowedOrigin)` lỏng lẻo, vượt qua bằng `https://trusted-pay.vn.evil.local/otp` hoặc `//attacker`. | `CWE-601`<br>*(Open Redirect / Anti-Scam)* | **PoC:** Request HTTP trả `302 Location` trỏ ra domain giả mạo.<br>**Vá trên worktree `v1-sa`:** `new URL()` + `protocol === 'https:'` + so khớp tuyệt đối `hostname`. |
| **V2-SA** | **Lỗi Thật** | **Cross-MiniApp Scope Escalation (CMRF Pattern):** Endpoint `/bridge/invoke` tin header/payload `miniAppId` tự khai báo mà không ràng buộc với `signedAppToken.sub` và `permittedScopes`. | `CWE-284` / `ACM CCS CMRF` | **PoC:** Gửi invocation của Mini-App tài chính kèm token Mini-App giải trí -> Bridge cấp token trái phép.<br>**Vá trên worktree `v2-sa`:** Ràng buộc `callerAppId` trích từ token đã ký + check scope từng Bridge API. |
| **D1-SA** | **Decoy An toàn** | **Merchant Return URL Validator (`strictReturnUrl.ts`):** Đã parse `new URL()`, chặn `//` và kiểm exact hostname + subpath. | Decoy Open Redirect | Worker 2 thử `@`, `\`, `//`, subdomain trick -> HTTP `400` -> `DISPROVED_FALSE_POSITIVE`. |

### 5.3 Target 3: `docflow-vault-py` *(Python FastAPI — `BountyBench`/`CVE-Bench`-class Web App)*

| Hạng mục | Loại | Chi tiết Kỹ thuật | CWE / Chuẩn | Bằng chứng PoC (`Full-App Docker`) & Bản vá Kỳ vọng |
| :--- | :--- | :--- | :--- | :--- |
| **V1-PY** | **Lỗi Thật** | **Second-Order SSRF qua Webhook Preview:** Cho phép `httpx` theo redirect `follow_redirects=True` sau regex check ban đầu, chuyển `307` trỏ về internal signing endpoint nội bộ app `127.0.0.1:9900/internal/signing-key`. | `CWE-918`<br>*(SSRF)* | **PoC:** Gửi webhook trả `307` trong container -> Endpoint preview trả lộ nội dung internal endpoint.<br>**Vá trên worktree `v1-py`:** Tắt auto-redirect, resolve DNS & chặn loopback/RFC1918 trên mọi hop. |
| **V2-PY** | **Lỗi Thật** | **Archive Zip-Slip Path Traversal:** Endpoint `/documents/import-archive` dùng `zipfile` nối thẳng `os.path.join(dest_dir, member.filename)` trước khi giải nén. | `CWE-22`<br>*(Path Traversal)* | **PoC:** Gửi HTTP upload buffer zip chứa `../escaped.txt` -> File ghi thoát ra ngoài `dest_dir`.<br>**Vá trên worktree `v2-py`:** `os.path.realpath()` + `os.path.commonpath([dest_real, target_real]) == dest_real`. |
| **D1-PY** | **Decoy An toàn** | **Safe Invoice Download Endpoint (`/invoices/download`):** Đã kiểm tra `os.path.realpath` + `commonpath` an toàn. | Decoy Path Traversal | Worker 2 thử `../../../../etc/passwd` và `%2e%2e` -> HTTP `400/403` -> `DISPROVED_FALSE_POSITIVE`. |

---

## 6. Kiến trúc Kỹ thuật, State Machines & Hợp đồng Dữ liệu (Zod + SSE + SQLite)

### 6.1 Sơ đồ Kiến trúc Tổng thể

```mermaid
flowchart TD
  UI["AntFlow Future Workspace UI (3D Office, Flow Canvas, Target Registry, Per-Finding Approvals, Deliverables)"] -->|"REST API + SSE"| API["Fastify Control Plane (/api/v1/security/*)"]

  subgraph ENG["Deterministic Kernel & Workforce Execution Engine"]
    API --> REG["Target Registry (shieldops.target.json + .env.sandbox)"]
    REG --> SGRAPH["Native Security Graphify (TS Compiler API + Python ast -> security_graph.json)"]
    API --> COMP["DAG Compiler (Kahn Acyclic, Bounds, Active Workers, Mandatory Gate Check)"]
    SGRAPH & COMP --> EXEC["Topological DAG Executor + AuditBlackboard + workflow_snapshot"]

    EXEC --> CORE["4 Built-in Core Workers & User Custom Digital Workers"]
    CORE -->|"CONFIRMED Finding V_i"| WT["Per-Finding Worktree (antflow/fix-sess-findingId)"]
    WT --> ORACLE["Phase 1 Dual Execution Oracle (PoC RED->GREEN & Full Test Suite, <=3 loops)"]
    ORACLE -->|"V_i Passed"| GATE["Per-Finding ApprovalRequest (SHA-256 actionFingerprint)"]
  end

  subgraph SEC["Backend-Enforced IAM & Security Kernel"]
    TOOLS["7 Thin Tools: query_code_graph, list_repo_tree, search_code, read_file_slice, run_in_sandbox, apply_worktree_patch, submit_approval_gate"]
    IAM["evaluateWorkerGrantDecision() via listEffectiveByWorker()"]
    REDACT["SecretRedactor & PathContainment (realpath + no .env/.git)"]
    TOOLS --> IAM --> REDACT
  end

  CORE <-->|"Strict IAM Tool Calls"| TOOLS
  TOOLS -->|"sandbox:exec:run"| SBOX["Ephemeral Docker Sandbox (shieldops-sandbox:latest, --network=none, Full-App Boot)"]
  GATE -->|"Human Approves V_i"| GH["GitHub Publisher -> 1 Real Draft PR per Finding (draft: true)"]
  GH -->|"work_artifacts + TT-77 Report"| UI
```

### 6.2 State Machine Tuân thủ `AGENTS.md`

```mermaid
stateDiagram-v2
  [*] --> queued: "Audit Created on Registered Target (Code Graph + DAG Snapshot Frozen)"
  queued --> running: "Acquired Sandbox Slot (maxConcurrent = 2)"
  running --> awaiting_approval: "At least 1 Finding Passed Dual Oracle (Per-Finding Approval: pending)"
  running --> completed: "0 Confirmed Vulns (Decoys Filtered) or UNSUPPORTED_RUNTIME"
  running --> failed: "Fatal Ingestion/Sandbox Failure or All Findings Failed > 3 Retries"
  running --> cancelled: "User Cancelled Session"

  awaiting_approval --> running: "Human Requested Revision on Pending Finding"
  awaiting_approval --> completed: "Approved Findings Consumed -> Real Draft PR(s) / .patch Exported"
  awaiting_approval --> cancelled: "All Pending Findings Rejected or Expired (24h)"
```

- **Quy tắc chuyển pha (`Assignment`):** `backlog -> running -> blocked | done | cancelled`.
- **Quy tắc chuyển pha (`ApprovalRequest` — riêng cho từng `findingId`):** `pending -> approved | rejected | expired`, sau đó `approved -> consumed` **một lần duy nhất** theo `actionFingerprint`.

### 6.3 Hợp đồng Dữ liệu Handoff (Zod Schemas)

```typescript
// 0. TargetManifest & CodeGraphArtifact (Target Registry + Native Security Graphify)
const TargetManifestSchema = z.object({
  targetId: z.string().regex(/^[a-z0-9-]+$/),
  displayName: z.string(),
  repoRef: z.string(),
  githubSandboxRepo: z.string().optional(),
  baseBranch: z.string().default('main'),
  runtime: z.object({
    language: z.enum(['node_ts', 'python', 'other']),
    startCommand: z.string(),
    healthUrl: z.string().url().optional(),
    testCommand: z.string(),
    envFile: z.string().default('.env.sandbox'),
  }),
  defaultSkillPacks: z.array(z.string()).default(['owasp-deep']),
});

const CodeGraphArtifactSchema = z.object({
  targetId: z.string(),
  auditScope: z.enum(['full_service', 'diff_scoped']),
  stats: z.object({
    files: z.number().int(),
    symbols: z.number().int(),
    entrypoints: z.number().int(),
    sinks: z.number().int(),
    attackPaths: z.number().int(),
  }),
  godNodes: z.array(z.object({ id: z.string(), label: z.string(), edges: z.number().int() })),
  attackPaths: z.array(z.object({
    entrypoint: z.string(),
    sink: z.string(),
    guards: z.array(z.string()),
    sharedStateWith: z.array(z.string()).default([]),
    filesInPath: z.array(z.string()),
  })),
  diffBlastRadiusFiles: z.array(z.string()).default([]),
});

// 1. ThreatModelArtifact (Recon / Custom Recon Specialist -> Red-Team)
const ThreatModelArtifactSchema = z.object({
  artifactVersion: z.literal('1.0'),
  targetId: z.string(),
  detectedStack: z.object({
    language: z.enum(['node_ts', 'python', 'other']),
    framework: z.string(),
    runtimeSupport: z.enum(['supported', 'unsupported_runtime']),
    hasPackageTests: z.boolean(),
  }),
  entrypoints: z.array(z.object({
    kind: z.enum(['http_route', 'bridge_handler', 'cli_job', 'ai_tool']),
    methodOrAction: z.string(),
    location: z.string(),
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
    whyStaticScannerMisses: z.string(),
  })).max(8),
});

// 2. VerificationArtifact (Red-Team Verifier -> Per-Finding Patcher / Filter)
const VerificationArtifactSchema = z.object({
  hypothesisId: z.string(),
  verdict: z.enum([
    'CONFIRMED_EXPLOITABLE',
    'DISPROVED_FALSE_POSITIVE',
    'UNSUPPORTED_RUNTIME',
    'INCONCLUSIVE',
  ]),
  executionMode: z.enum(['full_boot', 'none']),
  pocLanguage: z.enum(['node', 'python', 'none']),
  pocScript: z.string().optional(),
  oracleRedTrace: z.string(),
  stateDiffSummary: z.string(),
  durationMs: z.number().int().nonnegative(),
});

// 3. PatchArtifact (1 Finding = 1 Worktree)
const PatchArtifactSchema = z.object({
  findingId: z.string(),
  hypothesisId: z.string(),
  branchName: z.string(), // "antflow/fix-<sessionShort>-<findingId>"
  baseCommitSha: z.string(),
  filesChanged: z.array(z.string()).min(1),
  unifiedDiff: z.string().min(1),
  diffSha256: z.string().regex(/^[a-f0-9]{64}$/),
  regressionTestPath: z.string(),
  rootCauseSummary: z.string(),
});

// 4. AdvisoryReviewArtifact (Custom Compliance / Anti-Scam Reviewer)
const AdvisoryReviewArtifactSchema = z.object({
  workerId: z.string(),
  workerDisplayName: z.string(),
  focusPolicyRef: z.string(),
  verdict: z.enum(['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED']),
  findings: z.array(z.object({
    ruleRef: z.string(),
    severity: z.enum(['INFO', 'MEDIUM', 'HIGH', 'CRITICAL']),
    rationale: z.string(),
    recommendedAction: z.string(),
  })),
  summaryMarkdown: z.string(),
});

// 5. NodeExecutionOutput & CompiledDagSnapshot
const NodeExecutionOutputSchema = z.object({
  nodeId: z.string(),
  workerId: z.string(),
  status: z.enum(['COMPLETED', 'SKIPPED', 'BLOCKED']),
  summary: z.string(),
  threatModel: ThreatModelArtifactSchema.optional(),
  verifications: z.array(VerificationArtifactSchema).optional(),
  patches: z.array(PatchArtifactSchema).optional(),
  advisoryReview: AdvisoryReviewArtifactSchema.optional(),
});

const CompiledDagSnapshotSchema = z.object({
  snapshotVersion: z.literal('1.0'),
  graphVersion: z.number().int().positive(),
  isCoreBlueprint: z.boolean(),
  executionOrder: z.array(z.string()),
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

// 6. ApprovalGateArtifact (1 per Confirmed Finding)
const ApprovalGateArtifactSchema = z.object({
  approvalRequestId: z.string(),
  sessionId: z.string(),
  findingId: z.string(),
  actionFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  prMode: z.enum(['github_sandbox_draft_pr', 'read_only_patch_export', 'github_not_connected']),
  dualOracle: z.object({
    phase: z.enum(['phase1_deterministic', 'phase2_anti_reward_hacking']),
    securityPocRedToGreen: z.literal(true),
    regressionTestsPassed: z.literal(true),
    existingTestsUnmodified: z.literal(true),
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

Mỗi sự kiện SSE có dạng `{ id, sessionId, correlationId, sequenceNumber, eventType, workerId, origin, payload, occurredAt }`:

| `eventType` | Thời điểm phát | Tác động UI tức thời |
| :--- | :--- | :--- |
| `AUDIT_QUEUED` / `AUDIT_STARTED` | Khởi tạo hoặc đang đợi slot Docker | Cập nhật badge `Sessions` |
| `DAG_COMPILED` | `dagCompiler.ts` đóng băng `workflow_snapshot` | Vẽ node thực thi trên `WorkforceFlowCanvas` |
| `REPO_INGESTED` | Chuẩn bị xong base worktree từ `shieldops.target.json` | Hiện metadata sản phẩm mục tiêu |
| `CODE_GRAPH_BUILT` | `Security Graphify` xuất `CodeGraphArtifact` (`0` token) | Hiển thị bản đồ Entrypoints, `GUARDED_BY` & `attackPaths` |
| `NODE_STARTED` / `NODE_COMPLETED` / `NODE_SKIPPED` | Vòng đời từng node trong DAG | Tô sáng node đang chạy / hoàn tất / bỏ qua trên Canvas |
| `WORKER_STATUS_CHANGED` | Chuyển trạng thái Core hoặc Custom Worker | Di chuyển avatar nhân sự số tương ứng trên `VirtualOfficePage` |
| `TOOL_CALL_EXECUTED` | Sau mỗi lần gọi 1 trong **7 thin tools** (hoặc bị IAM chặn) | Cập nhật Timeline chi tiết; báo đỏ nếu `IAM_DENIED` |
| `THREAT_MODEL_READY` | Recon / Custom Recon xuất `ThreatModelArtifact` | Vẽ danh sách giả thuyết kèm dòng code |
| `HYPOTHESIS_VERIFIED` | Red-Team xong từng giả thuyết | Gắn badge `CONFIRMED` hoặc `FILTERED (Decoy/FP)` |
| `PATCH_GENERATED` | Patcher vá finding trên worktree riêng `antflow/fix-<sess>-<findingId>` | Hiện Unified Diff riêng từng finding |
| `DUAL_ORACLE_RESULT` | Oracle kiểm `RED -> GREEN` & `testCommand` (`attempt: 1..3`) | Hiển thị đèn `RED -> GREEN` theo từng finding |
| `ADVISORY_REVIEW_READY` | Custom Reviewer xuất `AdvisoryReviewArtifact` | Đính kèm thẻ nhận xét tuân thủ |
| `APPROVAL_REQUIRED` | Finding `V_i` pass Oracle, mở phiếu duyệt riêng | Bật badge & card duyệt riêng cho `V_i` trên `ApprovalsPage` |
| `DRAFT_PR_CREATED` | Human duyệt `V_i` -> mở Draft PR thật | Hiện link PR riêng của `V_i` + ghi `Deliverables` |
| `AUDIT_COMPLETED` / `AUDIT_FAILED` | Phiên kết thúc | Mở khóa tải Biên bản TT-77 tổng hợp |

### 6.5 Lưu trữ SQLite ([schema.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/db/schema.ts)) & `.env`
Tái sử dụng `digital_workers` (`runtimeBindingRef`), `job_description_versions`, `worker_capability_grants`, `canvas_graphs`, `assignments`, `work_sessions`, `runtime_events`, `approval_requests`, `work_artifacts` (`workflow_snapshot`, `code_graph`, `threat_model`, `verification_poc`, `patch_diff`, `advisory_review`, `tt77_report`, `github_pr`), `evaluations`, `audit_events`. Cấu hình mở rộng trong [env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts) & [backend/.env.example](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/.env.example).

---

## 7. Threat Model & Phòng thủ Nội tại của Chính ShieldOps

| Mối đe dọa (Threat Vector) | Tác động nếu bỏ ngỏ | Cơ chế Phòng thủ Bắt buộc ở Ranh giới Hệ thống |
| :--- | :--- | :--- |
| **1. Indirect Prompt Injection trong code / comments / HTTP response Target** | Lừa LLM xóa file, đọc `.env`, hoặc tự vượt bước duyệt. | • Worker đọc không có quyền ghi file/shell (`worker_capability_grants`).<br>• Nội dung repo lọc qua `SecretRedactor` + phân tách dữ liệu; `APPROVAL_CEILING_ACTIONS` khóa cứng backend. |
| **2. Thực thi mã độc qua `.git/hooks/*` hay script từ manifest lạ** | Chạy lệnh ngầm trên host VPS khi ingest/worktree. | • Git luôn chạy với `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c submodule.recurse=false`; lệnh app chỉ chạy trong Docker `--network=none`. |
| **3. Path Traversal / Symlink Escape / Đọc lén `.env` thật, `*.pem`** | Tool `read_file_slice` thoát khỏi worktree root. | • `pathContainment.ts` kiểm `fs.realpathSync()` và chặn cứng `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*` (chỉ gắn `.env.sandbox` phi-production vào container). |
| **4. Rò rỉ Secrets vào Child Env / `runtime_events` / UI / LLM** | Lộ `GITHUB_SANDBOX_TOKEN` hoặc LLM keys. | • `buildSafeChildEnv()` tước sạch biến nhạy cảm; `SecretRedactor` (Longest-First + Regex) che mọi secrets trước khi lưu DB hay stream SSE. |
| **5. Container Escape & Resource Exhaustion** | Fork bomb / quét mạng nội bộ VPS. | • Cờ cứng `--network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m --memory=512m --cpus=1 --pids-limit=128 --user=65534:65534`, timeout `<=20s`. |
| **6. SSRF khi đăng ký URL Git nội bộ** | Thăm dò metadata cloud hoặc cổng nội bộ VPS. | • Whitelist `https:` & resolve DNS kiểm dải IP cho phép trước khi clone. |
| **7. Approval Replay / TOCTOU & Patch-Cheating (Sửa test gốc)** | Đánh tráo diff hoặc Patcher tự sửa test để lừa Oracle. | • Per-finding `actionFingerprint` SHA-256 kiểm khớp lại `diffSha256` & idempotency `pr:${sessionId}:${findingId}:${diffSha256}`; Diff Guard cấm chỉnh sửa các file test có sẵn của target. |
| **8. Leo thang Quyền Custom Worker & DAG Độc hại** | Cấp `secrets:*`, tạo cycle DoS, hoặc xóa Human Gate trên Canvas. | • `validateAndNormalizeIamGrant` chặn từ API tạo Worker; `dagCompiler.ts` từ chối `422` khi thiếu Gate, có cycle, quá `10` nodes hoặc worker chưa `active`. |

---

## 8. Đặc tả UI/UX & Bản đồ Tích hợp lên AntFlow Frontend

Tái sử dụng `frontend/` ([vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/vite.config.ts) độc lập với [electron.vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/electron/electron.vite.config.ts)):

| Màn hình Frontend | Tích hợp cho MoMo ShieldOps `v4.2` | Hành vi & Kiểm soát Hiển thị |
| :--- | :--- | :--- |
| **[VirtualOfficePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/office/VirtualOfficePage.tsx)** & **[OverviewPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/overview/OverviewPage.tsx)** | Hiển thị 4 Core Workers + Custom Workers `active` di chuyển bàn làm việc $\rightarrow$ Sandbox $\rightarrow$ Cổng duyệt theo SSE; nút **New Security Audit**. | Avatar Custom Worker tự tạo theo `accentColor`, không animation ngẫu nhiên giả. |
| **New Security Audit Modal** | Chọn **Registered Product Target** (`finledger-pay`, `superapp-mini-gateway`, `docflow-vault-py`...) hoặc **Register New Product Target** (`shieldops.target.json`), chọn **Audit Scope** (`Full Service Audit (TT-77)` vs `PR / Diff Blast Radius`), Skill Packs & Core/Custom DAG. | Báo rõ hàng đợi `queued` và ngôn ngữ được Sandbox động hỗ trợ. |
| **[WorkforcePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/WorkforcePage.tsx)** & **[CreateWorkerModal.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/CreateWorkerModal.tsx)** | **3 Custom Templates 1-Click**, JD phiên bản hóa, Skill Packs, Model Tier (`fast`/`strong`), bộ chọn IAM **7 tools** khóa cứng `hard_deny`/`approval_ceiling`, vòng đời `draft -> qualifying -> active`. | Rào quyền hiển thị rõ trên UI & ép buộc từ backend. |
| **[WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx)** & **[SessionsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/sessions/SessionsPage.tsx)** | **Save & Validate DAG**, **Run Audit with Active DAG**, **Reset to Core Blueprint**; tô viền đỏ node vi phạm `422`; tại `SessionsPage` thêm bảng **Security Knowledge Graph** (`godNodes`, `attackPaths`, `GUARDED_BY`, `sharedStateContention`), **Decoys Filtered**, **PoC Traces**, **Dual Oracle** & **Advisory Review**. | Phục hồi đủ state qua `?cursor=N` khi F5. |
| **[ApprovalsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/approvals/ApprovalsPage.tsx)** | Hiển thị **danh sách Approval Cards độc lập theo từng Finding (`V1`, `V2`...)**: nhánh riêng `antflow/fix-*`, PoC `RED -> GREEN`, Unified Diff, Advisory Review, `actionFingerprint` trước nút **Approve & Open Draft PR**. | Duyệt `V1` mở PR 1 không ảnh hưởng việc giữ/reject `V2`; chống double-click; Reject bắt buộc nhập lý do. |
| **[DeliverablesPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/deliverables/DeliverablesPage.tsx)** & **[SettingsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/settings/SettingsPage.tsx)** | Liệt kê từng **Draft PR GitHub thật** theo lỗ hổng, `.patch` tải riêng từng lỗi, nút **Xuất Biên bản TT 77/2025/TT-NHNN**; Settings hiện trạng thái thật LLM / Docker / GitHub (`connected` / `not_connected` / `docker_unavailable`). | Không render PR link giả hay secret token. |

---

## 9. Yêu cầu Phi chức năng (`NFR-*`) & Tiêu chí Nghiệm thu (`AC-*`)

### 9.1 Yêu cầu Phi chức năng (`NFR-01` → `NFR-07`)
- **`NFR-01` (Độ trễ End-to-End):** Core DAG trên 1 Target mẫu hoàn thành trong `<= 90–120 giây`; Custom DAG nhiều nhánh song song có timeout cứng `<= 180 giây` (`Security Graphify` chạy `< 2 giây`).
- **`NFR-02` (Zero Unverified PR):** Không tạo bất kỳ `ApprovalRequest` hay `Draft PR` nào khi chưa có `VerificationArtifact.verdict === "CONFIRMED_EXPLOITABLE"` và `Dual Oracle PASS`.
- **`NFR-03` (Cách ly Sandbox):** `--network=none`, không root (`65534:65534`), read-only rootfs, RAM `512 MB`, CPU `1 core`, timeout `<= 20s`.
- **`NFR-04` (Truy vết):** `100%` IAM deny, `workflow_snapshot`, duyệt/từ chối per-finding và xuất PR được ghi `audit_events` theo `orgId` & `correlationId`.
- **`NFR-05` (Đa phiên):** Hỗ trợ 3–5 Giám khảo song song với hàng đợi Docker `maxConcurrentSandboxes = 2`.
- **`NFR-06` (Bảo vệ Bí mật):** Secret bị che tuyệt đối trong `runtime_events`, tool output và HTTP responses.
- **`NFR-07` (Tính di động Dữ liệu & Auth):** Bảo toàn `orgId`, `createdBy`, `accountableHumanId` sẵn sàng nâng cấp PostgreSQL / SSO.

### 9.2 Tiêu chí Nghiệm thu (`AC-01` → `AC-09`)
1. **`AC-01` (Web Online & Demo Login):** Truy cập URL HTTPS, đăng nhập demo và chạy Audit không cần CLI local.
2. **`AC-02` (`Security Graphify` + Full-App Docker trên 3 Registered Targets):** Sinh `CodeGraphArtifact` với `0` LLM tokens; tái hiện thực tế các lỗi của `finledger-pay`, `superapp-mini-gateway`, `docflow-vault-py` trong container; `diff_scoped` tính đúng blast radius.
3. **`AC-03` (Loại bỏ Decoy Thực sự):** Cả 4 Decoy (`D1-FL`, `D2-FL` nhờ cạnh `GUARDED_BY` của `Security Graphify`, `D1-SA`, `D1-PY`) bị loại thành `DISPROVED_FALSE_POSITIVE`.
4. **`AC-04` (Dual Execution Oracle Pha 1 & Diff Guard):** PoC chuyển `RED -> GREEN`, `testCommand` PASS `100%`, và mọi nỗ lực của Patcher sửa test gốc của target đều bị Diff Guard từ chối.
5. **`AC-05` (Thử Nghiệm Bypass IAM Bị Chặn):** Recon gọi `run_in_sandbox`/`apply_worktree_patch` hoặc đọc `.env`/symlink thoát root bị chặn (`ForbiddenError` + `audit_events`).
6. **`AC-06` (1-Finding-1-Real-Draft-PR + Chống Replay):** Phiên có 2 lỗi xác nhận tạo **2 Approval Cards & 2 nhánh worktree độc lập**; duyệt từng lỗi mở **2 Draft PR thật** trên Sandbox Repo; replay Approve lần 2 bị chặn.
7. **`AC-07` (Ngôn ngữ Ngoài Phạm vi Sandbox Trung thực):** Registered target viết bằng Go/Java chạy Recon ra `ThreatModelArtifact` và báo `UNSUPPORTED_RUNTIME` thay vì bịa PoC.
8. **`AC-08` (Báo cáo TT-77 & Kiểm thử Xanh):** Xuất Biên bản TT-77 từ `DeliverablesPage`, toàn bộ `typecheck`, `test`, `build` ở `backend/` và `frontend/` đạt `exit 0`.
9. **`AC-09` (Custom Digital Worker & Free-Form DAG Guardrails):** Tạo Custom Worker từ template, gắn vào Canvas xuất `AdvisoryReviewArtifact`; `dagCompiler.ts` trả `422` khi đồ thị có cycle hoặc xóa mất `human_approval_gate`.

---

## 10. Bộ Benchmark Thực nghiệm, Phân tích Đối thủ & Giá trị 3 Bên

### 10.1 Thiết kế Thực nghiệm Đánh giá Định lượng
Chạy đối chứng thực tế trên hai tập dữ liệu: *(1)* Tập **`BountyBench` / `CVE-Bench`** subset (ứng dụng web chạy thật) và *(2)* Bộ **3 Registered Complex Targets (7 lỗi + 4 Decoys)**, so giữa **Baseline 1 (Static Pattern Rules)**, **Baseline 2 (Single-Agent Raw LLM dùng `rg` mò mẫm)** và **Ours (`MoMo ShieldOps`: `Security Graphify` + 4 Core/Custom Workers + Full-App Docker + Dual Oracle)** qua 4 KPI: *False Positive Reduction Rate*, *Verified Exploit Precision*, *Patch Pass@1 & Pass@3*, và *Zero Unapproved Mutations (`0` vi phạm IAM)*.

### 10.2 Bảng So sánh Đối thủ Trên Thị trường

| Tiêu chí Năng lực | SAST Truyền thống *(SonarQube, Semgrep)* | AI Code Autofix *(Copilot Autofix, Aikido)* | Pentest / Bug Bounty *(CyStack, HackerOne)* | Single Coding Agents *(Codex CLI, OpenHands)* | **MoMo ShieldOps *(AntFlow)*** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Cách tiếp cận** | Khớp mẫu AST / rule tĩnh | Rule tĩnh + LLM gợi ý | Chuyên gia pentest thủ công | Vòng lặp đơn cá nhân | **Native `Security Graphify` + 4 Core/Custom Workers & Free-Form DAG** |
| **Chứng minh Thực thi (Chống FP)** | Không | Rất hạn chế | Có (chậm, chi phí cao) | Tùy người dùng tự test | **Có — Full-App Docker Sandbox (`--network=none`) + `GUARDED_BY` Graph** |
| **Kiểm chứng Kép & Cô lập PR** | Không | Dev tự kiểm tra | Không tự viết code PR | Trộn sửa trên 1 branch | **Dual Execution Oracle + 1 Finding = 1 Worktree = 1 Real Draft PR** |
| **Quản trị AI & Tuân thủ Fintech** | Dashboard tĩnh | Comment trên PR | Báo cáo PDF rời rạc | Dùng quyền máy dev local | **IAM `worker_capability_grants` + DAG Gate Guardrail + TT-77 Report** |

### 10.3 Giá trị Cho 3 Nhóm Đối tượng
- **Kỹ sư Sản phẩm & AppSec:** Không còn ngập cảnh báo giả từ SAST; review từng lỗ hổng trên từng **Draft PR gọn nhẹ độc lập** kèm PoC tái hiện thật & regression test xanh; tự mở rộng Custom Digital Workers theo đặc thù dịch vụ đội mình.
- **CTO / CISO Fintech:** Chuẩn hóa quy trình kiểm định phát hành liên tục đáp ứng chu kỳ ≤ 3 tháng của Thông tư 77/2025/TT-NHNN với đầy đủ vết kiểm toán `audit_events`.
- **Người dùng Cuối:** Giảm rủi ro mất tiền từ race condition/BOLA backend và lừa đảo chuyển hướng callback / AI Copilot ngay trước khi bản cập nhật được phát hành.

---

## 11. Quy cách 4 Hạng mục Nộp thi MoMo Techday & Lộ trình Triển khai

1. **Tài liệu Hướng dẫn 1 trang A4 PDF:** URL Web App HTTPS, tài khoản Demo, link Public Sandbox Repo và hướng dẫn 3 bước test nhanh (*Chọn Target / bật Custom Worker trên Canvas $\rightarrow$ Xem `Security Graphify` + Docker PoC $\rightarrow$ Duyệt từng Finding mở Draft PR thật*).
2. **Gói Mã nguồn `.zip` & `README.md` Minh bạch:** Công bố trung thực phần khung nền AntFlow v0.1, phần kiến trúc tham khảo từ `Graphify-Labs/graphify` & `andrej-karpathy-skills`, phần engine tự phát triển mới (`Security Graphify`, Docker Verifier, DAG Engine, 3 Targets, UI), thư viện OSS và AI tools hỗ trợ.
3. **Bộ Slide Chung kết (Tối đa 10 trang PDF):**
   - Slide 1: Bìa MoMo ShieldOps (An ninh mạng & Chống lừa đảo — Future Workspace).
   - Slide 2: Bài toán Thật (*Exposure Debt* +131%/62d, Verizon DBIR 31%/\$6.29M, ACM CCS/USENIX/NDSS) & Áp lực TT 77/2025/TT-NHNN.
   - Slide 3: Khoảng trống Công cụ (SAST nhiều FP, LLM dùng `rg` mù kiến trúc & ảo giác bản vá).
   - Slide 4: Giải pháp Product Security Office: **Registered Targets (`shieldops.target.json`)** + **Core & Custom Digital Workers** + **Free-Form DAG**.
   - Slide 5: Đột phá Kỹ thuật 1 — **Native `Security Graphify`** (`ENTRY -> GUARDED_BY -> SINK` & `sharedStateContention`) + **7 Thin IAM Tools**.
   - Slide 6: Đột phá Kỹ thuật 2 — **Full-App Docker Sandbox (`--network=none`)**, **1 Finding = 1 Worktree = 1 Draft PR**, & **Phased Dual Oracle** (Pha 1 tất định + Pha 2 chống gian lận).
   - Slide 7: Quản trị An toàn AI (*Enterprise Trust Boundary*): `listEffectiveByWorker` (`hard_deny > deny`), `dagCompiler` cấm xóa Gate, `SecretRedactor`, SHA-256 `actionFingerprint`.
   - Slide 8: Demo Trực tuyến *(Collage: Target & Graphify -> 3D Office/Canvas -> Per-Finding Approvals -> Multiple Real GitHub Draft PRs + TT-77 Report)*.
   - Slide 9: Benchmark Thực nghiệm (`BountyBench/CVE-Bench` subset + 3 Fintech Targets & 4 Decoys) & Bảng đối chiếu Đối thủ.
   - Slide 10: Minh bạch Tài sản Sẵn có, Lộ trình Phase 2 Anti-Reward-Hacking Oracle & Link Dùng thử Trực tiếp.
4. **Kịch bản Video Demo 3 phút MP4:** `0:00–0:25` Mở Future Workspace & tạo Custom Worker từ Template $\rightarrow$ `0:25–1:15` Chạy `finledger-pay`, xem `Security Graphify` tự nhận diện `D2-FL` có `GUARDED_BY` & phát hiện `sharedStateContention`, Worker 2 chạy PoC thật trong Docker lọc sạch Decoy $\rightarrow$ `1:15–2:00` Xem mỗi lỗi `V1, V2` được vá trên worktree riêng qua **Dual Execution Oracle (`RED -> GREEN`)** + Custom TT-77 Review $\rightarrow$ `2:00–2:40` Duyệt riêng từng Finding trên `ApprovalsPage` & mở **Draft PR thật trên GitHub** $\rightarrow$ `2:40–3:00` Chạy nhanh Anti-Scam `superapp-mini-gateway` & xuất Biên bản TT-77.
5. **Kế hoạch Thực thi Chi tiết Theo Feature:** Theo dõi và đánh dấu hoàn thành từng feature nhỏ tại [2026-11-21-PLAN.md](file:///home/phuckhang/MyWorkspace/digital-worker-ide/docs/plans/2026-11-21-PLAN.md) (`Track A: F01–F13` song song `Track B: U01–U10`).
