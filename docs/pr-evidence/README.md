# Bằng chứng Kiểm thử Giao diện & E2E (`pr-evidence/`)

Thư mục này lưu giữ các ảnh chụp màn hình trình duyệt thật (**Playwright E2E**) xác minh các tính năng chính đã hợp nhất trên nhánh `develop` (`v6.3` / `v6.4`):

| Thư mục | Phạm vi kiểm chứng | Số ảnh / Ghi chú |
| :--- | :--- | :--- |
| [`interior-ui-overhaul/`](interior-ui-overhaul/) | Hệ giao diện nội bộ **Floating Capsule Islands** (11 trang + `AppShell`), font tự host `Plus Jakarta Sans` + `JetBrains Mono`, Văn phòng 3D **Concept C** (`Security HQ` 8 chuyên gia dùng chung + `Target Service Pods` + `Holo-Relay`), và 2 thanh rail mở mượt 120fps bằng GPU `clip-path` + `uiMotionGate` | `8` PNG + [`PR.md`](interior-ui-overhaul/PR.md) |
| [`auto-threat-watchdog/`](auto-threat-watchdog/) | **Dual-Radar Autonomous Watchdog** (`0` rò rỉ ngữ nghĩa): Track 1 `OSV Lockfile` + Track 2 `Threat Pattern & Emerging Research Hunting` (`CVE-2025-29927`, `CVE-2026-25223`, `OWASP-MCP03-2025`, `RESEARCH-FIRST-SEQUENCE-SYNC`), tự lọc đồ thị `0` token và deduplicate theo mã commit Git | `3` PNG + [`PR.md`](auto-threat-watchdog/PR.md) |
| [`cicd-target-onboarding/`](cicd-target-onboarding/) | CI/CD Target Onboarding (`Git HTTPS` + `pipeline.yaml` auto-detect/polyglot + `AES-256-GCM` Vaulted `.env`), Two-Phase Lockfile Sandbox Image Builder (`/opt/antflow-deps`), dọn legacy `antflow.target.json`/catalog, đồng bộ Shield Gateway & 2 sơ đồ `/diagram-design` (`High-Level` + `Architecture`) | `6` PNG + [`PR.md`](cicd-target-onboarding/PR.md) |
| [`paymesh-2026-microservices/`](paymesh-2026-microservices/) | PayMesh 2026 Microservices Benchmark (3 dịch vụ TS + Python `paymesh-edge` · `paymesh-ledger` · `paymesh-partner-hub`, đồ thị `L1` tam giác `HTTP`/`Kafka`/`MQ` + `L2 Attack Surface` giữ kênh `MQ`/`Kafka` đầu vào & `Redacted Code Peek`, Khuôn viên 3D lưới 2D co giãn + 2 sơ đồ kiến trúc/lỗ hổng) | `7` PNG + [`PR.md`](paymesh-2026-microservices/PR.md) + [`paymesh-2026-benchmark/README.md`](../paymesh-2026-benchmark/README.md) |
| [`agent-harness-v2/`](agent-harness-v2/) | AntFlow vNext Harness v2 (`runWorkerLoop` Hybrid-FSM, AST ACI, PTT Red Tree, `CounterexampleRegistry`, I-6 `IncidentBlackboard`, nâng cấp đủ 8 workers + 3 sơ đồ `/diagram-design` v6.4 + A/B Benchmark 4 datasets) | `7` PNG + [`PR.md`](agent-harness-v2/PR.md) + [`BENCHMARK_REPORT.md`](../benchmarks/agent-harness-v2/BENCHMARK_REPORT.md) |
| [`p4-completion/`](p4-completion/) | Luồng A (OSV Watchdog), Luồng B (Code Audit), Luồng C (Runtime Anomaly), Containment Officer (`0/175` FP), Historical Hunt 30 ngày, Trust Gate + Gatekeeper, 3D Campus & Telegram War Room | `8` PNG |
| [`campus-3d-redesign/`](campus-3d-redesign/) | Khuôn viên SOC 3D Đơn cảnh (`All Departments`, phòng tập trung, mạch dẫn quang học GLSL khi có sự cố) | `3` PNG |
| [`multi-department/`](multi-department/) | Văn phòng đa phòng ban & điều phối / thương lượng ngang hàng giữa các đội | `2` PNG |
| [`telemetry-dashboard/`](telemetry-dashboard/) | Overview Bento Dashboard (`M1–M8`), Gateway & Canary, Workforce & Trust, trạng thái rỗng trung thực & mobile `390px` | `5` PNG + [`PR.md`](telemetry-dashboard/PR.md) |
| [`landing-superpower-3d/`](landing-superpower-3d/) | Trang Landing 3D Showroom 4 hồi, linh vật kiến 3D, phòng tương tác & mobile `390px` | `5` PNG + [`PR.md`](landing-superpower-3d/PR.md) |

> **Ghi chú:** Bằng chứng ảnh chụp của các giai đoạn nền tảng trước đó (`p2`, `p3`, `shield-lifecycle`) đã được dọn ở các đợt trước để giảm dung lượng repo và vẫn còn lưu nguyên vẹn trong lịch sử git.
