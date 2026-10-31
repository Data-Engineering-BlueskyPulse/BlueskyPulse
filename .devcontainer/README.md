# Tài Liệu Thiết Kế BlueskyPulse — Workspace Dev Container

**Phiên bản:** 1.0.0

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Phạm vi hiện tại](#a-phạm-vi-hiện-tại)
- [B. Cấu trúc môi trường](#b-cấu-trúc-môi-trường)
- [C. Mở workspace và chạy processing](#c-mở-workspace-và-chạy-processing)
- [D. Bổ sung module về sau](#d-bổ-sung-module-về-sau)
- [E. Kiểm chứng và giới hạn](#e-kiểm-chứng-và-giới-hạn)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-10-31 | Nhóm BlueskyPulse | Tách service workspace khỏi processing runtime; dùng Dockerfile development riêng, giữ công cụ hiện có và mô tả cách mở rộng từng module. |

## A. Phạm vi hiện tại

Dev Container là nơi làm việc chung cho toàn bộ repository: `collector`, `processing`, `backend`, `dashboard`, tài liệu và hạ tầng. Service `workspace` giữ môi trường Linux hoạt động để dùng terminal, sửa code, test và debug; không tự chạy job ứng dụng.

Theo phạm vi đã thống nhất, image hiện chỉ chuẩn bị Python 3.15, Java 25 runtime, Git và dependency Python đã khóa/audit của processing. Collector chưa được cài dependency trong environment này. Backend/dashboard hiện mới có mô tả, chưa chọn hay cài thêm build tool cho các module đó.

Vì vậy, mở được source collector trong workspace chưa có nghĩa đã chạy được collector. Bước tiếp theo cho demo collector → Kafka → processing là khóa/audit dependency collector, tích hợp environment của module đó và chuẩn bị PostgreSQL/migration. Thực hiện bước này riêng khi được yêu cầu; chưa chạy demo hoặc ghi dữ liệu thật trong bước thiết kế workspace.

## B. Cấu trúc môi trường

| File | Trách nhiệm |
|---|---|
| [devcontainer.json](devcontainer.json) | Chọn service `workspace`, thư mục repository, user `vscode`, interpreter, extension Python và editable install hiện có. |
| [Dockerfile](Dockerfile) | Công cụ của môi trường phát triển chung; không dùng Dockerfile của một application làm nền cho workspace. |
| [Dockerfile.dockerignore](Dockerfile.dockerignore) | Giới hạn build context vào Dockerfile và lockfile Python cần thiết; source, secret, dữ liệu và cache không được copy vào image. |
| [docker-compose.yml](docker-compose.yml) | Thêm workspace vào Compose project `infra`; định nghĩa mount, environment và dependency hạ tầng hiện tại. |
| [infra/docker-compose.yml](../infra/docker-compose.yml) | Kafka, PostgreSQL, ClickHouse, Kafka UI và service processing standalone. |
| [.vscode/tasks.json](../.vscode/tasks.json), [.vscode/launch.json](../.vscode/launch.json) | Task/test/debug theo từng module; hiện mới có cấu hình cho processing. |

Source bind mount ở `/workspaces/BlueskyPulse`; sửa file tại đây cập nhật cùng file trên host. Python environment nằm tại `/app/.venv`, ngoài source mount và thuộc user `vscode` UID/GID `10001`. Environment này có thể được build lại từ lockfile, không dùng `.venv` Windows.

Data và checkpoint processing vẫn bind tại `/app/processing/data`; cache tại `/app/processing/.cache/container`, giữ cùng đường dẫn với job standalone. Những thư mục tương ứng trên host là `processing/data` và `processing/.cache`.

Hiện workspace phụ thuộc Kafka/topic initializer để giữ workflow processing đang có. PostgreSQL, ClickHouse và Kafka UI có trong Compose cơ sở và được bật riêng khi module cần dùng. Chưa mount Docker socket hoặc cài Docker CLI trong workspace; thao tác quản lý hạ tầng chạy từ host.

Service processing standalone vẫn có image và Dockerfile riêng. Thay công cụ workspace không yêu cầu sửa image chạy application. Không chạy hai instance processing trên cùng output/checkpoint.

## C. Mở workspace và chạy processing

Người dùng bật Docker Desktop Linux containers, cài extension Dev Containers và mở repository root trong VS Code. Chọn **Dev Containers: Rebuild and Reopen in Container** để áp dụng cấu trúc mới. Build và khởi động do người dùng thực hiện.

Container cũ của cấu hình trước thuộc service `processing`; dừng job cũ từ host trước khi mở workspace mới nếu đang dùng cùng checkpoint:

```powershell
docker compose -f infra/docker-compose.yml stop processing
```

VS Code vào service `workspace` và mở terminal tại repository root. `postCreateCommand` chỉ cài editable source processing, không tự cài module khác hay chạy migration/job.

```bash
which python
java -version
cd processing
python -m bluesky_processing config
python -m bluesky_processing prepare-kafka
python -m pytest tests -q -p no:cacheprovider
PROCESSING_SPARK_TESTS=1 python -m pytest tests -q -p no:cacheprovider
```

Interpreter phải là `/app/.venv/bin/python`. Sau khi chuẩn bị connector, dùng lệnh `stream-bronze`, `inspect-bronze` hoặc cấu hình F5 ở [hướng dẫn processing](../processing/README.md#g-phát-triển-bằng-vs-code-dev-container).

Từ host, có thể mở terminal trong workspace đang chạy bằng:

```powershell
docker compose -f infra/docker-compose.yml -f .devcontainer/docker-compose.yml exec workspace bash
```

`shutdownAction: none` giữ workspace/hạ tầng khi đóng VS Code. Dừng riêng workspace từ host khi không cần dùng:

```powershell
docker compose -f infra/docker-compose.yml -f .devcontainer/docker-compose.yml stop workspace
```

## D. Bổ sung module về sau

Mỗi lần bổ sung một module, thống nhất công cụ trước rồi mới sửa cấu hình. Không cài sẵn toàn bộ stack dự kiến.

1. Chọn phiên bản runtime/build tool của module, kiểm tra nguồn chính thức và dependency. Với Python, tạo/cập nhật lockfile có hash và audit trước khi cài.
2. Thêm công cụ hệ thống cần dùng vào workspace Dockerfile; thêm bước cài dependency/module vào lifecycle sau khi đã chốt cách quản lý environment. Có thể dùng environment riêng khi các module cần dependency khác nhau.
3. Thêm task, cấu hình debug hoặc Test Explorer của module. Các task dùng đường dẫn/cwd của module tương ứng.
4. Thêm địa chỉ kết nối, dependency hạ tầng và port forwarding khi module thực sự cần; không tự chạy application từ lifecycle mở workspace.
5. Rebuild và kiểm chứng module mới, giữ workflow module đã có hoạt động.

| Module | Phần còn chờ thống nhất/triển khai |
|---|---|
| Collector | Lock/audit dependency, environment Python, PostgreSQL và lệnh migrate/job/worker cho demo realtime create-only. |
| Backend | JDK và công cụ build phù hợp với code backend; Java runtime hiện có chưa bao gồm Java compiler. |
| Dashboard | Runtime JavaScript, package manager, dependency và lệnh dev/build/test khi chọn stack frontend. |

Không cần tạo Dev Container mới cho mỗi module. Service `workspace` và đường dẫn repository giữ nguyên; image phát triển được mở rộng theo nhu cầu đã được xác nhận. Các image application vẫn được quản lý riêng theo module.

## E. Kiểm chứng và giới hạn

Đã kiểm tra JSON, Compose cơ sở và Compose ghép, đường dẫn build/mount, interpreter trong task/debug và liên kết tài liệu. Chưa build image, mở VS Code trong container hoặc chạy luồng end-to-end. Không thay đổi dependency Python, không cài công cụ backend/frontend và không chạy container trong bước này.
