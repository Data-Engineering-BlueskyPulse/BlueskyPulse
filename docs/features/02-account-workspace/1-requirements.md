# 02 — Requirements

Trạng thái: đã duyệt plan; đang implement. Người dùng mục tiêu: nhóm demo nội bộ, mỗi người một workspace riêng.

## Luồng và phạm vi

Đăng ký → đăng nhập → tạo workspace → dashboard. Mỗi user chỉ thuộc một workspace trong mốc 1. Người tạo là Admin của workspace, không phải Admin toàn hệ thống. Đăng ký thành công không tự đăng nhập. Các trang phân tích vẫn là placeholder của feature 01.

## Acceptance criteria

- **AC-01:** Given email chưa có, when đăng ký email/mật khẩu/tên hợp lệ, then tạo user, trả 201 không có password/hash, chưa có workspace hoặc phiên đăng nhập; mật khẩu lưu dạng hash.
- **AC-02:** Given email khác hoa/thường hoặc có khoảng trắng ngoài nhưng cùng địa chỉ, when đăng ký lặp/kể cả đồng thời, then chỉ có một user, request trùng trả 409. Input không hợp lệ trả 400 theo field.
- **AC-03:** Given CSRF token hợp lệ, when đăng nhập đúng, then xoay session ID, lưu session PostgreSQL, trả thông tin user/workspace; reload vẫn đăng nhập. Sai email hoặc mật khẩu cùng trả 401 với thông báo chung.
- **AC-04:** Given session thật, when backend restart, then session tiếp tục hợp lệ; when logout hoặc session hết hạn, then không đọc/sửa API riêng được nữa. Logout chỉ kết thúc phiên hiện tại.
- **AC-05:** Given request thay đổi dữ liệu kể cả register/login/logout, when thiếu/sai CSRF, then 403, không thay đổi dữ liệu. FE lấy token lại sau login/logout và retry tối đa một lần khi token hết hiệu lực.
- **AC-06:** Given user đã xác thực chưa có workspace, when tạo workspace/kể cả đồng thời, then có đúng một workspace, membership Admin và pipeline binding pending trong một transaction; request tạo thêm trả 409, không có workspace/binding mồ côi.
- **AC-07:** Given hai user A/B, when A xem/sửa workspace, then chỉ tác động workspace A; không dùng ID/role từ client để đổi scope hoặc nâng quyền. Cùng user không thể có membership thứ hai ở DB.
- **AC-08:** Given role Admin/User, when tính quyền, then Admin có 12 action, User có 6 quyền đọc mặc định; override kế thừa/allow/deny áp dụng theo membership; User không nhận permissions.* dù có row grant. Manage thiếu read bị từ chối. Chưa có API ghi override/đổi role/thành viên.
- **AC-09:** Given User fixture thiếu workspace.update, when gọi trực tiếp PUT workspace với session và CSRF hợp lệ, then 403 dù UI bị bỏ qua; quyền thay đổi ở DB được backend áp dụng ở request kế tiếp, không phụ thuộc role cache trong session.
- **AC-10:** Given chưa đăng nhập hoặc chưa có workspace, when vào route riêng, then lần lượt về login hoặc tạo workspace. Khi bootstrap đang tải thì có loading; lỗi mạng/DB thì có retry và không giả thành hết phiên. Session hết hạn xóa state/cache cá nhân rồi về login.
- **AC-11:** Given workspace tồn tại, when mở settings, then xem được tên/mô tả/role/trạng thái pipeline; người có workspace.update sửa được tên/mô tả, người không có quyền chỉ xem. Không có dropdown chuyển workspace hoặc nút mời/chỉnh quyền.
- **AC-12:** Given viewport 375px/1440px, when dùng register/login/tạo workspace/settings/logout, then form, field error, loading, menu và bàn phím dùng được; password không hiện trong URL/localStorage/log hoặc response.
- **AC-13:** Given PostgreSQL đang có bảng collector/processing, when app khởi động/migration chạy lại, then chỉ quản lý schema app và history của app; không sửa/xóa schema public, migration CLI hay dữ liệu pipeline. Session schema do cùng Flyway quản lý.
- **AC-14:** Given Docker từ root, when chạy app, then PostgreSQL healthy trước backend, app có readiness DB; liveness và public health feature 01 vẫn hoạt động. Kiểm thử dùng DB/container/state riêng, không đụng volume demo.

## Edge cases và giới hạn

- Email được canonical hóa trước UNIQUE; role/ID ngoài request contract bị từ chối 400, không được tin từ client.
- Session cookie HttpOnly; không lưu token đăng nhập localStorage. Lỗi 401 khác với 403 quyền và 403 CSRF; mạng/5xx không tự logout.
- Nguồn dữ liệu pending phải hiện rõ; chưa query cấu hình/rollup public hoặc tự tạo collector. Nhiều user được đăng ký nhưng chưa dùng chung nguồn live không có tenant scope.
- Membership/override/audit được chuẩn bị để mở cộng tác sau; API thành viên và bảng checkbox vẫn ngoài scope.

## Module

Backend, dashboard, Compose/env mẫu, docs. Chỉ schema app được thêm ở PostgreSQL; không sửa backend/db/001–003, collector/processing hoặc ClickHouse.
