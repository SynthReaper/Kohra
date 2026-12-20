"""Smoke the unpacked AWS archive using Chrome and a disposable DynamoDB Local."""

import base64
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run(package):
    sys.path.insert(0, str(package.resolve()))
    sys.path.append(str(ROOT / ".sam/Lib/site-packages"))
    import boto3

    os.environ["KOHRA_POLICY"] = "embedded"
    import entry
    from hosted import app

    assert Path(app.__file__).resolve().is_relative_to(package.resolve())
    os.environ.update(TABLE="sessions", END_EPOCH=str(int(time.time()) + 900))
    db = boto3.client(
        "dynamodb",
        endpoint_url="http://127.0.0.1:8037",
        region_name="ap-south-1",
        aws_access_key_id="local",
        aws_secret_access_key="local",
    )
    if "sessions" not in db.list_tables()["TableNames"]:
        db.create_table(
            TableName="sessions",
            BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "sid", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "sid", "AttributeType": "S"}],
        )
    app.store = lambda: db

    class Gateway(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def do_GET(self):
            event = {
                "rawPath": urlsplit(self.path).path,
                "headers": {k.lower(): v for k, v in self.headers.items()},
                "requestContext": {"http": {"method": self.command}},
                "body": self.rfile.read(
                    min(int(self.headers.get("Content-Length", 0)), 2048)
                ).decode(),
            }
            response = entry.handler(event, None)
            raw = response["body"]
            body = (
                base64.b64decode(raw) if response["isBase64Encoded"] else raw.encode()
            )
            self.send_response(response["statusCode"])
            for k, v in response["headers"].items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        do_POST = do_GET

    class LocalServer(ThreadingHTTPServer):
        request_queue_size = 96

    with LocalServer(("127.0.0.1", 0), Gateway) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            with httpx.Client(
                base_url=origin, trust_env=False, headers={"x-session": str(uuid4())}
            ) as c:
                start = c.post(
                    "/api/runs", json={"requestId": str(uuid4()), "mode": "saved"}
                ).json()
                assert start["status"] == "CONFLICT"
                time.sleep(2)
                frame = c.post(
                    "/api/runs/" + start["id"] + "/controls",
                    json={"action": "release", "commandId": str(uuid4())},
                ).json()
                claim = "/api/warnings/" + frame["warnings"][0]["key"] + "/claim"
                with ThreadPoolExecutor(max_workers=6) as pool:
                    codes = sorted(
                        pool.map(lambda _: c.post(claim, json={}).status_code, range(6))
                    )
                assert codes == [200] + [409] * 5, codes
                print("Concurrent claims", codes)
            with sync_playwright() as driver:
                browser = driver.chromium.launch(channel="chrome")
                page = browser.new_page(viewport={"width": 390, "height": 844})
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.set_default_timeout(20000)
                page.goto(origin, wait_until="domcontentloaded")
                page.locator('a[href="console/"]').first.click()
                try:
                    page.get_by_text("Start replay").click()
                except Exception:
                    print(
                        page.url,
                        errors,
                        page.locator("body").inner_text()[:350],
                        flush=True,
                    )
                    raise
                expect(page.get_by_text("Completed", exact=True)).to_be_visible(
                    timeout=15000
                )
                page.locator(".trace").click()
                panel = page.get_by_label("Visibility comparison")
                for label in ["200 m", "201 m", "Dense fog", "Conflicting readings"]:
                    expect(panel).to_contain_text(label)
                assert page.locator("dialog").evaluate(
                    "e=>e.scrollWidth<=e.clientWidth"
                )
                page.screenshot(path=str(ROOT / ".local/hosted-comparison.png"))
                with page.expect_download() as download:
                    page.locator("dialog").get_by_text("Export audit JSON").click()
                audit = json.loads(download.value.path().read_text())
                assert audit["execution"] == "lambda"
                assert audit["snapshot"]["warnings"][0]["ended"] is not None
                page.keyboard.press("Escape")
                expect(page.get_by_text("Unknown", exact=True)).to_be_visible(
                    timeout=12000
                )
                page.get_by_text("Restore feed").click()
                expect(page.get_by_text("Dense fog", exact=True)).to_be_visible()
                assert page.locator(".row b").all_text_contents() == ["1", "0", "0"]
                assert not errors, errors
                browser.close()
                print(
                    "Chrome story, playback, comparison, export, expiry and recovery passed"
                )
        finally:
            server.shutdown()


if __name__ == "__main__":
    run(Path(sys.argv[1]))
