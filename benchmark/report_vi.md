# Tài Liệu Thiết Kế Benchmark Spark và Flink của BlueskyPulse

**Phiên bản:** 1.1.0

**Ngày cập nhật:** 2026-11-20

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Kết luận](#a-kết-luận)
- [B. Thiết lập thí nghiệm](#b-thiết-lập-thí-nghiệm)
- [C. Kết quả](#c-kết-quả)
- [D. Giới hạn và tái lập](#d-giới-hạn-và-tái-lập)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
| --- | --- | --- |
| 1.0.0 | 2026-11-20 | Ghi nhận và đối soát benchmark Spark–Flink trên dữ liệu Bluesky thật. |
| 1.1.0 | 2026-11-20 | Chạy lại 12 lượt và bổ sung so sánh CPU, RAM cùng độ trễ. |

## A. Kết luận

**Ở cả hai mức tải, Flink có p95 thấp hơn, dùng ít CPU-giây trên 1.000 sự kiện hơn và có RAM trung bình lẫn RAM đỉnh thấp hơn.** Các so sánh dùng trung vị của ba lần lặp. Cả hai engine cho kết quả BR1–BR2 khớp với tập đầu vào trong 12 lượt. Trên luồng realtime post-create BR1–BR2 đã đo, số liệu ủng hộ Flink theo cả độ mới của dữ liệu và tài nguyên container.

## B. Thiết lập thí nghiệm

| Hạng mục | Thiết lập |
| --- | --- |
| Phạm vi | Kafka → xử lý post-create → Bronze Parquet và ClickHouse. Đối soát BR1 theo hashtag/topic và BR2 theo lượt nhắc watchlist. |
| Nguồn dữ liệu | 1.001 bài có URI riêng do collector thu từ Jetstream. Tập dữ liệu giữ payload, key và headers gốc. Tập thu loại URI trùng, bản ghi sai hợp đồng và bài sinh quan hệ reply/quote cần enrichment. |
| Tải thử | 20 và 50 sự kiện/giây, mỗi lượt 20 giây. Mỗi cặp engine và mức tải chạy ba lần. Mỗi lượt dùng một bài warm-up rồi replay lần lượt 400 hoặc 1.000 bài từ cùng tập. |
| Kho dữ liệu và luật | Kafka sáu partition, ClickHouse cùng schema và materialized view, PostgreSQL cùng bộ luật. Mỗi lượt dùng topic, database đích, cache metadata và checkpoint riêng. |
| Tài nguyên | Spark chạy trước Flink trong mỗi cặp trên máy Docker x86_64 có 6 CPU logic và 31 GiB RAM. Mỗi container engine được giới hạn 2 CPU và 4 GiB RAM. |
| Spark | Spark Structured Streaming 4.2.1 theo phiên bản khóa trong repo. `foreachBatch` xử lý các nhóm sự kiện trong micro-batch. |
| Flink | PyFlink 2.2.1 theo phiên bản khóa trong repo. Job chuẩn hóa theo sự kiện, xả bộ đệm ghi sau 1 giây hoặc khi đủ 1.000 dòng. |

Lượt đo `20261120_070512_15238` dùng các hashtag `news`, `nfl`, `kicktimeout`, `art`, `oc` cho BR1. Topic khớp khi bài có ít nhất một trong các hashtag này. Watchlist BR2 dùng từ khóa `the`. Khi chạy benchmark, bộ luật và metadata được ghi vào `data/results/<run-id>/rules.json` và `data/captures/<capture-id>/dataset.json`. [Cấu hình Compose](compose.yml)

Độ trễ bắt đầu khi script đưa sự kiện vào Kafka producer và kết thúc ở lần truy vấn đầu tiên thấy URI trong `post_changes`. Script chọn 128 URI rải đều mỗi lượt, kiểm tra ClickHouse mỗi 250 ms và tính p50, p95 từ các mẫu đó. Thời gian xử lý hết tồn được tính từ lúc producer xác nhận lượt phát đã hoàn tất cho đến lúc ClickHouse có đủ bài, lượt nhắc và các số đếm BR1–BR2. [Mã đo và đối soát](bench.py)

CPU và RAM được lấy mẫu khoảng mỗi 250 ms từ cgroup v2 của container engine, từ lúc phát sự kiện đo đầu tiên đến khi ClickHouse có đủ kết quả. CPU-giây là hiệu bộ đếm `usage_usec` giữa hai đầu cửa sổ, nội suy từ các mẫu kề và đổi sang giây. Một CPU-giây tương đương một CPU logic hoạt động trong một giây. CPU-giây trên 1.000 sự kiện giúp so sánh chi phí xử lý giữa hai mức tải. RAM trung bình tính theo thời gian và RAM đỉnh là mẫu lớn nhất trong cửa sổ. Chỉ số `memory.current` có thể gồm page cache, và tiến trình lấy mẫu thuộc cùng container. [Tài liệu cgroup v2 của Linux](https://docs.kernel.org/admin-guide/cgroup-v2.html) · [Mã lấy mẫu](resources.py)

## C. Kết quả

### C.1. Độ trễ và thời gian xử lý hết tồn

Bảng dùng trung vị của ba lần lặp cho từng chỉ số. Khoảng p95 thể hiện giá trị thấp nhất đến cao nhất trong ba lần lặp.

| Tải đặt (sự kiện/giây) | Engine | Tải phát thực tế (sự kiện/giây) | p50 (giây) | p95 (giây) | Khoảng p95 (giây) | Xử lý hết tồn (giây) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 20 | Spark | 20,00 | 8,70 | 12,58 | 12,23–13,07 | 9,78 |
| 20 | Flink | 20,00 | 0,98 | 1,54 | 1,45–1,55 | 0,78 |
| 50 | Spark | 50,00 | 8,81 | 12,90 | 12,56–14,00 | 10,29 |
| 50 | Flink | 50,00 | 1,63 | 2,93 | 1,77–2,99 | 0,79 |

![Trung vị p95 theo engine và mức tải](figures/latency-p95.png)

Mỗi chỉ số độ trễ trong bảng được lấy từ các lượt có đo đồng thời CPU và RAM.

### C.2. Đối soát BR1–BR2

Tất cả 12 lượt có đủ 128 mẫu độ trễ và đạt ít nhất 95% tốc độ phát đặt trước. Mỗi lượt khớp số dòng theo URI và các số đếm theo khóa nghiệp vụ và bucket phút. Bảng dưới đây ghi số đếm mà cả hai engine đạt ở từng mức tải. Các số đếm bao gồm bài warm-up. Bucket phút dùng `record.createdAt` theo UTC.

| Tải (sự kiện/giây) | Dòng bài đăng | Dòng watchlist match | Đóng góp hashtag | Đóng góp topic | Lượt nhắc |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | 401 | 71 | 12 | 10 | 71 |
| 50 | 1001 | 165 | 19 | 17 | 165 |

Hậu kiểm truy vấn trực tiếp 12 database ClickHouse và đối chiếu số dòng, số URI phân biệt cùng tổng các rollup với phép đếm độc lập từ tập đầu vào. Log Spark có `KeyboardInterrupt` qua Py4J khi script gửi tín hiệu dừng sau khi micro-batch cuối đã commit. Số liệu hậu kiểm khớp toàn bộ các lượt.

### C.3. CPU, RAM và đánh đổi

Mỗi cột số liệu dùng trung vị của ba lần lặp, riêng khoảng RAM đỉnh thể hiện giá trị thấp nhất và cao nhất giữa các lần lặp.

| Tải (sự kiện/giây) | Engine | CPU-giây/lượt | CPU-giây/1.000 sự kiện | RAM trung bình (MiB) | RAM đỉnh (MiB) | Khoảng RAM đỉnh (MiB) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 20 | Spark | 49,4 | 123,4 | 869 | 1021 | 1012–1050 |
| 20 | Flink | 18,0 | 45,0 | 796 | 802 | 800–809 |
| 50 | Spark | 50,5 | 50,5 | 879 | 1034 | 1013–1034 |
| 50 | Flink | 29,2 | 29,2 | 792 | 799 | 798–804 |

![Trung vị CPU và RAM theo mức tải](figures/resources.png)

- **20 sự kiện/giây** — Với Flink, p95 thấp hơn 87,8%, CPU-giây trên 1.000 sự kiện thấp hơn 63,6%, RAM đỉnh thấp hơn 21,5% so với Spark.
- **50 sự kiện/giây** — Với Flink, p95 thấp hơn 77,3%, CPU-giây trên 1.000 sự kiện thấp hơn 42,2%, RAM đỉnh thấp hơn 22,7% so với Spark.

Spark là luồng tham chiếu đã triển khai. Để chọn Spark làm luồng chính cho toàn bộ BlueskyPulse, nhóm cần căn cứ bổ sung từ những phần như enrichment tương tác, xử lý lịch sử hoặc phục hồi. Các phần này nằm ngoài phép đo BR1–BR2.

## D. Giới hạn và tái lập

- Kết quả áp dụng cho tập thu này, hai mức tải, 20 giây mỗi lượt và ba lần lặp. Phạm vi đo độ trễ kết thúc ở ClickHouse. Các luồng enrichment tương tác, cảnh báo trên ứng dụng và phục hồi khi có sự cố ở ngoài phạm vi thí nghiệm.
- Cửa sổ tài nguyên bao phủ thời gian tạo kết quả truy vấn được. Chi phí khởi động, tài nguyên khi rảnh, chi phí sau khi kết quả đã xuất hiện và tài nguyên của Kafka, ClickHouse, PostgreSQL, Hazelcast ở ngoài cửa sổ hoặc container đo.
- Chu kỳ kiểm tra 250 ms ảnh hưởng đến độ trễ quan sát được. Các khác biệt nhỏ quanh mức này cần đọc cùng khoảng dao động giữa các lần lặp.

Có thể tái lập từ thư mục gốc với tập dữ liệu đã lưu. Với bản clone mới, chạy `benchmark/run.sh collect 1001` sau bước build để thu tập khác cùng kích thước, rồi chạy `benchmark/run.sh run 20,50 20 3` để dùng tập mới nhất.

```bash
benchmark/run.sh build
BENCH_CAPTURE=20261120_035209_16951 benchmark/run.sh run 20,50 20 3
```

Mỗi lần chạy xuất CSV từng lượt đo tại `data/results/<run-id>/trials.csv`, cùng thư mục với các kết quả chi tiết. [Hướng dẫn chạy benchmark](README.md)
