# 02 — Contract và quyết định triển khai

Trạng thái: đã duyệt plan; đang implement. Prefix `/api/v1`. JSON field dùng snake_case. Auth/workspace không dùng analytical meta của các BR tương lai.

## HTTP

| Method/path | Input | Output/thành công | Quyền |
|---|---|---|---|
| GET `/auth/csrf` | Không | 200 `{token, header_name:"X-CSRF-TOKEN"}` | Public |
| POST `/auth/register` | `{email,password,display_name}` | 201 UserDto | Public + CSRF |
| POST `/auth/login` | `{email,password}` | 200 SessionDto + cookie | Public + CSRF |
| POST `/auth/logout` | Không body | 204, vô hiệu session hiện tại và xóa cookie | CSRF; idempotent khi đã có token hợp lệ |
| GET `/auth/me` | Cookie | 200 SessionDto hoặc 401 | Đã đăng nhập |
| POST `/workspace` | `{name}` | 201 WorkspaceDto | Đã đăng nhập, chưa có membership |
| GET `/workspace` | Không | 200 WorkspaceDto | workspace.read |
| PUT `/workspace` | `{name,description}` | 200 WorkspaceDto | workspace.update + workspace.read |

Các path trên đều sau prefix. Giữ GET `/api/v1/health` và `/actuator/health/**` public, không cấp public cho các Actuator khác. API trả JSON 401/403, không redirect HTML login hoặc dùng HTTP Basic. `/actuator/env` anonymous chuyển từ 404 sang 401 vì security guard; vẫn không expose endpoint/env.

```text
UserDto = {id: UUID, email: string, display_name: string}
WorkspaceDto = {id: UUID, name: string, description: string, role: ADMIN|USER,
                effective_permissions: string[], pipeline: {id: UUID, status: "pending"}}
MembershipDto = {id: UUID, role: ADMIN|USER, effective_permissions: string[]}
SessionDto = {user: UserDto, workspace: MembershipDto|null}
ApiError = {code: string, message: string, field_errors?: Record<string,string>}
```

- Register trả UserDto, không tạo workspace/session đăng nhập; login trả workspace null nếu chưa có. GET workspace chưa có trả 404 WORKSPACE_NOT_FOUND. Tạo thêm workspace trả 409 WORKSPACE_EXISTS.
- Auth/me và login chỉ trả identity/membership scope tối thiểu; tên/mô tả/pipeline lấy qua GET workspace khi có workspace.read, không đi vòng quyền đọc qua bootstrap session.
- User/workspace ID do server sinh; scope suy từ principal + membership, không từ body/query. Không có endpoint nhận workspace tùy ý hoặc sửa pipeline URL/role/override.
- 400 VALIDATION_ERROR/INVALID_REQUEST, 401 UNAUTHENTICATED hoặc INVALID_CREDENTIALS, 403 FORBIDDEN hoặc CSRF_INVALID, 404 WORKSPACE_NOT_FOUND, 409 EMAIL_EXISTS/WORKSPACE_EXISTS, 503 SERVICE_UNAVAILABLE khi DB không truy cập được. Không gửi SQL/stacktrace/hash.
- Request DTO strict: field ngoài contract trả 400. Email ASCII trim/lowercase Locale.ROOT, tối đa 254, validate email, không bỏ +tag/dấu chấm. Tên hiển thị NFC/trim 2–80 ký tự; workspace name NFC/trim 1–100; description NFC/trim tối đa 500, mặc định rỗng. Password 12–128 Unicode code point, không trim/normalize; không áp giới hạn bcrypt 72 byte.

## Session và CSRF

- Spring Security theo BOM Boot 3.5.16; Spring Session JDBC và session cookie `BSPSESSION`, HttpOnly, SameSite=Lax, path `/`, không Domain. Secure cấu hình bằng APP_SESSION_COOKIE_SECURE, mặc định false cho HTTP local; idle timeout 30 phút, không remember-me.
- Hash PBKDF2 qua `Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8()` và DelegatingPasswordEncoder với ID `pbkdf2@SpringSecurity_v5_8`; không thêm crypto library hoặc tự viết thuật toán. Session chỉ chứa principal serializable với user ID/email, không password/hash hoặc quyền workspace.
- Login dùng AuthenticationManager chuẩn; sau thành công gọi SessionAuthenticationStrategy đổi session ID và lưu SecurityContext rõ ràng bằng SecurityContextRepository. Credential được xóa trước persist. Không chỉ set ThreadLocal rồi trả response.
- CSRF dùng HttpSessionCsrfTokenRepository và handler mặc định; GET csrf materialize token rồi trả DTO. FE lưu CSRF trong memory và gửi header cùng cookie; không lưu auth cookie/token localStorage. Sau login/logout xóa CSRF cũ phía server, FE fetch token mới.
- Client request thay đổi dữ liệu lấy token nếu chưa có; 403 CSRF_INVALID lấy lại và retry một lần. 403 FORBIDDEN không retry write; 401 trên login là lỗi credentials, 401 ở luồng đã đăng nhập đưa về login. Không tự retry mutation khi timeout/mạng/5xx.
- API exception/security handlers dùng cùng error shape; filter boundary cho lỗi DataAccess của JDBC session trước controller cũng trả SERVICE_UNAVAILABLE khi response chưa commit. FE xử lý mọi 5xx thành unavailable/retry, không giả thành anonymous.
- GET me/auth responses Cache-Control no-store. Multi-device sessions được phép; logout chỉ session hiện tại. Không có API đổi email/mật khẩu, gửi email hoặc reset password trong feature này.

## PostgreSQL và migration

Cùng service PostgreSQL hiện hữu nhưng metadata app ở schema `app`, tách public. JDBC currentSchema=app; Flyway schemas/default-schema=app, history trong app, không baseline public, clean disabled. Spring SQL init và Spring Session initialize-schema tắt; Flyway là cơ chế tạo schema duy nhất.

Migration `backend/src/main/resources/db/migration/V1__identity_workspace.sql`:

| Bảng (schema app) | Dữ liệu/ràng buộc |
|---|---|
| user_account | UUID PK, email canonical UNIQUE, password_hash, display_name, created_at timestamptz |
| workspace | UUID PK, name, description, created_by FK user, created_at |
| workspace_membership | UUID PK, user_id FK, workspace_id FK, role CHECK ADMIN/USER; UNIQUE(user_id) mốc 1 và UNIQUE(user_id,workspace_id) giữ cho tương lai |
| pipeline_binding | UUID PK, workspace_id UNIQUE FK, source_key nullable UNIQUE, status pending; chưa có nguồn/credential thật |
| permission_override | membership_id FK + permission_code PK ghép; effect ALLOW/DENY; không row = kế thừa; CHECK 12 action mốc 1 |
| permission_audit | UUID PK, workspace/actor/subject membership FK, action, before_value/after_value jsonb, created_at; chưa mở API ghi |
| spring_session / spring_session_attributes | DDL PostgreSQL từ module Spring Session JDBC theo version BOM, index/foreign key đầy đủ, trong schema app |

Tạo workspace + membership Admin + pipeline binding pending trong một transaction. DB UNIQUE(user_id) xử lý race, trả 409 và rollback toàn bộ. Register trùng email cũng do DB constraint bảo vệ. Không có role Owner; created_by chỉ lưu lịch sử tạo.

Session/table của app không tái dùng schema collector hoặc ba migration cấu hình pipeline. Chưa có API nối dữ liệu; không đọc fallback public hoặc chạy collector khi tạo workspace.

## Nền quyền

- Enum 12 mã: analytics.read, evidence.read, workspace.read, workspace.update, topics.read, topics.manage, hashtags.read, hashtags.manage, watchlists.read, watchlists.manage, permissions.read, permissions.manage.
- Admin mặc định đủ 12. User mặc định 6 read: analytics/evidence/workspace/topics/hashtags/watchlists.
- Backend mỗi request resolve membership từ DB, tính quyền và kiểm tra workspace của tài nguyên. Principal/session không cache role/quyền. Admin không có quyền xuyên workspace.
- Override absent/ALLOW/DENY theo membership; Admin giữ bộ quyền quản trị, không nhận override. User không được cấp permissions.* qua override. Manage chỉ hiệu lực khi read tương ứng hiệu lực; unknown action mặc định deny.
- Chuẩn bị schema + bộ tính quyền, chưa mở endpoint ghi override/đổi role/ma trận thành viên. Kiểm thử User/override bằng fixture DB riêng. Bốn action members.* là feature tương lai.
- Service seam: `PermissionPolicy.effective(Role, Map<Permission, OverrideEffect>)`, `WorkspaceAccess.require(userId, workspaceId, permission)` trả membership hoặc từ chối; không dùng hasRole("ADMIN") toàn cục thay workspace check.

## Frontend

- Public `/login`, `/register`; authenticated chưa có workspace chỉ vào `/workspace/new`; có workspace vào shell hiện tại và `/workspace/settings`. Redirect sau login về `/` hoặc `/workspace/new`, không nhận URL ngoài app.
- AuthProvider state loading/anonymous/authenticated/unavailable. Bootstrap GET me, rồi chỉ GET workspace details nếu có workspace.read; network/5xx giữ trạng thái lỗi có retry, không redirect như 401. Logout xóa state và cache/view key thuộc user/workspace, không clear toàn bộ localStorage.
- Form register → thông báo tạo thành công và về login. Tạo workspace → cập nhật me/context rồi mở shell. Settings hiển thị name/description/role/pipeline pending; edit chỉ khi workspace.update, thiếu read không mở trang.
- Menu BR yêu cầu analytics.read; trang quản lý hiển thị khi có quyền đọc danh mục. Chưa có evidence drawer, thao tác dictionary hay UI permission editor. Header có tên workspace khi có workspace.read (nếu không chỉ nhãn Workspace), role và logout; không có chuyển workspace/mời thành viên.
- Workspace pending chỉ báo “Chưa kết nối nguồn dữ liệu”, không chặn việc xem placeholder. Không gán số liệu, tín hiệu đã collect hoặc config đã áp dụng.
- API client dùng cookie same-origin, memory CSRF, typed errors. AuthProvider bao luồng API account/workspace và xử lý 401; refresh thông tin quyền khi thao tác bị FORBIDDEN, không tự retry write.

## Dependency và test Docker

Thêm starter-security, starter-validation, starter-jdbc, postgresql, spring-session-jdbc, flyway-core, flyway-database-postgresql và test spring-security-test, version theo BOM hiện có. FE dùng native form/React state, không thêm dependency.

Test BE chuyển sang chạy `mvn verify` trong container có PostgreSQL test, không giả bằng H2. Docker target test build/compile source; command test chạy qua Compose standalone mới. Dockerfile giữ Maven dependency cache vào test image để hạn chế tải lại. README phải nói rõ build test image không phải đã chạy test. FE test target vẫn chạy lint/typecheck/Vitest/build như feature 01.

## Nguồn kỹ thuật

- [Security 6.5 session](https://docs.spring.io/spring-security/reference/6.5/servlet/authentication/session-management.html): custom login cần strategy/persist context.
- [Security 6.5 CSRF](https://docs.spring.io/spring-security/reference/6.5/servlet/exploits/csrf.html): token/session lifecycle.
- [Session JDBC 3.5](https://docs.spring.io/spring-session/reference/3.5/configuration/jdbc.html): persistence/schema PostgreSQL.
- [Boot 3.5 initialization](https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html): một cơ chế migration cho app.

## Quy ước source đã duyệt bổ sung

Theo [prompt cấu trúc](../../prompts/springboot_react_typescript_dashboard_structure.md): BE package by feature dưới modules (controller/service/repository/dto), security, common; FE app/features/lib/shared/styles. Chỉ tạo layer có code. Giữ JDBC/session và dependency hiện tại; không tự thêm JWT/JPA/Zustand/TanStack. Minor deviations còn lại đã ghi progress để simplify sau khi anh duyệt.
