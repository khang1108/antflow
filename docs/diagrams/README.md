# Sơ đồ AntFlow (`v8.0`)

Các sơ đồ còn hiệu lực với code bản chốt `v8.0`. Mỗi sơ đồ là một file HTML độc lập trong `src/` (vẽ bằng `/diagram-design`) và một bản SVG xuất ra. Các sơ đồ của những phiên bản trước (v6.3, v6.4, v7.0: Trust Gate, oracle tất định, 8 Digital Workers) đã bị xóa khỏi repo và vẫn còn trong lịch sử git.

Luồng tổng thể hiện hành (tín hiệu → campaign → judge → Blue → người duyệt) nằm ở sơ đồ mermaid trong [`backend/src/workflow/README.md`](../../backend/src/workflow/README.md).

## Sơ đồ tổng quan cho README

| Sơ đồ | Nội dung |
| :--- | :--- |
| [`readme/antflow-overview-dark.png`](readme/antflow-overview-dark.png) ([HTML](readme/antflow-overview-dark.html)) | Kiến trúc tổng quan (template dark): 3 nguồn tín hiệu → Red campaign → `arbiter-judge` → Blue vá và kiểm chứng → người duyệt Draft PR |

## Backend

| Sơ đồ | Nội dung |
| :--- | :--- |
| [`backend-layers.svg`](backend-layers.svg) ([HTML](src/backend-layers.html)) | Các tầng của `backend/src` theo luồng (`workflow/`, `workforce/`, `shield/`, `platform/`, `engine/`) và các ngoại lệ import đã biết |
| [`backend-runtime.svg`](backend-runtime.svg) ([HTML](src/backend-runtime.html)) | Hai server Fastify (`:4310`, `:4330`) dùng chung `container.ts`; lối ra Docker sandbox, staging replica, dịch vụ ngoài |

## State machine

| Sơ đồ | Nội dung |
| :--- | :--- |
| [`incident-lifecycle.svg`](incident-lifecycle.svg) ([HTML](src/incident-lifecycle.html)) | Vòng đời incident (`INCIDENT_TRANSITIONS`), chung cho cả 3 nguồn tín hiệu |
| [`containment-states.svg`](containment-states.svg) ([HTML](src/containment-states.html)) | Vòng đời rule chặn tạm: luôn chờ người duyệt, hết hạn ≤ 7 ngày |
| [`rollout-states.svg`](rollout-states.svg) ([HTML](src/rollout-states.html)) | Vòng đời rollout canary trên staging |
| [`rollout-lifecycle.svg`](rollout-lifecycle.svg) ([HTML](src/rollout-lifecycle.html)) | `ROLLOUT_TRANSITIONS`; rollback không bao giờ gỡ chặn tạm |
| [`p3-shield.md`](p3-shield.md) | Sơ đồ tuần tự mermaid: Shield Gateway, chặn tạm cần duyệt, staging canary |

## Đồ thị tri thức đa repo

| Sơ đồ | Nội dung |
| :--- | :--- |
| [`fleet-knowledge-graph.svg`](fleet-knowledge-graph.svg) ([HTML](src/fleet-knowledge-graph.html)) | `FleetKnowledgeGraph` đa repo (HTTP / Kafka / MQ / gRPC) và bán kính ảnh hưởng |
| [`kg-ui-drilldown.svg`](kg-ui-drilldown.svg) ([HTML](src/kg-ui-drilldown.html)) | Điều hướng 2 tầng `L1 Fleet` ↔ `L2 Service` |
| [`kg-ui-lenses-dataflow.svg`](kg-ui-lenses-dataflow.svg) ([HTML](src/kg-ui-lenses-dataflow.html)) | Projector phía backend: cắt ngọn nút, redact, bố cục cột |

## Kiểm định và xuất lại

```bash
SKILL=~/.claude/skills/diagram-design
for f in backend-layers backend-runtime incident-lifecycle containment-states rollout-states \
         rollout-lifecycle fleet-knowledge-graph kg-ui-drilldown kg-ui-lenses-dataflow; do
  python3 "$SKILL/scripts/self_check.py" --offline "src/$f.html"
  python3 "$SKILL/scripts/verify_geometry.py" "src/$f.html"
  python3 "$SKILL/scripts/export_svg.py" "src/$f.html" "$f.svg" --system-fonts
done
```
