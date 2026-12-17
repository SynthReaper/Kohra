"""Check the actual SVG at the time the edge markers used to freeze."""

import json

from playwright.sync_api import expect, sync_playwright


def positions(page):
    return page.locator("[data-vehicle]").evaluate_all("""
        nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.vehicle,
        [Number(n.dataset.metres),n.getBoundingClientRect().x]]))""")


def verify():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 980})
        page.goto("http://127.0.0.1:8765/console/")
        page.get_by_text("Start replay").click()
        expect(page.get_by_text("Unknown", exact=True)).to_be_visible(timeout=16000)
        duplicate = page.get_by_role("button", name="Duplicate")
        expect(duplicate).to_contain_text("1")
        for n in range(2, 15):
            duplicate.click()
            expect(duplicate).to_contain_text(str(n))
        page.wait_for_function(
            "document.querySelector('.timer').textContent.trim()>='00:55.0'",
            timeout=65000,
        )
        before = positions(page)
        zone = page.get_by_text("Last zone", exact=False)
        fixed = zone.bounding_box()["x"]
        page.wait_for_function(
            "document.querySelector('.timer').textContent.trim()>='01:07.4'",
            timeout=18000,
        )
        after = positions(page)
        print(before, after, flush=True)
        for cab, sign in [("A", 1), ("B", -1), ("C", 1)]:
            assert (after[cab][0] - before[cab][0]) * sign > 100
            assert (after[cab][1] - before[cab][1]) * sign > 10
        assert abs(zone.bounding_box()["x"] - fixed) < 1
        assert page.locator(".line b").all_text_contents() == ["1", "0", "0"]
        page.screenshot(path=".local/motion-check.png", full_page=True)
        page.get_by_text("Restore feed").click()
        expect(page.get_by_text("Dense fog", exact=True)).to_be_visible(timeout=7000)
        with page.expect_download() as f:
            page.get_by_label("Export audit JSON").click()
        snapshot = json.loads(f.value.path().read_text())["snapshot"]
        assert snapshot["duplicates"] == 14 and len(snapshot["warnings"]) == 1
        assert snapshot["warnings"][0]["ended"] is not None
        print("Stable map, 14 duplicates, one playback and recovery passed")
        browser.close()


if __name__ == "__main__":
    verify()
