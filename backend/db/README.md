# Tài Liệu Thiết Kế BlueskyPulse — Cấu hình PostgreSQL

**Phiên bản:** 2.0.1

**Ngày cập nhật:** 2026-11-10

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Danh sách hashtag](#a-danh-sách-hashtag)
- [B. Quản lý và hiệu lực](#b-quản-lý-và-hiệu-lực)
- [C. Dictionary topic](#c-dictionary-topic)
- [D. Watchlist BR2](#d-watchlist-br2)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 2.0.1 | 2026-11-10 | Làm rõ nơi đọc cấu hình và hiệu lực topic khi metadata còn trong cache hoặc được lấy lại. |
| 2.0.0 | 2026-11-10 | Hashtag là danh sách enabled hiện tại; bỏ interval. |
| 1.2.0 | 2026-11-02 | Thêm watchlist_dictionary, CLI và snapshot BR2 theo batch. |
| 1.1.0 | 2026-11-02 | Thêm topic_dictionary, CLI tạo/sửa/bật/tắt và snapshot topic theo batch. |
| 1.0.0 | 2026-11-02 | Thêm cấu hình hashtag theo khoảng hiệu lực, độc lập schema collector. |

## A. Danh sách hashtag

[001_tracked_hashtags.sql](001_tracked_hashtags.sql) tạo bảng `tracked_hashtags`:

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| hashtag | text primary key | Nhãn chuẩn hóa NFC/chữ thường, không rỗng, không bắt đầu bằng #. |
| enabled | boolean not null, mặc định true | Nhãn được giữ trong output batch mới. |

Chỉ có index khóa chính, không TTL hoặc lịch sử interval. CLI track/untrack upsert enabled, không xóa hàng cấu hình.

## B. Quản lý và hiệu lực

`init-postgres`, `track-hashtag --hashtag spark`, `untrack-hashtag --hashtag spark`, `list-hashtags` giữ tên lệnh. List trả snapshot các nhãn đang bật. Processing lấy snapshot theo batch; retry batch dùng snapshot đã lưu. Bộ lọc là phép giao hashtag đầy đủ với tập enabled, không so event_time. Post cũ/interaction vào bài cũ vẫn có thể giữ nhãn đang bật. Không tự tính lại dữ liệu đã ghi khi sửa cấu hình.

Ba dictionary được pipeline nguồn đọc/đóng băng theo batch trước khi chuẩn hóa và seed cache. Interaction chờ trong RAM giữ labels/topic rules của batch nguồn; consumer Kafka enriched không query PostgreSQL.

Topic luôn xét hashtag đầy đủ trước lọc; watchlist giữ logic nội dung riêng. Không có migration/backfill dữ liệu cũ trong phạm vi phát triển này.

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

CLI `set-topic`, `enable-topic`, `disable-topic`, `list-topics` được mô tả ở [processing/J](../../processing/README.md#j-dictionary-topic-và-br1). set-topic thay toàn bộ rule nhưng giữ trạng thái tắt nếu topic đang tắt. Không tự phân loại lại Silver/Gold đã tồn tại. Metadata Hazelcast dùng put_if_absent: khi URI còn trong cache, topic_ids cũ vẫn được dùng dù dictionary đã sửa; sau LRU eviction hoặc mất cache, lần lấy mới có thể áp rule snapshot mới. Hashtag output lọc lại theo labels snapshot của từng batch nguồn. Không coi cache là lịch sử phân loại bền.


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
