"""Integration smoke against the running local stack using installed Chrome."""

from playwright.sync_api import expect, sync_playwright

URL = "http://127.0.0.1:8765/console/"


def test_browser():
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 980})
        page.on("pageerror", lambda e: print(e))
        page.goto(URL)
        page.wait_for_selector("text=Start replay")
        page.screenshot(path=".local/desktop.png", full_page=True)
        page.set_viewport_size({"width": 390, "height": 840})
        page.screenshot(path=".local/narrow.png", full_page=True)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.set_viewport_size({"width": 1440, "height": 980})
        page.get_by_text("Start replay").click()
        expect(page.get_by_text("Completed", exact=True)).to_be_visible(timeout=13000)
        page.screenshot(path=".local/played.png", full_page=True)
        expect(page.get_by_text("Unknown", exact=True)).to_be_visible(timeout=10000)
        print("Expiry observed")
        assert page.locator(".line b").all_text_contents() == ["1", "0", "0"]
        page.get_by_text("Restore feed").click()
        expect(page.get_by_text("Dense fog", exact=True)).to_be_visible(timeout=5500)
        assert page.locator(".line b").all_text_contents() == ["1", "0", "0"]
        page.get_by_label("Replay settings").click()
        page.get_by_text("End replay to change settings").click()
        page.locator("select").first.select_option("saved")
        page.get_by_text("Simulate blocked audio").click()
        page.get_by_label("Close").click()
        page.get_by_text("Start replay").click()
        expect(page.get_by_text("Blocked", exact=True)).to_be_visible(timeout=13000)
        assert page.locator(".line b").all_text_contents() == ["0", "0", "0"]
        browser.close()


if __name__ == "__main__":
    test_browser()
