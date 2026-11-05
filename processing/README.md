# Tài Liệu Thiết Kế BlueskyPulse — Ghi chú triển khai Processing

**Phiên bản:** 1.26.0

**Ngày cập nhật:** 2026-11-03

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Luồng chính đọc Kafka một lần, lưu raw vào Bronze Parquet và chuẩn hóa post để insert trực tiếp ClickHouse. Không ghi hoặc đọc Silver Parquet. `event_time` lấy từ `record.createdAt`, mọi timestamp chuẩn hóa UTC (+00:00). Đã có lọc hashtag theo cấu hình PostgreSQL và rollup hashtag BR1; đã có phân loại topic cho post và rollup topic BR1; đã có watchlist/rollup mention BR2; đã có tách tương tác, nhóm chờ và worker enrichment L4; đã triển khai rollup và SQL xếp hạng BR3 (mục M), thống kê ngôn ngữ/topic–ngôn ngữ BR4 (mục N), SQL dữ liệu hoạt động BR5 (mục O) và rollup/query tác giả–topic BR6 (mục P); tính heatmap/xếp hạng BR5 để giai đoạn backend/API. Demo collector live sẽ thực hiện khi hoàn thành pipeline; kiểm thử tình huống lỗi chuyên sâu để về sau.

**Checkpoint:** luôn được lưu. `stream` mặc định tạo lượt mới từ `latest`; `stream --checkpoint` tiếp tục lượt gần nhất ở thư mục mặc định; `stream --checkpoint <PATH>` dùng thư mục riêng. Xem F.2–F.3. Kiểm thử dùng dữ liệu giả lập trên topic Kafka và database ClickHouse riêng, chưa phải Jetstream → collector → topic live.

**Kiểm chứng rollup BR6 (2026-11-03):** full suite runtime đạt **123 passed, 1 deselected, 0 skipped** trong 119.91 giây; loại audit script `invalid_spark_archive` như trước. Bao gồm hai bảng/ba MV BR6, SQL ranking/diễn biến giờ, kiểm chứng loại self riêng BR6, distinct người tương tác và đối soát Kafka; regression BR1–BR5 pass. Database/topic test riêng, chưa chạy collector live hoặc API/UI. Chi tiết ở P.

**Kiểm chứng SQL BR5 (2026-11-03):** full suite runtime đạt **122 passed, 1 deselected, 0 skipped** trong 117.95 giây; loại audit script `invalid_spark_archive` như trước. Bốn query hoạt động đã kiểm chứng trên ClickHouse ở cả mức giờ/phút; regression Kafka và BR1–BR4 pass. Phạm vi BR5 chỉ SQL/kiểm thử, chưa có tính toán heatmap/xếp hạng backend. Chi tiết ở O.

**Kiểm chứng rollup BR4 (2026-11-03):** full suite runtime đạt **121 passed, 1 deselected, 0 skipped** trong 112.56 giây; loại audit script `invalid_spark_archive` như trước. Bao gồm sáu bảng/chín MV BR4, SQL so sánh ngôn ngữ/topic, Top hashtag, diễn biến giờ, đối soát Kafka và regression BR1–BR3. Database/topic test riêng, AppView HTTP fixture; chưa chạy collector live, benchmark hoặc API/UI. Chi tiết ở N.

**Kiểm chứng rollup BR3 (2026-11-03):** suite runtime đạt **120 passed, 1 deselected, 0 skipped** trong 110.29 giây; loại audit script `invalid_spark_archive` như lần trước. Bao gồm ClickHouse thật với sáu bảng/sáu MV BR3, SQL Top N phút/giờ và Kafka → processing → enrichment → rollup. Database/topic riêng, AppView HTTP fixture; chưa chạy collector live hoặc benchmark. Chi tiết ở M.

**Kiểm chứng schema normalized (2026-11-02):** suite hiện tại đạt **119 passed, 1 deselected, 0 skipped** trong Docker Compose, 77.25 giây; loại audit test `invalid_spark_archive` như phạm vi trước. Gồm Spark/Kafka/PostgreSQL/ClickHouse thật, AppView HTTP fixture; database/topic riêng. Test nâng cấp mô phỏng bảng cũ có metadata và dữ liệu, chạy `migrate-clickhouse` hai lần, đối chiếu field nghiệp vụ/rollup và retry token trước–sau; outbox cũ còn field Kafka vẫn gửi được. Database `bluesky` trên Docker Desktop đã init/nâng cấp và đối chiếu schema; trước nâng cấp chỉ có `post_changes`, 0 dòng. Artifact nghiệm thu và snapshot trước–sau trong `processing/data/acceptance-normalized-schema` đã được dọn theo yêu cầu để lần test sau bắt đầu sạch; chưa chạy collector live.

VS Code và Git chạy trên Windows; collector và processing chạy trong container Linux riêng qua Docker Compose. Xem G và [hướng dẫn Compose](../infra/README.md). Đã bỏ cấu hình Dev Container; người dùng tự build và khởi động các dịch vụ.

Processing được viết bằng **Python với PySpark**, dùng **Spark Structured Streaming** đọc Kafka. Trong mỗi `foreachBatch`, cùng DataFrame được lưu raw vào Bronze Parquet và chuẩn hóa thành Silver trong bộ nhớ để insert ClickHouse. Hiện triển khai `post_changes` và `post_watchlist_checks`; `interaction_changes` được worker enrichment ghi sau khi đủ metadata bài đích. Không cần đọc lại Bronze để phục vụ luồng realtime.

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

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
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
- [x] Triển khai nhánh post và rollup hashtag phút/giờ cho BR1. Kết quả kiểm thử mới ghi riêng ở I.4.
  - [x] ClickHouse HTTP writer và migration `post_changes` với timestamp UTC.
  - [x] Migration `tag_minute/hour`, `mv_tag_minute/hour` và query đối soát.
  - [x] Bảng PostgreSQL lưu khoảng hiệu lực theo dõi hashtag, CLI thêm/bật/tắt/list; không tính lại quá khứ khi thêm nhãn.
  - [x] Đọc và lưu snapshot cấu hình theo run/batch trong checkpoint trước khi ghi Silver; retry dùng lại snapshot.
  - [x] Lọc hashtag trước Silver theo event_time và khoảng hiệu lực; giữ Bronze nguyên bản, không bỏ post không khớp.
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
- [x] Gom URI thiếu metadata tối đa một phút hoặc đủ 25 URI khác nhau; chia request tối đa 25 URI; dùng metadata bài đã có hoặc AppView `getPosts` để bổ sung. Không gọi API riêng cho từng like.
- [x] Lưu request/response L4 và `fetched_at`; giữ tương tác thiếu metadata trong nhóm chờ, retry theo URI và theo dõi số đang chờ.
- [x] Ghi tương tác đủ metadata trực tiếp vào `interaction_changes` trong ClickHouse; giữ `event_time` gốc khi phải chờ API.
- [ ] Hoàn thiện load theo batch và checkpoint, ghi nhận tiến độ/lỗi từng nơi lưu. Kiểm thử tình huống lỗi chuyên sâu để giai đoạn sau.
- [x] Kiểm chứng bằng post thường, post reply/quote, like, repost, post khớp/không khớp watchlist, thiếu ngôn ngữ và metadata đích chưa có; phạm vi kiểm thử ở L.5.
- [x] Rollup BR3 phút/giờ theo bài, bài–hashtag và bài–topic; SQL Top N theo cửa sổ thời gian, giữ self-engagement. Xem M.
- [x] Rollup BR4 phút/giờ theo ngôn ngữ, topic–ngôn ngữ, ngôn ngữ–hashtag; SQL distinct/tỷ lệ và diễn biến giờ. Xem N.
- [x] SQL BR5 trả số bài mới/tương tác theo bucket cho toàn tập, ngôn ngữ, hashtag và topic; kiểm thử ClickHouse. Xem O.
- [ ] BR5: tính heatmap/xếp hạng, kiểm tra tối thiểu 7 ngày, độ phủ và timezone ở backend/API.
- [x] BR6: rollup tác giả–topic phút/giờ, loại self-engagement, SQL xếp hạng bài mới/tương tác/người tương tác và diễn biến giờ. Xem P.
- [ ] API/dashboard và chỉ số trung bình BR6 cần thiết kế mẫu số riêng; chưa triển khai.

Checkpoint phục vụ tiếp tục đọc sau restart; chưa được coi là cam kết exactly-once giữa Kafka, Parquet và ClickHouse. State nhóm chờ/cache/outbox hiện có ở L.2.

## B. Chạy collector cho input của processing

Chỉ dùng cấu hình dưới đây cho luồng chính, không cần chạy backfill worker. Các lệnh PowerShell chạy từ thư mục gốc repository. Cần Python 3.11 trở lên và Docker Compose.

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
| **Dữ liệu chờ và tiến độ** | Tương tác thiếu metadata đích, số record đang chờ, tiến độ đọc và ghi. Phân biệt bài thiếu ngôn ngữ với bài đích chưa lấy được; không có nhánh tách raw lỗi. |

`operation` trong cả ba output nghiệp vụ luôn là `create` ở phạm vi này. Giữ tên bảng/field theo [schema chuẩn hóa](../docs/04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa); không triển khai nhánh tăng/giảm mention còn có trong thiết kế cũ. URI nhận diện bài/quan hệ, không được coi là unique constraint chống replay. Khóa sắp xếp ClickHouse, partition, TTL và index sẽ được xác nhận khi viết migration; hiện chưa có DDL thực thi trong module ClickHouse.

Thời gian lưu UTC, giữ độ chính xác microsecond nếu nguồn cung cấp. `event_time` lấy từ `record.createdAt` của hoạt động nguồn theo [quy ước thời gian ở thiết kế 03](../docs/03_processing_vi.md); `subject_created_at` là giờ tạo bài đích riêng biệt. Giờ collector nhận, timestamp Kafka, giờ xử lý và `fetched_at` chỉ dùng truy vết; chờ enrichment/retry không làm đổi `event_time`. Không tự bù `createdAt` thiếu/sai bằng giờ nhận hoặc giờ hiện tại. Post thiếu ngôn ngữ được gán `unknown`; hashtag được chuẩn hóa NFC/chữ thường và loại trùng trong một bài. Tương tác chỉ đi vào bảng phục vụ khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích; text rỗng hoặc hashtag/topic rỗng vẫn có thể hợp lệ. Metadata bài đích dùng snapshot nhất quán theo thiết kế 03, không tự đổi nhãn giữa các đợt gọi API.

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
- Post chứa `tags=["DataEngineering","dataengineering"]` tạo một hashtag chuẩn hóa `dataengineering` và đóng góp một post vào bucket khi nhãn được theo dõi tại event_time; ngoài khoảng theo dõi Silver giữ mảng rỗng, không bỏ post.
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

Các lockfile được tạo và kiểm tra trên Windows với Python 3.15.0 và Java 25.0.4.1; chưa kiểm chứng cài đặt trên phiên bản Python hoặc hệ điều hành khác. Spark 4.2.1 đã chạy thành công phép đếm `spark.range(1).count()`. Environment Windows từng nằm trong `processing/.venv` và cache trong `processing/.cache`; các thư mục host cũ được dọn khi chuyển sang Dev Container. Environment Linux sẽ được build lại từ lockfile trong image, không dùng global Python trên máy.

| Cấu hình | Mặc định |
|---|---|
| Kafka bootstrap / topic | `localhost:9094` / `bsky.raw.jetstream.live`. |
| Kafka starting offsets | `latest` cho query mới; khi resume dùng offset trong checkpoint. |
| Giới hạn / trigger Bronze | Tối đa 10.000 offset mỗi micro-batch; trigger mặc định xử lý tiếp sớm nhất có thể, không thêm khoảng chờ cố định. |
| Bronze / Silver | Raw ở `processing/data/bronze/jetstream`; Silver dự kiến ở `processing/data/silver`. |
| Checkpoint processing | Root mặc định `processing/data/checkpoints/processing-live`; mỗi lượt có thư mục riêng, `latest-run.json` trỏ tới lượt gần nhất. |
| Cache Spark/connector | Host dùng `processing/.cache`; container dùng thư mục con `.cache/container`. |
| Spark master / timezone | `local[2]` / `UTC`; driver host và bind address là `127.0.0.1`, UI tắt. |
| ClickHouse | `http://localhost:8123`, database/user `bluesky`; mật khẩu demo ở `.env.example` root; Compose truyền cùng bộ `CLICKHOUSE_*` cho server và processing. |

Đường dẫn tương đối luôn tính từ `processing/`, không từ thư mục đang chạy lệnh. Mật khẩu ClickHouse có field riêng kiểu `SecretStr`, không gắn vào URL và không được in bởi lệnh `config`.

### E.2. Cài đặt và kiểm tra

Workflow chính cho phát triển là Dev Container ở G. Các lệnh dưới đây là tùy chọn để tạo lại environment Windows, không cần chạy nếu chỉ dùng container. Từ thư mục gốc repository, dùng Python 3.15 và chạy bằng PowerShell:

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

Compose đã được kiểm tra cấu hình; chưa kiểm chứng healthcheck hoặc kết nối tới service đang chạy. Chỉ Spark session và các test Python được chạy trong lượt triển khai này.

## F. Chạy Kafka → Bronze Parquet

### F.1. Chuẩn bị connector

PySpark không kèm sẵn Kafka source. [Hướng dẫn Apache Spark](https://spark.apache.org/docs/latest/streaming/structured-streaming-kafka-integration.html) yêu cầu thêm connector cùng dependency; project khóa đúng Spark `4.2.1`/Scala `2.13`, không lấy phiên bản theo trang `latest`.

[kafka-jars.lock](kafka-jars.lock) khóa SHA-256 của 4 JAR mới từ Maven Central: `spark-sql-kafka-0-10_2.13:4.2.1`, `spark-token-provider-kafka-0-10_2.13:4.2.1`, `kafka-clients:3.9.2`, `commons-pool2:2.13.1`. Chín JAR dùng chung được kiểm tra hash và dùng lại từ PySpark, gồm Scala, Hadoop, SLF4J và các codec nén. Không tải thêm bản transitive cũ vào classpath.

Lệnh `prepare-kafka` tải các JAR còn thiếu vào cache của project, kiểm tra hash và tra OSV. Lệnh thất bại nếu có advisory ở JAR mới, hash sai, hoặc lỗi/thiếu kết quả tra cứu. Báo cáo local được lưu cùng cache ở `kafka-jars/audit.json`; `stream` chỉ nạp các JAR đã chuẩn bị, kiểm tra lại hash và lock, không gọi Maven để tải thêm lúc khởi động.

Snapshot ngày **2026-10-31**: 4 JAR mới không có advisory được OSV trả về; 9 JAR dùng lại vẫn có finding ở LZ4 và Snappy. Xem [báo cáo connector](security/kafka-audit.json). Trạng thái `no-known-new-findings` chỉ áp dụng cho phần thêm mới, không tuyên bố toàn bộ Spark sạch CVE. Các cảnh báo trong PySpark tiếp tục thuộc [quyết định demo local](security/local-demo-acceptance.json); báo cáo này không quét lại các thành phần shaded của Hadoop. Không thay đổi lockfile Python hoặc thêm Python package.

Chạy lại `prepare-kafka` khi cần cập nhật kết quả advisory. Kết quả scan là snapshot, không phải chứng nhận an toàn vĩnh viễn. Các JAR được khóa hash trong project; image Linux và package Java của hệ điều hành chưa được quét CVE trong bước này.

### F.2. Chạy bằng Docker Compose

Chạy từ repository root trên host. Build rồi khởi động Kafka, ClickHouse và container processing:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml build processing
docker compose --env-file .env -f infra/docker-compose.yml up -d kafka kafka-init clickhouse processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Migration `clickhouse/migrations/001_normalized_tables.sql` được mount read-only vào container. Lệnh `init-clickhouse` tạo ba bảng `post_changes`, `interaction_changes`, `post_watchlist_checks` trong database đã cấu hình, chỉ giữ field nghiệp vụ; không ghi đè dữ liệu và không tự sửa bảng cũ có schema khác. Lệnh init cũng chạy 002 để tạo rollup hashtag BR1, 003 tạo topic BR1, 004 tạo rollup watchlist BR2, 005 tạo rollup tương tác BR3, 006 tạo rollup ngôn ngữ BR4 và 007 tạo rollup tác giả–topic BR6. Database cũ chạy thêm `python -m bluesky_processing migrate-clickhouse` sau khi dừng stream/worker; xem [nâng cấp schema](../clickhouse/README.md#b-khởi-tạo). Hướng dẫn worker ở L.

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

Kết quả lịch sử processing ngày 2026-10-31 (kết quả mới nhất xem I.5): **59 test pass, 1 deselected** (58 test runtime/Spark/config và 1 integration Kafka + ClickHouse), không skip test. Test bị loại là script audit không thuộc runtime. Phạm vi gom env chỉ giữ thay đổi trong processing và file root; code/test collector và các service hạ tầng vốn có được giữ nguyên. Migration được chạy thành công trên image ClickHouse 26.8.36.3 của Compose.

- Query mới từ latest bỏ qua record đã có trước khi query bắt đầu; post/like phát sinh sau đó được archive raw, chỉ post đi vào bảng `post_changes`.
- Stop query, gửi post khi đang dừng, rồi resume cùng checkpoint: query ID được giữ, post mới được insert tiếp.
- Chạy lượt mới không resume: bỏ qua backlog lúc đang dừng, tiếp tục nhận record mới và vẫn lưu checkpoint riêng.
- ClickHouse giữ UTC/microsecond từ createdAt, text NFC/chữ thường và hashtag không trùng; không tạo thư mục Silver Parquet.
- Gửi lại cùng run/batch/chunk: `_SUCCESS` ngăn ghi lại raw, token insert ngăn tăng số dòng ClickHouse trong cửa sổ dedup đã cấu hình.

Chưa demo Jetstream → collector → topic live, chưa kiểm thử lỗi hạ tầng chuyên sâu. Các kết quả Bronze/Silver Parquet ở phiên bản 1.14.x là lịch sử nghiệm thu của code cũ; không dùng lệnh cũ để chạy phiên bản hiện tại. Các file acceptance cũ được giữ nguyên để đối soát.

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

[`ClickHouse: deduplicating inserts on retries`](https://clickhouse.com/docs/concepts/features/operations/insert/deduplicating-inserts-on-retries) mô tả giới hạn token và cửa sổ dedup. Rollup/materialized view chưa được triển khai; không coi retry vào bảng post là bảo đảm đúng đắn cho MV tương lai.

Đã bổ sung rollup hashtag BR1 theo I; topic BR1 đã có ở J; watchlist BR2 đã có ở K; enrichment và bảng tương tác đã có ở L; rollup tương tác BR3 đã có ở M; BR4 đã có ở N; rollup/query BR6 đã có ở P. Demo collector live và kiểm thử lỗi chuyên sâu tiếp tục hoãn theo phạm vi đã thống nhất.

## I. Hashtag theo dõi và rollup BR1

### I.1. Quy tắc và ranh giới với topic

Bronze lưu raw nguyên bản. Processing trích text/ngôn ngữ/hashtag đầy đủ trong bộ nhớ; bước topic dùng `_content.hashtags` đầy đủ trước lọc, không dùng mảng `hashtags` Silver đã lọc. Dictionary topic được triển khai ở J; không khớp thì `topic_ids=[]`.

Silver chỉ giữ giao của nhãn bài với khoảng theo dõi hợp lệ: `effective_from <= event_time < effective_to` (không có end thì đang bật). Bài không có nhãn hợp lệ vẫn được insert với `hashtags=[]`. Dùng `record.createdAt` UTC, không dùng giờ nhận hoặc giờ đọc cấu hình.

Thêm/bật nhãn ghi mốc bắt đầu theo đồng hồ PostgreSQL; tắt kết thúc khoảng đó; bật lại mở khoảng mới. Không có tùy chọn đặt thời điểm quá khứ qua CLI và không backfill hashtag mới. Event trước khi theo dõi dù đến muộn vẫn không nhận nhãn. Sau này một tương tác mới tới bài cũ cần dùng metadata hashtag đầy đủ của bài đích rồi áp dụng cấu hình theo event_time tương tác; nhánh tương tác chưa triển khai.

### I.2. Khởi tạo và quản lý

Dùng `.env` root với `POSTGRES_DSN` đã có. Trong Compose, processing dùng DSN tới `postgres:5432`; password/DSN được che trong config/log lỗi. Dependency mới `psycopg==3.2.10` có hash trong cả hai lockfile; Docker runtime cần `libpq5`. Rebuild image sau khi đổi dependencies.

```powershell
docker compose --env-file .env -f infra/docker-compose.yml --profile processing up -d --build processing
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing track-hashtag --hashtag "#DataEngineering"
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing list-hashtags
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing untrack-hashtag --hashtag "dataengineering"
```

`init-postgres` khởi tạo cấu hình hashtag tại `backend/db/001_tracked_hashtags.sql` và topic tại `002_topic_dictionary.sql`; không thay bảng collector. `init-clickhouse` chạy 001/002/003 theo thứ tự, từng statement riêng; 002 tạo rollup nhưng không tính lại dòng Silver cũ. Tạo đủ bảng/MV trước khi ingest dữ liệu dùng đối soát. CLI không thay thế giao diện quản lý sẽ làm sau.

### I.3. Snapshot, checkpoint và retry

Mỗi batch không rỗng lưu raw trước, đọc cấu hình PostgreSQL bằng một query nhất quán, rồi lưu snapshot có checksum tại `<checkpoint>/<run_id>/hashtag-snapshots/<batch_id>.json` trước insert ClickHouse. Retry cùng batch dùng file đó, kể cả cấu hình đã đổi hoặc PostgreSQL tạm không truy cập được. Snapshot hỏng làm dừng batch, không tự đọc cấu hình mới để che lỗi. Mỗi checkpoint chỉ được một process sử dụng như trước.

Manifest pipeline hiện là phiên bản 3 (bản hashtag trước đó là 2) và ràng buộc fingerprint DSN cấu hình. Checkpoint phiên bản cũ bị từ chối để không trộn Silver chưa lọc với pipeline mới; không xóa checkpoint/Bronze cũ. Cần tạo run mới theo quy trình đã có, lưu ý run mới bắt đầu từ latest nên không tự tiếp tục backlog của run cũ. Không migrate hoặc đọc lại lịch sử trong bước này.

Snapshot giữ các khoảng đã đóng để xác định đúng event đến muộn. Thời điểm snapshot được ghi trong log batch; không cam kết cấu hình UI có hiệu lực tức thì trước batch kế tiếp. Rollup phút/giờ cũng bật cửa sổ dedup 10000 và writer bật `deduplicate_blocks_in_dependent_materialized_views=1`; test retry phải kiểm tra cả Silver lẫn rollup. Retry token ClickHouse và `_SUCCESS` Bronze vẫn chỉ hỗ trợ retry trong phạm vi đã mô tả; chưa có dedup nghiệp vụ cross-run/live/backfill hoặc transaction chung giữa các nơi lưu. Giữ checkpoint/snapshot đủ lâu để resume, chưa có cơ chế TTL/dọn tự động.

### I.4. Kiểm chứng và query

Bộ test mới kiểm tra chuẩn hóa cấu hình, khoảng bật/tắt/bật lại, biên microsecond, event đến muộn, snapshot retry khi cấu hình đổi và checksum hỏng. Test Spark kiểm tra Silver chỉ giữ nhãn theo dõi trong khi post/text/raw vẫn còn; test storage dùng PostgreSQL và ClickHouse riêng để đối soát rollup và retry.

```powershell
# Unit và Spark; không chạy Kafka/storage integration trong lệnh này.
docker compose --env-file .env -f infra/docker-compose.yml exec -T -e PROCESSING_SPARK_TESTS=1 processing python -m pytest tests -q -p no:cacheprovider --ignore=tests/test_bronze_spark.py -k "not invalid_spark_archive and not pipeline_live and not hashtag_storage"
# PostgreSQL + Spark + ClickHouse; tự tạo và xóa database acceptance riêng.
docker compose --env-file .env -f infra/docker-compose.yml exec -T -e PROCESSING_STORAGE_TESTS=1 processing python -m pytest tests/test_hashtag_storage.py -q -p no:cacheprovider
```

```sql
SELECT tag, bucket_time, sumMerge(post_count_state) AS new_posts
FROM tag_minute
GROUP BY tag, bucket_time
ORDER BY tag, bucket_time;

SELECT tag, bucket_time, sumMerge(post_count_state) AS new_posts
FROM tag_hour
GROUP BY tag, bucket_time
ORDER BY tag, bucket_time;
```

Các query trả số post-create theo hashtag đã theo dõi, không phải trending đã có baseline/distinct tác giả. Kết quả 59 test ở F.4 là lịch sử phiên bản trước, không dùng thay kết quả lần này.

Kết quả mới ngày 2026-11-02: bộ unit/Spark **66 passed, 3 deselected** (bỏ audit script, Kafka live và storage integration; file Bronze/Kafka-provider được loại riêng); storage integration **1 passed** trên PostgreSQL 16 và ClickHouse 26.8.36.3 đúng digest Compose. Kiểm tra ban đầu dùng Python 3.12/Java 21. Sau đó build thành công image runtime từ Dockerfile (Python 3.15/Java 25), cài lockfile với hash và pip check thành công; bộ unit/Spark + storage trên image runtime đạt **67 passed, 2 deselected** (audit script và Kafka live bị loại; file Bronze/Kafka-provider loại riêng). Test runtime kiểm tra thêm batch kế tiếp đọc cấu hình đã tắt và vẫn giữ đúng số rollup. PySpark 4.2.1, pydantic-settings 2.16.2, psycopg 3.2.10 và pytest 9.2.0. Tại mốc này chưa chạy Jetstream/collector hoặc Kafka integration; lượt Kafka bổ sung ở I.5. Test dùng database acceptance riêng và xóa khi kết thúc; không dùng dữ liệu live. Đây là kết quả trước lượt nghiệm thu Kafka ở I.5, không phải kết quả mới nhất.

### I.5. Nghiệm thu qua Kafka thật trong Docker

Chạy trong image runtime Python 3.15/Java 25/PySpark 4.2.1, source/tests bind mount read-only. Broker Kafka 3.8.0 (đúng Compose), PostgreSQL 16 và ClickHouse 26.8.36.3 nằm trên network Docker riêng, không mở host port. Không cài dependency hay chạy pytest trên host. `prepare-kafka` tải/kiểm tra connector đúng `kafka-jars.lock` trong container trước khi chạy; bước chuẩn bị runtime này độc lập với audit pytest đã thống nhất bỏ.

`test_pipeline_live.py` tạo topic và hai database acceptance riêng, dùng producer gửi create giả lập qua broker, không mock cấu hình PostgreSQL:

- Gửi một post trước khi start: run mới từ latest bỏ qua backlog.
- Bật Spark, gửi post có hashtag lặp và một like: Bronze giữ cả hai raw; Silver chỉ ghi post, hashtag theo dõi đã loại trùng.
- Tắt Spark, bật Kafka rồi gửi post mới: batch mới dùng cấu hình mới. Post đến muộn có event_time trước khi bắt đầu theo dõi vẫn được lưu nhưng không nhận hashtag.
- Stop query, gửi post, resume cùng checkpoint: giữ query ID và đọc tiếp backlog lúc dừng.
- Đối chiếu text/ngôn ngữ, UTC/microsecond, raw hashtag gốc và toàn bộ nhóm hashtag/phút/giờ với kết quả mong đợi tính riêng bằng Python.
- Đọc lại chính range offset của batch đã ghi, gọi process_batch với đúng run/batch: dùng snapshot cũ, Silver và hai rollup không tăng. Không dùng batch ID mới để giả lập retry.
- Tạo run mới: bỏ backlog cũ và nhận post tiếp theo; mỗi run vẫn giữ checkpoint riêng. Sau test xóa topic và database acceptance do test tạo.

Test Bronze còn kiểm tra raw bytes/header/tombstone, JVM Kafka provider và file Parquet không bị viết lại khi _SUCCESS đã có. Regression mới dùng đường dẫn thật có `run_id=.../batch_id=...`: writer truyền đường dẫn local trực tiếp thay vì Path.as_uri(), tránh Hadoop tạo thư mục `%3D` khiến kiểm tra _SUCCESS trỏ nhầm chỗ.

Lệnh chạy toàn bộ suite trong container khi hạ tầng đã sẵn sàng (không bỏ file Bronze):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec -T processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.yml exec -T -e PROCESSING_SPARK_TESTS=1 -e PROCESSING_STORAGE_TESTS=1 -e PROCESSING_LIVE_TESTS=1 processing python -m pytest tests -q -p no:cacheprovider -k "not invalid_spark_archive"
```

Kết quả cuối ngày 2026-11-02: **71 passed, 1 deselected**, không skip test, chạy trong 79.54 giây. Chỉ loại `test_invalid_spark_archive_cannot_generate_a_passing_audit` theo thống nhất; không loại Kafka integration hoặc file Bronze. PostgreSQL/ClickHouse và topic acceptance được dọn sau test; không dùng dữ liệu live. `docker compose config --quiet`, kiểm tra Markdown/link và whitespace đều đạt.

Giới hạn: chưa dùng Jetstream/collector, chưa thử broker outage, offset hết retention, crash máy hoặc đo tải lớn; không suy ra exactly-once toàn hệ thống từ test retry này.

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

Trước insert, lưu snapshot tại `<checkpoint>/<run_id>/topic-snapshots/<batch_id>.json`, checksum và ghi fingerprint/thời gian snapshot vào log. Batch mới đọc rule hiện hành; retry đúng batch dùng snapshot cũ dù database/rule đã thay đổi. Hashtag và topic có snapshot riêng; không giả định chúng được chỉnh đồng thời trong một transaction. Cả hai dùng chung cơ chế ghi file tạm/fsync/rename và kiểm tra checksum, giữ định dạng snapshot hashtag trước đó.

Khác với khoảng theo dõi hashtag, topic áp dụng dictionary của đợt xử lý, không thêm điều kiện event_time >= giờ tạo rule. Sửa/bật/tắt ảnh hưởng các post chưa xử lý ở batch tiếp theo; không update các post hoặc rollup đã ghi. Không tự đọc lại Bronze để phân loại lịch sử. Topic rule có thể được chuẩn bị trước khi nạp tập lịch sử demo; snapshot của từng batch là căn cứ đã dùng.

Pipeline version tăng lên 3 để không retry batch cũ thiếu snapshot topic bằng rule mới. Checkpoint phiên bản 1/2 bị từ chối; giữ nguyên checkpoint/Bronze cũ. Khi chủ động tạo run mới vẫn bắt đầu latest; bước này không di chuyển checkpoint hoặc tự đọc lại backlog cũ.

Tương tác/L4 chưa triển khai: subject_topic_ids sau này phải dùng metadata đầy đủ và quy tắc snapshot nhất quán của 03, không phân loại từ mảng hashtag Silver đã lọc. Watchlist, cảnh báo, API/UI quản lý và distinct tác giả phục vụ trending chưa làm trong bước topic này.

### J.4. Rollup và kiểm chứng

`003_topic_rollups.sql` tạo topic_minute/hour và mv_topic_minute/hour, đọc topic_ids của post_changes theo event_time UTC. State sum(UInt64), partition ngày, cửa sổ dedup 10000 ở cả phút/giờ; writer bật dedup MV. Tạo đủ bảng/MV trước ingest, không tự backfill dữ liệu cũ.

```sql
SELECT topic_id, bucket_time, sumMerge(post_count_state) AS new_posts
FROM topic_hour
GROUP BY topic_id, bucket_time
ORDER BY topic_id, bucket_time;
```

Test unit/Spark kiểm tra word/phrase/Unicode, nhiều rule khớp một topic, nhiều topic, topic tắt, không khớp và snapshot retry/checksum. Test Kafka/PostgreSQL/ClickHouse đọc cấu hình thật, tạo topic bằng CLI, đối soát topic_ids và rollup phút/giờ, đổi/tắt rule giữa các batch, resume và retry đúng batch. Topic khớp qua hashtag `other` không nằm trong danh sách theo dõi là trường hợp kiểm chứng bắt buộc. Kết quả cuối ngày 2026-11-02: **83 passed, 1 deselected**, không skip test, 74.02 giây; audit test là test duy nhất bị loại. Toàn bộ pytest chạy trong Docker Python 3.15/Java 25/PySpark 4.2.1, PostgreSQL 16, Kafka 3.8.0 và ClickHouse 26.8.36.3 trên network test riêng. Dùng image runtime đã build ở lượt hashtag với source/tests hiện tại bind mount read-only; không thay dependencies, không pip install hoặc chạy pytest trên host. Kịch bản Kafka đã kiểm chứng CLI tạo/tắt topic, sửa rule, topic khớp hashtag không được theo dõi, Silver/rollup topic từng phút/giờ và retry giữ snapshot. Các con số ở I.5 là nghiệm thu hashtag trước khi thêm topic.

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

**Checkpoint v4:** từ chối resume manifest v1/v2/v3 để tránh bỏ sót nhánh watchlist khi batch cũ đã hoàn tất. Tạo lượt mới mặc định latest chỉ nhận dữ liệu sau mốc khởi động, không tự chuyển hoặc replay lịch sử checkpoint cũ. Giữ checkpoint/Bronze cũ để đối soát.

### K.3. Kiểm chứng trong Docker

Suite đầy đủ: **91 passed, 1 deselected, 0 skipped**, 83.12 giây. Dùng cùng runtime image đã có dependency, mount source/test/migration hiện tại read-only; không cài pip hoặc chạy pytest trên host. Kafka, PostgreSQL, ClickHouse là các container riêng với database/topic kiểm thử cô lập. Audit test invalid_spark_archive tiếp tục được loại theo phạm vi đã thống nhất.


Đã kiểm chứng nhiều keyword cùng watchlist chỉ tạo một mention, nhiều watchlist trên một bài, cấu hình bật/tắt/sửa qua CLI và PostgreSQL thật, không khớp vẫn lưu post, loại like khỏi nhánh checks, UTC microsecond, Kafka latest/resume và retry batch cũ giữ snapshot. Test storage dùng chunk 2 dòng, mô phỏng mất phản hồi sau khi cả post/checks đã insert thành công rồi đổi cấu hình và retry: số checks/mention vẫn giữ nguyên. Cả rollup phút và giờ được đối soát. Đây là lỗi mô phỏng ở client sau insert thật, chưa phải thử cắt mạng/kill ClickHouse hoặc kiểm thử tải.

```bash
docker exec bp-watchlist-processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Container/network kiểm thử được dọn sau nghiệm thu; lệnh trên ghi lại cách suite đã chạy. Chưa chạy Jetstream → collector thật, baseline/cảnh báo hoặc API/UI.


## L. Tương tác và enrichment L4

**Ranh giới đã chốt:** worker thuộc processing gọi getPosts và lưu raw L4 trực tiếp Bronze, không chuyển request/response L4 qua collector hoặc Kafka. Sơ đồ và mô tả L4 trong 02/03 đã được đồng bộ với cách triển khai này.

### L.1. Phạm vi và cách gom URI

Spark tách like/repost từ record.subject.uri; reply lấy reply.parent.uri, không cộng thêm root; quote lấy embed record hoặc recordWithMedia. Post thường không sinh tương tác; post vừa reply vừa quote tạo hai quan hệ riêng. Giữ self-engagement cho BR3/BR4, việc loại self của BR6 thuộc rollup sau này. event_time luôn là record.createdAt của hoạt động nguồn; không lấy giờ tạo bài đích hoặc giờ gọi API.

Worker chạy độc lập với Spark/Kafka, xét nhóm chờ mỗi giây:

- Có đủ **25 URI khác nhau chưa có metadata** thì gửi sớm, hoặc URI chờ lâu nhất đạt **60 giây** thì gửi phần chưa đủ. Mốc chờ không đặt lại khi có event mới. Nhánh đã có metadata xử lý từ cache, không cần chờ gom HTTP.
- Mỗi request tối đa 25 URI theo [lexicon getPosts](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/getPosts.json); 60 URI chia 25 + 25 + 10. Chỉ gọi cho URI thiếu snapshot, ghép response bằng uri, không theo thứ tự trả về.
- Giới hạn request là giới hạn kích thước, không phải quota tốc độ. Worker gọi tuần tự, cách thời điểm bắt đầu request ít nhất 1 giây mặc định (có cấu hình), không coi đây là quota được Bluesky cam kết. Mỗi lượt tối đa 250 URI và 10000 tương tác để hạn chế bộ nhớ; phần dư tiếp tục ở lượt sau.
- Khi 429, lưu thời điểm Retry-After và tạm ngừng HTTP; metadata đã cache vẫn được dùng. URI thiếu, response sai hoặc lỗi HTTP/network giữ chờ, thử lại sau ít nhất một chu kỳ tối đa-chờ 60 giây. --once cho phép chủ động thử sớm nhưng vẫn giữ Retry-After và giới hạn request.
- Các URI chưa giải quyết được luân phiên theo lần thử để không chặn URI mới. Khi lượng đến vượt năng lực HTTP, pending/độ trễ tăng; không cam kết mọi URI được xử lý xong trong một phút.

Cách gom này giảm độ trễ khi nhiều dữ liệu và giảm request nhỏ lúc ít dữ liệu. Cần theo dõi pending_interactions/pending_uris để biết phần chưa đủ metadata; chúng không được coi là số tương tác bằng 0.

### L.2. Trạng thái bền và metadata chuẩn

`PROCESSING_DATA_DIR/enrichment/state.sqlite3` là state phục hồi cục bộ của driver/worker trên cùng máy/container volume, dùng SQLite chuẩn Python, WAL và synchronous FULL. Không thêm dependency. Đây không phải Silver Parquet hay một lớp lake Silver; chỉ cache metadata, hàng chờ và outbox tạm để phục hồi. Silver nghiệp vụ vẫn được ghi thẳng ClickHouse. Hai tiến trình phải dùng cùng data_dir và cùng cấu hình nguồn/đích/PostgreSQL; state có binding để từ chối ghép nhầm môi trường.

| State | Khóa và dữ liệu | Mục đích |
|---|---|---|
| metadata | PK uri; JSON tác giả, giờ tạo, text gốc/text khớp, lang, **full hashtags**, topic_ids | Snapshot đầy đủ đầu tiên từ L1 hoặc L4; insert-if-absent giữ nhất quán sau đổi dictionary hoặc gọi API lại. |
| pending | PK hash(run/batch, Kafka topic/partition/offset, interaction_type); URI đích, hoạt động nguồn, snapshot khoảng theo dõi, trạng thái/lần thử/giờ vào hàng | Giữ event_time gốc, retry theo URI; index (status,subject_uri). Snapshot nhãn theo batch nguồn được giữ đến lúc enrichment hoàn tất. |
| staged_batches | PK run:batch | Kafka retry không đưa lại cả batch đã chuyển vào hàng chờ, kể cả tương tác đã được ghi và xóa khỏi pending. |
| outbox | PK token ngẫu nhiên bền; chunk output và ID pending | Ghi nội dung/token trước HTTP insert; mất phản hồi hoặc restart gửi lại đúng chunk. Xóa cùng pending sau thành công. |
| binding/control | Khóa cấu hình và thời điểm request/retry | Chống nhầm nguồn/đích và giữ nhịp request/Retry-After qua restart. |

Chưa có TTL cho metadata, staged_batches hoặc pending; không tự bỏ tương tác chờ lâu. Outbox được xóa sau xác nhận. Cần giữ volume state cùng Bronze/checkpoint; mất state không được coi là resume đầy đủ. Worker lock file ngăn hai lượt enrichment chạy chồng trên cùng state, SQLite tuần tự hóa ghi với driver. Phạm vi là demo một host; chưa triển khai state phân tán hoặc kiểm thử tải dài hạn.

L1 seed full metadata trước khi ghi post_changes; Silver post dùng text/lang/topic từ snapshot chuẩn nếu URI đã có từ L4. Metadata L4 cũng chuẩn hóa bằng cùng hàm L1; topic xét text/full hashtag trước lọc nhãn. Tương tác chỉ giữ subject_hashtags theo event_time của tương tác và snapshot tracking của batch nguồn, không dùng mảng hashtag Silver của post để suy metadata đầy đủ. topic_ids/subject_topic_ids giữ nhãn của snapshot chuẩn đầu tiên; không tự phân loại lại lịch sử khi đổi rule.

API phải trả bài có URI khớp, tác giả, text và createdAt hợp lệ có timezone. Text rỗng, lang unknown, mảng nhãn/topic rỗng hợp lệ; không có post thì giữ chờ. Counter likeCount/repostCount từ API bị bỏ qua; không tạo post-create giả từ response L4.

### L.3. Bronze L4 và ClickHouse

Request, response_body, HTTP status hoặc lỗi network và fetched_at được lưu tại `data/bronze/appview/<ngày UTC>/<request-id>.json`. Đây là raw L4 riêng với Bronze Jetstream, kể cả response lỗi hoặc không parse được. Metadata chuẩn chỉ được chấp nhận sau khi response đã được lưu.

[001_normalized_tables.sql](../clickhouse/migrations/001_normalized_tables.sql) tạo interaction_changes theo 04/A, chỉ gồm field nghiệp vụ; tọa độ Kafka nằm trong Bronze/state, không lưu ở bảng này. Khóa sắp xếp (source_record_uri,interaction_type,event_time), chưa có partition/TTL/index phụ. Cửa sổ dedup 10000 block hỗ trợ retry cùng outbox token; không phải unique constraint hoặc dedup nghiệp vụ cross-run vô hạn. Writer synchronous JSONEachRow; outbox chưa được ack sẽ gửi lại đúng nội dung nghiệp vụ và token trước khi nhận chunk mới.

**Checkpoint v5** từ chối resume v1–v4 vì pipeline cũ chưa enqueue tương tác. Không tự chuyển hoặc replay checkpoint cũ; lượt stream mới vẫn mặc định latest. Khởi tạo migration 001 một lần cho database môi trường này; không phải chạy init mỗi lần restart. Bản rút gọn schema vẫn dùng v5 và giữ thứ tự/chunk/token; database cũ chạy `migrate-clickhouse` trước khi resume.

### L.4. Chạy trong Compose

Chạy từ gốc repo, sau khi các service đã khởi động theo F.2:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Terminal thứ nhất chạy stream như F.2. Terminal thứ hai chạy worker cùng container và cùng cấu hình:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing enrich-pending
```

Worker không cần JVM hoặc prepare-kafka. Khi Kafka không có event mới, worker vẫn retry nhóm chờ. Có thể kiểm tra hoặc chủ động xử lý một lượt:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing enrichment-status
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing enrich-pending --once
```

Biến môi trường có trong .env.example và Compose: PROCESSING_APPVIEW_URL (public.api.bsky.app), APPVIEW_TIMEOUT_SECONDS (15), APPVIEW_MIN_REQUEST_INTERVAL_SECONDS (1), ENRICHMENT_INTERVAL_SECONDS (60, tối thiểu 60), ENRICHMENT_MAX_URIS (250), ENRICHMENT_MAX_ROWS (10000); tất cả mang prefix PROCESSING_. Một lượt xử lý nhiều request có thể kéo dài hơn thời gian gom.

### L.5. Kiểm chứng và phần tiếp theo

Suite Docker: **117 passed, 1 deselected, 0 skipped**, 106.75 giây trong Docker. Audit test invalid_spark_archive bị loại theo phạm vi đã thống nhất. Source/tests/migration mount read-only; thư mục processing/data mount ra host để giữ artifact ở processing/data/acceptance-interactions. Kafka/PostgreSQL/ClickHouse riêng; AppView là HTTP fixture trong container, chưa gọi endpoint Bluesky thật và chưa chạy collector live. Không cài pip hoặc chạy pytest trên host.

Rollup BR3 và SQL xếp hạng đã có ở M. BR4 đã có ở N. SQL BR5 đã có ở O; phần tính toán để backend/API. Rollup/query BR6 đã có ở P; baseline/cảnh báo BR1/BR2, API/UI và phần tính toán BR5 vẫn chưa triển khai. Không sửa docs/visualization.md đã bàn giao.


Lệnh nghiệm thu đã chạy:

```bash
docker exec bp-interaction-processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive' --basetemp=/app/processing/data/acceptance-interactions/confirmed-processing-l4 --tb=short
```

Đã kiểm chứng HTTP fixture với trên 25 URI, bỏ URI chưa có post và retry, ngưỡng 25 URI khác nhau/60 giây, ngân sách URI/số record qua nhiều lượt, canonical metadata không đổi sau sửa dictionary, lọc nhãn theo event_time tương tác, reply/quote riêng đích, raw L4, Kafka latest/resume và retry source batch. Mô phỏng mất phản hồi sau insert tương tác thật vào ClickHouse rồi mở lại state: giữ token chunk cũ, không tăng số dòng. Like self-engagement vẫn được giữ. Đã kiểm chứng đủ like/repost/reply/quote từ Kafka tới ClickHouse; repost dùng lại metadata đích đã cache và giữ topic cũ khi dictionary đã đổi. Không chạy kiểm thử tải dài hạn hoặc cắt mạng/kill ClickHouse.

Test container dùng UID 1000 để ghi bind mount của host Linux; đã thêm tên UID vào /etc/passwd **chỉ trong container nghiệm thu** để Hadoop đăng nhập được. Runtime image dự án vẫn dùng user processing UID 10001. Container và network nghiệm thu được giữ lại, chỉ stop khi xong, theo yêu cầu người dùng. Database/topic thử nghiệm riêng được fixture dọn sau test; artifact Bronze/checkpoint/state ở host vẫn giữ.


Artifact của lượt nghiệm thu cuối ở `processing/data/acceptance-interactions/confirmed-processing-l4`, được giữ trên host sau khi stop container. Container test được tạo bằng docker run, độc lập các service trong infra/docker-compose.yml: bp-interaction-processing dùng image bp-hashtag-processing-check:latest đã build từ processing/Dockerfile, cùng bp-interaction-kafka/postgres/clickhouse trên network bp-interaction-acceptance. Image mang tên từ đợt hashtag trước, được tái sử dụng vì bước này không thêm dependency; source/test/migration hiện tại được mount vào container. Đây là kiểm thử với bind mount dữ liệu tương tự cấu hình dự án, chưa phải kiểm thử khởi động bằng chính file Compose.

Docker daemon trong phiên nghiệm thu dùng context default, endpoint unix:///var/run/docker.sock; Docker Desktop/context khác có thể không thấy các container này. Xem container/image và start lại trên cùng daemon:

```bash
docker ps -a --filter name=bp-interaction
docker images bp-hashtag-processing-check
docker start bp-interaction-postgres bp-interaction-clickhouse bp-interaction-kafka bp-interaction-processing
```

Chỉ stop sau khi dùng, không docker rm hoặc xóa network. Database/topic kiểm thử là tạm và được fixture dọn, không giữ kết quả Silver trong database sau mỗi test.

Các liên kết/anchor Markdown và tham chiếu participant/nhánh Mermaid đã được kiểm tra tĩnh. Chưa preview sơ đồ trực quan bằng VS Code.


## M. Rollup tương tác và xếp hạng BR3

### M.1. Phạm vi triển khai

[005_interaction_rollups.sql](../clickhouse/migrations/005_interaction_rollups.sql) tạo ba cặp bảng phút/giờ và sáu MV từ `interaction_changes`: `post_interaction_*`, `post_interaction_by_hashtag_*`, `post_interaction_by_topic_*`. Chạy lại `init-clickhouse` để tạo chúng trước khi mở worker enrichment. Bảng normalized vẫn ở migration 001; file 005 hiện tại chỉ tạo rollup BR3, thay cho số thứ tự của migration tương tác cũ đã được gộp vào 001.

MV phút đếm create bằng `sumState(UInt64)`; MV giờ gộp state phút bằng `sumMergeState`. Giờ được tạo trước MV phút để nhận ngay dữ liệu mới. Bucket UTC lấy từ `event_time` của hoạt động nguồn, nên enrichment đến muộn bổ sung đúng phút/giờ cũ. Giữ riêng bốn loại tương tác trong khóa; tính cả self-engagement. Mảng hashtag/topic rỗng không sinh dòng ở nhánh nhãn nhưng vẫn đếm ở nhánh theo bài.

### M.2. Query sử dụng

SQL Top N ở [theo bài](../clickhouse/queries/br3_top_posts.sql), [theo hashtag](../clickhouse/queries/br3_top_hashtag.sql), [theo topic](../clickhouse/queries/br3_top_topic.sql). Tham số `date_from`, `date_to` là UTC, cửa sổ nửa mở `[from,to)` căn phút; `top_n` là số bài trả về. Query nhãn nhận thêm `hashtag` hoặc `topic_id`. Score mặc định là tổng like/repost/reply/quote, hệ số bằng 1; đồng điểm xếp URI tăng dần. Với cửa sổ căn giờ, dùng bảng tương ứng `_hour` thay `_minute`. Chưa có backend API/dashboard BR3.

### M.3. Retry, dữ liệu cũ và kiểm chứng

Mỗi bảng rollup giữ cửa sổ dedup 10000 như BR1/BR2. Worker tiếp tục gửi chunk/outbox token ổn định và bật dedup MV. Retry cùng token trong cửa sổ không tăng số đếm; đây không phải dedup nghiệp vụ cross-run hoặc cam kết exactly-once khi lỗi một phần chuỗi MV.

Init không tính lại dữ liệu `interaction_changes` đã có; không dùng `POPULATE`, không tự replay Kafka/checkpoint để bù lịch sử. Backfill có kiểm soát là công việc riêng. Chưa thêm TTL/index phụ.

Kiểm thử storage BR3 dùng database riêng: tạo/init lặp lại, đủ bốn loại tương tác, nhiều nhãn và nhãn rỗng, self-engagement, event đến muộn, biên phút/giờ, retry token, state sau merge, Top N và thứ tự khi đồng điểm. Test Kafka hiện có đối soát cả sáu bảng BR3 với `interaction_changes` sau các bước đổi cấu hình, enrichment, resume và retry. Suite runtime ngày 2026-11-03 đạt **120 passed, 1 deselected, 0 skipped** trong **110.29 giây**; loại audit script `invalid_spark_archive` ngoài runtime image. Hai test storage BR3/schema chạy riêng trước đó đạt **2 passed**. Log lượt full suite: `/tmp/blueskypulse-br3-suite.log`. Compose config cũng đã kiểm tra hợp lệ; chưa chạy collector live, backfill hoặc benchmark.

Các JSON tại `tests/fixtures/br1_br3/` là snapshot đọc thêm của lượt test trước khi có rollup; `BR3_reference` trong `output.actual.json` vẫn chỉ là query trực tiếp trên normalized. Không diễn giải snapshot cũ thành bằng chứng đã chạy MV BR3.


## N. Hoạt động theo ngôn ngữ BR4

### N.1. Rollup và ngữ nghĩa

[006_language_rollups.sql](../clickhouse/migrations/006_language_rollups.sql) tạo sáu bảng và chín MV: `language_minute/hour` cho toàn tập, `language_topic_minute/hour` cho một topic, `language_hashtag_minute/hour` cho Top hashtag của một ngôn ngữ. `init-clickhouse` tạo đủ 001–006; chạy khi stream/worker dừng, trước dữ liệu mới. Chưa tự backfill dữ liệu normalized cũ.

Post-create đóng góp bài mới, URI bài và DID tác giả. Tương tác đóng góp URI/DID của **bài đích**, số tương tác và URI có phản hồi nếu là reply/quote. Không coi bài chỉ biết qua L4 là bài mới. Self-engagement vẫn được tính; tác giả ở đây là tác giả bài có hoạt động, không phải người like/repost. Bucket dùng event_time nguồn, kể cả khi enrichment đến muộn.

`new_post_count` và `interaction_count` là tổng; số bài có hoạt động, tác giả và bài có phản hồi dùng `uniqExactMerge` trên cả cửa sổ. Không cộng distinct từng phút hoặc lấy trung bình tỷ lệ từng phút. Mẫu số của tương tác trung bình và tỷ lệ phản hồi là số bài có hoạt động trong cửa sổ; mẫu số 0 trả null. Post thiếu/ngôn ngữ rỗng về `unknown`; tương tác dùng `subject_lang` đã chuẩn hóa. URI chưa lấy được metadata vẫn pending, không gán unknown để ghi sớm.

### N.2. Query và giới hạn phục vụ

- [So sánh toàn tập](../clickhouse/queries/br4_compare_languages.sql) và [trong một topic](../clickhouse/queries/br4_compare_topic_languages.sql): số bài mới, bài có hoạt động, tác giả, tương tác, bài có phản hồi, tương tác trung bình và tỷ lệ phản hồi.
- [Top hashtag theo ngôn ngữ](../clickhouse/queries/br4_top_hashtags.sql): số bài có hoạt động distinct chứa hashtag; chỉ hỗ trợ toàn tập.
- [Diễn biến giờ toàn tập](../clickhouse/queries/br4_language_hourly.sql) và [trong topic](../clickhouse/queries/br4_topic_language_hourly.sql): bài mới/tương tác theo giờ, có thể làm nguồn cho BR5 sau này.

Tham số UTC `date_from/date_to` dùng cửa sổ `[from,to)`, căn phút; thay `_minute` bằng `_hour` khi hai biên căn giờ. Query topic thêm `topic_id`; Top hashtag thêm `lang` và `top_n`. Distinct merge trên toàn cửa sổ ở cả hai grain. Một bài nhiều topic không được cộng chéo topic để suy toàn tập.

Backend/UI chưa triển khai. Khi triển khai, tỷ lệ unknown phải tính từ active_post_count của mọi ngôn ngữ trong cùng scope trước khi lọc hiển thị. Không có Top hashtag theo topic; contract dự kiến trả null/unsupported_for_topic, không lấy danh sách toàn tập thay thế. Chưa có snapshot as-of, benchmark hoặc TTL/index phụ; retry token vẫn có giới hạn cửa sổ dedup, không dedup nghiệp vụ cross-run.

### N.3. Kiểm chứng

Test storage BR4 kiểm tra distinct qua nhiều phút/giờ, bài vừa mới vừa nhận tương tác, nhiều bài cùng tác giả, bài L4 từ 2020 nhận tương tác hiện tại, bốn loại tương tác, self-engagement, null/rỗng/unknown, mảng nhãn rỗng/nhiều topic, event đến muộn, retry và merge state. Đối chiếu các query bằng tập hợp Python độc lập, gồm biên `[from,to)`, scope topic, Top hashtag và số theo giờ. Test Kafka đối soát cả sáu bảng BR4 với hai bảng normalized sau các bước enrichment/resume/retry. Storage BR4 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **121 passed, 1 deselected, 0 skipped** trong **112.56 giây**. Loại audit script `invalid_spark_archive` ngoài runtime image như trước. Log: `/tmp/blueskypulse-br4-suite.log`; báo cáo JUnit: `/tmp/blueskypulse-br4-suite.xml`. Compose config hợp lệ. Data/checkpoint test dùng thư mục tạm, `processing/data/` vẫn trống; chưa chạy collector live, backfill hoặc benchmark.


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

Đã thống nhất phạm vi hiện tại chỉ SQL và kiểm thử. **BR5 chưa hoàn tất toàn bộ nghiệp vụ:** backend sẽ kiểm tra khoảng quan sát tối thiểu 7 ngày, dựng đủ giờ, đọc độ phủ collector/pending enrichment, đổi timezone, tính covered_occurrences/trung bình và xếp hạng riêng theo số bài hoặc số tương tác.

Không suy độ đầy đủ từ rollup: query không có dòng có thể là giờ không hoạt động hoặc thiếu dữ liệu. Chỉ điền 0 khi giờ được xác nhận đầy đủ; partial không tham gia xếp hạng chính thức. Không có lần đầy đủ thì trung bình null. Hiện chưa có nguồn dữ liệu độ phủ trong runtime để tự kết luận giờ nào đầy đủ.

SQL giữ bucket UTC, kể cả các giờ DST có cùng nhãn giờ địa phương; backend phải giữ từng lần xuất hiện UTC riêng trước khi gom weekday/hour. Chưa có heatmap, ranking, score kết hợp bài+tương tác hoặc API/UI BR5; không hỗ trợ filter kết hợp topic/hashtag với ngôn ngữ.

### O.3. Kiểm chứng

Test `test_activity_queries.py` dùng ClickHouse/database riêng và dữ liệu normalized giả lập: đủ bốn loại tương tác, nhiều nhãn, ngôn ngữ unknown, bài L4 cũ nhận tương tác hiện tại, bucket chỉ có bài hoặc chỉ có tương tác, biên `[from,to)`, scope không khớp và retry cùng token. Đối chiếu độc lập mọi query với dữ liệu nguồn ở cả grain giờ và phút; các bucket UTC của ngày chuyển DST được giữ riêng. Đây là kiểm chứng SQL, chưa kiểm chứng phép tính timezone/coverage/heatmap backend. Storage SQL BR5 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **122 passed, 1 deselected, 0 skipped** trong **117.95 giây**. Test bị loại là audit script `invalid_spark_archive` ngoài runtime image, như các lượt trước. Log `/tmp/blueskypulse-br5-suite.log`, báo cáo JUnit `/tmp/blueskypulse-br5-suite.xml`. Compose config hợp lệ, `processing/data/` vẫn trống; chưa chạy collector live hoặc benchmark.


## P. Tác giả và topic BR6

### P.1. Rollup và cách đếm

[007_author_topic_rollups.sql](../clickhouse/migrations/007_author_topic_rollups.sql) tạo `author_topic_minute/hour` cùng ba MV. `init-clickhouse` chạy 001–007; tạo đủ bảng/MV khi stream/worker dừng trước khi nạp dữ liệu mới. Không tự backfill dữ liệu normalized đã có.

Post-create đóng góp một bài mới cho mỗi topic của tác giả. Tương tác create đóng góp một lần cho **tác giả bài đích**, dùng `subject_author_did` và `subject_topic_ids`; không phải người like/repost. BR6 loại `actor_did = subject_author_did` ngay ở MV; normalized và BR3/BR4 vẫn giữ/tính self-engagement. Topic rỗng không sinh dòng.

Bucket UTC lấy từ event_time hoạt động nguồn; chờ enrichment không đổi mốc thời gian. Hai state sum giữ số bài mới và tương tác mới. State `uniqExact(Nullable(String))` giữ DID người tương tác; nhánh post đóng góp NULL, không làm tăng số người. Gộp distinct trên cả cửa sổ, không cộng distinct từng phút/giờ. Nhiều bài cùng tác giả và người tương tác lặp được gộp theo topic–tác giả.

### P.2. SQL phục vụ

- Top tác giả theo [tương tác mới](../clickhouse/queries/br6_top_authors_by_interactions.sql), [bài mới](../clickhouse/queries/br6_top_authors_by_posts.sql), [người tương tác khác nhau](../clickhouse/queries/br6_top_authors_by_engagers.sql).
- [Diễn biến giờ của một tác giả](../clickhouse/queries/br6_author_hourly.sql) trong một topic.

Query xếp hạng nhận topic_id, date_from/date_to UTC `[from,to)` căn phút, top_n UInt32. Đọc bảng `_hour` thay `_minute` nếu biên căn giờ. Mỗi kết quả giữ cả new_post_count, interaction_count, distinct_engagers; sắp giảm theo chỉ số của query rồi DID tăng khi đồng điểm. Query diễn biến giờ thêm author_did, trả số bài/tương tác từng bucket. Tác giả có thể có 0 bài mới nhưng vẫn có tương tác từ bài cũ trong cửa sổ.

Đã có rollup/SQL, chưa có API/UI hoặc lấy hồ sơ hiển thị theo batch. Không chia interaction_count cho new_post_count để gọi là tương tác trung bình mỗi bài; mẫu số cho chỉ số đó cần thiết kế riêng. Chưa có lọc ngôn ngữ, TTL/index phụ, benchmark hoặc backfill. Retry token có cửa sổ dedup 10000 như các BR trước, không dedup nghiệp vụ cross-run/exactly-once toàn chuỗi.

### P.3. Kiểm chứng

Test ClickHouse BR6 đối chiếu bằng bộ đếm/tập hợp Python độc lập: đủ bốn loại tương tác, self ở nhiều tác giả, người tương tác lặp qua phút/giờ, nhiều bài cùng tác giả, nhiều topic/topic rỗng, tác giả chỉ có bài mới hoặc chỉ có tương tác trong cửa sổ, late event, biên thời gian, ba cách xếp hạng, đồng điểm, Top N, init lặp, retry và merge state. Đồng thời kiểm tra BR3 vẫn giữ toàn bộ tương tác. Test Kafka đối soát hai bảng BR6 với normalized trong flow enrichment/resume/retry. Storage BR6 chạy riêng đạt **1 passed**; full suite runtime ngày 2026-11-03 đạt **123 passed, 1 deselected, 0 skipped** trong **119.91 giây**. Loại audit script `invalid_spark_archive` ngoài runtime image như trước. Log `/tmp/blueskypulse-br6-suite.log`, báo cáo JUnit `/tmp/blueskypulse-br6-suite.xml`. Compose config hợp lệ; `processing/data/` vẫn trống. Chưa chạy collector live, backfill, API/UI hoặc benchmark.
