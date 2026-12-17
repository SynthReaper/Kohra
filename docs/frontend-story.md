# Kohra · Story frontend — concept and research notes

**Route:** `/` (the landing page, `frontend/index.html` with sources in `frontend/src/story/`). The dispatcher console lives at `/console/`; `tests/browser.py`, `tests/inspection.py` and `tests/benchmark.py` open that URL. The story page needs no backend and can be hosted on its own.

## Concept — "The fog has one voice"

A real-time WebGL drive into a fog bank on an illustrative NH‑44 corridor. Scrolling moves the camera through six chapters, each a step of the actual decision the product makes. The page itself obeys the product's rules: the Hindi warning plays **once per visit**, and the closing chapter never shows an "all clear".

| # | Chapter | What the scene does | Product truth it shows |
| --- | --- | --- | --- |
| 01 | **कोहरा** | Driver-eye view, headlights into dense fog. Cursor wipes the windscreen. | The problem: visibility ~100 m |
| 02 | Two cabs, equally close | Camera cranes up. A and B both 400 m from the zone; C already past. | Proximity alone is the wrong rule |
| 03 | Two witnesses | A recorded still is scanned by the classifier; a separate visibility gauge falls 800 m → 100 m. Conflict, then Confirmed. | Corroboration, not one signal |
| 04 | Lambda decides | A λ node above the road sends one verdict beam to each cab. | `WARN · APPROACHING`, `OPPOSITE_DIRECTION`, `PASSED_ZONE` |
| 05 | One voice | Dive to Cab A; "आगे घना कोहरा है।" plays once; counts 1 / 0 / 0. | Duplicate-safe delivery and receipts |
| 06 | Silence is honest | Feed cut; fog greys; after six seconds the status becomes **Unknown**. | Expiry, no automatic "road clear" |

Below the scroll track: architecture (where AWS SAM + Lambda sit), measured results copied from `evidence/` with their workloads, honest scope, team, credits and the console entry.

## Art direction

- **Palette:** taken from the Winter Hacks site's computed styles — navy ink `#0c1a34` (and its 90/75/65 % alphas), secondary `#414e60`, brand blue `#0d53af`, white / `#f6fafd` surfaces, hairlines `rgba(31,44,68,.16)`, and its icy sky (three radial gradients over `#cfe6f8 → #a9cdf0`). Cab A takes the brand blue; Cab B slate `#6b7a90`; Cab C mist `#9aa8ba`; Conflict `#c2410c`. No gold, and no green: the plan forbids an all-clear colour.
- **Type:** the Winter Hacks stack — Unbounded 800/600 with tight negative tracking for headings, Geist Mono 12 px uppercase (0.6 px tracking) for labels, Inter for reading text — plus Tiro Devanagari Hindi for the Hindi lines. All via Fontsource, SIL OFL.
- **Graphic language:** Winter Hacks' own — pixel snow (low-resolution canvases scaled with hard edges) falling over the scene, resting on the headline letters and drifting on cards and section edges; white glass cards with 12.96 px radii; mono pill chips; one solid blue primary button with an arrow, text-link secondary; dashed hairline rules.
- **Scene:** an icy dawn on NH‑44 — light fog, frosted fields, ~230 procedural winter trees (recursive bare broadleaf with curved limbs, frost on upward bark and fine twigs; snow-laden conifers with drooping sprays), instanced so they cost a few draw calls. The fog bank over the affected stretch is raymarched as a depth-aware post pass, so it softly fogs whatever is inside it with no box edges.

## References inspected

| Source | Inspected | Contribution |
| --- | --- | --- |
| [Winter Hacks](https://www.wemakedevs.org/aws/winter) | Screenshots + computed styles | Unbounded/Geist Mono/Inter stack, icy-blue + navy palette, mono labels, judging criteria (impact, AWS, design & usability, execution, video) and the brief's own line: "help someone get home through the fog" |
| [Refero Styles · SpaceX](https://styles.refero.design/style/13b74e34-b824-4d1d-bd2c-bb9bfbc2d6e1) | DESIGN.md read | Mission-control restraint: type floating on imagery, tracked uppercase readouts, hairline ghost buttons, colour only as light |
| [Awwwards · Scrolling](https://www.awwwards.com/websites/scrolling/) | Listing browsed | Sticky-canvas scroll storytelling with native scroll and chaptered reveals |
| Existing Kohra UI (`evidence/dashboard.png`) | Viewed | Logo mark and reason vocabulary (the console keeps its own palette) |

## Production notes

- The saved frame-sequence workflow (Google Flow / Veo) was not used: those services are not connected in this environment, and a real-time Three.js scene was requested. All 3D is procedural; no generated imagery.
- Imagery used: `frontend/public/delhi.jpg` (PIB, GODL‑India) as the classifier's input frame, labelled as a recorded still. Audio: `frontend/public/kohra.mp3` (female voice, supplied by the team).
- Numbers on the page come from `README.md` / `evidence/trials.json` and keep their stated workload and limits.
