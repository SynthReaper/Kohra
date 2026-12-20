"""Consistency checks on publisher records. No clock correction or gap filling."""

import itertools
import math
import time
from bisect import bisect_right
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Id = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,32}$")]
UTC = Annotated[int, Field(ge=100000000000, le=9999999999999)]
Source = Annotated[str, Field(pattern=r"^https://[^\s/]+/\S+$", max_length=512)]
Digest = Annotated[str, Field(pattern="^[a-f0-9]{64}$")]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Location(Record):
    lat: float = Field(gt=-89, lt=89)
    lon: float = Field(ge=-180, le=180)


class Fix(Location):
    id: Id
    observedAt: UTC
    speedMps: float | None = Field(default=None, ge=0, le=80)
    direction: Literal["N", "S"] | None = None


class Frame(Record):
    cameraAt: UTC
    offsetMs: int = Field(ge=0, le=3600000)


class Reading(Record):
    sensorAt: UTC
    visibilityM: float = Field(ge=0, le=100000)


class Coverage(Record):
    # Declared along-road support, independent of the visibility measurement.
    radiusM: float = Field(gt=0, le=250)
    source: Source


class Station(Location):
    coverage: Coverage | None = None
    id: Id
    kind: Literal["roadside", "weather", "airport"]
    source: Source
    road: Id | None = None
    direction: Literal["N", "S"] | None = None
    readings: list[Reading] = Field(min_length=1, max_length=1000)


class Archive(Record):
    videoSha256: Digest
    videoStartUtcMs: UTC
    videoSource: Source
    gpsSource: Source
    cameraVehicle: Id
    frames: list[Frame] = Field(min_length=1, max_length=100)
    gps: list[Fix] = Field(min_length=1, max_length=5000)
    station: Station
    route: list[Location] = Field(max_length=1000)


class Submission(Record):
    mode: Literal["strict", "coverage"] = "strict"
    archive: Archive
    selectedSha256: Digest
    durationMs: int = Field(gt=0, le=3600000)


def xy(origin, p, reference=None):
    # Same projection as the dashboard route renderer.
    scale = 111195
    return (
        (p.lon - origin.lon)
        * scale
        * math.cos(math.radians((reference or origin).lat)),
        (p.lat - origin.lat) * scale,
    )


def projector(route):
    # Local tangent plane for short, unambiguous south-to-north corridors.
    segments = []
    total = 0.0
    for a, b in itertools.pairwise(route):
        dx, dy = xy(a, b, route[0])
        length = math.hypot(dx, dy)
        if dy <= 0 or length > 2000 or total + length > 20000:
            raise ValueError(
                "Use a south-to-north route up to 20 km with vertices every 2 km or less"
            )
        segments.append((a, dx, dy, length, total))
        total += length
    if total < 10:
        raise ValueError("A recorded route of at least 10 metres is required")

    def project(p):
        choices = []
        for a, dx, dy, length, base in segments:
            x, y = xy(a, p, route[0])
            t = min(1, max(0, (x * dx + y * dy) / (length * length)))
            choices.append((math.hypot(x - t * dx, y - t * dy), base + t * length))
        distance, m = min(choices)
        if distance > 15 or any(d <= 15 and abs(s - m) > 30 for d, s in choices):
            raise ValueError(
                "GPS or station outside the 15 m corridor or ambiguous route"
            )
        return m

    return project, total


def align(times, available, limit, name):
    """Choose distinct, causal observations. Never move a source timestamp."""
    stamps = sorted(available)
    matches = {}
    previous = None
    for t in times:
        i = bisect_right(stamps, t) - 1
        if i < 0 or t - stamps[i] > limit:
            delta = min((abs(t - x) for x in stamps), default=None)
            raise ValueError(
                f"No {name} at UTC {t} within prior {limit} ms"
                + (f" (nearest {delta} ms away)" if delta is not None else "")
            )
        if previous == stamps[i]:
            raise ValueError(f"Repeated {name} at UTC {t}. Select fewer frames.")
        previous = matches[t] = stamps[i]
    return matches


def verify(submission, zone):
    if zone.startM >= zone.endM:
        raise ValueError("Zone ends before it starts")
    a = submission.archive
    station = a.station
    if a.videoSha256 != submission.selectedSha256:
        raise ValueError("Video SHA-256 differs from the source manifest")
    now = time.time_ns() // 1000000
    times = [f.cameraAt for f in a.frames]
    if any(
        f.cameraAt != a.videoStartUtcMs + f.offsetMs
        or f.cameraAt > now
        or f.offsetMs >= submission.durationMs
        for f in a.frames
    ):
        raise ValueError("Frame UTC, video origin or clip duration mismatch")
    if any(t <= p for p, t in itertools.pairwise(times)):
        raise ValueError("Camera UTC must increase without duplicates")
    # Report independent failures together, even for incomplete imports.
    faults = []
    camera_times = {g.observedAt for g in a.gps if g.id == a.cameraVehicle}
    readings = {r.sensorAt: r for r in station.readings}
    coverage = submission.mode == "coverage"
    for name, available, limit in (
        ("camera GPS", camera_times, 500),
        ("sensor", readings, 1500),
    ):
        try:
            result = align(times, available, limit if coverage else 0, name)
            if name == "sensor":
                sensor_times = result
        except ValueError as exc:
            faults.append(str(exc))
    if coverage and not station.coverage:
        faults.append("Coverage requires a documented station radius and source")
    if station.kind != "roadside":
        faults.append("Only independent roadside visibility instruments qualify")
    if station.source in (a.videoSource, a.gpsSource):
        faults.append("A separate sensor source record is required")
    if station.road != zone.id or station.direction != zone.direction:
        faults.append("Station road or carriageway disagrees with zone")
    if faults:
        raise ValueError(" · ".join(faults))
    if any(r.sensorAt > now for r in station.readings) or any(
        r.sensorAt <= p.sensorAt for p, r in zip(station.readings, station.readings[1:])
    ):
        raise ValueError("Future, duplicate or out-of-order station measurement")
    if len(a.route) * len(a.gps) > 500000:
        raise ValueError("Reduce the route or GPS window before checking")
    project, length = projector(a.route)
    station_m = project(station)
    if (
        coverage
        and max(station_m - zone.startM, zone.endM - station_m)
        > station.coverage.radiusM
    ):
        raise ValueError("Zone exceeds documented station coverage")
    if not zone.startM <= station_m <= zone.endM <= length:
        raise ValueError("Station must be inside the zone and zone inside the route")
    tracks = {}
    for fix in a.gps:
        tracks.setdefault(fix.id, []).append(fix.observedAt)
    if len(tracks) > 500:
        raise ValueError("At most 500 vehicles")
    selected = {}
    for vehicle, stamps in tracks.items():
        matched = align(times, stamps, 500 if coverage else 0, f"GPS for {vehicle}")
        selected[vehicle] = {stamp: t for t, stamp in matched.items()}
    last = {}
    groups = {t: [] for t in times}
    for g in a.gps:
        if g.observedAt > now or g.speedMps is None or not g.direction:
            raise ValueError(
                "GPS requires historical UTC, measured speed and direction"
            )
        m = project(g)
        if g.id in last:
            prev, old = last[g.id]
            elapsed = (g.observedAt - prev.observedAt) / 1000
            if (
                elapsed <= 0
                or max(abs(m - old), math.hypot(*xy(prev, g))) > 80 * elapsed + 1e-6
            ):
                raise ValueError(
                    f"{g.id} duplicate, reversed time or impossible GPS speed"
                )
            if (m - old) * (1 if g.direction == "N" else -1) < -1:
                raise ValueError(f"{g.id} GPS displacement contradicts direction")
        last[g.id] = (g, m)
        frame_time = selected[g.id].get(g.observedAt)
        if frame_time is None:
            continue
        if g.id == a.cameraVehicle:
            if g.direction != station.direction:
                raise ValueError("Camera direction disagrees with station")
            if coverage:
                if abs(m - station_m) > station.coverage.radiusM:
                    raise ValueError("Camera GPS outside documented station coverage")
            elif (g.lat, g.lon) != (station.lat, station.lon):
                raise ValueError(
                    f"Camera GPS and station must coincide on the same carriageway ({math.hypot(*xy(station, g)):.2f} m apart)"
                )
        groups[frame_time].append(
            {
                "id": g.id,
                "segment": zone.id,
                "direction": g.direction,
                "m": m,
                "speedMps": g.speedMps,
                "observedAt": g.observedAt,
            }
        )
    return [
        {
            "offsetMs": f.offsetMs,
            "cameraAt": f.cameraAt,
            "sensorAt": readings[sensor_times[f.cameraAt]].sensorAt,
            "visibilityM": readings[sensor_times[f.cameraAt]].visibilityM,
            "vehicles": groups[f.cameraAt],
        }
        for f in a.frames
    ]
