import { drawCap, drawDrift, mountSnow } from "../shared/snow";
import { extent, replayHorizon, scriptedFleet } from "./extent";
import { useEffect, useState, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  CloudFog,
  Radio,
  Volume2,
  Play,
  RotateCcw,
  Truck,
  Camera,
  History,
  Route,
  Copy,
  Unplug,
  PlugZap,
  ShieldCheck,
  Settings2,
  X,
  ChevronRight,
  Activity,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/inter";
import { History as AuditHistory } from "./History";
import { VideoInput } from "./VideoInput";
import { useMediaTime } from "./playback";
import { fleetAt, pastTrack, readFrame, type Recording } from "./recording";
import { Inspect } from "./Inspect";
import {
  Map as MapIcon,
  ScanLine,
  Download,
  Maximize2,
  Clock3,
  Eye,
  VolumeX,
} from "lucide-react";
import {
  browserDemo,
  Player,
  health,
  preview,
  download,
  type Vehicle,
  type Input,
  type Settings,
  type Snapshot,
} from "./client";
import { roadVideo, stillAsset } from "./media";
import { Corridor } from "./Corridor";
import "./style.css";
const BASE = import.meta.env.BASE_URL; // "/" locally, "/Kohra/" on GitHub Pages
const reasons: Record<string, string> = {
  APPROACHING: "Approaching fog",
  OPPOSITE_DIRECTION: "Opposite direction",
  PASSED_ZONE: "Past the zone",
  CONFLICT: "Conflicting readings",
  ALREADY_ISSUED: "Already authorized",
  NO_CONFIRMED_FOG: "No confirmed fog",
  UNKNOWN: "Uncertain evidence",
  DEADLINE_PASSED: "Playback window closed",
  IN_ZONE: "Inside zone",
};
const statuses: Record<string, string> = {
  CONFIRMED: "Dense fog",
  CONFLICT: "Conflicting readings",
  UNKNOWN: "Unknown",
  PENDING: "Checking evidence",
  NO_CONFIRMED_FOG: "No confirmed fog",
  READY: "Ready to replay",
};
const stamp = (ms: number) =>
  String(Math.floor(ms / 60000)).padStart(2, "0") +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
  "." +
  String(Math.floor((ms % 1000) / 100));
const scenes = {
  fog: "Fog event",
  highway: "Clear image",
  mist: "Uncertain image",
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Pixel snow from the story page: a falling layer behind the console and a drift on every card. */
function useSnow(title: string) {
  const cap = useRef<HTMLCanvasElement>(null);
  const paint = useRef(() => {});
  paint.current = () => {
    document
      .querySelectorAll<HTMLCanvasElement>("canvas.drift")
      .forEach((c, i) => drawDrift(c, 71 + i * 37));
    const c = cap.current;
    if (c?.parentElement) drawCap(c, c.parentElement, title);
  };
  useEffect(() => {
    const sky = document.querySelector<HTMLCanvasElement>(".skysnow")!;
    const snow = mountSnow(sky, reduced, 0.35);
    const ro = new ResizeObserver(() => {
      snow.resize();
      paint.current();
    });
    ro.observe(document.body);
    void document.fonts.ready.then(() => paint.current());
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    void document.fonts.ready.then(() => paint.current());
  }, [title]);
  return cap;
}
const Drift = () => <canvas className="pixel drift" aria-hidden />;
function App() {
  const [s, set] = useState<Snapshot>(),
    [age, setAge] = useState(0),
    [err, error] = useState(""),
    [model, setModel] = useState("warming"),
    [execution, setExecution] = useState("sam"),
    [sam, policy] = useState("warming");
  const [mode, setMode] = useState<Settings["mode"]>("local"),
    [scene, setScene] = useState<keyof typeof scenes>("fog");
  const [armed, arm] = useState(false),
    [guided, guide] = useState(true),
    [block, deny] = useState(false),
    [busy, wait] = useState(false);
  const [panel, show] = useState(""),
    dialog = useRef<HTMLDialogElement>(null);
  const [p] = useState(
    () =>
      new Player((v, a) => {
        set(v);
        setAge(a);
      }, error),
  );
  useEffect(() => {
    const id = setInterval(() => void p.tick(), 200);
    const check = () =>
      health()
        .then((h) => {
          if (h.consoleVersion !== 2) {
            policy("outdated");
            setModel("offline");
            error(
              "The local server is outdated. Restart run.ps1 and refresh this tab.",
            );
            return;
          }
          setExecution(h.execution ?? "sam");
          if (h.vision === "disabled") setMode("saved");
          setModel(h.vision);
          policy(h.policy);
        })
        .catch(() => {
          setModel("offline");
          policy("offline");
        });
    void check();
    const timer = browserDemo ? undefined : setInterval(check, 3500);
    return () => {
      clearInterval(timer);
      clearInterval(id);
      p.stop();
    };
  }, [p]);
  useEffect(() => {
    if (panel) dialog.current?.showModal();
    else dialog.current?.close();
  }, [panel]);
  const [base, load] = useState<Awaited<ReturnType<typeof preview>>>();
  const device = s?.scene === "stream";
  const recording = s?.scene === "recording";
  const inspection = s?.scene === "inspection" || device || recording;
  const horizon = base ? replayHorizon(base.zone, base.vehicles) : 0;
  const complete = !!s && !inspection && !!horizon && s.nowMs >= horizon * 1000;
  useEffect(() => {
    if (complete && p.state?.id === s?.id) p.stop();
  }, [complete, p, s?.id]);
  const stale =
    complete || (!!s && (s.nowMs - s.capturedMs + age >= 6000 || age >= 2000));
  const status = stale ? "UNKNOWN" : (s?.status ?? "READY");

  const active = !!s && !p.stopped && !complete;
  const policyLabel = browserDemo
    ? "Demo decision"
    : execution === "embedded"
      ? "Embedded policy"
      : execution === "lambda"
        ? "AWS Lambda"
        : "AWS SAM · Lambda";
  async function enableOrContinue() {
    if (p.armed) return;
    try {
      await p.arm();
      arm(true);
    } catch {
      error("Audio unavailable. Analysis will continue silently.");
    }
  }
  const start = async () => {
    wait(true);
    error("");
    try {
      await enableOrContinue();
      p.stop();
      p.guided = guided;
      p.block = block;
      set(undefined);
      setRecord(undefined);
      photo("");
      await p.start({ mode, scene });
    } catch (e) {
      error(String(e));
    } finally {
      wait(false);
    }
  };
  const toggle = () => {
    if (s) {
      p.guided = false;
      guide(false);
      void p.control(s.feed ? "cut" : "restore").catch((e) => error(String(e)));
    }
  };
  const frame = s?.frame ?? (scene === "fog" ? "dawn" : scene);
  const disabled =
    busy || sam !== "ready" || (mode === "local" && model !== "ready");
  const elapsed = s ? Math.min(6000, s.nowMs - s.capturedMs + age) : 0;
  useEffect(() => {
    preview()
      .then(load)
      .catch((e) => error(String(e)));
  }, []);
  const [selected, select] = useState(""),
    [inputPhoto, photo] = useState(""),
    [query, filter] = useState("");
  const asset = stillAsset(frame);
  const evidenceImage = inspection
    ? inputPhoto
    : asset
      ? BASE + asset
      : undefined;
  const zone = s?.zone ?? base?.zone;
  const [record, setRecord] = useState<Recording>(),
    [paused, pause] = useState(false),
    [videoMode, videoTab] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const playback = useMemo(
    () => (recording && record?.realtime ? { clip: record, video } : undefined),
    [recording, record],
  );
  const mediaMs = useMediaTime(playback, 80);
  const [ended, finish] = useState(false);
  const finalPositions =
    playback && (ended || pastTrack(playback.clip.points, mediaMs));
  const vehicles = playback
    ? fleetAt(
        playback.clip.points,
        Math.max(mediaMs, playback.clip.points[0].offsetMs),
      )
    : s && !inspection
      ? scriptedFleet(s.vehicles, s.nowMs)
      : (s?.vehicles ?? base?.vehicles ?? []);
  const next = playback?.clip.points[s?.sample ?? 0];
  const due = !playback || (!!next && mediaMs >= next.offsetMs);
  // Dense CSV files can outpace the local model. Hold the media clock at
  // the next measurement until the previous policy evaluation finishes.
  const buffering = !!playback && !!next && due && s?.status === "PENDING";
  useEffect(() => {
    if (!playback) return;
    const el = video.current!;
    let cancelled = false;
    let url: string | undefined;
    void roadVideo(playback.clip.file)
      .then((media) => {
        if (cancelled) return;
        url = URL.createObjectURL(media);
        el.src = url;
        el.currentTime = playback.clip.points[0].offsetMs / 1000;
      })
      .catch((e) => {
        if (!cancelled) error(String(e));
      });
    p.canPlay = (state) => {
      if (
        el.paused ||
        el.ended ||
        pastTrack(playback.clip.points, el.currentTime * 1000) ||
        el.currentTime * 1000 < (state.offsetMs ?? 0) ||
        (state.matchedUtcMs != null &&
          el.currentTime * 1000 - (state.offsetMs ?? 0) >= 2000)
      )
        return false;
      const cab = fleetAt(playback.clip.points, el.currentTime * 1000).find(
        (v) => v.id === state.monitor,
      );
      return (
        !!cab &&
        cab.speedMps > 0 &&
        cab.direction === state.zone.direction &&
        (cab.direction === "N"
          ? cab.m < state.zone.startM
          : cab.m > state.zone.endM)
      );
    };
    return () => {
      cancelled = true;
      p.canPlay = undefined;
      el.pause();
      el.removeAttribute("src");
      el.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [playback, p]);
  useEffect(() => {
    if (!playback || ended) return;
    const el = video.current!;
    if (paused || buffering || s?.error) {
      el.pause();
      return;
    }
    let active = true;
    void el.play().catch(() => {
      if (active) {
        pause(true);
        error("Playback stopped. Resume or choose another video.");
      }
    });
    return () => {
      active = false;
    };
  }, [playback, paused, buffering, ended, s?.error]);
  const [inputFleet, storeFleet] = useState<Vehicle[]>([]);

  const scale = useMemo(() => {
    if (!zone) return undefined;
    if (recording && record)
      return extent(
        zone,
        record.points.flatMap((point) => point.vehicles),
      );
    if (inspection) return extent(zone, inputFleet, device ? 0 : 6);
    return extent(zone, base?.vehicles ?? [], horizon);
  }, [
    zone?.startM,
    zone?.endM,
    recording,
    record,
    inspection,
    device,
    base,
    horizon,
    inputFleet,
  ]);
  const focus =
    vehicles.find((v) => v.id === selected) ??
    vehicles.find((v) => v.id === s?.monitor) ??
    vehicles[0];
  const warn = s?.warnings.find((w) => w.cab === s.monitor);
  const decisions = new Map(s?.decisions.map((r) => [r.vehicle, r]));
  const receipts = new Map(s?.warnings.map((w) => [w.cab, w]));
  const dist = (v: Vehicle) =>
    !zone ? 0 : zone.direction === "N" ? zone.startM - v.m : v.m - zone.endM;
  const title = recording
    ? s?.matchedUtcMs
      ? s.matchMode === "coverage"
        ? "Coverage match"
        : "Strict match"
      : "CSV simulation"
    : device
      ? "Sensor capture"
      : s?.station
        ? "Station simulation"
        : inspection
          ? "Photo inspection"
          : "Panipat corridor";
  const cap = useSnow(title);
  const advancing = useRef(false);
  useEffect(() => {
    if (
      !recording ||
      !record ||
      !due ||
      paused ||
      !s ||
      s.sample >= record.points.length ||
      s.error ||
      busy ||
      s.status === "PENDING" ||
      advancing.current
    )
      return;
    if (
      !playback &&
      warn?.sample === s.sample &&
      !warn.expired &&
      warn.started === null &&
      warn.blocked === null &&
      !stale
    )
      return;
    const id = s.id;
    const timer = setTimeout(
      async () => {
        if (advancing.current || p.state?.id !== id || p.stopped) return;
        advancing.current = true;
        try {
          const obs = await readFrame(record.file, record.points[s.sample]);
          if (p.state?.id !== id || p.stopped) return;
          await p.append(obs);
          if (p.state?.id === id) photo("data:image/jpeg;base64," + obs.image);
        } catch (e) {
          pause(true);
          error(String(e));
        } finally {
          advancing.current = false;
        }
      },
      playback ? 0 : 600,
    );
    return () => clearTimeout(timer);
  }, [
    recording,
    record,
    due,
    playback,
    paused,
    s?.id,
    s?.sample,
    s?.status,
    s?.error,
    busy,
    warn?.started,
    warn?.expired,
    warn?.blocked,
    stale,
    p,
  ]);
  async function analyze(input: Input, url: string, clip?: Recording) {
    if (model !== "ready") {
      error("Local inference is unavailable");
      show("");
      return;
    }
    wait(true);
    error("");
    try {
      await enableOrContinue();
      p.stop();
      p.guided = false;
      p.block = false;
      set(undefined);
      await p.start({ mode: "local", scene: "fog" }, input);
      storeFleet(input.observation.vehicles);
      finish(false);
      setRecord(clip);
      pause(false);
      photo(url);
      select(input.monitor);
      filter("");
      show("");
    } catch (e) {
      error(String(e));
      show("");
    } finally {
      wait(false);
    }
  }
  const trace = () => s && download(s.id).catch((e) => error(String(e)));
  return (
    <>
      <canvas className="pixel skysnow" aria-hidden />
      <header>
        <div className="wrap nav">
          <a className="brand" href={BASE} aria-label="Kohra home">
            <svg viewBox="0 0 44 40" width="40" height="38" aria-hidden>
              <path
                fill="currentColor"
                d="M2 34L17 5h7L9 34zm11 0L28 5h14L24 21l9 13h-9l-5-8-4 8z"
              />
              <path
                stroke="currentColor"
                strokeWidth="3"
                d="M32 20h11m-8 6h7"
              />
            </svg>
            Kohra
          </a>
          <div className="navtabs">
            <span>
              <MapIcon />
              Dispatch
            </span>
            <button className="plain" onClick={() => show("Event log")}>
              <History />
              Event log
            </button>
            <a className="plain storylink" href={BASE}>
              <CloudFog />
              Story
            </a>
          </div>
          <div className="spacer" />
          <a
            className="plain gh"
            href="https://github.com/SynthReaper/Kohra"
            target="_blank"
            rel="noopener"
            aria-label="Kohra on GitHub"
            title="Kohra on GitHub"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
              />
            </svg>
          </a>
          {!browserDemo && (
            <button
              className="upload"
              onClick={() => {
                videoTab(false);
                show("Evidence inputs");
              }}
              disabled={
                !base || busy || sam !== "ready" || model === "disabled"
              }
            >
              <ScanLine />
              {model === "disabled" ? "Saved replay only" : "Sensor inputs"}
            </button>
          )}
          <button
            title="Replay settings"
            aria-label="Replay settings"
            className="icon"
            onClick={() => show("Replay settings")}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <div>
            <div className="kicker">
              <span className="shield">{inspection ? "TEST" : "NH 44"}</span>{" "}
              {inspection ? "Custom zone" : "Haryana"} <ChevronRight />{" "}
              {recording
                ? s?.matchedUtcMs
                  ? "GPS fleet"
                  : "CSV fleet"
                : inspection
                  ? "Simulated fleet"
                  : "Scripted fleet replay"}
            </div>
            <h1>
              <canvas className="pixel cap" ref={cap} aria-hidden />
              {title}
            </h1>
          </div>
          <div className="buttons">
            <button
              disabled={active || armed}
              onClick={() =>
                p
                  .arm()
                  .then(() => arm(true))
                  .catch(() =>
                    error("Audio blocked. Allow playback and retry."),
                  )
              }
            >
              <Volume2 />
              {armed ? "Audio enabled" : "Enable audio"}
            </button>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => {
                select("");
                filter("");
                void start();
              }}
            >
              {s && !inspection ? <RotateCcw /> : <Play fill="currentColor" />}
              {busy
                ? "Starting…"
                : disabled
                  ? sam !== "ready"
                    ? "Policy " + sam
                    : "Model " + model
                  : s && !inspection
                    ? "Restart replay"
                    : "Start replay"}
            </button>
          </div>
        </div>
        {browserDemo && (
          <aside className="browser-demo">
            <div>
              <strong>Browser demo</strong>
              <span>
                {s?.feed === false && stale && !complete
                  ? "Evidence expired. Restore the feed to check for repeats."
                  : "Saved predictions · No live AWS calls"}
              </span>
            </div>
            <div>
              <span>For uploads, sensors and local inference</span>
              <a
                href="https://github.com/SynthReaper/Kohra#full-local-setup-with-aws-sam"
                target="_blank"
                rel="noopener noreferrer"
              >
                Run locally with AWS SAM
              </a>
            </div>
          </aside>
        )}
        {!browserDemo && sam === "offline" && BASE !== "/" && (
          <div role="alert">
            <span>
              Static preview. Live replay needs the Kohra server.{" "}
              <a href="https://github.com/SynthReaper/Kohra/blob/main/JUDGING.md">
                Watch the demo or run it locally
              </a>
            </span>
          </div>
        )}
        {err && (
          <div role="alert">
            {err}
            <button onClick={() => error("")}>Dismiss</button>
          </div>
        )}
        <div className="upper">
          <section className="map">
            <Drift />
            <div className="clip">
              <div className="bar">
                <h2>
                  <Route />
                  Corridor view
                </h2>
                <span className="rule" />
                <span className="hint">{vehicles.length} vehicles</span>
                <span className="spacer" />
                <span
                  role="status"
                  className={"status " + status}
                  title={
                    status === "CONFLICT"
                      ? "Camera and visibility sensor disagree. Warning withheld."
                      : status === "UNKNOWN" && !s?.feed
                        ? "Feed disconnected. The last evidence expired."
                        : undefined
                  }
                >
                  {s?.station && status === "CONFIRMED"
                    ? "Simulated fog"
                    : statuses[status]}
                </span>
              </div>
              {zone && scale && (
                <Corridor
                  runId={s?.id}
                  playback={playback}
                  archiveRoute={recording ? record?.archiveRoute : undefined}
                  animate={!!s && !inspection && !reduced}
                  extent={scale}
                  vehicles={vehicles}
                  zone={zone}
                  stale={status === "UNKNOWN"}
                  confirmed={status === "CONFIRMED"}
                  selected={focus?.id}
                  select={select}
                />
              )}
              <div className="controls">
                <span
                  className="timer"
                  title={
                    recording
                      ? playback
                        ? "Video playback time"
                        : "Video timestamp of this sample"
                      : "Processing time since start"
                  }
                >
                  <Activity />
                  {recording
                    ? "Video " + stamp(playback ? mediaMs : (s?.offsetMs ?? 0))
                    : stamp(s?.nowMs ?? 0)}
                </span>
                <div className="spacer" />
                {complete ? (
                  <button onClick={() => show("Event log")}>
                    Replay complete · View log
                  </button>
                ) : inspection ? (
                  <button onClick={trace}>
                    <Download />
                    Export analysis
                  </button>
                ) : (
                  <>
                    <button
                      title="Resend the last reading. The count shows suppressed duplicates."
                      disabled={!s?.decisions.length}
                      onClick={() =>
                        p.control("duplicate").catch((e) => error(String(e)))
                      }
                    >
                      <Copy />
                      Duplicate{s?.duplicates ? " · " + s.duplicates : ""}
                    </button>
                    <button disabled={!s} onClick={toggle}>
                      {s?.feed === false ? <PlugZap /> : <Unplug />}
                      {s?.feed === false ? "Restore feed" : "Cut feed"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
          <section className="evidence">
            <Drift />
            <div className="clip">
              <div className="bar">
                <h2>
                  <Camera />
                  Evidence
                </h2>
                <span className="spacer" />
                <small>
                  {s ? "S" + String(s.sample).padStart(2, "0") : "PREVIEW"}
                </small>
              </div>
              <button
                className="photo"
                onClick={() => show("Camera evidence")}
                aria-label="Inspect camera image"
              >
                {playback ? (
                  <video
                    ref={video}
                    muted
                    playsInline
                    onEnded={() => finish(true)}
                    aria-label="Synchronized road video"
                  />
                ) : (
                  <img
                    key={frame}
                    src={evidenceImage}
                    alt="Source road scene"
                  />
                )}
                <span>
                  {inspection
                    ? recording
                      ? (playback ? "AI sample " : "Video ") +
                        stamp(s?.offsetMs ?? 0)
                      : device
                        ? "Camera snapshot"
                        : "User photo"
                    : "Weather reference · " +
                      (frame === "mist"
                        ? "Sri Lanka"
                        : frame === "highway"
                          ? "Delhi–Gurgaon"
                          : "Delhi")}
                </span>
                <Maximize2 />
              </button>
              <div className="facts">
                <div>
                  <span>
                    <ScanLine />
                    {stale ? "Last · " : ""}
                    {(s?.mode ?? mode) === "local" ? "Local AI" : "Saved AI"}
                  </span>
                  <b>
                    {s?.camera
                      ? s.camera.score === null
                        ? "Tunnel likely · unknown"
                        : s.camera.score < 0.6
                          ? "Uncertain"
                          : s.camera.label.replace("rain/strom", "rain/storm") +
                            " · " +
                            (s.camera.score * 100).toFixed(1) +
                            "%"
                      : "Awaiting frame"}
                  </b>
                </div>
                <div>
                  <span>
                    <Eye />
                    {recording
                      ? s?.matchedUtcMs
                        ? "Station visibility"
                        : "CSV visibility"
                      : device
                        ? "Device visibility"
                        : s?.station
                          ? "VIDP observation"
                          : inspection
                            ? "Manual visibility"
                            : "Simulated visibility"}
                  </span>
                  <b>{s ? s.visibility + " m" : "—"}</b>
                </div>
                <div>
                  <span>
                    <Clock3 />
                    {stale && s?.lastConfirmed != null
                      ? "Last confirmed"
                      : recording
                        ? "Analysis / AI arrival"
                        : "Capture / AI arrival"}
                  </span>
                  <b>
                    {stale && s?.lastConfirmed != null
                      ? stamp(s.lastConfirmed)
                      : s
                        ? stamp(s.capturedMs) +
                          " / " +
                          (s.arrivedMs !== null ? stamp(s.arrivedMs) : "…")
                        : "—"}
                  </b>
                </div>
                <div>
                  <span>
                    <Radio />
                    {s?.feed === false
                      ? browserDemo
                        ? "Feed paused"
                        : "Evidence offline"
                      : "Evidence age"}
                  </span>
                  <b>
                    {!s
                      ? "—"
                      : stale
                        ? "Expired or offline"
                        : (elapsed / 1000).toFixed(1) + " / 6 s"}
                  </b>
                </div>
                <progress
                  max={6000}
                  value={s && !stale ? 6000 - elapsed : 0}
                  aria-label="Remaining evidence lifetime"
                />
              </div>
            </div>
          </section>
        </div>
        {recording && record && s && (
          <div className="report review">
            <strong>
              {record.file.name} · {playback ? "Sample " : ""}
              {stamp(s.offsetMs ?? 0)}
              {finalPositions && " · Track ended · Last known positions"}
            </strong>
            <span>
              Frame {s.sample} of {record.points.length} ·{" "}
              {s.error
                ? "Failed"
                : paused
                  ? "Paused"
                  : buffering
                    ? "Waiting for analysis"
                    : s.status === "PENDING"
                      ? "Analyzing"
                      : s.sample === record.points.length &&
                          (!playback || ended)
                        ? "Complete"
                        : playback
                          ? "Playing 1x"
                          : "Running"}
            </span>
            {(playback ? !ended : s.sample < record.points.length) && (
              <button onClick={() => pause(!paused)}>
                {paused ? "Resume" : "Pause"}
              </button>
            )}
            <button onClick={() => show("Event log")}>Review decisions</button>
          </div>
        )}
        {s?.station && (
          <aside className="report">
            <strong>
              Simulation only · Delhi airport (VIDP) ·{" "}
              {new Date(s.station.observedAt).toLocaleString()}
            </strong>
            <p>
              NOAA airport visibility paired with a separate photo. This result
              describes a hypothetical event.
            </p>
            <code>{s.station.raw}</code>
          </aside>
        )}
        <section className="fleet">
          <Drift />
          <div className="clip">
            <div className="bar">
              <h2>
                <Truck />
                Vehicle decisions
              </h2>
              <span className="spacer" />
              {vehicles.length > 5 && (
                <input
                  type="search"
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                  placeholder="Find vehicle"
                  aria-label="Find vehicle"
                />
              )}
              {s?.decisions.length ? (
                <button
                  className="plain trace"
                  onClick={() => show("Policy decision")}
                >
                  {policyLabel} <ChevronRight />
                </button>
              ) : (
                <span className="hint">
                  {s?.error ?? (inspection ? "Evaluating" : "Simulated fleet")}
                </span>
              )}
              {s && (
                <button
                  className="plain"
                  title="Export audit JSON"
                  aria-label="Export audit JSON"
                  onClick={trace}
                >
                  <Download />
                </button>
              )}
            </div>
            <div className="line labels">
              <span>Vehicle</span>
              <span>Direction</span>
              <span>
                {finalPositions
                  ? "Last known"
                  : playback
                    ? "Interpolated"
                    : recording || device
                      ? "Recorded position"
                      : "Position"}
              </span>
              <span>{stale ? "Last decision" : "Decision"}</span>
              <span>Playback</span>
              <span>Plays</span>
            </div>
            <div className="fleetrows">
              {vehicles
                .filter((v) => v.id.toLowerCase().includes(query.toLowerCase()))
                .map((v) => {
                  const rec = receipts.get(v.id),
                    r = decisions.get(v.id),
                    played = rec?.started != null,
                    d = dist(v);
                  const reason = r
                    ? (reasons[r.reason] ??
                      r.reason.replaceAll("_", " ").toLowerCase())
                    : s
                      ? s.error
                        ? "Unavailable"
                        : "Evaluating…"
                      : v.direction !== zone?.direction
                        ? "Opposite direction"
                        : d > 0
                          ? "Approaching zone"
                          : "Past the zone";
                  const pos =
                    zone &&
                    (zone.direction === "N"
                      ? v.m >= zone.startM && v.m < zone.endM
                      : v.m > zone.startM && v.m <= zone.endM)
                      ? "Inside zone"
                      : Math.round(
                          Math.min(
                            Math.abs(v.m - zone!.startM),
                            Math.abs(v.m - zone!.endM),
                          ),
                        ) +
                        " m " +
                        (v.direction !== zone?.direction
                          ? "away"
                          : d > 0
                            ? "ahead"
                            : "past");
                  return (
                    <button
                      key={v.id}
                      className={
                        "line row " + (focus.id === v.id ? "selected" : "")
                      }
                      onClick={() => {
                        select(v.id);
                        show("Vehicle details");
                      }}
                    >
                      <strong>
                        <i
                          className={
                            "cab " + (v.direction === "S" ? "south" : "")
                          }
                        >
                          <Truck />
                        </i>
                        Cab {v.id}
                      </strong>
                      <span>
                        {v.direction === "N" ? (
                          <ArrowUpRight />
                        ) : (
                          <ArrowDownLeft />
                        )}
                        {v.direction === "N" ? "North" : "South"}
                      </span>
                      <span
                        title={v.m + " m along route · " + v.speedMps + " m/s"}
                      >
                        {pos}
                      </span>
                      <span
                        className={
                          r?.action === "WARN" && !stale ? "accent" : ""
                        }
                      >
                        {stale
                          ? "Last · "
                          : r
                            ? r.action === "WARN"
                              ? "Warn · "
                              : "Suppress · "
                            : ""}
                        {reason}
                      </span>
                      <span
                        className={
                          played ? "ok" : rec?.blocked != null ? "red" : ""
                        }
                      >
                        {played ? <Volume2 /> : <VolumeX />}
                        {played
                          ? rec?.ended != null
                            ? "Completed"
                            : "Started"
                          : rec?.blocked != null
                            ? "Blocked"
                            : rec
                              ? s?.monitor === v.id
                                ? rec.expired
                                  ? "Expired"
                                  : "Unconfirmed"
                                : "Unmonitored"
                              : "Silent"}
                      </span>
                      <b>{played ? 1 : 0}</b>
                    </button>
                  );
                })}
            </div>
            {warn && (
              <div className="metrics">
                <ShieldCheck />
                <b>
                  {warn.started != null
                    ? warn.late
                      ? "Late start receipt - timing unverified"
                      : "Aage ghana kohra hai. · Dense fog ahead"
                    : warn.blocked != null
                      ? "Audio blocked"
                      : warn.expired
                        ? "Expired · no start receipt"
                        : "Awaiting playback receipt"}
                </b>
                <span>
                  Input to playback{" "}
                  <b>{warn.latency != null ? warn.latency + " ms" : "—"}</b>
                </span>
                <span>
                  Est. lead at playback{" "}
                  <b>{warn.lead != null ? warn.lead + " s" : "—"}</b>
                </span>
              </div>
            )}
          </div>
        </section>
        <footer>
          <span>
            <Activity />
            {complete
              ? "Replay complete · Final positions"
              : s?.matchedUtcMs
                ? (s.matchMode === "coverage"
                    ? "Station coverage · "
                    : "Exact GPS and sensor · ") +
                  new Date(s.matchedUtcMs).toISOString() +
                  " · local playback"
                : playback
                  ? "CSV simulation · interpolated positions · AI at sample times"
                  : recording
                    ? "Recorded frames · CSV simulation"
                    : inspection
                      ? device
                        ? "Camera + serial input · simulated fleet"
                        : s?.station
                          ? "Airport observation + unrelated photo · simulation only"
                          : "Photo inspection · simulated motion"
                      : guided
                        ? s?.feed === false
                          ? "Evidence offline · simulated vehicles keep moving"
                          : "Guided replay · automatic duplicate and feed cut"
                        : "Manual replay controls"}{" "}
            ·{" "}
            {(s?.mode ?? mode) === "local"
              ? "Local inference"
              : "Saved predictions"}
          </span>
          <button className="plain" onClick={() => show("Sources and limits")}>
            Sources & limits <ChevronRight />
          </button>
        </footer>
      </main>
      <dialog
        className={
          panel === "Event log" || panel === "Evidence inputs" ? "large" : ""
        }
        ref={dialog}
        onCancel={() => show("")}
      >
        <div className="bar">
          <h2>{panel}</h2>
          <span className="spacer" />
          <button className="icon" onClick={() => show("")} aria-label="Close">
            <X />
          </button>
        </div>
        {panel === "Evidence inputs" && base ? (
          <>
            <div className="tabs">
              <button aria-pressed={!videoMode} onClick={() => videoTab(false)}>
                Photo or sensor
              </button>
              <button aria-pressed={videoMode} onClick={() => videoTab(true)}>
                Video + CSV
              </button>
            </div>
            {videoMode ? (
              <VideoInput
                zone={base.zone}
                start={analyze}
                busy={busy}
                stopReplay={() => {
                  p.stop();
                  set(undefined);
                  setRecord(undefined);
                }}
              />
            ) : (
              <Inspect {...base} start={analyze} busy={busy} />
            )}
          </>
        ) : panel === "Camera evidence" ? (
          <div className="options">
            {playback && (
              <p>
                Analyzed frame at {stamp(s?.offsetMs ?? 0)} · Weather labels are
                estimates. Tunnel lighting can confuse the classifier.
              </p>
            )}
            <img width="100%" alt="Camera source" src={evidenceImage} />
            <p>
              {s?.camera
                ? s.camera.score === null
                  ? "Tunnel likely · weather unknown"
                  : s.camera.label.replace("rain/strom", "rain/storm") +
                    " · " +
                    (s.camera.score * 100).toFixed(2) +
                    "% · " +
                    s.camera.durationMs +
                    " ms"
                : "No model result yet"}
            </p>
            <p>
              Fog and haze share a label. Only the independent reading supplies
              visibility in metres.
            </p>
          </div>
        ) : panel === "Vehicle details" && focus ? (
          <div className="options">
            <h3>
              Cab {focus.id} ·{" "}
              {focus.direction === "N" ? "Northbound" : "Southbound"}
            </h3>
            <p>
              Position {focus.m} m · Speed {focus.speedMps} m/s
            </p>
            <p>
              {decisions.get(focus.id)?.reason.replaceAll("_", " ") ??
                "Awaiting a decision"}
            </p>
            <p>
              {focus.id === (s?.monitor ?? "A")
                ? "Audio is monitored by this browser."
                : "This vehicle has no audio receiver on this browser."}
            </p>
            {s && <button onClick={trace}>Export audit JSON</button>}
          </div>
        ) : panel === "Policy decision" && s ? (
          <div className="options">
            <small>
              {execution === "sam" ? "POST /evaluate · SAM LOCAL" : policyLabel}
            </small>
            <h3>
              Run {s.id} · S{String(s.sample).padStart(2, "0")}
            </h3>
            <p>
              {zone?.direction === "N" ? "Northbound" : "Southbound"} ·{" "}
              {s.visibility} m · {s.camera?.label} ·{" "}
              {s.mode === "local" ? "Local inference" : "Saved predictions"}
            </p>
            <p>
              {s.mode === "local" ? "Model time" : "Lookup time"}{" "}
              {s.camera?.durationMs} ms
            </p>
            {!!s.comparison?.length && (
              <section
                className="comparison"
                aria-label="Visibility comparison"
              >
                <strong>What if visibility changed?</strong>
                <div>
                  {s.comparison.map((item) => (
                    <span key={item.visibilityM}>
                      <b>{item.visibilityM} m</b>
                      {statuses[item.status] ?? item.status}
                    </span>
                  ))}
                </div>
                Same camera sample. Only the visibility reading changes in this
                comparison. No audio is triggered.
              </section>
            )}
            {s.decisions.map((row) => (
              <p key={row.vehicle}>
                Cab {row.vehicle} · <b>{row.action}</b>
                <br />
                <time>{row.reason}</time>
              </p>
            ))}
            {s.decisions.length === 0 && (
              <p>Waiting for this sample’s decision.</p>
            )}
            <p>
              Historical decisions stay visible after the evidence expires. Only
              a separate browser receipt confirms playback.
            </p>
            <button onClick={trace}>Export audit JSON</button>
          </div>
        ) : panel === "Replay settings" ? (
          <div className="options">
            <label>
              Inference mode
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as Settings["mode"])}
                disabled={active}
              >
                <option disabled={model === "disabled"} value="local">
                  Local inference · {model}
                </option>
                <option value="saved">Saved predictions</option>
              </select>
            </label>
            <label>
              Scenario
              <select
                disabled={active}
                value={scene}
                onChange={(e) =>
                  setScene(
                    e.target.value === "mist"
                      ? "mist"
                      : e.target.value === "highway"
                        ? "highway"
                        : "fog",
                  )
                }
              >
                {Object.entries(scenes).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                disabled={active}
                type="checkbox"
                checked={guided}
                onChange={() => guide(!guided)}
              />
              Automatically duplicate and cut the feed
            </label>
            <label>
              <input
                disabled={active}
                type="checkbox"
                checked={block}
                onChange={() => deny(!block)}
              />
              Simulate blocked audio
            </label>
            {active && (
              <button
                onClick={() => {
                  p.stop();
                  p.state = undefined;
                  set(undefined);
                  error("");
                }}
              >
                End replay to change settings
              </button>
            )}
            <p>
              Audio is armed on start. Only the approaching cab should play a
              warning. Restore the feed after expiry to check for repeats.
            </p>
          </div>
        ) : panel === "Event log" ? (
          s ? (
            <AuditHistory key={s.id} s={s} stamp={stamp} trace={trace} />
          ) : (
            <p className="options">Start a run to see its decisions.</p>
          )
        ) : (
          <div className="options">
            <p>
              Research prototype. Guided replays and plain CSV imports are
              simulations. Airport reports are used only for simulation. Device
              captures require a separate visibility sensor. Photos illustrate
              conditions and are not NH-44 camera footage. The model combines
              fog and haze. Playback confirmation does not prove a person heard
              the clip.
            </p>
            <p>
              Each test covers only the selected carriageway. A missing warning
              never means the road is clear.
            </p>
            <a href={BASE + "credits.txt"} target="_blank">
              Photo credits, licences and model
            </a>
          </div>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
