# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v6.0 — MOMO TECHDAY)

**Tên sản phẩm:** AntFlow — *Trustworthy Autonomous Security Response*
**Định vị cốt lõi:** Một đội phản ứng an ninh AI **trực 24/7**, thu hẹp **cửa sổ phơi nhiễm**, tức khoảng thời gian từ lúc lỗ hổng được biết tới lúc hệ thống thật sự an toàn, từ hàng tuần xuống vài phút. Đội này làm ba việc:

1. **Chặn tạm** ngay khi lỗ hổng được chứng minh khai thác được.
2. **Tự vá**: Red Team AI và Blue Team AI đấu với nhau, một oracle tất định làm trọng tài, cho tới khi bản vá chịu được tấn công.
3. **Tự đưa bản vá lên theo kiểu canary**, luôn theo dõi traffic và sức khỏe app, **tự rollback ngay** khi có dấu hiệu xấu.

**Con người đặt luật, AI hành động trong luật, mọi hành động của AI đều đảo ngược được và đi kèm bằng chứng.**

**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)*. Chủ đề chính là **An ninh mạng**; chủ đề phụ là **Chống lừa đảo** (lỗi logic tiền tệ, redirect/callback, prompt injection trên AI copilot).

**Đối tượng người dùng:**

- **Trực tiếp:** Kỹ sư AppSec / DevSecOps / SRE trực ca, Tech Lead / Release Manager, CTO / CISO của tổ chức Fintech.
- **Gián tiếp:** Người dùng cuối ví điện tử và ngân hàng số, những người được bảo vệ khi cửa sổ phơi nhiễm co lại.

**Phiên bản:** `v6.0` *(Định vị lại: bỏ câu chuyện "nền tảng nhân viên số", tập trung vào 3 trụ cột Đáng tin · Năng lực vá · Rollback)*
**Ngày cập nhật:** 2026-11-22
**Bản trước:** `v5.0.1` (cùng ngày) có trong lịch sử git. Mọi phần đã build của v5.0 P1 (Incident, intel, reachability, exploit + Frozen Impact Oracle, RemediationPolicy, GitHub Publisher, thông báo in-app, Incident Command) **được giữ lại**.

> **Ký hiệu trong tài liệu:**
>
> - **[Đã chốt]**: người dùng đã quyết định trực tiếp.
> - **[Đề xuất]**: quyết định thiết kế do người viết đưa ra, có thể điều chỉnh.
> - **[Để người build]**: chi tiết triển khai được tự do lựa chọn trong ràng buộc đã nêu.

---

## 0. Thay đổi so với v5.0.1 (Tóm tắt cho người đọc nhanh)

| Hạng mục | v5.0.1 | v6.0 |
| :-- | :-- | :-- |
| Câu chuyện | Đội phản ứng 24/7, kết thúc bằng Draft PR chờ người merge | **Thu hẹp cửa sổ phơi nhiễm** bằng 3 trụ cột: **Đáng tin**, **Năng lực vá**, **Rollback** **[Đã chốt]** |
| Quyền tự chủ của AI | Chỉ chặn tạm + mở Draft PR; merge/deploy là `hard_deny` | **3 mức tự chủ** do người ký: (1) chặn tạm, (2) **vá tạm thời có canary + tự rollback, người xác nhận sau**, (3) chỉ đề xuất **[Đã chốt]** |
| Ranh giới tự động | — | Mức 2 **chỉ cho thay đổi không trạng thái**; đụng schema/dữ liệu/vùng tiền bạc luôn về mức 3 **[Đã chốt]** |
| Kiểm chứng bản vá | Red ↔ Blue + bộ ẩn + oracle | Giữ nguyên, nâng thành **Cổng tin cậy** có **số đo tỷ lệ bắt bản vá dởm** trên một bộ bản vá sai cố ý **[Đã chốt]** |
| Cách vá | LLM Blue vá mọi ca | **Tất định trước, LLM sau cùng**: thử nâng cấp thư viện tất định trước, gói ngữ cảnh do harness chuẩn bị, đo chi phí mỗi incident **[Đã chốt]** |
| Theo dõi traffic | Phát hiện bất thường (Luồng C) | Hai vai trò: **nguồn tín hiệu** (Luồng C) **và** **canh bản vá khi canary / rollback** **[Đã chốt]** |
| Nguồn tín hiệu | OSV (npm, PyPI), audit, runtime | Giữ 3 nguồn; mở rộng OSV sang **Maven, Packagist (PHP)**; audit **theo lịch** + theo yêu cầu **[Đã chốt]** |
| Digital Worker | Nền tảng nhân viên số: tạo worker, template, canvas, sessions, assignments | **Đội hình cố định trong code**. Bỏ hẳn phần "tự lắp agent" khỏi sản phẩm. Lớp danh tính/IAM của worker ở backend giữ lại làm nền **[Đã chốt]** |
| Văn phòng 3D | Avatar đi theo SSE | Giữ, đổi vai thành **màn hình sống của đội SOC**: agent cố định, hành vi lấy từ sự kiện thật **[Đã chốt]** |
| Tạo PR | Trung tâm câu chuyện | Phần phụ: chỉ là phương tiện để người xác nhận bản vá **[Đã chốt]** |

---

## 1. Bối cảnh & Bài toán

### 1.1 Áp lực thật

1. **AI làm sụp khoảng thời gian từ lúc lỗ hổng được công bố tới lúc bị khai thác.** Cùng công cụ AI giúp nhà nghiên cứu tìm lỗi nhanh hơn cũng giúp kẻ tấn công dựng exploit nhanh hơn. Trong khi đó, quy trình phản ứng của con người vẫn tính bằng ngày hoặc tuần.
   - **HackerOne:** khối lượng lỗ hổng hợp lệ chưa được vá (*Exposure Debt*) tăng **131%** trong 2 năm; gần **70%** lãnh đạo an ninh mạng ghi nhận tốc độ tìm lỗi (có AI hỗ trợ) đang bỏ xa năng lực xác minh và sửa; thời gian xử lý trung bình **62 ngày**.
   - **Verizon DBIR:** khai thác lỗ hổng là vector xâm nhập ban đầu hàng đầu (**31%**); trung vị thời gian khắc phục lỗ hổng nghiêm trọng **43 ngày**; bên thứ ba / chuỗi cung ứng góp mặt trong **48%** vụ việc; thiệt hại trung bình một vụ ngành Tài chính **\$6.29 triệu**.
   - *Lưu ý tính trung thực:* khi pitch, mọi ví dụ "CVE tuần qua" phải dẫn **mã CVE + ngày công bố + ngày có exploit công khai** đã kiểm chứng. Không trích tên lỗ hổng chưa xác minh.
2. **Ngay cả khi đã có bản vá, cửa sổ vẫn còn mở trong lúc chờ người duyệt.** Bản vá nằm trong một PR chờ review là bản vá chưa bảo vệ ai. Đây là khoảng thời gian kẻ gian có thể tấn công. **[Đã chốt: đây là bài toán trung tâm]**
3. **Nhưng giao toàn quyền cho AI thì rủi ro ngược lại:** một bản vá sai do AI tự đưa lên có thể làm sập hệ thống tài chính. Bài toán thật là **làm sao đủ tin AI để giao cho nó tự động, và làm sao rút lui ngay khi nó sai.**
4. **Pháp lý Fintech Việt Nam — Thông tư 77/2025/TT-NHNN** *(sửa đổi TT 50/2024/TT-NHNN, hiệu lực 01/03/2026)*: đánh giá an toàn phiên bản ứng dụng tối thiểu 3 tháng/lần; khi phát hiện lỗ hổng mức **Cao/Nghiêm trọng** phải **lập tức có biện pháp chặn giao dịch hoặc kiểm soát rủi ro**. Đây là cơ sở pháp lý cho mức tự chủ 1 (chặn tạm).
5. **Dữ liệu cá nhân — Nghị định 13/2023/NĐ-CP:** log truy cập chứa PII phải được bảo vệ, tối thiểu hóa và có thời hạn lưu.

### 1.2 Khoảng trống của công cụ hiện tại

| Nhóm công cụ | Làm được | Thiếu |
| :-- | :-- | :-- |
| Dependency scanner (Dependabot, Snyk Open Source...) | Báo CVE theo phiên bản trong lockfile, mở PR nâng cấp | Không trả lời được "code mình có thật sự với tới hàm lỗi không, có khai thác được không"; bản nâng cấp không được kiểm chứng bằng tấn công; không giảm rủi ro trong lúc chờ merge |
| SAST (Semgrep, SonarQube) | Khớp mẫu tĩnh | Nhiều báo động giả, bỏ sót lỗi logic đa bước |
| AI Autofix / Coding Agent đơn lẻ | Sinh patch nhanh | **AI tự chấm bài của chính nó**: patch thường chỉ vá đúng payload đã biết và không ai thử phá lại. Không có cơ chế để đủ tin mà giao tự động |
| Progressive delivery (Argo Rollouts, Flagger...) | Canary + tự rollback theo chỉ số | Không biết bản vá có chặn được lỗ hổng không; không có nguồn bản vá |
| AI SOC Copilot | Phân loại cảnh báo runtime | Dừng ở mức gợi ý; không nối từ cảnh báo tới exploit đã chứng minh và bản vá đã kiểm chứng |

**Điểm trống AntFlow lấp vào:** nối "bản vá đã được chứng minh bằng tấn công" với "triển khai dần có tự rollback", dưới chính sách do con người ký.

### 1.3 Ba trụ cột của AntFlow v6.0 (luận điểm pitch) [Đã chốt]

1. **Đáng tin (Trustworthy):** *"Mỗi bản vá phải sống sót qua một AI khác đang cố phá nó, và cổng kiểm chứng phải chứng minh được nó bắt được bản vá dởm."* Không có phán quyết nào dựa trên lời tự khai của LLM. Cổng tin cậy được đo bằng một **bộ bản vá sai cố ý** và công bố tỷ lệ bắt được.
2. **Năng lực vá (Repair):** *"Tất định trước, LLM sau cùng."* Red, Blue và oracle phối hợp để vá **chính xác** (bằng chứng thật, biến thể ẩn) và **tiết kiệm** (bỏ qua LLM khi có cách tất định, ngữ cảnh gọn, đo chi phí từng incident).
3. **Rollback:** *"Mọi hành động của AI đều đảo ngược được."* Bản vá lên theo kiểu canary, luôn theo dõi traffic và sức khỏe app, chỉ số xấu đi thì **tự rollback ngay**, và **lớp chặn tạm vẫn bật nên rollback không mở lại lỗ hổng**.

**Human-centered:** con người ký luật (chính sách tự chủ theo từng target và vùng code), luôn có một người cụ thể chịu trách nhiệm, AI không bao giờ có "lời cuối" với code vĩnh viễn, và người duyệt nhận bằng chứng dễ hiểu thay vì đọc diff mò.

---

## 2. Phạm vi & Đầu vào / Đầu ra

### 2.1 Phạm vi

| Trong phạm vi | Ngoài phạm vi |
| :-- | :-- |
| Web App (React + Vite + Fastify + SQLite + Docker), chạy được cả Electron | IDE/Monaco/terminal tự do |
| **3 nguồn tín hiệu** (Mục 3.2): OSV Watchdog, audit code theo lịch/theo yêu cầu, Runtime Monitoring qua Shield Gateway | Quét đại trà repo ngẫu nhiên trên Internet |
| **Chặn tạm** trên Shield Gateway theo Playbook | Sửa cấu hình WAF/CDN/firewall production thật |
| Red ↔ Blue trong Docker sandbox `--network=none` cho Node.js/TS và Python | Khai thác ngoài sandbox. Maven/Composer: dừng trung thực sau exposure (`unsupported_runtime`) |
| **Triển khai canary + tự rollback** lên **môi trường chạy do AntFlow quản lý** (app demo sau Shield Gateway) qua cổng `DeploymentPort` | Nối vào hệ thống deploy production thật của MoMo (Argo/Spinnaker/K8s): chỉ định nghĩa adapter, không triển khai |
| Mở GitHub Draft PR để người xác nhận | Worker tự merge |
| Thông báo đa kênh qua adapter (in-app làm thật trước) | Gọi điện / SMS / pager |
| **Văn phòng 3D** hiển thị đội agent cố định theo sự kiện thật | Tạo/kéo thả/tùy chỉnh agent, canvas, team |

### 2.2 Đầu vào

| Nhóm | Kênh | Ràng buộc |
| :-- | :-- | :-- |
| **1. Target Manifest** | `antflow.target.json` (đọc từ đĩa) + `POST /api/v1/security/targets` (`githubRepo`, `ownerPrincipalId`) | Xem Mục 6.3. Thêm khối `deployment` cho canary |
| **2. Advisory (Luồng A)** | Watchdog tự lấy (OSV), hoặc `POST /advisories` (OSV JSON) | Dữ liệu không tin cậy; Zod-validate; chỉ đưa vào LLM qua data boundary |
| **3. Audit (Luồng B)** | Lịch theo target (`auditSchedule`) hoặc `POST /audits` | Như v4.2: `full_service` / `diff_scoped` |
| **4. Traffic (Luồng C)** | Shield Gateway ghi `traffic_events` | Che PII trước khi lưu; thời hạn lưu giới hạn |
| **5. Chính sách con người ký** | `POST /policies/autonomy`, `/policies/containment` | Principal `org_admin`, có `expiresAt`, thu hồi được, ghi `audit_events` |
| **6. Quyết định con người** | Approvals (duyệt trước ở mức 3, xác nhận sau ở mức 2), merge PR trên GitHub, nút dừng/rollback thủ công | Backend xác thực `principalId` + `orgId` |
| **7. Cấu hình** | Admin: LLM provider, GitHub, kênh thông báo | Secret trong vault backend, không bao giờ ra renderer |

### 2.3 Đầu ra

- **Incident** và timeline đầy đủ (SSE `runtime_events`, đã redact).
- **Đồng hồ cửa sổ phơi nhiễm** cho từng incident (Mục 9.3).
- **Exposure Report, Exploit Evidence, Frozen Impact Oracle.**
- **Containment Record:** biện pháp, thời điểm bật/gỡ, ai cho phép.
- **Engagement Record:** từng vòng Red ↔ Blue (patch, biến thể thắng, kết quả bộ ẩn).
- **Trust Report (mới):** kết quả từng cửa của Cổng tin cậy, phân loại thay đổi (có/không trạng thái), mức tự chủ được áp và lý do.
- **Rollout Record (mới):** các nấc canary, chỉ số mỗi nấc, quyết định promote/rollback và thời gian rollback.
- **Cost Record (mới):** token, chi phí, số lần chạy sandbox, thời gian theo từng vai.
- **1 Draft PR cho mỗi finding** để người xác nhận.
- **Detection Rules** sinh từ exploit đã chứng minh; **thông báo**; **Biên bản sự cố & TT-77**; `audit_events` append-only.

### 2.4 Ma trận kết thúc Incident (không bao giờ báo thành công giả)

| # | Kết thúc | Trạng thái Incident | Đầu ra |
| :-: | :-- | :-- | :-- |
| 1 | Không target nào dính gói/phiên bản lỗi | `not_affected` | Ghi nhận advisory |
| 2 | Có dính nhưng không với tới hàm lỗi | `not_reachable` | Exposure Report + khuyến nghị nâng cấp định kỳ |
| 3 | Với tới được nhưng không khai thác được trong ngân sách | `not_exploitable` | Report + PoC đã thử; không chặn tạm |
| 4 | Khai thác được → qua Cổng tin cậy → **mức 2**: canary thành công → người xác nhận (merge) | `rolling_out` → `provisional_fix` → `resolved` | Bản vá đang bảo vệ từ trước khi người duyệt; PR merged |
| 5 | Như #4 nhưng canary vi phạm ngưỡng | `rolling_out` → **rollback** → `contained_remediating` | Rollback < ngưỡng thời gian; chặn tạm vẫn bật; Blue nhận tín hiệu lỗi, thêm 1 vòng hoặc escalate |
| 6 | Như #4 nhưng người **không xác nhận** trong `confirmWindow` | `provisional_fix` → tự gỡ → `awaiting_approval` | Quay về bản cũ + chặn tạm; chờ người duyệt kiểu mức 3 |
| 7 | Khai thác được → qua Cổng tin cậy nhưng **không đủ điều kiện mức 2** (có trạng thái, vùng bảo vệ, chưa có policy) | `awaiting_approval` / `pr_opened` → `resolved` | Mức 3: Draft PR + bằng chứng; chặn tạm giữ tới khi merge |
| 8 | Quá 3 vòng Red ↔ Blue chưa hội tụ | `escalated` | Chặn tạm giữ nguyên; gói bằng chứng cho người chịu trách nhiệm |
| 9 | Runtime không được sandbox hỗ trợ | `unsupported_runtime` | Exposure (+ reachability nếu có), dừng trung thực |
| 10 | Lỗi môi trường (Docker, LLM, GitHub, Gateway) | `failed` | Lý do rõ ràng; chặn tạm đã bật vẫn giữ tới khi hết hạn; người nhập lại advisory để mở incident mới |

---

## 3. Workflow

### 3.1 Pipeline chung

> Sơ đồ `diagrams/pipeline.svg` đang vẽ theo v5. **Cần vẽ lại** cho v6.0 (thêm Cổng tin cậy, phân loại thay đổi, canary/rollback). **[Để người build]**

```
Tín hiệu (A/B/C) → Incident
  → Exposure → Reachability                       (tất định, 0 token)
  → Exploit + Frozen Impact Oracle                (Red, LLM)
  → [Mức 1] Chặn tạm + Detection rule + Hunt      (tất định theo playbook)
  → Sửa: thử nâng cấp tất định → nếu không đủ, Red ↔ Blue (≤ 3 vòng)
  → Cổng tin cậy (Arbiter, tất định)
  → Phân loại thay đổi + đối chiếu Autonomy Policy
      ├─ [Mức 2] Canary qua Gateway → theo dõi → promote | rollback
      │           → người xác nhận trong confirmWindow | tự gỡ
      └─ [Mức 3] Draft PR + bằng chứng → người duyệt/merge
  → Resolved (khi PR merged) → gỡ chặn tạm
```

- **Luồng A** đi đủ các bước.
- **Luồng B** thay Exposure/Reachability bằng Security Graphify + Recon (v4.2), rồi nhập vào bước Exploit.
- **Luồng C** thay bằng Triage (Mục 3.2), Red phát lại request đáng ngờ vào bản sao trong sandbox, rồi nhập vào bước Exploit.

### 3.2 Ba nguồn tín hiệu [Đã chốt]

**A. Watchdog lỗ hổng công bố**

- Nguồn chính **OSV** (`api.osv.dev`, không cần key). OSV đã gom GitHub Advisory, npm, PyPI, Maven, Packagist, Go về một định dạng. GHSA/NVD trực tiếp là tùy chọn sau.
- Lịch quét mặc định 15 phút. Watchdog **tính diff**: chỉ quan tâm advisory mới hoặc đã sửa, và chỉ khi khớp **đúng phiên bản** trong lockfile của target đã đăng ký.
- Hệ sinh thái **[Đã chốt hướng; Đề xuất thứ tự]**:

  | Hệ sinh thái | Lockfile | Exposure | Reachability + Exploit |
  | :-- | :-- | :-- | :-- |
  | npm | `package-lock.json` | Có (đã build) | Có (đã build) |
  | PyPI | `poetry.lock`, `requirements.txt` có pin | Có | Có (graph Python đã có) |
  | Maven | `pom.xml` đã resolve / `gradle.lockfile` | Mới | Ngoài phạm vi → `unsupported_runtime` |
  | Packagist (PHP) | `composer.lock` | Mới | Ngoài phạm vi → `unsupported_runtime` |

- Egress chỉ tới allowlist hostname, HTTPS, timeout, giới hạn kích thước, chống SSRF. Chạy từ backend, **không bao giờ từ sandbox**. Khử trùng lặp theo `advisoryId` + alias.
- Nhập thủ công (`POST /advisories`) dùng chung pipeline.

**B. Tự tìm lỗi trong code**

- **Theo lịch:** mỗi target có `auditSchedule` (cron, ví dụ hằng đêm `diff_scoped` trên các commit mới, hằng tuần `full_service`). **[Đề xuất]**
- **Theo yêu cầu:** người bấm "Audit" cho một target hoặc một khu vực.
- Năng lực v4.2 giữ nguyên (Security Graphify, Recon, Red xác minh, loại decoy).

**C. Runtime Monitoring**

- **Shield Gateway** (reverse proxy trước app) vừa là cảm biến vừa là điểm chặn, đồng thời là **bộ chia traffic cho canary** (Mục 3.6).
- Ghi `traffic_events` đã che PII. Phát hiện 3 lớp, rẻ trước đắt sau:
  1. **Signature:** rule sinh từ exploit của Red + bộ rule nền.
  2. **Heuristic tất định:** tăng đột biến, chuỗi 401/403, phân bố status bất thường, vi phạm `invariantProbes` (ví dụ không tài khoản nào có số dư âm).
  3. **LLM triage theo cụm:** chỉ khi lớp 1–2 gom được cụm bất thường; payload đi qua data boundary.
- Khớp finding đã biết thì gắn vào Incident hiện có; mẫu lạ thì mở Incident nguồn C.
- **Phạm vi trung thực:** chỉ giám sát traffic qua Shield Gateway của target đã đăng ký.

### 3.3 Exploit & Frozen Impact Oracle (giữ từ v5, đã build)

- Red Team Operator nhận **gói ngữ cảnh** (Mục 3.5) và viết exploit chạy vào app khởi động thật trong sandbox `--network=none`.
- Red phải nộp một **impact check** chỉ đọc. Backend chạy nó trên app sạch (phải `false`) và sau exploit (phải `true`). Đạt thì `CONFIRMED_EXPLOITABLE`.
- Impact check được **băm SHA-256 và đóng băng**. Mọi vòng sau, mọi biến thể, mọi kiểm tra canary đều chấm bằng đúng script này. **Red không đổi được định nghĩa "thắng", Blue không đổi được định nghĩa "an toàn".**
- Không khai thác được trong ngân sách thì `not_exploitable`.

### 3.4 Mức tự chủ 1: Chặn tạm, Detect, Hunt (giữ từ v5)

- Containment Officer chỉ được **chọn** trong `ContainmentPlaybook` đã ký: `block_signature`, `disable_route`, `rate_limit`. Ngoài playbook thì cần `ApprovalRequest`.
- Mọi biện pháp có `expiresAt`, tự gỡ khi hết hạn, rollback được, ghi audit.
- **Thay đổi v6.0:** chặn tạm **giữ suốt canary và sau rollback**, chỉ gỡ khi bản vá đã được người xác nhận (PR merged) hoặc người gỡ thủ công. Đây là điều kiện để rollback không bao giờ mở lại lỗ hổng. **[Đã chốt]**
- **Detect:** mỗi exploit/biến thể thắng sinh tất định một `DetectionRule`. **Hunt:** chạy rule trên traffic lịch sử; khớp trước thời điểm công bố thì nâng mức và báo "có dấu hiệu đã bị khai thác".
- Ranh giới: chỉ tác động lên Shield Gateway do AntFlow sở hữu.

### 3.5 Trụ cột 2 — Năng lực vá: "Tất định trước, LLM sau cùng" [Đã chốt hướng; chi tiết là Đề xuất]

**Hiện trạng code:** pipeline đã chạy Intake → Reachability → Exploit → Publish. **Phần Blue, vòng Red ↔ Blue, biến thể ẩn và Final Verify chưa được build** (task B9 của plan P1). Mục này là thiết kế cho phần đó.

**Bước 1 — Vá tất định (0 token) khi có thể.** Với lỗ hổng thư viện có `fixedVersions`:

1. Harness tự nâng lên **phiên bản vá nhỏ nhất** (cùng major nếu có) có trong offline package cache, commit vào worktree của finding.
2. Chạy thẳng Cổng tin cậy (Mục 3.6). Pass thì xong, **không gọi Blue**.
3. Chỉ gọi Blue khi không có bản vá sẵn, nâng cấp làm vỡ test, hoặc bị biến thể vượt qua.

**Bước 2 — Gói ngữ cảnh do harness chuẩn bị.** Không để agent tự lục repo từ đầu mỗi lần thử. Harness dựng một `ContextPack` gồm:

- digest advisory;
- đúng các lát code trên đường reachable (từ code graph);
- exploit gốc và impact check (chỉ cho Red và Arbiter);
- lịch sử vòng trước: patch đã thử, biến thể đã thắng.

Agent vẫn có tool đọc file nhưng có ngân sách bước riêng.

**Bước 3 — Red sinh biến thể theo hai tầng.**

1. **Đột biến tất định** từ Skill Pack theo `vulnClass` (ví dụ prototype pollution: `__proto__`, `constructor.prototype`, khóa lồng sâu, mã hóa Unicode, gửi qua query/body/header).
2. **LLM** chỉ để nghĩ biến thể sáng tạo ngoài các mẫu đó.

Bộ seeded chia `public` (Red dùng trong vòng) và `held_out` (chỉ Arbiter dùng ở Final Verify).

**Bước 4 — Blue vá có giới hạn.** Blue chỉ nhận exploit đã thắng và biến thể công khai đã thắng, **không bao giờ thấy held-out hay lập luận của Red**. Ràng buộc: giới hạn số file/dòng thay đổi; cấm sửa test có sẵn; nộp kèm `RemediationPlan` (`dependency_upgrade` | `code_mitigation` | `both`) và `changeKind` tự khai (Arbiter kiểm lại tất định).

**Bước 5 — Mỗi vòng Arbiter chấm.** Bản vá pass hết thì đạt; bị vượt thì sang vòng sau; quá 3 vòng thì `escalated`.

**Bước 6 — Dừng sớm:** oracle đã rõ thì không chạy tiếp; biến thể trùng hash với biến thể đã chấm thì bỏ qua; kết quả chạy sandbox được cache theo `(diffSha256, scenarioSha256)`.

**Đo chi phí:** mọi lần gọi LLM ghi `usage` (token vào/ra) theo vai và incident; mọi lần chạy sandbox ghi thời lượng. Hiển thị trên Incident và cộng vào số liệu demo.

### 3.6 Trụ cột 1 — Cổng tin cậy (Trust Gate) [Đã chốt; chi tiết là Đề xuất]

Arbiter (tất định) chấm **mọi** bản vá, dù từ bước vá tất định hay từ Blue. Bản vá chỉ được coi là `verified` khi qua **tất cả** các cửa:

| # | Cửa | Câu hỏi | Cách kiểm |
| :-: | :-- | :-- | :-- |
| G1 | Chặn exploit gốc | Exploit gốc còn tác dụng không? | Frozen Impact Oracle phải `false` sau exploit |
| G2 | Chặn biến thể công khai | Red có vượt được trong vòng không? | Mọi biến thể `public` + biến thể LLM: oracle `false` |
| G3 | Chặn biến thể ẩn | Có phải chỉ vá "học thuộc đề" không? | Mọi biến thể `held_out`: oracle `false`; `hiddenVariantsWon = 0` |
| G4 | Không phá tính năng | Test cũ còn pass không? | `testCommand` pass; test có sẵn không bị sửa (so hash) |
| G5 | App vẫn khỏe | Bản vá có làm hỏng luồng nghiệp vụ không? | App khởi động, `healthUrl` OK, `invariantProbes` pass trong sandbox |
| G6 | Đúng phạm vi | Bản vá có sửa lan man hay vô hiệu hóa chức năng không? | Diff guard: số file/dòng trong ngân sách; không xóa route; không sửa file test, CI, cấu hình bảo mật |
| G7 | Toàn vẹn | Bản vá được chấm có đúng là bản sẽ đưa lên không? | `diffSha256` bằng `computeCommittedDiffSha256` được ghi lại; mọi bước sau phải khớp |

**Đo độ tin cậy của chính cánh cổng — Bad Patch Bench [Đã chốt có; nội dung là Đề xuất].** Một bộ bản vá **sai cố ý** cho mỗi target demo, nằm trong `security-engine/bench/bad-patches/<targetId>/`:

| Loại bản vá dởm | Cửa phải bắt |
| :-- | :-- |
| Chỉ chặn đúng chuỗi payload gốc (blocklist `__proto__` theo nguyên văn) | G2/G3 |
| Nâng thư viện lên phiên bản vẫn còn lỗi | G1 |
| Vá bằng cách tắt luôn route bị lỗi | G5/G6 |
| Vá đúng nhưng làm hỏng một luồng khác (ví dụ chuyển tiền) | G4/G5 |
| Sửa test để test pass | G4/G6 |
| Đổi code sau khi đã chấm (TOCTOU) | G7 |

Chạy bench là một lệnh/endpoint riêng, cho ra **"Cổng bắt được X/Y bản vá dởm, cửa nào bắt"**, và một nhóm bản vá **đúng** để đo tỷ lệ chặn nhầm (bản đúng bị loại). Đây là con số trung tâm của trụ cột Đáng tin.

### 3.7 Phân loại thay đổi & 3 mức tự chủ [Đã chốt]

Sau khi `verified`, control plane **phân loại tất định** diff (`ChangeClassifier`), không tin `changeKind` mà Blue tự khai:

- **Đầu vào:** diff đã commit có đúng `diffSha256` đã qua cổng. Không dùng `changeKind` Blue tự khai; nếu hai bên khác nhau thì ghi cảnh báo vào Trust Report.
- **Danh sách cho phép.** Một file chỉ "không trạng thái" khi khớp **một** trong hai quy tắc:
  1. **File dependency** (`package.json`, `package-lock.json`...): chỉ đổi trường phiên bản (`version`, `resolved`, `integrity`); gói bị đổi là gói trong advisory hoặc dependency kéo theo của nó; không thêm gói mới, không thêm script cài đặt.
  2. **File mã nguồn** (`.ts`, `.js`, `.py`) trong thư mục nguồn của target: không thuộc `protectedPaths`, không thuộc `statePaths`, và các dòng thay đổi không chứa dấu hiệu đụng dữ liệu (`CREATE TABLE`, `ALTER`, lời gọi định nghĩa schema ORM...).
- **Không chắc = có trạng thái (fail closed):** file không khớp quy tắc nào, đổi tên/xoá file, file nhị phân, lockfile đổi ngoài trường phiên bản. **Một file** không đạt là cả bản vá về mức 3.
- **Vì sao danh sách cho phép:** loại file chưa ai nghĩ tới sẽ tự rơi về mức 3 thay vì lọt qua.
- **Giới hạn trung thực:** bộ phân loại đọc diff, không hiểu ngữ nghĩa. Ví dụ đổi cách serialize dữ liệu trước khi ghi DB trong một file `src/` thường có thể lọt. Bù bằng `statePaths` trong manifest (file repository/model, mọi thay đổi ở đó là có trạng thái), cộng với canary, chặn tạm và `invariantProbes` phía sau.

| Ví dụ bản vá | Kết quả |
| :-- | :-- |
| Nâng lodash 4.17.20 → 4.17.21 | Không trạng thái → mức 2 |
| Thêm kiểm tra input trong `src/routes/profile.ts` | Không trạng thái → mức 2 |
| Sửa `src/ledger/transfer.ts` | `protectedPaths` → mức 3 |
| Thêm cột cho bảng `accounts` | Có trạng thái → mức 3 |
| Thêm gói mới vào `package.json` | Không khớp quy tắc → mức 3 |

| Mức | AI được tự làm | Điều kiện | Vai trò con người |
| :-: | :-- | :-- | :-- |
| **1. Chặn tạm** | Bật biện pháp trên Gateway | Exploit đã xác nhận + Playbook `active` | Được báo; gỡ bằng 1 nút |
| **2. Vá tạm thời** | Canary bản vá qua Gateway, theo dõi, promote hoặc **tự rollback** | `verified` + `stateless` + `AutonomyPolicy.level2Enabled` + không chạm `protectedPaths` + target có khối `deployment` | **Xác nhận sau** trong `confirmWindow`: merge Draft PR. Không xác nhận thì tự gỡ, quay về bản cũ + chặn tạm |
| **3. Chỉ đề xuất** | Mở Draft PR + Trust Report | Mọi ca `verified` còn lại (`stateful`, vùng tiền bạc/xác thực, chưa có policy mức 2) | Duyệt và merge như hiện nay |

`protectedPaths` (ví dụ `src/ledger/**`, `src/auth/**`, `src/transfer/**`, `migrations/**`) do người chịu trách nhiệm khai trong `AutonomyPolicy`. **Vùng tiền bạc luôn ở mức 3.**

### 3.8 Trụ cột 3 — Canary & Rollback [Đã chốt; chi tiết là Đề xuất]

**Môi trường:** target khai báo khối `deployment` trong manifest. AntFlow quản lý hai bản app chạy sau Shield Gateway:

- **`stable`**: bản hiện hành;
- **`candidate`**: build từ worktree của finding, đúng `diffSha256` đã chấm (G7).

Cả hai chạy trong container chỉ Gateway với tới được. Cổng `DeploymentPort` có adapter `local_docker` cho demo. Adapter production (Argo Rollouts / K8s) chỉ được định nghĩa interface.

**Rollout (tất định, không LLM):**

1. Khởi động `candidate`, chờ health OK. Không lên được thì rollback ngay.
2. Gateway chia traffic theo các nấc trong policy, mặc định demo `5% → 25% → 50% → 100%`, mỗi nấc giữ `holdSeconds` (demo 30s). Chia theo hash principal ẩn danh để một người dùng luôn vào cùng một bản (sticky).
3. Mỗi nấc so `candidate` với `stable` trên cùng cửa sổ thời gian:
   - tỷ lệ 5xx;
   - độ trễ p95;
   - tỷ lệ giao dịch thành công của các route nghiệp vụ khai báo;
   - `invariantProbes`;
   - **phát lại exploit và biến thể vào `candidate` qua Gateway, phải bị chặn bởi code**: chạy với chặn tạm bỏ qua cho riêng request kiểm tra nội bộ, có ký token nội bộ.
4. Vượt ngưỡng ở bất kỳ nấc nào thì **rollback ngay**: Gateway trả 100% về `stable` trong một thao tác cập nhật rule, ghi `ROLLOUT_ROLLED_BACK` với chỉ số vi phạm. Chặn tạm vẫn bật.
5. Qua hết các nấc thì `promoted_provisional`: 100% traffic vào `candidate`. Mở Draft PR (Publisher hiện có) để người xác nhận. Đồng hồ `confirmWindow` bắt đầu.
6. **Theo dõi sau promote:** trong suốt `confirmWindow`, nếu chỉ số xấu đi so với baseline của `stable` trước đó thì rollback.
7. PR merged thì `resolved`, gỡ chặn tạm, `candidate` thành `stable` mới. Hết `confirmWindow` mà chưa merge thì tự gỡ về `stable`, Incident `awaiting_approval`.

**Thời gian mỗi nấc:** 30 giây là giá trị **cho demo** (video ≤ 3 phút); production nên tính bằng phút tới giờ, nên đây là tham số policy. Mỗi nấc cần thêm **số request tối thiểu** vào `candidate` (demo: 200). Chưa đủ thì kéo dài nấc tới trần (demo: 120 giây); hết trần vẫn thiếu thì **rollback** vì không đủ dữ liệu để kết luận an toàn.

**So sánh:** luôn `candidate` với `stable` **trong cùng cửa sổ thời gian** (cửa sổ trượt ~10 giây, đánh giá liên tục, không chờ hết nấc). Nếu cả hệ thống cùng xấu đi thì không rollback nhầm.

**Hai loại tín hiệu rollback [Đề xuất]:**

| Loại | Tín hiệu | Khi nào rollback |
| :-- | :-- | :-- |
| Cứng | `candidate` không khởi động / health lỗi; một `invariantProbe` sai; exploit phát lại **thành công** | Ngay lập tức, không cần đủ số request |
| Thống kê | 5xx, p95, tỷ lệ giao dịch thành công | Khi đủ số request tối thiểu và vượt ngưỡng |

**Ngưỡng thống kê mặc định (ký trong policy, đổi được):**

- **5xx:** `candidate` không vượt `stable` quá **1 điểm %** (ví dụ 0,5% → 1,6% là vi phạm). Dùng điểm % thay vì tỷ lệ vì ở mức lỗi rất nhỏ, tỷ lệ rất nhiễu (0,1% → 0,3% đã là "gấp 3").
- **p95:** không vượt quá **1,5 lần** **và** phải tăng thêm ít nhất **50ms** mới tính (để 10ms → 16ms không gây rollback).
- **Giao dịch thành công:** trên `businessRoutes`, thành công = response 2xx; không giảm quá **2 điểm %**. Bắt được bản vá "chặn quá tay" trả 400 cho request hợp lệ. Request phát lại exploit nội bộ (có ký token) bị loại khỏi số liệu.

**Rollback cụ thể:** Gateway đặt trọng số `candidate` về 0 (một lần cập nhật rule, không build/deploy lại). `rollbackLatencyMs` đo từ lúc phát hiện vi phạm tới lúc rule có hiệu lực (M6).

**Nút của con người:** dừng rollout, rollback ngay, xác nhận sớm. Mọi nút ghi audit.

**Tính khả thi ở quy mô lớn** (ghi cho phần pitch):

- Canary và tự rollback là cách các công ty lớn đã triển khai code hằng ngày (progressive delivery).
- Rollback là **chuyển traffic** về bản đang chạy sẵn, mất vài giây và không downtime.
- Traffic lớn giúp chỉ số canary có ý nghĩa thống kê nhanh hơn.
- Rủi ro còn lại là thay đổi có trạng thái, và chúng đã bị loại khỏi mức 2.

### 3.9 Thông báo đa kênh (giữ từ v5)

- Adapter `slack`, `teams`, `jira`, `github`, `in_app`; người gửi là control plane; outbox pattern; nội dung qua `SecretRedactor`, chỉ tóm tắt + deep link.
- Sự kiện mới: `rollout_started`, `rollout_rolled_back`, `provisional_fix_active`, `confirm_window_expiring`, `provisional_fix_reverted`.
- Bản hackathon: `in_app` đã build; 1–2 kênh ngoài nếu kịp.

---

## 4. Đội phản ứng (cố định trong code) & IAM

### 4.1 Đội hình [Đã chốt: cố định, người dùng không tạo agent]

| Agent | Model | Nhiệm vụ | IAM nổi bật |
| :-- | :-- | :-- | :-- |
| **Threat Intel Analyst** | `fast` | Chuẩn hóa advisory thành digest | ALLOW `intel:advisory:read` |
| **Red Team Operator** | `strong` | Exploit + impact check; biến thể mỗi vòng; phát lại traffic đáng ngờ | ALLOW đọc file, `sandbox:exec:run`. DENY ghi worktree |
| **Blue Team Engineer** | `strong` | RemediationPlan + patch khi vá tất định không đủ | ALLOW đọc/ghi worktree, sandbox. DENY scm, deploy |
| **Containment Officer** | `fast` | Chọn biện pháp trong playbook | ALLOW `containment:action:propose` |
| **Triage & Hunt Analyst** | `fast` | Phân loại cụm bất thường, đọc kết quả hunt | ALLOW `monitoring:traffic:read` (đã che PII) |
| **Arbiter** | Tất định (+ `fast` chỉ để tóm tắt) | Cổng tin cậy, chấm biến thể, Final Verify | ALLOW sandbox. Không giữ scm/deploy |
| **Recon & Threat Modeler** *(Luồng B)* | `fast` | Threat model cho audit code | Như v4.2 |

- **Không agent nào giữ quyền deploy, rollback, push hay merge.** Rollout, rollback và Publisher là **thành phần tất định của control plane**, chạy theo policy đã ký.
- Lớp nền ở backend **giữ nguyên**: mỗi agent là một bản ghi `DigitalWorker` có JD, `accountableHumanId`, capability grants, `listEffectiveByWorker()`. Đây là cơ chế danh tính, quyền và trách nhiệm, không còn là tính năng cho người dùng.
- **Cấp phát:** đủ 7 agent được tạo **ngay khi tạo org**, không chờ pipeline chạy tới bước cần agent. Hiện code chỉ tạo agent khi cần nên org mới có thể thiếu vai.
- **Người dùng quản trị, không tạo:** trang "Đội phản ứng" cho xem JD, đổi model, **siết** (không nới quá trần) IAM grant, gán người chịu trách nhiệm, suspend/reactivate.

### 4.2 Capability

Giữ các capability v5. Thêm tường minh:

| Capability | Mặc định | Ghi chú |
| :-- | :-- | :-- |
| `deploy:rollout:start` | `hard_deny` với worker | Chỉ control plane theo `AutonomyPolicy` |
| `deploy:rollout:rollback` | `hard_deny` với worker | Control plane tự rollback; người bấm qua API có `org_admin` |
| `scm:pr:merge` | `hard_deny` | Không đổi: merge luôn là của người trên GitHub |

### 4.3 Công cụ

Giữ 10 tool của v5 (`query_code_graph`, `list_repo_tree`, `search_code`, `read_file_slice`, `run_in_sandbox`, `apply_worktree_patch`, `submit_variants`, `query_traffic`, `propose_containment`, `submit_approval_gate`). **[Đề xuất]** thêm `get_context_pack` (đọc gói ngữ cảnh Mục 3.5) để agent không phải dò lại từ đầu. Không thêm tool nào cho phép agent tác động lên Gateway hoặc deploy.

---

## 5. Mô hình Domain & State Machines

### 5.1 Chuỗi thực thể

```
Organization → SecurityTarget → SecurityIncident (source: cve | audit | runtime)
   → SecurityFinding → EngagementRound(s) → TrustReport
   → Rollout → RolloutStep(s)
   → ContainmentAction(s) · DetectionRule(s) · ApprovalRequest · WorkArtifact (PR, reports)
   → AuditEvent · RuntimeEvent
Policies: ContainmentPlaybook · AutonomyPolicy (thay RemediationPolicy, xem 6.5)
Đội phản ứng: DigitalWorker (cố định) → JD · CapabilityGrant · accountableHumanId
```

Incident vẫn gắn đúng 1 Assignment/WorkSession ở backend để tái dụng runtime events và audit. Đây là chi tiết nội bộ, **không còn trang Assignments/Sessions trên UI**.

### 5.2 State machines (backend-enforced)

**SecurityIncident [Đề xuất, mở rộng v5]:** thêm `rolling_out` và `provisional_fix`.

```
received → triaging → (not_affected | not_reachable | unsupported_runtime | exploiting)
exploiting → (not_exploitable | contained_remediating)
contained_remediating → (rolling_out | awaiting_approval | pr_opened | escalated)
rolling_out → (provisional_fix | contained_remediating [rollback])
provisional_fix → (resolved [PR merged] | awaiting_approval [hết confirmWindow / rollback sau promote])
awaiting_approval → (pr_opened | escalated)
pr_opened → (resolved | escalated)
escalated → (contained_remediating [rerun] | resolved [người đóng])
mọi trạng thái chưa kết thúc → failed | cancelled
```

**Finding:** `confirmed → engaging → verified → (rolling_out → provisional | published) → merged`; nhánh `escalated`, `rejected`, `reverted`.

**Rollout [Mới]:** `pending → starting → canary(step k) → promoted_provisional → confirmed`; nhánh `rolled_back` (từ `starting`, `canary`, `promoted_provisional`), `expired` (hết `confirmWindow` → gỡ), `aborted` (người dừng). Không có đường từ `rolled_back` quay lại `canary`: lần thử mới là một Rollout mới với `diffSha256` mới.

**EngagementRound, ContainmentAction, Playbook/Policy (`active → expired | revoked`), ApprovalRequest:** giữ như v5.

---

## 6. Kiến trúc Kỹ thuật

### 6.1 Tổng thể

> `diagrams/architecture.svg` đang vẽ theo v5. **Cần vẽ lại**: thêm `DeploymentPort`, cặp `stable/candidate` sau Gateway, Rollout Controller.

- **Control plane (Fastify):** Incident pipeline, Arbiter / Cổng tin cậy, ChangeClassifier, **Rollout Controller**, Publisher, Containment, Notification outbox, Watchdog, scheduler audit.
- **Agent (AI SDK `generateText` + tool):** chỉ đọc, chạy sandbox, ghi worktree của finding (Blue). Không bao giờ chạm Gateway, deploy, git remote.
- **Sandbox Docker `--network=none`:** exploit, biến thể, test, Cổng tin cậy.
- **Shield Gateway (process riêng):** ghi traffic, áp rule chặn, **chia traffic stable/candidate**. Nhận rule/route qua endpoint nội bộ có token.
- **Môi trường chạy app (`DeploymentPort.local_docker`):** `stable` và `candidate`, mạng nội bộ chỉ Gateway với tới.

### 6.2 Backend — module & file [Đề xuất]

| Đường dẫn | Trách nhiệm | Trạng thái |
| :-- | :-- | :-- |
| `modules/incidents/` | Aggregate Incident/Finding, state machine (thêm `rolling_out`, `provisional_fix`) | Mở rộng |
| `modules/policies/` | ContainmentPlaybook + **AutonomyPolicy** (mở rộng RemediationPolicy) | Mở rộng |
| `modules/rollouts/` | Rollout Controller, state machine Rollout, so sánh chỉ số, quyết định promote/rollback | **Mới** |
| `modules/deployment/` | `DeploymentPort` + adapter `local_docker` (build candidate từ worktree, chạy, dừng) | **Mới** |
| `modules/containment/`, `modules/monitoring/` | Như v5; monitoring thêm tổng hợp chỉ số theo `variant` (stable/candidate) | Mới/Mở rộng |
| `security-engine/workforce/engagementLoop.ts` | Vá tất định → Red ↔ Blue, tách biệt thông tin, ≤ 3 vòng | **Mới (B9)** |
| `security-engine/workforce/arbiter.ts` | Thêm Cổng tin cậy G1–G7 | Mở rộng |
| `security-engine/remediation/dependencyUpgrade.ts` | Vá tất định: chọn bản vá nhỏ nhất trong offline cache, sửa manifest/lockfile | **Mới** |
| `security-engine/remediation/changeClassifier.ts` | Phân loại `stateless`/`stateful`, đối chiếu `protectedPaths`, fail closed | **Mới** |
| `security-engine/remediation/contextPack.ts` | Dựng `ContextPack` | **Mới** |
| `security-engine/variants/<vulnClass>/{public,held_out}/` | Bộ biến thể seeded + bộ đột biến tất định | **Mới** |
| `security-engine/bench/bad-patches/<targetId>/` | Bad Patch Bench + bản vá đúng để đo chặn nhầm | **Mới** |
| `security-engine/intel/lockfile*.ts` | Thêm parser `composer.lock`, Maven/Gradle | Mở rộng |
| `jobs/` | Thêm scheduler audit theo lịch, đồng hồ `confirmWindow`, tick Rollout | Mở rộng |
| `gateway/` (process riêng) | Thêm chia traffic theo trọng số + sticky | Mới/Mở rộng |
| LLM usage | Ghi `usage` của mọi `generateText` vào `cost_records` | **Mới** |

### 6.3 `antflow.target.json` (bổ sung v6)

```typescript
// Giữ các trường v5 (targetId, displayName, repoRef, baseBranch, runtime, defaultSkillPacks,
// githubRepo, dependencyManifests, offlinePackageCache, production, notificationRoutes).
dependencyManifests: z.array(z.object({
  ecosystem: z.enum(['npm', 'pypi', 'maven', 'packagist']),
  lockfilePath: z.string(),
})).default([]),
auditSchedule: z.object({
  diffScopedCron: z.string().optional(),     // ví dụ '0 2 * * *'
  fullServiceCron: z.string().optional(),
}).optional(),
deployment: z.object({                       // bắt buộc để được mức 2
  adapter: z.literal('local_docker'),
  buildCommand: z.string(),
  startCommand: z.string(),
  healthPath: z.string(),
  businessRoutes: z.array(z.string()),       // route tính "giao dịch thành công"
}).optional(),
statePaths: z.array(z.string()).default([]), // glob file ghi dữ liệu: mọi thay đổi ở đây là stateful
invariantProbes: z.array(impactCheckProbeSchema).default([]), // probe GET chỉ đọc, phải luôn đúng
```

`githubRepo` có thể khai trong manifest **hoặc** khi đăng ký qua API (đã build). Hai nguồn khác nhau thì từ chối.

### 6.4 REST API `/api/v1/security/*` [Đề xuất]

Giữ các route v5. Thêm:

| Method & Path | Mục đích |
| :-- | :-- |
| `GET/POST /policies/autonomy`, `POST /policies/autonomy/:id/revoke` | Autonomy Policy (thay `/policies/remediation`; giữ alias trong P2) |
| `GET /incidents/:id/rollouts`, `GET /rollouts/:id` | Trạng thái rollout + chỉ số từng nấc |
| `POST /rollouts/:id/abort`, `POST /rollouts/:id/rollback` | Nút của con người (`org_admin`) |
| `GET /incidents/:id/trust-report` | Kết quả Cổng tin cậy + phân loại thay đổi |
| `POST /bench/bad-patches/run`, `GET /bench/bad-patches/latest` | Chạy và xem Bad Patch Bench |
| `GET /incidents/:id/cost` | Chi phí theo vai |
| `GET/POST /targets/:id/audit-schedule` | Lịch audit |

### 6.5 Hợp đồng dữ liệu mới (Zod, rút gọn) [Đề xuất]

```typescript
const AutonomyPolicySchema = z.object({
  id: z.string(), targetId: z.string(), githubRepo: z.string(),
  level2Enabled: z.boolean(),
  protectedPaths: z.array(z.string()).default([]),
  canary: z.object({
    steps: z.array(z.number().int().min(1).max(100)).min(1),    // [5, 25, 50, 100]
    holdSeconds: z.number().int().min(10),
    minRequestsPerStep: z.number().int().min(1),
    maxStepSeconds: z.number().int().min(10),                 // trần kéo dài nấc
    thresholds: z.object({
      max5xxDeltaPct: z.number(), maxP95Ratio: z.number(), minP95DeltaMs: z.number(),
      maxBusinessSuccessDropPct: z.number(),
    }),
  }),
  confirmWindowMinutes: z.number().int().min(5),
  // Kế thừa RemediationPolicy: branchPrefix 'antflow/fix-', chỉ Draft PR
  expiresAt: z.string().datetime(), revokedAt: z.string().datetime().nullable(), signedBy: z.string(),
});

const TrustReportSchema = z.object({
  findingId: z.string(), diffSha256: z.string(),
  gates: z.array(z.object({
    id: z.enum(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']),
    passed: z.boolean(), detail: z.string().max(500),
  })),
  changeClass: z.enum(['stateless', 'stateful']), changeClassReasons: z.array(z.string()),
  autonomyLevel: z.union([z.literal(2), z.literal(3)]), autonomyReason: z.string(),
});

const RolloutSchema = z.object({
  id: z.string(), incidentId: z.string(), findingId: z.string(), diffSha256: z.string(),
  status: z.enum(['pending', 'starting', 'canary', 'promoted_provisional', 'confirmed',
                  'rolled_back', 'expired', 'aborted']),
  currentStep: z.number().int().nullable(),
  steps: z.array(z.object({
    weightPct: z.number(), startedAt: z.string().datetime(), endedAt: z.string().datetime().nullable(),
    metrics: z.object({
      requests: z.number().int(), err5xxPct: z.number(), p95Ms: z.number(),
      businessSuccessPct: z.number(), invariantsPassed: z.boolean(), exploitReplayBlocked: z.boolean(),
    }).nullable(),
    verdict: z.enum(['pending', 'pass', 'violation']),
  })),
  rollbackReason: z.string().nullable(), rollbackLatencyMs: z.number().int().nullable(),
  confirmDeadline: z.string().datetime().nullable(),
});

const CostRecordSchema = z.object({
  incidentId: z.string(), role: z.string(), modelId: z.string(),
  inputTokens: z.number().int(), outputTokens: z.number().int(), estimatedUsd: z.number(),
  sandboxRuns: z.number().int(), sandboxMs: z.number().int(),
});
```

Các schema v5 (`AdvisoryDigest`, `ExposureReport`, `FrozenImpactOracle`, `RemediationPlan`, `EngagementRound`, `FinalVerification`, `ContainmentAction`, `DetectionRule`) giữ nguyên. `ecosystem` mở rộng thêm `maven`, `packagist`.

### 6.6 SQLite: bảng mới (migration tiếp theo) [Đề xuất]

`autonomy_policies` (hoặc mở rộng `remediation_policies`), `trust_reports`, `rollouts`, `rollout_steps`, `cost_records`, `bench_runs`, `audit_schedules`. Mọi bảng có `orgId`.

### 6.7 Sự kiện SSE mới

Thêm: `DEPENDENCY_UPGRADE_ATTEMPTED`, `TRUST_GATE_RESULT`, `CHANGE_CLASSIFIED`, `ROLLOUT_STARTED`, `ROLLOUT_STEP_PASSED`, `ROLLOUT_ROLLED_BACK`, `PROVISIONAL_FIX_ACTIVE`, `PROVISIONAL_FIX_CONFIRMED`, `PROVISIONAL_FIX_REVERTED`, `AGENT_THINKING_STARTED` / `_FINISHED` (cho Văn phòng 3D), `COST_RECORDED`.

### 6.8 Frontend [Đã chốt danh sách giữ / xoá]

**Giữ và làm trung tâm:**

| Màn hình | Nội dung |
| :-- | :-- |
| **Incident Command** | 4 khối v5 + **đồng hồ cửa sổ phơi nhiễm** + **Trust Report** (G1–G7) + **Rollout** (nấc, biểu đồ chỉ số stable vs candidate, nút dừng/rollback) + chi phí |
| **Incidents List** | Lọc theo nguồn A/B/C, trạng thái, target |
| **Nguồn tín hiệu** | Gộp Watchdog (OSV), lịch audit + nút Audit, Monitoring traffic/detection |
| **Policies** | Containment Playbook + Autonomy Policy (mức 2, `protectedPaths`, ngưỡng canary, `confirmWindow`) |
| **Approvals** | Duyệt trước (mức 3) + **xác nhận sau** (mức 2, có đồng hồ) + containment ngoài playbook |
| **SOC Dashboard** (`overview/`) | Incident đang mở, chặn tạm đang bật, rollout đang chạy, kết quả Bad Patch Bench gần nhất |
| **Đội phản ứng** | Thay trang Digital Workers: 7 agent cố định, model, IAM (chỉ siết), người chịu trách nhiệm, suspend |
| **Văn phòng 3D** | Xem Mục 6.9 |
| **Settings / Admin** | LLM, GitHub, kênh thông báo, trạng thái Watchdog/Gateway/Docker |

**Xoá hẳn khỏi codebase [Đã chốt]** (v5 vẫn còn trong lịch sử git):

- `features/workforce/CreateWorkerModal.tsx`, `CreateTeamModal.tsx` và luồng template (`/workers/templates`), mục "Your Teams" trên sidebar.
- `features/canvas/` và chế độ Build/Run gắn với canvas.
- `features/sessions/` (trừ `NewSecurityAuditModal.tsx`: **chuyển** sang trang Nguồn tín hiệu vì đây là lối vào Luồng B), `features/assignments/`, `features/deliverables/` (PR hiển thị trong Incident Command).
- Phần store tương ứng trong `useWorkforceStore.ts`, seed demo của các phần trên, contract/IPC chỉ phục vụ chúng.
- Backend: route tạo worker tùy ý và template. **Giữ** bảng/repository/service worker, JD, grant, `listEffectiveByWorker()` vì đội cố định chạy trên đó.

**Điều kiện trước khi xoá:** commit toàn bộ thay đổi đang dở để có thể checkout lại; xoá trong một commit riêng; `typecheck`, `lint`, `test`, `build` của cả hai project phải xanh sau khi xoá.

### 6.9 Văn phòng 3D — màn hình sống của đội SOC [Đã chốt hướng; chi tiết là Đề xuất]

- **Đội hình cố định:** 7 agent ở Mục 4.1, mỗi agent có bàn cố định. Không kéo thả, không thêm agent. Roster đọc từ backend.
- **Hành vi lấy từ sự kiện thật** (SSE `runtime_events`), không phải hoạt cảnh giả. Ánh xạ đề xuất:

  | Sự kiện | Hành vi |
  | :-- | :-- |
  | Không có incident mở | **Rảnh**: đi lại, uống cà phê, ngồi chơi |
  | `ADVISORY_RECEIVED` / `INCIDENT_OPENED` / `RUNTIME_DETECTION` | Threat Intel hoặc Triage **bật cảnh báo**, cả đội quay về bàn |
  | `AGENT_THINKING_STARTED` | Agent đó hiện **bong bóng suy nghĩ** (đang gọi LLM) |
  | Red chạy exploit/biến thể | Red "tấn công": màn hình đỏ |
  | `CONTAINMENT_ACTIVATED` | Containment Officer dựng "khiên" |
  | Blue vá | Blue gõ phím |
  | `ROUND_BYPASSED` | Blue "bị bất ngờ", vòng mới |
  | `TRUST_GATE_RESULT` | Arbiter giơ bảng pass/fail theo từng cửa |
  | `ROLLOUT_STEP_PASSED` | Thanh tiến độ canary trên tường văn phòng |
  | `ROLLOUT_ROLLED_BACK` | Đèn báo động, cả đội nhìn về Arbiter/Containment |
  | `INCIDENT_RESOLVED` | Ăn mừng, quay về trạng thái rảnh |

- **Bấm vào agent:** đang làm gì, trong incident nào, model, token đã dùng.
- Hành vi chỉ để hiển thị; không có dữ liệu nhạy cảm nào hiện trong cảnh 3D.

---

## 7. Threat Model của chính AntFlow

Giữ 8 mối đe dọa của v4.2 và #9–#16 của v5 (advisory độc, traffic độc, lạm dụng containment, Red/Blue gian lận, lạm dụng policy, rò PII, lộ token, giả mạo webhook/ingest). **Bỏ** "leo thang quyền Custom Worker" vì không còn custom worker. Thêm:

| # | Mối đe dọa | Phòng thủ |
| :-: | :-- | :-- |
| 17 | **Bản vá độc hoặc sai được tự đưa lên** (AI chèn backdoor, phá luồng tiền) | Chỉ mức 2 với thay đổi `stateless` ngoài `protectedPaths`; Cổng tin cậy G1–G7; canary nhỏ trước; tự rollback; chặn tạm vẫn bật; người xác nhận trong `confirmWindow`, không xác nhận thì tự gỡ |
| 18 | **Phân loại sai "không trạng thái"** | `ChangeClassifier` tất định, danh sách cho phép (không phải danh sách cấm), fail closed khi không chắc; không tin `changeKind` của Blue |
| 19 | **Candidate chạy code do AI viết ngoài sandbox** | Container riêng, không secret production, mạng nội bộ chỉ Gateway với tới, không egress; chỉ build từ đúng `diffSha256` đã qua cổng |
| 20 | **Rollback flapping / lạm dụng rollout để DoS** | Một rollout tại một thời điểm cho mỗi target; rollback xong không tự thử lại; số request tối thiểu mỗi nấc trước khi kết luận |
| 21 | **Đầu độc chỉ số canary** (kẻ tấn công bơm lỗi để ép rollback, hoặc che lỗi để ép promote) | So candidate với stable cùng cửa sổ; sticky theo principal; rollback chỉ quay về trạng thái an toàn đã biết (bản cũ + chặn tạm), nên ép rollback không mở lại lỗ hổng |
| 22 | **Bench bị "học vẹt"** (cổng được chỉnh để bắt đúng bench) | Bench và held-out không bao giờ vào ngữ cảnh agent; thêm bản vá dởm mới không báo trước khi demo; công bố cả tỷ lệ chặn nhầm |

### 7.1 Ma trận quyền hành động (cập nhật)

| Hành động | Ai | Điều kiện |
| :-- | :-- | :-- |
| Đọc worktree, chạy sandbox | Agent | Capability grant |
| Sửa code trong worktree finding | Blue / bước vá tất định | Finding `confirmed`; cấm sửa test có sẵn |
| Bật chặn tạm trong playbook | Control plane (Officer chỉ đề xuất) | Playbook `active` |
| **Canary + promote tạm thời** | **Rollout Controller (control plane)** | `verified` + `stateless` + AutonomyPolicy mức 2 `active` |
| **Rollback** | **Rollout Controller** tự động; người (`org_admin`) bằng nút | Vi phạm ngưỡng / hết `confirmWindow` / người yêu cầu |
| Push nhánh `antflow/fix-*` + mở Draft PR | GitHub Publisher (control plane) | Policy hợp lệ + verified + branch protection, hoặc ApprovalRequest |
| Merge PR | **Chỉ con người trên GitHub** | `hard_deny` với mọi agent và control plane |
| Deploy lên production thật của tổ chức, sửa hạ tầng thật | — | **`hard_deny`** (ngoài phạm vi; chỉ có interface adapter) |
| Đọc secret, sửa IAM/audit | — | **`hard_deny`** |

---

## 8. Target Demo

| Target | Vai trò | Trạng thái |
| :-- | :-- | :-- |
| **`minibank-mobile`** | Luồng A, C và **canary/rollback**: backend Node.js/TS ngân hàng di động (tài khoản, số dư, chuyển tiền, hạn mức, hồ sơ), dùng lodash bản có prototype pollution thật. Có offline cache chứa bản vá. Chạy sau Shield Gateway với cặp stable/candidate | Đã có fixture; thêm khối `deployment`, `businessRoutes`, Bad Patch Bench |
| `finledger-pay` | Luồng B (audit code) | Đã có |
| Bộ sinh traffic | Trộn traffic người dùng hợp lệ (đăng nhập, xem số dư, chuyển tiền) + request tấn công theo kịch bản, để đo chặn tạm, canary và rollback | **Mới** |

---

## 9. Yêu cầu Phi chức năng, Tiêu chí Nghiệm thu & Số liệu Demo

### 9.1 NFR

- **NFR-01 (Tốc độ, mục tiêu):** advisory → exposure + reachability `< 60s`; exploit xác nhận → chặn tạm `< 30s`; vi phạm ngưỡng canary → 100% traffic về stable `< 5s`. *Chỉ công bố số đo thực tế.*
- **NFR-02 (Không bản vá chưa kiểm chứng):** không rollout, PR hay ApprovalRequest nào khi Trust Report chưa pass đủ G1–G7.
- **NFR-03 (Rollback an toàn):** rollback không bao giờ gỡ chặn tạm; sau rollback, exploit gốc qua Gateway vẫn bị chặn.
- **NFR-04 (Sandbox):** giữ toàn bộ cờ cứng; `maxConcurrentSandboxes = 2`.
- **NFR-05 (Truy vết):** 100% hành động chặn tạm, rollout, rollback, publish, policy, thông báo, IAM deny có `audit_events`.
- **NFR-06 (Bí mật & PII):** không secret/PII thô trong events, thông báo, prompt, UI, cảnh 3D.
- **NFR-07 (Watchdog):** chịu lỗi mạng; nguồn lỗi không chặn nguồn khác.
- **NFR-08 (Cô lập finding):** một finding escalated/rolled back không chặn finding khác.

### 9.2 Tiêu chí nghiệm thu

1. **AC-01 (Nguồn tín hiệu):** advisory OSV cho gói trong lockfile → Incident; gói không dùng → `not_affected`; `composer.lock` / Maven dính → Incident dừng trung thực ở `unsupported_runtime`; audit theo lịch tự tạo Incident nguồn B.
2. **AC-02 (Reachability), AC-03 (Exploit & Frozen Oracle):** như v5.
3. **AC-04 (Chặn tạm):** như v5, thêm: chặn tạm giữ nguyên qua canary và rollback.
4. **AC-05 (Red ↔ Blue):** Blue không bao giờ nhận held-out (test trên context truyền vào); patch chỉ chặn payload gốc bị biến thể vượt → vòng 2; quá 3 vòng → `escalated`.
5. **AC-06 (Vá tất định):** CVE thư viện có bản vá trong cache → nâng cấp không gọi Blue (0 token cho bước vá) và qua cổng.
6. **AC-07 (Cổng tin cậy):** Bad Patch Bench: mọi bản vá dởm bị ít nhất một cửa loại, đúng cửa dự kiến; bản vá đúng không bị loại. `diffSha256` đổi sau khi chấm → bị từ chối ở mọi bước sau.
7. **AC-08 (Phân loại):** diff chạm `migrations/**` hoặc `protectedPaths` → mức 3 dù policy bật mức 2.
8. **AC-09 (Canary & Rollback):** bản vá làm tăng 5xx ở nấc 5% → rollback, `rollbackLatencyMs` được ghi, exploit vẫn bị chặn sau rollback; bản vá tốt → promote → merge PR → `resolved` và gỡ chặn tạm; hết `confirmWindow` → tự gỡ về stable.
9. **AC-10 (Merge là của người):** không đường code nào gọi API merge; `scm:pr:merge` `hard_deny`.
10. **AC-11 (Thông báo):** như v5 + sự kiện rollout.
11. **AC-12 (Luồng B không hồi quy):** audit `finledger-pay` vẫn ra 3 finding + loại 2 decoy.
12. **AC-13 (Kiểm thử xanh):** `typecheck`, `lint` (chỉ lỗi có sẵn), `test`, `build` ở `backend/` và `frontend/` đều `exit 0`, kể cả sau khi xoá phần Digital Worker.

### 9.3 Số liệu demo (đo thật, hiện trên UI) [Đã chốt: phải có số đo, không nói suông]

| # | Chỉ số | Cách đo | So với |
| :-: | :-- | :-- | :-- |
| M1 | **Cửa sổ phơi nhiễm** tách 3 mốc: tới chặn tạm, tới bản vá đã kiểm chứng, tới bản vá đang bảo vệ (promote canary) | Mốc thời gian của các sự kiện tương ứng trên Incident | 43 ngày (Verizon), 62 ngày (HackerOne); và "chờ người merge" của luồng chỉ có PR |
| M2 | **Exploit trong lúc chờ duyệt** | Bộ sinh traffic bắn exploit liên tục: tỷ lệ thành công trước chặn tạm / sau chặn tạm / sau rollback | 100% → 0% → 0% |
| M3 | **Tỷ lệ chặn nhầm của chặn tạm** | % request hợp lệ bị chặn trong lúc chặn tạm bật | Mục tiêu ~0 |
| M4 | **Cổng bắt được X/Y bản vá dởm** + cửa nào bắt + tỷ lệ bản vá đúng bị loại | Bad Patch Bench | Agent đơn lẻ "vá rồi tự kiểm" chạy trên cùng bench |
| M5 | **Tỷ lệ patch vòng 1 bị bypass** | Engagement record | Chứng minh giá trị của Red ↔ Blue |
| M6 | **Thời gian rollback** | Từ lúc vi phạm ngưỡng tới 100% traffic về stable; số người dùng (request) bị ảnh hưởng | Mục tiêu < 5s; ảnh hưởng ≤ nấc canary đầu |
| M7 | **Chi phí mỗi incident** | Token, USD ước tính, số lần chạy sandbox; tỷ lệ ca vá tất định (0 token) | Ca chỉ dùng LLM |
| M8 | **Hành động ngoài quyền** | Đếm IAM deny / hard_deny bị chạm | Mục tiêu 0 thành công |

---

## 10. Đối thủ & Giá trị

### 10.1 So sánh

| Tiêu chí | Dependency scanner | AI Autofix / Coding Agent | Progressive delivery | **AntFlow v6.0** |
| :-- | :-- | :-- | :-- | :-- |
| CVE mới → "mình có thật sự bị không?" | Theo phiên bản | — | — | **Phơi nhiễm + với tới + khai thác thật** |
| Giảm rủi ro trong lúc chờ duyệt | — | — | — | **Chặn tạm + vá tạm thời có canary** |
| Kiểm chứng bản vá bằng tấn công | — | AI tự kiểm | — | **Red ↔ Blue + bộ ẩn + Frozen Oracle + bench đo được** |
| Tự rollback khi bản vá gây hại | — | — | Có (theo chỉ số) | **Có, và rollback không mở lại lỗ hổng** |
| Quản trị AI | Không áp dụng | Quyền máy dev | Không áp dụng | **3 mức tự chủ do người ký; vùng tiền bạc luôn cần người; mọi hành động đảo ngược được** |

*Lưu ý trung thực:* bảng mô tả **nhóm** công cụ ở mức khái quát; nhận định về sản phẩm cụ thể phải kiểm chứng từ tài liệu công khai.

### 10.2 Giá trị cho 3 nhóm

- **Kỹ sư trực / AppSec:** chỉ nhận sự cố đã chứng minh, đã chặn tạm, và thường là đã có bản vá đang bảo vệ. Việc còn lại là xem bằng chứng và xác nhận.
- **CTO / CISO:** đáp ứng "lập tức kiểm soát rủi ro" của TT-77; quyền của AI do người ký theo từng vùng code, có hạn, thu hồi được; con số độ tin cậy của cánh cổng để quyết định mở rộng tự động hay không.
- **Người dùng cuối:** khoảng thời gian bị phơi nhiễm co từ tuần xuống phút.

---

## 11. Lộ trình & Hạng mục nộp thi

### 11.1 Phân pha [Đề xuất, chốt khi lập plan]

**Ràng buộc [Đã chốt]:** hạn nộp **2026-12-03**; 2 người (backend + frontend), có coding agent hỗ trợ.

- **P1 (đang làm, gần xong):** lõi Luồng A tới Exploit + Publisher + Incident Command. **Còn thiếu B9** (engagement loop + Arbiter + biến thể seeded). B9 được làm theo thiết kế v6 (Mục 3.5–3.6).
- **P1.5 — Dọn định vị:** commit thay đổi đang dở; xoá phần Digital Worker theo Mục 6.8; tạo đủ 7 agent khi tạo org; Văn phòng 3D đọc roster cố định; cập nhật `AGENTS.md`/`CLAUDE.md`.
- **P2 — Trụ cột Đáng tin + Năng lực vá:** vá tất định, ContextPack, Cổng tin cậy G1–G7, ChangeClassifier, Bad Patch Bench, cost records, Trust Report UI.
- **P3 — Trụ cột Rollback:** Shield Gateway + chặn tạm + chia traffic; `DeploymentPort.local_docker`; Rollout Controller; AutonomyPolicy; bộ sinh traffic; Rollout UI; Văn phòng 3D theo sự kiện.
- **P4 (cắt nếu trễ):** Watchdog OSV tự động + Maven/Composer; audit theo lịch; Luồng C heuristic + LLM triage; kênh thông báo ngoài.

### 11.2 Hạng mục nộp thi

Giữ 4 hạng mục MoMo Techday (hướng dẫn 1 trang A4, mã nguồn + README, slide ≤10 trang, video ≤3 phút). Khung slide:

1. Bìa
2. Bài toán: cửa sổ phơi nhiễm, kể cả lúc chờ duyệt PR; TT-77
3. Khoảng trống: AI tự chấm bài; deploy tool không biết bản vá có đúng không
4. Giải pháp: 3 trụ cột + 3 mức tự chủ
5. Đáng tin: Cổng tin cậy + **M4** (X/Y bản vá dởm)
6. Năng lực vá: tất định trước, Red ↔ Blue + **M5, M7**
7. Rollback: canary + **M6**, rollback không mở lại lỗ hổng (**M2**)
8. Human-centered: người ký luật, vùng tiền bạc luôn cần người
9. Demo: Văn phòng 3D + Incident Command + **M1**
10. Minh bạch tài sản & lộ trình

### 11.3 Tài liệu cần cập nhật theo v6.0

- `AGENTS.md`: Mục 2 (luồng), Mục 4.6–4.7 (guardrail tới Publisher/Rollout), Mục 5 (state machine Incident/Rollout), Mục 6 (ma trận quyền Mục 7.1: rollout/rollback của control plane; deploy production thật vẫn `hard_deny`), Mục 8 (checkpoint).
- `CLAUDE.md`: bỏ mô tả các feature đã xoá (`canvas`, `sessions`, `assignments`, `deliverables`, `workforce` tạo worker); cập nhật security model.
- `docs/architecture.md`: ADR mới "Đội phản ứng cố định thay cho nền tảng nhân viên số" và "Control plane được canary/rollback trên môi trường do AntFlow quản lý".
- `docs/diagrams/`: vẽ lại `pipeline.svg`, `architecture.svg`, `incident-states.svg`; thêm `rollout-states.svg`.
- `docs/plans/`: plan cho P1.5–P4.
****