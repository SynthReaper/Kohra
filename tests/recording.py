"""Chrome integration with a deliberately constant test frame and changing measurements."""

import json
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

CSV = """seconds,visibilityM,id,direction,m,speedMps
0,700,F1,N,150,12
0,700,F2,S,850,10
60,120,F1,N,870,12
60,120,F2,S,250,10
62,120,F1,N,894,12
62,120,F2,S,230,10"""
TRACK = {
    "type": "LineString",
    "coordinates": [[77, 29], [77.005, 29.008], [77.006, 29.021]],
}


def verify():
    clip = Path(".local/validation.mp4")
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-loop",
            "1",
            "-framerate",
            "1",
            "-i",
            "frontend/public/dawn.jpg",
            "-t",
            "64",
            "-vf",
            "scale=640:-2",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            str(clip),
        ],
        check=True,
    )
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 980})
        page.set_default_timeout(18000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:8765/console/")
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(str(clip))
        page.get_by_label("CSV rows").fill(CSV)
        page.get_by_text("Analyze recording").click()
        expect(page.locator(".review")).to_contain_text("Complete",timeout=20000)
        expect(page.locator(".row").first).to_contain_text("Completed")
        page.get_by_label("GeoJSON route").set_input_files(
            {
                "name": "route.geojson",
                "mimeType": "application/json",
                "buffer": json.dumps(TRACK).encode(),
            }
        )
        page.get_by_label("Imported route and recorded positions").wait_for()
        page.screenshot(path=".local/clip.png", full_page=True)
        page.get_by_text("Review decisions").click()
        expect(page.locator("details")).to_have_count(3)
        page.locator(".history select").select_option("1")
        expect(page.locator("details")).to_have_count(2)
        page.get_by_label("Filter history").fill("ALREADY_ISSUED")
        expect(page.locator("details")).to_have_count(1)
        page.get_by_label("Filter history").fill("")
        page.locator("summary").first.click()
        page.screenshot(path=".local/history.png")
        with page.expect_download() as file:
            page.get_by_text("Export JSON", exact=True).click()
        a = json.loads(file.value.path().read_text())
        samples = a["recentSamples"]
        assert [s["input"]["offsetMs"] for s in samples] == [62000, 60000, 0]
        assert [s["output"]["decisions"][0]["reason"] for s in samples] == [
            "ALREADY_ISSUED",
            "APPROACHING",
            "CONFLICT",
        ]
        assert len(a["snapshot"]["warnings"]) == 1 and not errors, errors
        print("Recording, route, minute filter, one playback and audit passed")
        browser.close()


if __name__ == "__main__":
    verify()
