# Từ JSON Bluesky đến số liệu và biểu đồ BR1–BR6

Ngày cập nhật: 31/10/2026. Trạng thái: đã kiểm tra mẫu raw thực tế và thử lấy metadata một bài ngày 30/10; phần số liệu minh họa và dashboard vẫn là đề xuất, chưa phải pipeline phân tích đã triển khai.

**Ý tưởng của app:** đọc các sự kiện “ai đăng gì, ai tương tác với bài nào, lúc nào”, rồi gom chúng để người dùng biết chủ đề nào được bàn tới, bài/tác giả nào nhận tương tác và hoạt động tập trung vào khung giờ nào. Người dùng cuối xem câu trả lời cùng bài làm căn cứ; họ không cần đọc JSON.

Đọc theo thứ tự: **A** để hiểu dữ liệu thật; **B** để tự tính một ví dụ nhỏ; **C** để thấy số đó xuất hiện trên biểu đồ; các mục 1–12 mô tả cấu hình và giới hạn triển khai. Phần rà soát yêu cầu app nằm trong [business_requirements_review_vi.md](business_requirements_review_vi.md).

## A. Đã kiểm tra được gì từ dữ liệu thật?

### A.1. Một message là một sự kiện

Với JSON người dùng gửi, câu diễn giải là: **tài khoản `qbj…` tạo một lượt like tới bài `3myzpwikjms2t` của tác giả `jop…`, sự kiện được ghi nhận lúc 18:23:08 ngày 30/10/2026, giờ Việt Nam.** Các DID được rút gọn ở đây để dễ đọc; hệ thống phải giữ nguyên khi xử lý.

| Đường dẫn trong JSON | Đọc bằng ngôn ngữ nghiệp vụ | Dùng cho phân tích |
|---|---|---|
| `message.payload.collection = app.bsky.feed.like` | Đây là bản ghi like | Xác định loại tương tác |
| `message.payload.operation = create` | Vừa tạo lượt like | Một đóng góp mới, sau khi loại trùng |
| `message.payload.did` | Tài khoản thực hiện like | Đếm tài khoản tương tác; kiểm tra self-engagement |
| `message.payload.record.subject.uri` | Bài nhận like | Gom các tương tác của cùng bài, tìm tác giả và metadata bài |
| `message.payload.record.via.uri` | Tham chiếu một repost trung gian | Giữ ở raw; không sinh thêm repost từ tham chiếu này |
| `message.payload.time` | Mốc sự kiện nguồn | Chuẩn hóa thành `event_time` để gom thời gian theo thiết kế 03/04 |
| `message.payload.record.createdAt` | Giờ khai báo của bản ghi like | Không phải giờ tạo bài nhận like |
| `ingest.ingest_time` | Giờ collector tiếp nhận/publish | Theo dõi vận hành và độ trễ |
| `seq`, `rkey`, `cid`, `rev` | Vị trí/định danh/phiên bản | Phục vụ xử lý và truy vết, không phải số like hoặc điểm nổi bật |

`Subject` và `Via` là hai field riêng, `Via` là tùy chọn trong [kiểu FeedLike của SDK chính thức](https://github.com/bluesky-social/indigo/blob/main/api/bsky/feedlike.go). Với BR hiện tại, chỉ `subject.uri` là đích nhận lượt like. Mỗi create hợp lệ chỉ đóng góp một like; bản ghi repost có event riêng.

### A.2. Thử nối JSON của người dùng với bài đích

Ngày 30/10/2026 đã gọi `getPosts` với URI:

```text
at://did:plc:jopbwg76bwle56sjy44izuoa/app.bsky.feed.post/3myzpwikjms2t
```

Response trả về đúng một bài; kết quả kiểm tra được ghi trong [tệp quan sát mẫu](examples/visualization_observation_20261030.json).

| Dữ liệu lấy thêm | Giá trị quan sát được | Ý nghĩa |
|---|---|---|
| `author.did` | DID `jop…` trùng chủ thể trong URI bài | Tác giả nhận tương tác |
| `record.createdAt` | `2026-10-29T16:50:08.487Z` | Bài tạo lúc 23:50:08 ngày 29/10, giờ Việt Nam |
| `record.langs` | `["en"]` | Tương tác được xếp vào nhóm ngôn ngữ `en` của bài đích |
| Hashtag trong tags/facets | Không có trong snapshot trả về | Không tạo đóng góp hashtag cho lượt like này |
| Text | Có, dài 55 ký tự | Có thể hiển thị bài và dùng để khớp topic/watchlist |
| Topic của dự án | Chưa xác định | Cần bộ rule ứng dụng; API không trả `topic_ids` của BlueskyPulse |

Vậy lượt like này có thể làm **BR3 của bài đó tăng 1** và **BR4 của ngôn ngữ `en` tăng 1 tương tác** trong cửa sổ ngày 30/10. Nó không làm số bài mới ngày 30/10 tăng. Nếu khớp topic thì BR6 ghi nhận tương tác cho tác giả `jop…`; không xếp người bấm like vào bảng “tác giả nhận tương tác”.

Đây là snapshot API tại lần kiểm tra, không chứng minh metadata tại mọi thời điểm quá khứ giống hệt. Các counter API như `likeCount` là số ở snapshot; không thay cho số event trong cửa sổ phân tích.

### A.3. Mẫu 1.000 message trong Kafka local

Đã đọc tối đa 1.000 message từ `bsky.raw.jetstream.live` bằng consumer với `--from-beginning`. Mẫu lấy theo thứ tự consumer nhận từ nhiều partition; **không phải mẫu ngẫu nhiên hoặc toàn bộ event của một khoảng thời gian**. Các mốc nguồn trong mẫu nằm từ `11:23:08.439403Z` tới `11:23:26.331237Z` ngày 30/10. Không dùng 1.000 chia cho khoảng này để suy tốc độ toàn mạng.

| Collection | Create | Delete | Tổng |
|---|---:|---:|---:|
| Post | 109 | 6 | 115 |
| Like | 773 | 12 | 785 |
| Repost | 99 | 1 | 100 |
| **Tổng** | **981** | **19** | **1.000** |

- Trong 109 post-create có 51 bài chứa `reply`, 7 bài có embed record cần kiểm tra đích trước khi coi là quote, và 5 bài có hashtag trong tags/facets. Các nhóm này có thể giao nhau; không cộng thành tổng bài.
- 872 like/repost-create tham chiếu 796 URI đích khác nhau; chỉ 1 URI có post-create trong cùng mẫu. Điều này cho thấy **cần tra metadata ngoài mẫu đang đọc**, không chứng minh 795 bài còn lại thiếu trong toàn bộ dữ liệu đã thu thập.
- 138 like/repost-create có `via`; số đó vẫn nằm trong 872 tương tác, không phải 138 tương tác bổ sung.
- 10 post-create không có danh sách ngôn ngữ hoặc danh sách rỗng → `unknown` theo contract. Các mã như `ja-JP`, `en-US` cần chuẩn hóa như file 03.
- Mẫu có 1.000 giá trị `seq` khác nhau; điều đó không chứng minh hệ thống hết trùng khi reconnect/backfill.

Kết quả đo, cách lấy mẫu và hash của file raw được lưu trong [JSON quan sát](examples/visualization_observation_20261030.json). File này chỉ giữ thống kê và cấu trúc field; không lưu lại toàn bộ nội dung bài. Không có số thống kê nào ở mục B/C bên dưới được suy ra từ mẫu 1.000 message này.

### A.4. Vì sao cùng một post có thể tạo hai chỉ số?

```mermaid
flowchart TD
    R["JSON: D tạo bài P4 để reply P1"] --> P["Bài mới P4 của D"]
    R --> I["Reply từ D tới P1"]
    P --> T["Dùng topic và ngôn ngữ của P4"]
    I --> M["Tra metadata bài đích P1"]
    M --> S["Dùng topic, ngôn ngữ và tác giả của P1"]
    T --> C1["Biểu đồ bài mới: tăng 1"]
    S --> C2["Biểu đồ tương tác nhận được: P1 tăng 1 reply"]
```

Một message nguồn có thể cung cấp thông tin cho nhiều góc nhìn. Khi đọc chart, phải biết nó đếm **bài**, **lượt tương tác**, **tài khoản khác nhau** hay **mention**. Số message Kafka không thay thế được các chỉ số này. `sync` là thông tin điều khiển, không đếm như bài hoặc tương tác.

## B. Ví dụ nhỏ: đọc được số liệu mà không cần đọc JSON

**Toàn bộ dữ liệu B/C là giả lập để giải thích phép tính**, không phải bài/tài khoản thực tế. Chọn cửa sổ `[09:00, 11:00)` ngày 30/10 theo `Asia/Ho_Chi_Minh`; giả định thu thập đủ, đã loại trùng, metadata và rule nhất quán. Backend đổi biên sang UTC khi query.

### B.1. Các bài sau khi chuẩn hóa

Rule minh họa: topic `data_engineering` khớp từ Spark/Kafka hoặc hashtag `dataengineering`; topic `sports` khớp football. Watchlist `Spark` khớp từ Spark. Đây là cấu hình của app, không phải field Bluesky tự cung cấp.

| Bài | Tác giả | Giờ tạo | Nội dung minh họa | Ngôn ngữ | Hashtag | Topic | Vai trò |
|---|---|---|---|---|---|---|---|
| P0 | A | Ngày trước | Kỹ thuật dữ liệu với Kafka | vi | dataengineering | data_engineering | Bài cũ, biết metadata; không có post-create trong cửa sổ |
| P1 | A | 09:00 | Học Spark #DataEngineering | vi | dataengineering | data_engineering | Post mới |
| P2 | B | 09:10 | Spark cơ bản #DataEngineering | vi | dataengineering | data_engineering | Post mới |
| P3 | C | 10:00 | Football today #football | en | football | sports | Post mới |
| P4 | D | 10:10 | Mình cũng dùng Spark | vi | Không có | data_engineering | Post mới, reply trực tiếp P1 |
| P5 | E | 10:40 | Spark is interesting #DataEngineering | en | dataengineering | data_engineering | Post mới, quote P1 |

Để dễ tính, giờ tạo và `event_time` của post-create trong ví dụ trùng nhau. Ngôn ngữ theo khai báo của record; ứng dụng hiện không có mô hình tự nhận diện ngôn ngữ. Hashtag ở bảng là nhãn đã trích từ tags/facets, không bắt buộc xuất hiện trong đoạn text rút gọn.

Một post-create của P1 có phần nghiệp vụ **rút gọn** như sau:

```json
{
  "collection": "app.bsky.feed.post",
  "operation": "create",
  "did": "<A>",
  "rkey": "<P1>",
  "time": "2026-10-30T02:00:00Z",
  "record": {
    "text": "Học Spark #DataEngineering",
    "langs": ["vi"],
    "tags": ["DataEngineering"],
    "createdAt": "2026-10-30T02:00:00Z"
  }
}
```

Processing đổi hashtag về `dataengineering`, khớp rule để gắn topic, rồi phát một dòng bài mới. Đây là trích đoạn minh họa, không phải nguyên envelope Kafka để nạp lại.

### B.2. Các tương tác được nhận diện

| Giờ sự kiện | Người thực hiện | Loại | Bài nhận | Cách xuất hiện trong JSON |
|---|---|---|---|---|
| 09:05 | B | Like | P1 | Like-create, `record.subject.uri = P1` |
| 09:06 | C | Like | P1 | Like-create, `record.subject.uri = P1` |
| 09:20 | C | Repost | P1 | Repost-create, `record.subject.uri = P1` |
| 10:10 | D | Reply | P1 | Post-create P4, `record.reply.parent.uri = P1` |
| 10:20 | C | Like | P2 | Like-create, `record.subject.uri = P2` |
| 10:30 | C | Like | P0 | Like-create; tra metadata bài cũ P0 |
| 10:40 | E | Quote | P1 | Post-create P5, URI post đích trong embed quote |
| 10:45 | A | Like | P1 | Like-create của chính tác giả bài |

P4 đóng góp **1 bài mới của D** và **1 reply nhận được của P1**. P5 tương tự với quote. Hai vai trò này phục vụ hai chỉ số khác nhau; không gọi tổng 5 bài + 8 tương tác là 13 message nguồn, vì reply/quote được trích từ chính message post. Không cộng `reply.root` thành reply thứ hai. Một bài có thể vừa reply vừa quote; xử lý từng quan hệ, đồng thời vẫn chỉ có một post-create. Cấu trúc reply/embed đối chiếu [03/B](03_processing_vi.md#b-l1l2-và-l4--tương-tác-có-metadata-bài-đích).

Thêm một event update lúc **10:50**: P2 đổi text thành “Hôm nay trời đẹp”, bỏ hashtag và không còn khớp Spark. Với thiết kế 04, nó không rút số post-create BR1 hoặc like BR3. Riêng BR2 cần phát `-1` mention Spark, sau khi đồng bộ contract xử lý.

## C. Từ ví dụ thành biểu đồ của từng BR

### C.1. BR1 — Chủ đề nào có nhiều bài mới?

Nhóm các post-create theo `topic_ids` và giờ. P0 là bài cũ nên không được tính.

| Giờ | Data Engineering | Sports |
|---|---:|---:|
| 09:00–10:00 | 2 (P1, P2) | 0 |
| 10:00–11:00 | 2 (P4, P5) | 1 (P3) |

**Line chart:** trục X là hai giờ, trục Y là số bài mới, mỗi topic một đường. **Bar ngang Top topic:** Data Engineering = 4, Sports = 1. Nếu chọn hashtag `dataengineering` thì hai giờ là 2 và 1, vì P4 thuộc topic nhưng không có hashtag.

Người dùng biết chủ đề nào được bàn tới nhiều, bấm vào một điểm để xem bài làm căn cứ khi đã có query chi tiết. Đường này đo số bài, chưa phải “trend tăng đột biến”; ví dụ Data Engineering giữ nguyên 2 → 2.

### C.2. BR2 — Có bao nhiêu bài đang nhắc Spark?

Chỉ xét watchlist Spark. Trong ví dụ, số dư trước 09:00 đã biết là 0; P0 không khớp Spark.

| Giờ | Lượt thêm mention | Lượt rút | Delta ròng | Mention còn hiệu lực cuối giờ |
|---|---:|---:|---:|---:|
| 09:00–10:00 | 2 (P1, P2) | 0 | +2 | 2 |
| 10:00–11:00 | 2 (P4, P5) | 1 (P2 sửa) | +1 | 3 |

**Chart hiện đủ contract để thiết kế:** cột delta ở +2, +1 và đường bậc thang hiện hành tới 3. Hai cột lượt thêm/rút trong bảng trên dùng để giải thích; rollup hiện chỉ giữ delta, chưa cung cấp riêng hai số này. Muốn cảnh báo số lượt thêm tăng mạnh phải bổ sung chúng và baseline.

Người dùng kiểm tra khối lượng nhắc tới thay đổi và mở bài liên quan. Không suy ra “tích cực/tiêu cực” từ việc có keyword Spark; hiện chưa có sentiment. BR2 vẫn cần sửa contract 03 trước khi chạy đúng với update/delete.

### C.3. BR3 — Bài nào nhận nhiều tương tác?

Gom tương tác theo URI bài đích; mặc định các trọng số bằng 1.

| Bài | Like | Repost | Reply | Quote | Score |
|---|---:|---:|---:|---:|---:|
| P1 | 3 | 1 | 1 | 1 | 6 |
| P0 | 1 | 0 | 0 | 0 | 1 |
| P2 | 1 | 0 | 0 | 0 | 1 |

**Bar ngang:** X = score, Y = bài. **Stacked bar bổ trợ:** chia P1 thành 3 like + 1 repost + 1 reply + 1 quote khi trọng số đều 1. Khi trọng số khác, độ dài phân đoạn phải dùng điểm có trọng số hoặc tách chart số lượt thô riêng. Bảng bên cạnh hiển thị text, tác giả và 4 số đếm.

P0 vẫn được xếp hạng dù đăng ngày trước. Like của A trên P1 được BR3 tính; đổi trọng số chỉ thay score, không thay các số lượt. Người dùng tìm bài đáng đọc/chia sẻ, không kết luận đây là tổng tương tác cả đời của bài.

### C.4. BR4 — Các nhóm ngôn ngữ hoạt động khác nhau thế nào?

Nhóm bài mới bằng `lang`; nhóm tương tác bằng `subject_lang` của bài nhận. Quote tiếng Anh P5 hướng tới P1 tiếng Việt: post-create góp vào `en`, còn tương tác quote góp vào `vi`.

| Ngôn ngữ | Bài mới | Bài có hoạt động | Tác giả có hoạt động | Tương tác | Tương tác/bài có hoạt động | Tỷ lệ bài nhận reply/quote |
|---|---:|---:|---:|---:|---:|---:|
| vi | 3 | 4 (P0, P1, P2, P4) | 3 (A, B, D) | 8 | 2,0 | 1/4 = 25% |
| en | 2 | 2 (P3, P5) | 2 (C, E) | 0 | 0 | 0% |

**Bar so sánh:** chọn chỉ số “Bài mới” thì vẽ vi=3, en=2; chọn “Tương tác” thì vi=8, en=0. Bảng đầy đủ hiển thị cả mẫu số và tỷ lệ. Không gộp số bài và phần trăm lên cùng trục.

P1 có cả reply và quote vẫn chỉ là **một bài có phản hồi**. Tài khoản C like/repost bài Việt không làm số tác giả bài Việt tăng. Người dùng so sánh hoạt động theo ngôn ngữ của bài, không suy quốc gia, quốc tịch hoặc ngôn ngữ của người tương tác.

### C.5. BR5 — Khung thứ–giờ nào thường hoạt động nhiều?

Trong ví dụ hai giờ, phạm vi Data Engineering có 2 bài/3 tương tác lúc 09:00, 2 bài/5 tương tác lúc 10:00. Đây mới là dữ liệu đầu vào; hai giờ không đủ cho heatmap/xếp hạng chính thức.

Giả sử có thêm **một thứ Sáu khác được quan sát đầy đủ** trong khoảng ≥7 ngày: ô thứ Sáu 09:00 có 4 bài, 7 tương tác. Ô này trên heatmap sẽ là:

```text
Bài mới trung bình: (2 + 4) / 2 lần = 3
Tương tác trung bình: (3 + 7) / 2 lần = 5
```

**Heatmap:** X = giờ 0–23, Y = thứ Hai–Chủ nhật, màu = chỉ số trung bình được chọn; tooltip ghi 2 lần quan sát đủ. Không tô ô thiếu dữ liệu như 0. Người dùng thấy nhịp hoạt động thường gặp, chưa suy được giờ đăng bài có hiệu quả cao nhất.

### C.6. BR6 — Tác giả nào hoạt động/nội dung được chú ý trong topic?

Chọn Data Engineering, gom bài mới theo tác giả và tương tác theo **tác giả bài đích**. BR6 loại like A→P1 vì đó là self-engagement.

| Tác giả | Bài mới | Tương tác nhận được, loại self | Tài khoản tương tác khác nhau |
|---|---:|---:|---:|
| A | 1 (P1) | 6 (P1 có 5 từ người khác; P0 có 1) | 4 (B, C, D, E) |
| B | 1 (P2) | 1 | 1 (C) |
| D | 1 (P4) | 0 | 0 |
| E | 1 (P5) | 0 | 0 |

**Bar ngang:** X = tương tác nhận được, Y = tác giả. Cho đổi sang số bài mới hoặc số tài khoản tương tác khác nhau, cùng bảng số liệu để kiểm tra thứ hạng. Một tài khoản tương tác nhiều lần với nhiều bài của A vẫn chỉ đóng góp một vào distinct của A trong cửa sổ.

Không chia tương tác cho bài mới rồi gọi là “trung bình mỗi bài”: A nhận tương tác trên cả P0 và P1, trong khi chỉ P1 là bài mới. Không gọi bảng này là xếp hạng ảnh hưởng ngoài phạm vi topic/thời gian đang chọn.

## 1. Căn cứ và phạm vi

Tài liệu tập trung vào **mỗi BR dùng chart gì, thể hiện chỉ số nào, người dùng được cấu hình gì**. Nguồn đối chiếu:

- [01 — Tổng thể](01_overview_vi.md): mục tiêu, cấu hình nghiệp vụ và luồng dashboard → backend.
- [02 — Ingestion](02_ingestion_vi.md): post/like/repost từ Jetstream, metadata bổ sung từ AppView.
- [03 — Processing](03_processing_vi.md): `post_changes`, `interaction_changes`, `post_watchlist_checks` và quy tắc gắn nhãn.
- [04 — Serving](04_serving_vi.md): schema, query và giới hạn BR1–BR6. Khi mô tả tổng quan khác với contract từng BR, đề xuất này bám theo phần BR cụ thể trong 04 và ghi riêng chỗ chưa đồng bộ.
- [Postman](../postman/collections/): request Jetstream/AppView và response mẫu cho việc lấy dữ liệu.
- [Collector](../collector/README.md), [processing](../processing/README.md), [ClickHouse migration](../clickhouse/migrations/001_normalized_tables.sql), [backend](../backend/README.md), [dashboard](../dashboard/README.md).

**Hiện trạng:** collector có code nhận/giải mã dữ liệu và đẩy raw vào Kafka. Processing, backend, dashboard mới có README; migration ClickHouse mới có comment, chưa có DDL thực thi. Compose hiện chỉ có PostgreSQL, Kafka, bộ khởi tạo topic và Kafka UI. Chưa thấy bộ dữ liệu Silver/Gold trong repo để kiểm chứng số liệu chart. Vì vậy “dữ liệu sau process” dưới đây là **output đã được thiết kế trong 03/04**, chưa xác nhận đã materialize và chạy end-to-end.

**Context PR #10:** đã đọc commit `80de948e37352acce52d55a1eca49fdeff346f7d` của [PR #10](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/pull/10); checkout đang đối chiếu vẫn là `dd29891`, chưa áp dụng PR này. PR thêm Kafka Connect → MinIO để lưu Bronze dạng gzip JSONL, giữ envelope raw; chưa thêm processing/L4/rollup. Nguồn cấu hình: [raw-backup-s3.json tại commit PR](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/blob/80de948e37352acce52d55a1eca49fdeff346f7d/infra/connect/raw-backup-s3.json).

Khi tiếp tục trên PR #10, dùng Bronze JSONL đã có thay vì yêu cầu ghi thêm một bản Bronze Parquet giống nội dung. Silver vẫn có thể là Parquet theo thiết kế. Thư mục MinIO dùng Kafka record timestamp; thống kê nghiệp vụ dùng `payload.time` theo 03/04, không lấy `dt/hour` của file làm giờ sự kiện. Chỉ đọc các prefix live/backfill cho event nghiệp vụ; DLQ chứa thông tin lỗi, không nạp như event bình thường. Sao lưu raw không thay thế bước loại trùng nghiệp vụ.

Các mặc định giao diện như 24 giờ, Top 10, tối đa 5 đường và chu kỳ refresh là đề xuất trong tài liệu này, không phải giới hạn đã có của API.

## 2. Bảng tổng hợp theo BR

| BR / màn hình | Chart chính | Phần bổ trợ | Người dùng cấu hình |
|---|---|---|---|
| BR1 — Xu hướng hashtag/chủ đề | Line chart: số bài mới theo thời gian | Bar ngang Top N nhãn theo số bài mới | Chế độ hashtag/topic, nhãn cần xem, khoảng thời gian, phút/giờ, Top N |
| BR2 — Theo dõi thương hiệu/watchlist | Cột hai chiều quanh mốc 0: biến động mention ròng | KPI mention hiện hành; đường bậc thang lũy kế khi đủ lịch sử | Watchlist, thời gian, phút/giờ; cấu hình từ khóa riêng; cảnh báo để giai đoạn sau |
| BR3 — Bài nổi bật | Bar ngang xếp hạng bài theo score | Bảng bài và số like/repost/reply/quote; chart phân rã tương tác | Toàn tập hoặc một topic/hashtag, thời gian tương tác, Top N, trọng số 4 loại |
| BR4 — So sánh ngôn ngữ | Bar ngang so sánh một chỉ số giữa các ngôn ngữ | Bảng số liệu; line chart diễn biến; Top hashtag theo ngôn ngữ | Ngôn ngữ hiển thị, chỉ số, thời gian, phút/giờ, Top N hashtag, hiện/ẩn unknown |
| BR5 — Khung giờ hoạt động | Heatmap thứ × giờ (7 × 24) | Bảng Top khung giờ và số lần quan sát đủ | Một phạm vi, ≥7 ngày, múi giờ, bài mới/tương tác trung bình, Top N |
| BR6 — Tác giả theo chủ đề | Bar ngang Top tác giả theo chỉ số chọn | Bảng 3 chỉ số; line chart khi chọn tác giả | Một topic, thời gian, chỉ số xếp hạng, Top N, tác giả xem chi tiết |

Ưu tiên line chart cho diễn biến, bar chart cho xếp hạng/so sánh và heatmap cho thứ–giờ. Không dùng pie chart để biểu diễn tỷ trọng topic/hashtag vì một bài có thể thuộc nhiều nhãn, các nhóm không loại trừ nhau.

## 3. Cấu hình chung và quy tắc hiển thị

### 3.1. Điều chỉnh sau khi làm rõ bước lấy metadata và lưu DB

**Giữ bộ chart BR1–BR6, bổ sung điều kiện dữ liệu trước khi hiển thị.** Dashboard đọc kết quả tổng hợp từ backend/ClickHouse. Việc tìm metadata đã lưu, gọi `getPosts` khi thiếu, khớp topic và ghi DB thuộc pipeline xử lý; không bắt trình duyệt gọi Bluesky để tính lại số liệu mỗi lần mở chart.

| BR / thành phần | Dữ liệu cần để đưa vào chart | Khi chưa có thông tin bài đích |
|---|---|---|
| BR1 — Bài mới theo hashtag/topic | Post-create đã chuẩn hóa; hashtag lấy từ post, topic do app khớp rule | Không phụ thuộc metadata của bài nhận like; không dùng response `getPosts` để bịa thêm post-create |
| BR2 — Mention | Nội dung bài và lịch sử thêm/rút theo watchlist | Like riêng lẻ không tạo mention; vẫn cần đồng bộ contract BR2 |
| BR3 — Bài nổi bật | `interaction_changes` đã bổ sung metadata và rollup theo bài/nhãn | Giữ tương tác chưa đủ metadata ở nhóm chờ, chưa đưa vào số và thứ hạng nghiệp vụ |
| BR4 — So sánh ngôn ngữ | Ngôn ngữ bài mới; ngôn ngữ bài đích cho nhánh tương tác | Không biết ngôn ngữ do chưa lấy được bài khác với đã lấy được bài nhưng không khai báo ngôn ngữ (`unknown`) |
| BR5 — Heatmap | Rollup bài/tương tác và số lần quan sát đủ | Khoảng còn thiếu dữ liệu đầu vào không được coi là lần quan sát đầy đủ để xếp hạng |
| BR6 — Tác giả trong topic | Topic và tác giả bài đích, actor để loại self | Chưa phân loại được topic thì chưa đưa vào xếp hạng topic |

Raw like đã có URI đích và có thể đếm sơ bộ theo URI. Tuy nhiên, contract hiện tại chỉ nạp tương tác đủ metadata vào `interaction_changes`, nên **chart BR3 chính thức cũng dùng tập đã bổ sung**. Nếu sau này muốn có Top URI tạm tính từ raw, cần thiết kế nguồn/query và nhãn riêng; chưa coi đó là khả năng có sẵn của rollup BR3.

**Bổ sung phần tình trạng dữ liệu cạnh chart tương tác.** Ví dụ giả lập: trong cùng khoảng sự kiện và phạm vi thu thập, pipeline nhận 100 lượt like hợp lệ khác nhau, đã bổ sung đủ thông tin bài cho 80 lượt, còn 20 lượt đang chờ. Có thể hiển thị:

```text
Dữ liệu đang bổ sung
Đã có thông tin bài cho 80/100 lượt like quan sát được; còn 20 lượt đang chờ.
Số liệu và thứ hạng có thể thay đổi khi bổ sung xong.
```

Đây là tỷ lệ hoàn tất bổ sung của các event đã nhận, không phải độ phủ 80% toàn mạng. Bộ đếm phải lấy từ pipeline/nhóm chờ, không suy từ tổng các cột chart; metadata topic chưa biết thì không gán 20 lượt chờ vào topic đang chọn. Với bộ lọc topic, hiển thị số chờ theo phạm vi nguồn cùng thời gian và nói rõ chưa xác định được bao nhiêu lượt thuộc topic đó. Các bộ đếm này cần được triển khai, chưa có trong API hiện tại.

**Phân biệt ba trạng thái để người dùng không đọc nhầm:**

- **Đang chờ thông tin bài:** có event nhưng chưa bổ sung đủ field bắt buộc; chưa vào chart nghiệp vụ. Không tự đổi thành `unknown`, “Khác” hoặc 0.
- **Đã có bài nhưng không có nhãn:** `lang=unknown`, hashtag/topic rỗng có thể là dữ liệu hợp lệ. Không khớp topic thì không vào topic đó, không có nghĩa phải gọi API mãi.
- **Đã có số liệu, thiếu tên/nội dung để trình bày:** record đã hợp lệ và được tính trước đó; nếu bước lấy tên/preview để hiển thị sau này thất bại thì dùng DID/URI, giữ số đếm đã có.

**Giữ thời gian tương tác khi bổ sung muộn.** Like phát sinh 18:23 nhưng lấy được bài lúc 20:00 vẫn cộng vào bucket 18:00–19:00. Nhãn “Cập nhật lúc 20:00” là độ mới của kết quả; không chuyển lượt like sang cột 20:00. Mọi xếp hạng có dữ liệu đang bổ sung cần cho biết trạng thái này.

**Ưu tiên bảng bài làm căn cứ cạnh chart.** BR3 nên có text/preview, tác giả, like/repost/reply/quote và score; người dùng bấm để mở bài. Nội dung/nhãn hiển thị theo snapshot dùng khi xử lý; nếu lấy preview mới hơn thì ghi rõ đó là snapshot mới, không tự phân loại lại lịch sử. Đây là lý do cần lưu metadata bài và dữ liệu chuẩn hóa, thay vì chỉ giữ tổng điểm.

### 3.2. Bộ lọc và cách đọc kết quả

| Cấu hình | Đề xuất | Quy tắc |
|---|---|---|
| Khoảng thời gian | BR1–4/6 mặc định 24 giờ; preset 1 giờ, 24 giờ, 7 ngày, tùy chọn | Query `[from, to)` theo UTC; hiển thị rõ khoảng thực tế và múi giờ |
| Độ chi tiết | 1 phút hoặc 1 giờ; mặc định 1 giờ | Biên query căn theo bucket; UI thông báo nếu cần điều chỉnh biên, không âm thầm lấy thiếu/thừa |
| Múi giờ | `Asia/Ho_Chi_Minh` mặc định | BR1–4/6 đổi nhãn thời gian; BR5 đổi cả cách gom thứ–giờ |
| Top N | 10; lựa chọn 5/10/20 | Chart tối đa 20 mục, nhãn dài rút gọn và có tooltip |
| Tự cập nhật | Tắt hoặc mỗi 60 giây khi xem cửa sổ gần hiện tại | Đây là nhịp đọc lại API, không cam kết dữ liệu đủ hoặc có độ trễ ≤60 giây |
| Chuỗi so sánh | Tối đa 5 chuỗi trên line chart | Dùng màu ổn định, legend có thể bật/tắt; không cộng nhãn chồng lấn thành tổng |

Không đặt bộ lọc topic/ngôn ngữ/hashtag toàn cục rồi áp dụng cho mọi BR: mỗi màn hình chỉ bật các chiều mà nguồn rollup hỗ trợ. Khi chuyển màn hình, hiển thị bộ lọc thực sự được áp dụng.

Mỗi chart cần có đơn vị, thời gian cập nhật và tình trạng dữ liệu. Các field vận hành như `last_updated_at`, độ phủ, số tương tác chờ metadata là **đề xuất response backend cần bổ sung**, chưa có API trong repo.

- Không có hoạt động trong khoảng đã xác nhận thu thập đủ → `0`.
- Chưa xác nhận độ phủ, gián đoạn hoặc đang chờ metadata → thiếu dữ liệu/partial; không tự điền 0. Line chart để khoảng hở, heatmap dùng ô xám.
- Không có mẫu số → `null` và hiển thị “Chưa đủ dữ liệu”, không đổi thành 0%.
- Lỗi API hiển thị lỗi và thời điểm dữ liệu cũ nếu còn cache; không hiển thị như một kết quả rỗng hợp lệ.
- Tooltip nêu giá trị, bucket/phạm vi và độ phủ. Dữ liệu đến muộn có thể bổ sung số của bucket cũ.
- Dùng nhãn “trong dữ liệu đã thu thập”; không suy số liệu của toàn mạng Bluesky. “Toàn tập” ở các bộ lọc là toàn tập quan sát được của dự án.

**Điều kiện dữ liệu cần bổ sung:** checkpoint và cơ chế nạp idempotent trước MV; thống kê khoảng gián đoạn, bộ lọc nguồn, record lỗi và tương tác chờ metadata. `seq` thuộc từng instance Jetstream và không nhất thiết liên tục: không dedup chỉ bằng `seq` khi trộn host, cũng không coi mọi khoảng nhảy seq là mất dữ liệu. Cần chốt định danh sự kiện theo nguồn và cách hợp nhất cross-host/live/backfill trước khi cộng số. [Nguồn chính thức Jetstream, mục 2](https://github.com/bluesky-social/jetstream/blob/main/docs/README.md#2-architecture-overview).

## 4. BR1 — Xu hướng hashtag và chủ đề

**Câu hỏi:** Nhãn nào được nhắc qua nhiều bài mới, số bài thay đổi thế nào theo thời gian?

**Dữ liệu:** `tag_minute/hour` với `tag`, `bucket_time`, `sumMerge(post_count_state)`; `topic_minute/hour` tương tự với `topic_id`. Cả hai đếm post-create theo `event_time`.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Line chart chính | X = bucket thời gian; Y = số bài mới; mỗi đường là một hashtag hoặc topic. Mặc định chọn một nhãn, có thể so sánh tối đa 5 nhãn cùng loại |
| Bar ngang Top N | Y = nhãn; X = tổng số bài mới trong cửa sổ, sắp giảm dần. Backend cần query tổng theo nhãn trên rollup, không cần thêm chỉ số nguồn |
| KPI theo nhãn đang chọn | Tổng số bài mới trong cửa sổ; không cộng các nhãn thành KPI toàn tập |
| Drill-down | Bấm nhãn trên bar để xem chuỗi thời gian; danh sách bài làm căn cứ là phần bổ sung cần query `post_changes`, không lấy được từ rollup đếm |

**Cấu hình xem:** hashtag hoặc topic; nhãn cần xem; thời gian; phút/giờ; Top N. Mặc định 24 giờ, bucket giờ, Top 10. Chưa bật lọc ngôn ngữ trong BR1 vì rollup này không giữ `lang`.

**Cấu hình nghiệp vụ riêng:** tạo/sửa topic gồm tên hiển thị, `topic_id`, keywords và hashtags. Nhãn topic phải lấy từ danh mục đã áp dụng khi processing; nhập một từ khóa tìm kiếm không tự tạo lại lịch sử topic.

**Giới hạn:** chart thể hiện bài mới đã quan sát, không phải số bài còn tồn tại. Chưa có distinct tác giả. Tăng trưởng %, so sánh kỳ trước và phát hiện trend cần query/công thức bổ sung; chưa gắn nhãn “tăng đột biến” chỉ dựa vào tổng bài cao.

## 5. BR2 — Watchlist và mention

**Câu hỏi:** Số mention của watchlist đang tăng hay giảm, hiện còn bao nhiêu mention trong tập đã theo dõi?

**Dữ liệu dự kiến:** `watchlist_minute/hour`, `sumMerge(mention_count_state) AS mention_delta`. State có dấu: thêm `+1`, rút `-1`.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Cột biến động ròng | X = thời gian; Y = `mention_delta`; cột dương/âm hai phía mốc 0. Nhãn “Biến động mention ròng”, không gọi là “Mention mới” |
| KPI hiện hành | Tổng tất cả delta trước `to`; chỉ hiện khi lịch sử đủ hoặc đã có số dư đầu kỳ được xác nhận |
| Đường bậc thang | X = thời gian; Y = số dư trước `from` + lũy kế delta trong cửa sổ. Chỉ bật khi biết số dư, không mặc định bắt đầu từ 0 |
| Danh sách cảnh báo | Giai đoạn sau: thời điểm, watchlist, chỉ số kích hoạt, ngưỡng và bài làm căn cứ |

Ví dụ một giờ có 10 lượt thêm và 8 lượt rút thì cột hiện `+2`, không phải 10. Rollup hiện tại không tách lại được 10 và 8, nên chưa vẽ stacked bar “thêm/rút”.

**Cấu hình xem:** một watchlist, khoảng thời gian, phút/giờ. **Cấu hình nghiệp vụ:** tên watchlist, bộ từ/cụm từ cần theo dõi. Một bài khớp nhiều keyword của cùng watchlist vẫn là một mention.

**Cấu hình cảnh báo dự kiến, chưa bật:** cửa sổ đánh giá, chỉ số số lượt thêm mention, baseline, ngưỡng tuyệt đối/tương đối và khoảng nghỉ giữa hai cảnh báo. Cần thống nhất phép tính và lưu/phát cảnh báo trước khi cho người dùng cấu hình; không lấy delta ròng thay cho số lượt thêm.

**Điều kiện bắt buộc trước khi triển khai:** 03/C đang phát kết quả khớp dương tính theo operation nguồn, còn 04/A,C yêu cầu record thêm/rút mention. Phải đồng bộ processing trước khi dùng chart BR2. Nếu tổng âm bất hợp lý thì báo dữ liệu chưa nhất quán, không ép về 0 để che lỗi. Ngôn ngữ, tương tác của bài khớp và evidence chưa có trong rollup này.

## 6. BR3 — Xếp hạng bài nổi bật

**Câu hỏi:** Bài nào nhận nhiều tương tác trong khoảng đang xem, theo toàn tập hoặc một nhãn?

**Dữ liệu:** `post_interaction_minute/hour`; hoặc `post_interaction_by_hashtag_minute/hour`, `post_interaction_by_topic_minute/hour`. Query theo `subject_uri` và loại tương tác để trả `likes`, `reposts`, `replies`, `quotes`, `score`.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Bar ngang xếp hạng | Y = bài (đoạn text ngắn/tác giả; fallback URI); X = score; giảm dần, hòa điểm thì theo URI |
| Bảng Top bài | Thứ hạng, nội dung, tác giả, 4 số tương tác, score, liên kết bài. Metadata lấy theo batch danh sách URI Top N |
| Phân rã tương tác | Bấm một bài để xem 4 cột số lượt thô. Nếu dùng stacked bar theo score thì từng phần phải là `trọng số × số lượt`, tooltip hiện cả hai |
| Diễn biến một bài | Line chart theo thời gian từ bảng theo bài; cần thêm query chuỗi thời gian, giữ nguyên cửa sổ tương tác |

**Cấu hình:** toàn tập hoặc một topic hoặc một hashtag; khoảng phát sinh tương tác; Top N; 4 trọng số mặc định đều bằng 1. Đề xuất chỉ nhận số hữu hạn không âm và ít nhất một trọng số >0. Người dùng có thể đặt trọng số 0 để bỏ một loại khỏi score; các cột số lượt thô vẫn giữ nguyên.

```text
score = w_like × likes + w_repost × reposts + w_reply × replies + w_quote × quotes
```

Thay trọng số chỉ đổi query/xếp hạng, không xử lý lại event. Tên/handle thiếu thì hiện DID. Với record đã được bổ sung đủ và tính vào rollup, lỗi lấy preview tại bước hiển thị không xóa hàng URI hoặc số đếm. Tương tác vẫn đang chờ metadata bắt buộc chưa thuộc tập xếp hạng, theo mục 3.1.

**Giới hạn:** chưa hỗ trợ ngôn ngữ, thời gian tạo bài, giao topic + hashtag hoặc giao nhiều nhãn trong query hiện tại. Khoảng thời gian chọn là giờ tương tác, nên bài cũ vẫn có thể vào Top. Có tính self-engagement; chưa trừ delete và chưa giải quyết replay. Counter AppView không được cộng vào score stream.

## 7. BR4 — So sánh ngôn ngữ

**Câu hỏi:** Nhóm ngôn ngữ nào hoạt động nhiều, nhận tương tác/phản hồi ra sao?

**Dữ liệu:** `language_minute/hour`; Top hashtag lấy riêng từ `language_hashtag_minute/hour`.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Bar ngang so sánh | Y = ngôn ngữ; X = chỉ số đang chọn, một đơn vị mỗi chart. Mặc định số bài mới |
| Bảng tổng hợp | Mỗi ngôn ngữ một hàng: bài mới, bài có hoạt động, tác giả có hoạt động, tương tác, tương tác/bài có hoạt động, tỷ lệ phản hồi |
| Line chart bổ trợ | X = thời gian; Y = số bài mới hoặc tương tác; mỗi đường một ngôn ngữ, tối đa 5 |
| Top hashtag | Chọn ngôn ngữ rồi vẽ bar ngang: X = số bài có hoạt động chứa hashtag, Y = hashtag |

**Cấu hình:** khoảng thời gian, phút/giờ, ngôn ngữ hiển thị, chỉ số so sánh, Top N hashtag và hiện/ẩn `unknown`. Mặc định giữ `unknown`; dù ẩn vẫn hiển thị tỷ lệ unknown tính trên toàn bộ kết quả trước khi lọc giao diện.

**Ý nghĩa chỉ số cần có trong tooltip:**

- `new_post_count`: post-create trong cửa sổ.
- `active_post_count`: số URI bài được tạo hoặc nhận tương tác trong cửa sổ, gồm cả bài cũ và bài biết qua L4.
- `active_authors`: tác giả của các bài có hoạt động; không phải người bấm like/repost.
- `avg_interaction_per_active_post = interaction_count / active_post_count`.
- `response_rate = posts_with_response / active_post_count`; “phản hồi” ở đây là ít nhất một **reply hoặc quote**, không phải chỉ cần có like. UI hiển thị phần trăm.

Distinct phải merge trên cả cửa sổ; không cộng distinct từng phút và không lấy trung bình các tỷ lệ từng phút. Không cộng số tác giả giữa các ngôn ngữ để suy số tác giả duy nhất toàn tập. Mã ngôn ngữ là giá trị chuẩn hóa từ khai báo bài, không phải kết quả nhận diện ngôn ngữ bằng mô hình.

**Giới hạn:** chưa lọc topic. Bảng ngôn ngữ–hashtag chỉ có số bài có hoạt động, không đủ để lọc cả dashboard BR4 theo hashtag rồi tính lại toàn bộ KPI. BR4 tính self-engagement.

## 8. BR5 — Heatmap khung giờ hoạt động

**Câu hỏi:** Trong dữ liệu đã quan sát, khung thứ–giờ nào thường có nhiều hoạt động?

**Nguồn:** toàn tập/một ngôn ngữ dùng `language_hour`; một hashtag dùng `tag_hour` + `post_interaction_by_hashtag_hour`; một topic dùng `topic_hour` + `post_interaction_by_topic_hour`. Không lấy riêng Top bài của BR3 để tính heatmap.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Heatmap chính | X = giờ 0–23; Y = thứ Hai–Chủ nhật; độ đậm = bài mới trung bình hoặc tương tác trung bình mỗi lần xuất hiện được quan sát đủ |
| Tooltip ô | Thứ, khoảng giờ, múi giờ, tổng bài/tương tác của các lần đủ dữ liệu, `covered_occurrences`, trung bình và trạng thái độ phủ |
| Top khung giờ | Bảng thứ, giờ, giá trị trung bình và số lần quan sát; sắp theo chỉ số đang chọn |
| Chi tiết ô | Bấm ô để xem các ngày đóng góp và ngày bị loại vì thiếu dữ liệu; backend cần giữ/trả thông tin này |

**Cấu hình:** một trong toàn tập/ngôn ngữ/hashtag/topic; khoảng quan sát tối thiểu 7 ngày, mặc định đề xuất 28 ngày nếu đã có dữ liệu; múi giờ; chọn bài mới hoặc tương tác; Top 5/10. Chưa kết hợp topic + ngôn ngữ hoặc hashtag + ngôn ngữ.

```text
avg_posts_per_occurrence = tổng bài mới trong các lần đủ dữ liệu / covered_occurrences
avg_interactions_per_occurrence = tổng tương tác trong cùng các lần đó / covered_occurrences
```

Không có lần đủ dữ liệu → ô xám/null. Có đủ dữ liệu nhưng không hoạt động → 0. Chưa có nguồn coverage đáng tin cậy thì báo “Chưa đủ dữ liệu để xếp hạng”, không suy coverage từ sự tồn tại của dòng rollup. Khoảng <7 ngày không chạy xếp hạng chính thức.

Múi giờ lệch 30/45 phút cần dữ liệu phút để gom đúng giờ địa phương; nếu chưa triển khai thì chưa cho chọn các múi giờ đó. Với DST, các lần xuất hiện vẫn phân biệt bằng thời điểm UTC.

Tên màn hình nên là **“Khung giờ hoạt động”**. Không gọi là “Giờ đăng bài tối ưu”: mức hoạt động quan sát được không chứng minh đăng vào đó sẽ nhận tương tác tốt hơn.

## 9. BR6 — Tác giả theo chủ đề

**Câu hỏi:** Trong một topic, ai đăng nhiều bài mới, nhận nhiều tương tác hoặc thu hút nhiều tài khoản tương tác khác nhau?

**Dữ liệu:** `author_topic_minute/hour`, trả `author_did`, `new_post_count`, `interaction_count`, `distinct_engagers`.

| Thành phần | Cách vẽ / tương tác |
|---|---|
| Bar ngang Top tác giả | Y = tên/handle (fallback DID); X = chỉ số chọn. Mặc định tương tác mới; hòa điểm sắp theo DID |
| Bảng xếp hạng | Thứ hạng, tác giả và cả 3 chỉ số để hiểu vì sao tác giả đứng đầu |
| Chi tiết tác giả | Bấm một hàng để hiện hai line chart cùng trục thời gian: bài mới và tương tác mới. Tách ô để tránh hai thang giá trị làm khó đọc |

**Cấu hình:** bắt buộc một topic, khoảng thời gian, Top N, xếp theo bài mới/tương tác mới/tài khoản tương tác khác nhau; phút/giờ cho chart chi tiết. Mặc định 24 giờ, Top 10, xếp theo tương tác mới.

**Giới hạn:** tác giả được xếp hạng là người nhận tương tác trên bài của mình. BR6 loại self-engagement; không cung cấp nút bật self vì dữ liệu đã bị loại ở MV. Chưa lọc ngôn ngữ hoặc chia loại tương tác trong rollup này. `distinct_engagers` đếm DID, không khẳng định số người ngoài đời; merge state cả cửa sổ.

Không lấy `interaction_count / new_post_count` gọi là tương tác trung bình mỗi bài: tương tác có thể đến bài cũ và tác giả có thể có 0 bài mới. Không cộng các topic để suy tổng tác giả/toàn tập, và không gọi thứ hạng này là điểm “ảnh hưởng” tổng quát.

## 10. Phân biệt cấu hình xem và cấu hình xử lý

| Nhóm | Người dùng nhập | Tác động |
|---|---|---|
| Cấu hình xem | Thời gian, múi giờ, bucket, Top N, nhãn/ngôn ngữ đã có, chỉ số, trọng số BR3 | Query lại dữ liệu; có thể lưu tùy chọn xem khi backend hỗ trợ |
| Danh mục topic | Tên, keywords, hashtags | Processing dùng để gắn `topic_ids` và `subject_topic_ids` |
| Watchlist | Tên/thương hiệu, từ/cụm từ | Processing xác định đóng góp mention; còn phải đồng bộ contract BR2 |
| Cảnh báo | Cửa sổ, baseline, ngưỡng, khoảng nghỉ | Worker đánh giá/lưu cảnh báo; chưa triển khai |

Sửa topic/watchlist không tự phân loại lại dữ liệu cũ. UI cần nêu thời điểm rule có hiệu lực; áp dụng cho lịch sử cần quy trình xử lý lại và xây lại rollup, chưa có trong code. Không đưa API key, Kafka topic, segment/block hoặc cursor thu thập vào bộ lọc dashboard nghiệp vụ.

## 11. Đối chiếu Postman và phần còn thiếu

| Request / dữ liệu trong Postman | Liên hệ với visualization |
|---|---|
| `subscribeEvents` | Nhận post/like/repost làm input; request mẫu chọn `kinds=commit`, trong khi 02 và CLI mặc định giữ thêm `sync` cho thông tin điều khiển |
| `planSnapshot`, `listSegments`, `getSegment`, `getBlock` | Lập kế hoạch/đọc dữ liệu lịch sử; các số eventCount, segment, bytes là metadata ingestion, không phải KPI BR |
| `getPosts` | Bổ sung metadata bài đích và nội dung hiển thị BR3; request hiện đang dùng URI `app.bsky.feed.repost`, cần thay bằng URI post đích từ `record.subject.uri` theo contract 02/03 trước khi dùng làm mẫu enrichment |
| `getProfiles` | Bổ sung tên/handle khi xem tác giả; DID vẫn là khóa nghiệp vụ |
| `subscribeRepos` của relay | Request giao thức khác với Jetstream JSON; không đưa trực tiếp payload đó vào schema raw Jetstream mà chưa có bước giải mã/chuyển đổi |

Postman hiện chưa có API phân tích BR1–BR6 và chưa có response Gold để dashboard dùng trực tiếp. Các response mẫu archive không chứng minh đã có dữ liệu sau processing. Tài liệu này không sửa các request nguồn.

## 12. Thứ tự triển khai đề xuất

1. Dùng Bronze theo PR #10 khi áp dụng; chọn một tập dữ liệu kiểm chứng, triển khai đọc/loại trùng và chuẩn hóa post. Theo dõi độ phủ từ đầu.
2. Hoàn thiện một lát cắt BR1: post-create → hashtag/topic → rollup → API → line/bar chart và bài làm căn cứ. Đối chiếu số chart với tập event nguồn.
3. Thêm cache metadata/L4, nhóm chờ và record tương tác đã bổ sung; từ đó làm BR3, BR4, BR6. Phân biệt fallback tên hiển thị với việc thiếu metadata bắt buộc để đếm theo nhóm.
4. Làm BR5 khi có dữ liệu tối thiểu 7 ngày và coverage đủ để tính số lần quan sát.
5. Làm BR2 sau khi đồng bộ record thêm/rút; cảnh báo làm tiếp sau khi chốt baseline và chỉ số lượt thêm mention.

Khi review dashboard, kiểm tra mỗi chart có đơn vị/mẫu số rõ ràng; không bật bộ lọc chưa hỗ trợ; phân biệt 0 với thiếu dữ liệu; và vẫn đọc được bảng số liệu khi tooltip hoặc màu chart không đủ để hiểu kết quả.
