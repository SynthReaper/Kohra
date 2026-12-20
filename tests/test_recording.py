import pytest

from replay.engine import Run, database
from replay.inputs import Observation
from tests.test_inputs import packet


def test_media_timestamps_and_dedup():
    clock = [0.0]
    run = Run(
        database(":memory:"), "local", "test", "recording", clock=lambda: clock[0]
    )
    obs = Observation.model_validate(packet()["observation"])
    with pytest.raises(ValueError, match="timestamps"):
        run.ingest(obs, 0)
    obs.offsetMs = 0
    assert run.ingest(obs, 0)
    assert not run.ingest(obs, 0)
    assert run.duplicates == 1 and run.n == 1
    obs.sourceId = "frame2"
    obs.offsetMs = 60000
    with pytest.raises(ValueError, match="evaluated"):
        run.ingest(obs, 0)
    clock[0] = 7.0
    assert run.snapshot()["status"] == "UNKNOWN"
    assert run.ingest(obs, 7000)
    assert run.snapshot()["offsetMs"] == 60000
    obs.sourceId = "backwards"
    obs.offsetMs = 59999
    with pytest.raises(ValueError, match="timestamps"):
        run.ingest(obs, 7000)
    assert run.n == 2


def test_recordings_cannot_be_relabelled_as_live():
    run = Run(database(":memory:"), "local", "test", "stream")
    obs = Observation.model_validate(packet()["observation"])
    obs.offsetMs = 1
    with pytest.raises(ValueError, match="recording mode"):
        run.ingest(obs, 0)


def test_invalid_jump_cannot_replace_or_refresh_last_reading():
    clock = [0.0]
    run = Run(
        database(":memory:"), "local", "test", "recording", clock=lambda: clock[0]
    )
    obs = Observation.model_validate(packet()["observation"])
    obs.offsetMs = 0
    run.ingest(obs, 0)
    clock[0] = 7
    obs.sourceId = "jump"
    obs.offsetMs = 1000
    obs.vehicles[0].m = 569
    with pytest.raises(ValueError, match="80 m/s"):
        run.ingest(obs, 7000)
    assert run.n == 1 and run.offset == 0 and run.snapshot()["status"] == "UNKNOWN"
    assert not run.warnings()
    obs.vehicles[0].m = 570
    assert run.ingest(obs, 7000)


@pytest.mark.parametrize("direction,initial,wrong", [("N", 600, 560), ("S", 560, 600)])
def test_recording_rejects_contradiction(direction, initial, wrong):
    t = [0.0]
    run = Run(database(":memory:"), "local", "tab", "recording", lambda: t[0])
    obs = Observation.model_validate(packet(1)["observation"])
    v = obs.vehicles[0]
    v.direction, v.m, obs.offsetMs = direction, initial, 0
    run.ingest(obs, 0)
    t[0] = 4.0
    run.state = "UNKNOWN"
    obs.sourceId, obs.offsetMs, v.m = "second", 4000, wrong
    with pytest.raises(ValueError, match="contradicts"):
        run.ingest(obs, 0)
    assert run.n == 1
    v.m = initial + (1 if direction == "S" else -1)
    assert run.ingest(obs, 0)
