"""Screen an official PySpark archive against PyPI and OSV without installing it.

Only archive metadata is read. Unknown JAR identities and network failures cannot
produce a passing report. This is dependency screening, not exploitability analysis.
"""

import argparse
import hashlib
import io
import json
import re
import tarfile
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path


def request_json(url: str, payload: dict | None = None) -> dict:
    request = urllib.request.Request(
        url,
        data=None if payload is None else json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "BlueskyPulse-dependency-audit/1"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def inventory_jars(archive_path: Path) -> list[dict]:
    jars = []
    with tarfile.open(archive_path, "r:gz") as archive:
        for member in archive:
            if not member.isfile() or not member.name.endswith(".jar"):
                continue
            stream = archive.extractfile(member)
            if stream is None:
                raise ValueError(f"Cannot read JAR member: {member.name}")
            with zipfile.ZipFile(io.BytesIO(stream.read())) as jar:
                coordinates = set()
                for name in jar.namelist():
                    if not (name.startswith("META-INF/maven/") and name.endswith("/pom.properties")):
                        continue
                    properties = {}
                    for line in jar.read(name).decode("utf-8").splitlines():
                        line = line.strip()
                        if line and not line.startswith(("#", "!")) and "=" in line:
                            key, value = line.split("=", 1)
                            properties[key.strip()] = value.strip()
                    if all(properties.get(key) for key in ("groupId", "artifactId", "version")):
                        coordinates.add((properties["groupId"] + ":" + properties["artifactId"], properties["version"]))
            jars.append({"file": Path(member.name).name, "coordinates": sorted(coordinates)})
    if not jars:
        raise ValueError("No JARs found; refusing to report a clean Spark runtime")
    return jars


def audit(archive_path: Path) -> dict:
    match = re.fullmatch(r"pyspark-(\d+\.\d+\.\d+)\.tar\.gz", archive_path.name)
    if match is None:
        raise ValueError("Expected an official pyspark-X.Y.Z.tar.gz archive")
    version = match.group(1)
    metadata_url = f"https://pypi.org/pypi/pyspark/{version}/json"
    metadata = request_json(metadata_url)
    with archive_path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if not any(
        entry["filename"] == archive_path.name
        and not entry.get("yanked")
        and entry["digests"]["sha256"] == digest
        for entry in metadata["urls"]
    ):
        raise ValueError("Archive hash does not match a non-yanked release on PyPI")

    jars = inventory_jars(archive_path)
    coordinates = sorted({tuple(coordinate) for jar in jars for coordinate in jar["coordinates"]})
    findings = []
    for start in range(0, len(coordinates), 100):
        batch = coordinates[start : start + 100]
        response = request_json("https://api.osv.dev/v1/querybatch", {
            "queries": [
                {"package": {"ecosystem": "Maven", "name": name}, "version": value}
                for name, value in batch
            ]
        })
        for (name, value), result in zip(batch, response["results"], strict=True):
            advisories = sorted({entry["id"] for entry in result.get("vulns", [])})
            if advisories:
                findings.append({
                    "name": name,
                    "version": value,
                    "jars": [jar["file"] for jar in jars if (name, value) in jar["coordinates"]],
                    "advisories": advisories,
                })

    unidentified = [jar["file"] for jar in jars if not jar["coordinates"]]
    pypi_findings = [entry["id"] for entry in metadata.get("vulnerabilities", []) if not entry.get("withdrawn")]
    return {
        "checked_at_utc": datetime.now(timezone.utc).isoformat(),
        "candidate": f"pyspark=={version}",
        "archive": archive_path.name,
        "archive_sha256": digest,
        "metadata_source": metadata_url,
        "advisory_source": "https://api.osv.dev/v1/querybatch",
        "status": "blocked" if findings or unidentified or pypi_findings else "no-known-findings",
        "jar_count": len(jars),
        "checked_maven_coordinates": len(coordinates),
        "pypi_findings": pypi_findings,
        "maven_findings": findings,
        "unidentified_jars": unidentified,
        "limitations": "Metadata-based screening; shaded components may be reported. Unidentified JARs are not cleared. No exploitability or malware-safety claim.",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        report = audit(args.archive)
    except Exception as exc:
        report = {
            "checked_at_utc": datetime.now(timezone.utc).isoformat(),
            "status": "error",
            "error": str(exc),
        }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("status", "candidate", "jar_count", "checked_maven_coordinates") if key in report}))
    return 0 if report["status"] == "no-known-findings" else 1


if __name__ == "__main__":
    raise SystemExit(main())
