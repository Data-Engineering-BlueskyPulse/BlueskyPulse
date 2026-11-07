# BlueskyPulse

BlueskyPulse is a data engineering project for collecting Bluesky events, normalizing them, building analytical rollups, and serving business requirements BR1-BR6.

## Repository layout

- `docs/` - design documents for the data plane and business requirements.
- `infra/` - local infrastructure for Kafka, ClickHouse, PostgreSQL, and Spark.
- `collector/` - Python Jetstream and AppView ingestion.
- `processing/` - PySpark normalization and loading to Parquet and ClickHouse.
- `clickhouse/` - numbered DDL migrations and BR1-BR6 materialized views.
- `backend/` - Spring Boot API, alert worker, and PostgreSQL schema.
- `dashboard/` - frontend application.
- `contracts/` - shared normalized-record schemas and examples.

## Current status

This repository contains the initial project structure and design artifacts. Runtime services and production deployment configuration are not implemented yet.

## Shared environment configuration

Use only the repository-root `.env`, copied from [.env.example](.env.example) if missing. Collector and processing use the same Kafka and ClickHouse variable names; processing-only options retain the `PROCESSING_` prefix.

Run Compose from the repository root with an explicit interpolation file:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d processing
```

Compose injects only each service's `environment` mapping; it does not mount the root `.env` into containers. Host commands read the same root file. See [the host/Docker variable mapping](infra/README.md#b-build-và-chuẩn-bị) for endpoint differences.

## Design references

Read the documents in `docs/` in order: overview, ingestion, processing, and serving.


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

### Run and trace

Create .env from .env.example only if missing. From root:

```sh
docker compose up -d --build --wait
```

This starts project **bluesky** with three containers: frontend (http://localhost:3000), backend (internal8080), db (PostgreSQL, no host DB port). View each log independently:

```sh
docker compose logs -f frontend
docker compose logs -f backend
docker compose logs -f db
```

To start both app and the preserved data infrastructure in their own groups with one command:

```sh
./infra/up.sh
```

Project **infra** contains Kafka, ClickHouse, pipeline PostgreSQL and optional collector/processing/Kafka UI tools. Kafka UI: http://localhost:8080; ClickHouse HTTP: http://localhost:8123. The tooling containers are shells (sleep infinity), not automatically active collectors/streams. No replay/backfill is performed by startup.

The dashboard currently shows marked BR1 fixture data. It does not yet read the shared live ClickHouse source. Data-source isolation/live integration remains the next data milestone.

See [runtime/flow/log guide](infra/README.md), [latest split verification](docs/features/03b-split-runtime/verification.md), backend/ and dashboard/. Prior single-container/H2 documentation is superseded by this split runtime. Existing H2 backups/volumes and infra checkpoints are preserved.
