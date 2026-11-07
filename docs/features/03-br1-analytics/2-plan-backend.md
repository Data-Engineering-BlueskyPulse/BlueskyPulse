# 03 — Plan code backend

Mục tiêu: shared meta + BR1 fixture API có quyền/scope và oracle rõ ràng.
Kiến trúc: modules.analytics cho metadata, modules.br1 cho dữ liệu, DTO/service/controller; Jackson resource, không thư viện mới.
Thứ tự: query/meta → fixture provider → endpoint/quyền → FE → Docker. Spec [requirements](1-requirements.md), interface [contract](2-contract.md).

## Bản đồ file (tạo trừ khi ghi sửa)

Root Java backend/src/main/java/vn/blueskypulse/backend/:
1. `modules/analytics/dto/AnalyticsEnvelope.java`, `AnalyticsMeta.java`: envelope, source/window/coverage DTO dùng chung.
2. `modules/analytics/service/AnalyticsSettings.java`: enum live/fixture + env binding/validation; `AnalyticsMetaService.java`: metadata/capabilities/defaults theo principal; không truy cập workspace repository nội bộ.
3. `modules/analytics/controller/AnalyticsMetaController.java`: GET meta, WorkspaceAccess require analytics.read.
4. `modules/br1/dto/Br1Dtos.java`: label/series/bucket/top/evidence/query response records.
5. `modules/br1/service/Br1Query.java`: parse/validate MultiValueMap query, UTC/window/ZoneId/limits; clock truyền qua java.time.Clock, không ép now cho fixture.
6. `modules/br1/service/Br1DataSource.java`, `FixtureBr1DataSource.java`, `UnavailableBr1DataSource.java`: provider contract + immutable fixture engine + live unavailable; chọn mode bằng settings.
7. `modules/br1/service/Br1Service.java`, `modules/br1/controller/Br1Controller.java`: orchestration require permissions, query, envelope, no-store; không dùng role ADMIN global.
8. `backend/src/main/resources/fixtures/br1-demo-v1.json`: posts/catalog/intervals/bounds đầy đủ theo oracle; sửa application.yml thêm app.analytics.mode=${APP_ANALYTICS_MODE:live} và backend README.
9. `backend/src/test/java/vn/blueskypulse/backend/modules/br1/service/Br1FixtureTest.java`, `Br1QueryTest.java`: business/query unit tests; `backend/src/test/java/vn/blueskypulse/backend/integration/Br1ApiTest.java`, `AnalyticsUnavailableTest.java`: PG session integration + fixture/live state.
10. Sửa `common/exception/ApiErrorHandlers.java` nếu cần map lỗi bind/invalid query về400 theo contract; giữ lỗi session DB503 feature02.

Mẫu/source đã khảo sát: Permission/WorkspaceAccess, AuthContext/http client, V1 schema, pom hiện tại, DDL001–003 ClickHouse và backend/db001–002. Source cấu trúc theo prompt anh gửi; chỉ tạo layer có code, không thêm empty repository/JPA.

## Interfaces

Br1DataSource: describe(), labels(kind), series(query,labelIds), top(query,topN), evidence(query,labelId,offset,limit); trả DTO immutable, không trả raw JDBC/HTTP object. Br1Service là caller duy nhất; resolver chọn mode ở server startup, không theo request. Unavailable provider throw ApiException409 SOURCE_NOT_CONNECTED; không gọi PG dictionary/public/ClickHouse. AnalyticsMetaService dùng cùng settings/descriptor để không lệch available giữa meta/data.

Query parse giới hạn giá trị trước khi allocate grid; labels exact catalog IDs, giới hạn request params và points; không đọc file theo user input. JSON fixture parse một lần immutable, validate URI unique/interval/labels ở startup. Pipeline binding remains pending; không ghi dữ liệu hoặc đổi status.

## Task implement

- [x] T1: Envelope/meta/settings/capabilities/default window, live unavailable không fallback | AC-01,02,08 | file:1–3,6,8,9.
- [x] T2: Br1Query validation, exact [from,to), clipped boundaries, max points, strict query | AC-03,04 | file:4,5,9,10.
- [x] T3: Dataset fixed + aggregation per-label + tracked intervals, null/0/partial, Top ties | AC-05,06 | file:4,6,8,9.
- [x] T4: Evidence stored labels, microsecond boundaries, stable offset paging/XSS text fixture | AC-07 | file:4,6,8,9.
- [x] T5: GET routes/read permissions/identity scope/envelopes/no-store; 401/403/409/errors | AC-08,10 | file:3,7,9,10.
- [x] T6: API tests two users, deny evidence/analytics while same session, live mode error; README state/fixture counts | AC-01–08,12 | file:8,9.

## DB và rủi ro

Không migration mới, không CH client, không query public/dictionary. PG chỉ account/workspace/access hiện có. Fixture là cùng ví dụ synthetic cho mọi workspace, meta.workspace_id luôn scope thật; không lấy fixture_id làm tenant ID. Fixture resource không chứa thông tin tài khoản hoặc credential.

## Kiểm chứng và review focus

`docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests` → mọi test cũ/mới pass; test labels/window/bucket/interval partial và oracle constants. Test invalid timezone/scalar duplicate/unknown param, duration/point limit trước allocate, đồng bộ top/series/evidence, request của user thiếu evidence.read, event đúng to bị loại. Live read chưa implement phải409 thay fake0.

Khâu implement chạy kiểm tra phát triển; simplify/test/commit vẫn chờ anh từng khâu. Không đổi test cũ để né failure. Không tự commit hoặc push.

Simplify map: thêm modules/analytics/dto/AnalyticsMetaData.java, chuyển response records từ AnalyticsMetaService sang dto; service chỉ orchestration/quyền/defaults.
