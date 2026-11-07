# Split runtime verification — 07/11/2026

**PASS trong phạm vi local ARM64/Chromium.** Đây là topology hiện hành, thay bản monolith trước đó theo yêu cầu mới: FE, BE, DB tách riêng để trace log.

## Topology đã chạy

| Group | Services | Kiểm tra |
|---|---|---|
| bluesky | frontend, backend, db | 3 containers healthy; FE3000, BE/DB không publish host port |
| infra | postgres, kafka, clickhouse | 3 storage containers healthy, reuse volumes cũ |
| infra/tools | collector, processing, kafka-ui | đang chạy, collector/processing standby sleep infinity; Kafka UI8080 |
| infra/init | kafka-init | one-shot --rm, chỉ if-not-exists, không giữ container thường trực |

Tổng hiện9 container chạy trong hai nhóm, không có monolith cũ hoặc preview13000. [Runtime evidence](evidence/runtime.json). PostgreSQL app riêng với PG pipeline để log/lifecycle không phụ thuộc nhau. Kafka heap được cấu hình256–512MB; log rotation10MB×3/service. App FE128MB, BE768MB/1.5CPU, DB256MB. Đây là limits, chưa benchmark tải.

Không gộp Kafka/ClickHouse hoặc collector/Spark processing vào chung process: khác lifecycle và việc gộp sẽ làm lỗi/restart và log khó tách, không tự giảm compute. Tối ưu ở init one-shot, tools profile, build cache, heap/log limits; app không cần bật infra để dùng fixture.

## Verification đã thực chạy

| Nhóm | Kết quả | Bằng chứng |
|---|---|---|
| BE Maven verify PostgreSQL16 thật | 26/26 pass, 0 failure/error/skip | `/private/tmp/bsp-split-pg-tests.log`; URL DB test được Flyway xác nhận là PostgreSQL |
| FE lint/typecheck/Vitest/build | 32/32 pass | `/private/tmp/bsp-split-fe-fixed-tests.log` |
| Browser split runtime | PASS auth/workspace/BR1/evidence/mobile, backend restart + session, PG failure503/retry/session recovery, assets404/API401 | [browser](evidence/browser.json), `/private/tmp/bsp-split-final-browser.log` |
| Migration | 40 users,28 workspaces + membership/binding/override/audit/session; counts và password/workspace ID cũ pass | [migration](evidence/migration.json) |
| One-command helper | `./infra/up.sh` pass, đủ2 groups healthy, init tự gỡ | `/private/tmp/bsp-two-groups-up.log` |
| Config / static checks | app/infra/test Compose hợp lệ; bash -n, py_compile, git diff --check | Lượt kiểm07/11 |
| Data plane read-only | post_changes24148; interaction_changes163474; tag_hour1/topic_hour2 physical rows; Kafka live6 partitions | Dữ liệu cũ trước/sau restore, không phải lượt collect mới |

Hình: [desktop](evidence/desktop.png), [mobile](evidence/mobile.png).

## Data migration

- Freeze app H2 sau khi PG target đã sẵn sàng. Copy H2 file khi không có writer, diff byte PASS; giữ nguyên volume infra_application-data.
- Driver H2 lấy từ image cũ, dùng Java CLI network-isolated export tám bảng thành SQL PostgreSQL (UUID/timestamp/BLOB→decode hex), trong private data/backups/split-runtime. Không đưa backup/password/hash/cookie vào git hoặc Docker context.
- PG app mới Flyway tạo schema app; kiểm target rỗng, import toàn bộ trong transaction BEGIN/COMMIT. Nguồn H2 không bị sửa/đè. Export đủ40 user,28 workspace,28 membership,28 binding,17 override,0 audit,1 session,1 attribute tại snapshot.
- Đối chiếu số dòng từng bảng trước khi chạy FE; đăng nhập bằng mật khẩu cũ và đúng workspace ID pass. Session rows được copy; session mới được browser kiểm còn hợp lệ qua restart backend. Không cam kết hồi sinh session đã hết hạn trước cutover.
- Backup thêm pg_dump sau import. Các H2 volume cũ, PG/Kafka/CH volumes infra và processing/data giữ nguyên; không prune/xóa volume, reset topic/checkpoint, replay/backfill hoặc rebuild rollup.

## Fix / test adaptation

- SPA serving chuyển về Nginx, backend chỉ API. Hai SPA-serving tests của bản monolith không còn áp dụng BE; thay bằng browser deep-link và assets/API boundary. Các assertions auth/permission/BR1 giữ nguyên. Test SQL portable từ lượt H2 vẫn có cùng ý nghĩa, suite hiện chạy trên PG thật.
- Review phát hiện /assets/missing.js trả SPA HTML200 trong Nginx cũ; đã tái hiện quaHTTP, thêm location /assets/ try_files=404 và regression browser. Source cuối trả404, privateAPI401JSON; không đổi status kỳ vọng để làm xanh.
- Independent read-only review không thấy blocker còn lại; logging rotation infra đã bổ sung theo minor. Collector/processing standby được ghi rõ, không coi container running là pipeline đang stream.

## Where to inspect flow

- UI/API app: localhost3000 (hiện BR1 fixture có nhãn minh họa).
- Kafka raw topic/partition: localhost8080 Kafka UI.
- ClickHouse stored Silver/rollup: localhost8123 hoặc compose exec clickhouse.
- Pipeline job/dictionary: infra-postgres-1, host5432. App accounts: bluesky-db-1, không host port.
- Logs: `docker compose logs -f frontend`, `backend`, `db`; data logs dùng `docker compose --env-file .env -f infra/docker-compose.yml --profile tools logs -f collector processing`.

Startup không tự chạy job/stream. Thực thi collect/resume cần chỉ định riêng và đối chiếu job/checkpoint/offset trước; UI live adapter còn ngoài scope hiện tại. Vì vậy flow live và việc UI đọc CH chưa được nghiệm thu trong task này.

## Re-run and limits

Các lệnh trong infra/README.md chạy test PostgreSQL tmpfs project bluesky-test, không publish cổng. Playwright tool directory cần playwright@1.56.1; image browser pinned trong runner. Test project đã dọn sau lượt chạy, app/infra production được giữ chạy.

Chưa kiểm AMD64/Windows/Safari/Firefox/HTTPS/load/độ trễ hoặc migration disaster recovery. No test skips. Warning npm deprecated/Mockito dynamic agent và Kafka topic-name metric warning là warning hiện có. Chưa commit các thay đổi runtime; chờ review/duyệt commit theo quy trình đã chốt.
