"""Browser regression against a real, known mismatched source pair. No fixtures."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def rejection(base, video, manifest, width):
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": width, "height": 910})
        posts, errors = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on(
            "request",
            lambda req: posts.append(req.url) if req.method == "POST" else None,
        )
        page.goto(base + "/console/")
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Video + CSV").click()
        page.get_by_label("Road video").set_input_files(video)
        expect(page.get_by_text("Review video only")).to_be_visible()
        with page.expect_response("**/api/recordings/check") as check:
            page.get_by_label("Source manifest").set_input_files(manifest)
        response = check.value
        assert response.status == 422, response.text()
        reason = response.json()["detail"]
        assert "No camera GPS" in reason and "No sensor" in reason, reason
        expect(page.get_by_role("alert")).to_contain_text(reason)
        expect(page.get_by_text("Play in real time")).to_be_disabled()
        expect(page.get_by_text("Analyze recording")).to_be_disabled()
        assert page.locator(".inspect").evaluate("e=>e.scrollWidth<=e.clientWidth")
        selector = page.get_by_label("Evidence matching")
        expect(selector).to_have_value("strict")
        for mode in ("coverage", "strict"):
            with page.expect_response("**/api/recordings/check") as pending:
                selector.select_option(mode)
            checked = pending.value
            assert checked.status == 422
            assert checked.request.post_data_json["submission"]["mode"] == mode
            detail = checked.json()["detail"]
            assert "Only independent roadside" in detail
            assert ("documented station radius" in detail) == (mode == "coverage")
            expect(page.get_by_role("alert")).to_contain_text(detail)
            expect(page.get_by_text("Play in real time")).to_be_disabled()
            expect(page.get_by_text("Analyze recording")).to_be_disabled()
        assert posts == [response.url] * 3 and not errors, (posts, errors)
        print(width, reason)
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--base", default="http://127.0.0.1:8765")
    args = parser.parse_args()
    for width in (1440, 390):
        rejection(
            args.base,
            args.video.resolve(strict=True),
            args.manifest.resolve(strict=True),
            width,
        )
