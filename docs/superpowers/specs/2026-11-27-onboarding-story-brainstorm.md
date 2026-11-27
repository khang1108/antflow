# Onboarding Story cho BGK — Ghi chép Brainstorm (Đã chốt quyết định)

> **Trạng thái:** Đã hoàn tất brainstorm và chốt toàn bộ quyết định cốt lõi. Bản đặc tả kỹ thuật & triển khai chính thức nằm tại **[`docs/references/enterprise_onboarding_walkthrough_spec.md`](../../references/enterprise_onboarding_walkthrough_spec.md)**.
> **Ngày cập nhật:** 2026-11-27 · **Nhánh:** `feat/onboarding-walkthrough-spec`
> **Quy ước:** *(chốt)* = quyết định đã xác nhận · *(đề xuất chi tiết)* = chi tiết thiết kế trong đặc tả chính thức.

---

## 1. Bối cảnh & Đối chiếu Đề bài MoMo Techday *(chốt)*

- Hệ thống AntFlow (`v6.4`) đã có chiều sâu lớn (P1→P4, PR #6–#18): 3 nguồn tín hiệu, 8 nhân viên số trên `Agent Harness v2`, Knowledge Graph 2 tầng đa repo, Red↔Blue, Trust Gate G1–G7, Shield Gateway, canary staging, Draft PR, 3D SOC Campus, War Room, Bento Dashboard.
- **Vấn đề:** Nếu BGK chỉ nhận link hệ thống mà không có luồng dẫn dắt gắn với sản phẩm tài chính thực tế, họ sẽ thấy AntFlow như một hộp đen kỹ thuật và chưa cảm nhận trực quan vế thứ hai của đề bài MoMo (*"Hãy tưởng tượng AI sẽ thay đổi cách đội ngũ fintech làm việc, và **qua đó** thay đổi cách con người mua sắm, thanh toán, quản lý tài chính và tự bảo vệ mình trên không gian số"*).
- **Mục tiêu:** Đưa BGK đi từ con số 0 tới hiểu rõ toàn bộ sản phẩm chỉ bằng **tài khoản cấp sẵn + 1 nút bấm `Walkthrough`**, xuyên suốt từ **ứng dụng Fintech thanh toán 3 services chạy thật trên Azure** → **8 Digital Workers xử lý** → **Shield Gateway chặn đòn lừa đảo/tấn công thật** → **mở Draft PR thật trên GitHub public**.

## 2. Năm điều BGK cần nắm được *(chốt)*

1. **Tiếp nhận lỗi bảo mật** — trình bày trung thực trạng thái hiện tại (kích hoạt / nhập tín hiệu trên kho mục tiêu và cơ chế Watchdog lắng nghe nguồn uy tín).
2. **Cách đội 8 Digital Workers làm việc** — từng worker đảm nhận vai trò gì, gọi công cụ (`ACI tool`) nào, nạp gói kỹ năng (`Skill Pack`) nào, bàn giao và đánh giá tác động ra sao.
3. **Knowledge Graph 2 tầng (`0` LLM token)** — luồng gọi giữa function, method, middleware (`GUARDED_BY`), file và **đặc biệt là giao tiếp API liên dịch vụ giữa nhiều repo**.
4. **Red Team / Blue Team & Cổng kiểm chứng** — Red tái hiện khai thác thật trong hộp cát cắt mạng; Blue vá mù đôi; **code tất định** chấm 7 cổng `Trust Gate`, chụp bằng chứng đưa vào Draft PR và gửi thông báo cho con người duyệt.
5. **SOC Dashboard** — giám sát lưu lượng thực tế qua Shield Gateway (`200` hợp lệ song song với `403` bị chặn), chỉ số `M1–M8` và chi phí vận hành.

## 3. Mạch kể chuyện *(chốt)*

- **Một sự cố ngôi sao xuyên service** đi xuyên suốt Chương 1 → 4 (bám sát chủ đề **An ninh mạng** + **Chống lừa đảo thanh toán** của MoMo, ví dụ kịch bản lừa đảo hóa đơn/chiếm đoạt giao dịch từ service cổng thanh toán sang service sổ cái ví). Chương 5 khép lại bằng góc nhìn điều hành tổng thể.

## 4. Sản phẩm mục tiêu (3 Microservices Fintech Thanh toán trên Azure) *(chốt)*

- Đồng đội xây dựng **3 services về Fintech thanh toán**, tách thành **3 kho GitHub `public` độc lập** (để có 3 phòng ban 8 worker trên Khuôn viên 3D, 3 nút dịch vụ trên `Fleet Knowledge Graph` và mở Draft PR tách biệt đúng từng dịch vụ).
- Ngôn ngữ thuộc **`Node.js/TypeScript` và/hoặc `Python`**, mỗi dịch vụ một container riêng, DB riêng, có sẵn `antflow.target.json`, `.env.sandbox` (khóa giả lập) và bộ test cơ bản (`npm test` / `pytest`) ở gốc repo.
- **Deploy thật lên Azure** bằng gói **\$100 Azure for Students** theo kiến trúc chuẩn Enterprise 2 mặt phẳng:
  - **Mặt phẳng 1 (`Azure Container Apps`):** chạy 3 microservices thanh toán trong mạng nội bộ (`Internal Ingress` cho các service lõi bên trong, `minReplicas: 1` trong tuần chấm thi), CI/CD tự động từ GitHub.
  - **Mặt phẳng 2 (`Azure Linux VM` có Docker Engine):** chạy AntFlow, **Shield Gateway (`:4330`)** và cụm **Isolated Security Runner** của 8 Digital Workers (vì ACA không cho chạy Docker-in-Docker và chuẩn doanh nghiệp không bao giờ chạy tác nhân kiểm thử chung cụm Production).
- **Đi xuyên qua Shield Gateway thật:** Lưu lượng giao dịch thử nghiệm của sản phẩm thanh toán đi qua `/t/:orgId/:targetId/*` của Shield Gateway trước khi tới Azure Container Apps.
- **Đáp án công khai minh bạch:** Niêm yết rõ cả **lỗi thật** (vị trí file/dòng, cơ chế gây mất tiền) lẫn **bẫy an toàn (`Decoy` đã bọc middleware)** để BGK đối chiếu và kiểm chứng AntFlow không báo giả.

## 5. Hai thành phần mới trên giao diện AntFlow *(chốt)*

1. **Tab `Product` (`route: 'product'`):** Giới thiệu sản phẩm thanh toán 3 services đang chạy sống trên Azure, bàn bấm thử **Giao dịch hợp lệ vs. Kịch bản lừa đảo** xuyên qua Shield Gateway, và **Bảng Đáp án Công khai** tự động cập nhật trạng thái bắt lỗi / dựng Khiên / mở Draft PR.
2. **Nút `Walkthrough` 1-Click & Lớp phủ dẫn chuyện 5 Chương:**
   - Đặt nút **`Walkthrough`** nổi bật ngay trên thanh công cụ trên cùng (`AppShell`) và tại Tab `Product`.
   - BGK ấn vào là hệ thống tự động chuẩn bị phiên sạch (tránh kẹt trạng thái khiên của lượt thử trước nhưng vẫn bảo toàn **1 Ca mẫu chuẩn đã chạy xong**), mở Tab `Product` và chiếu sáng (`Spotlight`) dẫn qua 5 chương bám theo sự kiện `SSE` thật.
   - Luôn có nút **Chuyển sang xem Ca mẫu (0 giây chờ)** và **Xem Video Clip** trên thanh điều khiển Walkthrough.

## 6. Tài khoản BGK, Chạy Live & Đích dừng ở GitHub Draft PR *(chốt)*

- **Tài khoản BGK:** Cấp sẵn trong tài liệu hướng dẫn ([`tutorial-bgk.tex`](../../pitch-deck/tutorial-bgk/tutorial-bgk.tex) / `README`). Kết hợp với nút `Walkthrough` tự động làm sạch trạng thái khiên demo đầu phiên giúp nhiều giám khảo vào thử ở các thời điểm khác nhau đều mượt mà.
- **Chạy Live trên các repo mục tiêu đã hỗ trợ:** Không nhận repo ngẫu nhiên từ ngoài ở vòng này.
- **Đích dừng gọn và thuyết phục ở Draft PR:** Khi BGK bấm duyệt, AntFlow đẩy nhánh và mở **Draft PR thật** trên kho GitHub `public` của sản phẩm mục tiêu. BGK chỉ cần bấm nút sang GitHub đọc mã vá và `Trust Report` (không cần đăng nhập GitHub), **không làm bước tự merge vào hệ thống chạy thật** để tránh phức tạp không cần thiết và giữ đúng nguyên tắc con người nắm quyền Production.

## 7. Đổi kiến trúc Sandbox: Onboard từ Git & Build Image theo Lockfile *(chốt)*

- Bỏ sự phụ thuộc vào `backend/fixtures/targets/` trong luồng demo (vẫn giữ nguyên thư mục `fixtures/` cho bộ test tự động của dự án).
- Tách **2 pha container** trên máy chủ Runner:
  1. **Pha Build (`TargetSandboxImageBuilder`):** Sau khi `git clone`, dựng ảnh Docker cài sẵn phụ thuộc với `--ignore-scripts` (không chạy `npm install` trên host), **cache theo mã băm của `lockfile`** để các vòng sửa code `.ts`/`.py` của Blue Team tốn `0 giây` cài lại thư viện.
  2. **Pha Run (`DockerSandboxExecutor`):** Chạy PoC, biến thể và bộ kiểm thử trong container `--network=none --cap-drop=ALL --read-only` từ ảnh đã dựng, tách biệt tuyệt đối với bản chạy trên Azure.

## 8. Giải đáp toàn bộ Câu hỏi Mở trước đây *(đã khóa sổ 7/7)*

| # | Câu hỏi mở ở bản nháp cũ | Quyết định đã chốt |
| :-: | :--- | :--- |
| 1 | Repo mock deploy lên Azure theo cách nào? | **Azure Container Apps** cho 3 services thanh toán + **1 Azure Linux VM (Docker Engine)** cho AntFlow, Shield Gateway & Worker Sandbox trong gói **\$100 Student**. |
| 2 | Traffic vào sản phẩm trên Azure có đi qua Shield Gateway không? | **Có — đi xuyên qua Shield Gateway luôn** (`production.upstreamUrl` nối vào `gatewayControl.setUpstreams`). |
| 3 | Đích cuối của luồng duyệt PR đến đâu? | Mở **Draft PR thật trên kho GitHub `public`** để BGK bấm sang xem trực tiếp; **không** làm bước merge ngược vào hệ thống đang chạy. |
| 4 | BGK vào AntFlow thế nào? | **Cung cấp sẵn tài khoản trong tài liệu hướng dẫn** + ấn nút **`Walkthrough`** 1-click trên giao diện là chạy ngay. |
| 5 | `antflow.target.json` và `.env.sandbox` đặt ở đâu? | **Commit công khai ngay tại gốc của từng repo mock** (`.env.sandbox` chỉ chứa giá trị giả lập cho hộp cát). |
| 6 | Nhiều BGK thử vào các thời điểm khác nhau xử lý sao? | Nút **`Walkthrough`** gọi API chuẩn bị phiên sạch (gỡ khiên demo treo của lượt trước có ghi audit log, giữ nguyên 1 ca mẫu cố định để xem tức thì). |
| 7 | Nội dung chi tiết 5 chương Walkthrough & phân chia dự án `A/B/C/D`? | Đã đặc tả đầy đủ tại **[`docs/references/enterprise_onboarding_walkthrough_spec.md`](../../references/enterprise_onboarding_walkthrough_spec.md)** (Mục 5, 6 & 7). |
