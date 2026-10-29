# Tài Liệu Thiết Kế BlueskyPulse — Tổng thể data plane

**Phiên bản:** 1.2.0

**Ngày cập nhật:** 2026-10-29

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Layout đã xác nhận; nội dung thiết kế dưới đây là đề xuất để thảo luận.

Tài liệu mô tả data plane ở mức tổng thể: dữ liệu vào từ đâu, đi qua các bước nào, được lưu ở đâu và trở thành kết quả cho ứng dụng như thế nào. Căn cứ nghiệp vụ là [nghiệp vụ và dữ liệu BlueskyPulse](../blueskypulse_business_data_vi.md); công nghệ lấy từ [đề xuất kiến trúc](../blueskypulse_architecture_proposal_vi.md).

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Mục tiêu và phạm vi](#a-mục-tiêu-và-phạm-vi)
- [B. Đầu vào và đầu ra toàn hệ thống](#b-đầu-vào-và-đầu-ra-toàn-hệ-thống)
- [C. Sơ đồ luồng dữ liệu xuyên suốt](#c-sơ-đồ-luồng-dữ-liệu-xuyên-suốt)
- [D. Vai trò các thành phần](#d-vai-trò-các-thành-phần)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-10-20 | Nhóm BlueskyPulse | Tạo khung tài liệu theo layout đã xác nhận. |
| 1.1.0 | 2026-10-20 | Nhóm BlueskyPulse | Bổ sung mục tiêu, input/output, luồng xuyên suốt và vai trò thành phần; mỗi mục có sơ đồ minh họa. |
| 1.2.0 | 2026-10-29 | Nhóm BlueskyPulse | Bản raw (Bronze) do Kafka Connect S3 sink ghi vào MinIO dạng gzip JSONL theo giờ, thay cho Spark ghi Parquet raw trên đĩa; Kafka giữ raw 1 ngày. |

## A. Mục tiêu và phạm vi

**Mục tiêu:** thiết kế đường đi từ dữ liệu công khai trên Bluesky đến dữ liệu phân tích mà ứng dụng có thể sử dụng. Đầu ra phục vụ việc theo dõi thảo luận, nhận biết biến động và tìm bài/tác giả để người dùng xem xét.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph SourceScope["Dữ liệu đầu vào"]
        PublicData["Bài đăng, tương tác<br/>và thay đổi tài khoản"]
    end
    subgraph DataPlaneScope["Phạm vi data plane"]
        Preparation["Thu thập, lưu và chuẩn bị dữ liệu"]
        Analysis["Liên kết và tạo kết quả phân tích"]
    end
    subgraph UsageScope["Sử dụng kết quả"]
        Application["Ứng dụng hiển thị số liệu,<br/>bài làm căn cứ và cảnh báo"]
        User["Người dùng xem xét<br/>và ra quyết định"]
    end
    PublicData --- Preparation
    Preparation --- Analysis
    Analysis --- Application
    Application --- User
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    class PublicData,User ExternalActor
    class Preparation,Analysis InternalLayer
    class Application InterfaceLayer
    style SourceScope fill:#F3E8FF,stroke:#595959,color:#222222
    style DataPlaneScope fill:#D8F8F1,stroke:#595959,color:#222222
    style UsageScope fill:#FBE7C1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Đọc hình từ trên xuống: dữ liệu nguồn được chuẩn bị và phân tích trước khi ứng dụng đưa kết quả tới người dùng. **Data plane** ở đây bao gồm việc thu thập, lưu, biến đổi và cung cấp dữ liệu cho ứng dụng. Người dùng dùng kết quả để đánh giá tình hình; hệ thống không tự quyết định chiến lược truyền thông hay lựa chọn đối tác thay họ.

Phạm vi bản thiết kế này gồm luồng dữ liệu mới, dữ liệu lưu ở từng chặng và luồng ứng dụng đọc kết quả. Các chi tiết được tiếp tục trong bộ tài liệu đã chốt:

| Tài liệu | Phần thiết kế tiếp theo |
|---|---|
| [02 — Thu thập và tiếp nhận](02_ingestion_vi.md) | Luồng dữ liệu cần lấy, hình dạng dữ liệu và các field cần cho nghiệp vụ. |
| [03 — Xử lý và biến đổi](03_processing_vi.md) | Các bước Transform, input/output và quy tắc xử lý; khả năng xử lý lại dữ liệu khi cần. |
| [04 — Tạo kết quả và phục vụ nghiệp vụ](04_serving_vi.md) | Câu hỏi, input, phép tính và output của từng BR. |

Lịch chạy, thời hạn lưu, tài nguyên máy, schema vật lý và cấu hình triển khai được xác định ở giai đoạn sau. Mục này xác định trách nhiệm đề xuất của các chặng và đường đi của dữ liệu.

## B. Đầu vào và đầu ra toàn hệ thống

Hệ thống có ba nhóm input: **dữ liệu nguồn**, **cấu hình nghiệp vụ** và **yêu cầu truy vấn**. Hai nhóm sau do ứng dụng/người dùng cung cấp, có vai trò khác với các bản ghi thu thập từ Bluesky.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph Inputs["Đầu vào"]
        SourceData["Dữ liệu Bluesky<br/>Bài, tương tác, tài khoản"]
        Rules["Cấu hình nghiệp vụ<br/>Chủ đề, watchlist, ngưỡng"]
        Filters["Yêu cầu truy vấn<br/>Khoảng thời gian, chủ đề, ngôn ngữ"]
    end
    subgraph System["BlueskyPulse"]
        DataPlane["Thu thập, xử lý<br/>và truy vấn dữ liệu"]
    end
    subgraph Outputs["Đầu ra"]
        Metrics["Số liệu, xếp hạng,<br/>biểu đồ và heatmap"]
        Evidence["Bài đăng, tác giả<br/>làm căn cứ"]
        Alerts["Cảnh báo biến động<br/>theo watchlist"]
    end
    SourceData --- DataPlane
    Rules --- DataPlane
    Filters --- DataPlane
    DataPlane --- Metrics
    DataPlane --- Evidence
    DataPlane --- Alerts
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    class SourceData,Rules,Filters ExternalActor
    class DataPlane InternalLayer
    class Metrics,Evidence,Alerts InterfaceLayer
    style Inputs fill:#F3E8FF,stroke:#595959,color:#222222
    style System fill:#D8F8F1,stroke:#595959,color:#222222
    style Outputs fill:#FBE7C1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

| Nhóm input | Dữ liệu sử dụng | Vai trò |
|---|---|---|
| **Luồng nguồn chính — Jetstream** | Các thay đổi của bài, like, repost và tài khoản; thông tin reply/quote nằm trong bài. | Cung cấp dữ liệu để hình thành tập bài và tương tác phục vụ phân tích. |
| **Nguồn bổ sung — AppView** | Thông tin bài/tài khoản cần tra thêm khi dữ liệu đã nhận chưa đủ. | Bổ sung ngữ cảnh cho dữ liệu; phân biệt với phần trực tiếp quan sát qua stream. |
| **Cấu hình nghiệp vụ** | Bộ từ khóa chủ đề; watchlist là danh sách thương hiệu/từ khóa cần theo dõi; điều kiện cảnh báo. | Xác định bài thuộc nhóm nào và khi nào cần cảnh báo. |
| **Yêu cầu truy vấn** | Khoảng thời gian, chủ đề, ngôn ngữ và loại kết quả muốn xem. | Chọn tập dữ liệu và cách trình bày kết quả cho request hiện tại. |

| Nhóm output | Dữ liệu trả cho ứng dụng |
|---|---|
| **Số liệu phân tích** | Xu hướng chủ đề, mức nhắc đến thương hiệu, bài nổi bật, so sánh ngôn ngữ, heatmap hoạt động và danh sách tác giả theo chủ đề. |
| **Dữ liệu làm căn cứ** | Bài, tác giả và các thành phần số liệu để người dùng kiểm tra kết quả. |
| **Cảnh báo** | Watchlist có biến động, số liệu dẫn tới cảnh báo và các bài liên quan. |
| **Thông tin phạm vi kết quả** | Khoảng đang xem, mốc cập nhật và thông tin phần dữ liệu đã quan sát được. |

Ví dụ: hệ thống nhận bài về “Spark”, cấu hình xếp bài đó vào chủ đề Data Engineering, còn người dùng chọn xem chủ đề này trong một khoảng thời gian. Output là số liệu của tập bài phù hợp cùng các bài làm căn cứ. Việc người dùng đổi bộ lọc không đồng nghĩa phải thu thập lại dữ liệu nguồn.

## C. Sơ đồ luồng dữ liệu xuyên suốt

Luồng được chia thành **thu thập–xử lý** và **đọc kết quả**. Luồng đầu tạo và cập nhật dữ liệu phân tích; luồng sau sử dụng dữ liệu đó để phục vụ ứng dụng. Các sơ đồ mô tả thứ tự logic, chưa quy định cách tách job hay cấu hình chạy.

**Luồng thu thập và xử lý dữ liệu mới:**

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nguồn và tiếp nhận
        participant Jetstream as Jetstream
        participant Collector as Python collector
        participant Kafka as Kafka
    end
    box rgb(218,244,239) Xử lý và lưu lịch sử
        participant Connect as Kafka Connect
        participant RawStore as MinIO raw
        participant Spark as Spark
        participant Archive as Parquet trên đĩa
    end
    box rgb(192,229,232) Dữ liệu phân tích
        participant ClickHouse as ClickHouse
    end
    Jetstream->>Collector: 1. WebSocket: thay đổi dữ liệu
    Collector->>Kafka: 2. Publish: raw và metadata tiếp nhận
    Kafka->>Connect: 3a. Đọc raw message
    Connect->>RawStore: 4. Lưu dữ liệu thô
    Kafka->>Spark: 3b. Đọc dữ liệu cần xử lý
    Spark->>Spark: 5. Kiểm tra, chuẩn hóa, trích quan hệ
    Spark->>Archive: 6a. Lưu thay đổi đã chuẩn hóa
    Spark->>ClickHouse: 6b. Load thay đổi đã chuẩn hóa
    ClickHouse->>ClickHouse: 7. Dựng trạng thái, nối quan hệ<br/>và tổng hợp khi truy vấn
```

</div>

| Chặng | Input → xử lý → output | Công đoạn DE |
|---|---|---|
| **1–2. Tiếp nhận nguồn** | JSON nguồn → collector nhận và thêm thông tin tiếp nhận → raw message trong Kafka. | **Extract + Load** vào nơi tiếp nhận. |
| **3a–4. Lưu input** | Raw message từ Kafka → Kafka Connect (S3 sink) ghi nguyên byte → file gzip JSONL theo giờ trong MinIO. Spark đọc Kafka riêng ở 3b để chuẩn hóa. | **Load** dữ liệu thô. |
| **5. Chuẩn bị dữ liệu** | Raw → kiểm tra, chuẩn hóa và trích thông tin bài/quan hệ tương tác → thay đổi chuẩn hóa. | **Transform** bằng Spark. |
| **6a–6b. Lưu dữ liệu chuẩn hóa** | Thay đổi chuẩn hóa → lưu file để dùng lại, đồng thời nạp vào kho truy vấn → lịch sử Parquet và dữ liệu chi tiết trong ClickHouse. | **Load** dữ liệu chuẩn hóa. |
| **7. Tạo dữ liệu phân tích** | Dữ liệu chi tiết → xác định bài/tương tác còn được tính, nối quan hệ và tổng hợp → kết quả nghiệp vụ. | **Transform** bằng view/SQL trong ClickHouse theo đề xuất này. |

**Raw** là dữ liệu thô đã nhận; **metadata tiếp nhận** mô tả nguồn và lần nhận. Trong cách gọi Bronze/Silver/Gold: file thô là Bronze, lịch sử chuẩn hóa là Silver, kết quả phân tích là Gold. Bronze nằm trong MinIO (object storage tương thích S3); Silver Parquet nằm trên đĩa. Kafka chỉ giữ raw 1 ngày, dữ liệu cũ hơn đọc lại từ MinIO. ClickHouse nhận dữ liệu chi tiết đã chuẩn hóa và tạo Gold qua truy vấn, không chỉ nhận sẵn số tổng cuối cùng.

Ví dụ ở mức tổng quan: cùng một bài có thể được thông báo tạo rồi sửa; một like có thể được tạo rồi xóa. Chặng 7 cần hiểu các thay đổi đó để số bài và số tương tác phản ánh tập đang được tính. Cách xác định trạng thái và nối quan hệ sẽ được phân tích trong file 03.

AppView là nhánh bổ sung khi cần: thành phần thu thập gọi API, giữ thông tin nguồn của kết quả và đưa dữ liệu bổ sung qua bước kiểm tra trước khi sử dụng. Luồng chính không phụ thuộc việc phải gọi AppView cho mọi bản ghi. Phạm vi thu thập cụ thể được thiết kế trong file 02.

**Luồng ứng dụng đọc kết quả:**

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Ứng dụng
        participant Dashboard as Dashboard
        participant Backend as Spring Boot
    end
    box rgb(218,244,239) Kho dữ liệu
        participant Postgres as PostgreSQL
        participant ClickHouse as ClickHouse
    end
    Dashboard->>Backend: HTTP: loại kết quả và bộ lọc
    Backend->>Postgres: Đọc cấu hình nghiệp vụ liên quan
    Postgres-->>Backend: Rule chủ đề / watchlist
    Backend->>ClickHouse: SQL: truy vấn phân tích theo bộ lọc
    ClickHouse-->>Backend: Số liệu và dữ liệu làm căn cứ
    Backend-->>Dashboard: JSON kết quả và thông tin cập nhật
```

</div>

Luồng thu thập tiếp tục chạy dù dashboard đang đóng. Với cảnh báo, worker trong Spring Boot đọc dữ liệu phân tích và cấu hình watchlist, kiểm tra điều kiện rồi lưu kết quả cảnh báo vào PostgreSQL; việc này độc lập với request xem màn hình. Chi tiết tính từng kết quả thuộc file 04.

Bản raw trong MinIO và Silver Parquet cũng là input để Spark xử lý lại khi cần sửa cách chuẩn hóa hoặc áp dụng quy tắc mới cho lịch sử. Đây là khả năng hỗ trợ của pipeline; phạm vi và luồng xử lý lại sẽ nằm trong file 03, chưa tách thành một lớp xử lý bắt buộc trong sơ đồ tổng quan này.

## D. Vai trò các thành phần

Sơ đồ dưới đây thể hiện quan hệ giữa các thành phần; thứ tự xử lý đã mô tả ở C. Các nơi lưu file và database được tách khỏi công cụ xử lý để thấy rõ dữ liệu nằm ở đâu.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph SourceLayer["Nguồn dữ liệu"]
        Bluesky["Bluesky<br/>Jetstream / AppView"]
    end
    subgraph IngestionLayer["Thu thập và tiếp nhận"]
        Collector["Python collector"]
        Kafka[("Kafka")]
        Connect["Kafka Connect<br/>S3 sink"]
    end
    subgraph ProcessingLayer["Xử lý"]
        Spark["Spark / PySpark"]
    end
    subgraph StorageLayer["Lưu trữ"]
        RawStore[("MinIO<br/>Raw gzip JSONL")]
        Archive[("Parquet trên đĩa<br/>Lịch sử chuẩn hóa")]
        ClickHouse[("ClickHouse<br/>Dữ liệu chi tiết và truy vấn phân tích")]
        Postgres[("PostgreSQL<br/>Cấu hình và cảnh báo")]
    end
    subgraph ApplicationLayer["Phục vụ ứng dụng"]
        Backend["Spring Boot<br/>API và alert worker"]
        Dashboard["Dashboard"]
    end
    Bluesky --- Collector
    Collector --- Kafka
    Kafka --- Connect
    Connect --- RawStore
    Kafka --- Spark
    RawStore --- Spark
    Spark --- Archive
    Spark --- ClickHouse
    ClickHouse --- Backend
    Postgres --- Backend
    Backend --- Dashboard
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef ExternalTechnology fill:#DCEBFC,stroke:#595959,color:#222222
    class Bluesky,Dashboard ExternalActor
    class Collector,Backend InterfaceLayer
    class Spark,Connect InternalLayer
    class Kafka,RawStore,Archive,ClickHouse,Postgres ExternalTechnology
    style SourceLayer fill:#F3E8FF,stroke:#595959,color:#222222
    style IngestionLayer fill:#FBE7C1,stroke:#595959,color:#222222
    style ProcessingLayer fill:#D8F8F1,stroke:#595959,color:#222222
    style StorageLayer fill:#DCEBFC,stroke:#595959,color:#222222
    style ApplicationLayer fill:#FBE7C1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

| Thành phần | Trách nhiệm trong đề xuất | Dữ liệu trao đổi chính |
|---|---|---|
| **Jetstream / AppView** | Cung cấp dữ liệu công khai từ Bluesky; Jetstream là luồng chính, AppView bổ sung khi cần. | Thay đổi bài/tương tác/tài khoản; thông tin bổ sung về bài/tài khoản. |
| **Python collector** | Nhận dữ liệu nguồn và chuyển vào pipeline cùng thông tin tiếp nhận. | JSON nguồn → raw message trong Kafka. |
| **Kafka** | Tiếp nhận và phân phối dữ liệu từ collector tới Kafka Connect và Spark, tách nhịp nhận và xử lý. Giữ raw 1 ngày. | Raw message và vị trí của message trong luồng. |
| **Kafka Connect (S3 sink)** | Sao lưu nguyên byte các raw topic vào MinIO, chia file theo giờ UTC; mỗi file mang topic, partition và offset bắt đầu. | Raw message → object gzip JSONL. |
| **MinIO** | Object storage tương thích S3, lưu bản raw (Bronze) lâu hơn thời gian giữ của Kafka. | File raw để tra lại, xử lý lại hoặc phát lại vào Kafka. |
| **Spark / PySpark** | Kiểm tra, chuẩn hóa và trích quan hệ; tạo input nhất quán cho phân tích. Đọc lại raw trong MinIO khi cần xử lý lại. | Raw → thay đổi chuẩn hóa trong Parquet và ClickHouse. |
| **Parquet trên đĩa** | Lưu lịch sử chuẩn hóa để tra lại hoặc tái sử dụng. Parquet là định dạng file; local filesystem là nơi lưu ban đầu. | File dữ liệu do Spark đọc/ghi. |
| **ClickHouse** | Lưu dữ liệu chi tiết chuẩn hóa; dùng view/SQL để dựng trạng thái, nối bài–tương tác và tạo số liệu nghiệp vụ. | Thay đổi chuẩn hóa → tập dữ liệu được tính → kết quả phân tích. |
| **PostgreSQL** | Lưu cấu hình do ứng dụng quản lý và kết quả cảnh báo. | Từ điển chủ đề, watchlist, điều kiện và lịch sử cảnh báo. |
| **Spring Boot** | Nhận request, đọc cấu hình, truy vấn ClickHouse và trả API; worker kiểm tra điều kiện cảnh báo. | Bộ lọc/cấu hình + kết quả phân tích → JSON hoặc cảnh báo được lưu. |
| **Dashboard** | Cho người dùng chọn bộ lọc và xem số liệu, bài làm căn cứ, cảnh báo. | Request tới API và dữ liệu trả về để hiển thị. |

Theo phân công này, phần đọc và chuẩn hóa JSON thuộc Spark; phần dựng dữ liệu được tính và truy vấn phân tích thuộc ClickHouse; điều phối request/cảnh báo thuộc Spring Boot. Đây là phân công đề xuất để tiếp tục thiết kế các file 02–04, chưa phải kết quả triển khai hay lựa chọn đã được benchmark.
