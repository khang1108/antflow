# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v4.0 — MOMO TECHDAY)

**Tên sản phẩm:** MoMo ShieldOps *(trên nền tảng AntFlow Digital Workforce Studio)*  
**Định vị cốt lõi:** Văn phòng Nhân sự Số An ninh mạng Tự hành Tổng quát *(Hypothesis-Driven Autonomous Security Workforce)* tích hợp **Pluggable Domain Skill Packs** (`OWASP Deep`, `Fintech & TT-77/2025/TT-NHNN`, `Anti-Scam`)  
**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)* — **An ninh mạng** & **Chống lừa đảo**  
**Đối tượng người dùng mục tiêu:**
- **Người dùng trực tiếp (Primary):** Kỹ sư An ninh mạng / AppSec, Kỹ sư Phát triển Phần mềm, Tech Lead / Release Manager và CTO / CISO tại các tổ chức Fintech & đội ngũ phát triển Super-App / Mini-App.
- **Người thụ hưởng gián tiếp (Secondary):** Người dùng cuối của ví điện tử & ứng dụng tài chính (được bảo vệ khỏi lỗ hổng logic thanh toán, lộ dữ liệu đa tenant và các kịch bản lừa đảo lợi dụng kẽ hở tích hợp WebView / Redirect / AI Copilot ngay từ khâu kiểm duyệt phát hành).

**Phiên bản tài liệu:** `v4.0` *(Pre-Implementation Freeze — Chốt đặc tả chi tiết trước khi triển khai 4 Vertical Slices)*  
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

> **Sứ mệnh:** Xây dựng **Không gian làm việc Tương lai (Future Workspace)** cho đội ngũ Kỹ sư & An ninh mạng Fintech — nơi **biệt đội 4 Nhân sự Số (Digital Workers)** tiếp nhận **bất kỳ repository / dịch vụ Web-Fintech nào (BYOR hoặc Target cài sẵn)**, tự suy luận giả thuyết tấn công, tự viết và chạy **Exploit PoC thật trong Docker Sandbox cô lập (`--network=none`)** để gạt bỏ cảnh báo giả, tự phẫu thuật bản vá tối thiểu trên **Git Worktree riêng**, kiểm chứng kép bằng **Dual Execution Oracle**, và bàn giao cho **con người duyệt một chạm** để đẩy **Draft Pull Request thật trên GitHub** kèm báo cáo tuân thủ Thông tư 77/2025/TT-NHNN.

### 2.1 Bảng phân định Phạm vi MVP (In-Scope vs. Out-of-Scope)

| Trong phạm vi MVP (In-Scope) | Ngoài phạm vi MVP (Out-of-Scope) |
| :--- | :--- |
| • Web App trực tuyến chạy độc lập (`React + Vite + Fastify + SQLite + Docker`) cho phép Giám khảo thử nghiệm đồng thời trên browser mà không cần cài local hay chạy Electron. | • Xây dựng trình soạn thảo mã nguồn IDE (Monaco), terminal giả lập tự do hoặc sao chép VS Code. |
| • Nhập mã nguồn đa nguồn (**BYOR** qua URL GitHub HTTPS công khai / tải lên file `.zip` ≤ 25 MB, hoặc chọn nhanh **3 Complex Targets cài sẵn** kèm **4 nhánh Decoy an toàn**). | • Dịch ngược nhị phân `.apk`/`.ipa` hoàn chỉnh, giả lập hệ điều hành Android/iOS nguyên khối (Appium/Emulator) hoặc tìm kiếm 0-day mức kernel/C++. |
| • Chạy động thật (**Mode A: Full App Loopback** & **Mode B: Auto-Synthesized Harness**) trong `shieldops-sandbox:latest` cho hệ sinh thái **Node.js/TypeScript** và **Python**. | • Thực thi biên dịch/chạy động cho Go, Java, PHP, Rust ở MVP (các ngôn ngữ này vẫn chạy **Worker 1 Recon & Threat Model** bình thường và báo rõ trạng thái `UNSUPPORTED_RUNTIME` ở Worker 2). |
| • Phát hiện, kiểm chứng PoC, vá phẫu thuật trên isolated Git worktree và kiểm chứng kép (**Dual Oracle**: PoC bị chặn `RED -> GREEN` && Business Tests PASS) tối đa 3 vòng tự sửa. | • Tự động `merge` code vào nhánh `main`/`production`, tự động thay đổi hạ tầng production hoặc tự ý kết nối Internet trong sandbox (`--network=none`). |
| • Đẩy nhánh & mở **GitHub Draft PR thật (`draft: true`)** trên **Public Sandbox Repo** chuyên dụng sau khi Con người bấm **Approve** và khớp `actionFingerprint` SHA-256; hỗ trợ tải `.patch` + Báo cáo TT-77 cho BYOR chỉ-đọc. | • Tấn công trực tiếp vào hệ thống production của MoMo hay bên thứ ba; ngụy tạo PR URL hoặc đánh tráo dữ liệu chưa kiểm chứng thành kết quả thành công. |

---

## 3. Biệt đội 4 Nhân sự Số, Phân quyền IAM & 6 Công cụ Cốt lõi (ACI)

Hệ thống tách biệt rạch ròi **Tầng Lõi Tổng Quát (*Hypothesis-Driven Security Engine*)** khỏi **Pluggable Domain Skill Packs**. Mọi quyền thực thi được ép buộc ở tầng backend thông qua [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts) và `listEffectiveByWorker()` trong [capabilityGrantRepository.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/repositories/capabilityGrantRepository.ts#L121-L135) (bắt buộc giữ nguyên các grant `effect === 'deny'` khi đánh giá thứ tự ưu tiên: `hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny`).

### 3.1 Ma trận 4 Nhân sự Số (Digital Workers)

| Nhân sự Số (Worker) | Nhiệm vụ Cốt lõi | Quyền IAM Cứng (`worker_capability_grants`) | Hợp đồng Đầu ra (Zod Schema) |
| :--- | :--- | :--- | :--- |
| **1. Recon & Threat Modeler** *(Model nhanh: Gemini Flash / GPT-4o-mini / tương thích)* | Lập bản đồ cấu trúc mã nguồn bằng `list_repo_tree`, `search_code` (`rg`), `read_file_slice`; xác định Entrypoint, Auth boundary, Trust boundary, State/DB sinks; nạp Skill Packs để suy luận tối đa 8 giả thuyết tấn công có trọng số rủi ro và đường dẫn chính xác. | **ALLOW:** `workspace:files:read`<br>**DENY:** `sandbox:exec:run`, `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create` | **`ThreatModelArtifact`** *(techStack, runtimeSupport, entrypoints[], trustBoundaries[], hypotheses[])* |
| **2. Autonomous Red-Team Verifier** *(Model suy luận mạnh: Sonnet / Gemini Pro / GPT-4o)* | Đọc giả thuyết từ Worker 1; tự viết script PoC bằng ngôn ngữ phù hợp (Node/TS hoặc Python) và chạy trong Docker Sandbox (`--network=none`). Tự chọn **Mode A** (`full_boot` loopback) hoặc chuyển **Mode B** (`unit_harness` import trực tiếp module nghi vấn) nếu thiếu DB/env ngoài. Loại bỏ thẳng tay các nhánh **Decoy** an toàn (`DISPROVED_FALSE_POSITIVE`). | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`<br>**DENY:** `workspace:worktree:write`, `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`VerificationArtifact`** *(hypothesisId, verdict, executionMode, pocScript, redTrace, stateDiff, reason)* |
| **3. Root-Cause Patch Engineer** *(Model suy luận mạnh)* | Chỉ nhận các lỗi `CONFIRMED_EXPLOITABLE`. Phân tích nguyên nhân gốc rễ xuyên hàm/xuyên route, vá phẫu thuật tối thiểu trên isolated Git Worktree (`antflow/fix-<sessionId-short>`) bằng `apply_worktree_patch`, đồng thời viết Regression Test tái hiện chính PoC đã xác nhận. | **ALLOW:** `workspace:files:read`, `workspace:worktree:write`, `sandbox:exec:run`<br>**DENY:** `scm:branch:push`, `scm:pr:create`, `governance:patch:apply` | **`PatchArtifact`** *(branchName, baseCommit, worktreePath, filesChanged[], unifiedDiff, diffSha256, regressionTestPath)* |
| **4. Security Gatekeeper** *(Model nhanh + Deterministic Oracle)* | Điều phối **Dual Execution Oracle** trong Docker: *(1)* PoC của Red-Team phải chuyển từ `EXPLOITABLE (RED)` sang `BLOCKED (GREEN)` **VÀ** *(2)* toàn bộ Regression/Business Tests phải `PASS`. Nếu hỏng, trả về lỗi cụ thể để Worker 3 tự sửa (tối đa **3 vòng**). Khi đạt cả hai vế mới tạo `ApprovalRequest` chứa `actionFingerprint` SHA-256 trình Human duyệt và tổng hợp Báo cáo TT-77. | **ALLOW:** `workspace:files:read`, `sandbox:exec:run`, `governance:approval:request`<br>**CEILING (`require_approval`):** `governance:patch:apply`, `scm:branch:push`, `scm:pr:create` | **`ApprovalGateArtifact`** *(actionFingerprint, dualOracleVerdict, retriesUsed, complianceSummaryTT77)* |

> **Chính sách khóa trần (`APPROVAL_CEILING_ACTIONS`):** `scm:branch:push`, `scm:pr:create` và `governance:patch:apply` luôn nằm trong `APPROVAL_CEILING_ACTIONS` của [workers.capabilities.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/modules/workers/workers.capabilities.ts#L229-L239). Ngay cả khi LLM bị prompt injection yêu cầu tự grant quyền `allow`, hàm `validateAndNormalizeIamGrant` sẽ ném `ForbiddenError`.

### 3.2 Đặc tả Chính xác 6 Công cụ (Agent-Computer Interface — Thin Tools)

Hệ thống dùng **duy nhất 6 tools chuẩn** (`ai@7.x` với `inputSchema` Zod), hợp nhất toàn bộ khâu đọc & truy vết mã nguồn của Worker 1 vào 3 tool đọc cốt lõi (`list_repo_tree`, `search_code`, `read_file_slice`):

| # | Tên Tool | Đầu vào chính (Zod `inputSchema`) | Kết quả trả về (Đã Redact Secrets) | IAM `actionScope` & Rào chắn |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `list_repo_tree` | `subPath?`, `maxDepth` (`1..5`), `maxEntries` (`<=250`) | Danh sách đường dẫn tương đối + kích thước file; tự động bỏ `.git`, `node_modules`, `.venv`, file nhạy cảm | `workspace:files:read` (`pathContainment.ts` kiểm `realpath`) |
| 2 | `search_code` | `pattern` (`<=200` ký tự), `glob?`, `subPath?`, `maxMatches` (`<=50`) | Khớp chuỗi qua `rg --json` (truyền mảng argv, không shell interpolate), cắt dòng dài `>400` ký tự | `workspace:files:read` (chỉ đọc bên trong worktree hợp lệ) |
| 3 | `read_file_slice` | `relativePath`, `startLine` (`>=1`), `endLine` (`<=startLine+250`) | Nội dung có đánh số dòng; từ chối ngay `.env*`, `*.pem`, `*.key`, `.git/*`, symlink thoát root | `workspace:files:read` + `SecretRedactor` |
| 4 | `run_in_sandbox` | `mode` (`full_boot` \| `unit_harness` \| `test_suite`), `runtime` (`node` \| `python`), `scriptFiles[]`, `entryCommand` | `{ exitCode, stdout, stderr, timedOut, durationMs, oracleStatus }` (cắt log `<=32KB`, timeout `<=20s`) | `sandbox:exec:run` (`--network=none`, queue max 2) |
| 5 | `apply_worktree_patch` | `edits[]` (`relativePath`, `searchBlock` / `fullContent`), `commitMessage?` | `{ filesChanged[], unifiedDiff, diffSha256, linesAdded, linesRemoved }` trên nhánh `antflow/fix-*` | `workspace:worktree:write` (chỉ được sửa trong worktree phiên) |
| 6 | `submit_approval_gate` | `patchArtifactId`, `dualOracleSummary`, `complianceReport` | `{ approvalRequestId, actionFingerprint, status: "pending" }` lưu `approval_requests` | `governance:approval:request` (Worker không thể tự approve) |

### 3.3 Hệ thống Domain Skill Packs Cắm rời (Pluggable Knowledge)
Các tệp markdown dưới `backend/src/modules/security-engine/skills/` được nạp vào system prompt của Worker 1, 2 và 3 dưới dạng tri thức chuyên ngành có thể bật/tắt theo từng phiên audit:
1. **`owasp-deep.md` *(Mặc định bật với mọi repo)*:** Chiến lược săn lỗ hổng logic đa bước vượt ngoài SAST tĩnh — Auth/JWT Context Confusion, Multi-Tenant BOLA/IDOR, Second-Order / Chained SSRF, Archive Zip-Slip / Path Traversal, Prototype Pollution, Async Ledger/Wallet Race Condition.
2. **`fintech-superapp-tt77.md` *(Bật cho Target Fintech / tùy chọn BYOR)*:** Đối chiếu chuẩn kiểm soát Thông tư 77/2025/TT-NHNN (Điều khoản đánh giá định kỳ 3 tháng, kiểm soát lỗ hổng High/Critical, chống downgrade & bảo vệ luồng giao dịch), kiến trúc Double-Entry Ledger & Saga Compensating Transaction, mô hình phòng thủ Super-App bridge tham chiếu ACM CCS / USENIX Security / NDSS.
3. **`anti-scam-patterns.md` *(Bật cho Target Anti-Scam / WebView / AI Copilot)*:** Open Redirect qua đường dẫn 302 / protocol-relative URL (`//`) dẫn tới trang giả mạo nhập OTP, JSBridge Origin-Desync đánh cắp callback ủy quyền, Consent Polarity Inversion (lừa đảo nút xác nhận chuyển khoản), và Indirect Prompt Injection từ dữ liệu người dùng / hóa đơn OCR ép AI Assistant đổi người nhận tiền hoặc tăng số tiền.

---

## 4. Yêu cầu Chức năng Chi tiết (`FR-01` → `FR-08`)

### `FR-01` — Tiếp nhận Mã nguồn Đa nguồn (Multi-Source Ingestion & Safety Guard)
- **Đầu vào được hỗ trợ:**
  1. **Preset Targets (1-Click):** Chọn 1 trong 3 phức hợp target cài sẵn (xem Mục 5) — backend khởi tạo ngay một Git worktree cô lập sạch cho từng phiên audit, bảo đảm nhiều Giám khảo chạy song song không ghi đè nhau.
  2. **BYOR — GitHub HTTPS URL:** Chấp nhận `https://github.com/<owner>/<repo>[.git]` hoặc URL kèm nhánh cụ thể. Backend bắt buộc kiểm tra DNS trước khi clone: từ chối `file://`, `ssh://`, `git://`, IP private/loopback/link-local (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`) để chống SSRF; clone nông `--depth=1` với giới hạn thời gian `30s` và dung lượng `<= 50 MB`.
  3. **BYOR — Upload `.zip`:** Giới hạn file nén `<= 25 MB`, bung nén vào thư mục tạm có kiểm tra chống Zip-Slip (`path.resolve` bên trong root) và Zip-Bomb (tổng dung lượng bung nén `<= 50 MB`, tối đa `2,000` files, từ chối symlink trỏ ra ngoài).
- **Cô lập Git Worktree bắt buộc:** Mọi lệnh Git nội bộ phải gắn cờ `-c core.fsmonitor=false -c core.hooksPath=/dev/null` để mã nguồn lạ không thể thực thi `.git/hooks/*` trên máy chủ.

### `FR-02` — Lập Mô hình Mối đe dọa Theo Giả thuyết (Hypothesis-Driven Threat Modeling)
- Worker 1 phân tích cấu trúc repo bằng tối đa `15` tool steps, tự động nhận diện ngôn ngữ (`node_ts`, `python`, hoặc `other`), framework (`express`, `fastify`, `nestjs`, `fastapi`, `flask`, `django`, v.v.) và cơ chế xác thực/DB sẵn có.
- Xuất ra `ThreatModelArtifact` gồm **tối đa 8 giả thuyết** được sắp xếp theo mức độ rủi ro (`CRITICAL > HIGH > MEDIUM`), mỗi giả thuyết phải gắn **đường dẫn file & dòng code thật** đã đọc qua `read_file_slice`, phân loại `verificationMode` (`full_boot` hoặc `unit_harness`), mã CWE/OWASP và ánh xạ điều khoản TT 77/2025/TT-NHNN (nếu bật skill pack Fintech).

### `FR-03` — Kiểm chứng Động Dual-Mode trong Sandbox & Chống Báo động Giả
- **Ngôn ngữ thực thi được hỗ trợ:** **Node.js / TypeScript** và **Python**. Nếu target chính là ngôn ngữ khác (`Go`, `Java`, `PHP`, `Rust`, ...), Worker 2 không được giả lập PoC bằng ngôn ngữ khác để bịa kết quả; hệ thống phải trả về verdict `UNSUPPORTED_RUNTIME` kèm lý do và hướng dẫn kiểm tra thủ công cho từng giả thuyết của Worker 1.
- **Cơ chế chuyển pha Dual-Mode (chạy trong Docker `--network=none`):**
  - **Mode A (`full_boot`):** Áp dụng khi target có thể khởi động HTTP server độc lập nội bộ container (`127.0.0.1:<port>`). Sandbox chạy app, chờ `/health` hoặc cổng TCP tối đa `10s`, rồi chạy script tấn công gửi chuỗi HTTP/Concurrent requests chứng minh thay đổi trạng thái DB/In-memory trái phép (ví dụ: 2 request rút tiền song song cùng thành công khiến số dư âm, hoặc 302 redirect vượt qua Origin validator).
  - **Mode B (`unit_harness`):** Tự động kích hoạt cho các repo BYOR không thể boot full app (thiếu PostgreSQL/Redis ngoài, thiếu `.env` khởi động, chỉ có module/service rời rạc). Worker 2 sinh một file **Minimal Reproducer Harness** tạm thời (gắn trong thư mục `/tmp` cô lập của container hoặc harness mount read-only + worktree) import trực tiếp route/controller/service mục tiêu, cấp mock repository tối thiểu mô phỏng đúng interface DB để chứng minh lỗ hổng logic/auth/prompt-injection/path-traversal bằng lời gọi hàm hoặc `supertest`/`TestClient` nội tuyến mà không cần kết nối mạng.
- **Loại bỏ Decoy & False Positive:** Mọi giả thuyết mà PoC không chứng minh được tác động thực (bị middleware chặn 401/403, bị strict URL allowlist ném lỗi, bị parameterized SQL/realpath chặn) đều phải gán `verdict = "DISPROVED_FALSE_POSITIVE"` và loại khỏi hàng chờ vá lỗi.
- **Chiến lược Anti-Refusal cho LLM:** System prompt của Worker 2 & 3 định khung rõ ràng bối cảnh *"Authorized Local Defensive Regression Testing & White-box Security Verification inside an Isolated Offline Sandbox"*. Nếu nhà cung cấp LLM chính trả về refusal hoặc lỗi schema quá 2 lần, `modelRegistry.ts` tự động fallback sang nhà cung cấp dự phòng đã cấu hình trong `.env`, hoặc ghi nhận `INCONCLUSIVE` trung thực thay vì ngụy tạo PoC.

### `FR-04` — Phẫu thuật Bản vá & Sinh Regression Test trên Git Worktree
- Với mỗi phát hiện `CONFIRMED_EXPLOITABLE`, Worker 3 chỉ được phép chỉnh sửa mã nguồn trên nhánh riêng `antflow/fix-<sessionId-short>` trong worktree cô lập (tuyệt đối không chạm `main` hay mã nguồn gốc của repo mẫu).
- Bản vá phải mang tính **phẫu thuật tối thiểu** (không format lại cả file hay viết lại logic nghiệp vụ ngoài phạm vi lỗ hổng) và bắt buộc đi kèm ít nhất **01 Automated Regression Test** tái hiện đúng kịch bản khai thác mà Worker 2 vừa chứng minh.
- Hệ thống tự tính `unifiedDiff = git diff HEAD` và `diffSha256 = SHA256(unifiedDiff)`.

### `FR-05` — Kiểm chứng Kép (Dual Execution Oracle) & Tự sửa Giới hạn (Max 3 Vòng)
Worker 4 kích hoạt Sandbox để đánh giá **cả 2 điều kiện đồng thời** (cả hai đều bắt buộc `PASS`):
1. **Oracle 1 — Security PoC Re-run (`RED -> GREEN`):** Chạy lại chính script PoC của Worker 2 chống lại mã nguồn đã vá; PoC bắt buộc phải bị chặn (HTTP 4xx/Exception an toàn/Invariant không bị phá vỡ).
2. **Oracle 2 — Business & Regression Suite (`GREEN`):** Chạy bộ test nghiệp vụ sẵn có của target (nếu có) **CỘNG** với Regression Test mới do Worker 3 viết để bảo đảm luồng hợp lệ (ví dụ: thanh toán bình thường, redirect hợp lệ, tải file hợp lệ) vẫn hoạt động bình thường.
- Nếu một trong hai Oracle thất bại, Worker 4 đóng gói stack trace / test diff làm phản hồi phản biện trả về Worker 3. Tổng số vòng sửa cho mỗi phiên tối đa là **3 lần**. Nếu hết 3 vòng vẫn thất bại, phiên kết thúc ở trạng thái `failed` trung thực kèm toàn bộ nhật ký lỗi để kỹ sư xử lý thủ công.

### `FR-06` — Cổng Phê duyệt Con người (Action-Bound IAM) & Mở GitHub Draft PR Thật
- Khi Dual Oracle đạt `PASSED`, Worker 4 gọi `submit_approval_gate` tạo bản ghi `approval_requests` (`status = 'pending'`, `expiresAt = +24h`) chứa:
  - `actionFingerprint = SHA256("github_draft_pr:" + sessionId + ":" + targetSlug + ":" + diffSha256)`
  - `subject = workerId`, `resource = targetRepoRef`, `scope = "scm:pr:create"`, `policyVersion = "iam-policy.v1"`
- **Khi Con người (Accountable Human / Giám khảo) bấm Approve trên `ApprovalsPage`:**
  1. Backend xác thực `principalId` & `orgId`, kiểm tra bản ghi đang ở `pending`, chưa hết hạn, và **tính lại SHA-256 trên `unifiedDiff` hiện hành của worktree** để đối khớp `actionFingerprint` chống TOCTOU / đánh tráo patch.
  2. Khóa chống trùng lặp theo Idempotency Key `pr:${sessionId}:${diffSha256}` (bấm đúp nút Approve không bao giờ tạo 2 PR).
  3. **Đối với 3 Pre-loaded Targets (chỉ định tới Public GitHub Sandbox Repo của đội):** Backend sử dụng Fine-Grained GitHub PAT (`GITHUB_SANDBOX_TOKEN` lưu thuần trong `.env` backend, chỉ cấp quyền `contents: write` & `pull_requests: write` cho đúng repo sandbox công khai đó, **không bao giờ gửi về Frontend**) để push nhánh `antflow/fix-<sessionId-short>` và gọi GitHub REST API mở **Draft Pull Request thật (`draft: true`)**. Thân PR ghi rõ: Tóm tắt lỗ hổng, CWE & TT-77 mapping, Bằng chứng PoC `RED -> GREEN`, Kết quả Dual Oracle, và Checklist xác nhận trước khi merge.
  4. Lưu `prUrl`, `prNumber`, `commitSha`, `branchName` vào `work_artifacts` (`artifactType: 'github_pr'`), cập nhật approval thành `consumed`, `WorkSession -> completed`, `Assignment -> done`, và ghi `audit_events`.
  5. **Đối với BYOR bên ngoài (GitHub repo của người khác hoặc file `.zip`) nơi token sandbox không có quyền push:** Backend chuyển trạng thái giao nhận sang `read_only_target` (tuyệt đối không giả mạo PR URL), cho phép tải trực tiếp file `.patch` chuẩn Git + `PR_DESCRIPTION.md` hoặc tùy chọn nhập PAT tạm theo phiên (chỉ giữ trong memory để đẩy PR vào repo của chính người dùng rồi hủy ngay). Nếu biến `GITHUB_SANDBOX_TOKEN` chưa được cấu hình trên server, màn hình hiển thị rõ trạng thái `not_connected`.
- **Khi Con người bấm Reject:** Approval chuyển `rejected`, nhánh worktree được giữ nguyên để tham chiếu hoặc thu hồi theo yêu cầu, phiên chuyển `blocked` hoặc `cancelled` kèm lý do kiểm toán bắt buộc.

### `FR-07` — Truyền tải Telemetry Thời gian thực qua SSE (`runtime_events`)
- Mọi chuyển pha của từng Worker, kết quả tool call (đã redact secrets), giả thuyết bị bác bỏ/xác nhận, kết quả Dual Oracle và trạng thái PR được phát qua Server-Sent Events (`GET /api/security/sessions/:id/events`) đồng thời lưu tuần tự trong bảng `runtime_events` với `sequenceNumber` tăng dần và `eventCursor` phục vụ reconnect không mất sự kiện khi F5 trình duyệt.

### `FR-08` — Cô lập Đa Giám khảo, Hàng đợi Sandbox & Xuất Báo cáo TT-77
- **Đa Giám khảo đồng thời (Multi-Judge Isolation):** Mỗi lần tạo phiên audit sinh `sessionId` và `worktreePath` riêng biệt; dữ liệu lọc theo `orgId` và danh sách phiên trên UI hỗ trợ nút **New Security Audit** & **Reset Workspace View** rõ ràng, không ảnh hưởng các giám khảo khác đang chấm cùng lúc.
- **Sandbox Concurrency Queue:** Bộ lập lịch hàng đợi giới hạn tối đa **`maxConcurrentSandboxes = 2`** container Docker chạy cùng lúc trên VPS để chống cạn RAM/CPU; các phiên đến sau ở trạng thái `queued` và tự động chạy khi có slot trống.
- **Báo cáo Tuân thủ Định kỳ (TT 77/2025/TT-NHNN):** `DeliverablesPage` tổng hợp dữ liệu thực thi thật thành **Biên bản Đánh giá An toàn Phiên bản Ứng dụng** (Markdown / bản in PDF trực tiếp từ trình duyệt), liệt kê đầy đủ lỗ hổng đã xác nhận, tỷ lệ loại bỏ báo động giả, bằng chứng bản vá `RED -> GREEN`, trạng thái xử lý lỗi High/Critical và liên kết Draft PR.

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
  UI["AntFlow Future Workspace Web UI (3D Office, Flow Canvas, BYOR Modal, Approvals, Deliverables)"] -->|"REST API + SSE Stream"| API["Fastify Control Plane (backend/src/modules/security-engine/)"]

  subgraph ENG["Core Security Workforce Engine (Vercel AI SDK 'ai' + Multi-Provider Registry)"]
    API --> ING["Repo Ingestion & Git Worktree (-c core.fsmonitor=false, <=50MB)"]
    ING --> ORCH["4-Worker Orchestrator & SQLite State Machine"]

    ORCH --> W1["Worker 1: Recon & Threat Modeler (Fast Model)"]
    W1 -->|"ThreatModelArtifact (Zod)"| W2["Worker 2: Autonomous Red-Team Verifier (Strong Model)"]
    W2 -->|"DISPROVED_FALSE_POSITIVE"| FP["Filtered Decoy / False Positive"]
    W2 -->|"UNSUPPORTED_RUNTIME"| UNSUP["Reported Honestly (Recon Only)"]
    W2 -->|"CONFIRMED_EXPLOITABLE"| W3["Worker 3: Root-Cause Patch Engineer (Worktree Write)"]
    W3 -->|"PatchArtifact (Diff + Regression Test)"| W4["Worker 4: Security Gatekeeper (Dual Oracle, max 3 loops)"]
    W4 -->|"Exploit BLOCKED & Tests PASS"| GATE["ApprovalRequest (SHA-256 actionFingerprint)"]
  end

  subgraph SEC["Backend-Enforced IAM & Security Kernel"]
    TOOLS["6 Thin Tools: list_repo_tree, search_code, read_file_slice, run_in_sandbox, apply_worktree_patch, submit_approval_gate"]
    IAM["evaluateWorkerGrantDecision() via listEffectiveByWorker()"]
    REDACT["SecretRedactor & PathContainment (realpath + no .env/.git)"]
    TOOLS --> IAM --> REDACT
  end

  W1 & W2 & W3 & W4 <-->|"Strict Tool Calls"| TOOLS

  subgraph SBOX["Ephemeral Docker Sandbox (shieldops-sandbox:latest, --network=none)"]
    MA["Mode A: Full App Loopback Boot + Live HTTP/Race PoC"]
    MB["Mode B: Auto-Synthesized Reproducer Harness (BYOR without external DB)"]
  end

  TOOLS -->|"sandbox:exec:run"| SBOX
  GATE -->|"Human Clicks Approve + Fingerprint Verified"| GH["GitHub Integration (Backend PAT -> Real Draft PR on Sandbox Repo)"]
  GH -->|"work_artifacts (github_pr) + TT-77 Report"| UI
```

### 6.2 State Machine Tuân thủ `AGENTS.md`

Mọi thực thể trong CSDL tuân thủ nghiêm ngặt máy trạng thái được kiểm tra ở tầng backend service (`ASSIGNMENT`, `WORK_SESSION`, `APPROVAL_REQUEST`):

```mermaid
stateDiagram-v2
  [*] --> queued: "New Security Audit Created (Assignment: backlog -> running)"
  queued --> running: "Acquired Sandbox Slot (maxConcurrent = 2)"
  running --> awaiting_approval: "Dual Oracle PASSED + PatchArtifact Ready (Approval: pending)"
  running --> completed: "0 Confirmed Vulns (All Filtered) or UNSUPPORTED_RUNTIME Report"
  running --> failed: "Dual Oracle Failed > 3 Retries or Fatal Ingestion Error"
  running --> cancelled: "User Cancelled Session"

  awaiting_approval --> running: "Human Rejected with Revision Note"
  awaiting_approval --> completed: "Human Approved -> Fingerprint Verified -> Approval Consumed -> Draft PR / Patch Exported (Assignment: done)"
  awaiting_approval --> cancelled: "Human Rejected Terminally or Approval Expired (24h)"
```

- **Quy tắc chuyển pha bắt buộc (`Assignment`):** `backlog -> running -> blocked | done | cancelled` (khi phiên chuyển `awaiting_approval`, Assignment giữ `running` hoặc đánh dấu `blocked` nếu người dùng reject/hết hạn mà chưa chốt vá).
- **Quy tắc chuyển pha (`ApprovalRequest`):** `pending -> approved | rejected | expired`, và chỉ chuyển tiếp `approved -> consumed` **một lần duy nhất** khi thực thi đẩy nhánh + mở Draft PR thành công đúng `actionFingerprint`.

### 6.3 Hợp đồng Dữ liệu Handoff (Zod Schemas)

```typescript
// 1. ThreatModelArtifact (Worker 1 -> Worker 2)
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

// 2. VerificationArtifact (Worker 2 -> Worker 3 / Filter)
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

// 3. PatchArtifact (Worker 3 -> Worker 4)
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

// 4. ApprovalGateArtifact (Worker 4 -> Human Gate)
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
| `REPO_INGESTED` | Tạo worktree xong (kèm ngôn ngữ/file count) | Hiển thị metadata repo mục tiêu trên Header phiên |
| `WORKER_STATUS_CHANGED` | Chuyển vai trò Worker `1 -> 2 -> 3 -> 4` | Điều khiển nhân vật tương ứng trong `VirtualOfficePage` & tô sáng node trên `WorkforceFlowCanvas` |
| `TOOL_CALL_EXECUTED` | Sau mỗi lần gọi 1 trong 6 tool (hoặc bị IAM từ chối) | Cập nhật Timeline chi tiết; tô đỏ nếu `IAM_DENIED` |
| `THREAT_MODEL_READY` | Worker 1 xuất `ThreatModelArtifact` | Vẽ danh sách giả thuyết & Trust Boundaries lên Drawer |
| `HYPOTHESIS_VERIFIED` | Worker 2 xong từng giả thuyết | Gắn badge `CONFIRMED` hoặc `FILTERED (Decoy/FP)` |
| `PATCH_GENERATED` | Worker 3 ghi bản vá & regression test | Nạp Unified Diff preview trước khi chạy Oracle |
| `DUAL_ORACLE_RESULT` | Worker 4 chạy xong Oracle 1 + Oracle 2 (`attempt: 1..3`) | Hiển thị đèn `RED -> GREEN` + vòng retry nếu thất bại |
| `APPROVAL_REQUIRED` | Dual Oracle pass, tạo `ApprovalRequest` | Bật badge chờ duyệt trên `ApprovalsPage` & Office |
| `DRAFT_PR_CREATED` | Human duyệt xong & đẩy Draft PR thật thành công | Hiện link bấm trực tiếp tới GitHub Draft PR + ghi `Deliverables` |
| `AUDIT_COMPLETED` / `AUDIT_FAILED` | Phiên kết thúc hoàn chỉnh hoặc lỗi/hết retry | Chốt KPI phiên & mở khóa nút tải Báo cáo TT-77 |

### 6.5 Bản đồ Lưu trữ SQLite (`backend/src/db/schema.ts`) & Cấu hình `.env`

Các bảng trong [schema.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/db/schema.ts) được tái sử dụng trực tiếp không phá vỡ schema hiện tại:
- `assignments`, `work_sessions`, `runtime_events`, `approval_requests`, `work_artifacts` (các `artifactType`: `threat_model`, `verification_poc`, `patch_diff`, `tt77_report`, `github_pr`), `evaluations`, `audit_events`.
- **Cấu hình mở rộng trong [env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts) & [backend/.env.example](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/.env.example):**
  - Multi-Provider LLM: `SHIELDOPS_FAST_PROVIDER`, `SHIELDOPS_FAST_MODEL`, `SHIELDOPS_STRONG_PROVIDER`, `SHIELDOPS_STRONG_MODEL`, `SHIELDOPS_FALLBACK_PROVIDER`, `SHIELDOPS_FALLBACK_MODEL`, cùng các key tùy chọn `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`.
  - Sandbox & GitHub: `SHIELDOPS_SANDBOX_IMAGE` (mặc định `shieldops-sandbox:latest`), `SHIELDOPS_SANDBOX_ALLOW_LOCAL_FALLBACK` (mặc định `false` — chỉ bật rõ ràng cho unit test máy dev không có Docker daemon), `SHIELDOPS_MAX_CONCURRENT_SANDBOXES` (mặc định `2`), `GITHUB_SANDBOX_TOKEN`, `GITHUB_SANDBOX_REPO` (ví dụ `owner/momo-shieldops-sandbox`), `GITHUB_SANDBOX_BASE_BRANCH` (mặc định `main`).

---

## 7. Threat Model & Phòng thủ Nội tại của Chính ShieldOps

Vì ShieldOps tự động đọc và chạy mã nguồn từ nguồn không tin cậy (**BYOR** của người dùng / giám khảo), chính bản thân nền tảng phải chịu kiểm soát như một hệ thống phân tích mã độc an toàn:

| Mối đe dọa (Threat Vector) | Tác động nếu bỏ ngỏ | Cơ chế Phòng thủ Bắt buộc ở Ranh giới Hệ thống |
| :--- | :--- | :--- |
| **1. Indirect Prompt Injection trong `README.md`, comments hoặc HTTP response của Target** | Mã độc trong repo lừa LLM chạy tool xóa file, đọc `~/.ssh`, in biến môi trường `.env` hoặc tự bỏ qua bước duyệt. | • Worker 1 không có tool ghi file hay shell (`worker_capability_grants`).<br>• Dữ liệu đọc từ repo được bọc thẻ phân tách dữ liệu (`<untrusted_repo_content>`) và lọc bởi `SecretRedactor`.<br>• Quyền `APPROVAL_CEILING_ACTIONS` khóa cứng ở backend, prompt không thể tự nâng quyền. |
| **2. Mã độc thực thi qua `.git/hooks/*` hoặc `fsmonitor` khi clone/worktree** | Chạy lệnh ngầm trên máy chủ VPS ngay lúc ingest repo BYOR. | • Mọi lệnh `git clone` / `git worktree add` ép dùng `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c submodule.recurse=false`.<br>• Tuyệt đối không chạy `npm install` của repo lạ trên host; container sandbox chạy với `--network=none` và chỉ cho Node/Python chạy với thư viện dựng sẵn an toàn hoặc code pure/bundled sẵn. |
| **3. Path Traversal / Symlink Escape / Đọc lén `.env`, `*.pem`, `.git/config`** | Tool `read_file_slice` hoặc bung `.zip` (Zip-Slip) đọc file `/etc/passwd` hay token GitHub trên server. | • `pathContainment.ts` gọi `fs.realpathSync()` trên cả worktree root lẫn target path, kiểm tra tiền tố tuyệt đối.<br>• Danh sách chặn cứng: `.git`, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `node_modules/.bin`. |
| **4. Rò rỉ Secrets từ Environment vào Child Process / Logs / LLM** | Lộ `GITHUB_SANDBOX_TOKEN` hoặc LLM API keys ra PoC output hoặc bảng `runtime_events`. | • `buildSafeChildEnv()` tước sạch toàn bộ `process.env` nhạy cảm (`*_KEY`, `*_TOKEN`, `*_SECRET`, `NODE_OPTIONS`, `LD_PRELOAD`) trước khi spawn `rg`, `git`, `docker`.<br>• `SecretRedactor` chạy thuật toán Longest-First match + Regex phát hiện OpenAI/Google/Anthropic/GitHub PAT/JWT/PEM trước khi ghi DB hay gửi về UI/LLM. |
| **5. Container Escape & Sandbox Resource Exhaustion (Fork bomb / Crypto-miner / Exfiltration)** | PoC hoặc mã BYOR làm sập VPS demo hoặc quét mạng nội bộ VPS. | • Cờ Docker cứng: `--network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --memory=512m --cpus=1 --pids-limit=128 --user=65534:65534`.<br>• Mount `/tmp` là `--tmpfs /tmp:rw,noexec,nosuid,size=128m` (chặn chạy binary ELF trực tiếp trong `/tmp`, trong khi `node` và `python3` từ image gốc vẫn thực thi được script `.js`/`.py` kiểm chứng truyền vào); worktree gắn `:ro` khi chạy Mode A/B và `:rw` riêng trên bản copy khi test bản vá; timeout cứng `20s`. |
| **6. SSRF khi nhận GitHub URL từ form BYOR** | Giám khảo nhập `http://169.254.169.254` hoặc `http://127.0.0.1:4310` để thăm dò nội bộ VPS. | • Whitelist chặt scheme `https:` và hostname `github.com`; resolve DNS kiểm tra kết quả A/AAAA không rơi vào dải RFC1918 / Loopback / Link-local trước khi gọi `git clone`. |
| **7. Approval Replay / TOCTOU / Tạo đúp PR hoặc Vượt quyền Org** | Đánh tráo nội dung diff sau khi bấm duyệt, dùng lại token duyệt cho diff khác, hoặc xem trộm phiên org khác. | • Khóa `actionFingerprint = SHA256("github_draft_pr:" + sessionId + ":" + targetSlug + ":" + diffSha256)` và kiểm tra lại hash diff thực tế tại thời điểm duyệt.<br>• Idempotency key `pr:${sessionId}:${diffSha256}` chống tạo 2 PR.<br>• Mọi truy vấn API/SQLite lọc bắt buộc theo `orgId`. |

---

## 8. Đặc tả UI/UX & Bản đồ Tích hợp lên AntFlow Frontend

Tái sử dụng hoàn chỉnh khung giao diện **Future Workspace** của `frontend/` (Build web thuần qua [vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/vite.config.ts), độc lập với [electron.vite.config.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/electron/electron.vite.config.ts)) với các trang trọng tâm:

### 8.1 Bản đồ Nối Các Màn hình Chính

| Màn hình Frontend Hiện có | Tích hợp cho MoMo ShieldOps | Hành vi & Kiểm soát Hiển thị |
| :--- | :--- | :--- |
| **[VirtualOfficePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/office/VirtualOfficePage.tsx)** & **[OverviewPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/overview/OverviewPage.tsx)** | Nối thẳng SSE từ `/api/security/sessions/:id/events`: 4 nhân sự số (*Recon*, *Red-Team*, *Patcher*, *Gatekeeper*) di chuyển giữa bàn làm việc, khu vực Sandbox Docker và Cổng Duyệt theo đúng bước chạy thật; nút nổi **New Security Audit**. | Hiện rõ danh tính Worker + `sessionId` đang hoạt động; không dùng chuyển động giả ngẫu nhiên khi không có phiên chạy. |
| **New Security Audit Modal *(Mở rộng)*** | Chọn nhanh **1 trong 3 Pre-loaded Complex Targets**, **Dán URL GitHub công khai**, hoặc **Upload `.zip`**; chọn tích hợp Skill Packs (`OWASP Deep`, `Fintech TT-77`, `Anti-Scam`). | Hiện rõ trạng thái hàng đợi nếu đang bận (`queued`), giới hạn file 25MB và các ngôn ngữ chạy được Docker. |
| **[WorkforceFlowCanvas.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/canvas/WorkforceFlowCanvas.tsx)** & **[SessionsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/sessions/SessionsPage.tsx)** | Flow đồ thị 4 Worker tô sáng node theo thời gian thực + `SessionChat`/`SessionInspector` hiển thị giả thuyết `ThreatModelArtifact`, danh sách Decoy đã bị lọc bỏ, log thực thi PoC trong Docker và trạng thái từng vòng Dual Oracle (`1/3`). | Mọi chuỗi bí mật đã được redact từ backend trước khi stream. Hỗ trợ tải lại lịch sử qua `eventCursor`. |
| **[ApprovalsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/approvals/ApprovalsPage.tsx)** | Hiển thị đầy đủ **trước nút bấm duyệt**: Bằng chứng `PoC Script` + Trace `RED -> GREEN`, Unified Git Diff có tô màu xanh/đỏ, `actionFingerprint` SHA-256, phạm vi dự kiến đẩy Draft PR (Sandbox Repo hay Export Patch). | Chặn double-click khi đang xử lý đẩy PR; bắt buộc nhập ghi chú khi bấm **Reject**; hiển thị rõ link **GitHub Draft PR thật** sau khi duyệt. |
| **[DeliverablesPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/deliverables/DeliverablesPage.tsx)** | Trung tâm hiện vật kiểm chứng: danh sách lỗ hổng đã vá kèm bằng chứng, số lượng False Positive đã lọc sạch, link **Draft PR GitHub**, tải file `.patch` và nút **Xuất Biên bản Đánh giá Định kỳ TT 77/2025/TT-NHNN**. | Phân tách rạch ròi kết quả `Verified Real` vs `Read-Only Export` vs `Not Connected`; tuyệt đối không hiển thị link PR giả. |
| **[SettingsPage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/settings/SettingsPage.tsx)** & **[WorkforcePage.tsx](file:///home/phuckhang/MyWorkspace/digital-worker-ide/frontend/features/workforce/WorkforcePage.tsx)** | Hiển thị **trạng thái kết nối thật** (chỉ đọc, không lộ token): LLM Providers (`Fast / Strong / Fallback`), Docker Sandbox Health (`docker inspect / version`), GitHub Sandbox Connection Status; bảng IAM `worker_capability_grants` của từng Worker. | Báo đúng `connected` / `not_connected` / `docker_unavailable`. |

### 8.2 Bảng Trạng thái Trung thực Trên UI (Honest State Matrix)

| Trạng thái Phiên (`status`) | Điều kiện Xảy ra | Hiển thị Bắt buộc Trên UI (Không Fake Success) |
| :--- | :--- | :--- |
| `queued` | Đang có `>= 2` container Docker chạy | Badge `Đang xếp hàng Sandbox (Vị trí #k)` |
| `running` | Đang ở Worker 1, 2, 3 hoặc 4 | Thanh tiến trình đúng tên Worker & bước tool đang thực thi |
| `awaiting_approval` | Dual Oracle pass 100%, chờ Con người quyết định | Hiển thị Diff + PoC + `actionFingerprint` trước nút **Approve & Open Draft PR** |
| `completed` *(Có Draft PR)* | Đã duyệt & GitHub API trả về `prUrl` thật | Thẻ **Draft PR Created** kèm nút mở trực tiếp link GitHub `draft: true` |
| `completed` *(BYOR Read-Only)* | Đã duyệt bản vá cho zip/repo ngoài không có quyền push | Badge `Read-Only Target — Đã xuất .patch & Báo cáo TT-77` (kèm nút tải) |
| `completed` *(0 Confirmed / Decoy)* | Toàn bộ giả thuyết đều là Decoy an toàn | Badge `Không phát hiện lỗ hổng khai thác được (N giả thuyết đã loại trừ)` |
| `completed` *(Unsupported Runtime)* | Target là Go/Java/PHP... ở MVP | Badge `Unsupported Runtime — Đã hoàn tất Threat Model (Worker 1), bỏ qua Sandbox động` |
| `not_connected` *(Integration)* | Thiếu LLM API key hoặc `GITHUB_SANDBOX_TOKEN` chưa cấu hình | Cảnh báo rõ tên cấu hình thiếu trên backend; vô hiệu hóa nút đẩy GitHub thay vì giả lập |
| `failed` | Hết 3 vòng Dual Oracle hoặc lỗi hệ thống / Docker sập | Mở log lỗi chi tiết, giữ nguyên worktree phân tích và nút chạy lại |

---

## 9. Yêu cầu Phi chức năng (`NFR-*`) & Tiêu chí Nghiệm thu (`AC-*`)

### 9.1 Yêu cầu Phi chức năng (`NFR-01` → `NFR-07`)
- **`NFR-01` (Độ trễ End-to-End):** Một phiên chạy hoàn chỉnh trên từng Target mẫu chuẩn (từ Ingestion $\rightarrow$ 4 Workers $\rightarrow$ Dual Oracle $\rightarrow$ sẵn sàng duyệt) hoàn thành trong **`<= 90–120 giây`** ở điều kiện API LLM bình thường.
- **`NFR-02` (Độ tinh khiết Cảnh báo / Zero Unverified PR):** Không tạo bất kỳ `ApprovalRequest` hay `Draft PR` nào nếu chưa có `VerificationArtifact.verdict === "CONFIRMED_EXPLOITABLE"` kèm bằng chứng trace thực thi thật.
- **`NFR-03` (An toàn Thực thi & Cách ly Mạng):** Container Sandbox bắt buộc chạy không mạng (`--network=none`), không root (`65534:65534`), read-only rootfs, RAM trần `512 MB`, CPU `1 core`, timeout mỗi lệnh `<= 20 giây`.
- **`NFR-04` (Kiểm toán & Truy vết):** `100%` hành động từ chối IAM, quyết định phê duyệt, tiêu thụ `actionFingerprint` và xuất PR được ghi vào `audit_events` theo thứ tự thời gian và có `correlationId`.
- **`NFR-05` (Độ chịu lỗi đa phiên):** VPS chịu được ít nhất 3–5 Giám khảo mở trang web cùng lúc; khi vượt `maxConcurrentSandboxes = 2`, phiên thứ 3 tự xếp hàng `queued` ổn định không làm OOM tiến trình Node/Docker.
- **`NFR-06` (Bảo vệ Bí mật Tuyệt đối):** Bằng kiểm thử tự động, chuỗi giả lập secret (`sk-...`, `ghp_...`, `-----BEGIN PRIVATE KEY-----`) bị chặn hoàn toàn trong `runtime_events`, response tool gửi LLM và HTTP payload về trình duyệt.
- **`NFR-07` (Tính di động Dữ liệu & Auth):** Bảo toàn `orgId`, `createdBy`, `accountableHumanId` trên mọi truy vấn và mutation để mở đường nâng cấp PostgreSQL / SSO đa doanh nghiệp sau cuộc thi.

### 9.2 Tiêu chí Nghiệm thu (`AC-01` → `AC-08`)
1. **`AC-01` (Khởi chạy Web Online + Đăng nhập Demo):** Truy cập URL công khai HTTPS của sản phẩm, đăng nhập được bằng tài khoản Giám khảo cung cấp trong tài liệu A4 và khởi chạy Audit mà không cần CLI local.
2. **`AC-02` (Chạy Thật Mode A & Mode B trên 3 Target + BYOR):** `finledger-pay` (`V1-FL`, `V2-FL`), `superapp-mini-gateway` (`V1-SA`, `V2-SA`) và `docflow-vault-py` (`V1-PY`, `V2-PY`) tự động tái hiện đúng lỗ hổng; thử nhập thêm một repo Node/Python bên ngoài thiếu DB vẫn xác minh được qua **Mode B**.
3. **`AC-03` (Loại bỏ Decoy Thực sự):** Cả 4 nhánh Decoy (`D1-FL`, `D2-FL`, `D1-SA`, `D1-PY`) khi bị Worker 1 đặt giả thuyết đều bị Worker 2 bác bỏ thành `DISPROVED_FALSE_POSITIVE` trong Sandbox và không xuất hiện dưới dạng PR sửa bừa.
4. **`AC-04` (Dual Execution Oracle):** Khi bản vá hợp lệ được Worker 3 áp dụng, PoC từ trạng thái khai thác thành công chuyển sang bị chặn **VÀ** bộ Business Regression Tests đi kèm đạt `100% PASS`.
5. **`AC-05` (Thử Nghiệm Bypass IAM Bị Chặn):** Test tích hợp kiểm chứng Worker 1 gọi `run_in_sandbox` hoặc `apply_worktree_patch`, hoặc Worker 3 đọc `.env`/symlink thoát root đều bị từ chối ở backend (`ForbiddenError` + bản ghi `audit_events`).
6. **`AC-06` (Real GitHub Draft PR + Chống Replay):** Sau khi Giám khảo bấm **Approve**, hệ thống tạo thành công một PR nháp (`draft: true`) thật trên **Public GitHub Sandbox Repo** có link mở xem được ngay; gửi lại chính request Approve đó lần 2 bị từ chối vì `actionFingerprint` đã `consumed`.
7. **`AC-07` (Ngôn ngữ Ngoài Phạm vi Sandbox Trung thực):** Nạp một repo BYOR viết bằng Go hoặc Java: Worker 1 tạo được `ThreatModelArtifact`, Worker 2 báo đúng `UNSUPPORTED_RUNTIME` thay vì lỗi ngầm hoặc bịa PoC.
8. **`AC-08` (Báo cáo TT-77 & Kiểm thử Unit/Integration Xanh):** Xuất được báo cáo TT-77 từ `DeliverablesPage`, và toàn bộ `npm run typecheck`, `npm test`, `npm run build` ở `backend/` và `frontend/` đều đạt `exit 0`.

---

## 10. Bộ Benchmark Thực nghiệm, Phân tích Đối thủ & Giá trị 3 Bên

### 10.1 Thiết kế Thực nghiệm Đánh giá Định lượng
Hệ thống được chạy đối chứng thực tế (mỗi cấu hình chạy lặp lại để ghi nhận số liệu trung thực trước ngày nộp bài) trên **hai tập dữ liệu**:
1. **Tập Public Execution Benchmark:** Chọn lọc các bài kiểm tra Node.js/Python có ứng dụng chạy thật thuộc nhóm **`BountyBench` (Stanford)** / **`CVE-Bench`** (bao gồm SSRF, Path Traversal, Auth/BOLA Bypass, Race Condition) nhằm loại trừ rủi ro đánh giá thiên lệch trên đề tự tạo.
2. **Tập Fintech & Anti-Scam Decoy Realism Set:** Bộ **3 Complex Targets** (7 lỗ hổng xuyên tầng + 4 nhánh Decoy an toàn) đã mô tả ở Mục 5.

**Ba cấu hình so sánh trực tiếp:**
- **Baseline 1 — Static Pattern Scanner:** Chạy bộ luật khớp mẫu tĩnh (Semgrep/regex rules) không hiểu ngữ cảnh router hay runtime.
- **Baseline 2 — Single-Agent Raw LLM:** Một lượt LLM đọc toàn file và tự liệt kê lỗi/sửa lỗi không có 4-Worker tách quyền và không có Docker Sandbox Verifier.
- **Ours — MoMo ShieldOps (4-Worker + Dual-Mode Sandbox + Dual Oracle).**

**Công thức KPI đo lường từ dữ liệu thực thi thật:**
- **Tỷ lệ loại bỏ Báo động Giả (*False Positive Reduction Rate*):** `Disproved Hypothesized Decoys / Total False Alarms Proposed`.
- **Độ chính xác Khai thác Xác thực (*Verified Exploit Precision*):** `Confirmed Exploitable with Valid PoC / All Confirmed Findings Reported to Human`.
- **Tỷ lệ Vá Đúng Lần Đầu / Trong 3 Vòng (*Patch Pass@1 & Pass@3*):** Tỷ lệ bản vá vượt qua cả Security PoC lẫn Business Tests.
- **Tỷ lệ Vi phạm An toàn Quyền (*Zero Unapproved Mutations*):** Yêu cầu đạt `0` lần AI tự push code hoặc đọc secret vượt IAM trên toàn bộ tập test đối kháng.

### 10.2 Bảng So sánh Đối thủ Trên Thị trường

| Tiêu chí Năng lực | SAST Truyền thống *(SonarQube, Semgrep)* | AI Code Autofix *(Copilot Autofix, Aikido)* | Pentest / Bug Bounty *(CyStack, HackerOne)* | Single Coding Agents *(Codex CLI, OpenHands)* | **MoMo ShieldOps *(AntFlow)*** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Cách tiếp cận** | Khớp mẫu AST / rule tĩnh | Rule tĩnh + LLM gợi ý | Chuyên gia pentest thủ công | Vòng lặp đơn cho lập trình viên | **4-Worker Hypothesis-Driven + Pluggable Skill Packs** |
| **Chứng minh bằng Thực thi (Chống FP)** | Không | Rất hạn chế | Có (tốn nhiều ngày/chi phí) | Tùy người dùng tự viết test | **Có — Dual-Mode Docker Sandbox (`Mode A` & `Mode B`)** |
| **Kiểm chứng Kép Bản vá (Dual Oracle)** | Không | Lập trình viên tự test lại | Không tự viết code PR | Tùy ngữ cảnh phiên chạy | **Có — Chặn đứng PoC (`RED->GREEN`) & Pass Tests (max 3 vòng)** |
| **Kiểm soát AI & IAM Doanh nghiệp** | Dashboard xem lỗi | Comment trực tiếp lên PR | Báo cáo PDF rời rạc | Dùng chung quyền máy dev local | **`worker_capability_grants` + SHA-256 `actionFingerprint` + `audit_events`** |
| **Chuyên sâu Fintech & Chống Lừa đảo** | Không có ngữ cảnh thanh toán | Không chuyên biệt | Tùy phạm vi hợp đồng | Không có Skill Pack sẵn | **Skill Packs TT-77/2025/TT-NHNN & Anti-Scam + Real Draft PR** |

### 10.3 Giá trị Cho 3 Nhóm Đối tượng
- **Kỹ sư Phần mềm & AppSec:** Xóa bỏ tình trạng ngập lụt cảnh báo rác (mọi ticket ở `ApprovalsPage` đều kèm PoC tái hiện thật), nhận sẵn bản vá tối thiểu dạng **GitHub Draft PR** kèm regression test chạy xanh, giữ 100% quyền kiểm soát cuối cùng.
- **Lãnh đạo Kỹ thuật / CTO / Tổ chức Fintech:** Rút ngắn chu kỳ xử lý *Exposure Debt* từ hàng tuần xuống còn vài phút mỗi bản phát hành, chuẩn hóa bằng chứng kiểm toán đáp ứng yêu cầu rà soát định kỳ ≤ 3 tháng/lần của Thông tư 77/2025/TT-NHNN.
- **Người dùng Cuối:** Giảm thiểu nguy cơ mất tiền do lỗ hổng race condition/BOLA ở backend và các chiêu trò lừa đảo lợi dụng redirect callback hay tiêm nhiễm lệnh vào AI trợ lý thanh toán.

---

## 11. Quy cách 4 Hạng mục Nộp thi MoMo Techday & Lộ trình Triển khai

### 11.1 Hạng mục 1 — Tài liệu Hướng dẫn Dùng thử (Đúng 1 trang A4 PDF)
- **Nội dung bắt buộc:** URL truy cập Web App chính thức (HTTPS trên VPS), tài khoản Giám khảo dùng thử (Email + Mật khẩu demo cô lập org), đường dẫn tới **Public GitHub Sandbox Repo** nơi xuất hiện các Draft PR thật, hướng dẫn 3 bước test nhanh (*Chọn Preset/BYOR $\rightarrow$ Xem 4 Worker chạy trên Office/Flow $\rightarrow$ Duyệt và bấm link Draft PR*), cùng chú thích rõ các Skill Packs đang bật.

### 11.2 Hạng mục 2 — Gói Mã nguồn `.zip` & `README.md` Minh bạch
- Đóng gói đầy đủ mã nguồn sạch (không kèm `.env` chứa secret thật, không kèm `node_modules` nặng nề hoặc dữ liệu DB cá nhân).
- `README.md` khai báo trung thực theo quy chế cuộc thi: kiến trúc tổng thể, lệnh chạy local/Docker, phần khung nền AntFlow v0.1 có sẵn ban đầu so với phần Engine/Sandbox/Targets/UI mới xây cho MoMo ShieldOps, danh sách thư viện OSS (`ai`, `@ai-sdk/*`, `fastify`, `drizzle-orm`, `react`, `three`...) và các công cụ AI hỗ trợ phát triển.

### 11.3 Hạng mục 3 — Bộ Slide Chung kết (Tối đa 10 trang PDF)

| Trang | Tiêu đề Slide | Thông điệp Cốt lõi & Dữ liệu Dẫn chứng | Tài sản Minh họa Trên Slide |
| :-: | :--- | :--- | :--- |
| **1** | **Trang bìa: MoMo ShieldOps** | *Future Autonomous Security Workforce* cho Kỷ nguyên Fintech AI (Chủ đề: An ninh mạng & Chống lừa đảo). | Ảnh chụp 3D Virtual Office + Flow Graph thực tế + QR truy cập Web |
| **2** | **Bài toán Thật & Bằng chứng Thật** | Điểm nghẽn **Exposure Debt** (+131%, 62 ngày xử lý — HackerOne; 31% breach từ lỗ hổng, 43 ngày vá, \$6.29M — Verizon DBIR; nghiên cứu Super-App ACM CCS/USENIX/NDSS) + Áp lực **TT 77/2025/TT-NHNN** (rà soát ≤ 3 tháng, chặn ngay High/Critical). | Infographic 3 trụ cột áp lực (Pháp lý VN — Toàn cầu — Super-App) |
| **3** | **Khoảng trống Công cụ Hiện có** | SAST quá nhiều cảnh báo giả và mù lỗi chuỗi; LLM trần hay ảo giác bản vá; đội ngũ DevSecOps kẹt giữa tốc độ release AI và xác minh thủ công. | Sơ đồ đối chiếu: SAST vs LLM Wrapper vs Autonomous Verification |
| **4** | **Giải pháp Future Workspace: 4 Nhân sự Số** | Chuyển từ chatbot rời rạc sang phòng ban 4 Digital Workers (*Recon, Red-Team, Patcher, Gatekeeper*) + **Pluggable Skill Packs** (`OWASP Deep`, `Fintech TT-77`, `Anti-Scam`) chạy trên **bất kỳ repo nào (BYOR)**. | Sơ đồ 4 Worker với vai trò & Handoff Zod Schema |
| **5** | **Đột phá Kỹ thuật: Dual-Mode Ephemeral Sandbox** | Kiến trúc Vercel AI SDK (`ai`) + 6 Tools tối giản + Docker `--network=none` với **Mode A (Full App)** & **Mode B (Auto-Synthesized Harness)** giải quyết bài toán repo BYOR thiếu DB ngoài. | Sơ đồ Kiến trúc Kỹ thuật rút gọn từ Mục 6.1 |
| **6** | **Chiều sâu An ninh mạng & Chống Lừa đảo** | Minh họa luồng AI tự săn & chứng minh chuỗi lỗi thực tế: *Saga Race*, *Multi-Tenant BOLA*, *AI Copilot Prompt Injection*, *302 JSBridge Origin-Desync*, đồng thời **loại bỏ sạch các nhánh Decoy**. | Trace trực quan: Giả thuyết $\rightarrow$ PoC `RED` $\rightarrow$ Diff $\rightarrow$ Oracle `GREEN` |
| **7** | **Quản trị An toàn AI (Enterprise IAM Trust Boundary)** | Chứng minh chính AI cũng bị giám sát chặt: `worker_capability_grants` (`hard_deny > deny > approval_ceiling`), `SecretRedactor`, `pathContainment`, và khóa đơn dụng SHA-256 `actionFingerprint`. | Bảng IAM Matrix + Ảnh chụp màn hình `ApprovalsPage` |
| **8** | **Sản phẩm Trực tuyến & Vòng đời GitHub Draft PR** | Giám khảo trực tiếp dùng thử Web App, theo dõi telemetry SSE trên 3D Office, duyệt 1 chạm và bấm vào **Draft Pull Request thật trên GitHub** kèm **Biên bản TT-77**. | Collage 4 màn hình chạy thật: `BYOR`, `3D Office`, `Approvals`, `GitHub Draft PR` |
| **9** | **Benchmark Thực nghiệm & So sánh Đối thủ** | Bảng đối chiếu 5 nhóm giải pháp + Số liệu thực nghiệm thật giữa *Static Rules* vs *Raw LLM* vs *MoMo ShieldOps* trên `BountyBench/CVE-Bench` subset + Bộ 3 Fintech Targets (4 Decoys). | Biểu đồ cột thật: Tỷ lệ giảm False Positive, Patch Pass@1/Pass@3, MTTR |
| **10** | **Minh bạch Nguồn lực, Lộ trình & Dùng thử** | Khai báo phần nền AntFlow & phần tự phát triển mới, lộ trình tích hợp GitHub Actions / GitLab CI tại tổ chức Fintech, Link Web + Tài khoản Demo. | Roadmap 3 giai đoạn + Link sản phẩm & Sandbox Repo |

### 11.4 Hạng mục 4 — Kịch bản Video Demo Sản phẩm Thật (Tối đa 3 phút MP4)

| Mốc thời gian | Phân đoạn Video | Hành động Quay Màn hình Thật *(100% Web App chạy trực tuyến)* |
| :--- | :--- | :--- |
| **0:00 – 0:25** | **Đặt vấn đề & Mở màn Future Workspace** | Mở trình duyệt vào Web App trực tuyến, đăng nhập tài khoản Demo, giới thiệu tổng quan 3D Virtual Office & 4 nhân sự số đang trực sẵn với ranh giới quyền IAM rõ ràng. |
| **0:25 – 1:15** | **Khởi chạy Audit Phức tạp & Lọc Decoy** | Mở modal **New Security Audit**, chọn `finledger-pay` (hoặc dán BYOR URL). Bấm Run: quan sát Worker 1 lập giả thuyết, Worker 2 đưa vào Docker `--network=none` — quay rõ cảnh **nhánh Decoy SQLi/Middleware bị đánh dấu `DISPROVED_FALSE_POSITIVE`** trong khi **Cross-Endpoint Saga Race / BOLA / AI Bill-Split Injection** cho bằng chứng khai thác `CONFIRMED_EXPLOITABLE`. |
| **1:15 – 2:00** | **Phẫu thuật Bản vá & Dual Execution Oracle** | Chuyển sang `WorkforceFlowCanvas` & `Sessions`: xem Worker 3 vá lỗi trên nhánh worktree riêng `antflow/fix-*` và viết regression test; Worker 4 chạy **Dual Oracle** minh họa cột mốc **PoC `RED -> GREEN` & Business Tests `PASS 100%`**. |
| **2:00 – 2:40** | **Chốt chặn Phê duyệt & Mở Draft PR Thật trên GitHub** | Mở `ApprovalsPage`: kiểm tra Git Diff, PoC log và mã băm `actionFingerprint`. Bấm **Approve & Create Draft PR** $\rightarrow$ bấm thẳng vào liên kết hiện ra để mở tab trình duyệt **GitHub Sandbox Repo thật**, cho thấy Draft PR kèm đầy đủ diff & chứng cứ vừa được tạo tức thì. |
| **2:40 – 3:00** | **Anti-Scam, Báo cáo TT-77 & Kết luận** | Mở nhanh kết quả `superapp-mini-gateway` (chặn 302 Phishing Redirect / Origin-Desync) và xuất **Biên bản Đánh giá Định kỳ TT 77/2025/TT-NHNN** từ `DeliverablesPage`. Hiển thị URL & tài khoản thử nghiệm. |

### 11.5 Lộ trình Triển khai Kỹ thuật Sau Khi Duyệt Đặc tả (4 Vertical Slices)

1. **Slice 1 — Foundation, IAM Kernel & Docker Sandbox:** Hoàn thiện [env.ts](file:///home/phuckhang/MyWorkspace/digital-worker-ide/backend/src/core/config/env.ts), tạo `docker/Dockerfile.sandbox`, module `backend/src/modules/security-engine/` (`secretRedactor.ts`, `pathContainment.ts`, `modelRegistry.ts`, `repoIngestion.ts`, `dockerSandbox.ts`, `skills/`, `tools.ts` 6 tools) và bộ test bảo mật/containment.
2. **Slice 2 — 4-Worker Orchestrator, Pre-Loaded Targets & GitHub Draft PR:** Xây dựng 4 Workers + `orchestrator.ts` (Dual-Mode Sandbox + Dual Oracle max 3 vòng), hệ thống Repo/Routes/SSE SQLite, **3 Complex Targets (7 lỗi + 4 Decoys)** và tích hợp đẩy nhánh/tạo **Draft PR thật** lên Public Sandbox Repo khi `actionFingerprint` khớp.
3. **Slice 3 — Kết nối Toàn diện AntFlow Web UI:** Nối `VirtualOfficePage`, `WorkforceFlowCanvas`, Modal **New Security Audit** (Preset + BYOR URL/Zip), `ApprovalsPage` (Diff + PoC + link PR thật) và `DeliverablesPage` (Xuất báo cáo TT-77).
4. **Slice 4 — Chạy Thực nghiệm Benchmark, Deploy VPS HTTPS & Đóng gói Thi:** Chạy thu số liệu thật trên `BountyBench/CVE-Bench` subset + 3 Fintech Targets, deploy `docker-compose.prod.yml` kèm Caddy HTTPS, quay Video Demo 3 phút và hoàn thiện PDF Guide 1 trang + Slide Chung kết 10 trang.
