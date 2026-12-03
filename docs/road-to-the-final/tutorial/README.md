# Hướng dẫn chạy demo AntFlow trên hệ PayMesh (dành cho Ban Tổ chức)

Tài liệu này hướng dẫn chạy AntFlow trên hệ thống mục tiêu **PayMesh**, gồm 3 repo. Đi lần lượt từ cài đặt đến khi Red Team, Judge, Blue Team chạy xong và dừng ở cổng duyệt của con người.

> [!IMPORTANT]
> **Ban Tổ chức không cần tự chạy lại toàn bộ.** Một lượt chạy đầy đủ tốn khoảng **15 USD** tiền API LLM và mất vài chục phút. Nhóm đã chạy sẵn và lưu toàn bộ kết quả trên bản deploy ([Phần 4](#4-xem-kết-quả-nhóm-đã-chạy-khuyến-nghị)).
> Phần 1–3 dưới đây chỉ để Ban Tổ chức thấy **cách chạy từ đầu**, và để kiểm chứng lại nếu muốn.

Mục lục
1. [Chuẩn bị](#1-chuẩn-bị)
2. [Cài đặt và khởi động AntFlow](#2-cài-đặt-và-khởi-động-antflow)
3. [Chạy demo trên 3 repo PayMesh](#3-chạy-demo-trên-3-repo-paymesh)
4. [Xem kết quả nhóm đã chạy (khuyến nghị)](#4-xem-kết-quả-nhóm-đã-chạy-khuyến-nghị)
5. [Xử lý sự cố thường gặp](#5-xử-lý-sự-cố-thường-gặp)

---

## Hệ thống mục tiêu: PayMesh

PayMesh là một hệ thanh toán gồm 3 service. Nhóm **cố tình cài lỗ hổng** vào đây để làm mục tiêu thử nghiệm. Code của PayMesh không nằm trong repo AntFlow: AntFlow chỉ biết tới PayMesh khi có người dán link repo vào giao diện.

| Service (`targetId`) | Repo (nhánh `develop`) | Ngôn ngữ | Vai trò |
|---|---|---|---|
| `e2e-paymesh-edge` | https://github.com/huylhn1810/paymesh-edge | Node.js / TS | API gateway, AI copilot phía người dùng |
| `e2e-paymesh-ledger` | https://github.com/huylhn1810/paymesh-ledger | Node.js / TS | Sổ cái: saga, compensate, rebate |
| `e2e-paymesh-hub` | https://github.com/huylhn1810/paymesh-partner-hub | Python | Partner hub: registry MCP manifest |

Ba service này gọi nhau qua HTTP, Kafka và MQ. AntFlow tự phát hiện các liên kết đó, gom 3 repo thành **một system** và tấn công cả system cùng lúc trên một mạng Docker `--internal`, không có Internet.

---

## 1. Chuẩn bị

| Yêu cầu | Ghi chú |
|---|---|
| Linux hoặc macOS | Windows thì dùng WSL2 |
| **Node.js ≥ 22** | Backend dùng `node:sqlite` có sẵn trong Node |
| **Docker** (daemon đang chạy) | Sandbox chạy target. Người dùng hiện tại phải chạy được `docker ps` |
| `git`, `ripgrep` (`rg`), `python3` | `python3` dùng để dựng code graph cho service Python |
| **API key LLM** | Nên dùng **Anthropic**. Các model GPT từ chối việc exploit/judge vì bộ lọc cyber-safety |

Kiểm tra nhanh:

```bash
node -v        # >= v22
docker ps      # không báo lỗi permission
rg --version && python3 --version && git --version
```

---

## 2. Cài đặt và khởi động AntFlow

### 2.1 Clone repo và build image sandbox

```bash
git clone https://github.com/khang1108/digital-workers-studio.git
cd digital-workers-studio

docker build -t antflow-sandbox:latest -f docker/Dockerfile.sandbox .
```

### 2.2 Khởi động backend (terminal 1)

Repo không có `package.json` ở thư mục gốc; `backend/` và `frontend/` là hai project npm độc lập.

```bash
cd backend
cp .env.example .env
npm install
ANTFLOW_CAMPAIGN_STEP_BUDGET=1000 npm run dev
```

- API chạy ở `http://127.0.0.1:4310`, Shield Gateway ở `:4330`.
- `ANTFLOW_CAMPAIGN_STEP_BUDGET=1000` là step budget nhóm đã dùng khi chạy PayMesh (mặc định chỉ 160, không đủ cho hệ 3 service).
- Database SQLite được tạo tự động ở `~/.local/share/antflow/antflow.db`. Repo target được clone vào `~/.local/share/antflow/targets`.
- **Không cần** điền API key LLM vào `.env`. Key được nhập trên giao diện và lưu mã hoá trong vault của backend (bước 2.4).

> [!NOTE]
> Nếu dùng **Docker Desktop**, thư mục `/tmp` không được share vào container. Giữ nguyên các đường dẫn mặc định dưới `~/.local/share/antflow`.

### 2.3 Khởi động frontend (terminal 2)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Mở **http://127.0.0.1:4173**.

### 2.4 Tạo tài khoản và cấu hình model

1. **Đăng ký:** ở màn hình đăng nhập, chuyển sang tab đăng ký, nhập tên, tên tổ chức, email, mật khẩu (≥ 8 ký tự), rồi bấm **Create Account & Enter Workspace**. Tài khoản đầu tiên có vai trò `org_admin` và `approver`.
2. **Thêm provider LLM:** vào **Admin Portal → AI Model Providers → Add Provider**.
   - Provider Type: **Anthropic Direct** (hoặc OpenAI-Compatible nếu dùng gateway kiểu LiteLLM/OpenRouter).
   - Dán API key. Key được mã hoá ở backend và không bao giờ trả về trình duyệt.
   - Ở **Allow-Listed Models**, thêm `claude-opus-5-5` và `claude-sonnet-5-5`.
3. **Gán model cho từng team:** vào **Settings → Agent Team Models & Kill Switch** và chọn theo cấu hình nhóm đã chạy:

| Team / agent | Model | Effort |
|---|---|---|
| Red Team — `red-lead` (điều phối campaign) | Claude Opus 5.5 | low |
| Red Team — các hunter | Claude Sonnet 5.5 | mặc định |
| Arbiter — `arbiter-judge` | Claude Opus 5.5 | medium |
| Blue Team | Claude Sonnet 5.5 | mặc định |
| Threat Intel | Claude Sonnet 5.5 | mặc định |

---

## 3. Chạy demo trên 3 repo PayMesh

### 3.1 Onboard từng repo

Nhóm đã chuẩn bị sẵn file cấu hình cho từng service (đúng bản đã dùng ở lượt chạy E2E). Bấm vào link, copy toàn bộ nội dung rồi dán vào form.

| Repo URL (branch `develop`) | `targetId` | Display Name | Pipeline YAML | Sandbox .env |
|---|---|---|---|---|
| `https://github.com/huylhn1810/paymesh-edge` | `e2e-paymesh-edge` | PayMesh Edge | [pipeline.yaml](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/edge/pipeline.yaml) | [sandbox.env](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/edge/sandbox.env) |
| `https://github.com/huylhn1810/paymesh-ledger` | `e2e-paymesh-ledger` | PayMesh Ledger | [pipeline.yaml](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/ledger/pipeline.yaml) | [sandbox.env](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/ledger/sandbox.env) |
| `https://github.com/huylhn1810/paymesh-partner-hub` | `e2e-paymesh-hub` | PayMesh Partner Hub | [pipeline.yaml](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/partner-hub/pipeline.yaml) | [sandbox.env](https://raw.githubusercontent.com/khang1108/digital-workers-studio/main/docs/road-to-the-final/tutorial/paymesh/partner-hub/sandbox.env) |

Vào **Repositories → Add Repository** và làm lần lượt cho cả 3 repo. Với mỗi repo:

1. **Git Repository & Branch:** dán **Repository HTTPS URL**, đặt **Base Branch** là `develop`.
2. **Service Slug (`targetId`)** và **Display Name:** theo bảng trên.
3. **Build & Run Pipeline (`pipeline.yaml`):** xoá template có sẵn, dán nội dung link *pipeline.yaml*.
4. **Sandbox .env variables:** dán nội dung link *sandbox.env*. Đây là giá trị mặc định chỉ dùng trong sandbox (giống file `.env.sandbox` công khai trong repo PayMesh), không phải secret thật.
5. Lưu lại và chờ onboarding báo hoàn tất (clone repo, dựng code graph, build image sandbox).

> [!NOTE]
> Sau khi lưu, agent `environment-builder` có thể tự đề xuất một pipeline khác trong panel **Environment Setup Agent**. Đề xuất không tự áp dụng; giữ nguyên cấu hình ở trên để khớp với lượt chạy của nhóm.

### 3.2 Kiểm tra 3 repo đã thành một system

- Mở **Fleet Graph**. Phải thấy 3 service nối với nhau qua `HTTP`, `Kafka`, `MQ`, cùng các đường tấn công xuyên service. Phần này dựng thẳng từ mã nguồn, không tốn LLM token nào.
- Trong **Repositories**, phần *Systems* phải hiện một system gồm 3 member. Nếu chưa được gom, nhập dòng sau vào ô **System overrides** rồi lưu:

  ```text
  e2e-paymesh-edge,e2e-paymesh-ledger,e2e-paymesh-hub
  ```

### 3.3 Chạy security audit

1. Vào **Signal Sources → New Code Audit** (cửa sổ **Launch Security Audit**).
2. Chọn `PayMesh Edge`. Cửa sổ hiển thị system 3 service mà repo này thuộc về: audit luôn tấn công **cả system**.
3. Scope: **full service**. Bấm **Launch Security Audit**.

### 3.4 Theo dõi quá trình chạy

| Màn hình | Thấy gì |
|---|---|
| **Campaigns** | Cây agent: `red-lead` lập kế hoạch và spawn các hunter, step budget, coverage, danh sách candidate. Có thể pause, gợi ý (hint) hoặc stop |
| **3D Office** | Mỗi team một phòng, mỗi agent đang chạy một bàn làm việc |
| **Campaigns → Judge sessions** | `arbiter-judge` dựng một bản system **mới, sạch** cho từng candidate và chạy lại PoC kèm request đối chứng (control) |
| **Incidents** | Mỗi candidate được xác nhận mở một incident. Blue Team viết patch, `patch-breaker` thử vượt patch, rồi patch được verify 3 bước (test của repo → judge `fixed` → toàn vẹn diff) |
| **Approvals** | Mọi thứ dừng ở đây: Draft PR và rule chặn tạm thời chờ con người duyệt. **Không agent nào được tự push, mở PR hay merge** |

---

## 4. Xem kết quả nhóm đã chạy (khuyến nghị)

Nhóm đã chạy đúng các bước ở Phần 3 trên PayMesh. Toàn bộ kết quả (campaign, judge session, incident, patch, approval, audit log) đã lưu sẵn trên bản deploy:

| | |
|---|---|
| **URL** | `<<ĐIỀN URL BẢN DEPLOY>>` |
| **Tài khoản demo** | `<<ĐIỀN EMAIL>>` / `<<ĐIỀN MẬT KHẨU>>` |

Ban Tổ chức chỉ cần đăng nhập và mở lần lượt các mục dưới đây, **không cần cài đặt hay chạy audit mới**.

### Những gì nên xem

| Mục | Mở ở đâu | Kết quả |
|---|---|---|
| **Fleet Graph** | Fleet Graph | 3 service, 5 liên kết liên dịch vụ, 25 đường tấn công xuyên service, 24 entrypoint, 65 sink. Không tốn LLM token |
| **Campaign `camp_9b067e4f`** | Campaigns | Red Team gửi lên **8 candidate**. Judge xác nhận **5** (HIGH): 3 ở hub (ghi đè / đầu độc MCP manifest), 2 ở ledger (compensate và rebate nội bộ gọi được bằng user quyền thấp). **Bác bỏ 2** nhờ request đối chứng. **1** ca race condition để ở trạng thái cần thêm bằng chứng |
| **Incident `inc_d85fc4b4`** | Incidents | Lỗi ghi đè MCP manifest không cần xác thực trên `e2e-paymesh-hub`. Đi hết pipeline: tái xác nhận → Blue vá (HMAC + kiểm tra `x-partner-id`) kèm 2 regression test → `patch-breaker` thử **8/8** biến thể, không biến thể nào vượt được → verify **3/3** bước PASS (diff `f641f4a70bd1`) |
| **Security Gatekeeper** | Incident → Verification | Dù patch đã qua mọi bước, Gatekeeper vẫn gắn cờ `BLOCK_RECOMMENDED` (autonomy 3), vì patch dùng chung một HMAC secret cho cả service. Agent review chỉ được **hạ** mức tự động, không bao giờ được nâng |
| **Approvals** | Approvals | Incident dừng ở `awaiting_approval`: Draft PR (nhánh `antflow/fix-104f2c2b`) chờ con người bấm duyệt. Mỗi approval chỉ dùng được 1 lần |
| **Audit log & agent trace** | Incident → Agent trace | Mọi hành động đều ghi lại dưới dạng `agent:<name>`, kể cả các lần gọi tool bị từ chối |

Chi phí lượt chạy: khoảng **10 USD** cho campaign, **2,4 USD** cho incident. Toàn bộ vòng đời incident, từ lúc mở tới khi có patch đã verify, mất **7 phút 24 giây**.

### Tài liệu đối chiếu

- Báo cáo E2E đầy đủ kèm ảnh chụp từng màn hình: [`docs/evidence/2026-12-01-red-team-v2-e2e/`](../../evidence/2026-12-01-red-team-v2-e2e/README.md)
- Video demo: [`docs/road-to-the-final/video/AntFlow Demo v2.mp4`](../video/)
- Slide chung kết: [`docs/road-to-the-final/slide/AntFlow-v8.0-Pitch-Deck.pdf`](../slide/AntFlow-v8.0-Pitch-Deck.pdf)

---

## 5. Xử lý sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `permission denied ... docker.sock` | Thêm user vào group `docker` (`sudo usermod -aG docker $USER`), đăng xuất rồi đăng nhập lại |
| Sandbox không bao giờ báo ready | Service target phải bind `0.0.0.0`. Cả 3 repo PayMesh đã làm sẵn; kiểm tra lại `port` trong Pipeline YAML |
| Judge hoặc exploit bị model từ chối | Đổi các team Red và Arbiter sang model Anthropic (bước 2.4) |
| Campaign dừng sớm vì hết step | Khởi động lại backend với `ANTFLOW_CAMPAIGN_STEP_BUDGET=1000` |
| Báo "Worktree … already exists" sau khi ngắt giữa chừng | Xoá worktree cũ: `git -C ~/.local/share/antflow/targets/<targetId> worktree remove --force <đường dẫn>` |

> [!CAUTION]
> Các repo PayMesh **cố tình chứa lỗ hổng**. Chỉ chạy chúng trong sandbox của AntFlow hoặc trên mạng thử nghiệm tin cậy, không expose ra Internet.
