# 02 — Plan code backend

Mục tiêu: auth/session thật, một workspace/user và 12 action theo membership.
Kiến trúc: Spring Security + JDBC services, Flyway schema app, Spring Session PostgreSQL; không thay pipeline.
Thứ tự: DB/security → identity → workspace/access → dashboard → Docker integration. Xem [contract](2-contract.md), [requirements](1-requirements.md).

## Bản đồ file (nhóm theo module, mỗi class một file)

1. Sửa `backend/pom.xml`, `backend/Dockerfile`, `backend/README.md`: dependency, test target có PG, lệnh chạy.
2. Sửa `backend/src/main/resources/application.yml`; tạo `backend/src/main/resources/db/migration/V1__identity_workspace.sql`.
3. Tạo package `vn.blueskypulse.backend.modules.user (repository/service) và modules.auth (controller/dto)`: `AccountRepository.java`, `AccountService.java`, `AuthController.java`, `AuthDtos.java`.
4. Tạo package `vn.blueskypulse.backend.security`: `SecurityConfig.java`, `SessionPrincipal.java`, `AuthenticationService.java`.
5. Tạo modules.permission (service): `Permission.java`, `PermissionPolicy.java`, `WorkspaceAccess.java`; Role/OverrideEffect là nested enum của PermissionPolicy.
6. Tạo package `vn.blueskypulse.backend.modules.workspace (controller/service/repository/dto)`: `WorkspaceRepository.java`, `WorkspaceService.java`, `WorkspaceController.java`, `WorkspaceDtos.java`.
7. Tạo package `vn.blueskypulse.backend.common.exception`: `ApiException.java`, `ApiErrorHandlers.java` (controller advice, security handlers và filter boundary cho JDBC session failures).
8. Tạo test package integration và modules.permission.service: `AuthFlowTest.java`, `WorkspaceIntegrationTest.java`, `PermissionPolicyTest.java`.
9. Sửa `backend/src/test/java/vn/blueskypulse/backend/health/HealthControllerTest.java`: chạy với PG fixture; env endpoint anonymous 401 vì security, giữ assertions health/probes.

Root package path: `backend/src/main/java/vn/blueskypulse/backend/`; test tương ứng dưới `backend/src/test/java/`. Tham chiếu: source feature 01, backend AGENTS, db/001–003 và README (chỉ đọc, không sửa).

## Task implement

- [x] T1: Dependency/BOM, datasource/currentSchema, Flyway/session/cookie/readiness; migration app và session DDL theo contract | AC-13,14 | file: 1,2.
- [x] T2: Repository SQL tham số hóa; AccountService register/lookup, validation/canonical email và hash PBKDF2; lỗi unique 409 | AC-01,02 | file: 3,7.
- [x] T3: Security chain public allowlist, JSON handlers, password encoder, AuthenticationManager, strategy, context repository và serializable principal; CSRF endpoint/login/logout/me, no-store | AC-03–05 | file: 3,4,7.
- [x] T4: WorkspaceService create/get/update theo principal; transaction tạo workspace/membership/pipeline pending và xử lý UNIQUE race | AC-06,07,11 | file: 6,7.
- [x] T5: PermissionPolicy.effective và WorkspaceAccess.require theo contract; GET/PUT workspace dùng action; không có override/member write API | AC-08,09 | file: 5,6.
- [x] T6: AuthFlowTest: validation/duplicate concurrent email, credentials/hash/CSRF/session fixation/logout/expiry; không đưa credential vào output | AC-01–05 | file: 8.
- [x] T7: WorkspaceIntegrationTest: concurrent create rollback, 2-user scope, fixture User/override, change quyền giữa request, sentinel public schema và migrate 2 lần | AC-06–09,13 | file: 8.
- [x] T8: PermissionPolicyTest: Admin12/User6, inherited/allow/deny, privileged override bị chặn, manage/read; cập nhật health test đúng HTTP security mới | AC-08,14 | file: 8,9.
- [x] T9: Docker test target compile + dependency cache, command verify chạy với PG fixture; README phân biệt build/test thực sự | AC-14 | file: 1.

## DB/interfaces/rủi ro

Tables và DTO trong contract là nguồn thống nhất. AccountService không tạo workspace. WorkspaceAccess luôn xét membership trước action. API exception không chứa SQL/password. Session principal không chứa hash hoặc cache quyền.

Rủi ro cần kiểm thử: session commit xảy ra ngoài controller, CSRF token cũ sau login/logout, race tạo workspace, Flyway đụng public, session không persist sau restart. Không dùng DB demo cho fixture; không sửa migration CLI.

## Kiểm chứng (khâu test sau simplify)

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests
```

backend-tests command là `mvn -B verify` với PG test healthy. Mong đợi mọi test pass gồm health/probes cũ, schema sentinel và concurrency. Không skip test để build xanh; chỉ thay assertions cũ có thay đổi contract security đã ghi ở map. Không tự commit.

Bổ sung map khi implement: `common/exception/Input.java` dùng Jakarta Validator và normalization; `security/SessionFailureFilter.java` tách filter boundary; `modules/user/dto/UserDto.java` tách response đúng layer; `integration/ApiTestSupport.java` hỗ trợ cookie/CSRF qua HTTP thật. Các helper cần cho contract hiện có, không mở feature mới.

Simplify map: thêm `modules/permission/repository/MembershipRepository.java` sở hữu đọc membership/override; thêm `modules/permission/dto/MembershipDto.java`. Workspace chỉ phối hợp qua WorkspaceAccess, không truy cập repository nội bộ permission. AuthDto dùng DTO public. `require(user, permission)` resolve scope hiện tại một lần; overload nhận workspace ID vẫn kiểm tra scope cho tài nguyên sau này.

Bugfix được anh duyệt sau nghiệm thu: SessionFailureFilter và ApiErrorHandlers nhận CannotCreateTransactionException cùng DataAccessException. Thêm security/SessionFailureFilterTest kiểm lỗi transaction, lỗi bọc ServletException, lỗi khác và response đã commit.
