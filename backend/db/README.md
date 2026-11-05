# Tài Liệu Thiết Kế BlueskyPulse — Cấu hình PostgreSQL

**Phiên bản:** 1.2.0

**Ngày cập nhật:** 2026-11-02

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Khoảng theo dõi hashtag](#a-khoảng-theo-dõi-hashtag)
- [B. Quản lý và hiệu lực](#b-quản-lý-và-hiệu-lực)
- [C. Dictionary topic](#c-dictionary-topic)
- [D. Watchlist BR2](#d-watchlist-br2)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.2.0 | 2026-11-02 | Thêm watchlist_dictionary, CLI và snapshot BR2 theo batch. |
| 1.1.0 | 2026-11-02 | Thêm topic_dictionary, CLI tạo/sửa/bật/tắt và snapshot topic theo batch. |
| 1.0.0 | 2026-11-02 | Thêm cấu hình hashtag theo khoảng hiệu lực, độc lập schema collector. |

## A. Khoảng theo dõi hashtag

[001_tracked_hashtags.sql](001_tracked_hashtags.sql) tạo bảng `tracked_hashtag_intervals`:

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | bigint identity, primary key | Định danh một lần bật theo dõi. |
| `hashtag` | text, not null | Nhãn không có dấu # đầu, NFC/chữ thường qua CLI; không được rỗng. |
| `effective_from` | timestamptz, not null | Giờ PostgreSQL mở khoảng; CLI không cho nhập giờ quá khứ. |
| `effective_to` | timestamptz, nullable | Giờ kết thúc, không nhỏ hơn from; null là khoảng đang mở. |

Khóa chính xác định một khoảng, không phải một hashtag duy nhất xuyên suốt lịch sử. Partial unique index trên hashtag có `effective_to IS NULL` bảo đảm tối đa một khoảng đang bật cho mỗi nhãn. PostgreSQL advisory transaction lock theo hashtag tuần tự hóa các lệnh bật/tắt cùng nhãn. Chưa có TTL hoặc tự xóa khoảng cũ vì chúng phục vụ xác định event đến muộn.

## B. Quản lý và hiệu lực

Dùng CLI processing `init-postgres`, `track-hashtag --hashtag "#Spark"`, `untrack-hashtag --hashtag spark`, `list-hashtags`; hướng dẫn đầy đủ tại [processing/I](../../processing/README.md#i-hashtag-theo-dõi-và-rollup-br1). Gọi bật một nhãn đang bật không tạo thêm khoảng; tắt rồi bật lại mở khoảng mới. Không sửa trực tiếp các khoảng lịch sử nếu còn batch sử dụng.

Processing lưu snapshot theo batch trước insert, dùng event_time thuộc `[effective_from,effective_to)` để lọc mảng hashtag trước Silver. Không sửa Bronze, không bỏ cả post, không dùng hashtag đã lọc để khớp topic và không tính lại quá khứ khi thêm nhãn. Dictionary topic đã triển khai ở C; watchlist đã có ở D; giao diện quản lý chưa triển khai.

## C. Dictionary topic

[002_topic_dictionary.sql](002_topic_dictionary.sql) được init-postgres chạy sau schema hashtag, độc lập các bảng collector.

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| topic_id | text, primary key | ID ổn định theo mẫu `[a-z][a-z0-9_-]*`, không đổi khi sửa tên/rule. |
| name | text, not null | Tên hiển thị, không rỗng. |
| keywords | text[], not null | Từ/cụm từ NFC/chữ thường, loại trùng qua CLI; không khớp substring tùy ý. |
| hashtags | text[], not null | Rule hashtag chuẩn hóa của topic, độc lập danh sách hashtag theo dõi. |
| enabled | boolean, default true | Bật/tắt cho snapshot batch mới. |
| updated_at | timestamptz | Giờ tạo/sửa gần nhất theo PostgreSQL. |

Cần ít nhất một keyword hoặc hashtag. PK hỗ trợ upsert/quản lý theo ID; snapshot đọc danh mục dùng chung nên chưa thêm index phụ/TTL. Không xóa topic đã được dữ liệu cũ tham chiếu; dùng disable. Backend tương lai phải chuẩn hóa rule như CLI, không chèn keyword/hashtag chưa chuẩn hóa trực tiếp. Quy tắc đã dùng được giữ trong file snapshot theo batch, không phụ thuộc vào row hiện tại sau khi sửa.

CLI `set-topic`, `enable-topic`, `disable-topic`, `list-topics` được mô tả ở [processing/J](../../processing/README.md#j-dictionary-topic-và-br1). set-topic thay toàn bộ rule nhưng giữ trạng thái tắt nếu topic đang tắt. Không tự phân loại lại Silver/Gold đã tồn tại.


## D. Watchlist BR2

[003_watchlist_dictionary.sql](003_watchlist_dictionary.sql) được init-postgres chạy sau 001/002. Độc lập schema collector và rule topic.

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| watchlist_id | text, primary key | ID ổn định `[a-z][a-z0-9_-]*`, giữ nguyên khi sửa tên/rule. |
| name | text, not null | Tên hiển thị không rỗng. |
| keywords | text[], not null | Ít nhất một từ/cụm từ, CLI chuẩn hóa NFC/chữ thường/khoảng trắng và loại trùng. |
| enabled | boolean, default true | Bật/tắt cho batch mới; sửa rule giữ trạng thái này. |
| updated_at | timestamptz, not null | Giờ tạo/sửa gần nhất ở PostgreSQL. |

PK phục vụ upsert theo ID, chưa có index phụ/TTL. Dùng disable thay vì xóa cấu hình đã có dữ liệu tham chiếu. Snapshot bền theo batch giữ rule đã dùng dù row PostgreSQL được sửa sau đó; không tính lại quá khứ. Backend tương lai phải chuẩn hóa giống CLI, không ghi keyword chưa chuẩn hóa trực tiếp. Hướng dẫn CLI tại [processing/K](../../processing/README.md#k-watchlist-và-mention-mới-br2).
