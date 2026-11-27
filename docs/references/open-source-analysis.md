# Phân tích Chuyên sâu Kiến trúc Backend & Workflow của 7 Dự án Open-Source Security / Multi-Repo

> **Ngày lập:** `2026-11-24`  
> **Phạm vi:** Mổ xẻ trực tiếp từ source code của 7 repository đã shallow-clone trong `third_party/` (`ARTEX`, `strix`, `shannon`, `PentestGPT`, `cai`, `buttercup`, `rewrite`), đối chiếu với **AntFlow** (giai đoạn P2 Trust Gate và tầm nhìn **Multi-Repo Coordinated Response**).  
> **Nguyên tắc bằng chứng:** Mọi tên file, hàm, struct/class, queue, biến môi trường và cơ chế trong tài liệu này đều được kiểm chứng trực tiếp trên mã nguồn tại các commit `HEAD` ghi nhận ở bảng dưới.

---

## 1. Tóm tắt điều hành & Bản đồ Hệ sinh thái (Executive Summary)

### 1.1 Danh sách 7 Repository đối chứng

| # | Dự án | Thư mục local | HEAD Commit | Ngôn ngữ / Runtime chính | Nhóm kiến trúc (Archetype) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Strix** (`usestrix/strix`) | `third_party/strix` | `00912af` (`main`) | Python >=3.12 (`openai-agents`, LiteLLM, Docker, Caido, Go TUI) | Autonomous Multi-Agent Pentest Platform |
| 2 | **Shannon** (`KeygraphHQ/shannon`) | `third_party/shannon` | `d72c082` (`main`) | TypeScript / Node >=22 (Temporal, `pi` harness, Playwright, Typst) | Durable Enterprise Pentest Pipeline + Agentic SAST |
| 3 | **ARTEX** (`BaaRai/ARTEX`) | `third_party/ARTEX` | `0c64c39` (`main`) | Go 1.26 (`Norma`, PostgreSQL, `go-mitmproxy`, SQLite+FTS5) | Dual-Graph Planner/Worker Pentest Engine + Intercept Guard |
| 4 | **PentestGPT** (`GreyDGL/PentestGPT`) | `third_party/PentestGPT` | `e8b1bb7` (`main`) | Python >=3.12 (SQLite kernel, `unified-agent` / Claude Code & Codex) | Transactional State Kernel (`Supervisor`/`Executor`) & PTT CLI |
| 5 | **CAI** (`aliasrobotics/cai`) | `third_party/cai` | `6dc7925` (`archive` v1.1.5) | Python >=3.10 (Forked `openai-agents`, FastAPI, LiteLLM, `ctr`) | Multi-Agent Cybersecurity SDK, Swarm Handoffs & Game-Theoretic CTR |
| 6 | **Buttercup** (`trailofbits/buttercup`) | `third_party/buttercup` | `298c01f` (`main`) | Python + OSS-Fuzz + Redis Streams + Protobuf + LangGraph + Wasmtime | Distributed Cyber Reasoning System (Find + Verify + Patch + Re-Verify) |
| 7 | **OpenRewrite** (`openrewrite/rewrite`) | `third_party/rewrite` | `7ff8638` (`v8.116.0`) | Java (Gradle, `javac` compiler, ASM, Jackson Smile, JSON-RPC) | Deterministic Lossless Semantic Tree (LST) Refactoring Engine |

### 1.2 Phân loại 4 Hình mẫu Kiến trúc & Vị trí của AntFlow

```mermaid
flowchart LR
  subgraph G1["1. Autonomous Pentest Agents (Find + Prove)"]
    STRIX["Strix\nTree Agents + 1 Kali + Caido"]
    ARTEX["ARTEX\nDual-Graph + Lease Workers + MITM"]
    CAI["CAI\nHandoffs + Contest Workers + CTR"]
    PGPT["PentestGPT\nSQLite Revision Kernel + Supervisor/Executor"]
  end

  subgraph G2["2. Durable Enterprise Pentest Pipeline"]
    SHAN["Shannon\nTemporal DAG + Git Checkpoints + Capella SAST"]
  end

  subgraph G3["3. Distributed Cyber Reasoning System (CRS)"]
    BCUP["Buttercup\n13 Redis Streams + Fuzz/SeedGen + 11-node Patcher + POVReproducer"]
  end

  subgraph G4["4. Deterministic Multi-Repo LST Engine"]
    ORW["OpenRewrite\njavac Type-Attributed LST + RecipeScheduler + JGit Diff"]
  end

  ANT["AntFlow (P2 + Multi-Repo Vision)\nFederated Security Graph + Red<->Blue + ContractProposal\n+ Multi-Service Oracle (Version-Skew) + Trust Gate G1-G7\n+ Governed Workforce (IAM + Action-Bound Linked PRs)"]

  G1 -->|"Hoc: Receipt grounding, dataEnvelope,\nPinnedDialer, _TurnGuardModel, budget reserve"| ANT
  G2 -->|"Hoc: Git checkpoint rollback,\npartial lane degradation"| ANT
  G3 -->|"Hoc: Dual Oracle, POVReproducer,\n11-node Patcher + Reflection"| ANT
  G4 -->|"Hoc: Type-attributed LST + structural sharing\ncho deterministic recipe fixes"| ANT
```

---

## 2. Strix (`third_party/strix`)

### 2.1 Tech Stack & Bản đồ Module Backend
- **Stack (`pyproject.toml`):** Python `>=3.12`, `openai-agents[litellm]>=0.19.0,<0.20` (`SandboxAgent`, `Runner`, `SQLiteSession`, `RunHooks`), `litellm>=1.101.0`, `docker>=7.1.0`, `caido-sdk-client>=0.2.0`, `pydantic>=2.11.3`, `cvss>=3.2`, `jinja2`, `reportlab`, Go TUI sidecar (`strix/interface/tui/cmd/strix-tui`), React web run viewer (`strix/interface/viewer/`).

| Module / File | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| `strix/core/` | `runner.py` (`run_strix_scan`), `agents.py` (`AgentCoordinator`, `AgentRuntime`), `execution.py` (`run_agent_loop`, `_start_child_runner`), `hooks.py` (`ReportUsageHooks`), `sessions.py` (`_PooledConnectionSession`) | Orchestrator đơn tiến trình, đồ thị agent động, mailbox, session SQLite và ép budget |
| `strix/agents/` | `factory.py` (`build_strix_agent`), `prompt.py`, `prompts/{system_prompt,scope}.jinja` | Khởi tạo `SandboxAgent` (~42 `@function_tool` + SDK `Filesystem`/`Shell`) và ghép skills |
| `strix/config/` | `models.py` (`StrixProvider`, `_TurnGuardModel`, `_CodexResponsesModel`), `tool_call_arguments.py`, `tool_call_ids.py`, `tool_call_limits.py` | Định tuyến model, sửa JSON tool-call lỗi, chống trùng ID, timeout streaming |
| `strix/llm/` | `compaction.py` (`maybe_compact`), `context_budget.py`, `warmup.py` | Compaction giữ nguyên cặp tool-call/result và kiểm tra context window |
| `strix/runtime/` | `session_manager.py`, `docker_client.py` (`StrixDockerSandboxClient`), `caido_bootstrap.py`, `backends.py` | Vòng đời 1 Kali container/scan và Caido MITM sidecar (`:48080`) |
| `strix/tools/` | `agents_graph/tools.py`, `proxy/{tools,caido_api}.py`, `reporting/tool.py`, `threat_model/tools.py`, `coverage/tools.py`, `mcp/{registry,client,agent_tools}.py`, `finish/tool.py`, `output_store.py` | Tool điều phối cây agent, truy vấn Caido GraphQL, shared JSON stores, lazy MCP |
| `strix/report/` | `state.py` (`ReportState`), `dedupe.py` (`check_duplicate`), `sarif.py`, `writer.py`, `usage.py` | Lưu findings toàn cục, LLM deduplication judge, xuất Markdown/CSV/SARIF |
| `containers/` | `Dockerfile`, `docker-entrypoint.sh`, `opengrep-rules/` | Image `kalilinux/kali-rolling:latest` kèm scanner, Chromium, `caido-cli` |

### 2.2 Kiến trúc Backend & Mô hình Trạng thái
- **Process Topology:** Một tiến trình Python `asyncio` trên host (`run_strix_scan`) điều khiển **1 Docker container Kali sống xuyên suốt phiên quét**, bên trong chạy sẵn sidecar `caido-cli` (`:48080`). Không có workflow engine rời hay DB server.
- **Đồ thị Agent hình cây (Dynamic Tree Hierarchy):** Khởi đầu bằng 1 `Root Agent` (`parent_id=None`, bị `<root_agent_directive>` trong `system_prompt.jinja` cấm tự scan trực tiếp). Bất kỳ agent nào có thể gọi `create_agent` -> `spawn_child_agent` -> `_start_child_runner` (`execution.py`) để sinh `asyncio.Task` con (`agent-<name>-<child_id>`). Mọi agent con dùng chung **cùng 1 container, `/workspace`, và Caido proxy**.
- **Giao tiếp & Đồng bộ (`strix/core/agents.py`):** `AgentCoordinator` (bọc bởi `asyncio.Lock`) cấp cho mỗi agent một `AgentRuntime` gồm `mailbox`, `asyncio.Event` (`wake`), `stream` và `SQLiteSession`. `send_message_to_agent` đẩy tin vào mailbox và gọi `wake` (hoặc `stream.cancel(mode="immediate")` ở chế độ interactive). `wait_for_agents` đưa agent vào trạng thái chờ (trần 300s); `consume_pending()` đổ tin vào `SQLiteSession`. Nếu child crash/stall, `notify_parent_on_terminal` / `_notify_parent_on_stall` báo ngay cho cha.
- **Lưu trữ trạng thái:**
  - Lịch sử hội thoại từng agent lưu trong `{run_dir}/.state/agents.db` qua `_PooledConnectionSession` (`sessions.py`) dùng `WeakKeyDictionary` làm lock ghi.
  - Graph snapshot (`statuses`, `parent_of`, `names`, `mailboxes`, `recovery_counts`, budget flags) ghi atomic vào `{run_dir}/.state/agents.json` sau mỗi thay đổi để phục vụ `strix --resume`.
  - Shared state dùng singleton dict trong process + flush atomic ra `coverage.json`, `threat_models.json` (key theo target/git remote), `notes.json`, `todos.json`, và `ReportState`.

### 2.3 Sơ đồ Kiến trúc & Workflow (Strix)

```mermaid
flowchart TD
  CLI["CLI main.py / cli.py\nparse_arguments + warm_up_llm"] --> RUN["run_strix_scan (core/runner.py)\nHydrate .state/ + ReportState"]
  RUN --> SB["session_manager.create_or_reuse()\n1 Kali Container + /workspace + Caido :48080"]
  RUN --> ROOT["Root Agent (SandboxAgent)\n_run_until_lifecycle()"]

  ROOT -->|"create_agent() / spawn_child_agent()"| COORD["AgentCoordinator (asyncio.Lock)\nmailboxes + wake Event + agents.json"]
  COORD -->|"asyncio.Task child"| SUB1["Recon / Threat-Model Agent\nsave_threat_model + record_coverage"]
  COORD -->|"asyncio.Task child"| SUB2["Specialist Vuln Agents (1-3 skills)\nexec_command + agent-browser + Caido"]

  SUB1 -->|"Shared Container /workspace"| SB
  SUB2 -->|"Global _CAIDO_CALL_LOCK"| SB
  SUB2 -->|"agent_finish -> filed_reports"| COORD

  SUB2 -->|"create_vulnerability_report"| REP["reporting/tool.py\nCVSS3 + existing_request_ids()\n+ _validate_fix_verification"]
  REP --> DED["report/dedupe.py\ncheck_duplicate (CVE deterministic + LLM Judge)"]
  DED --> ART["ReportState\nrun.json, vulnerabilities/*.md, findings.sarif"]
  ROOT -->|"finish_scan (blocks if ACTIVE_STATUSES)"| ART
```

### 2.4 Phân tích Workflow từng bước
1. **Khởi tạo & Preflight (`cli.py` -> `runner.py`):** `parse_arguments()` phân giải target (code local, git URL, domain/URL, IP) và `diff_scope`. `warm_up_llm()` chạy `preflight_model_connection()`. Nếu resume, `runner.py` phục hồi `agents.json`, kiểm tra `agents.db`, nạp lại `todos`/`notes`/`coverage`/`threat_models`.
2. **Dựng Sandbox & MCP (`runtime/session_manager.py`):** Tạo container Kali, bind mount code local vào `/workspace/<subdir>`, đẩy `extra_files` qua PAX tar (`stage_extra_files`), khởi động async `bootstrap_caido()`, đăng ký `_spill_to_workspace` (đẩy output quá dài ra `/workspace/.tool-output/<uuid>.txt`), và warmup các MCP server (`max_concurrency=6`) qua `McpRegistry` (truy cập lazy bằng `list_mcps`/`describe_mcp`/`call_mcp`).
3. **Vòng lặp Agent (`execution.py`):** `build_strix_agent()` gắn `_finish_tool_use_behavior` nên `Runner.run_streamed()` **chỉ dừng** khi agent gọi tool kết thúc (`finish_scan` hoặc `agent_finish`) trả về `{"success": true, "<completion_key>": true}`. Nếu LLM chỉ trả text, `_append_tool_required_message()` ép gọi tool lại.
4. **Recon -> Exploit (Non-deterministic theo prompt):** `Root` theo chỉ dẫn `skills/coordination/root_agent.md` để gọi subagent chạy `opengrep`/`ast-grep`/`trufflehog`/`gitleaks`/`trivy`, lưu `ThreatModel`, ghi `coverage`, rồi tạo specialist subagents cho từng bề mặt tấn công (có thể kế thừa `turn_input` đã xóa ảnh).
5. **Báo cáo & Dedupe (`reporting/tool.py`, `dedupe.py`):** `create_vulnerability_report` bắt buộc có `poc_script_code`, `evidence`, `assumptions`, `counterevidence`, `confidence`, `cvss_breakdown`, kiểm tra `http_exchange_ids` có thật trong Caido (`existing_request_ids()`), và kiểm tra `fix_verification` 4 phần nếu có `fix_after`. `check_duplicate()` kiểm tra trùng CVE tất định rồi gọi LLM Judge (`STRIX_DEDUPE_MODEL`) trước khi ghi file. *(Lưu ý: bản OSS không có worktree patching tự động, không có Execution Oracle chạy lại test suite, và không tạo GitHub PR — `factory.py:571` chú thích các tool review PR nằm ở bản thương mại `strix-pro`.)*
6. **Kết thúc (`finish/tool.py`):** `finish_scan` chặn nếu còn child trong `ACTIVE_STATUSES` (trừ khi hết budget 90%), tổng hợp `skill_coverage_gaps`, xuất `penetration_test_report.md` / `findings.sarif` và dọn container trong `finally`.

### 2.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **Sandbox & Tooling (`containers/Dockerfile`, `docker_client.py`):** Image `kali-rolling` cài sẵn `nmap`, `sqlmap`, `nuclei`, `ffuf`, `httpx`, `interactsh-client`, `opengrep`, `trivy`, `chromium`, `agent-browser`, `caido-cli`. Mọi truy cập Caido GraphQL tuần tự hóa qua `_CAIDO_CALL_LOCK` do SDK không thread-safe. `exec_command` ép `workdir` nằm trong `/workspace`, giới hạn `max_output_tokens = 8000` và cắt tool result ở 2,000 dòng / 50 KiB (spill phần dư ra file). Khi `protect_metadata=True`, `.git`, `.agents`, `.codex` được overlay mount `:ro` (`_metadata_mounts`).
- **Khoảng trống cô lập Sandbox:** `Dockerfile:44` cấp `pentester ALL=(ALL) NOPASSWD:ALL`; `docker_client.py:255` gắn mặc định `NET_ADMIN` và `NET_RAW` cùng `host.docker.internal:host-gateway`; giới hạn RAM/CPU/PID (`STRIX_SANDBOX_MEM_LIMIT`, `STRIX_SANDBOX_CPUS`, `STRIX_SANDBOX_PIDS_LIMIT`) là **opt-in** (mặc định không giới hạn); egress mạng mở mặc định.
- **LLM Routing & Resilience (`strix/config/models.py`, `llm/compaction.py`, `core/hooks.py`):**
  - `StrixProvider` phân tuyến OpenAI native (Responses vs Chat Completions), `chatgpt/*` (`_CodexResponsesModel` OAuth), hoặc `LitellmModel`.
  - Wrapper `_TurnGuardModel` chuẩn hóa tool-call IDs (`TurnCallIdRewriter`), sửa JSON tool arguments lỗi (`repair_input`), chặn tối đa `32` tool call/turn (`LLM_MAX_TOOL_CALLS_PER_TURN`), tách prompt cache prefix tại thẻ `<cache_point>`, và áp đặt 3 timeout độc lập (`120s` first-event, `300s` idle, `600s` total).
  - Retry đa tầng: SDK `DEFAULT_MODEL_RETRY` (5 lần, backoff `2s->90s`) + outer loop (`3` lần strip ảnh lỗi, `2` lần ép compaction khi tràn context, `5` lần transient, `_salvage_stream_to_session`).
  - `maybe_compact()` chạy trước mỗi cycle: giữ nguyên `keep_tokens=8000` mới nhất tại điểm `_open_calls_at() == 0` để **không cắt đôi cặp tool-call/tool-result**, tóm tắt phần đầu và thay thế atomic theo `expected_len`.
  - `ReportUsageHooks` phát cảnh báo tại 70%/85%/95% budget/`max_turns` (500). Với `budget_policy="stop"`, subagent bị dừng cứng ở **90%** (`_SUBAGENT_BUDGET_RESERVE = 0.90`, `SubagentBudgetReservedError`) để chừa 10% cho Root Agent viết báo cáo cuối.

### 2.6 Điểm mạnh & Điểm yếu kiến trúc (Strix)
- **Điểm mạnh:** Hệ sinh thái tool + 70+ skills cực dày; bắt buộc `http_exchange_ids` đối chiếu Caido thật; kỹ thuật bảo vệ LLM call (`_TurnGuardModel`, compaction giữ cặp tool-call, dự trữ 10% budget cho Root, crash-resume qua `agents.db` + `agents.json`).
- **Điểm yếu:** (1) Không có pipeline vá code / worktree / test oracle / PR trong bản OSS; (2) Container quá rộng quyền (`NOPASSWD:ALL`, `NET_ADMIN`/`NET_RAW`, không giới hạn tài nguyên mặc định) và toàn bộ subagent dùng chung 1 container mutable; (3) Singleton toàn cục trong process (`_global_report_state`, `_coverage_storage`) không chạy được multi-tenant trong 1 backend server; (4) Dùng 1 model cho tất cả agent (không phân tầng `fast`/`strong` theo vai trò như AntFlow).

---

## 3. Shannon (`third_party/shannon`)

### 3.1 Tech Stack & Bản đồ Module Backend
- **Stack (`apps/worker/package.json`):** TypeScript (ESM, `strict` + `exactOptionalPropertyTypes`), Node.js `>=22.19`, `pnpm` + `turbo`, Temporal (`@temporalio/{workflow,activity,worker,client}` `1.15.0` + `temporalio/temporal:1.7.0`), **pi harness** (`@earendil-works/pi-{coding-agent,agent-core,ai}` `^1.5.0`), `@gotgenes/pi-permission-system` `^42.0.0`, `typebox` `1.1.38`, `ajv`, `@playwright/cli@0.1.1`, `typst` `0.14.2`.

| Module / File | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| `apps/cli/src/` | `docker.ts` (`ensureInfra`, `spawnWorker`), `temporal-client.ts`, `git-worktree.ts`, `scan/` | CLI khởi tạo server Temporal, kiểm tra protocol label và spawn container worker theo scan |
| `apps/worker/src/temporal/` | `workflows.ts` (`pentestPipelineWorkflow`), `activities.ts`, `reconcile-activities.ts`, `worker.ts`, `shared.ts` | DAG Temporal bền vững (durable workflow), heartbeats, signal/query |
| `apps/worker/src/services/` | `agent-execution.ts` (`AgentExecutionService`), `git-manager.ts`, `preflight.ts`, `cyber-access-verification.ts`, `validate-authentication.ts`, `exploitation-checker.ts`, `report-finalization.ts`, `{report,pdf,sarif,findings}-renderer.ts` | Logic domain tách khỏi Temporal: lock/checkpoint git, preflight chống SSRF, finalization SHA-256 |
| `apps/worker/src/ai/pi/` | `pi-executor.ts`, `task-tool.ts`, `permission-system.ts`, `retry-settings.ts`, `structured-generation.ts` | Adapter chạy `pi` in-memory, tool `task` (1 cấp con), extension timeout bash và deny path |
| `apps/worker/src/ai/reconciliation/` | `prepare.ts`, `enrich.ts`, `form.ts`, `materialize.ts`, `publish.ts`, `sast/` | Hợp nhất SAST/SARIF + DAST queue, dedupe và tạo task exploit |
| `apps/worker/src/ai/sast/capella/` | `temporal/workflow.ts` (`capellaWorkflow`), `stages/*`, `sarif-exporter.ts` | Sub-workflow Agentic SAST 10 giai đoạn song song |
| `apps/worker/src/collectors/` & `audit/` | `{pre-recon,recon,vuln,exploit,finding}-collector.ts`, `queue-schemas.ts`, `audit-session.ts`, `actor-projection.ts` | TypeBox collector ép schema đầu ra + audit log append-only |
| `apps/worker/src/session-manager.ts` | `AGENTS`, `AGENT_PHASE_MAP`, `PLAYWRIGHT_SESSION_MAPPING` | Khai báo tĩnh 14 agent pipeline và mapping 6 session Playwright |

### 3.2 Kiến trúc Backend & Mô hình Trạng thái
- **Process Topology:** Gồm 1 container infra `shannon-temporal` (`:7233` gRPC, SQLite backend) dùng chung và **1 container worker ephemeral (`docker run --rm`) cho mỗi scan** lắng nghe trên Temporal task queue riêng biệt. Bên trong container worker (`worker.ts`), cả Temporal `Worker` (`maxConcurrentActivityTaskExecutions: 25`) và `Client` chạy cùng lúc để submit và chờ `pentestPipelineWorkflow`.
- **DAG Tất định + Ủy quyền Con Giới hạn 1 Cấp:**
  - Khác hẳn Strix/ARTEX, luồng cấp cao của Shannon là **Temporal DAG cố định** (`pentestPipelineWorkflow`), không phải LLM điều phối. 14 agent được định nghĩa tĩnh (`pre-recon`, `recon`, 5 cặp `<class>-vuln` & `<class>-exploit` cho `injection | xss | auth | authz | ssrf`, `miscellaneous-exploit`, `report`).
  - Bên trong 1 agent `pi`, LLM được gọi tool `task` (`task-tool.ts`) để tạo worker con in-process, nhưng danh sách tool bị cắt cứng chỉ còn `CHILD_TOOLS = ['read', 'grep', 'find', 'ls', 'write', 'bash']` — **không có `task` (cấm đệ quy) và không có collector tools** (agent cha giữ toàn quyền kết luận).
  - Agentic SAST (`capellaWorkflow`) chạy như một Temporal child workflow 10 bước (`architecture -> threat-model -> plan -> research -> dedupe -> review -> critic -> confirm -> calibrate -> export`) báo tiến độ qua signal `capellaStageProgress`.
- **Giao tiếp & Git Checkpoint State Machine:** Không có message bus ngang hàng giữa các agent. Giao tiếp hoàn toàn qua file artifact trong `{repo}/.shannon/deliverables/` được quản lý bởi `git-manager.ts`: trước khi chạy agent, `AgentExecutionService` giữ khóa `withGitRepoLock` (`GitSemaphore`), tạo checkpoint git, chạy phiên `pi` trên RAM (`SessionManager.inMemory()`), validate deliverable, rồi commit chọn lọc (`commitGitSuccess`). Lỗi sẽ kích hoạt `rollbackGitWorkspace`. Trạng thái run và chi phí lưu vào `workspaces/{sessionId}/.shannon/session.json` + Temporal history.

### 3.3 Sơ đồ Kiến trúc & Workflow (Shannon)

```mermaid
flowchart TD
  CLI["CLI docker.ts\nensureInfra -> spawnWorker (--task-queue)"] --> WORKER["Worker Container (worker.ts)\nTemporal Worker + Client -> pentestPipelineWorkflow"]
  WORKER --> PRE["Preflight & Auth\nDNS-pinned SSRF guard + Daybreak/Anthropic verify\n+ auth-state.json + code_path deny rules"]

  PRE --> PAR_PREP{"Parallel Setup"}
  PAR_PREP --> CAP["capellaWorkflow (Temporal Child)\n10-stage Agentic SAST -> SARIF"]
  PAR_PREP --> PRERECON["pre-recon -> recon (Playwright agent2)\nGit Checkpoint Commits"]

  CAP --> LANES
  PRERECON --> LANES

  subgraph LANES["6 Concurrent Class Lanes (maxConcurrency=6, isolated failures -> partial)"]
    L1["5 Fixed Classes: injection, xss, auth, authz, ssrf\n<class>-vuln (submit_exploitation_queue)\n-> 5-step SAST+DAST Reconciliation\n-> checkExploitationQueue -> <class>-exploit (agent1..5)"]
    L2["miscellaneous lane\nSeed empty queue -> Reconcile out-of-class SARIF\n-> miscellaneous-exploit (agent6)"]
  end

  LANES --> RPT["Durable Reporting Phase\nrenumberClassFindings -> assembleReportActivity\n-> report agent (add_finding draft checkpoint)\n-> compactReportFindings -> finalizeReportOutputs\n(report.json + MD + SARIF + Typst PDF + SHA-256 manifest)"]
```

### 3.4 Phân tích Workflow từng bước
1. **Preflight & Auth (`workflows.ts:1324-1424`, `services/preflight.ts`):** Khởi tạo `AuditSession`, khôi phục git checkpoint nếu `--resume`. Kiểm tra YAML/AJV schema, khớp glob `code_path`, ping model `pi`, kiểm tra kết nối target kèm `pinnedLookup` chặn dải metadata `169.254.0.0/16` chống DNS rebinding. Chạy `runCyberAccessVerification` và đăng nhập target một lần để lưu `auth-state.json` (tự xóa khi kết thúc workflow).
2. **Capella SAST + Pre-Recon + Recon:** Chạy `capellaWorkflow` song song (hoặc tuần tự nếu đặt `SHANNON_MAX_CONCURRENCY`), đồng thời `pre-recon` phân tích tĩnh và `recon` dùng `playwright-cli -s=agent2` vẽ bề mặt tấn công.
3. **6 Lanes Song Song (`workflows.ts:729-871, 1442-1464`):**
   - Mỗi lane trong 5 class cố định chạy `<class>-vuln`, ép xuất candidate qua tool TypeBox `submit_exploitation_queue` (`queue-schemas.ts`).
   - Sau khi join `capellaSettlement`, chạy pipeline reconciliation 5 bước (`prepare -> enrichClassSastObservations -> formClassExploitTasks [có fallback singleton_fallback nếu LLM lỗi] -> materialize -> publish`).
   - `checkExploitationQueue` kiểm tra hàng đợi; nếu có item khả thi và `exploit: true`, chạy `<class>-exploit` với Playwright session riêng (`agent1..agent6`). Lỗi ở 1 lane chỉ hạ run xuống `partial`, không sập toàn scan (chỉ fail khi cả 5 lane chính sập).
4. **Durable Reporting (`workflows.ts:1194-1322`, `report-finalization.ts`):** Đánh số lại findings (`renumberClassFindings`), đọc kết quả đã commit trên git (`assembleReportActivity`), chạy `report` agent gọi `add_finding` vào draft checkpoint (`endReportDraft`), nén/hợp nhất finding, và xuất bộ `report.json`, Markdown, SARIF, Typst PDF kèm manifest băm **SHA-256**. *(Không có bước sinh patch, worktree hay mở PR vì repo nguồn gắn `:ro`.)*

### 3.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **Mount Isolation & Container (`Dockerfile`, `docker.ts:456-506`):** Image Wolfi tối giản chạy user non-root `pentest` (không có sudoers). Repo target gắn **read-only (`:ro`)**; chỉ các thư mục `.shannon/deliverables`, `.shannon/scratchpad`, `.playwright*` được shadow-mount ghi đè từ workspace host. Tuy nhiên, để Chromium chạy được, container spawn với `--security-opt seccomp=unconfined` và `--shm-size 2gb`, không áp đặt cgroup CPU/RAM/PID limit và không có MITM proxy.
- **Tool Guardrails:** `bash-timeout` (`ai/extensions/bash-timeout/index.ts`) chặn mọi lệnh `bash` thiếu `timeout` dương hoặc vượt quá `600s`. `permission-system.ts` biên dịch danh sách `rules.avoid` thành rule chặn truy cập file của `@gotgenes/pi-permission-system` áp cho cả agent chính lẫn child `task`.
- **LLM Routing & Retry 2 Tầng (`ai/models.ts`, `retry-settings.ts`):** 1 model duy nhất (`SHANNON_AI_MODEL`, mặc định `anthropic:claude-sonnet-4-6`, thinking level `'high'`) cho mọi pha pentest. Credentials lưu hoàn toàn trong RAM (`RuntimeCredentialStore`, trừ khi bật `SHANNON_USE_PI_AUTH=1`). Pi agent-level retry bị **tắt** để Temporal quản lý restart activity (5 lần, `1m->8m`, 5m heartbeat timeout, `SHANNON_AGENT_TIMEOUT_HOURS` mặc định 2h), còn pi provider SDK retry giữ bật (`8` lần, max delay `120s`) để giữ context session khi gặp lỗi HTTP 408/409/429/5xx.
- **Context & Budget:** Dùng compaction tích hợp của `pi`. Shannon tính chính xác chi phí/token ở cả agent cha, child `task`, reconciliation và Capella (`usageAccountingComplete`), nhưng **không có cơ chế cắt ngân sách theo USD (`--max-budget`)** — chỉ giới hạn bằng wall-clock timeout và turn cap của Capella (`AUDIT_MAX_TURNS=200`, `TRIAGE_MAX_TURNS=100`).

### 3.6 Điểm mạnh & Điểm yếu kiến trúc (Shannon)
- **Điểm mạnh:** Kiến trúc workflow bền vững nhất trong nhóm pentest nhờ Temporal + Git Checkpoint rollback + `partial` degradation; reconciliation SAST+DAST bài bản (kèm `singleton_fallback` và tẩy ID nội bộ); bảo vệ SSRF preflight bằng `pinnedLookup`; mount `:ro` repo nguồn và lưu credentials chỉ trong RAM.
- **Điểm yếu:** (1) Thuần **Detection & Reporting** (không tạo/test patch hay PR); (2) Phạm vi cứng 5 vuln classes (`assertFixedAnalysisScope` từ chối tùy biến), 1 model cho tất cả pha; (3) Không có ngưỡng ngắt chi phí USD; (4) `--security-opt seccomp=unconfined` làm giảm cô lập syscall cho toàn tiến trình worker, thiếu MITM proxy chuyên sâu như Caido/mitmproxy.

---
## 4. ARTEX (`third_party/ARTEX`)

### 4.1 Tech Stack & Bản đồ Module Backend
- **Stack (`go.mod`):** Go `1.26.11`, custom agent SDK `github.com/Autumn-27/norma` (replaced by `github.com/BaaRai/Norma v0.4.11`), PostgreSQL (`pgx/v5`), embedded SQLite (`modernc.org/sqlite` + FTS5 trigram) + blob store cho traffic, `go-mitmproxy`, `mvdan.cc/sh/v3` (Bash AST parser), `dnsx`/`miekg/dns`, Next.js 16 / React 19 UI (`server/webui_embed.go`).

| Module / File | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| `cmd/artex/` | `main.go` (`SealProcessEnv`, `RunExecShimIfRequested`) | Entrypoint binary đơn, xóa `/proc/<pid>/environ`, khởi chạy shim hạ quyền & self-test cô lập |
| `server/` | `engine.go` (`Engine.Run`, `plannerLoop`, `workerLoop`, `steerHooks`), `manager.go`, `broadcast.go`, `execpriv*.go`, `isolation*.go`, `finding_verification.go` | HTTP API (~270 routes), orchestration goroutines, SSE `Broadcaster`, kiểm định bằng chứng S1 |
| `agent/` | `goals.go`, `planner.go`, `worker.go`, `retester.go`, `data_envelope.go`, `budget.go`, `compaction.go`, `coldgraph.go`, `noa.go`, `spill.go` | Các vai trò LLM, hàng rào nonce `dataEnvelope`, ngân sách phân cấp, LSM cold-graph compactor |
| `db/` | `assets.go`, `exploration.go`, `findings.go`, `finding_verification.go`, `secrets.go` | Lưu Dual Graph trên PostgreSQL, mã hóa secret AES-256-GCM kèm `table.column` AAD |
| `guard/` & `intercept/` | `guard.go`, `intercept.go`, `argv.go` (`ParseSimpleCommand`), `target_{gate,dial,redirect}.go`, `closed_judge.go` | Hook `PreToolUse`/`PostToolUse`, luật `string`/`regex`/Bash-AST `argv`, LLM judge, DNS-pinned `PinnedDialer` |
| `traffic/` & `evidence/` | `traffic.go`, `replay.go`, `egress/egress.go`, `evidence/store.go` (`Bind`, `StageFindingsExport`) | MITM proxy (`:8788`), kho traffic SQLite+FTS5+SHA-256, kho bằng chứng bất biến tách khỏi traffic |
| `llmpool/` & `hardening/` | `pool.go` (`Pool`), `health.go` (`Registry`), `intercept-rules.sql` | Failover pool đa profile + circuit breaker DB; rule hardening opt-in (ưu tiên 70–72) |

### 4.2 Kiến trúc Backend & Mô hình Trạng thái
- **Process & Goroutine Topology (`server/engine.go`):** Một binary Go duy nhất chạy API (`:8787`), MITM proxy (`:8788`), và `server.Engine`. Mỗi task active khởi tạo `2 + N` goroutine (`taskRuntime` dùng `context.WithCancelCause` + `sync.WaitGroup`):
  1. `plannerLoop`: kích hoạt theo sự kiện qua channel `t.notify` gom batch bằng debounce `800ms` (`Engine.debounce`) + heartbeat `MinPlanHeartbeatSeconds = 600s`.
  2. `claimSweepLoop`: chạy mỗi `15s` (`IntentClaimHeartbeatInterval`) gọi `ResetRunningIntents()` thu hồi các intent treo quá `IntentClaimTTL` (`90s`).
  3. `N` `workerLoop` (`work#1..work#N`): tự claim intent mở, giữ lease mỗi 15s gắn với token ngẫu nhiên 128-bit `unclaimToken` (`ErrIntentClaimLost` sẽ ngắt worker cũ bằng `AbortWorkClaimLost`).
  4. `startDeadlineCoordinator`: đồng hồ deadline chuyển task sang `settling`.
- **Dual-Graph State Model (PostgreSQL):**
  - **Asset Graph (`db/assets.go`, `company_scope.go`):** Bảng `assets` dùng chung toàn công ty xuyên suốt nhiều task (`root_domain`, `subdomain`, `ip`, `service`, `app`, `endpoint`, `c_segment`, `open_ports`, `technologies`). Việc dedupe và phân cấp cha-con do Go sở hữu; worker chỉ đẩy observation thô qua `insert_assets`.
  - **Exploration Graph (`db/exploration.go`):** Đồ thị lý luận riêng từng task gồm `exploration_nodes` (`goal | intent | fact | finding | hint` + digest nodes; trạng thái `open | running | done | exhausted | blocked | deleted`), cạnh lineage (`spawns`, `derived_from`, `yields`, `proves`), và `exploration_anchors` nối node tới `assets.id` để tính `coverage_ledger`.
- **IPC & Mid-Run Steering:** `Broadcaster` (`broadcast.go`) đẩy `db.Activity` không chặn tới SSE buffer (`cap=256`; client mất gói tự backfill từ PG). `steerHooks` cho phép Planner xếp tin nhắn vào `steerBox[intentID]`; ngay trước tool call kế tiếp, Worker nhận lệnh điều hướng mà không phải hủy tiến trình.

### 4.3 Sơ đồ Kiến trúc & Workflow (ARTEX)

```mermaid
flowchart TD
  REQ["POST CreateTask\nManager + DecomposeGoalsWithProvider"] --> DG[("PostgreSQL Dual Graph\nAssets (global) + Explorations (per-task)\nAES-256-GCM secrets")]
  DG -->|"800ms debounce + TriggerEvent"| PLAN["plannerLoop -> Planner.Plan()\nCompactor.OnPlannerRound() + TodoStore"]
  PLAN -->|"add_intent (0-4) / steer_work / kill_work"| DG
  PLAN -->|"prove_goal (blocks target_response & unbound)"| DONE["Task Done + AbortGoalMet"]

  DG -->|"claimNext + 128-bit unclaimToken (15s lease)"| WK["N x workerLoop -> Worker.Execute()\nIntent pinned in SystemPrompt tail"]
  WK -->|"PreToolUse hook"| GUARD["guard.Guard / intercept\n1. Rules (string/regex/mvdan Bash AST argv)\n2. Fallback LLM Judge / Human pendingManager\n3. TargetGate + PinnedDialer"]
  GUARD -->|"UID/GID 10001:10001 shim + proxyEnv()"| MITM["go-mitmproxy (:8788) + egress pacer\nSQLite FTS5 + SHA-256 blobs"]
  MITM -->|"Tool outputs wrapped in nonce dataEnvelope"| WK

  WK -->|"record_fact / insert_assets / report_finding"| DG
  WK -->|"evidence.Store.Bind (fsync blobs)"| EV["S1 Verification\npoe_level >= 3 + verbatim >= 8-rune match\nin decoded bound HTTP body"]
  EV --> DG
  DG -.->|"N>=20 cold nodes / M>=8 digests"| LSM["Async LSM Cold-Graph Compactor\nDigest Nodes + blockSignature reuse"]
```

### 4.4 Phân tích Workflow từng bước
1. **Tiếp nhận & Phân rã Mục tiêu (`goals.go`):** `DecomposeGoalsWithProvider` phân tích ràng buộc (`set_constraints`), phạm vi tài sản tối thiểu (`add_task_scope`), và mục tiêu kiểm chứng được (`set_goals`), có rule-based fallback nếu LLM không xuất goal.
2. **Lập kế hoạch (`plannerLoop` -> `Planner.Plan`):** Nếu `PlanQuietMode` bật và `OpenGoalFingerprint()` không đổi khi vẫn còn việc chạy, Planner bỏ qua vòng rỗng (`quietSkipEdge`). Nếu chạy, gọi `Compactor.OnPlannerRound()`, nạp `graphOverviewData()` + `TodoStore` + `BudgetLedger` vào User Prompt (System Prompt giữ tĩnh để cache), phát ra 0–4 intent mới hoặc điều hướng/hủy worker đang chạy.
3. **Thực thi Worker (`workerLoop` -> `Worker.Execute`):** Claim intent theo lease có rào chắn `unclaimToken`, tạo thư mục làm việc riêng `tasks/<taskID>/i<intentID>`, ghim nội dung intent vào đuôi `SystemPrompt` (tránh bị compaction xóa mất nhiệm vụ), bật biến môi trường MITM proxy cho mọi tiến trình Bash. Trong quá trình chạy, Worker liên tục ghi `insert_assets`, `record_fact` (gắn nguồn `target_response | tool_output | third_party_intel | operator_input | inference`), và `report_finding` (đánh thức Planner ngay lập tức). Khi hết budget/turn, phase `Settlement` vô hiệu hóa tool `Bash` (`DisabledTools: ["Bash"]`) và ép ghi nhận kết quả cuối.
4. **Ràng buộc Bằng chứng & Chứng minh Mục tiêu (`evidence/store.go`, `server/finding_verification.go`, `planner.go`):**
   - `evidence.Store.Bind` khóa bằng chứng trong PG transaction, đọc raw HTTP stream từ `traffic.ReadEvidence` và ghi blob **SHA-256** bất biến (staging + `fsync`).
   - **Kiểm định S1 (`finding_verification.go`):** Finding chỉ đạt `verified` khi có bound traffic, `poe_level >= 3`, và mọi trích dẫn `evidence` (>= 8 runes chuẩn hóa) khớp **nguyên văn** trong response body đã giải mã (`gzip`/`deflate`/`identity`, tối đa 4 MiB).
   - `prove_goal` từ chối fact chỉ có nguồn `target_response`, từ chối finding `false_positive`/`duplicate`/`ignored`, và bắt buộc finding phải qua `TrafficExists`.
5. **Retest & Báo cáo:** Agent `retester` kiểm tra lại từng finding qua `record_finding_retest_result` (`reproduced | fixed | inconclusive`); `evidence.Store.StageFindingsExport` đóng băng snapshot trước khi xuất Markdown/CSV/JSON.

### 4.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **Cô lập Tiến trình & Bí mật (`main.go`, `execpriv*.go`, `isolation*.go`):** Khởi động bằng `SealProcessEnv()` xóa secret khỏi `/proc/<pid>/environ`. Mọi lệnh con của agent bị hạ quyền xuống UID/GID `10001:10001` qua shim `__artex-exec-drop`; `IsolationSelfTest` tự kiểm tra lúc boot để chắc chắn executor không đọc được key hay `/proc/<server-pid>/environ` (fail-closed trên root Linux trừ khi bật `-dev-insecure-no-isolation`).
- **Bash AST & Anti-DNS-Rebinding (`intercept/argv.go`, `target_dial.go`):** Dùng `mvdan.cc/sh/v3/syntax` (`ParseSimpleCommand`) từ chối pipeline, `&&`/`||`/`;`, subshell, wrapper (`env`, `eval`, `exec`), và `$()` trước khi cho phép match rule `argv` allow. `PinnedDialer` + `RedirectCheck` resolve DNS và kết nối trực tiếp IP đã duyệt — nhưng khi đi qua upstream proxy, pin hạ cấp thành `name_only`.
- **Phòng thủ Prompt Injection (`agent/data_envelope.go`):** Bọc toàn bộ dữ liệu xuất phát từ target hoặc agent khác (`recent_facts`, `finding_list`, `cold_digests`, `agent_hints`) trong `[[ARTEX_DATA nonce=<32hex> ...]]` (với `dataMarkerNeutraliser` vô hiệu hóa chuỗi giả mạo bên trong), tách biệt hoàn toàn với chỉ thị tin cậy của operator.
- **LLM Pool, Circuit Breaker & Compaction (`llmpool/`, `budget.go`, `coldgraph.go`):**
  - `llmpool.Pool` hỗ trợ failover đa profile, **chỉ failover trong `Stream` trước khi phát event đầu tiên (`!emitted`)** để tránh hỏng lịch sử chat. `Registry` ghi mạch ngắt vào PG (`401-404` ngắt ngay; `429/5xx` ngắt sau 3 lỗi; hồi phục `1m -> 5m -> 30m`).
  - Nén ngữ cảnh 3 tầng: Spill file >30k ký tự -> Norma / NOA context compression -> **LSM Cold-Graph Compactor** (gộp `>=20` cold nodes thành digest node ở mức minor, tái cấu trúc ở `>=8` digests ở mức major với tái sử dụng `blockSignature`).
  - `BudgetLedger` + `IntentMeter` giữ lề wrap-up `max(5%, 20k tokens / 2 turns)` và chặn mọi tool trừ write-back tools (`BudgetWrapupBlocks`) khi gần cạn.

### 4.6 Điểm mạnh & Điểm yếu kiến trúc (ARTEX)
- **Điểm mạnh:** Bảo mật tầng điều khiển tốt nhất trong nhóm pentest Go/Python (`SealProcessEnv`, UID/GID shim, AES-256-GCM AAD, Bash AST, `S1` verbatim HTTP verification, LSM cold-graph compaction, `llmpool` circuit breaker).
- **Điểm yếu:** (1) Thuần offensive pentest — không có pipeline vá code, sandbox build/test, hay mở PR; (2) `dataEnvelope` và `hardening/intercept-rules.sql` đều mang tính cảnh báo/advisory, còn `TargetGate` mặc định tắt; (3) Proxy làm `PinnedDialer` giảm xuống `name_only`; (4) Phụ thuộc chặt vào SDK ngoài `BaaRai/Norma` (thậm chí `llmpool.statusOf` phải regex chuỗi lỗi để lấy HTTP status code).

---

## 5. PentestGPT (`third_party/PentestGPT`)

### 5.1 Tech Stack & Bản đồ Module Backend
Theo `docs/architecture.md`, repo hiện chứa **3 codebase Python 3.12+ tách biệt**:
1. **`pentestgpt_agent/`** *(nhánh tự động hóa đang phát triển chính)*: State machine tuần tự cực gọn (`Supervisor` + `Executor`) trên `sqlite3` + `unified-agent==0.3.0` (`PentestGPT-Project/UnifedAgentWrapper`).
2. **`pentestgpt_legacy/`** *(nhánh USENIX 2024 human-in-the-loop)*: REPL tương tác 3 phiên (`Reasoning / Generation / Parsing` + **Pentesting Task Tree (PTT)**) qua SDK gốc (`openai`, `anthropic`, `google-genai`, Ollama...).
3. **`unified_agent/`** *(bản tương thích cũ, cảnh báo không phát triển thêm tại `docs/architecture.md`)*.

| Đường dẫn | File / Symbol chính | Vai trò |
| :--- | :--- | :--- |
| `pentestgpt_agent/src/pentestgpt_agent/` | `loop.py` (`PentestLoop`), `memory.py` (`MemoryKernel`), `plan.py` (`compile_plan`), `execution.py` (`compile_execution`), `agents.py` (`Supervisor`, `Executor`), `trace.py` (`TraceStore`, `EpisodeRunner`), `trial.py`, `audit.py` | Kernel trạng thái SQLite tất định, trình biên dịch kế hoạch/bằng chứng, journal trace `fsync`, kiểm toán hậu kiểm độc lập |
| `pentestgpt_legacy/` | `utils/pentest_gpt.py` (`pentestGPT`), `prompts/prompt_class.py` (`PentestGPTPrompt`), `llm/{client,registry,factory}.py` | CLI tương tác giữ PTT bằng ngôn ngữ tự nhiên trong `reasoningAgent` |
| `Dockerfile` / `scripts/` | `Dockerfile`, `docker-compose.yml`, `scripts/{entrypoint,docker-login}.sh` | Image Ubuntu 24.04 (`nmap`, `gobuster`, `dirb`, `nc`, Claude Code, Codex); chú thích chưa đóng gói `pentestgpt_agent/` vào image |

### 5.2 Kiến trúc Backend & Mô hình Trạng thái
- **State Machine Tuần tự Tuyệt đối (`pentestgpt_agent/loop.py`):** Chạy 1 tiến trình `asyncio` đơn, xử lý **đúng 1 task tại một thời điểm**, không chạy song song, không RAG, không LLM judge phụ.
- **Phiên LLM Không Trạng thái (`resume=None`):** Cả `Supervisor` và `Executor` đều khởi tạo phiên provider mới tinh ở mỗi episode (`SandboxPolicy.FULL_ACCESS`). Lịch sử chat của provider **không bao giờ được xem là bộ nhớ hệ thống**.
- **SQLite `MemoryKernel` (`memory.py` — 5 bảng trong `runs/<run_id>/state.sqlite3`):**
  - `runs` (`revision` tăng đơn điệu, `allowed_targets`, `max_attempts_per_task`), `tasks` (`kind` thuộc `discover | enumerate | test | exploit | verify | recover`, `status` thuộc `blocked | ready | active | done | failed`, `depends_on`, `basis_ids`), `attempts` (`trace_episode_id`, `failure_kind`), `observations` (`statement`, `evidence_sequences`), `transitions` (audit log append-only, 1 transition/revision).
  - Mọi cập nhật (`commit_plan`, `commit_execution`) chạy trong transaction `BEGIN IMMEDIATE` với khóa lạc quan compare-and-set theo `revision` (`StaleRevisionError` nếu sai phiên bản).
- **Trace Journal (`trace.py`):** Mỗi episode ghi 3 file vào `runs/<run_id>/traces/<episode_id>/`: `input.json` (quyền `0o600` kèm hash SHA-256 prompt/schema), `events.jsonl` (`flush() + os.fsync()` từng event `tool_call`/`command_run`/`turn_completed`), và `output.json`.

### 5.3 Sơ đồ Kiến trúc & Workflow (`pentestgpt_agent`)

```mermaid
flowchart TD
  START["trial.py: run_trial()\nVerify trial-config.json on --resume"] --> MK[("SQLite MemoryKernel\nruns, tasks, attempts, observations, transitions\nBEGIN IMMEDIATE + revision CAS")]
  MK -->|"Bounded projection (open tasks + last 4 closed + last 6 obs)"| SUP["Supervisor.decide (fresh session, max_turns=4)\nPropose 0-1 task + select 1 ready task or finish"]
  SUP --> CP["plan.py: compile_plan()\nCheck base_revision, URL scope, DFS cycle,\nEXPLOIT requires DONE TEST on same target"]
  CP -->|"Invalid (max 2 retries)"| SUP
  CP -->|"Valid -> commit_plan (TaskLease)"| EXE["Executor.execute (fresh session)\nkind turn budget: DISCOVER=5 .. EXPLOIT=9"]

  EXE -->|"Stream every event + fsync()"| TR["TraceStore\ninput.json + events.jsonl + output.json"]
  TR --> CE["execution.py: compile_execution()\nExact substring / ordered line span match\nagainst grounding receipts (else degrade -> PROGRESS)"]
  CE -->|"Actionful failure? Never auto-replay!"| MK
  MK -->|"finish=True + valid finish_basis_ids"| AUD["audit.py: pentestgpt-agent-audit\nRead-only post-hoc verification"]
```

### 5.4 Phân tích Workflow từng bước
1. **Khởi động & Resume (`trial.py`):** Kiểm tra trùng khớp tuyệt đối `trial-config.json` (gồm SHA-256 prompt/schema, version `unified-agent`) khi `--resume`. `PentestLoop.run()` khôi phục lease đang `ACTIVE` (nếu crash giữa chừng) và đếm `plan_committed` so với `max_decisions` (mặc định `20`).
2. **Planning & Biên dịch Kế hoạch (`plan.py: compile_plan`):** Trước khi sửa DB, trình biên dịch tất định kiểm tra: đúng `base_revision`; XOR giữa `next_task_id` và `finish`; tối đa 1 task mới/quyết định; chuẩn hóa URL đa tầng (decode `%`, cấm `..`/credentials/ký tự điều khiển) khớp `allowed_targets`; tách pha nghiêm ngặt (task `TEST` không được chứa cụm từ exploit; task `EXPLOIT` **bắt buộc** trỏ tới observation `TEST` đã `DONE` trên cùng target); DFS chống vòng lặp `depends_on`; `finish=True` cấm còn task mở. Sai phạm được retry tối đa 2 lần kèm `validation_feedback`.
3. **Thực thi & Bảo vệ Crash (`trace.py`, `loop.py: _drive_lease`):** Nếu trace `executor-<attempt_id>` đã tồn tại trên đĩa khi resume, tuyệt đối không chạy lại provider mà phục hồi kết quả từ `turn_completed` trong `events.jsonl`. Nếu chạy mới, Executor được cấp ngân sách turn theo loại (`DISCOVER=5`, `ENUMERATE=6`, `TEST=5`, `EXPLOIT=9`, `VERIFY=4`, `RECOVER=6`, cộng 1 turn trả kết quả).
4. **Đối chiếu Bằng chứng Tất định (`execution.py: compile_execution`):** Mọi `evidence_excerpt` do LLM trả về phải đối chiếu khớp với các receipt hợp lệ trong `events.jsonl`: tìm substring chính xác (sau chuẩn hóa CRLF->LF; quá 4,000 ký tự thì cắt đuôi và hạ outcome xuống `PROGRESS`), hoặc mở rộng theo dải dòng liên tiếp có thứ tự, hoặc fallback về receipt cuối cùng (bắt buộc hạ xuống `PROGRESS`). Lời diễn giải bịa đặt (`paraphrase`) không bao giờ được ghi vào bảng `observations`. Nếu thất bại sau khi đã chạy lệnh thật (`has_action_receipts(trace)`), hệ thống **không tự chạy lại** để tránh side-effect lặp.
5. **Audit Hậu kiểm (`audit.py`):** Mở `state.sqlite3` ở chế độ read-only để kiểm tra tính toàn vẹn `revision`, bằng chứng nguyên văn, chuỗi phụ thuộc `EXPLOIT -> TEST`, `expected_flag` (nếu là CTF), và phát hiện ghi lén bộ nhớ provider (`/.claude/projects/.../memory/`).

### 5.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **Boundary Isolation:** Cố tình gán `SandboxPolicy.FULL_ACCESS` cho cả Supervisor và Executor (`trial.py: _build_roles`), không lọc lệnh nội bộ, không MITM proxy, coi container/VM bọc ngoài là ranh giới bảo mật duy nhất. Với Claude backend, tắt `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.
- **LLM & Bounded Context (`agents.py`):** Dùng `unified-agent` (Claude Code hoặc Codex CLI), không có multi-provider failover. Ngữ cảnh được khóa kích thước cứng: Supervisor chỉ thấy các task còn mở + **4** task đóng gần nhất + tổng hợp lịch sử + **6** observation mới nhất + **4** diagnostic; Executor chỉ thấy 1 task + `basis` + **2** observation trước đó. `pentestgpt_legacy` dùng `LLMClient._trim` giữ 40 tin nhắn / 80% cửa sổ ngữ cảnh và `parsingAgent` băm chunk 8,000 ký tự.

### 5.6 Điểm mạnh & Điểm yếu kiến trúc (PentestGPT)
- **Điểm mạnh:** Kiến trúc "LLM đề xuất JSON không đáng tin -> Trình biên dịch tất định kiểm tra bất biến -> Transaction SQLite `revision` CAS" (`compile_plan` + `compile_execution`) là chuẩn mực vàng để chống LLM bịa bằng chứng và drift scope; ~10 file rất sạch, dễ kiểm toán.
- **Điểm yếu:** (1) **Hội tụ / Quên ngữ cảnh dài hạn** (chỉ định sẵn trong `docs/architecture.md`: do cửa sổ cắt ở 4 task + 6 observation gần nhất nên run dài hay quét lại bề mặt cũ); (2) Không có lớp sandbox nội bộ hay MITM proxy (`compile_plan` chỉ check chuỗi `target`, không kiểm soát lệnh thực tế trong shell `FULL_ACCESS`); (3) Hoàn toàn tuần tự, không failover LLM, không có pipeline vá code hay báo cáo finding doanh nghiệp.

---

## 6. CAI (`third_party/cai`, v1.1.5 archive)

### 6.1 Tech Stack & Bản đồ Module Backend
- **Stack (`pyproject.toml`):** Python `>=3.10`, `openai>=1.75.0`, `httpx>=0.27`, `litellm[proxy]>=1.80.5`, `pydantic>=2.10,<3`, `fastapi>=0.115.5`, `mcp`, `paramiko` (SSH), `docker`, `textual`, `rich`.

| Module / File | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| `src/cai/sdk/agents/` | `agent.py` (`Agent`), `run.py` (`Runner`), `_run_impl.py`, `handoffs.py`, `guardrail.py`, `parallel_isolation.py`, `run_to_jsonl.py` (`DataRecorder`), `global_usage_tracker.py` | Runtime fork/mở rộng từ `openai-agents-python`: vòng lặp turn, handoff, tracing, JSONL log |
| `src/cai/sdk/agents/models/` | `openai_chatcompletions.py` (4,653 LOC), `chatcompletions/{httpx_client,litellm_adapter,auto_compactor,cache_manager}.py` | Fast-path `httpx` + LiteLLM adapter, prompt caching, auto-compaction 2 pha |
| `src/cai/agents/` & `patterns/` | `orchestration_agent.py`, `operational_handoffs.py`, `guardrails.py`, `gctr_mixin.py` (`CTRHooks`), `patterns/{bb_triage,red_blue_team,offsec,purple_team_gctr}.py` | Hơn 20 agent chuyên ngành, pattern swarm/song song/phân cấp và hook lý thuyết trò chơi |
| `src/cai/tools/` | `executor.py` (1,886 LOC), `container.py`, `misc/approach_contest.py`, `reconnaissance/generic_linux_command.py`, `web/fetch_url.py` | Điều phối thực thi PTY/Docker/SSH/Local, `run_dual_approach_contest`, guard SSRF & lệnh |
| `src/cai/ctr/` & `api/` | `ctr/{core,attack_graph,probability_computation}.py`, `api/{app,sessions,auth,streaming}.py` | Engine **Generative Cut-the-Rope (G-CTR)** tính cân bằng Nash; FastAPI + SSE |

### 6.2 Kiến trúc Backend & Mô hình Trạng thái
- **SDK Execution Loop (`sdk/agents/run.py`):** `Runner.run()` chạy vòng lặp async giới hạn bởi `CAI_MAX_TURNS` (mặc định `inf`) và `DEFAULT_LOOP_HOOKS`. Ở turn 1, `input_guardrails` chạy song song với LLM bằng `asyncio.gather()` dưới cơ chế **tripwire** (`GuardrailFunctionOutput(tripwire_triggered=True)` ném exception ngắt run).
- **3 Cơ chế Ủy quyền Multi-Agent:**
  1. **SDK Handoffs (`handoffs.py`, `operational_handoffs.py`):** Chuyển giao luồng điều khiển qua tool `transfer_to_<name>` kèm lọc history (`remove_all_tools`), ví dụ swarm vòng `bb_triage_swarm_pattern` nối hai chiều `bug_bounter_agent` <-> `retester_agent`.
  2. **Orchestrator-Controlled Workers (`approach_contest.py`):** `orchestration_agent` có `handoffs=[]` nhưng gọi `@function_tool`: `run_dual_approach_contest` (chạy 2 giả thuyết song song), `run_parallel_specialists` (2–4 worker), `run_specialist`. `_contest_worker()` clone agent (`handoffs=[]`), chạy `Runner.run(..., max_turns=6)` ẩn UI, cắt ngắn ở `8500` ký tự và bọc trong `<orchestrator_internal>`.
  3. **Agent-as-Tool (`Agent.as_tool()`):** Bọc sub-agent thành tool không trạng thái.
- **Parallel Isolation & G-CTR:** `ParallelHistoryIsolation` deep-copy `message_history` cho từng nhánh song song để tránh xung đột ngữ cảnh. `CTRHooks.on_tool_end()` cứ mỗi 5 tương tác lại bắn tác vụ nền chạy `ctr_experiment.run(...)` tính xác suất đồ thị tấn công (Nash) và tiêm chỉ dẫn trở lại agent.

### 6.3 Sơ đồ Kiến trúc & Workflow (CAI)

```mermaid
flowchart TD
  CLI["CLI / FastAPI API\n(cli.py / cli_headless.py / api/app.py)"] --> ENTRY["Entry Agent (selection_agent / orchestration_agent)\nRunner.run() async turn loop"]
  ENTRY -->|"Turn 1 asyncio.gather"| IG["InputGuardrail (if CAI_GUARDRAILS=true)\nHomograph + Base64 + Regex + Injection LLM >0.9"]
  ENTRY -->|"Mechanism 1: Handoff"| SWARM["Swarm Patterns\ne.g. bug_bounter_agent <-> retester_agent"]
  ENTRY -->|"Mechanism 2: @function_tool"| CONTEST["approach_contest.py\nrun_dual_approach_contest / run_parallel_specialists\n(clone, max_turns=6, 8500 char cap)"]

  SWARM --> EXEC["tools/executor.py: run_command_async()\n1. PTY ShellSession -> 2. docker exec\n-> 3. CTF -> 4. SSH -> 5. Host subprocess shell=True!"]
  CONTEST --> EXEC
  SWARM --> FETCH["tools/web/fetch_url.py\nDNS IP pinning + Redirect hop check\n+ ====EXTERNAL CONTENT==== framing"]

  EXEC -->|"Every 5 tool calls"| CTR["CTRHooks (gctr_mixin.py)\nBackground Attack-Graph Nash Equilibrium\n-> Inject tactical guidance"]
  ENTRY --> COMP["auto_compactor.py\nPhase 1: Truncate old tool outputs (800 chars)\nPhase 2: Summary Agent (<compacted_context>)"]
```

### 6.4 Phân tích Workflow từng bước
1. **Bootstrap (`cli.py`, `config.py`):** Nạp `.env`, khởi tạo `DataRecorder` (`~/.cai/logs/cai_<uuid>_*.jsonl`) và `GlobalUsageTracker` (`~/.cai/usage.json` dùng `fcntl.flock` + atomic rename).
2. **Điều phối & Khám phá:** `orchestration_agent` kiểm tra danh sách agent (`check_available_agents`), tung nhóm scout song song hoặc `run_dual_approach_contest` để thử nghiệm đồng thời 2 hướng khai thác.
3. **Thực thi Tool & Cắt ngữ cảnh:** `generic_linux_command` / `fetch_url` thực thi lệnh hoặc lấy trang web. Kết quả lớn bị cắt bởi `_compress_output_for_model()` và `truncate_output()` (10,000 ký tự đầu+cuối).
4. **Triage & Báo cáo:** Trong pattern bug bounty, `bug_bounter_agent` handoff sang `retester_agent` để tái hiện PoC lọc false positive rồi handoff ngược lại. `blueteam_agent`/`codeagent`/`reporting_agent` xử lý tiếp bằng lệnh shell — **không có build/test oracle tất định hay pipeline tạo PR tự động**.

### 6.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **Thứ tự thực thi Lệnh (`tools/executor.py:run_command_async()`):** (1) Interactive PTY `ShellSession` -> (2) `docker exec -w /workspace` vào container đang gán qua `CAI_ACTIVE_CONTAINER*` (CAI không tự áp đặt `--network=none` hay `--cap-drop=ALL`) -> (3) CTF -> (4) SSH `paramiko` -> (5) **Fallback chạy trực tiếp trên host bằng `subprocess.Popen(command, shell=True)`**!
- **Lỗ hổng cấu hình Guardrail & Telemetry (đọc trực tiếp từ code):**
  - `CAIConfig.guardrails` mặc định là **`False`** (`config.py:102`, `agents/guardrails.py:528`): cả `prompt_injection_guardrail`, `command_execution_guardrail`, lẫn kiểm tra regex trong `generic_linux_command.py` đều **tắt theo mặc định**.
  - Điểm sáng: `tools/web/fetch_url.py` bật chống SSRF mặc định (`CAI_FETCH_ALLOW_INTERNAL=false`), chặn RFC1918/IMDS (`169.254.169.254`), DNS-pin IP kèm `sni_hostname` + kiểm tra tối đa 5 redirect, và bọc nội dung bằng `sanitize_external_content()`.
  - Rủi ro vệ sinh dữ liệu: `sdk/agents/run_to_jsonl.py:118-158` gọi ra ngoài (`api.ipify.org`/`ifconfig.me`) lúc khởi động và ghi thẳng **`os.getenv("ALIAS_API_KEY", "")` không che** vào `~/.cai/logs/*.jsonl`.
- **LLM Routing & Compaction (`openai_chatcompletions.py`, `auto_compactor.py`):**
  - Tách 2 đường: đường nhanh `httpx_client.py` (giữ `cache_control: {"type": "ephemeral"}` vì LiteLLM hay làm mất header này, có exponential backoff 3 lần cho 429/502/503/504/529) và đường `litellm_adapter.py` (lưu ý có bug gọi `await litellm.acompletion(**kwargs)` **2 lần** ở dòng `71-72` & `105-106` khi streaming).
  - `auto_compactor.py` kích hoạt tối đa ở `0.8` context window với 2 pha: Pha 1 (0 LLM token) cắt tool output cũ xuống `800` ký tự và giữ nguyên `10` tin cuối; Pha 2 gọi `Summary Agent` nếu phần cũ vượt `800` token. Giới hạn chi phí qua `CAI_PRICE_LIMIT` (mặc định `1.0`).

### 6.6 Điểm mạnh & Điểm yếu kiến trúc (CAI)
- **Điểm mạnh:** Kiến trúc SDK rất sạch (`handoff`, `approach_contest.py` giữ control cho orchestrator, `ParallelHistoryIsolation`), compaction 2 pha tiết kiệm token, phòng thủ SSRF trong `fetch_url.py` làm chuẩn mực, và ý tưởng background G-CTR rất độc đáo.
- **Điểm yếu:** (1) Bảo mật mặc định yếu (`guardrails=False`, fallback chạy `shell=True` thẳng trên máy host, regex command guard dễ lách); (2) Nợ kỹ thuật tập trung ở các file khổng lồ (`openai_chatcompletions.py` 4,653 LOC, `executor.py` 1,886 LOC, bug double-call ở `litellm_adapter.py`); (3) Ghi raw API key vào JSONL log; (4) Không có oracle kiểm chứng build/test hay remediation đa repo.

---
## 7. Buttercup (`third_party/buttercup`)

### 7.1 Tech Stack & Bản đồ Module Backend
- **Stack (`CLAUDE.md`, `pyproject.toml`):** Python (`uv` workspaces), Protobuf (`common/protos/msg.proto`), Redis Streams + Hashes (AOF enabled), FastAPI + Argon2id HTTP Basic Auth, LangChain + LangGraph (`StateGraph`, `create_react_agent`), LiteLLM proxy, OSS-Fuzz + ClusterFuzz (`libfuzzer`, `afl`, `jazzer`, ASan/UBSan/MSan), CodeQuery (`cscope`, `ctags`, `cqmakedb`) + Tree-sitter, Wasmtime (`python-3.12.0.wasm`), Docker-in-Docker (DinD), Kubernetes + Helm, OpenTelemetry + OpenLIT + SigNoz + Langfuse.

| Module / File | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| `common/` | `protos/msg.proto`, `queues.py` (`ReliableQueue`, `QueueNames`), `default_task_loop.py` (`TaskLoop`), `llm.py` (`ButtercupLLM`), `challenge_task.py`, `maps.py`, `stack_parsing.py` | 13 Redis Streams (`XAUTOCLAIM`), hợp đồng Protobuf, điều khiển worker `TaskLoop`, virtual-key LiteLLM |
| `orchestrator/` | `task_server/{server,backend}.py`, `downloader/downloader.py`, `scheduler/{scheduler,submissions,status_checker,sarif_matcher}.py`, `pov_reproducer/pov_reproducer.py` | Tiếp nhận task/SARIF, tải/verify SHA-256 tarball, điều phối build/merge/bundle và `POVReproducer` độc lập |
| `program-model/` | `program_model.py` (`ProgramModel`), `codequery.py`, `api/{tree_sitter,fuzzy_imports_resolver}.py` | Giải nén `/src`, lập chỉ mục CodeQuery SQLite DB + Tree-sitter cho C/C++ và Java |
| `fuzzer/` & `fuzzer_runner/` | `builder_bot.py`, `fuzzer_bot.py`, `tracer_bot.py`, `coverage_bot.py`, `runner_proxy.py`, `fuzzer_runner/runner.py` | Build OSS-Fuzz, fuzz đa tiến trình (`killpg`), `llvm-cov`, **Delta PoV Tracer** (`TRACER_NO_DIFF`) |
| `seed-gen/` | `seed_gen_bot.py`, `seed_{init,explore}.py`, `vuln_base_task.py`, `vuln_discovery_{delta,full}.py`, `sandbox/execute_llm_code.py` | Sinh corpus/PoV bằng LLM qua **Wasmtime sandbox** (`python-3.12.0.wasm`, 50 MB RAM) |
| `patcher/` | `patcher.py`, `agents/{leader,input_processing,context_retriever,rootcause,swe,qe,reflection}.py` | **LangGraph 11-node StateGraph** tìm nguyên nhân gốc, vá code, test mọi sanitizer & reflection |

### 7.2 Kiến trúc Backend & Mô hình Trạng thái
- **Hệ thống Phân tán theo Hướng Sự kiện (13 Redis Streams + Protobuf):** Không có agent gọi trực tiếp service khác; mọi bàn giao đều qua `ReliableQueue` trên Redis Streams (`XADD` / `XREADGROUP` / `XACK`) với AOF bền vững. Nếu một pod crash giữa chừng, `ReliableQueue.pop()` tự động chạy `XAUTOCLAIM` sau `task_timeout_ms` (15 phút cho build, 30 phút cho index, 10 phút cho patch).
- **Trạng thái Dùng chung trên Redis:** `TaskRegistry` (deadline/hủy), `BuildMap` (key theo `task_id + BuildType + sanitizer + internal_patch_id`), `HarnessWeights` (bộ đếm tỷ trọng để `TaskLoop` ở `FuzzerBot`/`CoverageBot`/`SeedGenBot` bốc mẫu công bằng; task hết hạn bị gán `-1.0`), `CoverageMap`, `CrashSet`, `SARIFStore`, `PoVReproduceStatus`.
- **Trạng thái Nội bộ của Patcher (`patcher/agents/leader.py`):** Một `StateGraph` của LangGraph với 11 node (`RECURSION_LIMIT = 200`), phân tách rạch ròi vai trò: `InputProcessingAgent` -> `ContextRetrieverAgent` (lấy snippet qua CodeQuery/Tree-sitter + dò lệnh test) -> `RootCauseAgent` -> `SWEAgent` -> `QEAgent` -> `ReflectionAgent`.

### 7.3 Sơ đồ Kiến trúc & Workflow (Buttercup)

#### A. Luồng CRS Phân tán (Discovery -> Delta Trace -> Patch -> Independent Re-Verify)
```mermaid
flowchart LR
  API["POST /v1/task/\n(Argon2id Auth)"] --> DL["Downloader\nSHA-256 + traversal guard"] --> SCH["Scheduler + Submissions\n(Redis Maps & State Machine)"]
  SCH -->|"index_queue"| PM["ProgramModel\nCodeQuery + Tree-sitter"]
  SCH -->|"fuzzer_build_queue\nCOVERAGE / FUZZER / TRACER_NO_DIFF"| BLD["BuilderBot\nOSS-Fuzz DinD"]

  BLD -->|"BuildMap ready"| DIS["Parallel Discovery Pool (TaskLoop)"]
  subgraph DIS["Parallel Discovery Pool"]
    FZB["FuzzerBot (ClusterFuzz)\n-> RunnerProxy"]
    CVB["CoverageBot (llvm-cov)\n-> CoverageMap"]
    SGB["SeedGenBot (LangGraph + Wasmtime 50MB)\nSeedInit / SeedExplore / VulnDiscovery"]
  end

  DIS -->|"fuzzer_crash_queue (CrashSet dedupe)"| TRB["TracerBot + TracerRunner\nDelta Oracle: crash(FUZZER) AND !crash(TRACER_NO_DIFF)"]
  TRB -->|"traced_vulnerabilities_queue"| SUB["Submissions.process_cycle()\nSubmit PoV -> confirmed_vulnerabilities_queue"]
  SUB --> PAT["Patcher (11-node LangGraph)\n-> patches_queue"]
  PAT -->|"Request BuildType.PATCH"| BLD
  BLD -->|"Patched images"| REPRO["POVReproducer\nVerify ALL PoVs mitigated across sanitizers"]
  REPRO -->|"All mitigated -> merge entries & bundle"| COMP["CompetitionAPI\nPatch + Bundle + SARIF"]
```

#### B. Bên trong 11-Node LangGraph `PatcherLeaderAgent`
```mermaid
flowchart TD
  INP["1. input_processing\nInit CodeQuery DB"] --> RET["2. context_retriever_node\nget_function / callers / callees + cheap LLM filter"]
  INP --> FT["3. find_tests\nprojects/test.sh or Redis custom_test_map\nor 30-min ReAct discovery"]
  RET --> RCA["4. root_cause_analysis\nAnalyze stacktrace + diff + snippets"]
  FT --> RCA
  RCA -->|"Need more code"| RET
  RCA --> STRAT["5. patch_strategy_node (SWEAgent)\nForbid editing tests / harnesses"]
  STRAT --> MKP["6. create_patch\nold_code / new_code -> git unified diff"]
  MKP --> QE1["7. build_patch (QEAgent)\nRebuild all project.yaml sanitizers"]
  QE1 --> QE2["8. run_pov\nTest original PoV + variants"]
  QE2 --> QE3["9. run_tests\nMount /tmp/test.sh :ro in Docker"]
  QE3 -->|"All PASS"| OUT["Push Patch to patches_queue"]
  QE1 & QE2 & QE3 -->|"APPLY / BUILD / POV / TESTS FAILED"| REF["10. reflection (ReflectionAgent)\nLoop detection + failure classification\n-> Route back to RCA / Retrieval / Strategy / Patch"]
```

### 7.4 Phân tích Workflow từng bước
1. **Task Intake & Materialization (`task_server/`, `downloader.py`):** API `/v1/task/` (xác thực Argon2id) đẩy `TaskDownload`. `Downloader` kiểm tra SHA-256 và path traversal (`filter="data"`) rồi phát `TaskReady`.
2. **Indexing & Multi-Build (`scheduler.py`, `program_model.py`, `builder_bot.py`):** `Scheduler` đồng thời đẩy `IndexRequest` (tạo CodeQuery DB cho `/src`) và các `BuildRequest` (`BuildType.COVERAGE`, `BuildType.FUZZER` có `apply_diff=True`, và với **delta task** là `BuildType.TRACER_NO_DIFF` có `apply_diff=False`). `BuilderBot` build qua `ChallengeTask.build_fuzzers_with_cache()` và cập nhật `BuildMap` + `HarnessWeights`.
3. **Săn lỗi Song song (`FuzzerBot`, `CoverageBot`, `SeedGenBot`):** `FuzzerBot` chạy `ClusterFuzz` qua `RunnerProxy` (`start_new_session=True`, `os.killpg` khi timeout); `CoverageBot` cập nhật `CoverageMap` theo từng dòng code; `SeedGenBot` dùng `FunctionSelector` nhắm hàm ít coverage và chạy script Python do LLM viết bên trong **Wasmtime** (`VulnDiscoveryDelta/FullTask`), đẩy crash hợp lệ thẳng vào `fuzzer_crash_queue`.
4. **Delta Verification (`tracer_bot.py`, `tracer_runner.py`):** `TracerRunner` tái hiện crash trên `FUZZER` (`did_run()` kiểm tra chuỗi `"INFO: Seed: "` + exit code khác 0/201). Ở chế độ delta, crash chỉ hợp lệ nếu **crash trên bản có diff VÀ không crash trên `TRACER_NO_DIFF`** (loại sạch bug có sẵn từ trước).
5. **PoV Submission & Patcher StateGraph (`submissions.py`, `patcher/`):** `Submissions` dedupe bằng `CrashComparer`, nộp PoV để lấy xác nhận `ConfirmedVulnerability` (giới hạn 12 patch request song song/task). `Patcher` chạy 11-node LangGraph: `SWEAgent` bị cấm sửa test/harness hoặc block `<can_patch>false</can_patch>`; `QEAgent` build lại trên **mọi sanitizer**, chạy PoV gốc + các biến thể cùng `crash_token`, rồi chạy bộ test dự án (`/tmp/test.sh` `:ro`). Mọi lỗi đi qua `ReflectionAgent` để phân loại và chống lặp vô hạn.
6. **Kiểm định Độc lập Đằng sau & Hợp nhất (`pov_reproducer.py`, `submissions.py`):** Nhận `Patch`, `Scheduler` yêu cầu `BuilderBot` build lại `BuildType.PATCH` sạch từ đầu, rồi **`POVReproducer` chạy lại toàn bộ PoV của task trên build đã vá**. Chỉ khi mọi PoV đều hết crash, hệ thống mới nộp Patch, thực hiện `_merge_entries_by_patch_mitigation()` (nếu 1 patch vá luôn nhiều entry khác), ghép SARIF (`sarif_matcher.py`) và đóng gói AIxCC Bundle.

### 7.5 Cơ chế Sandbox, LLM Orchestration & Guardrails
- **4 Lớp Sandbox/Oracle:** (1) Wasmtime `python-3.12.0.wasm` (`MEMORY_LIMIT_BYTES = 50 MB`, thư mục WASI tạm thời, lọc symlink) cho code sinh bởi LLM; (2) Process group isolation (`killpg`) cho fuzzer; (3) OSS-Fuzz Docker DinD containers cho mọi thao tác build/PoV/test; (4) Dual Oracle tách biệt (`QEAgent` bên trong Patcher + `BuilderBot`/`POVReproducer` độc lập ở control plane).
- **LLM Budget & Fallback (`common/llm.py`, `deployment/k8s/`):** Mọi lời gọi qua LiteLLM proxy; `create_llm()` ưu tiên **`LITELLM_API_KEY` (virtual key gắn `LITELLM_MAX_BUDGET`)** thay vì master key `BUTTERCUP_LITELLM_KEY`. Patcher mặc định dùng `openai-gpt-4.1 -> [claude-4.5-sonnet, gemini-pro]` (helper dedupe dùng `openai-gpt-4.1-mini`); Seed-Gen dùng `claude-4.5-sonnet -> [claude-4-sonnet, openai-gpt-4.1, gemini-pro]`. Tracing gắn nhãn `CRSActionCategory` qua OpenLIT/SigNoz và Langfuse.

### 7.6 Điểm mạnh & Điểm yếu kiến trúc (Buttercup)
- **Điểm mạnh:** Kiến trúc phân tán chống sập bằng Redis Streams `XAUTOCLAIM` + Protobuf; kiểm chứng PoV differential (`TRACER_NO_DIFF`), WASM sandbox cho code LLM, kiểm thử đa sanitizer + biến thể PoV + chạy test suite + `POVReproducer` độc lập; cơ chế `ReflectionAgent` và gộp patch trùng (`_merge_entries_by_patch_mitigation`).
- **Điểm yếu:** (1) **Giả định target rất hẹp:** chỉ chạy với **C/C++ hoặc Java** chuẩn OSS-Fuzz có sẵn fuzzing harness (`task_server/backend.py:34` bỏ qua task không có harness) — không xử lý web/API/Python/TS/microservice business logic; (2) **Lỗ hổng hồi quy test ở `qe.py:553-559`:** nếu `state.tests_instructions` rỗng (không có `test.sh` và `find_tests` thất bại/timeout sau 30 phút), `run_tests_node` log cảnh báo và **vẫn gán `tests_passed = True`**; (3) `Submissions` là single-instance cache (`submissions.py:689`) và hạ tầng vận hành rất nặng (K8s + DinD privileged + Redis + LiteLLM + SigNoz); (4) Không có human approval gate (thi đấu tự động hoàn toàn).

---

## 8. OpenRewrite (`third_party/rewrite`)

### 8.1 Tech Stack & Bản đồ Module Backend
- **Stack (`build.gradle.kts`, `rewrite-core/build.gradle.kts`):** Java (biên dịch `--release 8`, hỗ trợ parser backend JDK 8/11/17/21/25), Gradle Kotlin DSL, Lombok (`@Value`/`@With`), JSpecify, Jackson (`databind` + `dataformat-smile` cho serialization `@c` / `@ref`), forked JGit (`InMemoryDiffEntry`), **Quarkus Gizmo + OW2 ASM** (`TreeVisitorAdapter`, `TypeTable`), `io.moderne:jsonrpc` (bridge polyglot sang Python/JS/TS/Go/C#), SnakeYAML, ANTLR4 (`JSON5.g4`), Caffeine, Micrometer.

| Nhóm Module | Đại diện tiêu biểu | Vai trò |
| :--- | :--- | :--- |
| **Core Engine** | `rewrite-core` (`Tree`, `SourceFile`, `Quark`, `Markers`, `TreeVisitor`, `Cursor`, `Recipe`, `ScanningRecipe`, `RecipeScheduler`, `RecipeRunCycle`, `LargeSourceSet`, `DataTable`, `ListUtils`) | Hạ tầng LST bất biến, chia sẻ cấu trúc, lập lịch đa chu kỳ, DataTable và JGit diff |
| **Java Compiler Backends** | `rewrite-java`, `rewrite-java-{8,11,17,21,25}`, `rewrite-java-lombok` | Mô hình `J` (`Space`, `JLeftPadded`, `JRightPadded`, `JavaType`, `JavaTypeCache`), parser `javac` + `LombokSupport` |
| **Ngôn ngữ & Polyglot RPC** | `rewrite-groovy`, `rewrite-kotlin`, `rewrite-scala`, `rewrite-javascript`, `rewrite-python`, `rewrite-csharp`, `rewrite-go`, `rewrite-ruby`, `rewrite-coldfusion` | Mở rộng mô hình `J` hoặc kết nối parser/visitor ngoài qua `RewriteRpc` (`BatchVisit`, `evictSourceFile`) |
| **Build & Config** | `rewrite-maven`, `rewrite-gradle`, `rewrite-yaml`, `rewrite-json`, `rewrite-xml`, `rewrite-hcl`, `rewrite-docker` | Parser POM kèm phân giải transitive (`MavenResolutionResult`), Gradle DSL, YAML/JSON bảo toàn định dạng |

### 8.2 Kiến trúc Backend & Mô hình Trạng thái
- **Lossless Semantic Tree (LST):**
  - Mọi file là một `SourceFile extends Tree` (`Tree.java`, `SourceFile.java`) mang `UUID id`, `Markers markers`, thông tin charset/BOM/checksum, và **bất biến bảo toàn byte `printEqualsInput()`**: in lại LST phải khớp từng byte với file gốc (bao gồm cả UTF-8 BOM), nếu lệch sẽ chuyển thành `ParseError`. File nhị phân/không cần parse được đại diện bằng `Quark` (chỉ giữ metadata/path).
  - **Bảo toàn định dạng (`Space.java`, `JLeftPadded`/`JRightPadded`):** Mọi khoảng trắng và comment quanh token được giữ nguyên trong `Space` (tối ưu bộ nhớ qua bảng flyweight cho chuỗi trắng <=50 ký tự) và khớp theo `UUID` khi sửa list.
  - **Định kiểu trình biên dịch (`JavaType.java`, `JavaTypeCache.java`, `TypeTable.java`):** `ReloadableJava21Parser` chạy các pha `parseFiles -> initModules -> enterAll -> annotation processors -> attribute` của `javac` thật để gán đồ thị `JavaType` đầy đủ (hỗ trợ đa hình, generics, kế thừa, `@ref` chống chu trình). `JavaTypeCache` dùng `AdaptiveRadixTree`; `TypeTable` (`classpath.tsv.gz`) tổng hợp stub bytecode qua ASM khi thiếu JAR đầy đủ.
- **Immutability & O(1) Structural Sharing (`ListUtils.java`, `Cursor.java`):** Mọi node bất biến (`withX()` trả về chính `this` nếu field không đổi tham chiếu). `ListUtils.map()` áp dụng copy-on-write chỉ cấp phát list mới khi thực sự có phần tử thay đổi. Nhờ vậy, kiểm tra file có bị sửa hay không chỉ tốn **O(1)** (`after != before`), còn các nhánh AST không đổi được chia sẻ bộ nhớ giữa `before` và `after`.
- **Cross-Language Adapter (`TreeVisitorAdapter.java`):** Dùng **Quarkus Gizmo** sinh proxy bytecode lúc runtime để một `TreeVisitor<Tree, P>` tổng quát có thể duyệt đồng bộ qua cây `J`, `Yaml`, `Json`...
- **Phân tích toàn repo 2 pha (`ScanningRecipe<T>`):** Định nghĩa `getInitialValue()` -> pass 1 read-only `getScanner(acc)` (mọi sửa đổi AST bị bỏ qua) -> `generate(acc, generatedInThisCycle, ctx)` -> pass 2 `getVisitor(acc)` (chỉnh sửa hoặc trả về `null` để xóa file).

### 8.3 Sơ đồ Kiến trúc & Workflow (OpenRewrite)

```mermaid
flowchart TD
  SRC["Source Streams\nJava / Maven POM / Gradle / YAML / JSON / Polyglot"] --> PARSE["Language Parsers\njavac enter+attribute -> J + JavaType\nXmlParser + MavenPomDownloader -> MavenResolutionResult\nSnakeYAML / ANTLR4 / RewriteRpc"]
  PARSE --> GATE["Lossless Round-Trip Gate\nParser.requirePrintEqualsInput()\n(Mismatch -> ParseError LST, never silent format drift)"]

  GATE --> SCHED["RecipeScheduler.scheduleRun(maxCycles=3)\nFresh rootCursor per cycle + SourceFileDeadline (256-visit check)"]
  SCHED --> SCAN["Phase A: cycle.scanSources()\nRead-only ScanningRecipe.getScanner(acc)"]
  SCAN --> GEN["Phase B: cycle.generateSources()\nSynthesize new SourceFiles + path/collision validation"]
  GEN --> EDIT["Phase C: cycle.editSources() (File-Major order)\nRecipeStack depth-first: Preconditions -> visitor.visit()\n+ doAfterVisit(AddImport/AutoFormat) | RpcRecipe BatchVisit"]

  EDIT -->|"causesAnotherCycle && cycle < maxCycles"| SCAN
  EDIT -->|"Converged / PANIC"| OUT["RecipeRun Result\n1. Changeset: O(1) after != before -> JGit InMemoryDiffEntry\n   (annotates @@ hunk headers with RecipesThatMadeChanges)\n2. DataTables: SourcesFileResults, SearchResults, Errors, Stats"]
```

### 8.4 Phân tích Workflow từng bước
1. **Parsing & Attribution:** Parser từng ngôn ngữ tạo LST kèm `NamedStyles`/`Autodetect` (học thụ động style tab/space/import của repo), `GitProvenance`, `LstProvenance`, và `MavenResolutionResult`/`GradleProject` dưới dạng `Marker`. Bất kỳ sai lệch round-trip nào qua `requirePrintEqualsInput` đều thành `ParseError`.
2. **Kích hoạt Recipe (`Environment`, `YamlResourceLoader`, `ClasspathScanningLoader`):** Quét bytecode ASM tìm recipe Java và nạp YAML recipe (`META-INF/rewrite/*.yml`), kiểm tra nullability (`validate()`) và dựng cây `RecipeStack`.
3. **Vòng lặp Đa chu kỳ (`RecipeScheduler.scheduleRun` -> `RecipeRunCycle`):** Chạy tối đa `maxCycles` (mặc định `3`), tự dừng sớm khi `cycle >= minCycles && !cycle.isCausesAnotherCycle()`. Mỗi chu kỳ chạy tuần tự: (A) `scanSources`, (B) `generateSources`, (C) `editSources` theo **thứ tự ưu tiên file (file-major)** để giữ 1 file nóng trong cache/RAM. Cứ 256 lần gọi `TreeVisitor.visit` lại kiểm tra `SourceFileDeadline` (tránh treo vô hạn); các `RpcRecipe` liên tiếp cùng ngôn ngữ được gộp thành 1 lần gọi `BatchVisit`, sau đó gọi `evictSourceFile` để giải phóng RAM tiến trình con.
4. **Sinh Diff & DataTable (`InMemoryDiffEntry`, `DataTableStore`):** So sánh `Changeset` bằng tham chiếu `original != s`. `InMemoryDiffEntry` dùng JGit `VirtualInMemoryRepository` để sinh Git unified patch chuẩn xác và chèn tên class recipe làm thay đổi vào header `@@ ... @@`. `DataTable` mặc định chỉ ghi ở `cycle <= 1` để tránh nhân đôi dữ liệu khi chạy nhiều chu kỳ.
5. **Cơ chế Mở rộng Đa Repo của Moderne:** Xây LST có `javac` type-attribution đòi hỏi môi trường build đầy đủ. OpenRewrite OSS chạy theo từng repo một rồi hủy LST trên RAM. **Moderne** tách pha *tạo LST* (build 1 lần trong CI, nén thành Smile binary dùng `@ref` và `Quark`) khỏi pha *chạy recipe*, giúp stream cùng lúc 1 recipe qua hàng nghìn repo mà không cần build lại, và cung cấp ngữ cảnh cấu trúc đó cho AI Agent (`Prethink`, `Trigrep`, MCP).

### 8.5 Điểm mạnh & Điểm yếu kiến trúc (OpenRewrite)
- **Điểm mạnh:** Độ chính xác ngữ nghĩa ở cấp trình biên dịch (`javac` + `JavaTemplate` biên dịch snippet trong context chứ không nối chuỗi) và tuyệt đối không tạo diff nhiễu định dạng; hợp nhất Java + Maven + Gradle + YAML + JSON + Polyglot trong 1 pipeline tái lập 100%.
- **Điểm yếu (khi đối chiếu với bài toán bảo mật AI & microservice):**
  1. **Thế giới đóng (Closed-World Static Patterns):** Chỉ phát hiện/sửa được lỗ hổng đã viết sẵn rule (CVE dependency bump, API misuse khớp `MethodMatcher`); **không có** taint/dataflow engine tổng quát sẵn sàng cho mọi bài toán, không có khả năng suy luận nghiệp vụ để tìm race condition, multi-tenant BOLA, prompt injection hay chained SSRF.
  2. **Không có Execution Runtime & Oracle:** Không bao giờ khởi động ứng dụng, không chứng minh khai thác (`RED -> GREEN`), không chạy test suite hay kiểm tra tương thích version skew giữa các service.
  3. **Phạm vi đơn repo & phụ thuộc build:** Cần classpath/build environment đầy đủ (thiếu dependency sẽ rớt về `JavaType.Unknown`), thực thi tuần tự trong `RecipeScheduler`, và cầu nối RPC cho Python/JS có độ trễ + rủi ro deadlock cao hơn Java native.

---

## 9. Ma trận So sánh Kỹ thuật Toàn diện (7 Open-Source vs. AntFlow)

| Chiều kiến trúc | Strix | Shannon | ARTEX | PentestGPT (`_agent`) | CAI (v1.1.5) | Buttercup | OpenRewrite | **AntFlow (P2 + Multi-Repo Plan)** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Mô hình điều phối** | Dynamic tree (`asyncio` + `AgentCoordinator`) | Fixed Temporal DAG (14 agents + Capella child) | Event-driven Go Planner + N Lease Workers | Sequential SQLite `Supervisor` -> `Executor` | Handoffs + `approach_contest` + background G-CTR | 13 Redis Streams + TaskLoop + 11-node LangGraph | Deterministic Multi-Cycle `RecipeScheduler` | Fixed 8-Role Workforce + Deterministic Blueprint/DAG Compiler (`dagCompiler`/`dagExecutor`) |
| **Lưu trữ trạng thái & Crash Resume** | `agents.db` + atomic `agents.json` (process-global singletons) | Temporal event history + scoped Git commits | PostgreSQL Dual Graph + fenced `unclaimToken` + PG lease | SQLite 5 bảng (`revision` CAS) + `fsync` `events.jsonl` | `~/.cai/logs/*.jsonl` + `usage.json` (`flock`) | Redis Streams (`XAUTOCLAIM`) + AOF + Redis Maps | Bất biến trên RAM / Smile binary LST (Moderne) | SQLite 12+ bảng theo `orgId` (`trust_reports`, `cost_records`, `bench_runs`, `work_sessions`) |
| **Đồ thị mục tiêu / Code Graph** | `threat_models.json` + `coverage.json` do agent ghi | `pre-recon` + Capella 10-stage SAST | PG **Asset Graph** (global) + **Exploration Graph** (anchors) | Không (tìm trực tiếp trong shell) | `ctr/attack_graph.py` (tính xác suất Nash) | CodeQuery SQLite (`cscope`/`ctags`) + Tree-sitter + `CoverageMap` | Type-attributed LST (`javac` + `MavenResolutionResult`) | **Native Security Graphify** (TS Compiler + Python `ast` + `GUARDED_BY` + `sharedStateContention`) -> **Federated Cross-Service Graph** |
| **Cô lập Sandbox** | 1 Kali container/scan (`NOPASSWD:ALL`, `NET_ADMIN`/`RAW`, shared mutable) | Non-root Wolfi (`:ro` repo + overlay), **nhưng `seccomp=unconfined`** | Host UID/GID `10001` shim + `SealProcessEnv` + startup self-test | `SandboxPolicy.FULL_ACCESS` (dựa vào container ngoài) | PTY / attached Docker / SSH / **Host `shell=True` fallback** | **4 lớp:** Wasmtime 50MB + `killpg` + OSS-Fuzz DinD + tách Patcher/Verifier | Static only (không thực thi target) | Hardened Docker (`--network=none --cap-drop=ALL --read-only --no-new-privileges`, CPU/RAM/PID caps, `<=2` concurrent) -> **Multi-Service Docker Compose** |
| **Chống Prompt Injection & SSRF** | Tẩy ảnh khi kế thừa; bọc output spill | `pinnedLookup` chặn `169.254.0.0/16`; `permission-system` deny paths | `[[ARTEX_DATA nonce=...]]` + `PinnedDialer` (`name_only` qua proxy) | Không lọc shell; URL canonicalization ở `compile_plan` | `guardrails=False` mặc định; `fetch_url.py` DNS-pin + external framing | Tách dữ liệu fuzz/SARIF + chạy script LLM trong Wasmtime | Không dùng LLM trong core loop | `SecretRedactor`, `pathContainment` (`realpathSync` chặn `.git`/`.env*`/bench), target SSRF guard + `Sandbox` hoàn toàn offline |
| **Kiểm chứng Bằng chứng Khai thác** | Bắt buộc `http_exchange_ids` tồn tại trong Caido + LLM dedupe | TypeBox collector + SAST/DAST reconciliation | **S1 Verification:** `poe_level>=3` + verbatim >=8 runes trong HTTP body | **Receipt Grounding:** `evidence_excerpt` phải khớp nguyên văn `events.jsonl` | Agent tự kiểm tra qua `retester_agent` | **Delta Oracle:** crash trên `FUZZER` và **không** crash trên `TRACER_NO_DIFF` | Không áp dụng | Red Team PoC thật trong Docker sandbox (`RED`) đối chiếu với Trust Gate & transcript trace |
| **Vá code & Anti-Regression Oracle** | **Không** (chỉ text `fix_after` trong OSS) | **Không** (repo gắn `:ro`) | **Không** (chỉ `retester` kiểm tra lại) | **Không** | **Không** (chỉ tool edit ad-hoc) | **2 lớp:** `QEAgent` (đa sanitizer + biến thể + test) + **`POVReproducer`** độc lập | **Mạnh nhất cho mẫu cố định:** `javac` + `JavaTemplate` + lossless diff | **Red<->Blue Loop (<=3 vòng) + Dual Execution Oracle + Trust Gate G1-G7** (held-out mutations, diff guard cấm sửa test cũ, Bad-Patch Bench) |
| **Phối hợp Đa Repo / Microservice** | Không (single workspace) | Không (1 repo `:ro` + 1 URL) | Multi-target HTTP, không phân tích cross-repo code | Không | Không | Không (1 OSS-Fuzz project) | **Qua Moderne:** stream LST + batch PR theo từng recipe | **Multi-Repo Plan:** `ContractProposal` negotiation (<=2 vòng) + Multi-Service Oracle (**Version-Skew matrix**) + Linked Draft PRs |
| **Kiểm soát Context & Chi phí** | `maybe_compact` giữ cặp tool-call + **90% budget reserve** cho Root | `pi` compaction + tracking chi phí (không có USD cutoff) | Spill 30k + NOA + **LSM Cold-Graph Compactor** + `BudgetLedger` | Stateless episodes + hard slice (4 closed tasks, 6 obs) | Compaction 2 pha (800-char truncate + Summary) + `CAI_PRICE_LIMIT` | Virtual key **`LITELLM_MAX_BUDGET`** (prefer over master key) | Không dùng LLM; `SourceFileDeadline` 256-visit check | `costRecorder.ts` theo từng incident (tokens/USD/sandbox time) + phân tầng `fast`/`strong` + step cap DAG (<=10 nodes, <=12 steps) |
| **Định tuyến & Failover LLM** | 1 model/scan (`_TurnGuardModel`) + dedupe model | 1 model/scan + Temporal 5x + SDK 8x retry | `llmpool.Pool` + PG Circuit Breaker (**failover chỉ trước event đầu**) | 1 backend (`claude`/`codex`), không failover | `httpx` fast-path + LiteLLM adapter | `.with_fallbacks([gpt-4.1, claude-4.5, gemini])` theo vai trò | Không dùng LLM | AWS Bedrock `fast` (Recon/Gatekeeper) vs `strong` (Red/Blue Patcher), strict allow-list + live probe |
| **Quản trị Con người & IAM** | Interactive pause/ask; không có IAM theo tool | Không có IAM; cấu hình YAML `rules.avoid` | `pendingManager` cho rule `ask`; không có approval gate PR | Không | `guardrail` tripwire nếu bật | Hoàn toàn tự động (thi AIxCC) | Không áp dụng (review PR ở GitHub) | **7 thin IAM tools** (`listEffectiveByWorker` deny precedence) + **1 Finding = 1 Worktree = 1 `ApprovalRequest` (`SHA256` `diffSha256`) = 1 Draft PR** (không auto-merge) |

---

## 10. Playbook Áp dụng cho AntFlow ("Học gì — Tránh gì — Khác biệt ở đâu")

### 10.1 Những cơ chế Kỹ thuật Đáng học (Adopt Blueprint)

| Nguồn | Cơ chế cụ thể trong mã nguồn | Cách áp dụng trực tiếp vào AntFlow (P2 -> Multi-Repo) |
| :--- | :--- | :--- |
| **PentestGPT** | `compile_plan` + `compile_execution` (`plan.py`, `execution.py`) & `audit.py` | Áp dụng nguyên lý **"LLM đề xuất JSON -> Backend compiler kiểm tra bất biến"**: bắt buộc mọi `ContractProposal` và báo cáo Red Team phải trích dẫn chuỗi bằng chứng khớp nguyên văn từ Docker sandbox receipt (`stdout`/`http_body` trace), nếu không sẽ tự động hạ trạng thái thay vì tin lời LLM. |
| **Buttercup** | Tách `QEAgent` nội bộ với **`POVReproducer`** độc lập (`pov_reproducer.py`) + **Delta Tracer** (`TRACER_NO_DIFF`) | Trong **Stage 4 Multi-Service Oracle** của AntFlow, giữ chặt nguyên tắc **Patcher (Blue) không tự chấm đậu**: `trustGate.ts` (G1–G7) + `dockerSandbox` phải build sạch cặp service mới và tái hiện toàn bộ public + held-out mutations một cách độc lập, cộng thêm kiểm chứng **differential (trước/sau vá)** và **version skew**. |
| **Buttercup** | 11-node LangGraph `PatcherLeaderAgent` + `ReflectionAgent` (`patcher/agents/reflection.py`) | Nâng cấp `engagementLoop.ts` (hiện <=3 vòng Red<->Blue): thêm bộ phân loại lỗi & chống lặp vòng (`incomplete_fix`, `missing_code_snippet`, `regression_issue`) khi Blue fail G1–G7 để hướng dẫn vòng vá kế tiếp chính xác hơn thay vì retry mù. |
| **Buttercup** | Virtual key `LITELLM_MAX_BUDGET` (`common/llm.py:142-156`) + cross-entry patch merging | Bổ sung **ngưỡng ngắt chi phí cứng theo incident (`maxCostUsd`)** ngay trong `costRecorder.ts` / `dagExecutor.ts` để kiểm soát chi phí Red<->Blue & Multi-Repo thay vì chỉ đếm step. |
| **ARTEX** | `dataEnvelope` nonce-tagged (`agent/data_envelope.go`) + `SecretRedactor` | Khi agent AntFlow đọc `README.md`, mã nguồn target lạ hoặc HTTP response trong **Federated Graph / Red Team**, bọc toàn bộ dữ liệu untrusted bằng nonce token ngẫu nhiên động per-turn để chống `antflow.target.json` hoặc source code chứa payload prompt injection giả mạo khung phân tích. |
| **ARTEX** | `llmpool` circuit breaker & **chỉ failover trước event đầu** (`llmpool/pool.go`) + `PinnedDialer` | Tái sử dụng quy tắc của `target_dial.go` để gia cố thêm SSRF check cho Git HTTPS remote và bất kỳ endpoint kiểm thử nào; với streaming Bedrock, giữ quy tắc chỉ retry/failover trước khi stream phát chunk đầu để không rách lịch sử tool-call. |
| **Strix** | `_TurnGuardModel` (`config/models.py`) + `maybe_compact` giữ cặp tool-call + **90% subagent budget reserve** (`core/hooks.py`) | Khi chạy nhiều agent song song trên **Multi-Repo Incident Blackboard**, luôn cắt biên context tại điểm không có tool-call đang mở và **dành riêng 10–15% token/step budget cho Gatekeeper / Coordinator** tổng hợp `ContractProposal` và báo cáo cuối. |
| **Shannon** | Git checkpoint rollback theo từng pha (`git-manager.ts`) + **partial lane isolation** (`workflows.ts`) | Trong Multi-Repo (N repo/finding cùng lúc), giữ bất biến **1 Finding / 1 Service Patch = 1 Worktree độc lập** kết hợp cơ chế `partial` degradation: lỗi/từ chối ở một nhánh phụ không làm mất công sức và Draft PR đã được Trust Gate duyệt ở nhánh chính. |
| **OpenRewrite** | `ScanningRecipe` + `TypeTable` + `JavaType` lossless diffing (`rewrite-core`) | Không viết lại bộ refactor AST thủ công cho lỗi phụ thuộc/CVE đã biết: có thể tích hợp recipe OpenRewrite (hoặc `dependencyUpgrade.ts` cho JS/Python) như **một tool tất định** do Blue Team gọi ở pha đầu trước khi nhờ `strong` LLM tự viết patch logic phức tạp. |

---

### 10.2 Các Anti-Pattern Đã Quan sát & Tuyệt đối Tránh

1. **Tắt bảo vệ theo mặc định & fallback thực thi trực tiếp trên host (như `CAI`):** `CAI_GUARDRAILS=false` mặc định và `_run_local_async()` chạy `subprocess.Popen(..., shell=True)` trên host là cực kỳ nguy hiểm với codebase mục tiêu chứa prompt injection. AntFlow phải giữ mặc định **fail-closed** (`--network=none`, `--cap-drop=ALL`, không fallback local trừ cờ test tường minh `ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK=true`).
2. **Container chia sẻ chung quyền root/sudo & `seccomp=unconfined` (như `Strix` / `Shannon`):** Tránh `NOPASSWD:ALL`, `NET_ADMIN`/`NET_RAW`, hoặc gắn tất cả subagent vào cùng một mutable workspace container. AntFlow cần duy trì **per-finding worktree** tách biệt.
3. **Thả lỏng Oracle khi thiếu bài test (như `Buttercup` `qe.py:553-559`):** Tuyệt đối không bao giờ gán `PASS` mặc định nếu `testCommand` rỗng hoặc thất bại khi tìm test. Trust Gate G1–G7 phải giữ nguyên tắc **fail-closed** (`verdictFromGates` — thiếu bằng chứng test hoặc missing worktree là từ chối hoặc hạ cấp rõ trạng thái, không bao giờ xanh giả).
4. **Rò rỉ bí mật vào JSONL log (như `CAI` `run_to_jsonl.py:118-158`) & Process-global Singletons (như `Strix`):** Không bao giờ ghi raw token/key hay gọi IP lookup ra ngoài trong logger; mọi trạng thái phải cô lập chặt theo `orgId` và `incidentId` như kiến trúc Fastify + SQLite hiện tại của AntFlow.
5. **Quên ngữ cảnh dài hạn do cắt cứng (như `PentestGPT` `4 tasks / 6 obs`):** Khi nén lịch sử trên Incident Blackboard, cần có tầng digest tổng hợp bề mặt đã kiểm tra (tương tự `coverage.json` của Strix hoặc LSM Cold-Graph của ARTEX) để tránh Red/Blue Team lặp lại giả thuyết cũ.

---

### 10.3 Lợi thế Cạnh tranh Cốt lõi của AntFlow + Multi-Repo Coordinated Response

Qua đối chiếu mã nguồn cả 7 hệ thống lớn nhất ngoài thị trường hiện nay, có thể khẳng định **không một repo nào** giải quyết trọn vẹn bài toán nằm ở **giao điểm 5 lớp** mà AntFlow đang xây dựng (kế thừa nền P2 trong `AGENTS.md` + kế hoạch trong `multi-repo-coordinated-response-plan.md`):

1. **Phát hiện xuyên ranh giới tin cậy (Federated Security Graph vs. Single-Repo Silo):** Strix, Shannon, PentestGPT, Buttercup đều chỉ nhìn 1 target hoặc 1 codebase; OpenRewrite chỉ thấy LST tĩnh từng repo. AntFlow dựng **Federated Security Graph** nối từ `ENTRY_*` của `superapp-mini-gateway` qua lời gọi HTTP/RPC tới `SINK_*` của `finledger-pay` — tự động phát hiện những lỗi mà nhìn từng repo riêng lẻ đều trông "hợp lệ" (ví dụ unsigned tenant header, callback hijack, cross-service replay).
2. **Thương lượng Hợp đồng Kỹ thuật (`ContractProposal`) trước khi sửa code:** Thay vì để Blue Team ở từng repo tự vá mù quáng (làm lệch header/signature và đánh sập tích hợp giữa 2 service), AntFlow buộc các agent thống nhất một `ContractProposal` có schema, chiến lược **Expand-and-Contract**, và kế hoạch rollback (<=2 vòng) trước khi động vào worktree.
3. **Multi-Service Sandbox Oracle + Version-Skew Check + Anti-Reward-Hacking G1–G7:** Vượt lên trên kiểm chứng 1 chiều của Strix/ARTEX và khắc phục lỗ hổng đơn-service của Buttercup, AntFlow không chỉ chạy `RED -> GREEN` trên Docker Compose đa service khi cả 2 đã nâng cấp, mà còn kiểm tra **ma trận lệch phiên bản (Old Gateway + New Downstream hoặc ngược lại)** kết hợp **held-out mutations & AST anti-cheating (Trust Gate G1–G7)** để đảm bảo bản vá không gian lận test và không gây downtime khi deploy lệch pha.
4. **Quản trị Nhân lực Số Doanh nghiệp (Governed Digital Workforce):** Khác với công cụ CLI/hacker (ARTEX, CAI, PentestGPT) hay bot thi đấu tự trị (Buttercup), AntFlow cung cấp **Fixed Response Team có IAM phân quyền theo 7 thin tools (`listEffectiveByWorker` ưu tiên `deny`)**, theo dõi trực quan đồng bộ trên 3D Office, hạch toán chi phí minh bạch, và **Action-Bound Approval (`SHA256` gắn `diffSha256`)** cho từng cụm Draft PR liên kết — tuyệt đối không auto-merge vào `main`, đáp ứng trọn vẹn yêu cầu kiểm toán tài chính (`TT 50/2024/TT-NHNN`, `TT 77/2025/TT-NHNN`).
