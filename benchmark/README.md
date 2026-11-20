# Benchmark Spark và Flink trên dữ liệu Bluesky thật

Benchmark đo từ lúc replay vào Kafka đến khi bài xuất hiện trong ClickHouse.
Phạm vi gồm luồng chuẩn hóa post-create, Bronze Parquet, rollup hashtag/topic
của BR1 và lượt nhắc theo watchlist của BR2. Tập thu loại các bài tạo quan hệ
reply/quote cần enrichment, cùng các URI trùng và bản ghi sai hợp đồng.
Mỗi bản ghi được chọn giữ nguyên Kafka payload, key, headers và partition.
Metadata của tập thu ghi nguồn Jetstream, giờ thu UTC, số dòng và SHA-256.

## Chạy

Chạy từ thư mục gốc với Bash, `flock`, Docker và Docker Compose. Docker chạy
Linux containers với cgroup v2 để đọc số liệu CPU/RAM.

```bash
benchmark/run.sh build
benchmark/run.sh collect
benchmark/run.sh run
benchmark/run.sh stop
```

`collect` chỉ cần chạy khi chưa có tập dữ liệu hoặc muốn lấy tập mới. Với tập
1.001 bài đã lưu, `run` mặc định đo 20 và 50 sự kiện/giây trong 20 giây,
ba lần cho mỗi cặp engine và mức tải.

- `collect` mở collector job với filter `app.bsky.feed.post`, `commit`,
  `create` và topic benchmark riêng. Script dừng worker khi đủ số dòng hoặc
  hết thời gian. Đối số thứ hai là timeout, mặc định 1.800 giây. Có thể đặt
  `BENCH_JETSTREAM_HOST` để dùng một endpoint Jetstream tương thích với collector.
- `run` nhận danh sách tốc độ phát, số giây mỗi lượt và số lần lặp. Cần thu
  tối thiểu `tốc độ cao nhất × số giây + 1` bài. Bài đầu dùng làm warm-up.
  Script mặc định lấy lần thu gần nhất. Đặt `BENCH_CAPTURE` bằng ID thư mục
  trong `data/captures/` để chạy lại một tập đã lưu.
- `stop` dừng hạ tầng benchmark và giữ các volume cùng kết quả trên đĩa.

Ví dụ chạy thử nhỏ với dữ liệu thật:

```bash
benchmark/run.sh collect 1001 120
benchmark/run.sh run 20,50 8 1
```

Nếu cần thử tải 100 và 500 sự kiện/giây trong 60 giây, trước hết thu tập lớn hơn
bằng `benchmark/run.sh collect 30001`, rồi chạy `benchmark/run.sh run 100,500 60 3`.

Compose project `blueskypulse-benchmark` có mạng và volume riêng với hạ tầng
cục bộ của repo. Mỗi lần đo dùng topic, ClickHouse database, Hazelcast map và
checkpoint mới. Spark và Flink chạy lần lượt, cùng giới hạn 2 CPU và 4 GiB RAM.
Hai engine dùng cùng bộ luật PostgreSQL được chốt cho một lượt so sánh.
Hashtag được chọn theo tần suất trong phần dữ liệu dùng chung giữa các mức tải.
Topic gom các hashtag đó và watchlist theo một từ khóa có trong tập.

## Kết quả

Mỗi lần chạy tạo thư mục `benchmark/data/results/<id>/`.

| File | Nội dung |
| --- | --- |
| `rules.json` | Bộ luật BR1–BR2 và mã SHA-256 của tập dữ liệu |
| `trial-*.json` | Tốc độ phát thực tế, p50, p95, thời gian xử lý hết tồn, chỉ số tài nguyên và đối soát theo bảng |
| `trial-*.samples.json` | Độ trễ từng mẫu đã quan sát, theo mili giây |
| `trial-*.resources.jsonl` | Mẫu đồng hồ, CPU tích lũy và RAM của container engine |
| `trials.csv` | Bảng kết quả độ trễ và tài nguyên từng lượt |
| `latency-p95.png` | Biểu đồ p95 theo engine và mức tải, lấy trung vị p95 giữa các lần lặp |
| `resources.png` | Trung vị CPU-giây trên 1.000 sự kiện và RAM đỉnh theo engine và mức tải |
| `*.log` | Log cấu hình và từng engine |

Script đo trên tối đa 128 URI rải đều, dùng đồng hồ monotonic từ lúc đưa
message cho Kafka producer đến lần truy vấn đầu tiên thấy nó. Poll ClickHouse
mỗi 250 ms. Thời gian xử lý hết tồn tính từ lúc Kafka đã xác nhận toàn bộ
lượt phát đến khi có đủ bài, lượt nhắc và các số đếm BR1–BR2.
`record.createdAt` giữ nguyên để kiểm tra
bucket phút. Đối soát kiểm tra URI bài, URI watchlist và từng bucket
hashtag/topic/watchlist với kỳ vọng tính từ tập đầu vào. Các số đếm đối soát
bao gồm bài warm-up đã ghi. Số sự kiện và các chỉ số thời gian chỉ tính lượt phát đo.
Lượt thiếu mẫu,
sai số đếm hoặc tốc độ phát thực thấp hơn 95% tốc độ yêu cầu sẽ không vào
biểu đồ so sánh.

Probe đọc CPU và RAM từ cgroup của container engine khoảng mỗi 250 ms. Cửa sổ
đo tài nguyên bắt đầu ở sự kiện đo đầu tiên và kết thúc khi ClickHouse có đủ
kết quả BR1–BR2. CPU-giây là chênh lệch bộ đếm CPU tích lũy giữa hai đầu cửa
sổ, suy ra từ các mẫu liền kề, rồi được quy đổi trên 1.000 sự kiện. RAM báo
trung bình có trọng số theo thời gian và đỉnh quan sát trong cùng cửa sổ.
`memory.current` có thể bao gồm page cache. Probe chạy trong cùng container
engine. Kafka, ClickHouse, PostgreSQL và Hazelcast ở các container riêng.
[Tài liệu cgroup v2 của Linux](https://docs.kernel.org/admin-guide/cgroup-v2.html)

Dữ liệu thô, kết quả và log nằm dưới `benchmark/data/`, được Git bỏ qua.
