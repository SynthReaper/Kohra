import "@fontsource-variable/unbounded";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/inter";
import "@fontsource/tiro-devanagari-hindi/400.css";
import "./story.css";
import Lenis from "lenis";
import * as THREE from "three";
import { drawCap, drawDrift, mountPile, mountSnow } from "../shared/snow";

const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as T[];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Piecewise-linear lookup over [u, value] pairs. */
const table = (pts: [number, number][], u: number) => {
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [u1, v1] = pts[i], [u0, v0] = pts[i - 1];
    if (u <= u1) return v0 + ((v1 - v0) * (u - u0)) / (u1 - u0);
  }
  return pts[pts.length - 1][1];
};
const stamp = (s: number) => {
  const t = Math.floor(s * 10 + 1e-6);
  return `00:${String(Math.floor(t / 10)).padStart(2, "0")}.${t % 10}`;
};

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const root = document.documentElement;
root.classList.add("js");
if (reduced) root.classList.add("reduced");

/* ------------------------------------------------------------------ Loader */
const loader = $(".loader");
const loaderVis = $("[data-loader-vis]");
const loaderBar = $("[data-loader-bar]");
let loadP = 0;
const loadTick = setInterval(() => {
  loadP = Math.min(loadP + (100 - loadP) * 0.08, 92);
  loaderVis.textContent = String(Math.round(loadP));
  loaderBar.style.transform = `scaleX(${loadP / 100})`;
}, 40);
const finishLoad = () => {
  clearInterval(loadTick);
  loaderVis.textContent = "100";
  loaderBar.style.transform = "scaleX(1)";
  setTimeout(() => root.classList.add("loaded"), 260);
};

/* ------------------------------------------------------------------ Scroll */
const lenis = reduced ? null : new Lenis({ lerp: 0.085, smoothWheel: true, anchors: true });
if (!lenis) {
  // Native smooth anchors are motion: keep them instant for reduced motion.
  root.style.scrollBehavior = "auto";
}

const track = $("[data-track]");
const stage = $("[data-stage]");
const chapters = $$("[data-chapter]");
const nav = $("[data-nav]");

/** Layout is read once per resize, never inside the frame loop (reads after style writes force sync layout). */
const layout = { trackTop: 0, trackH: 0, chapterH: 1, stageW: 1, stageH: 1, panels: [] as { l: number; r: number; t: number; b: number }[] };
const panelEls = $$(".track .panel");
function measure() {
  layout.trackTop = track.getBoundingClientRect().top + scrollY;
  layout.trackH = track.offsetHeight;
  layout.chapterH = chapters[0].offsetHeight || innerHeight;
  layout.stageW = stage.clientWidth;
  layout.stageH = stage.clientHeight;
  // Panels in document coordinates, without their reveal offset (the label test only needs their resting place).
  layout.panels = panelEls.map((p) => {
    const r = p.getBoundingClientRect();
    const shift = p.classList.contains("in") ? 0 : 40;
    return { l: r.left, r: r.right, t: r.top + scrollY - shift, b: r.bottom + scrollY - shift };
  });
}
/** Story position in chapter units: 0 = hero, 5 = last chapter pinned at the top. */
function storyU() {
  return clamp((scrollY - layout.trackTop) / layout.chapterH, 0, chapters.length - 1 + 0.4);
}

/* ------------------------------------------------------------------ HUD + DOM state */
const hud = {
  index: $("[data-hud-index]"),
  title: $("[data-hud-title]"),
  vis: $("[data-hud-vis]"),
  status: $("[data-hud-status]"),
  clock: $("[data-hud-clock]"),
  plays: $("[data-hud-plays]"),
  progress: $("[data-hud-progress]"),
};
const titles = ["Kohra", "The question", "Two witnesses", "Lambda decides", "One voice", "Silence is honest"];
const age = { text: $("[data-age]"), bar: $("[data-age-bar]"), status: $("[data-age-status]") };
const sensorTag = $("[data-sensor]");
const readings = { s1: $("[data-reading=s1]"), s2: $("[data-reading=s2]") };
const wipeHint = $("[data-wipe-hint]");
const scrollCue = $("[data-scroll-cue]");

let lastText: Record<string, string> = {};
const setText = (key: string, el: HTMLElement, v: string) => {
  if (lastText[key] !== v) {
    el.textContent = v;
    lastText[key] = v;
  }
};
const setStatus = (el: HTMLElement, key: string, v: string) => {
  if (lastText[key] === v) return;
  lastText[key] = v;
  el.textContent = v;
  el.dataset.state = v.toLowerCase();
};

/* ------------------------------------------------------------------ Audio: one warning per visit */
const voiceBtn = $<HTMLButtonElement>("[data-voice]");
const voiceLabel = $("[data-voice-label]");
const voiceNote = $("[data-voice-note]");
const wave = $("[data-wave]");
const soundBtn = $<HTMLButtonElement>("[data-sound]");
const soundLabel = $("[data-sound-label]");
const warning = new Audio(import.meta.env.BASE_URL + "kohra.mp3");
warning.preload = "auto";
let soundOn = false;
let issued = false;
let duplicates = 0;
let receiptAt = "Pending";
let playbackStarted = false;
let ambient: { ctx: AudioContext; gain: GainNode } | null = null;

function startAmbient() {
  if (ambient) {
    ambient.gain.gain.setTargetAtTime(0.5, ambient.ctx.currentTime, 0.6);
    void ambient.ctx.resume();
    return;
  }
  const ctx = new AudioContext();
  // Wind: brown noise through a slowly breathing low-pass. Engine: a low, detuned hum.
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.2;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.frequency.value = 0.08;
  lfoGain.gain.value = 220;
  lfo.connect(lfoGain).connect(lp.frequency);
  const hum = ctx.createOscillator();
  hum.type = "sawtooth";
  hum.frequency.value = 46;
  const humLp = ctx.createBiquadFilter();
  humLp.type = "lowpass";
  humLp.frequency.value = 120;
  const humGain = ctx.createGain();
  humGain.gain.value = 0.05;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(lp).connect(gain);
  hum.connect(humLp).connect(humGain).connect(gain);
  gain.connect(ctx.destination);
  src.start();
  lfo.start();
  hum.start();
  gain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.8);
  ambient = { ctx, gain };
}

function setSound(on: boolean) {
  soundOn = on;
  warning.muted = !on;
  soundBtn.setAttribute("aria-pressed", String(on));
  soundLabel.textContent = on ? "Sound on" : "Sound off";
  if (on) startAmbient();
  else ambient?.gain.gain.setTargetAtTime(0, ambient.ctx.currentTime, 0.3);
}
soundBtn.addEventListener("click", () => setSound(!soundOn));

async function playWarning(source: "scroll" | "button") {
  if (issued) {
    if (source === "button") {
      duplicates++;
      voiceNote.textContent = `Suppressed · ALREADY_ISSUED. Duplicate requests this visit: ${duplicates}. Receipt stays at ${receiptAt}.`;
      voiceBtn.classList.remove("shake");
      void voiceBtn.offsetWidth;
      voiceBtn.classList.add("shake");
    }
    return;
  }
  issued = true; // reserve the key before calling play, like the cab player does
  voiceBtn.dataset.state = "issued";
  try {
    warning.currentTime = 0;
    await warning.play();
    playbackStarted = true;
    receiptAt = new Date().toLocaleTimeString();
    wave.classList.add("on");
    voiceLabel.textContent = "Playing · Cab A";
    voiceNote.textContent = `Preview playback started at ${receiptAt}. Press again to try a duplicate.`;
  } catch {
    receiptAt = "Blocked";
    voiceLabel.textContent = "Blocked by the browser";
    voiceNote.textContent = "Authorised, but the browser blocked playback. Kohra would report this cab as Blocked — not as warned.";
  }
}
warning.addEventListener("ended", () => {
  wave.classList.remove("on");
  voiceLabel.textContent = "Warning issued";
});
voiceBtn.addEventListener("click", () => {
  if (!soundOn) setSound(true);
  void playWarning("button");
});

/* ------------------------------------------------------------------ 3D */
const canvas = $<HTMLCanvasElement>("[data-canvas]");
type WorldT = import("./scene").World;
let world: WorldT | null = null;
let sceneMod: typeof import("./scene") | null = null;

interface Key {
  pos: [number, number, number];
  look: [number, number, number];
  lift?: number;
}
// Camera keyframes, one per chapter. Positions are world units (see scene.ts: 1 m = 0.35).
const KEYS: Key[] = [
  { pos: [-3.6, 5.4, -124], look: [-7.6, 2.4, -205] }, // chase cam behind Cab A
  { pos: [52, 44, -58], look: [26, 0, -250], lift: 14 }, // crane: A and B side by side, zone, C beyond
  { pos: [-70, 16, -296], look: [12, 6, -372], lift: 10 }, // sensor mast and the fog bank
  { pos: [70, 64, -44], look: [30, 18, -272], lift: 16 }, // Lambda node above the corridor
  { pos: [-24, 5.5, -124], look: [-7.4, 2.6, -148], lift: 18 }, // beside Cab A
  { pos: [12, 320, 20], look: [0, 0, -305], lift: 10 }, // top-down, feed lost
];
// On phones the text panel sits low, so each shot aims below its subject to lift it into the top half.
const KEYS_MOBILE: Partial<Record<number, Key>> = {
  1: { pos: [30, 70, -30], look: [2, -40, -250] },
  2: { pos: [-62, 20, -290], look: [-4, -10, -372] },
  3: { pos: [44, 96, 0], look: [0, -16, -262] },
  4: { pos: [-19, 6.5, -122], look: [-7.4, 0.6, -146] },
  5: { pos: [8, 300, -20], look: [0, -90, -330] },
};

const v3 = (a: [number, number, number]) => new THREE.Vector3(...a);
const camTarget = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const cam = { pos: v3(KEYS[0].pos), look: v3(KEYS[0].look) };
const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
let mobile = innerWidth < 760;

function keyAt(i: number): Key {
  return (mobile && KEYS_MOBILE[i]) || KEYS[i];
}

function cameraFor(u: number) {
  const max = KEYS.length - 1;
  if (reduced) {
    const k = keyAt(clamp(Math.round(u), 0, max));
    camTarget.pos.set(...k.pos);
    camTarget.look.set(...k.look);
    return;
  }
  const i = clamp(Math.floor(u), 0, max);
  const a = keyAt(i), b = keyAt(Math.min(i + 1, max));
  const f = ease(clamp((u - i - 0.3) / 0.7));
  camTarget.pos.set(...a.pos).lerp(v3(b.pos), f);
  camTarget.pos.y += Math.sin(Math.PI * f) * (b.lift ?? 0);
  camTarget.look.set(...a.look).lerp(v3(b.look), f);
}

const tagEls = new Map<string, HTMLElement>($$("[data-tag]").map((el) => [el.dataset.tag!, el]));
const tagState = new Map<string, { on: boolean; dy: number; dx: number; w: number; h: number }>();
// Card sizes come from ResizeObserver, so the frame loop never measures the DOM.
const tagRO = new ResizeObserver((entries) => {
  for (const e of entries) {
    const id = (e.target.parentElement as HTMLElement).dataset.tag!;
    const st = tagState.get(id)!;
    st.w = e.borderBoxSize[0].inlineSize;
    st.h = e.borderBoxSize[0].blockSize;
  }
});
for (const [id, el] of tagEls) {
  tagState.set(id, { on: false, dy: 0, dx: 0, w: 140, h: 44 });
  tagRO.observe(el.querySelector(":scope > div")!);
}
const projected = new THREE.Vector3();
const STEM = 16, GAP = 6, NAV_H = 66;
function setTag(id: string, on: boolean) {
  const st = tagState.get(id)!;
  if (on === st.on) return;
  st.on = on;
  tagEls.get(id)!.classList.toggle("on", on);
}

function updateTags(u: number, w: WorldT) {
  if (!sceneMod) return;
  const { CABS, zOf, ZONE, LAMBDA_POS, SENSOR_POS } = sceneMod;
  // Each label is either shown or hidden (CSS fades it): no half-transparent ghosts mid-scroll.
  const anchors: Record<string, [THREE.Vector3, boolean]> = {
    A: [new THREE.Vector3(CABS.A.x, 5.4, zOf(CABS.A.m)), u > 0.7 && u < 5.3],
    B: [new THREE.Vector3(CABS.B.x, 5.4, zOf(CABS.B.m)), (u > 0.7 && u < 3.65) || (u > 4.75 && u < 5.3)],
    C: [new THREE.Vector3(CABS.C.x, 5.4, zOf(CABS.C.m)), (u > 0.7 && u < 1.65) || (u > 2.75 && u < 3.65) || (u > 4.75 && u < 5.3)],
    zone: [new THREE.Vector3(-5.6, 2, (ZONE.start + ZONE.end) / 2), (u > 0.75 && u < 1.65) || (u > 4.75 && u < 5.3)],
    lambda: [LAMBDA_POS.clone().add(new THREE.Vector3(0, 8, 0)), u > 2.8 && u < 3.65],
    sensor: [SENSOR_POS.clone().add(new THREE.Vector3(0, 1.2, 0)), u > 1.7 && u < 2.7],
  };
  const W = layout.stageW, H = layout.stageH;
  const placed: { id: string; x: number; y: number }[] = [];
  for (const [id, [p, want]] of Object.entries(anchors)) {
    projected.copy(p).project(w.camera);
    const x = (projected.x * 0.5 + 0.5) * W, y = (-projected.y * 0.5 + 0.5) * H;
    const inView = projected.z < 1 && x > 20 && x < W - 20 && y > 70 && y < H - 20;
    if (want && inView) placed.push({ id, x, y });
    else setTag(id, false);
  }
  // Greedy de-overlap: the lowest anchor keeps its place, others lift until their cards clear.
  placed.sort((a, b) => b.y - a.y);
  const boxes: { l: number; r: number; t: number; b: number }[] = [];
  const sy = scrollY;
  const panels = layout.panels.filter((q) => q.b - sy > 0 && q.t - sy < H);
  for (const p of placed) {
    const st = tagState.get(p.id)!;
    // Keep the card on screen; the stem stays on the anchor.
    const dx = Math.max(8 - (p.x - st.w / 2), 0) + Math.min(W - 8 - (p.x + st.w / 2), 0);
    const l = p.x - st.w / 2 + dx, r = p.x + st.w / 2 + dx;
    if (Math.round(dx) !== st.dx) {
      st.dx = Math.round(dx);
      tagEls.get(p.id)!.style.setProperty("--dx", `${st.dx}px`);
    }
    let dy = 0;
    for (let k = 0; k < 6; k++) {
      const bottom = p.y - STEM - dy, top = bottom - st.h;
      const hit = boxes.find((o) => l < o.r + GAP && r > o.l - GAP && top < o.b + GAP && bottom > o.t - GAP);
      if (!hit) break;
      dy += bottom - (hit.t - GAP);
    }
    const bottom = p.y - STEM - dy;
    // A label that would sit under a chapter panel is hidden rather than half-covered.
    const underPanel = bottom - st.h < NAV_H || panels.some((q) => l < q.r + GAP && r > q.l - GAP && bottom - st.h < q.b - sy + GAP && p.y > q.t - sy - GAP);
    setTag(p.id, !underPanel);
    if (underPanel) continue;
    tagEls.get(p.id)!.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    boxes.push({ l, r, t: bottom - st.h, b: bottom });
    let next = reduced ? dy : st.dy + (dy - st.dy) * 0.25;
    if (Math.abs(next - dy) < 0.5) next = dy;
    if (next !== st.dy) {
      st.dy = next;
      tagEls.get(p.id)!.style.setProperty("--dy", `${next.toFixed(1)}px`);
    }
  }
  root.classList.toggle("verdicts", u > 2.95);
}

/* ------------------------------------------------------------------ Story state */
function story(u: number) {
  const clock = table([[0, 0], [1.75, 0], [2.4, 2.0], [3.6, 2.2], [4.3, 2.4], [4.95, 8.0]], u);
  const confirmed = u >= 2.3;
  const unknown = clock >= 8 - 1e-6;
  const sensorVis = u < 2.3 ? 800 : 100;
  const voiceChapter = u >= 3.7 && u < 4.6;

  setText("index", hud.index, String(Math.min(Math.round(u), 5) + 1).padStart(2, "0"));
  setText("title", hud.title, titles[clamp(Math.round(u), 0, 5)]);
  setText("vis", hud.vis, unknown ? "Unknown" : u < 1.6 ? "Awaiting" : `${Math.round(sensorVis)} m`);
  setStatus(hud.status, "status", unknown ? "Unknown" : confirmed ? "Confirmed" : u >= 1.8 ? "Conflict" : "Monitoring");
  setText("clock", hud.clock, stamp(clock));
  setText("plays", hud.plays, playbackStarted ? "1 · 0 · 0" : "0 · 0 · 0");
  hud.progress.style.transform = `scaleX(${clamp(u / 5).toFixed(4)})`;
  setText("sensor", sensorTag, `${Math.round(sensorVis)} m · ${u < 2.3 ? "conflict" : "dense fog"}`);
  readings.s1.classList.toggle("lit", u >= 1.75 && u < 2.3);
  readings.s2.classList.toggle("lit", u >= 2.3);

  const ageS = clamp(clock - 2, 0, 6);
  setText("age", age.text, `${ageS.toFixed(1)} s / 6 s`);
  age.bar.style.transform = `scaleX(${(ageS / 6).toFixed(3)})`;
  setStatus(age.status, "ageStatus", unknown ? "Unknown" : "Confirmed");
  root.classList.toggle("is-unknown", unknown);

  if (voiceChapter && soundOn && !issued) void playWarning("scroll");
  wipeHint.style.opacity = String(1 - smooth(0.1, 0.4, u));
  scrollCue.style.opacity = String(1 - smooth(0.02, 0.15, u));
  root.classList.toggle("in-hero", u < 0.55);
  const storyLeft = scrollY > layout.trackTop + layout.trackH - innerHeight * 1.1;
  root.classList.toggle("hud-on", u >= 0.55 && !storyLeft);

  return {
    fogDensity: table([[0, 0.034], [0.9, 0.0055], [1.4, 0.0055], [2, 0.0075], [2.4, 0.0075], [3, 0.0042], [3.4, 0.0042], [4, 0.011], [4.4, 0.011], [5, 0.0024]], u),
    veil: table([[0, 0.74], [0.85, 0.1], [3.3, 0.08], [4, 0.22], [4.4, 0.18], [5, 0.26]], u),
    zone: smooth(2.18, 2.4, u),
    unknown: unknown ? 1 : smooth(7.0, 8.0, clock) * 0.3,
    beams: smooth(2.8, 3.25, u),
    lambda: smooth(2.45, 2.95, u),
    voice: smooth(3.65, 3.9, u) * (1 - smooth(4.55, 4.85, u)),
    beacons: smooth(0.6, 0.95, u) * (1 - smooth(3.45, 3.75, u) * (1 - smooth(4.5, 4.9, u))),
    sensor: smooth(1.5, 1.8, u) * (1 - smooth(2.7, 3.0, u)),
    sensorVis,
  };
}

/* ------------------------------------------------------------------ Loop */
let running = true;
let visible = true;
let quality = Math.min(devicePixelRatio || 1, 1.5);
let frames = 0, slow = 0;
let bootedAt = Infinity;
let last = performance.now();

const snows = $$<HTMLCanvasElement>("[data-snow]").map((c) => mountSnow(c, reduced, c.closest("[data-stage]") ? 0.7 : 1));
const drifts = $$<HTMLCanvasElement>("[data-drift]");
// The footer collects snow, then the pile slides out of the corner and starts again.
$$<HTMLCanvasElement>("[data-pile]").forEach((c) => snows.push(mountPile(c, reduced)));
const cap = $<HTMLCanvasElement>("[data-cap]");
function paintSnow() {
  drifts.forEach((c, i) => drawDrift(c, 101 + i * 37));
  if (cap) drawCap(cap, cap.parentElement!, cap.parentElement!.textContent!.trim());
}

// Resizing a canvas wipes it. Doing that between a render and the browser's paint shows an empty frame,
// so resizes are only flagged here and applied at the start of the next frame, right before it renders.
let resizePending = true;
let glSize = "";
function resize() {
  resizePending = true;
  if (!world) applyResize();
}
function applyResize() {
  resizePending = false;
  mobile = innerWidth < 760;
  measure();
  snows.forEach((s) => s.resize());
  paintSnow();
  const q = mobile ? Math.min(quality, 1.25) : quality;
  const key = `${layout.stageW}x${layout.stageH}@${q}`;
  // Phone address bars resize the window while scrolling; the 100svh stage does not change, so skip the GL resize.
  if (world && key !== glSize) {
    glSize = key;
    world.resize(layout.stageW, layout.stageH, q);
  }
}

function frame(now: number) {
  requestAnimationFrame(frame);
  lenis?.raf(now);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (resizePending) applyResize();
  const u = storyU();
  const s = story(u);
  if (!world || !running || !visible) return;

  cameraFor(u);
  const k = reduced ? 1 : 1 - Math.exp(-dt * 5);
  cam.pos.lerp(camTarget.pos, k);
  cam.look.lerp(camTarget.look, k);
  pointer.sx += (pointer.x - pointer.sx) * (reduced ? 1 : 0.05);
  pointer.sy += (pointer.y - pointer.sy) * (reduced ? 1 : 0.05);
  const par = reduced ? 0 : 1 - smooth(0.6, 1.2, u) * 0.6;
  const t = now / 1000;
  const pos = cam.pos.clone().add(new THREE.Vector3(pointer.sx * 1.4 * par, -pointer.sy * 0.7 * par + (reduced ? 0 : Math.sin(t * 1.3) * 0.05 * (1 - smooth(0, 0.8, u))), 0));
  world.apply(s);
  world.render({ pos, look: cam.look });
  updateTags(u, world);

  // Adaptive resolution: step down if frames are consistently slow. The first two seconds are skipped,
  // because shader compilation makes them slow on every machine.
  if (now - bootedAt < 2000) return;
  frames++;
  if (dt > 0.034) slow++;
  if (frames >= 90) {
    if (slow > 45 && quality > 0.75) {
      quality = Math.max(0.75, quality - 0.25);
      resizePending = true; // applied before the next render
    }
    frames = slow = 0;
  }
}

async function boot() {
  try {
    sceneMod = await import("./scene");
    const stations = [...KEYS, ...Object.values(KEYS_MOBILE)].map((k) => [k!.pos[0], k!.pos[2]] as [number, number]);
    world = new sceneMod.World(canvas, reduced, innerWidth < 760, stations);
    await document.fonts.ready;
    applyResize();
    cameraFor(storyU());
    cam.pos.copy(camTarget.pos);
    cam.look.copy(camTarget.look);
    world.apply(story(storyU()));
    world.render(cam);
    bootedAt = performance.now();
    root.classList.add("gl-ready");
    if (import.meta.env.DEV) (window as unknown as { __world: WorldT }).__world = world;
  } catch (e) {
    console.warn("WebGL unavailable, showing the static story", e);
    root.classList.add("no-gl");
    world = null;
    await document.fonts.ready;
    applyResize();
  }
  finishLoad();
  requestAnimationFrame(frame);
}

measure();
addEventListener("resize", resize);
// Content above or inside the track can change height (fonts, images): re-measure when it does.
new ResizeObserver(() => measure()).observe(document.body);
document.addEventListener("visibilitychange", () => (running = !document.hidden));
new IntersectionObserver(([e]) => (visible = e.isIntersecting), { rootMargin: "100px" }).observe(track);

// Windscreen wipe: pointer clears the fog veil locally, which creeps back over a few seconds.
let lastWipe: [number, number] | null = null;
function wipeAt(clientX: number, clientY: number) {
  const x = clientX / layout.stageW, y = clientY / layout.stageH;
  pointer.x = x * 2 - 1;
  pointer.y = y * 2 - 1;
  if (!world || storyU() > 1.2) return;
  if (lastWipe) {
    const steps = Math.ceil(Math.hypot(x - lastWipe[0], y - lastWipe[1]) / 0.02);
    for (let i = 1; i <= steps; i++) world.wipe(lastWipe[0] + ((x - lastWipe[0]) * i) / steps, lastWipe[1] + ((y - lastWipe[1]) * i) / steps, 0.7);
  } else world.wipe(x, y);
  lastWipe = [x, y];
}
addEventListener("pointermove", (e) => wipeAt(e.clientX, e.clientY), { passive: true });
addEventListener("pointerleave", () => (lastWipe = null));
addEventListener("touchmove", (e) => e.touches[0] && wipeAt(e.touches[0].clientX, e.touches[0].clientY), { passive: true });

/* ------------------------------------------------------------------ Below-the-fold reveals */
import trials from "../../../evidence/trials.json";
import batch from "../../../evidence/stack.json";
import { summarize } from "./results";

const localStats = summarize(trials.local);
const savedStats = summarize(trials.saved);
function result(name: string) {
  return $<HTMLElement>('[data-result="' + name + '"]');
}
function metric(name: string, value: number | null, suffix = "") {
  const el = result(name);
  if (value === null) {
    el.textContent = "Unavailable";
    return;
  }
  el.dataset.count = String(value);
  el.dataset.suffix = suffix;
  el.textContent = value.toLocaleString("en-IN") + suffix;
}
metric("success", localStats.success, "/" + localStats.total);
metric("local", localStats.median, " ms");
metric("saved", savedStats.median, " ms");
metric("vehicles", batch.vehicles);
for (const [key, stats] of [["local95", localStats], ["saved95", savedStats]] as const) {
  result(key).textContent = stats.p95 === null ? "unavailable" : stats.p95.toLocaleString("en-IN") + " ms";
}
result("batch").textContent = "vehicles in one request through the local stack in " +
  batch.inputToSnapshotMs.toLocaleString("en-IN") + " ms · " + batch.authorized + " authorised";
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("in");
      if (e.target instanceof HTMLElement && e.target.dataset.count) countUp(e.target);
      io.unobserve(e.target);
    }
  },
  { threshold: 0.25 },
);
$$(".block-head, .pipe, .rules article, .stat, .faq, .cta-inner, .panel").forEach((el) => io.observe(el));
$$<HTMLElement>("[data-count]").forEach((el) => io.observe(el));

function countUp(el: HTMLElement) {
  const target = Number(el.dataset.count), suffix = el.dataset.suffix ?? "";
  const value = document.createTextNode("");
  el.replaceChildren(value);
  if (suffix) {
    const unit = document.createElement("small");
    unit.textContent = suffix.trim();
    el.append(unit);
  }
  const render = (n: number) => {
    value.data = (n === target ? n : Math.round(n)).toLocaleString("en-IN");
  };
  if (reduced) return render(target);
  const t0 = performance.now();
  const step = (t: number) => {
    const k = clamp((t - t0) / 1400);
    render(target * (1 - Math.pow(1 - k, 4)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

void boot();
