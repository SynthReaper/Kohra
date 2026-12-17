"""Repeatable in-process policy throughput. Excludes transport, vision and storage."""

import json
import platform
import statistics
import time
from pathlib import Path

from policy.decision import evaluate
from replay.engine import ZONE


def measure(size):
    ident = dict(run="load", episode="batch", sample=1)
    obs = dict(**ident, capturedMs=1000, segment=ZONE["id"], direction="N")
    data = dict(
        **ident,
        zone=ZONE,
        nowMs=1100,
        camera=dict(**obs, candidate="fog_haze"),
        sensor=dict(**obs, unit="m", visibilityM=100),
        issuedFor=[],
        vehicles=[
            dict(
                id=f"cab{i}",
                direction="S" if i % 3 == 1 else "N",
                speedMps=12,
                m=1400 if i % 3 == 2 else 500,
                segment=ZONE["id"],
                atMs=1000,
            )
            for i in range(size)
        ],
    )
    expected = ["APPROACHING", "OPPOSITE_DIRECTION", "PASSED_ZONE"]
    times = []
    for i in range(1020):
        start = time.perf_counter_ns()
        rows = evaluate(data)["decisions"]
        dt = (time.perf_counter_ns() - start) / 1e6
        assert len(rows) == size and all(
            r["reason"] == expected[j % 3] for j, r in enumerate(rows)
        )
        if i >= 20:
            times.append(dt)
    return {
        "vehicles": size,
        "batches": len(times),
        "medianMs": statistics.median(times),
        "p95Ms": sorted(times)[949],
    }


if __name__ == "__main__":
    report = dict(
        python=platform.python_version(),
        platform=platform.platform(),
        batches=[measure(n) for n in (3, 50, 250, 500)],
    )
    print(report)
    Path("evidence/policy.json").write_text(json.dumps(report, indent=2))
