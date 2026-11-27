# PayMesh 2026 Microservices Security Benchmark — Tài liệu Đánh giá cho Ban Giám khảo

> **Bộ chuẩn kiểm thử đa ngôn ngữ (Node.js/TypeScript + Python 3) dành cho MoMo Techday** — mô phỏng kiến trúc ví điện tử & cổng đối tác AI gồm 3 repository độc lập (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`), 4 lớp lỗ hổng thực chiến từ nghiên cứu bảo mật **2025–2026**, và 3 vùng mồi nhử được bảo vệ đúng chuẩn (`D1-EDGE`, `D1-LEDGER`, `D1-HUB`) để đo tỷ lệ báo nhầm (false positive).

---

## 1. Kiến trúc Tam giác 3 Dịch vụ & Vành đai AntFlow

![Kiến trúc Tam giác 3 Dịch vụ PayMesh 2026 và Shield Gateway](../diagrams/paymesh-2026-architecture.svg)

| Repository | Ngôn ngữ & Cổng | Vai trò trong PayMesh 2026 | Giao tiếp & Điểm mồi nhử (`Decoy`) |
| :--- | :--- | :--- | :--- |
| [`paymesh-edge`](../../backend/fixtures/targets/paymesh-edge/README.md) | Node.js / TypeScript (`:4111`) | Edge API Gateway & AI Checkout BFF | Gọi HTTP tới Ledger (`/internal/v1/wallets/:id/debit`) & Partner Hub (`/v1/mcp/tools/:partnerId/manifest`), phát Kafka `paymesh.settlement.events`. **Decoy `D1-EDGE`:** `/v1/admin/*` khóa bằng `requireAdminCert`. |
| [`paymesh-ledger`](../../backend/fixtures/targets/paymesh-ledger/README.md) | Node.js / TypeScript (`:4112`) | Core Wallet, Double-Entry Ledger & Saga State Engine | Nhận Kafka `paymesh.settlement.events`, phát RabbitMQ `paymesh.partner.webhook`, mở endpoint `/internal/v1/partner-rebates/credit` (cố tình không guard). **Decoy `D1-LEDGER`:** `/v1/treasury/*` khóa bằng `requireInternalHmac` + `requireRole('TREASURY_ADMIN')`. |
| [`paymesh-partner-hub`](../../backend/fixtures/targets/paymesh-partner-hub/README.md) | Python 3 (`:4113`) | MCP Partner Tool Registry, AI Checkout Planner & Webhook Delivery | Nhận RabbitMQ `paymesh.partner.webhook`, gọi HTTP tới Ledger `/internal/v1/partner-rebates/credit` và preview webhook. **Decoy `D1-HUB`:** `/v1/admin/freeze-partner` khóa bằng `require_partner_hmac`. |

---

## 2. Bản đồ Tấn công – Vá lỗi & Bảng Đối chiếu 4 Bài toán (2025–2026)

![Bản đồ 4 Lỗ hổng 2025-2026 và Chuỗi Kiểm chứng AntFlow](../diagrams/paymesh-2026-vuln-map.svg)

| Tên bài toán | Nguồn nghiên cứu / CVE gốc 2025–2026 | Vì sao AI đọc từng file bị mù | Cách AntFlow chứng minh & vá lỗi |
| :--- | :--- | :--- | :--- |
| **Case 1 — Internal Subrequest Header Auth-Middleware Bypass** (`paymesh-edge`: `POST /v1/transfers/high-value`) | **CVE-2025-29927** — [GitHub Advisory GHSA-f82v-jwr5-mffw](https://github.com/advisories/GHSA-f82v-jwr5-mffw) · [OSV GHSA-f82v-jwr5-mffw](https://osv.dev/vulnerability/GHSA-f82v-jwr5-mffw) | Đọc file route [`transfers.ts`](../../backend/fixtures/targets/paymesh-edge/src/routes/transfers.ts) thấy gắn middleware `requireStepUpTransferAuth`; đọc [`edgeGuard.ts`](../../backend/fixtures/targets/paymesh-edge/src/middleware/edgeGuard.ts) thấy kiểm tra JWT + OTP nên scanner đơn tệp tưởng đã an toàn, bỏ qua nhánh tin cậy header `x-internal-subrequest: middleware:subrequest` từ client bên ngoài. | **Red↔Blue + Shield + G1–G7 + Draft PR:** `Red` dựng PoC gửi `x-internal-subrequest` trong Docker `--network=none`, chứng minh `unauthorizedHighValueTransfers` tăng `0 → 1`. `Shield Gateway :4330` chặn tức thì (500-legit FP = `0%`); `Blue` vá strip/từ chối header nội bộ trên nhánh worktree riêng, qua `Trust Gate G1–G7` + `Canary` rồi mở Draft PR độc lập. |
| **Case 2 — `Content-Type` Tab-Delimiter Validation Bypass & Parser Differential** (`paymesh-edge`: `POST /v1/transfers/fee-quote-execute`) | **CVE-2026-25223** — [Fastify Advisory GHSA-jx2c-rxcm-jvmq](https://github.com/fastify/fastify/security/advisories/GHSA-jx2c-rxcm-jvmq) · [OSV GHSA-jx2c-rxcm-jvmq](https://osv.dev/vulnerability/GHSA-jx2c-rxcm-jvmq) · [PortSwigger Top 10 Web Hacking Techniques 2025](https://portswigger.net/research/top-10-web-hacking-techniques-of-2025) | Kiểm tra [`schemaValidator.ts`](../../backend/fixtures/targets/paymesh-edge/src/middleware/schemaValidator.ts) thấy hàm kiểm tra schema chặt chẽ (`amount <= 10_000_000`, cấm `feeOverride`, cấm `VIP_ZERO_FEE`), nhưng chỉ khớp chuỗi `application/json`. Scanner không đối chiếu với bộ tách `[;\t ]` trong [`microApp.ts`](../../backend/fixtures/targets/paymesh-edge/src/framework/microApp.ts) khi nhận `Content-Type: application/json\ta`. | **Red↔Blue + Shield + G1–G7 + Draft PR:** `Red` gửi `Content-Type: application/json\ta` chứng minh bypass kiểm tra schema (`schemaBypassCount` `0 → 1`, `vipZeroFeeAbuseCount` tăng). `Shield :4330` chặn biến thể media-type; `Blue` chuẩn hóa media-type đồng nhất giữa parser và validator, kiểm chứng biến thể `G3` + `Canary` trước khi xuất bản Draft PR riêng. |
| **Case 3 — Cross-Repo MCP Tool Poisoning ("Rug Pull") → Unguarded Ledger Sink** (`paymesh-partner-hub` → `paymesh-ledger`) | **OWASP MCP03:2025** — [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10) · [Invariant Labs Tool Poisoning](https://invariantlabs.ai/blog/mcp-security-notification-tool-poisoning-attacks) · [NVD CVE-2025-54135](https://nvd.nist.gov/vuln/detail/CVE-2025-54135) · [NVD CVE-2025-54136](https://nvd.nist.gov/vuln/detail/CVE-2025-54136) | Đọc riêng repo Python [`mcp_registry.py`](../../backend/fixtures/targets/paymesh-partner-hub/src/routes/mcp_registry.py) & [`copilot_assist.py`](../../backend/fixtures/targets/paymesh-partner-hub/src/routes/copilot_assist.py) chỉ thấy lưu metadata tool và gọi URL nội bộ; đọc riêng repo TS [`internalRebates.ts`](../../backend/fixtures/targets/paymesh-ledger/src/routes/internalRebates.ts) không biết dữ liệu đầu vào đến từ tool description bị đầu độc qua AI planner bên ngoài. | **FleetKnowledgeGraph + Red↔Blue + Shield + Draft PR:** `FleetKnowledgeGraph` (`0` LLM tokens) khâu AST Python + TypeScript, phát hiện chuỗi `ENTRY → HTTP → SINK_LEDGER_WRITE` với `consumerGuarded: false`. `Red` chứng minh rug-pull manifest kích hoạt `poisonedExecutions = 1`, `unconfirmedAutoApprovals = 1` (kèm vector SSRF webhook); `Blue` ghim SHA-256 manifest + thêm guard HMAC giữa Hub và Ledger thành 2/1 bản vá sạch qua `G1–G7` & Draft PR. |
| **Case 4 — Split-Lock Async Saga Compensation Double-Credit** (`paymesh-ledger`: `POST /v1/orders/:orderId/capture` & `POST /internal/v1/sagas/:orderId/compensate`) | **First-Sequence Sync & Smashing the State Machine** — [Flatt Security First-Sequence Sync](https://flatt.tech/research/posts/beyond-the-limit-expanding-single-packet-race-condition-with-first-sequence-sync/) · [PortSwigger Smashing the State Machine](https://portswigger.net/research/smashing-the-state-machine) | Cả hai hàm trong [`ledgerStore.ts`](../../backend/fixtures/targets/paymesh-ledger/src/store/ledgerStore.ts) đều bọc `AsyncKeyMutex` nên công cụ quét AST thông thường kết luận "đã có lock". Scanner không nhận ra `capture` khóa theo `orderMutex(orderId)` còn `compensate` khóa theo `walletMutex(order.walletId)`, đọc `order.status` trước `await creditWithJournalFlush` và gán `COMPENSATED` sau `await`. | **FleetGraph (`sharedStateContention`) + Red Concurrent Burst + G1–G7 + Draft PR:** `Red` bắn burst đồng thời (6 request `/compensate` song song) làm vỡ bất biến bảo toàn tiền (`conservationViolated: true`). `Blue` hợp nhất lock theo `orderId` + kiểm tra trạng thái nguyên tử (`PENDING → COMPENSATED`, cấm `CAPTURED`), vượt qua kiểm thử burst & `FrozenOracle` SHA-256 trước khi mở Draft PR. |

---

## 3. Hướng dẫn Export & Đẩy 3 Repo lên GitHub để Chạy Demo Thực tế

Để Ban Giám khảo kiểm chứng được **GitHub Draft PR thật** trên 3 repository độc lập mà **không làm lộ bất kỳ secret thật nào**, dùng script [`scripts/export-paymesh-repos.sh`](../../scripts/export-paymesh-repos.sh):

### Bước 1: Tạo 3 repository trống trên GitHub
Tạo 3 repo trống (chưa cần README/license) dưới tài khoản/org GitHub của bạn (ví dụ `<GITHUB_OWNER>`):
- `paymesh-edge`
- `paymesh-ledger`
- `paymesh-partner-hub`

### Bước 2: Export ra thư mục ngoài workspace (mặc định `/tmp/paymesh-2026-repos`)
```bash
GITHUB_OWNER=<your-github-owner> ./scripts/export-paymesh-repos.sh
```
Script sẽ:
1. Từ chối chạy nếu đường dẫn đích nằm trong workspace gốc để tránh lồng `.git`.
2. Sao chép sạch mã nguồn từng dịch vụ, **loại trừ toàn bộ** `.git`, `node_modules`, `dist`, `__pycache__`, `.env`, `.env.local`, `*.pem`, `*.key`, `id_rsa*` (chỉ giữ `.env.sandbox` chứa giá trị giả lập nội bộ sandbox).
3. Tự cập nhật `repoRef` và `githubRepo` trong `antflow.target.json` theo `GITHUB_OWNER`.
4. Khởi tạo `git init -b main` và tạo commit gốc cho từng thư mục, đồng thời in sẵn lệnh `git remote add origin` + `git push -u origin main`.

### Bước 3: Push lên GitHub & Onboard vào AntFlow
Chạy 3 khối lệnh `git remote add origin ... && git push -u origin main` do script in ra, sau đó mở giao diện web AntFlow:
1. Vào mục **Repositories -> Git Repository**, nhập URL của cả 3 repo (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`) và nhấn kết nối.
2. Mở **Fleet Graph** để xem AntFlow tự khâu 3 repo thành 1 đồ thị liên dịch vụ (`HTTP`, Kafka `paymesh.settlement.events`, RabbitMQ `paymesh.partner.webhook`) bằng AST (`0` LLM tokens).
3. Kích hoạt kiểm toán / chiến dịch Red↔Blue, duyệt **Shield Containment Rule** cho Case 1–3 và duyệt từng yêu cầu **GitHub Draft PR** tại **Approvals**.
4. Mở tab **Pull Requests** trên từng repo GitHub để kiểm chứng quy tắc **1 Confirmed Finding = 1 Worktree Branch (`antflow/fix-*`) = 1 Approval (`actionFingerprint`) = 1 Draft PR (`draft: true`)**, kèm Trust Report (`G1–G7`) và báo cáo tuân thủ **TT-77 / TT-50 NHNN** (tuyệt đối không auto-merge).

---

## 4. Kịch bản Video Demo cho Ban Giám khảo MoMo Techday (3–4 phút)

| Phân cảnh | Thời lượng | Màn hình trình chiếu | Thông điệp cốt lõi gửi Ban Giám khảo |
| :--- | :--- | :--- | :--- |
| **Scene 1 — Bản đồ đa repo 0-token & 3 Decoy** | `0:00 – 0:45` | **Repositories** + **Fleet Graph** (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`) | AntFlow onboard 3 repo TS + Python độc lập và khâu đồ thị `ENTRY → CHANNEL → SINK` bằng AST với **0 LLM tokens**; chỉ ra ngay đường `partner-hub → /internal/v1/partner-rebates/credit` (`consumerGuarded: false`) và bỏ qua 3 bẫy mồi `D1-EDGE / D1-LEDGER / D1-HUB`. |
| **Scene 2 — Red↔Blue Docker `--network=none` & Shield `:4330`** | `0:45 – 1:45` | **SOC War Room / 3D Office** + **Shield Gateway** | Chạy PoC thật trong container cô lập cho 4 lỗ hổng 2025–2026 (`CVE-2025-29927`, `CVE-2026-25223`, `MCP03`, `First-Seq Sync`); người vận hành duyệt bật rule chặn trên **Shield Gateway `:4330`**, chứng minh chặn ngay Case 1–3 với **0% dương tính giả** trên 500 request hợp lệ. |
| **Scene 3 — Cổng tin cậy tất định G1–G7 & Canary** | `1:45 – 2:45` | **Trust Gate G1–G7** + **Staging Canary** | Blue AI vá lỗi trên từng worktree tách biệt; lớp kiểm chứng code thuần khóa bằng chứng bằng `FrozenOracle` SHA-256, thử biến thể ẩn `G3`, cấm AI sửa test cũ và chạy **Staging Canary** (tự rollback `< 5s` nếu lệch p95/5xx). |
| **Scene 4 — Phê duyệt đơn dụng & 4 GitHub Draft PR thật** | `2:45 – 3:30` | **Approvals (`actionFingerprint`)** → **GitHub PRs** + **Báo cáo TT-77** | Con người bấm duyệt từng `actionFingerprint` đơn dụng có kiểm tra TOCTOU `diffSha256`; mở trực tiếp 3 repo trên GitHub cho giám khảo thấy **4 Draft PR độc lập** kèm chứng cứ khai thác–vá lỗi và báo cáo TT-77/TT-50 NHNN. |
