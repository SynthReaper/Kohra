"""Verify one actual local photo upload through SAM with a 500-vehicle batch."""

import base64
import json
import time
import uuid
from pathlib import Path

import httpx


def check():
    packet = dict(
        requestId=uuid.uuid4().hex,
        source="inspection",
        monitor="unit0",
        zone=dict(id="test", direction="S", startM=100, endM=200),
        observation=dict(
            sourceId="sample1",
            visibilityM=85,
            image=base64.b64encode(Path("frontend/public/delhi.jpg").read_bytes()).decode(),
            vehicles=[
                dict(
                    id=f"unit{i}",
                    segment="test",
                    direction="N" if i % 3 == 1 else "S",
                    m=50 if i % 3 == 2 else 820,
                    speedMps=10,
                )
                for i in range(500)
            ],
        ),
    )
    with httpx.Client(
        base_url="http://127.0.0.1:8765",
        headers={"x-session": uuid.uuid4().hex},
        trust_env=False,
        timeout=10,
    ) as c:
        start = time.perf_counter()
        r = c.post("/api/inputs", json=packet)
        r.raise_for_status()
        run = r.json()["id"]
        until = start + 10
        while time.perf_counter() < until:
            snapshot = c.get(f"/api/runs/{run}/snapshot").raise_for_status().json()
            if snapshot["status"] != "PENDING":
                break
            time.sleep(0.05)
        ms = round((time.perf_counter() - start) * 1000)
        assert snapshot["status"] == "CONFIRMED", snapshot["error"]
        assert len(snapshot["decisions"]) == 500
        assert all(
            d["reason"] == ["APPROACHING", "OPPOSITE_DIRECTION", "PASSED_ZONE"][i % 3]
            for i, d in enumerate(snapshot["decisions"])
        )
        assert len(snapshot["warnings"]) == 167
        assert c.post("/api/inputs", json=packet).json()["id"] == run
        key = snapshot["warnings"][0]["key"]
        assert c.post(f"/api/warnings/{key}/claim", json={}).status_code == 200
        assert c.post(f"/api/warnings/{key}/claim", json={}).status_code == 409
        report = {
            "run": run,
            "vehicles": 500,
            "authorized": 167,
            "inputToSnapshotMs": ms,
            "playbackTested": False,
        }
        Path("evidence/stack.json").write_text(json.dumps(report, indent=2))
        print(report)


if __name__ == "__main__":
    check()
