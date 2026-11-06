# 02 — Progress backend

- Anh đã duyệt implement; cập nhật file map theo prompt cấu trúc. Giữ một branch App_Implement.
- Ruling: ghi tiến độ tại đây; không auto commit/task hoặc chuyển simplify/test, theo gate người dùng. Kiểm tra compile/lint/test trong implement là kiểm tra phát triển, không thay nghiệm thu khâu test.

## Implement — 2026-11-07

- Implement: migration schema app, account register/login/logout/me/CSRF, session JDBC, workspace transaction và 12 action membership đã có source. DTO theo module; filter trả lỗi DB/session chung.
- Development check: Docker test image compile; Maven verify trên PostgreSQL tmpfs riêng: **11 tests, 0 failures/errors/skips**. Log lần cuối `/private/tmp/bsp02-be-tests3.log`. Build runtime thành công.
- Lỗi đã sửa: principal mặc định dùng record.toString vượt principal_name varchar(100); SessionPrincipal implement Principal/getName=UUID. Bộ login/workspace từ 3 fail → pass.
- Review tĩnh độc lập không thấy blocker. Dành simplify: seam permission → workspace repository, MembershipDto trong service, format câu lệnh dài; description NFC cần thống nhất contract.
- Chưa nghiệm thu: backend restart giữ session, DB outage runtime, full security/browser matrix; thực hiện ở khâu test sau simplify. Mockito có cảnh báo dynamic Java agent, không fail.

- Handoff: implement hoàn tất; chờ duyệt simplify. Không thay migration CLI/backend db, collector, processing hoặc ClickHouse.

## Simplify — 2026-11-07

- Đã tách MembershipRepository về modules/permission/repository và MembershipDto về modules/permission/dto; permission không phụ thuộc repository nội bộ workspace nữa.
- WorkspaceService phối hợp qua WorkspaceAccess; require(user, permission) resolve membership/quyền một lần thay cho current + require đọc lặp. Overload nhận workspace ID vẫn kiểm scope. SQL tạo workspace/membership/binding giữ trong transaction cũ; UNIQUE vẫn bảo vệ race.
- PermissionPolicy dùng map manage → read thay cho mảng cặp; format WorkspaceAccess/WorkspaceRepository/WorkspaceService/AuthenticationService để rõ nhánh lỗi và thứ tự lưu session. Tách thông báo lỗi lặp thành helper nhỏ.
- Contract ghi rõ description NFC/trim như hành vi đã implement; không đổi validation/runtime. Không thêm dependency hoặc sửa schema.
- Kiểm tra sau simplify: Docker test image compile, mvn verify với PG tmpfs riêng **11/11 pass, 0 skipped**. Log `/private/tmp/bsp02-simplify-be-build.log`, `/private/tmp/bsp02-simplify-be-tests.log`. Mockito vẫn có cảnh báo dynamic Java agent như lượt trước.

- Handoff: simplify hoàn tất, chờ anh duyệt test nghiệm thu; chưa commit. Gate người dùng ưu tiên lệnh auto commit/P6 trong template P5.

## Test nghiệm thu — 2026-11-07

- BE 11/11 pass, FE 27/27 + lint/typecheck/build pass, proxy đổi IP 1/1 pass. Browser rộng 6 scenarios pass nhưng lượt tăng assertion DB error FAIL, không kết luận acceptance xanh.
- Blocker: API session khi DB unavailable trả 504 HTML qua Nginx và 500 HTML trực tiếp backend, thay vì JSON503. Chẩn đoán CannotCreateTransactionException bị filter bỏ lọt + proxy timeout5s bằng connection timeout5s.
- Thêm e2e ESM + Python coordinator có guard project và finally restore DB; ESLint thêm globals đúng môi trường e2e. Không sửa source nghiệp vụ hoặc runtime config trong khâu test.
- Báo cáo đầy đủ: [4-verification.md](4-verification.md). Chờ anh quyết định sửa lỗi và chạy lại test, chưa commit.

## Sửa lỗi và test lại — 2026-11-07

- Anh đã duyệt sửa bug DB/session. SessionFailureFilter + ApiErrorHandlers xử lý CannotCreateTransactionException; Nginx read timeout8s. Regression mới 4 tests có 1 error trước sửa → cả4 pass sau sửa.
- Kết quả cuối: Maven15/15, Vitest27/27 + lint/typecheck/build; Chromium6 scenarios gồm JSON503 qua proxy và recovery; proxy đổi IP1/1. Backend trực tiếp JSON503 sau5.07s. Không skip test hoặc hạ assertion.
- [Báo cáo cập nhật](4-verification.md), [summary](evidence/test-summary.json). Blocker cũ đã giải quyết. Chưa commit; chờ anh duyệt khâu commit theo quy trình.

- Anh đã duyệt commit feature 02 và chuyển sang lập plan feature 03 trên App_Implement. Không push.
