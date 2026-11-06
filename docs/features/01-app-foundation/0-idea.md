# 01 — Nền tảng ứng dụng và Docker

## Ý tưởng

Nhóm cần khởi động được backend và dashboard bằng Docker trước khi xây đăng nhập, workspace và các BR. Hiện backend chỉ có schema/README, dashboard chỉ có README; prototype độc lập ở `docs/sample/index.html` dùng số giả lập.

## Kết quả

Spring Boot có health endpoint; React có app shell theo prototype và trạng thái kết nối API thật. Nginx phục vụ static assets, proxy `/api` và hỗ trợ tải lại URL con. Chạy app không bắt khởi động Kafka/Spark.

## Phạm vi

Khởi tạo BE/FE, dependency/build, container, health, shell responsive và tài liệu chạy. Chưa có đăng nhập, API nghiệp vụ, truy vấn DB, số liệu minh họa hoặc management action. Navigation chỉ hiển thị trạng thái “Chưa triển khai”; không dựng chart hoặc đăng nhập giả.

## Liên quan

[Roadmap](../../backend_dashboard_milestone1_plan_vi.md) bước 1; [requirements](1-requirements.md); [contract](2-contract.md).

Quy trình: plan code → anh duyệt → implement → anh duyệt → simplify → anh duyệt → test → anh duyệt → commit → anh quyết định feature tiếp theo.
