# ĐẶC TẢ GIAO DIỆN & API HIỂN THỊ SECURITY KNOWLEDGE GRAPH (v1.0)

**Tên phân hệ:** AntFlow Security Knowledge Graph UI *(nâng cấp màn hình `FleetGraphPage.tsx` từ bản đồ dịch vụ phẳng lên không gian quan sát đồ thị an ninh 2 tầng + 4 Security Lenses)*
**Phiên bản:** `v1.0` *(đồng bộ với `docs/momo_shieldops_spec.md` `v6.3` — **[Đã build & merge ở PR #9, `eb6e097`]**)*
**Ngày lập:** 2026-11-25
**Tài liệu liên quan:** [`docs/SYSTEM_GUIDE.md`](../SYSTEM_GUIDE.md), [`docs/momo_shieldops_spec.md`](../momo_shieldops_spec.md) (`v6.3`), [`docs/architecture.md`](../architecture.md) (ADR 007), [`AGENTS.md`](../../AGENTS.md), [`docs/diagrams/README.md`](../diagrams/README.md)

> **Ký hiệu trong tài liệu:**
>
> - **[Đã chốt]**: ràng buộc kiến trúc, bảo mật hoặc UX bắt buộc phải giữ đúng khi triển khai.
> - **[Đề xuất]**: thiết kế UI/API chi tiết, có thể tinh chỉnh trong phạm vi không phá vỡ bất biến.

---

## 1. Mục tiêu & Khoảng trống Hiện tại

### 1.1 Hiện trạng sau PR #6 (`FleetGraphPage.tsx`)

Hiện tại, engine backend (`backend/src/engine/code-graph/`) đã trích xuất sẵn đồ thị an ninh giàu ngữ nghĩa bằng TypeScript Compiler API và Python `ast` với **0 LLM tokens** (`SecurityCodeGraph` và `FleetKnowledgeGraph`), bao gồm:

- **Nút (`CodeGraphNodeKind`):** `file`, `class`, `function`, `entry_http`, `entry_bridge`, `entry_ai_tool`, `middleware`, `sink` (gồm 8 loại `SinkCategory`: `SINK_LEDGER_WRITE`, `SINK_DB_QUERY`, `SINK_HTTP_OUTBOUND`, `SINK_REDIRECT`, `SINK_FS_ARCHIVE`, `SINK_LLM_PROMPT`, `SINK_AUTH_VERIFY`, `SINK_VULN_DEP_CALL`), `state_store`, và `channel` (`http`, `kafka`, `mq`, `grpc`, `redis`, `shared_db`).
- **Cạnh (`CodeGraphEdgeRelation` + `CodeGraphConfidence`):** `imports`, `contains`, `calls`, `mounts`, `guarded_by`, `reads_state`, `writes_state`, `reaches_sink`, `publishes_to`, `consumes_from`, kèm độ tin cậy `EXTRACTED | INFERRED | AMBIGUOUS`.
- **Phân tích cấp cao (`CodeGraphArtifact`):** `attackPaths`, `sharedStateContention` (`writers` với `hasAtomicLockHint`), `godNodes`, `surprisingConnections`, `diffBlastRadiusFiles`, và `findDependencyReachability()`.

Tuy nhiên, `frontend/src/features/fleet/FleetGraphPage.tsx` hiện chỉ hiển thị **lưới card đơn giản cấp dịch vụ** (mỗi service là 1 hộp phẳng ghi số files/entries/sinks + danh sách text bên dưới). Toàn bộ ngữ cảnh nội vi bên trong từng microservice chưa được đưa lên UI.

### 1.2 Mục tiêu của Đặc tả

1. **Cho con người nhìn thấy thứ AI & Oracle nhìn thấy:** Giúp kỹ sư AppSec, Tech Lead và CISO trực quan hóa chính xác đường đi từ HTTP/Bridge/AI Entrypoint qua lớp Middleware (`GUARDED_BY`) tới Sink nhạy cảm, chuỗi tấn công liên dịch vụ, và phạm vi ảnh hưởng bản vá (`diffBlastRadius`) — tránh đọc diff mò.
2. **Chống "Hairball" (đồ thị rối như mạng nhện):** Tuyệt đối không đổ hàng trăm nút `file`/`function` thô lên canvas cùng lúc. Dùng **kiến trúc 2 tầng (`L1 Fleet` ↔ `L2 Service`)** kết hợp **4 Security Lenses chuyên biệt** và giới hạn cắt ngọn ở backend (`maxNodes = 150`, `maxEdges = 300`).
3. **Gắn trực tiếp vào tác chiến Incident & Shield:** Liên thông hai chiều với `Incident Command` và `Virtual Office`: tô sáng đường khai thác đã chứng minh, nút đã có Shield Gateway chặn tạm, và file đã vá trên worktree.

### 1.3 Phi mục tiêu (Non-Goals) [Đã chốt]

- **Không biến thành IDE / trình soạn thảo code:** Không nhúng Monaco Editor, không cho chỉnh sửa file từ giao diện Knowledge Graph. Xem trước code trong Inspector Rail chỉ là **Redacted Read-Only Code Peek** tối đa `25` dòng.
- **Không tự ý quét ngoài quyền `orgId`:** Mọi đồ thị chỉ dựng từ các target đã đăng ký thuộc tổ chức hiện tại (`targetsRepo`).
- **Không dùng LLM để vẽ đồ thị:** Chiếu đồ thị và xếp layout chạy hoàn toàn tất định (`0` LLM tokens).

---

## 2. Kiến trúc Điều hướng Hai Tầng (`L1 Fleet` ↔ `L2 Service`) & Đồng bộ Trạng thái

![Kiến trúc điều hướng hai tầng và Inspector Rail của Knowledge Graph UI](../diagrams/kg-ui-drilldown.svg)

### 2.1 Hai tầng quan sát rõ ràng

| Tầng | Phạm vi | Đối tượng chính trên Canvas | Khi nào người dùng ở tầng này |
| :--- | :--- | :--- | :--- |
| **L1 — Macro Fleet Topology** | Toàn bộ target đã đăng ký của tổ chức (`orgId`) | `ServiceFleetNode` (dịch vụ TS/Python/other) nối qua cạnh `CrossServiceLink` (`HTTP`, `Kafka`, `MQ`, `gRPC`, `Redis`, `shared_db`) | Bao quát kiến trúc hệ thống, tra cứu bán kính ảnh hưởng CVE liên dịch vụ (`Dispatch Plan`), phát hiện chuỗi tấn công xuyên microservice (`consumerGuarded = false`) |
| **L2 — Intra-Service Security Graph** | Bên trong **1** microservice (`targetId`) được chọn | Đồ thị phân lớp theo **1 trong 4 Security Lenses**: `Entrypoint` → `Middleware (GUARDED_BY)` → `Handler` → `Sink` / `StateStore` / `Outbound ChannelBridge` | Điều tra đường đi hàm lỗi từ ngoài vào, đối chiếu decoy có guard vs route hở, xem tranh chấp trạng thái `sharedStateContention`, hoặc đánh giá `diffBlastRadius` trước khi duyệt PR |

### 2.2 Quy tắc chuyển tầng & Đồng bộ URL / Store [Đề xuất]

Trạng thái điều hướng của trang `fleet/` (`KnowledgeGraphPage` / `FleetGraphPage`) được quản lý đồng bộ giữa Zustand store (`useWorkforceStore` hoặc slice `useKnowledgeGraphStore`) và query params trên URL (hoặc hash state) để hỗ trợ deep-link từ Incident Command:

```typescript
export type KnowledgeGraphLevel = 'fleet' | 'service';
export type SecurityGraphLens =
  | 'attack_surface'      // Lens 1 (mặc định)
  | 'cve_reachability'    // Lens 2
  | 'shared_state'        // Lens 3
  | 'hubs_blast_radius';  // Lens 4

export interface KnowledgeGraphViewState {
  level: KnowledgeGraphLevel;
  targetId: string | null;           // Bắt buộc khi level === 'service'
  lens: SecurityGraphLens;
  incidentId: string | null;         // Bối cảnh Incident đang overlay (nếu đi từ Incident Command)
  showGuardedDecoys: boolean;        // Mặc định true (làm mờ decoy có guard); tắt để chỉ xem đường hở
  cvePackage: string;
  cveSymbol: string;
  selectedElement:
    | { kind: 'node'; id: string }
    | { kind: 'edge'; id: string }
    | null;
}
```

**Hành vi chuyển đổi:**
1. **L1 → L2 (Drill-down):** Nhấp đúp vào `ServiceFleetNode`, hoặc bấm nút `"Inspect Service Graph →"` trong Inspector Card ở L1 → chuyển `level = 'service'`, giữ nguyên `cvePackage`/`cveSymbol` (nếu đang lọc CVE thì tự động mở `lens = 'cve_reachability'`).
2. **L2 → L1 (Breadcrumb):** Header phía trên canvas luôn hiện `Fleet Knowledge Graph / <targetId>` với nút quay lại `← Back to Fleet`.
3. **Nhảy ngang giữa 2 Microservice từ nút Channel (`ChannelBridgeNode`):** Ở cột cuối bên phải của L2, mỗi `channel` đi ra/vào service (`HTTP /v1/vault/{id}/store`, `Kafka payment.transfer.requested`) hiển thị nút `"Jump to <peerServiceId> →"`. Bấm vào sẽ chuyển trực tiếp sang L2 của microservice đối ứng và tự chọn đúng handler tiêu thụ/phát kênh đó.

---

## 3. Bốn Chế độ Lọc Chuyên biệt (4 Anti-Hairball Security Lenses ở Tầng L2)

Ở tầng L2, thanh toolbar ngay phía trên canvas hiển thị **Segmented Control gồm 4 Lenses** kèm bộ đếm số nút đang hiển thị (`nodesShown / nodesTotal`). Chỉ những nút/cạnh liên quan đến Lens đang chọn mới được backend chiếu ra (`maxNodes = 150`).

### 3.1 Lens 1 — `Attack Surface & Guard Coverage` (Mặc định)

- **Câu hỏi trả lời:** *"Dịch vụ này có những cửa vào nào, cửa nào được middleware bảo vệ (`GUARDED_BY`), cửa nào đi thẳng tới Sink nhạy cảm?"*
- **Thành phần hiển thị:**
  - Cột `Entry` (`entry_http`, `entry_bridge`, `entry_ai_tool`).
  - Cột `Guards` (`middleware` như `requireAuth`, `requireAdmin`, `validateSignature`).
  - Cột `Handlers` (chỉ giữ hàm nằm trên đường nối `Entry → Sink` hoặc `Entry → Outbound Channel`, rút gọn độ dài đường gọi qua cạnh rút gọn nếu vượt quá `4` hop trung gian).
  - Cột `Sinks & Channels` (`sink` với nhãn `SinkCategory` + `channel` outbound).
- **Công tắc `"Show Guarded Decoys"`:**
  - Khi **bật** (mặc định): đường đi có ít nhất 1 `GUARDED_BY` hiển thị nét dịu (`opacity: 0.55`, badge xanh ngọc `Guarded`) để người duyệt thấy AntFlow nhận diện đúng decoy; đường không có guard hiển thị nổi bật màu cam/đỏ (`Unguarded`).
  - Khi **tắt**: ẩn các nhánh `Guarded` chỉ còn bề mặt tấn công chưa có khiên bảo vệ ở tầng code.

### 3.2 Lens 2 — `CVE & Dependency Reachability`

- **Câu hỏi trả lời:** *"Hàm lỗi trong gói CVE (ví dụ `lodash.defaultsDeep` hay `yaml.load`) có thật sự bị gọi từ API công khai nào không, hay chỉ là dead dependency?"*
- **Điều khiển đi kèm:** Dropdown chọn nhanh từ các `SecurityAdvisory` / `SecurityIncident` đang mở của target (hoặc gõ tay `package` + `symbols`).
- **Thành phần hiển thị:**
  - Chạy `findDependencyReachability` (`0` tokens) để dựng đồ thị con riêng cho đường `Entrypoint → Call Chain → SINK_VULN_DEP_CALL`.
  - Hiển thị banner trạng thái trên đỉnh canvas khớp với nguyên tắc **Fallback bảo thủ** (`momo_shieldops_spec.md` §1.4):
    - Nếu tìm thấy `EXTRACTED` paths: hiện `"Verified Reachable: N entrypoint path(s) reach <pkg>.<sym>"`.
    - Nếu có lời gọi động/chưa rõ thành viên (`member === undefined` hoặc `confidence !== 'EXTRACTED'`): hiện cảnh báo vàng `"Ambiguous / Inferred Call Site — handed off to Red Team AI for sandbox verification"` (không che giấu).
    - Nếu `0` paths: hiện Empty State trung thực `"Package imported/present in lockfile, but 0 reachable entrypoint paths detected (not_reachable)"`.

### 3.3 Lens 3 — `Shared-State & Race Contention`

- **Câu hỏi trả lời:** *"Các endpoint nào đang cùng đọc/ghi vào một trạng thái chia sẻ (`ledger`, `wallet_balance`, `redis`) mà thiếu khóa nguyên tử (`hasAtomicLockHint === false`)?"*
- **Thành phần hiển thị:**
  - Làm trung tâm là các nút `state_store` (`writes_state`, `reads_state`).
  - Nối ngược tới mọi `Entrypoint` / `Handler` có ghi vào store đó (`sharedStateContention`).
  - Phân biệt bằng màu viền & badge:
    - Store có `>= 2` writer không đồng bộ lock (`writers.some(w => !w.hasAtomicLockHint)`): viền **Rose (`#fb7185`)**, gắn nhãn `"Race Candidate · No Lock Hint"`.
    - Store có atomic lock / transaction hint: viền **Emerald (`#34d399`)**, gắn nhãn `"Atomic / Transactional"`.

### 3.4 Lens 4 — `Architecture Hubs & Diff Blast Radius`

- **Câu hỏi trả lời:** *"Nếu một finding tạo ra bản vá sửa X file, những entrypoint và dịch vụ nào nằm trong bán kính nổ (blast radius)? Đâu là các nút cổ chai (`godNodes`) và kết nối bất thường?"*
- **Thành phần hiển thị:**
  - Làm nổi bật các `godNodes` (kích thước thẻ nhấn nhẹ + huy hiệu bậc kết nối `deg = K`).
  - Vẽ `surprisingConnections` bằng đường nét đứt kèm tag `INFERRED` / `AMBIGUOUS`.
  - Khi chọn một Finding hoặc truyền `incidentId` có worktree patch / `diff_scoped` audit: toàn bộ nút nằm trong `diffBlastRadiusFiles` được viền vàng/cam (`#fbbf24` / `#fb923c`) và gắn chip `"In Diff Blast Radius"`, giúp reviewer duyệt PR biết ngay phạm vi ảnh hưởng trước khi bấm Merge hoặc bật Level-2 Canary.

---

## 4. Lớp phủ Tác chiến Sống (Live Incident, Shield & Agent Activity Overlay)

Knowledge Graph UI không đứng tách rời như một trang báo cáo tĩnh mà liên kết trực tiếp với vận hành SOC:

1. **Deep-Link hai chiều với Incident Command:**
   - Trong `IncidentCommandPage` (`ImpactBlock.tsx`, `EvidenceBlock.tsx`, `RemediationBlock.tsx`), bổ sung nút `"Inspect in Knowledge Graph →"` mở thẳng trang Fleet Graph ở tầng L2 của `incident.targetId`, tự động chọn `lens = 'cve_reachability'` (nếu nguồn A) hoặc `'attack_surface'` / `'hubs_blast_radius'` (nếu nguồn B hoặc đã có worktree patch) kèm `incidentId`.
   - Khi đang bật `incidentId` overlay ở tầng L2, một **Incident Context Bar** nhỏ gọn ghim trên góc canvas hiển thị trạng thái hiện tại của Incident (`triaging`, `contained_remediating`, `rolling_out`, `pr_opened`...), liên kết `"← Back to Incident Command"`, và danh sách file đang được Blue Team sửa trong worktree.
2. **Huy hiệu Shield Gateway (`ContainmentAction`):**
   - Mỗi `entry_http` node đối chiếu với `containment_actions` hiện hành của `(orgId, targetId)`:
     - Có rule `active`: hiện icon khiên màu **Emerald (`#34d399`)** + tooltip `"Shield Active · expires <TTL>"`.
     - Có rule `pending_approval`: hiện icon khiên màu **Amber (`#fbbf24`)** + link tới Approvals.
3. **Nhịp hoạt động Agent trực tiếp (SSE):**
   - Khi một `DigitalWorker` (`Recon`, `Red Team`, `Blue Team`) phát sự kiện SSE `AGENT_THINKING_STARTED` hoặc gọi `query_code_graph` cho `targetId` đang xem, badge trạng thái trên thanh header hiển thị nhẹ `"Red Team querying graph · <sessionId>"` (tôn trọng `prefers-reduced-motion`, không nhấp nháy gắt).

---

## 5. Slide-Over Inspector Rail (`360px`) & Redacted Code Peek

Khi người dùng click vào bất kỳ Node hoặc Edge nào ở tầng L1 hoặc L2, một ngăn trượt bên phải rộng `360px` (`border-l border-zinc-800 bg-[#111114]`) mở ra mà **không làm mất vị trí pan/zoom hiện tại của canvas**:

### 5.1 Nội dung khi chọn Node

| Khối thông tin | Nội dung hiển thị (chế độ L1 `service`) | Nội dung hiển thị (chế độ L2 `node`) |
| :--- | :--- | :--- |
| **Header** | Tên `targetId`, ngôn ngữ (`Node/TS`, `Python`), nút `"Inspect Service Graph →"` | `node.label`, badge `node.kind` (Entry / Guard / Handler / Sink / Store / Channel), file + dòng (`file:line`) |
| **Thuộc tính An ninh** | Số endpoints, sinks, external calls; số cross-service links vào/ra; trạng thái Shield | `SinkCategory` (nếu là sink), danh sách `GUARDED_BY` middlewares (nếu là entrypoint), `hasAtomicLockHint` (nếu là state_store), trạng thái `inDiffBlastRadius` |
| **Liên kết Đang mở** | Danh sách Incident đang mở của dịch vụ + liên kết chéo tới peers | Các `attackPaths` đi qua nút này; các Incident liên quan (click chuyển thẳng sang Incident Command) |
| **Redacted Code Peek** *(chỉ ở L2)* | *(Không hiện ở L1)* | Khung mã nguồn **chỉ đọc**, tối đa **25 dòng** (`[line - 12, line + 12]`) tô sáng dòng trung tâm, đánh số dòng bằng monospace. Bắt buộc lấy từ API `/code-snippet` đã qua `resolveContainedPath` + `SecretRedactor`. |

### 5.2 Nội dung khi chọn Edge

Hiển thị `source → target`, loại quan hệ (`relation`: `calls`, `guarded_by`, `writes_state`, `publishes_to`...), `confidence` (`EXTRACTED` solid / `INFERRED` amber dashed / `AMBIGUOUS` rose dashed), và vị trí lời gọi `location` (`file:line`) kèm nút mở nhanh Redacted Code Peek đúng tại dòng gọi hàm đó.

---

## 6. Hệ thống Thị giác Monochrome Zinc, Custom Nodes & Thuật toán Bố cục Phân lớp

### 6.1 Bảng ánh xạ Token màu (khớp `frontend/src/styles/index.css`) [Đã chốt]

| Vai trò trên Đồ thị | Background / Fill | Border / Stroke | Text / Badge Accent |
| :--- | :--- | :--- | :--- |
| **Canvas nền** | `#09090b` (`--bg-canvas`) | Dot grid `#27272a` | — |
| **Node thường (Handler / File / Module)** | `#111114` (`--bg-panel`) | `#27272a` (`--border-primary`) | `#f4f4f5` / `#a1a1aa` |
| **Entrypoint (`entry_*`)** | `#111114` | `#3f3f46` (`--border-strong`), khi active CVE/attack dùng `#fb923c` | Badge `ENTRY` · `HTTP/BRIDGE/AI` |
| **Middleware (`GUARDED_BY` / Shield Active)** | `#0d1714` | `#34d399` (`--accent-teal`) | `#34d399` |
| **Sink / Race Unguarded / Exploit Path** | `#1a1114` | `#fb7185` (`--accent-red`) | `#fb7185` |
| **Diff Blast Radius / Ambiguous / Pending** | `#19160e` | `#fbbf24` (`--accent-amber`) | `#fbbf24` |
| **Cross-Service Channel Bridge** | `#17171b` (`--bg-elevated`) | `#fb923c` (khi thuộc chuỗi liên dịch vụ) hoặc `#3f3f46` | `#fb923c` |

### 6.2 Bốn Custom ReactFlow Node Components

1. `ServiceFleetNode` (Tầng L1): thẻ rộng `260px` hiển thị `targetId`, ngôn ngữ, bộ 3 chỉ số (`files · entries · sinks`), badge số CVE / Shield đang bật, nút hover `"Inspect L2 →"`.
2. `SecurityEntityNode` (Tầng L2): thẻ rộng `240px` (`height ~74px`), tối đa 2 dòng chữ (`label` cắt gọn + `sourceFile:line` bằng monospace), kèm tối đa 2 pill trạng thái nhỏ (`SinkCategory`, `Guarded`, `Race`, `Blast`) — tránh nhồi nhét bảng dài trong node.
3. `ChannelBridgeNode` (Tầng L2 cột phải): hiển thị `protocol` (`HTTP` / `Kafka` / `MQ` / `gRPC`) + `channelName` + tên microservice đối tác (`peerServiceId`) để làm cầu nhảy sang repo khác.
4. `GroupRankHeader` (Nhãn cột nền, `selectable: false`, `draggable: false`): thanh tiêu đề mảnh ở đỉnh mỗi cột rank (`ENTRYPOINTS` · `GUARDS` · `HANDLERS` · `SINKS / STORES` · `PEER CHANNELS`) giúp người đọc quét từ trái sang phải ngay lập tức.

### 6.3 Thuật toán Bố cục Phân lớp Thuần TypeScript (`computeLayeredGraphLayout`) [Đề xuất]

Không cài thêm thư viện layout đồ thị nặng ngoài (`dagre` / `elkjs`) nếu chưa cần thiết; viết một hàm thuần TypeScript có unit test (`frontend/src/features/fleet/layout/layeredLayout.ts`) hoạt động ổn định cho tối đa `150` nút:

1. **Phân cột (Rank Assignment) ở tầng L2:**
   - `Rank 0`: `entry_http`, `entry_bridge`, `entry_ai_tool`
   - `Rank 1`: `middleware` (và các guard liên quan)
   - `Rank 2`: `function`, `class`, `file` (nút trung gian trên call chain)
   - `Rank 3`: `sink`, `state_store`
   - `Rank 4`: `channel` (cầu nối liên microservice)
2. **Giảm giao cắt cạnh (1-pass Barycenter Sort):**
   - Cố định thứ tự dọc cột `Rank 0` theo alphabet tên route để ổn định giữa các lần tải.
   - Với `Rank 1..4`: gán điểm sắp xếp của mỗi node bằng trung bình cộng chỉ số `row` của các node nối tới nó ở cột trước; node cô lập xếp xuống cuối cột.
3. **Gán tọa độ chuẩn (`4px` grid):**
   - `colGap = 300px`, `rowGap = 108px`, `origin = (48, 72)`.
   - Nếu một cột dài quá `12` node, cho phép gập cụm theo nhóm hoặc dịch mượt để không chồng đè bất kỳ cặp hộp nào (`overlap = 0` phải được chứng minh bằng unit test).
4. **Phân lớp tầng L1 (`ServiceFleetLayout`):**
   - Các dịch vụ `producer` xếp bên trái, dịch vụ trung gian ở giữa, `consumer` thuần xếp bên phải (tính bằng bậc `inDegree / outDegree` trên `crossServiceLinks`), thay cho lưới `col = idx % 3` cứng hiện nay để mũi tên liên dịch vụ chảy tự nhiên từ trái sang phải.

---

## 7. Hợp đồng API Backend & Zod Schemas [Đã chốt]

![Luồng dữ liệu và bảo vệ biên API cho Knowledge Graph UI](../diagrams/kg-ui-lenses-dataflow.svg)

### 7.1 Nguyên tắc & Cache ở Backend (`FleetGraphService` + `fleet-graph.routes.ts` / `targets-intel.routes.ts`)

- **Xác thực & Cô lập `orgId`:** Mọi route dưới `/api/v1/security/*` đi qua `options.authenticate`. Endpoint tầng L2 **bắt buộc** kiểm tra quyền sở hữu target qua `await targetsRepo.getByTargetId(ctx.orgId, targetId)`. Nếu target không tồn tại trong `orgId` này (dù thư mục có nằm trong `fixturesRoot` trên đĩa) → trả `404 NotFoundError`.
- **Chiếu Lens & Cắt ngọn ở Backend (`projectSecurityCodeGraph`):**
  - Cache đối tượng `SecurityCodeGraph` đầy đủ theo `(orgId, targetId)` (tự `invalidate(orgId)` khi `POST /targets`, `POST /targets/:id/resync`, hoặc kết thúc engagement/diff mới).
  - Áp dụng bộ lọc theo `lens` **trước** khi serialize JSON trả về browser, giữ tối đa **`maxNodes = 150`**, **`maxEdges = 300`**.
  - **Thứ tự ưu tiên giữ nút khi cắt ngọn:** `(1)` Nút khớp Incident/CVE/Diff đang chọn → `(2)` `entry_*`, `middleware`, `sink`, `state_store`, `channel` → `(3)` Hàm trung gian nằm trên đường đi ngắn nhất giữa (1) và (2). Sau khi chốt tập `keptNodeIds`, chỉ giữ các `edge` mà cả `source` lẫn `target` đều nằm trong `keptNodeIds` (**không bao giờ trả về dangling edge**).

### 7.2 Endpoint mới 1: `GET /api/v1/security/targets/:id/code-graph`

**Query Params (Zod Schema):**

```typescript
export const targetCodeGraphQuerySchema = z.object({
  lens: z
    .enum(['attack_surface', 'cve_reachability', 'shared_state', 'hubs_blast_radius'])
    .default('attack_surface'),
  incidentId: z.string().trim().min(1).max(120).optional(),
  package: z.string().trim().min(1).max(200).optional(),
  symbols: z.string().trim().max(500).optional(), // danh sách phân tách bằng dấu phẩy
  includeGuarded: z.enum(['true', 'false']).default('true'),
  refresh: z.enum(['true', 'false']).default('false'),
});
```

**Response Contract (Zod Schema, mọi string đi qua `responseRedactor.redactObject`):**

```typescript
export const projectedGraphNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: codeGraphNodeKindSchema,
  sourceFile: z.string(),
  line: z.number().int().nonnegative(),
  rank: z.number().int().min(0).max(4),
  badges: z.array(z.string()).max(6).default([]),
  guarded: z.boolean().optional(),
  shieldStatus: z.enum(['active', 'pending_approval', 'none']).optional(),
  inDiffBlastRadius: z.boolean().optional(),
  peerServiceId: z.string().optional(),
  metadata: z.object({
    httpMethod: z.string().optional(),
    routePath: z.string().optional(),
    sinkCategory: sinkCategorySchema.optional(),
    storeName: z.string().optional(),
    hasAtomicLockHint: z.boolean().optional(),
    guardName: z.string().optional(),
    channelProtocol: channelProtocolSchema.optional(),
    channelName: z.string().optional(),
  }).optional(),
});

export const projectedGraphEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  relation: codeGraphEdgeRelationSchema,
  confidence: codeGraphConfidenceSchema,
  location: z.string().optional(),
  highlighted: z.boolean().default(false),
});

export const targetCodeGraphResponseSchema = z.object({
  orgId: z.string(),
  targetId: z.string(),
  language: targetLanguageSchema,
  lens: z.enum(['attack_surface', 'cve_reachability', 'shared_state', 'hubs_blast_radius']),
  cached: z.boolean(),
  truncated: z.boolean(),
  stats: z.object({
    totalNodesInRepo: z.number().int().nonnegative(),
    totalEdgesInRepo: z.number().int().nonnegative(),
    shownNodes: z.number().int().nonnegative(),
    shownEdges: z.number().int().nonnegative(),
    entrypoints: z.number().int().nonnegative(),
    sinks: z.number().int().nonnegative(),
    unguardedAttackPaths: z.number().int().nonnegative(),
    raceCandidates: z.number().int().nonnegative(),
  }),
  reachabilitySummary: z.object({
    package: z.string(),
    pathCount: z.number().int().nonnegative(),
    conservativeFallbackUsed: z.boolean(),
  }).nullable(),
  nodes: z.array(projectedGraphNodeSchema).max(150),
  edges: z.array(projectedGraphEdgeSchema).max(300),
  artifact: codeGraphArtifactSchema, // godNodes, attackPaths, sharedStateContention, diffBlastRadiusFiles
});
```

### 7.3 Endpoint mới 2: `GET /api/v1/security/targets/:id/code-snippet`

Phục vụ duy nhất tính năng **Redacted Read-Only Code Peek** trong Inspector Rail (tối đa `25` dòng):

```typescript
export const targetCodeSnippetQuerySchema = z.object({
  relativePath: z.string().trim().min(1).max(500),
  line: z.coerce.number().int().min(1).max(1_000_000).default(1),
  contextLines: z.coerce.number().int().min(1).max(12).default(10), // tối đa 1 + 2*12 = 25 dòng
});

export const targetCodeSnippetResponseSchema = z.object({
  targetId: z.string(),
  relativePath: z.string(),
  focusLine: z.number().int().min(1),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  lines: z.array(z.object({
    lineNumber: z.number().int().min(1),
    text: z.string(), // đã qua SecretRedactor.redact()
  })).max(25),
});
```

**Bảo vệ bắt buộc trong route `/code-snippet`:**
1. Kiểm tra `targetsRepo.getByTargetId(orgId, targetId)` → `404` nếu không thuộc org.
2. Gọi `resolveContainedPath(targetWorkspaceRoot, query.relativePath, { mustExist: true, allowRoot: false })` → tự động trả `403 ForbiddenError` nếu đụng `.env*`, `.git`, `*.pem`, `*.key`, `bad-patches`, `..`, hoặc symlink thoát khỏi target workspace.
3. Mỗi dòng trước khi trả về phải đi qua `responseRedactor.redact(...)`.

---

## 8. Trạng thái Trung thực (Honest UI States) & Edge Cases

Không bao giờ hiển thị số liệu rỗng kiểu giả xanh hoặc canvas trắng trơn không giải thích:

| Trạng thái | Điều kiện kích hoạt | Hiển thị bắt buộc trên UI |
| :--- | :--- | :--- |
| **`loading`** | Đang gọi `/fleet-graph` hoặc `/targets/:id/code-graph` | Skeleton khung đồ thị + chữ `"Scanning repository AST deterministically (0 LLM tokens)..."` |
| **`empty_org_targets`** | `fleet.services.length === 0` | `EmptyState`: hướng dẫn đăng ký target có `antflow.target.json` qua `Signal Sources` / `POST /security/targets` |
| **`empty_lens_matches`** | Có code graph nhưng Lens đang chọn trả về `0` node (ví dụ `cve_reachability` tìm `0` đường gọi) | Giữ nguyên thanh Lens & banner trung thực: *"0 đường gọi từ entrypoint tới `<package>` — gói có mặt trong repo nhưng chưa thấy đường khai thác tĩnh"* (không ẩn toolbar khiến người dùng tưởng app lỗi) |
| **`truncated_graph`** | `res.truncated === true` (`totalNodesInRepo > 150`) | Banner thông tin màu trung tính ở mép trên canvas: `"Showing top 150 of N security-relevant nodes to keep the graph legible. Narrow by Lens or CVE filter."` |
| **`unsupported_language_ast`** | Target có `runtime.language === 'other'` (Go/Java/PHP chưa có AST extractor sâu) | Ở L1 vẫn hiện node dịch vụ + `topology` khai báo; ở L2 hiện trạng thái trung thực `UNSUPPORTED_RUNTIME` cho phần AST nội bộ kèm liên kết tới Lockfile/Exposure nếu có — tuyệt đối không bịa nút/cạnh |
| **`snippet_blocked`** | Click vào node có đường dẫn bị chặn hoặc file không còn tồn tại trong workspace (`403`/`404`) | Hiện thẻ thông báo an toàn trong Inspector: `"Code peek blocked by PathContainment policy (.env/.git/key protection)"` hoặc `"Source file unavailable in current workspace"` |

---

## 9. Bất biến Bảo mật & Kế hoạch Kiểm thử

Khi chuyển sang giai đoạn code thực thi, PR triển khai Knowledge Graph UI phải đáp ứng đủ **6 nhóm test bắt buộc** sau:

1. **Tenant Isolation Test (Backend Route):** Org `org-2` gọi `GET /api/v1/security/targets/finledger-pay/code-graph` khi chỉ `org-1` đăng ký `finledger-pay` → **bắt buộc `404`**, không làm lộ bất kỳ cấu trúc code nào.
2. **Code Peek Containment & Redaction Test (Backend Route):** Gọi `GET /api/v1/security/targets/:id/code-snippet` với `.env`, `.env.sandbox`, `.git/config`, `../secret.txt`, hoặc symlink trỏ ra ngoài → **bắt buộc `403`**; gọi file source hợp lệ chứa token mẫu (`ghp_...` / `AKIA...`) → output đã được `SecretRedactor` che sạch, độ dài lát cắt `<= 25` dòng.
3. **Graph Projection & Integrity Test (`projectSecurityCodeGraph`):**
   - Với đồ thị tổng hợp `> 200` nút `function`, kết quả chiếu trả về `nodes.length <= 150`, `edges.length <= 300`, `truncated: true`.
   - 100% `edges` có `source` và `target` tồn tại trong `nodes` (**0 dangling edge**).
   - Ưu tiên giữ lại toàn bộ `entry_*`, `middleware`, `sink`, `state_store`, `channel` trước `function` thường.
4. **Pure Layout Algorithm Test (`computeLayeredGraphLayout`):** Kiểm thử đơn vị xác nhận mọi cặp nút trong cùng/khác cột có bounding box không chồng lấn (`noOverlap === true`), nút nằm đúng rank `0..4`, chạy ổn định dưới `10ms` với `150` nút.
5. **Frontend Lenses & Navigation Test (Vitest + RTL/Unit):** Test chuyển L1 → L2 giữ filter CVE, chuyển đổi giữa 4 Lenses phát đúng query param `lens=...`, và render trung thực 4 honest states (`empty_org_targets`, `empty_lens_matches`, `truncated_graph`, `snippet_blocked`).
6. **Typecheck / Build / Targeted ESLint:** `backend` (`typecheck`, `test`, `build`) và `frontend` (`typecheck`, `test`, `build`, `eslint`) đều `exit 0`.

---

## 10. Phân rã Công việc Triển khai (Implementation Checklist cho Pha Kế tiếp)

| Bước | Thành phần | File dự kiến |
| :---: | :--- | :--- |
| **1** | **Backend Projection & Snippet Helper** | `backend/src/engine/code-graph/graphProjection.ts` (`projectSecurityCodeGraph` + test), cập nhật `fleetGraph.service.ts` (`getTargetProjectedGraph`, `getTargetCodeSnippet`) |
| **2** | **Backend Security Routes & Zod Schemas** | `backend/src/engine/contracts/types.ts` (schema response), `backend/src/api/v1/security/fleet-graph.routes.ts` (`GET /targets/:id/code-graph`, `GET /targets/:id/code-snippet`) + `fleet-graph.routes.test.ts` |
| **3** | **Frontend Layout Engine & Custom Nodes** | `frontend/src/shared/api/fleetGraphApi.ts`, `frontend/src/features/fleet/layout/layeredLayout.ts` (+ test), `frontend/src/features/fleet/nodes/{ServiceFleetNode,SecurityEntityNode,ChannelBridgeNode,GroupRankHeader}.tsx` |
| **4** | **Frontend 2-Tier Canvas, Lenses, Inspector & Incident Link** | Refactor `frontend/src/features/fleet/FleetGraphPage.tsx`, `frontend/src/features/fleet/components/{LensToolbar,GraphInspectorRail,RedactedCodePeek,IncidentOverlayBar}.tsx`, gắn nút `"Inspect in Knowledge Graph"` trong `IncidentCommandPage` |

---
