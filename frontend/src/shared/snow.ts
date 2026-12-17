/** Pixel snow in the Winter Hacks style: low-resolution canvases scaled up with hard edges. */
const PX = 4; // one snow pixel = 4 CSS pixels
const WHITE = "#ffffff";
const SHADE = "#dcebf8";
const SHADE_2 = "#c3dbf2";

const rng = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

function fit(c: HTMLCanvasElement) {
  const w = Math.max(1, Math.round(c.clientWidth / PX));
  const h = Math.max(1, Math.round(c.clientHeight / PX));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return [w, h] as const;
}

/** A pile of snow along the bottom of the canvas, stepped like pixel art. */
export function drawDrift(c: HTMLCanvasElement, seed: number) {
  const [w, h] = fit(c);
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  const r = rng(seed);
  const tall = c.dataset.drift === "tall";
  const base = tall ? h * 0.35 : h * 0.3;
  const amp = tall ? h * 0.55 : h * 0.55;
  const p1 = r() * 6, p2 = r() * 6, f1 = 0.035 + r() * 0.03, f2 = 0.11 + r() * 0.06;
  let prev = -1;
  for (let x = 0; x < w; x++) {
    // Panel drifts taper at the ends so they sit on the card like settled snow.
    const edge = tall ? 1 : Math.min(1, x / 6, (w - 1 - x) / 6);
    let top = base + amp * (0.55 + 0.3 * Math.sin(x * f1 + p1) + 0.15 * Math.sin(x * f2 + p2));
    top = Math.round(h - top * edge);
    if (prev >= 0 && Math.abs(top - prev) > 1) top = prev + Math.sign(top - prev); // pixel-art steps, never cliffs
    prev = top;
    if (top >= h) continue;
    ctx.fillStyle = WHITE;
    ctx.fillRect(x, top, 1, h - top);
    // Cool shading a pixel or two under the crest, plus scattered sparkle-shadows.
    ctx.fillStyle = SHADE;
    if (h - top > 3 && r() < 0.5) ctx.fillRect(x, top + 2, 1, 1);
    if (h - top > 5 && r() < 0.25) {
      ctx.fillStyle = SHADE_2;
      ctx.fillRect(x, top + 3 + Math.floor(r() * (h - top - 4)), 1, 1);
    }
  }
}

/** Snow resting on the top edges of headline glyphs. The DOM text stays the real, selectable heading. */
export function drawCap(c: HTMLCanvasElement, host: HTMLElement, text: string) {
  const cs = getComputedStyle(host);
  const size = parseFloat(cs.fontSize);
  const lineH = parseFloat(cs.lineHeight) || size;
  const pile = Math.ceil(size * 0.16);
  c.style.top = `${-pile}px`;
  c.style.height = `${host.clientHeight + pile}px`;
  const [w, h] = fit(c);
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  // Render the heading at full resolution offscreen to find the top of each letter column.
  const off = document.createElement("canvas");
  off.width = c.clientWidth;
  off.height = host.clientHeight + pile;
  const o = off.getContext("2d", { willReadFrequently: true })!;
  o.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
  (o as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing;
  const shown = cs.textTransform === "uppercase" ? text.toUpperCase() : text;
  const m = o.measureText(shown);
  const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
  // The text node's box is the font's content area (ascent to descent), so its top sits `asc` above the baseline.
  const range = document.createRange();
  const node = [...host.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
  let baseline = pile + (lineH - (asc + desc)) / 2 + asc;
  if (node) {
    range.selectNodeContents(node);
    const rr = range.getBoundingClientRect(), hr = host.getBoundingClientRect();
    baseline = pile + (rr.top - hr.top) + asc;
  }
  o.fillStyle = "#000";
  o.fillText(shown, 0, baseline);
  const data = o.getImageData(0, 0, off.width, off.height).data;
  const r = rng(7);
  const tops: number[] = [];
  for (let x = 0; x < w; x++) {
    let top = -1;
    scan: for (let y = 0; y < off.height; y += 2) {
      for (let dx = 0; dx < PX; dx += 2) {
        const px = x * PX + dx;
        if (px < off.width && data[(y * off.width + px) * 4 + 3] > 128) { top = y; break scan; }
      }
    }
    tops.push(top);
  }
  for (let x = 0; x < w; x++) {
    const t = tops[x];
    if (t < 0) continue;
    // Only flat-ish tops hold snow: skip columns on steep diagonals.
    const l = tops[x - 1] ?? -1, rr = tops[x + 1] ?? -1;
    if ((l >= 0 && Math.abs(l - t) > PX * 3) && (rr >= 0 && Math.abs(rr - t) > PX * 3)) continue;
    const y = Math.floor(t / PX);
    const depth = 1 + (r() < 0.55 ? 1 : 0) + (r() < 0.2 ? 1 : 0);
    ctx.fillStyle = WHITE;
    ctx.fillRect(x, y - depth, 1, depth + 1);
    if (r() < 0.3) { ctx.fillStyle = SHADE; ctx.fillRect(x, y, 1, 1); }
  }
}

interface Flake { x: number; y: number; v: number; s: number; ph: number }

/** Falling pixel snow. Pauses when off screen; a single still frame for reduced motion. */
export function mountSnow(c: HTMLCanvasElement, reduced: boolean, density = 1) {
  const ctx = c.getContext("2d")!;
  let flakes: Flake[] = [];
  let w = 0, h = 0, on = false, raf = 0, last = performance.now();
  const seed = () => {
    [w, h] = fit(c);
    const n = Math.round(((w * h) / 260) * density);
    const r = rng(w * 31 + h);
    flakes = Array.from({ length: n }, () => ({ x: r() * w, y: r() * h, v: 3 + r() * 7, s: r() < 0.18 ? 2 : 1, ph: r() * 6.28 }));
  };
  const draw = (dt: number, t: number) => {
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.y += f.v * f.s * dt;
      f.x += Math.sin(t * 0.8 + f.ph) * 2.2 * dt;
      if (f.y > h + 2) { f.y = -2; f.x = Math.random() * w; }
      if (f.x < -2) f.x += w + 4; else if (f.x > w + 2) f.x -= w + 4;
      ctx.fillStyle = f.s > 1 ? WHITE : "rgba(255,255,255,0.85)";
      ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
    }
  };
  const loop = (now: number) => {
    raf = on ? requestAnimationFrame(loop) : 0;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt, now / 1000);
  };
  seed();
  draw(0, 0);
  if (reduced) return { resize: () => { seed(); draw(0, 0); } };
  new IntersectionObserver(([e]) => {
    on = e.isIntersecting;
    if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }).observe(c);
  return { resize: seed };
}

interface Grain { x: number; y: number; vx: number; vy: number }

/**
 * A pile that grows from falling snow, then slides out of the right-hand corner and starts again.
 * The canvas spans the air above a ledge (the footer rule) plus a little room below it for spill.
 * `floor` is the ledge height above the canvas bottom, in CSS pixels.
 */
export function mountPile(c: HTMLCanvasElement, reduced: boolean, floor = 44, overhang = 72) {
  const ctx = c.getContext("2d")!;
  let w = 0, h = 0, ground = 0, lw = 0; // lw: ledge width; the rest of the canvas is air past the corner
  let pile: number[] = [];
  let flakes: Flake[] = [];
  let spill: Grain[] = [];
  let mode: "build" | "slide" = "build";
  let v = 0, shift = 0, spawn = 0, moved = 0;
  let mounds: number[] = []; // where the wind drops most snow this cycle, as fractions of the ledge
  let on = false, raf = 0, last = performance.now();

  const size = () => {
    [w, h] = fit(c);
    ground = h - Math.round(floor / PX);
    lw = Math.max(1, w - Math.round(overhang / PX));
    // Keep what has settled when the width changes: trim or pad on the left.
    pile = pile.length > lw ? pile.slice(pile.length - lw) : Array(lw - pile.length).fill(0).concat(pile);
  };
  // Sand-pile rule: a grain rolls to a neighbour that is more than one step lower, so drifts keep a natural slope.
  const settle = (x: number) => {
    for (let n = 0; n < 6; n++) {
      const l = x > 0 ? pile[x - 1] : Infinity, r = x < lw - 1 ? pile[x + 1] : Infinity;
      const dl = pile[x] - l, dr = pile[x] - r;
      if (dl < 2 && dr < 2) return;
      const to = dl > dr || (dl === dr && Math.random() < 0.5) ? x - 1 : x + 1;
      pile[x]--; pile[to]++; x = to;
    }
  };
  const newMounds = () => { mounds = Array.from({ length: 2 + Math.floor(Math.random() * 2) }, () => 0.12 + Math.random() * 0.76); };
  // Most flakes settle near a few mounds (gaussian spread), the rest anywhere: the pile grows as drifts, not a flat layer.
  const landX = () => {
    if (Math.random() < 0.3) return Math.random() * lw;
    const m = mounds[Math.floor(Math.random() * mounds.length)];
    const g = (Math.random() + Math.random() + Math.random() - 1.5) * 0.16;
    return Math.min(lw - 1, Math.max(0, (m + g) * lw));
  };
  const full = () => {
    let sum = 0, top = 0;
    for (const p of pile) { sum += p; if (p > top) top = p; }
    return top > ground * 0.55 || sum / lw > ground * 0.22;
  };

  const step = (dt: number, t: number) => {
    // Falling snow: a steady trickle so the pile takes about a minute to grow.
    spawn += lw * 0.09 * dt;
    while (spawn >= 1) { spawn--; flakes.push({ x: landX(), y: -1, v: 5 + Math.random() * 6, s: 1, ph: Math.random() * 6.28 }); }
    flakes = flakes.filter((f) => {
      f.y += f.v * dt;
      f.x += Math.sin(t * 0.8 + f.ph) * 1.6 * dt;
      const x = Math.round(f.x);
      if (x < 0 || x >= lw) return false;
      if (f.y >= ground - pile[x]) { pile[x] = Math.min(pile[x] + 1, ground); settle(x); return false; }
      return true;
    });
    if (mode === "build" && full()) { mode = "slide"; v = 0; shift = 0; moved = 0; c.dataset.state = mode; }
    if (mode === "slide") {
      // The whole drift creeps, then gathers speed toward the corner; each column that crosses the edge spills.
      v = Math.min(v + 9 * dt, 46);
      shift += v * dt;
      while (shift >= 1) {
        shift--;
        moved++;
        const out = pile.pop()!;
        pile.unshift(0);
        for (let k = 0; k < out; k++)
          spill.push({ x: lw - 1, y: ground - k - 1, vx: v * (0.35 + Math.random() * 0.5), vy: -Math.random() * 4 });
      }
      // Done once the old drift has fully left; snow that landed during the slide stays as the next layer.
      if (moved >= lw) { mode = "build"; newMounds(); c.dataset.state = mode; }
    }
    spill = spill.filter((g) => {
      g.vy += 70 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      return g.y < h + 1;
    });
    if (spill.length > 1500) spill.splice(0, spill.length - 1500);
  };

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    for (let x = 0; x < lw; x++) {
      const p = pile[x];
      if (!p) continue;
      ctx.fillStyle = WHITE;
      ctx.fillRect(x, ground - p, 1, p);
      ctx.fillStyle = SHADE;
      if (p > 2 && (x * 7) % 5 === 0) ctx.fillRect(x, ground - p + 2, 1, 1);
      if (p > 4 && (x * 13) % 7 === 0) { ctx.fillStyle = SHADE_2; ctx.fillRect(x, ground - 2, 1, 1); }
    }
    ctx.fillStyle = WHITE;
    for (const f of flakes) {
      ctx.globalAlpha = Math.min(1, f.y / 4 + 0.2); // fade in at the top so flakes do not pop into existence
      ctx.fillRect(Math.round(f.x), Math.round(f.y), 1, 1);
    }
    ctx.globalAlpha = 1;
    for (const g of spill) ctx.fillRect(Math.round(g.x), Math.round(g.y), 1, 1);
  };

  const loop = (now: number) => {
    raf = on ? requestAnimationFrame(loop) : 0;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    step(dt, now / 1000);
    draw();
  };
  size();
  newMounds();
  c.dataset.state = mode;
  if (reduced) {
    // Still frame: a settled drift on the ledge, no motion.
    const r = rng(w);
    pile = pile.map((_, x) => Math.max(0, Math.round(ground * (0.18 + 0.12 * Math.sin(x * 0.05 + r() * 2)))));
    draw();
    return { resize: () => { size(); draw(); } };
  }
  new IntersectionObserver(([e]) => {
    on = e.isIntersecting;
    if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }).observe(c);
  return { resize: () => { size(); draw(); } };
}
