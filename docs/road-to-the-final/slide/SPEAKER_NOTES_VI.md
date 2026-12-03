# AntFlow `v8.0` — Kịch bản Thuyết trình Chung kết (10 Trang PDF · ~7 phút + Demo)
> **Định dạng nộp Chung kết:** 10 trang 16:9 (`AntFlow-v8.0-Pitch-Deck.pdf`), đồng bộ 1:1 với mã nguồn và bằng chứng E2E trên nhánh `develop`.  
> **Phím tắt Web Deck:** `←` / `→` chuyển slide · `N` bật/tắt kịch bản tiếng Việt · `G` lưới 10 trang · `F` toàn màn hình · `P` xuất PDF.

---

### Trang 01 — `ANTFLOW — THE 24/7 AI SECURITY WORKFORCE` (~20s)
- **Câu mở hook:** Khi một lỗ hổng nghiêm trọng xuất hiện trong hệ thống thanh toán, trung bình đội kỹ sư mất hơn **6 tuần** để vá xong — nhưng không một CISO nào dám để AI chưa kiểm chứng tự sửa Production.
- Đó là lý do nhóm em xây dựng **AntFlow (`v8.0`)** — **Đội ngũ Nhân viên An ninh Số trực 24/7**, đưa ca xử lý từ lúc tái hiện khai thác thật đến bản vá đã qua kiểm chứng trong vài phút thay vì hàng tuần — và **con người luôn là người phê duyệt cuối cùng**.

---

### Trang 02 — `VIETNAM'S FINTECH EXPOSURE GAP` (~45s)
- Bắt đầu từ bức tranh thực tế tại Việt Nam qua báo cáo chính thống trên **Tuổi Trẻ, VnExpress và Báo Điện tử Chính phủ**:
  - **Hiệp hội An ninh mạng Quốc gia (NCA — Tuổi Trẻ):** năm 2024 có hơn **659.000 vụ tấn công mạng** nhắm vào cơ quan, doanh nghiệp Việt Nam; **46,15%** tổ chức từng bị tấn công ít nhất 1 lần. Biểu đồ ô vuông bên trái nói đơn giản: **cứ 100 tổ chức thì 46 tổ chức bị tấn công** (APT **26,14%**, Ransomware **14,6%**).
  - **Viettel Cyber Security (VnExpress):** năm 2024, ngành **Tài chính – Ngân hàng** là mục tiêu số 1, đỉnh điểm chiếm tới **71%** tổng số vụ tấn công.
  - **NCA & Bộ Công an (VnExpress / Báo Chính phủ):** thiệt hại lừa đảo trực tuyến năm 2024 ước **18.900 tỷ VND** (cứ **220** người dùng smartphone có **1** nạn nhân), tổng thiệt hại 2020–2025 gần **40.000 tỷ VND**.
- **Áp lực pháp lý:** **Thông tư `77/2025/TT-NHNN`** (hiệu lực `01/03/2026`, sửa đổi `TT 50/2024`) bắt buộc đánh giá an toàn mỗi **3 tháng** và **kịp thời kiểm soát/chặn giao dịch** khi phát hiện lỗ hổng Cao/Nghiêm trọng, song hành **Nghị định `13/2023/NĐ-CP`**.
- **Bài toán thực tế:** xử lý thủ công dễ chậm nhịp trước tốc độ khai thác CVE, nhưng trao quyền sửa Production trực tiếp cho AI chưa kiểm chứng là điều không thể chấp nhận trong tài chính.

---

### Trang 03 — `HOW OUR AGENTS WORK` (~55s)
- Sơ đồ đọc từ trái sang phải theo **5 bước**:
  1. **Tín hiệu:** hệ thống bắt đầu khi có **CVE mới**, khi chạy **code audit** (thủ công hoặc hằng đêm), hoặc khi thấy **traffic bất thường**.
  2. **Red Team tấn công:** **Red Team lead** đọc hiểu ứng dụng, lên kế hoạch và chia việc; các **hunter agent** mỗi con thử một kiểu tấn công thật — tất cả trong **bản sao riêng của hệ thống, không có internet**, không đụng tới production.
  3. **Judge kiểm chứng:** **Judge agent** chạy lại từng cuộc tấn công trên một bản sao mới. Không tái hiện được thì loại — chỉ **lỗi thật** mới đi tiếp.
  4. **Blue Team sửa:** Blue Team tìm nguyên nhân và viết bản vá. Bản vá chỉ được chấp nhận khi **test vẫn chạy** và **chính cuộc tấn công cũ không còn hiệu quả**; nếu chưa đạt, Blue Team sửa lại.
  5. **Con người quyết định:** đầu ra là một **Draft PR trên GitHub**; kỹ sư review và merge. **AI không bao giờ tự merge.**
- Thanh dưới cùng là **luật an toàn cho mọi agent**: chỉ dùng tool được cho phép, sandbox không có internet, mọi bước đều được ghi lại.

---

### Trang 04 — `INSIDE THE AGENT HARNESS` (~50s)
- Slide trước giới thiệu 4 team. Slide này mở bên trong **Agent Harness** dùng chung cho cả **22 agent**: mỗi agent lặp lại 3 nhịp **Think → Act → Observe** cho tới khi nộp kết quả.
- Harness bọc vòng lặp bằng **5 cơ chế kỷ luật**:
  1. **Tools by phase:** mỗi pha chỉ mở đúng công cụ được phép.
  2. **Permission gate:** mọi lần gọi tool đều kiểm tra scope, mặc định cấm (`deny by default`) trong sandbox cắt mạng.
  3. **Short memory:** giữ **5** kết quả gần nhất; output lớn được cất riêng và làm sạch bí mật.
  4. **Stuck detector:** lặp cùng thao tác **2** lần thì nhắc hướng khác, **3** lần thì dừng.
  5. **Submit runway:** **2 bước cuối** chỉ mở tool nộp kết quả.
- Ví dụ thực tế trên **`Blue Team patch-author`**: pha `1 · LOCALIZE` chỉ được đọc code & graph; sang `2 · PATCH & VERIFY` mới được sửa trong worktree và chạy kiểm tra sandbox; **2 bước cuối** bắt buộc nộp kế hoạch vá.
- **Khác Claude Code / Codex CLI:** hai công cụ đó trao tự do cho *một* model dưới sự quan sát trực tiếp của lập trình viên. AntFlow điều phối **4 team (22 agent) chạy tự động không người trông**, nên mọi pha, quyền gọi tool và nhật ký audit đều bị siết chặt bằng code.

---

### Trang 05 — `FROM FLEET MAP TO EVERY ROUTE` (~40s)
- Đây là ảnh chụp thật từ màn hình **Fleet Knowledge Graph** trên hệ 3 service **PayMesh**, dựng hoàn toàn từ mã nguồn với **0 LLM token**:
  - **Tầng L1 (trên):** bản đồ **3 service** (`e2e-paymesh-edge`, `e2e-paymesh-hub`, `e2e-paymesh-ledger`), tự động nối **5 liên kết liên dịch vụ** qua `HTTP`, `Kafka` và `MQ`, phát hiện **25 đường tấn công xuyên service** — thậm chí gắn cờ sớm route `consumer unguarded` trước khi Red Team ra quân.
  - **Tầng L2 (dưới):** phóng vào `e2e-paymesh-edge`, thấy rõ `ENTRYPOINTS → AUTH GUARDS → SINKS & STORES → PEER CHANNELS` xuyên qua **35 file, 24 entrypoint và 65 điểm nhạy cảm** (`16 edge · 13 hub · 36 ledger`).
- Nhờ bản đồ này, agent không phải "đọc mò" cả kho mã nguồn mà đánh thẳng vào đúng đường dẫn đi qua lớp bảo vệ lỏng lẻo.

---

### Trang 06 — `LIVE E2E & VERIFICATION EVIDENCE` (~45s)
- Thay vì benchmark giả lập, nhóm trình bày **bằng chứng từ một lần chạy PayMesh E2E thật**:
  - **Chiến dịch PayMesh 3-Service thật (`camp_9b067e4f`):** trong 8 candidate Red Team gửi lên, **`arbiter-judge` xác nhận `5/8` ca `Confirmed (HIGH)`** (bao gồm chuỗi xuyên service `hub → edge` đầu độc AI copilot), **bác bỏ `2` ca** bằng request đối chứng thực nghiệm (`offlineMesh` giả lập và tổng tiền cân bằng), và giữ `1` ca race condition ở trạng thái `In review` vì chưa đủ bằng chứng.

---

### Trang 07 — `PROOF BEFORE APPROVAL` (~45s)
- Đi sâu vào màn hình **Verification** của một incident thật (`inc_d85fc4b4` — lỗi ghi đè MCP manifest không xác thực trên `e2e-paymesh-hub`):
  - **3 / 3 bước kiểm tra §9 PASS:** test suite của repo chạy đạt (`1/1`), `arbiter-judge` (`js_07f88d97`) xác nhận bản vá đã chặn được exploit (`fixed`), và toàn vẹn diff khớp mã băm `diffSha256 f641f4a70bd1`.
  - **`patch-breaker` & Security Gatekeeper:** `patch-breaker` thử **8 / 8 biến thể tấn công** đều không vượt qua được bản vá. Tuy vậy, lớp review **Security Gatekeeper** vẫn gắn cờ **`BLOCK_RECOMMENDED` (Autonomy Level 3)** vì phát hiện bản vá dùng chung một HMAC secret toàn service — partner A vẫn có thể giả danh partner B.
  - Mỗi lỗ hổng nằm trong **1 Git worktree độc lập (`antflow/fix-104f2c2b`)** tương ứng **1 Draft PR** gắn chữ ký `diffSha256` dùng 1 lần. Kỹ sư xem trọn bằng chứng và cảnh báo ngay tại đây trước khi bấm mở PR.

---

### Trang 08 — `NOT A PROMPT. A RUN YOU CAN AUDIT.` (~50s)
- Toàn bộ vòng đời thật của **`inc_d85fc4b4` (01/12/2026)** khép kín từ lúc mở sự cố tới khi có bản vá đạt Trust Gate chỉ trong **7 phút 24 giây** (so với trung vị **43 ngày** theo Verizon DBIR), với chi phí chạy bản vá **`$2.36`** qua 30 lượt sandbox trên cả **3 service** Docker `--internal`:
  - **01 · CODE:** dựng Fleet Graph (`3 service · 24 entrypoint · 65 sink · 25 attack path`, **0 LLM token**).
  - **02 · AI RED TEAM:** chạy audit `camp_9b067e4f` (`160/160` steps), phát hiện 8 candidate xuyên `edge`, `hub`, `ledger`.
  - **03 · ARBITER-JUDGE:** tái hiện PoC + request đối chứng trên Docker sạch → **5 Confirmed (HIGH)**, 2 Rejected, 1 In review.
  - **04 · AI BLUE TEAM:** đề xuất rule Shield Gateway và viết bản vá cho `paymesh-partner-hub` trên nhánh `antflow/fix-104f2c2b` kèm 2 regression test.
  - **05 · CODE + JUDGE:** `8/8` biến thể đứng vững, **3/3 bước §9 PASS**, Security Gatekeeper cảnh báo `BLOCK_RECOMMENDED` (Level 3).
  - **06 · HUMAN:** dừng tại hàng đợi phê duyệt Draft PR (`fp 2b4d9f4ef201`). **AI đề xuất, code và trọng tài kiểm chứng, con người quyết định.**

---

### Trang 09 — `HUMAN-CENTERED 3D SOC CAMPUS` (~40s)
- Đúng tinh thần **Imagine the Future Workspace (Human-Centered · AI-Powered)**:
  - **4 team AI (`Red`, `Arbiter`, `Blue`, `Threat Intel` — 22 agent)** chạy chung một harness chuẩn hóa, phân quyền tối thiểu theo từng team.
  - **Khuôn viên SOC 3D** và **SOC War Room 1 chiều** (SSE đã làm sạch bí mật) cho phép kỹ sư theo dõi trực quan hoạt động từng pod và từng sự cố, trong khi **Red và Blue bị cách ly ngữ cảnh với nhau**.
  - Con người giữ trọn vẹn **3 quyết định trên Production:** `1. Approve Shield` · `2. Merge PR` · `3. Attest Deploy`.

---

### Trang 10 — `WHERE ANTFLOW FITS` (~35s)
- **Đọc bảng 5 cột (`DETECT · PROVE · FIX · CONTAIN · GOVERN`):**
  - **SAST / SCA** (`Semgrep · Snyk · OSV`): quét nhanh ở quy mô lớn nhưng đổ về nhiều cảnh báo, không chứng minh exploit hay vá lỗi.
  - **AI Autofix** (`Copilot Autofix · SWE-agent`): sinh patch nhanh nhưng một model tự chấm bài mình, thiếu kiểm chứng khai thác và lá chắn runtime.
  - **Cyber CRS / Pentest** (`Buttercup · PentestGPT`): tìm lỗi sâu nhưng dừng ở finding/patch thô, không bảo vệ production trong lúc chờ sửa.
- **AntFlow nối trọn chuỗi bàn giao:** `Tín hiệu → Exploit chứng minh trong sandbox → Khiên tạm thời → Bản vá qua kiểm chứng → PR chờ người duyệt`.
- **Giới hạn trung thực:** AntFlow **bổ trợ** chứ không thay thế scanner sẵn có; luôn dừng ở cổng duyệt của con người (không bao giờ tự merge hay deploy), và sandbox hiện hỗ trợ **Node.js/TS & Python**.
- Câu chuyển: *"Sau đây nhóm em xin chuyển sang phần demo trực tiếp trên hệ thống."*
