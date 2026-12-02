# `backend/src/` — bản đồ mã nguồn (`v8.0`)

Trang này là mục lục để bắt đầu đọc code. Chi tiết từng phần nằm trong README của thư mục đó và trong [`../README.md`](../README.md) (walkthrough backend: API, schema, invariant).

## Đọc theo thứ tự này

1. [`workflow/README.md`](./workflow/README.md): sơ đồ mermaid toàn bộ luồng, từ tín hiệu → campaign → judge → incident → Blue → duyệt, và agent nào chạy ở bước nào.
2. [`workforce/README.md`](./workforce/README.md): đội agent markdown, harness, quyền của agent.
3. [`container.ts`](./container.ts): DI root, nơi mọi repository, service và step của pipeline được ráp lại. Muốn thêm module mới thì xem chỗ này trước. [`app.ts`](./app.ts) dựng Fastify từ container, [`server.ts`](./server.ts) khởi động.

## Các tầng

Chiều import chính đi xuống: `api / container → workflow → workforce / shield → platform / integrations → engine → contracts / core / db`.

| Thư mục | Vai trò | Bắt đầu từ |
| :--- | :--- | :--- |
| [`workflow/`](./workflow/README.md) | *Khi nào* việc chạy: 3 nguồn tín hiệu (`signals/`), campaign Red và advisory chain (`campaign/`), aggregate incident (`incident/`), pipeline (`pipeline/`) | [`incidentPipeline.ts`](./workflow/pipeline/incidentPipeline.ts), [`advisoryChain.ts`](./workflow/campaign/advisoryChain.ts), [`incidents.stateMachine.ts`](./workflow/incident/incidents.stateMachine.ts) |
| [`workforce/`](./workforce/README.md) | *Ai* làm và *suy luận thế nào*: 21 agent trong `agents/<team>/*.md` (red, blue, arbiter, intel), harness, judge, kiểm chứng bản vá | [`agentPermissions.ts`](./workforce/harness/agentPermissions.ts), [`agentHarness.ts`](./workforce/harness/agentHarness.ts), [`judge.ts`](./workforce/roles/arbiter/judge.ts) |
| `shield/` | Bảo vệ runtime: Shield Gateway `:4330`, rule chặn tạm (luôn chờ người duyệt), canary trên staging | [`gateway/`](./shield/gateway/), [`containment/`](./shield/containment/), [`rollouts/`](./shield/rollouts/) |
| `platform/` | Quản trị: auth, cấu hình agent theo team / agent, duyệt bốn mắt, policy, target và rules of engagement, thông báo | [`agents/`](./platform/agents/), [`activationRequests.ts`](./platform/governance/activationRequests.ts), [`auth/`](./platform/auth/README.md) |
| `integrations/` | GitHub (App, Draft PR, poll trạng thái PR) và LLM (vault provider, model registry, ghi chi phí) | [`github/`](./integrations/github/), [`llm/`](./integrations/llm/) |
| `engine/` | Năng lực kỹ thuật không gắn miền: code graph 0 token, sandbox Docker đã harden, guardrail | [`code-graph/`](./engine/code-graph/README.md), [`sandbox/`](./engine/sandbox/), [`guardrails/`](./engine/guardrails/) |
| `api/v1/` | Route handler, mount dưới prefix có version | [`api/v1/`](./api/v1/) |
| `contracts/`, `core/`, `db/` | Kiểu miền + schema Zod; env, lỗi, auth guard, `boundedFetch`, queue; schema Drizzle SQLite | [`schema.ts`](./db/schema.ts), [`0001_schema.sql`](./db/migrations/0001_schema.sql), [`boundedFetch.ts`](./core/http/boundedFetch.ts) |

## Những bảo đảm cần giữ khi sửa code

- **Quyền của agent là code:** agent chỉ gọi được tool có trong markdown của nó (`assertToolsAllowlisted`). Không agent nào gọi được `HUMAN_GATED_SCOPES` (push, PR, apply patch, apply chặn tạm). Mỗi team có trần quyền riêng. Mọi lệnh gọi có scope đều được audit với actor `agent:<name>`.
- **Chỉ judge mở incident:** [`verdictBoundary.ts`](./workforce/roles/arbiter/verdictBoundary.ts) hạ mọi verdict `confirmed` / `fixed` không trích dẫn PoC đã phát lại và một control.
- **Bản vá qua 3 check:** [`patchVerification.ts`](./workforce/roles/arbiter/patchVerification.ts) chạy test của repo, rồi một phiên judge `patch` trên hệ thống mới, rồi kiểm tra tính toàn vẹn của diff.
- **Approval dùng một lần:** `pending → approved → consumed` theo `actionFingerprint`.
- **Bí mật không rời backend:** mọi HTTP ra ngoài đi qua `boundedFetch`; env của tiến trình con được lọc; tool output, log và audit đều qua `SecretRedactor`.
- **Migration:** chỉ có baseline `0001_schema.sql`, migration tiếp theo là `0002`. Không sửa migration đã áp.

Danh sách invariant đầy đủ kèm file test: [`../README.md`](../README.md) và [`../../AGENTS.md`](../../AGENTS.md) Mục 6.
