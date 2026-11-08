# Feature delivery — mốc 1

Nguồn phạm vi: [roadmap](../backend_dashboard_milestone1_plan_vi.md).

## Quy trình đã chốt với anh

Mỗi feature có folder riêng trong `docs/features/`, chứa idea, requirements, contract, plan theo service và progress.

**plan code → implement → simplify → test → commit**. Sau mỗi khâu phải dừng, báo đầu ra và hỏi anh quyết định bước tiếp theo. Không tự commit/push/tạo PR hoặc chuyển sang feature tiếp theo. Approval một khâu không phải approval cho tất cả các khâu.

Tham chiếu [P2](../prompts/P2-plan.md), [P4](../prompts/P4-implement.md), [P5](../prompts/P5-simplify.md), [P3](../prompts/P3-test.md). Quy trình rút gọn và đường dẫn ở đây được ưu tiên hơn thứ tự, giới hạn đọc file và lệnh tự commit/handoff trong template cũ. Chỉ thêm dependency đã ghi trong plan được duyệt. Test là khâu nghiệm thu sau simplify; implement có thể chạy build/kiểm tra mục tiêu để phát hiện lỗi, nhưng không được báo test hoàn tất hoặc tự chuyển khâu. Khâu simplify chỉ sửa diff của feature, không hoàn tác thay đổi có sẵn.

Tại khâu commit: chỉ stage file của feature đã review, ghi kết quả test thực chạy/skip; không gộp thay đổi local có sẵn. Chưa push hoặc mở PR trừ khi có chỉ dẫn tương ứng. Làm trực tiếp trên một nhánh `App_Implement`, commit nối tiếp theo feature/khâu đã duyệt. Không tạo nhánh feature, stacked PR hoặc merge commit riêng cho mỗi feature.

## Thứ tự feature

| Thứ tự | Feature | Trạng thái |
|---|---|---|
| 01 | [Nền tảng BE/FE và Docker](01-app-foundation/0-idea.md) | Đã commit `3d0999a`, fast-forward vào App_Implement |
| 02 | [Tài khoản, workspace và nền phân quyền](02-account-workspace/0-idea.md) | Đã commit `fdc04c0` trên App_Implement |
| 03 | [Meta, fixture và BR1](03-br1-analytics/0-idea.md) | Anh đã duyệt commit sau simplify/dark UI; chuyển tối ưu Docker |
| 04 | Onboarding và quản lý cấu hình | Chưa lập plan chi tiết |
| 05–08 | BR2, BR3, BR4, BR6 — từng feature riêng | Chưa lập plan chi tiết |
| 09 | BR5 trạng thái chưa khả dụng và Tổng quan | Chưa lập plan chi tiết |
| 10 | CI và nghiệm thu Docker toàn ứng dụng | Chưa lập plan chi tiết |

Chỉ tạo folder/tài liệu chi tiết khi bắt đầu feature để không cố định contract quá sớm. Các kiểm thử và hướng dẫn riêng từng feature vẫn làm ngay trong feature đó; feature 10 kiểm tra toàn bộ ứng dụng.


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

Feature 03 đã commit `1edc24b` (sau simplify/dark UI).

[Split runtime](03b-split-runtime/plan.md), [verification](03b-split-runtime/verification.md): project bluesky gồm FE/BE/PG riêng, project infra giữ data stores và tools. Root compose up chạy app; ./infra/up.sh chạy cảhai nhóm. Bản [03a monolith](03a-modular-runtime/plan.md) là lịch sử đã được thay thế theo yêu cầu tách log. Chưa commit runtime mới.

Quy ước tài liệu theo yêu cầu của anh: giữ nguyên nội dung cũ trong tài liệu dùng chung hoặc của người khác; cập nhật mới thêm ở cuối file. Tài liệu feature mới tiếp tục đặt trong folder riêng.

## Bổ sung tiến độ — feature04

Runtime tách FE/BE/DB, format/English UI và clean-code đã commit `9c8895f`. Feature tiếp theo là [04 — Onboarding và quản lý cấu hình](04-onboarding-configuration/0-idea.md); đã lập requirements, contract và plan BE/FE/infra, chờ anh duyệt. Đề xuất quản lý cấu hình nháp theo workspace vì dictionary pipeline hiện chưa có tenant scope; chưa triển khai code. Ngôn ngữ mặc định app từ đây là English.

### Feature04 — phạm vi đã chốt và bắt đầu implement

Shared analytics catalogue + onboarding/viewing preferences riêng theo user/workspace; không pipeline riêng, không draft-configuration CRUD. Plan được anh duyệt sau trao đổi: [2-plan-preferences](04-onboarding-configuration/2-plan-preferences.md). Đang implement; chưa simplify/test nghiệm thu/commit.

### Feature04 — simplify complete

Preferences implementation đã simplify/clean-code review;47 kiểm tra hiện có và preview mục tiêu pass, không sửa test/E2E trong khâu này. [Báo cáo](04-onboarding-configuration/5-simplify.md). Chờ anh duyệt sang test nghiệm thu; chưa commit.

### Feature04 — test acceptance complete

48 frontend tests + format/lint/typecheck/build pass. E2E hai tài khoản, lỗi storage/catalogue và hồi quy restart BE/DB outage/session recovery pass. [Báo cáo nghiệm thu](04-onboarding-configuration/4-verification.md). Chưa commit, chờ anh duyệt; app chính chưa redeploy.

### Feature04 — review/fix complete, 08/11/2026

Review Standards/Spec đã xử lý4 concern (P1/P2/P3);54 frontend tests + format/lint/typecheck/build và3 suite E2E pass. [Review report](04-onboarding-configuration/6-code-review-2026-11-08.md). Chưa commit hoặc redeploy app chính.

### Dashboard naming theo tư duy app

Source hiện tại dùng `features/topics`, `TopicActivityPage`, `PostVolumeChart/Table/Filters`, `TopicMetrics`, `TopicRankingList`, `PostEvidenceDrawer`; shared chart/metric ở `components/charts` và `components/data-display`. Không đặt tên feature/component theo BR; BR chỉ là đối chiếu contract/backend/tài liệu. [Mapping và kiểm chứng](04-onboarding-configuration/7-dashboard-app-structure.md).57 tests +3 suite E2E pass; chưa commit.

### Feature04 committed; Feature05 plan drafted

Feature04 và cấu trúc dashboard theo product đã commit `f03e53a` trên App_Implement; kiểm tra trước commit57 tests + format/lint/typecheck/build pass,3 suite E2E đã pass trên source đã duyệt. Feature tiếp theo: [05 — Watchlist analytics](05-watchlist-analytics/0-idea.md), API/FE count mentions + bar chart/table/evidence; chưa implement. Tài liệu feature mới tiếp tục lưu local theo ignore docs/features hiện có, không force-add.

### Feature05 — source implemented, container verification pending

Watchlist analytics BE/FE source đã có; FE67 tests + format/lint/typecheck/build pass. BE33 H2 checks ban đầu pass; rerun có thêm query cases và browser preview đang chờ Docker Engine (socket health/version timeout dù OrbStack Running). Không tự restart VM/data services. [Progress](05-watchlist-analytics/4-implementation-checks.md). Chưa chốt implement/simplify/test/commit.


### Feature05 — implement verified; awaiting simplify approval

Docker đã phản hồi sau yêu cầu phục hồi service. BE Spotless +35 H2 tests pass; FE67 tests + format/lint/typecheck/build pass. Preview trên FE/BE/PostgreSQL test runtime pass, ảnh desktop/mobile đã kiểm tra; test runtime đã dọn, giữ nguyên app/infra và volume dữ liệu. [Kết quả implement](05-watchlist-analytics/4-implementation-checks.md). Chờ anh duyệt simplify; chưa commit hoặc deploy app chính.


### 2026-11-08 — Feature 05 simplify

Completed the approved clean-code pass for watchlist analytics; details in `05-watchlist-analytics/5-simplify.md`. Backend: 35 tests + Spotless passed. Dashboard: 70 tests + Prettier/ESLint/typecheck/build passed. Awaiting approval for TEST, including refreshed browser acceptance. No commit or runtime deployment.


### 2026-11-08 — Feature 05 TEST passed

See `05-watchlist-analytics/4-verification.md`: backend 35 tests against PostgreSQL; frontend 70 tests + format/lint/typecheck/build; watchlist and preferences/account/topic browser acceptance passed. Guarded test-only service/DB operations recovered and temporary runtime was cleaned. Awaiting commit approval; no main runtime deployment.


### 2026-11-08 — Feature 05 commit approved

User approved the Feature 05 commit after TEST. Final pre-commit verification: backend Spotless + 35 H2 tests; dashboard 70 tests + Prettier/ESLint/typecheck/build; all passed. PostgreSQL and browser acceptance evidence is recorded above. Next task is a cross-feature naming/clean-code/format audit, separate from Feature 05.


### 2026-11-08 — Feature 05 committed; cross-feature app audit

Feature 05 committed as `6cbbe4a` on `App_Implement`. Subsequent naming/readability cleanup and a topic display-timezone correction are separate working-tree changes. Review scope, fixed finding, two deferred P3 improvements and verification are recorded in `app-code-audit-2026-11-08.md`. Feature docs remain local under the existing ignore policy.


### 2026-11-08 — App audit cleanup commit approved

User approved a separate cleanup commit after Feature 05. Fresh pre-commit checks passed: backend Spotless + 35 H2 tests; frontend 71 tests + format/lint/typecheck/build. PostgreSQL and browser regressions passed during audit. Next plan follows the roadmap: Feature 06 — Top posts, fixture/live-unavailable scope; implementation requires separate approval.
