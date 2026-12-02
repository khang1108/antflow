# Danh mục 38 Sơ đồ Kiến trúc & Luồng Xử lý (`v6.3`, `v6.4` &amp; `v7.0 Zero-Leakage`)

Toàn bộ **38 sơ đồ SVG độc lập** dùng trong [`README.md`](../../README.md), [`docs/SYSTEM_GUIDE.md`](../SYSTEM_GUIDE.md), [`docs/[SPEC] - General.md`](../%5BSPEC%5D%20-%20General.md), [`docs/architecture.md`](../architecture.md), [`docs/references/knowledge_graph_ui_spec.md`](../references/knowledge_graph_ui_spec.md), [`docs/references/enterprise_onboarding_walkthrough_spec.md`](../references/enterprise_onboarding_walkthrough_spec.md), [`docs/references/v70_zero_leakage_architecture_spec.md`](../references/v70_zero_leakage_architecture_spec.md), [`backend/README.md`](../../backend/README.md), [`backend/src/README.md`](../../backend/src/README.md) và [`docs/paymesh-2026-benchmark/README.md`](../paymesh-2026-benchmark/README.md) đều được vẽ bằng `/diagram-design` dưới dạng file HTML độc lập trong `src/*.html` (bảng màu Editorial Light, chế độ offline system-font) và kiểm định 0 lỗi hình học.


> **Superseded by Red Team v2 (2026-12-01, PR #42).** Các sơ đồ dưới đây vẽ Arbiter như trọng tài **tất định** (differential oracle), Trust Gate `G1`–`G7`, biến thể held-out / `variant-adversary`, hoặc incident được mở trước campaign. Code hiện tại khác: chỉ `arbiter-judge` (LLM của Arbiter) xác nhận trên một instance hệ thống mới và phải trích dẫn request do chính phiên đó ghi; bản vá được chấm bằng 3 check §9 (`tests` → judge `patch` → `integrity`); mọi incident chỉ mở khi judge xác nhận (Flow C và threat watchdog khởi động campaign focused). Nguồn đúng: `backend/src/workflow/README.md` (sơ đồ mermaid), `docs/red-team-engine-design.md` §7, §9, §14 và `docs/red-team-v2-ui-handoff.md`. Các sơ đồ bị ảnh hưởng: `v63-paved-road`, `v63-defense-layers`, `exploration-vs-verification`, `v63-end-to-end-workflow`, `pipeline`, `p4-signal-convergence`, `p4-worker-swimlane`, `engagement`, `engagement-loop`, `finding-lifecycle`, `incident-states`, `v64-adversarial-ptt-loop`, `v70-end-to-end-security-workflow`, `v70-architecture-delta`, `architecture`. Chưa vẽ lại.

> **Agents, not workers (2026-12-02).** Các sơ đồ nhắc tới "8 Digital Workers", JD, capability grant, `Assignment` / `WorkSession` (ví dụ `p4-worker-swimlane`, `p4-completion.md`, `v64-hybrid-fsm-harness`) đã cũ: đội phản ứng giờ là agent markdown chia theo 4 team (`red`, `blue`, `arbiter`, `intel`), quyền là allowlist tool + `HUMAN_GATED_SCOPES` + trần theo team, và approval/event gắn trực tiếp vào incident. Nguồn đúng: `docs/plans/2026-12-02-agents-not-workers.md`, `backend/src/workforce/README.md`. Chưa vẽ lại.

---

## 1. Bộ 4 sơ đồ Tổng quan & Điểm sáng Cốt lõi (`v6.3` — khuyên xem trước)

| Sơ đồ | Loại / Mẫu ngữ nghĩa | Nội dung chính |
| :--- | :--- | :--- |
| [`v63-paved-road.svg`](v63-paved-road.svg) ([HTML](src/v63-paved-road.html)) | Architecture (*Secure Paved Road*) | 3 vùng tin cậy (`:4330`, `:4310` + Docker, `:4173`), lối đi hợp lệ qua Trust Gate và 2 đường cấm `HARD_DENY` |
| [`v63-defense-layers.svg`](v63-defense-layers.svg) ([HTML](src/v63-defense-layers.html)) | Layer Stack (*Compensating Layers*) | 4 lớp phòng thủ bù trừ chống Prompt Injection & Reward Hacking + rủi ro tồn dư trung thực |
| [`v63-competitive-quadrant.svg`](v63-competitive-quadrant.svg) ([HTML](src/v63-competitive-quadrant.html)) | Quadrant 2×2 | Định vị định tính AntFlow `v6.3` so với 7 dự án OSS và các nhóm công cụ hiện hữu |
| [`v63-human-ai-blueprint.svg`](v63-human-ai-blueprint.svg) ([HTML](src/v63-human-ai-blueprint.html)) | Service Blueprint (*Line of Visibility*) | Phân vai 5 chặng giữa Con người & UI (trên đường tầm nhìn) vs. 8 Digital Workers & Hạ tầng (dưới đường tầm nhìn) |

## 2. Kiến trúc Ba miền & Luồng Xử lý Đầu-Cuối

| Sơ đồ | Nội dung chính |
| :--- | :--- |
| [`backend-layers.svg`](backend-layers.svg) ([HTML](src/backend-layers.html)) | Layer Stack 6 tầng của `backend/src` sau khi tổ chức theo luồng (`workflow/`, `workforce/`, `shield/`, `platform/`, `engine/`) kèm các ngoại lệ import đã biết |
| [`backend-runtime.svg`](backend-runtime.svg) ([HTML](src/backend-runtime.html)) | Architecture runtime: hai server Fastify (`:4310`, `:4330`) dùng chung `container.ts`, lối ra Docker sandbox / staging replica / dịch vụ ngoài |
| [`architecture.svg`](architecture.svg) ([HTML](src/architecture.html)) | Kiến trúc kỹ thuật 3 miền chi tiết của AntFlow `v6.3` |
| [`exploration-vs-verification.svg`](exploration-vs-verification.svg) ([HTML](src/exploration-vs-verification.html)) | Triết lý lõi: Khám phá mở tối đa bằng AI · Kiểm chứng Zero-Trust tất định |
| [`v63-end-to-end-workflow.svg`](v63-end-to-end-workflow.svg) ([HTML](src/v63-end-to-end-workflow.html)) | Swimlane đầu-cuối 5 giai đoạn qua 3 mặt phẳng tin cậy |
| [`pipeline.svg`](pipeline.svg) ([HTML](src/pipeline.html)) | Pipeline phản ứng sự cố 24/7 (Luồng A · B · C → Đóng sự cố) |
| [`p4-signal-convergence.svg`](p4-signal-convergence.svg) ([HTML](src/p4-signal-convergence.html)) | Hội tụ 3 nguồn tín hiệu P4 về kiểu `ExploitSubject` duy nhất |
| [`p4-worker-swimlane.svg`](p4-worker-swimlane.svg) ([HTML](src/p4-worker-swimlane.html)) | Làn phối hợp thực thi và quản trị của đủ 8 Digital Workers + cổng con người |
| [`engagement.svg`](engagement.svg) ([HTML](src/engagement.html)) | Chuỗi đối kháng `Red ↔ Blue` cô lập ngữ cảnh và `FrozenImpactOracle` |
| [`engagement-loop.svg`](engagement-loop.svg) ([HTML](src/engagement-loop.html)) | Flowchart vòng lặp đối kháng Red↔Blue + Trust Gate `G1`–`G7` (fail-closed) dùng trong `backend/src/README.md` |
| [`incident-lifecycle.svg`](incident-lifecycle.svg) ([HTML](src/incident-lifecycle.html)) | State Machine Incident Lifecycle (`INCIDENT_TRANSITIONS`), một đường ray chung cho cả 3 nguồn tín hiệu |
| [`finding-lifecycle.svg`](finding-lifecycle.svg) ([HTML](src/finding-lifecycle.html)) | State Machine Finding Lifecycle (`FINDING_TRANSITIONS`), xác nhận → vá → kiểm chứng → Draft PR → merge |
| [`rollout-lifecycle.svg`](rollout-lifecycle.svg) ([HTML](src/rollout-lifecycle.html)) | State Machine Rollout Lifecycle (`ROLLOUT_TRANSITIONS`), canary trên staging, rollback không gỡ containment |

## 3. Đồ thị Tri thức Đa Repo (`L1/L2`) & Không gian SOC 3D

| Sơ đồ | Nội dung chính |
| :--- | :--- |
| [`fleet-knowledge-graph.svg`](fleet-knowledge-graph.svg) ([HTML](src/fleet-knowledge-graph.html)) | Multi-Repo `FleetKnowledgeGraph` (`HTTP`/`Kafka`/`MQ`/`gRPC`) & bán kính ảnh hưởng CVE |
| [`kg-ui-drilldown.svg`](kg-ui-drilldown.svg) ([HTML](src/kg-ui-drilldown.html)) | Điều hướng 2 tầng (`L1 Fleet` ↔ `L2 Service`), 4 Security Lenses & Inspector Rail `<=25` dòng |
| [`kg-ui-lenses-dataflow.svg`](kg-ui-lenses-dataflow.svg) ([HTML](src/kg-ui-lenses-dataflow.html)) | Luồng Backend Projector cắt ngọn `<=150` nút, `SecretRedactor` & bố cục 5 cột Barycenter |
| [`soc-war-room-chat.svg`](soc-war-room-chat.svg) ([HTML](src/soc-war-room-chat.html)) | Khuôn viên SOC 3D & `SOC War Room` kiểu Telegram chiếu một chiều |

## 4. State Machines & Mô hình Dữ liệu

| Sơ đồ | Nội dung chính |
| :--- | :--- |
| [`entities.svg`](entities.svg) ([HTML](src/entities.html)) | Quan hệ thực thể miền (ER / Domain Model) |
| [`incident-states.svg`](incident-states.svg) ([HTML](src/incident-states.html)) | Vòng đời `SecurityIncident` |
| [`containment-states.svg`](containment-states.svg) ([HTML](src/containment-states.html)) | Vòng đời `ContainmentAction` (chặn tạm, gia hạn, xác nhận deploy, gỡ) |
| [`rollout-states.svg`](rollout-states.svg) ([HTML](src/rollout-states.html)) | Vòng đời `Rollout` (Staging Canary & tự rollback `<5s`) |

## 5. Kiến trúc AntFlow vNext (`Blueprint v2` — `v6.4`)

| Sơ đồ | Loại / Mẫu ngữ nghĩa | Nội dung chính |
| :--- | :--- | :--- |
| [`v64-hybrid-fsm-harness.svg`](v64-hybrid-fsm-harness.svg) ([HTML](src/v64-hybrid-fsm-harness.html)) | Architecture (*3-Zone Harness*) | Hybrid-FSM `runWorkerLoop` (`generateText` + `prepareStep`, `unlockRequires`, `submitRunwaySteps`), nén 5 quan sát + `OutputOffloader` + `purifySandboxReport`, `DoomLoopDetector` + `SilentModelRefusalError`, AST-Stratified ACI (`astContext`, `edit_file_block` tự hoàn tác, `symbol_skeleton`) và đủ 8 Digital Workers nâng cấp |
| [`v64-adversarial-ptt-loop.svg`](v64-adversarial-ptt-loop.svg) ([HTML](src/v64-adversarial-ptt-loop.html)) | Architecture (*I-6 Isolation Loop*) | Red `SurfaceAttackTree (PTT)` + `fintechMutators` + `scenarioRunner.mjs` v2 qua bức tường cô lập I-6 `IncidentBlackboard` (`projectForRed` vs `projectForBlue` + `CounterexampleRegistry` + `duplicate_diff`) và Blue `unlockRequires` FSM → `FrozenImpactOracle` → `TrustGate G1–G7` (3× `G4` &amp; `G6`) → Single-Use Approval → Draft PR |
| [`v64-ab-benchmark-results.svg`](v64-ab-benchmark-results.svg) ([HTML](src/v64-ab-benchmark-results.html)) | Dumbbell Chart (*Empirical A/B*) | So sánh định lượng cặp `Without Blueprint v2 (v1)` vs `With Blueprint v2 (v2)` qua 8 chỉ số chuẩn hóa `0%→100%` trên 4 dataset học thuật (`SecBench.js`, `CyberSecEval v2`, `SWE-bench Lite`, `CVE-Bench`) |
| [`v64-cicd-onboarding-highlevel.svg`](v64-cicd-onboarding-highlevel.svg) ([HTML](src/v64-cicd-onboarding-highlevel.html)) | High-Level (*Parametric 5×3*) | Luồng tổng quan 5 pha ngang (`CI/CD Inputs` → `Onboard & Graph` → `Image Build` → `Isolated PoC` → `Gateway & PR`) kết hợp 3 dải dọc (`Orchestration`, `Security`, `Observability`) cho CI/CD Target Onboarding &amp; Git-Native Sandbox |
| [`v64-cicd-sandbox-architecture.svg`](v64-cicd-sandbox-architecture.svg) ([HTML](src/v64-cicd-sandbox-architecture.html)) | Architecture (*Secure Paved Road*) | Kiến trúc 3 vùng tin cậy cho `pipeline.yaml`, kho `.env` mã hóa `AES-256-GCM` (`Secret-Blind`), Docker Runner hai pha (`/opt/antflow-deps` → `--network=none`), đồng bộ Shield Gateway và 2 ranh giới chặn cứng (`BLOCK SSRF`, `HARD DENY`) |

## 6. PayMesh 2026 Microservices Security Benchmark

| Sơ đồ | Loại / Mẫu ngữ nghĩa | Nội dung chính |
| :--- | :--- | :--- |
| [`paymesh-2026-architecture.svg`](paymesh-2026-architecture.svg) ([HTML](src/paymesh-2026-architecture.html)) | Architecture (*3-Service Polyglot Mesh*) | Tam giác `paymesh-edge` (`:4111` TS), `paymesh-ledger` (`:4112` TS) và `paymesh-partner-hub` (`:4113` Python) qua HTTP, Kafka (`paymesh.settlement.events`) &amp; RabbitMQ (`paymesh.partner.webhook`) dưới Shield Gateway (`:4330`) và `FleetKnowledgeGraph` |
| [`paymesh-2026-vuln-map.svg`](paymesh-2026-vuln-map.svg) ([HTML](src/paymesh-2026-vuln-map.html)) | Architecture (*Attack &amp; Verification Map*) | Ánh xạ 4 lớp lỗ hổng thực chiến (`CVE-2025-29927`, `CVE-2026-25223`, `OWASP MCP03:2025` / `CVE-2025-54136`, Split-Lock Saga Race) tới `FleetKnowledgeGraph`, Red↔Blue PoC, Shield `:4330`, `Trust Gate G1–G7` &amp; Draft PR |

## 7. Kiến trúc AntFlow `v7.0` Zero-Leakage (`Universal CPG + Sub-Loop Harness + 2xx Behavioral Runtime`)

| Sơ đồ | Loại / Mẫu ngữ nghĩa | Nội dung chính |
| :--- | :--- | :--- |
| [`v70-architecture-delta.svg`](v70-architecture-delta.svg) ([HTML](src/v70-architecture-delta.html)) | Architecture Delta (*Before vs. After*) | Đối chiếu kiến trúc `v6.4` (regex gắn miền/fixture, budget bước phẳng, phụ thuộc `invariantProbes`) sang `v7.0` Zero-Leakage qua 3 trụ cột |
| [`v70-universal-code-api-graph.svg`](v70-universal-code-api-graph.svg) ([HTML](src/v70-universal-code-api-graph.html)) | Architecture (*L2 CPG + L1 APIGraph*) | Luồng biên dịch `Universal CPG (L2)` (TS Compiler API + Python `ast`, 2-way `calls`, `inputSchemaFields`, `TX_SCOPE` vs `hasAwaitBetweenReadAndWrite`) nối sang `Cross-Repo APIGraph (L1)` (`CrossServiceTrustGap`) |
| [`v70-hierarchical-agent-harness.svg`](v70-hierarchical-agent-harness.svg) ([HTML](src/v70-hierarchical-agent-harness.html)) | Architecture (*Sub-Loop Harness*) | Lead Surface Planner ➔ Scoped Deep-Dive Sub-Loops, `Pinned Investigation Scratchpad` (`update_scratchpad` redacted), `TargetArchitectureProfileStore` cô lập theo `(orgId, targetId, commitSha)` và `ProgressStepBudget` |
| [`v70-end-to-end-security-workflow.svg`](v70-end-to-end-security-workflow.svg) ([HTML](src/v70-end-to-end-security-workflow.html)) | Swimlane (*End-to-End Security Workflow*) | Luồng đầu-cuối qua 4 làn: 4 bộ dò hành vi `2xx` dựa trên đồ thị (`concurrency_race_burst`, `schema_payload_drift`, `bola_enumeration`, `trust_sequence_drift`) ➔ Triage/Recon/Red↔Blue ➔ Blind Contract-Driven `Trust Gate G3` (`schemaBlindFuzzer`) ➔ Draft PR |
| [`v70-contextual-watchdog-v2.svg`](v70-contextual-watchdog-v2.svg) ([HTML](src/v70-contextual-watchdog-v2.html)) | Architecture (*Contextual Risk Engine*) | **Contextual Watchdog v2:** OSV/Lookup + Lockfile đa hệ sinh thái (`pnpm`, `yarn`, `uv`, `Pipfile`, `prod`/`dev_only`, `traceDirectImporters` BFS) + Radar 2/Flow C qua `contextualRisk.ts` (`0` token, `CPG L2`/`APIGraph L1`/Gateway), lọc nhiễu `dev_only`/`uncalled`, lưu SQLite `0004` (`queued_by_impact`) và điều phối theo `systemImpactScore DESC` tới Capsule UI |

## 8. Tài liệu Sơ đồ Tuần tự Mermaid bổ trợ

- [`p3-shield.md`](p3-shield.md): Sơ đồ tuần tự Shield Gateway, chặn tạm cần duyệt và Staging Canary.
- [`p4-completion.md`](p4-completion.md): Sơ đồ hội tụ P4 và Khuôn viên 3D hợp nhất kèm War Room.

---

## Lệnh kiểm định & tái xuất SVG

```bash
SKILL="../../.agents/skills/diagram-design"
DIAGRAMS=(
  v63-paved-road
  v63-defense-layers
  v63-competitive-quadrant
  v63-human-ai-blueprint
  exploration-vs-verification
  v63-end-to-end-workflow
  pipeline
  p4-signal-convergence
  fleet-knowledge-graph
  kg-ui-drilldown
  kg-ui-lenses-dataflow
  containment-states
  engagement
  rollout-states
  p4-worker-swimlane
  entities
  incident-states
  architecture
  soc-war-room-chat
  v64-hybrid-fsm-harness
  v64-adversarial-ptt-loop
  v64-ab-benchmark-results
  v64-cicd-onboarding-highlevel
  v64-cicd-sandbox-architecture
  paymesh-2026-architecture
  paymesh-2026-vuln-map
  v70-architecture-delta
  v70-universal-code-api-graph
  v70-hierarchical-agent-harness
  v70-end-to-end-security-workflow
  v70-contextual-watchdog-v2
)
for f in "${DIAGRAMS[@]}"; do
  python3 "$SKILL/scripts/self_check.py" --offline "src/$f.html"
  python3 "$SKILL/scripts/verify_geometry.py" "src/$f.html"
  python3 "$SKILL/scripts/export_svg.py" "src/$f.html" "$f.svg" --system-fonts
done
```

Xem nhanh bất kỳ SVG nào dưới dạng PNG: `rsvg-convert -w 1280 <name>.svg -o /tmp/<name>.png`.
