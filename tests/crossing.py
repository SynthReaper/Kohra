"""Run from repo root with local stack, Chrome and ffmpeg. Optional viewport width.
The video is a montage of credited repo photographs. The route and CSV are synthetic.
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

d = Path(".local/crossing")
d.mkdir(parents=True, exist_ok=True)
clip = d / "crossing.mp4"
if not clip.exists():
    args = ["ffmpeg", "-loglevel", "error", "-y"]
    filters = []
    for i, (src, dur) in enumerate(
        [("highway", 14), ("dawn", 28), ("mist", 10), ("delhi", 39)]
    ):
        args += [
            "-loop",
            "1",
            "-framerate",
            "2",
            "-t",
            str(dur),
            "-i",
            "frontend/public/" + src + ".jpg",
        ]
        filters.append(
            f"[{i}:v]scale=800:450:force_original_aspect_ratio=increase,crop=800:450,setsar=1,format=yuv420p[v{i}]"
        )
    subprocess.run(
        args
        + [
            "-filter_complex",
            ";".join(filters + ["[v0][v1][v2][v3]concat=n=4:v=1:a=0[out]"]),
            "-map",
            "[out]",
            "-c:v",
            "libx264",
            "-g",
            "4",
            str(clip),
        ],
        check=True,
    )
rows = ["seconds,visibilityM,id,direction,m,speedMps"]
for t in range(0, 91, 6):
    for name, way, m, v in [
        ("Pine", "N", 90 + 16 * t, 16),
        ("Oak", "S", 1980 - 5 * t, 5),
        ("Park", "N", 1530, 0),
        ("Fir", "N", 1320 + 8 * t, 8),
        ("Cedar", "N", 100 + 10 * t, 10),
    ]:
        rows.append(f"{t},{800 if t <= 18 else 100},{name},{way},{m},{v}")
csv = d / "trace.csv"
csv.write_text("\n".join(rows))
track = d / "curve.geojson"
track.write_text(
    json.dumps(
        {
            "type": "LineString",
            "coordinates": [
                [76.95, 29.3],
                [76.953, 29.309],
                [76.961, 29.312],
                [76.962, 29.319],
                [76.96, 29.325],
            ],
        }
    )
)
width = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
out = d / ("fixed" + str(width))
out.mkdir(exist_ok=True)


def check(a):
    samples = list(reversed(a["recentSamples"]))
    assert [s["input"]["offsetMs"] for s in samples] == list(range(0, 90001, 6000))
    for s in samples:
        t = s["input"]["offsetMs"] // 1000
        expected = {
            "Oak": "OPPOSITE_DIRECTION",
            "Park": "NOT_APPROACHING",
            "Fir": "PASSED_ZONE",
        }
        evidence = s["output"]["evidence"]
        if t == 18:
            assert evidence == "CONFLICT"
        if t == 24:
            assert evidence == "CONFIRMED"
        for cab in ("Pine", "Cedar"):
            if cab == "Pine" and t >= 78:
                reason = "PASSED_ZONE"
            elif (cab == "Pine" and t >= 60) or t == 90:
                reason = "IN_ZONE"
            elif evidence != "CONFIRMED":
                reason = evidence
            else:
                reason = "APPROACHING" if t == 24 else "ALREADY_ISSUED"
            expected[cab] = reason
        decisions = s["output"]["decisions"]
        assert {r["vehicle"]: r["reason"] for r in decisions} == expected, (
            t,
            decisions,
        )
        assert [r["vehicle"] for r in decisions if r["action"] == "WARN"] == (
            ["Pine", "Cedar"] if t == 24 else []
        )
    snapshot = a["snapshot"]
    assert snapshot["status"] == "UNKNOWN"
    warnings = snapshot["warnings"]
    assert sorted(w["cab"] for w in warnings) == ["Cedar", "Pine"]
    assert [w["cab"] for w in warnings if w["started"] is not None] == ["Pine"]
    assert [w["cab"] for w in warnings if w["ended"] is not None] == ["Pine"]
    print("80 decisions, one completed playback and expiry verified")


if __name__ == "__main__":
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        page = b.new_page(viewport={"width": width, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(
            os.getenv("KOHRA_URL", "http://127.0.0.1:8765").rstrip("/") + "/console/"
        )
        page.get_by_text("Enable audio").click()
        page.get_by_label("GeoJSON route").set_input_files(str(track))
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(str(clip))
        page.get_by_label("Measurements").set_input_files(str(csv))
        page.get_by_label("Listen to").select_option("Pine")
        page.evaluate(
            """()=>{window.slow=[];new PerformanceObserver(list=>slow.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask'})}"""
        )
        page.get_by_text("Analyze recording").click()
        start = time.monotonic()
        for i in range(1, 17):
            expect(page.locator(".review")).to_contain_text(
                f"Frame {i} of", timeout=15000
            )
            page.wait_for_timeout(180)
            collisions = page.evaluate(
                """() => {
              const selector = ".marker-name rect, .marker-body circle:last-child, .maptools, .mapfoot span, .routefile";
              const boxes = [...document.querySelectorAll(selector)]
                .map(e => [e.closest("[data-vehicle]")?.dataset.vehicle || e.className, e.getBoundingClientRect()])
                .filter(([, box]) => box.width && box.height);
              return boxes.flatMap(([name, a], i) => boxes.slice(i + 1)
                .filter(([, b]) => a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top)
                .map(([other]) => [name, other]));
            }"""
            )
            print(
                i,
                round(time.monotonic() - start, 2),
                page.locator(".marker-name").count(),
                collisions,
                flush=True,
            )
            assert not collisions, (i, collisions)
            t = (i - 1) * 6
            positions = page.locator("[data-vehicle]").evaluate_all(
                "nodes => Object.fromEntries(nodes.map(n => [n.dataset.vehicle, Number(n.dataset.metres)]))"
            )
            assert positions == {
                "Pine": 90 + 16 * t,
                "Park": 1530,
                "Oak": 1980 - 5 * t,
                "Cedar": 100 + 10 * t,
                "Fir": 1320 + 8 * t,
            }, positions
            expect(page.locator(".marker-name")).to_have_count(5, timeout=350)
            expect(page.locator(".timer")).to_contain_text(
                f"Video {((i - 1) * 6) // 60:02}:{((i - 1) * 6) % 60:02}.0"
            )
            page.locator(".canvas").screenshot(path=str(out / f"{i}.png"))
        expect(page.locator(".review")).to_contain_text("Complete")
        page.screenshot(path=str(out / "complete.png"), full_page=True)
        page.wait_for_timeout(6800)
        print(
            page.locator(".review").inner_text(),
            page.locator(".row").all_inner_texts(),
            page.evaluate("slow"),
        )
        with page.expect_download() as f:
            page.get_by_label("Export audit JSON").click()
        f.value.save_as(str(out / "audit.json"))
        a = json.loads((out / "audit.json").read_text())
        check(a)
        assert not errors, errors
        b.close()
