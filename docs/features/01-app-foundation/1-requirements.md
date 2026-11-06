# 01 — Requirements

Trạng thái: plan code đã được anh duyệt; đã implement/simplify/test trong phạm vi OrbStack ARM64; xem 4-verification.md về giới hạn; chờ anh quyết định commit.

## Mục tiêu và phạm vi

BE/FE khởi động bằng Docker, truy cập `http://localhost:3000`, frontend gọi backend qua cùng origin. Không yêu cầu Java/Node trên host. Chưa kết nối DB hoặc triển khai tài khoản/BR. App shell thể hiện đúng phần chưa triển khai.

## Acceptance criteria

- **AC-01:** Given Docker và `.env` root, when build backend/dashboard, then image runtime tạo được trên ARM64 hiện có và Dockerfile không ép kiến trúc; source/build tool không cần mount lúc chạy.
- **AC-02:** Given backend chạy, when GET `/api/v1/health`, then 200 JSON `{"status":"UP","service":"blueskypulse-backend"}`; response không chứa env, password hoặc chi tiết hạ tầng.
- **AC-03:** Given dashboard chạy, when mở `/` hoặc reload `/topics`, then Nginx trả React shell và đường dẫn chọn đúng menu; GET `/api/v1/health` qua Nginx vẫn trả JSON, không trả index.html.
- **AC-04:** Given màn hình rộng 375px hoặc 1440px, when mở shell, then sidebar/menu dùng được, menu có nhãn, nội dung không tràn ngang; các route nghiệp vụ ghi “Chưa triển khai”, không có số phân tích giả.
- **AC-05:** Given health request đang chờ/thành công/thất bại, then UI lần lượt thể hiện đang kết nối/đã kết nối/không kết nối; lỗi có nút thử lại, không crash hoặc thay bằng dữ liệu demo.
- **AC-06:** Given dùng lệnh khởi động chỉ định backend/dashboard, then không khởi động Kafka/Kafka UI/collector/processing và không thay volume/checkpoint hiện hữu. Backend feature này chưa phụ thuộc DB.
- **AC-07:** Given service mới chạy, then có healthcheck, restart policy, thời gian stop và log rotation; backend không publish cổng ra host, frontend chỉ bind loopback theo mặc định.
- **AC-08:** Given một thành viên mới, when làm theo README, then build/run/test và xem log được bằng Docker; `.env` thật không được copy vào image hoặc frontend bundle.

## Trường hợp lỗi

Backend không chạy → health qua Nginx có thể trả 502, UI hiện mất kết nối và cho thử lại. Unknown route UI → màn hình không tìm thấy; `/api/*` không fallback sang SPA. API health không cam kết DB/pipeline sẵn sàng.

## Module và giới hạn

backend, dashboard, infra, `.env.example`, `.gitignore` và docs feature. Giữ nguyên prototype đang sửa, docs visualization, pipeline, SQL/schema và volume. Chưa đổi profile Kafka UI/pin image đang có; thực hiện thành feature infra riêng nếu cần.
