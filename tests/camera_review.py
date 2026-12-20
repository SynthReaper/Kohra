"""Run against the local console with a real, locally permitted video and no telemetry."""

import argparse
import os
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def review(clip, width):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": width, "height": 910})
        errors = []
        posts = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "request", lambda r: posts.append(r.url) if r.method == "POST" else None
        )
        page.goto(os.getenv("KOHRA_URL", "http://127.0.0.1:8765") + "/console/")
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(clip)
        page.get_by_text("Review video only").click()
        panel = page.locator(".camera-review")
        video = panel.locator("video")
        expect(panel.get_by_role("status")).to_contain_text("Playing")
        page.wait_for_function(
            "document.querySelector('.camera-review video').currentTime>2"
        )
        panel.get_by_text("Pause", exact=True).click()
        t = video.evaluate("e=>e.currentTime")
        page.wait_for_timeout(600)
        assert video.evaluate("e=>e.currentTime") == t
        panel.get_by_text("Resume", exact=True).click()
        duration = video.evaluate("e=>e.duration")
        expect(panel.get_by_role("status")).to_contain_text(
            "Complete", timeout=int(duration * 1000 + 25000)
        )
        assert video.evaluate("e=>e.ended")
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
        with page.expect_download() as f:
            panel.get_by_text("Export review").click()
        path = Path(".local") / (clip.stem + "-camera-" + str(width) + ".json")
        f.value.save_as(str(path))
        data = json.loads(path.read_text())
        rows = data["samples"]
        assert data["complete"] and rows and len(rows) == len(posts)
        assert all(url.endswith("/api/vision/review") for url in posts)
        assert all(
            r["status"] == "UNKNOWN"
            and r["visibilityM"] is None
            and r["vehicles"] == []
            and not r["warnings"]
            for r in rows
        )
        assert all(
            r["camera"]["candidate"] == "uncertain"
            for r in rows
            if r["camera"].get("scene") == "tunnel"
        )
        assert not errors, errors
        print(
            path,
            duration,
            len(rows),
            "samples, tunnel seconds",
            [
                r["offsetMs"] / 1000
                for r in rows
                if r["camera"].get("scene") == "tunnel"
            ],
            flush=True,
        )
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("--width", type=int, default=1440)
    args = parser.parse_args()
    review(args.clip.resolve(strict=True), args.width)
