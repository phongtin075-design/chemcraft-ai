<!--
===============================================================================
VAI TRÒ FILE: README.md (Tài liệu hướng dẫn & tổng quan kiến trúc dự án)
- Mô tả tính năng chính của Chemcraft AI, hướng dẫn chạy local server, chạy kiểm thử
  npm test, cấu trúc lưu trữ Firebase (chemcraft_rooms, chemcraft_global_leaderboard,
  chemcraft_student_accounts) và lưu ý bảo mật khi triển khai.
===============================================================================
-->

# Chemcraft AI

2D pixel-art chemistry survival & THPT review game in **1280×720 landscape** orientation.

## Features
- **Login / Register (`src/auth.js`, `src/ui_overlays.js`)**: Nickname + password registration and sign-in with per-account saved progress (`localStorage` + `lib.saveUserGameState`).
- **Expanded 3200×2400 Earth Map (`src/map.js`)**: 5 biomes (*Thị trấn & Phòng Lab*, *Rừng cây Tự nhiên*, *Mỏ muối & Quặng khoáng*, *Hồ nước & Suối*, *Khu Công nghiệp Hóa chất*) with 16-bit pixel-art houses, trees, explorer, Slime monsters, and glass reaction flask (`asset_map.json`).
- **13 THPT Chemicals & 12 Reactions (`src/chemistry.js`)**: Real-world environment-matched spawns, visible Reaction Flask particle effects (`src/effects.js`), and **Kho đồ** storing both gathered chemicals and reaction products.
- **HP & Chasing Monsters (`src/world.js`)**: Slime monsters patrol and chase the player, deal HP damage, and get stunned by nearby chemical reactions; includes Game Over & Respawn.
- **Grades 10–12 Progression (`src/progression.js`)**: Level 1 (Lớp 10: 5 reactions) → Level 2 (Lớp 11: 4 reactions) → Level 3 (Lớp 12: 3 reactions), with an interactive **Sổ tay Ôn tập** checklist.
- **AI Chemistry Tutor (`lib.llm`)**: In-game Q&A modal with quick review prompts and reaction explanations.


## Đồng bộ phòng giáo viên – học sinh bằng Firebase

- Mã phòng được lưu tại Firebase Realtime Database node `chemcraft_rooms`.
- URL mặc định trong `src/classroom_sync.js` là `https://chemgame-a7c4c-default-rtdb.asia-southeast1.firebasedatabase.app`. Có thể thay URL trong ô Firebase ở giao diện Giáo viên nếu dùng project khác.
- Giáo viên tải danh sách phòng từ Firebase khi mở bảng quản lý; trước khi tạo phòng, game cũng tải dữ liệu mới nhất để tránh tạo trùng mã.
- Học sinh tra cứu phòng trực tiếp trên Firebase trước khi vào; lượt thi và điểm được đồng bộ lại lên cùng phòng.
- Hai bên phải dùng cùng Firebase project, cùng node `chemcraft_rooms`, và Realtime Database phải cho phép đọc/ghi theo cấu hình bảo mật của dự án.

**Lưu ý bảo mật:** nếu dùng Firebase REST không đăng nhập (không có Firebase Authentication), Rules phải cho phép đọc/ghi thì mới đồng bộ được. Không nên để `.read: true` và `.write: true` công khai trong môi trường triển khai chính thức vì người ngoài có thể đọc/sửa/xóa dữ liệu. Nên cấu hình Firebase Authentication và Rules giới hạn quyền trước khi dùng thật.


## Chạy game trên trình duyệt (bản đã bổ sung)

Không mở trực tiếp `index.html` bằng đường dẫn `file://`, vì trình duyệt có thể chặn ES Modules và `fetch()` đọc cấu hình.

**Windows:** giải nén toàn bộ thư mục, mở thư mục `chemcraft ai`, nhấp đúp `start_local_server.bat`, sau đó truy cập `http://localhost:8000` bằng Chrome hoặc Edge. Giữ cửa sổ terminal mở trong khi chơi.

**Kiểm tra mã nguồn:** cài Node.js rồi chạy `npm test` trong thư mục dự án.


## Đăng ký lớp và bảng xếp hạng tự luyện toàn hệ thống

- Khi đăng ký học sinh, nhập thêm tên lớp (ví dụ `10A1`, `11B2`, `12A3`). Khi đăng nhập tài khoản cũ, lớp chưa có dữ liệu sẽ hiển thị `Chưa cập nhật`.
- Hồ sơ công khai tối thiểu (nickname, lớp, điểm cao nhất) được đồng bộ vào Realtime Database node `chemcraft_global_leaderboard`.
- Mật khẩu và password hash không được gửi vào node bảng xếp hạng.
- Khi học sinh hoàn thành phản ứng ở chế độ chơi cá nhân, game gửi điểm cao nhất lên Firebase. Chế độ phòng thi và chơi 2 người không ghi vào bảng xếp hạng tự luyện.
- Mở mục Bảng xếp hạng để xem danh sách hồ sơ đã đồng bộ và thứ hạng tài khoản đang đăng nhập.

**Lưu ý:** Bảng xếp hạng hiện dùng Firebase REST trực tiếp, chưa có xác thực Firebase Authentication / Cloud Functions để xác minh điểm ở máy chủ. Nếu Database Rules cho phép ghi công khai, người dùng có thể giả mạo điểm. Dùng trong lớp học thử nghiệm được, nhưng trước khi công khai rộng rãi cần bổ sung Firebase Authentication và Rules/Cloud Functions để chỉ cho phép tài khoản hợp lệ cập nhật điểm của chính mình.


## Tài khoản dùng chung nhiều thiết bị (V6)
- Tài khoản học sinh được lưu trong Firebase Realtime Database tại `chemcraft_student_accounts`.
- Khi đăng nhập ở thiết bị khác, game tải hồ sơ và tiến trình từ Firebase.
- Tài khoản cũ tạo ở phiên bản trước được chuyển lên Firebase khi đăng nhập thành công trên thiết bị đã đăng ký ban đầu.
- Thành tích công khai vẫn nằm riêng tại `chemcraft_global_leaderboard`; không đưa passwordHash vào bảng xếp hạng.
- Bàn phím ảo có nút mở/ẩn, tự bật khi chạm vào ô nhập trên điện thoại, hỗ trợ Telex và dấu tiếng Việt.

**Lưu ý bảo mật triển khai:** bản này dùng REST client-side của Realtime Database để đồng bộ tài khoản. Không nên dùng cấu hình đọc/ghi công khai cho triển khai sản xuất có dữ liệu học sinh. Để bảo vệ tài khoản thật, cần chuyển xác thực sang Firebase Authentication và giới hạn quyền truy cập bằng Security Rules/Cloud Functions.
