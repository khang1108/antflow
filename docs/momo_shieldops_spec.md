# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v5.0 — MOMO TECHDAY)

**Tên sản phẩm:** AntFlow — *24/7 Security Response Workforce*
**Định vị cốt lõi:** Đội phản ứng an ninh mạng AI trực 24/7 cho đội ngũ sản phẩm Fintech: **canh lỗ hổng mới từ bên ngoài (CVE Watchdog)**, **canh bất thường bên trong (Runtime Monitoring)**, **chứng minh bằng exploit thật**, **chặn tạm**, rồi để **Red Team AI và Blue Team AI đấu với nhau** cho tới khi bản vá thật sự chịu được tấn công. Sau đó tự mở Draft PR theo chính sách con người đã ký trước. **Con người giữ quyết định cuối ở bước merge.**
**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)* — **An ninh mạng** (chính) & **Chống lừa đảo** (phụ: lỗi logic tiền tệ, redirect/callback, prompt injection trên AI copilot).

**Đối tượng người dùng:**

- **Trực tiếp:** Kỹ sư AppSec / DevSecOps / SRE trực ca, Tech Lead / Release Manager, CTO / CISO của tổ chức Fintech.
- **Gián tiếp:** Người dùng cuối ví điện tử & ngân hàng số. Họ được bảo vệ vì khoảng thời gian từ lúc lỗ hổng được công bố tới lúc hệ thống đã chặn và có bản vá được rút ngắn từ vài tuần xuống vài giờ.

**Phiên bản:** `v5.0` *(Pivot: từ "Kiểm định bảo mật trước phát hành" sang "Đội phản ứng 24/7 + Vòng đối kháng Red ↔ Blue")*
**Ngày cập nhật:** 2026-11-22
**Bản trước:** `v4.2` (2026-11-21) có trong lịch sử git. Toàn bộ engine v4.2 đã build (F01–F12) **được giữ lại** và trở thành Luồng B cùng các thành phần lõi của v5.0.

> **Ký hiệu trong tài liệu:**
>
> - **[Đã chốt]**: người dùng đã quyết định trực tiếp
> - **[Đề xuất]**: quyết định thiết kế do người viết đưa ra, có thể điều chỉnh.
> - **[Để người build]**: chi tiết triển khai được tự do lựa chọn trong ràng buộc đã nêu.

---

## 0. Thay đổi so với v4.2 (Tóm tắt cho người đọc nhanh)

| Hạng mục            | v4.2                                                                         | v5.0                                                                                                                                                                                                 |
| :-------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Câu chuyện          | Kiểm định bảo mật code trước release                                  | **Đội phản ứng 24/7**: CVE mới / bất thường runtime / audit code đều thành **Incident**                                                                                       |
| Nguồn kích hoạt    | Người dùng bấm "New Security Audit"                                      | **3 nguồn:** CVE Watchdog (A), Audit code (B), Runtime Monitoring (C) **[Đã chốt]**                                                                                                  |
| Kiểm chứng bản vá | Dual Oracle Pha 1 (chạy lại đúng PoC cũ); Pha 2 để "nghiên cứu sau" | **Vòng đối kháng Red ↔ Blue** (tối đa 3 vòng) + **bộ biến thể ẩn**. Pha 1 thành trọng tài mỗi vòng, Pha 2 (metamorphic) thành trung tâm **[Đã chốt]**        |
| Chặn tạm            | Không có                                                                   | **Containment** theo Playbook ký trước, tự hết hạn, rollback được **[Đã chốt]**                                                                                              |
| Mở PR                | Người duyệt từng finding → hệ thống push + mở Draft PR               | **Tự mở Draft PR theo Remediation Policy do người ký trước**; con người chặn ở **merge** (branch protection). Merge là `hard_deny` với mọi worker **[Đã chốt]** |
| Thông báo           | Chỉ trong app (SSE)                                                         | **Đa kênh:** Slack, Microsoft Teams, Jira, GitHub, In-app **[Đã chốt]**                                                                                                             |
| Worker                | 4 Core Workers                                                               | **6 vai:** Threat Intel Analyst, Red Team Operator, Blue Team Engineer, Containment Officer, Triage & Hunt Analyst, Arbiter *(+ Recon của v4.2 cho Luồng B)*                               |
| Target demo           | `finledger-pay` (+ 2 target đã hoãn)                                    | `finledger-pay` (Luồng B) + **app Mobile Banking đơn giản dùng thư viện có prototype pollution thật ở bản cũ** (Luồng A & C) **[Đã chốt]**                             |

---

## 1. Bối cảnh & Bài toán

### 1.1 Áp lực thật

1. **AI làm sụp khoảng thời gian từ lúc lỗ hổng được công bố tới lúc bị khai thác.** Cùng công cụ AI giúp nhà nghiên cứu tìm lỗi nhanh hơn cũng giúp kẻ tấn công dựng exploit nhanh hơn. Trong khi đó, quy trình phản ứng của con người vẫn tính bằng ngày hoặc tuần.
   - **HackerOne:** khối lượng lỗ hổng hợp lệ chưa được vá (*Exposure Debt*) tăng **131%** trong 2 năm; gần **70%** lãnh đạo an ninh mạng ghi nhận tốc độ tìm lỗi (có AI hỗ trợ) đang bỏ xa năng lực xác minh & sửa; thời gian xử lý trung bình **62 ngày**.
   - **Verizon DBIR:** khai thác lỗ hổng là vector xâm nhập ban đầu hàng đầu (**31%**); trung vị thời gian khắc phục lỗ hổng nghiêm trọng **43 ngày**; bên thứ ba / chuỗi cung ứng góp mặt trong **48%** vụ việc; thiệt hại trung bình một vụ ngành Tài chính **\$6.29 triệu**.
   - *Lưu ý tính trung thực:* khi pitch, mọi ví dụ "CVE tuần qua" phải dẫn **mã CVE + ngày công bố + ngày có exploit công khai** đã kiểm chứng. Không trích tên lỗ hổng chưa xác minh.
2. **Pháp lý Fintech Việt Nam — Thông tư 77/2025/TT-NHNN** *(sửa đổi TT 50/2024/TT-NHNN, hiệu lực 01/03/2026)*: đánh giá an toàn phiên bản ứng dụng tối thiểu 3 tháng/lần; khi phát hiện lỗ hổng mức **Cao/Nghiêm trọng** phải **lập tức có biện pháp chặn giao dịch hoặc kiểm soát rủi ro**. Đây là cơ sở pháp lý trực tiếp cho bước **Containment** của v5.0.
3. **Dữ liệu cá nhân — Nghị định 13/2023/NĐ-CP:** log truy cập chứa PII phải được bảo vệ, tối thiểu hóa và có thời hạn lưu.
4. **Bằng chứng học thuật Super-App & Thanh toán** *(giữ từ v4.2)*: ACM CCS (CMRF), USENIX Security (Cross-Platform Discrepant APIs in WeChat), NDSS (Show Me the Money!).

### 1.2 Khoảng trống của công cụ hiện tại

| Nhóm công cụ                                      | Làm được                             | Thiếu                                                                                                                                                                                                                        |
| :--------------------------------------------------- | :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependency scanner (Dependabot, Snyk Open Source...) | Báo CVE theo phiên bản trong lockfile | Báo hàng loạt mà không trả lời được **"code mình có thật sự với tới hàm lỗi không, có khai thác được không"**; không chặn tạm; bản nâng cấp không được kiểm chứng bằng tấn công |
| SAST (Semgrep, SonarQube)                            | Khớp mẫu tĩnh                         | Nhiều báo động giả, bỏ sót lỗi logic đa bước                                                                                                                                                                       |
| AI Autofix / Coding Agent đơn lẻ                  | Sinh patch nhanh                         | **AI tự chấm bài của chính nó:** patch thường chỉ vá đúng payload đã biết ("dán băng keo") và không ai thử phá lại                                                                                |
| AI SOC Copilot                                       | Phân loại cảnh báo runtime           | Dừng ở mức gợi ý; không nối từ cảnh báo tới exploit đã chứng minh, bản vá đã kiểm chứng và PR                                                                                                            |

### 1.3 Điểm mới của AntFlow v5.0 (3 luận điểm pitch)

1. **"Không có bằng chứng thì không báo động."** Mỗi finding phải đi qua ba lớp: phơi nhiễm (lockfile), với tới được (Security Graphify), khai thác được (exploit thật trong sandbox, do oracle tất định phán quyết). Không có lớp nào dựa trên lời tự khai của LLM.
2. **"Mỗi bản vá phải sống sót qua một AI khác đang cố phá nó."** Vòng đối kháng Red ↔ Blue có tách biệt thông tin và có **bộ biến thể ẩn** mà Blue không bao giờ thấy (giống chia train/test), chống vá cho qua đúng case đã biết.
3. **"AI làm việc 24/7, con người giữ quyền quyết định và chịu trách nhiệm."** Quyền hành động của AI (chặn tạm, mở Draft PR) đến từ **chính sách do người chịu trách nhiệm ký trước**, có hạn, thu hồi được và audit đầy đủ. Merge luôn là của con người. Mỗi worker có JD, IAM grant và `accountableHumanId`.

**Vòng khép kín "đội tấn công dạy hệ thống giám sát":** mọi exploit và biến thể mà Red Team chứng minh được đều tự động trở thành **rule phát hiện runtime** và được dùng để **truy vết ngược log lịch sử**.

---

## 2. Phạm vi & Đầu vào / Đầu ra

### 2.1 Phạm vi

| Trong phạm vi                                                                                                                                                                 | Ngoài phạm vi                                                                                   |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| Web App (React + Vite + Fastify + SQLite + Docker), chạy được cả Electron                                                                                                 | IDE/Monaco/terminal tự do                                                                        |
| **CVE Watchdog** theo dõi nguồn uy tín (OSV trước, GitHub Advisory/NVD sau) cho các gói có trong lockfile của target đã đăng ký; nhập advisory thủ công | Quét đại trà repo ngẫu nhiên trên Internet                                                 |
| **Runtime Monitoring** traffic đi qua **AntFlow Shield Gateway** đặt trước các target đã đăng ký                                                        | Giám sát hạ tầng thật của MoMo, network IDS, EDR, SIEM tổng quát                          |
| **Containment** trên Shield Gateway (chặn theo rule, tắt route, giới hạn tần suất) theo Playbook                                                                  | Sửa cấu hình WAF/CDN/firewall production thật                                                 |
| Red ↔ Blue engagement trong Docker sandbox `--network=none` cho Node.js/TS & Python                                                                                         | Tấn công bất kỳ hệ thống nào ngoài sandbox; ngôn ngữ khác báo `UNSUPPORTED_RUNTIME` |
| **Tự mở GitHub Draft PR** theo Remediation Policy; người merge                                                                                                       | Worker tự merge, push vào `main`, gộp nhiều finding vào 1 PR                               |
| Thông báo đa kênh (Slack, Teams, Jira, GitHub, In-app) qua adapter                                                                                                         | Gọi điện / SMS / pager                                                                         |
| Luồng B (audit code) giữ nguyên năng lực v4.2                                                                                                                             | Dịch ngược `.apk`/`.ipa`, emulator di động                                               |

### 2.2 Đầu vào

| Nhóm                                     | Kênh                                                                               | Ràng buộc                                                                                                                                                                                                         |
| :---------------------------------------- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Target Manifest**              | `antflow.target.json` / `POST /api/v1/security/targets`                         | Giữ các trường v4.2, **thêm** `dependencyManifests[]` (đường dẫn lockfile), `production` (upstream URL sau gateway, `invariantProbes[]`), `githubRepo`, `notificationRoutes`. Xem Mục 6.3 |
| **2. Advisory (Luồng A)**          | Watchdog tự lấy, hoặc `POST /api/v1/security/advisories` (OSV JSON)            | Zod-validate theo schema OSV tối thiểu; nội dung advisory là **dữ liệu không tin cậy** (có thể chứa prompt injection)                                                                              |
| **3. Audit (Luồng B)**             | `POST /api/v1/security/audits`                                                    | Như v4.2: `full_service` / `diff_scoped`                                                                                                                                                                       |
| **4. Traffic (Luồng C)**           | Shield Gateway ghi `traffic_events`                                               | Che PII trước khi lưu; thời hạn lưu giới hạn                                                                                                                                                                |
| **5. Chính sách con người ký** | `POST /api/v1/security/policies/remediation`, `/policies/containment`           | Ký bởi principal đã xác thực, có `expiresAt`, thu hồi được, ghi `audit_events`                                                                                                                       |
| **6. Quyết định con người**    | Approvals (chặn tạm ngoài playbook, escalation), **merge PR trên GitHub** | Backend xác thực `principalId` + `orgId`                                                                                                                                                                      |
| **7. Cấu hình kênh thông báo** | Settings → `notification_channels`                                               | Token/webhook lưu trong vault backend (`vaultCrypto.ts`), không bao giờ ra renderer                                                                                                                            |

### 2.3 Đầu ra

- **Incident** và timeline đầy đủ (SSE `runtime_events`, đã redact).
- **Exposure Report:** target nào dính, endpoint nào với tới được, chức năng nghiệp vụ nào bị đụng, cửa sổ phơi nhiễm, kết quả hunt.
- **Exploit Evidence:** request/response, kết quả Frozen Impact Oracle, trạng thái trước/sau.
- **Containment Record:** biện pháp, thời điểm bật/gỡ, ai cho phép (policy hay approval).
- **Engagement Record:** từng vòng Red ↔ Blue (patch, exploit thắng, kết quả bộ ẩn).
- **1 Draft PR cho mỗi finding** (tự mở theo policy), hoặc `.patch` khi không có policy/repo read-only.
- **Detection Rules** sinh từ exploit đã chứng minh.
- **Thông báo** qua các kênh đã cấu hình.
- **Biên bản sự cố & Biên bản TT-77.**
- `audit_events` append-only cho mọi hành động có tác động.

### 2.4 Ma trận kết thúc Incident (không bao giờ báo thành công giả)

| # | Kết thúc                                                                                      | Trạng thái Incident                         | Đầu ra                                                                                     |
| :-: | :---------------------------------------------------------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------- |
| 1 | Không target nào có gói/phiên bản bị ảnh hưởng                                        | `not_affected`                              | Ghi nhận advisory, không thông báo khẩn                                                 |
| 2 | Có dính nhưng không có đường từ entrypoint tới hàm lỗi                              | `not_reachable`                             | Exposure Report + khuyến nghị nâng cấp định kỳ (mức thấp)                           |
| 3 | Với tới được nhưng Red không khai thác được trong ngân sách                        | `not_exploitable`                           | Report + PoC đã thử; khuyến nghị nâng cấp; **không** chặn tạm                |
| 4 | Khai thác được → Red ↔ Blue hội tụ, bộ ẩn thất bại, có Remediation Policy hợp lệ | `pr_opened` → `resolved` (sau khi merge) | Draft PR + bằng chứng + rule phát hiện; gỡ chặn tạm sau khi merge                     |
| 5 | Như #4 nhưng **không có policy** / repo read-only / branch protection thiếu          | `awaiting_approval`                         | Rơi về luồng duyệt từng finding của v4.2, hoặc `.patch` + lý do trung thực        |
| 6 | Quá 3 vòng Red ↔ Blue chưa hội tụ                                                         | `escalated`                                 | Chặn tạm **giữ nguyên**; gói bằng chứng chuyển cho người chịu trách nhiệm |
| 7 | Runtime không được sandbox hỗ trợ                                                         | `unsupported_runtime`                       | Exposure + reachability, dừng trung thực ở bước khai thác                              |
| 8 | Lỗi môi trường (Docker, LLM, GitHub)                                                        | `failed`                                    | Lý do rõ ràng; chặn tạm đã bật vẫn giữ tới khi hết hạn                          |

---

## 3. Workflow

### 3.1 Pipeline chung

```
[A] CVE Watchdog ──┐
[B] Audit code ────┼──▶ Incident
[C] Runtime Alert ─┘
        │
 1. INTAKE        Threat Intel Analyst chuẩn hóa advisory → AdvisoryDigest (gói, khoảng phiên bản, hàm lỗi, loại lỗi)
        ▼
 2. EXPOSURE      (tất định) đối chiếu lockfile của mọi target → affected / not_affected
        ▼
 3. REACHABILITY  (tất định, Security Graphify) ENTRY_* → ... → lời gọi hàm lỗi?
        ▼
 4. EXPLOIT       Red Team Operator khai thác app chạy thật trong sandbox
                  → đóng băng Frozen Impact Oracle → oracle xác nhận CONFIRMED_EXPLOITABLE
        ├──▶ 4a. CONTAIN   Containment Officer chọn biện pháp trong Playbook → Shield Gateway (tự hết hạn)
        ├──▶ 4b. DETECT    sinh Detection Rule từ exploit → bật trên Gateway
        ├──▶ 4c. HUNT      quét traffic_events lịch sử bằng rule mới
        └──▶ 4d. NOTIFY    thông báo "đã xác nhận khai thác được"
        ▼
 5. ENGAGEMENT    Red ↔ Blue, vòng k = 1..3 (mỗi finding một worktree)
        ▼
 6. FINAL VERIFY  bộ biến thể ẩn + test nghiệp vụ + diff guard
        ▼
 7. PUBLISH       Remediation Policy hợp lệ → tự mở Draft PR (không policy → ApprovalRequest)
        ▼
 8. CLOSE         người merge PR → gỡ chặn tạm → biên bản sự cố → thông báo
```

- **Luồng A** đi qua đầy đủ 1 → 8.
- **Luồng B** thay bước 1–3 bằng Security Graphify + Recon (v4.2), rồi nhập vào bước 4.
- **Luồng C** thay bước 1–3 bằng **Triage** (Mục 3.5), rồi nhập vào bước 4. Red phát lại request đáng ngờ vào bản sao trong sandbox.

### 3.2 Bước 1–3: Intake → Exposure → Reachability (Luồng A)

- **Intake:** Threat Intel Analyst (LLM `fast`) đọc advisory, xuất `AdvisoryDigest`: `ecosystem`, `package`, `affectedRanges[]`, `fixedVersions[]`, `vulnerableSymbols[]` (ví dụ `merge`, `defaultsDeep`), `vulnClass` (`prototype_pollution` | `rce` | `ssrf` | ...), `severity`, `references[]`. **[Đề xuất]**
  - Advisory là dữ liệu không tin cậy: chỉ đưa vào LLM qua data boundary; digest được Zod-validate.
  - `vulnerableSymbols` do LLM trích phải được kiểm chứng tất định là **có tồn tại trong export của gói**. Không khớp thì đánh dấu `symbol_unverified`, và reachability chạy ở chế độ "mọi lời gọi tới gói" (bảo thủ hơn).
- **Exposure (tất định, 0 token):** đọc `dependencyManifests` (bắt đầu với `package-lock.json`; `requirements.txt`/`poetry.lock` sau), so phiên bản đã resolve với `affectedRanges` (semver cho npm). Một advisory × một target bị dính = **một Incident**.
- **Reachability (tất định, 0 token):** mở rộng Security Graphify:
  - Trích import của gói (`import _ from 'lodash'`, `import { merge } from 'lodash'`, `require('lodash')`, `lodash/merge`) và lời gọi tới `vulnerableSymbols`. Gắn node `SINK_VULN_DEP_CALL`.
  - Truy vấn mới `query_code_graph({ query: 'dependency_reachability', filter: { package, symbols } })` trả các đường `ENTRY_* → ... → SINK_VULN_DEP_CALL` kèm `GUARDED_BY`.
  - Không có đường thì kết thúc `not_reachable`.

### 3.3 Bước 4: Exploit & Frozen Impact Oracle

- Red Team Operator (LLM `strong`) nhận: digest, đường reachability, lát code liên quan, Skill Pack theo `vulnClass`. Red viết exploit chạy vào **app khởi động thật** (`full_boot`) trong sandbox `--network=none`.
- **Frozen Impact Oracle [Đề xuất, then chốt của tính toàn vẹn]:** ở lần xác nhận đầu tiên, Red phải nộp riêng một **impact check**: script tất định chỉ đọc trạng thái app (ví dụ: `GET /me/limits` trả `dailyTransferLimit > policyMax`, hoặc `Object.prototype.isAdmin === true` qua probe nội bộ của sandbox, hoặc số dư âm).
  - Backend chạy impact check trên app **sạch** (phải `false`) và **sau exploit** (phải `true`). Đạt cả hai thì `CONFIRMED_EXPLOITABLE`.
  - Impact check được **băm SHA-256 và đóng băng**. Mọi vòng sau, mọi biến thể đều được chấm bằng đúng impact check này. **Red không thể đổi định nghĩa "thắng", Blue không thể đổi định nghĩa "an toàn".**
  - Impact check bị review tất định: chỉ được gọi HTTP tới app trong sandbox, không được ghi.
- Không khai thác được trong ngân sách (bước tool + thời gian) thì kết thúc `not_exploitable`.

### 3.4 Bước 4a–4d: Contain, Detect, Hunt, Notify

**4a. Containment [Đã chốt có; chi tiết là Đề xuất]**

- Containment Officer (LLM `fast`) chỉ được **chọn** trong `ContainmentPlaybook` mà người chịu trách nhiệm đã ký cho target đó. Ba loại biện pháp:
  - `block_signature`: chặn request khớp Detection Rule.
  - `disable_route`: tắt `METHOD /path`, trả 503 kèm message thân thiện.
  - `rate_limit`: giới hạn theo IP/user cho route.
- Mỗi playbook entry gồm: loại biện pháp, phạm vi route được phép, `maxTtl` (ví dụ 2h), có cần gia hạn thủ công không.
- Biện pháp **ngoài playbook** → tạo `ApprovalRequest` loại `containment_out_of_playbook`.
- Mọi biện pháp có `expiresAt`, **tự gỡ khi hết hạn**, rollback được, ghi `audit_events`. Biện pháp được giữ suốt vòng Red ↔ Blue, **chỉ gỡ sau khi PR được merge** (hoặc khi người gỡ thủ công / hết hạn). Nếu escalated thì giữ nguyên và thông báo trước khi hết hạn.
- **Ranh giới an toàn:** containment **chỉ tác động lên Shield Gateway của AntFlow**. Rule `no-destructive-or-prod-mutations` (`hard_deny`) giữ nguyên; containment không phải là "sửa production" mà là cấu hình điểm chặn do AntFlow sở hữu, trong khuôn khổ con người ký trước.

**4b. Detect:** từ mỗi exploit/biến thể **thắng**, backend sinh tất định một `DetectionRule` loại `signature` (method + route pattern + đặc trưng payload, ví dụ đường dẫn key JSON chứa `__proto__` hoặc `constructor.prototype`). Rule được bật ở chế độ `alert` (luôn) và `block` (nếu containment chọn `block_signature`).

**4c. Hunt:** chạy rule mới trên `traffic_events` lịch sử trong thời hạn lưu → `HuntResult` (số lần khớp, thời điểm đầu/cuối, nguồn đã ẩn danh). **Hunt tìm thấy khớp trước thời điểm công bố/xác nhận** → nâng mức Incident và thông báo riêng: "có dấu hiệu đã bị khai thác".

**4d. Notify:** xem Mục 3.8.

### 3.5 Luồng C: Runtime Monitoring & Triage

- **Shield Gateway** (reverse proxy đặt trước `production.upstreamUrl` của target) vừa là **cảm biến** vừa là **điểm chặn** **[Đề xuất]**:
  - Ghi `traffic_events`: thời điểm, method, route đã chuẩn hóa, status, latency, principal ẩn danh (HMAC), IP đã cắt bớt, **body đã che PII** (giữ cấu trúc key, che giá trị nhạy cảm).
  - Áp rule `block` / `disable_route` / `rate_limit` đang hoạt động.
- **Phát hiện 3 lớp (rẻ trước, đắt sau):**
  1. **Signature:** rule sinh từ Red Team (4b) + bộ rule nền cho các vulnClass phổ biến.
  2. **Heuristic tất định:** tăng đột biến tần suất, chuỗi 401/403, phân bố status bất thường, và **vi phạm bất biến nghiệp vụ** đo qua `invariantProbes` read-only khai báo trong manifest (ví dụ: không tài khoản nào có số dư âm, không hạn mức nào vượt trần chính sách).
  3. **LLM triage theo cụm:** chỉ khi heuristic/signature gom được một cụm bất thường. Payload đi vào LLM qua data boundary (chống prompt injection qua traffic).
- **Detection** → Triage & Hunt Analyst:
  - Khớp finding/CVE đã biết → gắn vào Incident hiện có (cập nhật hunt, có thể nâng containment).
  - Mẫu lạ → mở Incident nguồn C. Red phát lại các request đáng ngờ (đã thay dữ liệu cá nhân bằng dữ liệu sandbox tổng hợp) vào bản sao app trong sandbox để xác nhận, rồi nhập bước 4.
- **Phạm vi trung thực:** Luồng C giám sát **traffic qua Shield Gateway của target đã đăng ký**, không phải hạ tầng production thật.

### 3.6 Bước 5–6: Red ↔ Blue Engagement [Đã chốt]

Mỗi finding `V_i` có worktree riêng `antflow/fix-<incidentShort>-<findingId>` (tái dụng cơ chế 1-Finding-1-Worktree của F12).

```
round k (1..3):
  BLUE  nhận: finding, Frozen Impact Oracle, PoC gốc, các exploit THẮNG ở vòng trước (không bao giờ thấy bộ ẩn)
        → RemediationPlan (hướng: dependency_upgrade | code_mitigation | both; file sẽ sửa; rủi ro)
        → patch trong worktree + regression test mới (cấm sửa test có sẵn)
  ARBITER Pha 1: PoC gốc RED→GREEN, testCommand PASS, diff guard   ── fail → Blue sửa trong cùng vòng (tối đa 3 lần thử/vòng, như F12)
  RED   nhận: code đã vá (grey-box), KHÔNG nhận lập luận của Blue
        → sinh biến thể mới (LLM) + chạy bộ biến thể seeded công khai
  ARBITER chấm từng biến thể bằng Frozen Impact Oracle
        ├─ có biến thể thắng → round_bypassed, gửi exploit thắng cho Blue, k+1
        └─ không biến thể nào thắng → round_held → FINAL VERIFY
k > 3 → escalated (giữ chặn tạm, chuyển con người)

FINAL VERIFY:
  ARBITER chạy BỘ ẨN (seeded held-out + biến thể do một lần gọi Red độc lập sinh ra, lưu kín)
        ├─ tất cả thất bại + testCommand PASS → verified → PUBLISH
        └─ có biến thể ẩn thắng → tính là round_bypassed (nếu còn vòng; biến thể đó chuyển sang tập "đã lộ")
```

**Nguyên tắc [Đã chốt]:**

- **Không bên nào tự chấm điểm.** Mọi phán quyết thuộc về Arbiter (tất định) và Frozen Impact Oracle.
- **Tách biệt thông tin:** Red không đọc RemediationPlan hay lập luận của Blue. Blue chỉ nhận exploit đã thắng.
- **Bộ biến thể = LLM sinh + bộ seeded viết sẵn làm sàn tối thiểu.** Bộ seeded theo `vulnClass`, nằm trong `security-engine/variants/<vulnClass>/`, chia `public` (Red dùng trong vòng) và `held_out` (chỉ Arbiter dùng ở Final Verify).
- **Tối đa 3 vòng.**

**Ràng buộc kỹ thuật:**

- Sandbox `--network=none` nên **không `npm install` từ registry**. Hướng `dependency_upgrade` chỉ được chọn phiên bản có trong **offline package cache** của target (ví dụ thư mục `vendor/` hoặc npm cache mount read-only đã chuẩn bị). Không có bản vá trong cache → Blue buộc đi hướng `code_mitigation`. **[Để người build: cơ chế cache cụ thể]**
- Ngân sách mỗi vòng: giữ `stepCountIs` và timeout như `DAG_LIMITS`. Tổng thời gian engagement mỗi finding có trần (đề xuất 10 phút).

### 3.7 Bước 7: Publish theo Remediation Policy [Đã chốt (2)]

- **RemediationPolicy** do người chịu trách nhiệm ký cho từng target/repo: `targetId`, `githubRepo`, `allowedAction = 'open_draft_pr'` (chỉ Draft), `branchPrefix = 'antflow/fix-'`, `requiredChecks` (mặc định: Pha 1 + engagement held + bộ ẩn), `expiresAt`, `revokedAt?`, `signedBy`.
- **Ai push và mở PR:** **GitHub Publisher tất định của control plane**, không phải worker. Worker không bao giờ giữ `scm:*`. Như vậy IAM của worker không đổi: `scm:branch:push` / `scm:pr:create` vẫn thuộc `APPROVAL_CEILING_ACTIONS` với worker.
- **Điều kiện tự mở PR (tất cả phải đúng, kiểm tra tại thời điểm publish):**
  1. Policy `active` (chưa hết hạn, chưa thu hồi) và phủ đúng target/repo.
  2. Finding đã `verified` (Final Verify pass) với đúng `diffSha256` hiện hành của worktree (chống TOCTOU).
  3. **Repo có branch protection bắt buộc review trên base branch.** Backend kiểm tra qua GitHub API; thiếu thì **fail closed** → rơi về `ApprovalRequest` + lý do.
  4. Idempotency: `pr:${incidentId}:${findingId}:${diffSha256}`.
- `actionFingerprint = SHA256("auto_draft_pr:" + policyId + ":" + incidentId + ":" + findingId + ":" + diffSha256)` được ghi vào `audit_events` và thân PR.
- **Không có policy** → hành vi v4.2: `ApprovalRequest` per finding (`pending → approved → consumed`), duyệt xong mới publish.
- **Merge:** `hard_deny` với mọi worker và với control plane. Chỉ con người merge trên GitHub. Webhook/polling trạng thái PR → khi `merged` thì Incident `resolved`, gỡ containment.
- **Thân PR** gồm: CVE/digest, Exposure & Reachability, exploit + Frozen Impact Oracle, timeline Red ↔ Blue (kể cả patch bị bypass), kết quả bộ ẩn, regression test, TT-77 mapping, link về Incident Command.

### 3.8 Thông báo đa kênh [Đã chốt kênh; kiến trúc là Đề xuất]

- **Cổng `NotificationChannel`** với adapter: `slack` (incoming webhook / bot), `teams` (incoming webhook), `jira` (tạo/cập nhật issue), `github` (issue/comment trên repo), `in_app`.
- **Người gửi là control plane** (tất định, khi Incident chuyển trạng thái), **không phải worker**. Ghi chú: "gửi tin ra ngoài" vẫn là `approval_ceiling` với worker; v5.0 không cấp quyền đó cho worker.
- **Sự kiện kích hoạt:** `exploit_confirmed`, `containment_activated`, `containment_expiring`, `hunt_hit_before_disclosure`, `escalated`, `pr_opened`, `awaiting_approval`, `resolved`, `failed`.
- **Outbox pattern:** ghi `notification_outbox` trong cùng transaction với chuyển trạng thái, worker nền gửi với retry/backoff, idempotency theo `(incidentId, eventKind, channelId)`.
- Nội dung đi qua `SecretRedactor`, không chứa payload exploit thô, chỉ tóm tắt + deep link `.../incidents/:id`.
- Định tuyến: `notificationRoutes` trong manifest (target → kênh theo mức độ).
- **[Đề xuất phạm vi build]:** thiết kế đủ 5 adapter; bản hackathon làm thật `in_app` + 1–2 kênh ngoài. Chốt khi lập plan.

### 3.9 CVE Watchdog [Đã chốt có watchdog; chi tiết là Đề xuất]

- Lịch quét mặc định 15 phút (cấu hình được). Nguồn ưu tiên:
  1. **OSV** (`api.osv.dev`, không cần key, query theo `(ecosystem, package, version)` lấy từ lockfile).
  2. **GitHub Advisory Database** (cần token, tùy chọn).
  3. **NVD** (tùy chọn).
- Egress chỉ tới **allowlist hostname** cố định, HTTPS, timeout, giới hạn kích thước, chống SSRF (tái dụng guard của `targetRegistry`). Chạy từ backend, **không bao giờ từ sandbox**.
- Khử trùng lặp theo `advisoryId` + alias (CVE/GHSA). Advisory mới trúng target → tạo Incident nguồn A.
- **Nhập thủ công** (`POST /advisories`) dùng chung pipeline, phục vụ cả demo lẫn trường hợp advisory nội bộ.

---

## 4. Đội ngũ Nhân sự Số & IAM

### 4.1 Sáu vai lõi (+ Recon v4.2) [Đề xuất]

| Worker                                                        | Model                                                  | Nhiệm vụ                                                                                | IAM (ALLOW / DENY nổi bật)                                                                               | Đầu ra                                        |
| :------------------------------------------------------------ | :----------------------------------------------------- | :---------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------------------- |
| **Threat Intel Analyst**                                | `fast`                                               | Chuẩn hóa advisory thành digest                                                        | ALLOW: `intel:advisory:read`. DENY: sandbox, worktree, scm                                               | `AdvisoryDigest`                              |
| **Red Team Operator** *(mở rộng Red-Team Verifier)* | `strong`                                             | Exploit đầu tiên + impact check; biến thể mỗi vòng; phát lại traffic đáng ngờ | ALLOW: `workspace:files:read`, `sandbox:exec:run`. DENY: `workspace:worktree:write`, scm, governance | `VerificationArtifact`, `VariantBatch`      |
| **Blue Team Engineer** *(mở rộng Patch Engineer)*   | `strong`                                             | RemediationPlan + patch + regression test                                                 | ALLOW: `workspace:files:read`, `workspace:worktree:write`, `sandbox:exec:run`. DENY: scm, governance | `RemediationPlan`, `PatchArtifact`          |
| **Containment Officer**                                 | `fast`                                               | Chọn biện pháp trong playbook                                                          | ALLOW: `containment:action:propose`. DENY: mọi thứ khác                                               | `ContainmentProposal`                         |
| **Triage & Hunt Analyst**                               | `fast`                                               | Phân loại cụm bất thường, đối chiếu finding/CVE, đọc kết quả hunt            | ALLOW: `monitoring:traffic:read` (đã che PII). DENY: sandbox, worktree, scm                            | `TriageVerdict`                               |
| **Arbiter** *(thay Security Gatekeeper)*              | Tất định (+ `fast` chỉ để tóm tắt văn bản) | Pha 1, chấm biến thể, Final Verify, gọi Publisher                                     | ALLOW: `sandbox:exec:run`, `governance:approval:request`. Không giữ scm                              | `EngagementVerdict`, `ApprovalGateArtifact` |
| **Recon & Threat Modeler** *(v4.2, Luồng B)*         | `fast`                                               | Như v4.2                                                                                 | Như v4.2                                                                                                  | `ThreatModelArtifact`                         |

- Mỗi worker là `DigitalWorker` thật (JD phiên bản hóa, `accountableHumanId`, capability grants), tuân thủ worker-first và `listEffectiveByWorker()`.
- Custom Workers & 3 template của v4.2 giữ nguyên.

### 4.2 Capability mới cần thêm vào `workers.capabilities.ts` [Đề xuất]

| Capability                     | Mặc định          | Ghi chú                                                                     |
| :----------------------------- | :------------------- | :--------------------------------------------------------------------------- |
| `intel:advisory:read`        | allow                | Đọc advisory đã lưu (không gọi mạng)                                 |
| `monitoring:traffic:read`    | allow                | Chỉ trả dữ liệu đã che PII                                             |
| `containment:action:propose` | allow                | **Chỉ đề xuất**; control plane đối chiếu playbook rồi mới áp |
| `containment:action:apply`   | `approval_ceiling` | Không worker nào giữ; control plane áp theo playbook/approval            |
| `scm:pr:merge`               | `hard_deny`        | Thêm tường minh                                                           |

### 4.3 Công cụ (ACI): từ 7 lên 10 [Đề xuất, thay đổi quyết định đã khóa]

Giữ 7 tool của v4.2. Thêm 3 tool:

| # | Tool                    | Đầu vào                                                                      | Kết quả                                                                     | IAM                            |
| :-: | :---------------------- | :------------------------------------------------------------------------------ | :---------------------------------------------------------------------------- | :----------------------------- |
| 8 | `query_traffic`       | `incidentId?`, `route?`, `ruleId?`, `timeRange`, `limit<=200`         | Traffic events đã che PII                                                   | `monitoring:traffic:read`    |
| 9 | `propose_containment` | `incidentId`, `playbookEntryId`, `routeScope`, `ttlMinutes`             | `{ proposalId, status: 'applied' \| 'needs_approval' \| 'rejected', reason }` | `containment:action:propose` |
| 10 | `submit_variants`     | `findingId`, `round`, `variants[]` (mỗi biến thể là script + mô tả) | `{ batchId, accepted, rejected[] }` (Arbiter chấm sau)                     | `sandbox:exec:run`           |

- `submit_approval_gate` (tool 7) **đổi nghĩa**: Arbiter nộp kết quả Final Verify, backend tự quyết publish theo policy hoặc tạo ApprovalRequest. Worker vẫn không thể tự duyệt.
- `query_code_graph` thêm `query: 'dependency_reachability'`.

---

## 5. Mô hình Domain & State Machines

### 5.1 Chuỗi thực thể

```
Organization
 ├─ RegisteredTarget ── RemediationPolicy, ContainmentPlaybook, NotificationRoute
 ├─ SecurityAdvisory ──▶ SecurityIncident (source: cve | audit | runtime; 1 advisory × 1 target)
 │                         ├─ Assignment (owner = accountableHumanId) ─▶ WorkSession ─▶ RuntimeEvent(s)
 │                         ├─ Finding ─▶ Engagement ─▶ EngagementRound[1..3] ─▶ VariantResult(s)
 │                         ├─ ContainmentAction(s)
 │                         ├─ DetectionRule(s) ─▶ Detection(s) / HuntResult
 │                         ├─ ApprovalRequest(s)   (khi không có policy, hoặc containment ngoài playbook)
 │                         ├─ WorkArtifact(s)      (digest, exposure, verification, plan, patch, pr, reports)
 │                         ├─ NotificationOutbox
 │                         └─ AuditEvent(s)
 └─ TrafficEvent(s) (theo target, thời hạn lưu giới hạn)
```

Chuỗi gốc của AGENTS.md (`DigitalWorker → Assignment → WorkSession → RuntimeEvent / ApprovalRequest / WorkArtifact / AuditEvent`) **giữ nguyên**. Incident là aggregate điều phối mới, gắn đúng 1 Assignment.

### 5.2 State machines (backend-enforced)

**SecurityIncident [Đề xuất]**

```
received → triaging
triaging → not_affected | not_reachable | unsupported_runtime            (đóng)
triaging → exploiting
exploiting → not_exploitable                                             (đóng)
exploiting → contained_remediating        (≥1 finding CONFIRMED; containment có thể đang bật)
contained_remediating → escalated         (mọi finding chưa verified đã quá 3 vòng)
contained_remediating → awaiting_approval (có finding verified, không có policy hợp lệ)
contained_remediating → pr_opened         (mọi finding verified đã được publish)
awaiting_approval → pr_opened | escalated
pr_opened → resolved                      (mọi PR merged)
pr_opened → escalated                     (PR bị đóng không merge)
escalated → contained_remediating         (con người yêu cầu chạy lại)
escalated → resolved                      (con người đóng thủ công, bắt buộc lý do)
* → failed | cancelled
```

**Finding:** `confirmed → engaging → verified → published → merged`; nhánh `escalated`, `rejected`.

**EngagementRound:** `blue_patching → oracle_check → red_reattack → bypassed | held`; `oracle_check → blue_patching` (thử lại trong vòng, ≤3).

**ContainmentAction:** `proposed → active → lifted | expired`; `proposed → pending_approval → active | rejected`.

**RemediationPolicy / ContainmentPlaybook:** `active → expired | revoked`.

**WorkSession / Assignment / ApprovalRequest:** giữ nguyên AGENTS.md Mục 5.

---

## 6. Kiến trúc Kỹ thuật

### 6.1 Sơ đồ tổng thể

```mermaid
flowchart TD
  subgraph EXT["Bên ngoài"]
    OSV["OSV / GHSA / NVD"]
    GH["GitHub (Draft PR, branch protection, merge)"]
    CH["Slack / Teams / Jira / GitHub Issues"]
    USERS["Traffic người dùng"]
  end

  subgraph PLANE["AntFlow Control Plane (Fastify)"]
    WD["CVE Watchdog (scheduler, egress allowlist)"]
    INC["Incident Orchestrator (state machines)"]
    ENG["Engagement Loop (Red ↔ Blue)"]
    ARB["Arbiter (Phase 1 + Frozen Impact Oracle + Hidden Set)"]
    PUB["GitHub Publisher (RemediationPolicy check)"]
    CONT["Containment Service (Playbook check)"]
    MON["Monitoring (ingest, rules, heuristics, hunt)"]
    NOTI["Notification Outbox + Adapters"]
    GRAPH["Security Graphify (+ dependency_reachability)"]
    IAM["IAM Kernel (listEffectiveByWorker) + SecretRedactor + PathContainment"]
    DB[("SQLite (Drizzle)")]
    SSE["SSE runtime_events"]
  end

  subgraph WORK["Digital Workers (Vercel AI SDK, Bedrock)"]
    TI["Threat Intel"]
    RED["Red Team"]
    BLUE["Blue Team"]
    CO["Containment Officer"]
    TH["Triage & Hunt"]
  end

  SB["Docker Sandbox (--network=none, worktree per finding)"]
  GW["AntFlow Shield Gateway (sensor + enforcement)"]
  APP["Target app (production-like)"]

  OSV --> WD --> INC
  USERS --> GW --> APP
  GW -- traffic_events --> MON --> INC
  CONT -- rules --> GW
  INC --> TI & RED & CO & TH
  INC --> ENG --> RED & BLUE
  RED & BLUE --> IAM --> SB
  ENG --> ARB --> SB
  ARB --> PUB --> GH
  GH -- merged webhook/poll --> INC
  INC --> NOTI --> CH
  INC --> SSE --> UI["Frontend"]
  INC & MON & CONT & PUB --> DB
  RED & BLUE & TI & TH --> GRAPH
```

### 6.2 Backend — module & file [Đề xuất]

| Đường dẫn                                                                                                              | Trách nhiệm                                                                                                                                                                                     | Trạng thái |
| :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------- |
| `modules/incidents/` (`incidents.schemas.ts`, `.service.ts`, `.repository.ts`, `.stateMachine.ts`, `.test.ts`) | Aggregate Incident/Finding/Engagement, chuyển trạng thái, gắn Assignment/WorkSession                                                                                                          | Mới         |
| `modules/policies/`                                                                                                      | RemediationPolicy & ContainmentPlaybook: ký, hết hạn, thu hồi                                                                                                                                 | Mới         |
| `modules/containment/`                                                                                                   | Đối chiếu playbook, áp/gỡ/hết hạn, đẩy rule xuống Gateway                                                                                                                               | Mới         |
| `modules/monitoring/`                                                                                                    | Ingest traffic, redaction PII, rule engine, heuristic, hunt, gom cụm                                                                                                                             | Mới         |
| `modules/notifications/`                                                                                                 | Outbox, dispatcher, adapter `slack`/`teams`/`jira`/`github`/`in_app`                                                                                                                    | Mới         |
| `modules/integrations/`                                                                                                  | GitHub installation & LLM provider config (đã có), thêm Publisher + kiểm tra branch protection + theo dõi PR merged                                                                         | Mở rộng    |
| `security-engine/intel/`                                                                                                 | Schema OSV, `AdvisoryDigest`, lockfile parser (npm trước), semver matcher, Watchdog client                                                                                                    | Mới         |
| `security-engine/code-graph/`                                                                                            | Trích import/call của gói, `SINK_VULN_DEP_CALL`, `dependency_reachability`                                                                                                                 | Mở rộng    |
| `security-engine/workforce/engagementLoop.ts`                                                                            | Điều phối Red ↔ Blue, tách biệt thông tin, giới hạn vòng; tái dụng `runDualOraclePhase1`                                                                                            | Mới         |
| `security-engine/workforce/arbiter.ts`                                                                                   | Frozen Impact Oracle, chấm biến thể, Final Verify                                                                                                                                              | Mới         |
| `security-engine/variants/<vulnClass>/{public,held_out}/`                                                                | Bộ biến thể seeded                                                                                                                                                                             | Mới         |
| `security-engine/workforce/workerProfiles.ts`                                                                            | Thêm profile cho 6 vai                                                                                                                                                                           | Mở rộng    |
| `security-engine/tools/tools.ts`                                                                                         | Thêm tool 8–10, đổi nghĩa tool 7                                                                                                                                                             | Mở rộng    |
| `security-engine/workforce/dagCompiler.ts`                                                                               | Guardrail #4 thành: đường tới Publisher phải qua `dual_oracle` **và** `engagement_verified` **và** (`human_approval_gate` **hoặc** `remediation_policy_check`) | Sửa         |
| `gateway/` (process riêng)                                                                                              | Shield Gateway: reverse proxy, ghi traffic, áp rule                                                                                                                                              | Mới         |
| `jobs/`                                                                                                                  | Hàng đợi trong process, scheduler (watchdog, hết hạn containment, outbox dispatcher, theo dõi PR), semaphore sandbox = 2                                                                    | Mới         |
| `api/v1/security.routes.ts`                                                                                              | Routes Mục 6.4                                                                                                                                                                                   | Mới         |

**Shield Gateway:** chạy **process riêng** để traffic không đè lên control plane. **[Đề xuất]** Gateway nhận rule qua endpoint nội bộ có xác thực (pull định kỳ hoặc push) và gửi `traffic_events` theo lô qua endpoint ingest nội bộ có token. **[Để người build: pull hay push, cách đồng bộ với SQLite WAL]**

### 6.3 Mở rộng `antflow.target.json`

```typescript
const TargetManifestSchema = z.object({
  // ... các trường v4.2 giữ nguyên (targetId, displayName, repoRef, baseBranch, runtime, defaultSkillPacks)
  // ownerPrincipalId KHÔNG nằm trong file manifest (file không đáng tin): gán khi đăng ký target qua API,
  // lưu ở bảng security_targets; là accountableHumanId mặc định cho Incident do Watchdog/Monitoring tự tạo.
  githubRepo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),        // thay githubSandboxRepo
  dependencyManifests: z.array(z.object({
    ecosystem: z.enum(['npm', 'pypi']),
    lockfilePath: z.string(),                                            // qua pathContainment
  })).default([]),
  offlinePackageCache: z.string().optional(),                            // cho dependency_upgrade trong sandbox
  production: z.object({
    upstreamUrl: z.string().url(),                                       // app sau Shield Gateway
    gatewayListenPort: z.number().int(),
    invariantProbes: z.array(z.object({
      id: z.string(),
      description: z.string(),
      method: z.literal('GET'),
      path: z.string(),
      expect: z.object({ jsonPath: z.string(), op: z.enum(['eq', 'lte', 'gte', 'empty']), value: z.unknown() }),
    })).default([]),
  }).optional(),
  notificationRoutes: z.array(z.object({
    minSeverity: z.enum(['MEDIUM', 'HIGH', 'CRITICAL']),
    channelIds: z.array(z.string()),
  })).default([]),
});
```

### 6.4 REST API `/api/v1/security/*` [Đề xuất]

| Method & Path                                                                                      | Mục đích                                                                             |
| :------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `GET/POST /targets`, `GET /targets/:id`                                                        | Registered targets (v4.2)                                                               |
| `POST /audits`                                                                                   | Luồng B (v4.2), tạo Incident nguồn `audit`                                         |
| `GET /advisories`, `POST /advisories`                                                          | Danh sách advisory đã nhận; nhập tay (OSV JSON)                                    |
| `GET /watchdog/status`                                                                           | Lần quét gần nhất, nguồn, lỗi                                                     |
| `GET /incidents?status=&source=&targetId=`                                                       | Danh sách Incident                                                                     |
| `GET /incidents/:id`                                                                             | Chi tiết (digest, exposure, reachability, findings, containment, engagement, PR, hunt) |
| `GET /incidents/:id/events?cursor=N`                                                             | SSE                                                                                     |
| `POST /incidents/:id/rerun` · `POST /incidents/:id/close`                                     | Con người chạy lại sau escalation / đóng thủ công (bắt buộc lý do)           |
| `GET/POST /policies/remediation`, `POST /policies/remediation/:id/revoke`                      | Remediation Policy                                                                      |
| `GET/POST /policies/containment`, `POST /policies/containment/:id/revoke`                      | Containment Playbook                                                                    |
| `GET /containment?active=true`, `POST /containment/:id/lift`, `POST /containment/:id/extend` | Biện pháp chặn tạm                                                                  |
| `GET /monitoring/traffic`, `GET /monitoring/detections`, `GET /monitoring/rules`             | Monitoring                                                                              |
| `GET /approvals`, `POST /approvals/:id/decision`                                               | Approvals (PR khi không có policy; containment ngoài playbook)                       |
| `GET/POST /notifications/channels`, `POST /notifications/channels/:id/test`                    | Kênh thông báo (secret write-only)                                                   |
| `POST /internal/gateway/ingest`, `GET /internal/gateway/rules`                                 | Chỉ cho Shield Gateway, token riêng, không mở ra ngoài                             |
| `POST /internal/github/webhook`                                                                  | Trạng thái PR (verify chữ ký webhook); fallback polling                             |

Tất cả route (trừ `/internal/*`) đều qua `authGuard`, scope theo `orgId`, Zod-validate.

### 6.5 Hợp đồng dữ liệu mới (Zod, rút gọn) [Đề xuất]

```typescript
const AdvisoryDigestSchema = z.object({
  advisoryId: z.string(), aliases: z.array(z.string()),
  ecosystem: z.enum(['npm', 'pypi']), package: z.string(),
  affectedRanges: z.array(z.string()).min(1), fixedVersions: z.array(z.string()),
  vulnerableSymbols: z.array(z.string()), symbolsVerified: z.boolean(),
  vulnClass: z.enum(['prototype_pollution', 'rce', 'ssrf', 'path_traversal', 'injection', 'auth_bypass', 'other']),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']), cvss: z.number().min(0).max(10).optional(),
  publishedAt: z.string().datetime(), summary: z.string().max(2000),
});

const ExposureReportSchema = z.object({
  incidentId: z.string(), targetId: z.string(),
  resolvedVersion: z.string(), lockfilePath: z.string(),
  reachablePaths: z.array(z.object({ entrypoint: z.string(), guards: z.array(z.string()), callSite: z.string(), filesInPath: z.array(z.string()) })),
  businessFunctions: z.array(z.string()),            // từ tên route/handler, ví dụ "transfer", "profile"
  exposureSince: z.string().datetime().optional(),   // từ git log của lockfile
});

const FrozenImpactOracleSchema = z.object({
  findingId: z.string(), script: z.string(), scriptSha256: z.string().regex(/^[a-f0-9]{64}$/),
  cleanResult: z.literal(false), exploitedResult: z.literal(true), frozenAt: z.string().datetime(),
});

const RemediationPlanSchema = z.object({
  findingId: z.string(), round: z.number().int().min(1).max(3),
  strategy: z.enum(['dependency_upgrade', 'code_mitigation', 'both']),
  targetVersion: z.string().optional(), filesToChange: z.array(z.string()), risks: z.array(z.string()),
});

const EngagementRoundSchema = z.object({
  findingId: z.string(), round: z.number().int().min(1).max(3),
  status: z.enum(['blue_patching', 'oracle_check', 'red_reattack', 'bypassed', 'held']),
  patchDiffSha256: z.string().optional(), phase1Passed: z.boolean().optional(),
  variantsTried: z.number().int(), winningVariantIds: z.array(z.string()),
});

const FinalVerificationSchema = z.object({
  findingId: z.string(), diffSha256: z.string(),
  hiddenVariantsTried: z.number().int().positive(), hiddenVariantsWon: z.literal(0),
  testCommandPassed: z.literal(true), existingTestsUnmodified: z.literal(true),
});

const ContainmentActionSchema = z.object({
  id: z.string(), incidentId: z.string(), targetId: z.string(),
  kind: z.enum(['block_signature', 'disable_route', 'rate_limit']),
  routeScope: z.string(), ruleId: z.string().optional(),
  authorizedBy: z.discriminatedUnion('type', [
    z.object({ type: z.literal('playbook'), playbookEntryId: z.string() }),
    z.object({ type: z.literal('approval'), approvalRequestId: z.string() }),
  ]),
  status: z.enum(['proposed', 'pending_approval', 'active', 'lifted', 'expired', 'rejected']),
  activatedAt: z.string().datetime().optional(), expiresAt: z.string().datetime(),
});

const DetectionRuleSchema = z.object({
  id: z.string(), targetId: z.string(), origin: z.enum(['red_team_exploit', 'baseline', 'heuristic']),
  sourceFindingId: z.string().optional(), mode: z.enum(['alert', 'block']),
  match: z.object({ method: z.string().optional(), routePattern: z.string(), jsonKeyPathPatterns: z.array(z.string()).default([]), bodyRegex: z.string().max(256).optional() }),
});
```

Các schema v4.2 (`ThreatModelArtifact`, `VerificationArtifact`, `PatchArtifact`, `AdvisoryReviewArtifact`, `CompiledDagSnapshot`) giữ nguyên. `ApprovalGateArtifact` thêm `publishMode: 'auto_policy' | 'human_approval' | 'patch_export'` và `policyId?`.

### 6.6 SQLite: bảng mới (migration `0008+`) [Đề xuất]

`security_targets` *(nếu chưa persist)*, `security_advisories`, `security_incidents`, `security_findings`, `engagement_rounds`, `variant_results`, `remediation_policies`, `containment_playbooks`, `containment_actions`, `detection_rules`, `detections`, `traffic_events` *(có cột `expiresAt`, job dọn theo thời hạn lưu)*, `notification_channels` *(secret mã hóa bằng `vaultCrypto`)*, `notification_outbox`.

Tái dụng: `digital_workers`, `job_description_versions`, `worker_capability_grants`, `assignments`, `work_sessions`, `runtime_events`, `approval_requests`, `work_artifacts`, `audit_events`, `canvas_graphs`, `github_installations`, `llm_provider_configs`. Mọi bảng mới có `orgId`.

### 6.7 Sự kiện SSE mới

Giữ toàn bộ sự kiện v4.2, thêm: `ADVISORY_RECEIVED`, `INCIDENT_OPENED`, `EXPOSURE_ASSESSED`, `REACHABILITY_ASSESSED`, `EXPLOIT_CONFIRMED`, `IMPACT_ORACLE_FROZEN`, `CONTAINMENT_ACTIVATED` / `_LIFTED` / `_EXPIRED`, `DETECTION_RULE_CREATED`, `HUNT_COMPLETED`, `REMEDIATION_PLAN_READY`, `ENGAGEMENT_ROUND_STARTED`, `ROUND_BYPASSED`, `ROUND_HELD`, `FINAL_VERIFICATION_RESULT`, `DRAFT_PR_AUTO_OPENED`, `PR_MERGED`, `INCIDENT_ESCALATED`, `INCIDENT_RESOLVED`, `NOTIFICATION_SENT` / `_FAILED`, `RUNTIME_DETECTION`.

### 6.8 Frontend [Đã chốt nội dung trang Incident Command; còn lại là Đề xuất]

**Incident Command** (`features/incidents/IncidentCommandPage.tsx`): đích của mọi deep link trong thông báo. 4 khối **[Đã chốt]**:

1. **CVE hiện tại là gì:** mã CVE/GHSA, gói@phiên bản, CVSS, tóm tắt, nguồn, thời điểm nhận; trạng thái Incident; trạng thái chặn tạm + đồng hồ hết hạn.
2. **Ước lượng tầm ảnh hưởng:** target dính, endpoint với tới được, chức năng nghiệp vụ, cửa sổ phơi nhiễm, kết quả hunt (đã từng bị khai thác chưa), mức TT-77.
3. **Bằng chứng:** exploit (request/response), Frozen Impact Oracle trước/sau, đường reachability, log khớp.
4. **Quá trình & kế hoạch khắc phục:** RemediationPlan của Blue; timeline Red ↔ Blue trực tiếp (vòng nào bị bypass bằng biến thể gì); kết quả bộ ẩn; link Draft PR.

Hành động: gia hạn/gỡ chặn tạm, chạy lại, đóng (kèm lý do), mở PR trên GitHub.

| Màn hình                                                      | Nội dung                                                                                                | Mới / Sửa |
| :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :---------- |
| `overview/` → **SOC Dashboard**                        | Incident đang mở theo mức độ, feed Watchdog, biểu đồ traffic & detection, containment đang bật | Sửa        |
| `incidents/` → **Incidents List**                      | Lọc theo nguồn A/B/C, trạng thái, target                                                             | Mới        |
| `incidents/` → **Incident Command**                    | 4 khối trên                                                                                            | Mới        |
| `watchdog/`                                                   | Advisory đã nhận, kết quả khớp target, nhập tay                                                   | Mới        |
| `monitoring/`                                                 | Traffic, detection, rule (đánh dấu rule do Red sinh)                                                  | Mới        |
| `policies/`                                                   | Remediation Policy & Containment Playbook: ký, xem hạn, thu hồi                                       | Mới        |
| `approvals/`                                                  | Thêm loại `containment_out_of_playbook`; PR approval khi không có policy                           | Sửa        |
| `deliverables/`                                               | Draft PR theo finding, biên bản sự cố, TT-77                                                         | Sửa        |
| `settings/`                                                   | Kênh thông báo (test gửi), trạng thái Watchdog/Gateway/GitHub/LLM/Docker                           | Sửa        |
| `office/`                                                     | Avatar Red/Blue/Containment/Triage di chuyển theo SSE                                                   | Sửa        |
| `workforce/`, `canvas/`, `sessions/`, `worker-profile/` | Giữ nguyên                                                                                             | Tái dụng  |

- State dùng Zustand store riêng cho incidents (tách khỏi `useWorkforceStore`). SSE phục hồi theo `?cursor=N`.
- `packages/contracts/` thêm Zod schema mirror Mục 6.5. `packages/domain/` thêm state machine Incident (chỉ hiển thị; backend là nguồn sự thật).
- Không render secret, token, payload exploit thô ở danh sách. Chi tiết exploit chỉ trong Incident Command.

---

## 7. Threat Model của chính AntFlow (bổ sung cho v4.2)

Giữ nguyên 8 mối đe dọa của v4.2 (prompt injection, git hooks, path traversal, rò secret, container escape, SSRF, approval replay/patch-cheating, leo thang quyền Custom Worker). Thêm:

| # | Mối đe dọa                                                                                                             | Phòng thủ                                                                                                                                                                                       |
| :-: | :------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 9 | **Advisory độc** (prompt injection trong mô tả CVE, symbol giả)                                                | Data boundary khi đưa vào LLM; digest Zod-validate; symbol kiểm tất định với export của gói; Watchdog chỉ đọc từ allowlist                                                          |
| 10 | **Traffic độc** (payload nhắm vào LLM triage)                                                                   | LLM chỉ thấy cụm đã gom và đã che; không có tool ghi; kết quả triage chỉ là phân loại, mọi hành động qua state machine                                                        |
| 11 | **Lạm dụng containment** (tự chặn route quan trọng làm DoS chính mình)                                      | Chỉ trong playbook; `maxTtl`; tự hết hạn; ngoài playbook phải duyệt; audit; con người gỡ được ngay                                                                                 |
| 12 | **Red/Blue thông đồng hoặc gian lận** (Red tự đổi định nghĩa thắng; Blue vá đúng payload đã biết) | Frozen Impact Oracle băm SHA-256; tách biệt thông tin; bộ ẩn; diff guard; Arbiter tất định                                                                                               |
| 13 | **Lạm dụng Remediation Policy** (policy quá rộng, hết hạn, TOCTOU khi publish)                                | Policy theo target/repo, chỉ Draft, có hạn, thu hồi được; kiểm lại tại thời điểm publish; branch protection bắt buộc, thiếu thì fail closed; `actionFingerprint` + idempotency |
| 14 | **Rò PII từ traffic log**                                                                                         | Che PII tại Gateway trước khi lưu; HMAC principal; cắt IP; thời hạn lưu; không đưa PII thô vào LLM hay thông báo (Nghị định 13/2023)                                            |
| 15 | **Lộ token kênh thông báo / GitHub**                                                                            | Mã hóa trong vault; secret write-only qua API; `SecretRedactor` trên mọi thông báo                                                                                                        |
| 16 | **Giả mạo webhook / ingest nội bộ**                                                                             | Verify chữ ký GitHub webhook; token riêng cho Gateway; `/internal/*` không public                                                                                                           |

### 7.1 Ma trận quyền hành động (cập nhật AGENTS.md Mục 6)

| Hành động                                                     | Ai                                         | Điều kiện                                                                                              |
| :--------------------------------------------------------------- | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| Đọc worktree, chạy sandbox `--network=none`                 | Worker                                     | Capability grant                                                                                          |
| Sửa code trong worktree finding                                 | Blue                                       | Finding `CONFIRMED`; cấm sửa test có sẵn; audit                                                     |
| Bật containment trong playbook                                  | Control plane (Officer chỉ đề xuất)    | Playbook `active` + phạm vi + TTL                                                                      |
| Bật containment ngoài playbook                                 | Control plane                              | `ApprovalRequest` được duyệt                                                                        |
| Push nhánh `antflow/fix-*` + mở **Draft** PR           | **GitHub Publisher (control plane)** | RemediationPolicy hợp lệ + verified + branch protection, **hoặc** ApprovalRequest per finding    |
| Gửi thông báo ra kênh ngoài                                 | Control plane                              | Chuyển trạng thái Incident; redact                                                                     |
| Merge PR, push `main`, deploy, sửa hạ tầng production thật | —                                         | **`hard_deny`** với mọi worker và control plane; merge là việc của con người trên GitHub |
| Đọc secret, sửa IAM/audit                                     | —                                         | **`hard_deny`**                                                                                   |

---

## 8. Target Demo [Đã chốt hướng; chi tiết kịch bản tạm hoãn]

| Target                                                                                     | Vai trò                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Trạng thái                   |
| :----------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| **App Mobile Banking đơn giản** *(tên tạm `minibank-mobile`, [Đề xuất])* | Luồng A & C: backend Node.js/TS của một app ngân hàng di động đơn giản (tài khoản, số dư, chuyển tiền, hạn mức, hồ sơ), dùng **một thư viện npm có lỗ hổng prototype pollution thật ở phiên bản cũ** (ứng viên: lodash bản cũ). **Mã CVE, khoảng phiên bản và hàm lỗi phải được xác minh từ nguồn chính thức khi dựng fixture.** Có offline package cache chứa bản đã vá. Chạy sau Shield Gateway. | Mới                           |
| `finledger-pay`                                                                          | Luồng B: V1–V3 + D1–D2 như v4.2                                                                                                                                                                                                                                                                                                                                                                                                                                        | Đã có (F10)                 |
| `superapp-mini-gateway`, `docflow-vault-py`                                            | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Hoãn (giữ quyết định F10) |

**Tạm hoãn theo yêu cầu người dùng:** kịch bản demo chi tiết, bộ test/kịch bản kiểm thử của fixture, và việc có làm giao diện "màn hình điện thoại" cho app ngân hàng hay không. Sẽ chốt sau khi kiến trúc được duyệt.

---

## 9. Yêu cầu Phi chức năng & Tiêu chí Nghiệm thu

### 9.1 NFR

- **NFR-01 (Tốc độ phản ứng, mục tiêu):** advisory → kết luận exposure + reachability `< 60s` (tất định); exploit xác nhận → containment active `< 30s`; trọn engagement một finding `<= 10 phút`. *Chỉ công bố số đo thực tế, không công bố mục tiêu như kết quả.*
- **NFR-02 (Zero Unverified PR):** không PR/ApprovalRequest nào khi chưa có `CONFIRMED_EXPLOITABLE` + Pha 1 + engagement `held` + bộ ẩn 0 thắng.
- **NFR-03 (Sandbox):** giữ toàn bộ cờ cứng v4.2; `maxConcurrentSandboxes = 2`, có hàng đợi.
- **NFR-04 (Truy vết):** 100% hành động containment, publish, chính sách (ký/thu hồi), thông báo, IAM deny đều có `audit_events` với `orgId` + `correlationId`.
- **NFR-05 (Giới hạn của Gateway):** Gateway hỏng thì hành vi phải được cấu hình rõ (`fail_open` hay `fail_closed`). Mặc định demo là `fail_open` kèm cảnh báo. **[Đề xuất]**
- **NFR-06 (Bí mật & PII):** không secret/PII thô trong `runtime_events`, thông báo, LLM prompt, UI danh sách.
- **NFR-07 (Watchdog):** chịu lỗi mạng; nguồn lỗi không chặn nguồn khác; trạng thái trung thực trên Settings.
- **NFR-08 (Cô lập finding):** một finding escalated không chặn finding khác publish (giữ đảm bảo của F12).

### 9.2 Tiêu chí nghiệm thu

1. **AC-01 (Watchdog & Intake):** advisory OSV (tự lấy hoặc nhập tay) cho gói có trong lockfile → Incident mới; advisory cho gói không dùng → `not_affected`; advisory chứa prompt injection không làm đổi digest ngoài schema.
2. **AC-02 (Reachability):** target dùng hàm lỗi qua một route → `reachablePaths` chỉ đúng route đó; target import gói nhưng không gọi hàm lỗi → `not_reachable`.
3. **AC-03 (Exploit & Frozen Oracle):** exploit thật làm impact check từ `false` thành `true`; mọi lần chấm sau dùng đúng `scriptSha256`; Red nộp impact check có hành vi ghi thì bị từ chối.
4. **AC-04 (Containment):** biện pháp trong playbook bật tự động, chặn được exploit qua Gateway, tự hết hạn; biện pháp ngoài playbook tạo ApprovalRequest; gỡ sau khi PR merged.
5. **AC-05 (Red ↔ Blue):** patch chỉ chặn payload gốc bị một biến thể vượt qua → vòng 2; Blue không bao giờ nhận biến thể held-out (kiểm bằng test trên context truyền vào); quá 3 vòng → `escalated`, containment giữ nguyên.
6. **AC-06 (Auto Draft PR theo policy):** có policy + verified + branch protection → tự mở **Draft** PR đúng một lần (idempotent); policy hết hạn/thu hồi hoặc thiếu branch protection → ApprovalRequest; `diffSha256` đổi sau verify → từ chối publish.
7. **AC-07 (Merge là của con người):** không đường code nào gọi API merge; capability `scm:pr:merge` là `hard_deny`; PR merged (webhook/poll) → `resolved`.
8. **AC-08 (Detect & Hunt):** exploit thắng sinh DetectionRule; replay exploit qua Gateway sinh detection; hunt tìm được request khớp đã ghi trước đó.
9. **AC-09 (Notification):** chuyển trạng thái chính sinh đúng một bản ghi outbox cho mỗi kênh được định tuyến; gửi lỗi được retry; nội dung không chứa secret/payload thô.
10. **AC-10 (Luồng B không hồi quy):** toàn bộ test F01–F12 vẫn xanh; audit `finledger-pay` vẫn ra 3 finding + loại 2 decoy. Từ P3, các finding này đi qua engagement Red ↔ Blue.
11. **AC-11 (Kiểm thử xanh):** `typecheck`, `test`, `build` ở `backend/` và `frontend/` đều `exit 0`.

---

## 10. Đối thủ, Giá trị & Đánh giá

### 10.1 So sánh

| Tiêu chí                                    | Dependency scanner | SAST | AI Autofix / Coding Agent | AI SOC Copilot      | **AntFlow v5.0**                                                                          |
| :-------------------------------------------- | :----------------- | :--- | :------------------------ | :------------------ | :---------------------------------------------------------------------------------------------- |
| CVE mới → "mình có thật sự bị không?" | Theo phiên bản   | —   | —                        | Một phần          | **Phơi nhiễm + với tới + khai thác thật**                                           |
| Chặn tạm trong lúc chờ vá                | —                 | —   | —                        | Gợi ý             | **Có, theo playbook ký trước, tự hết hạn**                                         |
| Kiểm chứng bản vá bằng tấn công        | —                 | —   | AI tự kiểm              | —                  | **Red ↔ Blue + bộ ẩn + Frozen Oracle**                                                 |
| Runtime → bằng chứng → PR                 | —                 | —   | —                        | Dừng ở cảnh báo | **Có, khép vòng**                                                                      |
| Quản trị AI                                 | —                 | —   | Quyền máy dev           | Tùy                | **Worker có JD/IAM/người chịu trách nhiệm; policy ký trước; merge của người** |

*Lưu ý trung thực:* bảng này mô tả **nhóm** công cụ ở mức khái quát. Khi đưa vào slide, mọi nhận định về một sản phẩm cụ thể phải được kiểm chứng từ tài liệu công khai của sản phẩm đó.

### 10.2 Giá trị cho 3 nhóm

- **Kỹ sư trực / AppSec:** không bị đánh thức bởi 200 CVE "theo phiên bản". Chỉ nhận sự cố đã chứng minh, đã chặn tạm, có PR đã qua tấn công lại. Việc còn lại là review và merge.
- **CTO / CISO:** đáp ứng yêu cầu "lập tức có biện pháp kiểm soát rủi ro" của TT-77 bằng containment có audit; chu kỳ đánh giá liên tục thay vì 3 tháng/lần; mọi quyền của AI đều do người ký, có hạn và thu hồi được.
- **Người dùng cuối:** khoảng thời gian từ lúc lỗ hổng được công bố tới lúc được bảo vệ co từ tuần xuống giờ, giảm rủi ro mất tiền.

### 10.3 Đánh giá định lượng (thiết kế, chưa có số)

So trên cùng target giữa: (1) dependency scanner theo phiên bản, (2) agent đơn lẻ "vá rồi tự kiểm", (3) AntFlow. Bốn chỉ số:

- số cảnh báo khẩn / số lỗ hổng thật sự khai thác được;
- tỷ lệ patch vòng 1 bị bypass (chứng minh giá trị của Red ↔ Blue);
- thời gian từ advisory tới containment và tới Draft PR;
- số hành động ngoài quyền (mục tiêu `0`).

**Chỉ công bố số đo thật.**

---

## 11. Lộ trình & Hạng mục nộp thi

### 11.1 Phân pha triển khai [Đề xuất, chốt khi lập plan]

**Ràng buộc [Đã chốt]:** hạn nộp **2026-12-03**; 2 người (backend + frontend/Track B), có coding agent hỗ trợ. Mốc đề xuất:

- **P1 xong ~2026-11-26**
- **P2 xong ~2026-11-30**
- **P3 làm trong 2026-12-01 → 12-02, cắt bớt nếu trễ**
- **Buffer 12-02 → 12-03** cho chạy thật với Bedrock, Docker và GitHub token, cùng slide/video.

Frontend (Incident Command, SOC Dashboard...) chạy song song theo hợp đồng Zod ở Mục 6.5 ngay từ P1.

- **P1 — Lõi phản ứng (Luồng A end-to-end):** Incident + state machines; intel/OSV nhập tay + lockfile + semver; `dependency_reachability`; Red exploit + Frozen Impact Oracle; engagement loop + Arbiter + bộ seeded prototype pollution; RemediationPolicy + GitHub Publisher (gồm phần F13 đang hoãn; build và test với GitHub client giả, chỉ nối GitHub thật khi người dùng tự điền token vào `backend/.env` gần ngày demo); thông báo `in_app`; Incident Command UI; fixture app Mobile Banking.
- **P2 — 24/7:** Watchdog tự động (OSV); Shield Gateway + containment + playbook; Detection rule từ exploit + hunt; 1–2 kênh thông báo ngoài; SOC Dashboard.
- **P3 — Mở rộng:** Luồng C heuristic + LLM triage + replay; các kênh còn lại; Luồng B qua engagement; GHSA/NVD.

### 11.2 Hạng mục nộp thi

Giữ 4 hạng mục của MoMo Techday (hướng dẫn 1 trang A4, mã nguồn + README minh bạch, slide ≤10 trang, video ≤3 phút). Nội dung slide và kịch bản video **sẽ viết lại theo định vị v5.0 sau khi chốt kịch bản demo** (đang tạm hoãn). Khung slide đề xuất:

1. Bìa
2. Bài toán: AI rút ngắn khoảng từ công bố tới khai thác; TT-77
3. Khoảng trống công cụ
4. Giải pháp: đội phản ứng 24/7
5. Bằng chứng trước báo động (exposure → reachability → exploit)
6. Red ↔ Blue + bộ ẩn
7. Containment + Detection từ Red Team
8. Con người giữ quyền: policy ký trước, merge của người
9. Demo + số đo thật
10. Minh bạch tài sản & lộ trình

### 11.3 Tài liệu cần cập nhật theo v5.0

- `AGENTS.md`: Mục 2 (vertical flow), Mục 4.2 (7 thành 10 tool), Mục 4.6 (guardrail #4), Mục 4.7 (publish theo policy), Mục 5 (state machines mới), Mục 6 (ma trận quyền Mục 7.1), Mục 8.
- `CLAUDE.md`: phần security model về PR.
- `docs/plans/`: plan mới cho P1–P3.
