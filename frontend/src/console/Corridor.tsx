import { browserDemo } from "./client";
import { useMediaTime, type Playback } from "./playback";
import { fleetAt } from "./recording";
import { readRoute } from "./route";
import { markerScale, placeMarkers, type Box } from "./markers";
import { memo, useState, useId, useRef, useLayoutEffect, useMemo } from "react";
import {
  FileUp,
  Plus,
  Minus,
  LocateFixed,
  Maximize2,
  Minimize2,
} from "lucide-react";
import type { Vehicle, Zone } from "./client";

// A synthetic basemap. All geometry is in local route metres, never lat/lon.
function terrain() {
  let seed = 2729;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const towns = [
    [93, 103],
    [443, 385],
    [724, 90],
    [960, 249],
    [240, 384],
    [530, 117],
  ];
  return towns.map(([x, y], i) => (
    <g
      key={i}
      transform={
        "translate(" + x + " " + y + ") rotate(" + (i % 2 ? -30 : 21) + ")"
      }
    >
      {Array.from({ length: 95 }, (_, k) => {
        let a = (rand() - 0.5) * 205,
          b = (rand() - 0.5) * 129;
        return (
          <rect
            key={k}
            x={a}
            y={b}
            width={rand() * 12 + 3}
            height={rand() * 5 + 3}
            fill={rand() > 0.6 ? "#c6d6e5" : "#d3e1ed"}
            opacity={rand() * 0.6 + 0.22}
          />
        );
      })}
      {[-57, -33, 4, 26, 46].map((v) => (
        <path
          key={v}
          d={"M-116 " + v + "h235"}
          stroke="#c3d3e2"
          opacity=".7"
          fill="none"
        />
      ))}
    </g>
  ));
}
const districts = terrain();
const land = memo(function Land() {
  return (
    <>
      <rect width="1000" height="460" fill="#eaf2f9" />
      <g fill="#dde9f3" stroke="#cddbe8" strokeWidth="1" opacity=".9">
        <path d="M0 0H521L367 121L194 98L136 208L0 168Z M0 240L179 263L340 460H0Z M550 460L718 250L1000 161V460Z" />
        <path
          fill="#d4e3ef"
          d="M291 0L444 0L396 88L312 100L268 51Z M832 201L961 191L1000 291L1000 420L928 376Z M52 306L129 355L101 432H0V388Z"
        />
      </g>
      <g stroke="#d6e2ed" fill="none" strokeWidth="1.2">
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={
              "M" +
              (i * 51 - 260) +
              " 0l112 135 -47 54 199 324 M0 " +
              (i * 29 - 188) +
              "l285 -51 289 115 486 -72"
            }
          />
        ))}
      </g>
      {districts}
      <g fill="none" stroke="#ffffff" strokeWidth="3">
        <path d="M-20 162L148 108L254 149L372 18L388 -15 M120 460L113 373L56 252L116 102L100 0 M281 -10L311 108L412 186L414 338L527 500 M1000 385L771 294L636 343L500 331L446 353L313 267L201 230L-10 242 M722 -10L699 82L797 202L887 289L899 470 M318 469L424 390L517 404L631 372L693 384L798 350L1000 262" />
        <path
          stroke="#c9d8e6"
          strokeWidth="6"
          d="M485 -10L506 120Q516 191 566 215L695 306L791 460 M0 68L160 114L233 266Q258 322 257 480 M1000 173Q830 190 759 91L671 -5"
        />
        <path
          stroke="#ffffff"
          strokeWidth="1.6"
          d="M485 -10L506 120Q516 191 566 215L695 306L791 460 M0 68L160 114L233 266Q258 322 257 480 M1000 173Q830 190 759 91L671 -5"
        />
        <path
          stroke="#d2e6f7"
          strokeWidth="32"
          d="M138 -20Q390 110 389 140T594 329T684 490"
        />
        <path
          stroke="#b4d5f2"
          strokeWidth="23"
          d="M138 -20Q390 110 389 140T594 329T684 490"
        />
        <path
          stroke="#93c0ea"
          strokeWidth="1"
          d="M138 -20Q390 110 389 140T594 329T684 490"
        />
      </g>
    </>
  );
});
const Land = land;
const y = (x: number) => 360 - 0.24 * x + 29 * Math.sin(x / 102);
const heading = (x: number) =>
  (Math.atan(-0.24 + (29 / 102) * Math.cos(x / 102)) * 180) / Math.PI;
function road(a: number, b: number) {
  let d = "M" + a + " " + y(a);
  for (let x = a + 4; x < b; x += 4) d += " L" + x + " " + y(x);
  return d + " L" + b + " " + y(b);
}
const path = road(-70, 1080);
function CorridorView({
  runId,
  animate,
  playback,
  archiveRoute,
  vehicles: snapshot,
  extent,
  zone,
  stale,
  confirmed,
  selected,
  select,
}: {
  runId?: string;
  animate: boolean;
  playback?: Playback;
  archiveRoute?: ReturnType<typeof readRoute>;
  vehicles: Vehicle[];
  extent: { min: number; max: number };
  zone: Zone;
  stale: boolean;
  confirmed: boolean;
  selected: string;
  select: (v: string) => void;
}) {
  const ms = useMediaTime(playback, 16);
  const vehicles = playback
    ? fleetAt(
        playback.clip.points,
        Math.max(ms, playback.clip.points[0].offsetMs),
      )
    : snapshot;
  const uid = useId().replaceAll(":", "");
  const [zoom, setZoom] = useState(1),
    [wide, enlarge] = useState(false);
  const [track, route] = useState<ReturnType<typeof readRoute>>(),
    [issue, problem] = useState("");
  const mapped =
    archiveRoute ?? (track && track.length >= zone.endM ? track : null);
  const offset = extent.min,
    span = extent.max - extent.min;
  const project = (m: number) => 85 + ((m - offset) / span) * 830;
  const left = project(zone.startM),
    right = project(zone.endM),
    middle = (left + right) / 2;
  const center = project(
    vehicles.find((v) => v.id === selected)?.m ?? zone.startM,
  );
  const width = 1000 / zoom,
    height = 460 / zoom;
  const bounds = [
    Math.max(0, Math.min(1000 - width, center - width / 2)),
    Math.max(0, Math.min(460 - height, y(center) - height / 2)),
    width,
    height,
  ];
  const amber = !confirmed ? "#9aa8ba" : "#0d53af";
  const host = useRef<HTMLDivElement>(null);
  const [pixels, resize] = useState({ w: 0, h: 0, reserved: [] as Box[] });
  useLayoutEffect(() => {
    const canvas = host.current!;
    const controls = Array.from(
      canvas.querySelectorAll<HTMLElement>(
        ".maptools, .routefile, .mapfoot span",
      ),
    );
    const observer = new ResizeObserver(() => {
      const frame = canvas.getBoundingClientRect();
      const reserved = controls.flatMap((control) => {
        const rect = control.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        return [
          {
            x: rect.left - frame.left + rect.width / 2,
            y: rect.top - frame.top + rect.height / 2,
            w: rect.width,
            h: rect.height,
          },
        ];
      });
      resize({ w: frame.width, h: frame.height, reserved });
    });
    observer.observe(canvas);
    controls.forEach((control) => observer.observe(control));
    return () => observer.disconnect();
  }, [!!mapped, wide]);
  const { w, h, reserved } = pixels;
  const paths = useMemo(
    () => (mapped ? [mapped.path(), mapped.path(zone.startM, zone.endM)] : []),
    [mapped, zone.startM, zone.endM],
  );
  const target = mapped?.at(
    vehicles.find((v) => v.id === selected)?.m ?? zone.startM,
  );
  const originX = Math.max(
    0,
    Math.min(1000 - width, (target?.x ?? 500) - width / 2),
  );
  const originY = Math.max(
    0,
    Math.min(460 - height, (target?.y ?? 230) - height / 2),
  );
  const fit = Math.min(w / width, h / height);
  const lanes = !!mapped && !!playback;
  const carScale = lanes
    ? 0.5
    : mapped
      ? 1
      : Math.min(0.86, (21 * fit) / (26 * markerScale(w, h)));
  const laneWidth = markerScale(w, h) * 26;
  const roadWidth = lanes ? (2 * laneWidth) / Math.max(0.01, fit) : 20;
  const pins = vehicles.flatMap((v) => {
    const south = v.direction === "S";
    const x = project(v.m);
    const pt = mapped?.at(v.m);
    if (mapped && !pt) return [];
    if (mapped && pt && lanes) {
      // Smooth the tangent through vertices. Offset only the painted lane,
      // retaining the original distance for the decision and the audit.
      const a = mapped.at(Math.max(0, v.m - 35))!;
      const b = mapped.at(Math.min(mapped.length, v.m + 35))!;
      const heading = Math.atan2(b.y - a.y, b.x - a.x) + (south ? Math.PI : 0);
      return [
        {
          id: v.id,
          south,
          metres: v.m,
          carScale,
          x:
            (pt.x - originX - width / 2) * fit +
            w / 2 +
            (Math.sin(heading) * laneWidth) / 2,
          y:
            (pt.y - originY - height / 2) * fit +
            h / 2 -
            (Math.cos(heading) * laneWidth) / 2,
          angle: (heading * 180) / Math.PI,
        },
      ];
    }
    const slope = Math.tan((heading(x) * Math.PI) / 180);
    const angle = Math.atan((slope * h * width) / (height * w || 1));
    // Project the road normal into screen space. The SVG stretches independently
    // on each axis, so a fixed screen offset is wrong on bends and narrow maps.
    const lane =
      (((south ? -1 : 1) * 12 * Math.hypot(1, slope) * h) / height) *
      Math.cos(angle);
    return [
      {
        id: v.id,
        south,
        metres: v.m,
        carScale: pt ? undefined : carScale,
        x: pt
          ? (pt.x - originX - width / 2) * fit + w / 2
          : ((x - bounds[0]) * w) / width - Math.sin(angle) * lane,
        y: pt
          ? (pt.y - originY - height / 2) * fit + h / 2
          : ((y(x) - bounds[1]) * h) / height + Math.cos(angle) * lane,
        angle: (angle * 180) / Math.PI + (south ? 180 : 0),
      },
    ];
  });
  const { markers, badge, size, font } = placeMarkers(
    pins,
    selected,
    w,
    h,
    mapped
      ? undefined
      : {
          x: ((middle - bounds[0]) * w) / width,
          y: ((y(middle) - bounds[1]) * h) / height,
        },
    reserved,
  );

  return (
    <div ref={host} className={"canvas" + (wide ? " enlarged" : "")}>
      {mapped ? (
        <svg
          className="road"
          aria-label="Imported route and recorded positions"
          viewBox={[originX, originY, width, height].join(" ")}
        >
          <polyline
            points={paths[0]}
            fill="none"
            stroke="#8096ad"
            strokeWidth={roadWidth}
            strokeLinejoin="round"
          />
          <polyline
            points={paths[0]}
            fill="none"
            stroke="white"
            strokeDasharray="7 6"
            strokeWidth="2"
          />
          <polyline
            points={paths[1]}
            fill="none"
            stroke={amber}
            strokeWidth={roadWidth + 2}
            opacity=".8"
          />
        </svg>
      ) : (
        <svg
          viewBox={bounds.join(" ")}
          preserveAspectRatio="none"
          className="road"
          aria-label="Schematic corridor and vehicle positions"
        >
          <defs>
            <linearGradient id={uid + "fade"} x2="0" y2="1">
              <stop stopColor="#ffffff" stopOpacity=".7" />
              <stop offset=".35" stopOpacity="0" />
              <stop offset=".7" stopOpacity="0" />
              <stop offset="1" stopColor="#ffffff" stopOpacity=".55" />
            </linearGradient>
            <radialGradient id={uid + "fog"}>
              <stop stopColor="#ffffff" stopOpacity=".9" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            <pattern
              id={uid + "hatch"}
              width="12"
              height="12"
              patternTransform="rotate(35)"
              patternUnits="userSpaceOnUse"
            >
              <path d="M0 0V12" stroke={amber} strokeWidth="4" opacity=".5" />
            </pattern>
          </defs>
          <Land />
          <rect width="1000" height="460" fill={"url(#" + uid + "fade)"} />
          <g fill="none">
            {[
              [50, "#7d8da3"],
              [45, "#f4f8fb"],
              [42, "#bccad8"],
              [4, "#8394aa"],
            ].map(([w, col]) => (
              <path key={w} d={path} stroke={String(col)} strokeWidth={w} />
            ))}
            <path
              d={path}
              stroke="#ffffff"
              strokeWidth="1.3"
              strokeDasharray="7 5"
            />
            <path
              d={road(left, right)}
              stroke={amber}
              strokeWidth="48"
              opacity=".14"
            />
            <path
              d={road(left, right)}
              stroke={"url(#" + uid + "hatch)"}
              strokeWidth="44"
            />
            <path
              d={road(left, right)}
              stroke={amber}
              strokeWidth="3"
              transform={
                "translate(0 " + (zone.direction === "N" ? 13 : -13) + ")"
              }
            />
          </g>
          {Array.from({ length: 12 }, (_, i) => 60 + i * 86).map((x) => (
            <g
              key={x}
              transform={
                "translate(" + x + " " + y(x) + ") rotate(" + heading(x) + ")"
              }
              stroke="#ffffff"
              strokeWidth="2"
              fill="none"
              opacity=".95"
            >
              <path d="M-3 7l5 5-5 5 M3 -7l-5 -5 5 -5" />
            </g>
          ))}
          <g
            transform={
              "translate(" +
              middle +
              " " +
              y(middle) +
              ") rotate(" +
              heading(middle) +
              ")"
            }
          >
            {confirmed &&
              Array.from({ length: 45 }, (_, i) => (
                <ellipse
                  key={i}
                  cx={Math.sin(i * 4.35) * (right - left) * 0.48}
                  cy={Math.cos(i * 8) * 40}
                  rx={48 + (i % 6) * 8}
                  ry={11 + (i % 5) * 6}
                  opacity=".3"
                  fill={"url(#" + uid + "fog)"}
                />
              ))}
          </g>
          {[left, right].map((x) => (
            <g
              key={x}
              transform={
                "translate(" + x + " " + y(x) + ") rotate(" + heading(x) + ")"
              }
              stroke={amber}
            >
              <path d="M0 -49V49" strokeDasharray="4 3" strokeWidth="2" />
              <circle cy="-49" r="3" fill={amber} />
              <circle cy="49" r="3" fill={amber} />
            </g>
          ))}
        </svg>
      )}
      <svg
        key={
          (runId ?? "preview") +
          (mapped ? "route" : extent.min + "/" + extent.max)
        }
        className="pins"
        aria-label="Fleet markers"
      >
        {badge && (
          <g transform={"translate(" + badge.x + " " + badge.y + ")"}>
            <rect
              x={-badge.w / 2}
              y={-badge.h / 2}
              width={badge.w}
              height={badge.h}
              rx="5"
              stroke={amber}
              fill="#fff"
            />
            <text
              y={4}
              fill={stale ? "#637184" : "#0d53af"}
              fontSize={font}
              textAnchor="middle"
              className="maplabel"
            >
              {stale ? "Last zone" : confirmed ? "Fog zone" : "Test zone"} ·{" "}
              {Math.round(zone.endM - zone.startM)} m
            </text>
          </g>
        )}
        {markers.map(
          ({ id, x, y, anchor, angle, south, metres, name, label }) => {
            const focus = id === selected;
            const col = focus ? "#0d53af" : south ? "#6b7a90" : "#ffffff";
            const dx = anchor.x - x,
              dy = anchor.y - y;
            return (
              <g
                key={JSON.stringify([id, Math.sign(dx), Math.sign(dy)])}
                data-vehicle={id}
                data-metres={metres}
                onClick={() => select(id)}
                style={{
                  transform: "translate(" + x + "px," + y + "px)",
                  transition:
                    animate && zoom === 1 ? "transform 215ms linear" : "none",
                }}
              >
                <title>
                  {id} · {south ? "South" : "North"} · {metres} m
                </title>
                {(dx !== 0 || dy !== 0) && (
                  <>
                    <line
                      x2={dx}
                      y2={dy}
                      stroke="#164880"
                      strokeDasharray="3 2"
                    />
                    <circle cx={dx} cy={dy} r="3" fill="#164880" />
                  </>
                )}
                {name && (
                  <line
                    x2={name.x - x}
                    y2={name.y - y}
                    stroke={focus ? col : "#7d8da3"}
                  />
                )}
                <g
                  className="marker-body"
                  transform={
                    "scale(" + size * carScale + ") rotate(" + angle + ")"
                  }
                >
                  {focus && (
                    <circle
                      r="16"
                      stroke={col}
                      fill={col}
                      fillOpacity=".12"
                      strokeOpacity=".55"
                    />
                  )}
                  {mapped && !lanes ? (
                    <circle
                      r={focus ? 12 : 9}
                      fill={focus ? col : "#334761"}
                      stroke="white"
                      strokeWidth="2"
                    />
                  ) : (
                    <>
                      <rect
                        x="-21"
                        y="-10"
                        width="42"
                        height="20"
                        rx="4"
                        fill="#0c1a34"
                      />
                      <rect
                        x="-19"
                        y="-8"
                        width="26"
                        height="16"
                        rx="2"
                        fill={col}
                      />
                      <path d="M9 -8H16L21 -4V4L16 8H9Z" fill={col} />
                      <path d="M15 -6L18 -4V4L15 6Z" fill="#0c1a34" />
                      <path
                        d="M-15 -4H3M-15 0H3M-15 4H3"
                        stroke="#0c1a34"
                        opacity=".22"
                      />
                    </>
                  )}
                </g>
                {name && (
                  <g
                    className="marker-name"
                    transform={
                      "translate(" + (name.x - x) + " " + (name.y - y) + ")"
                    }
                  >
                    <rect
                      width={name.w}
                      height={name.h}
                      x={-name.w / 2}
                      y={-name.h / 2}
                      rx="4"
                      fill={focus ? col : "#fff"}
                      stroke={focus ? col : "#bac7d3"}
                    />
                    <text
                      fontSize={font}
                      fontWeight="600"
                      y="4"
                      textAnchor="middle"
                      className="maplabel"
                      fill={focus ? "white" : "#0c1a34"}
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          },
        )}
      </svg>
      {!browserDemo && (
        <div
          className="routefile"
          hidden={!track && !issue}
          style={{
            display: archiveRoute || (!track && !issue) ? "none" : undefined,
          }}
        >
          <label>
            {track ? "Replace route" : "Load route"}
            <input
              id={uid + "track"}
              aria-label="GeoJSON route"
              type="file"
              accept=".geojson,.json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = "";
                try {
                  if (file.size > 2000000)
                    throw Error("Use a track below 2 MB.");
                  route(readRoute(await file.text()));
                  problem("");
                  setZoom(1);
                } catch (e) {
                  problem(String(e));
                }
              }}
            />
          </label>
          {track && (
            <button
              onClick={() => {
                route(undefined);
                problem("");
                setZoom(1);
              }}
            >
              Reset
            </button>
          )}
          <small>
            {issue ||
              (track && !mapped
                ? "Track ends before zone"
                : mapped
                  ? "North up · " + Math.round(mapped.length) + " m"
                  : "GeoJSON · south to north")}
          </small>
        </div>
      )}
      <div className="maptools">
        {!browserDemo && (
          <button
            hidden={!!archiveRoute}
            disabled={!!archiveRoute}
            title="Load route · GeoJSON south to north"
            aria-label="Load route"
            onClick={() => document.getElementById(uid + "track")?.click()}
          >
            <FileUp />
          </button>
        )}
        {[
          [Plus, () => setZoom(Math.min(2.5, zoom + 0.5)), "Zoom in"],
          [Minus, () => setZoom(Math.max(1, zoom - 0.5)), "Zoom out"],
          [LocateFixed, () => setZoom(1), "Fit fleet"],
          [wide ? Minimize2 : Maximize2, () => enlarge(!wide), "Expand map"],
        ].map(([Icon, click, label]: any) => (
          <button key={label} onClick={click} aria-label={label} title={label}>
            <Icon />
          </button>
        ))}
      </div>
      {mapped ? (
        <div className="mapfoot">
          <span>
            Imported route · {markers.length}/{vehicles.length} shown
          </span>
          <span>
            {zone.direction} · {zone.startM}–{zone.endM} m
          </span>
        </div>
      ) : (
        <div className="mapfoot">
          <span>
            ← South
            {markers.length < vehicles.length && w < 600
              ? " · " + markers.length + "/" + vehicles.length + " shown"
              : ""}
          </span>
          <span>
            {markers.length < vehicles.length
              ? markers.length + " of " + vehicles.length + " shown · "
              : ""}
            Schematic · {zone.id} ·{" "}
            {((extent.max - extent.min) / 1000).toFixed(2)} km
          </span>
          <span>North →</span>
        </div>
      )}
    </div>
  );
}

// The player polls more often than the replay advances. Skip identical snapshots.
export const Corridor = memo(
  CorridorView,
  (a, b) =>
    a.runId === b.runId &&
    a.selected === b.selected &&
    a.select === b.select &&
    a.animate === b.animate &&
    a.playback === b.playback &&
    a.archiveRoute === b.archiveRoute &&
    a.extent === b.extent &&
    a.stale === b.stale &&
    a.confirmed === b.confirmed &&
    a.zone.id === b.zone.id &&
    a.zone.direction === b.zone.direction &&
    a.zone.startM === b.zone.startM &&
    a.zone.endM === b.zone.endM &&
    a.vehicles.length === b.vehicles.length &&
    a.vehicles.every(
      (v, i) =>
        v.id === b.vehicles[i].id &&
        v.m === b.vehicles[i].m &&
        v.direction === b.vehicles[i].direction,
    ),
);
