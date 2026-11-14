"""Typer CLI for the BlueskyPulse counter service."""

from __future__ import annotations

import json
import logging
import sys
from typing import Annotated

import structlog
import typer

from bluesky_counter.clickhouse import ClickHouseClient
from bluesky_counter.config import MODULE_ROOT, Settings
from bluesky_counter.consumer import CounterConsumer

app = typer.Typer(name="bluesky-counter", no_args_is_help=True)


def _configure_logging(level: str) -> None:
    logging.basicConfig(level=getattr(logging, level.upper(), logging.INFO))


@app.command("init-clickhouse")
def init_clickhouse(
    log_level: Annotated[str, typer.Option(envvar="LOG_LEVEL")] = "INFO",
) -> None:
    """Apply counter ClickHouse migrations (counter_counts table)."""
    _configure_logging(log_level)
    settings = Settings()
    client = ClickHouseClient(settings)
    migrations_dir = MODULE_ROOT / "migrations"
    applied = client.apply_migrations(migrations_dir)
    print(json.dumps({"database": settings.clickhouse_database, "migrations": applied}))


@app.command("run")
def run_counter(
    log_level: Annotated[str, typer.Option(envvar="LOG_LEVEL")] = "INFO",
) -> None:
    """Consume the raw live topic and write counter_counts to ClickHouse."""
    _configure_logging(log_level)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.dev.ConsoleRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            getattr(logging, log_level.upper(), logging.INFO)
        ),
    )
    settings = Settings()
    try:
        CounterConsumer(settings).run()
    except KeyboardInterrupt:
        sys.exit(0)