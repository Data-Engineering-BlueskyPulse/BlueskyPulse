# Tài Liệu Thiết Kế BlueskyPulse — Đánh giá visualization

**Phiên bản:** 1.3.0

**Ngày cập nhật:** 2026-11-02

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Đánh giá thiết kế và đề xuất bổ sung; chưa triển khai API, giao diện hay cấu hình hashtag.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Căn cứ và phạm vi đánh giá](#a-căn-cứ-và-phạm-vi-đánh-giá)
- [B. Bảng đánh giá visualization BR1–BR6](#b-bảng-đánh-giá-visualization-br1br6)
  - [B.1. Distinct đã được thiết kế ở đâu?](#b1-distinct-đã-được-thiết-kế-ở-đâu)
  - [B.2. BR4 có nên lọc topic?](#b2-br4-có-nên-lọc-topic)
- [C. Phần người dùng kiểm soát](#c-phần-người-dùng-kiểm-soát)
- [D. Đề xuất quản lý hashtag theo dõi](#d-đề-xuất-quản-lý-hashtag-theo-dõi)
- [E. Tính năng giao diện và thứ tự điều chỉnh](#e-tính-năng-giao-diện-và-thứ-tự-điều-chỉnh)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.3.0 | 2026-11-02 | Nhóm BlueskyPulse | Chốt Bronze nguyên bản, khớp topic từ hashtag đầy đủ rồi lọc hashtag trước Silver; chỉ theo dõi mới từ thời điểm hiệu lực, không tính lại lịch sử. |
| 1.2.0 | 2026-11-02 | Nhóm BlueskyPulse | Cập nhật BR4: 03/04 và visualization đã thiết kế lọc một topic; còn triển khai runtime/API/UI và xử lý lịch sử. |
| 1.1.0 | 2026-11-02 | Nhóm BlueskyPulse | Thêm kết luận hành động cho từng BR, đối chiếu distinct và đề xuất lọc topic cho BR4; đồng bộ tỷ lệ unknown với 04. |
| 1.0.0 | 2026-11-02 | Nhóm BlueskyPulse | Đánh giá BR1–BR6 theo create-only; ghi nhận phần cần sửa trong visualization; phân biệt cấu hình xử lý và xem; đề xuất danh sách hashtag theo dõi. |

## A. Căn cứ và phạm vi đánh giá

Đối chiếu [visualization](visualization.md), [01](01_overview_vi.md), [02](02_ingestion_vi.md), [03](03_processing_vi.md), [04](04_serving_vi.md), [nghiệp vụ](blueskypulse_business_data_vi.md) và [processing hiện tại](../processing/README.md). Khi tài liệu nghiệp vụ còn yêu cầu trừ tương tác hoặc bỏ bài bị xóa, bỏ qua các yêu cầu đó trong lần đánh giá này theo phạm vi đã chốt; không sửa tài liệu nghiệp vụ.

- Collector nhận sự kiện từ nguồn, lọc operation phía client và chỉ publish create sang Kafka nghiệp vụ. Không giả định nguồn hỗ trợ lọc operation phía server. Processing chỉ tính phát sinh mới của post/like/repost và quan hệ reply/quote từ post-create; không xử lý update/delete hoặc rút đóng góp.
- `event_time = record.createdAt` của hoạt động nguồn, UTC; reply/quote dùng giờ tạo post chứa quan hệ. Không dùng giờ tạo bài đích, `payload.time`, giờ nhận hay giờ enrichment làm giờ phát sinh tương tác.
- Collector có backfill để chuẩn bị dữ liệu quá khứ cho demo. Không xem việc có lịch sử là trở ngại mặc định. Khi nạp lịch sử vẫn cần đối soát khoảng đã nạp, metadata đã hoàn tất và phần giao live/backfill; dữ liệu quá khứ không tự chứng minh mọi bucket đã đầy đủ.
- Hashtag theo dõi: Bronze giữ raw nguyên bản; processing xét topic bằng text/hashtag đầy đủ rồi lọc hashtag trước khi ghi Silver. Thêm hashtag chỉ tính mới từ thời điểm hiệu lực, không đọc lại lịch sử để bổ sung hashtag đó.
- Các con số là hoạt động create trong dữ liệu đã thu thập, gồm lịch sử đã nạp. Backfill không biến số đó thành trạng thái bài/tương tác hiện còn tồn tại; không yêu cầu bổ sung xử lý xóa cho demo.
- Tài liệu 03/04 đã được chỉnh create-only và bổ sung thiết kế BR4 theo topic. Thay đổi BR4 trong `visualization.md` đã được hoàn tác theo yêu cầu review-only; người phụ trách visualization cần cập nhật thiết kế. Chưa sửa runtime.

Hiện runtime đã có Bronze Parquet và Silver `post_changes` trong ClickHouse. `topic_ids` đang rỗng vì dictionary chưa triển khai; chưa có rollup, watchlist, enrichment tương tác, API phân tích hay dashboard hoàn chỉnh. Vì vậy, “phù hợp” bên dưới đánh giá khả năng đáp ứng của thiết kế 03/04, không khẳng định nguồn dữ liệu BR đã chạy được.

## B. Bảng đánh giá visualization BR1–BR6

| BR | Các thông tin visualization sử dụng | Đánh giá trả lời được câu hỏi gì | Đánh giá cần thay đổi | Kết luận cần thay đổi |
|---|---|---|---|---|
| **BR1 — Hashtag và topic** | `tag_minute/hour`, `topic_minute/hour`: nhãn, bucket, số post-create; line chart diễn biến, bar Top N và tổng bài theo nhãn. Topic do dictionary gán; hashtag từ bài. | Nhãn nào có nhiều bài mới trong cửa sổ? Lượng bài của một nhãn thay đổi thế nào? Thiết kế phù hợp để thống kê hoạt động. Tổng bài cao chưa chứng minh tăng đột biến. | **Giữ bộ chart.** Bổ sung baseline, hệ số tăng và distinct tác giả nếu cần hoàn thành nghiệp vụ trending; distinct tác giả chưa có trong rollup. Thêm quản lý hashtag theo dõi, chỉ tính từ thời điểm hiệu lực; trước đó là chưa theo dõi, không phải 0. Baseline chỉ dùng khoảng đã theo dõi và đủ dữ liệu; nhãn mới chưa đủ baseline thì chưa kết luận tăng đột biến. Danh sách bài phải khớp snapshot nhãn và cửa sổ đã tính. MVP có thể làm hashtag trước dictionary topic. | **Visualization:** thêm baseline/hệ số tăng vào chart hoặc ghi rõ chỉ thống kê lượng bài; thêm quản lý hashtag và danh sách bài căn cứ. **04:** thêm state distinct tác giả cho `tag_*`/`topic_*`, MV và query nếu triển khai trending. **Processing/API:** triển khai dictionary, danh sách hashtag theo dõi và dữ liệu baseline. |
| **BR2 — Watchlist/mention** | `watchlist_minute/hour`: watchlist, bucket, số mention mới từ post-create khớp; một post khớp nhiều keyword của cùng watchlist chỉ đếm một lần. | Thương hiệu có bao nhiêu bài mới nhắc đến trong cửa sổ? Giờ/phút nào có nhiều mention? Sau khi đổi ngữ nghĩa, phù hợp với create-only. | **Thay cột delta bằng cột/đường số mention mới; KPI là tổng mention trong cửa sổ.** Bỏ lượt rút, mention còn hiệu lực, số dư đầu kỳ và đường số dư. Ví dụ Spark mục C.2 phải thành 2 + 2 = 4, bỏ tác động update P2. Dùng contract mới của 04/C. Cảnh báo cần baseline, ngưỡng, khoảng nghỉ và cơ chế phát/lưu; tương tác của bài khớp và evidence cần query bổ sung. Thêm CRUD watchlist. | **Visualization mục C.2/5:** bỏ delta âm, số dư và ví dụ update; thay bằng mention mới/bucket và tổng trong cửa sổ. **Processing/API:** triển khai khớp watchlist theo 03/C và query 04/C đã sửa. **UI:** thêm quản lý watchlist; cảnh báo triển khai sau baseline/worker. |
| **BR3 — Top bài** | Rollup theo bài hoặc một hashtag/topic; likes, reposts, replies, quotes, score theo trọng số; preview, tác giả và liên kết từ metadata. | Bài nào nhận nhiều tương tác mới nhất trong cửa sổ, kể cả bài đăng trước cửa sổ? Loại tương tác nào tạo nên điểm? Phù hợp; BR3 tính self-engagement. | **Giữ chart và score.** Không coi bỏ qua delete là thiếu sót. Không bật lọc ngôn ngữ hay giao nhiều chiều khi rollup chưa hỗ trợ. Giữ event_time gốc khi bổ sung metadata; phân biệt nhóm chờ với lỗi preview. Nhánh hashtag dùng `subject_hashtags` đã lọc theo cấu hình và thời điểm hiệu lực; không tính lại tương tác quá khứ cho hashtag mới. Bài cũ vẫn được xếp hạng nếu có tương tác mới hợp lệ sau khi theo dõi. | **Visualization:** thêm chọn hashtag theo dõi và trạng thái chờ metadata; giữ score/4 số đếm. **Backend:** query ranking/diễn biến, lấy preview theo batch và fallback URI/DID. **04:** giữ schema ranking hiện tại; chưa bật lọc ngôn ngữ/giao nhiều chiều. |
| **BR4 — Ngôn ngữ** | `language_minute/hour`, `language_topic_minute/hour`, `language_hashtag_minute/hour`: bài mới, distinct bài có hoạt động, tác giả, tương tác, bài nhận reply/quote; tỷ lệ và Top hashtag. | Nhóm ngôn ngữ nào có nhiều bài/hoạt động/tương tác? Trung bình tương tác trên bài có hoạt động và tỷ lệ phản hồi là bao nhiêu? Phù hợp với 04; không suy ngôn ngữ người bấm like hoặc quốc gia. | **Giữ chart và mẫu số.** Merge distinct cả cửa sổ rồi tính tỷ lệ. Dùng tỷ lệ unknown đã chốt trong 04: số bài có hoạt động thuộc unknown / tổng bài có hoạt động trước khi ẩn unknown; mẫu số 0 trả null. Thiết kế lọc một topic đã có trong 03/04; visualization còn cần người phụ trách cập nhật, xem B.2. Top hashtag theo ngôn ngữ chỉ gồm hashtag được theo dõi từ mốc hiệu lực; các KPI ngôn ngữ vẫn tính toàn bộ bài hợp lệ. | **Docs đã cập nhật:** 04/E có rollup/MV/query theo topic. **Visualization:** còn cần bổ sung bộ lọc mục 7; thay đổi trực tiếp trước đó đã được hoàn tác. **Còn triển khai:** dictionary/enrichment, migration, API và UI; xây lại nhánh lịch sử. Tỷ lệ unknown theo bài có hoạt động. **API:** trả toàn bộ KPI theo cùng topic. **Top hashtag:** khi lọc topic, tạm ẩn và ghi chưa hỗ trợ; muốn bật phải bổ sung nguồn topic–ngôn ngữ–hashtag. |
| **BR5 — Khung giờ** | Dùng lại dữ liệu giờ BR1/3/4 theo phạm vi; thứ, giờ địa phương, tổng bài mới/tương tác, `covered_occurrences`, trung bình mỗi lần quan sát đủ; heatmap 7 × 24. | Khung thứ–giờ nào thường có nhiều hoạt động trong lịch sử đã nạp? Phù hợp, không chứng minh giờ đăng đem lại hiệu quả tốt nhất. Backfill cung cấp lịch sử cho demo. | **Giữ heatmap, không thêm bảng/MV riêng.** Đối soát tối thiểu 7 ngày và coverage của tập backfill/live thực dùng, không suy độ đầy đủ từ số dòng rollup. Giữ 0 khác null; không lấy Top N bài làm nguồn. Hiển thị số lần đủ dữ liệu và thời gian bắt đầu theo dõi hashtag; loại thời gian trước khi theo dõi khỏi coverage; hashtag mới chưa đủ 7 ngày thì chưa xếp hạng heatmap chính thức. | **Visualization:** giữ heatmap; thêm số lần quan sát đủ, khoảng lịch sử đã tính và trạng thái null/partial. **Backend:** triển khai query giờ từ nguồn sẵn có, đối soát coverage và tính thứ–giờ theo timezone. **04:** không thêm bảng/MV BR5. |
| **BR6 — Tác giả/topic** | `author_topic_minute/hour`: tác giả, bài mới, tương tác nhận được, distinct DID tương tác; bar Top N, bảng và chuỗi thời gian; loại self-engagement. | Trong topic đã chọn, ai đăng nhiều, nhận nhiều tương tác mới và thu hút nhiều DID tương tác khác nhau? Phù hợp để lập danh sách tác giả cần xem xét. | **Giữ ba chỉ số.** Topic phải được xét bằng hashtag đầy đủ, không dùng mảng hashtag đã lọc của Silver để phân loại lại. Không chia tương tác mới cho bài mới để gọi là trung bình mỗi bài. Nếu cần chỉ số đó phải chốt tập bài làm mẫu số và bổ sung dữ liệu. Thêm query bài làm căn cứ khi mở tác giả; hiển thị rule topic áp dụng và fallback DID khi thiếu tên. | **Visualization:** giữ ba chỉ số; thêm mở danh sách bài của tác giả trong topic/cửa sổ và fallback DID. **Backend:** bổ sung query bài căn cứ và metadata tác giả. **04:** giữ rollup hiện tại; chưa thêm KPI trung bình mỗi bài khi chưa chốt mẫu số. |

**Các điều chỉnh chung trong `visualization.md`:** sửa A.1/A.2/A.3 và mục 1 về nguồn thời gian sang `record.createdAt`; mẫu quan sát chỉ được gán bucket sau khi kiểm tra timestamp record. Cập nhật hiện trạng processing, Bronze Parquet/Silver ClickHouse và lộ trình; bỏ phụ thuộc Bronze JSONL của PR cũ. Bổ sung contract response: đơn vị, bộ lọc đã áp dụng, biên `[from,to)`, múi giờ, trạng thái thiếu dữ liệu, tiến độ xử lý và snapshot cấu hình. Những liên kết tệp quan sát không tồn tại phải được sửa hoặc bỏ tuyên bố đã có bằng chứng tại đó.

### B.1. Distinct đã được thiết kế ở đâu?

**Đã có thiết kế distinct, nhưng không phải mọi BR đều có.** Nguồn đối chiếu là các schema/MV/query trong [04](04_serving_vi.md), chưa phải runtime đã triển khai.

| BR / chỉ số | Đã thiết kế? | Field và cách tính | Cần thay đổi gì? |
|---|---|---|---|
| BR1 — số tác giả khác nhau theo hashtag/topic | **Chưa.** `tag_*`/`topic_*` hiện chỉ có state tổng số bài. | Có `author_did` ở `post_changes`, nhưng chưa có state distinct trong rollup. | Nếu làm trending có điều kiện số tác giả, thêm `author_count_state` kiểu `AggregateFunction(uniqExact, String)` vào cả bảng phút/giờ của hai nhánh; MV phút dùng `uniqExactState(author_did)`, MV giờ dùng `uniqExactMergeState`, query dùng `uniqExactMerge`. |
| BR4 — bài có hoạt động | **Có**, 04/E. | `active_post_count_state`: distinct `record_uri` ở nhánh bài và `subject_uri` ở nhánh tương tác. | Giữ thiết kế; khi thêm topic phải giữ state này theo grain topic–ngôn ngữ–bucket. |
| BR4 — tác giả có hoạt động | **Có**, 04/E. | `author_count_state`: distinct `author_did` hoặc `subject_author_did`; không phải actor bấm like. | Giữ thiết kế và merge trên cả cửa sổ. |
| BR4 — bài nhận phản hồi | **Có**, 04/E. | `responded_post_count_state`: distinct bài nhận ít nhất một reply/quote. `language_hashtag_*` cũng giữ distinct bài có hoạt động theo hashtag/ngôn ngữ. | Giữ thiết kế, tính tỷ lệ sau khi merge; không cộng distinct từng bucket. |
| BR6 — tài khoản tương tác khác nhau | **Có**, 04/G. | `engager_count_state`: distinct `actor_did` theo topic/tác giả nhận, đã loại self; query trả `distinct_engagers`. | Giữ thiết kế và merge trên cả cửa sổ. |

Ví dụ một tác giả xuất hiện ở phút 09:00 và 09:01: distinct cả cửa sổ là 1, không phải 1 + 1 = 2. Đây là lý do giữ state để merge. Distinct URI/DID không thay thế dedup event: replay một like vẫn có thể tăng state tổng tương tác dù số DID khác nhau không đổi.

### B.2. BR4 có nên lọc topic?

**Đã chốt và cập nhật thiết kế:** BR4 cho chọn toàn tập hoặc một topic để so sánh ngôn ngữ trong cùng chủ đề. [03](03_processing_vi.md) làm rõ cách dùng `topic_ids`/`subject_topic_ids`; [04/E](04_serving_vi.md) có DDL `language_topic_minute/hour`, ba MV, query so sánh/diễn biến và contract backend/UI; [visualization mục 7](visualization.md) còn cần người phụ trách cập nhật bộ lọc và phạm vi KPI; sửa trực tiếp trước đó đã hoàn tác.

- Toàn tập vẫn đọc `language_*`, gồm cả bài không khớp topic; topic đọc `language_topic_*`. Không cộng topic để suy toàn tập.
- Topic/ngôn ngữ của tương tác lấy từ bài đích; mọi KPI và tỷ lệ unknown cùng áp dụng topic được chọn. Distinct merge trên cả cửa sổ.
- Top hashtag chỉ có ở toàn tập. Chọn topic thì ẩn chart, thông báo chưa hỗ trợ; API trả null kèm trạng thái rõ ràng.
- **Việc còn làm:** hiện thực dictionary/enrichment, migration/MV, API/UI và xử lý lại nhánh lịch sử có kiểm soát. Chưa thay đổi code hoặc chạy SQL nhánh topic trong lần cập nhật tài liệu này.

## C. Phần người dùng kiểm soát

| Nhóm | Hiện thiết kế có gì? | Người dùng thay đổi gì? | Tác động |
|---|---|---|---|
| Topic | 03/04 đã thiết kế; dictionary chưa có runtime. | Tạo/sửa topic, tên, keywords, hashtags dùng làm rule; bật/tắt áp dụng. | Processing gán `topic_ids`/`subject_topic_ids`. Hashtag trong rule topic không tự giới hạn toàn bộ hashtag được tổng hợp riêng. |
| Watchlist | 03/04 đã thiết kế; chưa có runtime. | Tạo/sửa watchlist, tên, từ/cụm từ, bật/tắt; cấu hình cảnh báo khi có worker. | Processing tạo kết quả khớp; backend/worker dùng ngưỡng để đánh giá cảnh báo. |
| Hashtag theo dõi | Chưa có danh mục độc lập. Hiện trích tất cả hashtag từ bài. | **Đề xuất mới:** thêm/bỏ theo dõi nhãn, bật/tắt, tìm nhãn, xem thời gian bắt đầu/dừng hiệu lực; không chọn tính lại lịch sử. | Lọc `hashtags`/`subject_hashtags` trước khi ghi Silver, giới hạn nhãn rollup; không bỏ post/tương tác và không ảnh hưởng topic. |
| Tùy chọn xem | Đã có trong visualization ở mức thiết kế. | Thời gian, bucket, timezone, Top N, nhãn, ngôn ngữ, chỉ số, trọng số BR3. | Query lại dữ liệu đã có; không tự thay dictionary hay tạo lại rollup. |
| Ngưỡng cảnh báo | Có yêu cầu, chưa triển khai đánh giá/phát cảnh báo. | Baseline, cửa sổ, ngưỡng, khoảng nghỉ. | Cấu hình worker, không phải bộ lọc ingestion hoặc bước chuẩn hóa post. |

Người dùng không nhập trực tiếp `event_time`, tác giả hay các số đếm nguồn. Backend xác thực cấu hình rồi lưu PostgreSQL; processing lấy một snapshot cấu hình cho mỗi đợt. Tạo cấu hình trong UI không đồng nghĩa job đã áp dụng xong; giao diện cần phân biệt “đã lưu” và “đã áp dụng”, kèm mốc hiệu lực; hashtag không có bước tính lại lịch sử.

## D. Đề xuất quản lý hashtag theo dõi

### D.1. Giữ Bronze nguyên bản, lọc hashtag trước Silver

Đã chốt danh sách hashtag theo dõi dùng chung cho pipeline demo, lưu cấu hình trong PostgreSQL. Người dùng thêm/bật/tắt nhãn qua backend. Chuẩn hóa nhãn nhập: bỏ dấu `#` đầu, Unicode NFC, chữ thường, loại trùng, từ chối nhãn rỗng. Không tự gán hashtag cấu hình vào bài không chứa nhãn đó.

Thứ tự xử lý cần được ghi rõ trong thiết kế và code:

1. Lưu raw vào Bronze nguyên bản, không xóa hoặc sửa hashtag trong raw.
2. Trích và chuẩn hóa **đầy đủ** hashtag của post hoặc metadata bài đích vào bộ nhớ; giữ text đầy đủ để khớp rule.
3. Khớp `topic_dictionary` bằng text và hashtag đầy đủ để tạo `topic_ids`/`subject_topic_ids`. Tuyệt đối không lấy mảng hashtag đã lọc theo danh sách theo dõi để xét topic. Watchlist cũng giữ cách khớp nội dung vốn có.
4. Lấy giao giữa hashtag đầy đủ và danh sách theo dõi hợp lệ cho sự kiện; ghi kết quả vào `post_changes.hashtags` hoặc `interaction_changes.subject_hashtags` trong Silver ClickHouse.
5. MV dùng chính mảng Silver đã lọc cho BR1 `tag_*`, BR3 `post_interaction_by_hashtag_*`, BR4 `language_hashtag_*`; BR5 hashtag dùng lại các nguồn đó.

Ví dụ bài chứa `spark`, `dataengineering`, `randomtag`; chỉ theo dõi `dataengineering`, còn topic Spark khớp bằng hashtag `spark`: Bronze giữ ba nhãn; processing vẫn gắn topic Spark; Silver chỉ giữ `hashtags=["dataengineering"]`. Bài vẫn được tính trong topic Spark và nhóm ngôn ngữ. Danh sách hashtag theo dõi không giới hạn rule hashtag của topic.

Không loại cả post/tương tác chỉ vì mảng hashtag sau lọc rỗng. BR3 toàn tập, các KPI ngôn ngữ của BR4, topic và watchlist vẫn sử dụng dữ liệu hợp lệ theo phạm vi riêng. Top N trên UI chỉ giới hạn kết quả hiển thị, không thay thế bước lọc này.

**Thay đổi kỹ thuật cần thiết, chưa triển khai:** đọc snapshot cấu hình theo đợt và ghi nhận thời điểm hiệu lực; thay ngữ nghĩa `hashtags`/`subject_hashtags` trong Silver thành nhãn theo dõi. Không cần thêm mảng hashtag dẫn xuất riêng chỉ để lọc trước MV. Cần cập nhật mô tả field trong 03/04 và triển khai chuẩn hóa tương ứng; không giả định code hiện tại đã lọc vì hiện vẫn giữ full hashtag. MV không tự đọc PostgreSQL.

**Metadata/caching:** không dùng snapshot Silver đã mất hashtag để khớp lại topic hoặc làm nguồn hashtag đầy đủ cho tương tác tương lai. Cần giữ nguồn đầy đủ ở Bronze/raw L4 hoặc cache metadata phù hợp trước lọc. Topic của bài đích tuân thủ quy tắc snapshot nhất quán của 03; thay đổi danh sách hashtag theo dõi không tự đổi topic. Khi một bài cũ nhận tương tác mới, lọc hashtag cho tương tác đó từ metadata đầy đủ theo cấu hình hiệu lực của sự kiện tương tác, không sao chép mảng đã lọc lúc bài được tạo.

### D.2. Chỉ theo dõi mới từ thời điểm hiệu lực

- Thêm/bật một hashtag bắt đầu một khoảng theo dõi mới; UI hiển thị mốc đã được processing áp dụng. Không cung cấp tùy chọn đọc lại Bronze/Silver để tính hashtag đó cho quá khứ.
- Giữ `event_time` làm giờ thống kê. Để không cộng lịch sử trước khi theo dõi, chỉ đóng góp nhánh hashtag khi event_time thuộc khoảng hiệu lực tương ứng; ghi nhận mốc áp dụng và phiên bản snapshot để retry không tùy tiện đổi kết quả theo cấu hình mới. Thiết kế runtime cần cụ thể hóa việc lưu/khôi phục snapshot theo batch.
- Ví dụ theo dõi `spark` từ 10:00: post lúc 09:00 không được bổ sung vào BR1; like lúc 10:05 tới bài cũ chứa spark có thể vào BR3 hashtag nếu metadata đầy đủ. Event lúc 09:55 đến muộn lúc 10:10 không được đưa vào nhánh spark mới theo dõi. Các nhánh toàn tập/topic vẫn theo quy tắc riêng.
- Backfill của collector vẫn tồn tại để phục vụ demo; nó không tự mở rộng lịch sử của hashtag mới về trước mốc theo dõi. Không tự ghi thêm các đóng góp cũ vào rollup hashtag.
- Tắt theo dõi kết thúc khoảng hiệu lực; giữ số liệu đã có. Bật lại mở khoảng mới, không bù khoảng ngừng theo dõi. Thời gian trước/sau hoặc giữa các khoảng theo dõi là chưa theo dõi, không phải 0 hoạt động.
- BR1 chỉ tính baseline trên các khoảng đã theo dõi và đủ dữ liệu; thiếu baseline thì hiện chưa đủ cơ sở phát hiện tăng đột biến. BR5 chỉ dùng giờ hợp lệ để tính covered_occurrences; chưa đủ khoảng quan sát tối thiểu 7 ngày thì không chạy xếp hạng chính thức.
- Chính sách không tính lại lịch sử này áp dụng cho **hashtag theo dõi**. Không tự thay đổi chính sách topic/watchlist hoặc yêu cầu giữ raw. Chưa thiết kế danh mục riêng từng người dùng hoặc mỗi người một bộ rollup vật lý.

## E. Tính năng giao diện và thứ tự điều chỉnh

### E.1. Màn hình quản lý cấu hình

| Màn hình | Chức năng cần có | Thông tin phản hồi |
|---|---|---|
| Topic | Danh sách, tạo/sửa, bật/tắt; keywords và hashtag rule; thử khớp một nội dung mẫu. | Rule/phiên bản đang áp dụng, thời điểm áp dụng; kết quả thử không ghi số liệu phân tích. |
| Watchlist | Danh sách, tạo/sửa, bật/tắt; thử khớp; quản lý cảnh báo khi chức năng đã sẵn sàng. | Watchlist áp dụng, quy tắc một bài/một mention; trạng thái cảnh báo. |
| Hashtag theo dõi | Thêm một hoặc nhiều nhãn, chuẩn hóa/loại trùng, tìm kiếm, bật/tắt; không có tùy chọn tính lại lịch sử. | Số nhãn đang bật, snapshot đã áp dụng, mốc bắt đầu/dừng theo dõi; phân biệt chưa theo dõi với 0 hoạt động. |
| Dashboard BR | Chỉ bật chiều lọc nguồn hỗ trợ; chọn các topic/watchlist/hashtag đã cấu hình; liên kết tới màn hình quản lý. | Cấu hình thực sự dùng cho kết quả, thời gian và trạng thái dữ liệu; tránh hiển thị “không có hoạt động” khi nhãn chưa được xử lý. |

Giao diện quản lý này là phần bổ sung cần có của ứng dụng visualization; lưu cấu hình đi qua backend tới PostgreSQL, không cho trình duyệt ghi trực tiếp Kafka/ClickHouse. Tắt một cấu hình không đồng nghĩa xóa dữ liệu lịch sử.

### E.2. Thứ tự thực hiện

1. Đồng bộ BR2 và nguồn `event_time` trong `visualization.md` với 03/04 đã sửa; cập nhật hiện trạng và các tham chiếu.
2. Bổ sung danh sách hashtag dùng chung và mốc hiệu lực; khớp topic bằng hashtag đầy đủ trước khi lọc mảng Silver. Hashtag mới chỉ tính từ mốc áp dụng, không xử lý lại lịch sử. Bổ sung quản lý topic/watchlist/hashtag trong thiết kế UI/API; chưa sửa runtime trong lần review này.
3. Hoàn thiện BR1 hashtag từ post Silver đến rollup/API/chart; đối soát bằng tập backfill có phạm vi rõ ràng. Làm topic khi dictionary sẵn sàng.
4. Bổ sung metadata tương tác và các BR3/4/6; BR2 đếm mention mới khi có watchlist. Làm BR5 khi tập lịch sử đủ điều kiện; thêm trending/cảnh báo sau khi chốt baseline.

**Giới hạn kiểm chứng:** đây là review tài liệu và đối chiếu source, không chạy ingestion/backfill, Spark, ClickHouse hay dashboard. Không tái xác nhận các kết quả test cũ ghi trong README.
