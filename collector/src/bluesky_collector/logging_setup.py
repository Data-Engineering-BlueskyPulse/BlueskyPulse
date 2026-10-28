"""Configure structlog with a consistent JSON-or-dev renderer."""
from __future__ import annotations

import logging
import sys

import structlog


def configure_logging(log_level: str = "INFO") -> None:
    """Call once at process start (CLI entry-point)."""
    level = getattr(logging, log_level.upper(), logging.INFO)

    # Use the stdlib logger factory so processors such as add_logger_name
    # can read logger.name. PrintLogger has no name attribute.
    is_tty = sys.stdout.isatty()

    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.filter_by_level,
            structlog.stdlib.add_logger_name,
            structlog.stdlib.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.dev.ConsoleRenderer() if is_tty
            else structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.stdlib.BoundLogger,
        context_class=dict,
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=True,
    )

    # Also configure stdlib logging so third-party libraries (httpx, etc.) use it.
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=level,
    )
