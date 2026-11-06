# 01 — Plan code backend

Mục tiêu: process Spring Boot và health API chạy trong Docker.
Kiến trúc: controller nhỏ, Actuator nội bộ, không datasource/security ở feature nền tảng.
Thực hiện trước dashboard; xem [requirements](1-requirements.md) và [contract](2-contract.md).

## Bản đồ file (tạo trừ khi ghi sửa)

1. `backend/pom.xml` — dependencies, Java 21, Spring Boot plugin.
2. `backend/src/main/java/vn/blueskypulse/backend/BlueskyPulseApplication.java` — entrypoint.
3. `backend/src/main/java/vn/blueskypulse/backend/health/HealthController.java` — health response record và GET.
4. `backend/src/main/resources/application.yml` — graceful shutdown, actuator probes, không env detail.
5. `backend/src/test/java/vn/blueskypulse/backend/health/HealthControllerTest.java` — health HTTP/context.
6. `backend/Dockerfile` — multi-stage build/runtime/test target, non-root, curl.
7. `backend/.dockerignore` — loại secrets/build artifacts.
8. `backend/README.md` (sửa) — trạng thái thật, build/test Docker, giới hạn health.

File tham chiếu đã đọc: `backend/AGENTS.md`, README backend, Compose. Không có migration. Test source viết ở implement, chạy nghiệm thu tại khâu test sau simplify.

## Task implement

- [x] T1: Tạo pom/entrypoint/config theo contract | AC-01, AC-02 | file: 1, 2, 4.
- [x] T2: `HealthController.health()` trả record `HealthResponse(String status, String service)` theo contract; test HTTP 200, content-type và hai field cố định, context/probes hoạt động | AC-02 | file: 3, 5.
- [x] T3: Docker build jar bằng Maven; target `test` chạy `mvn -B verify`; target runtime copy jar, chạy non-root với `java -jar` | AC-01, AC-07 | file: 6, 7.
- [x] T4: README chỉ rõ chưa có auth/business API/DB readiness | AC-08 | file: 8.

## Kiểm chứng tại khâu test

```sh
docker build --target test -t blueskypulse-backend:test backend
docker build -t blueskypulse-backend:local backend
```

Mong đợi exit 0, test report health/context pass. HTTP xuyên Nginx và healthcheck container do plan infra nghiệm thu. Maven compilation là kiểm tra kiểu; chưa thêm formatter tự sửa code. Rủi ro: dependency download cần network; image ARM64 phải resolve thực tế trước build. Không tự commit sau task.
