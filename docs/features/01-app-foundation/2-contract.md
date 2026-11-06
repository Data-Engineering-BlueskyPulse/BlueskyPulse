# 01 — Contract và quyết định kỹ thuật

## HTTP

- GET `/api/v1/health`: public, 200 `application/json`, `{"status":"UP","service":"blueskypulse-backend"}`. Chỉ phản ánh process BE; không xác nhận DB hoặc pipeline.
- Actuator nội bộ: `/actuator/health/liveness`, `/actuator/health/readiness`; chỉ health, không expose env/config. Readiness feature này chưa kiểm tra datasource.
- FE fetch health khi mount, timeout 5 giây bằng AbortController; unmount hủy request, không tự polling. Retry tạo request mới; bỏ kết quả request cũ. Dùng `fetch`, không thêm Axios/query cache ở feature này.
- FE health type: `{status: 'UP'; service: 'blueskypulse-backend'}`; validate hai giá trị, non-2xx/JSON sai/timeout đều thành trạng thái lỗi.
- Route FE: `/`, `/topics`, `/watchlist`, `/posts`, `/languages`, `/hours`, `/authors`, `/manage`. Unknown route hiện 404 trong shell. Tất cả là placeholder có nhãn chưa triển khai, health không phải số liệu phân tích.

## Stack và dependency được phép khởi tạo

- Java 21; Spring Boot 3.5.16; Maven 3.9.9; package `vn.blueskypulse.backend`. Dependencies: starter-web, starter-actuator, starter-test. Chưa thêm JDBC/Security/OpenAPI vì chưa có feature sử dụng chúng.
- Node 22 (>=22.12), React/React DOM 19.2, React Router 7, Vite 7 + plugin-react tương thích, TypeScript 5.9.
- FE dev/test: ESLint 9 + typescript-eslint, react-hooks/react-refresh, Vitest 3 + jsdom và Testing Library. Chốt patch cụ thể trong package.json/package-lock.json ở implement, không dùng wildcard/latest; không thêm thư viện UI/chart/form chưa dùng.
- Image build Maven 3.9.9/Temurin 21; runtime Temurin 21 JRE. FE build Node 22 Alpine, runtime Nginx 1.28 Alpine. Ghi digest của các tag đã resolve vào Dockerfile khi implement để build tái lập, không ép linux/amd64.
- Nguồn tương thích: [Spring Boot](https://docs.spring.io/spring-boot/3.5/system-requirements.html), [Vite 7](https://v7.vite.dev/guide/migration), [React](https://react.dev/versions). Kiểm tra artifact/tag thực tế khi implement; nếu bản chỉ định không tồn tại thì báo chặn thay vì tự đổi stack.

## Docker và cấu hình

- Build context BE `backend/`, FE `dashboard/`; multi-stage runtime, `.dockerignore` loại `.env`, `.git`, node_modules, target/dist và cache.
- Compose thêm `backend`, `dashboard` profile `app`. BE cổng nội bộ 8080; FE `${DASHBOARD_PORT:-3000}` bind `127.0.0.1`, container port 80.
- Nginx proxy `/api/` tới `backend:8080` qua upstream `backend_api` giữ nguyên URI; `/api` cũng không fallback SPA. `/healthz` trả 200 cho process Nginx; `/` và route UI dùng SPA fallback.
- Upstream dùng shared zone và `resolve` qua Docker DNS `127.0.0.11`, cache 5 giây, để backend đổi IP sau restart vẫn phục hồi mà không restart Nginx. Cấu hình hỗ trợ ở image Nginx 1.28 đã pin; đối chiếu [tài liệu upstream Nginx](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#server).
- Backend healthcheck gọi liveness bằng curl có sẵn trong runtime; dashboard healthcheck gọi `/healthz`. Dashboard depends_on backend service_healthy; mất backend sau startup vẫn phục vụ shell và hiển thị lỗi API.
- Service mới: restart unless-stopped, init true, stop_grace_period 30s, logging json-file max-size 10m/max-file 3; không thêm dependency vào Kafka/DB.
- Backend chạy user không phải root; graceful shutdown 20s. Runtime không có bind mount code hoặc `.env`.
- Chỉ thêm `DASHBOARD_PORT=3000` vào `.env.example`; không sửa `.env` thật. Test dùng biến terminal đổi port/project name.

## Trình tự và DB

Backend → dashboard → infra → simplify → test → commit; dừng hỏi sau mỗi khâu theo [quy trình](../README.md). Không có migration hoặc thay đổi contract pipeline trong feature này.
