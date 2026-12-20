"""Build offline import fixtures from the repository's credited photographs."""

import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"
MEDIA = ROOT / "frontend" / "public"
HEADER = "seconds,visibilityM,id,direction,m,speedMps\n"


def build(out: Path):
    for name in ["photos", "video", "routes", "invalid"]:
        (out / name).mkdir(parents=True, exist_ok=True)
    for name in ["delhi", "dawn", "mist", "highway"]:
        shutil.copyfile(MEDIA / f"{name}.jpg", out / f"photos/{name}.jpg")
    for name in ["credits.txt"]:
        shutil.copyfile(MEDIA / name, out / name)
    for name in ["quick", "minute"]:
        parts = (
            [("dawn", 12)]
            if name == "quick"
            else [("highway", 20), ("dawn", 50), ("highway", 6)]
        )
        args = ["ffmpeg", "-loglevel", "error", "-y"]
        filters = []
        for i, (photo, seconds) in enumerate(parts):
            args += [
                "-loop",
                "1",
                "-framerate",
                "2",
                "-t",
                str(seconds),
                "-i",
                str(MEDIA / f"{photo}.jpg"),
            ]
            filters.append(
                f"[{i}:v]scale=800:450:force_original_aspect_ratio=increase,crop=800:450,setsar=1,format=yuv420p[v{i}]"
            )
        filters.append(
            "".join(f"[v{i}]" for i in range(len(parts)))
            + f"concat=n={len(parts)}:v=1:a=0[out]"
        )
        subprocess.run(
            args
            + [
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[out]",
                "-c:v",
                "libx264",
                "-g",
                "4",
                "-movflags",
                "+faststart",
                str(out / f"video/{name}.mp4"),
            ],
            check=True,
        )
    track = [
        [76.93, 29.36],
        [76.934, 29.364],
        [76.934, 29.369],
        [76.939, 29.374],
        [76.94, 29.382],
        [76.949, 29.389],
    ]
    for name, coords in [
        ("bend", track),
        ("straight", [[76.96, 29.35], [76.96, 29.385]]),
        ("inverted", track[::-1]),
    ]:
        folder = "invalid" if name == "inverted" else "routes"
        (out / f"{folder}/{name}.geojson").write_text(
            json.dumps({"type": "LineString", "coordinates": coords}, indent=2) + "\n"
        )
    for name, times in [
        ("quick", [(0, 201), (4, 200), (8, 130)]),
        ("conflict", [(0, 600), (4, 600), (8, 600)]),
        ("minute", [(3, 950), (25, 500), (60, 115), (66, 115), (72, 950)]),
        ("boundary", [(0, 90)]),
    ]:
        csv = HEADER
        for t, vis in times:
            rows = [
                ("Ash", "N", 170 + 10 * t, 10),
                ("Birch", "S", 2320 - 12 * t, 12),
                ("Cedar", "N", 1430 + 11 * t, 11),
                ("Depot", "N", 700, 0),
            ]
            if name == "boundary":
                rows = [
                    ("Edge", "N", 999, 1),
                    ("Entry", "N", 1000, 10),
                    ("Inside", "N", 1150, 12),
                    ("Exit", "N", 1300, 12),
                    ("Beyond", "N", 1350, 12),
                    ("Stopped", "N", 999, 0),
                    ("Away", "S", 1050, 12),
                ]
            for cab, way, m, speed in rows:
                csv += f"{t},{vis},{cab},{way},{m},{speed}\n"
        (out / f"video/{name}.csv").write_text(csv, encoding="utf8")
    for name, lines in {
        "duplicate-id": "0,150,A,N,500,10\n0,150,A,N,510,10",
        "jump": "0,100,A,N,500,10\n1,100,A,N,605,10",
        "past-end": "13,100,A,N,500,10",
        "split-reading": "0,100,A,N,500,10\n0,450,B,S,860,8",
        "backwards-time": "4,100,A,N,500,10\n1,100,A,N,470,10",
    }.items():
        (out / f"invalid/{name}.csv").write_text(HEADER + lines + "\n")
    shutil.copyfile(ROOT / "docs" / "sample-imports.md", out / "README.md")
    (out / "video/contradiction.csv").write_text(
        HEADER + "0,800,Probe,N,600,10\n4,100,Probe,N,560,10\n8,100,Probe,N,520,10\n"
    )
    # Match the repository's LF checkout on every platform.
    for path in out.rglob("*"):
        if path.suffix in (".txt", ".md", ".geojson", ".csv"):
            path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    manifest = []
    for path in sorted(out.rglob("*")):
        if path.is_file() and path.name != "SHA256SUMS.txt":
            manifest.append(
                hashlib.sha256(path.read_bytes()).hexdigest()
                + "  "
                + path.relative_to(out).as_posix()
            )
    (out / "SHA256SUMS.txt").write_text("\n".join(manifest) + "\n")


if __name__ == "__main__":
    LOCAL.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=LOCAL) as staging:
        build(Path(staging))
        print(shutil.make_archive(str(LOCAL / "Kohra-imports"), "zip", staging))
