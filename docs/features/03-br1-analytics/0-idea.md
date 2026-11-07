# 03 — Meta, fixture và BR1 xuyên suốt

Trạng thái: simplify và navy-black UI hoàn tất; chờ anh duyệt test nghiệm thu. Dependency: feature 02 đã commit `fdc04c0` trên App_Implement.

## Mục tiêu

Trang /topics trở thành lát cắt BE → FE hoàn chỉnh: chọn topic/hashtag, thời gian, bucket, tối đa 5 chuỗi, Top N và bài làm căn cứ. Số liệu có scope/timezone/trạng thái; không gọi tổng bài cao là trend hoặc thống kê toàn mạng.

## Quyết định phạm vi để duyệt

Theo yêu cầu ban đầu “data mốc 2”, feature này làm fixture xác định và trạng thái live chưa kết nối. Default server vẫn live: không query public pipeline, không tự chuyển fixture. Người vận hành bật APP_ANALYTICS_MODE=fixture để demo; mọi response/UI đều ghi “Dữ liệu minh họa”. Live ClickHouse adapter và cách ly nguồn thật được hoãn đến feature dữ liệu tương lai.

Roadmap cũ có nghiệm thu live đối soát SQL: phần đó chưa thể đạt khi source chưa tenant-scoped. Plan này chốt rõ phần hoãn, không coi fixture là bằng chứng live chạy được. Có giao diện provider cho nguồn tương lai; chưa tạo lớp live giả có số liệu.

## Phương án đã cân nhắc

1. Fixture-only có contract live unavailable (đề xuất): làm trọn tương tác và quyền, không cần dependency/infra dữ liệu mới.
2. Thêm live adapter ngay: cần source registry, credentials, PostgreSQL dictionary + ClickHouse riêng/workspace và query tests; đi trước phạm vi data anh đã để mốc 2.

Chọn 1 trong plan đề xuất, chờ duyệt cùng các contract. Không thêm thư viện; chart SVG có bảng số liệu làm lựa chọn tương đương. Fixture đọc từ resource BE, không seed database.

Tài liệu: [requirements](1-requirements.md), [contract](2-contract.md), plan [BE](2-plan-backend.md), [FE](2-plan-dashboard.md), [infra](2-plan-infra.md).
