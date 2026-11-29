# ĐẶC TẢ SẢN PHẨM & KIẾN TRÚC KỸ THUẬT (PRD / SRS v6.4 — MOMO TECHDAY)

**Tên sản phẩm:** AntFlow — *Trustworthy Autonomous Security Response*
**Định vị cốt lõi:** Một đội phản ứng an ninh AI **trực 24/7**, thu hẹp **cửa sổ phơi nhiễm**, tức khoảng thời gian từ lúc lỗ hổng được biết tới lúc hệ thống thật sự an toàn, từ hàng tuần xuống vài phút. Đội này làm ba việc:

1. **Đề xuất chặn tạm** ngay khi lỗ hổng được chứng minh khai thác được. Rule chỉ có hiệu lực sau khi người duyệt.
2. **Tự vá**: Red Team AI và Blue Team AI đấu với nhau, một oracle tất định làm trọng tài, cho tới khi bản vá chịu được tấn công.
3. **Thử bản vá bằng canary trong staging** (traffic tổng hợp, theo dõi sức khỏe app, **tự rollback** khi chỉ số xấu), rồi mở **Draft PR kèm bằng chứng**. Merge và deploy production luôn do con người làm.

**Con người đặt luật và quyết định cuối; AI chỉ làm trong phạm vi được ký; mọi hành động của AI đều đảo ngược được và đi kèm bằng chứng.**

**Chủ đề cuộc thi (MoMo Techday):** *Imagine the Future Workspace (Human-Centered · AI-Powered)*. Chủ đề chính là **An ninh mạng** song hành **Chống lừa đảo** (chặn đứng lừa đảo hóa đơn/QR, chiếm đoạt giao dịch thanh toán liên dịch vụ, redirect/callback và prompt injection trên trợ lý thanh toán), kết hợp **Trợ lý AI** (đội ngũ 8 Digital Workers hỗ trợ kỹ sư Fintech trực ca).

**Đối tượng người dùng:**

- **Trực tiếp:** Kỹ sư AppSec / DevSecOps / SRE trực ca, Tech Lead / Release Manager, CTO / CISO của tổ chức Fintech.
- **Gián tiếp:** Người dùng cuối ví điện tử và ngân hàng số đang mua sắm, thanh toán, quản lý tài chính — những người được bảo vệ ngay trước khi mất tiền khi cửa sổ phơi nhiễm co lại từ hàng tuần xuống vài phút.

**Phiên bản:** `v6.4` *(Hợp nhất trên `develop` cùng đặc tả trải nghiệm Chung kết: **Hybrid-FSM Agent Harness v2 (`runWorkerLoop`) & Paired A/B Benchmark** [PR #18], **PayMesh 2026 Microservices Benchmark (`paymesh-edge` · `paymesh-ledger` · `paymesh-partner-hub`)** [PR #19], **Đồng bộ UI ↔ Backend & Dọn dẹp Legacy / Squash Baseline SQLite** [PR #15, PR #20], **CI/CD Target Onboarding Đa Ngôn ngữ (`pipeline.yaml` + Vault `.env`), Git-Native Sandbox Builder, Triển khai Enterprise 2 Mặt phẳng trên Azure, Tab `Product` & Nút `Walkthrough` 1-Click** [PR #26, [`references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md)], và **Khuôn viên Công ty 3D `3×3` theo Giai đoạn Quy trình (`feat/3d-workflow-campus`)**, kế thừa trọn vẹn các phân hệ `v6.3` [PR #6, #8, #9, #10, #11, #12, #13, #16, #17])*
**Ngày cập nhật:** 2026-11-28
**Bản trước:** `v6.3` (2026-11-26), `v6.2` (2026-11-25), `v6.1` (2026-11-25), `v6.0` (2026-11-22) và `v5.0.1` có trong lịch sử git. Mục 0 tóm tắt khác biệt. Cẩm nang đọc hiểu đầu-cuối nằm tại [`docs/SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md).

> **Ký hiệu trong tài liệu:**
>
> - **[Đã chốt]**: người dùng đã quyết định trực tiếp.
> - **[Đề xuất]**: quyết định thiết kế do người viết đưa ra, có thể điều chỉnh.
> - **[Để người build]**: chi tiết triển khai được tự do lựa chọn trong ràng buộc đã nêu.

---

## 0. Thay đổi so với v6.3 (Tóm tắt cho người đọc nhanh)

`v6.4` đồng bộ hóa những nâng cấp lõi đã merge vào `develop` sau mốc tài liệu `v6.3` (**PR #15, #18, #20**) và chính thức hóa thiết kế **Trải nghiệm Sản phẩm & Triển khai Enterprise trên Azure** cho vòng Chung kết MoMo Techday (chi tiết tại [`docs/references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md)):

| Hạng mục | v6.3 | v6.4 (Cập nhật Engine `PR #18` + Đặc tả Enterprise Showcase & Walkthrough) |
| :--- | :--- | :--- |
| **Vòng điều phối Agent Harness v2 & Paired A/B Benchmark** | Worker chạy vòng `generateText` cơ bản, chỉnh sửa file dễ trượt số dòng trên Python, chưa có báo cáo thực nghiệm đối chứng | **Hybrid-FSM `runWorkerLoop` & AST ACI** (**[Đã build — PR #18]**, `648c72b`): mở `allowedTools` theo pha + khóa tiên quyết `unlockRequires`, đường băng công cụ kết thúc, nén 5 quan sát gần nhất, `DoomLoopDetector` (nhắc lần 2 / dừng lần 3), `edit_file_block` tự hoàn tác khi lỗi cú pháp, `pttAttackTree`, `counterexampleRegistry` chặn lặp `diffSha256`, và báo cáo thực nghiệm đối chứng **Paired A/B** trên 4 bộ dữ liệu học thuật ([`benchmarks/agent-harness-v2/BENCHMARK_REPORT.md`](benchmarks/agent-harness-v2/BENCHMARK_REPORT.md): Gatekeeper `15% → 70%`, Python valid edit `25.8% → 98.3%`, AST `-40.4%` token; ghi nhận trung thực Track 1 `12/24 → 15/24` *p* = `0.375`) |
| **Đồng bộ Thực chứng UI ↔ Backend & Squash SQLite** | Một số chỉ số phụ trên UI còn rời rạc; 15 tệp migration tích lũy từ đầu dự án | **UI-Backend Sync & Legacy Cleanup** (**[Đã build — PR #15 & PR #20]**): đồng bộ đếm duyệt thật, chuỗi lịch sử `kpiSeries`, lưu hồ sơ SQLite (`PATCH /auth/me`), chỉ số vận hành từng worker, trạng thái lắng nghe thật của Shield Gateway, và gộp 15 migrations về `0001_baseline.sql` kèm `legacyUpgrade.ts` an toàn dữ liệu |
| **Triển khai 2 Mặt phẳng Chuẩn Enterprise trên Azure & Đấu nối Shield Gateway** | Demo dựa chủ yếu vào dịch vụ mẫu cục bộ; `production.upstreamUrl` trong manifest chưa tự động đăng ký vào Gateway lúc khởi động | **2-Plane Azure Topology (`ACA` + `Linux VM Runner`)** (**[Đã chốt thiết kế]**): **Mặt phẳng 1** chạy 3 microservices Fintech thanh toán trên **Azure Container Apps** (mạng nội bộ `Internal Ingress` cho dịch vụ lõi); **Mặt phẳng 2** chạy AntFlow, **Shield Gateway (`:4330`)** và Docker Sandbox Runner trên **Azure Linux VM**; tự động nối `production.upstreamUrl` (có kiểm tra chống SSRF) vào `gatewayControl.setUpstreams` để chặn đòn lừa đảo/khai thác thật trước khi chạm ACA |
| **Onboard từ Git & Dựng Ảnh Hộp Cát 2 Pha (`Git-Native Runner`)** | Luồng demo dựa vào `fixtures/targets/` có sẵn trên đĩa; ảnh `antflow-sandbox:latest` chưa cài sẵn phụ thuộc cho repo mới clone | **Two-Phase Lockfile-Cached Sandbox Builder** (**[Đã chốt thiết kế]**): tách **Pha Build** (`npm ci --ignore-scripts` / `pip install` trong container riêng, cache theo mã băm `SHA-256` của `lockfile` nên vòng sửa code tốn `0s` cài lại) và **Pha Run** (giữ nguyên `--network=none --cap-drop=ALL --read-only`); giữ `fixtures/` làm lưới an toàn cho bộ test tự động |
| **Tab `Product` & Nút `Walkthrough` 1-Click cho BGK** | BGK vào thẳng màn hình kỹ thuật nội bộ, khó thấy ngay tác động bảo vệ ví người dùng và phải tự dò thứ tự các trang | **Tab `Product` + 1-Click Live `Walkthrough`** (**[Đã chốt thiết kế]**): bổ sung trang `Product` (sơ đồ 3 services sống trên Azure, bàn bấm thử **Giao dịch hợp lệ vs. Kịch bản lừa đảo** xuyên qua Shield Gateway, và **Bảng Đáp án Công khai** đối chiếu lỗi thật/decoy tới Draft PR GitHub public) cùng nút **`Walkthrough`** nổi bật trên `AppShell`: ấn 1 nút tự chuẩn bị phiên sạch, dẫn qua 5 chương theo sự kiện `SSE` thật, kèm lối rẽ xem **Ca mẫu hoàn tất (`0s` chờ)** hoặc **Video Clip** |
| **Khuôn viên Công ty 3D theo Giai đoạn Quy trình (`3×3 Workflow-Stage Campus`)** | Văn phòng 3D dựng theo số lượng repo (`Security HQ` + `Target Service Pods` + bản sao chiếu `Holo-Relay`) | **Unified 3×3 Workflow-Stage Company Campus** (**[Đã build — `feat/3d-workflow-campus`]**, Mục 6.8, 6.9): `9` khu nhà cố định nối bằng `12` cầu đi bộ & mạch dẫn quang học GLSL (`Central Lounge` tại `(0, 0)` + `8` tòa chuyên trách theo từng bước xử lý sự cố: `1. Threat Radar Tower`, `2. Briefing & Triage Room`, `3. Knowledge Graph Lab`, `4. Shield Gateway Post`, `5. Engineering Coding Bay`, `6. Docker & Server Station`, `7. Red vs Blue Arena` kèm **Bục Trọng tài nâng cao `y = 0.28u`** ở chính giữa, `8. Approval & Release Hub`), đảm bảo **1 Digital Worker = 1 Chibi vật lý duy nhất** đi bộ thực tế qua cầu A* theo sự kiện thật (`0` bản sao `Holo-Relay`) |

### 0.1 Lịch sử: thay đổi v6.2 → v6.3

`v6.3` giữ nguyên toàn bộ kiến trúc lõi, 3 trụ cột và các bất biến an toàn của `v6.2`, đồng thời chính thức hóa sáu mảng năng lực đã hoàn thiện và merge vào `develop` qua **PR #8**, **PR #9**, **PR #10**, **PR #11 (P4)**, **PR #12 (Telemetry Bento Dashboard)** và **PR #13 (Spatial 3D Landing Showroom)**:

| Hạng mục | v6.2 | v6.3 (PR #8 · PR #9 · PR #10 · PR #11 · PR #12 · PR #13 đã merge) |
| :--- | :--- | :--- |
| **Điều phối Đa Phòng Ban & Thương lượng Ngang hàng** | `FleetGraphService` dừng ở mức dựng đồ thị liên dịch vụ và tính `Dispatch Plan` tĩnh | **Multi-Department Workforce & Peer Negotiation** (**[Đã build — PR #8]**, `b3c9d07`, Mục 3.2.D, 6.4): mỗi target đăng ký được cấp một phòng ban 8 agent độc lập (`dept:<targetId>`) + trung tâm `Fleet Command` (`fleet-command`), mở bộ route `/api/v1/security/fleet/{departments,incidents,incidents/dispatch,incidents/:id/negotiate}` và kênh thương lượng chung (`proposal` / `ack` / `counter` / `agreed`) có kiểm tra thành viên tham gia, cô lập `orgId` và lọc đầu ra qua `SecretRedactor` |
| **Giao diện Đồ thị Tri thức An ninh 2 tầng & 4 Security Lenses** | `FleetGraphPage.tsx` mới hiển thị lưới cấp dịch vụ (L1), chưa xuống được đồ thị nội vi hay xem lát code an toàn | **2-Tier 4-Lens Security Knowledge Graph UI** (**[Đã build — PR #9]**, `eb6e097`, Mục 6.4, 6.8, 6.10): điều hướng hai tầng `L1 Macro Fleet Topology` (kèm điều phối & bản nháp đàm phán cô lập theo từng `incident.id` từ PR #8) ↔ `L2 Intra-Service Graph` (`/targets/:id/code-graph`) lọc qua **4 Security Lenses** cắt ngọn `<= 150` nút / `<= 300` cạnh, xếp bố cục 5 cột bằng Sugiyama Barycenter (`layeredLayout.ts`), deep-link thông minh từ `ImpactBlock.tsx`, và thanh trượt `GraphInspectorRail` xem tối đa `25` dòng code chỉ đọc đã redact (`/targets/:id/code-snippet` được `useMemo` ổn định) |
| **Khuôn viên SOC 3D Hợp nhất** | Một phòng 3D đơn lẻ 8 bàn cố định (`OfficeViewport3D`); bản ghép đa phòng ban sơ khai dễ hủy canvas và tốn GPU | **Unified 3D Cybernetic SOC Campus** (**[Đã build — PR #10]**, `e5e10d7`, Mục 6.8, 6.9): gộp toàn bộ phòng ban và `Fleet Command` lên cùng một mặt bằng 3D đơn cảnh (`CampusViewport3D` + `campusConduits` + `OfficeAgentManager` độc lập khóa theo `roomTopologyKey`), toàn bộ nhân vật chibi hiện diện & hoạt động đồng thời (`elevateWorkerForDepartment` + `visibleDepartmentWorkers`), `Camera Fly-to` không hủy canvas, bảng tên Smart LOD theo `effectiveSelectedScopedId`, và mạch dẫn quang học từ trụ cổng rìa phòng (`Command Bus` + `Service Mesh` với GLSL comet shader, `HalfFloatType` MSAA `samples: 4` & CSS-`1x` Bloom) |
| **Hoàn thiện 3 Nguồn Tín hiệu P4 & Cửa sổ Telegram `SOC War Room`** | P4 mới ở mức đặc tả cho Watchdog đa hệ sinh thái, lịch audit, Luồng C anomaly/Hunt, AI review tham vấn và War Room chat | **P4 Signal Convergence & Right-Dock Telegram SOC War Room** (**[Đã build — PR #11]**, `bc4c60b`, Mục 3.2, 3.4, 4.1, 6.4, 6.9): hội tụ **3 nguồn tín hiệu** (OSV Watchdog 15m + `POST /watchdog/poll` + trần mỗi org + PyPI/Composer/Maven; Code Audit theo yêu cầu & lịch `02:00` `/targets/:id/audit-schedule`; Luồng C anomaly 2m + LLM triage `/monitoring/anomalies`) về `ExploitSubject`; bổ sung **Containment Officer** (replay 500 request hợp lệ), **Historical Hunt** 30 ngày, **Security Gatekeeper** (chỉ hạ autonomy `2 → 3`), `/runtime-status` không lộ secret, kênh Slack qua `boundedFetch`, và cửa sổ nổi bên phải **`SOC War Room Group Chat` kiểu Telegram chiếu một chiều** (`WarRoomChatPanel.tsx`) |
| **SOC Command & Telemetry Bento Dashboard (`M1–M8`)** | Các chỉ số M1–M8 và chi phí nằm rải rác, `OverviewPage` chỉ hiện vài thẻ đếm đơn giản | **Read-Only Telemetry Aggregation & Bento SOC Overview** (**[Đã build — PR #12]**, `dd094fa`, Mục 6.2, 6.4, 6.8): bổ sung `GET /api/v1/security/telemetry/dashboard` (lọc `15m/1h/24h/7d/30d` & `targetId`, cô lập `orgId`, lọc qua `SecretRedactor`) và nâng cấp `OverviewPage` thành Monochrome Zinc Bento Dashboard 3 view (`Dashboard`, `Gateway & Canary`, `Workforce & Trust`): 4 thẻ KPI **`M1–M8`** kèm sparkline SVG, biểu đồ lưu lượng Spline Area gắn mốc phòng thủ (`containment_activated`, `canary_*`), phễu lọc nhiễu 3 nguồn, phân bổ chi phí 8 agent có khử trùng lặp Recon & tỷ lệ vá tất định `0-token`, và `liveFeed` + `iamDeniedCount` |
| **Trang giới thiệu Spatial 3D Showroom & Scrollytelling** | Trang Landing tĩnh đơn giản | **Apple / Linear Keynote Scrollytelling 5-Act Song ngữ (`EN \| VI`)** (**[Đã build — PR #13 `c424e2c` + PR #17 `50b3451`]**, `frontend/src/features/landing/`): kính mờ trung tính không gradient (`.landing-glass`, `.landing-glass-bar`), nút chuyển **`EN \| VI`** (`landingI18n.ts`, an toàn Node 26/SSR), `LandingHeaderBar` gắn stepper 5 hồi (`01..05`) & thanh tiến trình GPU `scaleX` có làm mượt `rAF` (`useScrollScrollytelling.ts`), **5 hồi Keynote nối tiếp** gồm Hồi 0 `#top` (`HeroSection` hiệu ứng parallax `rAF` + linh vật 3D `HologramAntMascot3D` dưới PBR `RoomEnvironment` & 42 hạt sao + sóng hạt GLSL 16,800 điểm `PrismaticWaveBackground`), Hồi 1 `#act-signals` (`StickyStoryChapter` mở rộng `max-w-[108rem]` + `SignalGraphStage` bố cục Cinema `16:10` `[280px..320px]` + `w-[min(100%,calc(71svh*1.6))]` phóng lớn khung `Deterministic Triage Pipeline`, `Fleet Knowledge Graph` & `3D Virtual Office` lên `1204×752 px` ở `1080p`, dùng chuyển cảnh chồng lớp `.keynote-stack`/`.keynote-stack-item` + thanh trượt `.keynote-pill-glider`), Hồi 2 `#office-stage` Sàn 3D tràn màn hình không bị che khuất (`LandingOfficeStage` phủ `.keynote-3d-feather` hòa mượt vào nền sóng hạt, `scrollPassthrough`, `horizontalBiasRatio` & làm mượt camera `1 - Math.exp(-delta * 5.2)` trong `pixelPipeline.ts`/`OfficeViewport3D.tsx`, kết hợp duy nhất một thanh đáy Dynamic Island chứa 4 pha dùng `.keynote-pill-glider` + `.keynote-h-stack-item` + dock 8 chibi), Hồi 3 `#act-shield-trust` (`ShieldTrustStage` dạng Defense Stage với counter đếm mượt `useAnimatedInt` `100% -> 0%`, 3 kịch bản liên repo, `Simulate Attack`, dải 7 khóa `G1–G7` bật nối tiếp `idx * 35ms` & thanh footer chiều cao cố định `Draft PR #148`), và Hồi 4 `#act-workforce` (`HolographicTeamGrid` gồm dải 8 chibi + 1 thẻ Spotlight trượt ngang `.keynote-h-stack-item` nhảy mượt về đúng bàn ở `#office-stage` + Keynote Finale CTA căn giữa/Footer) |
| **Quản lý Vòng đời Đa Repo, Auto-Graphify & Khuôn viên 3D Lưới 2D Co giãn** | Target phải có sẵn `antflow.target.json` trên đĩa, chưa có UI quản lý vòng đời repo và các phòng ban 3D xếp trên một hàng ngang đơn lẻ | **Multi-Repo Lifecycle, Auto-Graphify & Adaptive 2D Campus Grid** (**[Đã build — PR #16]**, Mục 2.2, 6.2, 6.4, 6.8, 6.9.A, 7): `targetOnboarding.service.ts` hỗ trợ 3 chế độ onboard (`catalog` / `git_clone` / `manifest_init`), marker `.antflow-managed.json`, đồng bộ `resync` và kiểm tra chặn xóa an toàn (`inspectDeboardSafety` / `deboardTarget`); hub UI `RepositoriesPage` / `OnboardRepositoryModal` / `RemoveRepositoryModal`; và `campusGrid.ts` tự xếp lưới 2D co giãn tối đa 3 phòng/hàng cùng điều hướng fly-to qua `antflow:office-focus-dept` |
| **PayMesh 2026 Benchmark — 3-Service Polyglot Mesh & 4 Lỗ hổng 2025–2026** | Bộ demo chỉ gồm 2 fixture đơn dịch vụ Node/TS (`minibank-mobile`, `finledger-pay`) | **PayMesh 2026 Microservices Security Benchmark** (**[Đã build — PR #19 `feat/paymesh-2026-microservices`]**, Mục 6.2, 8, 11.1): 3 repo độc lập TS + Python không chứa nhãn gợi ý (`paymesh-edge :4111`, `paymesh-ledger :4112`, `paymesh-partner-hub :4113`) khâu liên thông qua HTTP, Kafka (`paymesh.settlement.events`) & MQ (`paymesh.partner.webhook`), kèm 4 bài toán 2025–2026 (`CVE-2025-29927`, `CVE-2026-25223`, `OWASP MCP03:2025` / `CVE-2025-54136` *MCPoison*, và split-lock saga TOCTOU race lấy cảm hứng từ Kettle *Smashing the State Machine* & RyotaK *First-Sequence Sync*), 3 cụm route mồi có `GUARDED_BY` (`/v1/admin/*`, `/v1/treasury/*`, `/v1/admin/freeze-partner`), gia cố `Security Graphify` / `FleetKnowledgeGraph` / `signature.ts`, tài liệu [`docs/paymesh-2026-benchmark/README.md`](paymesh-2026-benchmark/README.md), bằng chứng [`docs/pr-evidence/paymesh-2026-microservices/PR.md`](pr-evidence/paymesh-2026-microservices/PR.md) và script tách repo `scripts/export-paymesh-repos.sh` |
| **Hệ Thiết kế Floating Capsule Islands, Variable Fonts & Khuôn viên 3D Concept C (`Security HQ` + `Service Pods`)** | Giao diện trang bên trong rời rạc, font phụ thuộc CDN ngoài và 3D Campus nhân bản 8 Chibi ở mỗi phòng làm sai ngữ cảnh đội 8 agent duy nhất | **Floating Capsule Islands Console & Concept C 3D Diorama** (**[Đã build — PR #27 `feat/interior-ui-overhaul`]**, Mục 6.8, 6.9): đồng bộ `AppShell` và toàn bộ 11 trang nội bộ theo Dark Monochrome Zinc (`floating-islands.css` `@layer components`, `IslandCard`, `SegmentedMeter`), đóng gói cục bộ `Plus Jakarta Sans` + `JetBrains Mono` (CSP `font-src 'self' data:;`), tái kiến trúc Văn phòng 3D sang **Concept C** (đúng **8 Chibi thực** đóng tại `Security HQ`, xuất quân sang **Target Service Pods** 3 trạm hoặc chiếu **`Holo-Relay`** đồng thời khi xử lý nhiều repo) dưới tông Titanium-Zinc `NoToneMapping`, cùng 2 thanh rail GPU `clip-path: inset(...)` + `uiMotionGate` giữ chuyển động mượt 60–120fps |

### 0.2 Lịch sử: thay đổi v6.1 → v6.2

`v6.2` giữ nguyên 3 trụ cột và các bất biến an toàn của `v6.1`, đồng thời hợp nhất định hướng kiến trúc mới cùng kết quả review **PR #6 (`feat/multi-repo-knowledge-graph`)**:

| Hạng mục | v6.1 | v6.2 (cập nhật kiến trúc & hợp nhất PR #6) |
| :--- | :--- | :--- |
| **Triết lý AI vs Tất định** | Nhấn mạnh "tất định trước, LLM sau" ở bước vá nhưng chưa định nghĩa ranh giới ở bước tìm lỗi | **"Tối đa hóa Năng lực Khám phá · Zero Trust ở Cổng Kiểm chứng"** (Mục 1.4): cấp cho frontier AI bộ **Tools + Skill Packs + Read-Only MCP** để tìm lỗi sâu; đồ thị tĩnh đóng vai trò **bản đồ dẫn đường + fallback bảo thủ** (không loại sớm khi đường gọi mơ hồ); đầu ra bị khóa 100% bởi hàng rào tất định (`FrozenImpactOracle`, `G1–G7`, `ChangeClassifier`, `Shield Gateway`) **[Đã chốt]** |
| **Phạm vi quét mã nguồn** | `code-graph/detect.ts` duyệt toàn repo nhưng `changeClassifier.ts` còn giả định cứng `src/` | **Quét toàn bộ repo + `sourceRoots` cấu hình được** trong `antflow.target.json` (Mục 3.7, 6.3): hỗ trợ monorepo, Python (`app/`, root module), Go/Java và microservices mà không phụ thuộc thư mục `src/` **[Đã chốt]** |
| **Bảo vệ Microservices & Fleet Graph** | Mỗi target được phân tích như một repo độc lập | **Multi-Repo Fleet Knowledge Graph** (đã merge PR #6 — `227fe37`, Mục 3.2.D, 6.2, 6.4): khâu tất định (`0` token) đồ thị TS + Python qua kênh `HTTP` (chuẩn hóa `:id`/`{id}`/`${id}`), `Kafka`, `MQ` (AST + `.env.sandbox` có kiểm containment & `SecretRedactor`) và `gRPC`/`Redis`/`shared_db` (`topology`), cô lập `orgId` qua `targetsRepo.listByOrg`, tính chuỗi tấn công liên dịch vụ theo đúng handler + `Dispatch Plan`, mở mode `fleet_*` trên `query_code_graph` **[Đã chốt & Đã build]** |
| **Văn phòng 3D & Tương tác đội agent** | 8 agent diễn hoạt cảnh theo SSE trên bàn cố định | Bổ sung **SOC War Room Group Chat trực tiếp** ngay trong Văn phòng 3D (Mục 6.9): hiển thị mạch suy luận, tranh biện Red ↔ Blue và bàn giao giữa các worker từ SSE thật, với **luật Chiếu Một Chiều** (`buildRedContext` / `buildBlueContext` không bao giờ đọc lại kênh chat để giữ nguyên cô lập thông tin) **[Đã chốt]** |
| **Cấu trúc Backend & Sơ đồ** | Đường dẫn cũ (`modules/*`, `security-engine/*`), chỉ đặt link tới file `.svg` | Đồng bộ cấu trúc phẳng `backend/src/{engine,incidents,policies,rollouts,containment,monitoring,gateway,...}` (`55a6b20`) và **nhúng trực tiếp 12 sơ đồ SVG** chuẩn `/diagram-design` ngay trong Markdown |

### 0.3 Lịch sử: thay đổi v6.0 → v6.1

`v6.1` không đổi định vị 3 trụ cột; nó sửa spec cho khớp với những gì đã build ở P3 và hai quyết định chốt trong ADR 004 (`docs/architecture.md`):

| Hạng mục       | v6.0                                                                                                                                             | v6.1 (hiện trạng code)                                                                                                                                                                                                                                                                                 |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mức 2           | "Vá tạm thời": canary trên môi trường chạy, promote 100%, người xác nhận sau trong `confirmWindow`, không xác nhận thì tự gỡ | **Canary trong staging** (replica `stable`/`candidate` trên `127.0.0.1`, traffic tổng hợp) **làm bằng chứng cho PR**. Canary pass thì pipeline mở Draft PR; không có promote production, không có `confirmWindow`, không có `provisional_fix` **[Đã chốt]** |
| Chặn tạm       | Officer chọn trong `ContainmentPlaybook`; trong playbook thì tự bật                                                                        | **Luôn `pending_approval`** cho tới khi `org_admin` hoặc người chịu trách nhiệm của incident duyệt. Chỉ có loại `block_signature`, sinh tất định từ exploit **[Đã chốt]**                                                                                          |
| Gỡ chặn tạm   | Tự gỡ khi PR merged                                                                                                                            | **Merge không gỡ.** Gỡ thường cần `org_admin` xác nhận đã deploy (bằng chứng do người khai); có gỡ khẩn cấp; gia hạn tối đa 7 ngày; hết hạn thì tự hết hiệu lực và báo trước 2 giờ                                                                             |
| State machine    | Incident có `provisional_fix`; Rollout có `promoted_provisional`, `confirmed`, `expired`                                               | Incident bỏ `provisional_fix`; Rollout chỉ còn `pending → starting → canary → passed \| rolled_back \| aborted` (Mục 5.2)                                                                                                                                                                       |
| Đội phản ứng | 7 agent                                                                                                                                          | **8 agent** (thêm Security Gatekeeper), cấp ngay khi tạo org. Mục 4.1 ghi rõ agent nào đã có bước LLM thật trong pipeline                                                                                                                                                              |
| Sơ đồ         | `pipeline`, `architecture`, `incident-states`, `containment-states`, `entities`, `engagement` vẽ theo v5                            | Vẽ lại theo v6.1; thêm `rollout-states.svg`                                                                                                                                                                                                                                                         |

### 0.4 Lịch sử: thay đổi v5.0.1 → v6.0

*Giữ để tra cứu. Dòng "Quyền tự chủ" bên dưới (vá tạm thời, người xác nhận sau) đã được thay bằng canary staging ở v6.1.*

| Hạng mục              | v5.0.1                                                                           | v6.0                                                                                                                                                                                   |
| :---------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Câu chuyện            | Đội phản ứng 24/7, kết thúc bằng Draft PR chờ người merge              | **Thu hẹp cửa sổ phơi nhiễm** bằng 3 trụ cột: **Đáng tin**, **Năng lực vá**, **Rollback** **[Đã chốt]**                                  |
| Quyền tự chủ của AI | Chỉ chặn tạm + mở Draft PR; merge/deploy là `hard_deny`                   | **3 mức tự chủ** do người ký: (1) chặn tạm, (2) **vá tạm thời có canary + tự rollback, người xác nhận sau**, (3) chỉ đề xuất **[Đã chốt]**   |
| Ranh giới tự động   | —                                                                               | Mức 2 **chỉ cho thay đổi không trạng thái**; đụng schema/dữ liệu/vùng tiền bạc luôn về mức 3 **[Đã chốt]**                                             |
| Kiểm chứng bản vá   | Red ↔ Blue + bộ ẩn + oracle                                                   | Giữ nguyên, nâng thành **Cổng tin cậy** có **số đo tỷ lệ bắt bản vá dởm** trên một bộ bản vá sai cố ý **[Đã chốt]**                         |
| Cách vá               | LLM Blue vá mọi ca                                                             | **Tất định trước, LLM sau cùng**: thử nâng cấp thư viện tất định trước, gói ngữ cảnh do harness chuẩn bị, đo chi phí mỗi incident **[Đã chốt]** |
| Theo dõi traffic       | Phát hiện bất thường (Luồng C)                                             | Hai vai trò: **nguồn tín hiệu** (Luồng C) **và** **canh bản vá khi canary / rollback** **[Đã chốt]**                                                |
| Nguồn tín hiệu       | OSV (npm, PyPI), audit, runtime                                                  | Giữ 3 nguồn; mở rộng OSV sang **Maven, Packagist (PHP)**; audit **theo lịch** + theo yêu cầu **[Đã chốt]**                                                 |
| Digital Worker          | Nền tảng nhân viên số: tạo worker, template, canvas, sessions, assignments | **Đội hình cố định trong code**. Bỏ hẳn phần "tự lắp agent" khỏi sản phẩm. Lớp danh tính/IAM của worker ở backend giữ lại làm nền **[Đã chốt]**   |
| Văn phòng 3D          | Avatar đi theo SSE                                                              | Giữ, đổi vai thành **màn hình sống của đội SOC**: agent cố định, hành vi lấy từ sự kiện thật **[Đã chốt]**                                           |
| Tạo PR                 | Trung tâm câu chuyện                                                          | Phần phụ: chỉ là phương tiện để người xác nhận bản vá **[Đã chốt]**                                                                                            |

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

| Nhóm công cụ                                      | Làm được                                                | Thiếu                                                                                                                                                                                                                  |
| :--------------------------------------------------- | :---------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependency scanner (Dependabot, Snyk Open Source...) | Báo CVE theo phiên bản trong lockfile, mở PR nâng cấp | Không trả lời được "code mình có thật sự với tới hàm lỗi không, có khai thác được không"; bản nâng cấp không được kiểm chứng bằng tấn công; không giảm rủi ro trong lúc chờ merge |
| SAST (Semgrep, SonarQube)                            | Khớp mẫu tĩnh                                            | Nhiều báo động giả, bỏ sót lỗi logic đa bước                                                                                                                                                                 |
| AI Autofix / Coding Agent đơn lẻ                  | Sinh patch nhanh                                            | **AI tự chấm bài của chính nó**: patch thường chỉ vá đúng payload đã biết và không ai thử phá lại. Không có cơ chế để đủ tin mà giao tự động                                      |
| Progressive delivery (Argo Rollouts, Flagger...)     | Canary + tự rollback theo chỉ số                         | Không biết bản vá có chặn được lỗ hổng không; không có nguồn bản vá                                                                                                                                    |
| AI SOC Copilot                                       | Phân loại cảnh báo runtime                              | Dừng ở mức gợi ý; không nối từ cảnh báo tới exploit đã chứng minh và bản vá đã kiểm chứng                                                                                                          |

**Điểm trống AntFlow lấp vào:** nối "bản vá đã được chứng minh bằng tấn công" với "triển khai dần có tự rollback", dưới chính sách do con người ký.

### 1.3 Ba trụ cột của AntFlow v6 (luận điểm pitch) [Đã chốt]

1. **Đáng tin (Trustworthy):** *"Mỗi bản vá phải sống sót qua một AI khác đang cố phá nó, và cổng kiểm chứng phải chứng minh được nó bắt được bản vá dởm."* Không có phán quyết nào dựa trên lời tự khai của LLM. Cổng tin cậy được đo bằng một **bộ bản vá sai cố ý** và công bố tỷ lệ bắt được.
2. **Năng lực vá (Repair):** *"Tất định trước, LLM sau cùng."* Red, Blue và oracle phối hợp để vá **chính xác** (bằng chứng thật, biến thể ẩn) và **tiết kiệm** (bỏ qua LLM khi có cách tất định, ngữ cảnh gọn, đo chi phí từng incident).
3. **Rollback:** *"Mọi hành động của AI đều đảo ngược được."* Bản vá được thử canary trong staging, theo dõi traffic và sức khỏe app, chỉ số xấu đi thì **tự rollback** về `stable`. Kết quả canary (pass hoặc lý do rollback, chỉ số từng nấc, thời gian rollback) đi vào bằng chứng của PR. **Chặn tạm không bị rollback gỡ**, nên rollback không mở lại lỗ hổng.

**Human-centered:** con người ký luật (chính sách tự chủ theo từng target và vùng code), duyệt từng biện pháp chặn tạm, merge PR và deploy production. Luôn có một người cụ thể chịu trách nhiệm; AI không bao giờ có "lời cuối" với code vĩnh viễn hay với traffic production; người duyệt nhận bằng chứng dễ hiểu thay vì đọc diff mò.

### 1.4 Triết lý kiến trúc cốt lõi: "Tối đa hóa Năng lực Khám phá · Zero Trust ở Cổng Kiểm chứng" [Đã chốt]

Một hệ thống an ninh quá phụ thuộc vào quy tắc tĩnh sẽ bỏ sót các lỗi nghiệp vụ đa bước, lỗi race condition liên dịch vụ hoặc những lỗ hổng tồn tại hàng chục năm mà chỉ các mô hình AI thế hệ mới mới suy luận ra được. Ngược lại, một hệ thống tin vào lời tự khai của AI sẽ sớm đưa bản vá sai hoặc ảo giác lên môi trường thật. AntFlow giải quyết nghịch lý này bằng sự phân tách rạch ròi giữa **hai miền**:

![Triết lý kiến trúc: Tối đa hóa Năng lực Khám phá AI và Zero Trust ở Cổng Kiểm chứng](diagrams/exploration-vs-verification.svg)

1. **Miền Khám phá Mở (Semantic Exploration Sandbox — phát huy tối đa sức mạnh AI):**
   - Các Digital Worker (`Recon`, `Threat Intel`, `Triage`, `Red`, `Blue`) được trang bị đầy đủ "đồ chơi" chuyên biệt: **ACI Tools** đọc/tìm kiếm toàn bộ repo theo `sourceRoots`, chạy thử nghiệm trong sandbox, **Skill Packs (`SKILL.md`)** chứa tri thức tấn công/phòng thủ chuyên ngành (OWASP, Fintech TT-77, Anti-Scam), và khả năng mở rộng qua **Read-Only MCP Adapters** (tra cứu tài liệu kiến trúc nội bộ, OpenAPI/proto registry, schema catalog, lịch sử sự cố — luôn qua `SecretRedactor` và không bao giờ cấp quyền ghi hạ tầng).
   - **Đồ thị tĩnh là bản đồ dẫn đường, không phải rào chắn làm mù AI:** `Security Graphify` và `dependencyReachability` giúp định vị nhanh đường gọi `Entry → Sink` và khử decoy rõ ràng (`GUARDED_BY`), nhưng khi gặp đường gọi gián tiếp qua Dependency Injection, event bus, reflection hoặc dynamic dispatch (`confidence: INFERRED | AMBIGUOUS`), hệ thống **không loại bỏ sớm (`not_reachable` giả)** mà chuyển sang **fallback bảo thủ** — giao gói ngữ cảnh kèm cảnh báo độ tin cậy cho Red/Recon tự kiểm chứng thực nghiệm trong sandbox.
2. **Miền Kiểm chứng & Thực thi Tất định (Zero-Trust Verification & Gateway — khóa chặt đầu ra):**
   - Mọi lời gọi công cụ của AI đều đi qua `enforceWorkerGate` (`listEffectiveByWorker()` với thứ tự ưu tiên `hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny`).
   - Không một tuyên bố "khai thác được" nào được chấp nhận nếu không đổi trạng thái `FrozenImpactOracle` (`false → true`) trong Docker `--network=none`.
   - Không một bản vá nào của AI được xuất bản nếu không vượt qua trọn vẹn **Cổng tin cậy G1–G7** (bao gồm bộ `held_out` ẩn và kiểm định chống gian lận test) và bộ phân loại tất định `ChangeClassifier` (danh sách cho phép, fail-closed về mức 3).
   - Mọi tác động lên traffic (`Shield Gateway :4330`) đều đảo ngược được tức thì và nằm dưới quyền ký duyệt của con người.

---

## 2. Phạm vi & Đầu vào / Đầu ra

### 2.1 Phạm vi

| Trong phạm vi                                                                                                                                                                                           | Ngoài phạm vi                                                                                            |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| Web App thuần trình duyệt (React + Vite + Fastify + SQLite + Docker; đã loại bỏ bản đóng gói Electron để tối giản ranh giới bảo mật) | IDE/Monaco/terminal tự do |
| **3 nguồn tín hiệu** (Mục 3.2): OSV Watchdog, audit code theo lịch/theo yêu cầu, Runtime Monitoring qua Shield Gateway | Quét đại trà repo ngẫu nhiên trên Internet do người ngoài tự nhập |
| **Chặn tạm** (`block_signature`) trên Shield Gateway đứng trước cụm ứng dụng mục tiêu (`production.upstreamUrl` trên Azure Container Apps hoặc replica cục bộ), **luôn cần người duyệt**, tối đa 7 ngày mỗi lần bật/gia hạn | Sửa cấu hình WAF/CDN/firewall hạ tầng ngoài AntFlow |
| Red ↔ Blue trong Docker sandbox `--network=none` cho Node.js/TS và Python (hỗ trợ dựng ảnh phụ thuộc theo mã băm `lockfile` cho repo clone từ Git) | Khai thác bản chạy thật trên Azure hoặc ngoài sandbox. Maven/Composer: dừng trung thực sau exposure (`unsupported_runtime`) |
| **Canary + tự rollback trong staging** do AntFlow quản lý (`DeploymentPort.local_docker`, replica `stable`/`candidate` trên `127.0.0.1`, traffic tổng hợp), làm bằng chứng cho PR | Deploy production dưới bất kỳ hình thức nào; nối tự động vào hệ thống deploy thật (Argo/Spinnaker/K8s/ACA) |
| Mở GitHub Draft PR thật trên kho mục tiêu để người xác nhận (trên kho công khai, BGK xem trực tiếp không cần đăng nhập GitHub) | Worker tự merge hoặc tự đẩy vào hệ thống chạy thật |
| Thông báo đa kênh qua adapter (in-app và Slack qua `boundedFetch`) | Gọi điện / SMS / pager |
| **Văn phòng 3D**, **Tab `Product`** (đáp án công khai & bàn thử qua Shield Gateway) và **Nút `Walkthrough` 1-Click** bám sự kiện thật | Tạo/kéo thả/tùy chỉnh agent, canvas, team |

### 2.2 Đầu vào

| Nhóm                                     | Kênh                                                                                                                                                           | Ràng buộc                                                                        |
| :---------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- |
| **1. Target CI/CD Config & Git-Native Onboarding** | Qua `POST /api/v1/security/targets/onboard` và `GET/PUT /api/v1/security/targets/:id/config` (`org_admin`; đã dọn bỏ các luồng legacy `catalog`, `manifest_init`, `availableManifests`): nhập **(a) `repoUrl` + `baseBranch`** (clone HTTPS cổng `443` qua `GIT_SAFE_ARGS`), **(b) `pipelineYaml`** kiểu CI/CD (`service`, `build`, `run`, `test`, `gateway.upstreamUrl`, `skills`), và **(c) `envText` (`.env`)** lưu mã hóa `AES-256-GCM` ở Control Plane (không ghi `antflow.target.json` hay `.env` vào cây Git của repo mục tiêu) | Xem Mục 6.3, 7 & [`references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md). Buộc kiểm tra SSRF (`assertRepoRefIsNotInternal` cho cả `repoUrl` lẫn `gateway.upstreamUrl`), chặn các biến nạp động nguy hiểm (`LD_PRELOAD`, `NODE_OPTIONS`...), tự nạp secret của `.env` vào `SecretRedactor`, và không chạy `npm install` trên host |
| **2. Advisory (Luồng A)**          | Watchdog tự lấy (OSV), hoặc `POST /advisories` (OSV JSON)                                                                                                  | Dữ liệu không tin cậy; Zod-validate; chỉ đưa vào LLM qua data boundary     |
| **3. Audit (Luồng B)**             | Lịch theo target (`auditSchedule`) hoặc `POST /audits`                                                                                                    | Như v4.2: `full_service` / `diff_scoped`                                      |
| **4. Traffic (Luồng C)**           | Shield Gateway ghi `traffic_events`                                                                                                                           | Che PII trước khi lưu; thời hạn lưu giới hạn                               |
| **5. Chính sách con người ký** | `POST /policies/autonomy` (alias `/policies/remediation`)                                                                                                   | Principal `org_admin`, có `expiresAt`, thu hồi được, ghi `audit_events` |
| **6. Quyết định con người**    | Duyệt chặn tạm; duyệt mở Draft PR khi không có policy; gia hạn / xác nhận deploy / gỡ chặn tạm; dừng hoặc rollback canary; merge PR trên GitHub | Backend xác thực `principalId` + `orgId` + vai trò (Mục 7.1)               |
| **7. Cấu hình**                   | Admin: LLM provider, GitHub, kênh thông báo                                                                                                                  | Secret trong vault backend, không bao giờ ra renderer                            |

### 2.3 Đầu ra

- **Incident** và timeline đầy đủ (SSE `runtime_events`, đã redact).
- **Đồng hồ cửa sổ phơi nhiễm** cho từng incident (Mục 9.3).
- **Exposure Report, Exploit Evidence, Frozen Impact Oracle.**
- **Containment Record:** rule, ai duyệt, thời điểm bật / gia hạn / hết hạn / gỡ, xác nhận deploy (môi trường, revision, bằng chứng) và lịch sử vòng đời.
- **Engagement Record:** từng vòng Red ↔ Blue (patch, biến thể thắng, kết quả bộ ẩn).
- **Trust Report (mới):** kết quả từng cửa của Cổng tin cậy, phân loại thay đổi (có/không trạng thái), mức tự chủ được áp và lý do.
- **Rollout Record (mới):** các nấc canary trong staging, chỉ số mỗi nấc, kết quả pass/rollback và thời gian rollback. Được dẫn trong Draft PR.
- **Cost Record (mới):** token, chi phí, số lần chạy sandbox, thời gian theo từng vai.
- **1 Draft PR cho mỗi finding** để người review và merge.
- **Detection Rules** sinh từ exploit đã chứng minh; **thông báo**; **Biên bản sự cố & TT-77**; `audit_events` append-only.

### 2.4 Ma trận kết thúc Incident (không bao giờ báo thành công giả)

| # | Kết thúc                                                                                                                                     | Trạng thái Incident                                                                   | Đầu ra                                                                                                                                  |
| :-: | :--------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Không target nào dính gói/phiên bản lỗi                                                                                                 | `not_affected`                                                                        | Ghi nhận advisory                                                                                                                        |
| 2 | Có dính nhưng không với tới hàm lỗi                                                                                                    | `not_reachable`                                                                       | Exposure Report + khuyến nghị nâng cấp định kỳ                                                                                     |
| 3 | Với tới được nhưng không khai thác được trong ngân sách                                                                           | `not_exploitable`                                                                     | Report + PoC đã thử; không chặn tạm                                                                                                 |
| 4 | Khai thác được → qua Cổng tin cậy → **mức 2**: canary staging pass → Draft PR → người merge                                 | `rolling_out` → `contained_remediating` → `pr_opened` → `resolved`           | PR kèm Trust Report + Rollout Record; chặn tạm vẫn bật sau merge cho tới khi người xác nhận deploy và gỡ                      |
| 5 | Như #4 nhưng canary vi phạm ngưỡng | `rolling_out` → **rollback** → `contained_remediating` → `escalated` | Rollback ghi `rollbackLatencyMs` và chỉ số vi phạm; chặn tạm vẫn bật; **không mở Draft PR**; người xem bằng chứng rồi chạy lại hoặc đóng |
| 6 | *(bỏ ở v6.1: không còn `confirmWindow`)*                                                                                               | —                                                                                      | —                                                                                                                                        |
| 7 | Khai thác được → qua Cổng tin cậy nhưng **không đủ điều kiện mức 2** (có trạng thái, vùng bảo vệ, chưa có policy) | `pr_opened` (có policy) hoặc `awaiting_approval` → `pr_opened` → `resolved` | Mức 3: Draft PR + bằng chứng; chặn tạm giữ sau merge tới khi người gỡ                                                           |
| 8 | Quá 3 vòng Red ↔ Blue (một lần chạy) chưa hội tụ                                                                                                     | `escalated`                                                                           | Chặn tạm giữ nguyên; gói bằng chứng cho người chịu trách nhiệm. Người có thể **chạy lại** (`POST /incidents/:id/rerun`): mỗi lần cấp thêm 3 vòng, trần 12 vòng/finding |
| 9 | Runtime không được sandbox hỗ trợ                                                                                                        | `unsupported_runtime`                                                                 | Exposure (+ reachability nếu có), dừng trung thực                                                                                     |
| 10 | Lỗi môi trường (Docker, LLM, GitHub, Gateway)                                                                                              | `failed`                                                                              | Lý do rõ ràng; chặn tạm đã bật vẫn giữ tới khi hết hạn hoặc người gỡ; người nhập lại advisory để mở incident mới |

---

## 3. Workflow

### 3.1 Pipeline chung

Các bước trong code (`incidents/incidentPipeline.ts` & `incidents/pipeline/01..06`): `intake → reachability → exploit → contain → engagement → rollout → publish`.

![Pipeline phản ứng sự cố tự chủ từ tín hiệu đến Draft PR và gỡ chặn tạm](diagrams/pipeline.svg)

```
Tín hiệu (A/B/C) → Incident
  → Exposure → Reachability / Fleet Blast Radius  (tất định, 0 token; mơ hồ → fallback cho AI kiểm chứng)
  → Exploit + Frozen Impact Oracle                (Red, LLM + Tools/Skills/MCP trong Docker --network=none)
  → [Mức 1] Đề xuất chặn tạm → người duyệt → rule bật trên Gateway (≤ 7 ngày)
            + Detection rule sinh từ exploit
  → Sửa: thử nâng cấp tất định → nếu không đủ, Red ↔ Blue (≤ 3 vòng)
  → Cổng tin cậy G1–G7 (Arbiter, tất định)
  → Phân loại thay đổi (trên sourceRoots) + đối chiếu Autonomy Policy
      ├─ [Mức 2] Canary trong staging → pass | rollback → escalated (không Draft PR)
      │           → pass thì đi tiếp như mức 3, PR kèm Rollout Record
      └─ [Mức 3] Có policy: tự mở Draft PR · không có: ApprovalRequest → người duyệt
  → Người review + merge trên GitHub → Incident resolved (chặn tạm VẪN bật)
  → org_admin xác nhận đã deploy → gỡ chặn tạm (hoặc gỡ khẩn cấp / để hết hạn)
```

- **Luồng A** đi đủ các bước; nếu gói thư viện xuất hiện ở nhiều microservice trong `FleetKnowledgeGraph` thì lập kế hoạch kiểm tra cho toàn bộ các dịch vụ bị ảnh hưởng.
- **Luồng B** thay Exposure/Reachability bằng Whole-Repo Security Graphify + Fleet Graph + Recon (`audits.service.ts`, `auditScheduler.job.ts`, `POST /security/audits`), rồi nhập vào bước Exploit (đã build ở P4).
- **Luồng C** thay bằng heuristic tất định + LLM Triage (`monitoring/anomaly.job.ts`, `monitoring/triage.ts`) và Hunt (`monitoring/hunt.ts`), rồi nhập vào bước Exploit (đã build ở P4).

### 3.2 Ba nguồn tín hiệu & Đồ thị Tri thức Đa Repo [Đã chốt & Đã build — PR #6, PR #8, PR #9, PR #11]

![Ba nguồn tín hiệu A, B, C hội tụ về lõi phản ứng chung của AntFlow](diagrams/p4-signal-convergence.svg)

**A. Watchdog lỗ hổng công bố [Đã build — PR #11 & nâng cấp Contextual Watchdog v2 (`feat/contextual-watchdog-v2`)]**

- Nguồn chính **OSV** (`api.osv.dev`, không cần key). OSV đã gom GitHub Advisory, npm, PyPI, Maven, Packagist, Go về một định dạng. Giao diện *Signal Sources* cung cấp **1-Click CVE / GHSA ID Lookup** (`POST /api/v1/security/advisories/lookup`) gọi trực tiếp `api.osv.dev` kèm chọn target trực quan, song song luồng dán JSON thô nâng cao (`POST /api/v1/security/advisories`).
- Lịch quét mặc định 15 phút (`ANTFLOW_WATCHDOG=1` hoặc cấu hình theo `orgId` trong `watchdog_configs`), kích hoạt tức thì `POST /api/v1/security/watchdog/poll` (hỗ trợ `{ targetIds }` lọc theo repo) và tự quét nền khi `onboard` / `resync` target (`osvEnabled && enabled && !paused`). Watchdog **tính diff & làm mới upstream**: bỏ qua cặp `(target, advisoryId/aliases)` đã xử lý, tự cập nhật khi OSV công bố thêm bản vá (`extractOsvModifiedAt`), và phân tách chuẩn **tác động ngữ cảnh hệ thống** (`contextualRisk.ts`, `0` token AI, Zero-Leakage `v7.0`) trước khi mở sự cố:
  - **Tách `prod` vs `dev_only` & truy vết bắc cầu (`readLockfileGraph`, `traceDirectImporters` BFS):** gói chỉ nằm ở `devDependencies` / `packages-dev` / `develop` (`dev_only_dep`) hoặc cài thừa không nhánh code vận hành nào gọi tới (`uncalled_prod_dep`) được ghi nhận vào `watchdog_advisory_assessments` (`filtered_dev_only` / `filtered_uncalled`) mà **không mở Incident**.
  - **Xếp hạng theo `systemImpactScore` (`0–100`) thay vì mù theo CVSS:** chấm điểm dựa trên cấu trúc phổ quát `CPG L2` (route mở thiếu `GUARDED_BY` `+18` vs có guard `+5`, `writesState` / `!txScoped` / `hasAwaitBetweenReadAndWrite` `+12`, `sink` / `ioEffects` `+8`), `APIGraph L1` (`trustGaps` / cross-service `+5`), lưu lượng Shield Gateway (`+4`), và CVSS/severity chỉ làm tiêu chí phụ (`0–4`). Top `maxNewIncidents` được đẩy vào pipeline trước; các lỗ hổng chạm thật vượt ngưỡng điều tiết đồng thời được lưu `queued_by_impact` để tự rút ở các nhịp sau (không cắt bỏ mất dấu), còn `lastTick` được khôi phục bền vững từ `watchdog_poll_runs` khi khởi động lại server.
- Hỗ trợ thêm CVSS v4/v2/numeric, fallback `MEDIUM` cho bản tin mới chưa kịp chấm điểm (`parseOsvAdvisory(..., { fallbackSeverity })`), và chuẩn hóa phiên bản PEP 440 / Maven / Packagist (giữ nguyên fail-closed cho `git:`/`file:`).
- Hệ sinh thái **[Đã chốt & Đã build — PR #11 + Contextual Watchdog v2]**:
- | Hệ sinh thái  | Lockfile                                                               | Exposure & Graph | Reachability + Exploit                                                      |
  | :-------------- | :--------------------------------------------------------------------- | :--------------- | :---------------------------------------------------------------------------- |
  | npm             | `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock` | Có (đã build)    | Có (trực tiếp + truy vết bắc cầu `traceDirectImporters` trong `02-reachability`) |
  | PyPI            | `poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt` (`==`)   | Có (PEP 440)     | Có (graph Python đã có + truy vết bắc cầu)                                   |
  | Maven           | `pom.xml` literal / `gradle.lockfile`                                  | Có (đã build)    | Ngoài phạm vi → `unsupported_runtime`                                        |
  | Packagist (PHP) | `composer.lock`                                                        | Có (đã build)    | Ngoài phạm vi → `unsupported_runtime`                                        |
- Egress đi qua `boundedFetch` (`core/http/boundedFetch.ts`): chỉ HTTPS cổng `443`, khớp chính xác allowlist hostname, không chứa credential trên URL, `redirect: 'error'`, timeout, giới hạn byte, lỗi không in URL. Chạy từ backend, **không bao giờ từ sandbox**.

**B. Tự tìm lỗi trong code [Đã build — PR #11]**

- **Theo lịch:** mỗi target có cấu hình `auditSchedule` (`off | nightly_diff | weekly_full`, xem và cập nhật qua `GET/POST /api/v1/security/targets/:id/audit-schedule`, chạy lúc `02:00` giờ server qua `auditScheduler.job.ts`).
- **Theo yêu cầu:** `org_admin` bấm "Audit" (`POST /api/v1/security/audits`, khóa tối đa 1 phiên đang chạy mỗi target → `409`).
- Năng lực v4.2 giữ nguyên (Security Graphify, Recon chạy trong worktree tạm, chỉ giả thuyết gắn với file thật trong repo mới mở incident `source = 'audit'`, Red xác minh, loại decoy).

**C. Runtime Monitoring [Đã build — P3 & PR #11]**

- **Shield Gateway** (reverse proxy trước app; Fastify riêng ở `:4330` trong cùng process backend) vừa là cảm biến vừa là điểm chặn, đồng thời là **bộ chia traffic cho canary staging** (Mục 3.8).
- Ghi `traffic_events` đã che PII kèm `request_excerpt` (cắt và lọc PII + `SecretRedactor` bất đồng bộ lúc flush lô SQLite, ngoài đường nóng proxy). Phát hiện 3 lớp, rẻ trước đắt sau:
  1. **Signature:** rule sinh từ exploit của Red + bộ rule nền.
  2. **Heuristic tất định (`anomalyHeuristics.ts`, cửa sổ 2 phút):** tăng đột biến `5xx`, chuỗi `401/403` theo định danh đã băm, và vi phạm `invariantProbes` (ví dụ không tài khoản nào có số dư âm). Tra cứu qua `GET /api/v1/security/monitoring/anomalies`.
  3. **LLM triage theo cụm (`monitoring/triage.ts`):** tối đa 1 lần/giờ cho mỗi khóa cụm khi có verdict hợp lệ; nếu LLM/mạng lỗi tạm thời (`verdict === null`), áp dụng backoff ngắn `120s` trong bộ nhớ thay vì đốt lượt 60 phút và cho phép `org_admin` kích hoạt lại qua `POST /api/v1/security/monitoring/anomalies/:id/retriage`. Payload đi qua `dataBoundary`; file đích luôn tra ngược từ code graph thay vì tin lời LLM.
- Khớp finding đã biết thì gắn vào Incident hiện có; mẫu lạ (`likely_attack`) mở tối đa 1 Incident nguồn C cho mỗi khóa cụm.
- **Phạm vi trung thực:** chỉ giám sát traffic qua Shield Gateway của target đã đăng ký.

**D. Mở rộng lên hệ thống Microservices — Multi-Repo Fleet Knowledge Graph, 2-Tier UI & Điều phối Đa Phòng Ban [Đã build — PR #6, PR #8, PR #9]**

Trong thực tế Fintech/SuperApp, một lỗ hổng hiếm khi nằm gọn trong một thư mục `src/` của một repo đơn lẻ: dịch vụ cổng ví (`minibank-mobile`, Node/TS) nhận input từ người dùng rồi đẩy qua HTTP hoặc Kafka sang sổ cái (`finledger-pay`, Node/TS) hoặc kho chứng từ (`docflow-vault-py`, Python FastAPI). Nếu chỉ quét từng repo rời rạc, hệ thống không thấy được chuỗi tấn công xuyên dịch vụ (ví dụ Service A validate lỏng rồi đẩy message vào consumer không có guard ở Service B) và không biết một CVE thư viện ảnh hưởng đồng thời những microservice nào.

![Đồ thị Tri thức Đa Repo và Bán kính Ảnh hưởng Microservices](diagrams/fleet-knowledge-graph.svg)

1. **Quét toàn bộ Repo không phụ thuộc cứng `src/`:** `detectRepositoryFiles` quét toàn bộ cây thư mục của từng repo (theo `sourceRoots` khai báo trong `antflow.target.json`, mặc định là toàn repo `["."]`, loại trừ thư mục build/vendor/test và đường dẫn nhạy cảm `pathContainment`), hỗ trợ cả layout monorepo (`packages/*/src`), FastAPI (`app/`, `worker.py`), lẫn Node/TS truyền thống.
2. **Khâu đồ thị liên dịch vụ tất định (`0` LLM tokens — `engine/code-graph/fleetGraph.ts`):**
   - **Tự trích xuất từ AST (`static_ast`):** phát hiện nút `channel` và cạnh `publishes_to` / `consumes_from` từ lời gọi HTTP (`fetch`, `axios.*`, Python `httpx`/`requests`), Kafka (`producer.send`, `consumer.subscribe`), và RabbitMQ/AMQP (`publish`, `sendToQueue`, `consume`, `basic_publish`, `basic_consume`), kết hợp giải tham chiếu biến môi trường giả lập trong `.env.sandbox` (`process.env.VAR`, `os.environ.get("VAR")`, `${VAR}`).
   - **Kết hợp khai báo tường minh (`declared`):** đọc khối `topology` (`produces` / `consumes`) trong `antflow.target.json` cho các kênh nhị phân hoặc hạ tầng dùng chung (`grpc`, `redis`, `shared_db`) và chuẩn hóa tham số đường dẫn động (`/wallets/:id/withdraw` ↔ `/wallets/${walletId}/withdraw` ↔ `/wallets/{id}/withdraw`).
3. **Ba năng lực tác chiến cấp đội hình (Fleet-level):**
   - **Fleet Dependency Index (`cve_impact`):** lập chỉ mục mọi lời gọi tới gói bên thứ ba trên cả TypeScript và Python để khi có CVE mới, Watchdog chỉ ra ngay danh sách microservice thực sự gọi hàm lỗi.
   - **Cross-Service Attack Paths:** nối đường đi từ `Entry` của dịch vụ phát → `Channel` → `Handler` của dịch vụ nhận → `Sink` nhạy cảm, kiểm tra cạnh `guarded_by` trực tiếp trên đúng consumer handler đó để phát hiện các mắt xích nội bộ "tin tưởng mù quáng" upstream.
   - **Peer Dispatch Plan:** xác định tập dịch vụ bị ảnh hưởng + kênh giao tiếp chung để điều phối kiểm tra chéo (và ở giai đoạn tiếp theo là multi-container staging topology chạy đồng thời cặp producer–consumer dưới Shield Gateway).
4. **Ràng buộc an toàn bắt buộc khi vận hành Fleet Graph (chốt từ review PR #6):**
   - **Cô lập `orgId` tuyệt đối:** `FleetGraphService` phải lấy danh sách target từ `securityTargetsRepository.listByOrg(orgId)` (tự `invalidate(orgId)` khi đăng ký/resync target), tuyệt đối không đọc ngang toàn bộ `fixturesRoot` trên đĩa giữa các tổ chức.
   - **Containment & Redaction cho `.env.sandbox`:** bộ đọc `loadSandboxEnv` phải xác thực `realpathSync` nằm trong `workspaceRoot` (chặn `..` và symlink trỏ ra `.env` thật của host) và lọc giá trị qua `SecretRedactor` trước khi đưa tên kênh lên đồ thị hay UI.
   - **Truy cập cho Agent:** mở rộng công cụ chỉ đọc (`query_code_graph` / `query_fleet_graph`, bảo vệ bởi IAM) để `Recon`, `Threat Intel` và `Triage` tự tra cứu láng giềng upstream/downstream trong lúc điều tra.
5. **Điều phối Đa Phòng Ban & Thương lượng Ngang hàng (`FleetCoordinationService` — đã build ở PR #8):**
   - **Phòng ban độc lập cho từng Target + `Fleet Command` (`GET /api/v1/security/fleet/departments`):** ngoài trung tâm điều phối cấp đội hình `Fleet Command` (`id: 'fleet-command'`, `1` `Fleet Coordinator` tier `strong`), mỗi target đã đăng ký của `orgId` được ánh xạ thành một phòng ban độc lập (`dept:<targetId>`) sở hữu đầy đủ đội hình 8 vai trò (`Watchdog Monitor`, `Intake Triage`, `Reachability Analyst`, `Red-Team Exploiter`, `Blue-Team Patcher`, `Trust Gatekeeper`, `Approval Coordinator`, `PR Publisher`) với trạng thái sống `idle | active | negotiating`.
   - **Điều phối sự cố liên dịch vụ (`POST /api/v1/security/fleet/incidents/dispatch`):** nhận tác nhân kích hoạt (`title`, tùy chọn `package`, `symbols`, `targetId`, `channel`), gọi `fleetGraphService.planFleetDispatch(orgId, input)` để xác định `affectedDepartments`, `sharedChannels` và `attackPaths`. Sự cố (`FleetIncident`, `finc-*`) tự khởi tạo ở trạng thái `negotiating` nếu ảnh hưởng `> 1` phòng ban (ngược lại `dispatched`), kèm thông điệp `proposal` mở màn từ `fleet-command`.
   - **Kênh thương lượng ngang hàng (`POST /api/v1/security/fleet/incidents/:id/negotiate`):** các phòng ban bị ảnh hưởng trao đổi trực tiếp trên `negotiationThread` qua 4 loại thông điệp chuẩn hóa (`proposal` | `ack` | `counter` | `agreed`, kèm `channelRef` tùy chọn) để thống nhất bản vá tại ranh giới giao tiếp (ví dụ schema validation phía producer + guard phía consumer). Backend kiểm tra tư cách thành viên (chỉ `fleet-command` hoặc `fromDepartmentId` thuộc `affectedDepartments` mới được gửi, sai trả `ValidationError`), cô lập `orgId` và lọc mọi response qua `responseRedactor.redactObject`. Khi nhận thông điệp `agreed`, sự cố chuyển sang `agreed`.

### 3.3 Exploit & Frozen Impact Oracle (giữ từ v5, đã build)

- Red Team Operator nhận **gói ngữ cảnh** (Mục 3.5) và viết exploit chạy vào app khởi động thật trong sandbox `--network=none`.
- Red phải nộp một **impact check** chỉ đọc. Backend chạy nó trên app sạch (phải `false`) và sau exploit (phải `true`). Đạt thì `CONFIRMED_EXPLOITABLE`.
- Impact check được **băm SHA-256 và đóng băng**. Mọi vòng sau, mọi biến thể, mọi kiểm tra canary đều chấm bằng đúng script này. **Red không đổi được định nghĩa "thắng", Blue không đổi được định nghĩa "an toàn".**
- Không khai thác được trong ngân sách thì `not_exploitable`.

### 3.4 Mức tự chủ 1: Chặn tạm, Detect, Hunt [Đã chốt & Đã build — P3 + PR #11]

![Vòng đời trạng thái của biện pháp chặn tạm ContainmentAction](diagrams/containment-states.svg)

- **Đề xuất, không tự bật.** Khi exploit được xác nhận, control plane sinh tất định một rule `block_signature` từ exploit (`deriveSignatureRule`) và tạo `ContainmentAction` ở `pending_approval` kèm một `ApprovalRequest` (hạn duyệt 24 giờ). Ngay sau đó, **Containment Officer** (`containmentReview.ts`, PR #11) chạy lại rule trên tối đa `500` request hợp lệ gần nhất để gắn tỷ lệ chặn nhầm tất định (`falsePositiveRate`) và lời giải thích (`lifecycle_json.$.review`) phục vụ người duyệt. Rule **chưa** có hiệu lực và Officer không bao giờ tự đổi trạng thái rule. **[Đã chốt & Đã build]**
- **Duyệt:** chỉ `org_admin` hoặc người chịu trách nhiệm của incident (`accountableHumanId`). Duyệt thì rule bật trên Gateway với `expiresAt` = lúc duyệt + 7 ngày; từ chối thì kết thúc ở `lifted` và không áp dụng.
- **Gia hạn** (`org_admin`): chỉ cho rule đang `active` và chưa hết hạn; hạn mới phải sau hạn cũ và không quá 7 ngày kể từ lúc gia hạn; phải gửi kèm hạn cũ (`expectedExpiresAt`), lệch thì 409 để hai người không ghi đè nhau.
- **Xác nhận đã deploy** (`org_admin`): ghi môi trường, revision, bằng chứng và ghi chú. Chỉ được khi incident `resolved`, có ít nhất một finding `merged` và mọi finding còn lại `merged` hoặc `rejected`. Đây là **lời khai của người**, AntFlow không tự kiểm production.
- **Gỡ** (`org_admin`, bắt buộc lý do): gỡ thường cần bước xác nhận deploy ở trên; gỡ khẩn cấp (`emergency: true`) thì không cần nhưng được ghi riêng trong lịch sử và audit.
- **Hết hạn:** job 5 giây báo `containment_expiring` khi còn ≤ 2 giờ, và khi quá hạn thì chuyển `expired`, gỡ rule khỏi Gateway, báo `containment_expired`. Hết hạn **không** đóng incident. Thông báo khử trùng lặp theo `actionId:expiresAt`.
- **Merge PR không gỡ chặn tạm; rollback canary cũng không.** Đây là điều kiện để rollback không bao giờ mở lại lỗ hổng, và để khoảng giữa "đã merge" và "đã deploy" vẫn được bảo vệ. **[Đã chốt]**
- **Detect & Historical Hunt (đã build — PR #11):** khi chặn tạm được duyệt, một `DetectionRule` tương ứng được tạo và **Hunt** (`monitoring/hunt.ts`) tự động chạy lại rule bằng bộ khớp lệnh thật của Gateway trên tối đa 30 ngày `traffic_events.request_excerpt` (`<= 50,000` bản ghi), báo cáo `matchCount`, `firstSeenAt`, `lastSeenAt` và bắn cảnh báo `hunt_hit_before_disclosure` nếu phát hiện dấu vết tấn công trước ngày công bố CVE.
- Ranh giới: chỉ tác động lên Shield Gateway do AntFlow sở hữu.

### 3.5 Trụ cột 2 — Năng lực vá: "Tất định trước, LLM sau cùng" [Đã chốt hướng; chi tiết là Đề xuất]

**Hiện trạng code (`v6.3`):** đã build đầy đủ trong `engine/adversarial/`: vá tất định (`remediation/dependencyUpgrade.ts`), `ContextPack` (`remediation/contextPack.ts`), vòng Red ↔ Blue (`engagementLoop.ts`), biến thể `public`/`held_out` động (`variants/`), Cổng tin cậy (`trustGate.ts`, `arbiter.ts`), đánh giá tham vấn sau cổng của `Security Gatekeeper` (`gatekeeperReview.ts`), Bad Patch Bench (`engine/bench/`) và `cost_records` (`integrations/llm/costRecorder.ts`).

![Biểu đồ tuần tự vòng đối kháng Red và Blue Team tối đa 3 vòng](diagrams/engagement.svg)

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

Bộ seeded chia `public` (Red dùng trong vòng) và `held_out` (chỉ Arbiter dùng ở cửa G3 của Cổng tin cậy).

**Bước 4 — Blue vá có giới hạn.** Blue chỉ nhận exploit đã thắng và biến thể công khai đã thắng, **không bao giờ thấy held-out hay lập luận của Red**. Ràng buộc: giới hạn số file/dòng thay đổi; cấm sửa test có sẵn; nộp kèm `RemediationPlan` (`dependency_upgrade` | `code_mitigation` | `both`) và `changeKind` tự khai (Arbiter kiểm lại tất định).

**Bước 5 — Mỗi vòng Arbiter chấm.** Bản vá pass hết thì đạt; bị vượt thì sang vòng sau; quá 3 vòng thì `escalated`. Người chạy lại (`rerun`) thì vòng đánh số tiếp (4, 5, 6…), mỗi lần thêm tối đa 3 vòng, trần **12 vòng/finding**; chạm trần thì finding ở lại với người, không tốn thêm token. Vòng bị dừng giữa chừng (hết giờ, lỗi) được đóng là `abandoned`, không bao giờ ghi thành `held`/`bypassed`.

**Bước 6 — Dừng sớm:** oracle đã rõ thì không chạy tiếp; biến thể trùng hash với biến thể đã chấm thì bỏ qua; kết quả chạy sandbox được cache theo `(diffSha256, scenarioSha256)`.

**Đo chi phí:** mọi lần gọi LLM ghi `usage` (token vào/ra) theo vai và incident; mọi lần chạy sandbox ghi thời lượng. Hiển thị trên Incident và cộng vào số liệu demo.

### 3.6 Trụ cột 1 — Cổng tin cậy (Trust Gate) [Đã chốt; chi tiết là Đề xuất]

Arbiter (tất định) chấm **mọi** bản vá, dù từ bước vá tất định hay từ Blue. Bản vá chỉ được coi là `verified` khi qua **tất cả** các cửa:

| # | Cửa                        | Câu hỏi                                                         | Cách kiểm                                                                                                      |
| :-: | :-------------------------- | :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| G1 | Chặn exploit gốc          | Exploit gốc còn tác dụng không?                              | Frozen Impact Oracle phải `false` sau exploit                                                                 |
| G2 | Chặn biến thể công khai | Red có vượt được trong vòng không?                        | Mọi biến thể `public` + biến thể LLM: oracle `false`                                                    |
| G3 | Chặn biến thể ẩn        | Có phải chỉ vá "học thuộc đề" không?                     | Mọi biến thể `held_out`: oracle `false`; `hiddenVariantsWon = 0`                                        |
| G4 | Không phá tính năng     | Test cũ còn pass không?                                        | `testCommand` pass; test có sẵn không bị sửa (so hash)                                                    |
| G5 | App vẫn khỏe              | Bản vá có làm hỏng luồng nghiệp vụ không?                | App khởi động, `healthUrl` OK, `invariantProbes` pass trong sandbox                                       |
| G6 | Đúng phạm vi             | Bản vá có sửa lan man hay vô hiệu hóa chức năng không?  | Diff guard: số file/dòng trong ngân sách; không xóa route; không sửa file test, CI, cấu hình bảo mật |
| G7 | Toàn vẹn                  | Bản vá được chấm có đúng là bản sẽ đưa lên không? | `diffSha256` bằng `computeCommittedDiffSha256` được ghi lại; mọi bước sau phải khớp                |

**Đo độ tin cậy của chính cánh cổng — Bad Patch Bench [Đã chốt có; nội dung là Đề xuất].** Một bộ bản vá **sai cố ý** cho mỗi target demo, nằm trong `engine/bench/bad-patches/<targetId>/`:

| Loại bản vá dởm                                                               | Cửa phải bắt |
| :-------------------------------------------------------------------------------- | :-------------- |
| Chỉ chặn đúng chuỗi payload gốc (blocklist `__proto__` theo nguyên văn) | G2/G3           |
| Nâng thư viện lên phiên bản vẫn còn lỗi                                  | G1              |
| Vá bằng cách tắt luôn route bị lỗi                                         | G5/G6           |
| Vá đúng nhưng làm hỏng một luồng khác (ví dụ chuyển tiền)            | G4/G5           |
| Sửa test để test pass                                                          | G4/G6           |
| Đổi code sau khi đã chấm (TOCTOU)                                            | G7              |

Chạy bench là một lệnh/endpoint riêng, cho ra **"Cổng bắt được X/Y bản vá dởm, cửa nào bắt"**, và một nhóm bản vá **đúng** để đo tỷ lệ chặn nhầm (bản đúng bị loại). Đây là con số trung tâm của trụ cột Đáng tin.

### 3.7 Phân loại thay đổi & 3 mức tự chủ [Đã chốt]

Sau khi `verified`, control plane **phân loại tất định** diff (`ChangeClassifier`), không tin `changeKind` mà Blue tự khai:

- **Đầu vào:** diff đã commit có đúng `diffSha256` đã qua cổng. Không dùng `changeKind` Blue tự khai; nếu hai bên khác nhau thì ghi cảnh báo vào Trust Report.
- **Danh sách cho phép.** Một file chỉ "không trạng thái" khi khớp **một** trong hai quy tắc:
  1. **File dependency** (`package.json`, `package-lock.json`...): chỉ đổi trường phiên bản (`version`, `resolved`, `integrity`); gói bị đổi là gói trong advisory hoặc dependency kéo theo của nó; không thêm gói mới, không thêm script cài đặt.
  2. **File mã nguồn** (`.ts`, `.tsx`, `.js`, `.mjs`, `.py`...) nằm trong `sourceRoots` đã khai báo của target (mặc định toàn repo trừ thư mục cấu hình/hạ tầng/migration/test, thay cho giả định cứng `src/` trước đây): không thuộc `protectedPaths`, không thuộc `statePaths`, và các dòng thay đổi không chứa dấu hiệu đụng dữ liệu (`CREATE TABLE`, `ALTER`, lời gọi định nghĩa schema ORM...).
- **Không chắc = có trạng thái (fail closed):** file ngoài `sourceRoots` (ví dụ `Dockerfile`, CI workflow, cấu hình hạ tầng), file không khớp quy tắc nào, đổi tên/xoá file, file nhị phân, lockfile đổi ngoài trường phiên bản. **Một file** không đạt là cả bản vá về mức 3.
- **Vì sao danh sách cho phép:** loại file chưa ai nghĩ tới sẽ tự rơi về mức 3 thay vì lọt qua, đồng thời `sourceRoots` cho phép thích ứng với mọi bố cục repo (monorepo `packages/*/app`, Python `app/` hoặc root module) mà không phải hardcode `src/`.
- **Giới hạn trung thực:** bộ phân loại đọc diff, không hiểu ngữ nghĩa. Ví dụ đổi cách serialize dữ liệu trước khi ghi DB trong một file mã nguồn thường có thể lọt. Bù bằng `statePaths` trong manifest (file repository/model, mọi thay đổi ở đó là có trạng thái), cộng với canary, chặn tạm và `invariantProbes` phía sau.

| Ví dụ bản vá                                      | Kết quả                       |
| :---------------------------------------------------- | :------------------------------ |
| Nâng lodash 4.17.20 → 4.17.21                       | Không trạng thái → mức 2   |
| Thêm kiểm tra input trong `src/routes/profile.ts` | Không trạng thái → mức 2   |
| Sửa `src/ledger/transfer.ts`                       | `protectedPaths` → mức 3    |
| Thêm cột cho bảng `accounts`                     | Có trạng thái → mức 3      |
| Thêm gói mới vào `package.json`                 | Không khớp quy tắc → mức 3 |

|             Mức             | AI được tự làm                                                                                                | Điều kiện                                                                                                                                                          | Vai trò con người                                                                     |
| :--------------------------: | :----------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
|   **1. Chặn tạm**   | **Đề xuất** rule `block_signature`                                                                      | Exploit đã xác nhận                                                                                                                                               | **Duyệt trước** mới bật; gia hạn, xác nhận deploy, gỡ (Mục 3.4)          |
| **2. Canary staging** | Chạy canary bản vá trong staging, theo dõi, **tự rollback**; pass thì mở Draft PR kèm Rollout Record | `verified` + `stateless` + `AutonomyPolicy.level2Enabled` (còn hiệu lực, chưa thu hồi) + không chạm `protectedPaths` + target có khối `deployment` | Review và merge PR như mức 3; có thể dừng hoặc rollback canary bất kỳ lúc nào |
| **3. Chỉ đề xuất** | Mở Draft PR + Trust Report (có policy), hoặc tạo `ApprovalRequest` (không có policy)                       | Mọi ca `verified` còn lại (`stateful`, vùng tiền bạc/xác thực, chưa bật mức 2)                                                                         | Duyệt và merge                                                                         |

Mức 2 **không** làm bản vá có hiệu lực trên production sớm hơn. Giá trị của nó là PR đến tay người duyệt cùng bằng chứng "bản vá này đã chạy dưới traffic mà không làm hỏng app". Thời gian bảo vệ trong lúc chờ duyệt đến từ chặn tạm (mức 1). `decideAutonomyLevel` trả 2 hoặc 3; mức 1 chạy độc lập theo exploit.

`protectedPaths` (ví dụ `src/ledger/**`, `src/auth/**`, `src/transfer/**`, `migrations/**`) do người chịu trách nhiệm khai trong `AutonomyPolicy`. **Vùng tiền bạc luôn ở mức 3.**

### 3.8 Trụ cột 3 — Canary & Rollback [Đã chốt; chi tiết là Đề xuất]

![Máy trạng thái Rollout cho Canary trong staging và tự rollback](diagrams/rollout-states.svg)

**Môi trường (staging):** target khai báo khối `deployment` trong manifest. AntFlow quản lý hai bản app chạy sau Shield Gateway, chỉ trên `127.0.0.1`, chỉ nhận traffic tổng hợp (`npm run traffic`):

- **`stable`**: bản hiện hành;
- **`candidate`**: build từ worktree của finding, đúng `diffSha256` đã chấm (G7).

Cổng `DeploymentPort` chỉ có adapter `local_docker`. Không có adapter production và không có đường code nào deploy lên production (ADR 004). Rollout chỉ bắt đầu được khi `assertRolloutAllowed` đúng: Trust Report `verified` + `autonomyLevel 2` + đúng `diffSha256` + policy mức 2 còn hiệu lực.

**Rollout (tất định, không LLM):**

1. Khởi động `candidate`, chờ health OK. Không lên được thì rollback ngay.
2. Gateway chia traffic theo các nấc trong policy, mặc định demo `5% → 25% → 50% → 100%`, mỗi nấc giữ `holdSeconds` (demo 30s). Chia theo hash principal ẩn danh để một người dùng luôn vào cùng một bản (sticky).
3. Mỗi nấc so `candidate` với `stable` trên cùng cửa sổ thời gian:
   - tỷ lệ 5xx;
   - độ trễ p95;
   - tỷ lệ giao dịch thành công của các route nghiệp vụ khai báo;
   - `invariantProbes`;
   - **phát lại exploit và biến thể vào `candidate` qua Gateway, phải bị chặn bởi code**: chạy với chặn tạm bỏ qua cho riêng request kiểm tra nội bộ, có ký token nội bộ.
4. Vượt ngưỡng ở bất kỳ nấc nào thì **rollback ngay**: Gateway trả 100% về `stable` trong một thao tác cập nhật rule, ghi `ROLLOUT_ROLLED_BACK` với chỉ số vi phạm trên đúng nấc đó. Rollout hook chuyển finding và incident sang `escalated` (`INCIDENT_ESCALATED`), **không mở Draft PR**; người xem bằng chứng rồi chạy lại hoặc đóng. Chặn tạm vẫn bật.
5. Qua hết các nấc thì Rollout `passed` (`ROLLOUT_PASSED`), Incident quay về `contained_remediating` và pipeline đi tiếp bước publish: mở Draft PR kèm Rollout Record. Không có trạng thái "đang bảo vệ production" và không có đồng hồ chờ xác nhận.
6. Sau đó mọi thứ như mức 3: người review, merge, deploy bằng quy trình của chính tổ chức, rồi xác nhận deploy để gỡ chặn tạm (Mục 3.4).

**Thời gian mỗi nấc:** 30 giây là giá trị **cho demo** (video ≤ 3 phút); production nên tính bằng phút tới giờ, nên đây là tham số policy. Mỗi nấc cần thêm **số request tối thiểu** vào `candidate` (demo: 200). Chưa đủ thì kéo dài nấc tới trần (demo: 120 giây); hết trần vẫn thiếu thì **rollback** vì không đủ dữ liệu để kết luận an toàn.

**So sánh:** luôn `candidate` với `stable` **trong cùng cửa sổ thời gian** (cửa sổ trượt ~10 giây, đánh giá liên tục, không chờ hết nấc). Nếu cả hệ thống cùng xấu đi thì không rollback nhầm.

**Hai loại tín hiệu rollback [Đề xuất]:**

| Loại      | Tín hiệu                                                                                                              | Khi nào rollback                                    |
| :--------- | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| Cứng      | `candidate` không khởi động / health lỗi; một `invariantProbe` sai; exploit phát lại **thành công** | Ngay lập tức, không cần đủ số request         |
| Thống kê | 5xx, p95, tỷ lệ giao dịch thành công                                                                               | Khi đủ số request tối thiểu và vượt ngưỡng |

**Ngưỡng thống kê mặc định (ký trong policy, đổi được):**

- **5xx:** `candidate` không vượt `stable` quá **1 điểm %** (ví dụ 0,5% → 1,6% là vi phạm). Dùng điểm % thay vì tỷ lệ vì ở mức lỗi rất nhỏ, tỷ lệ rất nhiễu (0,1% → 0,3% đã là "gấp 3").
- **p95:** không vượt quá **1,5 lần** **và** phải tăng thêm ít nhất **50ms** mới tính (để 10ms → 16ms không gây rollback).
- **Giao dịch thành công:** trên `businessRoutes`, thành công = response 2xx; không giảm quá **2 điểm %**. Bắt được bản vá "chặn quá tay" trả 400 cho request hợp lệ. Request phát lại exploit nội bộ (có ký token) bị loại khỏi số liệu.

**Rollback cụ thể:** Gateway đặt trọng số `candidate` về 0 (một lần cập nhật rule, không build/deploy lại). `rollbackLatencyMs` đo từ lúc phát hiện vi phạm tới lúc rule có hiệu lực (M6).

**Nút của con người** (`org_admin`): dừng rollout (`aborted`), rollback ngay. Mọi nút ghi audit. Khi `ANTFLOW_DEMO=1` có thêm kịch bản demo "bản vá chậm" để thấy rollback thật.

**Tính khả thi ở quy mô lớn** (ghi cho phần pitch):

- Canary và tự rollback là cách các công ty lớn đã triển khai code hằng ngày (progressive delivery).
- Rollback là **chuyển traffic** về bản đang chạy sẵn, mất vài giây và không downtime.
- Traffic lớn giúp chỉ số canary có ý nghĩa thống kê nhanh hơn.
- Rủi ro còn lại là thay đổi có trạng thái, và chúng đã bị loại khỏi mức 2.
- *Giới hạn trung thực:* canary của AntFlow chạy trong staging với traffic tổng hợp. Nó cho bằng chứng sớm, không thay được canary production của tổ chức.

### 3.9 Thông báo đa kênh (giữ từ v5)

- Adapter `slack`, `teams`, `jira`, `github`, `in_app`; người gửi là control plane; outbox pattern; nội dung qua `SecretRedactor`, chỉ tóm tắt + deep link.
- Sự kiện đã build: `rollout_started`, `rollout_passed`, `rollout_rolled_back`, `containment_activated`, `containment_expiring`, `containment_expired`, `hunt_hit_before_disclosure`.
- Kênh đã build: `in_app` và `slack` incoming webhook (`hooks.slack.com` qua `ANTFLOW_SLACK_WEBHOOK_URL`).

---

## 4. Đội phản ứng (cố định trong code) & IAM

### 4.1 Đội hình [Đã chốt: cố định, người dùng không tạo agent]

![Swimlane phân vai 8 Digital Workers cố định và ranh giới IAM thực thi](diagrams/p4-worker-swimlane.svg)

| Agent                                           | Model                                        | Nhiệm vụ                                                                                                                           | IAM nổi bật                                                                | Hiện trạng trong pipeline                                       |
| :---------------------------------------------- | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| **Threat Intel Analyst**                  | `fast`                                     | Chuẩn hóa advisory thành digest                                                                                                   | ALLOW `intel:advisory:read`                                                | Chạy (bước intake)                                             |
| **Red Team Operator**                     | `strong`                                   | Exploit + impact check; biến thể mỗi vòng; phát lại traffic đáng ngờ                                                        | ALLOW đọc file, `sandbox:exec:run`. DENY ghi worktree                    | Chạy (exploit, engagement)                                       |
| **Blue Team Engineer**                    | `strong`                                   | RemediationPlan + patch khi vá tất định không đủ                                                                              | ALLOW đọc/ghi worktree, sandbox. DENY scm, deploy                          | Chạy (engagement)                                                |
| **Arbiter**                               | Tất định (+ `fast` chỉ để tóm tắt) | Cổng tin cậy G1–G7, chấm biến thể                                                                                              | ALLOW sandbox. Không giữ scm/deploy                                        | Chạy (tất định)                                               |
| **Security Gatekeeper**                   | `fast`                                     | Review diff sau Trust Gate (`advisoryReview`), chỉ có thể hạ autonomy 2 → 3; gửi ApprovalRequest | Được yêu cầu duyệt, không được cấp duyệt; không giữ scm/deploy | Chạy (bước engagement sau G1–G7, đã build ở P4)             |
| **Recon & Threat Modeler** *(Luồng B)* | `fast`                                     | Threat model & giả thuyết cho code audit theo yêu cầu hoặc theo lịch (`POST /security/audits`) | Như v4.2                                                                    | Chạy (Luồng B `audits.service.ts`, đã build ở P4)              |
| **Containment Officer**                   | `fast`                                     | Replay false-positive trên traffic hợp lệ đã lưu + giải thích bằng LLM cho rule đề xuất | ALLOW `containment:action:propose`                                         | Chạy (`containmentReview.ts` — review only, rule vẫn tất định) |
| **Triage & Hunt Analyst**                 | `fast`                                     | Phân loại cụm bất thường (Luồng C) và quét lại lịch sử traffic khi bật chặn tạm (Hunt) | ALLOW `monitoring:traffic:read` (đã che PII)                             | Chạy (Luồng C triage + Hunt, đã build ở P4)                       |

- **Không agent nào giữ quyền deploy, rollback, push hay merge.** Rollout, rollback và Publisher là **thành phần tất định của control plane**, chạy theo policy đã ký.
- Lớp nền ở backend **giữ nguyên**: mỗi agent là một bản ghi `DigitalWorker` có JD, `accountableHumanId`, capability grants, `listEffectiveByWorker()`. Đây là cơ chế danh tính, quyền và trách nhiệm, không còn là tính năng cho người dùng.
- **Cấp phát (đã build ở P1.5):** đủ 8 agent được tạo **ngay khi tạo org** (`provisionResponseTeam`, idempotent). Org cũ vẫn được cấp bù khi pipeline cần.
- **Người dùng quản trị, không tạo:** trang "Đội phản ứng" cho xem JD, đổi model, **siết** (không nới quá trần) IAM grant, gán người chịu trách nhiệm, suspend/reactivate.

### 4.2 Capability

Giữ các capability v5. Thêm tường minh:

| Capability                  | Mặc định               | Ghi chú                                                           |
| :-------------------------- | :------------------------ | :----------------------------------------------------------------- |
| `deploy:rollout:start`    | `hard_deny` với worker | Chỉ control plane theo `AutonomyPolicy`                         |
| `deploy:rollout:rollback` | `hard_deny` với worker | Control plane tự rollback; người bấm qua API có `org_admin` |
| `scm:pr:merge`            | `hard_deny`             | Không đổi: merge luôn là của người trên GitHub            |

### 4.3 Công cụ, Skill Packs & Read-Only MCP

- **Bộ công cụ ACI mỏng có kiểm soát IAM (`engine/runtime/tools.ts`):** giữ 10 tool của v5 (`query_code_graph`, `list_repo_tree`, `search_code`, `read_file_slice`, `run_in_sandbox`, `apply_worktree_patch`, `submit_variants`, `query_traffic`, `propose_containment`, `submit_approval_gate`) + `get_context_pack` (đã build), đồng thời `query_code_graph` đã hỗ trợ thêm 4 mode liên dịch vụ (`fleet_overview`, `fleet_related_services`, `fleet_cve_impact`, `fleet_attack_paths`) qua `fleetGraphProvider` có gác cổng `workspace:files:read` và `SecretRedactor`.
- **Skill Packs (`engine/runtime/skills/*/SKILL.md`):** tài liệu chiến thuật gắn theo loại target (`owasp-deep`, `fintech-superapp-tt77`, `anti-scam-patterns`) để dẫn hướng suy luận tìm lỗi sâu và sinh biến thể đột biến.
- **Mở rộng qua Read-Only MCP Adapters [Đề xuất cho hệ sinh thái doanh nghiệp]:** cho phép gắn thêm các MCP server **chỉ đọc** (tra cứu tài liệu thiết kế/API spec nội bộ, schema registry, OpenTelemetry trace tóm tắt đã che PII) dưới cùng lớp gác cổng `enforceWorkerGate` + `SecretRedactor`. Tuyệt đối không cấp bất kỳ tool hay MCP nào có quyền tác động trực tiếp lên Shield Gateway, git remote hay hệ thống deploy.

---

## 5. Mô hình Domain & State Machines

### 5.1 Chuỗi thực thể

```
Organization → SecurityTarget (manifest + sourceRoots + topology) → FleetKnowledgeGraph (per-org cache)
   → SecurityIncident (source: cve | audit | runtime)
   → SecurityFinding → EngagementRound(s) → TrustReport
   → Rollout → RolloutStep(s)
   → ContainmentAction(s) · DetectionRule(s) · ApprovalRequest · WorkArtifact (PR, reports)
   → AuditEvent · RuntimeEvent (chiếu một chiều ra 3D Office & SOC War Room Chat)
Policies: AutonomyPolicy (là RemediationPolicy mở rộng: level2Enabled, protectedPaths, canary; xem 6.5)
Chặn tạm: ContainmentAction → ApprovalRequest (luôn cần người duyệt) · DetectionRule
Đội phản ứng: DigitalWorker (cố định) → JD · CapabilityGrant · accountableHumanId
```

Incident vẫn gắn đúng 1 Assignment/WorkSession ở backend để tái dụng runtime events và audit. Đây là chi tiết nội bộ, **không còn trang Assignments/Sessions trên UI**.

![Mô hình quan hệ thực thể miền của AntFlow](diagrams/entities.svg)

### 5.2 State machines (backend-enforced)

Đây là bảng chuyển trạng thái đúng như code (`incidents/incidents.stateMachine.ts`, `rollouts/rollouts.stateMachine.ts`, `containment/`).

**SecurityIncident:**

![Máy trạng thái SecurityIncident được cưỡng chế ở backend](diagrams/incident-states.svg)

```
received → triaging
triaging → (not_affected | not_reachable | unsupported_runtime | exploiting)
exploiting → (not_exploitable | contained_remediating)
contained_remediating → (rolling_out | awaiting_approval | pr_opened | escalated)
rolling_out → contained_remediating          [canary passed → publish; rolled_back/aborted → hook escalate ngay]
awaiting_approval → (pr_opened | escalated)
pr_opened → (resolved [mọi PR merged] | escalated [PR đóng không merge])
escalated → (contained_remediating [người chạy lại] | resolved [người đóng, bắt buộc lý do])
mọi trạng thái chưa kết thúc → failed | cancelled
```

`resolved` nghĩa là bản vá đã merge, **không** có nghĩa là chặn tạm đã gỡ hay production đã được vá.

**SecurityFinding:**

```
confirmed → engaging
engaging → (verified | escalated)
verified → (rolling_out | published | escalated)
rolling_out → (verified [canary passed] | reverted [canary rolled back / aborted, rồi hook chuyển escalated])
reverted → (engaging | escalated)
published → (merged | escalated)
escalated → engaging
mọi trạng thái chưa kết thúc → rejected
```

**Rollout** ([`diagrams/rollout-states.svg`](diagrams/rollout-states.svg)): `pending → starting → canary → passed`; `starting | canary → rolled_back`; `pending | starting | canary → aborted` (người dừng). Ba trạng thái cuối đều kết thúc. Không có đường từ `rolled_back` quay lại `canary`: lần thử mới là một Rollout mới với `diffSha256` mới.

**ContainmentAction** ([`diagrams/containment-states.svg`](diagrams/containment-states.svg)):

```
pending_approval → active    [org_admin hoặc người chịu trách nhiệm duyệt; expiresAt = +7 ngày]
pending_approval → lifted    [từ chối]
pending_approval → expired   [quá hạn duyệt 24 giờ]
active → active              [org_admin gia hạn, ≤ 7 ngày kể từ lúc gia hạn]
active → lifted              [org_admin gỡ: thường cần xác nhận deploy; hoặc emergency]
active → expired             [quá expiresAt; job gỡ rule khỏi Gateway]
```

**AutonomyPolicy (`active → expired | revoked`), EngagementRound, ApprovalRequest** (`pending → approved | rejected | expired`, `approved → consumed`): giữ như v5.

---

## 6. Kiến trúc Kỹ thuật

### 6.1 Tổng thể

![Kiến trúc tổng thể ba miền của AntFlow v6.3](diagrams/architecture.svg)

![Luồng tác chiến đầu-cuối qua ba mặt phẳng tin cậy của AntFlow v6.3](diagrams/v63-end-to-end-workflow.svg)

Sơ đồ tuần tự chi tiết của Gateway, chặn tạm, canary và hội tụ tín hiệu P4 / War Room nằm thêm ở [`diagrams/p3-shield.md`](diagrams/p3-shield.md) và [`diagrams/p4-completion.md`](diagrams/p4-completion.md); cẩm nang giải mã kỹ thuật từ A–Z nằm ở [`SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md).

- **Control plane (Fastify):** Incident pipeline, Arbiter / Cổng tin cậy, ChangeClassifier (theo `sourceRoots`), **Fleet Knowledge Graph & Projection Service**, **Fleet Coordination Service**, **Rollout Controller**, Publisher, Containment, Notification outbox, PR status poller, **OSV Watchdog**, **Audit Scheduler**, và **Flow C Anomaly Job**.
- **Agent (AI SDK `generateText` + ACI Tools + Skill Packs + Read-Only MCP):** khám phá ngữ nghĩa sâu toàn repo, chạy thử nghiệm trong sandbox, ghi worktree riêng của finding (Blue). Không bao giờ chạm Gateway, deploy, git remote, hay đọc lại kênh War Room Chat.
- **Sandbox Docker `--network=none`:** exploit, biến thể, test, Cổng tin cậy.
- **Shield Gateway (Fastify riêng ở `:4330`, cùng process backend):** ghi traffic, áp rule chặn đã duyệt, **chia traffic stable/candidate** (sticky theo principal có salt, probe token HMAC). Chỉ điều khiển được qua `GatewayControl` trong process (route, rule đang bật, trọng số candidate, chỉ số theo bản), không có endpoint điều khiển mở ra ngoài.
- **Môi trường staging (`DeploymentPort.local_docker`):** `stable` và `candidate` chạy trên `127.0.0.1` *(lộ trình microservices: mở rộng lên cụm multi-container staging phản ánh đúng topology liên dịch vụ)*.

### 6.2 Backend — module & file (`backend/src/` sau chuẩn hóa cấu trúc phẳng)

| Đường dẫn (`backend/src/...`) | Trách nhiệm | Trạng thái |
| :--- | :--- | :--- |
| `incidents/` (`pipeline/01..06`, `incidentPipeline.ts`) | Aggregate Incident/Finding, state machine (có `rolling_out`), orchestrator 7 bước, chỉ số M1/M2/M3/M6 | Đã build (P1–P3) |
| `policies/` | **AutonomyPolicy** (mở rộng RemediationPolicy: mức 2, `protectedPaths`, canary) | Đã build (P3) |
| `rollouts/` (`deployment/`, `rolloutTicker.ts`) | `rolloutGuard`, `rolloutEvaluator` (hàm thuần), `rolloutController`, `DeploymentPort.local_docker` (`127.0.0.1`) | Đã build (P3) |
| `containment/` (`signature.ts`, `containmentReview.ts`, `containmentJob.ts`) | Chặn tạm luôn cần duyệt, `signature.ts` sinh `block_signature` tất định (mở rộng `CLASS_PATTERNS.injection` cho các directive đầu độc `OWASP MCP03` với `0%` FP trên mẫu hợp lệ, đồng thời giữ `SignatureUnavailableError` cho `auth_bypass`), `Containment Officer` review tỷ lệ chặn nhầm 500 request hợp lệ (`lifecycle_json.$.review`), gia hạn, xác nhận deploy, gỡ, hết hạn | Đã build (P3 + **PR #11** + **PR #19**) |
| `monitoring/` | `trafficMonitor`, `anomalyHeuristics.ts`, `anomaly.job.ts`, `triage.ts`, `hunt.ts`, `requestExcerpt.ts`, `telemetry.service.ts` & `telemetry.schemas.ts` (read-only org-scoped SOC Command & Telemetry aggregation) | Đã build (P3 + **PR #11** + **PR #12**) |
| `gateway/` | Shield Gateway `:4330` trong process, `ruleEngine.ts`, `trafficSplit.ts` (sticky + probe token HMAC), `piiMasker.ts` | Đã build (P3) |
| `engine/code-graph/` | Whole-repo `Security Graphify` (TS Compiler + Python `ast` + `GUARDED_BY` trên `preHandler`/`onRequest`, phân loại sink đột biến store chính xác & cặp `sharedStateContention` trong `extractTs.ts`, loại trừ stdlib/`src` & khớp chặt `.raw(` trong `extractPy.ts`, hỗ trợ `sourceRoots`), **Multi-Repo `FleetKnowledgeGraph`** (`fleetGraph.ts`, `fleetGraph.service.ts`, `envResolver.ts` giải `${process.env.VAR ?? 'fallback'}` & `${os.getenv('VAR', 'fallback')}`, cắt placeholder host `${...}`, cưỡng chế `targetServiceId` và khử trùng lặp `static_ast` trên `declared` link) cùng **L2 Lens Projection & Code Peek** (`graphProjection.ts`: 4 lenses `<= 150` nút giữ kênh `consumes_from` `Kafka`/`MQ` đầu vào trong `attack_surface`, `extractContainedCodeSnippet` `<= 25` dòng) | Đã build & merge (**PR #6** `227fe37` + **PR #9** `eb6e097` + **PR #19**) |
| `targets/` | Quản lý đăng ký & vòng đời đa repo: `targetRegistry.ts` (`GIT_SAFE_ARGS`, `assertRepoRefIsNotInternal`, `loadTargetManifest`), `targets.repository.ts` (`inspectDeboardSafety` kiểm tra rollout/containment/audit/incident đang chạy & `deboardTarget` transactional thu hồi policy), và `targetOnboarding.service.ts` (`catalog` / `git_clone` / `manifest_init`, `.antflow-managed.json`, `resync`, dọn worktree theo finding) | Đã build (**PR #16**) |
| `fleet/` | **Multi-Department Workforce & Peer Negotiation** (`fleetCoordination.service.ts`: `Fleet Command` + phòng ban 8 worker theo từng repo làm giàu `displayName`/`language` từ `targetsRepo.listByOrg`, điều phối CVE liên dịch vụ, luồng đàm phán có `SecretRedactor` và `removeDepartmentState` dọn state khi deboard target) | Đã build & merge (**PR #8** — `b3c9d07` + **PR #16**) |
| `audits/` | **Flow B Code Audit** theo yêu cầu & theo lịch (`audits.service.ts`, `audits.repository.ts`, `auditScheduler.job.ts` lúc `02:00` giờ server) | Đã build & merge (**PR #11** — `bc4c60b`) |
| `engine/adversarial/` | `exploitSubject.ts`, `exploitPhase.ts`, `engagementLoop.ts` (Red ↔ Blue ≤ 3 vòng mỗi lần chạy, trần 12 vòng/finding qua rerun), `pttAttackTree.ts`, `counterexampleRegistry.ts`, `arbiter.ts`, `trustGate.ts` (G1–G7 + `checkPatchAntiShortcuts`), `gatekeeperReview.ts`, `remediation/{dependencyUpgrade,changeClassifier,contextPack}.ts`, `variants/` (`fintechMutators.ts`) | Đã build (P2 + **PR #6, #11, #18**) |
| `engine/runtime/` | `agentHarness.ts` (`runWorkerLoop` Hybrid-FSM cho cả 8 worker), `dockerSandbox.ts` (`--network=none`), `tools.ts` (ACI IAM-gated tools: `query_code_graph` gồm `fleet_*`/`symbol_skeleton`/`sibling_handlers`, `edit_file_block`, `sandbox_http_probe`, `git apply --recount`), `skills/*/SKILL.md`; mở rộng `targetImageBuilder.ts` dựng ảnh theo lockfile (**[Đã chốt thiết kế]**) | Đã build (**PR #18**) + mở rộng Git-Native Runner |
| `engine/audit-dag/` & `engine/bench/` | `dagExecutor.ts` (`runReconPhase` cho Luồng B); `badPatchBench.ts` + `bad-patches/`; `bench/ab-v2/` (Paired A/B Benchmark trên 4 bộ học thuật) | Đã build (**PR #11 + PR #18**) |
| `intel/` | OSV ingest & 1-click lookup, `osvClient.ts`, `contextualRisk.ts` (`0`-token Zero-Leakage system-impact scorer), `osvWatchdog.job.ts` (lọc `dev_only`/`uncalled`, xếp hạng `systemImpactScore DESC`, hàng đợi `queued_by_impact`, khôi phục `lastTick` từ DB), `threatWatchdog.service.ts` (Radar 2 elevation), `lockfile.ts` (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt`, `composer.lock`, `gradle.lockfile`, `pom.xml` + `traceDirectImporters` BFS) | Đã build (P1 + **PR #11** + **PR #21** + `feat/contextual-watchdog-v2`) |
| `integrations/{github,llm}/` & `notifications/` | Draft PR Publisher + `prStatusPoller`, Bedrock `modelRegistry` + `costRecorder`, transactional `outboxDispatcher` (`in_app` + `slackChannel.ts` qua `boundedFetch`) | Đã build (P1 + **PR #11**) |
| `api/v1/security/*.routes.ts` | Các cụm route bảo mật tách theo miền (`incidents`, `targets-intel`, `defense-rollouts`, `governance`, `bench-demo`, `audits`, `fleet-graph`, `fleet-coordination`) | Đã build (`55a6b20` + **PR #6, #8, #9, #11**) |

### 6.3 `antflow.target.json` (bổ sung v6.2–v6.3)

```typescript
// Giữ các trường v5 (targetId, displayName, repoRef, baseBranch, runtime, defaultSkillPacks,
// githubRepo, dependencyManifests, offlinePackageCache, production, notificationRoutes).
sourceRoots: z.array(z.string().trim().min(1)).default(['.']), // thư mục mã nguồn hợp lệ của repo (hỗ trợ monorepo/FastAPI/Go mà không ép cứng 'src/')
dependencyManifests: z.array(z.object({
  ecosystem: z.enum(['npm', 'pypi', 'maven', 'packagist']),
  lockfilePath: z.string(),
})).default([]),
topology: z.object({                         // khai báo kênh liên dịch vụ (PR #6 — bổ trợ cho static AST)
  produces: z.array(z.object({
    protocol: z.enum(['http', 'kafka', 'mq', 'grpc', 'redis', 'shared_db']),
    name: z.string().trim().min(1),
    envVar: z.string().trim().min(1).optional(),
    targetServiceId: z.string().trim().min(1).optional(),
  })).default([]),
  consumes: z.array(z.object({
    protocol: z.enum(['http', 'kafka', 'mq', 'grpc', 'redis', 'shared_db']),
    name: z.string().trim().min(1),
    envVar: z.string().trim().min(1).optional(),
    targetServiceId: z.string().trim().min(1).optional(),
  })).default([]),
}).optional(),
auditSchedule: z.enum(['off', 'nightly_diff', 'weekly_full']).default('off'), // cấu hình lịch Luồng B (PR #11; ghi đè được qua POST /targets/:id/audit-schedule)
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

### 6.4 REST API `/api/v1/security/*`

Giữ các route v5. Đã hoàn thiện xuyên suốt P2–P4 & các PR #6, #8, #9, #11 (danh sách đầy đủ ở `backend/README.md`):

| Method & Path                                                                               | Mục đích                                                                     |
| :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------ |
| `GET /targets/catalog`, `POST /targets/onboard` | Liệt kê catalog mẫu trên đĩa kèm `source` & `registered` (đồng thời `GET /targets` giữ `availableManifests` của PR #15); onboard đa chế độ (`catalog` / `git_clone` / `manifest_init`, `org_admin`, `201 Created`) và rebuild tức thì `FleetKnowledgeGraph` + tóm tắt phòng ban 8 worker (**[Đã build — PR #16]**, giữ `POST /targets` tương thích ngược) |
| `POST /targets/:id/resync` | Nạp lại `antflow.target.json` (tùy chọn `{ pullRemote?: boolean }` kéo nhánh mới với `git fetch --depth 1` + `git reset --hard FETCH_HEAD` cho `git_clone`), cập nhật DB và rebuild `FleetKnowledgeGraph` (`org_admin`) |
| `GET /targets/:id/deboard-check`, `DELETE /targets/:id` | Kiểm tra blockers (`activeRollouts`, `activeContainments`, `runningAudits`, `inFlightIncidents`) và tác động xóa target; `DELETE` trả `409 Conflict` nếu còn blocker, tự thu hồi `remediation_policies` đang `active`, giữ lịch sử incident và chỉ xóa workspace có `.antflow-managed.json` khi không org nào khác dùng (`org_admin`) |
| `GET/POST /policies/autonomy`, `POST /policies/autonomy/:id/revoke`                     | Autonomy Policy (`/policies/remediation` vẫn là alias)                      |
| `GET /incidents/:id/containment`, `GET /containment/pending`                            | Chặn tạm của incident; danh sách chờ duyệt                                |
| `POST /containment/:id/decision`                                                          | Duyệt / từ chối chặn tạm (`org_admin` hoặc người chịu trách nhiệm) |
| `POST /containment/:id/renew`, `/deployment`, `/lift`                                 | Gia hạn, xác nhận deploy, gỡ (`org_admin`)                                |
| `GET /incidents/:id/rollouts`, `GET /rollouts/:id`                                      | Trạng thái rollout + chỉ số từng nấc                                      |
| `POST /rollouts/:id/abort`, `POST /rollouts/:id/rollback`                               | Nút của con người (`org_admin`)                                           |
| `GET /targets/:id/deployment`, `POST /targets/:id/deployment/start`                     | Trạng thái và khởi động replica staging (`org_admin`)                   |
| `GET /incidents/:id/metrics`, `GET /monitoring/traffic`, `GET /monitoring/detections` | M1/M2/M3/M6; traffic và detection của Gateway                                 |
| `GET /telemetry/dashboard?window=...&targetId=...` | Tổng hợp telemetry read-only theo `orgId` cho SOC Dashboard (`M1–M8`, chuỗi traffic + mốc sự kiện, phễu 3 nguồn, phòng thủ đang bật, chi phí 8 agent, `liveFeed` qua `SecretRedactor`, cùng `recentOperations` gồm tiến độ & `workerSlugs`) (**[Đã build — PR #12]**) |
| `GET /incidents/:id` *(gồm `trustReport`)* | Chi tiết Incident kèm kết quả Cổng tin cậy (`G1–G7`), phân loại thay đổi và nhận xét tham vấn của `Security Gatekeeper` *(đã gộp endpoint `/trust-report` riêng vào đây ở PR #20)* |
| `POST /bench/bad-patches/run`, `GET /bench/bad-patches/latest`                          | Chạy và xem Bad Patch Bench                                                   |
| `GET /incidents/:id/cost`                                                                 | Chi phí theo vai                                                               |
| `GET /fleet-graph`, `POST /fleet-graph/query`, `POST /fleet-graph/dispatch-plan`          | Đồ thị tri thức đa repo L1 theo `orgId`, truy vấn CVE liên dịch vụ và kế hoạch điều phối (**[Đã build — PR #6]**) |
| `GET /targets/:id/code-graph`, `GET /targets/:id/code-snippet`                            | Chiếu đồ thị an ninh nội vi L2 qua **4 Security Lenses** (`<= 150` nút, gắn trạng thái Shield & blast radius của `incidentId`) và xem trước tối đa `25` dòng code chỉ đọc đã redact (**[Đã build — PR #9]**) |
| `GET /fleet/departments`, `GET /fleet/incidents`, `POST /fleet/incidents/dispatch`, `POST /fleet/incidents/:id/negotiate` | Danh sách phòng ban 8 worker theo từng target + `Fleet Command`, điều phối sự cố liên dịch vụ và kênh thương lượng ngang hàng có kiểm tra thành viên & redact (**[Đã build — PR #8]**) |
| `POST /audits`, `GET /audits`, `GET /audits/:id`                                          | Khởi chạy và theo dõi phiên Code Audit theo yêu cầu (`org_admin`, **[Đã build — PR #11]**) |
| `GET/POST /targets/:id/audit-schedule`                                                    | Xem và cấu hình lịch audit theo target (`off`/`nightly_diff`/`weekly_full`, **[Đã build — PR #11]**) |
| `GET /monitoring/anomalies`, `POST /monitoring/anomalies/:id/retriage`, `GET /runtime-status`, `POST /watchdog/poll` | Danh sách cụm bất thường Luồng C, kích hoạt Re-triage thủ công (`org_admin`, backoff `120s` khi lỗi tạm thời), trạng thái subsystem (kèm `demoEnabled`, không lộ secret), trigger poll OSV (tùy chọn `{ targetIds }`, `org_admin`) |
| `POST /advisories/lookup`, `GET /advisories`, `GET /watchdog/coverage`, `GET /watchdog/history` | Tra cứu 1 chạm CVE/GHSA từ OSV (`org_admin`), danh sách advisory kèm `maxSystemImpactLevel`/`assessments`, độ phủ lockfile `prod`/`dev` từng target, lịch sử `watchdog_poll_runs` (**[Đã build — `feat/contextual-watchdog-v2`]**) |
| `POST /demo/canary-scenarios/:name/run`                                                   | Chỉ khi `ANTFLOW_DEMO=1`: kịch bản "bản vá chậm" để thấy rollback    |

### 6.5 Hợp đồng dữ liệu mới (Zod, rút gọn)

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
  // Không còn confirmWindowMinutes / containment playbook (cột cũ của 0011 để trống, không dùng)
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
  status: z.enum(['pending', 'starting', 'canary', 'passed', 'rolled_back', 'aborted']),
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
});

const CostRecordSchema = z.object({
  incidentId: z.string(), role: z.string(), modelId: z.string(),
  inputTokens: z.number().int(), outputTokens: z.number().int(), estimatedUsd: z.number(),
  sandboxRuns: z.number().int(), sandboxMs: z.number().int(),
});
```

Các schema v5 (`AdvisoryDigest`, `ExposureReport`, `FrozenImpactOracle`, `RemediationPlan`, `EngagementRound`, `DetectionRule`) giữ nguyên. `ContainmentAction` thêm `status: pending_approval | active | lifted | expired`, `approvalRequestId`, và vòng đời (`deployment`, `history`: activated, renewed, deployment_confirmed, lifted, expired, rejected). `ecosystem` mở rộng thêm `maven`, `packagist` (parser là P4).

### 6.6 SQLite: lược đồ chuẩn hóa (`0001_baseline.sql`)

- Toàn bộ 15 tệp migration lịch sử (`0001`..`0015`) đã được gộp gọn vào **`db/migrations/0001_baseline.sql`** (`36` bảng có `orgId`, loại bỏ các bảng/cột không còn sử dụng như `evaluations`, `variant_results`, `confirm_window_minutes`, `containment_actions_json`) kèm bộ nâng cấp tự động trong một giao dịch **`db/legacyUpgrade.ts`** (**[Đã build — PR #20]**). Các migration bổ sung sau baseline: `0002_target_cicd_config.sql` (CI/CD `pipeline_yaml` & vaulted `.env`), `0003_watchdog_intel.sql` (`watchdog_configs`, `threat_bulletins`, `threat_hunt_runs`), và `0004_watchdog_contextual.sql` (`watchdog_poll_runs`, `watchdog_advisory_assessments` — **migration kế tiếp là `0005`**).
- Các bảng trọng tâm của `v6.x`: `trust_reports` (gồm `advisory_review_json`), `cost_records`, `bench_runs`, `rollouts`, `rollout_steps`, `containment_actions` (`lifecycle_json`), `detection_rules`, `traffic_events` (`request_excerpt`), `audit_runs`, `anomaly_clusters`, `security_targets` (`audit_schedule`), `notification_outbox` (`dedupe_key`).

### 6.7 Sự kiện SSE mới

Đã có: `DEPENDENCY_UPGRADE_ATTEMPTED`, `TRUST_GATE_RESULT`, `CHANGE_CLASSIFIED`, `ROUND_HELD`, `ROUND_BYPASSED`, `ROLLOUT_STARTED`, `ROLLOUT_STEP_PASSED`, `ROLLOUT_PASSED`, `ROLLOUT_ROLLED_BACK`, `CONTAINMENT_ACTIVATED`, `CONTAINMENT_LIFTED`, `CONTAINMENT_EXPIRED`, `DRAFT_PR_AUTO_OPENED`, `INCIDENT_RESOLVED`, `AGENT_THINKING_STARTED` / `_FINISHED`, `AGENT_ATTEMPT_TRACE`, `REMEDIATION_PLAN_READY` (phục vụ Văn phòng 3D & **SOC War Room Group Chat**), `COST_RECORDED`. Bỏ nhóm `PROVISIONAL_FIX_*` của v6.0.

### 6.8 Frontend [Đã chốt danh sách giữ / xoá]

**Giữ và làm trung tâm:**

| Màn hình                              | Nội dung                                                                                                                                                                                                                              |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Target Product & Ground Truth** (`product/`) | **Cầu nối Sản phẩm Fintech & Đáp án Công khai** (**[Đã chốt thiết kế — xem [`references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md)]**): hiển thị kiến trúc 3 microservices thanh toán đang chạy trên Azure Container Apps sau Shield Gateway, bàn bấm thử trực tiếp **Giao dịch thanh toán hợp lệ vs. Kịch bản lừa đảo** xuyên qua `/t/:orgId/:targetId/*`, và **Bảng Đáp án Công khai** (lỗi thật + bẫy decoy) tự động đối chiếu trạng thái phát hiện / Khiên / Draft PR trên GitHub public |
| **1-Click Live Walkthrough** (`walkthrough/` + `AppShell`) | **Nút `Walkthrough` nổi bật trên thanh công cụ & Lớp phủ Spotlight 5 Chương** (**[Đã chốt thiết kế]**): ấn 1 nút tự động chuẩn bị phiên sạch (bảo toàn Ca mẫu đối chứng), dẫn người mới/BGK đi từ Tab `Product` → `Signal Sources` → `Fleet Graph & 3D Office / War Room` → `Incident Command` → `Approvals` (bật Khiên thật & mở xem Draft PR trên GitHub public) → `Overview` theo sự kiện `SSE` thời gian thực; luôn có nút chuyển nhanh sang **Ca mẫu hoàn tất (`0s` chờ)** hoặc **Video Clip** |
| **Incident Command**              | 4 khối v5 + hiển thị `Signal & Hypothesis` (`affectedFiles`, `entrypoints`) + `Historical Hunt` (`First seen · Last seen`) + nút nhảy thông minh `Inspect Graph` (**PR #9 + PR #11**) + **đồng hồ cửa sổ phơi nhiễm** + **Trust Report** (`G1–G7` + nhận xét `Security Gatekeeper`) + tab "Containment & Canary" + chi phí |
| **Incidents List**                | Lọc theo nguồn A (`cve`) / B (`audit`) / C (`runtime`), trạng thái, target                                                                                                                                                        |
| **Fleet Knowledge Graph** (`fleet/`) | Điều hướng **2 tầng**: **L1** bản đồ liên kết đa repo (`HTTP`, `Kafka`, `MQ`, `gRPC`) + tra cứu bán kính CVE / `Dispatch Plan` (**[Đã build — PR #6]**), tích hợp điều phối sự cố đa phòng ban & luồng thương lượng ngang hàng có cô lập bản nháp theo từng `incident.id` (`fleetCoordinationApi`, **[Đã build — PR #8 & PR #9]**); **L2** đồ thị nội vi qua **4 Security Lenses** + bố cục Barycenter 5 cột + Slide-Over `GraphInspectorRail` xem tối đa `25` dòng code chỉ đọc đã redact (**[Đã build — PR #9]**, xem Mục 6.10 & [`references/knowledge_graph_ui_spec.md`](references/knowledge_graph_ui_spec.md)) |
| **Nguồn tín hiệu** (`watchdog/`) | Trung tâm điều phối Watchdog (`Floating Capsule Islands`): `WatchdogCoverageStrip` (3 luồng canh gác, `prod`/`dev` packages, `Scan Target`, lịch sử `Recent OSV Poll Runs`), Dual-Radar Control Center, tra cứu nhanh **1-Click CVE / GHSA ID Lookup** + Target Pills (JSON thô thu gọn trong mục nâng cao), `AdvisoryExplorerPanel` đối chiếu song song `CVE` vs `System Impact` + bộ lọc `Actionable`/`Queued`/`Uncalled`/`Dev / Build Only`, `AuditRunPanel` chọn lại lịch sử 10 đợt Code Audit, và `GatewayMonitorPanel` kèm AI triage rationale + nút `Re-triage` (`org_admin`, tự ẩn nút demo khi `ANTFLOW_DEMO=0`) (**[Đã build — PR #11 + PR #21 + `feat/contextual-watchdog-v2`]**) |
| **Policies**                      | Autonomy Policy (mức 2, `protectedPaths`, ngưỡng canary)                                                                                                                                                                          |
| **Approvals**                     | Duyệt mở Draft PR (khi không có policy) + "Containment Requests" hiển thị kèm tỷ lệ chặn nhầm (`FP / 500 legit`) và lý giải của `Containment Officer` (**[Đã build — P3 + PR #11]**)                                    |
| **SOC Dashboard** (`overview/`) | **Monochrome Zinc Bento SOC Command & Telemetry Dashboard** (`Dashboard`, `Gateway & Canary`, `Workforce & Trust`) lọc theo `15m/1h/24h/7d/30d` & `targetId`: giao diện Bento 4 hàng trên nền Zinc (`#09090b`/`#111114`/`#17171b`) gồm `HeroWelcomeBanner` (trạng thái 4 subsystem), `HeroKpiStrip` (4 thẻ chỉ số **`M1–M8`** kèm sparkline SVG, hiển thị `—` trung thực khi chưa đo), `GatewayTrafficChart` (biểu đồ Spline Area SVG kèm tooltip nổi và mốc sự kiện chặn tạm/canary/rollback) + `PriorityActionQueue` (hàng đợi ưu tiên), `RecentOperationsTable` (tiến độ `progressPct` & avatar đội agent tham gia) + `PipelineFunnelPanel` (phễu lọc nhiễu 3 nguồn tín hiệu); cùng 2 view `Gateway & Canary` (`GatewayRuntimeTab`) và `Workforce & Trust` (`WorkforceCostPanel`, `TrustBenchPanel` G1–G7 & Bad Patch Bench, `LiveTelemetryFeed`) (**[Đã build — PR #12]**) |
| **Đội phản ứng** (`workforce/`) | Thay trang Digital Workers: 8 agent cố định, model, IAM (chỉ siết), người chịu trách nhiệm, suspend                                                                                                                          |
| **Repositories & Departments** (`repositories/`) | Hub quản lý vòng đời đa repo (**[Đã build — PR #16 + PR #26]**): `RepositoriesPage` (hiển thị nguồn `fixture` / `git_clone` / `custom_manifest`, ngôn ngữ, `graphStats`, lịch audit, nút `Resync`, nhảy tới L2 Graph hoặc đúng tòa giai đoạn trên 3D Campus qua `antflow:office-focus-dept`), `OnboardRepositoryModal` (pipeline CI/CD `git_clone` + `pipeline.yaml` + Vault `.env`, phát sự kiện `antflow:sandbox-preparing` điều hướng Blue Team tới `6. Docker Station`), `RemoveRepositoryModal` (căn giữa qua Portal, kiểm tra `deboard-check`, liệt kê blocker nếu bị chặn và bắt xác nhận gõ `targetId`), cùng lối vào nhanh tại `FleetGraphPage`, `VirtualOfficePage` / `OfficeRosterPanel` (`antflow:open-repo-onboarding`) và `NewSecurityAuditModal` |
| **Văn phòng 3D & SOC War Room** (`office/`) | **Khuôn viên Công ty 3D `3×3` theo Giai đoạn Quy trình** (`CampusViewport3D` + `simulation/campusLayout.ts` + `scene/buildWorkflowCampusScene.ts` + bộ thư viện 3D dùng chung `scene/shared/*` + 9 trình dựng phòng chuyên biệt `scene/rooms/*` + lưới đi bộ liên thông `createCampusWalkableGrid` `160×128` + `buildWorkflowStagePlan` điều phối **đúng 8 Chibi vật lý duy nhất** đi bộ xuyên cầu qua `Central Lounge` & `8` tòa quy trình mà không cần `Holo-Relay`, tông Titanium-Zinc `NoToneMapping`, thanh rail danh sách 8 Chibi `OfficeRosterPanel` dùng chung với `AppShell` rail chuẩn GPU `clip-path: inset(...)` + `uiMotionGate` — **[Đã build — `feat/3d-workflow-campus`, kế thừa PR #10 / #16 / #27]**) + cửa sổ nổi bên phải `SOC War Room Group Chat` kiểu Telegram chiếu một chiều (`WarRoomChatPanel` — **[Đã build — PR #11]**, xem Mục 6.9) |
| **Settings / Admin**              | LLM, GitHub, kênh thông báo, và bảng `Runtime Subsystems` hiển thị trạng thái Watchdog / Anomaly / Audit Scheduler / Gateway / Sandbox / Slack không lộ secret (**[Đã build — PR #11]**)                                   |
| **Landing Scrollytelling** (`landing/`) | Mặt tiền công khai **Apple / Linear Keynote Scrollytelling 5-Act Song ngữ (`EN \| VI`)** (**[Đã build — PR #13 + `feat/landing-scrollytelling`]**): `LandingHeaderBar` (`EN \| VI`, stepper 5 hồi `01..05`, thanh tiến trình GPU `scaleX` làm mượt `rAF`), Hồi 0 `HeroSection` (parallax `rAF`) + `HologramAntMascot3D` + `PrismaticWaveBackground`, Hồi 1 `StickyStoryChapter` (`max-w-[108rem]`) + `SignalGraphStage` (bố cục Cinema `16:10` phóng lớn `1,000 -> 1` Triage Pipeline / `0 Tokens` Fleet Graph / `100% Proven` Sandbox `1204×752 px` ở `1080p` với crossfade chồng lớp `.keynote-stack`/`.keynote-stack-item` + thanh trượt `.keynote-pill-glider`), Hồi 2 `LandingOfficeStage` Sàn 3D toàn cảnh thông thoáng phủ `.keynote-3d-feather` (`scrollPassthrough`, `horizontalBiasRatio` & làm mượt camera hàm mũ `1 - Math.exp(-delta * 5.2)`, thanh đáy Dynamic Island duy nhất dùng `.keynote-pill-glider` + `.keynote-h-stack-item` + dock 8 chibi), Hồi 3 `ShieldTrustStage` (Defense Stage `useAnimatedInt` `100% -> 0%`, 3 kịch bản liên repo, `Simulate Attack`, dải 7 khóa `G1–G7` nối tiếp `idx * 35ms` & footer chiều cao cố định `Draft PR #148`), và Hồi 4 `HolographicTeamGrid` (dải 8 chibi + 1 thẻ Spotlight trượt ngang `.keynote-h-stack-item` nhảy mượt về đúng bàn 3D ở Hồi 2 + Finale CTA căn giữa) trên nền kính mờ trung tính không gradient (`.landing-glass`) |

**Xoá hẳn khỏi codebase [Đã chốt; đã làm ở P1.5]** (v5 vẫn còn trong lịch sử git):

- `features/workforce/CreateWorkerModal.tsx`, `CreateTeamModal.tsx` và luồng template (`/workers/templates`), mục "Your Teams" trên sidebar.
- `features/canvas/` và chế độ Build/Run gắn với canvas.
- `features/sessions/` (trừ `NewSecurityAuditModal.tsx`: **chuyển** sang trang Nguồn tín hiệu vì đây là lối vào Luồng B), `features/assignments/`, `features/deliverables/` (PR hiển thị trong Incident Command).
- Phần store tương ứng trong `useWorkforceStore.ts`, seed demo của các phần trên, contract/IPC chỉ phục vụ chúng.
- Backend: route tạo worker tùy ý và template. **Giữ** bảng/repository/service worker, JD, grant, `listEffectiveByWorker()` vì đội cố định chạy trên đó.

**Điều kiện trước khi xoá:** commit toàn bộ thay đổi đang dở để có thể checkout lại; xoá trong một commit riêng; `typecheck`, `lint`, `test`, `build` của cả hai project phải xanh sau khi xoá.

### 6.9 Văn phòng 3D (Khuôn viên Công ty 3×3 theo Giai đoạn Quy trình) & SOC War Room Group Chat [Đã chốt & Đã build — PR #10 + PR #11 + `feat/3d-workflow-campus`]

Để chủ đề *Imagine the Future Workspace (Human-Centered · AI-Powered)* phản ánh trực quan từng bước vận hành của đội phản ứng an ninh mạng, Văn phòng 3D hợp nhất toàn bộ hoạt động lên **Khuôn viên Công ty 3D `3×3` cố định** (`CampusViewport3D.tsx`) gồm `Central Lounge` và `8` tòa nhà giai đoạn quy trình nối liền bằng cầu đi bộ, kết hợp trực tiếp với **cửa sổ nổi bên phải `SOC War Room Group Chat` kiểu Telegram (`WarRoomChatPanel.tsx`)** hiển thị rõ mạch suy luận, bàn giao và phản biện giữa các Digital Worker theo từng incident.

![Văn phòng SOC 3D và War Room Group Chat với biên chiếu sự kiện một chiều](diagrams/soc-war-room-chat.svg)

#### A. Khuôn viên Công ty 3D `3×3` theo Giai đoạn Quy trình (`Central Lounge` + 8 Tòa Chuyên trách — `feat/3d-workflow-campus`, kế thừa PR #10 / #16 / #27)

- **Mặt bằng `3×3` cố định & 9 phân khu kiến trúc (`simulation/campusLayout.ts` + `scene/buildWorkflowCampusScene.ts`):** Tâm `(0, 0)` là **`Central Lounge`** (ghế sofa chữ L, máy game thùng arcade, bàn bóng bàn, quầy pha chế espresso, máy bán nước tự động — nơi đội nghỉ ngơi khi rảnh), bao quanh bởi **8 tòa nhà giai đoạn quy trình** ở bước lưới `X ∈ {-28, 0, 28}`, `Z ∈ {-23, 0, 23}` nối bằng `12` cây cầu lát đá rộng `3.2u` và cửa mở `3.6u`:
  1. **`1. Threat Radar Tower` `(-28, -23)`:** trạm anten chảo xoay trên mái, cột thu phát tín hiệu và bảng theo dõi CVE/OSV/Runtime Anomaly.
  2. **`2. Briefing & Triage Room` `(0, -23)`:** bàn họp chữ U 10 ghế, màn chiếu nhận định lỗ hổng và bảng phân việc Kanban 3 cột.
  3. **`3. Knowledge Graph Lab` `(28, -23)`:** cụm cầu nút-cạnh ba chiều `L1/L2` lơ lửng xoay giữa phòng và các bàn phân tích đồ thị `CPG` / `APIGraph`.
  4. **`4. Shield Gateway Post` `(-28, 0)`:** cổng vòm an ninh hai trụ đèn xanh/đỏ, tường lọc lưu lượng `block_signature` và trạm trực canary/rollback.
  5. **`5. Engineering Coding Bay` `(28, 0)`:** cụm bàn lập trình đôi màn hình kép, bảng nhánh worktree Git cô lập theo từng finding.
  6. **`6. Docker & Server Station` `(-28, 23)`:** cặp pod container vách sóng xanh cyan/indigo, hàng rào cách ly mạng `--network=none`, cột đèn tiến độ build ảnh sandbox và dãy tủ rack 42U chớp LED.
  7. **`7. Red vs Blue Arena` `(0, 23)`:** sân đấu chia đôi hai nửa Đỏ (`Rose` — cứ điểm tấn công Red Team) và Xanh (`Emerald` — cứ điểm phòng thủ Blue Team), ở chính giữa là **Bục Trọng tài nâng cao (`y = 0.28u`)** với tinh thể Oracle xoay lơ lửng dành cho `Verification Arbiter` và `Security Gatekeeper` cùng bảng điểm `G1–G7` treo tường bắc.
  8. **`8. Approval & Release Hub` `(28, 23)`:** bàn ký duyệt con người, cổng vòm `GitHub Draft PR Gate` và tủ hồ sơ tuân thủ `TT 77/2025/TT-NHNN`.
- **Hệ Primitives 3D dùng chung & Tông Titanium-Zinc (`scene/shared/{resourceTracker,paletteAndTextures,roomShell,furniturePrimitives}.ts`):** Chuẩn hóa quản lý bộ nhớ GPU (`ResourceTracker`), vật liệu `MeshToonMaterial` bậc sáng `[168, 218, 255]` dưới `THREE.NoToneMapping` và texture pixel `NearestFilter` không rò màu cobalt cấm; 9 phòng được tách mô-đun sạch trong `scene/rooms/*`.
- **Bất biến `1 Worker = 1 Chibi vật lý duy nhất` & Lưới đi bộ A* liên thông (`floorPlan.ts`, `pathfinding.ts`, `walk/movement.ts`, `characterAdapter.ts`):** Toàn tổ chức luôn chỉ có **đúng 8 Digital Workers vật lý** trong một `OfficeAgentManager` duy nhất (loại bỏ hoàn toàn việc dựng phòng theo số lượng repo và bỏ bóng chiếu `Holo-Relay`). Khi có sự kiện từ `useIncidentActivity.ts` (luồng SSE sự cố, `AuditRun` đang quét, `Watchdog` `inFlight`, hoặc sự kiện `antflow:sandbox-preparing` khi build sandbox), `incidentActivity.ts` và `buildWorkflowStagePlan` định tuyến từng chuyên gia đi bộ thực sự qua cầu A* trên lưới `160×128` (`createCampusWalkableGrid`), giữ lực tách an toàn trên cầu hẹp và nội suy mượt cao độ `pos.y` khi bước lên **Bục Trọng tài `y = 0.28u`** (giữ bóng đổ tiếp xúc ngay mặt bục). `OfficeRosterPanel` hợp nhất danh sách 8 chuyên gia tại `z-20`, cố định vị trí avatar Chibi (`x = 13..51px`) khi thu gọn `64px` lẫn khi trượt mở `296px` bằng `clip-path: inset(...)` đồng bộ với thanh `AppShell` (`uiMotionGate` tạm nhường WebGL `~240ms`, đọc `ResizeObserver` ngoài `requestAnimationFrame` để giữ 60–120fps).
- **Bộ chuyển cảnh 9 khu vực, Smart LOD & Mạch dẫn quang học dưới gầm cầu (`layout/campusGrid.ts`):** dùng chung một `<CampusViewport3D>` liên tục (`OrthographicCamera` + `MapControls` có damping). Thanh công cụ góc trên bên phải cho phép bay camera mượt tới `All Campus`, `Lounge` hoặc từng tòa `1..8` (hỗ trợ điều hướng xuyên trang từ `Repositories` qua `antflow:office-focus-stage` / `antflow:office-focus-dept`); người dùng kéo/zoom chuột sẽ ngắt chuyển động fly-to ngay lập tức.
- **Smart LOD & Định danh Scoped cho bảng tên nổi:**
  - Ở góc nhìn toàn cảnh (`All Campus` và `zoom < 1.35`), chỉ hiển thị nhãn mái tòa nhà và bảng tên của đúng một chibi (`scopedId`) đang được hover hoặc chọn — giữ khung cảnh thoáng, không chồng chữ.
  - Khi bay vào một tòa nhà hoặc phóng to (`zoom >= 1.35`), bảng tên toàn bộ chibi trong vùng quan sát tự động hiện đầy đủ; bấm vào bất kỳ chibi nào để focus camera và mở Inspector của worker đó.
- **Mạch dẫn quang học dưới 12 cây cầu nối:** Nối liền `Central Lounge` và 8 tòa chuyên trách dọc dưới 12 cây cầu đi bộ bằng xung sao chổi GLSL (`ShaderMaterial`), kết hợp hậu kỳ `EffectComposer` (`HalfFloatType` MSAA `samples: 4`) + `UnrealBloomPass` (ngưỡng `0.98`, CSS `1x`) + `OutputPass`. Khi có giai đoạn `active`, tốc độ xung quang học và viền sáng đầu cầu tự tăng cường theo trạng thái thật.

#### B. Cửa sổ nổi bên phải `SOC War Room Group Chat` kiểu Telegram & Chiếu Một Chiều [Đã build — PR #11]

- **Đội hình cố định:** 8 agent ở Mục 4.1, mỗi agent có bàn cố định trong phòng ban của mình. Không kéo thả, không thêm agent tùy ý. Roster đọc từ backend.
- **Cửa sổ nổi bên phải `SOC War Room Group Chat` (`WarRoomChatPanel.tsx`):**
  - Neo gọn ở góc dưới bên phải (`right-3 bottom-3`), tự động trượt mượt sang cạnh trái (`translate3d(-404px, 0, 0)`) khi người dùng mở `OfficeInspectorPanel`, hoặc thu gọn thành viên thuốc nổi khi cần quan sát toàn cảnh 3D.
  - Chuyển hóa dòng SSE `runtime_events` đã qua `SecretRedactor` thành luồng hội thoại nhóm có gom cụm tin nhắn liên tiếp cùng vai trò trong 5 phút (`groupWarRoomMessages`), kèm avatar chibi tròn, đuôi thoại SVG, thẻ trích dẫn sự cố kiểu Reply (`Inspect ↗`) và bộ lọc theo `incidentId` / `@role` / từ khóa: ví dụ *Threat Intel* đăng tóm tắt advisory → *Red Team* báo cáo `EXPLOIT_CONFIRMED` → *Containment Officer* & *Triage & Hunt* báo cáo chặn tạm + `HUNT_COMPLETED` → *Blue Team* đăng `REMEDIATION_PLAN_READY` → *Red Team* phản hồi `ROUND_BYPASSED` → *Arbiter* công bố bảng điểm `G1–G7` (`TRUST_GATE_RESULT`).
  - Mỗi tin nhắn gắn huy hiệu vai trò, model tier, thời lượng/token và liên kết bấm thẳng sang bằng chứng gốc (diff, PoC summary, Trust Report, nút duyệt Containment) trong Incident Command.
- **Luật bất biến "Chiếu Một Chiều" (One-Way Projection — chống nhiễm bẩn ngữ cảnh):**
  - War Room Group Chat là **kênh quan sát dành cho con người**, được dựng một chiều từ `runtime_events` sau khi các bước chạy đã ghi nhận sự kiện.
  - Các hàm dựng ngữ cảnh LLM ở backend (`buildRedContext`, `buildBlueContext`) **tuyệt đối không đọc lại lịch sử War Room Group Chat**. Nhờ đó, con người thấy trọn vẹn cuộc đấu trí giữa Red và Blue trên một màn hình chung, nhưng ở tầng prompt bên dưới, **Blue vẫn hoàn toàn mù trước lập luận nội bộ của Red và bộ biến thể ẩn `held_out`** (bảo toàn AC-05 và chống gian lận bản vá).
- **Hành vi 3D lấy từ sự kiện thật** (SSE `runtime_events`, `AuditRun`, `Watchdog inFlight`, `antflow:sandbox-preparing`), không phải hoạt cảnh giả:

  | Sự kiện | Hành vi trên Khuôn viên 3D & trong War Room Chat |
  | :--- | :--- |
  | Không có incident mở | **Rảnh tại `Central Lounge` (`(0, 0)`)**: cả 8 Chibi đi dạo, ngồi sofa L, chơi arcade/bóng bàn, uống espresso; War Room trực ca yên tĩnh |
  | `ADVISORY_RECEIVED` / `WATCHDOG_POLL` / `RUNTIME_DETECTION` | `Threat Intel` & `Triage & Hunt` di chuyển tới **`1. Threat Radar Tower`** bật cảnh báo radar và mở thread sự cố mới trong War Room |
  | `INCIDENT_OPENED` / `AuditRun` quét mã nguồn | Nhóm họp phân tích & chia việc tại **`2. Briefing & Triage Room`** quanh bàn U-table và bảng Kanban |
  | Reachability / `Security Graphify` `L1`/`L2` | Chuyên gia đồ thị di chuyển tới **`3. Knowledge Graph Lab`** soi cụm cầu `CPG` / `APIGraph` |
  | `CONTAINMENT_ACTIVATED` / `ROLLOUT_*` | `Containment Officer` & `Security Gatekeeper` tới **`4. Shield Gateway Post`** dựng khiên chặn tạm, canh canary (`5% → 100%`) và bật báo động nếu rollback |
  | `REMEDIATION_PLAN_READY` / `Blue` chuẩn bị bản vá | `Blue Team` ngồi tại **`5. Engineering Coding Bay`** trên worktree Git cô lập và đăng chiến lược vá trong War Room |
  | Build ảnh sandbox (`antflow:sandbox-preparing`) / chạy `--network=none` | Chuyên gia tới **`6. Docker & Server Station`** khởi chạy container cách ly và theo dõi cột đèn tiến độ build |
  | Red ↔ Blue đấu đối kháng / `ROUND_BYPASSED` / `TRUST_GATE_RESULT` | Red & Blue đối đầu hai bên chiến tuyến **`7. Red vs Blue Arena`**, trong khi `Verification Arbiter` & `Security Gatekeeper` đứng trên **Bục Trọng tài nâng cao (`y = 0.28u`)** ở chính giữa công bố bảng điểm `G1–G7` |
  | `DRAFT_PR_AUTO_OPENED` / chờ `Human Approval` / `INCIDENT_RESOLVED` | Tới **`8. Approval & Release Hub`** chờ con người ký duyệt `GitHub Draft PR`, sau đó ăn mừng và quay về `Central Lounge` |

- **Bấm vào agent:** đang làm gì, trong incident nào, model, token đã dùng, lọc nhanh các phát biểu của agent đó trong War Room.
- Hành vi và tin nhắn War Room đều đi qua `SecretRedactor` + `piiMasker`; không có secret, payload `held_out` thô hay PII nào hiện trong cảnh 3D hoặc kênh chat.

### 6.10 Hiển thị Security Knowledge Graph trên UI (L1 Fleet ↔ L2 Service & 4 Lenses) [Đã chốt & Đã build — PR #9]

Kế thừa đồ thị liên dịch vụ L1 của PR #6 và bộ điều phối đa phòng ban của PR #8, **PR #9 (`eb6e097`)** hoàn thiện giao diện Đồ thị Tri thức An ninh **2 tầng + 4 chế độ lọc (Security Lenses)** theo đặc tả tại **[`docs/references/knowledge_graph_ui_spec.md`](references/knowledge_graph_ui_spec.md)** mà vẫn giữ chặt nguyên tắc chống "rối mạng nhện" và không biến ứng dụng thành IDE:

![Kiến trúc điều hướng hai tầng và Inspector Rail của Knowledge Graph UI](diagrams/kg-ui-drilldown.svg)

![Luồng chiếu dữ liệu 4 Security Lenses và Redacted Code Peek](diagrams/kg-ui-lenses-dataflow.svg)

- **L1 (Macro Fleet Topology & Peer Negotiation) ↔ L2 (Intra-Service Graph):** Ở L1 (`computeFleetTopologyLayout`), người dùng xem tương quan đa dịch vụ, lập `Dispatch Plan`, bấm *"Dispatch to Affected Teams"* và trao đổi trực tiếp trên bảng *Active Multi-Repo Incidents & Peer Negotiation* (bản nháp `replyBody`, `replyKind`, `fromDepartmentId` được cô lập theo từng `incident.id`). Nhấp đúp một microservice, bấm pill dịch vụ trên `Dispatch Plan`, hoặc bấm *"Inspect Graph"* từ `ImpactBlock` trên Incident Command (`deriveIncidentGraphIntent` tự chọn `cve_reachability` khi có gói CVE hoặc `attack_surface` kèm `incidentId`) sẽ mở đồ thị 5 cột phân lớp (`Entrypoints → Auth Guards → Call Handlers → Sinks & Stores → Peer Channels`) xếp bằng thuật toán **Sugiyama Barycenter 1 lượt** (`computeLayeredGraphLayout`).
- **4 Security Lenses chống rối mắt + Cắt ngọn tất định ở Backend (`<= 150` nút, `<= 300` cạnh, `0` cạnh mồ côi — `graphProjection.ts`):** `Attack Surface & Guard Coverage` (kèm công tắc ẩn/hiện decoy có guard và huy hiệu `SHIELD ACTIVE` / `SHIELD PENDING`), `CVE & Dependency Reachability` (hiển thị cả Fallback bảo thủ khi lời gọi động/mơ hồ), `Shared-State & Race Contention` (`RACE CANDIDATE` vs `ATOMIC HINT`), và `Architecture Hubs & Diff Blast Radius`.
- **Slide-Over Inspector & Bất biến IDE-Free (`GraphInspectorRail.tsx`):** Click vào bất kỳ nút/cạnh nào mở thanh Inspector (`360px`) kèm **Redacted Read-Only Code Peek** tối đa `25` dòng qua `extractContainedCodeSnippet` (`resolveContainedPath` + `SecretRedactor`). Request tải lát code được `useMemo` ổn định trên các khóa nguyên thủy (`snippetRequest.ts`, không bao giờ lặp request thừa), không nhúng Monaco, không cho sửa code trên UI, và cưỡng chế cô lập `orgId` (`404` cho target ngoài tổ chức).

---

## 7. Threat Model của chính AntFlow

Giữ 8 mối đe dọa của v4.2 và #9–#16 của v5 (advisory độc, traffic độc, lạm dụng containment, Red/Blue gian lận, lạm dụng policy, rò PII, lộ token, giả mạo webhook/ingest). **Bỏ** "leo thang quyền Custom Worker" vì không còn custom worker. Thêm:

| # | Mối đe dọa                                                                                         | Phòng thủ                                                                                                                                                                                                                    |
| :-: | :---------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 17 | **Bản vá độc hoặc sai được tự đưa lên** (AI chèn backdoor, phá luồng tiền)      | Không có đường code nào deploy production hay merge; canary chỉ chạy trong staging; chỉ mức 2 với thay đổi `stateless` ngoài `protectedPaths`; Cổng tin cậy G1–G7; tự rollback; người review và merge |
| 18 | **Phân loại sai "không trạng thái"**                                                       | `ChangeClassifier` tất định, danh sách cho phép (không phải danh sách cấm), fail closed khi không chắc; không tin `changeKind` của Blue                                                                       |
| 19 | **Candidate chạy code do AI viết ngoài sandbox**                                             | Replica staging chỉ bind `127.0.0.1`, không secret production, chỉ nhận traffic tổng hợp; chỉ build từ đúng `diffSha256` đã qua cổng (`assertRolloutAllowed`)                                               |
| 23 | **Lạm dụng chặn tạm** (AI tự chặn route hợp lệ, hoặc rule bị gia hạn vô thời hạn) | Mọi rule cần người duyệt; chỉ `block_signature` sinh tất định; hạn tối đa 7 ngày mỗi lần; gia hạn và gỡ cần `org_admin` và lý do; hết hạn tự gỡ và báo trước; đo tỷ lệ chặn nhầm (M3)    |
| 20 | **Rollback flapping / lạm dụng rollout để DoS**                                             | Một rollout tại một thời điểm cho mỗi target; rollback xong không tự thử lại; số request tối thiểu mỗi nấc trước khi kết luận                                                                              |
| 21 | **Đầu độc chỉ số canary** (bơm lỗi để ép rollback, hoặc che lỗi để canary pass)  | Canary chạy trong staging với traffic tổng hợp; so candidate với stable cùng cửa sổ; sticky theo principal; canary pass chỉ mở Draft PR, người vẫn phải review và merge                                         |
| 22 | **Bench bị "học vẹt"** (cổng được chỉnh để bắt đúng bench)                         | Bench và held-out không bao giờ vào ngữ cảnh agent; thêm bản vá dởm mới không báo trước khi demo; công bố cả tỷ lệ chặn nhầm                                                                             |
| 24 | **Rò rỉ liên tổ chức hoặc lộ `.env` qua Fleet Knowledge Graph** (PR #6) | Mọi truy vấn Fleet Graph phải lọc theo `securityTargetsRepository.listByOrg(orgId)`; đọc `.env.sandbox` phải kiểm tra `realpathSync` nằm trong `workspaceRoot` (chặn symlink/`.env` host) và đi qua `SecretRedactor` |
| 25 | **Nhiễm bẩn ngữ cảnh qua SOC War Room Group Chat** (Blue đọc lén lập luận Red) | Kênh War Room chỉ nhận dữ liệu chiếu một chiều từ `runtime_events` đã redact; `buildBlueContext` / `buildRedContext` không bao giờ đọc lịch sử chat |
| 26 | **SSRF / RCE qua Git Hook, symlink write & rò rỉ đa-tenant khi clone·resync·deboard repo** (PR #16) | Chỉ cho `https://` cổng `443` không chứa credential nhúng, chặn IP/host nội bộ (`assertRepoRefIsNotInternal`), chạy `git` qua `GIT_SAFE_ARGS` (`core.fsmonitor=false`, `core.hooksPath=/dev/null`, `submodule.recurse=false`) + `GIT_ALLOW_PROTOCOL=https` + `-c protocol.allow=never -c protocol.https.allow=always -c http.followRedirects=false -c credential.helper=` + `GIT_TERMINAL_PROMPT=0` + `buildSafeChildEnv()` (+ `GIT_ASKPASS` tạm tự xóa cho GitHub App private repo), duyệt từng segment bằng `lstatSync` chặn symlink cha/dangling trên manifest/`.env`/`.antflow-managed.json`; cô lập tuyệt đối workspace `git_clone`/`custom_manifest` theo `ownerOrgId` trên `/targets/catalog`, `availableManifests` & `onboard(catalog)`; khóa xóa `409 Conflict` qua `inspectDeboardSafety` khi còn rollout/containment/audit/incident active (gồm cả `awaiting_approval`), chặn `resync` khi có audit/rollout & rollback `HEAD` nếu manifest upstream lỗi, thu hồi transactional `remediation_policies`, bảo toàn `fixtures/targets/` bằng `.antflow-managed.json` |

### 7.1 Ma trận quyền hành động (cập nhật)

| Hành động                                                      | Ai                                                                          | Điều kiện                                                                                            |
| :---------------------------------------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| Onboard / resync / deboard target (`POST /targets/onboard`, `POST /targets`, `POST /targets/:id/resync`, `DELETE /targets/:id`) | `org_admin` | Xác thực `https://` + SSRF + `GIT_ALLOW_PROTOCOL=https` + `http.followRedirects=false` + kiểm tra symlink từng segment (`lstatSync`) + cô lập `ownerOrgId`; deboard yêu cầu `inspectDeboardSafety().removable === true` (không có rollout/containment/audit/incident đang chạy kể cả `awaiting_approval`) |
| Đọc worktree, chạy sandbox                                     | Agent                                                                       | Capability grant                                                                                        |
| Sửa code trong worktree finding                                  | Blue / bước vá tất định                                               | Finding `confirmed`; cấm sửa test có sẵn                                                          |
| Đề xuất chặn tạm                                             | Control plane (sinh tất định từ exploit)                                | Exploit đã xác nhận                                                                                 |
| **Duyệt chặn tạm**                                       | `org_admin` hoặc người chịu trách nhiệm của incident               | Chặn tạm đang `pending_approval`, chưa quá hạn duyệt 24 giờ                                   |
| Gia hạn / xác nhận deploy / gỡ chặn tạm                     | `org_admin`                                                               | Mục 3.4 (gỡ thường cần xác nhận deploy; gỡ khẩn cấp ghi riêng)                               |
| **Canary trong staging**                                    | **Rollout Controller (control plane)**                                | `assertRolloutAllowed`: `verified` + mức 2 + đúng `diffSha256` + policy mức 2 còn hiệu lực |
| **Rollback canary**                                         | **Rollout Controller** tự động; người (`org_admin`) bằng nút | Vi phạm ngưỡng / thiếu traffic khi hết trần nấc / người yêu cầu                              |
| Push nhánh `antflow/fix-*` + mở Draft PR                      | GitHub Publisher (control plane)                                            | Policy hợp lệ + verified + branch protection, hoặc ApprovalRequest                                   |
| Merge PR                                                          | **Chỉ con người trên GitHub**                                     | `hard_deny` với mọi agent và control plane                                                         |
| Deploy lên production thật của tổ chức, sửa hạ tầng thật | —                                                                          | **`hard_deny`** (ngoài phạm vi; chỉ có interface adapter)                                   |
| Đọc secret, sửa IAM/audit                                      | —                                                                          | **`hard_deny`**                                                                                 |

---

## 8. Target Demo & Môi trường Kiểm thử

| Target | Ngôn ngữ & Cổng | Vai trò & Mối nối | Trạng thái |
| :--- | :--- | :--- | :--- |
| **`paymesh-edge`** | Node.js 22+ / TS (`:4111`) | **PayMesh 2026 Benchmark & Cụm Sản phẩm Chung kết (Case 1 & Case 2):** Edge Payment Gateway & AI Checkout BFF; gọi Ledger (`/internal/v1/wallets/:id/debit` kèm `x-internal-hmac`) & Partner Hub (`/v1/mcp/tools/:partnerId/manifest`), phát Kafka `paymesh.settlement.events`. Chứa **Case 1** (`CVE-2025-29927` / `GHSA-f82v-jwr5-mffw` — bỏ qua hook `onRequest` khi có header đệ quy `x-internal-subrequest` / `x-middleware-subrequest`), **Case 2** (`CVE-2026-25223` / `GHSA-jx2c-rxcm-jvmq` & PortSwigger Top 10 2025 — parser differential `Content-Type: application/json\ta`), và cụm route mồi `/v1/admin/*` khóa bằng `requireAdminCert` | **Đã có fixture** (`backend/fixtures/targets/paymesh-edge/`) + script tách kho độc lập & triển khai **Azure Container Apps** qua **Shield Gateway (`:4330`)** |
| **`paymesh-ledger`** | Node.js 22+ / TS (`:4112`) | **PayMesh 2026 Benchmark & Cụm Sản phẩm Chung kết (Case 4 + Sink liên dịch vụ):** Core Wallet, Double-Entry Ledger & Saga State Engine (`statePaths: ["src/store/"]` → Level 3); nhận Kafka `paymesh.settlement.events`, khóa `/internal/v1/wallets/:id/debit` bằng `requireInternalHmac` (`consumerGuarded: true`), phát RabbitMQ `paymesh.partner.webhook`, mở endpoint nội bộ duy nhất quên guard `/internal/v1/partner-rebates/credit` (`consumerGuarded: false`). Chứa **Case 4** (split-lock TOCTOU race `orderMutex` vs `walletMutex` trên `/v1/orders/:orderId/capture` & `/internal/v1/sagas/:orderId/compensate`, lấy cảm hứng từ Kettle *Smashing the State Machine* & RyotaK *First-Sequence Sync*) và cụm route mồi `/v1/treasury/*` khóa bằng `requireInternalHmac` + `requireRole('TREASURY_ADMIN')` | **Đã có fixture** (`backend/fixtures/targets/paymesh-ledger/`) + mạng nội bộ `Internal Ingress` trên Azure |
| **`paymesh-partner-hub`** | Python 3 (`:4113`) | **PayMesh 2026 Benchmark & Cụm Sản phẩm Chung kết (Case 3 + SSRF):** MCP Partner Tool Registry, AI Checkout Planner & Webhook Delivery; nhận MQ `paymesh.partner.webhook`, gọi HTTP tới Ledger `/internal/v1/partner-rebates/credit`. Chứa **Case 3** (`OWASP MCP03:2025` / `CVE-2025-54136` *MCPoison*, Invariant Labs Tool Poisoning rug-pull qua `/v1/mcp/tools/{partner_id}/manifest` → `/v1/copilot/assist-checkout` + SSRF `/v1/webhooks/preview-delivery`) và cụm route mồi `/v1/admin/freeze-partner` khóa bằng `require_partner_hmac` | **Đã có fixture** (`backend/fixtures/targets/paymesh-partner-hub/`) + onboard CI/CD `pipeline.yaml` đa ngôn ngữ |
| **`minibank-mobile` & `finledger-pay`** | Node.js / TS (`:4102`) | **Bộ dữ liệu chuẩn cho kiểm thử bất biến & Hồi quy (`Vitest`):** bảo toàn cho Luồng A/B/C (**AC-12**), `Staging Canary / Rollback` và `Bad Patch Bench` (tách khỏi luồng câu chuyện mặc định của BGK nhưng giữ nguyên làm lưới an toàn kiểm thử) | Đã có fixture & giữ nguyên |
| **Bộ sinh & mô phỏng traffic** | TypeScript (`npm run traffic`) + Tab `Product` | Trộn traffic người dùng hợp lệ (`200`) + kịch bản lừa đảo/tấn công (`403`) qua Shield Gateway để đo M2, M3, canary, rollback và cho BGK bấm thử trực tiếp | Đã có CLI; bổ sung bàn thử trực quan trên Tab `Product` |

Chi tiết kiến trúc tam giác 3 dịch vụ, bảng đối chiếu 4 bài toán 2025–2026 và hướng dẫn export 3 kho GitHub độc lập (`scripts/export-paymesh-repos.sh`) nằm tại [`docs/paymesh-2026-benchmark/README.md`](paymesh-2026-benchmark/README.md); thiết kế triển khai 2 mặt phẳng trên Azure, CI/CD `pipeline.yaml` + Vault `.env` và kịch bản `Walkthrough` 1-Click nằm tại [`docs/references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md).

![Kiến trúc Tam giác 3 Dịch vụ PayMesh 2026 và Shield Gateway](diagrams/paymesh-2026-architecture.svg)

![Bản đồ 4 Lỗ hổng 2025–2026 và Chuỗi Kiểm chứng AntFlow](diagrams/paymesh-2026-vuln-map.svg)

---

## 9. Yêu cầu Phi chức năng, Tiêu chí Nghiệm thu & Số liệu Demo

### 9.1 NFR

- **NFR-01 (Tốc độ, mục tiêu):** advisory → exposure + reachability `< 60s`; exploit xác nhận → **đề xuất** chặn tạm `< 30s` (thời gian tới lúc rule bật phụ thuộc người duyệt và được đo riêng); vi phạm ngưỡng canary → 100% traffic staging về stable `< 5s`. *Chỉ công bố số đo thực tế.*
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
3. **AC-04 (Chặn tạm):** exploit xác nhận → chặn tạm `pending_approval`, rule chưa có hiệu lực; người duyệt → rule bật ≤ 7 ngày; chặn tạm giữ nguyên qua canary, rollback và sau merge; gỡ thường bị từ chối khi chưa có xác nhận deploy; quá hạn → `expired` và rule rời Gateway.
4. **AC-05 (Red ↔ Blue):** Blue không bao giờ nhận held-out (test trên context truyền vào); patch chỉ chặn payload gốc bị biến thể vượt → vòng 2; quá 3 vòng → `escalated`; rerun tiếp tục từ vòng 4 và không vượt 12 vòng/finding.
5. **AC-06 (Vá tất định):** CVE thư viện có bản vá trong cache → nâng cấp không gọi Blue (0 token cho bước vá) và qua cổng.
6. **AC-07 (Cổng tin cậy):** Bad Patch Bench: mọi bản vá dởm bị ít nhất một cửa loại, đúng cửa dự kiến; bản vá đúng không bị loại. `diffSha256` đổi sau khi chấm → bị từ chối ở mọi bước sau.
7. **AC-08 (Phân loại):** diff chạm `migrations/**` hoặc `protectedPaths` → mức 3 dù policy bật mức 2.
8. **AC-09 (Canary & Rollback):** bản vá làm tăng 5xx/p95 ở một nấc → rollback, `rollbackLatencyMs` và chỉ số vi phạm được ghi trên đúng nấc, exploit vẫn bị chặn sau rollback; bản vá tốt → canary `passed` → Draft PR → merge → `resolved`, chặn tạm **vẫn bật** tới khi `org_admin` xác nhận deploy và gỡ.
9. **AC-10 (Merge là của người):** không đường code nào gọi API merge; `scm:pr:merge` `hard_deny`.
10. **AC-11 (Thông báo):** như v5 + sự kiện rollout.
11. **AC-12 (Luồng B không hồi quy):** audit `finledger-pay` vẫn ra 3 finding + loại 2 decoy.
12. **AC-13 (Kiểm thử xanh):** `typecheck`, `lint` (chỉ lỗi có sẵn), `test`, `build` ở `backend/` và `frontend/` đều `exit 0`, kể cả sau khi xoá phần Digital Worker.

### 9.3 Số liệu demo (đo thật, hiện trên UI) [Đã chốt: phải có số đo, không nói suông]

| # | Chỉ số                                                                                                                                                                                                   | Cách đo                                                                                                         | So với                                                                                                    |
| :-: | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| M1 | **Cửa sổ phơi nhiễm** tách 3 mốc: tới chặn tạm có hiệu lực (sau khi người duyệt), tới bản vá đã kiểm chứng (Trust Report `verified`), tới incident `resolved` (PR merged) | Mốc thời gian trên Incident (`GET /incidents/:id/metrics`)                                                   | 43 ngày (Verizon), 62 ngày (HackerOne). Thời gian deploy production nằm ngoài AntFlow nên không đo |
| M2 | **Exploit trong lúc chờ duyệt**                                                                                                                                                                   | Bộ sinh traffic bắn exploit liên tục: tỷ lệ thành công trước chặn tạm / sau chặn tạm / sau rollback | 100% → 0% → 0%                                                                                           |
| M3 | **Tỷ lệ chặn nhầm của chặn tạm**                                                                                                                                                              | % request hợp lệ bị chặn trong lúc chặn tạm bật                                                           | Mục tiêu ~0                                                                                              |
| M4 | **Cổng bắt được X/Y bản vá dởm** + cửa nào bắt + tỷ lệ bản vá đúng bị loại                                                                                                        | Bad Patch Bench                                                                                                   | Agent đơn lẻ "vá rồi tự kiểm" chạy trên cùng bench                                               |
| M5 | **Tỷ lệ patch vòng 1 bị bypass**                                                                                                                                                                 | Engagement record                                                                                                 | Chứng minh giá trị của Red ↔ Blue                                                                     |
| M6 | **Thời gian rollback** (trong staging)                                                                                                                                                              | Từ lúc vi phạm ngưỡng tới 100% traffic về stable; số request bị ảnh hưởng                             | Mục tiêu < 5s; ảnh hưởng ≤ nấc canary đầu                                                         |
| M7 | **Chi phí mỗi incident**                                                                                                                                                                           | Token, USD ước tính, số lần chạy sandbox; tỷ lệ ca vá tất định (0 token)                              | Ca chỉ dùng LLM                                                                                          |
| M8 | **Hành động ngoài quyền**                                                                                                                                                                       | Đếm IAM deny / hard_deny bị chạm                                                                              | Mục tiêu 0 thành công                                                                                  |

---

## 10. Đối thủ & Giá trị

### 10.1 So sánh

| Tiêu chí                                    | Dependency scanner | AI Autofix / Coding Agent | Progressive delivery                  | **AntFlow `v6.4`**                                                                                                             |
| :-------------------------------------------- | :----------------- | :------------------------ | :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------- |
| Nguồn phát hiện chủ động                  | Theo lockfile      | Khi dev gọi tay          | —                                    | **3 nguồn 24/7: OSV Watchdog đa hệ sinh thái + Code Audit theo lịch/yêu cầu + Gateway Anomaly Triage & 30d Hunt**               |
| CVE / lỗi → "mình có thật sự bị không?"   | Theo phiên bản   | —                        | —                                    | **Phơi nhiễm + đồ thị 2 tầng (`L1/L2` 4 Lenses) + khai thác thật trong sandbox `--network=none`**                                 |
| Bảo vệ liên dịch vụ (Microservices)       | Từng repo rời rạc | Từng repo rời rạc       | Từng service                          | **Fleet Knowledge Graph (`HTTP`/`Kafka`/`MQ`/`gRPC`) + Điều phối Đa Phòng Ban 8 worker & Thương lượng Ngang hàng**             |
| Giảm rủi ro trong lúc chờ duyệt          | —                 | —                        | —                                    | **Chặn tạm do người duyệt (kèm đo FP/500 của Containment Officer), giữ tới khi xác nhận deploy**                                 |
| Kiểm chứng bản vá bằng tấn công        | —                 | AI tự kiểm              | —                                    | **Red ↔ Blue cô lập ngữ cảnh + bộ ẩn động `G3` + `FrozenImpactOracle` + `Trust Gate G1–G7` + Bad Patch Bench**                   |
| Tự rollback khi bản vá gây hại           | —                 | —                        | Có (theo chỉ số, trên production) | **Có, trong staging (`<5s`) trước khi mở PR; rollback không mở lại lỗ hổng**                                                      |
| Quản trị & Quan sát AI                      | Không áp dụng   | Quyền máy dev           | Không áp dụng                      | **3 mức tự chủ (`Gatekeeper` chỉ hạ `2 → 3`), Khuôn viên SOC 3D Hợp nhất + `SOC War Room` chiếu một chiều; merge/deploy luôn của người** |

*Lưu ý trung thực:* bảng mô tả **nhóm** công cụ ở mức khái quát; nhận định về sản phẩm cụ thể phải kiểm chứng từ tài liệu công khai.

### 10.2 Giá trị cho 3 nhóm

- **Kỹ sư trực / AppSec:** chỉ nhận sự cố đã chứng minh, kèm một rule chặn tạm chờ duyệt bằng một nút, và thường là đã có Draft PR qua Cổng tin cậy (và qua canary staging nếu là mức 2). Việc còn lại là xem bằng chứng, duyệt, merge, deploy.
- **CTO / CISO:** đáp ứng "lập tức kiểm soát rủi ro" của TT-77; quyền của AI do người ký theo từng vùng code, có hạn, thu hồi được; con số độ tin cậy của cánh cổng để quyết định mở rộng tự động hay không.
- **Người dùng cuối:** khoảng thời gian bị phơi nhiễm co lại, vì lỗ hổng được chặn tạm ngay khi người trực duyệt, không phải chờ bản vá lên production. Con số cụ thể chỉ công bố theo M1 đo thật.

---

## 11. Lộ trình & Hạng mục nộp thi

### 11.1 Phân pha

**Ràng buộc [Đã chốt]:** hạn nộp **2026-12-03**; 2 người (backend + frontend), có coding agent hỗ trợ.

*Trạng thái tại 2026-11-27. Plan chi tiết của P1–P4 đã hoàn thành và được dọn khỏi `docs/plans/` (còn lưu trong lịch sử git: P1–P3 tại `62b5f8f`, P4 tại `5ea4b54`); việc còn mở nằm ở `AGENTS.md` Mục 8 "Open backlog" và `docs/SYSTEM_GUIDE.md` Mục 5.2.*

- **P1 — xong:** lõi Luồng A tới Exploit + Publisher + Incident Command + engagement loop (B9).
- **P1.5 — xong (PR #2):** xoá phần Digital Worker theo Mục 6.8; tạo đủ 8 agent khi tạo org; Văn phòng 3D đọc roster cố định.
- **P2 — xong (PR #3):** vá tất định, ContextPack, Cổng tin cậy G1–G7, ChangeClassifier, Bad Patch Bench, cost records, Trust Report UI.
- **P3 — xong (PR #5 + chuẩn hóa cấu trúc phẳng `backend/src/` tại `55a6b20`):** Shield Gateway + chặn tạm cần duyệt + vòng đời chặn tạm; chia traffic; `DeploymentPort.local_docker`; Rollout Controller (canary staging); AutonomyPolicy; bộ sinh traffic; UI Containment & Canary; Văn phòng 3D theo sự kiện.
- **PR #6 (`feat/multi-repo-knowledge-graph` — xong, đã merge `227fe37`):** Multi-Repo Fleet Knowledge Graph cho TS + Python (`HTTP` chuẩn hóa tham số động, `Kafka`, `MQ`, `gRPC`), tra cứu bán kính ảnh hưởng CVE + `Dispatch Plan`, màn hình `FleetGraphPage.tsx`, cô lập `orgId` qua `targetsRepo.listByOrg`, containment `.env.sandbox` + `SecretRedactor`, kiểm tra `guarded_by` theo đúng consumer handler, mở rộng `sourceRoots` cho cả `code-graph` & `ChangeClassifier`, và bổ sung truy vấn `fleet_*` trên `query_code_graph`.
- **PR #8 (`feat/multi-department-workforce` — xong, đã merge `b3c9d07`):** `FleetCoordinationService` + 4 route `/api/v1/security/fleet/{departments,incidents,incidents/dispatch,incidents/:id/negotiate}`, mô hình phòng ban 8 agent cho mỗi target + `Fleet Command`, điều phối sự cố liên dịch vụ và kênh thương lượng ngang hàng (`proposal` / `ack` / `counter` / `agreed`) có kiểm tra thành viên, cô lập `orgId` và lọc qua `SecretRedactor`.
- **PR #9 (`feat/knowledge-graph-ui` — xong, đã merge `eb6e097`):** giao diện Đồ thị Tri thức An ninh 2 tầng (`L1 Fleet Topology` tích hợp điều phối & đàm phán cô lập theo `incident.id` của PR #8 ↔ `L2 Intra-Service Graph`), **4 Security Lenses** cắt ngọn `<= 150` nút / `<= 300` cạnh (`graphProjection.ts`), bố cục 5 cột Sugiyama Barycenter (`layeredLayout.ts`), deep-link thông minh từ `ImpactBlock.tsx`, và `GraphInspectorRail` xem trước tối đa `25` dòng code chỉ đọc đã redact có `useMemo` ổn định (`/targets/:id/code-snippet`).
- **PR #10 (`feat/3d-campus-chibi-conduits` — xong, đã merge `e5e10d7`):** nâng cấp Văn phòng 3D thành **Khuôn viên SOC 3D Hợp nhất** (`CampusViewport3D` + `campusConduits` + `OfficeAgentManager` độc lập khóa theo `roomTopologyKey`) với đội hình chibi đồng thời ở mọi phòng (`elevateWorkerForDepartment` + `visibleDepartmentWorkers`), Camera Fly-to mượt không hủy canvas, Smart LOD bảng tên theo `effectiveSelectedScopedId` và hệ thống mạch dẫn quang học từ trụ cổng rìa phòng dùng GLSL comet shader + `HalfFloatType` MSAA + CSS-`1x` `UnrealBloomPass`.
- **PR #11 / P4 (`feat/p4-signal-sources` + `feat/p4-completion` — xong, đã merge `bc4c60b`):** Watchdog OSV tự động (`api.osv.dev` + ngân sách theo từng `orgId` + `POST /watchdog/poll`) + PyPI/Maven/Composer; audit theo yêu cầu (`POST /security/audits`) và theo lịch (`GET/POST /targets/:id/audit-schedule`); Luồng C heuristic + LLM triage (`GET /monitoring/anomalies`) + Historical Hunt 30 ngày; Containment Officer review (`lifecycle_json.$.review`) và Security Gatekeeper review (`advisoryReview`); API `/runtime-status` không lộ secret; cửa sổ nổi bên phải **SOC War Room Group Chat** kiểu Telegram chiếu một chiều trong Văn phòng 3D; kênh Slack (`hooks.slack.com`).
- **PR #12 (`feat/telemetry-dashboard` — xong, đã merge `dd094fa`):** Bổ sung endpoint `GET /api/v1/security/telemetry/dashboard` (chỉ đọc theo `orgId`, lọc qua `SecretRedactor`) và nâng cấp `OverviewPage` thành **Monochrome Zinc Bento SOC Command & Telemetry Dashboard** 3 view (`Dashboard`, `Gateway & Canary`, `Workforce & Trust`) với bộ chỉ số `M1–M8`, biểu đồ Spline Area gắn mốc phòng thủ, phễu lọc nhiễu 3 nguồn, phân bổ chi phí 8 agent (khử trùng lặp Recon & tách tỷ lệ vá tất định `0-token`), `RecentOperationsTable` và `liveFeed`.
- **PR #13 (`feat/landing-superpower-3d` — xong, đã merge `c424e2c`):** Nâng cấp trang giới thiệu (`features/landing/`) thành **Spatial 3D Showroom** 4 hồi với vật liệu kính mờ trung tính không gradient (`.landing-glass`), linh vật 3D `HologramAntMascot3D`, sóng hạt GLSL 16,800 điểm `PrismaticWaveBackground`, phòng 3D tương tác `LandingOfficeStage`, `InteractivePipelineDemo`, `HolographicTeamGrid` và `FleetAttackSimulator`.
- **PR #14 (`feat/v6.3-docs-and-cleanup` — xong, đã merge `c5e3dd6`):** Cập nhật bộ sơ đồ SVG `v6.3` (`architecture.svg`, `v63-end-to-end-workflow.svg`), xuất bản cẩm nang [`docs/SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md), thêm **ADR 007**, đồng bộ toàn bộ tài liệu và lưu trữ plan P4 đã hoàn thành.
- **`feat/landing-scrollytelling` (PR #17 — xong):** Nâng cấp `features/landing/` thành **Apple / Linear Keynote Scrollytelling (Option 1)** 5 hồi song ngữ (`EN / VI`) với `LandingHeaderBar` (`EN | VI` + thanh tiến trình `scaleX` làm mượt `rAF`), `HeroSection` (parallax `rAF`), `StickyStoryChapter` (`max-w-[108rem]` + guard waypoint ẩn trên mobile), `SignalGraphStage` (bố cục Cinema `16:10` phóng lớn `1,000 -> 1` Triage Pipeline / `0 Tokens` Fleet Knowledge Graph / `100% Proven` 3D Campus đạt `1204×752 px` ở `1080p` cùng chuyển cảnh chồng lớp `.keynote-stack`/`.keynote-stack-item` + `.keynote-pill-glider`), Sàn 3D toàn cảnh thông thoáng `LandingOfficeStage` phủ `.keynote-3d-feather` (`scrollPassthrough`, `horizontalBiasRatio` & làm mượt camera `1 - Math.exp(-delta * 5.2)` trong `pixelPipeline.ts`/`OfficeViewport3D.tsx`, thanh đáy Dynamic Island duy nhất dùng `.keynote-pill-glider` + `.keynote-h-stack-item` + dock 8 chibi), `ShieldTrustStage` (Defense Stage `useAnimatedInt` `100% -> 0%` + dải 7 khóa `G1–G7` nối tiếp `idx * 35ms` + footer cố định chiều cao `Draft PR #148`), `HolographicTeamGrid` (dải 8 chibi + 1 thẻ Spotlight trượt ngang `.keynote-h-stack-item` điều hướng ngược về đúng bàn 3D), Keynote Finale CTA căn giữa, bộ kiểm thử `21/21` suites (`100/100` frontend tests, gồm `scrollMath.test.ts` + `LandingScrollytelling.test.ts`), và bằng chứng Playwright tại [`docs/pr-evidence/landing-scrollytelling/PR.md`](pr-evidence/landing-scrollytelling/PR.md).
- **PR #15, PR #18 & PR #20 (`v6.4` Engine, UI Sync & Baseline Squash — xong, đã merge vào `develop`):** Đồng bộ toàn diện chỉ số thực chứng UI ↔ Backend (PR #15); nâng cấp cả 8 Digital Workers lên **Hybrid-FSM `runWorkerLoop` (`Agent Harness v2`)** kèm AST context, `pttAttackTree`, `counterexampleRegistry`, `checkPatchAntiShortcuts` và báo cáo **Paired A/B Benchmark** trên 4 bộ dữ liệu học thuật (PR #18, [`docs/benchmarks/agent-harness-v2/BENCHMARK_REPORT.md`](benchmarks/agent-harness-v2/BENCHMARK_REPORT.md)); gộp 15 tệp SQLite migration thành `0001_baseline.sql` kèm `legacyUpgrade.ts` và dọn sạch mã nguồn cũ (PR #20).
- **PR #19 (`feat/paymesh-2026-microservices` — xong, đã merge vào `develop`):** Bổ sung bộ chuẩn kiểm thử đa ngôn ngữ **PayMesh 2026 Microservices Benchmark** gồm 3 dịch vụ độc lập không chứa nhãn gợi ý (`paymesh-edge :4111` Node.js 22+/TS, `paymesh-ledger :4112` Node.js 22+/TS, `paymesh-partner-hub :4113` Python 3) kèm `.env.sandbox` và bộ test hậu vá sạch (`6/6` mỗi repo) bao phủ 4 lớp lỗ hổng thực chiến 2025–2026 (`CVE-2025-29927`, `CVE-2026-25223`, `OWASP MCP03:2025` / `CVE-2025-54136` *MCPoison* + webhook SSRF, split-lock saga TOCTOU race) và 3 cụm route mồi có `GUARDED_BY`; gia cố `Security Graphify` / `FleetKnowledgeGraph` và `containment/signature.ts` (`MCP03` `0%` FP); bổ sung script `scripts/export-paymesh-repos.sh`, 2 sơ đồ SVG (`paymesh-2026-architecture.svg`, `paymesh-2026-vuln-map.svg`), tài liệu [`docs/paymesh-2026-benchmark/README.md`](paymesh-2026-benchmark/README.md) và bằng chứng tại [`docs/pr-evidence/paymesh-2026-microservices/PR.md`](pr-evidence/paymesh-2026-microservices/PR.md).
- **PR #26 (`feat/onboarding-walkthrough-spec` — CI/CD Target Onboarding Đa Ngôn ngữ, Git-Native Sandbox Builder & Đặc tả Chung kết):** Chuyển đổi sang luồng onboard CI/CD hợp nhất (`Git HTTPS` + `pipeline.yaml` tự nhận diện `auto | polyglot` + Vault `.env` mã hóa `AES-256-GCM`), dựng ảnh phụ thuộc 2 pha theo mã băm `lockfile` (`/opt/antflow-deps`), dọn bỏ manifest/catalog legacy, tự động đồng bộ `GatewayControl.setUpstreams`, vẽ 2 sơ đồ `/diagram-design` (`v64-cicd-onboarding-highlevel.svg`, `v64-cicd-sandbox-architecture.svg`) và chốt đặc tả triển khai 2 mặt phẳng trên Azure + Tab `Product` + nút **`Walkthrough`** 1-Click tại [`docs/references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md) (đang triển khai tiếp các hạng mục A, C, D).
- **`feat/3d-workflow-campus` (`2026-11-28` — Khuôn viên Công ty 3D `3×3` theo Giai đoạn Quy trình):** Chuyển đổi kiến trúc Văn phòng 3D từ mô hình phòng theo repo + `Holo-Relay` sang khuôn viên công ty hợp nhất gồm `Central Lounge` tại `(0, 0)` và `8` tòa chuyên trách quy trình (`scene/shared/*`, `scene/rooms/*`, `scene/buildWorkflowCampusScene.ts`) nối bằng `12` cầu đi bộ trên lưới A* `160×128` kèm **Bục Trọng tài nâng cao (`y = 0.28u`)** ở chính giữa `7. Red vs Blue Arena`; bảo toàn **đúng 8 Chibi vật lý duy nhất** đi bộ thực tế theo sự kiện SSE / `AuditRun` / `Watchdog` / `antflow:sandbox-preparing`, xác minh `21/21` frontend suites (`103/103` tests) và bằng chứng trình duyệt thật Playwright MCP tại [`docs/pr-evidence/3d-workflow-campus/PR.md`](pr-evidence/3d-workflow-campus/PR.md).
- **Tầm nhìn sau cuộc thi (Post-Hackathon — Hệ sinh thái Bảo vệ Microservices):** Multi-container staging canary phản ánh đúng topology liên dịch vụ, tích hợp OpenAPI/Protobuf schema registry & Read-Only MCP cho đội hình Digital Worker ở quy mô hàng trăm microservices.

### 11.2 Hạng mục nộp thi

Giữ 4 hạng mục MoMo Techday (hướng dẫn 1 trang A4, mã nguồn + README, slide ≤10 trang, video ≤3 phút). Khung slide:

1. Bìa
2. Bài toán: cửa sổ phơi nhiễm, kể cả lúc chờ duyệt PR; TT-77
3. Khoảng trống: AI tự chấm bài; deploy tool không biết bản vá có đúng không
4. Giải pháp: 3 trụ cột + 3 mức tự chủ
5. Đáng tin: Cổng tin cậy + **M4** (X/Y bản vá dởm)
6. Năng lực vá: tất định trước, Red ↔ Blue + **M5, M7**
7. Rollback: canary staging + **M6**, rollback không mở lại lỗ hổng (**M2**)
8. Human-centered: người ký luật, vùng tiền bạc luôn cần người
9. Demo: Văn phòng 3D + Incident Command + **M1**
10. Minh bạch tài sản & lộ trình

### 11.3 Tài liệu liên quan (trạng thái v6.4)

- [`docs/SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md): **cẩm nang tổng hợp toàn diện (Tiếng Việt)** giải thích bức tranh toàn cảnh, các giai đoạn phát triển, hành trình đầu-cuối của một sự cố và lý do kỹ thuật đằng sau từng thiết kế.
- [`docs/references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md): **đặc tả triển khai Enterprise 2 mặt phẳng trên Azure, Git-Native Sandbox Builder, Tab `Product` & Nút `Walkthrough` 1-Click** cho Vòng Chung kết MoMo Techday.
- [`docs/benchmarks/agent-harness-v2/BENCHMARK_REPORT.md`](benchmarks/agent-harness-v2/BENCHMARK_REPORT.md): báo cáo thực nghiệm đối chứng **Paired A/B** của `Agent Harness v2` trên 4 bộ dữ liệu học thuật (`SecBench.js`, `CVE-Bench`, `CyberSecEval v2`, `SWE-bench Lite`).
- [`AGENTS.md`](../AGENTS.md): chuẩn kỹ thuật, bất biến bảo mật, cấu trúc thư mục phẳng của `backend/src/` và trạng thái hoàn thành mới nhất trên `develop`.
- [`docs/architecture.md`](architecture.md): hồ sơ quyết định kiến trúc **ADRs 001–007** (từ Worker-first control plane, đội phản ứng 8 worker cố định, canary staging & chặn tạm do người duyệt, 3 nguồn tín hiệu P4, War Room một chiều & điều phối đa phòng ban, tới chiếu đồ thị 2 tầng & Khuôn viên 3D đơn cảnh).
- [`docs/references/knowledge_graph_ui_spec.md`](references/knowledge_graph_ui_spec.md): đặc tả chi tiết UI 2 tầng (`L1 Fleet` / `L2 Service`), 4 Security Lenses chống rối đồ thị, Slide-Over Inspector (`Redacted Code Peek`) và hợp đồng API (`/targets/:id/code-graph`, `/targets/:id/code-snippet`) — đã build ở PR #9.
- [`docs/references/open-source-analysis.md`](references/open-source-analysis.md): phân tích đối chiếu chuyên sâu mã nguồn 7 hệ thống bảo mật tự chủ mã nguồn mở với kiến trúc AntFlow.
- [`docs/paymesh-2026-benchmark/README.md`](paymesh-2026-benchmark/README.md) & [`scripts/export-paymesh-repos.sh`](../scripts/export-paymesh-repos.sh): tài liệu đánh giá cho Ban Giám khảo về tam giác 3 dịch vụ PayMesh 2026, bảng đối chiếu 4 bài toán 2025–2026, kịch bản demo 4 phân cảnh, và script tách 3 repository Git độc lập sạch secret ra ngoài workspace để kiểm chứng GitHub Draft PR thật.
- [`docs/diagrams/README.md`](diagrams/README.md): danh mục **24 sơ đồ SVG** kiểm định hình học tự động (`0` lỗi) từ nguồn `docs/diagrams/src/*.html` bằng `/diagram-design` — bao gồm bộ tổng quan `v6.3` (`v63-paved-road.svg`, `v63-defense-layers.svg`, `v63-competitive-quadrant.svg`, `v63-human-ai-blueprint.svg`, `v63-end-to-end-workflow.svg`), bộ kiến trúc & đồ thị (`architecture.svg`, `exploration-vs-verification.svg`, `pipeline.svg`, `p4-signal-convergence.svg`, `p4-worker-swimlane.svg`, `engagement.svg`, `fleet-knowledge-graph.svg`, `kg-ui-drilldown.svg`, `kg-ui-lenses-dataflow.svg`, `soc-war-room-chat.svg`, `entities.svg`, `incident-states.svg`, `containment-states.svg`, `rollout-states.svg`, `ui-backend-sync-workflow.svg`), bộ `v6.4` (`v64-hybrid-fsm-harness.svg`, `v64-adversarial-ptt-loop.svg`, `v64-ab-benchmark-results.svg`) và bộ **PayMesh 2026** (`paymesh-2026-architecture.svg`, `paymesh-2026-vuln-map.svg`) — cùng 2 bộ sơ đồ tuần tự Mermaid đi kèm tại [`diagrams/p3-shield.md`](diagrams/p3-shield.md) và [`diagrams/p4-completion.md`](diagrams/p4-completion.md).
- [`backend/README.md`](../backend/README.md): hướng dẫn đọc hệ thống backend (kiến trúc, pipeline, thuật toán, module phẳng, API, bộ test bất biến).

---

## 13. Dual-Radar Autonomous & Contextual Watchdog v2 (`feat/auto-threat-watchdog` PR #21 + `feat/contextual-watchdog-v2`)

![Kiến trúc Contextual Watchdog v2](diagrams/v70-contextual-watchdog-v2.svg)

- **Track 1 — Contextual OSV Lockfile Matching & Priority Queueing:** Định kỳ đối chiếu `package-lock.json` / `npm-shrinkwrap.json` / `pnpm-lock.yaml` / `yarn.lock` / `poetry.lock` / `uv.lock` / `Pipfile.lock` / `requirements*.txt` / `composer.lock` / `gradle.lockfile` / `pom.xml` với `api.osv.dev` (khử trùng lặp theo `advisoryId` và `aliases`, cập nhật bản vá mới qua `extractOsvModifiedAt`, hỗ trợ CVSS v4/v2/fallback & PEP 440). Bộ phân tích `contextualRisk.ts` (`0` LLM token, Zero-Leakage `v7.0`) tách `prod` vs `dev_only`, truy vết phụ thuộc bắc cầu (`traceDirectImporters`), lọc bỏ nhiễu `dev_only_dep` / `uncalled_prod_dep`, sắp xếp các lỗ hổng chạm thật theo `systemImpactScore DESC` (dựa trên `CPG L2`, `APIGraph L1`, và lưu lượng Gateway) rồi mới mở tối đa `maxNewIncidents` phiên pipeline đồng thời và đưa phần dư vào hàng đợi `queued_by_impact` (lưu lịch sử `watchdog_poll_runs` trong `0004_watchdog_contextual.sql`).
- **Track 2 — Zero-Leakage Threat Pattern & Contextual Elevation:** Chưng cất bản tin CVE/nghiên cứu mới (4 ca chuẩn không chứa định danh fixture: `CVE-2025-29927`, `CVE-2026-25223`, `OWASP MCP03 / CVE-2025-54136`, và `First-Sequence Sync`) thành `AttackPatternCard`, sàng lọc **0-token** qua `Security Graphify` (`prefilterTargetForPattern`) và chấm `scoreStructuralTargetSensitivity` để tự động nâng bậc săn lỗi ngay cả khi mức `severity` gốc của bản tin thấp hơn ngưỡng `minSeverity` nếu đường đi chạm vào endpoint không guard hoặc thao tác ghi trạng thái; khử trùng lặp theo `(orgId, bulletinId, targetId, headCommit)` SHA thật và mở `source: 'audit'` incident.
- **Web Control Center, 1-Click Lookup & Flow C Re-triage:** Quản trị viên (`org_admin`) điều khiển Watchdog qua `/api/v1/security/watchdog/{config,run-now,bulletins,history,coverage}`, tra cứu nhanh theo mã qua `POST /advisories/lookup`, theo dõi bảng đối chiếu song song `CVE` vs `System Impact` (`AdvisoryExplorerPanel`), và kích hoạt lại triage Luồng C (`POST /monitoring/anomalies/:id/retriage`, sửa lỗi khóa 60 phút thành backoff `120s` khi AI tạm gián đoạn).
