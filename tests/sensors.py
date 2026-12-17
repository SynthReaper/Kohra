"""Optional Chrome test with real NOAA/SAM, synthetic camera and serial adapter."""

import json
import os

from playwright.sync_api import expect, sync_playwright


def audit(page):
    expect(page.locator(".facts")).not_to_contain_text("Awaiting frame", timeout=9000)
    expect(page.locator(".row").first).not_to_contain_text("Evaluating", timeout=9000)
    with page.expect_download() as file:
        page.get_by_label("Export audit JSON").click()
    return json.loads(file.value.path().read_text())


def verify():
    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="chrome",
            args=[
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
            ],
        )
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.set_default_timeout(14000)
        page.on("pageerror", lambda err: print(err))
        page.add_init_script(r"""
        Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>({
            open:async()=>{},close:async()=>{window.released=true},
            get readable(){return new ReadableStream({start(c){
                const line=JSON.stringify({visibilityM:348,sensorAt:Date.now()})+"\n";
                c.enqueue(new TextEncoder().encode(line.slice(0,7)))
                c.enqueue(new TextEncoder().encode(line.slice(7)))
            }})}
        })}})
        """)
        page.goto(os.getenv("KOHRA_URL", "http://127.0.0.1:8765") + "/console/")
        page.get_by_text("Sensor inputs").click()
        page.locator(".inspect select").first.select_option("station")
        page.locator(".report code").wait_for()
        page.locator("input[type=file]").set_input_files("frontend/public/delhi.jpg")
        page.screenshot(path=".local/station-input.png")
        page.locator(".apply").click()
        page.locator("aside.report").wait_for()
        a = audit(page)
        sample = a["recentSamples"][0]
        report = a["snapshot"]["station"]
        print(report, sample["output"]["evidence"])
        assert sample["input"]["sensor"]["stationReport"] == report
        if report["visibilityM"] > 200:
            assert (
                sample["output"]["evidence"] == "CONFLICT"
                and not a["snapshot"]["warnings"]
            )
        page.get_by_text("Sensor inputs").click()
        page.get_by_text("Take camera snapshot").click()
        page.locator(".file img").wait_for()
        page.locator(".inspect select").first.select_option("device")
        page.locator(".apply").click()
        page.get_by_text("Device visibility").wait_for()
        a = audit(page)
        assert page.evaluate("window.released")
        assert a["snapshot"]["scene"] == "stream" and not a["snapshot"]["station"]
        assert a["recentSamples"][0]["input"]["sensor"]["visibilityM"] == 348
        assert not a["snapshot"]["warnings"]
        packet = a["recentSamples"][0]["input"]
        assert (
            abs(packet["camera"]["observedAt"] - packet["sensor"]["observedAt"]) < 2000
        )
        print("Simulated serial capture and camera passed")
        browser.close()


if __name__ == "__main__":
    verify()
