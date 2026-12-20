"""Exercise the checked-in sample pack against the full local SAM stack."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("KOHRA_URL", "http://127.0.0.1:8765").rstrip("/") + "/console/"
PACK = Path("samples")
OUTPUT = Path(".local/import-audits")
OUTPUT.mkdir(parents=True, exist_ok=True)


def audit(page, name):
    with page.expect_download() as f:
        page.get_by_label("Export audit JSON").click()
    path = OUTPUT / (name + ".json")
    f.value.save_as(str(path))
    obj = json.loads(path.read_text())
    labels = [
        r["output"]["evidence"] if r["output"] else "MISSING"
        for r in reversed(obj["recentSamples"])
    ]
    w = obj["snapshot"]["warnings"]
    print(name, labels, [(v["cab"], v["latency"], v["lead"]) for v in w], flush=True)
    return labels, w


def run():
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        page = b.new_page(viewport={"width": 1400, "height": 960})
        page.set_default_timeout(15000)
        page.goto(URL)
        page.get_by_text("Start replay").wait_for()
        page.get_by_text("Enable audio").click()
        page.get_by_label("GeoJSON route").set_input_files(
            str(PACK / "invalid/inverted.geojson")
        )
        expect(page.locator(".routefile")).to_contain_text("south-to-north")
        for file in sorted((PACK / "routes").glob("*.geojson")):
            page.get_by_label("GeoJSON route").set_input_files(str(file))
            page.get_by_label("Imported route and recorded positions").wait_for()
        for i, (csv, way, monitor, recipient) in enumerate(
            [
                ("quick", "N", "Ash", "Ash"),
                ("quick", "S", "Birch", "Birch"),
                ("quick", "S", "Ash", "Birch"),
                ("conflict", "N", "Ash", None),
                ("boundary", "N", "Edge", "Edge"),
                ("minute", "N", "Ash", "Ash"),
                ("minute", "S", "Birch", "Birch"),
            ]
        ):
            page.get_by_text("Sensor inputs").click()
            page.get_by_text("Video + CSV").click()
            page.get_by_label("Road video").set_input_files(
                str(PACK / "video" / ("minute.mp4" if csv == "minute" else "quick.mp4"))
            )
            if i == 0:
                for bad in sorted((PACK / "invalid").glob("*.csv")):
                    page.get_by_label("Measurements").set_input_files(str(bad))
                    expect(page.get_by_label("CSV rows")).to_have_value(
                        bad.read_text().strip() + "\n"
                    )
                    expect(page.get_by_role("alert")).to_be_visible()
                    expect(page.get_by_text("Analyze recording")).to_be_disabled()
                    print(bad.name, page.get_by_role("alert").inner_text(), flush=True)
            page.get_by_label("Measurements").set_input_files(
                str(PACK / "video" / (csv + ".csv"))
            )
            page.get_by_label("Zone start (m)").fill("1000")
            page.get_by_label("Zone end (m)").fill("1300")
            page.get_by_label("Carriageway").select_option(way)
            page.get_by_label("Listen to").select_option(monitor)
            page.get_by_text("Analyze recording").click()
            expect(page.locator("dialog")).not_to_be_visible()
            expect(page.locator(".review")).to_contain_text("Complete", timeout=35000)
            if recipient == monitor and csv != "boundary":
                expect(page.locator(".row").filter(has_text=monitor)).to_contain_text(
                    "Completed", timeout=9500
                )
            labels, warnings = audit(page, f"{csv}-{way}-{monitor}")
            if csv == "boundary":
                assert labels == ["CONFIRMED"]
                assert len(warnings) <= 1
                for warning in warnings:
                    assert warning["cab"] == "Edge"
                    if warning["started"] is not None:
                        assert warning["late"] or warning["latency"] < 1000
                continue
            assert [w["cab"] for w in warnings] == ([recipient] if recipient else [])
            assert [w["cab"] for w in warnings if w["started"] is not None] == (
                [monitor] if recipient == monitor else []
            )
            if csv == "quick":
                assert labels == ["CONFLICT", "CONFIRMED", "CONFIRMED"]
            if csv == "conflict":
                assert labels == ["CONFLICT"] * 3
        for name, m, expected in [
            ("dawn", 100, "CONFIRMED"),
            ("delhi", 800, "CONFLICT"),
            ("highway", 900, "NO_CONFIRMED_FOG"),
            ("mist", 100, "UNKNOWN"),
        ]:
            page.get_by_text("Sensor inputs").click()
            page.get_by_label("Road photo").set_input_files(
                str(PACK / f"photos/{name}.jpg")
            )
            page.get_by_placeholder("Reading").fill(str(m))
            page.locator(".apply").click()
            expect(page.locator("dialog")).not_to_be_visible()
            expect(page.locator(".row").first).not_to_contain_text(
                "Evaluating", timeout=10000
            )
            if name == "dawn":
                expect(page.locator(".row").first).to_contain_text(
                    "Completed", timeout=9000
                )
            labels, warnings = audit(page, name)
            assert labels == [expected] and len(warnings) == int(name == "dawn")
        b.close()


if __name__ == "__main__":
    run()
