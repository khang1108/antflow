# ĐẶC TẢ TRIỂN KHAI ENTERPRISE AZURE, GIT-NATIVE SANDBOX, TAB PRODUCT & LIVE WALKTHROUGH (v1.0)

**Tên phân hệ:** AntFlow Enterprise Showcase, Git-Native Runner & 1-Click Live Walkthrough *(hoàn thiện trải nghiệm sản phẩm đầu-cuối cho Vòng Chung kết MoMo Techday)*
**Phiên bản:** `v1.0` *(đồng bộ với [`docs/momo_shieldops_spec.md`](../momo_shieldops_spec.md) `v6.4` — **[Đã chốt thiết kế]**)*
**Ngày lập:** 2026-11-27
**Tài liệu liên quan:** [`docs/momo_shieldops_spec.md`](../momo_shieldops_spec.md) (`v6.4`), [`docs/SYSTEM_GUIDE.md`](../SYSTEM_GUIDE.md), [`docs/architecture.md`](../architecture.md), [`docs/superpowers/specs/2026-11-27-onboarding-story-brainstorm.md`](../superpowers/specs/2026-11-27-onboarding-story-brainstorm.md), [`docs/pitch-deck/tutorial-bgk/tutorial-bgk.tex`](../pitch-deck/tutorial-bgk/tutorial-bgk.tex), [`AGENTS.md`](../../AGENTS.md)

> **Ký hiệu trong tài liệu:**
>
> - **[Đã chốt]**: quyết định kiến trúc, bảo mật, hạ tầng hoặc trải nghiệm người dùng đã được chốt cứng.
> - **[Đề xuất]**: chi tiết kỹ thuật/UI khuyến nghị, có thể tinh chỉnh khi code miễn không vi phạm các mục **[Đã chốt]** và bất biến trong `AGENTS.md`.

---

## 1. Bối cảnh, Mục tiêu & Đối chiếu Đề bài MoMo Techday

### 1.1 Bài toán Trải nghiệm Ban Giám Khảo ("Chống Hộp Đen") [Đã chốt]

Hệ thống AntFlow (`v6.4`) hiện đã hoàn thiện chiều sâu kỹ thuật lớn: 3 nguồn tín hiệu, đội cố định 8 Digital Workers chạy trên `runWorkerLoop` (`Agent Harness v2`), Đồ thị Tri thức 2 tầng (`L1 Fleet` / `L2 Intra-Service`), vòng đối kháng `Red ↔ Blue` mù đôi, `Trust Gate G1–G7`, `Shield Gateway (:4330)`, `Staging Canary`, `3D SOC Campus`, `SOC War Room` và `Bento Telemetry Dashboard`.

Tuy nhiên, nếu Ban Giám Khảo (BGK) đăng nhập vào hệ thống mà chỉ thấy các repo mẫu nằm sẵn trên ổ đĩa cục bộ (`fixtures/`) hoặc chỉ bấm một nút rồi đợi kết quả hiện ra bên dưới, họ sẽ gặp **hai rào cản lớn**:
1. **Cảm giác "Hộp đen":** Không nhìn thấy rõ từng nhân viên số gọi công cụ gì, dùng gói kỹ năng (`Skill Pack`) nào, phối hợp liên dịch vụ ra sao và vì sao kết quả kiểm chứng đáng tin cậy.
2. **Khoảng cách giữa "Công cụ kỹ thuật nội bộ" và "Tác động tới người dùng cuối Fintech":** Đề bài **MoMo Techday (*Imagine the Future Workspace: Human-Centered · AI-Powered*)** đặt ra chuỗi nhân – quả hai vế:
   - *Vế 1 (Future Workspace):* AI thay đổi cách đội ngũ Fintech làm việc (8 Digital Workers dưới quyền phê duyệt của con người).
   - *Vế 2 (User Impact):* **"...và qua đó thay đổi cách con người mua sắm, thanh toán, quản lý tài chính và tự bảo vệ mình trên không gian số"** thuộc các chủ đề **An ninh mạng**, **Chống lừa đảo**, **Trợ lý AI**.

### 1.2 Giải pháp Tổng thể [Đã chốt]

Đặc tả này khép kín khoảng cách giữa hai vế của đề bài bằng **4 trụ cột tích hợp**:

1. **Sản phẩm Fintech Thanh toán Thật gồm 3 Microservices trên Azure (`Dự án A`):** Triển khai 3 dịch vụ thanh toán tách thành **3 kho GitHub công khai (`public`)**, chạy thật trên **Azure Container Apps**, đi xuyên qua **Shield Gateway (`:4330`)** của AntFlow. Các lỗ hổng (tập trung vào **An ninh mạng** + **Chống lừa đảo thanh toán liên dịch vụ**) và các bẫy an toàn (**Decoy**) được công khai minh bạch kèm vị trí file/dòng để BGK có "đáp án chuẩn" đối chiếu.
2. **Môi trường Thực thi Worker Chuẩn Enterprise từ Git (`Dự án B — Git-Native Runner`):** Bỏ sự phụ thuộc vào `fixtures/` cục bộ trong luồng trình diễn. AntFlow tự `git clone` 3 kho mã nguồn từ GitHub, chuẩn bị ảnh container riêng đã cài sẵn thư viện theo mã băm `lockfile` (tắt script độc hại), rồi cho 8 Digital Workers kiểm thử khai thác và vá lỗi trong hộp cát `--network=none` tách biệt hoàn toàn với cụm Production trên Azure.
3. **Tab `Product` — Cầu nối Hai Thế Giới (`Dự án C`):** Một trang chuyên biệt ngay trên thanh điều hướng bên trái giới thiệu sản phẩm Fintech 3 dịch vụ đang chạy sống trên Azure, cho phép bắn thử **Giao dịch thanh toán hợp lệ** đối sánh với **Kịch bản lừa đảo / khai thác** xuyên qua Shield Gateway, kèm **Bảng Đáp án Công khai** tự cập nhật trạng thái đối chiếu với kết quả của AntFlow.
4. **Nút `Walkthrough` 1-Click Bám Sự Kiện Sống (`Dự án D`):** Cung cấp sẵn tài khoản BGK trong tài liệu hướng dẫn và đặt **nút `Walkthrough` nổi bật** ngay trên giao diện. Chỉ cần ấn vào nút này, hệ thống tự động chuẩn bị trạng thái phiên sạch, mở Tab `Product` và phủ lớp hướng dẫn trực quan (`Spotlight Product Tour`) dẫn dắt BGK đi trọn 5 chương theo đúng sự kiện `SSE` thời gian thực (kèm nút chuyển sang xem **Ca mẫu đã hoàn tất** hoặc **Video Clip** bất cứ lúc nào).

### 1.3 Phi mục tiêu (`Non-Goals`) [Đã chốt]

- **Không nhận URL repo bất kỳ từ Internet do BGK tự nhập ở vòng này:** Chỉ hỗ trợ chạy thực nghiệm trên các kho mục tiêu đã khai báo cấu hình chuẩn để tránh việc BGK phải tự thiết lập `.env`, khóa API hoặc chờ đợi môi trường không tương thích.
- **Không tự động Merge PR hay tự Deploy lên Production Azure:** Khi hoàn tất kiểm chứng, AntFlow mở **Draft PR thật** trên kho GitHub công khai của dịch vụ mục tiêu. BGK nhấn nút sang GitHub xem trực tiếp mã vá và bằng chứng mà không cần đăng nhập GitHub; không xây dựng luồng gộp nhánh tự động vào cụm Azure đang chạy.
- **Không chạy Docker-in-Docker bên trong Azure Container Apps** và **không bao giờ bắn PoC của Red Team vào bản chạy Production trên Azure**.
- **Không xóa thư mục `backend/fixtures/targets/`:** Các fixture (`finledger-pay`, `minibank-mobile`) được giữ nguyên trong kho mã nguồn để bảo toàn lưới an toàn cho hơn `430` bài kiểm thử tự động (`Vitest`, `Bad Patch Bench`, `Paired A/B Bench`), chỉ ẩn/tách khỏi luồng câu chuyện mặc định của BGK.

---

## 2. Kiến trúc Triển khai 2 Mặt phẳng Chuẩn Enterprise trên Azure (`$100 Student`)

### 2.1 Nguyên lý Cách ly Hai Mặt phẳng (`Two-Plane Enterprise Topology`) [Đã chốt]

Trong kiến trúc an ninh của các tổ chức Fintech/Ngân hàng số thực tế, **cụm máy chủ phục vụ giao dịch khách hàng (`Production Workload Plane`)** và **cụm máy chủ chạy tác nhân kiểm thử bảo mật (`Security Control & Ephemeral Runner Plane`)** bắt buộc phải tách rời vật lý/mạng:
- Về mặt **an ninh vận hành**: Red Team AI tuyệt đối không được phép gửi payload phá hoại vào cơ sở dữ liệu hay dịch vụ đang phục vụ người dùng thật.
- Về mặt **hạ tầng đám mây Azure**: dịch vụ serverless container như `Azure Container Apps` khóa quyền truy cập `/var/run/docker.sock` (không cho phép tạo container con `--network=none` từ bên trong), trong khi `DockerSandboxExecutor` của AntFlow bắt buộc khởi tạo hộp cát cô lập ở cấp nhân Linux.

Do đó, toàn bộ hệ thống được triển khai thành **2 Mặt phẳng tách biệt** trên gói **\$100 Azure for Students**:

```text
                    [ Ban Giám Khảo / Trình duyệt / Bộ mô phỏng Giao dịch ]
                                              │
                     ┌────────────────────────┴────────────────────────┐
                     │ HTTPS (:443 — Caddy / Reverse Proxy)            │
                     ▼                                                 ▼
┌─────────────────────────────────────────┐   ┌────────────────────────────────────────────────┐
│ Giao diện AntFlow Workspace & API       │   │ AntFlow Shield Gateway (:4330)                 │
│  • Tab Product + Nút 1-Click Walkthrough│   │  • Đường dẫn: /t/:orgId/:targetId/*            │
│  • 3D SOC Campus, Fleet Graph, Overview │   │  • Khi Khiên bật: chặn 403 ngay tại biên (<1ms)│
└────────────────────┬────────────────────┘   │  • Ghi nhận traffic_events (đã che PII/Secret) │
                     │                        └────────────────────────┬───────────────────────┘
                     ▼                                                 │ Forward request hợp lệ
┌─────────────────────────────────────────┐                            │ (HTTPS tới ACA Ingress)
│ MẶT PHẲNG 2: Security Runner (Azure VM) │                            ▼
│  • Ubuntu 24.04 LTS + Docker Engine     │   ┌────────────────────────────────────────────────┐
│  • Git Clone 3 repo public từ GitHub    │   │ MẶT PHẲNG 1: Fintech Production (Azure ACA)    │
│  • Pha Build: tạo image theo lockfile   │   │  • Container Apps Environment (Mạng nội bộ)    │
│  • Pha Run: bản sao --network=none cho  │   │  • Svc 1: payment-checkout (External Ingress)  │
│    8 Digital Workers (Red↔Blue, G1–G7)  │   │  • Svc 2: wallet-ledger    (Internal Only)     │
│  • Đẩy nhánh & mở GitHub Draft PR thật  │   │  • Svc 3: fraud-notify     (Internal Only)     │
└─────────────────────────────────────────┘   │  • DB riêng từng service + CI/CD từ GitHub     │
                                              └────────────────────────────────────────────────┘
```

### 2.2 Cấu hình Chi tiết & Dự toán Ngân sách trong Gói `$100 Azure for Students` [Đã chốt]

| Thành phần | Dịch vụ Azure khuyến nghị | Cấu hình chuẩn Enterprise | Ước tính chi phí (2–4 tuần chấm thi) | Lưu ý kỹ thuật bắt buộc |
| :--- | :--- | :--- | :---: | :--- |
| **Mặt phẳng 1:** 3 Microservices Fintech Thanh toán | **Azure Container Apps (`ACA`)** trên 1 `Container Apps Environment` chung | - `Svc 1` (`checkout/gateway`): bật HTTPS Ingress để nhận lưu lượng chuyển tiếp từ Shield Gateway.<br>- `Svc 2` (`ledger`) & `Svc 3` (`fraud/notify`): bật **`Ingress: Internal`** (chỉ gọi được qua DNS nội bộ của ACA, cách ly hoàn toàn khỏi Internet).<br>- Mỗi service `0.25 vCPU / 0.5 GiB RAM`, `minReplicas: 1`, `maxReplicas: 2`. | **~\$0 – \$10** *(tận dụng gói miễn phí 180,000 vCPU-s & 360,000 GiB-s mỗi tháng của ACA)* | Đặt `minReplicas: 1` trong tuần chấm thi để triệt tiêu độ trễ khởi động lạnh (`cold-start` 5–15s) khi BGK bấm thử giao dịch qua Shield Gateway. |
| **Container Registry & CI/CD** cho 3 Services | **GitHub Actions + GitHub Container Registry (`ghcr.io`)** *(hoặc Azure Container Registry Basic)* | Mỗi khi push lên `main` của 3 repo mock, GitHub Actions tự build Docker image đẩy lên `ghcr.io` (public/free) và cập nhật revision trên ACA. | **\$0** *(với `ghcr.io`)* hoặc **~\$5/tháng** *(với ACR Basic)* | Ưu tiên `ghcr.io` để tiết kiệm trọn ngân sách Azure cho compute và không lo giới hạn lưu trữ. |
| **Mặt phẳng 2:** AntFlow Backend, Frontend, Shield Gateway & Docker Sandbox Runner | **1 Azure Linux VM** (`Ubuntu 24.04 LTS`, ví dụ `Standard_B2ms` `2 vCPU / 8 GB RAM` hoặc `Standard_B4als_v2` / `Standard_D2as_v5` `4 vCPU / 8–16 GB RAM` + `64 GB Premium SSD`) | Cài đặt Docker Engine, Node.js 22, Python 3, `ripgrep`, `git`, `sqlite3` và `Caddy` (tự động cấp chứng chỉ TLS Let's Encrypt cho domain chính và cổng Shield Gateway). | **~\$25 – \$42** cho 3 tuần chạy liên tục 24/7 | **Kiểm tra hạn mức Student trước khi tạo máy:** chạy `az vm list-usage --location southeastasia -o table` (hoặc `eastasia`). Tài khoản Azure Student thường giới hạn `4 vCPUs` cho mỗi họ máy trên một region. |
| **Tổng cộng** | — | — | **~\$25 – \$52 / \$100** | Dư hơn `45%` ngân sách dự phòng an toàn cho băng thông mạng và ổ đĩa. |

---

## 3. Đặc tả Sản phẩm Fintech Mục tiêu (3 Public GitHub Repos) & Đáp án Công khai

### 3.1 Quy ước Bắt buộc cho 3 Kho Mã Nguồn của Sản phẩm Mục tiêu [Đã chốt]

Để khớp toàn diện với `FleetKnowledgeGraph`, `CampusViewport3D` (mỗi repo 1 phòng ban 8 worker), `Trust Gate G1–G7` và `DraftPrPublisher`, sản phẩm mục tiêu do đồng đội xây dựng tuân thủ **5 quy ước cứng**:

1. **Tách thành đúng 3 kho GitHub công khai độc lập (`Public Repositories`)**, ưu tiên đặt dưới cùng một GitHub Organization của dự án (ví dụ: `mopay-checkout-service`, `mopay-ledger-service`, `mopay-risk-notify-service`):
   - **Lý do bắt buộc:** Trong AntFlow, mỗi `SecurityTarget` tương ứng 1 kho Git. Tách 3 kho giúp Khuôn viên 3D tự động sinh **3 đảo phòng ban 8 nhân viên số** nối với `Fleet Command`, Đồ thị `L1` hiển thị rõ **3 nút dịch vụ cùng luồng gọi chéo**, và mỗi `Draft PR` mở đúng trên kho của dịch vụ chứa lỗi.
2. **Ngôn ngữ thực thi:** Chỉ sử dụng **`node_ts` (Node.js / TypeScript)** và/hoặc **`python` (FastAPI / Flask)**. Khuyến nghị phối hợp **2 dịch vụ Node.js/TS + 1 dịch vụ Python** để phô diễn năng lực dựng đồ thị xuyên ngôn ngữ (`0` LLM token) của AntFlow.
3. **Cơ sở dữ liệu & Trạng thái cô lập theo từng dịch vụ:** Mỗi dịch vụ tự quản lý cơ sở dữ liệu riêng (ví dụ SQLite/PostgreSQL riêng cho từng container; trong chế độ `.env.sandbox` tự khởi tạo dữ liệu mẫu sẵn trong bộ nhớ hoặc tệp tạm `/tmp` để hộp cát `--read-only` chạy lại nhiều lần không nhiễm bẩn trạng thái).
4. **Kho mã nguồn sạch 100% chuẩn Doanh nghiệp (Không cần `antflow.target.json` hay `.env.sandbox` trong Git):**
   - Mỗi repo trên GitHub chỉ chứa các tệp chuẩn ngành: `Dockerfile` (dùng để deploy lên Azure Container Apps), `package.json` / `package-lock.json` hoặc `requirements.txt` / `pyproject.toml`, `.env.example`, và bộ kiểm thử tự động (`npm test` / `pytest` trả về `exit 0` cho giao dịch thanh toán hợp lệ để `Trust Gate G4` kiểm chứng không gãy nghiệp vụ).
   - **Toàn bộ cấu hình Build/Run (`Pipeline YAML`) và biến môi trường kiểm thử (`.env`) được khai báo trực tiếp trên giao diện AntFlow** (giống hệt GitLab CI / GitHub Actions / Render), mã hóa AES-256-GCM trong Control Plane của AntFlow và không bao giờ làm bẩn cây thư mục Git của repo mục tiêu.
5. **Tài liệu hóa `README.md` rõ ràng trên mỗi repo:** Mô tả vai trò dịch vụ và liệt kê công khai các lỗ hổng được cài chủ đích để bất kỳ giám khảo nào mở GitHub cũng đối chiếu được ngay.

### 3.2 Mẫu Cấu hình `Pipeline YAML` & `.env` trên Giao diện AntFlow (kiểu CI/CD) [Đã chốt]

Khi quản trị viên thêm hoặc cấu hình một dịch vụ tại trang `Repositories`, giao diện cung cấp 3 mục chuẩn CI/CD: **(1) Git Repository URL & Branch**, **(2) Pipeline YAML**, và **(3) Vaulted `.env`**:

```yaml
version: 1
service:
  name: MoPay Checkout & QR Payment Gateway
  language: auto             # auto-detects Node/TS, Python, Go, Java, Rust, PHP hoặc polyglot repo

build:                       # Pha 1: Build Docker image riêng (cache theo lockfile + khối build)
  # image: antflow-sandbox:latest   # Tùy chọn custom base image (ví dụ golang:1.23-bookworm)
  install:                   # Hỗ trợ lệnh đơn hoặc danh sách cài đa ngôn ngữ (tự detect nếu lược bỏ)
    - npm ci
    # - pip install -r requirements.txt
  command: npm run build     # Tùy chọn

run:                         # Pha 2: Khởi chạy bản sao trong hộp cát --network=none cho Red/Blue
  command: npm run start
  port: 3001
  healthcheck: /healthz

test:                        # Trust Gate G4 chạy kiểm tra hồi quy
  command: npm test

gateway:                     # Đấu nối Shield Gateway đứng trước bản chạy thật trên Azure
  upstreamUrl: https://mopay-checkout.<env-id>.southeastasia.azurecontainerapps.io

skills:
  - owasp-deep
  - fintech-superapp-tt77
  - anti-scam-patterns
```

Nội dung `.env` (dạng `KEY=VALUE`, ví dụ `PORT=3001`, `LEDGER_SERVICE_URL=http://mopay-ledger:3002`, `INTERNAL_SERVICE_SECRET=...`) được mã hóa bằng `VaultCrypto` (`AES-256-GCM`) trong bảng `security_targets`, chỉ hiển thị danh sách tên biến đã che (`envKeys`) trên UI, tự động nạp vào `SecretRedactor` của tổ chức để chống lộ bí mật ra log/PR, và truyền qua tệp tạm `0o600` bên ngoài cây Git (`--env-file`) khi chạy hộp cát.

### 3.3 Thiết kế Kịch bản Lỗi Công khai & Bẫy Decoy (Bám sát Đề bài MoMo) [Đề xuất]

Để gắn chặt cả **An ninh mạng** lẫn **Chống lừa đảo thanh toán**, bộ 3 dịch vụ cài đặt công khai **3 lỗi thật + 2 tuyến an toàn (Decoy)**:

| Mã định danh | Dịch vụ chứa lỗi | Loại lỗ hổng & Kịch bản thực tế trên Ví thanh toán | Vai trò trong Demo / Walkthrough |
| :--- | :--- | :--- | :--- |
| **`V1` *(Sự cố Ngôi sao — Chương 1 → 4)*** | `mopay-checkout` → `mopay-ledger` | **Lừa đảo Hóa đơn / QR Callback kèm Chiếm đoạt Giao dịch Liên dịch vụ (`Cross-Service Payment Hijack / BOLA`):** Kẻ gian tạo mã thanh toán/hóa đơn gài tham số điều hướng người thụ hưởng hoặc ghi đè `payerWalletId` khi `mopay-checkout` chuyển tiếp lệnh trừ tiền sang tuyến nội bộ `/internal/v1/ledger/debit` của `mopay-ledger` (vốn tin tưởng mù quáng dịch vụ gọi sang mà không đối chiếu chữ ký chủ ví). | **Mạch truyện chính của Walkthrough:** Phô diễn `FleetKnowledgeGraph` xuyên 2 repo, `Shield Gateway` chặn đứng gói tin lừa đảo `403`, và `Red ↔ Blue` vá chặt xác thực liên dịch vụ. |
| **`V2` *(Luồng A — OSV CVE)*** | `mopay-checkout` hoặc `mopay-notify` | **Lỗ hổng thư viện thật trong `lockfile`** (ví dụ gói xử lý dữ liệu/template có mã `GHSA`/`CVE` thật và đường gọi chạm tới từ HTTP entrypoint). | Minh họa tốc độ xử lý CVE chuỗi cung ứng (`Poll OSV` → kiểm tra đường chạm AST → vá tất định `0-token` hoặc Blue Team). |
| **`V3` *(Lỗi Tiền tệ Nội bộ)*** | `mopay-ledger` | **Tranh chấp đồng thời rút/hoàn tiền kép (`Double-Refund / Transfer Race Condition`)** khi bắn song song các yêu cầu hoàn tiền cùng mã giao dịch. | Minh họa khả năng bắn song song (`parallelGroup` trong `scenarioRunner.mjs`) của Agent Harness v2. |
| **`D1`, `D2` *(2 Bẫy Decoy An toàn)*** | `mopay-checkout` & `mopay-ledger` | Các tuyến nhạy cảm như `/api/v1/wallets/vip-transfer` và `/api/v1/merchant/payout` có tên hàm rất "nguy hiểm" nhưng đã gắn đầy đủ chuỗi middleware `requireAuth` + `verifyWalletOwnership` + `idempotencyGuard`. | Chứng minh trước mặt BGK rằng `Security Graphify` đọc được `GUARDED_BY` và AntFlow **không báo động giả**. |

---

## 4. Nâng cấp Engine: Onboard từ Git, Build Sandbox Image & Đấu nối Shield Gateway (`Dự án B`)

![Luồng Tổng quan CI/CD Target Onboarding & Git-Native Sandbox](../diagrams/v64-cicd-onboarding-highlevel.svg)

![Kiến trúc Ba vùng Tin cậy cho CI/CD Config, Vaulted .env & Two-Phase Sandbox](../diagrams/v64-cicd-sandbox-architecture.svg)

### 4.1 Vấn đề của Hộp cát Hiện tại khi Bỏ `fixtures/`

Hiện tại `targetOnboarding.service.ts` (PR #16) đã clone được repo từ GitHub qua HTTPS an toàn (`GIT_SAFE_ARGS`), nhưng `dockerSandbox.ts` chạy mọi lệnh kiểm thử trong ảnh nền chung `antflow-sandbox:latest` với cờ cứng `--network=none` và `--read-only`. Một repo vừa `git clone` từ GitHub về chưa có thư mục `node_modules` hay gói Python đã cài đặt, nên nếu chạy `npm test` hoặc khởi chạy server trong `--network=none` sẽ báo thiếu thư viện ngay lập tức; ngược lại, chạy `npm install` trực tiếp trên máy chủ host bị **cấm tuyệt đối** theo Quy tắc Bảo mật mục 6 của `AGENTS.md`.

### 4.2 Kiến trúc 2 Pha Cách ly (`Two-Phase Sandbox Image Builder`) [Đã chốt]

Giải quyết triệt để bằng cách bổ sung dịch vụ `TargetSandboxImageBuilder` (`backend/src/engine/runtime/targetImageBuilder.ts`) tách bạch hoàn toàn **Pha Chuẩn bị Thư viện** và **Pha Kiểm thử Khai thác**:

1. **Khóa băm theo Lockfile (`Lockfile-Addressed Image Cache`):**
   - Tính khóa định danh ảnh:
     `imageTag = "antflow-target-" + targetId + ":" + SHA256(dockerfileSandboxVersion + language + rawLockfileBytes).slice(0, 12)`
   - **Ưu điểm lớn:** Trong suốt 1–3 vòng đấu `Red ↔ Blue`, khi Blue Team chỉ chỉnh sửa mã nguồn `.ts`/`.js`/`.py` mà không đổi `package-lock.json` hay `requirements.txt`, mã băm không đổi → hệ thống tái sử dụng ngay ảnh đã dựng sẵn trong **`0 giây`**! Chỉ khi bước `dependencyUpgrade` nâng phiên bản thư viện làm đổi lockfile, hệ thống mới dựng một tag ảnh mới tương ứng.
2. **Pha 1 — Dựng Ảnh Phụ thuộc Có Kiểm soát (`Build Phase`):**
   - Thực thi khi hoàn tất `onboard` (`mode: 'git_clone'`), khi `resync` có thay đổi lockfile, hoặc ngay trước lần chạy hộp cát đầu tiên nếu chưa có `imageTag` trong Docker cục bộ.
   - Sinh một `Dockerfile` tạm thời trong thư mục đệm cô lập kế thừa từ `antflow-sandbox:latest`:
     - Chỉ chép các tệp khai báo phụ thuộc (`package.json`, `package-lock.json` hoặc `requirements.txt` / `pyproject.toml`) — **không chép `.env` hay `.git`**.
     - Với `node_ts`: chạy `npm ci --ignore-scripts --no-audit --no-fund` (cờ `--ignore-scripts` vô hiệu hóa hoàn toàn các mã độc gài trong `preinstall`/`postinstall`). Cài `node_modules` vào `/opt/target_deps/node_modules` và cấu hình `NODE_PATH` (hoặc symlink/mount phù hợp với worktree).
     - Với `python`: chạy `pip install --no-cache-dir --no-compile --target /opt/target_deps/site-packages -r requirements.txt` và cấu hình `PYTHONPATH=/opt/target_deps/site-packages`.
     - Chuyển quyền người dùng cuối cùng cứng về `USER 65534:65534` (`nobody:nogroup`).
   - Áp giới hạn thời gian build (`<= 120s`), giới hạn bộ nhớ và xóa sạch ngữ cảnh tạm sau khi build xong.
3. **Pha 2 — Thực thi Khai thác & Kiểm chứng Cắt Mạng (`Run Phase`):**
   - `DockerSandboxExecutor` giữ nguyên **100% bộ cờ cứng bất biến** trong `dockerSandbox.ts`:
     `--rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m --memory=512m --cpus=1 --pids-limit=128 --user 65534:65534`
   - Chỉ truyền `image: resolvedTargetImageTag` tương ứng với worktree hiện tại. Bản sao của dịch vụ mục tiêu khởi động hoàn toàn trong container cắt mạng này với dữ liệu giả lập từ `.env.sandbox` (ghi tệp tạm vào `/tmp`), nhận đòn tấn công từ `sandbox_http_probe` của Red Team mà **không bao giờ chạm tới bản chạy trên Azure**.

### 4.3 Tự động Đấu nối `production.upstreamUrl` vào `Shield Gateway` [Đã chốt]

Trường `production.upstreamUrl` đã có sẵn trong `targetManifestSchema` (`backend/src/engine/contracts/types.ts:86-106`). Để lưu lượng thật đi xuyên qua Shield Gateway tới Azure Container Apps:

1. **Kiểm tra Chống SSRF Bắt buộc:** Trước khi đăng ký bất kỳ `production.upstreamUrl` nào vào `GatewayControl`, backend bắt buộc gọi `assertRepoRefIsNotInternal(upstreamUrl)` (chỉ cho phép `https://` hoặc `http://` hợp lệ ngoài dải IP nội bộ/loopback/cloud-metadata `169.254.169.254`, trừ khi bật cờ kiểm thử cục bộ có kiểm soát).
2. **Tự động Đồng bộ Tuyến (`Auto-Wire Route`):**
   - Khi khởi động server (`server.ts` / `container.ts`), khi `onboard` target mới, hoặc khi `resync` target: nếu target có `manifest.production?.upstreamUrl` hợp lệ và hiện không có phiên `Staging Canary` cục bộ nào đang chiếm quyền điều phối trên `(orgId, targetId)`, hệ thống tự động gọi:
     `gateway.setUpstreams(orgId, targetId, { stable: new URL(manifest.production.upstreamUrl), candidate: null, businessRoutes: manifest.deployment?.businessRoutes })`
   - Mọi luật chặn `ContainmentAction` đang ở trạng thái `active` trong SQLite cũng được nạp lại vào `gateway.setRules(orgId, targetId, activeRules)` ngay khi khởi động để khởi động lại backend không làm rơi khiên bảo vệ.

---

## 5. Đặc tả Giao diện Tab `Product` (`route: 'product'`) (`Dự án C`)

### 5.1 Vai trò & Vị trí Điều hướng [Đã chốt]

- Bổ sung route `'product'` (`label: 'Target Product'`, icon `Store` / `Smartphone`, tiêu đề `'Fintech Target Product & Ground Truth'`) vào đầu nhóm quan sát trong `frontend/src/app/navigation.ts` và `useWorkforceStore.ts`.
- Đây là trang giúp BGK hiểu ngay bối cảnh kinh doanh trong **15 giây đầu tiên**: *Đội ngũ bảo mật đang bảo vệ ứng dụng thanh toán nào, người dùng cuối giao dịch ra sao, các dịch vụ nối với nhau thế nào, và đáp án lỗi thật nằm ở đâu.*

### 5.2 Bố cục 3 Khu vực trên Trang `ProductPage.tsx` [Đã chốt]

1. **Khu vực 1 — Kiến trúc Sản phẩm Thanh toán & Trạng thái Sống trên Azure (`Live Deployment Header`):**
   - Hiển thị sơ đồ trực quan 3 dịch vụ (`Checkout` → `Ledger` + `Notify`) đứng sau **AntFlow Shield Gateway (`ACTIVE` / `MONITORING`)**.
   - Các nút liên kết ngoài rõ ràng: `Mở giao diện Ví thanh toán (Live Azure) ↗` và 3 liên kết trực tiếp tới **3 kho GitHub công khai** để BGK tự kiểm chứng mã nguồn gốc bất kỳ lúc nào.
2. **Khu vực 2 — Bàn Thử Nghiệm Giao Dịch Người Dùng vs. Kịch Bản Lừa Đảo (`Live Gateway Sandbox Bar`):**
   - Hai nút bấm gửi yêu cầu HTTP thật xuyên qua cổng `/t/:orgId/:targetId/*` của **Shield Gateway** tới dịch vụ trên Azure:
     - **Nút 1 — `Thử giao dịch mua sắm hợp lệ`:** Gửi yêu cầu thanh toán chuẩn của người dùng → luôn trả về `200 OK` cả trước và sau khi bật Khiên (chứng minh không chặn nhầm khách hàng thật, `M3 = 0%`).
     - **Nút 2 — `Thử kịch bản lừa đảo / chiếm đoạt thanh toán`:** Gửi payload khai thác lỗi `V1` → **Trước khi duyệt Khiên:** trả về bằng chứng giao dịch bị chiếm đoạt; **Ngay sau khi BGK bấm `Approve block` ở Chương 4:** trả về tức khắc `403 Forbidden — blocked_by_containment` kèm mã luật chặn và thời gian phản hồi `< 5ms`!
   - Toàn bộ lượt bấm tại đây đều tạo ra bản ghi `traffic_events` thật, làm nhảy số trực tiếp trên biểu đồ của trang `Overview` và phục vụ quét truy vết 30 ngày (`Historical Hunt`).
3. **Khu vực 3 — Bảng Đáp Án Công Khai & Đối Chiếu Trực Tiếp (`Public Ground-Truth Scorecard`):**
   - Bảng niêm yết công khai toàn bộ **3 lỗi cài chủ đích (`V1–V3`)** và **2 bẫy an toàn (`D1–D2`)**:
     - Cột *Đáp án thiết kế*: Mã định danh, Dịch vụ, Đường dẫn file & dòng code, Mô tả nguy cơ với người dùng ví (hoặc lớp middleware bảo vệ đối với Decoy).
     - Cột *Đối chiếu kết quả AntFlow (tự động cập nhật từ API)*:
       - Với lỗi thật: `Chưa quét` → `Đã chứng minh Exploit` → `Đã bật Khiên Gateway` → `Đã qua 7/7 Cổng Tin cậy & Mở Draft PR #... ↗`.
       - Với bẫy Decoy: `Đã kiểm tra GUARDED_BY — Xác nhận An toàn (0 Báo giả)`.

---

## 6. Đặc tả Nút `Walkthrough` 1-Click & Hệ thống Dẫn chuyện 5 Chương (`Dự án D`)

### 6.1 Nút `Walkthrough` Nổi bật & Cơ chế Khởi tạo 1-Click [Đã chốt]

1. **Vị trí Nút Kích hoạt:**
   - Đặt nút **`Walkthrough`** cố định, nổi bật trên thanh Header trên cùng của `AppShell.tsx` (luôn nhìn thấy ở mọi màn hình sau khi BGK đăng nhập bằng tài khoản cấp sẵn trong tờ hướng dẫn), đồng thời có nút kêu gọi hành động lớn ngay đầu trang `Product`.
2. **Hành vi Tức thì khi Ấn nút `Walkthrough`:**
   - Gọi `POST /api/v1/security/walkthrough/session/start` (yêu cầu quyền trong `org` hiện tại):
     - Kiểm tra 3 dịch vụ mục tiêu đã được đăng ký và sẵn sàng ảnh hộp cát + tuyến Shield Gateway.
     - **Cơ chế chống kẹt giữa nhiều lượt chấm thi:** Nếu tài khoản demo đang còn luật chặn tạm thời của lượt chạy thử trước làm khóa cứng nút thử lừa đảo ở Khu vực 2, endpoint này hỗ trợ tùy chọn đặt lại trạng thái khởi đầu sạch cho kịch bản dẫn chuyện (gỡ luật chặn demo cũ có ghi nhận rõ trong `audit_events` với lý do `walkthrough_session_reset`), **nhưng giữ nguyên 100% ca mẫu chuẩn đã chạy hoàn tất (`Pinned Reference Incident`)** để làm đối chứng tức thì.
   - Chuyển ứng dụng về `route = 'product'` và bật thanh điều khiển **Walkthrough HUD** cùng hiệu ứng chiếu sáng vùng trọng tâm (`Spotlight Overlay`).
3. **Hai Lối Thoát Tôn Trọng Thời Gian BGK (Luôn hiện trên Walkthrough HUD):**
   - **`Xem ngay kết quả Ca mẫu (0 giây chờ)`:** Chuyển nguồn dữ liệu của Walkthrough sang ca sự cố chuẩn đã chạy xong (có đủ log thật, 7/7 Trust Gate và link Draft PR thật trên GitHub) để BGK bấm qua 5 chương trong 2 phút mà không cần đợi LLM suy luận.
   - **`Xem Video Clip Demo`:** Mở trình phát video E2E đã quay sẵn ngay trong modal (hoặc tab mới) cho giám khảo muốn lướt nhanh.

### 6.2 Kịch bản Chi tiết 5 Chương Bám Sự kiện SSE Thời gian thực [Đã chốt]

Walkthrough không chuyển trang cứng nhắc theo bộ đếm giây giả tạo, mà lắng nghe trực tiếp luồng sự kiện thật của Incident đang chạy (`useIncidentActivity` / SSE `runtime_events`) kết hợp thuộc tính neo `data-walkthrough-id="..."` trên các phần tử giao diện sẵn có:

| Chương | Màn hình (`route`) | Phần tử được Spotlight chiếu sáng | Nội dung truyền tải cho BGK (Workers · Tools · Skills) | Điều kiện mở bước / Hoạt động trong lúc chờ Live |
| :--- | :--- | :--- | :--- | :--- |
| **Mở đầu (Chương 0)** | `product` | Sơ đồ 3 services Azure + Bảng Đáp án + Nút `Thử kịch bản lừa đảo` | Giới thiệu ứng dụng thanh toán 3 dịch vụ đang chạy trên Azure qua Shield Gateway và đáp án lỗi `V1` công khai. Mời BGK bấm thử nút lừa đảo để thấy giao dịch đang bị khai thác thật khi chưa có AntFlow. | Mở ngay khi ấn nút `Walkthrough`. Bấm `Tiếp tục` để vào Chương 1. |
| **Chương 1: Tiếp nhận Tín hiệu** | `watchdog` (*Signal Sources*) | Khung kích hoạt sự cố / `AuditRunPanel` & trạng thái `Watchdog` | Giải thích **trung thực** 2 chế độ: hôm nay kích hoạt trực tiếp tín hiệu lỗ hổng trên kho mục tiêu (và lộ trình Watchdog tự động lắng nghe liên tục từ các nguồn uy tín). BGK bấm 1 nút kích hoạt ca xử lý cho lỗi xuyên service `V1`. | Khi API trả về `incidentId` / `auditRunId` (`INCIDENT_OPENED`), tự động dẫn sang Chương 2. |
| **Chương 2: Đồ thị Đa Repo & Phối hợp Đội 8 Worker** | `fleet-graph` ↔ `office` (*3D Office + SOC War Room*) | - `L1` cạnh gọi chéo `mopay-checkout → mopay-ledger`<br>- `L2` tuyến `GUARDED_BY` của Decoy vs tuyến hở của `V1` + `Code Peek 25 dòng`<br>- Khung chat `SOC War Room` góc phải | **Lấp đầy khoảng chờ 2–4 phút cực kỳ cuốn hút:** Trong lúc AI đang làm việc thật ở hậu trường, BGK tận mắt thấy Đồ thị `0-token` chỉ ra đường lây lan giữa 2 repo, thấy bẫy Decoy bị loại sạch, và đọc tin nhắn thời gian thực trong `War Room`: worker nào đang chạy, gọi tool `query_code_graph`, `read_file_slice`, `sandbox_http_probe` và nạp skill `fintech-superapp-tt77` / `anti-scam-patterns` ra sao. | Lắng nghe SSE: khi `EXPLOIT_CONFIRMED` + đề xuất chặn tạm xuất hiện thì báo sáng mời sang Chương 3; khi `TRUST_GATE_RESULT` xong thì mở trọn dữ liệu vá. *(Nếu muốn đi ngay không đợi, bấm nút chuyển sang Ca mẫu).* |
| **Chương 3: Red ↔ Blue & 7 Cổng Kiểm chứng** | `incident-command` | - Khối `Exploit Evidence` (`FrozenImpactOracle` SHA-256)<br>- Chuỗi vòng đấu `Red ↔ Blue`<br>- Khối `Trust Report G1–G7` & nhận xét `Security Gatekeeper` | Giải mã **vì sao tin được AI**: Red Team bắn exploit trong container cắt mạng `--network=none` làm đổi trạng thái thật và khóa mã băm; Blue Team vá mù đôi không thấy đề thi ẩn `held_out`; **code tất định** (không phải AI tự khen) chấm đạt `7/7` cổng kiểm tra, giữ nguyên bộ test gốc và đo chi phí token minh bạch. | Mở sẵn khi ca đạt `verified` / `awaiting_approval` (hoặc hiển thị trung thực nếu LLM rơi vào `escalated` và cung cấp nút `Rerun` / chuyển sang Ca mẫu đối chứng). |
| **Chương 4: Con người Quyết định — Bật Khiên & Mở Draft PR** | `approvals` → đối chứng nhanh với `product` & GitHub | - Thẻ `Containment Request` (kèm tỷ lệ chặn nhầm `0%` của `Containment Officer` + nút `Approve block`)<br>- Thẻ duyệt bản vá + nút **`Xem Draft PR trên GitHub ↗`** | Khẳng định nguyên tắc **Human-Centered**:<br>1. BGK bấm **`Approve block`** → thử lại ngay kịch bản lừa đảo thấy **Shield Gateway chặn cứng `403`** trong tích tắc, bảo vệ ví người dùng ngay lập tức!<br>2. Bấm duyệt phát hành → backend kiểm tra chống đánh tráo `diffSha256` rồi đẩy nhánh mở **Draft PR thật trên repo public**. BGK bấm mở GitHub xem tận mắt bản vá và báo cáo đầy đủ mà không cần tài khoản GitHub. | Hoàn tất khi Khiên chuyển sang `active` và liên kết `Draft PR` trên GitHub đã sẵn sàng (dừng gọn tại đây, không làm bước tự merge phức tạp). |
| **Chương 5: Bức tranh Toàn cảnh Vận hành** | `overview` → kết thúc tại `product` | - `HeroKpiStrip (M1–M8)` & `GatewayTrafficChart`<br>- `WorkforceCostPanel`<br>- Bảng Đáp án trên Tab `Product` đã lên tích xanh | Góc nhìn của CTO / CISO / Kỹ sư trưởng: nhìn lại toàn bộ lưu lượng hợp lệ (`200`) đi song song với các đòn lừa đảo bị chặn (`403`) trên biểu đồ thời gian thực, phễu lọc nhiễu, chi phí vận hành của đội 8 nhân viên số, và bảng đáp án ban đầu nay đã được khép kín bằng bằng chứng thật. | Kết thúc hành trình; hiển thị nút `Hoàn thành Walkthrough` hoặc `Khám phá tự do`. |

---

## 7. Hợp đồng API, Bất biến Bảo mật & Kế hoạch Thực thi

### 7.1 Các Endpoint Backend Bổ sung / Mở rộng [Đề xuất]

| Method & Path | Quyền hạn | Trách nhiệm |
| :--- | :---: | :--- |
| `POST /api/v1/security/targets/:id/prepare-sandbox` | `org_admin` | Kích hoạt tường minh (hoặc gọi ngầm trong `onboard` / `resync`) bộ `TargetSandboxImageBuilder` dựng ảnh container cài sẵn thư viện theo mã băm lockfile; trả về `{ imageTag, cacheHit, buildDurationMs }`. |
| `GET /api/v1/security/product-showcase` | Mọi thành viên trong `org` | Trả về siêu dữ liệu cấu hình của cụm sản phẩm Fintech mục tiêu thuộc `orgId`, trạng thái tuyến Shield Gateway của từng dịch vụ, danh mục **Đáp án công khai (`V1–V3`, `D1–D2`)** đối chiếu động với trạng thái Incident / Containment / Draft PR thật trong cơ sở dữ liệu. |
| `POST /api/v1/security/walkthrough/session/start` | `org_admin` / Tài khoản BGK | Chuẩn bị phiên dẫn chuyện cho `orgId`: đảm bảo tuyến Gateway trỏ đúng `production.upstreamUrl`, tùy chọn đặt lại luật chặn demo tạm thời của lượt thử trước (bảo toàn `Pinned Reference Incident`, ghi đủ `audit_events`), trả về `referenceIncidentId` + trạng thái sẵn sàng của 3 dịch vụ. |

### 7.2 Bất biến Bảo mật Không Được Phép Vi phạm [Đã chốt]

1. **Không cài thư viện trên Host:** Mọi bước `npm ci` / `pip install` của repo clone về bắt buộc chạy bên trong container build riêng có `--ignore-scripts`, không truy cập tệp nhạy cảm của host.
2. **Bảo toàn Hộp cát `--network=none` ở Pha Chạy:** Container thực thi PoC của Red Team, bản vá của Blue Team và 7 cổng `Trust Gate` giữ nguyên 100% cờ cứng `--network=none --cap-drop=ALL --read-only --user 65534:65534`.
3. **Chống SSRF trên cả Git URL và `production.upstreamUrl`:** Cả `repoUrl` lúc clone lẫn `production.upstreamUrl` đăng ký vào `Shield Gateway` đều phải qua `assertRepoRefIsNotInternal`.
4. **Bí mật nằm kín ở Backend:** `ANTFLOW_GITHUB_SANDBOX_TOKEN`, khóa AWS Bedrock và khóa quản trị không bao giờ xuất hiện trong phản hồi API, SSE, log hay trình duyệt.
5. **Trung thực Trạng thái (`Honest States`):** Nếu lượt chạy live gặp giới hạn thời gian hoặc LLM cần thêm vòng (`escalated`), giao diện Walkthrough hiển thị trung thực đúng trạng thái đó và mời BGK bấm xem đối chứng với Ca mẫu đã hoàn tất — tuyệt đối không giả mạo trạng thái `verified` hay bịa URL Pull Request.

### 7.3 Phân chia Hạng mục Thực thi & Thứ tự Phụ thuộc [Đã chốt]

| Mã | Hạng mục công việc | Phụ trách | Phụ thuộc | Đầu ra nghiệm thu |
| :-: | :--- | :---: | :---: | :--- |
| **A** | Xây dựng 3 Microservices Fintech Thanh toán (3 repo GitHub public, `antflow.target.json`, `.env.sandbox`, unit tests, cài chủ đích `V1–V3` + `D1–D2`) & Deploy lên **Azure Container Apps** | Đồng đội | Chốt hợp đồng Mục 3.1–3.3 | 3 URL GitHub public + URL Ingress của dịch vụ cổng vào trên Azure hoạt động ổn định. |
| **B** | `TargetSandboxImageBuilder` (build & cache ảnh theo lockfile hash), tự động nối `production.upstreamUrl` vào `Shield Gateway` có chống SSRF, và script khởi tạo dữ liệu chuẩn cho tài khoản BGK trên **Azure Linux VM** | Team AntFlow | Chạy thử trước bằng repo mẫu Git; ghép thật khi có **A** | Clone từ Git → chạy trọn vòng Red↔Blue trong `--network=none` không cần `fixtures/`; Shield Gateway proxy & chặn `403` thật tới ACA. |
| **C** | Xây dựng trang `ProductPage.tsx` (`route: 'product'`), bàn thử giao dịch hợp lệ vs. kịch bản lừa đảo qua Shield Gateway, và Bảng Đáp án Công khai tự đối chiếu trạng thái | Team AntFlow | Khung UI làm song song với **A**; điền URL thật khi **A, B** xong | BGK nhìn hiểu ngay sản phẩm ví thanh toán, bấm thử thấy khác biệt rõ rệt trước/sau khi bật Khiên. |
| **D** | Nút `Walkthrough` 1-Click trên `AppShell`, lớp phủ Spotlight 5 chương bám sự kiện SSE, Ca mẫu đối chứng (`Reference Run`), quay Video Clip dự phòng và cập nhật tờ hướng dẫn [`tutorial-bgk.tex`](../pitch-deck/tutorial-bgk/tutorial-bgk.tex) (điền tài khoản BGK + hướng dẫn ấn nút `Walkthrough`) | Team AntFlow | **B, C** | Ấn 1 nút `Walkthrough` dẫn trọn câu chuyện từ đầu đến Draft PR thật trên GitHub public, `0` lỗi console/API. |

### 7.4 Tiêu chí Nghiệm thu (`AC-W01` → `AC-W08`)

- **`AC-W01` (Git-Native Isolation):** Onboard cả 3 dịch vụ thanh toán từ URL GitHub HTTPS công khai; pha build cài đặt phụ thuộc không chạy install script trên host; lần chạy hộp cát thứ 2 trên cùng lockfile đạt `cacheHit = true` (`< 1s` chuẩn bị).
- **`AC-W02` (Multi-Repo Graph & 3D Campus):** Sau khi onboard 3 kho, `FleetGraphPage` (`L1`) hiển thị đủ 3 nút dịch vụ cùng cạnh gọi chéo; `CampusViewport3D` hiển thị đủ 3 phòng ban 8 worker + `Fleet Command`.
- **`AC-W03` (Zero False Positive on Decoys):** Quét kiểm toán trên các dịch vụ mục tiêu nhận diện lớp `GUARDED_BY` của `D1, D2` và không mở sự cố báo giả cho các tuyến này.
- **`AC-W04` (Live Shield Gateway Protection on Azure):** Trước khi duyệt chặn tạm, nút kịch bản lừa đảo đi qua Shield Gateway tới Azure Container Apps tái hiện thành công hành vi lỗi; ngay sau khi bấm `Approve block`, cùng yêu cầu đó bị chặn `403 blocked_by_containment` trong khi nút giao dịch mua sắm hợp lệ vẫn trả về `200 OK`.
- **`AC-W05` (Real Public GitHub Draft PR):** Khi duyệt phát hành bản vá đã đạt `7/7` cổng `Trust Gate`, AntFlow đẩy nhánh `antflow/fix-*` và mở **Draft PR thật** trên kho GitHub công khai của dịch vụ mục tiêu; mở link PR ở chế độ ẩn danh (không đăng nhập GitHub) đọc được trọn vẹn mã vá và `Trust Report`.
- **`AC-W06` (1-Click Walkthrough & Multi-Judge Resilience):** Đăng nhập bằng tài khoản BGK cấp sẵn, ấn nút `Walkthrough` lần 1 và lần 2 liên tiếp đều khởi động mượt từ Chương 0 mà không bị kẹt bởi trạng thái khiên cũ hay lỗi khóa `409`, đồng thời ca mẫu cố định (`Reference Run`) luôn nguyên vẹn để chuyển sang xem tức thì.
- **`AC-W07` (Regression Safety):** Toàn bộ bộ kiểm thử hiện hữu ở `backend/` và `frontend/` tiếp tục xanh `100%` (`typecheck`, `test`, `build`, `eslint --max-warnings=0` trên các tệp sửa đổi).
- **`AC-W08` (Đồng bộ Tài liệu Hướng dẫn BGK):** Sau khi triển khai xong `A–D` lên tên miền chính thức, cập nhật [`docs/pitch-deck/tutorial-bgk/tutorial-bgk.tex`](../pitch-deck/tutorial-bgk/tutorial-bgk.tex) điền thông tin tài khoản BGK và bước bấm nút `Walkthrough` 1-click.
