# Runtime modular monolith — thực hiện theo yêu cầu 07/11/2026

Feature03 đã commit 1edc24b. Anh yêu cầu triển khai trọn tối ưu Docker trước feature tiếp theo; approval này bao gồm sửa/build/test/chuyển runtime, không cần dừng lại ở từng gate của feature mới.

- Một container Spring Boot serve API + React static trên host3000. Không còn Nginx/dashboard riêng hoặc preview13000 khi hoàn tất.
- DB app chuyển sang H2 file nhúng (PostgreSQL compatibility mode) để dùng JDBC/Flyway/Spring Session đã có, không cần DB server. Không dùng in-memory DB cho tài khoản/session; dữ liệu nằm volume app-data.
- Backend vẫn modular packages; không đổi pipeline data contract. Kafka/Spark/ClickHouse/collector được giữ trong Compose pipeline legacy riêng, dừng sau chuyển đổi nhưng giữ tất cả volume/checkpoint. Data milestone2 sẽ quyết định kiến trúc ingestion phù hợp, không giả thay Kafka/Spark bằng queue RAM.
- Build frontend trong Dockerfile root rồi copy dist vào Spring static. SPA routes public cho login/browser routing; API/Actuator vẫn kiểm security hiện có và không fallback HTML.
- Sao lưu PG trước chuyển; export account/workspace/roles/pipeline binding/overrides/audit và session bằng JSON private, import transactional vào H2 rỗng khi startup nếu được chỉ định. Không ghi secrets hoặc tài khoản vào git.
- Test với H2 đúng runtime, account/session/BR1/concurrency/SPA/API contracts và browser thật; recreate app giữ login/data. Kiểm only app container và port3000, dọn containers tạm sau kiểm.

H2 file/compatibility: https://h2database.github.io/html/features.html
Spring Session embedded H2: https://docs.spring.io/spring-session/reference/http-session.html

## Kết quả

Đã triển khai một app container3000, migrate40 account/28workspace và session từ PG preview sang H2 volume. Test28 BE/32 FE + browser/recreate/imported password/session đạt. Old app/data containers được dừng/gỡ, volume/checkpoint giữ nguyên. Xem verification.md; chưa commit phần tối ưu, chờ anh review theo gate commit trước feature04.

> Historical: superseded by [split runtime](../03b-split-runtime/verification.md) theo yêu cầu FE/BE/DB riêng.
