# HOHO / DS25.02 — Cấp tài khoản bằng Admin

Nhánh thử nghiệm, chưa đưa lên website chính. Chỉ hợp nhất sau khi thiết lập và kiểm thử Supabase.

## 1. Khởi tạo (một lần)
1. Tạo một project Supabase riêng tại https://supabase.com/dashboard.
2. Mở SQL Editor, chạy toàn bộ `supabase/setup.sql`. Bảng study_accounts chỉ cho mỗi người đọc hồ sơ của mình, không cho tự sửa quyền; bucket study-lessons ở chế độ riêng tư.
3. Trong Authentication > Providers/Sign In, tắt tùy chọn Allow new users to sign up. Giữ Email/password hoạt động; không bật đăng nhập ẩn danh.
4. Trong Authentication > Users, tạo tài khoản Admin với email của bạn và mật khẩu mạnh, xác nhận email. Sau đó chạy câu SQL cuối file setup.sql, thay YOUR_ADMIN_EMAIL bằng email đã tạo. Kiểm tra chỉ đúng một hồ sơ role=admin, active=true.
5. Trong Edge Functions, triển khai function tên **study-admin** từ `supabase/functions/study-admin/index.ts`. Function xác thực Bearer token bằng Auth getUser, sau đó kiểm tra quyền trong study_accounts ở máy chủ. Nếu dùng CLI: `supabase functions deploy study-admin --project-ref PROJECT_REF --no-verify-jwt`. Việc tắt kiểm tra ở gateway chỉ để hỗ trợ signing keys mới; function tự kiểm tra token, không bỏ kiểm tra xác thực. Secret SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, SUPABASE_ANON_KEY để trong môi trường Edge Functions; không đưa service role key vào HTML/GitHub.
6. Copy Project URL và publishable key (hoặc legacy anon key) vào account-config.js. Không đưa mật khẩu hoặc secret key vào source code.

## 2. Chuyển bài học sang private Storage
- Trước khi hợp nhất, tải các file HTML gốc từ nhánh **main** về máy.
- Upload trực tiếp vào bucket private study-lessons (không tạo thư mục con), giữ chính xác tên:
- bao-che-1.html
- bao-che-2.html
- bao-che-3.html
- bao-che-4.html
- bao-che-5.html
- bao-che-6.html
- bao-che-7.html
- duoc-lieu-flashcard.html
- duoc-lieu-dinh-tinh.html
- File duoc-lieu-flashcard.html hiện chưa tồn tại trên main; cần tìm lại bản gốc và upload bằng tên này.
- Các file HTML bài học đã được thay bằng chuyển hướng trong nhánh thử nghiệm để tránh public link tiếp tục hoạt động sau khi triển khai. Bản gốc vẫn nằm trên main cho tới khi hợp nhất.
- Nội dung từng được công khai không thể thu hồi từ lịch sử GitHub, bản sao hay trình duyệt cũ. Không xem GitHub Pages là nơi chứa tài liệu mật. Với nội dung mới, chỉ upload vào private Storage, không commit vào kho công khai.
- Các bài được mở trong iframe sandbox không cùng origin nhằm cách ly script bài học khỏi phiên đăng nhập. Bộ thống kê cục bộ của thi định tính chưa được đồng bộ tài khoản và có thể không giữ qua các lần mở.

## 3. Kiểm thử trước khi hợp nhất
- Chạy thử frontend trong máy: `python -m http.server 8000`, vào http://localhost:8000/ với cấu hình project thử.
- Người chưa đăng nhập không truy cập được bài từ bucket; truy cập đường dẫn bài HTML mới chỉ chuyển về index.
- Đăng nhập Admin; tạo sinh viên bằng email thật, họ tên, MSSV và mật khẩu tạm 12+ ký tự. Gửi riêng thông tin đăng nhập.
- Sinh viên phải đổi mật khẩu mới trước khi được phép đọc bài; sau đổi phải đăng nhập lại.
- Sinh viên không gọi được action list/create/reset/set_active của Edge Function. Người dùng không tự cập nhật role/active/must_change.
- Admin khóa và mở khóa sinh viên. Profile inactive không được phép tải bài, dù access token chưa hết hạn. Nội dung đã tải trước đó không thể thu hồi.
- Admin đặt lại mật khẩu và kiểm tra sinh viên phải đổi mật khẩu.
- Đăng xuất, thử tải lại trang và mở bài khi chưa đăng nhập.
- Chỉ khi tất cả thành công mới hợp nhất nhánh vào main. Không cần thay đổi website hiện tại trước đó.

## Phạm vi
Cấp tài khoản từng sinh viên, danh sách/tìm kiếm, khóa/mở khóa, đặt lại mật khẩu, người dùng đổi mật khẩu, đăng xuất và kiểm soát đọc bài. Không có đăng ký công khai, không có mật khẩu mặc định toàn lớp. Chưa nhập Excel hàng loạt, chưa xóa vĩnh viễn tài khoản, chưa đồng bộ điểm lịch sử bài làm. Không có kết nối hoặc kiểm thử Supabase trực tiếp khi URL/key chưa được cấu hình.
