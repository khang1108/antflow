# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC (PRD / SRS v8.0 — MOMO TECHDAY)

**Tên sản phẩm:** AntFlow — *Trustworthy Autonomous Security Response*
**Định vị:** một đội phản ứng an ninh AI **trực 24/7**, thu hẹp **cửa sổ phơi nhiễm** (từ lúc lỗ hổng được biết tới lúc hệ thống thật sự an toàn) từ hàng tuần xuống vài phút. Đội này làm ba việc:

1. **Đề xuất chặn tạm** ngay khi lỗ hổng được chứng minh khai thác được. Rule chỉ có hiệu lực sau khi người duyệt.
2. **Tự vá**: Red Team AI tìm và chứng minh lỗi, Blue Team AI vá, một trọng tài độc lập với Red quyết định lỗi có thật và bản vá có giữ được không.
3. **Thử bản vá bằng canary trong staging** (theo dõi sức khỏe app, **tự rollback** khi chỉ số xấu), rồi mở **Draft PR kèm bằng chứng**. Merge và deploy production luôn do con người làm.

**Con người đặt luật và quyết định cuối; AI chỉ làm trong phạm vi được ký; mọi hành động của AI đều đảo ngược được và đi kèm bằng chứng.**

**Chủ đề cuộc thi:** *Imagine the Future Workspace (Human-Centered · AI-Powered)*, trục chính là **An ninh mạng** song hành **Chống lừa đảo** trong thanh toán (redirect/callback, chiếm đoạt giao dịch liên dịch vụ, prompt injection trên trợ lý thanh toán), với một **đội agent 24/7 chia 4 team** (Red, Blue, Arbiter, Intel) hỗ trợ kỹ sư Fintech trực ca.

**Người dùng:** trực tiếp là kỹ sư AppSec / DevSecOps / SRE trực ca, Tech Lead / Release Manager, CTO / CISO tổ chức Fintech; gián tiếp là người dùng ví điện tử và ngân hàng số.

**Phiên bản:** `v8.0` (bản chốt nộp thi) · **Cập nhật:** 2026-12-02.

> **Ký hiệu:** **[Đã chốt]** người dùng đã quyết định · **[Đề xuất]** quyết định thiết kế, có thể điều chỉnh · **[Chưa build]** đã chốt nhưng code chưa có.

---

## 0. Tài liệu liên quan & cách đọc

| Tài liệu | Nội dung | Nguồn sự thật cho |
| :--- | :--- | :--- |
| Tài liệu này | Sản phẩm, phạm vi, quản trị, an toàn, tiêu chí nghiệm thu | Mọi thứ ngoài Red/Blue |
| [`red-team-engine-design.md`](red-team-engine-design.md) | Campaign, playbook, agent, trọng tài (Arbiter), Blue, hệ nhiều service, benchmark | Cách tìm, chứng minh và kiểm chứng bản vá |
| [`../CLAUDE.md`](../CLAUDE.md), [`../backend/README.md`](../backend/README.md), [`../backend/src/workflow/README.md`](../backend/src/workflow/README.md) | Cấu trúc code, lệnh, API | Đường dẫn file, route |
| [`../AGENTS.md`](../AGENTS.md) Mục 8 | Hiện trạng build, việc chưa verify, backlog | Cái gì đã chạy thật |
| [`CHANGELOG.md`](CHANGELOG.md), lịch sử git | Lịch sử phiên bản `v4.2 → v8.0` | Lịch sử |

Khi tài liệu này và `red-team-engine-design.md` khác nhau về Red/Blue/Arbiter, **tài liệu red-team thắng**.

---

## 1. Bối cảnh & Bài toán

### 1.1 Áp lực thật

1. **AI làm co khoảng thời gian từ công bố tới khai thác**, trong khi quy trình phản ứng của con người vẫn tính bằng ngày hoặc tuần.
   - **HackerOne:** *Exposure Debt* tăng **131%** trong 2 năm; gần **70%** lãnh đạo an ninh thấy tốc độ tìm lỗi bỏ xa năng lực sửa; thời gian xử lý trung bình **62 ngày**.
   - **Verizon DBIR:** khai thác lỗ hổng là vector xâm nhập ban đầu hàng đầu (**31%**); trung vị khắc phục lỗ hổng nghiêm trọng **43 ngày**; bên thứ ba góp mặt trong **48%** vụ; thiệt hại trung bình một vụ ngành Tài chính **\$6.29 triệu**.
   - *Trung thực:* mọi ví dụ CVE khi pitch phải dẫn mã CVE + ngày công bố + ngày có exploit công khai đã kiểm chứng.
2. **Có bản vá rồi, cửa sổ vẫn mở trong lúc chờ duyệt.** Bản vá nằm trong PR chờ review chưa bảo vệ ai. **[Đã chốt: bài toán trung tâm]**
3. **Giao toàn quyền cho AI thì rủi ro ngược lại:** bản vá sai có thể làm sập hệ thống tài chính. Bài toán thật là đủ tin AI để giao tự động, và rút lui ngay khi nó sai.
4. **Thông tư 77/2025/TT-NHNN** (sửa TT 50/2024, hiệu lực 01/03/2026): đánh giá an toàn ứng dụng tối thiểu 3 tháng/lần; lỗ hổng Cao/Nghiêm trọng phải **lập tức có biện pháp chặn giao dịch hoặc kiểm soát rủi ro**. Đây là cơ sở cho mức tự chủ 1 (chặn tạm).
5. **Nghị định 13/2023/NĐ-CP:** log chứa PII phải được bảo vệ, tối thiểu hóa, có thời hạn lưu.

### 1.2 Khoảng trống của công cụ hiện tại

| Nhóm công cụ | Làm được | Thiếu |
| :--- | :--- | :--- |
| Dependency scanner | Báo CVE theo lockfile, mở PR nâng cấp | Không trả lời "code mình có gọi tới và khai thác được không"; không giảm rủi ro lúc chờ merge |
| SAST | Khớp mẫu tĩnh | Nhiều báo động giả, sót lỗi logic đa bước |
| AI Autofix / Coding Agent | Sinh patch nhanh | **AI tự chấm bài của mình**; không ai thử phá lại patch |
| Progressive delivery | Canary + tự rollback | Không biết bản vá có chặn được lỗ hổng không |
| AI SOC Copilot | Phân loại cảnh báo | Không nối cảnh báo tới exploit đã chứng minh và bản vá đã kiểm chứng |

**AntFlow lấp vào:** nối "lỗi đã được chứng minh bằng tấn công" với "bản vá đã được một bên độc lập kiểm chứng" và "triển khai dần có tự rollback", dưới chính sách do con người ký.

### 1.3 Ba trụ cột [Đã chốt]

1. **Đáng tin:** không phán quyết nào dựa trên lời tự khai của bên làm ra nó. Red không tự chấm lỗi của Red; Blue không tự chấm bản vá của Blue. Độ tin cậy của trọng tài được **đo** (tỷ lệ xác nhận sai trên bằng chứng giả, `red-team-engine-design.md` §11).
2. **Năng lực vá:** *tất định trước, LLM sau cùng*; ngữ cảnh gọn, đo chi phí từng incident.
3. **Rollback:** canary trong staging, chỉ số xấu thì tự rollback về `stable`. **Chặn tạm không bị rollback gỡ**, nên rollback không mở lại lỗ hổng.

**Human-centered:** con người ký chính sách tự chủ theo target và vùng code, duyệt từng biện pháp chặn tạm, merge PR và deploy production. Luôn có một người cụ thể chịu trách nhiệm.

### 1.4 Triết lý: "Tối đa năng lực khám phá · Zero Trust ở cổng kiểm chứng" [Đã chốt]

1. **Miền khám phá mở:** agent có ACI tools đọc toàn repo, chạy thử trong sandbox, skill/playbook theo chuẩn công khai (OWASP API Top 10, WSTG). Code graph là **bản đồ dẫn đường**, không phải rào chắn: đường gọi mơ hồ không bị loại sớm mà giao cho agent kiểm chứng thực nghiệm.
2. **Miền kiểm chứng & thực thi:**
   - Mọi lời gọi tool qua kiểm tra phạm vi (`enforceAgentScope` trong `workforce/harness/agentPermissions.ts`): agent chỉ gọi được tool có trong allowlist markdown của nó, không vượt trần của team, và không bao giờ gọi được scope cần người duyệt; mỗi lần cho phép hay từ chối đều ghi audit dưới danh nghĩa `agent:<name>`.
   - Không tuyên bố "khai thác được" nào được chấp nhận nếu không có bằng chứng do **harness ghi lại** trong sandbox cô lập, được trọng tài độc lập với Red xác nhận.
   - Không bản vá nào được xuất bản nếu chưa qua kiểm chứng (`red-team-engine-design.md` §9) và bộ phân loại tất định `ChangeClassifier` (fail-closed về mức 3).
   - Mọi tác động lên traffic (Shield Gateway) đảo ngược được tức thì và cần người duyệt.

---

## 2. Phạm vi & Đầu vào / Đầu ra

### 2.1 Phạm vi

| Trong phạm vi | Ngoài phạm vi |
| :--- | :--- |
| Web app (React + Vite + Fastify + SQLite + Docker) | IDE, Monaco, terminal tự do, bản desktop |
| 3 nguồn tín hiệu (Mục 3.2) | Quét repo ngẫu nhiên do người ngoài nhập |
| Target onboard bằng link repo trong UI + cấu hình YAML; clone nằm ngoài source tree | Target, fixture, benchmark nằm trong repo |
| Red ↔ Blue trong Docker sandbox cô lập mạng, cho một service hoặc một hệ nhiều service (`red-team-engine-design.md` §14) | Khai thác bản chạy thật ngoài sandbox |
| Chặn tạm `block_signature` trên Shield Gateway, luôn cần người duyệt, ≤ 7 ngày mỗi lần bật/gia hạn | Sửa WAF/CDN/firewall ngoài AntFlow |
| Canary + tự rollback trong staging (`local_docker`, `127.0.0.1`) làm bằng chứng cho PR | Deploy production dưới mọi hình thức |
| GitHub Draft PR thật để người xác nhận | Agent tự merge hoặc tự đẩy lên hệ thống thật |
| Thông báo in-app và Slack | Gọi điện / SMS / pager |
| Văn phòng 3D và SOC War Room bám sự kiện thật | Tạo/kéo thả/tùy chỉnh agent, canvas, team |

### 2.2 Đầu vào

| Nhóm | Kênh | Ràng buộc |
| :--- | :--- | :--- |
| **Target** | `POST /targets/onboard`, `GET/PUT /targets/:id/config` (`org_admin`): `repoUrl` + `baseBranch`, `pipelineYaml` (`service`, `build`, `run`, `test`, `gateway.upstreamUrl`, `skills`), `envText` lưu mã hóa `AES-256-GCM` | Chống SSRF cho `repoUrl` và `upstreamUrl`; chặn biến nạp động (`LD_PRELOAD`, `NODE_OPTIONS`…); secret của `.env` nạp vào `SecretRedactor`; không ghi gì vào cây Git của target; không `npm install` trên host |
| **Luồng A — Advisory** | Watchdog OSV hoặc tra cứu CVE/GHSA | Dữ liệu không tin cậy; Zod-validate; vào LLM qua data boundary |
| **Luồng B — Audit** | Lịch theo target hoặc `POST /audits` | Mỗi target (sau §14: mỗi hệ) tối đa 1 campaign đang chạy |
| **Luồng C — Traffic** | Shield Gateway ghi `traffic_events` | Che PII trước khi lưu; thời hạn lưu giới hạn |
| **Chính sách** | `POST /policies/autonomy` | `org_admin`, có `expiresAt`, thu hồi được, có audit |
| **Quyết định con người** | Duyệt chặn tạm, duyệt PR khi không có policy, gia hạn / xác nhận deploy / gỡ chặn tạm, dừng/rollback canary, phản hồi finding, merge trên GitHub | Backend xác thực `principalId` + `orgId` + vai trò (Mục 7.1) |
| **Cấu hình** | LLM provider, GitHub, kênh thông báo | Secret trong vault backend, không bao giờ ra trình duyệt |

### 2.3 Đầu ra

- **Incident** và timeline (SSE `runtime_events`, đã redact), **đồng hồ cửa sổ phơi nhiễm** (Mục 9.3).
- **Campaign record:** blackboard, độ phủ playbook, báo cáo phạm vi (route đã chạm / chưa chạm, danh tính đã có).
- **VEX statement** cho mỗi cặp (target, advisory) kết thúc sớm (OpenVEX export).
- **Bằng chứng finding:** PoC, các request đối chứng, phán quyết của trọng tài, dữ kiện tác động.
- **Containment record**, **Rollout record**, **Cost record** (token, USD, sandbox theo vai).
- **1 Draft PR cho mỗi finding**, **Detection rule**, thông báo, `audit_events` append-only.

### 2.4 Ma trận kết thúc (không bao giờ báo thành công giả)

| # | Kết thúc | Trạng thái | Đầu ra |
| :-: | :--- | :--- | :--- |
| 1 | Advisory: gói không có, không được gọi, hoặc không kích hoạt được | *(không mở incident)* | VEX statement kèm chuỗi bằng chứng |
| 2 | Campaign không xác nhận được lỗi nào | *(không mở incident)* | Báo cáo phạm vi; `closed_clean` hoặc `closed_inconclusive` |
| 3 | Incident nguồn C/legacy không khai thác được trong ngân sách | `not_exploitable` / `inconclusive` | Report + PoC đã thử; không chặn tạm |
| 4 | Xác nhận → vá → kiểm chứng → **mức 2** canary pass → Draft PR → người merge | `rolling_out` → `contained_remediating` → `pr_opened` → `resolved` | PR kèm bằng chứng + Rollout record; chặn tạm vẫn bật tới khi người xác nhận deploy và gỡ |
| 5 | Như #4 nhưng canary vi phạm ngưỡng | `rolling_out` → `contained_remediating` → `escalated` | Rollback ghi `rollbackLatencyMs`; chặn tạm vẫn bật; không mở PR |
| 7 | Kiểm chứng xong nhưng **không đủ điều kiện mức 2** | `pr_opened` hoặc `awaiting_approval` → `pr_opened` → `resolved` | Mức 3: Draft PR + bằng chứng |
| 8 | Quá 3 vòng Red ↔ Blue chưa hội tụ | `escalated` | Người có thể chạy lại (`POST /incidents/:id/rerun`): mỗi lần thêm 3 vòng, trần 12 vòng/finding |
| 9 | Runtime không được sandbox hỗ trợ | `unsupported_runtime` | Dừng trung thực |
| 10 | Lỗi môi trường (Docker, LLM, GitHub, Gateway) | `failed` | Lý do rõ ràng; chặn tạm đã bật vẫn giữ |

*(Số thứ tự giữ như các bản trước; #6 đã bỏ từ v6.1.)*

---

## 3. Workflow

### 3.1 Pipeline chung

Chi tiết từng bước và agent của team nào chạy ở đâu: [`backend/src/workflow/README.md`](../backend/src/workflow/README.md).

```
Tín hiệu (A/B/C)
  → Campaign Red Team trên target/hệ (red-team-engine-design.md §3–§8)
      chỉ ứng viên được trọng tài xác nhận mới thành Incident
  → [Mức 1] Đề xuất chặn tạm → người duyệt → rule bật trên Gateway (≤ 7 ngày) + Detection rule + Hunt
  → Sửa: thử nâng cấp tất định → nếu không đủ, Blue (≤ 3 vòng mỗi lần chạy)
  → Kiểm chứng bản vá (red-team-engine-design.md §9)
  → ChangeClassifier + Autonomy Policy
      ├─ [Mức 2] Canary staging → pass: đi tiếp như mức 3, PR kèm Rollout record · fail: escalated
      └─ [Mức 3] Có policy: tự mở Draft PR · không có: ApprovalRequest → người duyệt
  → Người review + merge → Incident resolved (chặn tạm VẪN bật)
  → org_admin xác nhận deploy → gỡ chặn tạm (hoặc gỡ khẩn cấp / để hết hạn)
```

Bước trong code: `03-campaign → 04-contain → 05-engagement → 06-rollout → publish`. Incident `cve` thiếu `campaignCandidate` thì `failed`.

### 3.2 Ba nguồn tín hiệu

**A. Advisory (OSV Watchdog)**

- Nguồn **OSV** (`api.osv.dev`). Lịch mặc định 15 phút (`ANTFLOW_WATCHDOG=1` hoặc cấu hình theo org), poll tay `POST /watchdog/poll`, quét nền khi onboard/resync, tra cứu 1 chạm CVE/GHSA.
- Lockfile: npm (`package-lock`, `npm-shrinkwrap`, `pnpm-lock`, `yarn.lock`), PyPI (`poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt` `==`), Maven (`pom.xml`, `gradle.lockfile`), Packagist (`composer.lock`); tách `prod` / `dev_only`, truy vết bắc cầu.
- Một advisory **không bao giờ tự mở incident**: mỗi target bị ảnh hưởng đi qua **chuỗi advisory** *có cài? → có gọi? → kích hoạt được? → khai thác được?* (`red-team-engine-design.md` §6). Thoát sớm ở bước nào cũng ghi một VEX statement; chỉ trọng tài xác nhận khai thác mới mở incident `cve`.
- Xếp hạng theo `systemImpactScore` (cấu trúc code graph + traffic Gateway; CVSS chỉ là tiêu chí phụ), trần `maxNewIncidents` mỗi org, hàng đợi `queued_by_impact`.
- **Radar 2** (`threatWatchdog.service.ts`): chưng cất bản tin tấn công mới thành pattern, lọc 0-token qua code graph.
- Egress qua `boundedFetch` (HTTPS/443, allowlist host chính xác, timeout, giới hạn byte, `redirect: 'error'`), chỉ từ backend, không từ sandbox.

**B. Audit code** — theo lịch (`auditSchedule`: `off | nightly_diff | weekly_full`, 02:00 giờ server) hoặc theo yêu cầu (`POST /audits`, `org_admin`). Mỗi audit là một campaign; mỗi ứng viên được xác nhận thành một incident `audit`.

**C. Runtime (Shield Gateway)** — reverse proxy `:4330` trong process backend, vừa là cảm biến, điểm chặn, vừa là bộ chia traffic canary. Ghi `traffic_events` đã che PII kèm `request_excerpt` (redact lúc flush lô). Phát hiện rẻ trước đắt sau: signature → heuristic tất định 2 phút (`5xx`, chuỗi `401/403`, invariant probe, bộ phát hiện hành vi `2xx`) → LLM triage theo cụm (≤ 1 lần/giờ mỗi khóa, backoff 120s khi lỗi tạm thời, `retriage` tay). Chỉ giám sát traffic qua Gateway của target đã đăng ký.

**Khoảng trống đã biết:** Luồng C và Radar 2 vẫn mở incident **trước** khi có campaign xác nhận (khác nguyên tắc "chỉ lỗi đã xác nhận mới thành incident").

**D. Đồ thị tri thức đa repo** — `FleetKnowledgeGraph` (0 token) khâu đồ thị TS + Python qua HTTP, Kafka, MQ (từ AST và env) và khai báo tường minh (`grpc`, `redis`, `shared_db`). Năng lực: chỉ mục phụ thuộc toàn fleet (CVE ảnh hưởng service nào), đường tấn công liên dịch vụ (`guarded_by` kiểm trên đúng handler phía consumer), `trustGaps`. Đây là đầu vào để suy ra **hệ** (system) cho campaign nhiều service (`red-team-engine-design.md` §14.3). Bắt buộc: lọc theo `orgId`; đọc env qua containment `realpath` + `SecretRedactor`.

### 3.3 Chứng minh khai thác

Xem `red-team-engine-design.md` §3–§8 (campaign, playbook, danh tính thử nghiệm do agent tự lấy, trọng tài). Nguyên tắc ở mức sản phẩm: **Red viết PoC, nhưng không quyết định "khai thác được"**; quyết định thuộc về trọng tài, chỉ dựa trên request/response mà harness tự ghi trên một sandbox khởi động sạch.

### 3.4 Mức tự chủ 1: Chặn tạm, Detect, Hunt [Đã chốt]

![Vòng đời chặn tạm](diagrams/containment-states.svg)

- **Đề xuất, không tự bật.** Khi lỗi được xác nhận, control plane sinh tất định rule `block_signature` (`deriveSignatureRule`) và tạo `ContainmentAction` `pending_approval` + `ApprovalRequest` (hạn duyệt 24 giờ). **Containment Officer** chạy lại rule trên ≤ 500 request hợp lệ gần nhất để gắn tỷ lệ chặn nhầm và lời giải thích; không bao giờ đổi rule hay trạng thái.
- **Duyệt:** `org_admin` hoặc `accountableHumanId` của incident. Duyệt thì bật với `expiresAt` = +7 ngày; từ chối thì `lifted`.
- **Gia hạn** (`org_admin`): rule `active` chưa hết hạn; hạn mới ≤ 7 ngày từ lúc gia hạn; gửi kèm `expectedExpiresAt`, lệch thì 409.
- **Xác nhận deploy** (`org_admin`): môi trường, revision, bằng chứng. Chỉ khi incident `resolved` và mọi finding `merged`/`rejected`. Đây là lời khai của người; AntFlow không tự kiểm production.
- **Gỡ** (`org_admin`, bắt buộc lý do): gỡ thường cần xác nhận deploy; gỡ khẩn cấp ghi riêng.
- **Hết hạn:** báo `containment_expiring` khi còn ≤ 2 giờ; quá hạn thì `expired`, gỡ khỏi Gateway, báo `containment_expired`; không đóng incident.
- **Merge PR không gỡ chặn tạm; rollback canary cũng không.** **[Đã chốt]**
- **Detect & Hunt:** chặn tạm được duyệt tạo `DetectionRule`; Hunt chạy lại rule trên ≤ 30 ngày `request_excerpt` (≤ 50.000 bản ghi), báo `firstSeenAt`/`lastSeenAt` và `hunt_hit_before_disclosure`.

### 3.5 Trụ cột 2 — Năng lực vá [Đã chốt hướng]

1. **Vá tất định (0 token) khi có thể:** lỗ hổng thư viện có `fixedVersions` thì nâng lên bản vá nhỏ nhất (cùng major nếu có), chạy kiểm chứng; pass thì không gọi Blue.
2. **Ngữ cảnh do harness chuẩn bị** (`ContextPack`): digest, lát code trên đường gọi, PoC, lịch sử vòng trước. Agent vẫn đọc file được nhưng có ngân sách bước.
3. **Blue có giới hạn:** chia `root-cause-analyst → patch-author → regression-writer`; không bao giờ thấy lập luận của Red hay biến thể ẩn; cấm sửa test có sẵn; regression test mã hóa cả PoC lẫn request đối chứng.
4. **Vòng & dừng:** ≤ 3 vòng mỗi lần chạy, rerun thêm 3, trần 12/finding; vòng dừng giữa chừng đóng là `abandoned`.
5. **Đo chi phí:** mọi lần gọi LLM và chạy sandbox ghi theo vai và incident.

Cách kiểm chứng bản vá: `red-team-engine-design.md` §9.

### 3.6 Trụ cột 1 — Kiểm chứng bản vá

Chuyển sang `red-team-engine-design.md` §9 (và §14.8). Bất biến ở mức sản phẩm: **không rollout, PR hay ApprovalRequest nào cho bản vá chưa kiểm chứng**, và bản được kiểm chứng phải đúng là bản sẽ đưa lên (`diffSha256` được ghi lại và đối chiếu ở mọi bước sau).

### 3.7 Phân loại thay đổi & 3 mức tự chủ [Đã chốt]

Sau khi kiểm chứng, control plane **phân loại tất định** diff đã commit (`ChangeClassifier`), không tin `changeKind` Blue tự khai.

- **Danh sách cho phép:** một file chỉ "không trạng thái" khi (1) là file dependency chỉ đổi trường phiên bản của gói trong advisory, không thêm gói/script; hoặc (2) là file mã nguồn trong `sourceRoots`, ngoài `protectedPaths` và `statePaths`, không chứa dấu hiệu đụng schema/dữ liệu.
- **Không chắc = có trạng thái (fail closed):** file ngoài `sourceRoots`, đổi tên/xóa, nhị phân, lockfile đổi ngoài trường phiên bản. Một file không đạt là cả bản vá về mức 3.
- **Giới hạn trung thực:** bộ phân loại đọc diff, không hiểu ngữ nghĩa; bù bằng `statePaths`, canary, chặn tạm và invariant probe.

| Mức | AI được tự làm | Điều kiện | Vai trò con người |
| :-: | :--- | :--- | :--- |
| **1. Chặn tạm** | Đề xuất rule `block_signature` | Lỗi đã xác nhận | Duyệt trước mới bật; gia hạn, xác nhận deploy, gỡ |
| **2. Canary staging** | Chạy canary, theo dõi, tự rollback; pass thì mở Draft PR kèm Rollout record | Đã kiểm chứng + `stateless` + `AutonomyPolicy.level2Enabled` còn hiệu lực + không chạm `protectedPaths` + target có khối `deployment` | Review và merge; dừng/rollback canary bất kỳ lúc nào |
| **3. Chỉ đề xuất** | Mở Draft PR (có policy) hoặc `ApprovalRequest` | Mọi ca còn lại | Duyệt và merge |

Mức 2 **không** làm bản vá lên production sớm hơn; giá trị là PR tới tay người duyệt cùng bằng chứng "đã chạy dưới traffic mà không hỏng app". `Security Gatekeeper` chỉ có thể hạ mức `2 → 3`. **Vùng tiền bạc (`protectedPaths`) luôn ở mức 3.**

### 3.8 Trụ cột 3 — Canary & Rollback [Đã chốt]

![Máy trạng thái Rollout](diagrams/rollout-states.svg)

- **Môi trường:** hai bản app sau Shield Gateway, chỉ trên `127.0.0.1`: `stable` và `candidate` (build đúng `diffSha256` đã kiểm chứng). `DeploymentPort` chỉ có adapter `local_docker`; **không đường code nào deploy production**. Rollout chỉ bắt đầu khi `assertRolloutAllowed` đúng.
- **Các nấc** theo policy (mặc định `5% → 25% → 50% → 100%`, mỗi nấc `holdSeconds`), chia sticky theo principal có salt. Mỗi nấc cần số request tối thiểu; thiếu thì kéo dài tới trần, hết trần vẫn thiếu thì **rollback** (không đủ dữ liệu để kết luận an toàn).
- **So sánh** `candidate` với `stable` trong cùng cửa sổ trượt (~10s):

| Loại | Tín hiệu | Khi nào rollback |
| :--- | :--- | :--- |
| Cứng | `candidate` không lên / health lỗi; invariant probe sai; phát lại PoC (có token probe HMAC) **thành công** | Ngay lập tức |
| Thống kê | 5xx (không vượt quá **+1 điểm %**), p95 (không quá **1,5×** và **+50ms**), giao dịch thành công trên `businessRoutes` (không giảm quá **2 điểm %**) | Khi đủ số request và vượt ngưỡng |

- **Rollback** = đặt trọng số `candidate` về 0 trong một lần cập nhật rule; `rollbackLatencyMs` đo từ lúc phát hiện tới lúc có hiệu lực (M6). Finding và incident chuyển `escalated`, không mở PR, chặn tạm vẫn bật.
- **Pass:** incident về `contained_remediating`, pipeline mở Draft PR kèm Rollout record. Nút của người (`org_admin`): dừng, rollback ngay.
- **Giới hạn trung thực:** canary chạy trong staging; nó cho bằng chứng sớm, không thay canary production của tổ chức.
- **Câu hỏi mở:** bộ sinh traffic tổng hợp in-repo (`npm run traffic`) đã bị xóa cùng fixtures. Canary cần đủ request mỗi nấc, nên cần chốt nguồn traffic mới cho staging.

### 3.9 Thông báo

Outbox transactional, nội dung qua `SecretRedactor`, chỉ tóm tắt + deep link. Kênh đã build: `in_app` và Slack incoming webhook (`ANTFLOW_SLACK_WEBHOOK_URL`). Sự kiện: `rollout_started|passed|rolled_back`, `containment_activated|expiring|expired`, `hunt_hit_before_disclosure`.

---

## 4. Đội phản ứng & quyền của agent

### 4.1 Đội hình [Đã chốt: agent markdown theo team, người dùng không tạo agent]

Đội phản ứng 24/7 là tập **agent markdown chia theo 4 team**; không còn worker bền vững, JD, vòng đời, capability grant hay `Assignment`/`WorkSession` (`docs/plans/2026-12-02-agents-not-workers.md`). Mỗi agent là một file `backend/src/workforce/agents/<team>/*.md`, frontmatter khai báo `team`, allowlist `tools`, `effort`, `stage`, ngân sách bước; phần "Boundaries" trong prompt thay cho quy tắc JD cũ. **Đơn vị công việc là incident**: approval, runtime event, artifact và audit gắn trực tiếp vào incident và tên agent.

| Team | Agent chính | Vai trò |
| :--- | :--- | :--- |
| **Red** | `red-lead`, `surface-mapper`, `threat-modeler`, `identity-provisioner`, `authz-prober`, `exploit-author`, `state-race-hunter`, `open-hunter`, `path-verifier`, `patch-breaker`, `skill-improver` | Lập kế hoạch campaign, bản đồ bề mặt, lấy danh tính thử nghiệm, chạy playbook, viết PoC, thử phá bản vá |
| **Blue** | `root-cause-analyst`, `patch-author`, `regression-writer`, `patch-strategy-improver`, `containment-reviewer` | Phân tích nguyên nhân, vá, viết regression test; đo tỷ lệ chặn nhầm cho rule đề xuất (review only) |
| **Arbiter** | `arbiter-judge`, `gatekeeper-reviewer` | Trọng tài xác nhận lỗi và bản vá; review diff sau kiểm chứng, chỉ có thể hạ mức tự chủ 2 → 3 |
| **Intel** | `advisory-analyst`, `threat-intel-digest`, `anomaly-triage` | Phân tích điều kiện kích hoạt từ fix commit, digest advisory, phân loại cụm bất thường Luồng C |

- **Không agent nào giữ quyền deploy, rollback, push hay merge.** Rollout, rollback và Publisher là thành phần tất định của control plane.
- **Người dùng cấu hình, không tạo:** `org_admin` chỉnh model, trần `effort` và bật/tắt theo team, có thể ghi đè theo từng agent (`GET/PUT /security/agent-settings`). Thứ tự chọn model: ghi đè agent → mặc định team → provider mặc định của org. Agent/team bị tắt thì không chạy: campaign ghi chú và bỏ qua, pipeline chuyển incident sang `escalated`, review bị bỏ qua, digest intel rơi về chế độ tất định `fallback_disabled`.

### 4.2 Quyền là code, không phải dữ liệu

`workforce/harness/agentPermissions.ts` là nơi duy nhất định nghĩa quyền của agent:

- **Allowlist tool:** agent chỉ nhận các tool có trong markdown của nó; mọi tool phải có mục `TOOL_ACTION_SCOPES`.
- **`HUMAN_GATED_SCOPES`** (`scm:branch:push`, `scm:pr:create`, `governance:patch:apply`, áp dụng chặn tạm): không agent nào gọi được, chỉ đi qua cổng duyệt của người. Deploy, rollback và `scm:pr:merge` không có tool nào cả.
- **Trần theo team:** Red và Arbiter không bao giờ ghi worktree; Intel không ghi worktree và không chạy sandbox.
- Kiểm tra lúc nạp định nghĩa (vi phạm thì backend không khởi động) và trên mọi lời gọi có phạm vi (`enforceAgentScope`, audit cả allow lẫn deny).

### 4.3 Công cụ, Skill & Playbook

- **ACI tools mỏng có kiểm tra phạm vi** (`workforce/harness/tools.ts`): đọc code graph (cả chế độ fleet), cây repo, tìm kiếm (`rg` qua argv), đọc lát file, sandbox HTTP probe, sửa/ghi file trong worktree của finding, blackboard campaign, nộp ứng viên/phán quyết, nạp skill.
- **Agent, skill, playbook** là file markdown có frontmatter, được Zod-validate lúc khởi động (`red-team-engine-design.md` §4–§5). Khai báo `tools:` là allowlist: agent không nhận tool nào ngoài danh sách, và danh sách bị chặn bởi trần team cùng `HUMAN_GATED_SCOPES`.
- **Read-Only MCP** cho tài liệu nội bộ / schema registry: **[Đề xuất, chưa build]**; không bao giờ cấp tool có quyền tác động Gateway, git remote hay deploy.

---

## 5. Mô hình Domain & State Machines

### 5.1 Chuỗi thực thể

```
Organization → SecurityTarget (repo + pipeline config + vaulted env) → FleetKnowledgeGraph → System (§14)
   → Campaign (blackboard, coverage, scope report) → VexStatement
   → SecurityIncident (source: cve | audit | runtime)
   → SecurityFinding → EngagementRound(s) → kết quả kiểm chứng
   → Rollout → RolloutStep(s)
   → ContainmentAction · DetectionRule · ApprovalRequest (requested_by: system:*) · WorkArtifact (PR)
   → AuditEvent · RuntimeEvent (chiếu một chiều ra Văn phòng 3D & War Room)
Policies: AutonomyPolicy (level2Enabled, protectedPaths, canary)
Đội phản ứng: AgentSetting (mặc định team + ghi đè agent: model, trần effort, bật/tắt)
Campaign → CampaignAgentRun (agent, team, model, chi phí)
```

Runtime event, approval và artifact khóa theo `incident_id`; số thứ tự event cấp nguyên tử trên incident (`event_sequence`). Audit ghi actor là người, `agent:<name>` hoặc `system:<job>`.

### 5.2 State machines (backend-enforced)

Đúng như `workflow/incident/incidents.stateMachine.ts`, `shield/rollouts/rollouts.stateMachine.ts`, `shield/containment/`.

**SecurityIncident:**

```
received → triaging
triaging → not_affected | not_reachable | unsupported_runtime | exploiting
exploiting → inconclusive | not_exploitable | contained_remediating
contained_remediating → rolling_out | pr_opened | awaiting_approval | escalated
rolling_out → contained_remediating        [canary pass → publish; fail → escalate]
awaiting_approval → pr_opened | escalated
pr_opened → resolved [mọi PR merged] | escalated
escalated → contained_remediating [người chạy lại] | resolved [người đóng, có lý do]
mọi trạng thái chưa kết thúc → failed | cancelled
```

`resolved` nghĩa là bản vá đã merge, **không** có nghĩa chặn tạm đã gỡ hay production đã vá.

**SecurityFinding:** `confirmed → engaging → verified | escalated`; `verified → rolling_out | published | escalated`; `rolling_out → verified | reverted`; `reverted → engaging | escalated`; `published → merged | escalated`; `escalated → engaging`; mọi trạng thái chưa kết thúc → `rejected`.

**Rollout:** `pending → starting → canary → passed`; `starting | canary → rolled_back`; `pending | starting | canary → aborted`. Ba trạng thái cuối đều kết thúc; lần thử mới là Rollout mới với `diffSha256` mới.

**ContainmentAction:** `pending_approval → active | lifted (từ chối) | expired (quá 24h)`; `active → active (gia hạn) | lifted | expired`.

**ApprovalRequest** `pending → approved | rejected | expired`, `approved → consumed` (một lần theo `actionFingerprint`); **AutonomyPolicy** `active → expired | revoked`.

---

## 6. Kiến trúc Kỹ thuật

### 6.1 Tổng thể

- **Control plane (Fastify):** pipeline incident, campaign runner, trọng tài, ChangeClassifier, Fleet Graph, Rollout Controller, Publisher, Containment, outbox, PR status poller, OSV Watchdog, Audit Scheduler, Anomaly Job.
- **Agent:** AI SDK `generateText` qua `runWorkerLoop` (`agentHarness.ts`) + ACI tools + skill/playbook. Không bao giờ chạm Gateway, deploy, git remote, hay đọc kênh War Room.
- **Sandbox Docker:** `--network=none` (hoặc mạng `--internal` do harness tạo cho một hệ, §14.4), `--cap-drop=ALL`, read-only, no-new-privileges, uid 65534, giới hạn RAM/CPU/pids, tối đa 2 lần chạy đồng thời.
- **Shield Gateway (`:4330`, cùng process):** ghi traffic, áp rule đã duyệt, chia `stable`/`candidate`. Chỉ điều khiển qua `GatewayControl` trong process.
- **Staging (`local_docker`):** `stable` và `candidate` trên `127.0.0.1`.

Sơ đồ tuần tự Gateway/chặn tạm/canary: [`diagrams/p3-shield.md`](diagrams/p3-shield.md).

### 6.2 Backend

Cấu trúc thư mục và hướng import: [`../CLAUDE.md`](../CLAUDE.md) mục "Backend layout" và [`../backend/README.md`](../backend/README.md).

### 6.3 Cấu hình target

Target là repo onboard qua UI với `pipeline.yaml` (ngôn ngữ `auto | polyglot | node_ts | python | go | java | rust | php`, build/run/test, `gateway.upstreamUrl`, skill) và `.env` vault. Schema manifest đầy đủ (gồm `sourceRoots`, `topology`, `auditSchedule`, `deployment`, `statePaths`, `invariantProbes`, `businessInvariants`, rules of engagement, `testPrincipals` tùy chọn): `backend/src/contracts/types.ts`. Clone nằm dưới `ANTFLOW_TARGETS_ROOT` (mặc định `~/.local/share/antflow/targets`).

### 6.4 REST API

Danh sách route: [`../backend/README.md`](../backend/README.md) và `backend/src/api/v1/`. Mọi route `/api/v1/security/*` lọc theo `orgId`; route thay đổi trạng thái kiểm vai trò ở backend (Mục 7.1).

### 6.5 Hợp đồng dữ liệu

Zod schema trong `backend/src/contracts/` (`incident.ts`, `types.ts`, `campaign.ts`, `playbook.ts`, `vex.ts`…). Mọi biên REST/LLM/tool đều Zod-validate.

### 6.6 SQLite

Migration SQL viết tay trong `backend/src/db/migrations/`, áp theo tên. Bản chốt `v8.0` chỉ có một baseline `0001_schema.sql` (gộp từ chuỗi `0001_baseline` … `0018` ngày 2026-12-02); migration tiếp theo là `0002`, không sửa migration đã áp. DB tạo bởi chuỗi cũ bị từ chối lúc khởi động và phải tạo lại.

### 6.7 Sự kiện SSE

`runtime_events` đã redact, gồm sự kiện campaign/agent (`AGENT_THINKING_*`, `AGENT_ATTEMPT_TRACE`, `COST_RECORDED`), engagement, rollout (`ROLLOUT_*`), containment (`CONTAINMENT_*`), publish (`DRAFT_PR_AUTO_OPENED`, `INCIDENT_RESOLVED`). Đây là nguồn duy nhất cho Văn phòng 3D và War Room.

### 6.8 Frontend

Web only. Màn hình (`frontend/src/features/`): **Overview** (SOC dashboard M1–M8), **Incidents** (bằng chứng, chặn tạm & canary, phản hồi finding, chi phí), **Signal Sources** (`watchdog/`: OSV, VEX, audit, Gateway monitor), **Repositories** (onboard/resync/gỡ, cấu hình, business invariants, campaign blackboard, bug bị sót), **Fleet Graph** (L1 fleet ↔ L2 service, 4 lens), **Policies**, **Approvals** (PR, chặn tạm, đề xuất skill/playbook version, suppression rule), **Campaigns** (cây agent, coverage, phiên judge, điều khiển; Playbooks & agents nhóm theo team), **Office** (khuôn viên 3D + War Room), **Settings / Admin**, **Landing**. Model/effort/bật-tắt theo team và agent nằm ở **Settings**. Người dùng không tạo hay xóa agent.

### 6.9 Văn phòng 3D & SOC War Room [Đã build]

Khuôn viên 3D gồm **4 phòng theo team** (Red Team Lab, Blue Team Bay, Arbiter Chamber, Threat Intel Tower). Mỗi agent run đang mở của campaign có một bàn trong phòng của team mình; hoạt động incident (theo sự kiện thật) làm sáng phòng tương ứng. War Room là cửa sổ chat chiếu **một chiều** từ `runtime_events` đã redact: ngữ cảnh của Red/Blue không bao giờ đọc lại kênh này (cô lập thông tin).

### 6.10 Security Knowledge Graph trên UI [Đã build]

L1 (topology fleet: HTTP/Kafka/MQ/gRPC, bán kính CVE) ↔ L2 (đồ thị nội vi qua 4 lens, ≤ 150 nút / ≤ 300 cạnh) + xem tối đa 25 dòng code chỉ đọc đã redact.

---

## 7. Threat Model của chính AntFlow

| # | Mối đe dọa | Phòng thủ |
| :-: | :--- | :--- |
| 1 | Advisory, README, code target, HTTP response, output LLM chứa prompt injection | Data boundary; Zod; file đích tra ngược từ code graph thay vì tin LLM |
| 2 | Traffic độc / PII trong log | Che PII trước khi lưu; excerpt redact; thời hạn lưu |
| 3 | Red gian lận ("tự chấm bài") | Trọng tài độc lập, chỉ phán trên request harness ghi; không thấy transcript của Red (`red-team-engine-design.md` §7) |
| 4 | Blue gian lận (sửa test, chặn tất cả) | Cấm sửa test có sẵn; regression test chứa cả request đối chứng; kiểm chứng độc lập |
| 17 | Bản vá độc/sai được tự đưa lên | Không đường code nào deploy production hay merge; canary chỉ trong staging; mức 2 chỉ cho `stateless` ngoài `protectedPaths`; người review và merge |
| 18 | Phân loại sai "không trạng thái" | `ChangeClassifier` tất định, danh sách cho phép, fail closed |
| 19 | Candidate chạy code AI viết ngoài sandbox | Replica chỉ bind `127.0.0.1`, không secret production; chỉ build từ `diffSha256` đã kiểm chứng |
| 20 | Rollback flapping / DoS qua rollout | Một rollout mỗi target; không tự thử lại; số request tối thiểu mỗi nấc |
| 21 | Đầu độc chỉ số canary | Staging; so cùng cửa sổ; sticky principal; pass chỉ mở Draft PR |
| 23 | Lạm dụng chặn tạm | Mọi rule cần người duyệt; chỉ `block_signature` tất định; ≤ 7 ngày; gia hạn/gỡ cần `org_admin` + lý do; đo tỷ lệ chặn nhầm (M3) |
| 24 | Rò liên tổ chức / lộ `.env` qua Fleet Graph | Lọc theo `listByOrg(orgId)`; containment `realpath`; `SecretRedactor` |
| 25 | Nhiễm bẩn ngữ cảnh qua War Room | Chiếu một chiều; ngữ cảnh Red/Blue không đọc lịch sử chat |
| 26 | SSRF / RCE qua git hook, symlink khi clone·resync·gỡ repo | Chỉ `https://` 443 không credential nhúng; chặn host nội bộ; `GIT_SAFE_ARGS` (`core.fsmonitor=false`, `core.hooksPath=/dev/null`, `submodule.recurse=false`, `protocol.allow=never` trừ https, không follow redirect, không credential helper); kiểm symlink từng segment; cô lập `ownerOrgId` |
| 27 | Secret của target lọt vào agent | Danh tính thử nghiệm qua placeholder `{{principal:…}}` chỉ harness giải; mọi secret sinh ra bị mask khỏi output cho agent |
| 28 | Thoát mạng sandbox của một hệ nhiều service | `red-team-engine-design.md` §14.11 |

### 7.1 Ma trận quyền hành động

| Hành động | Ai | Điều kiện |
| :--- | :--- | :--- |
| Onboard / resync / gỡ target | `org_admin` | Kiểm SSRF + `GIT_SAFE_ARGS` + symlink; gỡ chỉ khi không còn rollout/chặn tạm/audit/incident đang chạy |
| Đọc worktree, chạy sandbox | Agent | Tool có trong allowlist và trong trần team (Intel không chạy sandbox) |
| Sửa code trong worktree của finding | Blue / bước vá tất định | Finding `confirmed`; cấm sửa test có sẵn |
| Đề xuất chặn tạm | Control plane (tất định) | Lỗi đã xác nhận |
| **Duyệt chặn tạm** | `org_admin` hoặc người chịu trách nhiệm | `pending_approval`, chưa quá 24 giờ |
| Gia hạn / xác nhận deploy / gỡ chặn tạm | `org_admin` | Mục 3.4 |
| **Canary staging** | Rollout Controller | `assertRolloutAllowed` |
| **Rollback canary** | Rollout Controller tự động; `org_admin` bằng nút | Vi phạm ngưỡng / thiếu traffic / người yêu cầu |
| Push `antflow/fix-*` + mở Draft PR | Publisher (control plane) | Policy hợp lệ + đã kiểm chứng, hoặc `ApprovalRequest` được duyệt |
| Kích hoạt skill version, playbook version, suppression rule | Kỹ sư (`org_admin` / `security_engineer`) đề xuất, **một người khác** duyệt (bốn mắt, `activationRequests.ts`) | Có audit |
| Merge PR | **Chỉ con người trên GitHub** | `hard_deny` với mọi agent và control plane |
| Deploy production, sửa hạ tầng thật, đọc secret, sửa quyền agent/audit | — | **`hard_deny`** |

---

## 8. Target & Môi trường kiểm thử

- **Không có target, fixture, benchmark hay demo route trong repo.** Target chỉ tồn tại khi onboard bằng link repo trong UI; clone nằm dưới `ANTFLOW_TARGETS_ROOT`, ngoài source tree, để không gì về target lọt vào ngữ cảnh agent từ chính repo.
- Kiểm thử đầu-cuối do người dùng chạy với credential thật trên các repo bên ngoài (ví dụ ba repo PayMesh tách riêng làm một hệ 3 service).
- Benchmark đo khả năng tìm lỗi trên code không do đội viết: thiết kế ở `red-team-engine-design.md` §11; **chưa có runner** sau khi bỏ benchmark in-repo.

---

## 9. Yêu cầu Phi chức năng, Tiêu chí Nghiệm thu & Số liệu

### 9.1 NFR

- **NFR-01 (Tốc độ, mục tiêu):** lỗi xác nhận → **đề xuất** chặn tạm `< 30s`; vi phạm ngưỡng canary → 100% traffic staging về `stable` `< 5s`. Chỉ công bố số đo thật.
- **NFR-02:** không rollout, PR hay ApprovalRequest nào cho bản vá chưa kiểm chứng.
- **NFR-03:** rollback không bao giờ gỡ chặn tạm; sau rollback, PoC gốc qua Gateway vẫn bị chặn.
- **NFR-04:** giữ toàn bộ cờ cứng của sandbox; tối đa 2 lần chạy đồng thời.
- **NFR-05:** 100% hành động chặn tạm, rollout, rollback, publish, policy, thông báo, scope deny của agent có `audit_events`.
- **NFR-06:** không secret/PII thô trong event, thông báo, prompt, UI, cảnh 3D.
- **NFR-07:** Watchdog chịu lỗi mạng; nguồn lỗi không chặn nguồn khác.
- **NFR-08:** một finding escalated/rollback không chặn finding khác.

### 9.2 Tiêu chí nghiệm thu

1. **AC-01 (Nguồn tín hiệu):** advisory cho gói không dùng / không gọi / không kích hoạt được → VEX statement, không incident; khai thác được → incident `cve` kèm `campaignCandidate`; audit theo lịch tạo campaign.
2. **AC-02 (Campaign):** campaign không đóng `closed_clean` khi còn playbook áp dụng được chưa chạy, hoặc khi mọi ô bị từ chối ở tầng xác thực (`closed_inconclusive`).
3. **AC-03 (Trọng tài):** bằng chứng giả ("status 200" trên route công khai, PoC chạy vào bản đã vá, race với `concurrency: 1`) không được xác nhận.
4. **AC-04 (Chặn tạm):** lỗi xác nhận → `pending_approval`, rule chưa hiệu lực; duyệt → bật ≤ 7 ngày; giữ qua canary, rollback và sau merge; gỡ thường bị từ chối khi chưa xác nhận deploy; quá hạn → `expired`.
5. **AC-05 (Red ↔ Blue):** Blue không bao giờ nhận lập luận Red hay biến thể ẩn; quá 3 vòng → `escalated`; rerun tiếp tục và không vượt 12 vòng/finding.
6. **AC-06 (Vá tất định):** CVE thư viện có bản vá → nâng cấp không gọi Blue.
7. **AC-07 (Toàn vẹn):** `diffSha256` đổi sau khi kiểm chứng → bị từ chối ở mọi bước sau.
8. **AC-08 (Phân loại):** diff chạm `migrations/**` hoặc `protectedPaths` → mức 3 dù policy bật mức 2.
9. **AC-09 (Canary):** bản vá làm tăng 5xx/p95 → rollback, chỉ số vi phạm ghi trên đúng nấc, PoC vẫn bị chặn; bản vá tốt → `passed` → Draft PR → merge → `resolved`, chặn tạm **vẫn bật**.
10. **AC-10:** không đường code nào gọi API merge; `scm:pr:merge` `hard_deny`.
11. **AC-11:** thông báo cho sự kiện rollout và chặn tạm.
12. **AC-13 (Kiểm thử xanh):** `typecheck`, `lint` (chỉ lỗi có sẵn), `test`, `build` ở `backend/` và `frontend/` đều `exit 0`.

### 9.3 Số liệu (đo thật, hiện trên UI) [Đã chốt: phải có số đo]

| # | Chỉ số | Cách đo | So với |
| :-: | :--- | :--- | :--- |
| M1 | **Cửa sổ phơi nhiễm**, 3 mốc: tới chặn tạm có hiệu lực, tới bản vá đã kiểm chứng, tới `resolved` | `GET /incidents/:id/metrics` | 43 ngày (Verizon), 62 ngày (HackerOne) |
| M2 | **Exploit trong lúc chờ duyệt** | Tỷ lệ PoC thành công trước / sau chặn tạm / sau rollback | 100% → 0% → 0% |
| M3 | **Tỷ lệ chặn nhầm** của chặn tạm | % request hợp lệ bị chặn | ~0 |
| M4 | **Độ tin cậy của trọng tài** | Tỷ lệ xác nhận sai trên bằng chứng giả (`red-team-engine-design.md` §11, B3) | ~0 |
| M5 | **Tỷ lệ bản vá vòng 1 bị vượt** | Engagement record | Giá trị của Red ↔ Blue |
| M6 | **Thời gian rollback** | Từ vi phạm tới 100% về `stable` | < 5s |
| M7 | **Chi phí mỗi incident / campaign** | Token, USD, sandbox; tỷ lệ ca vá tất định | Ca chỉ dùng LLM |
| M8 | **Hành động ngoài quyền** | Scope deny của agent / `HUMAN_GATED_SCOPES` bị chạm | 0 thành công |

---

## 10. Đối thủ & Giá trị

### 10.1 So sánh

| Tiêu chí | Dependency scanner | AI Autofix | Progressive delivery | **AntFlow** |
| :--- | :--- | :--- | :--- | :--- |
| Phát hiện chủ động | Theo lockfile | Khi dev gọi | — | 3 nguồn 24/7 |
| "Mình có thật sự bị không?" | Theo phiên bản | — | — | Chuỗi advisory + VEX; campaign chứng minh trong sandbox |
| Liên dịch vụ | Từng repo | Từng repo | Từng service | Fleet graph + campaign trên cả hệ |
| Giảm rủi ro lúc chờ duyệt | — | — | — | Chặn tạm do người duyệt, giữ tới khi xác nhận deploy |
| Kiểm chứng bằng tấn công | — | AI tự kiểm | — | Trọng tài độc lập với Red và Blue |
| Tự rollback | — | — | Có, trên production | Có, trong staging trước khi mở PR |
| Quản trị AI | — | Quyền máy dev | — | 3 mức tự chủ do người ký; merge/deploy luôn của người |

*Bảng mô tả nhóm công cụ ở mức khái quát; nhận định về sản phẩm cụ thể phải kiểm chứng từ tài liệu công khai.*

### 10.2 Giá trị cho 3 nhóm

- **Kỹ sư trực / AppSec:** chỉ nhận sự cố đã chứng minh, kèm rule chặn tạm chờ duyệt một nút, thường đã có Draft PR qua kiểm chứng.
- **CTO / CISO:** đáp ứng "lập tức kiểm soát rủi ro" của TT-77; quyền AI do người ký, có hạn, thu hồi được; số đo độ tin cậy của trọng tài.
- **Người dùng cuối:** cửa sổ phơi nhiễm co lại vì lỗ hổng được chặn tạm ngay khi người trực duyệt. Con số chỉ công bố theo M1 đo thật.

---

## 11. Lộ trình & Hạng mục nộp thi

### 11.1 Ràng buộc & việc còn mở

**Ràng buộc [Đã chốt]:** hạn nộp **2026-12-03**; 2 người (backend + frontend), có coding agent hỗ trợ. Hiện trạng và backlog chi tiết: `AGENTS.md` Mục 8.

**Đã build trong `v8.0`:** hệ nhiều service + trọng tài LLM `arbiter-judge` (`red-team-engine-design.md` §14); vai trò `security_engineer` + duyệt bốn mắt; điều khiển campaign trực tiếp (pause/resume/stop, gợi ý); quản lý phiên bản playbook (§10); đội agent chia 4 team với quyền là code (Mục 4).

**Đã chốt nhưng chưa build:**

- Trải nghiệm vòng chung kết: host repo target công khai + triển khai Azure 2 mặt phẳng (app trên Azure Container Apps, AntFlow + Gateway + sandbox runner trên VM); tab **Product** (bấm thử giao dịch hợp lệ vs. kịch bản lừa đảo qua Gateway, bảng đáp án công khai đối chiếu Draft PR); nút **Walkthrough** 1 chạm dẫn qua các màn hình theo SSE thật.
- Nguồn traffic tổng hợp cho canary staging (Mục 3.8).

**Sau cuộc thi:** canary staging nhiều container theo topology liên dịch vụ; Read-Only MCP; schema registry OpenAPI/Protobuf.

### 11.2 Hạng mục nộp thi

4 hạng mục MoMo Techday: hướng dẫn 1 trang A4, mã nguồn + README, slide ≤ 10 trang, video ≤ 3 phút. Khung slide:

1. Bìa
2. Bài toán: cửa sổ phơi nhiễm, kể cả lúc chờ duyệt; TT-77
3. Khoảng trống: AI tự chấm bài; công cụ deploy không biết bản vá có đúng không
4. Giải pháp: 3 trụ cột + 3 mức tự chủ
5. Đáng tin: trọng tài độc lập + **M4**
6. Năng lực vá: tất định trước, Red ↔ Blue + **M5, M7**
7. Rollback: canary staging + **M6**, rollback không mở lại lỗ hổng (**M2**)
8. Human-centered: người ký luật, vùng tiền bạc luôn cần người
9. Demo: Văn phòng 3D + Incident Command + **M1**
10. Minh bạch & lộ trình

### 11.3 Tài liệu khác

- [`../backend/src/workflow/README.md`](../backend/src/workflow/README.md): sơ đồ mermaid toàn bộ pipeline và agent chạy ở từng bước.
- [`diagrams/README.md`](diagrams/README.md): danh mục sơ đồ SVG còn hiệu lực.
- [`evidence/2026-12-01-red-team-v2-e2e/`](evidence/2026-12-01-red-team-v2-e2e/README.md): bằng chứng E2E đầy đủ đầu tiên trên PayMesh.
