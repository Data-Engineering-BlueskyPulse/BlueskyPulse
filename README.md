# BlueskyPulse

BlueskyPulse is a data engineering project for collecting Bluesky events, normalizing them, building analytical rollups, and serving business requirements BR1-BR6.

## Repository layout

- `docs/` - design documents for the data plane and business requirements.
- `infra/` - local infrastructure for Kafka, ClickHouse, PostgreSQL, Hazelcast, and Spark.
- `collector/` - Python Jetstream ingestion and sample backfill.
- `processing/` - PySpark streams, raw Bronze Parquet, Hazelcast/AppView enrichment, and ClickHouse loading.
- `clickhouse/` - numbered DDL migrations and BR1-BR6 materialized views.
- `backend/` - Spring Boot API, alert worker, and PostgreSQL schema.
- `dashboard/` - frontend application.
- `contracts/` - shared normalized-record schemas and examples.

## Current status

The collector/processing data path and ClickHouse rollups/queries are implemented alongside the design documents. Processing uses Spark for raw Kafka and an enriched-interaction Kafka sink, Hazelcast for post metadata, and an in-memory AppView miss buffer. AppView and final publish/interaction-insert failures follow the documented demo drop policy; Kafka publishing uses configurable native retries. Backend API/UI remain separate work. See [runtime verification and limits](processing/README.md).

## Shared environment configuration

Use only the repository-root `.env`, copied from [.env.example](.env.example) if missing. Collector and processing use the same Kafka and ClickHouse variable names; processing-only options retain the `PROCESSING_` prefix.

Run Compose from the repository root with an explicit interpolation file:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d processing
```

Compose injects only each service's `environment` mapping; it does not mount the root `.env` into containers. Host commands read the same root file. See [the host/Docker variable mapping](infra/README.md#b-build-và-chuẩn-bị) for endpoint differences.

## Design references

Read the documents in `docs/` in order: overview, ingestion, processing, and serving.
