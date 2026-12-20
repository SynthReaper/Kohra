import asyncio
import json

from policy.decision import evaluate
from replay.engine import Run, database


async def fake_sam(data):
    return evaluate(data)


def test_two_scenarios_cannot_cross_runs(tmp_path):
    path = tmp_path / "log.sqlite"
    db = database(path)
    for scene in ["fog", "mist", "highway"]:
        replay = Run(db, "saved", "tab", scene)
        n = replay.release()
        assert replay.release() is None
        replay.meters = 100
        asyncio.run(replay.resolve(n, lambda: True, call=fake_sam))
        if scene == "fog":
            key = replay.warnings()[0]["key"]
            assert replay.claim(key)
            assert replay.receipt(key, "started", 10)
            assert replay.receipt(key, "ended", None)
        else:
            assert not replay.claim(key)
            assert not replay.receipt(key, "started", 10)
            assert not replay.warnings()
    db.close()
    reopened = database(path)
    assert reopened.execute("SELECT count(*) FROM receipts").fetchone()[0] == 2
    rows = reopened.execute("SELECT output FROM samples ORDER BY rowid").fetchall()
    assert [json.loads(row[0])["evidence"] for row in rows] == [
        "CONFIRMED",
        "UNKNOWN",
        "CONFLICT",
    ]
    reopened.close()


def test_camera_failure_has_no_implicit_fallback():
    r = Run(database(":memory:"), "local", "test")
    n = r.release()

    def broken(*args):
        raise RuntimeError("model unavailable")

    asyncio.run(r.resolve(n, lambda: True, classifier=broken, call=fake_sam))
    assert r.mode == "local"
    assert r.snapshot()["status"] == "UNKNOWN"
    assert not r.warnings()


def test_unclaimed_refresh_and_late_receipt():
    from replay.inputs import Input
    from tests.test_inputs import packet

    t = [0.0]
    run = Run(database(":memory:"), "local", "tab", "recording", lambda: t[0])
    data = Input.model_validate(packet(1))
    run.zone, run.monitor = data.zone.model_dump(), data.monitor
    obs = data.observation
    v = obs.vehicles[0]
    v.m, v.speedMps = 201, 1

    def submit(n):
        t[0] = float(n)
        obs.sourceId, obs.offsetMs = f"f{n}", n * 1000
        run.ingest(obs, 0)
        asyncio.run(
            run.resolve(
                run.n, lambda: True, lambda *_: {"candidate": "fog_haze"}, fake_sam
            )
        )
        return run.warnings()[0]["key"]

    old = submit(0)
    t[0] = 1.0
    assert run.claim(old) is None
    assert run.warnings()[0]["expired"]
    key = submit(2)
    assert key != old and not run.claim(old)
    assert run.claim(key)["remainingMs"] == 1000
    t[0] = 9.0
    assert run.receipt(key, "started", 5)
    assert run.warnings()[0]["late"] and run.warnings()[0]["lead"] is None
    assert run.receipt(key, "ended", None)
    assert submit(10) == key
    assert not run.claim(key)
