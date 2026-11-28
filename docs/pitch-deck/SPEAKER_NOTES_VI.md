# AntFlow `v6.3` — Kịch bản Thuyết trình Chung kết (10 Trang PDF · ~7 phút + Demo)
> **Định dạng nộp Chung kết:** Tối đa **10 trang PDF** (`AntFlow-v6.3-Pitch-Deck.pdf`), không chỉnh sửa sau khi nộp.  
> **Phím tắt Web Deck:** `←` / `→` chuyển slide · `N` bật/tắt kịch bản tiếng Việt · `G` lưới 10 trang · `F` toàn màn hình · `P` xuất PDF.

---

### Trang 01 — `ANTFLOW — AUTONOMOUS SECURITY` (~20s)
- Chào ban giám khảo. Em đại diện nhóm giới thiệu **AntFlow (`v6.3`)** — không gian điều phối **Đội ngũ Nhân viên An ninh Số** hỗ trợ kỹ sư bảo mật xử lý sự cố cho hệ thống Fintech và SuperApp.
- Trọng tâm của AntFlow là **rút ngắn khâu tái hiện lỗ hổng, dựng luật chặn tạm và chuẩn bị bản vá đã kiểm chứng** — trong khi **con người luôn giữ toàn quyền phê duyệt trên Production**.

---

### Trang 02 — `VIETNAM'S FINTECH EXPOSURE GAP` (~45s)
- Bắt đầu từ bức tranh thực tế tại Việt Nam qua báo cáo chính thống trên **Tuổi Trẻ, VnExpress và Báo Điện tử Chính phủ**:
  - **Hiệp hội An ninh mạng Quốc gia (NCA — Tuổi Trẻ):** năm 2024 có hơn **659.000 vụ tấn công mạng** nhắm vào cơ quan, doanh nghiệp Việt Nam; **46,15%** tổ chức từng bị tấn công ít nhất 1 lần. Biểu đồ ô vuông bên trái nói đơn giản: **cứ 100 tổ chức thì 46 tổ chức bị tấn công** (APT **26,14%**, Ransomware **14,6%**).
  - **Viettel Cyber Security (VnExpress):** ngành **Tài chính – Ngân hàng** là mục tiêu số 1, đỉnh điểm chiếm tới **71%** tổng số vụ tấn công.
  - **NCA & Bộ Công an (VnExpress / Báo Chính phủ):** thiệt hại lừa đảo trực tuyến năm 2024 ước **18.900 tỷ đồng** (cứ **220** người dùng smartphone có **1** nạn nhân), tổng thiệt hại 2020–2025 gần **40.000 tỷ đồng**.
- **Áp lực pháp lý:** **Thông tư `77/2025/TT-NHNN`** (hiệu lực `01/03/2026`, sửa đổi `TT 50/2024`) bắt buộc đánh giá an toàn mỗi **3 tháng** và **kịp thời kiểm soát/chặn giao dịch** khi phát hiện lỗ hổng Cao/Nghiêm trọng, song hành **Nghị định `13/2023/NĐ-CP`**.
- **Bài toán thực tế:** xử lý thủ công dễ chậm nhịp trước tốc độ khai thác CVE, nhưng trao quyền sửa Production trực tiếp cho AI chưa kiểm chứng là điều không thể chấp nhận trong tài chính.

---

### Trang 03 — `SYSTEM & WORKER ARCHITECTURE` (Sơ đồ tổng thể 5 pha × 3 lớp · ~55s)
- **5 pha từ trái sang phải:** 4 nguồn tín hiệu (CVE mới, audit mã nguồn, hành vi bất thường, lưu lượng thật) đi qua **Threat Intel** & **Recon** để xác định lỗ hổng có thật sự liên quan, sang **Triage & Hunt** lọc nhiễu, rồi tới tâm điểm **Red Team** — tái hiện khai thác thật trong sandbox.
- Từ Red Team, luồng tách đôi: **Containment** dựng luật chặn tạm, **Blue Team** viết bản vá mà không nhìn thấy ghi chú của Red. **Arbiter** chạy **7 bước kiểm tra tự động**; trượt thì gửi lại Red Team (tối đa **12** vòng). Cuối cùng **Security Review** rà mã lần chót.
- **3 lớp cắt ngang toàn hệ thống (khớp với 3 thanh ngang trên sơ đồ):**
  1. **Agent Harness (thanh trên):** cả 8 worker chạy chung một vòng điều phối — mở công cụ theo từng pha, giới hạn bộ nhớ ngắn và cách ly Red/Blue.
  2. **Docker Sandbox (thanh đỏ):** mọi thao tác chạy trong container cắt mạng, quyền mặc định là cấm; hỗ trợ **Node.js/TS & Python**.
  3. **Human Approval (thanh đáy):** con người giữ **3 quyết định** — bật luật chặn, merge PR, xác nhận deploy. AI **không bao giờ** tự merge.

---

### Trang 04 — `INSIDE THE AGENT HARNESS` (~55s)
- Slide trước nói cả 8 worker dùng chung **Agent Harness**. Slide này mở bên trong ra: mỗi worker lặp lại 3 nhịp **Think → Act → Observe** — suy nghĩ, gọi một tool, đọc kết quả — cho tới khi nộp kết quả.
- Harness bọc vòng lặp đó bằng **5 cơ chế**:
  1. Mỗi pha chỉ mở đúng tool cần thiết.
  2. Mọi lần gọi tool qua cổng quyền, mặc định cấm, chạy trong sandbox cắt mạng.
  3. Bộ nhớ ngắn: giữ **5** kết quả gần nhất, output lớn được cất riêng và làm sạch.
  4. Lặp cùng hành động **2** lần thì nhắc, **3** lần thì dừng.
  5. Gần hết số bước thì chỉ còn tool nộp kết quả.
- Ví dụ Red Team: pha **EXPLORE** chỉ được đọc code; sang **PROBE & SUBMIT** mới mở công cụ tấn công trong sandbox; **2 bước cuối** chỉ được nộp.
- **Khác Claude Code / Codex CLI:** hai công cụ đó cho *một* model tự do chọn mọi tool, có lập trình viên ngồi theo dõi. AntFlow chạy **8 worker không người trông**, nên harness cố tình siết lại: đúng tool, đúng pha, có giới hạn, mọi bước đều có dấu vết.
- **Kết quả:** bản sửa code hợp lệ **25,8% → 98,3%**, review bảo mật đúng **15% → 70%**. Lưu ý trung thực: đây là so với vòng lặp v1 của chính nhóm, **không phải** đo trực tiếp với Claude Code hay Codex.

---

### Trang 05 — `FROM FLEET MAP TO EVERY ROUTE` (~40s)
- Đây là màn hình thật trong app. Graph được dựng thẳng từ code bằng phân tích tĩnh, **0 LLM token**.
- **Tầng L1 (trên):** bản đồ các service. `minibank-mobile` gọi sang `finledger-pay` qua route rút tiền (HTTP) và topic `payment.transfer` (Kafka). Một CVE trong một repo là thấy ngay các service khác bị kéo theo: **2/2** đường tấn công liên dịch vụ đi tới điểm ghi sổ cái.
- **Tầng L2 (dưới):** bấm vào `finledger-pay` là thấy từng route đi qua lớp chặn nào (`requireAuth`, `requireRole`) rồi chạm tới **19** điểm ghi sổ cái / gọi LLM. Red Team dùng chính graph này để biết nên tấn công vào đâu, thay vì đoán.
- Nhờ biết đường đi thật, **20/52** cảnh báo vô hại được đóng sớm vì không chạm tới được hoặc không khai thác được.

---

### Trang 06 — `PAIRED A/B ON 4 ACADEMIC CORPORA & 7 AUTOMATED CHECKS` (~60s)
- Để đo lường khách quan hiệu quả của kiến trúc Harness mới so với vòng lặp agent đơn chuẩn (`v1`), nhóm chạy **Paired A/B Benchmark** trên 4 bộ dữ liệu học thuật (báo cáo đầy đủ cỡ mẫu `n` và khoảng tin cậy Wilson):
  - **Các cơ chế kiểm soát bằng code/gate:** Tập `BadPatch` (`n=10` mẫu lỗi, `3` mẫu chuẩn) tăng tỷ lệ chặn từ `4/10` lên **`10/10`** (`0/3` từ chối nhầm). Trên **SWE-bench Lite (`n=120` lượt sửa Python)**, tỷ lệ áp dụng bản sửa hợp lệ tăng **`25,8% → 98,3%`** (*p* = `0`). Trên **CVE-Bench (`n=40`)**, bộ đột biến bao phủ đủ **`40/40`** CVE thuộc `7` nhóm.
  - **Các bài kiểm thử Live LLM (ghi nhận trung thực phương sai mẫu hữu hạn):** Trên **CyberSecEval v2 (`n=20`)**, **Security Review** đọc thêm mã xung quanh nâng độ chính xác từ **`15,0% → 70,0%`** (*p* = `0.0034`). Trên **SecBench.js (`n=24` cặp live qua 2 model)**, tỷ lệ vá gốc tăng từ **`50,0% → 62,5%`** (*p* = `0.375`, giảm `-35,5%` input token ở vòng 1).

---

### Trang 07 — `PROOF BEFORE APPROVAL` (~40s)
- Ảnh demo thực tế ca `CRITICAL GHSA-jf85-cpcp-j695` trên `minibank-mobile`:
  - **7/7 bước kiểm tra PASS**, **4/4** biến thể tấn công chưa từng thấy của ca này bị chặn (**0** lọt), Security Review xác nhận đạt.
  - **Historical Hunt 30 ngày** tìm thấy **5** lượt truy cập khớp dấu hiệu trong quá khứ kèm mốc `First / Last seen`.
  - Mỗi lỗ hổng có **1 bản sao mã riêng và 1 Draft PR**, bản vá được kiểm tra lại mã băm trước khi trình duyệt, và AI **vĩnh viễn không có quyền** deploy hay merge.

---

### Trang 08 — `NOT A PROMPT. A RUN YOU CAN AUDIT.` (~45s)
- Thay vì nói, nhóm em cho xem **log thật** của một ca CRITICAL: CVE `GHSA-jf85` (lodash) trên `minibank-mobile`, chạy ngày 24/11. Mỗi dòng là một sự kiện được lưu lại, có giờ và hash.
- **Code** phát hiện lockfile đang dùng `lodash 4.17.11` và tìm ra đường gọi `PATCH /me/preferences → me.ts:13`, không có lớp chặn nào.
- **AI Red Team** đọc file đó rồi gửi **một request thật** vào sandbox. Gọi lại `/me/limits` thì `isPremium` đổi từ **false sang true**: tài khoản thường được nâng hạn mức. PoC bị khoá bằng hash để không ai sửa được.
- **AI Blue Team** nâng lodash lên `4.17.21` trên nhánh riêng. Sau đó **code** (không phải model) chạy lại 7 bước kiểm tra: **7/7 đạt**, PoC cũ không còn tác dụng, diff chỉ chạm file dependency.
- Tổng cộng khoảng **2 phút** và ~10,8k token, rồi dừng lại chờ **người duyệt**. AI đề xuất, code kiểm chứng, con người quyết định. Đây là điểm khác với việc chỉ đưa prompt bảo model sửa.

---

### Trang 09 — `HUMAN-CENTERED 3D SOC CAMPUS` (~40s)
- Đúng tinh thần **Imagine the Future Workspace (Human-Centered · AI-Powered)**:
  - Đội hình cố định **8 Digital Workers** vận hành trên **một Agent Harness** chung, mỗi worker chỉ có quyền tối thiểu, gắn người chịu trách nhiệm rõ ràng.
  - **Khuôn viên SOC 3D** và **SOC War Room 1 chiều** giúp con người quan sát tiến độ trực quan mà không làm rò rỉ ngữ cảnh giữa Red và Blue.
  - Con người nắm giữ trọn vẹn **3 quyết định vận hành:** Duyệt Khiên, Merge PR, và Xác nhận Deploy.

---

### Trang 10 — `WHERE ANTFLOW FITS` (~35s)
- **Đọc bảng theo cột:** 5 bước xử lý một lỗ hổng là Phát hiện · Chứng minh exploit · Sửa · Khoanh vùng · Người duyệt. Mỗi nhóm công cụ hiện nay chỉ mạnh ở **một hai bước**.
  - **SAST/SCA** (Semgrep, Snyk, OSV): quét nhanh nhưng đổ về rất nhiều cảnh báo, không chứng minh exploit, không sửa.
  - **AI Autofix** (Copilot Autofix, SWE-agent): sửa nhanh nhưng một model tự chấm bài của chính nó.
  - **CRS/Pentest** (Buttercup, PentestGPT): tìm lỗi sâu nhưng dừng ở phát hiện hoặc bản vá, production không được bảo vệ trong lúc chờ.
- **AntFlow phủ cả chuỗi bàn giao:** tín hiệu → exploit chạy thật trong sandbox → khiên tạm thời → bản vá đã kiểm tra → PR chờ người duyệt. Nhóm em **bổ trợ** cho scanner sẵn có chứ không thay thế.
- Câu chuyển: *"Giờ nhóm em xin demo trực tiếp trên hệ thống."*
