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
