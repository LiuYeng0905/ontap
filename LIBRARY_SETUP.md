# Nâng cấp thư viện Hoho
1. Sao lưu cơ sở dữ liệu. Chạy toàn bộ supabase/library-upgrade.sql trong SQL Editor của project hiện tại; không chạy lại setup.sql. Không cần đổi Edge Function.
2. Kiểm tra 9 dòng study_library, 2 môn study_subjects; bucket vẫn private.
3. Kiểm thử bản nhánh trên môi trường thử nghiệm. Admin tạo môn, tải HTML tự chứa tối đa 20 MB, mở thử, sửa tên/thứ tự/môn, bật hiện, ẩn lại. Học viên không thể upload, sửa, đọc bài ẩn qua đường dẫn Storage; tài khoản khóa/chưa đổi mật khẩu không đọc được. Kiểm tra lịch sử mỗi tài khoản, chỉ ghi lượt mở bài, không phải điểm. Kiểm tra đăng xuất.
4. Chỉ hợp nhất sau kiểm thử thực tế. Các bài đã tải trước hoặc bản sao cũ không thể thu hồi.
