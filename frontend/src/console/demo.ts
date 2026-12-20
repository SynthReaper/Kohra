import type { Settings, Snapshot, Vehicle, Zone } from "./client";

// Only for the fixed NH-44 fleet on Pages. The server remains authoritative
// for every other build. These saved top scores match scenarios/predictions.json.
const frames = {
  fog: { frame: "dawn", label: "foggy/hazy", score: 0.9850723147392273 },
  highway: { frame: "highway", label: "sun/clear", score: 0.7965401411056519 },
  mist: { frame: "mist", label: "rain/strom", score: 0.3094651401042938 },
};
type Scenario = { vehicles: Vehicle[]; zone: Zone };
type Sample = {
  sample: number;
  input: {
    nowMs: number;
    camera: Snapshot["camera"];
    sensor: { visibilityM: number };
    vehicles: Vehicle[];
  };
  output: { evidence: string; decisions: Snapshot["decisions"] };
};

function evidence(scene: Settings["scene"], metres: number) {
  if (scene === "mist") return "UNKNOWN";
  if ((scene === "fog") !== (metres <= 200)) return "CONFLICT";
  return scene === "fog" ? "CONFIRMED" : "NO_CONFIRMED_FOG";
}

export class DemoRun {
  private origin = performance.now();
  private samples: Sample[] = [];
  private state: Snapshot;
  private deadline = 0;

  constructor(
    private base: Scenario,
    private scene: Settings["scene"],
  ) {
    const { frame, label, score } = frames[scene];
    this.state = {
      id: crypto.randomUUID().slice(0, 16),
      scene,
      mode: "saved",
      monitor: "A",
      seq: 0,
      nowMs: 0,
      sample: 0,
      sourceId: "",
      capturedMs: 0,
      arrivedMs: 0,
      frame,
      camera: { label, score, durationMs: 0 },
      visibility: 800,
      zone: base.zone,
      vehicles: [],
      status: "READY",
      feed: true,
      duplicates: 0,
      error: null,
      lastConfirmed: null,
      warnings: [],
      events: [],
      decisions: [],
    };
    this.release();
  }
  private log(message: string) {
    const s = this.state;
    s.events.unshift({ ms: s.nowMs, message });
    s.events.length = Math.min(500, s.events.length);
  }
  private advance() {
    const s = this.state;
    s.nowMs = Math.floor(performance.now() - this.origin);
    s.seq++;
    s.vehicles = this.base.vehicles.map((v) => ({
      ...v,
      atMs: s.nowMs,
      m: Math.round(
        v.m + ((v.direction === "N" ? 1 : -1) * v.speedMps * s.nowMs) / 1000,
      ),
    }));
    if (s.nowMs - s.capturedMs >= 6000 && s.status !== "UNKNOWN") {
      s.status = "UNKNOWN";
      this.log("Evidence expired · UNKNOWN");
    }
  }
  private release() {
    this.advance();
    const s = this.state;
    s.sample++;
    s.sourceId = "demo-" + s.sample;
    s.capturedMs = s.arrivedMs = s.nowMs;
    s.visibility = s.sample === 1 ? 800 : 100;
    s.status = evidence(this.scene, s.visibility);
    if (s.status === "CONFIRMED") s.lastConfirmed = s.nowMs;
    s.comparison =
      s.status === "UNKNOWN"
        ? []
        : [200, 201].map((visibilityM) => ({
            visibilityM,
            status: evidence(this.scene, visibilityM),
          }));
    s.decisions = s.vehicles.map((v) => {
      let reason = s.status;
      if (v.direction !== s.zone.direction) reason = "OPPOSITE_DIRECTION";
      else if (v.m >= s.zone.endM) reason = "PASSED_ZONE";
      else if (v.m >= s.zone.startM) reason = "IN_ZONE";
      else if (s.status === "CONFIRMED") {
        if (s.warnings.some((w) => w.cab === v.id)) reason = "ALREADY_ISSUED";
        else {
          reason = "APPROACHING";
          this.deadline =
            s.nowMs +
            Math.min(6000, ((s.zone.startM - v.m) * 1000) / v.speedMps);
          s.warnings.push({
            key: s.id + "-" + v.id,
            cab: v.id,
            sample: s.sample,
            captured: s.nowMs,
            claimed: null,
            started: null,
            ended: null,
            blocked: null,
            latency: null,
            lead: null,
          });
        }
      }
      return {
        vehicle: v.id,
        action: reason === "APPROACHING" ? "WARN" : "SUPPRESS",
        reason,
      };
    });
    this.samples.unshift({
      sample: s.sample,
      input: {
        nowMs: s.nowMs,
        camera: s.camera,
        sensor: { visibilityM: s.visibility },
        vehicles: s.vehicles,
      },
      output: { evidence: s.status, decisions: s.decisions },
    });
    this.samples.length = Math.min(100, this.samples.length);
    this.log("S" + s.sample + " · " + s.visibility + " m · " + s.status);
  }
  request(path: string, body?: unknown) {
    this.advance();
    const s = this.state;
    const run = "runs/" + s.id;
    if (path === run + "/audit")
      return structuredClone({
        execution: "browser",
        simulated: true,
        snapshot: s,
        events: s.events,
        recentSamples: this.samples,
      });
    if (path === run + "/controls") {
      const { action } = body as { action: string };
      if (action === "duplicate") {
        s.duplicates++;
        this.log("Duplicate ignored · S" + s.sample);
      } else if (action === "cut") {
        s.feed = false;
        this.log("Feed cut");
      } else if (action === "restore" || action === "release") {
        if (action === "restore") {
          s.feed = true;
          this.log("Feed restored");
        }
        if (s.feed && (action === "restore" || s.nowMs - s.capturedMs >= 1900))
          this.release();
      } else throw Error("Unknown demo control");
    } else if (path !== "runs" && path !== run + "/snapshot") {
      const w = s.warnings[0];
      if (!w) throw Error("No demo warning");
      const url = "warnings/" + w.key;
      if (
        path === url + "/claim" &&
        w.claimed === null &&
        w.sample === s.sample &&
        s.nowMs < this.deadline
      ) {
        w.claimed = s.nowMs;
        this.log("Cab A · playback claimed");
        return { remainingMs: this.deadline - s.nowMs, sample: s.sample };
      }
      if (path !== url + "/receipts" || w.claimed === null)
        throw Error("Inactive demo warning");
      const { kind, latency } = body as {
        kind: "started" | "blocked" | "ended";
        latency?: number;
      };
      if (
        kind === "started" &&
        w.started === null &&
        w.blocked === null &&
        s.nowMs < this.deadline
      ) {
        w.started = s.nowMs;
        w.latency = latency ?? null;
        const cab = s.vehicles.find((v) => v.id === w.cab)!;
        w.lead = Math.round((s.zone.startM - cab.m) / cab.speedMps);
      } else if (kind === "ended" && w.started !== null && w.ended === null)
        w.ended = s.nowMs;
      else if (kind === "blocked" && w.started === null && w.blocked === null)
        w.blocked = s.nowMs;
      else return;
      this.log("Cab A · playback " + kind);
      return;
    }
    return structuredClone(s);
  }
}

let run: DemoRun | undefined;
let scenario: Promise<Scenario> | undefined;
export async function demoRequest(path: string, body?: unknown) {
  if (path === "health")
    return {
      consoleVersion: 2,
      execution: "browser",
      vision: "disabled",
      policy: "ready",
    };
  if (path === "scenario" || path === "runs") {
    const base = await (scenario ??= fetch(
      import.meta.env.BASE_URL + "scenario.json",
    )
      .then((r) => {
        if (!r.ok) throw Error("Reload to download the demo route.");
        return r.json() as Promise<Scenario>;
      })
      .catch((e) => {
        scenario = undefined;
        throw e;
      }));
    if (path === "scenario") return base;
    run = new DemoRun(base, (body as Settings).scene);
  }
  if (!run) throw Error("Start a browser demo first.");
  return run.request(path, body);
}
