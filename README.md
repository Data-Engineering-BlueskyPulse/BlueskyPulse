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
