# Tài Liệu Thiết Kế BlueskyPulse — Ghi chú triển khai Processing

**Phiên bản:** 2.2.0

**Ngày cập nhật:** 2026-11-16

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Luồng chính đọc Kafka một lần, lưu raw vào Bronze Parquet và chuẩn hóa post để insert trực tiếp ClickHouse. Không ghi hoặc đọc Silver Parquet. `event_time` lấy từ `record.createdAt`, mọi timestamp chuẩn hóa UTC (+00:00). Đã có lọc hashtag theo cấu hình PostgreSQL và rollup hashtag BR1; đã có phân loại topic cho post và rollup topic BR1; đã có watchlist/rollup mention BR2; đã có enrichment Hazelcast/RAM, Kafka kết quả và Spark sink interaction riêng; đã triển khai rollup và SQL xếp hạng BR3 (mục M), thống kê ngôn ngữ/topic–ngôn ngữ BR4 (mục N), SQL dữ liệu hoạt động BR5 (mục O) và rollup/query tác giả–topic BR6 (mục P); tính heatmap/xếp hạng BR5 để giai đoạn backend/API. Demo collector live sẽ thực hiện khi hoàn thành pipeline; kiểm thử tình huống lỗi chuyên sâu để về sau.

**Checkpoint:** hai stream luôn lưu riêng tiến độ. Sink fresh bắt đầu earliest. `stream` mặc định tạo lượt mới từ `latest`; `stream --checkpoint` tiếp tục lượt gần nhất ở thư mục mặc định; `stream --checkpoint <PATH>` dùng thư mục riêng. Xem F.2–F.3. Kiểm thử dùng dữ liệu giả lập trên topic Kafka và database ClickHouse riêng, chưa phải Jetstream → collector → topic live.

**Runtime hiện tại (2026-11-10):** metadata Hazelcast LRU, cache miss trong RAM (25 URI / tổng 1.000 interaction / ngưỡng 60 giây mặc định), Kafka enriched topic và Spark sink riêng. Không dùng SQLite hay archive AppView. Hashtag vẫn lọc theo danh sách PostgreSQL enabled, không interval. Các số nghiệm thu trước 2026-11-10 là lịch sử của phiên bản trước, không chứng nhận luồng mới.

**Kiểm chứng runtime mới (2026-11-10):** image `blueskypulse-processing:local` build thành công từ lockfile có hash, pip check hợp lệ. Full suite chạy bằng image mới đạt **142 passed, 0 skipped** trong 115,32 giây với Kafka/PostgreSQL/Hazelcast/ClickHouse thật và AppView HTTP fixture. Sau khi thêm regression cho timer tại deadline và cleanup khi start lỗi, bộ kiểm tra tập trung trên image cuối đạt **50 passed** trong 4,20 giây (có trùng test với full suite, không cộng hai số). Log/JUnit trong `/tmp/bp-built-image-suite.*` và `/tmp/bp-final-regressions.*`. Đã kiểm tra eviction bằng 12.000 lần nạp, map còn 9.655 entry; đây không phải benchmark tải. Tài liệu đã chuyển HTML bằng Pandoc và kiểm tra liên kết; Mermaid chưa preview trực quan trong VS Code.

**Kiểm chứng trước commit BP-002 (2026-11-10):** chạy lại toàn bộ suite với source/tests hiện tại bind mount read-only vào image runtime đã build, Spark/Kafka/PostgreSQL/Hazelcast/ClickHouse thật và AppView HTTP fixture: **144 passed, 0 failed, 0 skipped** trong **154,25 giây**. Đã sửa unit test native producer vốn phụ thuộc endpoint Kafka của môi trường bằng cách truyền cấu hình endpoint rõ ràng; các assertion retry vẫn giữ nguyên. JUnit: `/tmp/bp-precommit-final-suite.xml`. Compose kiểm tra bằng `.env.example` vì checkout chưa có `.env`; không tạo/sửa file `.env`. Chưa chạy collector live, public AppView, benchmark hoặc preview Mermaid trực quan.

**Kết quả lịch sử:** Các đoạn nghiệm thu ngày 2026-10-31 đến 2026-11-03 dưới đây ghi lại phiên bản cũ, gồm cả SQLite/outbox và archive AppView khi còn tồn tại. Không dùng các con số hoặc kịch bản cũ để mô tả luồng hiện tại; kiểm chứng luồng mới ở đoạn 2026-11-10 phía trên và L.5.

**Kiểm chứng rollup BR6 (2026-11-03):** full suite runtime đạt **123 passed, 1 deselected, 0 skipped** trong 119.91 giây; loại audit script `invalid_spark_archive` như trước. Bao gồm hai bảng/ba MV BR6, SQL ranking/diễn biến giờ, kiểm chứng loại self riêng BR6, distinct người tương tác và đối soát Kafka; regression BR1–BR5 pass. Database/topic test riêng, chưa chạy collector live hoặc API/UI. Chi tiết ở P.

**Kiểm chứng SQL BR5 (2026-11-03):** full suite runtime đạt **122 passed, 1 deselected, 0 skipped** trong 117.95 giây; loại audit script `invalid_spark_archive` như trước. Bốn query hoạt động đã kiểm chứng trên ClickHouse ở cả mức giờ/phút; regression Kafka và BR1–BR4 pass. Phạm vi BR5 chỉ SQL/kiểm thử, chưa có tính toán heatmap/xếp hạng backend. Chi tiết ở O.

**Kiểm chứng rollup BR4 (2026-11-03):** full suite runtime đạt **121 passed, 1 deselected, 0 skipped** trong 112.56 giây; loại audit script `invalid_spark_archive` như trước. Bao gồm sáu bảng/chín MV BR4, SQL so sánh ngôn ngữ/topic, Top hashtag, diễn biến giờ, đối soát Kafka và regression BR1–BR3. Database/topic test riêng, AppView HTTP fixture; chưa chạy collector live, benchmark hoặc API/UI. Chi tiết ở N.

**Kiểm chứng rollup BR3 (2026-11-03):** suite runtime đạt **120 passed, 1 deselected, 0 skipped** trong 110.29 giây; loại audit script `invalid_spark_archive` như lần trước. Bao gồm ClickHouse thật với sáu bảng/sáu MV BR3, SQL Top N phút/giờ và Kafka → processing → enrichment → rollup. Database/topic riêng, AppView HTTP fixture; chưa chạy collector live hoặc benchmark. Chi tiết ở M.

**Kiểm chứng schema normalized (2026-11-02):** suite tại thời điểm đó đạt **119 passed, 1 deselected, 0 skipped** trong Docker Compose, 77.25 giây; loại audit test `invalid_spark_archive` như phạm vi trước. Gồm Spark/Kafka/PostgreSQL/ClickHouse thật, AppView HTTP fixture; database/topic riêng. Test nâng cấp mô phỏng bảng cũ có metadata và dữ liệu, chạy `migrate-clickhouse` hai lần, đối chiếu field nghiệp vụ/rollup và retry token trước–sau; outbox cũ còn field Kafka vẫn gửi được. Database `bluesky` trên Docker Desktop đã init/nâng cấp và đối chiếu schema; trước nâng cấp chỉ có `post_changes`, 0 dòng. Artifact nghiệm thu và snapshot trước–sau trong `processing/data/acceptance-normalized-schema` đã được dọn theo yêu cầu để lần test sau bắt đầu sạch; chưa chạy collector live.

VS Code và Git chạy trên Windows; collector và processing chạy trong container Linux riêng qua Docker Compose. Xem G và [hướng dẫn Compose](../infra/README.md). Đã bỏ cấu hình Dev Container; người dùng tự build và khởi động các dịch vụ.

Processing được viết bằng **Python với PySpark**, dùng **Spark Structured Streaming** đọc Kafka. Trong mỗi `foreachBatch`, cùng DataFrame được lưu raw vào Bronze Parquet và chuẩn hóa thành Silver trong bộ nhớ để insert ClickHouse. Hiện triển khai `post_changes` và `post_watchlist_checks`; `interaction_changes` được Spark sink Kafka kết quả ghi sau enrichment. Không cần đọc lại Bronze để phục vụ luồng realtime.

Phạm vi đã thống nhất:

- Chỉ tính hoạt động phát sinh từ `commit` có `operation=create`; không xử lý update/delete hoặc rút lại đóng góp cũ.
- Collector chỉ đăng ký loại event `commit` và lọc `operation=create`; không đăng ký `sync` trong luồng này.
- Processing tin cậy input từ collector: không lọc lại kind/operation/collection và không triển khai nhánh tách dữ liệu lỗi parse/thiếu field. Vẫn parse envelope để lấy các trường phục vụ chuẩn hóa nghiệp vụ.
- Realtime là luồng chính. Backfill chỉ bổ sung tập sample, không đưa vào subscription của job realtime ở ghi chú này. Dedup/replay chưa thuộc phạm vi triển khai hiện tại.
- Topic và watchlist dùng để phân loại dữ liệu đã thu thập, không lọc bỏ post không khớp khỏi dữ liệu chuẩn hóa.

Tham khảo [thiết kế xử lý](../docs/03_processing_vi.md) và [thiết kế phục vụ](../docs/04_serving_vi.md). Những đoạn trong bộ tài liệu cũ còn mô tả update/delete hoặc thêm/rút mention chưa được đồng bộ với phạm vi create-only trên; không đưa các nhánh đó vào checklist này.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Checklist sẽ làm](#a-checklist-sẽ-làm)
- [B. Chạy collector cho input của processing](#b-chạy-collector-cho-input-của-processing)
  - [B.1. Chuẩn bị môi trường](#b1-chuẩn-bị-môi-trường)
  - [B.2. Tạo và chạy job realtime](#b2-tạo-và-chạy-job-realtime)
  - [B.3. Kiểm tra input](#b3-kiểm-tra-input)
- [C. Dữ liệu có từ collector](#c-dữ-liệu-có-từ-collector)
  - [C.1. Kafka message](#c1-kafka-message)
  - [C.2. Phân loại sự kiện](#c2-phân-loại-sự-kiện)
  - [C.3. Những dữ liệu cần bổ sung](#c3-những-dữ-liệu-cần-bổ-sung)
- [D. Output mong muốn](#d-output-mong-muốn)
  - [D.1. Các nhóm output](#d1-các-nhóm-output)
  - [D.2. Ví dụ record chuẩn hóa](#d2-ví-dụ-record-chuẩn-hóa)
  - [D.3. Điều kiện hoàn thành mốc đầu tiên](#d3-điều-kiện-hoàn-thành-mốc-đầu-tiên)
- [E. Môi trường local và kết quả khởi tạo](#e-môi-trường-local-và-kết-quả-khởi-tạo)
  - [E.1. Cấu trúc và cấu hình](#e1-cấu-trúc-và-cấu-hình)
  - [E.2. Cài đặt và kiểm tra](#e2-cài-đặt-và-kiểm-tra)
  - [E.3. Kết quả kiểm tra bảo mật](#e3-kết-quả-kiểm-tra-bảo-mật)
  - [E.4. Hạ tầng Docker cho demo local](#e4-hạ-tầng-docker-cho-demo-local)
- [F. Chạy Kafka → Bronze Parquet](#f-chạy-kafka--bronze-parquet)
  - [F.1. Chuẩn bị connector](#f1-chuẩn-bị-connector)
  - [F.2. Chạy bằng Docker Compose](#f2-chạy-bằng-docker-compose)
  - [F.3. Schema Bronze và checkpoint](#f3-schema-bronze-và-checkpoint)
  - [F.4. Kiểm chứng và giới hạn](#f4-kiểm-chứng-và-giới-hạn)
- [G. Làm việc với container Linux](#g-làm-việc-với-container-linux)
  - [G.1. Build và chạy](#g1-build-và-chạy)
  - [G.2. Chạy và kiểm thử](#g2-chạy-và-kiểm-thử)
  - [G.3. Mở terminal trong container](#g3-mở-terminal-trong-container)
  - [G.4. Environment, dữ liệu và vòng đời](#g4-environment-dữ-liệu-và-vòng-đời)
- [H. Parse và chuẩn hóa post sang Silver](#h-parse-và-chuẩn-hóa-post-sang-silver)
  - [H.1. Chạy và kiểm tra](#h1-chạy-và-kiểm-tra)
  - [H.2. Schema và quy ước thời gian](#h2-schema-và-quy-ước-thời-gian)
  - [H.3. Kiểm chứng và phạm vi còn lại](#h3-kiểm-chứng-và-phạm-vi-còn-lại)
- [I. Hashtag theo dõi và rollup BR1](#i-hashtag-theo-dõi-và-rollup-br1)
  - [I.5. Nghiệm thu qua Kafka thật trong Docker](#i5-nghiệm-thu-qua-kafka-thật-trong-docker)
- [J. Dictionary topic và BR1](#j-dictionary-topic-và-br1)
- [K. Watchlist và mention mới BR2](#k-watchlist-và-mention-mới-br2)
- [L. Tương tác và enrichment L4](#l-tương-tác-và-enrichment-l4)
- [M. Rollup tương tác và xếp hạng BR3](#m-rollup-tương-tác-và-xếp-hạng-br3)
- [N. Hoạt động theo ngôn ngữ BR4](#n-hoạt-động-theo-ngôn-ngữ-br4)
- [O. SQL dữ liệu hoạt động BR5](#o-sql-dữ-liệu-hoạt-động-br5)
- [P. Tác giả và topic BR6](#p-tác-giả-và-topic-br6)
- [Q. Counter đối soát theo thời gian thu thập](#q-counter-đối-soát-theo-thời-gian-thu-thập)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 2.2.0 | 2026-11-16 | Counter chuyển sang MV; thêm ingest_time vào normalized và lệnh ATTACH/DETACH runtime. |
| 2.1.0 | 2026-11-16 | Nhóm BlueskyPulse | Khóa post/watchlist ưu tiên event_time; thêm counter ingestion bật/tắt qua env và review backend. |
| 2.0.1 | 2026-11-10 | Nhóm BlueskyPulse | Rà tài liệu theo code; sửa checklist, lệnh khởi tạo/hai stream, ngưỡng timer và giới hạn cache; tách nghiệm thu lịch sử. |
| 2.0.0 | 2026-11-10 | Nhóm BlueskyPulse | Hazelcast LRU, nhóm miss RAM, topic enriched và sink riêng; hashtag enabled không interval; retry producer native. |
| 1.26.0 | 2026-11-03 | Nhóm BlueskyPulse | Rollup tác giả–topic BR6 phút/giờ, loại self-engagement, distinct người tương tác và SQL xếp hạng/diễn biến giờ. |
| 1.25.0 | 2026-11-03 | Nhóm BlueskyPulse | SQL BR5 dùng lại rollup BR1/BR3/BR4 cho toàn tập/ngôn ngữ/hashtag/topic; tính heatmap, độ phủ và xếp hạng để backend/API. |
| 1.24.0 | 2026-11-03 | Nhóm BlueskyPulse | Rollup BR4 toàn tập/topic–ngôn ngữ/hashtag, distinct trên cửa sổ, SQL so sánh/tỷ lệ và diễn biến giờ; chưa có API/UI. |
| 1.23.0 | 2026-11-03 | Nhóm BlueskyPulse | Thêm ba cặp rollup tương tác phút/giờ, query Top N BR3 và kiểm thử ClickHouse/Kafka; API/dashboard chưa triển khai. |
| 1.22.0 | 2026-11-02 | Nhóm BlueskyPulse | Gom bảng normalized vào migration 001; Silver chỉ giữ nghiệp vụ, metadata Kafka/collector ở Bronze và state; thêm migrate-clickhouse cho schema cũ. |
| 1.21.0 | 2026-11-02 | Nhóm BlueskyPulse | Tách bốn loại tương tác, cache metadata đầy đủ và nhóm chờ bền; worker gom tối đa một phút hoặc 25 URI, Bronze L4 và Silver tương tác. |
| 1.20.0 | 2026-11-02 | Nhóm BlueskyPulse | Watchlist PostgreSQL/CLI, snapshot theo batch, Silver checks và rollup mention BR2; checkpoint v4. |
| 1.19.0 | 2026-11-02 | Nhóm BlueskyPulse | Thêm dictionary topic PostgreSQL/CLI, khớp word/phrase hoặc hashtag đầy đủ trước lọc, snapshot bền theo batch và rollup topic BR1. |
| 1.18.0 | 2026-11-02 | Nhóm BlueskyPulse | Mở rộng nghiệm thu Kafka thật với PostgreSQL/rollup, đổi cấu hình và resume; sửa archive path có dấu = để _SUCCESS ngăn ghi lại raw khi retry. |
| 1.17.0 | 2026-11-02 | Nhóm BlueskyPulse | Thêm khoảng theo dõi hashtag trong PostgreSQL, snapshot cấu hình bền theo batch, lọc trước Silver và rollup BR1 phút/giờ; topic vẫn là bước riêng trước lọc. |
| 1.16.0 | 2026-10-31 | Nhóm BlueskyPulse | Dùng duy nhất .env ở root, thống nhất biến Kafka/ClickHouse dùng chung; Compose lấy giá trị nội suy qua --env-file .env. |
| 1.15.0 | 2026-10-31 | Nhóm BlueskyPulse | Thay Silver Parquet bằng insert ClickHouse trực tiếp từ Kafka micro-batch; luôn lưu checkpoint, mặc định lượt mới latest và cho phép resume bằng --checkpoint với đường dẫn tùy chọn. |
| 1.14.1 | 2026-10-31 | Nhóm BlueskyPulse | Ghi nhận quyết định bước tiếp theo: chỉ archive Bronze Parquet, chuyển Silver sang insert trực tiếp ClickHouse; phân biệt kiểm thử giả lập với demo collector live chưa chạy. |
| 1.14.0 | 2026-10-31 | Nhóm BlueskyPulse | Triển khai parse envelope, chuẩn hóa post và stream Bronze → Silver Parquet với checkpoint riêng; kiểm thử trong Docker, thống nhất UTC (+00:00), giữ event_time từ createdAt theo quyết định cuối cùng. |
| 1.13.0 | 2026-10-31 | Nhóm BlueskyPulse | Đồng bộ quy ước thời gian với thiết kế 03: event_time lấy từ record.createdAt của hoạt động nguồn, không lấy giờ nhận/xử lý hoặc giờ enrichment. |
| 1.12.0 | 2026-10-31 | Nhóm BlueskyPulse | Chốt bước Bronze trong phạm vi demo local dựa trên kiểm thử đã đạt; hoãn demo live đến khi hoàn thành pipeline và kiểm thử lỗi chuyên sâu sang giai đoạn sau. |
| 1.11.0 | 2026-10-31 | Nhóm BlueskyPulse | Nghiệm thu trong Docker: 33 test runtime pass; Kafka thật trên topic riêng ghi Parquet và resume đúng. Topic live còn rỗng nên giữ ô 2 chưa hoàn thành; script audit không thuộc runtime. |
| 1.10.0 | 2026-10-31 | Nhóm BlueskyPulse | Tin cậy input create-only đã được collector lọc; bỏ bước lọc lại event và tách dữ liệu lỗi khỏi phạm vi processing, giữ bước parse envelope để chuẩn hóa. |
| 1.9.0 | 2026-10-31 | Nhóm BlueskyPulse | Bỏ workflow Dev Container; dùng Docker Compose cho collector/processing, mở shell bằng exec và giữ VS Code/Git trên host. |
| 1.8.0 | 2026-10-31 | Nhóm BlueskyPulse | Dev Container chỉ khởi động workspace; người dùng bật Kafka/topic initializer riêng. Bổ sung extension Docker/Compose và YAML. |
| 1.0.0 | 2026-10-29 | Nhóm BlueskyPulse | Bổ sung checklist, cách chạy collector realtime, input và output theo phạm vi create-only; giữ sync để quan sát vận hành. |
| 1.1.0 | 2026-10-29 | Nhóm BlueskyPulse | Chỉ nhận commit-create, bỏ nhánh sync khỏi phạm vi processing; làm rõ triển khai bằng Python với PySpark và Spark Structured Streaming. |
| 1.2.0 | 2026-10-30 | Nhóm BlueskyPulse | Khởi tạo môi trường local, cấu hình, lockfile có hash và kiểm thử; lưu báo cáo audit Python/JAR. Chưa cài PySpark 4.2.1 vì JAR có advisory, giữ ô 1 chưa hoàn thành. |
| 1.3.0 | 2026-10-30 | Nhóm BlueskyPulse | Cài PySpark 4.2.1 theo quyết định dùng demo local, giữ nguyên cảnh báo JAR; bổ sung ClickHouse và bind localhost trong Compose. Người dùng tự chạy hạ tầng; hoàn thành ô 1. |
| 1.4.0 | 2026-10-31 | Nhóm BlueskyPulse | Thêm consumer Kafka → Bronze Parquet, checkpoint, khóa/audit JAR connector và lệnh kiểm tra output. Thêm service processing Linux tùy chọn; chưa build/chạy container hoặc kiểm chứng Kafka thực tế. |
| 1.5.0 | 2026-10-31 | Nhóm BlueskyPulse | Thêm Dev Container, editable source mount, Python interpreter/test/debug cấu hình sẵn; giữ runtime Compose độc lập. Dọn environment/cache Windows của processing, giữ dữ liệu và báo cáo audit. Chưa khởi động container. |
| 1.5.1 | 2026-10-31 | Nhóm BlueskyPulse | Chuyển Java trong cả runtime và Dev Container sang OpenJDK 25 theo yêu cầu; kiểm tra `java -version` khi build. Chưa build/chạy image. |
| 1.6.0 | 2026-10-31 | Nhóm BlueskyPulse | Tách Dev Container thành workspace chung có Dockerfile riêng, giữ processing runtime độc lập; chuyển interpreter development sang `/app/.venv`. Chưa bổ sung dependency collector hoặc công cụ backend/frontend. |
| 1.7.0 | 2026-10-31 | Nhóm BlueskyPulse | Bỏ trigger cố định 10 giây và cấu hình chu kỳ Bronze; dùng micro-batch mặc định để xử lý tiếp ngay khi batch trước hoàn thành. Giữ chế độ `--available-now`. |

## A. Checklist sẽ làm

Thực hiện từ trên xuống; mốc đầu tiên là hoàn thành nhánh post và rollup hashtag của BR1.

Ô khởi tạo, Bronze và chuẩn hóa post đã hoàn thành trong phạm vi demo local; đã chuyển luồng chính sang ClickHouse và kiểm chứng checkpoint tùy chọn. Đã có migration rollup BR1 và bộ test kiểm chứng hashtag; xem I để biết phạm vi kiểm chứng mới. Demo collector → topic live → processing được hoãn đến khi hoàn thành pipeline. Kiểm thử mất kết nối Kafka, mất offset và ghi file thất bại để giai đoạn sau.

- [x] Khởi tạo module PySpark và cấu hình Kafka, nơi lưu Parquet, checkpoint và kết nối ClickHouse.
- [x] Triển khai consumer cho topic `bsky.raw.jetstream.live`, lưu raw cùng Kafka topic/partition/offset/timestamp và metadata tiếp nhận vào Bronze Parquet; có checkpoint để tiếp tục sau restart. Đã kiểm chứng bằng topic nghiệm thu riêng trong phạm vi demo local.
  - [x] Kiểm thử runtime trong container Linux, gồm ghi Parquet và resume checkpoint.
  - [x] Kiểm chứng Kafka thật → Parquet và resume trên topic nghiệm thu riêng.
- [x] Parse envelope `schema_version=1` để lấy dữ liệu chuẩn hóa post/like/repost; dùng trực tiếp input đã được collector lọc, không lọc lại event hoặc tách dữ liệu lỗi.
- [x] Chuẩn hóa post: URI, tác giả, `event_time=post_created_at=record.createdAt` theo UTC, text Unicode NFC/chữ thường, ngôn ngữ và hashtag không lặp trong một bài. Kiểm thử bằng sample có giờ tạo khác giờ nguồn/nhận/xử lý để bảo đảm chọn đúng thời gian.
- [x] Chuyển luồng chính sang Kafka → Spark → ClickHouse; chỉ giữ Bronze Parquet làm archive, bỏ nhánh Silver Parquet.
- [x] Luôn lưu checkpoint; mặc định lượt mới latest, bật `--checkpoint` để tiếp tục và chỉ thêm đường dẫn khi muốn override.
- [x] Triển khai nhánh post và rollup hashtag phút/giờ cho BR1. Phạm vi kiểm chứng xem I.4 và L.5.
  - [x] ClickHouse HTTP writer và migration `post_changes` với timestamp UTC.
  - [x] Migration `tag_minute/hour`, `mv_tag_minute/hour` và query đối soát.
  - [x] Bảng PostgreSQL lưu hashtag/enable hiện tại, CLI thêm/bật/tắt/list; không có interval hoặc tự tính lại output cũ.
  - [x] Đọc và lưu snapshot cấu hình theo run/batch trong checkpoint trước khi ghi Silver; retry dùng lại snapshot.
  - [x] Lọc hashtag trước Silver theo tập PostgreSQL enabled của batch; giữ Bronze nguyên bản, không bỏ post không khớp.
  - [x] Topic dùng text/hashtag đầy đủ trước lọc; độc lập danh sách hashtag theo dõi.
  - [x] Nghiệm thu Kafka thật → Bronze → Silver đã lọc → rollup với cấu hình PostgreSQL thật, event đến muộn, stop/resume và retry đúng batch.
  - [x] Kiểm tra đường dẫn run_id=/batch_id= thực tế và _SUCCESS để retry không ghi lại raw.
  - [ ] Giao diện/backend API quản lý hashtag; hiện quản lý bằng CLI.
- [x] Đọc dictionary topic từ PostgreSQL theo batch; CLI tạo/sửa/bật/tắt/list và snapshot bền cho retry.
- [x] Gắn topic_ids theo từ/cụm từ hoặc hashtag đầy đủ; một topic xuất hiện tối đa một lần/bài, không khớp vẫn lưu bài.
- [x] Migration topic_minute/hour và hai MV BR1; không tự phân loại lại lịch sử khi đổi rule.
- [x] Đọc watchlist từ PostgreSQL theo đợt và bổ sung cấu hình tương ứng.
- [x] Tạo `post_watchlist_checks` cho post-create có watchlist khớp. Mỗi bài/watchlist chỉ có một phần tử trong `matches`, dù khớp nhiều keyword.
- [x] Migration watchlist_minute/hour và hai MV BR2; đếm mention mới, retry cùng batch không tăng số đếm trong cửa sổ dedup.
- [x] Tách like/repost từ collection tương ứng, reply từ `record.reply.parent.uri`, quote từ embed trỏ tới post; post thường không sinh tương tác.
- [x] Cache Hazelcast dùng URI → metadata JSON đầy đủ; miss gom trong RAM, flush khi 25 URI OR tổng 1.000 interaction OR ngưỡng 60 giây mặc định, getPosts tối đa 25 URI/request.
- [x] AppView lỗi/429/thiếu metadata log và bỏ; không archive response, không retry API hoặc giữ pending SQLite. Sau flush luôn clear nhóm/count và reset timer trước khi thêm tiếp.
- [x] Cache hit và kết quả getPosts cùng publish Kafka enriched; Spark sink riêng ghi `interaction_changes`, giữ event_time gốc và checkpoint riêng. Producer retry native theo config; CH insert lỗi log/bỏ.
- [x] Hai stream có manifest/checkpoint riêng, insert theo chunk và log lỗi theo chính sách demo.
- [ ] Phục hồi nâng cao, độ phủ dữ liệu và kiểm thử tình huống lỗi chuyên sâu để giai đoạn sau.
- [x] Kiểm chứng bằng post thường, post reply/quote, like, repost, post khớp/không khớp watchlist, thiếu ngôn ngữ và metadata đích chưa có; phạm vi kiểm thử ở L.5.
- [x] Rollup BR3 phút/giờ theo bài, bài–hashtag và bài–topic; SQL Top N theo cửa sổ thời gian, giữ self-engagement. Xem M.
- [x] Rollup BR4 phút/giờ theo ngôn ngữ, topic–ngôn ngữ, ngôn ngữ–hashtag; SQL distinct/tỷ lệ và diễn biến giờ. Xem N.
- [x] SQL BR5 trả số bài mới/tương tác theo bucket cho toàn tập, ngôn ngữ, hashtag và topic; kiểm thử ClickHouse. Xem O.
- [ ] BR5: tính heatmap/xếp hạng, kiểm tra tối thiểu 7 ngày, độ phủ và timezone ở backend/API.
- [x] BR6: rollup tác giả–topic phút/giờ, loại self-engagement, SQL xếp hạng bài mới/tương tác/người tương tác và diễn biến giờ. Xem P.
- [ ] API/dashboard và chỉ số trung bình BR6 cần thiết kế mẫu số riêng; chưa triển khai.

Checkpoint phục vụ tiếp tục đọc sau restart; chưa được coi là cam kết exactly-once giữa Kafka, Parquet và ClickHouse. Cache Hazelcast và buffer RAM được mô tả tại L.2.

## B. Chạy collector cho input của processing

Các bước collector ở B giữ nguyên; khi chạy processing, thêm hai stream nguồn/sink theo F và L. Không cần backfill worker cho luồng chính. Các lệnh PowerShell chạy từ thư mục gốc repository. Cần Python 3.11 trở lên và Docker Compose.

### B.1. Chuẩn bị môi trường

Tạo `.env` nếu chưa có; nếu đã có thì cập nhật các giá trị cần thiết trong file hiện tại:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Khởi động hạ tầng sau khi đã tạo `.env` root:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d postgres kafka kafka-init kafka-ui clickhouse
```

Các giá trị cần cho collector chạy trên host:

```dotenv
JETSTREAM_HOST=jetstream.us-west.bsky.network
KAFKA_BOOTSTRAP=localhost:9094
KAFKA_TOPIC_LIVE=bsky.raw.jetstream.live
KAFKA_TOPIC_DLQ=bsky.raw.jetstream.dlq
POSTGRES_DSN=postgresql://bluesky:bluesky@localhost:5432/bluesky
```

Đây là thông tin kết nối local theo cấu hình trong `infra/`. Realtime WebSocket không cần `JETSTREAM_API_KEY`. Khi processing chạy trong Docker network của hạ tầng, dùng Kafka bootstrap `kafka:9092`; khi chạy trên host, dùng `localhost:9094`.

Cài collector lần đầu; nếu đã có môi trường thì kích hoạt lại môi trường đang dùng:

```powershell
python -m venv collector/.venv
. ./collector/.venv/Scripts/Activate.ps1
python -m pip install -e ./collector
bluesky-collector db migrate
```

### B.2. Tạo và chạy job realtime

```powershell
bluesky-collector job create-realtime `
  --name "processing-realtime-create" `
  --collections "app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost" `
  --kinds "commit" `
  --operations "create" `
  --topic "bsky.raw.jetstream.live"
```

| Tham số | Mục đích với processing |
|---|---|
| `--collections` | Lấy post, like, repost; reply/quote nằm trong post. Không lọc topic/watchlist tại nguồn. |
| `--kinds "commit"` | Chỉ nhận event thay đổi record thuộc các collection đã chọn. |
| `--operations "create"` | Collector bỏ commit update/delete ở phía client trước khi publish Kafka. |
| Không truyền `--cursor` | Job mới bắt đầu từ live tip; khi chạy lại cùng job, collector dùng cursor đã lưu. |
| `--topic` | Chỉ rõ topic đầu vào của processing realtime. |

Lệnh tạo job chỉ ghi cấu hình PostgreSQL. Lấy ID từ thông báo `Created realtime job id=...`, rồi kiểm tra trước khi chạy worker. Thay `12` trong ví dụ bằng ID thực tế:

```powershell
bluesky-collector job list
bluesky-collector job show 12
bluesky-collector worker run --types realtime --concurrency 1
```

Worker chọn job theo loại, không chọn riêng job theo tên hoặc ID. Trước khi chạy, kiểm tra và pause các realtime job cũ không phù hợp nếu chúng cùng publish vào topic này. Chạy lại luồng đã tạo bằng job hiện có; không tạo thêm một job tương đương mỗi lần mở terminal.

### B.3. Kiểm tra input

Mở Kafka UI tại <http://localhost:8080>, xem topic `bsky.raw.jetstream.live`:

- Message mới từ job này phải có `message.payload.$type="network.bsky.jetstream.subscribeEvents#commit"`, `message.payload.operation="create"` và collection thuộc post/like/repost.
- `ingest.mode="realtime"`; headers có `mode`, `kind`, `collection`.
- Trong `job show`, kiểm tra `params.operations=["create"]`, `params.kinds=["commit"]` và đúng ba collection.

Input của processing được coi là stream commit-create thuộc ba collection post/like/repost do collector đã lọc; processing không kiểm tra lại kind/operation/collection để lọc event. Consumer của luồng chính chỉ subscribe `bsky.raw.jetstream.live`; `bsky.raw.jetstream.backfill` dành cho sample riêng và `bsky.raw.jetstream.dlq` dành cho kiểm tra lỗi publish của collector.

## C. Dữ liệu có từ collector

### C.1. Kafka message

Contract hiện có: [raw_jetstream_event.schema.json](../contracts/schemas/raw_jetstream_event.schema.json). Collector publish JSON UTF-8 làm Kafka value; key là DID của chủ record nguồn, headers là `mode`, `kind`, `collection`.

Ví dụ minh họa một post-create; metadata tùy chọn đã được lược bớt:

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "realtime",
    "interface": "network.bsky.jetstream.subscribeEvents",
    "host": "jetstream.us-west.bsky.network",
    "ingest_time": "2026-10-29T02:00:03.000000Z",
    "job_id": 12
  },
  "message": {
    "$type": "message",
    "payload": {
      "$type": "network.bsky.jetstream.subscribeEvents#commit",
      "seq": 1001,
      "did": "did:plc:author-a",
      "time": "2026-10-29T02:00:02.000000Z",
      "rev": "3example",
      "collection": "app.bsky.feed.post",
      "rkey": "post-p",
      "operation": "create",
      "record": {
        "$type": "app.bsky.feed.post",
        "text": "Học Spark #DataEngineering",
        "langs": ["vi-VN"],
        "tags": ["DataEngineering", "dataengineering"],
        "createdAt": "2026-10-29T02:00:00.000000Z"
      }
    }
  }
}
```

| Field | Cách processing sử dụng |
|---|---|
| `schema_version` | Chọn schema parse; bản hiện tại là `1`. |
| `ingest.*` | Nguồn, mode, interface, host, job và giờ tiếp nhận; giữ để truy vết. Realtime có các field task/segment/block tùy chọn để null trong envelope thực tế. |
| `message.$type` | Loại frame, thường là `message`; loại event cụ thể nằm trong payload. |
| `message.payload.$type` | Phải là `network.bsky.jetstream.subscribeEvents#commit` trong luồng này. |
| `message.payload.seq` | Số thứ tự nguồn, giữ để đối chiếu; khác Kafka offset. |
| `did`, `collection`, `rkey` trong payload | Ghép URI `at://{did}/{collection}/{rkey}` cho commit. |
| `message.payload.time` | Mốc thông báo nguồn; giữ trong raw để đối chiếu, không dùng làm `event_time` cho create. |
| `message.payload.record.createdAt` | Giờ tạo do record nguồn khai báo, dùng làm `event_time` của post/like/repost. Với post cũng là `post_created_at`; reply/quote dùng giờ tạo post nguồn, không dùng giờ tạo bài đích. |
| `message.payload.record` | Nội dung post hoặc quan hệ like/repost để chuẩn hóa. |

Kafka topic, partition, offset và timestamp do Kafka cung cấp khi consume, không nằm trong JSON envelope của collector. Giữ chúng cùng raw để truy vết.

Các [sample hiện có](../collector/sample/topic-message.txt) là bản export Kafka UI: trường `Value` chứa chuỗi JSON envelope. Chỉ cần parse thêm lớp `Value` khi đọc file export; khi consume Kafka thực tế, parse JSON trực tiếp từ value nhận được.

### C.2. Phân loại sự kiện

| Input | Dữ liệu sử dụng | Record nghiệp vụ sinh ra |
|---|---|---|
| Commit-create post thường | Text, ngôn ngữ, tags/facets, giờ tạo, tác giả | Một `post_changes`; thêm `post_watchlist_checks` nếu khớp. |
| Commit-create post reply | Thông tin post và `record.reply.parent.uri` | Post và một tương tác reply tới parent; không tạo thêm reply tới root. |
| Commit-create post quote | Thông tin post và URI post được quote trong embed | Post và tương tác quote sau khi xác định đúng loại embed/đích. Một post có thể vừa reply vừa quote. |
| Commit-create like/repost | DID người tương tác và `record.subject.uri` | Tương tác like/repost, chờ đủ metadata bài đích trước khi nạp. |

### C.3. Những dữ liệu cần bổ sung

Collector hiện đưa raw Jetstream vào Kafka, chưa cung cấp record chuẩn hóa hoặc enrichment AppView:

- Like/repost thường chỉ chứa tham chiếu bài đích; lấy text, ngôn ngữ, hashtag, giờ tạo và tác giả bài đích từ post đã biết hoặc AppView `getPosts`.
- `topic_ids`, `subject_topic_ids` và `matches` do processing suy ra từ cấu hình PostgreSQL; không phải field Jetstream trả về.
- `getProfiles` dùng bổ sung handle/tên hiển thị khi cần, không bắt buộc trước khi nạp tương tác vì `getPosts.author.did` đã nhận diện được tác giả.
- Không dùng counter AppView như `likeCount` để cộng thêm vào tổng sự kiện create, và không sinh post-create giả từ response `getPosts`.

## D. Output mong muốn

### D.1. Các nhóm output

| Output | Nội dung và mục đích |
|---|---|
| **Bronze Parquet** | Raw envelope đã nhận, metadata Kafka và tiếp nhận. Input từ collector là commit-create; dùng truy vết và làm input xử lý lại. |
| **Silver `post_changes`** | Record post-create đã chuẩn hóa: `record_uri`, `operation`, `author_did`, `event_time`, `post_created_at`, `text_raw`, `text_match`, `lang`, `hashtags`, `topic_ids`. |
| **Silver `interaction_changes`** | Tương tác create có đủ metadata đích: `source_record_uri`, `operation`, `interaction_type`, `actor_did`, `subject_uri`, `event_time`, `subject_author_did`, `subject_created_at`, `subject_text`, `subject_lang`, `subject_hashtags`, `subject_topic_ids`. |
| **Silver `post_watchlist_checks`** | Post-create có ít nhất một watchlist khớp: `record_uri`, `operation`, `event_time`, `matches`. Mỗi phần tử matches chứa `watchlist_id`, `matched_keywords`; không khớp thì không sinh dòng. |
| **Ba bảng ClickHouse cùng tên Silver** | Nạp record chuẩn hóa theo batch làm nguồn cho MV/SQL ở phần serving; processing không chỉ ghi số tổng cuối cùng. |
| **Buffer và tiến độ** | Interaction miss chỉ chờ trong RAM; hai checkpoint giữ offset riêng. Chưa có bảng/API số pending hoặc độ phủ bền. Phân biệt thiếu ngôn ngữ với chưa lấy được bài đích. |

`operation` trong cả ba output nghiệp vụ luôn là `create` ở phạm vi này. Giữ tên bảng/field theo [schema chuẩn hóa](../docs/04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa); không triển khai nhánh tăng/giảm mention còn có trong thiết kế cũ. URI nhận diện bài/quan hệ, không được coi là unique constraint chống replay. DDL thực thi đã có ở `clickhouse/migrations/001–008`: normalized dùng MergeTree với ORDER BY nghiệp vụ, rollup dùng AggregatingMergeTree và partition ngày UTC; chưa có TTL, chỉ có hai skip index `bloom_filter` của `post_changes` ở 008.

Thời gian lưu UTC, giữ độ chính xác microsecond nếu nguồn cung cấp. `event_time` lấy từ `record.createdAt` của hoạt động nguồn theo [quy ước thời gian ở thiết kế 03](../docs/03_processing_vi.md); `subject_created_at` là giờ tạo bài đích riêng biệt. Giờ collector nhận, timestamp Kafka và giờ xử lý chỉ dùng truy vết; runtime không lưu `fetched_at` AppView; chờ enrichment/retry không làm đổi `event_time`. Không tự bù `createdAt` thiếu/sai bằng giờ nhận hoặc giờ hiện tại. Post thiếu ngôn ngữ được gán `unknown`; hashtag được chuẩn hóa NFC/chữ thường và loại trùng trong một bài. Tương tác chỉ đi vào bảng phục vụ khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích; text rỗng hoặc hashtag/topic rỗng vẫn có thể hợp lệ. Metadata bài đích giữ giá trị đầu tiên trong thời gian entry còn ở Hazelcast. Sau eviction hoặc mất cache, lần lấy lại có thể dùng nội dung/rule mới; output CH cũ không được sửa. Hashtag đầu ra vẫn lọc theo labels snapshot của từng batch nguồn.

### D.2. Ví dụ record chuẩn hóa

Giả sử post P ở C khớp topic `data_engineering` và watchlist `wl_spark` từ cấu hình PostgreSQL. Sau đó B tạo một like tới P có `record.createdAt=2026-10-29T02:05:00Z`, nguồn thông báo lúc `02:05:02Z`, và processing đã lấy đủ metadata P. Output logic gồm ba nhóm dưới đây; khi ghi thực tế, mỗi phần tử được nạp vào bảng/dataset tương ứng:

```json
{
  "post_changes": [
    {
      "record_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "operation": "create",
      "author_did": "did:plc:author-a",
      "event_time": "2026-10-29T02:00:00.000000Z",
      "post_created_at": "2026-10-29T02:00:00.000000Z",
      "text_raw": "Học Spark #DataEngineering",
      "text_match": "học spark #dataengineering",
      "lang": "vi",
      "hashtags": ["dataengineering"],
      "topic_ids": ["data_engineering"]
    }
  ],
  "interaction_changes": [
    {
      "source_record_uri": "at://did:plc:actor-b/app.bsky.feed.like/like-l",
      "operation": "create",
      "interaction_type": "like",
      "actor_did": "did:plc:actor-b",
      "subject_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "event_time": "2026-10-29T02:05:00.000000Z",
      "subject_author_did": "did:plc:author-a",
      "subject_created_at": "2026-10-29T02:00:00.000000Z",
      "subject_text": "Học Spark #DataEngineering",
      "subject_lang": "vi",
      "subject_hashtags": ["dataengineering"],
      "subject_topic_ids": ["data_engineering"]
    }
  ],
  "post_watchlist_checks": [
    {
      "record_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "operation": "create",
      "event_time": "2026-10-29T02:00:00.000000Z",
      "matches": [
        {
          "watchlist_id": "wl_spark",
          "matched_keywords": ["spark"]
        }
      ]
    }
  ]
}
```

P là post thường nên bản thân việc tạo P không sinh `interaction_changes`; dòng like đến từ event riêng của B. Metadata tiếp nhận, Kafka và tham chiếu raw được giữ để truy vết nhưng lược khỏi ví dụ nghiệp vụ này.

### D.3. Điều kiện hoàn thành mốc đầu tiên

- Collector chạy đúng cấu hình B và có message mới trong topic realtime.
- Processing lưu được Bronze, chuẩn hóa post-create sang Silver và nạp `post_changes` trong ClickHouse.
- Post chứa `tags=["DataEngineering","dataengineering"]` tạo một hashtag chuẩn hóa `dataengineering` và đóng góp một post vào bucket khi nhãn đang bật trong snapshot batch; không khớp danh sách thì Silver giữ mảng rỗng, không bỏ post.
- Có thể query rollup phút/giờ của BR1 để đối chiếu với tập post-create kiểm chứng. Tạo bảng/MV trước khi nạp dữ liệu dùng kiểm chứng.
- Dùng trực tiếp stream commit-create thuộc ba collection đã được collector lọc để tạo output nghiệp vụ; không lọc lại event trong processing.
- Có checkpoint và thông tin lỗi/tiến độ để xác định đã đọc và ghi tới đâu; tương tác chưa đủ metadata được phân biệt với dữ liệu đã phục vụ.

Mốc này kiểm chứng nhánh hashtag của BR1. Nhánh topic/watchlist đã có ở J/K; luồng enrichment tương tác tiếp tục theo checklist A. Lệnh chạy Bronze/Silver đã có ở F; khởi tạo cấu hình và rollup ở I.

## E. Môi trường local và kết quả khởi tạo

Collector và processing dùng chung `.env` ở root repository. Kafka dùng `KAFKA_BOOTSTRAP`/`KAFKA_TOPIC_LIVE`; ClickHouse dùng `CLICKHOUSE_URL`/`CLICKHOUSE_DB`/`CLICKHOUSE_USER`/`CLICKHOUSE_PASSWORD`. `PROCESSING_*` chỉ còn cho cấu hình riêng như paths, Spark và kích thước batch. Xem [bảng cấu hình host/Docker](../infra/README.md#b-build-và-chuẩn-bị).

### E.1. Cấu trúc và cấu hình

| Thành phần | Trách nhiệm |
|---|---|
| [pyproject.toml](pyproject.toml) | Khai báo module `bluesky-processing`, PySpark 4.2.1, dependency cấu hình và công cụ dev/build/audit. |
| [requirements-build.lock](requirements-build.lock) | Bootstrap setuptools/wheel/packaging trước khi build PySpark từ source archive chính thức; cùng phiên bản và hash với lockfile dev. |
| [requirements.lock](requirements.lock) | Khóa dependency runtime và SHA-256. Chỉ PySpark được dùng source distribution, các package khác dùng wheel. |
| [requirements-dev.lock](requirements-dev.lock) | Bao gồm dependency cấu hình, build, test, audit và công cụ tạo lock; giữ cùng phiên bản runtime với `requirements.lock`. |
| `processing/.venv/` | Python environment riêng trong project; package ở `Lib/site-packages` trên Windows. Không dùng global site-packages và không commit `.venv`. |
| [Root .env.example](../.env.example), [config.py](src/bluesky_processing/config.py) | Đọc `.env` ở root như collector. Biến Kafka/ClickHouse dùng chung tên; chỉ option riêng processing có prefix `PROCESSING_`. Không tạo kết nối hoặc thư mục khi chỉ đọc cấu hình. |
| [spark.py](src/bluesky_processing/spark.py) | Tạo Spark session với UTC, cache/Ivy trong project và Python của `.venv`; local driver bind localhost, Spark UI tắt. |
| [audit_spark_archive.py](scripts/audit_spark_archive.py) | Đọc archive PySpark, kiểm tra SHA-256 qua PyPI và tra Maven metadata với OSV; không cài/chạy code bên trong archive. |
| [kafka-jars.lock](kafka-jars.lock), [kafka_dependencies.py](src/bluesky_processing/kafka_dependencies.py) | Khóa 4 JAR connector mới và 9 JAR dùng lại từ PySpark; tải vào cache trong project, kiểm tra hash và OSV, không resolve Maven khi chạy stream. |
| [bronze.py](src/bluesky_processing/bronze.py) | Giữ raw bytes/Kafka metadata; archive mỗi batch theo run và ngày tiếp nhận. |
| [pipeline.py](src/bluesky_processing/pipeline.py) | Đọc Kafka, quản lý checkpoint tùy chọn resume, lưu Bronze và chuyển cùng batch vào writer. |
| [clickhouse.py](src/bluesky_processing/clickhouse.py) | Insert post đã chuẩn hóa qua HTTP theo chunk, token retry ổn định và timestamp UTC. |
| [Dockerfile](Dockerfile), [.dockerignore](.dockerignore) | Runtime processing Linux với Python environment ở `/app/processing/.venv`. Không copy `.env`, `.venv` Windows, cache hoặc dữ liệu vào image. |

Lockfile ban đầu được kiểm tra trên Windows với Python 3.15.0/Java 25.0.4.1. Runtime hiện dùng Docker Linux, đã build từ lockfile và kiểm chứng suite mới ngày 2026-11-10 như đầu tài liệu. Environment Windows cũ không được tái sử dụng trong image; Python và dependency nằm trong container, không dùng global Python trên host.

| Cấu hình | Mặc định |
|---|---|
| Kafka bootstrap / topic | `localhost:9094` / `bsky.raw.jetstream.live`. |
| Kafka starting offsets | Raw fresh `latest`; enriched sink fresh `earliest`; resume dùng offset của checkpoint tương ứng. |
| Giới hạn / trigger Bronze | Tối đa 10.000 offset mỗi micro-batch; trigger mặc định xử lý tiếp sớm nhất có thể, không thêm khoảng chờ cố định. |
| Bronze / Silver | Raw ở `processing/data/bronze/jetstream`; Silver ghi trực tiếp CH, không có Silver Parquet. |
| Kafka enriched / giới hạn sink | `bsky.enriched.interactions` / mặc định 1.000 offset mỗi trigger; không chờ đủ 1.000. |
| Hazelcast | Cluster `blueskypulse`, map `post-metadata`; Docker một member, LRU 10.000 entry/member, không TTL/backup. |
| Buffer miss | Mặc định 25 URI OR tổng 1.000 interaction OR ngưỡng 60 giây từ phần tử đầu; timer độc lập batch Kafka. |
| Checkpoint processing | Hai root `processing/data/checkpoints/processing-live` và `interaction-sink`; mỗi run có thư mục riêng, latest-run.json trỏ tới run đã chuẩn bị gần nhất. |
| Cache Spark/connector | Host dùng `processing/.cache`; container dùng thư mục con `.cache/container`. |
| Spark master / timezone | `local[2]` / `UTC`; driver host và bind address là `127.0.0.1`, UI tắt. |
| ClickHouse | `http://localhost:8123`, database/user `bluesky`; mật khẩu demo ở `.env.example` root; Compose truyền cùng bộ `CLICKHOUSE_*` cho server và processing. |

Đường dẫn tương đối luôn tính từ `processing/`, không từ thư mục đang chạy lệnh. Mật khẩu ClickHouse có field riêng kiểu `SecretStr`, không gắn vào URL và không được in bởi lệnh `config`.

### E.2. Cài đặt và kiểm tra

Workflow chính là Docker Compose ở G; Dev Container đã được bỏ. Các lệnh dưới đây là tùy chọn để tạo lại environment Windows, không cần chạy nếu chỉ dùng container. Từ thư mục gốc repository, dùng Python 3.15 và chạy bằng PowerShell:

```powershell
python -m venv processing/.venv
./processing/.venv/Scripts/python.exe -m pip install --require-hashes --index-url https://pypi.org/simple --cache-dir processing/.cache/pip -r processing/requirements-build.lock
./processing/.venv/Scripts/python.exe -m pip install --require-hashes --no-build-isolation --index-url https://pypi.org/simple --cache-dir processing/.cache/pip -r processing/requirements-dev.lock
./processing/.venv/Scripts/python.exe -m pip install --no-index --no-deps --no-build-isolation -e ./processing
./processing/.venv/Scripts/python.exe -m pip check
./processing/.venv/Scripts/python.exe -m bluesky_processing config
./processing/.venv/Scripts/python.exe -m pytest processing/tests -q
./processing/.venv/Scripts/python.exe -m bluesky_processing check-spark
```

Các lệnh trên dùng trực tiếp Python trong `.venv` nên không phụ thuộc việc đã activate environment hay chưa. `.gitignore` loại `.venv`, `.cache`, dữ liệu, checkpoint và cache pytest khỏi Git. Chỉ tạo `.env` ở root từ `.env.example` root, không ghi đè file đã có. `processing/.env` cũ không còn được đọc; đã bỏ template riêng của module.

`requirements-build.lock` là bước bootstrap cần thiết khi tạo `.venv` mới: PySpark 4.2.1 trên PyPI chỉ phát hành source archive và cần setuptools/wheel để build. Build dùng các phiên bản đã khóa, không tự tạo environment build với dependency chưa khóa.

`config` chỉ hiển thị cấu hình đã resolve. `check-spark` tạo session local, đếm một dòng rồi dừng; không mở kết nối Kafka/ClickHouse và không chạy container. Lệnh streaming và chuẩn bị connector ở F.

Kết quả khởi tạo ô 1 ngày 2026-10-30: 14 test pass, `pip check` không có dependency hỏng; smoke test trả Spark `4.2.1`, `rows=1`, timezone `UTC`, driver host/bind address `127.0.0.1`, UI `false`. Kết quả mới của Bronze ở F.4.

Phép đếm trên Windows đã thành công, nhưng thử ghi checkpoint Parquet ngày 2026-10-31 thất bại vì Hadoop thiếu `winutils.exe`/native libraries. Lỗi này ảnh hưởng thao tác filesystem, không chỉ là cảnh báo. Xem [giải thích của Apache Hadoop](https://cwiki.apache.org/confluence/spaces/HADOOP2/pages/120730292/WindowsProblems). Không tải binary không được xác minh; dùng runtime Linux ở F.

### E.3. Kết quả kiểm tra bảo mật

Snapshot kiểm tra ngày **2026-10-30**:

| Phạm vi | Kết quả | Bằng chứng |
|---|---|---|
| Lockfile Python, gồm dependency trực tiếp/gián tiếp và công cụ dev | 52 package, 0 lỗ hổng đã biết trong cả hai lần quét pip-audit với PyPI và OSV; 0 package bị bỏ qua. Không miễn trừ advisory. | [PyPI report](security/python-audit-pypi.json), [OSV report](security/python-audit-osv.json). |
| JAR trong `pyspark==4.2.1` | Báo cáo sàng lọc gốc vẫn không đạt chính sách zero-advisory: 323 JAR, 352 cặp Maven artifact/version nhận diện được, 32 cặp có advisory; 85 JAR chưa nhận diện metadata. Không đổi kết quả thành sạch sau khi cài. | [Spark report](security/spark-audit.json). |
| Quyết định dùng Spark | Người dùng đã cho phép cài PySpark cho demo local, sau khi đánh giá ví dụ Commons Lang 2.6. Các finding khác chưa được xác minh thủ công từng cái; không phải kết luận toàn bộ JAR an toàn cho production. | [Quyết định demo local](security/local-demo-acceptance.json). |

Ví dụ đã đối chiếu chi tiết: `commons-lang:commons-lang:2.6` có trong `commons-lang-2.6.jar`, liên quan [CVE-2025-48924 / GHSA-j288-q9x7-2f5v](https://osv.dev/vulnerability/GHSA-j288-q9x7-2f5v). Theo thiết kế, nội dung bài là dữ liệu text/JSON, không dùng để quyết định class/plugin được nạp. Đây là đánh giá chấp nhận tạm cho demo local; chưa kiểm chứng toàn bộ đường gọi gián tiếp. Bản thân metadata PyPI của `pyspark` không báo advisory không có nghĩa các JAR đi kèm đã an toàn.

Quét lại lockfile Python bằng environment local:

```powershell
./processing/.venv/Scripts/python.exe -m pip_audit -r processing/requirements-dev.lock --disable-pip --require-hashes --vulnerability-service pypi --cache-dir processing/.cache/audit-pypi --format json --output processing/security/python-audit-pypi.json --progress-spinner off
./processing/.venv/Scripts/python.exe -m pip_audit -r processing/requirements-dev.lock --disable-pip --require-hashes --vulnerability-service osv --cache-dir processing/.cache/audit-osv --format json --output processing/security/python-audit-osv.json --progress-spinner off
```

Hash của artifact được pip kiểm tra lúc cài với `--require-hashes`. OSV kiểm tra advisory theo phiên bản; không thay thế kiểm tra hash của pip. Từ `unsafe` trong phần cuối lockfile dev là phân loại mặc định của pip-tools cho công cụ quản lý package như pip/setuptools, không phải một kết quả CVE; các phiên bản đó vẫn được khóa hash và nằm trong audit.

Để kiểm tra lại candidate Spark, tải archive chính thức từ [release PyPI](https://pypi.org/project/pyspark/4.2.1/#files) vào `processing/.cache/`, rồi chạy:

```powershell
./processing/.venv/Scripts/python.exe processing/scripts/audit_spark_archive.py processing/.cache/pyspark-4.2.1.tar.gz --output processing/security/spark-audit.json
```

Script trả exit code 1 khi có advisory, JAR chưa nhận diện hoặc lỗi tra cứu; không chuyển lỗi mạng thành kết quả sạch. Các công cụ này phát hiện lỗ hổng đã biết, không chứng minh không có mã độc hay lỗ hổng chưa công bố. Cần kiểm tra lại khi cập nhật dependency hoặc nguồn advisory thay đổi.

Ô 1 hoàn thành theo phạm vi demo local: PySpark đã khóa phiên bản/hash và Spark smoke test đã pass. Luồng Kafka, Bronze và ClickHouse writer hiện tại được mô tả ở F–H.

### E.4. Hạ tầng Docker cho demo local

[infra/docker-compose.yml](../infra/docker-compose.yml) phục vụ hạ tầng ngay từ giai đoạn setup, không để tới cuối dự án. **Người dùng tự chạy các service**; thay đổi này chỉ chuẩn bị Compose và kiểm tra cú pháp, không khởi tạo container.

| Service | Vai trò | Địa chỉ trên host |
|---|---|---|
| `postgres` | Job/cursor collector; cấu hình nghiệp vụ sẽ được bổ sung sau. | `127.0.0.1:5432`. |
| `kafka` | Raw events từ collector. | `127.0.0.1:9094`; container khác dùng `kafka:9092`. |
| `kafka-init` | Tạo các raw topic nếu chưa tồn tại; chạy xong sẽ exit. | Không mở cổng. |
| `kafka-ui` | Xem topic/message. | <http://127.0.0.1:8080>. |
| `clickhouse` | Kho dữ liệu chuẩn hóa và rollup. | HTTP `127.0.0.1:8123`, native `127.0.0.1:9000`. |
| `processing` | Runtime Linux cho Kafka → Bronze, chỉ bật qua profile `processing`. | Không publish port; đọc `kafka:9092` trong Compose network. |

ClickHouse dùng image chính thức `26.8.36.3`, ghim thêm manifest digest; có healthcheck và volume dữ liệu riêng. Database/user/password dùng bộ `CLICKHOUSE_DB`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` trong `.env` root, được Compose truyền thống nhất cho server và processing. `init-clickhouse` áp dụng migration bảng post như F.2.

Tất cả host port được bind `127.0.0.1`. Spark vẫn chạy `local[2]`, không cần master/worker riêng. Service `processing` tùy chọn đóng gói runtime Linux cho máy Windows; không tự chạy trong lệnh `up -d` bên dưới vì có profile riêng. Chưa có code backend/dashboard để chạy thành container trong bước này.

Các lệnh dưới đây dành cho người dùng chạy từ thư mục gốc repository:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml config --quiet
docker compose --env-file .env -f infra/docker-compose.yml up -d
docker compose --env-file .env -f infra/docker-compose.yml ps
```

Cấu hình Compose và kết nối các dịch vụ test đã được kiểm chứng trong suite runtime ngày 2026-11-10. Các ghi chú cài đặt/security có ngày cũ ở E ghi lại thời điểm khởi tạo; chúng không thay cho kiểm chứng luồng mới. Chưa chạy collector live hoặc benchmark.

## F. Chạy Kafka → Bronze Parquet

### F.1. Chuẩn bị connector

PySpark không kèm sẵn Kafka source. [Hướng dẫn Apache Spark](https://spark.apache.org/docs/latest/streaming/structured-streaming-kafka-integration.html) yêu cầu thêm connector cùng dependency; project khóa đúng Spark `4.2.1`/Scala `2.13`, không lấy phiên bản theo trang `latest`.

[kafka-jars.lock](kafka-jars.lock) khóa SHA-256 của 4 JAR mới từ Maven Central: `spark-sql-kafka-0-10_2.13:4.2.1`, `spark-token-provider-kafka-0-10_2.13:4.2.1`, `kafka-clients:3.9.2`, `commons-pool2:2.13.1`. Chín JAR dùng chung được kiểm tra hash và dùng lại từ PySpark, gồm Scala, Hadoop, SLF4J và các codec nén. Không tải thêm bản transitive cũ vào classpath.

Lệnh `prepare-kafka` tải các JAR còn thiếu vào cache của project, kiểm tra hash và tra OSV. Lệnh thất bại nếu có advisory ở JAR mới, hash sai, hoặc lỗi/thiếu kết quả tra cứu. Báo cáo local được lưu cùng cache ở `kafka-jars/audit.json`; `stream` chỉ nạp các JAR đã chuẩn bị, kiểm tra lại hash và lock, không gọi Maven để tải thêm lúc khởi động.

Snapshot ngày **2026-10-31**: 4 JAR mới không có advisory được OSV trả về; 9 JAR dùng lại vẫn có finding ở LZ4 và Snappy. Xem [báo cáo connector](security/kafka-audit.json). Trạng thái `no-known-new-findings` chỉ áp dụng cho phần thêm mới, không tuyên bố toàn bộ Spark sạch CVE. Các cảnh báo trong PySpark tiếp tục thuộc [quyết định demo local](security/local-demo-acceptance.json); báo cáo này không quét lại các thành phần shaded của Hadoop. Bước chuẩn bị JAR này không sửa lockfile Python; thay đổi Hazelcast/kafka-python có lockfile Python riêng đã cập nhật cho runtime mới.

Chạy lại `prepare-kafka` khi cần cập nhật kết quả advisory. Kết quả scan là snapshot, không phải chứng nhận an toàn vĩnh viễn. Các JAR được khóa hash trong project; image Linux và package Java của hệ điều hành chưa được quét CVE trong bước này.

### F.2. Chạy bằng Docker Compose

Chạy từ repository root trên host. Build rồi khởi động PostgreSQL, Kafka, Hazelcast, ClickHouse và container processing:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml build processing
docker compose --env-file .env -f infra/docker-compose.yml --profile processing up -d postgres kafka kafka-init clickhouse hazelcast processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Migration `clickhouse/migrations/001_normalized_tables.sql` được mount read-only vào container. Lệnh `init-clickhouse` tạo ba bảng `post_changes`, `interaction_changes`, `post_watchlist_checks` trong database đã cấu hình, chỉ giữ field nghiệp vụ; không ghi đè dữ liệu và không tự sửa bảng cũ có schema khác. Lệnh init cũng chạy 002 để tạo rollup hashtag BR1, 003 tạo topic BR1, 004 tạo rollup watchlist BR2, 005 tạo rollup tương tác BR3, 006 tạo rollup ngôn ngữ BR4 và 007 tạo rollup tác giả–topic BR6. Database cũ chạy thêm `python -m bluesky_processing migrate-clickhouse` sau khi dừng cả hai stream; xem [nâng cấp schema](../clickhouse/README.md#b-khởi-tạo). Hai stream nguồn/sink và cache ở L. Bước migrate-clickhouse chỉ là công cụ có sẵn cho database legacy, không cần cho database mới của demo.

| Lệnh | Cách bắt đầu | Checkpoint được lưu |
|---|---|---|
| `stream` | Lượt mới, Kafka `latest`; bỏ qua backlog đã có trước lúc Spark xác định offset ban đầu. | Thư mục run mới trong root mặc định; giữ nguyên các run cũ. |
| `stream --checkpoint` | Tiếp tục run gần nhất trong root mặc định. Chưa có run thì tạo run mới từ latest. | Dùng lại checkpoint của run đó. |
| `stream --checkpoint <PATH>` | Tương tự nhưng dùng root riêng; đường dẫn tương đối tính từ `processing/`. | Dùng `latest-run.json` trong root được chỉ định. |

```powershell
# Lượt mới từ latest, luôn lưu checkpoint.
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream

# Tiếp tục lượt gần nhất ở thư mục mặc định.
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream --checkpoint

# Override thư mục checkpoint khi cần.
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream --checkpoint data/checkpoints/demo
```

Mở terminal thứ hai cho sink (thêm `--checkpoint` khi muốn resume run gần nhất):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-interactions
```

Sink fresh đọc earliest, dùng root `interaction-sink` riêng; không dùng chung root với nguồn. Tạo run sink mới có thể đọc lại Kafka kết quả và tạo trùng CH. PostgreSQL phải được init trước nguồn; cấu hình hashtag/topic/watchlist qua I/J/K nếu cần dữ liệu có nhãn.

Chờ query bắt đầu đọc Kafka trước khi chạy collector nếu muốn quan sát sự kiện mới. Luồng realtime dùng trigger micro-batch mặc định, batch trước xong thì xử lý tiếp, không thêm chu kỳ chờ cố định. Không cần chạy job Bronze và Silver riêng.

Để resume, xử lý hết backlog hiện có rồi thoát, dùng `stream --checkpoint --available-now`. `stream --available-now` không có checkpoint vẫn là lượt mới từ latest, không đọc lại lịch sử. Biến `PROCESSING_KAFKA_STARTING_OFFSETS` và các lệnh `stream-bronze`, `stream-silver-posts`, `inspect-silver-posts` của bản cũ đã được bỏ để tránh hai luồng chạy khác nhau.

Xem thống kê raw mà không in nội dung bài:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing inspect-bronze
```

### F.3. Schema Bronze và checkpoint

Output mới: `processing/data/bronze/jetstream/run_id=<id>/batch_id=<id>/ingest_date=YYYY-MM-DD/*.parquet`. Mỗi batch có `_SUCCESS`; khi retry cùng run/batch, raw đã ghi xong được dùng lại, không ghi nối thêm. `run_id` tách các lượt mới, nên reset tiến độ không ghi vào cùng batch path của lượt trước. Bronze không parse/lọc nghiệp vụ, không thay thế raw bằng record đã chuẩn hóa.

| Cột Bronze | Kiểu Spark | Ý nghĩa |
|---|---|---|
| `kafka_key`, `raw_value` | binary, nullable | Key/value nguyên byte. |
| `raw_json` | string, nullable | Value cast sang text để đọc/parse; giữ `raw_value` để khôi phục byte gốc. |
| `kafka_topic`, `kafka_partition`, `kafka_offset` | string, int, long | Vị trí trong Kafka; offset không phải `payload.seq`. |
| `kafka_timestamp`, `kafka_timestamp_type` | timestamp, int | Timestamp và loại timestamp Kafka. |
| `kafka_headers` | array of struct | Giữ key/value binary, thứ tự và key lặp. |
| `ingested_at`, `ingest_date` | timestamp, date | Thời gian xử lý raw và ngày partition, đều theo UTC. |

Root checkpoint mặc định: `processing/data/checkpoints/processing-live`. `latest-run.json` trỏ tới run gần nhất; mỗi thư mục `<run_id>` chứa `blueskypulse-source.json`, offset log và commit log của Spark. Manifest ràng buộc Kafka bootstrap/topic, Bronze output, ClickHouse URL/database, kích thước chunk insert, phiên bản pipeline và nguồn event_time. Lệnh in cả `checkpoint_directory` (root để truyền lại cho `--checkpoint`) lẫn `checkpoint_path` (checkpoint Spark cụ thể).

Checkpoint luôn lưu bền qua bind mount, không dùng checkpoint tạm. Không truyền thư mục `<run_id>` hoặc checkpoint Bronze/Silver của bản cũ vào option mới; option nhận root chứa `latest-run.json`. Chỉ chạy một query cho mỗi root checkpoint. Không xóa checkpoint/output đang được sử dụng.

`startingOffsets=latest` chỉ quyết định vị trí ban đầu của query mới. Khi resume, Spark dùng offset đã lưu. `failOnDataLoss=true`: nếu reset Kafka/topic hoặc offset hết retention, checkpoint cũ có thể không còn hợp lệ. Khi chủ động reset Kafka, chạy không có `--checkpoint` để bắt đầu lượt mới. Manifest chưa phát hiện topic bị tạo lại cùng tên; không dùng checkpoint cũ để tiếp tục một nguồn đã reset.

### F.4. Kiểm chứng và giới hạn

Bộ kiểm thử chạy trong Docker Linux, gồm test Spark và test tùy chọn Kafka + ClickHouse. Dữ liệu thử được gửi bằng Kafka producer vào topic nghiệm thu riêng và database `acceptance_*`, không dùng collector live. Các test xác nhận:

Kết quả lịch sử processing ngày 2026-10-31 (kết quả mới nhất xem đầu tài liệu và L.5): **59 test pass, 1 deselected** (58 test runtime/Spark/config và 1 integration Kafka + ClickHouse), không skip test. Test bị loại là script audit không thuộc runtime. Phạm vi gom env chỉ giữ thay đổi trong processing và file root; code/test collector và các service hạ tầng vốn có được giữ nguyên. Migration được chạy thành công trên image ClickHouse 26.8.36.3 của Compose.

- Query mới từ latest bỏ qua record đã có trước khi query bắt đầu; post/like phát sinh sau đó được archive raw, chỉ post đi vào bảng `post_changes`.
- Stop query, gửi post khi đang dừng, rồi resume cùng checkpoint: query ID được giữ, post mới được insert tiếp.
- Chạy lượt mới không resume: bỏ qua backlog lúc đang dừng, tiếp tục nhận record mới và vẫn lưu checkpoint riêng.
- ClickHouse giữ UTC/microsecond từ createdAt, text NFC/chữ thường và hashtag không trùng; không tạo thư mục Silver Parquet.
- Gửi lại cùng run/batch/chunk: `_SUCCESS` ngăn ghi lại raw, token insert ngăn tăng số dòng ClickHouse trong cửa sổ dedup đã cấu hình.

Chưa demo Jetstream → collector → topic live, chưa kiểm thử lỗi hạ tầng chuyên sâu. Các kết quả Bronze/Silver Parquet ở phiên bản 1.14.x là lịch sử nghiệm thu của code cũ; không dùng lệnh cũ để chạy phiên bản hiện tại. Các snapshot fixture còn trong repository chỉ dùng đối soát lịch sử; artifact tạm có thể đã được dọn, không phải state vận hành mới.

## G. Làm việc với container Linux

### G.1. Build và chạy

VS Code/Git chạy trên Windows; Kafka, ClickHouse và processing chạy Linux qua [Compose](../infra/docker-compose.yml). Container processing khởi động bằng `sleep infinity`; stream được gọi thủ công theo F.2. Source và tests bind mount, thư viện Python/Java nằm trong image; đổi dependency hoặc Dockerfile thì rebuild.

### G.2. Chạy và kiểm thử

Bộ runtime offline (có test Spark, không tự bật hạ tầng):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec -T -e PROCESSING_SPARK_TESTS=1 processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive and not pipeline_live'
```

Test Kafka + ClickHouse thật, dùng topic/database riêng và cần hai dịch vụ đang hoạt động:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec -T -e PROCESSING_LIVE_TESTS=1 processing python -m pytest tests/test_pipeline_live.py -q -s -p no:cacheprovider
```

Test audit bị loại vì script audit không cần trong runtime image. Không bỏ qua test Spark/UTC để nghiệm thu processing. Test integration giữ database/topic nghiệm thu để đối soát; retention của topic thử là một giờ, file test/checkpoint tạm nằm trong vùng pytest của container.

### G.3. Mở terminal trong container

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing bash
```

Trong shell: `python -m bluesky_processing config`, `python -m bluesky_processing stream`, hoặc `python -m bluesky_processing stream --checkpoint`. Dừng stream bằng Ctrl+C trước khi stop container. Khi bật lại, cần `--checkpoint` nếu muốn tiếp tục run trước; chạy không có option sẽ tạo run mới từ latest.

### G.4. Environment, dữ liệu và vòng đời

| Thành phần | Vị trí |
|---|---|
| Source/test | Host `processing/src`, `processing/tests`, bind mount vào `/app/processing`. |
| Python environment | `/app/processing/.venv` trong image. |
| Bronze/checkpoint | Host `processing/data`, bind mount `/app/processing/data`. |
| Connector/Spark cache | Host `processing/.cache`, cache runtime dưới `.cache/container`. |
| Migration | Host `clickhouse/migrations`, mount read-only `/app/clickhouse/migrations`. |
| Silver | Bảng `post_changes` trong ClickHouse; không có file Silver mới. |

## H. Parse và chuẩn hóa post sang Silver

### H.1. Chạy và kiểm tra

Silver được tạo từ chính micro-batch Kafka trong bộ nhớ, sau khi raw của batch được archive. Writer HTTP gửi synchronous `JSONEachRow` theo chunk tối đa `PROCESSING_CLICKHOUSE_BATCH_ROWS` (mặc định 1000). Không cần thêm connector Python/JDBC. Kafka `maxOffsetsPerTrigger` mặc định 10000 giới hạn input mỗi batch.

Migration nằm tại [001_normalized_tables.sql](../clickhouse/migrations/001_normalized_tables.sql). Stream nạp `post_changes` và checks; worker ở L nạp `interaction_changes`. Reply/quote vẫn là post trong bảng bài, quan hệ đích được tách sang nhánh tương tác. `topic_ids` hiện được gắn từ snapshot dictionary PostgreSQL; không khớp thì mảng rỗng. `hashtags` trước khi ghi Silver chỉ giữ nhãn hợp lệ theo cấu hình PostgreSQL; raw Bronze giữ đủ nhãn.

### H.2. Schema và quy ước thời gian

- Business fields: URI, operation, tác giả, event_time, post_created_at, text_raw/text_match, lang, hashtags, topic_ids theo thiết kế 03.
- Bảng ClickHouse không lưu source/mode/job/sequence, timestamp tiếp nhận/xử lý hoặc field Kafka. Bronze giữ nguyên raw và metadata để truy vết. Kafka topic/partition/offset vẫn có trong DataFrame nội bộ và state để sắp chunk/retry; writer chỉ chiếu field nghiệp vụ.
- `event_time=post_created_at=record.createdAt` của post. Parse offset nguồn, chuyển UTC và giữ microsecond. Timestamp gửi HTTP có `Z`; ClickHouse dùng `DateTime64(6, 'UTC')`, không dựa vào timezone host. Frontend tự đổi múi giờ hiển thị.
- Không dùng giờ nguồn/nhận/xử lý hoặc giờ hiện tại để bù createdAt. Không thêm lọc create hoặc nhánh tách dữ liệu lỗi ở processing.

### H.3. Kiểm chứng và phạm vi còn lại

Batch ghi Bronze trước, sau đó insert ClickHouse; Spark chỉ commit batch khi callback thành công. Hai nơi lưu không có transaction chung. Retry token xác định từ run_id/batch_id/chunk_id; sort Kafka topic/partition/offset giữ thứ tự và chunk ổn định. Bảng MergeTree bật `non_replicated_deduplication_window=10000`; dedup có giới hạn cửa sổ, không phải dedup nghiệp vụ hoặc cam kết exactly-once toàn hệ thống. Lượt mới dùng run_id mới, không khử trùng với một lượt replay độc lập.

[`ClickHouse: deduplicating inserts on retries`](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries) mô tả giới hạn token và cửa sổ dedup. Rollup/materialized view đã triển khai ở 002–007 và được kiểm thử storage; writer bật dependent MV dedup. Điều này vẫn không bảo đảm exactly-once khi replay khác run hoặc lỗi một phần chuỗi MV. Source post/checks truyền lỗi insert cho Spark; interaction sink log/bỏ chunk insert lỗi theo chính sách demo.

Đã bổ sung rollup hashtag BR1 theo I; topic BR1 đã có ở J; watchlist BR2 đã có ở K; enrichment và bảng tương tác đã có ở L; rollup tương tác BR3 đã có ở M; BR4 đã có ở N; rollup/query BR6 đã có ở P. Demo collector live và kiểm thử lỗi chuyên sâu tiếp tục hoãn theo phạm vi đã thống nhất.

## I. Hashtag theo dõi và rollup BR1

### I.1. Quy tắc và ranh giới với topic

Hashtag nguồn được chuẩn hóa đầy đủ trước khi xét topic. Output post/interaction chỉ giữ giao với tập nhãn `enabled=true` trong `tracked_hashtags`; không xét thời gian tạo sự kiện so với lúc bật/tắt. Mảng rỗng vẫn giữ record. Cache Hazelcast chứa đầy đủ hashtag và topic trước lọc.

### I.2. Khởi tạo và quản lý

```bash
python -m bluesky_processing init-postgres
python -m bluesky_processing track-hashtag --hashtag spark
python -m bluesky_processing untrack-hashtag --hashtag spark
python -m bluesky_processing list-hashtags
```

Bật/tắt chỉ upsert enabled; không lịch sử interval. Bảng mới được tạo trực tiếp cho môi trường phát triển, không migrate dữ liệu cũ.

### I.3. Snapshot, checkpoint và retry

Đầu micro-batch nguồn, đọc tập enabled và đóng băng snapshot version 2 trong checkpoint. Retry cùng batch dùng snapshot cũ, batch mới đọc cấu hình mới. Manifest pipeline version 6. Cấu hình thay đổi không tự sửa output đã ghi; interaction chờ trong RAM dùng tham chiếu snapshot batch nguồn. Không serialize cả snapshot cho từng interaction.

### I.4. Kiểm chứng và query

Test kiểm tra nhãn cũ/mới không bị giới hạn bởi event_time, normalize, bật/tắt idempotent, checksum và freeze snapshot. Storage test đối soát post, watchlist và rollup; Kafka integration kiểm tra hai stream và bốn loại interaction. Các query hashtag CH giữ schema hiện tại.

### I.5. Nghiệm thu qua Kafka thật trong Docker

Dùng `PROCESSING_SPARK_TESTS=1 PROCESSING_STORAGE_TESTS=1 PROCESSING_LIVE_TESTS=1` và database/topic tạm của test. Cần thêm Hazelcast. Kết quả kiểm thử mới được báo riêng, không dùng số nghiệm thu phiên bản SQLite làm bằng chứng cho kiến trúc mới.

## J. Dictionary topic và BR1

### J.1. Quy tắc xử lý

`backend/db/002_topic_dictionary.sql` lưu topic dùng chung cho demo: ID ổn định, tên hiển thị, keywords, hashtag rule và trạng thái bật/tắt. Mỗi batch đọc một snapshot đã chuẩn hóa từ PostgreSQL; một rule topic khớp nếu có ít nhất một keyword/cụm từ **hoặc** một hashtag khớp. Nhiều keyword/hashtag cùng khớp vẫn chỉ sinh một topic_id. Một bài có thể thuộc nhiều topic; không cộng topic để suy tổng bài duy nhất.

Text/keyword dùng Unicode NFC và chữ thường, giữ dấu. Cụm từ chấp nhận các khoảng trắng liên tiếp/newline; dấu câu trong keyword được khớp literal. Biên từ dùng Unicode word character (`\w`): spark không khớp sparkle/sparked, c++ không khớp c++17. Đây là matching bằng rule, không phải NLP/fuzzy search hoặc bộ tách từ theo ngôn ngữ. Hashtag rule khớp chính xác với hashtag chuẩn hóa của tags/facets.

Thứ tự trong `to_post_changes`: trích `_content` đầy đủ → gắn topic_ids từ text/hashtag đầy đủ → lọc hashtag theo dõi cho Silver. Ví dụ chỉ theo dõi hashtag dataengineering, nhưng topic Spark có rule hashtag spark: bài chứa spark vẫn thuộc topic Spark dù mảng hashtags Silver không có spark. Topic không tự thêm hashtag vào bài hoặc danh sách theo dõi. Bài không khớp vẫn được lưu với topic_ids rỗng.

### J.2. CLI quản lý

Khởi tạo trước khi chạy stream:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing set-topic --topic-id data_engineering --name "Data Engineering" --keyword "Spark" --keyword "data engineering" --topic-hashtag "#DataEngineering"
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing list-topics
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing disable-topic --topic-id data_engineering
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing enable-topic --topic-id data_engineering
```

`set-topic` tạo hoặc thay toàn bộ tên/rule của ID đó; keyword và topic-hashtag có thể lặp flag, được chuẩn hóa/loại trùng. ID bắt đầu bằng a–z, còn lại a–z/0–9/_/-. Topic cần tên không rỗng và ít nhất một rule. Sửa topic đang tắt không tự bật lại; enable/disable ID chưa tồn tại báo lỗi. Tắt thay cho xóa để giữ định danh đang được số liệu cũ tham chiếu. Không cần đổi schema Silver vì topic_ids đã có.

### J.3. Snapshot và lịch sử

Trước insert, lưu snapshot tại `<checkpoint>/<run_id>/topic-snapshots/<batch_id>.json`, checksum và ghi fingerprint/thời gian snapshot vào log. Batch mới đọc rule hiện hành; retry đúng batch dùng snapshot cũ dù database/rule đã thay đổi. Hashtag và topic có snapshot riêng; không giả định chúng được chỉnh đồng thời trong một transaction. Cả hai dùng chung cơ chế ghi file tạm/fsync/rename và kiểm tra checksum, snapshot hashtag hiện dùng version 2 (tập enabled, không interval).

Topic áp dụng dictionary của đợt xử lý, không thêm điều kiện event_time >= giờ tạo rule. Sửa/bật/tắt ảnh hưởng các post chưa xử lý ở batch tiếp theo; không update các post hoặc rollup đã ghi. Không tự đọc lại Bronze để phân loại lịch sử. Topic rule có thể được chuẩn bị trước khi nạp tập lịch sử demo; snapshot của từng batch là căn cứ đã dùng.

Manifest hiện dùng pipeline version 6 và kiểm tra binding khi resume; manifest khác version/binding bị từ chối. Source fresh bắt đầu latest; sink fresh bắt đầu earliest. Không có bước chuyển dữ liệu/checkpoint cũ trong phạm vi phát triển này.

Tương tác/L4 đã triển khai ở L: subject_topic_ids lấy từ metadata đầy đủ trong Hazelcast, không phân loại từ hashtag Silver đã lọc. Khi URI còn cache, topic_ids giữ nguyên; sau eviction, getPosts có thể phân loại bằng rule snapshot mới. Watchlist đã có ở K; API/UI quản lý và cảnh báo vẫn để sau.

### J.4. Rollup và kiểm chứng

`003_topic_rollups.sql` tạo topic_minute/hour và mv_topic_minute/hour, đọc topic_ids của post_changes theo event_time UTC. State sum(UInt64), partition ngày, cửa sổ dedup 10000 ở cả phút/giờ; writer bật dedup MV. Tạo đủ bảng/MV trước ingest, không tự backfill dữ liệu cũ.

```sql
SELECT topic_id, bucket_time, sumMerge(post_count_state) AS new_posts
FROM topic_hour
GROUP BY topic_id, bucket_time
ORDER BY topic_id, bucket_time;
```

Test unit/Spark kiểm tra word/phrase/Unicode, nhiều rule khớp một topic, nhiều topic, topic tắt, không khớp và snapshot retry/checksum. Kịch bản Kafka ngày 2026-11-02 từng kiểm tra CLI/rule/rollup/resume/retry như mô tả tiếp theo; đây là nghiệm thu lịch sử, phạm vi Kafka mới ở L.5. Topic khớp qua hashtag `other` không nằm trong danh sách theo dõi là trường hợp kiểm chứng bắt buộc. Kết quả cuối ngày 2026-11-02: **83 passed, 1 deselected**, không skip test, 74.02 giây; audit test là test duy nhất bị loại. Toàn bộ pytest chạy trong Docker Python 3.15/Java 25/PySpark 4.2.1, PostgreSQL 16, Kafka 3.8.0 và ClickHouse 26.8.36.3 trên network test riêng. Dùng image runtime đã build ở lượt hashtag với source/tests hiện tại bind mount read-only; không thay dependencies, không pip install hoặc chạy pytest trên host. Kịch bản Kafka đã kiểm chứng CLI tạo/tắt topic, sửa rule, topic khớp hashtag không được theo dõi, Silver/rollup topic từng phút/giờ và retry giữ snapshot. Các con số ở I.5 là nghiệm thu hashtag trước khi thêm topic.

Chưa chạy Jetstream/collector; watchlist đã có ở K, enrichment đã có ở L, chưa có API/UI; không tự tính lại lịch sử khi thay dictionary. Lệnh suite đầy đủ vẫn như I.5, bật cả PROCESSING_SPARK_TESTS/PROCESSING_STORAGE_TESTS/PROCESSING_LIVE_TESTS và chỉ loại invalid_spark_archive.


## K. Watchlist và mention mới BR2

### K.1. Cấu hình và so khớp

`init-postgres` chạy thêm [003_watchlist_dictionary.sql](../backend/db/003_watchlist_dictionary.sql); `init-clickhouse` chạy thêm [004_watchlist_rollups.sql](../clickhouse/migrations/004_watchlist_rollups.sql). Cần chạy cả hai init trước khi chạy stream phiên bản mới.

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing set-watchlist --watchlist-id wl_spark --name "Apache Spark" --keyword "spark" --keyword "apache spark"
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing list-watchlists
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing disable-watchlist --watchlist-id wl_spark
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing enable-watchlist --watchlist-id wl_spark
```

ID ổn định theo mẫu `[a-z][a-z0-9_-]*`; name không rỗng, có ít nhất một keyword. set-watchlist thay toàn bộ keyword, loại trùng, NFC/chữ thường và chuẩn hóa khoảng trắng; giữ trạng thái disabled khi sửa. Rule là từ/cụm từ literal theo biên từ Unicode, OR giữa keyword; không phải regex người dùng. Watchlist xét `text_match`, độc lập topic và hashtag theo dõi. Không biến hashtag metadata thành keyword văn bản nếu text không có từ đó.

Snapshot `watchlist-snapshots/<batch_id>.json` được ghi bền trong checkpoint trước insert; bật/tắt/sửa áp dụng cho batch mới, retry dùng snapshot cũ kể cả Database đã thay đổi. Không quét lại lịch sử hoặc áp khoảng hiệu lực hashtag cho watchlist. Ba snapshot hashtag/topic/watchlist được đọc riêng, không phải một transaction cấu hình liên bảng.

### K.2. Silver, rollup và retry

Mỗi post-create khớp sinh một dòng `post_watchlist_checks(record_uri,operation,event_time,matches)`, theo đúng 03/C và 04/C. Không khớp thì không sinh dòng checks nhưng vẫn lưu post_changes. Mỗi watchlist chỉ có một phần tử matches chứa toàn bộ keyword khớp đã loại trùng; `event_time` kế thừa `record.createdAt` của post, UTC microsecond.

`mv_watchlist_minute` chỉ mở matches, không mở matched_keywords: bài khớp hai keyword cùng watchlist vẫn chỉ tăng một mention. `mv_watchlist_hour` gộp state phút lên giờ. Các bảng phút/giờ dùng `sum(UInt64)`, theo bucket UTC của event_time; không trừ update/delete và không phải số bài đang còn khớp.

```sql
SELECT watchlist_id, bucket_time, sumMerge(mention_count_state) AS new_mentions
FROM watchlist_hour
GROUP BY watchlist_id, bucket_time
ORDER BY watchlist_id, bucket_time;
```

Writer ghi post_changes rồi checks, synchronous và chunk theo thứ tự Kafka. Hai insert không có transaction chung: có thể tạm thấy post khi checks chưa ghi xong. Retry cùng run/batch dùng snapshot và token cũ trên từng bảng, trong cửa sổ dedup 10000 block ở Silver/rollup; không bảo đảm dedup nghiệp vụ cross-run hoặc phục hồi mọi lỗi MV. Không có baseline, ngưỡng cảnh báo, API hoặc UI trong bước này.

**Checkpoint hiện tại:** manifest version 6 ràng buộc stream/nguồn/đích và cấu hình quan trọng; khác version/binding bị từ chối. Source fresh latest và sink fresh earliest, hai root riêng. Không có chuyển đổi checkpoint/dữ liệu cũ trong phạm vi này.

### K.3. Kiểm chứng trong Docker

Kết quả lịch sử bước watchlist ngày 2026-11-02, suite đầy đủ: **91 passed, 1 deselected, 0 skipped**, 83.12 giây. Dùng cùng runtime image đã có dependency, mount source/test/migration hiện tại read-only; không cài pip hoặc chạy pytest trên host. Kafka, PostgreSQL, ClickHouse là các container riêng với database/topic kiểm thử cô lập. Audit test invalid_spark_archive tiếp tục được loại theo phạm vi đã thống nhất.


Đã kiểm chứng nhiều keyword cùng watchlist chỉ tạo một mention, nhiều watchlist trên một bài, cấu hình bật/tắt/sửa qua CLI và PostgreSQL thật, không khớp vẫn lưu post, loại like khỏi nhánh checks, UTC microsecond, Kafka latest/resume và retry batch cũ giữ snapshot. Kịch bản storage tại thời điểm đó dùng chunk 2 dòng, mô phỏng mất phản hồi sau khi cả post/checks đã insert thành công rồi đổi cấu hình và retry: số checks/mention vẫn giữ nguyên. Cả rollup phút và giờ được đối soát. Đây là lỗi mô phỏng ở client sau insert thật, chưa phải thử cắt mạng/kill ClickHouse hoặc kiểm thử tải.

```bash
docker exec bp-watchlist-processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Container/network kiểm thử được dọn sau nghiệm thu; lệnh trên ghi lại cách suite đã chạy. Chưa chạy Jetstream → collector thật, baseline/cảnh báo hoặc API/UI.


## L. Tương tác và enrichment L4

### L.1. Phạm vi và cách gom URI

Cache hit publish interaction đã enrich ngay lên Kafka kết quả. Cache miss gom dict URI → list interaction, flush khi 25 URI khác nhau OR tổng 1.000 interaction OR ngưỡng 60 giây mặc định từ phần tử đầu. Timer độc lập chạy khi không có Kafka input. Khóa add/flush bảo đảm xử lý nhóm xong, clear/reset rồi mới thêm tiếp.

### L.2. Cache và nhóm chờ

Hazelcast một member demo, map `post-metadata` với LRU/10.000 entry theo member, không TTL. Key URI; value JSON metadata đã kiểm tra, chuẩn hóa và phân loại topic, hashtag đầy đủ. Nạp từ Kafka post và getPosts. `put_if_absent` giữ metadata trong thời gian cache còn entry; sau eviction có thể lấy/phân loại lại. Giới hạn entry không giới hạn byte và LRU lấy mẫu theo partition.

Nhóm miss chỉ nằm trong Python driver RAM, tồn tại xuyên micro-batch; không SQLite/pending/outbox/staged_batches. Giữ tham chiếu labels/rules của batch. Kiểm tra lại cache trước khi gọi API để dùng post vừa đến. AppView gọi tối đa 25 URI, giữ khoảng cách request cấu hình; chuẩn hóa bằng Python, không tạo Spark job cho mỗi HTTP response.

### L.3. Kafka kết quả và ClickHouse

Topic mặc định `bsky.enriched.interactions`, một message/interaction, key subject_uri, value `schema_version=1` và `interaction` có cột nghiệp vụ cùng ingest_time collector. Không archive response AppView. Post AppView không thành post-create/watchlist.

Kafka producer dùng `kafka-python` và retry native qua `PROCESSING_KAFKA_PRODUCER_CONFIG` JSON, mặc định `{}` dùng cấu hình thư viện. Có thể đặt `retries`, `retry_backoff_ms`, `delivery_timeout_ms`; không vòng retry ứng dụng. Lỗi cuối cùng log và bỏ.

Consumer `stream-interactions` dùng Spark, checkpoint riêng, fresh earliest và maxOffsetsPerTrigger=1.000; CH chunk tối đa 1.000. Malformed message log/bỏ. CH writer dùng urllib không native retry: insert interaction lỗi log/bỏ chunk để callback hoàn tất và checkpoint tiến tiếp. Dữ liệu đã gửi có thể mất/trùng khi lỗi một phần; phục hồi nâng cao để sau. Post/watchlist giữ hành vi retry hiện tại.

### L.4. Chạy trong Compose

```bash
docker compose --env-file .env -f infra/docker-compose.yml --profile processing up -d --build processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
```

Hai terminal riêng:

```bash
# Nguồn: raw Kafka → post/watchlist CH và enriched Kafka
python -m bluesky_processing stream --checkpoint
# Đích: enriched Kafka → interaction CH
python -m bluesky_processing stream-interactions --checkpoint
```

Trong container, thêm tiền tố `docker compose --env-file .env -f infra/docker-compose.yml exec processing` trước mỗi lệnh Python. Không chạy hai instance cùng checkpoint. Dừng bình thường flush nhóm miss còn lại; crash mất buffer. Sink fresh earliest để nhận dữ liệu publish trước khi nó khởi động.

60 giây là ngưỡng bắt đầu flush mặc định, không phải cam kết đã gửi xong: chờ lock, khoảng cách request, HTTP và delivery có thể kéo dài hơn. Cấu hình cho phép tăng ngưỡng này. Sau flush, dict/count/timer luôn reset trước khi nhận thêm; timer thread kiểm tra mỗi giây khi Kafka idle.

### L.5. Kiểm chứng và giới hạn

Unit test ngưỡng 25/1.000/60, timer lúc idle, reset trước arrival mới, cache hit không gọi API, lỗi API/publish được bỏ, payload schema và CH failed chunk. Integration dùng Kafka/PostgreSQL/Hazelcast/CH thật và HTTP fixture, giữ UTC microseconds, kiểm tra eviction/refetch và resume sink. Chưa benchmark. Không sửa UI, collector hoặc thực hiện chuyển dữ liệu cũ.

## M. Rollup tương tác và xếp hạng BR3

### M.1. Phạm vi triển khai

[005_interaction_rollups.sql](../clickhouse/migrations/005_interaction_rollups.sql) tạo ba cặp bảng phút/giờ và sáu MV từ `interaction_changes`: `post_interaction_*`, `post_interaction_by_hashtag_*`, `post_interaction_by_topic_*`. Chạy lại `init-clickhouse` để tạo chúng trước khi mở cả hai stream. Bảng normalized vẫn ở migration 001; file 005 hiện tại chỉ tạo rollup BR3, thay cho số thứ tự của migration tương tác cũ đã được gộp vào 001.

MV phút đếm create bằng `sumState(UInt64)`; MV giờ gộp state phút bằng `sumMergeState`. Giờ được tạo trước MV phút để nhận ngay dữ liệu mới. Bucket UTC lấy từ `event_time` của hoạt động nguồn, nên enrichment đến muộn bổ sung đúng phút/giờ cũ. Giữ riêng bốn loại tương tác trong khóa; tính cả self-engagement. Mảng hashtag/topic rỗng không sinh dòng ở nhánh nhãn nhưng vẫn đếm ở nhánh theo bài.

### M.2. Query sử dụng

SQL Top N ở [theo bài](../clickhouse/queries/br3_top_posts.sql), [theo hashtag](../clickhouse/queries/br3_top_hashtag.sql), [theo topic](../clickhouse/queries/br3_top_topic.sql). Tham số `date_from`, `date_to` là UTC, cửa sổ nửa mở `[from,to)` căn phút; `top_n` là số bài trả về. Query nhãn nhận thêm `hashtag` hoặc `topic_id`. Score mặc định là tổng like/repost/reply/quote, hệ số bằng 1; đồng điểm xếp URI tăng dần. Với cửa sổ căn giờ, dùng bảng tương ứng `_hour` thay `_minute`. Chưa có backend API/dashboard BR3.

### M.3. Retry, dữ liệu cũ và kiểm chứng

Mỗi bảng rollup giữ cửa sổ dedup 10000 như BR1/BR2. Consumer Kafka kết quả gửi chunk với token run/batch/chunk và bật dedup MV. Retry cùng token trong cửa sổ không tăng số đếm; đây không phải dedup nghiệp vụ cross-run hoặc cam kết exactly-once khi lỗi một phần chuỗi MV.

Init không tính lại dữ liệu `interaction_changes` đã có; không dùng `POPULATE`, không tự replay Kafka/checkpoint để bù lịch sử. Backfill có kiểm soát là công việc riêng. Chưa thêm TTL/index phụ.

Kiểm thử storage BR3 dùng database riêng: tạo/init lặp lại, đủ bốn loại tương tác, nhiều nhãn và nhãn rỗng, self-engagement, event đến muộn, biên phút/giờ, retry token, state sau merge, Top N và thứ tự khi đồng điểm. Kịch bản Kafka của phiên bản ngày 2026-11-03 từng đối soát cả sáu bảng BR3 sau đổi cấu hình/enrichment/resume/retry. Test Kafka mới kiểm tra hai stream, cache/getPosts, sink resume và đối chiếu tổng bốn loại tương tác với `post_interaction_minute`; test storage riêng vẫn kiểm tra đủ sáu bảng BR3. Không gộp hai phạm vi thành một kịch bản Kafka mới. Suite runtime ngày 2026-11-03 đạt **120 passed, 1 deselected, 0 skipped** trong **110.29 giây**; loại audit script `invalid_spark_archive` ngoài runtime image. Hai test storage BR3/schema chạy riêng trước đó đạt **2 passed**. Log lượt full suite: `/tmp/blueskypulse-br3-suite.log`. Compose config cũng đã kiểm tra hợp lệ; chưa chạy collector live, backfill hoặc benchmark.

Các JSON tại `tests/fixtures/br1_br3/` là snapshot đọc thêm của lượt test trước khi có rollup; `BR3_reference` trong `output.actual.json` vẫn chỉ là query trực tiếp trên normalized. Không diễn giải snapshot cũ thành bằng chứng đã chạy MV BR3.


## N. Hoạt động theo ngôn ngữ BR4

### N.1. Rollup và ngữ nghĩa

[006_language_rollups.sql](../clickhouse/migrations/006_language_rollups.sql) tạo sáu bảng và chín MV: `language_minute/hour` cho toàn tập, `language_topic_minute/hour` cho một topic, `language_hashtag_minute/hour` cho Top hashtag của một ngôn ngữ. `init-clickhouse` hiện chạy 001–010, bao gồm BR4 tại 006, counter tùy chọn tại 008–009 và index `post_changes` tại 010; chạy khi cả hai stream dừng, trước dữ liệu mới. Chưa tự backfill dữ liệu normalized cũ.

Post-create đóng góp bài mới, URI bài và DID tác giả. Tương tác đóng góp URI/DID của **bài đích**, số tương tác và URI có phản hồi nếu là reply/quote. Không coi bài chỉ biết qua L4 là bài mới. Self-engagement vẫn được tính; tác giả ở đây là tác giả bài có hoạt động, không phải người like/repost. Bucket dùng event_time nguồn, kể cả khi enrichment đến muộn.

`new_post_count` và `interaction_count` là tổng; số bài có hoạt động, tác giả và bài có phản hồi dùng `uniqExactMerge` trên cả cửa sổ. Không cộng distinct từng phút hoặc lấy trung bình tỷ lệ từng phút. Mẫu số của tương tác trung bình và tỷ lệ phản hồi là số bài có hoạt động trong cửa sổ; mẫu số 0 trả null. Post thiếu/ngôn ngữ rỗng về `unknown`; tương tác dùng `subject_lang` đã chuẩn hóa. URI chưa lấy được metadata chờ trong buffer RAM tới lần flush, sau đó log/bỏ nếu vẫn không hợp lệ; không gán unknown để ghi sớm và không giữ pending bền.

### N.2. Query và giới hạn phục vụ

- [So sánh toàn tập](../clickhouse/queries/br4_compare_languages.sql) và [trong một topic](../clickhouse/queries/br4_compare_topic_languages.sql): số bài mới, bài có hoạt động, tác giả, tương tác, bài có phản hồi, tương tác trung bình và tỷ lệ phản hồi.
- [Top hashtag theo ngôn ngữ](../clickhouse/queries/br4_top_hashtags.sql): số bài có hoạt động distinct chứa hashtag; chỉ hỗ trợ toàn tập.
- [Diễn biến giờ toàn tập](../clickhouse/queries/br4_language_hourly.sql) và [trong topic](../clickhouse/queries/br4_topic_language_hourly.sql): bài mới/tương tác theo giờ, có thể làm nguồn cho BR5 sau này.

Tham số UTC `date_from/date_to` dùng cửa sổ `[from,to)`, căn phút; thay `_minute` bằng `_hour` khi hai biên căn giờ. Query topic thêm `topic_id`; Top hashtag thêm `lang` và `top_n`. Distinct merge trên toàn cửa sổ ở cả hai grain. Một bài nhiều topic không được cộng chéo topic để suy toàn tập.

Backend/UI chưa triển khai. Khi triển khai, tỷ lệ unknown phải tính từ active_post_count của mọi ngôn ngữ trong cùng scope trước khi lọc hiển thị. Không có Top hashtag theo topic; contract dự kiến trả null/unsupported_for_topic, không lấy danh sách toàn tập thay thế. Chưa có snapshot as-of, benchmark hoặc TTL/index phụ; retry token vẫn có giới hạn cửa sổ dedup, không dedup nghiệp vụ cross-run.

### N.3. Kiểm chứng

Test storage BR4 kiểm tra distinct qua nhiều phút/giờ, bài vừa mới vừa nhận tương tác, nhiều bài cùng tác giả, bài L4 từ 2020 nhận tương tác hiện tại, bốn loại tương tác, self-engagement, null/rỗng/unknown, mảng nhãn rỗng/nhiều topic, event đến muộn, retry và merge state. Đối chiếu các query bằng tập hợp Python độc lập, gồm biên `[from,to)`, scope topic, Top hashtag và số theo giờ. Kịch bản Kafka ngày 2026-11-03 từng đối soát sáu bảng BR4 với normalized; đây là bằng chứng lịch sử của luồng cũ. Luồng Kafka mới có phạm vi ở L.5; storage/query BR4 vẫn được kiểm chứng riêng trong suite mới. Storage BR4 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **121 passed, 1 deselected, 0 skipped** trong **112.56 giây**. Loại audit script `invalid_spark_archive` ngoài runtime image như trước. Log: `/tmp/blueskypulse-br4-suite.log`; báo cáo JUnit: `/tmp/blueskypulse-br4-suite.xml`. Compose config hợp lệ. Data/checkpoint test dùng thư mục tạm, `processing/data/` vẫn trống; chưa chạy collector live, backfill hoặc benchmark.


## O. SQL dữ liệu hoạt động BR5

### O.1. Phần đã triển khai

BR5 không thêm bảng/MV hoặc migration. SQL đọc số bài mới và số tương tác phát sinh từ các rollup đã kiểm chứng:

| Phạm vi | SQL | Nguồn |
|---|---|---|
| Toàn tập | [br5_activity_all.sql](../clickhouse/queries/br5_activity_all.sql) | language_hour của BR4, cộng qua ngôn ngữ. |
| Một ngôn ngữ | [br5_activity_language.sql](../clickhouse/queries/br5_activity_language.sql) | language_hour, lọc lang. |
| Một hashtag | [br5_activity_hashtag.sql](../clickhouse/queries/br5_activity_hashtag.sql) | tag_hour của BR1 và post_interaction_by_hashtag_hour của BR3. |
| Một topic | [br5_activity_topic.sql](../clickhouse/queries/br5_activity_topic.sql) | topic_hour của BR1 và post_interaction_by_topic_hour của BR3. |

Tham số `date_from/date_to` là UTC theo cửa sổ `[from,to)` căn giờ; query phạm vi thêm `lang`, `hashtag` hoặc `topic_id`. Mỗi dòng trả `bucket_time`, `new_post_count`, `interaction_count`, sắp thời gian tăng dần. SQL không có Top N và không dùng số bài có hoạt động distinct thay số bài mới. Hai nhánh hashtag/topic ghép bằng UNION ALL rồi cộng theo bucket; không JOIN từng post và không cộng chéo nhãn để suy toàn tập.

Với timezone có biên giờ lệch 30/45 phút so với UTC, dùng các bảng `_minute` tương ứng thay `_hour` trong SQL và query biên căn phút. Khi đó mỗi dòng vẫn là một bucket phút để backend gom lại đúng giờ địa phương; không chia tỷ lệ số đếm của bucket giờ.

### O.2. Phần để giai đoạn backend/API

Đã thống nhất phạm vi hiện tại chỉ SQL và kiểm thử. **BR5 chưa hoàn tất toàn bộ nghiệp vụ:** backend sẽ kiểm tra khoảng quan sát tối thiểu 7 ngày, dựng đủ giờ, đọc độ phủ collector/enrichment (nguồn metric chưa triển khai), đổi timezone, tính covered_occurrences/trung bình và xếp hạng riêng theo số bài hoặc số tương tác.

Không suy độ đầy đủ từ rollup: query không có dòng có thể là giờ không hoạt động hoặc thiếu dữ liệu. Chỉ điền 0 khi giờ được xác nhận đầy đủ; partial không tham gia xếp hạng chính thức. Không có lần đầy đủ thì trung bình null. Hiện chưa có nguồn dữ liệu độ phủ trong runtime để tự kết luận giờ nào đầy đủ.

SQL giữ bucket UTC, kể cả các giờ DST có cùng nhãn giờ địa phương; backend phải giữ từng lần xuất hiện UTC riêng trước khi gom weekday/hour. Chưa có heatmap, ranking, score kết hợp bài+tương tác hoặc API/UI BR5; không hỗ trợ filter kết hợp topic/hashtag với ngôn ngữ.

### O.3. Kiểm chứng

Test `test_activity_queries.py` dùng ClickHouse/database riêng và dữ liệu normalized giả lập: đủ bốn loại tương tác, nhiều nhãn, ngôn ngữ unknown, bài L4 cũ nhận tương tác hiện tại, bucket chỉ có bài hoặc chỉ có tương tác, biên `[from,to)`, scope không khớp và retry cùng token. Đối chiếu độc lập mọi query với dữ liệu nguồn ở cả grain giờ và phút; các bucket UTC của ngày chuyển DST được giữ riêng. Đây là kiểm chứng SQL, chưa kiểm chứng phép tính timezone/coverage/heatmap backend. Storage SQL BR5 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **122 passed, 1 deselected, 0 skipped** trong **117.95 giây**. Test bị loại là audit script `invalid_spark_archive` ngoài runtime image, như các lượt trước. Log `/tmp/blueskypulse-br5-suite.log`, báo cáo JUnit `/tmp/blueskypulse-br5-suite.xml`. Compose config hợp lệ, `processing/data/` vẫn trống; chưa chạy collector live hoặc benchmark.


## P. Tác giả và topic BR6

### P.1. Rollup và cách đếm

[007_author_topic_rollups.sql](../clickhouse/migrations/007_author_topic_rollups.sql) tạo `author_topic_minute/hour` cùng ba MV. `init-clickhouse` chạy 001–010 (010 chỉ thêm skip index cho `post_changes`, xem [clickhouse L](../clickhouse/README.md#l-index-cho-bài-làm-căn-cứ-br1)); tạo đủ bảng/MV khi cả hai stream dừng trước khi nạp dữ liệu mới. Không tự backfill dữ liệu normalized đã có.

Post-create đóng góp một bài mới cho mỗi topic của tác giả. Tương tác create đóng góp một lần cho **tác giả bài đích**, dùng `subject_author_did` và `subject_topic_ids`; không phải người like/repost. BR6 loại `actor_did = subject_author_did` ngay ở MV; normalized và BR3/BR4 vẫn giữ/tính self-engagement. Topic rỗng không sinh dòng.

Bucket UTC lấy từ event_time hoạt động nguồn; chờ enrichment không đổi mốc thời gian. Hai state sum giữ số bài mới và tương tác mới. State `uniqExact(Nullable(String))` giữ DID người tương tác; nhánh post đóng góp NULL, không làm tăng số người. Gộp distinct trên cả cửa sổ, không cộng distinct từng phút/giờ. Nhiều bài cùng tác giả và người tương tác lặp được gộp theo topic–tác giả.

### P.2. SQL phục vụ

- Top tác giả theo [tương tác mới](../clickhouse/queries/br6_top_authors_by_interactions.sql), [bài mới](../clickhouse/queries/br6_top_authors_by_posts.sql), [người tương tác khác nhau](../clickhouse/queries/br6_top_authors_by_engagers.sql).
- [Diễn biến giờ của một tác giả](../clickhouse/queries/br6_author_hourly.sql) trong một topic.

Query xếp hạng nhận topic_id, date_from/date_to UTC `[from,to)` căn phút, top_n UInt32. Đọc bảng `_hour` thay `_minute` nếu biên căn giờ. Mỗi kết quả giữ cả new_post_count, interaction_count, distinct_engagers; sắp giảm theo chỉ số của query rồi DID tăng khi đồng điểm. Query diễn biến giờ thêm author_did, trả số bài/tương tác từng bucket. Tác giả có thể có 0 bài mới nhưng vẫn có tương tác từ bài cũ trong cửa sổ.

Đã có rollup/SQL, chưa có API/UI hoặc lấy hồ sơ hiển thị theo batch. Không chia interaction_count cho new_post_count để gọi là tương tác trung bình mỗi bài; mẫu số cho chỉ số đó cần thiết kế riêng. Chưa có lọc ngôn ngữ, TTL/index phụ, benchmark hoặc backfill. Retry token có cửa sổ dedup 10000 như các BR trước, không dedup nghiệp vụ cross-run/exactly-once toàn chuỗi.

### P.3. Kiểm chứng

Test ClickHouse BR6 đối chiếu bằng bộ đếm/tập hợp Python độc lập: đủ bốn loại tương tác, self ở nhiều tác giả, người tương tác lặp qua phút/giờ, nhiều bài cùng tác giả, nhiều topic/topic rỗng, tác giả chỉ có bài mới hoặc chỉ có tương tác trong cửa sổ, late event, biên thời gian, ba cách xếp hạng, đồng điểm, Top N, init lặp, retry và merge state. Đồng thời kiểm tra BR3 vẫn giữ toàn bộ tương tác. Kịch bản Kafka ngày 2026-11-03 từng đối soát hai bảng BR6 trong flow cũ; luồng Kafka mới kiểm tra ở L.5, còn BR6 có test storage/query riêng trong suite mới. Storage BR6 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **123 passed, 1 deselected, 0 skipped** trong **119.91 giây**. Loại audit script `invalid_spark_archive` ngoài runtime image như trước. Log `/tmp/blueskypulse-br6-suite.log`, báo cáo JUnit `/tmp/blueskypulse-br6-suite.xml`. Compose config hợp lệ; `processing/data/` vẫn trống. Chưa chạy collector live, backfill, API/UI hoặc benchmark.


## Q. Counter đối soát theo thời gian thu thập

Ba bảng normalized luôn lưu ingest_time UTC/microsecond từ collector. Writer chỉ insert normalized; ba MV ở migration 009 sao chép dòng sang counter, không WHERE hoặc backfill tự động. Rollup nghiệp vụ tiếp tục dùng event_time; interaction_changes có khóa (event_time, subject_uri, interaction_type), post/watchlist giữ (event_time, record_uri).

```bash
python -m bluesky_processing check-counters --enable
python -m bluesky_processing check-counters --disable
python -m bluesky_processing check-counters
```

Lệnh bật dùng ATTACH TABLE, tắt dùng DETACH TABLE ... PERMANENTLY SYNC cho riêng ba MV counter. Không cần restart stream/sink. Tắt giữ dữ liệu và metadata; restart CH vẫn tắt; bật lại không bù insert lúc tắt. Không có switch thì xem từng MV. Trạng thái chung cho database, không riêng process. Cần mốc chuyển đồng nhất thì dừng/drain writer; không đổi trạng thái giữa batch đang retry.

`PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED` (xem `.env.example`) chỉ chọn attached/detached khi **tạo mới** MV trong init/migrate; runtime dùng CLI. Với database cũ: `migrate-clickhouse` rồi `check-counters --enable` (hoặc `infra/up.sh --with-pipeline` khi `.env` có `=true`). Dòng lịch sử thiếu giờ collector có `ingest_time` mặc định Unix epoch. Message enriched cũ thiếu `ingest_time` bị log/bỏ.

SQL đối soát theo cửa sổ ingestion UTC: [check_ingest_counts.sql](../clickhouse/queries/check_ingest_counts.sql), [check_ingest_vs_normalized.sql](../clickhouse/queries/check_ingest_vs_normalized.sql) (delta = 0 khi MV attached suốt cửa sổ). Service `bluesky-counter` / `counter_counts` độc lập, bucket theo `createdAt` — không thay MV audit.

Sink giữ chính sách lỗi insert/MV log/bỏ và tiến checkpoint; không thêm retry. MV đồng bộ không bảo đảm transaction chung khi lỗi. Chi tiết tại [ClickHouse/K](../clickhouse/README.md#k-counter-đối-soát-theo-giờ-thu-thập). Review query backend tại [processing_backend_review_vi.md](../docs/processing_backend_review_vi.md).

**Kiểm chứng MV 2026-11-16:** suite processing Linux đạt **193 passed, 1 deselected**, không skip; loại hai test pipeline_live khỏi lượt chạy và deselect audit script không có trong runtime image. ClickHouse 26.8.36.3/PostgreSQL riêng, Spark thật; đã test projection từng dòng cả ba cặp bảng, retry, migration và init lặp. Kiểm tra riêng restart CH xác nhận ba MV vẫn detached, CLI bật/tắt/bật lại đúng và không backfill. Dùng source mount chỉ đọc; bổ sung kafka-python đúng phiên bản pin vào thư mục tạm container, không đổi dependency repo. Chưa chạy lại Kafka end-to-end, backend/API/UI hoặc benchmark khóa.

Các kết quả dưới đây là nghiệm thu lịch sử trước thay đổi MV, không đại diện kết quả chạy lại phiên bản này.

**Kiểm chứng 2026-11-16:** full suite processing chạy trong container Linux bằng image runtime sẵn có và source mới đạt **183 passed, 0 failed, 0 skipped** trong 130,74 giây. Sau khi bổ sung SQL counter và trường hợp một post khớp hai watchlist, chạy lại hai biến thể Kafka pipeline counter tắt/bật đạt **2 passed** trong 58,45 giây. Bao gồm schema/khóa mới, UTC microsecond qua cache hit/miss, counter theo giờ collector, retry token và bật/tắt khi resume; dữ liệu/topic/database riêng, AppView HTTP fixture. Chưa build lại image, chạy collector live, public AppView, Java backend/API/UI hoặc benchmark.
