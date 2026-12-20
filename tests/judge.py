"""Operator walkthrough. Run with the local console, Chrome and FFmpeg available."""

import json
import os
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = os.getenv("KOHRA_URL", "http://127.0.0.1:8765").rstrip("/")
OUT = Path(".local/judge")
OUT.mkdir(parents=True, exist_ok=True)


def fixtures():
    # A changing test montage, assembled from credited photos. No field claims.
    args = ["ffmpeg", "-y", "-loglevel", "error"]
    chain = []
    for i, (name, duration) in enumerate(
        [("highway", 23), ("delhi", 45), ("highway", 9)]
    ):
        args += [
            "-loop",
            "1",
            "-framerate",
            "3",
            "-t",
            str(duration),
            "-i",
            f"frontend/public/{name}.jpg",
        ]
        chain.append(
            f"[{i}:v]scale=960:540:force_original_aspect_ratio=increase,crop=960:540,setsar=1,format=yuv420p[v{i}]"
        )
    chain.append("[v0][v1][v2]concat=n=3:v=1:a=0[out]")
    subprocess.run(
        args
        + [
            "-filter_complex",
            ";".join(chain),
            "-map",
            "[out]",
            "-c:v",
            "libx264",
            "-g",
            "9",
            "-movflags",
            "+faststart",
            str(OUT / "crossing.mp4"),
        ],
        check=True,
    )
    route = {
        "type": "Feature",
        "properties": {"name": "Synthetic valley road"},
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [76.92, 29.29],
                [76.923, 29.293],
                [76.927, 29.296],
                [76.925, 29.3],
                [76.932, 29.308],
                [76.945, 29.312],
                [76.949, 29.319],
            ],
        },
    }
    (OUT / "valley.geojson").write_text(json.dumps(route))
    for variant in ["south", "north", "disagree", "reverse"]:
        lines = ["seconds,visibilityM,id,direction,m,speedMps"]
        for t, vis in [(4.25, 920), (26, 920), (60.25, 145), (64, 145), (71, 920)]:
            for cab, way, pos, speed in [
                ("River", "N", 180 + t * 7, 7),
                ("Quartz", "S", 2190 - t * 12, 12),
                ("Orchid", "S", 910 - t * 6, 6),
                ("Parked", "S", 1520, 0),
            ]:
                if variant == "reverse" and cab == "Quartz":
                    way, pos = "N", 1200 + t * speed
                if variant == "disagree":
                    vis = 920
                lines.append(f"{t},{vis},{cab},{way},{pos},{speed}")
        (OUT / f"{variant}.csv").write_text("\n".join(lines) + "\n")


def story(page):
    page.goto(ROOT + "/")
    page.locator('a[href="#ch-cabs"]').click()
    page.wait_for_timeout(1200)
    for ref in ["how", "results", "limits", "team", "story"]:
        link = page.locator(f'a[href="#{ref}"]').last
        link.click()
        page.wait_for_timeout(1100)
        assert abs(page.locator("#" + ref).bounding_box()["y"]) < 300
        if ref == "results":
            trials = json.loads(Path("evidence/trials.json").read_text())
            from statistics import median

            for mode, rows in trials.items():
                assert float(
                    page.locator('[data-result="' + mode + '"]').get_attribute(
                        "data-count"
                    )
                ) == median(r["ms"] for r in rows if "ms" in r)
        print(ref, page.locator("#" + ref).bounding_box()["y"], flush=True)
    voice = page.locator("[data-voice]")
    page.locator('[data-chapter="4"]').scroll_into_view_if_needed()
    page.wait_for_timeout(1300)
    expect(page.locator("[data-hud-plays]")).to_have_text("0 · 0 · 0")
    voice.click()
    expect(page.locator("[data-hud-plays]")).to_have_text("1 · 0 · 0")
    voice.click()
    expect(page.locator("[data-voice-note]")).to_contain_text("ALREADY_ISSUED")
    page.locator("[data-sound]").click()
    page.locator('a[href="console/"]').first.click()
    page.get_by_text("Start replay").wait_for()


def trial(page, variant, monitor="Quartz"):
    page.get_by_text("Sensor inputs").click()
    page.get_by_text("Video + CSV").click()
    page.get_by_label("Road video").set_input_files(str(OUT / "crossing.mp4"))
    page.get_by_label("Measurements").set_input_files(str(OUT / f"{variant}.csv"))
    page.get_by_label("Zone start (m)").fill("950")
    page.get_by_label("Zone end (m)").fill("1140")
    page.get_by_label("Carriageway").select_option("N" if variant == "north" else "S")
    page.get_by_label("Listen to").select_option(monitor)
    page.get_by_text("Analyze recording").click()
    review = page.locator(".review")
    expect(review).to_contain_text("Frame 1")
    if variant == "south":
        page.get_by_role("button", name="Pause").click()
        page.wait_for_timeout(2700)
        expect(review).to_contain_text("Frame 1")
        page.get_by_role("button", name="Resume").click()
    expect(review).to_contain_text("Complete", timeout=30000)
    if variant == "south":
        expect(page.locator(".row").nth(1)).to_contain_text("Completed", timeout=8000)
    with page.expect_download() as result:
        page.get_by_label("Export audit JSON").click()
    path = OUT / (variant + ("-river" if monitor == "River" else "") + ".json")
    result.value.save_as(str(path))
    a = json.loads(path.read_text())
    samples = a["recentSamples"][::-1]
    labels = [r["output"]["evidence"] for r in samples]
    authorized = [
        (r["sample"], v["vehicle"])
        for r in samples
        for v in r["output"]["decisions"]
        if v["action"] == "WARN"
    ]
    plays = [w["cab"] for w in a["snapshot"]["warnings"] if w["started"] is not None]
    print(variant, labels, authorized, plays, flush=True)
    assert len(samples) == 5
    assert (
        samples[0]["input"]["camera"]["imageHash"]
        != samples[1]["input"]["camera"]["imageHash"]
    )
    assert [r["input"]["offsetMs"] for r in samples] == [
        4250,
        26000,
        60250,
        64000,
        71000,
    ]
    # Re-encoding can lower confidence below the model threshold.
    for i in [0, 4]:
        camera = samples[i]["input"]["camera"]
        assert camera["label"] != "foggy/hazy"
        assert labels[i] == (
            "UNKNOWN" if camera["candidate"] == "uncertain" else "NO_CONFIRMED_FOG"
        )
    assert labels[1:4] == ["CONFLICT"] + (
        ["CONFLICT"] * 2 if variant == "disagree" else ["CONFIRMED"] * 2
    )
    assert authorized == {"north": [(3, "River")], "south": [(3, "Quartz")]}.get(
        variant, []
    )
    assert plays == [cab for _, cab in authorized if cab == monitor]
    for row in samples:
        assert row["input"]["camera"]["mode"] == "local"
        assert row["output"]["sample"] == row["sample"]
    if plays:
        assert a["snapshot"]["warnings"][0]["latency"] > 0
    page.get_by_label("Inspect camera image").click()
    expect(page.locator("dialog img")).to_be_visible()
    page.get_by_label("Close").click()
    page.locator(".trace").click()
    expect(page.locator("dialog")).to_contain_text("POST /evaluate")
    page.get_by_label("Close").click()
    assert "base64" not in str(a)
    page.get_by_text("Review decisions").click()
    expect(page.locator("details")).to_have_count(5)
    page.locator(".history select").select_option("1")
    expect(page.locator("details")).to_have_count(3)
    page.get_by_label("Close").click()


def responsive(p):
    for width in [360, 768, 1440]:
        b = p.chromium.launch(
            channel="chrome", args=["--disable-webgl"] if width == 360 else []
        )
        page = b.new_page(
            viewport={"width": width, "height": 900}, reduced_motion="reduce"
        )
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
        page.goto(ROOT + "/")
        page.wait_for_selector(".no-gl,.gl-ready", state="attached")
        print(
            width,
            page.locator("html").get_attribute("class"),
            page.evaluate("document.documentElement.scrollWidth-innerWidth"),
            flush=True,
        )
        assert not (
            page.evaluate(
                """Array.from(document.querySelectorAll('a[href^="#"]')).filter(a=>!document.getElementById(a.hash.slice(1))).map(a=>a.hash)"""
            )
        )
        for detail in page.locator("details summary").all():
            detail.click()
            detail.click()
        page.locator('a[href="console/"]').last.click()
        page.get_by_text("Start replay").wait_for()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_label("GeoJSON route").set_input_files(
            {
                "name": "bad.geojson",
                "mimeType": "application/json",
                "buffer": b'{"type":"Point"}',
            }
        )
        expect(page.locator(".routefile")).to_contain_text("LineString")
        page.get_by_label("GeoJSON route").set_input_files(
            ".local/judge/valley.geojson"
        )
        page.get_by_label("Imported route and recorded positions").wait_for()
        page.get_by_text("Reset", exact=True).click()
        for target in [
            page.get_by_text("Sources & limits"),
            page.get_by_label("Inspect camera image"),
            page.locator(".row").first,
            page.get_by_text("Event log", exact=True),
        ]:
            target.click()
            expect(page.locator("dialog")).to_be_visible()
            page.keyboard.press("Escape")
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(".local/judge/crossing.mp4")
        page.get_by_label("CSV rows").fill("bad,header")
        expect(page.get_by_role("alert")).to_contain_text("Expected")
        expect(page.get_by_text("Analyze recording")).to_be_disabled()
        assert page.locator("dialog").evaluate("e=>e.scrollWidth<=e.clientWidth")
        page.get_by_text("Photo or sensor").click()
        page.route(
            "**/api/station",
            lambda route: route.fulfill(
                status=503, json={"detail": "Simulated outage"}
            ),
        )
        page.locator(".inspect select").first.select_option("station")
        expect(page.get_by_role("alert")).to_contain_text("Simulated outage")
        expect(page.locator(".inspect .apply")).to_be_disabled()
        assert not errors, errors
        b.close()


def run():
    fixtures()
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        page = b.new_page(viewport={"width": 1440, "height": 950})
        errors = []
        page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
        page.on(
            "response",
            lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None,
        )
        page.set_default_timeout(9000)
        try:
            story(page)
            page.get_by_label("GeoJSON route").set_input_files(
                str(OUT / "valley.geojson")
            )
            page.get_by_label("Imported route and recorded positions").wait_for()
            for name in [
                "Zoom in",
                "Zoom out",
                "Fit fleet",
                "Expand map",
                "Expand map",
            ]:
                page.get_by_label(name, exact=True).click()
            for variant in ["south", "north", "disagree", "reverse"]:
                trial(page, variant)
            trial(page, "north", "River")
            assert not errors, errors
        finally:
            print("Errors", errors, flush=True)
            page.screenshot(path=str(OUT / "last.png"))
            b.close()
        responsive(p)


if __name__ == "__main__":
    run()
