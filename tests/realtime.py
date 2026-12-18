"""Check the real-time path with a user-supplied moving video of at least 59.81 s."""

import argparse
import json
import math
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
fixtures = root / "tests" / "drive"
url = os.getenv("KOHRA_URL", "http://127.0.0.1:8765").rstrip("/") + "/console/"


def run(clip, width):
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": width, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.get_by_text("Enable audio").click()
        page.get_by_label("GeoJSON route").set_input_files(fixtures / "road.geojson")
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(clip)
        page.get_by_label("Measurements").set_input_files(fixtures / "traffic.csv")
        page.get_by_label("Listen to").select_option("Lake")
        page.get_by_text("Play in real time").click()
        video = page.locator(".photo video")
        video.wait_for()
        page.wait_for_function("document.querySelector('.photo video').readyState >= 1")
        duration = video.evaluate("video => video.duration")
        video.evaluate("""video => {
          window.readings = [];
          let last = -1;
          function sample() {
            const t = video.currentTime;
            if (t - last >= .03 && !video.paused) {
              const cars = [...document.querySelectorAll("[data-vehicle]")];
              const positions = Object.fromEntries(cars.map(c => [c.dataset.vehicle, +c.dataset.metres]));
              const canvas = document.querySelector(".canvas").getBoundingClientRect();
              const centers = cars.map(c => {
                const body = c.querySelector(".marker-body rect");
                const r = body.getBoundingClientRect();
                const m = body.getScreenCTM();
                const radius = Math.hypot(21,10)*Math.hypot(m.a,m.b);
                return [r.left + r.width / 2 - canvas.left, r.top + r.height / 2 - canvas.top, radius];
              });
              const labels = [...document.querySelectorAll(".marker-name rect")].map(n=>n.getBoundingClientRect());
              const overlap = labels.some((a,i) => labels.slice(i+1).some(b =>
                 a.right>b.left && b.right>a.left && a.bottom>b.top && b.bottom>a.top));
              readings.push({t, positions, centers, overlap, count:labels.length});
              last = t;
            }
            if (!video.ended) requestAnimationFrame(sample);
          }
          sample();
        }""")
        page.wait_for_function(
            "document.querySelector('.photo video').currentTime > 10"
        )
        page.get_by_role("button", name="Pause", exact=True).click()
        page.wait_for_timeout(250)
        at = video.evaluate("v=>v.currentTime")
        x = page.locator("[data-vehicle=Lake]").get_attribute("data-metres")
        page.wait_for_timeout(1000)
        assert video.evaluate("v=>v.currentTime") == at
        assert page.locator("[data-vehicle=Lake]").get_attribute("data-metres") == x
        page.get_by_text("Resume", exact=True).click()
        expect(page.locator(".review")).to_contain_text(
            "Complete", timeout=int(duration * 1000) + 30000
        )
        assert video.evaluate("v=>v.ended")
        samples = page.evaluate("readings")
        for index, s in enumerate(samples):
            for i, (x, y, radius) in enumerate(s["centers"]):
                for u, v, r in s["centers"][:i]:
                    # Enclosing circles account for the rotation of the vehicle icon.
                    assert math.hypot(u - x, v - y) >= radius + r - 0.01, s
                if index:
                    previous = samples[index - 1]
                    u, v, _ = previous["centers"][i]
                    assert math.hypot(u - x, v - y) < 3 + 12 * (
                        s["t"] - previous["t"]
                    ), s
        assert len(samples) > 500 and samples[-1]["t"] > duration - 0.5
        assert all(s["count"] == 3 and not s["overlap"] for s in samples)
        for cab, origin, speed in [
            ("Lake", 160, 18),
            ("West", 1650, -15),
            ("Elm", 1490, 11),
        ]:
            drift = sorted(
                abs((s["positions"][cab] - origin) / speed - min(s["t"], 59.8))
                for s in samples
            )
            p95 = drift[int(0.95 * len(drift))]
            print(cab, "p95 time difference", round(p95 * 1000), "ms")
            assert p95 < 0.1
        with page.expect_download() as f:
            page.get_by_label("Export audit JSON").click()
        audit = json.loads(f.value.path().read_text())
        offsets = [s["input"]["offsetMs"] for s in reversed(audit["recentSamples"])]
        assert offsets == [*range(0, 56001, 4000), 59800]
        warnings = audit["snapshot"]["warnings"]
        assert len(warnings) <= 1 and all(w["cab"] == "Lake" for w in warnings)
        assert not errors, errors
        print(
            len(samples),
            "motion checks",
            len(offsets),
            "decisions per vehicle",
            warnings,
        )
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("--width", type=int, default=1440)
    args = parser.parse_args()
    run(args.clip.resolve(strict=True), args.width)
