# DESIGN.md — Digital Workforce Studio / 3D Virtual Office

**Status:** Design v0.3 — **đã chốt Retro 16-bit Pixel Art 3D là art direction chính**; còn chờ kiểm chứng asset, pixel-rendering prototype và tích hợp kỹ thuật  
**Updated:** 2026-11-19  
**Language:** Vietnamese  
**Scope:** Module 3D Office trong Digital Workforce Studio, không đặc tả toàn bộ sản phẩm  
**Reference:** The Roving Office  
**Character assets:** Quaternius — Ultimate Animated Character Pack

> **Product vision:** Một văn phòng **3D isometric theo phong cách game 16-bit pixel art** với chủ đề **Modern Tech xanh–trắng, tối giản**, nơi người dùng **quan sát và giao việc trực tiếp** cho **10 Digital Workers cố định**. Nhân vật Quaternius nhỏ nhắn được thể hiện qua hiệu ứng pixel có chủ đích; chuyển động, bàn làm việc và khu họp tạo cảm giác một trò chơi quản lý văn phòng retro. Cảnh 3D phản ánh trạng thái công việc thực, không thay thế AI orchestration hoặc tự giả lập tiến độ.

## 1. Decision log — các lựa chọn đã chốt

| ID | Hạng mục | Quyết định | Trạng thái |
|---|---|---|---|
| P1 | Nền tảng tham chiếu | Fork/adapt **The Roving Office** | **Đã chốt** |
| P2 | Bộ nhân vật | **Quaternius — Ultimate Animated Character Pack** | **Đã chốt** |
| P3 | Mục đích văn phòng | **Quan sát và giao việc trực tiếp** từ Office UI | **Đã chốt** |
| P4 | Định danh nhân vật | **1 character = 1 Digital Worker cố định** (không phải 1 session) | **Đã chốt** |
| P5 | Quy mô MVP | **10 Digital Workers**, một văn phòng lớn hơn bản đề xuất ban đầu | **Đã chốt** |
| P6 | Màu sắc / chủ đề | **Modern Tech**, xanh–trắng, tối giản | **Đã chốt** |
| P7 | Góc nhìn | Isometric / orthographic 3D | **Đã chốt** |
| P8 | Định hướng nhân vật | Mini low-poly Quaternius, nhỏ và cân đối với nội thất | **Đã chốt (định tính)** |
| P9 | Phong cách hiển thị 3D | **Retro 16-bit Pixel Art**, 3D isometric + pixelated rendering, **không phải voxel/Minecraft** | **Đã chốt** |
| T1 | 3D engine MVP | Giữ **Three.js** từ fork, bổ sung CharacterAdapter | **Quyết định kỹ thuật đề xuất** |
| T2 | Transport live | Snapshot + SSE (hoặc WebSocket nếu backend hiện có phù hợp hơn) | **Chờ kiểm tra backend** |
| T3 | Host UI framework | Tích hợp vào stack thực tế của Digital Workforce Studio | **Chưa có thông tin** |
| T4 | Pixel rendering | Render scene ở độ phân giải thấp, upscale nearest-neighbor, UI HTML sắc nét riêng | **Đề xuất, cần spike hình ảnh/hiệu năng** |

**Nguyên tắc:** Các quyết định P1–P9 là yêu cầu sản phẩm đã xác nhận. Những lựa chọn kỹ thuật T1–T4 và các chỉ tiêu đo kiểm vẫn phải được kiểm chứng, không được diễn giải là API/khả năng hiện hữu.

## 2. Mục tiêu sản phẩm & phạm vi MVP

### 2.1. Primary user journeys

1. **Quan sát tổng quan:** người quản lý mở Office, thấy 10 Digital Workers, trạng thái hiện tại và khu vực hoạt động; có thể pan/zoom/chọn người.
2. **Xem chi tiết:** click một nhân vật hoặc chọn từ roster để mở **Worker Inspector**: tên, vai trò, trạng thái, nhiệm vụ, thời gian cập nhật và hoạt động gần đây.
3. **Giao việc ngay trong Office:** trong Inspector chọn **Giao nhiệm vụ**, điền thông tin, gửi tới Digital Workforce backend; UI cho biết rõ quá trình gửi, thành công/thất bại; sau khi backend xác nhận, trạng thái 3D phản ánh công việc mới.
4. **Theo dõi tiến độ:** worker đi tới bàn/meeting area và chuyển animation tương ứng theo event thật, cập nhật task và timeline trong Inspector.
5. **Xem cộng tác:** khi backend báo handoff/meeting, các nhân vật liên quan có thể di chuyển tới collaboration/meeting zone; có trạng thái nguồn sự kiện minh bạch.

### 2.2. In scope — MVP

- **Một văn phòng 3D isometric pixel art một tầng, đủ rộng cho 10 workers** và đường lưu thông giữa các khu.
- **10 worker instances** có định danh ổn định, nameplate, màu/ngoại hình nhận diện và vị trí bàn làm việc.
- Camera isometric có pan, zoom, orbit có giới hạn và focus một worker.
- Năm animation logic tối thiểu: `idle`, `walk`, `sit`, `work`, `talk`; clip thiếu cần adapter/fallback đã kiểm chứng.
- Movement/pathfinding, occupancy của bàn/ghế, điểm họp và khu cộng tác.
- Worker Inspector, roster 10 người, activity feed gọn và **giao nhiệm vụ trực tiếp**.
- Demo mode minh bạch + giao diện dữ liệu live qua adapter, có xử lý loading/disconnected/error.
- Desktop-first, hỗ trợ chuột và bàn phím cho các chức năng thiết yếu.
- **Pixel rendering cho canvas 3D**: render resolution thấp có kiểm soát, nearest-neighbor upscale, palette/ramp màu retro và kiểm tra khả năng nhận diện 10 nhân vật ở zoom overview.
- **UI vận hành tách khỏi pixel scene**: roster, inspector, form giao việc và nội dung text sắc nét, truy cập được.

### 2.3. Out of scope — MVP

- Multiplayer, avatar người dùng, giọng nói/lip sync, mô phỏng vật lý chuyên sâu.
- Nhiều tầng, layout editor kéo-thả, tự động sinh toàn bộ văn phòng, hệ thống tùy biến avatar phức tạp.
- Chat voice realtime giữa các nhân vật; hội thoại/meeting 3D chỉ dựa trên sự kiện có thật hoặc được gắn nhãn Demo.
- Thiết kế lại AI orchestration, tự ý thay đổi quyền hạn của worker hoặc viết lại hoàn toàn scene bằng React Three Fiber.
- Chuyển toàn bộ mesh sang voxel, thay engine thành game 2D sprite/tilemap hoặc dựng lại 10 nhân vật bằng pixel sprite thủ công trong MVP.
- Trải nghiệm mobile tương đương desktop ở MVP; có thể bổ sung read-only ở phase sau.

## 3. Visual design — Retro 16-bit Pixel Art 3D (đã chốt)

**Art direction chính:** *16-bit Pixel Office — Modern Tech Edition*. Giữ **không gian 3D thật** và camera isometric, nhưng khi nhìn trên màn hình phải cho cảm giác như một game mô phỏng văn phòng **thời kỳ 16-bit**: pixel sắc, silhouette rõ, đồ vật tối giản, palette tiết chế và chuyển động có nhịp retro. Chủ đề văn phòng **xanh–trắng** là ngôn ngữ nhận diện, **không đồng nghĩa** với vật liệu 3D bóng mượt/photorealistic.

> **Định nghĩa tránh hiểu nhầm:** “16-bit pixel art” mô tả *cảm giác thẩm mỹ của game 16-bit*, **không yêu cầu** texture đúng 16 bit/pixel, chỉ dùng 16 màu, hay biến tất cả vật thể thành voxel/Minecraft. Đây là **3D scene được pixel hóa có chủ đích**; không phải sprite 2D hoặc voxel world.

### 3.1. Design tokens — bảng màu retro-tech khởi điểm

| Token | Hex | Vai trò |
|---|---|---|
| `office.background` | `#EAF1FA` | Nền sáng ấm-lạnh vừa phải, không trắng chói |
| `office.surface` | `#F8FAFC` | Mặt bàn, tường sáng, vùng phân cách |
| `office.primary` | `#356AC3` | Pixel highlight, CTA, worker selected |
| `office.accent` | `#6DAAE4` | Màn hình, kính và vật phẩm công nghệ |
| `office.deepBlue` | `#274A78` | Viền/đổ màu lớp tối theo phong cách retro |
| `office.midBlue` | `#93B5D9` | Mid-tone của vật liệu công nghệ |
| `office.border` | `#A8BBD0` | Viền tách bề mặt đủ rõ ở low-res |
| `office.text` | `#16283E` | Text dashboard hiện đại, rõ ràng |
| `office.muted` | `#57718B` | Text phụ |
| `status.success` | `#2E9365` | Hoàn thành/healthy |
| `status.warning` | `#B98525` | Chờ/input |
| `status.error` | `#CB4F53` | Lỗi |

**Nguyên tắc palette:** xây **các dải 3–5 sắc độ** cho từng chất liệu (sàn, gỗ/bàn, máy tính, da, vải, cây xanh), không dùng gradient dài/realistic. Giới hạn số tông màu theo *art review*, không áp một con số “16 màu” cứng cho toàn UI. Bảng trên là **default thử nghiệm**, chưa phải palette brand cuối cùng.

### 3.2. Pixel rendering pipeline — đề xuất kỹ thuật cần kiểm chứng

1. Scene vẫn dùng **Three.js WebGL 3D**, camera **Orthographic** để giữ kích thước hình khối nhất quán ở isometric.
2. Render scene vào **low-resolution render target** (hoặc canvas low-res) với tỷ lệ cố định theo viewport; ví dụ **640×360 internal pixels** cho màn 1920×1080 (phóng 3×), thử thêm mức 480×270 (4×) khi kiểm tra tính đọc được của 10 worker. Đây là **các preset kiểm thử, không phải kích thước bất biến**.
3. Upscale bằng **nearest-neighbor**, không linear filtering. Nếu dùng `WebGLRenderTarget`, đặt `NearestFilter` cho texture và xuất qua fullscreen pass không smoothing. Giữ khung hình cùng tỷ lệ, tránh kéo giãn không đồng đều.
4. Texture đã có từ Quaternius cần kiểm tra UV/filter. Với texture phong cách pixel, ưu tiên **nearest filtering**, texture nhỏ vẽ tay/palette-reduced; không mặc định rằng chỉ bật pixelation là model lập tức có thẩm mỹ pixel art đẹp.
5. Materials **flat/toon-like**, 2–4 mức shading có chủ đích; có thể dùng quantization shader, limited ramps hoặc subtle dithering **ổn định theo không gian** nếu cần. **Tránh** PBR reflection mạnh, depth-of-field, bloom/neon, TAA/FXAA làm nhòe pixel, anti-aliasing ở final pixel-upscale.
6. Bóng đổ ưu tiên **đơn giản, sắc, dễ đọc** (shadow blob/contact cue, hard-ish stylized shadow), không dùng soft photorealistic contact shadows.
7. Cần giữ **pixel stability** khi camera pan/zoom: thử pixel snapping/quantized camera movement ở mức phù hợp, giới hạn góc/zoom và kiểm tra shimmering/texture crawl. Không hy sinh tính điều khiển chỉ để ép snapping trong mọi chuyển động.
8. **Canvas 3D pixelated; HTML/CSS dashboard không bị pixel hóa**. Inspector, form, nameplate và activity feed ưu tiên text sắc nét; speech bubble/marker trong thế giới có thể dùng pixel icon nhưng vẫn phải đọc được.
9. Desktop responsive: lựa chọn **pixel scale integer** khi có thể, điều chỉnh internal resolution theo viewport/DPR; kiểm thử 1366×768, 1440×900, 1920×1080 và màn HiDPI. Thiết kế fallback nếu không có integer scale chính xác.

**Render preset khuyến nghị để thử trước:** orthographic isometric + 640×360 internal ở 1080p + nearest upscale + 3-tone material lighting + texture filtering nearest. Chỉ khóa thông số sau khi prototype nhìn được đủ 10 workers cùng lúc.

### 3.3. Quy tắc mỹ thuật và bố cục

- **Character scale:** thử khoảng **70–80%** kích thước nhân vật của Roving Office gốc, rồi kiểm tra silhouette tại pixel-scale thực tế. Nếu worker không còn phân biệt được ở overview, ưu tiên tăng readability/zoom hoặc thay chi tiết model **trước khi cố thu nhỏ tiếp**.
- **Model:** vẫn dùng **Quaternius Ultimate Animated Character Pack** làm nguồn rig/mesh; chọn 10 avatar có silhouette, tóc/mũ/trang phục tương phản đủ ở độ phân giải nội bộ thấp.
- **Model-to-pixel adaptation:** có thể cần giảm chi tiết hình học, hiệu chỉnh texture/palette, tạo pixel-style eyes/face và phụ kiện; **pixel filter không tự chuyển low-poly thành pixel art hoàn chỉnh**.
- **Mesh/rig:** dùng scale đồng nhất, tránh non-uniform scaling làm biến dạng skeletal animation.
- **Office:** sàn có pattern tile đơn giản, desk/máy tính dạng khối rành mạch, ít clutter; không đặt quá nhiều vật thể nhỏ vốn biến mất thành noise sau pixelation.
- **Lighting:** sáng rõ, thiên xanh nhạt, shadow đơn giản; hiệu ứng màn hình dùng vài mức màu xanh, không glow mờ.
- **Camera:** giữ khung tổng quan 10 workers, zoom có nấc/giới hạn hợp lý; cần đo độ đọc của nameplate/marker ở mức overview.
- **UI:** modern functional dashboard riêng khỏi scene, text/button sắc nét và tương phản cao. Icon trạng thái trong scene sử dụng pixel icon hoặc outline/marker dễ nhận diện.
- **Visual anti-patterns:** model photorealistic, smooth glossy shading, pixel làm nhòe UI, hiệu ứng voxel Minecraft, font pixel quá nhỏ, nhiễu dithering liên tục, nameplate bị vỡ chữ.

### 3.4. Ngôn ngữ chuyển động retro

- `idle`: animation ngắn, tiết chế; có thể lấy mẫu pose ở **8–12 FPS** để tạo feel retro (phải kiểm thử, không ép cho mọi tình huống).
- `walk`: **vị trí và pathfinding vẫn cập nhật mượt**, pose/skeletal animation có thể stepped; tránh bước nhảy vị trí gây trượt/chọc xuyên bàn ghế.
- `work`: lặp hành vi gõ máy/đọc tài liệu dạng nhịp retro, không dùng làm bằng chứng backend đã thực sự xử lý nhiệm vụ.
- `talk/meeting`: dùng icon/chat bubble pixel đơn giản; không hiện dữ liệu hội thoại bí mật trong scene.
- `selected`: pixel outline hoặc nền ô highlight xanh tương phản; không làm biến mất avatar trong scene low-res.
- Hỗ trợ **reduced-motion** và chế độ camera/chuyển động mượt nếu hiệu ứng stepped gây khó chịu.

## 4. Office floor plan — 10 workers

**Quy mô:** một floor lớn, không chia tầng; đề xuất **2 cụm bàn × 5 vị trí** (có thể đổi bố cục sau test), nhìn rõ từ camera isometric **pixelated** tổng quan. Vật dụng phải dùng silhouette và tile/pattern đủ lớn để không bị hòa vào pixel noise.

| Zone | Công năng | Yêu cầu MVP |
|---|---|---|
| **Workstations A/B** | Chỗ làm việc cố định | **10 desk anchors + 10 seat/work anchors**, 1 cho mỗi worker |
| **Meeting room** | Họp nhóm | **10 meeting slots** để toàn đội có thể họp, hoặc cấu hình chia nhóm nhưng tổng công suất ≥10 |
| **Collaboration hub** | Handoff/trao đổi | 3–4 standing slots, đủ đường ra/vào |
| **Review/approval corner** | Chờ duyệt, kiểm tra kết quả | 1–2 standing slots; trạng thái thực vẫn thể hiện qua Inspector |
| **Coffee/break corner** | Nghỉ, idle behavior | 2–3 slots, có thể tắt wandering |
| **Entrance + corridors** | Đi lại và điều hướng | Lối đi liên tục, không bị bàn ghế chặn, dễ phân biệt với các zone |

**Layout constraints:**

- `workerId` ánh xạ cố định tới một workstation, trừ khi quản trị viên đổi cấu hình.
- Mỗi tương tác dùng **world-space anchor**: `{ id, position, rotation, occupancy, interactionType }`.
- Tách **mesh scale** khỏi **navigation/collision footprint**; lối đi phải test với 10 agents di chuyển đồng thời.
- Khi zone hết chỗ, worker chờ ở `queueAnchor` hoặc chỉ cập nhật UI; không đứng xuyên vật thể/đè lên worker khác.
- Camera overview nhìn thấy toàn bộ văn phòng; không giấu worker ngoài viewport mà không có tín hiệu UI.
- Mỗi workstation cần có **pixel-level silhouette** rõ khi render low-res: desk, chair, monitor và nhân vật không nhập thành một khối; phân biệt tối thiểu 10 điểm làm việc.
- Có vùng trống cho tooltip, selected ring và animation chuyển tư thế đứng/ngồi.

## 5. Character assets & animation

### 5.1. Nguồn asset và lựa chọn nhân vật

- Chọn: https://quaternius.com/packs/ultimatedanimatedcharacter
- Mục tiêu MVP: **10 Digital Workers**, mỗi worker có visual identity riêng. Có thể dùng chung skeleton/geometry/animation để tối ưu, nhưng avatar/nameplate/visual cue phải phân biệt.
- Sau khi có ZIP cần **asset audit**: định dạng, model, rig, material, texture, kích thước, clip names, license đi kèm.
- Dùng `.blend`/`.fbx` có rig nếu phù hợp; export `.glb` tối ưu. OBJ không được chọn làm nguồn cho skeletal animation.
- **Pixel-art asset audit:** thử xem 10 model ở độ phân giải render mục tiêu, đánh giá silhouette, màu quần áo/da, texture filtering và facial detail; ghi lại model nào cần simplify/retexture. Không thay thế Quaternius bằng sprite/voxel nếu chưa có quyết định mới.
- Chưa khẳng định pack có sẵn các clip `sit`, `work`, `talk` cho từng model; chúng là **logical actions** cần mapping/retarget/bổ sung.

### 5.2. Asset pipeline

`Quaternius source -> Blender inspection / rig cleanup / optional pixel-style palette -> GLB export -> GLTFLoader -> CharacterAdapter -> Roving Office 3D scene -> PixelRenderPipeline -> displayed scene`; các panel HTML/CSS được render riêng ở native resolution.

Metadata ví dụ (không phải danh sách clip thật của pack):

```json
{
  "workerId": "dw-researcher-01",
  "characterId": "office-char-01",
  "assetUrl": "/assets/characters/office-char-01.glb",
  "displayScale": 1.0,
  "groundOffset": 0,
  "facingOffsetRadians": 0,
  "deskAnchorId": "desk-a-01",
  "clips": {
    "idle": "<mapped-after-audit>",
    "walk": "<mapped-after-audit>",
    "sit": "<mapped-or-custom>",
    "work": "<mapped-or-custom>",
    "talk": "<mapped-or-custom>"
  }
}
```

### 5.3. CharacterAdapter

Bọc thay đổi nhân vật trong adapter, không ghép logic task vào skeletal mesh:

- `load(assetUrl)` / `dispose()` / asset cache.
- `playAction(action, { loop, speed, transitionMs })` bằng `THREE.AnimationMixer` và crossfade; cho phép tùy chọn **stepped pose sampling** retro, không làm sai root movement.
- `setTransform(position, rotation)` / `setLookAt(target)` / `setSelected(boolean)`.
- `attachNameplate(name, status)` / `getFootprint()`; nameplate cần chiến lược **screen-space crisp text** hoặc có thể tắt bớt ở overview để giảm chồng lấp.
- Xử lý root-motion để pathfinding là nguồn điều khiển vị trí duy nhất khi di chuyển.
- Chuẩn hóa feet-to-ground, facing direction, ghế ngồi; hỗ trợ fallback nếu clip chưa sẵn có.

### 5.4. Character loading & reuse

- Tránh tải 10 lần cùng GLB/texture; dùng cache, clone skeleton đúng cách (ví dụ `SkeletonUtils.clone` khi cần).
- Ưu tiên dùng chung animation clips cho các model có skeleton tương thích, **sau khi kiểm chứng**.
- Cần xác định animation budget sau khi đo profiler với 10 model thật.

## 6. Worker identity & state model

### 6.1. Persistent identity — đã chốt

**Một nhân vật luôn đại diện cho một Digital Worker cố định**, không đại diện cho từng task/session. Khi task hoàn thành, nhân vật vẫn tồn tại tại văn phòng. Một worker có thể có nhiều `sessionId` và `taskId` theo thời gian.

Dữ liệu tối thiểu:

```ts
interface OfficeWorker {
  workerId: string;          // stable identity from Studio
  displayName: string;
  role: string;
  characterId: string;
  deskAnchorId: string;
  status: WorkerStatus;
  activeTaskId?: string;
  lastUpdatedAt?: string;
}
```

### 6.2. State-to-animation mapping

| Worker status | 3D behavior | Nguồn |
|---|---|---|
| `offline` | Rời phòng/ẩn hoặc đứng tại khu offline tùy UX | Runtime presence |
| `idle` | Đứng nghỉ/tại bàn; optional wandering nhẹ | Live state + decorative behavior |
| `working` | Đi đến bàn, ngồi, chơi `work` | Task/session đang chạy |
| `collaborating` | Đi tới collaboration hub nếu có vị trí | Handoff/collaboration event |
| `meeting` | Đi đến meeting slot | Meeting event |
| `waiting` | Ngừng thao tác, icon chờ duyệt/input | Waiting-for-action event |
| `completed` | Hoạt ảnh hoàn thành ngắn, trở về `idle` | Task completion event |
| `error` | Hiện cảnh báo, inspector có lỗi | Error event |
| `unknown` | Trạng thái trung tính, tránh animation làm việc giả | Chưa có dữ liệu đáng tin cậy |

**Priority rules:** `error/waiting/working` có ưu tiên hơn idle decoration; sự kiện mới có thể ngắt hành vi, nhưng animation cần crossfade. Trường hợp mất kết nối **không suy diễn** worker tiếp tục đang làm việc.

### 6.3. Inter-worker interactions

- `handoff`: hai worker có thể tiến tới hub nếu backend phát sự kiện thực; log chi tiết đặt trong activity panel.
- `meeting`: các worker được chỉ định đi tới meeting slots; không tạo ra một cuộc họp thật chỉ vì animation.
- `talk`: hiệu ứng lời thoại hình tượng; văn bản hiển thị chỉ từ dữ liệu được phép công khai.
- Demo behavior luôn hiển thị nhãn **Demo**; không trộn lẫn với dữ liệu Live.

## 7. UX, interaction & task assignment — tính năng MVP đã chốt

### 7.1. Layout ứng dụng

- **Top bar:** `Digital Workforce Office`, trạng thái kết nối, nhãn `Demo` / `Live`, nút về Studio.
- **3D viewport:** phần trung tâm **pixelated 16-bit scene**, camera overview thấy được văn phòng 10 người; nameplate và selected indicator được bố trí ở lớp UI sắc nét khi cần.
- **Worker roster:** danh sách 10 worker, filter nhanh theo status, có thể click để focus nhân vật.
- **Worker Inspector:** panel bên phải **không pixel hóa chữ**, gồm avatar, tên, role, trạng thái, task hiện tại, lịch sử gần đây và **Giao nhiệm vụ**.
- **Activity drawer:** hoạt động gần đây; nếu dữ liệu chưa có thì thể hiện empty state, không bịa log.

### 7.2. Interaction specifications

| Action | Kết quả mong đợi |
|---|---|
| Hover character | Highlight/nameplate ngắn, không che các nhân vật khác |
| Click character | Chọn worker, camera focus nhẹ, mở Inspector |
| Click worker từ roster | Cùng hành vi như click nhân vật trong 3D |
| Click khoảng trống | Bỏ chọn khi không đang thao tác với panel |
| Wheel/pinch/pan | Camera thay đổi trong giới hạn, có nút reset overview |
| Click `Giao nhiệm vụ` | Mở form/chế độ tạo task gắn đúng `workerId` |
| Submit task | Gọi API có xác thực; hiển thị loading, kết quả hoặc lỗi; không chuyển `working` trước khi backend xác nhận |
| Click task hiện tại | Xem chi tiết hoặc mở route task tương ứng nếu đã có |
| Mất kết nối | Banner `Disconnected` / `Reconnecting`, timestamp stale rõ ràng |

### 7.3. Task assignment flow — bắt buộc ở MVP

1. Chọn worker (trên scene hoặc roster).
2. Nhấn **Giao nhiệm vụ**; form hiển thị worker nhận việc không nhầm lẫn.
3. Nhập **tiêu đề** và **mô tả/yêu cầu**; ưu tiên và tài liệu đính kèm là optional nếu backend hỗ trợ.
4. Kiểm tra quyền, validate input; gửi request tới backend qua API chính thức của Studio.
5. Hiển thị `Submitting` -> `Accepted` (có `taskId`) hoặc `Failed` kèm retry; ngăn double-submit.
6. Chỉ sau khi nhận **task state/event** đáng tin cậy mới cập nhật nhân vật thành `working`. Task được accepted chưa nhất thiết đã bắt đầu chạy.

**UX state bắt buộc:** disabled nếu người dùng không có quyền, empty/error state, loading, success có link task, request timeout/retry an toàn, không hiển thị dữ liệu riêng tư trên scene.

**Security & semantics:** quyền tạo task do backend quyết định; frontend không gửi command trực tiếp vào animation engine để giả lập việc đã được nhận; nếu backend hỗ trợ idempotency key, sử dụng để tránh tạo hai task khi retry.

### 7.4. Keyboard & motion accessibility

- Người dùng có thể chọn worker từ roster và giao việc không cần click vào WebGL.
- Label/action có tên rõ ràng, focus state dễ thấy, contrast đủ tốt. **Không buộc font 16-bit cho các form hoặc nội dung dài**; nếu dùng pixel font, chỉ dùng ở tiêu đề/chip ngắn có kích cỡ đủ lớn.
- Có `reduced motion` / tắt idle wandering; camera animation tôn trọng setting.

## 8. Technical architecture — đề xuất để triển khai

Giữ Three.js/Roving Office làm lớp hiển thị. Không đưa business logic task vào `Agent.js` hay 3D mesh.

```text
                Digital Workforce Studio
         Auth / Worker Registry / Tasks / Sessions
                   |                 ^
       snapshot + event stream       | authenticated task command
                   v                 |
           StudioAgentSource / API Client
                   |
           EventNormalizer + Worker Store
                   |
              Behavior Mapper
                   |
     Roving Office AgentManager / Action Queue
                   |
       Pathfinding + Anchors + Occupancy
                   |
          CharacterAdapter (GLB + Mixer)
                   |
                Three.js Scene
                   |
  PixelRenderPipeline (low-res + nearest)
                   |
          Pixelated 3D Viewport
                   |
  Native-res HTML UI: Roster / Inspector / Task Form
```

### 8.1. Responsibility boundaries

- **Studio backend** là nguồn sự thật cho `workerId`, task lifecycle, event, quyền giao việc.
- **Worker Store** giữ identity ổn định, mapping tới character/desk; `sessionId`/`taskId` chỉ là dữ liệu hiện thời.
- **EventNormalizer** xử lý snapshot, event order, deduplication, reconnect/resync.
- **Behavior Mapper** biến status/event thành visual actions, không quyết định trạng thái nghiệp vụ.
- **AgentManager** giữ movement, action queue và occupancy; không gọi task APIs.
- **PixelRenderPipeline** chỉ xử lý render/camera/texture/shader, không xử lý task state hoặc pathfinding; không đưa font giao việc của UI qua low-resolution render target.
- **UI Task Form** gửi command tới Studio API; không cập nhật optimistic sang `working` nếu chưa có xác nhận runtime.

### 8.2. Contracts minh họa — **CHƯA phải API có thật**

Worker event:

```json
{
  "eventId": "evt_12345",
  "timestamp": "2026-11-19T07:00:00Z",
  "workerId": "researcher-01",
  "sessionId": "session-987",
  "taskId": "task-102",
  "status": "working",
  "activity": "research",
  "source": "studio"
}
```

Task command (minh họa schema, chưa ấn định route HTTP):

```json
{
  "workerId": "researcher-01",
  "title": "Nghiên cứu thị trường",
  "instructions": "Phân tích 3 đối thủ chính và tổng hợp phát hiện",
  "priority": "normal"
}
```

Response mong đợi: acknowledgement gồm `taskId`, trạng thái tạo task và lỗi có cấu trúc nếu thất bại. Phân biệt rõ `task accepted`, `task started`, `task completed`.

### 8.3. Integration strategy

- Bước đầu chạy module scene độc lập, dùng **mock workers = 10** và demo event stream có nhãn Demo.
- Sau khi biết tech stack của Studio, nhúng bằng module/route phù hợp; nếu Studio dùng React, có thể bọc engine Three.js trong component quản lý mount/unmount mà **không cần** rewrite sang React Three Fiber.
- Với backend live: chọn SSE hay WebSocket theo khả năng thực tế, có snapshot ban đầu, heartbeat/stale indicator và chiến lược resync.
- Task creation phải dùng authentication, authorization và logging theo quy chuẩn của Studio hiện tại.
- Không phơi secret, prompt riêng tư, session token hoặc internal logs lên nameplate/scene.

## 9. Định hướng thay đổi mã nguồn Roving Office

Tên đường dẫn dưới đây là **điểm khảo sát khi fork**, không phải patch đã áp dụng; cần đối chiếu commit đã pin.

| Khu vực | Thay đổi cần làm |
|---|---|
| `src/agents/Agent.js` | Vỏ CharacterAdapter, mesh Quaternius, nameplate, selected state |
| `src/agents/AgentManager.js` | 10 worker instances, mapping stable worker IDs, desk allocation, action dispatch |
| `src/agents/states.js` | Mapping state & animation transitions |
| `src/agents/pathfinding.js`, `crowd.js` | Điều hướng và tránh va chạm khi 10 workers đồng thời |
| Layout/scene configuration | Floor plan lớn hơn, 10 desks, meeting/collaboration anchors |
| `src/data/AgentSource.js` và source adapters | Studio worker snapshot/events; không tạo nhân vật mới cho mỗi session |
| `src/scene/` (camera, light, renderer) | Orthographic camera, ánh sáng retro, palette xanh–trắng, pixelated overview 10 workers |
| New `PixelRenderPipeline` / renderer adapter (đường dẫn xác định khi fork) | Low-res render target, nearest upscale, integer scale, camera stability, optional palette/toon shader |
| Materials / texture loader | Nearest filtering và kiểm thử palette/texture thực tế của Quaternius |
| UI overlay / integration shell | Roster, Inspector, activity feed, task assignment form |

Giữ logic movement gốc có kiểm chứng; không xóa baseline cho tới khi một nhân vật GLB chạy đúng idle/walk/sit/work/talk hoặc fallback hợp lệ.

## 10. Performance, reliability & quality

### 10.1. Target — đề xuất, phải đo với asset thật

- **10 character instances** cùng hiện diện trong scene; các animation/path transitions hoạt động ổn định.
- Chất lượng **pixel readability** tại desktop overview là tiêu chí ngang hàng FPS: 10 worker phân biệt được bằng silhouette, màu và UI mapping; không có hiện tượng render pixel nhòe do linear filtering.
- Mục tiêu **60 FPS ở 1080p** trên laptop/desktop phổ thông được chọn làm máy tham chiếu; ngưỡng xuống cấp khoảng **30 FPS** ở máy yếu. Chưa coi đây là hiệu năng đã đạt.
- Kiểm thử render target **640×360/480×270** ở 1080p; bảo đảm nearest-neighbor, không blur ở viewport 3D và panel UI native-res luôn sắc nét; đo shimmering khi pan/zoom.
- Camera overview, UI Inspector và event updates không gây giật đáng kể; chỉ render/update những gì cần thiết.
- Tái sử dụng geometries/materials/GLBs nếu có thể; cache texture, dispose GPU resources khi unmount.
- Đo triangles, draw calls, GPU/CPU frame time và animation cost sau asset audit; không tự đặt poly budget tùy tiện.
- Khi tab inactive: giảm hoạt ảnh, resync state khi trở lại; mất mạng không làm sai trạng thái task.
- `prefers-reduced-motion` và tùy chọn tắt wandering cho scene đông.

### 10.2. Functional acceptance criteria

- [ ] Hiển thị đúng **10 Digital Workers** với stable `workerId`, tên, vai trò và visual identity phân biệt.
- [ ] Có **10 bàn/work anchors**, đủ vị trí họp toàn đội và không có vật cản chặn đường cơ bản.
- [ ] Có 5 logical animations `idle/walk/sit/work/talk` hoặc fallback được kiểm chứng với Quaternius.
- [ ] Có thể chọn bất cứ worker nào từ scene **hoặc roster**, mở đúng Inspector.
- [ ] Có thể giao nhiệm vụ **trực tiếp từ Inspector**: validate, submitting, accepted/error, chống double-submit.
- [ ] Task được accepted nhưng chưa started **không** bị hiển thị như đang chạy.
- [ ] Xử lý transition `idle -> working -> waiting -> completed` theo event; demo/live phân biệt rõ.
- [ ] 10 workers di chuyển qua khu làm việc/meeting không xuyên vật thể hoặc chồng lấn nghiêm trọng.
- [ ] Camera xem được cả văn phòng; zoom/focus/reset không gây mất điều hướng.
- [ ] Scene **Retro 16-bit Pixel Art 3D**, không phải voxel: pixel sắc, palette ramp tiết chế, 3D isometric, vật liệu không photorealistic; vẫn giữ chủ đề Modern Tech xanh–trắng.
- [ ] Low-res scene upscale nearest-neighbor không làm nhòe; UI form/roster/inspector và nameplate cần thiết vẫn rõ ở native resolution.
- [ ] Kiểm tra trực quan ở 1366×768, 1440×900, 1920×1080: người dùng phân biệt được 10 worker, vị trí bàn và trạng thái selected.
- [ ] Camera pan/zoom và stepped animation không gây shimmer, jitter hoặc cảm giác mất kiểm soát nghiêm trọng.
- [ ] Offline/reconnect/error được thể hiện chính xác; stale data không giả là live.
- [ ] Asset & license có nguồn và hồ sơ đầy đủ.

## 11. Implementation phases

1. **Baseline:** pin commit Roving Office; chạy demo nguyên bản, chụp trạng thái, kiểm chứng license và cách nhúng.
2. **Character spike:** tải/kiểm kê ZIP Quaternius; import 1 GLB, thử rig/animation/scale/ground offset; xác định clip thiếu.
3. **16-bit pixel visual prototype:** dựng floor lớn **10 desks**, bố trí zones, áp palette Modern Tech xanh–trắng, thử **640×360 + nearest upscale**, toon/palette ramps, camera overview và pixel readability với 10 workers.
4. **Ten-worker simulation:** tạo 10 worker identities/character instances, animation state machine, pathfinding và occupancy tests.
5. **Studio task UX:** roster, Inspector và **Giao nhiệm vụ** hoạt động với mock task API, có form states đầy đủ.
6. **Live integration:** nối Studio worker registry, event stream, task creation API, auth/permissions và resync.
7. **QA & optimization:** profiling với 10 models, accessibility, failure cases, visual polish, acceptance checklist.

**Technical gate:** Không nhân rộng sang 10 model trước khi character spike xử lý được clip/rig/grounding và **pixel silhouette** cơ bản. Không chốt palette, độ phân giải render hoặc pixel font trước khi kiểm thử 10 workers ở overview. Không gọi task thành công trên UI trước khi backend xác nhận.

## 12. Open decisions & dependencies — còn cần xác minh

**Các lựa chọn sản phẩm đã chốt gồm: giao việc trực tiếp, Digital Workers cố định, 10 nhân vật, chủ đề Modern Tech xanh–trắng và phong cách Retro 16-bit Pixel Art 3D. Không coi pixel art là voxel hoặc thay đổi bộ asset Quaternius.**

| ID | Vấn đề còn mở | Tạm định hướng | Mức ảnh hưởng |
|---|---|---|---|
| D2 | Stack của Digital Workforce Studio và điểm nhúng module | Giữ Three.js standalone, adapter để mount vào UI hiện tại | **P0 trước tích hợp** |
| D6 | File ZIP Quaternius, 10 visual identities và mapping clip thật | Asset audit -> GLB -> clip mapping | **P0 trước hoàn thiện animation** |
| D7 | Worker/task APIs, events, status values, quyền giao việc | Contract minh họa §8.2, không assume API hiện hữu | **P0 trước Live** |
| D8 | Desktop breakpoints và mobile strategy chi tiết | Desktop-first; mobile phase sau | P1 |
| D9 | Có cần custom layout/editor ở giai đoạn sau? | Chưa làm trong MVP | P2 |
| D10 | Đồng bộ chính xác palette với brand tokens hiện có | Dùng palette §3 làm mặc định | P1 |
| D11 | Nguồn animation cho `sit`, `work`, `talk` nếu pack thiếu | Retarget/custom/fallback có kiểm chứng | **P0 trước acceptance** |
| D12 | Internal resolution, pixel scale, palette ramp, shader và readability với 10 workers | Spike với preset 640×360, nearest; chốt sau test desktop | **P0 trước visual approval** |

**Trạng thái tài liệu:** Đã khóa *product direction & style direction*, nhưng chưa thể gọi là `Approved v1.0` cho triển khai live cho tới khi xác minh D2, D6, D7, D11 và kiểm thử visual D12. Có thể bắt đầu ngay visual prototype và mock task UX.

## 13. Risks & mitigations

- **Rig/animation mismatch:** không giả định pack có clip ngồi/làm việc/trò chuyện; audit và retarget nếu thiếu.
- **Không nhất quán tạo hình:** chọn bộ 10 nhân vật có cùng art style; khác nhau bằng outfit/đặc điểm thay vì 10 phong cách xung đột.
- **Quaternius không tự thành pixel art:** low-poly GLB chưa chắc mang tinh thần 16-bit; cần palette/material/texture adaptation và có thể simplify mesh để tăng silhouette.
- **Pixel readability & shimmer:** render quá thấp làm 10 worker không phân biệt được; texture filter/camera sai gây pixel crawl. Dùng pixel-scale benchmark, nearest filtering và camera test.
- **UI text bị vỡ:** không render form/task log vào low-res canvas; để native-resolution HTML overlay và chọn font thường cho nghiệp vụ.
- **Quy mô scene:** 10 workers + 10 desks tăng draw calls, animations, pathfinding và overlap nameplates; cần profiling và layout có khoảng thở.
- **Task truthfulness:** không hiển thị `working` khi frontend chỉ mới gửi task; luôn chờ backend event/state.
- **Stable identity:** session lifecycle không làm biến mất hoặc thay đổi `workerId`; cần worker registry.
- **Fork maintainability:** pin commit, cô lập custom code trong adapter, tránh sửa source lõi nếu không cần.
- **Security:** task submission phải qua backend được xác thực; lọc trường nhạy cảm khỏi UI và logs.
- **Legal:** rà license Roving Office và các thành phần bên thứ ba (logo, trademark); lưu license và nguồn asset Quaternius trong repository khi nhận ZIP.

## 14. Source references

- Roving Office repository: https://github.com/atlassian-labs/roving-office
- Roving Office architecture: https://therovingoffice.com/docs/developer/architecture.html
- Roving Office developer guide: https://therovingoffice.com/docs/developer/developing.html
- Roving Office AOP specification: https://therovingoffice.com/docs/developer/protocol/aop-spec.html
- Quaternius selected pack: https://quaternius.com/packs/ultimatedanimatedcharacter

## 15. Change log

| Version | Date | Changes |
|---|---|---|
| v0.1 | 2026-11-19 | Thiết kế sơ bộ, 5 workers, soft low-poly, quan sát trước/giao việc phase 2 |
| v0.2 | 2026-11-19 | Chốt giao việc trực tiếp, persistent Digital Workers, 10 characters/floor lớn, Modern Tech xanh–trắng; cập nhật UX, architecture, layout, performance & acceptance |
| **v0.3** | **2026-11-19** | **Đổi art direction chính sang Retro 16-bit Pixel Art 3D, giữ chủ đề Modern Tech và Quaternius; thêm pixel render pipeline, palette, stepped motion, readability, nghiệm thu và rủi ro** |

---

**Versioning rule:** v0.3 đã khóa các lựa chọn sản phẩm P1–P9, trong đó P9 là **Retro 16-bit Pixel Art 3D**. Chỉ chuyển sang `Approved v1.0` sau khi kiểm chứng asset/rig, pixel rendering với 10 workers, mô hình tích hợp Studio và hợp đồng API giao nhiệm vụ/trạng thái thật.
