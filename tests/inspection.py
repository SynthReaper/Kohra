"""Full-stack inspection with new IDs, changed direction and a local upload."""

import json

from playwright.sync_api import expect, sync_playwright


def verify():
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        page = b.new_page(viewport={"width": 1440, "height": 1000})
        page.goto("http://127.0.0.1:8765/console/")
        page.get_by_text("Start replay").wait_for()
        page.get_by_text("Sensor inputs").click()
        page.get_by_label("Road photo").set_input_files("frontend/public/delhi.jpg")
        page.get_by_placeholder("Reading").fill("85")
        page.locator(".fields select").select_option("S")
        page.locator(".fields input").nth(1).fill("100")
        page.locator(".fields input").nth(2).fill("220")
        page.get_by_label("Vehicle ID").nth(1).fill("HR27")
        page.get_by_label("Listen to HR27").check()
        page.get_by_label("Remove vehicle").last.click()
        expect(page.get_by_label("Listen to HR27")).to_be_checked()
        page.screenshot(path=".local/custom-input.png")
        page.locator(".apply").click()
        expect(page.get_by_text("Completed", exact=True)).to_be_visible(timeout=10000)
        assert page.locator(".row b").all_text_contents() == ["0", "1"]
        page.screenshot(path=".local/custom-result.png")
        with page.expect_download() as file:
            page.get_by_label("Export audit JSON").click()
        audit = json.loads(file.value.path().read_text())
        assert audit["recentSamples"][0]["output"]["decisions"][1]["action"] == "WARN"
        assert audit["snapshot"]["monitor"] == "HR27"
        assert "base64" not in json.dumps(audit)
        print("Southbound inspection, only HR27 playback, JSON export passed")
        page.reload()
        page.get_by_text("Start replay").wait_for()
        page.evaluate("""() => { HTMLMediaElement.prototype.play = () =>
            Promise.reject(new DOMException('Audio disabled', 'NotAllowedError')); }""")
        page.get_by_text("Sensor inputs").click()
        page.get_by_label("Listen to B").check()
        page.get_by_label("Remove vehicle").nth(1).click()
        assert page.locator("input[name=cab]:checked").count() == 0
        page.get_by_label("Listen to A").check()
        page.get_by_label("Road photo").set_input_files("frontend/public/dawn.jpg")
        page.get_by_placeholder("Reading").fill("100")
        page.locator(".apply").click()
        expect(page.get_by_role("alert")).to_contain_text("continue silently")
        expect(page.get_by_text("Blocked", exact=True)).to_be_visible(timeout=10000)
        assert page.locator(".row b").all_text_contents() == ["0", "0"]
        b.close()


if __name__ == "__main__":
    verify()
