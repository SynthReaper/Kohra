import { readRoute } from "./route";
import { memo, useState, useId } from "react";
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
export function Corridor({
  vehicles,
  zone,
  stale,
  confirmed,
  selected,
  select,
}: {
  vehicles: Vehicle[];
  zone: Zone;
  stale: boolean;
  confirmed: boolean;
  selected: string;
  select: (v: string) => void;
}) {
  const uid = useId().replaceAll(":", "");
  const [zoom, setZoom] = useState(1),
    [wide, enlarge] = useState(false);
  const [track, route] = useState<ReturnType<typeof readRoute>>(),
    [issue, problem] = useState("");
  const mapped = track && track.length >= zone.endM ? track : null;
  const low = Math.min(zone.startM - 100, ...vehicles.map((v) => v.m)),
    high = Math.max(zone.endM + 100, ...vehicles.map((v) => v.m));
  const offset =
    zone.id === "nh44-demo" && zone.startM === 1000 && low >= -80 && high < 1770
      ? 0
      : low;
  const span = offset === 0 ? Math.max(1700, high) : high - low;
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
  const visible =
    vehicles.length <= 14
      ? vehicles
      : vehicles
          .filter((v) => v.id !== selected)
          .slice(0, 13)
          .concat(vehicles.filter((v) => v.id === selected));
  return (
    <div className={"canvas" + (wide ? " enlarged" : "")}>
      {mapped ? (
        <svg
          className="road"
          aria-label="Imported route and recorded positions"
          viewBox={[500 - width / 2, 230 - height / 2, width, height].join(" ")}
        >
          <polyline
            points={mapped.path()}
            fill="none"
            stroke="#8096ad"
            strokeWidth="20"
            strokeLinejoin="round"
          />
          <polyline
            points={mapped.path()}
            fill="none"
            stroke="white"
            strokeDasharray="7 6"
            strokeWidth="2"
          />
          <polyline
            points={mapped.path(zone.startM, zone.endM)}
            fill="none"
            stroke={amber}
            strokeWidth="22"
            opacity=".8"
          />
          {vehicles.map((v) => {
            const pt = mapped.at(v.m);
            if (!pt) return null;
            const focus = v.id === selected;
            return (
              <g
                key={v.id}
                transform={"translate(" + pt.x + " " + pt.y + ")"}
                onClick={() => select(v.id)}
                style={{ cursor: "pointer" }}
              >
                <title>
                  {v.id} · {v.direction} · {v.m} m
                </title>
                <circle
                  r={focus ? 12 : 8}
                  stroke="#fff"
                  strokeWidth="2"
                  fill={focus ? "#0d53af" : "#334761"}
                />
                {(focus || vehicles.length <= 10) && (
                  <text
                    x={v.direction === "N" ? 18 : -18}
                    y="5"
                    textAnchor={v.direction === "N" ? "start" : "end"}
                    fontSize="16"
                    fontWeight="600"
                    fill="#122344"
                  >
                    {v.id.slice(0, 8)} · {v.direction}
                  </text>
                )}
              </g>
            );
          })}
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
          <g
            transform={
              "translate(" +
              Math.min(902, Math.max(middle, 98)) +
              " " +
              Math.max(40, y(middle) - 90) +
              ")"
            }
          >
            <rect
              x="-87"
              y="-18"
              width="174"
              height="36"
              rx="4.3"
              stroke={amber}
              fill="#ffffff"
            />
            <text
              fill={amber}
              fontWeight="600"
              textAnchor="middle"
              y="5"
              fontSize="14"
              className="maplabel"
            >
              {stale ? "Last zone" : confirmed ? "Fog zone" : "Test zone"} ·{" "}
              {Math.round(zone.endM - zone.startM)} m
            </text>
          </g>
          {visible.map((v, i) => {
            const x = project(v.m),
              south = v.direction === "S",
              cy = y(x) + (south ? -12 : 12),
              h = south ? -71 : 71,
              focus = selected === v.id,
              col = focus ? "#0d53af" : south ? "#6b7a90" : "#ffffff";
            return (
              <g
                key={v.id}
                onClick={() => select(v.id)}
                style={{ cursor: "pointer" }}
                transform={"translate(" + x + " " + cy + ")"}
              >
                <g
                  transform={"rotate(" + (heading(x) + (south ? 180 : 0)) + ")"}
                >
                  {focus && (
                    <circle
                      r="30"
                      fill={col}
                      fillOpacity=".12"
                      stroke={col}
                      strokeOpacity=".55"
                    />
                  )}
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
                </g>
                {(vehicles.length < 6 || focus) && (
                  <>
                    <path
                      d={"M0 " + (south ? -15 : 15) + "V" + h}
                      stroke={focus ? col : "#0c1a34"}
                      strokeOpacity={focus ? 1 : 0.45}
                      strokeWidth="1.5"
                    />
                    <rect
                      x="-43"
                      y={h - 16}
                      width="86"
                      height="32"
                      rx="4.3"
                      fill={focus ? col : "#ffffff"}
                      stroke={focus ? col : "rgba(12,26,52,.22)"}
                    />
                    <text
                      y={h + 5}
                      fill={focus ? "#ffffff" : "#0c1a34"}
                      fontSize="13"
                      textAnchor="middle"
                      fontWeight="600"
                      className="maplabel"
                    >
                      {v.id.length < 4 ? "Cab " + v.id : v.id.slice(0, 8)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <div
        className="routefile"
        hidden={!track && !issue}
        style={{ display: !track && !issue ? "none" : undefined }}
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
                if (file.size > 2000000) throw Error("Use a track below 2 MB.");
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
      <div className="maptools">
        <button
          title="Load route · GeoJSON south to north"
          aria-label="Load route"
          onClick={() => document.getElementById(uid + "track")?.click()}
        >
          <FileUp />
        </button>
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
            Imported route · {vehicles.filter((v) => !mapped.at(v.m)).length}{" "}
            off track
          </span>
          <span>
            {zone.direction} · {zone.startM}–{zone.endM} m
          </span>
        </div>
      ) : (
        <div className="mapfoot">
          <span>← South</span>
          <span>
            {vehicles.length > 14
              ? "14 of " + vehicles.length + " shown · "
              : ""}
            Schematic · {zone.id}
          </span>
          <span>North →</span>
        </div>
      )}
    </div>
  );
}
