"""Prepare and verify a fixed Kafka connector classpath without Maven resolution."""

import hashlib
import importlib.metadata
import importlib.util
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from bluesky_processing.config import MODULE_ROOT, Settings

LOCK_PATH = MODULE_ROOT / "kafka-jars.lock"
OSV_URL = "https://api.osv.dev/v1/querybatch"


def file_hash(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load_lock() -> dict:
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    if importlib.metadata.version("pyspark") != lock["spark_version"]:
        raise RuntimeError("Installed PySpark does not match kafka-jars.lock")
    return lock


def bundled_jar_dir() -> Path:
    spec = importlib.util.find_spec("pyspark")
    if spec is None or spec.origin is None:
        raise RuntimeError("PySpark must be installed before preparing the Kafka connector")
    return Path(spec.origin).parent / "jars"


def verify_jar(path: Path, artifact: dict) -> None:
    if not path.is_file() or file_hash(path) != artifact["sha256"]:
        raise RuntimeError(f"Missing or mismatched JAR: {artifact['file']}; run prepare-kafka")


def verify_classpath(settings: Settings, lock: dict) -> list[Path]:
    for artifact in lock["provided_by_pyspark"]:
        verify_jar(bundled_jar_dir() / artifact["file"], artifact)
    paths = []
    for artifact in lock["artifacts"]:
        path = settings.cache_dir / "kafka-jars" / artifact["file"]
        verify_jar(path, artifact)
        paths.append(path)
    return paths


def verified_kafka_jars(settings: Settings) -> list[Path]:
    lock = load_lock()
    report_path = settings.cache_dir / "kafka-jars" / "audit.json"
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError("Kafka connector is not prepared; run prepare-kafka first") from exc
    if report.get("status") != "no-known-new-findings" or report.get("lock_sha256") != file_hash(LOCK_PATH):
        raise RuntimeError("Kafka connector audit failed or lock changed; run prepare-kafka")
    return verify_classpath(settings, lock)


def prepare_kafka(settings: Settings) -> dict:
    """Download data only, verify hashes and fail closed on new advisories/errors."""
    directory = settings.cache_dir / "kafka-jars"
    directory.mkdir(parents=True, exist_ok=True)
    report = {
        "checked_at_utc": datetime.now(timezone.utc).isoformat(),
        "lock_sha256": file_hash(LOCK_PATH),
        "advisory_source": OSV_URL,
        "status": "error",
        "limitations": (
            "Known-advisory screening, not a malware or exploitability guarantee. "
            "Reused PySpark JARs retain the separate local-demo decision and Spark archive audit; "
            "this report does not rescan their shaded components."
        ),
    }
    try:
        lock = load_lock()
        for artifact in lock["artifacts"]:
            target = directory / artifact["file"]
            if target.is_file() and file_hash(target) == artifact["sha256"]:
                continue
            request = urllib.request.Request(artifact["url"], headers={"User-Agent": "BlueskyPulse/1"})
            with urllib.request.urlopen(request, timeout=45) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != artifact["sha256"]:
                raise RuntimeError(f"Downloaded hash mismatch: {artifact['file']}")
            temporary = target.with_suffix(".jar.part")
            temporary.write_bytes(data)
            temporary.replace(target)
        verify_classpath(settings, lock)
        artifacts = lock["artifacts"] + lock["provided_by_pyspark"]
        request = urllib.request.Request(
            OSV_URL,
            data=json.dumps({"queries": [
                {"package": {"ecosystem": "Maven", "name": artifact["name"]}, "version": artifact["version"]}
                for artifact in artifacts
            ]}).encode("utf-8"),
            headers={"Content-Type": "application/json", "User-Agent": "BlueskyPulse/1"},
        )
        with urllib.request.urlopen(request, timeout=45) as response:
            results = json.load(response)["results"]
        checks = []
        for artifact, result in zip(artifacts, results, strict=True):
            if not isinstance(result, dict) or "error" in result:
                raise RuntimeError("OSV returned an invalid or failed dependency result")
            checks.append({
                **artifact,
                "source": "added" if artifact in lock["artifacts"] else "pyspark",
                "advisories": sorted({entry["id"] for entry in result.get("vulns", [])}),
            })
        report["artifacts"] = checks
        report["status"] = (
            "blocked" if any(item["advisories"] for item in checks if item["source"] == "added")
            else "no-known-new-findings"
        )
    except Exception as exc:
        report["error"] = str(exc)
    temporary = directory / "audit.json.part"
    temporary.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    temporary.replace(directory / "audit.json")
    if report["status"] != "no-known-new-findings":
        raise RuntimeError(f"Kafka connector preparation failed; inspect {directory / 'audit.json'}")
    return report
