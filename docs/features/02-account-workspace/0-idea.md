# 02 — Tài khoản, workspace và nền phân quyền

Trạng thái: plan đã duyệt; bug DB/session đã sửa và test lại đạt; anh đã duyệt commit.

## Mục tiêu

Từ shell đã chạy ở feature 01, người dùng đăng ký, đăng nhập, tạo workspace duy nhất và truy cập ứng dụng bằng session thật. Người tạo nhận Admin trong workspace của mình. Pipeline mới chỉ có liên kết quản lý ở trạng thái chờ kết nối dữ liệu.

## Phạm vi

- Tài khoản email/mật khẩu, session PostgreSQL, CSRF, logout và xử lý hết phiên.
- Một user/một workspace, membership Admin/User và 12 action nền quyền; kiểm tra quyền tại backend.
- Trang tạo workspace, xem/sửa thông tin workspace, guard route và menu theo quyền.
- Migration riêng schema `app`, Docker và test PostgreSQL cách ly.
- Chưa có mời thành viên, nhiều workspace/user, API đổi role/override, bảng checkbox quyền, xác minh email, quên mật khẩu, điều khiển collector hoặc API BR.

## Dependency và quy trình

Tiếp nối commit feature 01 `3d0999a` trực tiếp trên `App_Implement`. Một nhánh làm việc, các commit nối tiếp theo feature/khâu đã duyệt; không tách nhánh hoặc dùng stacked PR. Chưa push/PR.

[Requirements](1-requirements.md) → [contract](2-contract.md) → plan backend/dashboard/infra. Quy trình: plan code → anh duyệt → implement → anh duyệt → simplify → anh duyệt → test → anh duyệt → commit. Không chuyển khâu khi chưa có quyết định của anh.
