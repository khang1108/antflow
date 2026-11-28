# Thư mục Tài liệu AntFlow (`v6.4`)

Cửa ngõ điều hướng toàn bộ tài liệu kiến trúc, đặc tả sản phẩm, sơ đồ trực quan và bằng chứng kiểm thử thực tế của **AntFlow — Digital Workforce Studio** (*MoMo ShieldOps*).

---

## Bắt đầu từ đâu?

| Mục tiêu của bạn | Tài liệu nên đọc trước | Ngôn ngữ |
| :--- | :--- | :---: |
| **Hiểu tổng thể hệ thống, ví dụ thực tế & 4 điểm sáng lõi** *(khuyên đọc đầu tiên)* | **[`SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md)** | VI |
| **Tra cứu yêu cầu sản phẩm, hợp đồng dữ liệu, Threat Model & chỉ số `M1–M8` (`v6.4`)** | **[`momo_shieldops_spec.md`](momo_shieldops_spec.md)** | VI |
| **Xem đặc tả Triển khai Enterprise Azure, Git-Native Sandbox, Tab `Product` & Nút `Walkthrough` 1-Click** | **[`references/enterprise_onboarding_walkthrough_spec.md`](references/enterprise_onboarding_walkthrough_spec.md)** | VI |
| **Đọc báo cáo thực nghiệm đối chứng Paired A/B của `Agent Harness v2` trên 4 bộ học thuật** | **[`benchmarks/agent-harness-v2/BENCHMARK_REPORT.md`](benchmarks/agent-harness-v2/BENCHMARK_REPORT.md)** | EN |
| **Xem 7 bước ngoặt thiết kế kiến trúc (`ADRs 001–007`)** | **[`architecture.md`](architecture.md)** | EN |
| **Xem toàn bộ sơ đồ kiến trúc & luồng xử lý đã kiểm định hình học** | **[`diagrams/README.md`](diagrams/README.md)** | VI/EN |
| **Mổ xẻ mã nguồn Backend, API routes, SQLite schema & test bất biến** | **[`../backend/README.md`](../backend/README.md)** | VI |

---

## Cấu trúc thư mục `docs/`

```text
docs/
├── README.md                              # Bản đồ điều hướng thư mục docs/ (file này)
├── SYSTEM_GUIDE.md                        # ★ Cẩm nang toàn diện v6.4 (dễ hiểu, có ví dụ, nhúng đủ sơ đồ)
├── momo_shieldops_spec.md                 # Đặc tả PRD / SRS chính tắc (v6.4)
├── architecture.md                        # Hồ sơ Quyết định Kiến trúc (ADRs 001–007)
├── benchmarks/                            # Báo cáo & dữ liệu thô Paired A/B Benchmark (Agent Harness v2)
├── pitch-deck/                            # Slide Chung kết 10 trang, kịch bản thuyết trình & tờ hướng dẫn BGK
├── references/                            # Tài liệu nghiên cứu & đặc tả phân hệ chuyên sâu
│   ├── enterprise_onboarding_walkthrough_spec.md # ★ Đặc tả Deploy Azure, Git-Native Runner, Tab Product & Walkthrough
│   ├── knowledge_graph_ui_spec.md         # Đặc tả UI Đồ thị Tri thức 2 tầng L1/L2 & 4 Lenses (PR #9)
│   └── open-source-analysis.md            # Mổ xẻ & đối chiếu 7 dự án bảo mật mã nguồn mở
├── superpowers/specs/                     # Ghi chép brainstorm thiết kế câu chuyện trải nghiệm BGK
├── diagrams/                              # Bộ sơ đồ SVG đã kiểm định (src/*.html) + 2 file Mermaid
│   ├── README.md                          # Danh mục sơ đồ chia theo nhóm + lệnh tái xuất
│   ├── *.svg                              # Các file SVG độc lập (offline system-font)
│   ├── p3-shield.md · p4-completion.md    # Sơ đồ tuần tự Mermaid bổ trợ
│   └── src/*.html                         # Các file HTML nguồn /diagram-design (1-1 với SVG)
└── pr-evidence/                           # Bằng chứng ảnh chụp trình duyệt Playwright E2E
    └── README.md                          # Mục lục các bộ ảnh chụp E2E gần nhất
```

> **Ghi chú về kế hoạch cũ (`docs/plans/`):** Toàn bộ kế hoạch triển khai `P1–P4` đã hoàn tất và được dọn khỏi thư mục làm việc để giữ kho gọn gàng (có thể khôi phục từ lịch sử git tại `62b5f8f` cho `P1–P3` và `5ea4b54` cho `P4`). Các hạng mục còn mở được theo dõi trực tiếp tại [`AGENTS.md`](../AGENTS.md) Mục 8 và [`SYSTEM_GUIDE.md`](SYSTEM_GUIDE.md) Mục 5.
