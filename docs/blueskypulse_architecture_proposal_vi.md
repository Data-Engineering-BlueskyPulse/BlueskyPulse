# Tài Liệu Thiết Kế BlueskyPulse — Đề xuất kiến trúc tổng thể và tech stack

**Phiên bản:** 1.1.3

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Đề xuất để thảo luận; chưa benchmark trên dữ liệu và phần cứng của nhóm.

**Căn cứ:** [Nghiệp vụ và dữ liệu](blueskypulse_business_data_vi.md), [mục K của kế hoạch](blueskypulse_project_plan_vi.md#k-đối-chiếu-yêu-cầu-môn-học) và [tóm tắt yêu cầu môn học](project_requirements_summary_vi.md). Các lựa chọn dưới đây được đánh giá theo sáu BR, không lấy stack cũ làm ràng buộc. Phạm vi là vai trò các thành phần, quan hệ giữa chúng và phương án đánh giá.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Cơ sở lựa chọn](#a-cơ-sở-lựa-chọn)
- [B. Kiến trúc tổng thể đề xuất](#b-kiến-trúc-tổng-thể-đề-xuất)
  - [B.1. Tech stack chính](#b1-tech-stack-chính)
    - [B.1.1. Lựa chọn lưu lịch sử cho dự án nghiên cứu](#b11-lựa-chọn-lưu-lịch-sử-cho-dự-án-nghiên-cứu)
  - [B.2. Sơ đồ thành phần](#b2-sơ-đồ-thành-phần)
  - [B.3. Ranh giới trách nhiệm](#b3-ranh-giới-trách-nhiệm)
- [C. Đánh giá các công nghệ được gợi ý](#c-đánh-giá-các-công-nghệ-được-gợi-ý)
  - [C.1. ClickHouse](#c1-clickhouse)
  - [C.2. ScyllaDB](#c2-scylladb)
  - [C.3. Hazelcast](#c3-hazelcast)
  - [C.4. k6](#c4-k6)
- [D. Ánh xạ kiến trúc vào sáu nghiệp vụ](#d-ánh-xạ-kiến-trúc-vào-sáu-nghiệp-vụ)
- [E. Phương án thay thế và bonus](#e-phương-án-thay-thế-và-bonus)
- [F. Đối chiếu yêu cầu môn học và đánh giá](#f-đối-chiếu-yêu-cầu-môn-học-và-đánh-giá)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| 1.0.0 | 2026-10-17 | Đề xuất kiến trúc theo nghiệp vụ; đánh giá ClickHouse, ScyllaDB, Hazelcast, k6; xác định phương án so sánh và đối chiếu môn học. |
| 1.1.0 | 2026-10-17 | Chọn ScyllaDB thay PostgreSQL cho dữ liệu vận hành; chuyển backend sang Java Spring Boot; bổ sung local filesystem, HDFS và SeaweedFS cho lưu lịch sử tự vận hành. |
| 1.1.1 | 2026-10-17 | Làm rõ PostgreSQL là lựa chọn chính; ScyllaDB là phương án thay thế để cân nhắc, chưa chốt sử dụng. |
| 1.1.2 | 2026-10-31 | Thống nhất processing và ClickHouse dùng UTC; tách thời gian lưu trữ/phân tích khỏi múi giờ hiển thị tại frontend. |

## A. Cơ sở lựa chọn

**Đề xuất chọn Kafka + Spark + ClickHouse làm lõi Data Engineering, PostgreSQL cho dữ liệu vận hành ứng dụng, và Parquet trên local filesystem làm phương án lưu lịch sử ban đầu.** ScyllaDB là phương án thay thế PostgreSQL để nhóm cân nhắc. Java Spring Boot cùng React tạo ứng dụng nghiệp vụ; k6, công cụ replay và bộ quan sát hệ thống phục vụ đánh giá. Các lựa chọn lưu trữ mở rộng ưu tiên phần mềm miễn phí, tự vận hành trên máy sẵn có của nhóm hoặc phòng lab.

Lựa chọn này dựa trên bốn đặc điểm:

1. **Phần lớn truy vấn là phân tích (OLAP):** tổng hợp theo thời gian/chủ đề/ngôn ngữ, tính trung bình, đếm người khác nhau, xếp hạng và xem dữ liệu làm căn cứ. ClickHouse có vai trò rộng hơn chỉ rollup ngày/giờ.
2. **Độ mới dữ liệu quan trọng nhất với BR1–BR2:** nghiệp vụ cần gần thời gian thực, chưa yêu cầu phản ứng trong vài mili giây. Giả định ban đầu là mục tiêu p95 từ nhận sự kiện tới kết quả mới dưới 60 giây; cần xác nhận bằng đo thực tế.
3. **Sự kiện có thể trùng, đến trễ và bị xóa:** cần xử lý dữ liệu có trạng thái, lưu lịch sử để đối soát và hiệu chỉnh kết quả.
4. **Nhóm ba người cần hoàn thành sáu BR và đánh giá được:** ưu tiên một processing engine dùng cho cả streaming lẫn batch, cùng một analytical database phục vụ sáu BR.

Mục K liệt kê Cassandra và Spark ở cột “Cách đáp ứng” của đề xuất cũ. Theo [bản tóm tắt yêu cầu môn học, B.2](project_requirements_summary_vi.md#b2-dữ-liệu-và-giải-pháp-data-engineering), danh sách công nghệ trong môn học là ví dụ tham khảo. Vì vậy, ClickHouse có thể được đề xuất ở vai trò quản lý dữ liệu, kèm lý do lựa chọn và đánh giá; việc thay công nghệ không tự làm mất yêu cầu môn học.

## B. Kiến trúc tổng thể đề xuất

### B.1. Tech stack chính

| Vai trò | Công nghệ đề xuất | Trách nhiệm trong BlueskyPulse |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| Thu thập và bổ sung dữ liệu | **Python**, WebSocket/HTTP clients | Nhận Jetstream; lấy thêm bài/profile qua AppView khi cần; ghi nhận gián đoạn nguồn. |
| Luồng sự kiện | **Apache Kafka** | Tách tốc độ thu thập và xử lý; lưu sự kiện trong thời hạn cấu hình; cho phép replay và tạo tải thử. |
| Xử lý dữ liệu | **Apache Spark Structured Streaming + Spark batch**, dùng PySpark | Làm sạch, loại trùng, gán chủ đề/ngôn ngữ, liên kết tương tác với bài; xử lý thay đổi và tính lại dữ liệu. |
| Lưu lịch sử để đối soát | **Apache Parquet + local filesystem** cho bản đầu; **Apache Hadoop HDFS** hoặc **SeaweedFS** khi cần kho dùng chung | Chỉ giữ raw Bronze và metadata để truy vết, replay và chạy batch; Silver được insert trực tiếp vào ClickHouse, không lưu Parquet chuẩn hóa. Dùng ổ đĩa máy nhóm/phòng lab; các lựa chọn được so sánh tại B.1.1. |
| Kho phân tích và phục vụ truy vấn | **ClickHouse** | Dữ liệu phân tích chi tiết và tổng hợp; rollup, baseline, top bài/tác giả, thống kê ngôn ngữ, heatmap, truy vấn drill-down. |
| Dữ liệu vận hành ứng dụng | **PostgreSQL — lựa chọn chính**; **ScyllaDB — phương án thay thế** | Watchlist, bộ từ khóa có phiên bản, ngưỡng và lịch sử/trạng thái cảnh báo. Nếu chọn ScyllaDB, tổ chức dữ liệu theo truy vấn người dùng/watchlist/chủ đề và thời gian; xem C.2. |
| API và logic ứng dụng | **Java + Spring Boot**, gồm thành phần xử lý cảnh báo (alert worker) | Phục vụ truy vấn, quản lý cấu hình; worker kiểm tra ngưỡng và ghi cảnh báo ngay cả khi không có người mở dashboard. API và worker có thể dùng chung codebase Java. |
| Giao diện nghiệp vụ | **React + TypeScript + Apache ECharts** | Sáu màn hình, bộ lọc, biểu đồ, heatmap và xem dữ liệu làm căn cứ. |
| Quan sát hệ thống | **Prometheus + Grafana** | Thu thập và trình bày throughput, lag, độ trễ, lỗi, tài nguyên, thời gian hiệu chỉnh dữ liệu. |
| Đánh giá hiệu năng | **Grafana k6 + Python/Kafka replay producer** | k6 tạo tải API; replay producer tạo tải sự kiện kiểm soát được cho pipeline. |

Kafka phù hợp vai trò lưu và phân phối event stream có thể đọc lại. Spark dùng chung nền tảng DataFrame/SQL cho batch và streaming, phù hợp việc so sánh hai cách xử lý trong phạm vi nhóm. Đây là lý do chọn lại hai công nghệ này sau khi xem nghiệp vụ. [Kafka overview](https://kafka.apache.org/documentation/), [Spark Structured Streaming](https://spark.apache.org/docs/latest/streaming/index.html).

PostgreSQL giữ dữ liệu vận hành (operational data); ClickHouse phục vụ dữ liệu phân tích (analytical data). Nhóm có thể chọn ScyllaDB thay PostgreSQL nếu phù hợp với các mẫu truy vấn và định hướng nghiên cứu; hai lựa chọn này cùng đảm nhiệm một vai trò, không yêu cầu chạy đồng thời. Backend chọn Java Spring Boot theo kinh nghiệm Java của nhóm; collector và phần xử lý PySpark tiếp tục có vai trò riêng. React/ECharts phục vụ các màn hình có bộ lọc và drill-down. Đây là lựa chọn theo phạm vi và năng lực nhóm, chưa phải kết luận benchmark giữa các framework. [PostgreSQL transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html), [ScyllaDB data modeling](https://docs.scylladb.com/stable/get-started/data-modeling/), [Spring Boot](https://spring.io/projects/spring-boot/), [Apache ECharts](https://echarts.apache.org/en/index.html).

#### B.1.1. Lựa chọn lưu lịch sử cho dự án nghiên cứu

**Ưu tiên Parquet trên local filesystem cho bản đầu chạy trên một máy.** Parquet là định dạng file; local filesystem, HDFS và SeaweedFS là các lựa chọn nơi lưu file. Nhóm chỉ cần chọn một phương án phù hợp với môi trường thí nghiệm.

| Phương án | Khi phù hợp | Chi phí và giới hạn cần cân nhắc |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| **Local filesystem + Parquet — lựa chọn ban đầu** | Thu thập và xử lý trên một máy nhóm/phòng lab; cần nhanh chóng có dữ liệu cho sáu BR. | Tận dụng ổ đĩa sẵn có, không cần thuê dịch vụ lưu trữ. Dung lượng và độ bền phụ thuộc máy; cần bản sao dữ liệu quan trọng. Các tiến trình xử lý phải truy cập được cùng vùng dữ liệu. |
| **Apache Hadoop HDFS + Parquet — lựa chọn cho cụm máy** | Có nhiều máy lab và muốn nghiên cứu đọc/ghi dữ liệu phân tán cùng Spark. | Phần mềm thuộc Apache Hadoop, tự vận hành; cần tài nguyên cho các thành phần HDFS và dung lượng sao chép dữ liệu. Hợp với đọc/ghi file lớn và xử lý batch. |
| **SeaweedFS + Parquet — lựa chọn object storage tự vận hành** | Muốn có một kho dùng chung với S3 API trên máy của nhóm, thuận tiện để nhiều thành phần truy cập. | Bản mã nguồn mở dùng giấy phép Apache 2.0; tận dụng ổ đĩa sẵn có. Cần thêm dịch vụ lưu trữ và công sức quản lý/sao lưu; mức tương thích với connector Spark phải kiểm tra khi chốt phiên bản. |

HDFS cung cấp filesystem phân tán trên phần cứng phổ thông. SeaweedFS hỗ trợ object storage với S3 API và có thể tự vận hành. **S3-compatible là khả năng tương thích API, không bắt buộc thuê Amazon S3.** [HDFS Architecture](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HdfsDesign.html), [SeaweedFS repository và giấy phép](https://github.com/seaweedfs/seaweedfs).

Với dự án nghiên cứu, chọn local filesystem trước; chuyển sang HDFS khi thí nghiệm trên nhiều máy hoặc SeaweedFS khi cần object storage dùng chung. Một thư mục local trên một máy không tự trở thành kho chia sẻ cho Spark worker ở máy khác. Các phương án tự vận hành tránh phí thuê cloud nhưng vẫn sử dụng dung lượng đĩa, RAM, điện và thời gian quản trị của nhóm. Việc dùng nhiều tiến trình lưu trữ trên cùng một máy cũng không bảo vệ dữ liệu khi cả máy hỏng.

### B.2. Sơ đồ thành phần

Các đường nối biểu diễn quan hệ trao đổi dữ liệu. Luồng chính đi từ Bluesky qua collector, Kafka, Spark tới ClickHouse; ứng dụng đọc kết quả qua API. Spark lưu raw Bronze Parquet để đối soát và đọc lại khi chủ động hiệu chỉnh; chuẩn hóa trực tiếp Kafka micro-batch để insert ClickHouse, không đọc nối tiếp qua file trong luồng realtime.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph Sources["Nguồn bên ngoài"]
        Bluesky["Bluesky<br/>Jetstream + AppView"]
    end
    subgraph Ingestion["Thu thập và truyền sự kiện"]
        Collector["Python collector<br/>Thu thập và bổ sung dữ liệu"]
        Kafka[("Apache Kafka")]
    end
    subgraph Processing["Xử lý dữ liệu"]
        Spark["Apache Spark<br/>Structured Streaming + batch"]
    end
    subgraph DataStores["Lưu trữ"]
        Archive[("Parquet archive<br/>Local filesystem")]
        ClickHouse[("ClickHouse<br/>Dữ liệu phân tích")]
        Postgres[("PostgreSQL<br/>Cấu hình và cảnh báo")]
    end
    subgraph Application["Ứng dụng nghiệp vụ"]
        Backend["Java Spring Boot<br/>API + alert worker"]
        Dashboard["React + TypeScript + ECharts<br/>Dashboard BR1–BR6"]
    end
    Bluesky ---|WebSocket / HTTP| Collector
    Collector ---|Sự kiện và dữ liệu bổ sung| Kafka
    Kafka ---|Đọc luồng| Spark
    Spark ---|Lưu lịch sử / đọc lại| Archive
    Spark ---|Dữ liệu hợp lệ và hiệu chỉnh| ClickHouse
    Spark ---|Đọc cấu hình có phiên bản| Postgres
    ClickHouse ---|Truy vấn phân tích| Backend
    Postgres ---|Đọc / ghi| Backend
    Backend ---|HTTP API| Dashboard
    classDef ExternalActor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef ExternalTechnology fill:#DCEBFC,stroke:#595959,color:#222222
    class Bluesky ExternalActor
    class Collector,Dashboard InterfaceLayer
    class Spark,Backend InternalLayer
    class Kafka,Archive,ClickHouse,Postgres ExternalTechnology
    style Sources fill:#F3E8FF,stroke:#595959,color:#222222
    style Ingestion fill:#FBE7C1,stroke:#595959,color:#222222
    style Processing fill:#D8F8F1,stroke:#595959,color:#222222
    style DataStores fill:#DCEBFC,stroke:#595959,color:#222222
    style Application fill:#FBE7C1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Sơ đồ thể hiện lựa chọn chính là PostgreSQL và phương án lưu lịch sử ban đầu bằng local filesystem. Nếu nhóm chọn ScyllaDB theo C.2, thành phần này thay PostgreSQL ở vai trò lưu cấu hình/cảnh báo, đồng thời cần điều chỉnh cách truy vấn và cập nhật dữ liệu. Khi chọn HDFS hoặc SeaweedFS ở B.1.1, thành phần archive giữ cùng vai trò. Prometheus/Grafana quan sát các thành phần; k6 và replay producer tạo tải trong thí nghiệm. [Prometheus overview](https://prometheus.io/docs/introduction/overview/), [Grafana documentation](https://grafana.com/docs/grafana/latest/).

### B.3. Ranh giới trách nhiệm

- **Spark chịu trách nhiệm tạo dữ liệu đúng:** chuẩn hóa sự kiện, liên kết bài–tương tác, áp dụng quy tắc tự tương tác, nhận biết trùng/xóa và tạo kết quả hiệu chỉnh. Các tác vụ batch dùng lịch sử để xử lý lại khi dữ liệu hoặc quy tắc thay đổi.
- **ClickHouse chịu trách nhiệm phân tích nhanh trên dữ liệu hợp lệ:** tổng hợp theo các chiều nghiệp vụ và trả kết quả cho dashboard. Rollup/tổng hợp phục vụ truy vấn đặt ở đây; chỉ tiền tính ở Spark khi việc liên kết hoặc hiệu chỉnh dữ liệu thực sự cần.
- **Backend Java Spring Boot chịu trách nhiệm hành vi ứng dụng:** quản lý watchlist, cung cấp API và phát hiện việc vượt ngưỡng từ các chỉ số đã có. PostgreSQL (hoặc ScyllaDB nếu nhóm chọn phương án thay thế) giữ cấu hình và trạng thái cảnh báo; backend kiểm soát quy tắc cập nhật và tránh xử lý cảnh báo trùng.
- **Archive là cơ sở replay/đối soát:** Kafka giữ luồng trong thời hạn nhất định; Parquet phục vụ lịch sử dài hơn. Archive phải có chính sách lưu giữ và xử lý xóa phù hợp, không mặc định lưu nội dung đã xóa vô thời hạn.

**Quy ước thời gian:** Spark parse offset trong timestamp nguồn và chuẩn hóa UTC (+00:00). Trong phạm vi create-only đã chốt, `event_time` lấy từ `record.createdAt` của hoạt động nguồn theo [thiết kế xử lý](03_processing_vi.md); giờ Jetstream quan sát, giờ collector nhận và giờ xử lý giữ riêng để truy vết. ClickHouse lưu các mốc sự kiện bằng `DateTime64(6, 'UTC')`; bucket phút/giờ theo UTC. API trả timestamp có `Z` hoặc `+00:00`, frontend tự chuyển sang múi giờ hiển thị. Không cộng offset hiển thị vào dữ liệu trước khi insert ClickHouse.

Cần phân biệt độ trễ của sự kiện mới với thời gian hiệu chỉnh dữ liệu cũ. Đề xuất xử lý trạng thái xóa để ẩn bài trong cùng mục tiêu độ trễ của luồng chính; tổng hợp bị ảnh hưởng có thể cần đối soát lại và phải hiển thị mốc cập nhật. SLO cho hiệu chỉnh sẽ chốt khi đo tải và dung lượng thực tế. Việc ghép Kafka, Spark và ClickHouse không tự tạo bảo đảm exactly-once toàn hệ thống; replay phải cho kết quả không đếm trùng.

## C. Đánh giá các công nghệ được gợi ý

### C.1. ClickHouse

**Nên dùng làm analytical serving store chính cho cả sáu BR.** Gợi ý dùng ClickHouse cho rollup theo giờ/ngày và tính trung bình phù hợp với workload. Ngoài ra, BR3 và BR6 cũng cần xếp hạng/tổng hợp nhiều bản ghi theo bộ lọc nên nằm trong cùng vai trò phân tích.

ClickHouse có thể tiền tính kết quả bằng materialized views để giảm công việc lúc truy vấn. Tuy nhiên, incremental materialized view xử lý các block mới được insert; không được mặc định hiểu rằng xóa/sửa dữ liệu nguồn sẽ tự hoàn tác mọi tổng hợp. Tác vụ hiệu chỉnh là một phần bắt buộc của kiến trúc này. [Incremental materialized views](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view).

Với những kết quả cần tính lại từ trạng thái hiện tại, có thể cân nhắc refreshable materialized views hoặc kết quả do batch tạo, tùy yêu cầu độ mới. Việc chọn cơ chế cụ thể nằm ở thiết kế sau. [Use materialized views](https://clickhouse.com/docs/concepts/best-practices/use-materialized-views).

### C.2. ScyllaDB

**ScyllaDB là phương án có thể chọn thay PostgreSQL cho kho dữ liệu vận hành; PostgreSQL vẫn là lựa chọn chính trong đề xuất.** Phương án này phục vụ quản lý cấu hình và cảnh báo; ClickHouse tiếp tục đảm nhiệm các truy vấn phân tích của sáu BR. ScyllaDB dùng cách thiết kế dữ liệu theo truy vấn (query-first), nên cần xác định các mẫu truy cập trước khi thiết kế lưu trữ. [ScyllaDB data modeling](https://docs.scylladb.com/stable/get-started/data-modeling/).

| Dữ liệu vận hành | Mẫu truy cập dự kiến |
|---|---|
| Watchlist và ngưỡng cảnh báo | Lấy danh sách theo người dùng; đọc/cập nhật một watchlist theo ID. |
| Bộ từ khóa có phiên bản | Đọc theo chủ đề và phiên bản để xử lý dữ liệu nhất quán. |
| Lịch sử cảnh báo | Đọc theo watchlist và khoảng thời gian. |
| Trạng thái cảnh báo | Đọc/cập nhật theo ID; kiểm soát trường hợp nhiều worker cùng xử lý. |

ScyllaDB có Lightweight Transactions (LWT) cho cập nhật có điều kiện như compare-and-set. Cần dùng khả năng này có chọn lọc khi kiểm soát cập nhật đồng thời; không mặc định có transaction SQL tổng quát qua nhiều bảng. Các ràng buộc nghiệp vụ giữa nhiều bản ghi và việc đồng bộ các cách nhìn dữ liệu cần được thiết kế rõ ở backend. [ScyllaDB LWT](https://docs.scylladb.com/manual/stable/features/lwt.html).

Phương án ScyllaDB khả thi cho sáu BR nếu giữ mẫu truy vấn vận hành rõ ràng. Nhóm có thể cân nhắc khi muốn nghiên cứu ScyllaDB hoặc có workload truy cập theo khóa đáng để đánh giá. PostgreSQL vẫn là điểm xuất phát cho phần cấu hình/cảnh báo; hiện số lượng watchlist chưa chứng minh nhu cầu thay đổi vì chịu tải. Cần benchmark để đánh giá hiệu năng và chi phí tài nguyên, thay vì giả định ScyllaDB luôn nhanh hơn PostgreSQL hoặc Cassandra. Nếu mở rộng sang lấy chi tiết bài theo URI, phải xác định thêm trách nhiệm lưu trữ và đồng bộ với ClickHouse.

### C.3. Hazelcast

**Chưa cần trong bản đầu.** Hiểu gợi ý “host data” là **hot data**: dữ liệu được truy cập thường xuyên. Hazelcast có thể làm distributed in-memory cache để chia sẻ dữ liệu nóng giữa các instance ứng dụng. [Hazelcast caching](https://docs.hazelcast.com/hazelcast/5.4/cache/overview).

Chỉ cân nhắc khi số liệu cho thấy các truy vấn lặp lại hoặc việc đọc cấu hình từ nhiều instance gây tải đáng kể. Với watchlist, chủ đề và số người dùng của bài môn học, PostgreSQL cùng truy vấn ClickHouse là điểm xuất phát của đề xuất; ScyllaDB có thể thay PostgreSQL như mô tả ở C.2. Nếu thêm cache, phải đo lợi ích cùng độ cũ dữ liệu (staleness), đặc biệt khi người dùng đổi watchlist hoặc bài bị xóa. Hazelcast không thay cơ sở dữ liệu chính hoặc trạng thái xử lý của Spark trong đề xuất này.

### C.4. k6

**Nên dùng cho benchmark API và luồng sử dụng dashboard.** k6 đo được thời gian phản hồi, tỷ lệ lỗi, request rate và hỗ trợ đặt threshold pass/fail. Các kịch bản bám theo sáu BR: mở dashboard, đổi bộ lọc, xem top bài, xem heatmap và quản lý watchlist. [k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/).

Hiệu năng Data Engineering cần thêm replay producer đẩy dữ liệu vào hệ thống với tốc độ kiểm soát được, đồng thời đo lag, throughput, freshness và tài nguyên. Một API phản hồi nhanh vẫn có thể đang trả dữ liệu cũ, nên kết quả k6 phải đi kèm các chỉ số pipeline. Benchmark dùng dữ liệu đã thu thập hoặc dữ liệu kiểm thử, không tạo tải lớn lên Bluesky.

## D. Ánh xạ kiến trúc vào sáu nghiệp vụ

| BR | Vai trò xử lý dữ liệu | Vai trò phân tích và ứng dụng |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| BR1 — Trending topics | Spark chuẩn hóa hashtag/chủ đề, tác giả và thời gian. | ClickHouse tính số bài, distinct authors, baseline và mức tăng; API trả danh sách cùng dữ liệu làm căn cứ. |
| BR2 — Brand monitoring | Spark gắn bài với watchlist có phiên bản và liên kết tương tác. | ClickHouse trả chỉ số mentions/engagement; alert worker Java so ngưỡng và lưu cảnh báo vào PostgreSQL (hoặc ScyllaDB nếu được chọn). Watchlist mới có mốc bắt đầu áp dụng rõ ràng; yêu cầu tính lịch sử sẽ dùng xử lý lại. |
| BR3 — Top posts | Spark liên kết bài với tương tác, áp dụng loại trùng/tự tương tác/xóa. | ClickHouse tính điểm, lọc và xếp hạng; dữ liệu bài/profile có thể được bổ sung từ AppView. |
| BR4 — Language insights | Spark chuẩn hóa ngôn ngữ, giữ nhóm unknown, tạo quan hệ bài–tương tác. | ClickHouse so sánh số bài/tác giả, mức tương tác, tỷ lệ có phản hồi và hashtag giữa các ngôn ngữ. |
| BR5 — Best time to post | Tích lũy lịch sử đủ dài; xử lý lại khi cần hiệu chỉnh. | ClickHouse tổng hợp thứ × giờ theo múi giờ được chọn; ECharts hiển thị heatmap. |
| BR6 — Topic influencers | Spark liên kết tương tác với tác giả và chủ đề của bài; bổ sung bài chưa biết khi cần. | ClickHouse tính số bài, tổng/trung bình tương tác và distinct interacting users theo tác giả. |

Riêng BR6, biết DID tác giả từ URI chưa đủ để biết chủ đề của một bài cũ chưa có nội dung. Cần bổ sung nội dung hoặc ghi nhận nhóm chưa xác định; không gán tương tác đó vào một chủ đề tùy ý. Các chỉ số trung bình và distinct cũng phải giữ đúng ý nghĩa khi tổng hợp qua nhiều khoảng thời gian.

## E. Phương án thay thế và bonus

**Phương án thay thế nên hoàn thành trước: batch thuần trên cùng dữ liệu và cùng ứng dụng.** Collector lưu dữ liệu vào archive, Spark batch đọc định kỳ rồi công bố dữ liệu cho ClickHouse; API và dashboard giữ cùng chức năng. Chọn một chu kỳ batch cố định cho thí nghiệm, ví dụ 15 phút, và công bố rõ trong kết quả.

| Phương án | Điều cần kiểm chứng | Mức ưu tiên |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| **A — Giải pháp chính:** Kafka + Spark streaming, kèm batch đối soát + ClickHouse | Độ mới và cảnh báo khi dữ liệu tới liên tục; khả năng phục hồi, hiệu chỉnh. | Hoàn thành sáu BR. |
| **B — Batch thuần:** archive + Spark batch + ClickHouse | Đổi độ mới dữ liệu lấy tài nguyên/độ phức tạp có lợi đến đâu; tác động cụ thể tới BR2. | Hoàn thành để đáp ứng yêu cầu có giải pháp thay thế. |
| **C — Flink thay Spark cho một workload streaming đại diện** | So độ trễ, throughput, state và phục hồi trên cùng logic BR1–BR2. | Bonus khi A và B đã có kết quả tốt. |

Spark được ưu tiên vì một hệ công cụ hỗ trợ cả xử lý mới và đối soát lịch sử. Flink có mô hình xử lý stateful trên luồng hữu hạn/vô hạn nên là phương án thay thế có cơ sở; chưa cần vận hành song song hai processing engine trong sản phẩm chính. [Apache Flink](https://flink.apache.org/).

Một thí nghiệm ít tốn công hơn là so **ClickHouse truy vấn trực tiếp với ClickHouse dùng rollup**, có xét chi phí ghi, lưu trữ, hiệu chỉnh và độ mới. Đây là phần đánh giá công nghệ hữu ích; không tự coi một tối ưu truy vấn là đã thay thế yêu cầu so sánh hai giải pháp DE.

Bonus cần có kết quả đo hoặc nghiệp vụ mới mang giá trị rõ ràng. ScyllaDB là phương án thay thế PostgreSQL có thể đem ra so sánh; việc sử dụng nó không tự tạo điểm cộng. Bổ sung Hazelcast hay một database đồ thị cần có nhu cầu và kết quả đánh giá riêng. Năm nhóm người dùng và sáu BR hiện tại là phạm vi cơ sở của đề xuất.

## F. Đối chiếu yêu cầu môn học và đánh giá

| Yêu cầu trong mục K | Cách kiến trúc đề xuất hỗ trợ | Minh chứng cần có khi thực hiện |
|---|---|---|
| 1.1.3 | 2026-10-31 | Chỉ archive Bronze Parquet; Silver chuẩn hóa trong bộ nhớ và insert trực tiếp ClickHouse. |
| Bối cảnh, stakeholder, nhu cầu dữ liệu | Giữ agency truyền thông và năm nhóm người dùng; ánh xạ sáu BR ở mục D. | Mỗi demo thể hiện quyết định được hỗ trợ. |
| Nguồn và đặc điểm dữ liệu | Jetstream/AppView, cấu hình người dùng; lưu lịch sử và chất lượng nguồn. | Dữ liệu thực, phạm vi thu thập, tỷ lệ thiếu/trùng và khoảng gián đoạn. |
| Giải pháp DE + ít nhất một giải pháp thay thế | A streaming + đối soát và B batch thuần. | Chạy cùng tập sự kiện, cùng logic nghiệp vụ và báo cáo kết quả so sánh. |
| Công nghệ quản lý và xử lý dữ liệu | ClickHouse, PostgreSQL (ScyllaDB là phương án thay thế), Parquet trên local filesystem hoặc kho dùng chung đã chọn; Kafka và Spark. | Giải thích vai trò, lợi ích và chi phí của từng thành phần. |
| Ứng dụng chạy được | React/ECharts + Java Spring Boot, gồm alert worker. | Demo BR1–BR6, bộ lọc và drill-down; cảnh báo phát sinh kể cả khi dashboard đóng. |
| Tính đúng đắn | Luồng chuẩn hóa, xử lý thay đổi và batch đối soát. | Kiểm tra độc lập các ca trùng, xóa, đến trễ, tự tương tác, thiếu bài gốc và thay watchlist. |
| Hiệu năng | k6 + replay producer + Prometheus/Grafana. | Số liệu API, pipeline, độ mới và tài nguyên ở các mức tải. |
| Hiệu quả khai thác dữ liệu | Sáu nhiệm vụ tương ứng sáu BR cho người dùng thử. | Thời gian hoàn thành, độ đúng câu trả lời, mức hữu ích so với cách làm thủ công. |
| Hơn ba ví dụ minh họa công nghệ | Có thể dùng: dedup/replay; cửa sổ thời gian/baseline; xóa và hiệu chỉnh; rollup/heatmap; thử tải API và pipeline. | Mỗi ví dụ có dữ liệu vào, kết quả quan sát và giải thích. |
| Bonus | Benchmark thêm Flink hoặc mở rộng nghiệp vụ có người dùng rõ ràng. | Kết quả đánh giá/thảo luận bổ sung; không mặc định cộng điểm vì thêm công nghệ. |

Thiết kế benchmark cần giữ cùng dữ liệu đầu vào, quy tắc nghiệp vụ, phạm vi thời gian và ngân sách tài nguyên. Khi kiểm tra API trong lúc ingest, đo đồng thời p95/p99 response time, error rate, events/second, lag, độ trễ tới dữ liệu có thể truy vấn, thời gian hiệu chỉnh và CPU/RAM/disk. Nếu dữ liệu replay mang timestamp lịch sử, thời gian đo hiệu năng phải lấy từ lúc đưa sự kiện vào thí nghiệm; event time vẫn phục vụ tính đúng nghiệp vụ.

Tính đúng đắn cần một tập nhỏ có kết quả mong đợi tính độc lập, không chỉ so hai chương trình dùng cùng logic. Đối chiếu `getPosts` chỉ có ý nghĩa khi đồng nhất phạm vi và cách đếm; việc loại self-engagement và giới hạn thời gian quan sát có thể làm số liệu nội bộ khác tổng hiển thị của Bluesky.

Kiến trúc này tạo điều kiện đáp ứng mục K. Kết quả môn học vẫn phụ thuộc ứng dụng chạy được, sáu BR được demo, số liệu đánh giá và các sản phẩm báo cáo/slide/video theo yêu cầu. Hiện chưa có benchmark để cam kết throughput, latency hay cấu hình máy cụ thể.
