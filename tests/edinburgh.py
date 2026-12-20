"""Reproduce a rejected join locally. No evidence is redistributed or resampled."""

import csv
import hashlib
import itertools
import json
import subprocess
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

from replay.archive import Archive, Location, projector

RADIATE = "https://pro.hw.ac.uk/radiate/downloads/"
SHA256 = "395126112a8776bcc8907bc3f754f006351a22d22591b43a751af71d2bbdc486"


def records(z, sensor, extension):
    names = set(z.namelist())
    for line in z.read(f"tiny_foggy/{sensor}.txt").decode().splitlines():
        _, num, _, timestamp = line.split()
        name = f"tiny_foggy/{sensor}/{num}.{extension}"
        if name in names:
            yield Decimal(timestamp), name


def prepare(base):
    raw = base / "rad.zip"
    if hashlib.sha256(raw.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Expected the audited Heriot-Watt tiny_foggy.zip")
    gps = []
    with ZipFile(raw) as z:
        frames = list(records(z, "zed_left", "png"))
        times = [round(t * 1000) for t, _ in frames]
        seq = []
        for i, (_, path) in enumerate(frames):
            name = Path(path).name
            (base / name).write_bytes(z.read(path))
            seq.extend(["file " + name, "option framerate 1000"])
            # Round each original UTC time once before differencing. Do not
            # accumulate rounded durations or force a constant frame rate.
            if i + 1 < len(times):
                seq.append(f"duration {(times[i + 1] - times[i]) / 1000:.3f}")
        (base / "frames.txt").write_text("\n".join(seq) + "\n")
        for t, path in records(z, "GPS_IMU_Twist", "txt"):
            lat, lon, _ = map(float, z.read(path).splitlines()[0].split(b","))
            gps.append(
                {"id": "fog_6_0", "lat": lat, "lon": lon, "observedAt": round(t * 1000)}
            )
    if max(times) >= min(g["observedAt"] for g in gps):
        raise ValueError("This test requires the published non-overlapping streams")
    clip = base / "edinburgh.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            "frames.txt",
            "-fps_mode",
            "vfr",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            clip.name,
        ],
        cwd=base,
        check=True,
    )
    # Geometry alone runs south to north. GPS records stay in file order.
    vertices = list(dict.fromkeys((g["lat"], g["lon"]) for g in reversed(gps)))
    route = [Location(lat=lat, lon=lon) for lat, lon in vertices]
    project, length = projector(route)
    positions = [
        project(Location.model_validate({"lat": g["lat"], "lon": g["lon"]}))
        for g in gps
    ]
    assert all(a >= b for a, b in itertools.pairwise(positions))
    print(
        len(times),
        "camera frames,",
        len(gps),
        "GPS rows,",
        round(length, 2),
        "route metres",
    )
    for station, kind in (("031660", "weather"), ("031600", "airport")):

        def utc(row):
            return int(
                datetime.fromisoformat(row["DATE"] + "+00:00").timestamp() * 1000
            )

        with (base / (station + "-aws.csv")).open() as f:
            rows = [
                r
                for r in csv.DictReader(f)
                if r["STATION"] == station + "99999"
                and r["DATE"].startswith("2019-11-27")
                and r["VIS"][:6] != "999999"
            ]
        row = min(rows, key=lambda r: abs(utc(r) - times[0]))
        archive = Archive.model_validate(
            {
                "videoSource": RADIATE,
                "gpsSource": RADIATE,
                "cameraVehicle": "fog_6_0",
                "videoStartUtcMs": times[0],
                "videoSha256": hashlib.sha256(clip.read_bytes()).hexdigest(),
                "frames": [{"cameraAt": t, "offsetMs": t - times[0]} for t in times],
                "gps": gps,
                "route": [v.model_dump() for v in route],
                "station": {
                    "id": row["STATION"],
                    "kind": kind,
                    "lat": float(row["LATITUDE"]),
                    "lon": float(row["LONGITUDE"]),
                    "source": "https://noaa-global-hourly-pds.s3.amazonaws.com/2019/"
                    + row["STATION"]
                    + ".csv",
                    "readings": [
                        {"sensorAt": utc(row), "visibilityM": int(row["VIS"][:6])}
                    ],
                },
            }
        )
        try:
            project(archive.station)
        except ValueError as exc:
            print(row["NAME"], exc)
        else:
            raise AssertionError("Unexpected station on track")
        (base / ("reject-" + station + ".json")).write_text(
            json.dumps(archive.model_dump(exclude_none=True))
        )


if __name__ == "__main__":
    prepare(Path(sys.argv[1]).resolve(strict=True))
