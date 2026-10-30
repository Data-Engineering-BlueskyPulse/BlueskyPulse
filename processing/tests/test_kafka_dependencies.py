"""A stale, failed or altered connector preparation must never enable execution."""

import hashlib
import io
import json
from unittest.mock import patch

import pytest

from bluesky_processing.config import Settings
from bluesky_processing import kafka_dependencies as deps


@pytest.fixture
def locked_connector(tmp_path, monkeypatch):
    content = b"test-jar-bytes"
    artifact = {"name": "example:connector", "version": "1", "file": "connector.jar",
                "sha256": hashlib.sha256(content).hexdigest(), "url": "https://example.invalid/connector.jar"}
    lock = {"spark_version": "4.2.1", "artifacts": [artifact], "provided_by_pyspark": []}
    path = tmp_path / "kafka.lock"
    path.write_text(json.dumps(lock))
    monkeypatch.setattr(deps, "LOCK_PATH", path)
    monkeypatch.setattr(deps, "load_lock", lambda: lock)
    settings = Settings(_env_file=None, cache_dir=tmp_path / "cache")
    directory = settings.cache_dir / "kafka-jars"
    directory.mkdir(parents=True)
    (directory / artifact["file"]).write_bytes(content)
    return settings, lock


def test_verified_classpath_rejects_missing_audit_and_modified_jar(locked_connector):
    settings, lock = locked_connector
    with pytest.raises(RuntimeError, match="not prepared"):
        deps.verified_kafka_jars(settings)
    report = settings.cache_dir / "kafka-jars" / "audit.json"
    report.write_text(json.dumps({"status": "no-known-new-findings", "lock_sha256": deps.file_hash(deps.LOCK_PATH)}))
    paths = deps.verified_kafka_jars(settings)
    paths[0].write_bytes(b"tampered")
    with pytest.raises(RuntimeError, match="mismatched JAR"):
        deps.verified_kafka_jars(settings)


@pytest.mark.parametrize("response", [
    {"results": [{"vulns": [{"id": "TEST-advisory"}]}]},
    {"results": []}, {"results": [{"error": "lookup failed"}]},
])
def test_advisory_or_incomplete_lookup_blocks_connector(locked_connector, response):
    settings, _ = locked_connector
    with patch.object(deps.urllib.request, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())):
        with pytest.raises(RuntimeError, match="preparation failed"):
            deps.prepare_kafka(settings)
    with pytest.raises(RuntimeError, match="audit failed"):
        deps.verified_kafka_jars(settings)


def test_network_failure_invalidates_previous_passing_audit(locked_connector):
    settings, _ = locked_connector
    report = settings.cache_dir / "kafka-jars" / "audit.json"
    report.write_text(json.dumps({"status": "no-known-new-findings", "lock_sha256": deps.file_hash(deps.LOCK_PATH)}))
    with patch.object(deps.urllib.request, "urlopen", side_effect=OSError("offline")):
        with pytest.raises(RuntimeError, match="preparation failed"):
            deps.prepare_kafka(settings)
    assert json.loads(report.read_text())["status"] == "error"
    with pytest.raises(RuntimeError, match="audit failed"):
        deps.verified_kafka_jars(settings)


def test_download_hash_mismatch_does_not_install_jar(locked_connector):
    settings, lock = locked_connector
    target = settings.cache_dir / "kafka-jars" / lock["artifacts"][0]["file"]
    target.unlink()
    with patch.object(deps.urllib.request, "urlopen", return_value=io.BytesIO(b"unexpected")):
        with pytest.raises(RuntimeError, match="preparation failed"):
            deps.prepare_kafka(settings)
    assert not target.exists()


def test_lock_change_invalidates_previous_audit(locked_connector):
    settings, _ = locked_connector
    report = settings.cache_dir / "kafka-jars" / "audit.json"
    report.write_text(json.dumps({"status": "no-known-new-findings", "lock_sha256": deps.file_hash(deps.LOCK_PATH)}))
    deps.LOCK_PATH.write_text(deps.LOCK_PATH.read_text() + "\n")
    with pytest.raises(RuntimeError, match="lock changed"):
        deps.verified_kafka_jars(settings)
