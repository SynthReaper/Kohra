"""No GPU, network, cloud account or model weights required."""

import asyncio
import base64
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from policy.decision import evaluate
from replay import app as service
from replay.engine import Run, database
from replay.inputs import Input, Observation

PHOTO = base64.b64encode(Path("frontend/public/highway.jpg").read_bytes()).decode()


def packet(count=4):
    return dict(
        requestId="id1",
        source="inspection",
        monitor="van0",
        zone=dict(id="road2", direction="S", startM=100, endM=200),
        observation=dict(
            sourceId="sensor4",
            visibilityM=120,
            image=PHOTO,
            vehicles=[
                dict(
                    id=f"van{i}",
                    segment="road2",
                    direction="S" if i % 2 == 0 else "N",
                    m=650,
                    speedMps=12,
                )
                for i in range(count)
            ],
        ),
    )


async def fake(data):
    return evaluate(data)


@pytest.mark.parametrize("count", [1, 4, 100, 500])
def test_southbound_inspection(count):
    p = Input.model_validate(packet(count))
    r = Run(database(":memory:"), "local", "session", "inspection")
    r.monitor = p.monitor
    r.zone = p.zone.model_dump()
    r.ingest(p.observation, 0)

    def fog(*args):
        return {"candidate": "fog_haze"}

    asyncio.run(r.resolve(r.n, lambda: True, classifier=fog, call=fake))
    assert len(r.rows) == count
    assert len(r.warnings()) == (count + 1) // 2
    assert r.claim(r.warnings()[0]["key"])
    for w in r.warnings()[1:]:
        assert r.claim(w["key"]) is None
    assert r.receipt(r.warnings()[0]["key"], "started", 500)
    assert r.warnings()[0]["lead"] == 37


@pytest.mark.parametrize("count", [0, 501])
def test_bounds(count):
    with pytest.raises(ValidationError):
        Input.model_validate(packet(count))


def stream_data():
    data = packet()["observation"]
    data.update(cameraAt=9950, sensorAt=9900)
    for v in data["vehicles"]:
        v["observedAt"] = 9960
    return Observation.model_validate(data)


def test_capture_identity_and_order():
    r = Run(database(":memory:"), "local", "x", "stream")
    obs = stream_data()
    assert r.ingest(obs, 10000)
    old = r.stamp
    assert not r.ingest(obs, 10001)
    assert r.n == 1 and r.duplicates == 1 and r.stamp == old
    obs.visibilityM = 300
    with pytest.raises(ValueError):
        r.ingest(obs, 10001)
    obs.sourceId = "next"
    obs.sensorAt = 9800
    with pytest.raises(ValueError):
        r.ingest(obs, 10002)
    assert r.n == 1 and r.stamp == old


@pytest.mark.parametrize("when", [None, 4000, 10001, 7500])
def test_bad_field_timestamp(when):
    r = Run(database(":memory:"), "local", "x", "stream")
    obs = stream_data()
    obs.sensorAt = when
    with pytest.raises(ValueError):
        r.ingest(obs, 10000)
    assert not r.warnings()


def test_session_ownership_and_retry(monkeypatch):
    monkeypatch.setattr(service, "db", database(":memory:"))
    monkeypatch.setattr(service, "sessions", {})
    monkeypatch.setattr(service, "starts", {})
    monkeypatch.setattr(service, "policy_status", "ready")
    monkeypatch.setattr(service, "vision", "ready")
    monkeypatch.setattr(service, "dispatch", lambda *args: None)

    async def test():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=service.app), base_url="http://test"
        ) as c:
            a = {"x-session": "one"}
            b = {"x-session": "two"}

            async def start(headers):
                return (
                    await c.post("/api/inputs", json=packet(), headers=headers)
                ).json()["id"]

            first = await start(a)
            assert await start(a) == first
            assert await start(b) != first
            for op in ["snapshot", "audit"]:
                path = f"/api/runs/{first}/{op}"
                own = await c.get(path, headers=a)
                assert own.status_code == 200 and PHOTO[:128] not in own.text
                assert (await c.get(path, headers=b)).status_code == 409
            invalid = packet()
            invalid["monitor"] = "other"
            res = await c.post("/api/inputs", headers=a, json=invalid)
            assert res.status_code == 422 and PHOTO[:128] not in res.text
            assert (await c.post("/api/inputs", json=packet())).status_code == 400
            monkeypatch.setattr(service, "MAX_SESSIONS", 2)
            assert (
                await c.post(
                    "/api/inputs", headers={"x-session": "third"}, json=packet()
                )
            ).status_code == 429

    asyncio.run(test())


def test_no_telemetry_review_is_isolated(monkeypatch):
    monkeypatch.setattr(service, "vision", "ready")
    monkeypatch.setattr(
        service, "uploaded", lambda blob: {"candidate": "fog_haze", "score": 0.98}
    )

    async def review():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=service.app),
            base_url="http://test",
            headers={"x-session": "camera-only"},
        ) as client:
            response = await client.post(
                "/api/vision/review", json={"image": PHOTO, "offsetMs": 3400}
            )
            assert response.status_code == 200
            result = response.json()
            assert result["status"] == "UNKNOWN" and result["visibilityM"] is None
            assert result["vehicles"] == [] and result["warnings"] == []
            assert "camera-only" not in service.sessions
            invalid = await client.post(
                "/api/vision/review", json={"image": "!" * 16, "offsetMs": 0}
            )
            assert invalid.status_code == 422

    asyncio.run(review())
