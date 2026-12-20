"""Isolated policy tests. No video, CSV, road geometry or field claims."""

import asyncio

import pytest
from replay.engine import Run, database
from replay.inputs import Observation, Zone

from replay import archive
from tests.test_inputs import PHOTO, fake

T = 1700000000000


@pytest.fixture()
def pair(monkeypatch):
    # Isolate matching from the route projector. Metres are test doubles.
    monkeypatch.setattr(archive, "projector", lambda _: (lambda p: p.lon * 100000, 900))
    zone = Zone(id="road", startM=300, endM=500, direction="N")
    data = archive.Submission.model_validate(
        {
            "selectedSha256": "a" * 64,
            "durationMs": 3000,
            "archive": {
                "videoSha256": "a" * 64,
                "videoStartUtcMs": T,
                "videoSource": "https://example.org/video",
                "gpsSource": "https://example.org/gps",
                "cameraVehicle": "cam",
                "route": [],
                "frames": [{"cameraAt": T, "offsetMs": 0}],
                "gps": [
                    {
                        "id": "cam",
                        "lat": 0,
                        "lon": 0.0035,
                        "speedMps": 10,
                        "direction": "N",
                        "observedAt": T - 500,
                    }
                ],
                "station": {
                    "id": "test",
                    "kind": "roadside",
                    "lat": 0,
                    "lon": 0.004,
                    "road": "road",
                    "direction": "N",
                    "source": "https://example.org/station",
                    "coverage": {
                        "radiusM": 100,
                        "source": "https://example.org/extent",
                    },
                    "readings": [{"sensorAt": T - 1500, "visibilityM": 140}],
                },
            },
        }
    )
    return data, zone


def test_default_strict_and_explicit_coverage(pair):
    data, zone = pair
    assert data.mode == "strict"
    with pytest.raises(ValueError, match="No camera GPS"):
        archive.verify(data, zone)
    data.mode = "coverage"
    (point,) = archive.verify(data, zone)
    assert point["sensorAt"] == T - 1500
    assert point["vehicles"][0]["observedAt"] == T - 500
    run = Run(database(":memory:"), "local", "test", "recording", clock=lambda: 1)
    run.bind_archive(data, [point])
    run.ingest(Observation(**point, sourceId="unit", image=PHOTO), 0)
    assert run.camera_at - run.sensor_at == 1500
    assert run.camera_at - run.input_tracks[0]["atMs"] == 500
    assert run.snapshot()["matchMode"] == "coverage"


def test_exact_still_works_without_coverage(pair):
    data, zone = pair
    a = data.archive
    a.station.coverage = None
    a.gps[0].observedAt = a.station.readings[0].sensorAt = T
    with pytest.raises(ValueError, match="coincide"):
        archive.verify(data, zone)
    a.gps[0].lon = a.station.lon
    assert archive.verify(data, zone)[0]["sensorAt"] == T


@pytest.mark.parametrize(
    "fault",
    [
        "futureGps",
        "oldGps",
        "futureSensor",
        "oldSensor",
        "wrongRoad",
        "wrongLane",
        "missingExtent",
        "outside",
        "oversizeZone",
        "reuse",
        "airport",
    ],
)
def test_fail_closed(pair, fault):
    data, zone = pair
    data.mode = "coverage"
    a = data.archive
    g, s = a.gps[0], a.station
    g.observedAt = s.readings[0].sensorAt = T
    if fault == "futureGps":
        g.observedAt += 1
    if fault == "oldGps":
        g.observedAt -= 501
    if fault == "futureSensor":
        s.readings[0].sensorAt += 1
    if fault == "oldSensor":
        s.readings[0].sensorAt -= 1501
    if fault == "wrongRoad":
        s.road = "other"
    if fault == "wrongLane":
        g.direction = "S"
    if fault == "missingExtent":
        s.coverage = None
    if fault == "outside":
        g.lon = 0.0029
    if fault == "oversizeZone":
        zone.endM += 1
    if fault == "reuse":
        a.frames.append(archive.Frame(cameraAt=T + 100, offsetMs=100))
    if fault == "airport":
        s.kind = "airport"
    with pytest.raises(ValueError):
        archive.verify(data, zone)


def test_coverage_two_frames_and_receivers(pair):
    data, zone = pair
    data.mode = "coverage"
    a = data.archive
    cam = a.gps[0]
    follower = cam.model_copy(
        update={"id": "receiver", "lon": 0.001, "observedAt": T - 100}
    )
    a.gps.append(follower)
    for g in (cam, follower):
        a.gps.append(
            g.model_copy(
                update={"observedAt": g.observedAt + 2000, "lon": g.lon + 0.0002}
            )
        )
    a.frames.append(archive.Frame(cameraAt=T + 2000, offsetMs=2000))
    a.station.readings.append(archive.Reading(sensorAt=T + 1900, visibilityM=135))
    points = archive.verify(data, zone)
    clock = [0.0]
    run = Run(
        database(":memory:"), "local", "unit", "recording", clock=lambda: clock[0]
    )
    run.bind_archive(data, points)
    run.zone = zone.model_dump()
    run.monitor = "receiver"
    for i, point in enumerate(points):
        clock[0] = 2.0 * i
        run.ingest(Observation(**point, sourceId=f"test{i}", image=PHOTO), 0)
        asyncio.run(
            run.resolve(
                run.n,
                lambda: True,
                classifier=lambda *_: {"candidate": "fog_haze"},
                call=fake,
            )
        )
        assert run.current() == "CONFIRMED"
        assert [w["cab"] for w in run.warnings()] == ["receiver"]
    assert run.camera_at - run.sensor_at == 100
    clock[0] += 5.9
    assert run.current() == "UNKNOWN"
