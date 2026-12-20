"""Exercise the actual Pages artifact under its project prefix, without an API."""

import json
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(url):
    errors = []
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome")
        p = browser.new_page(viewport={"width": 390, "height": 844})
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on(
            "request",
            lambda r: errors.append(r.url) if "/api/" in urlsplit(r.url).path else None,
        )
        p.goto(url)
        expect(p.get_by_text("Browser demo", exact=True)).to_be_visible()
        expect(
            p.get_by_role("link", name="Run locally with AWS SAM")
        ).to_have_attribute(
            "href", "https://github.com/SynthReaper/Kohra#full-local-setup-with-aws-sam"
        )
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not p.locator('input[type="file"]').count()
        p.get_by_text("Start replay", exact=True).click()
        expect(p.locator(".status")).to_have_text("Conflicting readings")
        p.set_viewport_size({"width": 1440, "height": 960})
        expect(p.locator(".status")).to_have_text("Dense fog")
        p.get_by_role("button", name="Demo decision").click()
        expect(p.get_by_label("Visibility comparison")).to_contain_text("201 m")
        p.get_by_label("Close", exact=True).click()
        expect(p.get_by_text("Completed", exact=True)).to_be_visible(timeout=12000)
        expect(p.locator(".status")).to_have_text("Unknown", timeout=10000)
        p.get_by_text("Restore feed", exact=True).click()
        expect(p.locator(".status")).to_have_text("Dense fog")
        expect(p.locator(".line b")).to_have_text(["1", "0", "0"])
        p.get_by_text("Event log", exact=True).click()
        expect(p.locator("dialog")).to_contain_text("Duplicate")
        p.get_by_label("Close", exact=True).click()
        with p.expect_download() as outcome:
            p.get_by_label("Export audit JSON").click()
        audit = json.loads(outcome.value.path().read_text(encoding="utf-8"))
        assert audit["execution"] == "browser"
        state = audit["snapshot"]
        assert state["duplicates"] == 1 and len(state["warnings"]) == 1
        warning = state["warnings"][0]
        assert warning["cab"] == "A" and warning["ended"] > warning["started"]
        samples = list(reversed(audit["recentSamples"]))
        assert len(samples) >= 3
        assert (
            samples[0]["input"]["vehicles"][0]["m"]
            < samples[1]["input"]["vehicles"][0]["m"]
        )
        assert [row["reason"] for row in samples[1]["output"]["decisions"]] == [
            "APPROACHING",
            "OPPOSITE_DIRECTION",
            "PASSED_ZONE",
        ]
        assert samples[2]["output"]["decisions"][0]["reason"] == "ALREADY_ISSUED"
        p.get_by_label("Replay settings").click()
        p.get_by_text("End replay to change settings").click()
        p.get_by_text("Simulate blocked audio").click()
        p.get_by_label("Close", exact=True).click()
        p.get_by_text("Start replay", exact=True).click()
        expect(p.get_by_text("Blocked", exact=True)).to_be_visible()
        expect(p.locator(".line b")).to_have_text(["0", "0", "0"])
        assert not errors, errors
        browser.close()
        print("Browser replay passed", url)


if __name__ == "__main__":
    if sys.argv[1].startswith("https://"):
        check(sys.argv[1])
    else:
        root = Path(sys.argv[1]).resolve()
        handler = partial(SimpleHTTPRequestHandler, directory=str(root.parent))
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                check(f"http://127.0.0.1:{server.server_port}/{root.name}/console/")
            finally:
                server.shutdown()
