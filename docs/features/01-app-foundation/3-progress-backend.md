# 01 — Progress backend

**Trạng thái hiện tại: test hoàn tất; anh đã duyệt commit feature 01 và chuyển sang plan feature 02.** Xem [verification](4-verification.md).

## Implement — hoàn tất code

- T1–T4: tạo Spring Boot/Java 21, health API, Actuator probes, graceful shutdown, Docker runtime non-root và README. Test source đã viết; chưa chạy test suite.
- BuildKit runtime image `blueskypulse-backend:local` build thành công, exit 0; javac compile cả main/test source, Maven ghi `Tests are skipped` theo khâu implement.
- OrbStack: `infra-backend-1` healthy; không publish cổng host. GET qua Nginx `/api/v1/health` trả đúng `{"status":"UP","service":"blueskypulse-backend"}`.
- Artifact 3.5.16 xác minh HTTP 200; Maven/Temurin image pin digest. Runtime đã có curl nên không cài package hệ điều hành bổ sung.
- Build đầu bị cắt tải byte-buddy, sau đó retry thành công. Cache Maven giữ qua lần build bằng BuildKit cache mount và có timeout connect/request. Dùng `dependency:resolve`, không tải các plugin không dùng qua go-offline.
- Sửa lỗi escaping JSON trong test source mới tạo bằng Java text block; giữ nguyên assertion. Test source compile được; chưa chạy test.
- Builder legacy ban đầu đã dừng ở dependency trước test stage; runtime thành công dùng BuildKit. Làm trong branch hiện có `App_Implement`, chưa commit.

## Simplify — hoàn tất, chờ anh quyết định test

Rà controller, config và Dockerfile: không thêm thay đổi; cấu trúc hiện tại đủ nhỏ. Test source giữ nguyên.

## Test — hoàn tất

Maven verify pass: 3/3 tests, 0 failures/errors/skipped. Runtime build pass. Cảnh báo JVM Mockito dynamic agent được ghi trong verification; không skip test.
