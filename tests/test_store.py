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
