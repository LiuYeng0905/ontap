# Google OAuth + Admin duyệt
1. Chạy supabase/google-approval.sql trong SQL Editor, sau library-upgrade.sql.
2. Google Auth Platform: Branding, Audience External, Data Access: openid, email, profile. Clients: Web application. Authorized JavaScript origin https://liuyeng0905.github.io; redirect URI https://dpwntrmkduepxnwwegph.supabase.co/auth/v1/callback.
3. Supabase Authentication > Sign In / Providers > Google: bật, nhập Client ID và Client Secret từ Google. Không gửi secret qua chat hoặc GitHub.
4. Authentication > URL Configuration: Site URL https://liuyeng0905.github.io/ontap/; thêm https://liuyeng0905.github.io/ontap/on-tap.html và https://liuyeng0905.github.io/ontap/oauth-test.html vào Redirect URLs.
5. Cho phép người dùng mới đăng ký để OAuth tạo auth user. Email/password signup không có giao diện; kể cả gọi API trực tiếp cũng không thể tự tạo study_accounts. Không bật anonymous sign-in. Google mới phải đăng ký qua RPC và chờ admin duyệt.
6. Google app Testing: thêm email thử nghiệm; khi sẵn sàng cho lớp thì publish app. Kiểm tra Google mới không đọc bài trước duyệt, duyệt đúng MSSV, khóa/mở khóa, tài khoản cũ vẫn hoạt động, lịch sử riêng. Không merge trước kiểm thử.
