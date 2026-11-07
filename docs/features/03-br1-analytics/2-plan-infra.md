# 03 — Plan code infra

Mục tiêu: cấu hình mode rõ ràng và Docker tests riêng cho analytics.
Kiến trúc: APP_ANALYTICS_MODE=live mặc định; test runtime fixture; không thêm service CH hoặc seed pipeline.
Làm cùng config BE, sau đó tích hợp FE và nghiệm thu. Spec [contract](2-contract.md).

## Bản đồ file

1. Sửa `.env.example`: APP_ANALYTICS_MODE=live, mô tả bật fixture bằng env shell; không sửa .env thật.
2. Sửa `infra/docker-compose.yml`: backend env APP_ANALYTICS_MODE với default live; không truyền mode qua bundle FE hoặc query.
3. Sửa `infra/docker-compose.test.yml`: runtime backend APP_ANALYTICS_MODE=fixture, backend-tests giữ live mặc định để test properties kiểm hai mode độc lập. Không cho test runtime và Maven suite dùng fixture đồng thời.
4. `infra/tests/test_br1_runtime.py`: guard project, chạy browser br1.mjs + fixture/live mode restart đúng project test; SQL override fixture chỉ account test để kiểm rights. Không mount Docker socket vào browser.
5. Sửa infra README: mode override, build/run/test, nguồn chưa kết nối không là lỗi DB; vòng đời fixture/tmpfs cleanup đúng project.
6. Docs progress/4-verification và evidence trong folder feature này; giữ báo cáo feature02.

## Task implement

- [x] T1: Compose/env mode và docs, unknown value fail startup, live default không query data pipeline | AC-01,02,12 | file:1–3,5.
- [x] T2: Runner + browser real account → /topics fixture defaults → Top/series/evidence/filter/permissions; run tách suite Maven | AC-03–12 | file:4,6.
- [x] T3: Runtime live default chưa có source → meta available=false/API409/UI pending; fixture → synthetic và nhãn minh họa; không fallback từ live lỗi | AC-01,02,10 | file:3,4,6.
- [ ] T4: Full regression feature02, mode tests và evidence; cleanup only test containers, report pass/fail/skips | AC-08,10,12 | file:4–6.

## Đầu ra/chạy thử

Main Compose giữ nguyên PostgreSQL và sáu service data/pipeline, không rebuild/restart chúng chỉ để đổi mode app. Backend app có config mới; để review fixture dùng env override shell hoặc standalone test project. Không update pipeline_binding.status/persist synthetic IDs vào dictionary.

Khâu test: build backend test image rồi `docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests`; FE build target test với no-cache-filter. Runtime `up -d --build --wait backend dashboard`, chạy runner BR1, runner account/workspace, regression proxy đổi IP. Các runner lần lượt, không đồng thời.

Đối soát oracle fixture bằng API và UI/table/evidence; không tuyên bố đối soát live SQL. Khi runner chuyển mode, chỉ recreate backend project test, giữ PG tmpfs; session vẫn hợp lệ sau restart theo feature02. Validate labels/workspace scope khi mode hoặc user đổi, không hiển thị response của query cũ.

Sau test dọn riêng test project bằng `down` (không -v/prune), giữ ảnh và summary; không replay/backfill/rollup rebuild. Test DB outage feature02 phải tiếp tục JSON503 sau timeout8s đã fix. Pinned images/dependency hiện có giữ nguyên.

## Gate

Plan → anh duyệt → implement → anh duyệt → simplify → anh duyệt → test → anh duyệt → commit nối tiếp App_Implement. Không tạo branch/stack/PR hoặc push. Feature03 plan không tự chuyển implement dù feature02 đã được duyệt commit.

T4 là nghiệm thu toàn bộ sau simplify, chưa chạy ở gate implement. Preview hiện giữ chạy để anh review, chưa dọn project.
