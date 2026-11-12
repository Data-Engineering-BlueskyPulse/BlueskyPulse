"""
Typer-based CLI for BlueskyPulse collector.

Commands
--------
db migrate                   – apply pending SQL migrations
job create-backfill          – create a backfill job
job create-realtime          – create a realtime job
job list                     – list jobs
job show <id>                – show job details + tasks
job pause <id>               – request pause
job resume <id>              – request resume
job cancel <id>              – request cancellation
job retry <id>               – reset failed tasks and resume
worker run                   – start collector worker(s)
jss inspect <file>           – decode a .jss segment or raw block frame
"""
from __future__ import annotations

import asyncio
import json
import signal
from pathlib import Path
from typing import Annotated, Optional

import typer

from bluesky_collector.config import Settings, settings
from bluesky_collector.logging_setup import configure_logging

app = typer.Typer(name="bluesky-collector", no_args_is_help=True)
db_app = typer.Typer(no_args_is_help=True)
job_app = typer.Typer(no_args_is_help=True)
worker_app = typer.Typer(no_args_is_help=True)
app.add_typer(db_app, name="db")
app.add_typer(job_app, name="job")
app.add_typer(worker_app, name="worker")


def _split_csv(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


def _validate_or_exit(params: dict) -> None:
    from bluesky_collector.jobs.params import validate_params
    try:
        validate_params(params)
    except ValueError as exc:
        raise typer.BadParameter(str(exc)) from exc


# ── db ────────────────────────────────────────────────────────────────────────

@db_app.command("migrate")
def db_migrate(
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Apply all pending SQL migrations in collector/migrations/."""
    configure_logging(settings.log_level)
    import structlog
    log = structlog.get_logger()

    from bluesky_collector.jobs.repository import run_migrations
    asyncio.run(run_migrations(dsn))
    log.info("migrations complete")


# ── job ───────────────────────────────────────────────────────────────────────

@job_app.command("create-backfill")
def job_create_backfill(
    name: Annotated[str, typer.Option(help="Human-readable name")],
    after_seq: Annotated[Optional[int], typer.Option(help="Exclusive lower bound")] = None,
    before_seq: Annotated[Optional[int], typer.Option(help="Inclusive upper bound")] = None,
    collections: Annotated[Optional[str], typer.Option(
        help="Comma-separated collection NSIDs")] = None,
    dids: Annotated[Optional[str], typer.Option(
        help="Comma-separated DID filter")] = None,
    kinds: Annotated[str, typer.Option(
        help="Comma-separated event kinds")] = "commit,sync",
    operations: Annotated[Optional[str], typer.Option(
        help="Comma-separated commit operations: create,update,delete (omit = all)")] = None,
    segments: Annotated[Optional[str], typer.Option(
        help="Comma-separated explicit segment names to skip planSnapshot")] = None,
    host: Annotated[str, typer.Option(envvar="JETSTREAM_HOST")] = settings.jetstream_host,
    topic: Annotated[str, typer.Option(envvar="KAFKA_TOPIC_BACKFILL")] = settings.kafka_topic_backfill,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Create a backfill job (planSnapshot + getSegment/getBlock flow)."""
    configure_logging(settings.log_level)
    params: dict = {
        "host": host,
        "topic": topic,
        "kinds": [k.strip() for k in kinds.split(",") if k.strip()],
    }
    if after_seq is not None:
        params["after_seq"] = after_seq
    if before_seq is not None:
        params["before_seq"] = before_seq
    if collections:
        params["collections"] = [c.strip() for c in collections.split(",") if c.strip()]
    if dids:
        params["dids"] = [d.strip() for d in dids.split(",") if d.strip()]
    if segments:
        params["segments"] = [s.strip() for s in segments.split(",") if s.strip()]
    if operations:
        params["operations"] = _split_csv(operations)
    _validate_or_exit(params)

    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        job_id = await repo.create_job(name=name, job_type="backfill", params=params)
        typer.echo(f"Created backfill job id={job_id}")
        await repo.close()
    asyncio.run(_run())


@job_app.command("create-realtime")
def job_create_realtime(
    name: Annotated[str, typer.Option(help="Human-readable name")],
    cursor: Annotated[Optional[int], typer.Option(
        help="Seq cursor to resume from (omit = live tip)")] = None,
    collections: Annotated[Optional[str], typer.Option(
        help="Comma-separated collection NSIDs")] = None,
    dids: Annotated[Optional[str], typer.Option(
        help="Comma-separated DID filter")] = None,
    kinds: Annotated[str, typer.Option(
        help="Comma-separated event kinds")] = "commit,sync",
    operations: Annotated[Optional[str], typer.Option(
        help="Comma-separated commit operations: create,update,delete (omit = all)")] = None,
    zstd: Annotated[bool, typer.Option(help="Enable zstd dict compression")] = False,
    host: Annotated[str, typer.Option(envvar="JETSTREAM_HOST")] = settings.jetstream_host,
    topic: Annotated[str, typer.Option(envvar="KAFKA_TOPIC_LIVE")] = settings.kafka_topic_live,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Create a realtime job (subscribeEvents WebSocket flow)."""
    configure_logging(settings.log_level)
    params: dict = {
        "host": host,
        "topic": topic,
        "kinds": [k.strip() for k in kinds.split(",") if k.strip()],
        "zstd": zstd,
    }
    if cursor is not None:
        params["cursor"] = cursor
    if collections:
        params["collections"] = [c.strip() for c in collections.split(",") if c.strip()]
    if dids:
        params["dids"] = [d.strip() for d in dids.split(",") if d.strip()]
    if operations:
        params["operations"] = _split_csv(operations)
    _validate_or_exit(params)

    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        job_id = await repo.create_job(name=name, job_type="realtime", params=params)
        typer.echo(f"Created realtime job id={job_id}")
        await repo.close()
    asyncio.run(_run())


@job_app.command("list")
def job_list(
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """List all jobs."""
    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        jobs = await repo.list_jobs()
        await repo.close()
        typer.echo(json.dumps(jobs, indent=2, default=str))
    asyncio.run(_run())


@job_app.command("show")
def job_show(
    job_id: int,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Show job details and tasks."""
    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        info = await repo.get_job(job_id)
        tasks = await repo.list_tasks(job_id)
        await repo.close()
        typer.echo(json.dumps({"job": info, "tasks": tasks}, indent=2, default=str))
    asyncio.run(_run())


def _set_desired(dsn: str, job_id: int, desired: str) -> None:
    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        await repo.set_desired_state(job_id, desired)
        await repo.close()
        typer.echo(f"Job {job_id} desired_state → {desired}")
    asyncio.run(_run())


@job_app.command("pause")
def job_pause(
    job_id: int,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Request a job to pause."""
    _set_desired(dsn, job_id, "paused")


@job_app.command("resume")
def job_resume(
    job_id: int,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Resume a paused or failed job."""
    _set_desired(dsn, job_id, "running")


@job_app.command("cancel")
def job_cancel(
    job_id: int,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Cancel a job."""
    _set_desired(dsn, job_id, "cancelled")


@job_app.command("retry")
def job_retry(
    job_id: int,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Reset failed tasks and resume a failed job."""
    from bluesky_collector.jobs.repository import JobRepository
    async def _run():
        repo = await JobRepository.connect(dsn)
        await repo.retry_job(job_id)
        await repo.close()
        typer.echo(f"Job {job_id} queued for retry")
    asyncio.run(_run())


# ── worker ────────────────────────────────────────────────────────────────────

@worker_app.command("run")
def worker_run(
    types: Annotated[str, typer.Option("--types", envvar="WORKER_TYPES",
                                       help="Comma-separated job types: backfill,realtime")] = settings.worker_types,
    concurrency: Annotated[int, typer.Option(envvar="WORKER_CONCURRENCY")] = settings.worker_concurrency,
    dsn: Annotated[str, typer.Option(envvar="POSTGRES_DSN")] = settings.postgres_dsn,
) -> None:
    """Start the collector worker process."""
    configure_logging(settings.log_level)
    from bluesky_collector.jobs.scheduler import Scheduler
    s = Scheduler(
        dsn=dsn,
        worker_types=[t.strip() for t in types.split(",") if t.strip()],
        concurrency=concurrency,
        cfg=settings,
    )
    async def run_worker():
        loop = asyncio.get_running_loop()
        task = asyncio.current_task()
        # Docker sends SIGTERM; turn it into task cancellation so the scheduler
        # drains its runners and Kafka publisher just as it does on Ctrl+C.
        loop.add_signal_handler(signal.SIGTERM, task.cancel)
        try:
            await s.run()
        except asyncio.CancelledError:
            pass
        finally:
            loop.remove_signal_handler(signal.SIGTERM)

    asyncio.run(run_worker())


# ── jss inspect ───────────────────────────────────────────────────────────────

@app.command("jss")
def jss_inspect(
    path: Annotated[Path, typer.Argument(help=".jss file or raw block frame")],
    info: Annotated[bool, typer.Option("--info", help="Print header only")] = False,
    limit: Annotated[Optional[int], typer.Option(help="Max events to print")] = None,
    collection: Annotated[Optional[str], typer.Option()] = None,
    kind: Annotated[Optional[str], typer.Option()] = None,
    did: Annotated[Optional[str], typer.Option()] = None,
    out: Annotated[Optional[Path], typer.Option(help="Write JSONL here")] = None,
) -> None:
    """Decode a .jss segment file or raw block frame and print events as JSONL."""
    import sys
    from bluesky_collector.jetstream.jss import JssReader

    reader = JssReader(path)
    dest = open(out, "w") if out else sys.stdout

    if info:
        hdr = reader.header()
        typer.echo(json.dumps(hdr, default=str))
        return

    n = 0
    try:
        for ev in reader.iter_events():
            if collection and ev.get("collection") != collection:
                continue
            if kind and ev.get("kind") != kind:
                continue
            if did and ev.get("did") != did:
                continue
            dest.write(json.dumps(ev, ensure_ascii=False) + "\n")
            n += 1
            if limit and n >= limit:
                break
    finally:
        if out:
            dest.close()
    typer.echo(f"[done] {n} events", err=True)


if __name__ == "__main__":
    app()
