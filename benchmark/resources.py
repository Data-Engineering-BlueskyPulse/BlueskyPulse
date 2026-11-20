"""Sample CPU and memory from the engine container's Linux cgroup."""

import bisect
import itertools
import json
import time
from pathlib import Path

CGROUP = Path("/sys/fs/cgroup")
POLL_SECONDS = 0.25
MIB = 1024 ** 2
RESOURCE_FIELDS = (
    "cpu_seconds", "cpu_seconds_per_1000_events", "memory_mean_mib", "memory_peak_mib",
)


def time_namespace_offsets():
    return Path("/proc/self/timens_offsets").read_text().strip()


def sample():
    cpu = CGROUP / "cpu.stat"
    memory = CGROUP / "memory.current"
    if not (cpu.is_file() and memory.is_file()):
        raise RuntimeError("CPU and memory sampling requires a Linux cgroup v2 engine container")
    quota, period = (CGROUP / "cpu.max").read_text().split()
    memory_limit = (CGROUP / "memory.max").read_text().strip()
    print(json.dumps({
        "time_namespace_offsets": time_namespace_offsets(),
        "poll_seconds": POLL_SECONDS,
        "cpu_limit": int(quota) / int(period) if quota != "max" else None,
        "memory_limit_mib": int(memory_limit) / MIB if memory_limit != "max" else None,
    }))
    while True:
        before = time.monotonic()
        counters = dict(line.split() for line in cpu.read_text().splitlines())
        memory_bytes = int(memory.read_text())
        observed = (before + time.monotonic()) / 2
        print(json.dumps([observed, int(counters["usage_usec"]), memory_bytes]))
        time.sleep(POLL_SECONDS)


def metrics(path, window, events):
    with path.open(encoding="utf-8") as stream:
        metadata, *samples = map(json.loads, stream)
    if metadata["time_namespace_offsets"] != window["time_namespace_offsets"]:
        raise RuntimeError(f"Mismatched monotonic clocks in {path}")
    start, end = window["start"], window["end"]
    if len(samples) < 2 or not samples[0][0] <= start < end <= samples[-1][0]:
        raise RuntimeError(f"Missing resource samples at measurement boundaries in {path}")
    timestamps = [row[0] for row in samples]
    if any(left >= right for left, right in itertools.pairwise(timestamps)):
        raise RuntimeError(f"Unordered resource samples in {path}")

    def interpolate(at):
        right_index = bisect.bisect_left(timestamps, at)
        right = samples[right_index]
        if right[0] == at:
            return right
        left = samples[right_index - 1]
        fraction = (at - left[0]) / (right[0] - left[0])
        return [at, *(a + (b - a) * fraction for a, b in zip(left[1:], right[1:], strict=True))]

    observed = [row for row in samples if start <= row[0] <= end]
    if not observed:
        raise RuntimeError(f"No resource samples inside the measurement window in {path}")
    first, last = interpolate(start), interpolate(end)
    cpu_seconds = (last[1] - first[1]) / 1_000_000
    if cpu_seconds < 0:
        raise RuntimeError(f"CPU counter reset in {path}")
    points = [first, *observed, last]
    memory_byte_seconds = sum((left[2] + right[2]) * (right[0] - left[0]) / 2
                              for left, right in itertools.pairwise(points))
    return {
        "cpu_seconds": cpu_seconds,
        "cpu_seconds_per_1000_events": cpu_seconds * 1000 / events,
        "memory_mean_mib": memory_byte_seconds / (end - start) / MIB,
        "memory_peak_mib": max(row[2] for row in observed) / MIB,
        "resource_window_seconds": end - start,
        "resource_samples": len(observed),
        "resource_max_sample_gap_seconds": max(right[0] - left[0] for left, right in itertools.pairwise(points)),
        "resource_cpu_limit": metadata["cpu_limit"],
        "resource_memory_limit_mib": metadata["memory_limit_mib"],
    }


if __name__ == "__main__":
    sample()
