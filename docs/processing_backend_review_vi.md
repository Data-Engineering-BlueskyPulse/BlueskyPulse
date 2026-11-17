# Tài Liệu Thiết Kế BlueskyPulse — Đối chiếu processing và query backend

**Phiên bản:** 1.1.1
**Ngày cập nhật:** 2026-11-16
**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Phạm vi và kết luận](#a-phạm-vi-và-kết-luận)
- [B. Các điểm cần bàn giao](#b-các-điểm-cần-bàn-giao)
- [C. Đối chiếu nguồn query](#c-đối-chiếu-nguồn-query)
- [D. Phạm vi kiểm chứng](#d-phạm-vi-kiểm-chứng)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.1.1 | 2026-11-16 | Nhóm BlueskyPulse | Interaction dùng khóa event_time, subject_uri, interaction_type; preview qua Bluesky API là hướng thay đổi backend tiếp theo. |
| 1.1.0 | 2026-11-16 | Nhóm BlueskyPulse | Counter chuyển sang MV ATTACH/DETACH; làm rõ ranking dùng rollup và đề xuất khóa subject_uri cho preview. |
| 1.0.0 | 2026-11-16 | Nhóm BlueskyPulse | Review query backend với normalized, rollup, khóa sắp xếp và counter ingestion; giữ nguyên code app. |

## A. Phạm vi và kết luận

Đối chiếu [record processing](03_processing_vi.md), [contract phục vụ](04_serving_vi.md), [runtime processing](../processing/README.md), migrations 001–009 và các adapter ClickHouse trong backend. Đây là review source; không sửa backend hoặc gửi thông báo cho bên app.

Một số câu trạng thái API/UI chưa triển khai trong 03/04 là ghi chú của mốc triển khai processing cũ; source backend hiện đã có adapter. Review này đối chiếu contract dữ liệu và phép tính, không coi sự tồn tại source là chứng nhận API đã chạy.

Các query chính BR1–BR6 dùng đúng bảng/cột nghiệp vụ và aggregate state. Đổi khóa của post/watchlist sang `(event_time, record_uri)` không đổi contract query. Counter chỉ phục vụ đối soát theo giờ collector thu thập, không thay nguồn dữ liệu dashboard hoặc chứng nhận độ phủ. Các điểm dưới đây cần được phân biệt khi bàn giao.

## B. Các điểm cần bàn giao

### B.1. URI nguồn và URI bài đích của BR3

[ClickHouseTopPostsDataSource.previews](../backend/src/main/java/vn/blueskypulse/backend/modules/posts/service/ClickHouseTopPostsDataSource.java) hiện lấy metadata từ `interaction_changes` bằng `WHERE subject_uri IN (...)`, không giới hạn thời gian. DDL mới dùng khóa `(event_time, subject_uri, interaction_type)`, ưu tiên khoảng thời gian; query chỉ lọc URI vẫn không tận dụng tiền tố khóa. Chưa benchmark để định lượng.

`source_record_uri` là URI record tạo tương tác; `subject_uri` là URI bài nhận tương tác. Ví dụ like có nguồn `at://did:plc:a/app.bsky.feed.like/l` và đích `at://did:plc:b/app.bsky.feed.post/p`. BR3 ranking trả `p`; thay điều kiện preview thành `source_record_uri IN (p)` sẽ không tìm được like đó. Reply/quote có URI nguồn thuộc collection post nhưng vẫn không đồng nghĩa với bài đích. Muốn lookup theo source phải có đúng URI nguồn và giữ ánh xạ về bài đích; không đổi tên hoặc thay cột trực tiếp.

`ranking()` và `detail()` đã đọc `post_interaction_minute/hour` hoặc các biến thể hashtag/topic; khi hai biên căn giờ thì dùng bảng giờ. `previews()` là query riêng để lấy text, tác giả và giờ tạo. Không thể chuyển query metadata này sang `post_interaction_minute`: rollup chỉ có subject_uri, interaction_type, bucket_time và state số đếm, không chứa metadata hiển thị.

Theo lựa chọn hiện tại, interaction_changes ưu tiên `(event_time, subject_uri, interaction_type)`; source_record_uri vẫn là field định danh hoạt động. Hướng phía backend là dùng URI lấy từ rollup BR3 để gọi Bluesky getPosts cho preview, không lấy số đếm tích lũy API thay số đếm theo cửa sổ CH. Backend chưa được sửa trong lượt này. Khóa mới không tạo unique constraint hoặc thay dedup token/block. DDL áp dụng khi tạo bảng mới; CREATE IF NOT EXISTS không tự đổi khóa bảng đã tồn tại.

### B.2. Hoàn tất bucket và độ đầy đủ dữ liệu

[TimeBucket](../backend/src/main/java/vn/blueskypulse/backend/modules/analytics/clickhouse/TimeBucket.java) gắn `complete` dựa trên bucket đã kết thúc và không bị cắt biên. BR1/BR2 điền `0` khi không có dòng query. Điều này biểu diễn bucket thời gian đã qua, chưa chứng minh collector đã thu đủ dữ liệu; processing có thể bỏ interaction khi AppView/Kafka/ClickHouse lỗi.

[SourceBounds](../backend/src/main/java/vn/blueskypulse/backend/modules/analytics/clickhouse/SourceBounds.java) chỉ lấy min/max thời gian đã lưu. Hai mốc này không phát hiện khoảng mất dữ liệu ở giữa. Cần phân biệt trạng thái thời gian và coverage khi trình bày kết quả.

BR5 đã giữ `coverage=unknown`/`COVERAGE_UNKNOWN` và không suy ra giờ yên lặng là giờ đã thu đủ. Đây là hành vi phù hợp với giới hạn processing hiện tại; chưa đủ nguồn vận hành để hoàn tất xếp hạng chính thức theo các giờ có coverage đầy đủ như thiết kế 04/F.

### B.3. Miền giá trị mã ngôn ngữ chưa hoàn toàn trùng nhau

[normalize_post_content](../processing/src/bluesky_processing/normalize.py) chấp nhận phần mã ngôn ngữ đầu gồm 2–8 chữ cái, còn [LanguageQuery](../backend/src/main/java/vn/blueskypulse/backend/modules/languages/service/LanguageQuery.java) và [LiveLabels.languages](../backend/src/main/java/vn/blueskypulse/backend/modules/analytics/clickhouse/LiveLabels.java) chỉ nhận 2–3 chữ cái hoặc `unknown`.

Ví dụ input `langs=["abcd"]` hiện được processing giữ thành `abcd`, nhưng backend không liệt kê/cho chọn mã này. Các mã thông dụng `vi`, `en`, mã ba chữ và `unknown` vẫn khớp. Hai phía cần thống nhất miền giá trị hoặc cùng quy về `unknown`; chưa sửa bên nào trong lần này.

### B.4. Counter ingestion và nguồn nghiệp vụ

Ba bảng `*_check_counter` nhận dòng từ MV khi MV đang attached; writer chỉ ghi normalized kèm ingest_time. `check-counters --enable/--disable` điều khiển runtime bằng ATTACH/DETACH PERMANENTLY, không cần restart writer hoặc thêm WHERE vào MV. Biến `PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED` chỉ đặt trạng thái khởi tạo cho MV mới. `ingest_time` là giờ collector trong Kafka, không phải giờ insert ClickHouse hoặc giờ enrichment hoàn tất. Counter có thể tăng cho một cửa sổ ingestion cũ khi processing xử lý backlog.

- Post counter: một dòng cho mỗi post được ghi.
- Watchlist counter: một dòng cho mỗi post có ít nhất một watchlist khớp, không phải một dòng cho mỗi phần tử `matches`.
- Interaction counter: một dòng cho mỗi quan hệ đã enrich và ghi; cùng post nguồn có cả reply và quote tạo hai dòng, phân biệt bằng `interaction_type`.

Counter không ghi nhận input bị loại hoặc bỏ trước khi tới normalized, không lưu lịch bật/tắt và không chứng minh đủ dữ liệu so với toàn bộ Kafka. Counter flow phải tự xác định cửa sổ thu thập, trạng thái bật và đợi backlog/enrichment/sink xử lý xong trước khi kết luận chênh lệch. Không dùng `ingest_time` để thay `event_time` trong query BR1–BR6. Xem [quy tắc ghi và lỗi một phần](../clickhouse/README.md#k-counter-đối-soát-theo-giờ-thu-thập).

## C. Đối chiếu nguồn query

| Luồng backend | Nguồn processing | Kết quả đối chiếu |
|---|---|---|
| [BR1](../backend/src/main/java/vn/blueskypulse/backend/modules/br1/service/ClickHouseBr1DataSource.java) | `tag_minute/hour`, `topic_minute/hour`; evidence từ `post_changes` | `sumMerge`, lọc nhãn và `[from,to)` đúng; evidence dùng hashtag/topic đã lưu, không tự phân loại lại. |
| [BR2](../backend/src/main/java/vn/blueskypulse/backend/modules/watchlist/service/ClickHouseWatchlistDataSource.java) | `watchlist_minute/hour`; evidence từ `post_watchlist_checks` và `post_changes` | Đếm mention create, `ARRAY JOIN matches` theo watchlist; không nhầm với tổng số post có khớp trong counter. |
| [BR3](../backend/src/main/java/vn/blueskypulse/backend/modules/posts/service/ClickHouseTopPostsDataSource.java) | `post_interaction_*`, `post_interaction_by_hashtag_*`, `post_interaction_by_topic_*` | `sumMergeIf` cho bốn loại và score theo trọng số đúng; giữ self-engagement. Lookup preview có đánh đổi ở B.1. |
| [BR4](../backend/src/main/java/vn/blueskypulse/backend/modules/languages/service/ClickHouseLanguageDataSource.java) | `language_*`, `language_topic_*`, `language_hashtag_*` | Distinct dùng `uniqExactMerge` trên toàn cửa sổ; tỷ lệ tính sau khi merge, mẫu số là active posts; Top hashtag theo topic trả unsupported. Miền mã ngôn ngữ còn lệch ở B.3. |
| [BR5](../backend/src/main/java/vn/blueskypulse/backend/modules/activityhours/service/ClickHouseActivityHourDataSource.java) | `language_hour` hoặc kết hợp rollup post/interaction của nhãn | Không cộng chéo topic/hashtag để suy toàn tập; giữ coverage unknown. `ActivityHourQuery` chấp nhận 7–56 ngày, biên căn giờ. |
| [BR6](../backend/src/main/java/vn/blueskypulse/backend/modules/authors/service/ClickHouseAuthorDataSource.java) | `author_topic_minute/hour` | `sumMerge`/`uniqExactMerge`, lọc topic/tác giả và cửa sổ đúng; loại self ở MV 007, không chia interaction cho new posts để tự tạo chỉ số trung bình. |
| [Catalogue](../backend/src/main/java/vn/blueskypulse/backend/modules/catalogue/repository/CatalogueRepository.java) | `tracked_hashtags`, `topic_dictionary`, `watchlist_dictionary` | Đọc/ghi đúng schema PostgreSQL hiện tại; hashtag chỉ có enabled, không dùng activation interval. LiveLabels kết hợp nhãn cấu hình và nhãn từng có dữ liệu. |

BR1–BR4/BR6 chọn bảng giờ khi biên căn giờ, dùng bảng phút cho cửa sổ còn lại; API kiểm tra biên căn phút. Timestamp tham số và kết quả được xử lý theo UTC. Các query khai báo cột rõ ràng, không phụ thuộc vị trí lưu vật lý của các dòng.

## D. Phạm vi kiểm chứng

Đã đọc adapter, parser cửa sổ, catalogue, migration, query SQL và các quy tắc trong 03/04. Kiểm thử processing được ghi riêng trong README, gồm dữ liệu Spark/Kafka giả lập và database test; không coi đó là kiểm thử runtime của Java backend, API hoặc UI. Chưa chạy benchmark preview hoặc workflow counter bên app.
