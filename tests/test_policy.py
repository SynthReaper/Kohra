import asyncio
import json

import pytest

from policy.decision import evaluate, handler
from replay.engine import ZONE, Run, database, fleet
from vision import model


@pytest.fixture
def envelope():
    identity = dict(run="r7", episode="fog1", sample=2)
    obs = dict(**identity, capturedMs=2000, segment=ZONE["id"], direction="N")
    return dict(
        **identity,
        zone=ZONE,
        nowMs=2200,
        vehicles=fleet(2200),
        camera=dict(**obs, candidate="fog_haze"),
        sensor=dict(**obs, visibilityM=100, unit="m"),
        issuedFor=[],
    )


def test_fleet(envelope):
    result = handler({"body": json.dumps(envelope)}, None)
    assert result["statusCode"] == 200
    assert [r["reason"] for r in json.loads(result["body"])["decisions"]] == [
        "APPROACHING",
        "OPPOSITE_DIRECTION",
        "PASSED_ZONE",
    ]
    envelope["issuedFor"] = ["A"]
    assert evaluate(envelope)["decisions"][0]["reason"] == "ALREADY_ISSUED"


@pytest.mark.parametrize(
    "key,value",
    [
        ("m", 1000),
        ("m", 1299),
        ("m", 1300),
        ("m", float("nan")),
        ("direction", "S"),
        ("direction", "?"),
        ("segment", "other"),
        ("speedMps", 0),
        ("speedMps", -1),
        ("atMs", 200),
        ("atMs", 2201),
    ],
)
def test_ineligible(envelope, key, value):
    envelope["vehicles"][0][key] = value
    assert all(d["action"] == "SUPPRESS" for d in evaluate(envelope)["decisions"])


@pytest.mark.parametrize(
    "source,key,value",
    [
        ("sensor", "sample", 1),
        ("camera", "episode", "other"),
        ("sensor", "segment", "other"),
        ("sensor", "visibilityM", -5),
        ("sensor", "visibilityM", None),
        ("sensor", "unit", "km"),
        ("sensor", "visibilityM", 800),
        ("camera", "candidate", "other"),
        ("camera", "candidate", "uncertain"),
        ("camera", "capturedMs", 2201),
        ("camera", "capturedMs", 0),
        ("camera", "direction", "S"),
    ],
)
def test_bad_evidence(envelope, source, key, value):
    envelope[source][key] = value
    assert not any(r["action"] == "WARN" for r in evaluate(envelope)["decisions"])


@pytest.mark.parametrize("ms,state", [(7999, "CONFIRMED"), (8000, "UNKNOWN")])
def test_expire(envelope, ms, state):
    envelope.update(nowMs=ms, vehicles=fleet(ms))
    assert evaluate(envelope)["evidence"] == state


@pytest.mark.parametrize("body", ["null", "{}", "[]", "bad"])
def test_invalid(body):
    assert handler({"body": body}, None)["statusCode"] == 400


async def sam(data):
    return evaluate(data)


@pytest.fixture
def replay():
    t = [0]
    r = Run(database(":memory:"), "saved", "tab", clock=lambda: t[0])

    def step(ms):
        t[0] = ms / 1000
        n = r.release()
        asyncio.run(r.resolve(n, lambda: True, call=sam))

    step(0)
    assert r.state == "CONFLICT"
    step(2000)
    return r, t, step


def test_no_replay(replay):
    r, t, step = replay
    key = r.warnings()[0]["key"]
    assert r.claim(key)
    assert not r.claim(key)
    assert r.receipt(key, "started", 20)
    assert r.receipt(key, "started", 99)
    assert r.warnings()[0]["latency"] == 20
    assert not r.receipt(key, "blocked", None)
    t[0] = 7.999
    assert r.duplicate()
    assert r.stamp == 2000
    t[0] = 8
    assert r.snapshot()["status"] == "UNKNOWN"
    step(9000)
    assert len(r.warnings()) == 1
    assert r.rows[0]["reason"] == "ALREADY_ISSUED"
    assert not r.claim(key)


def test_blocked(replay):
    r, t, step = replay
    key = r.warnings()[0]["key"]
    assert not r.receipt(key, "started", 22)
    assert r.claim(key)
    assert r.receipt(key, "blocked", None)
    assert not r.receipt(key, "started", 88)
    assert not r.claim(key)


def test_expired_claim(replay):
    r, t, step = replay
    t[0] = 8
    assert not r.claim(r.warnings()[0]["key"])


def test_saved_integrity(tmp_path, monkeypatch):
    monkeypatch.setattr(model, "PUBLIC", tmp_path)
    (tmp_path / "delhi.jpg").write_bytes(b"substitution")
    with pytest.raises(ValueError):
        model.predict("delhi", "saved")


@pytest.mark.parametrize(
    "frame,candidate",
    [
        ("mist", "uncertain"),
        ("highway", "other"),
        ("dawn", "fog_haze"),
        ("delhi", "fog_haze"),
    ],
)
def test_predict(frame, candidate):
    assert model.predict(frame, "saved")["candidate"] == candidate


@pytest.mark.parametrize("fault", ["delay", "sam", "restart", "newer"])
def test_no_late_grant(fault):
    t = [0]
    r = Run(database(":memory:"), "saved", "test", clock=lambda: t[0])
    r.release()
    r.meters = 100
    active = [True]

    async def faulty(data):
        if fault == "delay":
            t[0] = 6
        if fault == "sam":
            raise ConnectionError()
        if fault == "restart":
            active[0] = False
        if fault == "newer":
            t[0] = 2
            r.release()
        return evaluate(data)

    asyncio.run(r.resolve(1, lambda: active[0], call=faulty))
    assert not r.warnings()
    assert r.current() != "CONFIRMED"


@pytest.mark.parametrize("label", ["rain/strom", "foggy/hazy", "sun/clear"])
@pytest.mark.parametrize("visibility", [90, 800])
def test_tunnel_is_unknown_even_with_confident_weather(envelope, label, visibility):
    raw = {
        "label": label,
        "candidate": "fog_haze" if label == "foggy/hazy" else "other",
        "score": 0.99,
        "durationMs": 100,
    }
    result = model.gate_scene(raw, 0.08)
    assert result["rawWeather"] == raw
    assert result["label"] == "Tunnel likely" and result["score"] is None
    envelope["camera"].update(result)
    envelope["sensor"]["visibilityM"] = visibility
    verdict = evaluate(envelope)
    assert verdict["evidence"] == "UNKNOWN"
    assert all(row["action"] == "SUPPRESS" for row in verdict["decisions"])


def test_scene_cannot_promote_weak_weather():
    raw = {
        "candidate": "uncertain",
        "label": "foggy/hazy",
        "score": 0.42,
        "durationMs": 120,
    }
    assert model.gate_scene(raw, -0.1)["candidate"] == "uncertain"
    with pytest.raises(ValueError):
        model.gate_scene(raw, float("nan"))


def test_visibility_comparison_is_explanatory_only(envelope):
    envelope["sensor"]["visibilityM"] = 201
    result = evaluate(envelope)
    assert result["comparison"] == [
        {"visibilityM": 200, "status": "CONFIRMED"},
        {"visibilityM": 201, "status": "CONFLICT"},
    ]
    assert envelope["sensor"]["visibilityM"] == 201
    assert all(row["action"] == "SUPPRESS" for row in result["decisions"])
    envelope["camera"]["candidate"] = "uncertain"
    assert evaluate(envelope)["comparison"] == []
