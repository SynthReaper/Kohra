"""Follow the default scripted replay through completion in local Chrome."""

import argparse
import os

from playwright.sync_api import expect, sync_playwright


def check(width):
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": width, "height": 910})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(os.getenv("KOHRA_URL", "http://127.0.0.1:8765") + "/console/")
        page.get_by_text("Start replay", exact=True).click(timeout=60000)
        expect(page.locator("[data-vehicle]")).to_have_count(3)
        page.evaluate("""() => {
          const last = new Map(), initial = new Map();
          window.motion = {frames:0, jumps:0, missing:0, overlap:0, shifts:0};
          function measure(){
            const cars = document.querySelectorAll('[data-vehicle]');
            if (cars.length !== 3) motion.missing++;
            for(const g of cars) {
              const bounds=g.querySelector('.marker-body').getBoundingClientRect();
              const x=bounds.left+bounds.width/2;
              const id=g.dataset.vehicle;
              const prev=last.get(id);
              const m=Number(g.dataset.metres);
              if(!initial.has(id)) initial.set(id,x);
              motion[id]=(x-initial.get(id))*(id==='B'?-1:1);
              if(prev && (m-prev.m)*(x-prev.x)<-0.5) motion.jumps++;
              if(prev && (id==='B' ? 1 : -1)*(x-prev.x)>1) motion.jumps++;
              if(g.querySelector('line[stroke-dasharray]')) motion.shifts++;
              last.set(id,{m,x});
            }
            const boxes=Array.from(document.querySelectorAll('.pins .maplabel'), n=>n.parentElement.querySelector('rect').getBoundingClientRect());
            for (let i=0;i<boxes.length;i++) for(const b of boxes.slice(i+1)){
              const a=boxes[i];
              if(Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 &&
                 Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1) motion.overlap++;
            }
            motion.frames++;
            window.frame=requestAnimationFrame(measure);
          }
          measure();
        }""")
        done = page.get_by_role("button", name="Replay complete", exact=False)
        expect(done).to_be_visible(timeout=90000)
        metrics = page.evaluate(
            "()=>{cancelAnimationFrame(window.frame);return motion}"
        )
        print(width, metrics, flush=True)
        page.locator("section.map").screenshot(path=f".local/finish-{width}.png")
        assert all(metrics[cab] > width * 0.1 for cab in "ABC")
        assert metrics["frames"] > 100 and not any(
            metrics[k] for k in ("jumps", "overlap", "missing", "shifts")
        )
        expect(page.locator("section.map [role=status]")).to_have_text("Unknown")
        done.click()
        expect(page.locator("dialog")).to_be_visible()
        page.keyboard.press("Escape")
        page.get_by_text("Restart replay", exact=True).click()
        expect(done).to_have_count(0)
        expect(page.locator("[data-vehicle=A]")).to_have_count(1)
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--width", type=int, default=1024)
    check(parser.parse_args().width)
