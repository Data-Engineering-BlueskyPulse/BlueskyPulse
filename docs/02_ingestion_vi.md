# Tài Liệu Thiết Kế BlueskyPulse — Thu thập và tiếp nhận dữ liệu

**Phiên bản:** 1.6.0

**Ngày cập nhật:** 2026-11-02

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Layout đã xác nhận; nội dung thiết kế dưới đây là đề xuất để thảo luận.

Tài liệu tiếp tục [01 — Tổng thể data plane](01_overview_vi.md), xác định **cần lấy luồng nào, dữ liệu có dạng gì, các field cần cho nghiệp vụ có ý nghĩa gì và bàn giao chúng ở đâu**. Quy tắc chuẩn hóa/liên kết được phân tích trong [03](03_processing_vi.md); phép tính từng BR thuộc [04](04_serving_vi.md).

Định dạng nguồn được đối chiếu với tài liệu công khai ngày 2026-10-20; chưa kiểm tra kết nối WebSocket/HTTP trực tiếp. Các ví dụ là dữ liệu minh họa theo cấu trúc nguồn, không phải mẫu đã thu thập thực tế. Giá trị trong dấu `<...>` là ký hiệu thay thế định danh/phiên bản, không dùng trực tiếp để gọi API. Các phần JSON ghi rõ là trích đoạn chỉ minh họa phần đang giải thích.

Phần operation/delete của Jetstream và cấu trúc repost được đối chiếu lại ngày 2026-10-22. File này mô tả dữ liệu nguồn và thông tin bàn giao cho bước xử lý; không bắt buộc bổ sung Scylla. Record tăng/giảm và MV được thiết kế theo từng BR ở file 04.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Sơ đồ các luồng dữ liệu cần thu thập](#a-sơ-đồ-các-luồng-dữ-liệu-cần-thu-thập)
- [B. Mô tả dữ liệu của từng luồng](#b-mô-tả-dữ-liệu-của-từng-luồng)
  - [B.1. L1 — Bài đăng, reply và quote](#b1-l1--bài-đăng-reply-và-quote)
  - [B.2. L2 — Like và repost](#b2-l2--like-và-repost)
  - [B.3. L4 — Bổ sung bài đích trước khi nạp tương tác](#b3-l4--bổ-sung-bài-đích-trước-khi-nạp-tương-tác)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-10-20 | Nhóm BlueskyPulse | Tạo khung tài liệu theo layout đã xác nhận. |
| 1.1.0 | 2026-10-20 | Nhóm BlueskyPulse | Thiết kế các luồng thu thập, ví dụ JSON, field phục vụ nghiệp vụ và output bàn giao; bổ sung sơ đồ cho từng mục. |
| 1.2.0 | 2026-10-21 | Nhóm BlueskyPulse | Bỏ luồng tài khoản/định danh L3; giữ L1, L2 và L4; cập nhật sơ đồ, bộ lọc nguồn và cách gom yêu cầu AppView theo URI/DID còn thiếu. |
| 1.3.0 | 2026-10-21 | Nhóm BlueskyPulse | Rút ví dụ về các field phục vụ nghiệp vụ; lược field định danh phiên bản nội dung, tạm gác thiết kế khử trùng; đồng bộ ranh giới xử lý với file 03/04. |
| 1.4.0 | 2026-10-22 | Nhóm BlueskyPulse | Bổ sung JSON tạo/gỡ repost và delete post; làm rõ operation gốc, giới hạn dữ liệu update/delete và thông tin bàn giao để bước xử lý đối chiếu Scylla. |
| 1.4.1 | 2026-10-22 | Nhóm BlueskyPulse | Gỡ yêu cầu đối chiếu Scylla; giữ rõ giới hạn payload delete và giả định phạm vi về update quan hệ. |
| 1.5.0 | 2026-10-22 | Nhóm BlueskyPulse | Gom URI tương tác theo một phút, chia request getPosts tối đa 25 URI; bổ sung metadata trước khi nạp interaction_changes và giữ chờ URI chưa lấy được. |
| 1.5.1 | 2026-10-22 | Nhóm BlueskyPulse | Làm rõ cấu hình topic/watchlist do nhóm hoặc người dùng tạo, lưu ở Database ứng dụng; phân biệt với dữ liệu Bluesky và tham số query. |
| 1.5.2 | 2026-10-22 | Nhóm BlueskyPulse | Bỏ diễn giải loại self-engagement ở BR3 khỏi mục đích lấy tác giả bài đích. |
| 1.6.0 | 2026-11-02 | Nhóm BlueskyPulse | Đồng bộ ranh giới L4: processing gọi AppView và lưu raw trực tiếp Bronze, không chuyển L4 qua collector/Kafka; gom tối đa một phút hoặc 25 URI. |

## A. Sơ đồ các luồng dữ liệu cần thu thập

Thiết kế demo dùng **L1 — bài đăng** và **L2 — like/repost** từ cùng luồng Jetstream. Processing gom tương tác tối đa một phút hoặc đủ 25 URI thiếu metadata để gọi **L4 — AppView bằng HTTP** trước khi nạp bảng tương tác chuẩn hóa. Hồ sơ hiển thị vẫn bổ sung theo nhu cầu. Giữ nguyên tên L4 để thống nhất các tài liệu; bộ luồng nghiệp vụ hiện tại gồm **L1, L2 và L4**.

Luồng tài khoản/định danh đã được bỏ khỏi phạm vi demo. DID trong post/like/repost vẫn được giữ để nhận diện tác giả và người tương tác; bản demo chưa theo dõi thay đổi trạng thái tài khoản hoặc thông báo thay đổi handle từ Jetstream. Các thao tác xóa từng bài/like/repost trong L1/L2 vẫn phải tiếp nhận.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nguồn Bluesky
        participant Jetstream as Jetstream
        participant AppView as AppView
    end
    box rgb(218,244,239) Tiếp nhận
        participant Collector as Python collector
        participant Kafka as Kafka
    end
    box rgb(192,229,232) Lưu dữ liệu thô
        participant Spark as Processing Spark và worker L4
        participant Archive as Bronze trên đĩa
    end
    Jetstream->>Collector: WebSocket: commit của post, like và repost
    Collector->>Kafka: Publish: JSON gốc và metadata tiếp nhận
    Kafka->>Spark: Đọc raw message
    Spark->>Archive: Lưu raw Jetstream trong Bronze Parquet
    opt Processing cần bổ sung bài đích
        Spark->>AppView: Worker enrichment: HTTP getPosts
        AppView-->>Spark: Response bài đích
        Spark->>Archive: Worker lưu request, response và fetched_at vào Bronze L4
    end
```

</div>

| Luồng cần lấy | Dữ liệu nguồn | Cần cho nghiệp vụ gì? |
|---|---|---|
| **L1 — Bài đăng** | Collection `app.bsky.feed.post`; nhận cả create/update/delete. Reply và quote nằm trong dữ liệu post. | Nội dung/chủ đề/ngôn ngữ/thời gian của bài cho BR1–BR6; reply/quote còn tạo tương tác nhận được. |
| **L2 — Like và repost** | Collections `app.bsky.feed.like`, `app.bsky.feed.repost`; giữ các thao tác thay đổi mà nguồn gửi. | Tương tác của bài/tác giả cho BR3/BR6, tương tác theo ngôn ngữ/giờ cho BR4/BR5 và phản hồi quanh thương hiệu ở BR2. |
| **L4 — Bổ sung theo yêu cầu** | AppView trả thông tin bài theo URI, hồ sơ theo DID. | Bổ sung ngữ cảnh cho bài đích chưa rõ và tên hiển thị của tác giả, đặc biệt khi xem bài/tác giả ở BR3/BR6. |

**Cách lấy nguồn chính:** dùng giao diện XRPC `network.bsky.jetstream.subscribeEvents`, lọc collections post/like/repost và chọn `kinds=["commit","sync"]` để không nhận `account`/`identity`. Chỉ lọc collections là chưa đủ vì bộ lọc đó không loại các loại sự kiện ngoài commit. Commit của L1/L2 vẫn giữ đủ create/update/delete. `sync` được giữ như thông tin điều khiển về khả năng cần đồng bộ lại, không phải luồng nghiệp vụ mới và không được biến thành bài/tương tác. Cấu trúc và cách lọc theo [schema subscribeEvents](https://github.com/bluesky-social/jetstream/blob/main/lexicons/network/bsky/jetstream/subscribeEvents.json).

**Đơn vị thu thập là thay đổi của bản ghi, chưa phải kết quả đã đếm.** Không lọc bỏ ngay mọi post không khớp keyword: delete có thể không kèm text, còn một like có thể nhắm tới bài chưa biết. Giữ đủ thông tin để file 03 tạo record chuẩn hóa và file 04 sử dụng lịch sử bài/tương tác khi truy vấn.

**Output bàn giao của ingestion:**

| Dữ liệu giữ lại | Do đâu cung cấp? | Nơi lưu / mục đích |
|---|---|---|
| JSON gốc | Jetstream hoặc response AppView | Collector đưa vào Kafka; Spark lưu bản raw trong Parquet Bronze trên đĩa. |
| Nguồn và giao diện đã nhận | Collector bổ sung | Đi cùng raw để bước 03 chọn đúng cách đọc và phân biệt stream với API. |
| `ingest_time` | Collector ghi khi nhận | Giờ hệ thống nhóm nhận dữ liệu; giữ riêng mốc nguồn và giờ client khai báo. |
| URI/DID đã yêu cầu, `fetched_at` đối với AppView | Collector bổ sung | Biết đã tra đối tượng nào và snapshot API được lấy khi nào. |

Các tên metadata trên là **đề xuất nội bộ**, không phải field có sẵn trong JSON Jetstream. Việc chuyển dữ liệu hợp lệ sang Silver/ClickHouse nằm ở bước xử lý trong file 03. Cấu hình nghiệp vụ đọc từ **Database ứng dụng riêng của nhóm** (PostgreSQL theo [file 01](01_overview_vi.md)); đây là đầu vào khác với Jetstream/AppView.


**Nguồn cấu hình nội bộ và tham số truy vấn**

Nhóm dự án có thể tạo danh mục mặc định; người dùng cũng có thể tạo/sửa chủ đề hoặc watchlist qua ứng dụng. Backend lưu chúng vào Database ứng dụng, rồi cung cấp bộ cấu hình áp dụng cho từng đợt xử lý ở file 03. Việc người dùng tạo cấu hình không làm phát sinh một luồng dữ liệu mới từ Bluesky. Database này lưu cấu hình nghiệp vụ, tách với các bảng dữ liệu phân tích trong ClickHouse.

| Đầu vào | Nguồn tạo và nơi lấy | Bước sử dụng |
|---|---|---|
| `topic_dictionary`: `topic_id`, `keywords`, `hashtags` cấu hình | Nhóm hoặc người dùng tạo; backend lưu và đọc từ Database ứng dụng. | Processing đối chiếu bài để suy `topic_ids`/`subject_topic_ids`. |
| Watchlist: `watchlist_id`, từ khóa/thương hiệu, ngưỡng cảnh báo | Nhóm hoặc người dùng tạo; lưu trong cùng Database ứng dụng. | Processing khớp watchlist; backend/worker đọc ngưỡng khi đánh giá cảnh báo. |
| Topic/hashtag/ngôn ngữ cần xem, khoảng thời gian, múi giờ, Top N | Người dùng gửi trong request query. Chỉ đọc lại từ Database nếu người dùng đã lưu lựa chọn. | Backend truyền thành tham số query file 04. |
| Trọng số BR3 | Mặc định 1 cho mỗi loại; người dùng có thể nhập khi query. Chỉ lưu/đọc Database nếu có chức năng lưu cấu hình trọng số. | Tính score lúc query, không làm thay đổi event Bluesky. |

`hashtags` trong cấu hình topic là danh sách nhãn dùng để khớp rule; `record.tags`/hashtag facets của bài là dữ liệu từ Bluesky. Hai nguồn có thể chứa cùng chuỗi nhưng có vai trò khác nhau.

## B. Mô tả dữ liệu của từng luồng

Đọc các commit nghiệp vụ của Jetstream theo hai lớp: **phần bao chung mô tả thay đổi**, rồi **phần nội dung riêng của post/like/repost**. Hình dưới mô tả L1/L2; response HTTP của L4 được trình bày riêng ở B.3.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph EnvelopeLayer["JSON nhận từ Jetstream"]
        Envelope["Envelope: message"]
        Payload["payload: loại sự kiện,<br/>DID và mốc nguồn"]
    end
    subgraph BodyLayer["Phần dữ liệu tùy loại sự kiện"]
        Commit["Commit: operation, collection, rkey<br/>và record nếu có"]
    end
    subgraph RecordLayer["Nội dung record của commit"]
        Post["Post<br/>Text, ngôn ngữ, hashtag, reply/quote"]
        Interaction["Like / repost<br/>Bài đích của tương tác"]
    end
    Envelope --- Payload
    Payload --- Commit
    Commit --- Post
    Commit --- Interaction
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef ExternalTechnology fill:#DCEBFC,stroke:#595959,color:#222222
    class Envelope,Payload InterfaceLayer
    class Commit InternalLayer
    class Post,Interaction ExternalTechnology
    style EnvelopeLayer fill:#FBE7C1,stroke:#595959,color:#222222
    style BodyLayer fill:#D8F8F1,stroke:#595959,color:#222222
    style RecordLayer fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

**Quy ước đọc ví dụ:** dùng định dạng XRPC hiện tại: envelope có `$type="message"`, dữ liệu nằm dưới `payload`. Các ví dụ legacy dùng `time_us` và `commit` lồng nhau là một định dạng khác; không ghép hai schema trong cùng ví dụ. [Định dạng hiện tại](https://bsky.network/docs/jetstream/), [legacy](https://github.com/bluesky-social/jetstream-legacy).

Với commit của L1/L2, các field chung cần giữ là:

| Field nguồn | Định nghĩa | Vì sao cần cho nghiệp vụ? |
|---|---|---|
| `payload.$type` | Với L1/L2 là `network.bsky.jetstream.subscribeEvents#commit`. | Nhận diện input thay đổi bản ghi; thông báo điều khiển như sync không được đếm như post. |
| `payload.did` | **DID — Decentralized Identifier**, định danh ổn định của tài khoản sở hữu bản ghi. | Với post là tác giả; với like/repost là người thực hiện. Dùng nối và đếm tài khoản. |
| `payload.collection` | Loại bản ghi: post, like hoặc repost. | Xác định nội dung cần đọc và loại đối tượng được tính. |
| `payload.rkey` | Khóa bản ghi trong collection của tài khoản đó. | Cùng DID và collection định danh đúng bài/tương tác, kể cả khi nhận delete. |
| `payload.operation` | Thao tác gốc `create`, `update`, `delete` trên bản ghi nguồn. | Giữ nguyên để bước xử lý đối chiếu trạng thái và quyết định đóng góp phân tích; không tự suy ra số tăng/giảm tại ingestion. |
| `payload.time` | Mốc nguồn gắn cho thay đổi. | Giữ đầu vào thời gian cho phân tích hoạt động. Không đồng nhất với giờ tạo do client khai báo. |
| `payload.record` | Nội dung bản ghi khi có; delete không có phần này. | Chứa text/ngôn ngữ hoặc bài đích của tương tác. |

**URI** định danh một bản ghi cụ thể. Với các commit này, pipeline có thể ghép `record_uri = at://{did}/{collection}/{rkey}`; đây là field **suy ra**, không phải field `record_uri` có sẵn trong payload. DID nhận diện tài khoản, handle là tên dễ đọc có thể đổi; số DID là số tài khoản quan sát được, không khẳng định số người ngoài đời. [AT Protocol identity](https://atproto.com/guides/identity).

Các JSON minh họa là **trích đoạn những field đang dùng**, không phải message đầy đủ để gửi lại cho nguồn. Collector vẫn lưu raw gốc nhận được; `seq` phục vụ cursor đọc tiếp luồng. Thiết kế chuẩn hóa hiện tại tập trung vào URI, `operation` và các field nghiệp vụ; cơ chế khử trùng sự kiện/thứ tự thay đổi chưa chốt.

**Phân biệt thao tác nguồn và kết quả xử lý:**

| `payload.operation` | Thông tin nhận từ nguồn | Bước ingestion làm gì? |
|---|---|---|
| `create` | Định danh bản ghi mới và nội dung `record` khi nguồn gửi. | Giữ nguyên operation và nội dung; chưa tự kết luận cần cộng một lượt khi chưa đối chiếu trạng thái. |
| `update` | Định danh cùng bản ghi và nội dung phiên bản vừa nhận, không kèm nội dung cũ để so sánh. | Giữ nguyên `update`, không tự đổi thành create/delete hoặc coi mỗi update là một tương tác mới. |
| `delete` | Định danh bản ghi bị xóa; không có `record`. | Giữ nguyên `delete` và định danh; không tự điền lại text, bài đích hoặc quan hệ cũ. |

**Collector giữ nguyên thông báo nguồn**, không tra cứu trạng thái để sửa JSON gốc. Delete chỉ nhận diện bản ghi bị xóa; muốn biết bài đích của tương tác phải liên kết với dữ liệu đã nhận trước đó. Chỉ có operation nguồn chưa đủ để tạo một dòng tăng/giảm đầy đủ ngữ cảnh. Không bắt buộc dùng Scylla; cách liên kết lịch sử và tổng hợp sẽ được chốt theo BR ở file 04. [Contract commit và delete của Jetstream](https://github.com/bluesky-social/jetstream/blob/main/lexicons/network/bsky/jetstream/subscribeEvents.json)

`payload.time` của commit trong implementation hiện tại mặc định theo lúc Jetstream thấy dữ liệu, hoặc giá trị timestamp được operator nhập. Vì vậy nó không chứng minh đúng tuyệt đối lúc người dùng bấm đăng. Collector giữ riêng `ingest_time`; bước 03 chuẩn hóa mốc nguồn thành `event_time`. Cách sử dụng thời gian tạo/sửa/xóa trong truy vấn được thiết kế ở file 04. [Ý nghĩa timestamp trong Jetstream](https://github.com/bluesky-social/jetstream/blob/main/event.go).

### B.1. L1 — Bài đăng, reply và quote

**Nguồn và cách nhận:** commit thuộc `app.bsky.feed.post` trong Jetstream. Tác giả ở `payload.did`; nội dung nằm trong `payload.record`. Reply/quote là thông tin có thể xuất hiện trong post, không phải hai collection thu thập riêng.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph SourceLayer["Post nhận từ nguồn"]
        Post["Một post có DID, khóa bài<br/>và nội dung record"]
    end
    subgraph ContentLayer["Dữ liệu cần giữ"]
        Content["Text, ngôn ngữ, hashtag<br/>và giờ client khai báo"]
        Reply["reply: bài parent / root"]
        Quote["embed: bài được quote nếu có"]
    end
    Post --- Content
    Post --- Reply
    Post --- Quote
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    class Post ExternalActor
    class Content,Reply,Quote InternalLayer
    style SourceLayer fill:#F3E8FF,stroke:#595959,color:#222222
    style ContentLayer fill:#D8F8F1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

**Dạng dữ liệu minh họa — trích các field sử dụng của create bài P:**

```json
{
  "$type": "message",
  "payload": {
    "$type": "network.bsky.jetstream.subscribeEvents#commit",
    "seq": 1001,
    "did": "<did-A>",
    "time": "2026-10-20T02:00:02Z",
    "operation": "create",
    "collection": "app.bsky.feed.post",
    "rkey": "<key-P>",
    "record": {
      "$type": "app.bsky.feed.post",
      "text": "Học Spark #DataEngineering",
      "createdAt": "2026-10-20T02:00:00Z",
      "langs": ["vi"],
      "facets": [
        {
          "index": {
            "byteStart": 12,
            "byteEnd": 28
          },
          "features": [
            {
              "$type": "app.bsky.richtext.facet#tag",
              "tag": "DataEngineering"
            }
          ]
        }
      ]
    }
  }
}
```

| Field trong `payload.record` | Định nghĩa / khi có | Dùng cho nghiệp vụ |
|---|---|---|
| `text` | Văn bản bài; có thể rỗng ở bài có nội dung nhúng. | Khớp chủ đề/watchlist, hiển thị bài làm căn cứ. |
| `createdAt` | Giờ tạo do client khai báo. | Hiển thị/kiểm tra; giữ riêng với mốc nguồn của change. |
| `langs` | Danh sách ngôn ngữ được khai báo cho bài; có thể thiếu. | Nhóm ngôn ngữ và bộ lọc. Quy tắc chọn/chuẩn hóa ngôn ngữ thuộc file 03. |
| `facets[].features[]` loại `...#tag`, field `tag` | Hashtag được chú thích trong text; không phải mọi feature đều là hashtag. | Đếm và tìm chủ đề theo hashtag. |
| `tags[]` | Hashtag bổ sung của record, có thể không nằm trong text/facets. | Giữ để không bỏ sót hashtag được nguồn khai báo. |
| `reply.parent.uri` | Bài được trả lời trực tiếp, khi post là reply. | Tạo liên kết reply → bài nhận tương tác. |
| `reply.root.uri` | Bài gốc của thread, khi có reply. | Giữ ngữ cảnh thread; không mặc định cộng thêm một reply cho root. |
| `embed` và URI được tham chiếu | Nội dung nhúng; có thể là quote, ảnh, video hoặc dạng khác. | Nhận diện đúng bài được quote trước khi tạo liên kết quote. |

Tham chiếu định nghĩa các field: [post schema](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/post.json), [hashtag trong rich-text facet](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/richtext/facet.json).

**Dạng reply/quote — trích phần có thể xuất hiện trong `record` của bài R:**

```json
{
  "reply": {
    "root": {
      "uri": "at://<did-A>/app.bsky.feed.post/<key-P>"
    },
    "parent": {
      "uri": "at://<did-A>/app.bsky.feed.post/<key-P>"
    }
  },
  "embed": {
    "$type": "app.bsky.embed.record",
    "record": {
      "uri": "at://<did-C>/app.bsky.feed.post/<key-Q>"
    }
  }
}
```

Ở ví dụ này R trả lời P và quote Q. Với embed loại `app.bsky.embed.record`, URI quote nằm ở `embed.record.uri`; nếu là `app.bsky.embed.recordWithMedia` thì đường dẫn là `embed.record.record.uri`. Phải kiểm tra loại embed và loại record đích trước khi coi đó là quote bài đăng. [Hướng dẫn tạo post/reply/quote](https://github.com/bluesky-social/bsky-docs/blob/main/docs/advanced-guides/posts.md), [record-with-media schema](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/embed/recordWithMedia.json).

**Khi R được sửa:** nguồn gửi `operation=update` của chính post R cùng nội dung vừa nhận. Các URI reply/quote trong nội dung mới cho biết đích của phiên bản đó, không cho biết đích trước khi sửa. Ingestion giữ nguyên payload. Trong phạm vi demo, không thiết kế xử lý đổi đích quan hệ khi update; không cần các bảng Scylla đã đề xuất cho mục đích này. Đây là giả định phạm vi, không phải khẳng định giao thức cấm sửa record. [API putRecord](https://github.com/bluesky-social/atproto/blob/main/lexicons/com/atproto/repo/putRecord.json)

**Khi R bị xóa — trích phần `payload`:**

```json
{
  "$type": "network.bsky.jetstream.subscribeEvents#commit",
  "seq": 1006,
  "did": "<did-B>",
  "time": "2026-10-20T04:00:00Z",
  "operation": "delete",
  "collection": "app.bsky.feed.post",
  "rkey": "<key-R>"
}
```

Thông báo này nhận diện **post nguồn R** qua DID/collection/rkey. Không có `record`, nên cũng không có text, `reply.parent.uri` hay embed để chỉ lại P/Q. Muốn xác định P/Q khi xóa R phải liên kết với quan hệ đã nhận trước đó theo URI của R; không suy ra bài đích từ riêng thông báo delete. Cách xử lý sẽ chốt khi cập nhật BR3. Xóa R khác với xóa P hoặc Q là các bài được R tham chiếu.

**Bàn giao:** giữ JSON của post cùng create/update/delete và metadata vào Kafka → Parquet raw. Text, ngôn ngữ, hashtag và các tham chiếu là input cho bước 03; `topic_id`/`watchlist_id` là ID cấu hình đọc từ Database ứng dụng; các mảng topic khớp và record kiểm tra watchlist là kết quả processing. Các ID cấu hình và kết quả khớp không có sẵn trong record Bluesky.

### B.2. L2 — Like và repost

**Nguồn và cách nhận:** commit của `app.bsky.feed.like` hoặc `app.bsky.feed.repost`. Mỗi like/repost có URI riêng do tài khoản thực hiện sở hữu; `subject` cho biết đối tượng mà tương tác hướng tới.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph ActorLayer["Tài khoản thực hiện"]
        Actor["B — payload.did"]
    end
    subgraph InteractionLayer["Bản ghi tương tác riêng"]
        Interaction["L — URI của like / repost<br/>DID + collection + rkey"]
    end
    subgraph SubjectLayer["Đối tượng nhận tương tác"]
        Subject["P — record.subject.uri<br/>URI bài đích"]
    end
    Actor --- Interaction
    Interaction --- Subject
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef ExternalTechnology fill:#DCEBFC,stroke:#595959,color:#222222
    class Actor ExternalActor
    class Interaction InternalLayer
    class Subject ExternalTechnology
    style ActorLayer fill:#F3E8FF,stroke:#595959,color:#222222
    style InteractionLayer fill:#D8F8F1,stroke:#595959,color:#222222
    style SubjectLayer fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

**Dạng dữ liệu minh họa — phần `payload` của create like L:**

```json
{
  "$type": "network.bsky.jetstream.subscribeEvents#commit",
  "seq": 1002,
  "did": "<did-B>",
  "time": "2026-10-20T02:05:02Z",
  "operation": "create",
  "collection": "app.bsky.feed.like",
  "rkey": "<key-L>",
  "record": {
    "$type": "app.bsky.feed.like",
    "createdAt": "2026-10-20T02:05:00Z",
    "subject": {
      "uri": "at://<did-A>/app.bsky.feed.post/<key-P>"
    }
  }
}
```

| Field nguồn | Định nghĩa | Dùng cho nghiệp vụ |
|---|---|---|
| `payload.did` | Tài khoản tạo like/repost; ở đây là B. | Đếm tài khoản tương tác khác nhau; so với tác giả bài để nhận diện self-engagement. |
| `payload.collection`, `rkey` | Loại và khóa của chính like/repost L. | Định danh L để liên hệ các thông báo tạo/sửa/xóa của cùng bản ghi tương tác. |
| `record.subject.uri` | URI đối tượng nhận tương tác; ở đây là P. | Nối tới bài để lấy tác giả, chủ đề và ngôn ngữ của bài đích. |
| `record.createdAt` | Giờ client khai báo cho tương tác. | Giữ thông tin nguồn, phân biệt với mốc change ở `payload.time`. |

Repost sử dụng loại record/collection `app.bsky.feed.repost` và cũng tham chiếu bài đích qua `subject`. Repost có bản ghi riêng; không nhận một bản sao post P rồi coi đó là repost. Ví dụ like được đối chiếu với [JSON commit trong Jetstream](https://bsky.network/docs/jetstream/); việc sử dụng like/repost trong đề tài theo [quy ước tương tác](../blueskypulse_business_data_vi.md#b-khái-niệm-và-quy-ước-dữ-liệu).

**Khi B bỏ thích — phần `payload` minh họa:**

```json
{
  "$type": "network.bsky.jetstream.subscribeEvents#commit",
  "seq": 1003,
  "did": "<did-B>",
  "time": "2026-10-20T03:00:00Z",
  "operation": "delete",
  "collection": "app.bsky.feed.like",
  "rkey": "<key-L>"
}
```

Delete nhận diện **bản ghi like L**, không phải post P. Theo contract Jetstream, delete không có `record`, vì vậy không có `subject.uri` để chỉ lại P. Ingestion giữ operation và các field định danh gốc; bước xử lý cần dữ liệu đã nhận theo URI của L để tìm bài đích và đóng góp đã ghi nhận. Nếu chưa có dữ liệu đó thì chưa đủ căn cứ gán một đóng góp âm cho một post cụ thể. [Quy định delete của Jetstream](https://github.com/bluesky-social/jetstream/blob/main/lexicons/network/bsky/jetstream/subscribeEvents.json).

**Khi B repost P — trích phần `payload` của create repost S:**

```json
{
  "$type": "network.bsky.jetstream.subscribeEvents#commit",
  "seq": 1004,
  "did": "<did-B>",
  "time": "2026-10-20T03:05:02Z",
  "operation": "create",
  "collection": "app.bsky.feed.repost",
  "rkey": "<key-S>",
  "record": {
    "$type": "app.bsky.feed.repost",
    "createdAt": "2026-10-20T03:05:00Z",
    "subject": {
      "uri": "at://<did-A>/app.bsky.feed.post/<key-P>"
    }
  }
}
```

S có URI `at://<did-B>/app.bsky.feed.repost/<key-S>`; P là URI bài được repost trong `record.subject.uri`. `payload.did` là B, người thực hiện repost, không phải tác giả A của P. Ví dụ lược các field ngoài phạm vi nghiệp vụ như các trích đoạn khác; cấu trúc `createdAt` và `subject` được đối chiếu với [kiểu FeedRepost trong SDK chính thức Indigo](https://github.com/bluesky-social/indigo/blob/main/api/bsky/feedrepost.go).

**Khi B gỡ repost S — trích phần `payload`:**

```json
{
  "$type": "network.bsky.jetstream.subscribeEvents#commit",
  "seq": 1005,
  "did": "<did-B>",
  "time": "2026-10-20T03:10:02Z",
  "operation": "delete",
  "collection": "app.bsky.feed.repost",
  "rkey": "<key-S>"
}
```

Thông báo xóa **S**, không xóa P. Tương tự like, delete repost không chứa `record`/`subject`; bước xử lý cần liên kết với dữ liệu đã nhận của S để biết repost đã nhắm tới P; không bắt buộc dùng Scylla. Bước ingestion chưa tạo `interaction_count` hoặc tự gán `+1/-1`.

Nếu nguồn gửi `operation=update` cho like/repost, vẫn lưu nguyên thao tác và nội dung nhận được. Nhận update không tự có nghĩa là người dùng thực hiện thêm một lượt like/repost; việc giữ nguyên, thêm hoặc rút đóng góp được quyết định ở bước đối chiếu trạng thái.

**Bàn giao:** raw create/update/delete của like/repost vào Kafka → Parquet raw. Một bản ghi tương tác không chứa sẵn tổng like của P, chủ đề của P hay tên A; metadata bài đích được bổ sung theo B.3 trước khi ghi bảng tương tác chuẩn hóa; tổng tương tác được tính ở file 04.

### B.3. L4 — Bổ sung bài đích trước khi nạp tương tác

**Mục đích:** URI trong L2 cho biết bài nào nhận like/repost nhưng không chứa text, hashtag, ngôn ngữ hay tác giả bài đó. Processing gom URI bài đích tối đa một phút hoặc đủ 25 URI khác nhau còn thiếu metadata, gọi `app.bsky.feed.getPosts` qua worker của mình rồi lưu raw L4 trực tiếp Bronze và gắn metadata theo 03 **trước khi insert `interaction_changes` vào ClickHouse**. Reply/quote tách từ L1 cũng đi qua bước này, vì nội dung post nguồn không thay thế metadata của bài đích.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Tương tác đang chờ
        participant Processor as Bộ xử lý L1 và L2
    end
    box rgb(218,244,239) Bổ sung theo đợt
        participant Worker as Worker L4 của processing
        participant AppView as AppView getPosts
    end
    box rgb(192,229,232) Chuẩn hóa và nạp
        participant Raw as Bronze raw L4
        participant Ready as interaction_changes trong ClickHouse
    end
    Processor->>Processor: Tra cache và gom URI thiếu: 25 URI hoặc tối đa một phút
    Processor->>Worker: URI còn thiếu metadata
    loop Mỗi nhóm tối đa 25 URI
        Worker->>AppView: HTTP GET getPosts
        AppView-->>Worker: Các post truy xuất được
        Worker->>Raw: Lưu request, response gốc và fetched_at
    end
    Worker-->>Processor: Metadata từ response đã lưu raw
    Processor->>Processor: Gắn metadata vào từng tương tác
    alt Đủ metadata bắt buộc
        Processor->>Ready: Record tương tác đã bổ sung
    else URI chưa lấy được
        Processor->>Processor: Giữ tương tác chờ bổ sung
    end
```

</div>

**Ranh giới triển khai:** collector nhận Jetstream/backfill; worker thuộc processing gọi AppView, lưu raw L4 trực tiếp Bronze rồi chuẩn hóa theo [03/D](03_processing_vi.md#d-l4--gom-một-phút-bổ-sung-trước-khi-nạp). Không publish request/response L4 qua Kafka.

**Cách gom và gọi API**

- Đợt gom chờ tối đa một phút từ URI lâu nhất hoặc gửi sớm khi đủ 25 URI khác nhau còn thiếu metadata; không phải cam kết chỉ có một HTTP request. `getPosts` nhận tối đa **25 URI/request**; 60 URI duy nhất cần ít nhất 3 request nếu đều phải lấy, chưa tính retry. [Schema getPosts](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/getPosts.json)
- Chỉ đưa URI **post đích** vào danh sách, không đưa URI bản ghi like/repost nguồn. 100 like và 30 repost tới cùng P chỉ cần một P trong danh sách.
- Tận dụng snapshot đã có từ L1 hoặc L4 nếu đủ field theo contract 03; không yêu cầu lại P cho mỗi tương tác. Gộp cả yêu cầu đang chờ để tránh gọi song song trùng URI.
- Mỗi tương tác vẫn giữ một record riêng sau khi gắn metadata; loại trùng URI cho API không phải dedup event.
- Response có thể không trả đủ URI đã yêu cầu. Lỗi HTTP, bài không truy xuất được hoặc thiếu field bắt buộc thì giữ các tương tác liên quan trong nhóm chờ, chưa ghi vào `interaction_changes`. Không gán text/tác giả giả và không kết luận đó là một event delete.
- API và các lần retry vẫn có giới hạn vận hành/rate limit; gom một phút không loại bỏ quota hoặc bảo đảm xử lý kịp mọi lưu lượng. Chưa chốt số lần retry, mức song song hay thời gian giữ chờ.

**JSON yêu cầu minh họa** — mô tả HTTP GET, không phải JSON body:

```json
{
  "method": "GET",
  "endpoint": "app.bsky.feed.getPosts",
  "query": {
    "uris": ["at://<did-A>/app.bsky.feed.post/<key-P>"]
  }
}
```

**JSON response — trích các field dùng để bổ sung:**

```json
{
  "posts": [
    {
      "uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
      "author": {"did": "<did-A>"},
      "record": {
        "$type": "app.bsky.feed.post",
        "text": "Học Spark #DataEngineering",
        "createdAt": "2026-10-20T02:00:00Z",
        "langs": ["vi"],
        "tags": ["DataEngineering"]
      }
    }
  ]
}
```

| Field nguồn | Dữ liệu cần bổ sung ở 03 |
|---|---|
| `posts[].uri` | Ghép response về đúng `subject_uri`; không ghép theo vị trí mảng. |
| `posts[].author.did` | Tác giả **bài đích**, dùng nhận diện tác giả và đếm tác giả ở BR4. |
| `posts[].record.text` | Nội dung bài đích để hiển thị và khớp danh mục chủ đề. Text rỗng vẫn có thể hợp lệ. |
| `posts[].record.createdAt` | Giờ tạo do record bài đích khai báo; dùng lọc tập bài, khác giờ tương tác. |
| `record.langs`, hashtag facets và `record.tags` | Ngôn ngữ/hashtag chuẩn hóa theo cùng quy tắc L1. Thiếu ngôn ngữ là `unknown`, không phải lỗi thiếu cả post. |
| `fetched_at` | Metadata tiếp nhận của snapshot L4, không thay giờ tạo bài hoặc giờ tương tác. |

Danh mục `topic_dictionary` do nhóm hoặc người dùng tạo và lưu trong **Database ứng dụng của nhóm**. Backend/bước xử lý đọc bộ cấu hình này để suy `subject_topic_ids`; `getPosts` chỉ trả bài đích, không trả danh mục chủ đề hoặc watchlist của dự án. Không cộng các counter like/repost/reply/quote của AppView vào số create tự thu thập từ Jetstream. [Cấu trúc post view](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/defs.json)

`getProfiles` vẫn gọi theo nhu cầu khi cần handle/tên hiển thị; không chặn xử lý một tương tác chỉ vì chưa có hồ sơ hiển thị. DID tác giả trong `getPosts` đã đủ cho các khóa nghiệp vụ hiện tại.

**Ranh giới raw và chuẩn hóa:** JSON Jetstream và response L4 được giữ nguyên ở raw. `interaction_changes` là output chuẩn hóa đã gắn metadata, không phải payload raw do Bluesky gửi. Bài chỉ biết qua L4 không được giả thành một event L1 create; BR4 sẽ ghi rõ tập bài đã biết qua L1/L4 khi tổng hợp.
