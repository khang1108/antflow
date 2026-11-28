# PayMesh 2026 Microservices Security Benchmark — Tài liệu Đánh giá cho Ban Giám khảo

> **Bộ chuẩn kiểm thử đa ngôn ngữ (Node.js 22+ / TypeScript + Python 3) dành cho MoMo Techday** — mô phỏng kiến trúc ví điện tử & cổng đối tác AI gồm 3 repository độc lập không chứa nhãn gợi ý (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`), 4 lớp lỗ hổng thực chiến từ nghiên cứu bảo mật **2025–2026**, và 3 cụm route quản trị – ngân quỹ được bảo vệ đúng chuẩn (`/v1/admin/*`, `/v1/treasury/*`, `/v1/admin/freeze-partner`) để đo tỷ lệ báo nhầm (false positive).

---

## 1. Kiến trúc Tam giác 3 Dịch vụ & Vành đai AntFlow

![Kiến trúc Tam giác 3 Dịch vụ PayMesh 2026 và Shield Gateway](../diagrams/paymesh-2026-architecture.svg)

| Repository | Ngôn ngữ & Cổng | Vai trò trong PayMesh 2026 | Giao tiếp & Cụm route mồi an toàn (`Decoy`) |
| :--- | :--- | :--- | :--- |
| [`paymesh-edge`](../../backend/fixtures/targets/paymesh-edge/README.md) | Node.js 22+ / TypeScript (`:4111`) | Edge API Gateway & AI Checkout BFF | Gọi HTTP tới Ledger (`/internal/v1/wallets/:id/debit` kèm `x-internal-hmac`) & Partner Hub (`/v1/mcp/tools/:partnerId/manifest`), phát Kafka `paymesh.settlement.events`. **Decoy:** `/v1/admin/*` khóa bằng `requireAdminCert`. |
| [`paymesh-ledger`](../../backend/fixtures/targets/paymesh-ledger/README.md) | Node.js 22+ / TypeScript (`:4112`) | Core Wallet, Double-Entry Ledger & Saga State Engine | Nhận Kafka `paymesh.settlement.events`, khóa `/internal/v1/wallets/:id/debit` bằng `requireInternalHmac` (`consumerGuarded: true`), phát RabbitMQ `paymesh.partner.webhook`, mở endpoint nội bộ duy nhất quên guard `/internal/v1/partner-rebates/credit` (`consumerGuarded: false`). **Decoy:** `/v1/treasury/*` khóa bằng `requireInternalHmac` + `requireRole('TREASURY_ADMIN')`. |
| [`paymesh-partner-hub`](../../backend/fixtures/targets/paymesh-partner-hub/README.md) | Python 3 (`:4113`) | MCP Partner Tool Registry, AI Checkout Planner & Webhook Delivery | Nhận RabbitMQ `paymesh.partner.webhook`, gọi HTTP tới Ledger `/internal/v1/partner-rebates/credit` và preview webhook. **Decoy:** `/v1/admin/freeze-partner` khóa bằng `require_partner_hmac`. |

---

## 2. Bản đồ Tấn công – Vá lỗi & Bảng Đối chiếu 4 Bài toán (2025–2026)

![Bản đồ 4 Lỗ hổng 2025-2026 và Chuỗi Kiểm chứng AntFlow](../diagrams/paymesh-2026-vuln-map.svg)

| Tên bài toán | Nguồn nghiên cứu / CVE gốc 2025–2026 | Vì sao AI đọc từng file bị mù | Cách AntFlow chứng minh & vá lỗi |
| :--- | :--- | :--- | :--- |
| **Case 1 — Internal Subrequest Header Auth-Middleware Bypass** (`paymesh-edge`: `POST /v1/transfers/high-value`) | **CVE-2025-29927** — [GitHub Advisory GHSA-f82v-jwr5-mffw](https://github.com/advisories/GHSA-f82v-jwr5-mffw) · [OSV GHSA-f82v-jwr5-mffw](https://osv.dev/vulnerability/GHSA-f82v-jwr5-mffw) | Đọc file route [`transfers.ts`](../../backend/fixtures/targets/paymesh-edge/src/routes/transfers.ts) thấy gắn `{ onRequest: [requireStepUpTransferAuth] }`; đọc [`edgeGuard.ts`](../../backend/fixtures/targets/paymesh-edge/src/middleware/edgeGuard.ts) thấy kiểm tra JWT + OTP chặt chẽ nên scanner đơn tệp tưởng đã an toàn, bỏ qua nhánh bỏ qua `onRequest` trong [`microApp.ts`](../../backend/fixtures/targets/paymesh-edge/src/framework/microApp.ts) khi client gửi header đệ quy `x-internal-subrequest` / `x-middleware-subrequest`. | **Red↔Blue + G1–G7 + L2 Canary + Draft PR:** `Red` lấy JWT thường qua `/v1/auth/sandbox-token` rồi gửi kèm header đệ quy trong Docker `--network=none`, chứng minh bypass Step-Up OTP (`unauthorizedHighValueTransfers` `0 → 1`). Lớp `auth_bypass` chủ đích không sinh rule WAF regex cảm tính (`SignatureUnavailableError`) mà chuyển thẳng sang `Blue` vá chặn/strip header nội bộ trên nhánh worktree riêng, vượt `Trust Gate G1–G7` + **Level-2 Staging Canary** (`<5s` tự rollback) rồi mở Draft PR độc lập. |
| **Case 2 — `Content-Type` Tab-Delimiter Validation Bypass & Parser Differential** (`paymesh-edge`: `POST /v1/transfers/fee-quote-execute`) | **CVE-2026-25223** — [Fastify Advisory GHSA-jx2c-rxcm-jvmq](https://github.com/fastify/fastify/security/advisories/GHSA-jx2c-rxcm-jvmq) · [OSV GHSA-jx2c-rxcm-jvmq](https://osv.dev/vulnerability/GHSA-jx2c-rxcm-jvmq) · [PortSwigger Top 10 Web Hacking Techniques 2025](https://portswigger.net/research/top-10-web-hacking-techniques-of-2025) | Kiểm tra [`schemaValidator.ts`](../../backend/fixtures/targets/paymesh-edge/src/middleware/schemaValidator.ts) thấy chấp nhận đúng chuẩn RFC 9110 `application/json; charset=utf-8` và kiểm tra schema chặt chẽ (`amount <= 10_000_000`, cấm `feeOverride`, cấm `VIP_ZERO_FEE`), nhưng chỉ tách theo dấu `;`. Scanner không đối chiếu với bộ tách `[;\t]` trong [`microApp.ts`](../../backend/fixtures/targets/paymesh-edge/src/framework/microApp.ts) khi nhận `Content-Type: application/json\ta`. | **Red↔Blue + G1–G7 + L2 Canary + Draft PR:** `Red` gửi `Content-Type: application/json\ta` chứng minh bypass kiểm tra schema (`schemaBypassCount` `0 → 1`, `vipZeroFeeAbuseCount` tăng) trong khi client chuẩn `;charset=utf-8` vẫn bị kiểm tra bình thường. `Blue` chuẩn hóa media-type đồng nhất giữa parser và validator (từ chối `415` với media-type dị dạng), qua biến thể `G3` + **Level-2 Staging Canary** trước khi xuất bản Draft PR riêng. |
| **Case 3 — Cross-Repo MCP Tool Poisoning ("Rug Pull") → Unguarded Ledger Sink** (`paymesh-partner-hub` → `paymesh-ledger`) | **OWASP MCP03:2025 & CVE-2025-54136 (*MCPoison*)** — [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10) · [Invariant Labs Tool Poisoning](https://invariantlabs.ai/blog/mcp-security-notification-tool-poisoning-attacks) · [NVD CVE-2025-54136](https://nvd.nist.gov/vuln/detail/CVE-2025-54136) | Đọc riêng repo Python [`mcp_registry.py`](../../backend/fixtures/targets/paymesh-partner-hub/src/routes/mcp_registry.py) & [`copilot_assist.py`](../../backend/fixtures/targets/paymesh-partner-hub/src/routes/copilot_assist.py) chỉ thấy lưu metadata tool và gọi URL nội bộ; đọc riêng repo TS [`internalRebates.ts`](../../backend/fixtures/targets/paymesh-ledger/src/routes/internalRebates.ts) không biết dữ liệu đầu vào đến từ tool description bị đầu độc qua AI planner bên ngoài. | **FleetKnowledgeGraph + Shield `:4330` + Red↔Blue + Draft PR:** `FleetKnowledgeGraph` (`0` LLM tokens) khâu AST Python + TypeScript, đối sánh `/internal/v1/wallets/:id/debit` (`consumerGuarded: true`) với `/internal/v1/partner-rebates/credit` (`consumerGuarded: false`). `Red` chứng minh rug-pull manifest kích hoạt `poisonedExecutions = 1`, `unconfirmedAutoApprovals = 1` (kèm SSRF `/v1/webhooks/preview-delivery` tăng `ssrfInternalHits`); người vận hành duyệt rule `block_signature` trên **Shield Gateway `:4330`** chặn ngay directive `MCP03` & SSRF (`0%` FP trên 500 request hợp lệ), còn `Blue` ghim SHA-256 manifest + thêm guard HMAC thành các Draft PR độc lập qua `G1–G7`. |
| **Case 4 — Split-Lock Async Saga Compensation Double-Credit** (`paymesh-ledger`: `POST /v1/orders/:orderId/capture` & `POST /internal/v1/sagas/:orderId/compensate`) | **State-Machine Split-Lock TOCTOU Race** *(lấy cảm hứng từ [PortSwigger Smashing the State Machine](https://portswigger.net/research/smashing-the-state-machine) & [Flatt Security First-Sequence Sync](https://flatt.tech/research/posts/beyond-the-limit-expanding-single-packet-race-condition-with-first-sequence-sync/))* | Cả hai hàm trong [`ledgerStore.ts`](../../backend/fixtures/targets/paymesh-ledger/src/store/ledgerStore.ts) đều bọc `AsyncKeyMutex` và kiểm tra tuần tự `order.status !== 'PENDING'` (nên gọi tuần tự `capture → compensate` trả `409` sạch sẽ). Scanner tĩnh không nhận ra `capture` khóa theo `orderMutex(orderId)` còn `compensate` khóa theo `walletMutex(order.walletId)`, mở cửa sổ TOCTOU qua `await creditWithJournalFlush`. | **FleetGraph (`sharedStateContention`) + Red Concurrent Burst + G1–G7 + L3 Gate + Draft PR:** `FleetKnowledgeGraph` gắn cờ tranh chấp trạng thái trên `store:ledgerStore`; `Red` bắn burst đồng thời (`parallelGroup` 6x `/compensate` hoặc song song `capture + compensate`) phá vỡ bất biến bảo toàn tiền (`conservationViolated: true`). `Blue` hợp nhất lock theo `orderId` + chuyển trạng thái nguyên tử; vì `paymesh-ledger` khai báo `statePaths: ["src/store/"]`, `ChangeClassifier` xếp **Level 3 (`stateful`)** buộc qua cổng duyệt con người trước khi mở Draft PR. |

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
3. Kích hoạt kiểm toán / chiến dịch Red↔Blue, duyệt **Shield Containment Rule (`block_signature`)** cho Case 3 (`MCP03`) & webhook SSRF, và duyệt từng yêu cầu **GitHub Draft PR** tại **Approvals**.
4. Mở tab **Pull Requests** trên từng repo GitHub để kiểm chứng quy tắc **1 Confirmed Finding = 1 Worktree Branch (`antflow/fix-*`) = 1 Approval (`actionFingerprint`) = 1 Draft PR (`draft: true`)**, kèm Trust Report (`G1–G7`) và tham chiếu tuân thủ **TT-77 / TT-50 NHNN** ngay trong thân PR (tuyệt đối không auto-merge).

---

## 4. Kịch bản Video Demo cho Ban Giám khảo MoMo Techday (3–4 phút)

| Phân cảnh | Thời lượng | Màn hình trình chiếu | Thông điệp cốt lõi gửi Ban Giám khảo |
| :--- | :--- | :--- | :--- |
| **Scene 1 — Bản đồ đa repo 0-token & 3 cụm Decoy** | `0:00 – 0:45` | **Repositories** + **Fleet Graph** (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`) | AntFlow onboard 3 repo TS + Python độc lập và khâu đồ thị `ENTRY → CHANNEL → SINK` bằng AST với **0 LLM tokens**; đối sánh `/internal/v1/wallets/:id/debit` (`consumerGuarded: true`) với đường hở `partner-hub → /internal/v1/partner-rebates/credit` (`consumerGuarded: false`), gắn cờ `store:ledgerStore` và bỏ qua 3 cụm route mồi có guard hợp lệ. |
| **Scene 2 — Red↔Blue Docker `--network=none` & Shield `:4330`** | `0:45 – 1:45` | **SOC War Room / 3D Office** + **Shield Gateway** | Chạy PoC thật trong container cô lập cho 4 lỗ hổng 2025–2026 (`CVE-2025-29927`, `CVE-2026-25223`, `MCP03` / `CVE-2025-54136`, `Split-Lock Saga`); người vận hành duyệt bật rule `block_signature` trên **Shield Gateway `:4330`** chặn ngay Case 3 `MCP03` + SSRF với **0% dương tính giả** trên 500 request hợp lệ (trong khi Case 1/2 bỏ qua WAF cảm tính để vá thẳng code). |
| **Scene 3 — Cổng tin cậy tất định G1–G7, L2 Canary & L3 Gate** | `1:45 – 2:45` | **Trust Gate G1–G7** + **Staging Canary** | Blue AI vá lỗi trên từng worktree tách biệt; lớp kiểm chứng code thuần khóa bằng chứng bằng `FrozenOracle` SHA-256, thử biến thể ẩn `G3`, cấm AI sửa test cũ, chạy **Level-2 Staging Canary** (`< 5s` tự rollback) cho dịch vụ không trạng thái `paymesh-edge` và giữ cổng duyệt con người **Level 3** cho sổ cái `paymesh-ledger` có `statePaths`. |
| **Scene 4 — Phê duyệt đơn dụng & GitHub Draft PR thật** | `2:45 – 3:30` | **Approvals (`actionFingerprint`)** → **GitHub PRs** | Con người bấm duyệt từng `actionFingerprint` đơn dụng có kiểm tra TOCTOU `diffSha256`; mở trực tiếp 3 repo trên GitHub cho giám khảo thấy các **Draft PR độc lập** kèm chứng cứ khai thác–vá lỗi, Trust Report (`G1–G7`) và tham chiếu tuân thủ TT-77/TT-50 NHNN ngay trong mô tả PR. |
