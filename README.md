# BlueskyPulse

BlueskyPulse is a data engineering project for collecting Bluesky events, normalizing them, building analytical rollups, and serving business requirements BR1-BR6.

## Repository layout

- `docs/` - design documents for the data plane and business requirements.
- `infra/` - local infrastructure for Kafka, ClickHouse, PostgreSQL, and Spark, plus the raw topic backup to MinIO (see [infra/README.md](infra/README.md)).
- `collector/` - Python Jetstream and AppView ingestion.
- `processing/` - PySpark normalization and loading to Parquet and ClickHouse.
- `clickhouse/` - numbered DDL migrations and BR1-BR6 materialized views.
- `backend/` - Spring Boot API, alert worker, and PostgreSQL schema.
- `dashboard/` - frontend application.
- `contracts/` - shared normalized-record schemas and examples.

## Current status

This repository contains the initial project structure and design artifacts. Runtime services and production deployment configuration are not implemented yet.

## Design references

Read the documents in `docs/` in order: overview, ingestion, processing, and serving.
