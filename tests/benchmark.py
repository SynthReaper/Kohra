"""End-to-end browser benchmark, against a dedicated, warm local stack."""

import argparse
import json
import math
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright


def run(n, url):
    results = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        for mode in ["local", "saved"]:
            records = []
            results[mode] = records
            page.goto(url)
            if mode == "saved":
                page.get_by_label("Replay settings").click()
                page.locator("select").first.select_option("saved")
                page.get_by_label("Close").click()
            for i in range(n):
                try:
                    with page.expect_response(
                        lambda r: r.url.endswith("/api/runs"), timeout=15000
                    ) as response:
                        page.locator("button.primary").click(timeout=14000)
                    rid = response.value.json()["id"]
                    page.wait_for_function(
                        "() => document.querySelector('.metrics span b')?.innerText.endsWith('ms')",
                        timeout=10000,
                    )
                    values = page.locator(".metrics span b").all_text_contents()
                    counts = page.locator(".line b").all_text_contents()
                    assert counts == ["1", "0", "0"], counts
                    item = {
                        "run": rid,
                        "ms": int(values[0].split()[0]),
                        "lead": float(values[1].split()[0]),
                    }
                except Exception as e:
                    item = {"failure": str(e)[:110]}
                    page.reload()
                records.append(item)
                print(mode, i, item, flush=True)
                Path("evidence/trials.json").write_text(json.dumps(results, indent=2))
        browser.close()
    for mode, rows in results.items():
        times = sorted(r["ms"] for r in rows if "ms" in r)
        if times:
            print(
                mode,
                len(times),
                "of",
                n,
                "median",
                median(times),
                "p95",
                times[math.ceil(len(times) * 0.95) - 1],
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("-n", type=int, default=50)
    parser.add_argument("--url", default="http://127.0.0.1:8765/console/")
    args = parser.parse_args()
    run(args.n, args.url)
