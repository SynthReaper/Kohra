import type { components } from "./schema";
export type Settings = Omit<components["schemas"]["Start"], "requestId">;
type Control = components["schemas"]["Control"]["action"];
type Receipt = components["schemas"]["Receipt"]["kind"];
export type Warning = {
  key: string;
  cab: string;
  sample: number;
  expired?: boolean;
  late?: boolean;
  claimed: number | null;
  started: number | null;
  blocked: number | null;
  ended: number | null;
  latency: number | null;
  lead: number | null;
  captured: number;
};
export type Zone = components["schemas"]["Zone"];
export type Vehicle = components["schemas"]["Position"];
export type Input = components["schemas"]["Input"];
export type Report = components["schemas"]["Report"];
export const reports = () => api<Report[]>("station");
export type Snapshot = {
  matchMode?: "strict" | "coverage" | null;
  matchedUtcMs?: number | null;
  offsetMs?: number | null;
  station?: Report | null;
  monitor: string;
  sourceId: string;
  scene: string;
  zone: Zone;
  lastConfirmed: number | null;
  id: string;
  seq: number;
  nowMs: number;
  mode: string;
  sample: number;
  status: string;
  capturedMs: number;
  arrivedMs: number | null;
  visibility: number;
  frame: string;
  camera: null | { label: string; score: number | null; durationMs: number };
  feed: boolean;
  vehicles: Vehicle[];
  comparison?: { visibilityM: number; status: string }[];
  decisions: { vehicle: string; action: string; reason: string }[];
  warnings: Warning[];
  duplicates: number;
  error: string | null;
  events: { ms: number; message: string }[];
};
export function valid(s: Snapshot, age: number) {
  return (
    s.status === "CONFIRMED" &&
    s.nowMs - s.capturedMs + age < 6000 &&
    age < 2000
  );
}
export const browserDemo = import.meta.env.MODE === "pages";
const session = crypto.randomUUID();
export async function api<T>(path: string, body?: unknown): Promise<T> {
  if (browserDemo) {
    const { demoRequest } = await import("./demo");
    return (await demoRequest(path, body)) as T;
  }
  const res = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "x-session": session },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(
      path === "station"
        ? 15000
        : path === "recordings/check" ||
            path === "inputs" ||
            path.endsWith("/audit")
          ? 8000
          : 2000,
    ),
  });
  // A static host answers /api with an HTML page: report that plainly instead of a JSON parse error.
  if (!res.headers.get("content-type")?.includes("json"))
    throw Error("Live replay needs the local Kohra backend (see README)");
  if (!res.ok) throw Error((await res.json()).detail || "Connection failed");
  return res.json();
}
type Scenario = { vehicles: Vehicle[]; zone: Zone };
/** The scenario from the backend, or the static copy shipped with the site when no backend runs. */
export const preview = () =>
  api<Scenario>("scenario").catch(() =>
    fetch(import.meta.env.BASE_URL + "scenario.json").then(
      (r) => r.json() as Promise<Scenario>,
    ),
  );
export async function download(rid: string) {
  const data = await api("runs/" + rid + "/audit");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "kohra-" + rid + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const health = () =>
  api<{
    execution?: string;
    consoleVersion?: number;
    vision: string;
    policy: string;
  }>("health");
export class Player {
  audio = new Audio(import.meta.env.BASE_URL + "kohra.mp3");
  armed = false;
  block = false;
  guided = true;
  state?: Snapshot;
  since = 0;
  busy = false;
  stopped = false;
  attempted = new Set<string>();
  released = new Map<number, number>();
  next = 0;
  step = 0;
  pending?: string;
  canPlay?: (state: Snapshot) => boolean;
  constructor(
    public update: (s: Snapshot, age: number) => void,
    public error: (msg: string) => void,
  ) {}
  async arm() {
    this.audio.volume = 0.01;
    await this.audio.play();
    this.audio.pause();
    this.audio.currentTime = 0;
    this.audio.volume = 1;
    this.armed = true;
  }
  stop() {
    this.stopped = true;
    this.audio.pause();
    this.audio.onplaying = null;
    this.audio.onended = null;
  }
  apply(s: Snapshot, sent: number) {
    if (
      this.stopped ||
      (this.state && (s.id !== this.state.id || s.seq <= this.state.seq))
    )
      return;
    this.state = s;
    this.since = sent;
    this.update(s, performance.now() - sent);
    if (this.pending && !valid(s, performance.now() - sent)) {
      this.audio.pause();
      this.pending = undefined;
    }
    for (const w of s.warnings)
      if (
        w.cab === s.monitor &&
        (!this.canPlay || this.canPlay(s)) &&
        !w.expired &&
        !this.attempted.has(w.key) &&
        w.sample === s.sample &&
        w.claimed === null &&
        valid(s, performance.now() - sent)
      )
        void this.play(w);
  }
  async start(options: Settings, input?: Input) {
    this.stopped = false;
    this.state = undefined;
    this.step = 0;
    this.next = 0;
    this.pending = undefined;
    this.attempted.clear();
    this.released.clear();
    let t = performance.now();
    this.released.set(
      1,
      input?.source === "stream"
        ? t -
            (Date.now() -
              Math.min(
                input.observation.cameraAt!,
                input.observation.sensorAt!,
              ))
        : t,
    );
    this.apply(
      await api<Snapshot>(
        input ? "inputs" : "runs",
        input ?? {
          ...options,
          requestId: crypto.randomUUID(),
        },
      ),
      t,
    );
  }
  async append(data: Input["observation"]) {
    const run = this.state;
    if (!run || this.stopped || run.scene !== "recording") return;
    const sent = performance.now();
    this.released.set(run.sample + 1, sent);
    const result = await api<Snapshot>(
      "runs/" + run.id + "/observations",
      data,
    );
    if (this.state?.id === run.id && !this.stopped) this.apply(result, sent);
  }
  async control(action: Control) {
    const s = this.state;
    if (!s || this.stopped) return;
    let t = performance.now();
    if (action === "restore" || action === "release")
      this.released.set(s.sample + 1, t);
    const reply = await api<Snapshot>("runs/" + s.id + "/controls", {
      action,
      commandId: crypto.randomUUID(),
    });
    this.apply(reply, t);
  }
  async tick() {
    if (!this.state || this.stopped) return;
    const age = performance.now() - this.since;
    // apply() renders the incoming snapshot. Only repaint the previous one
    // when a poll is late or evidence may have expired during the interval.
    if (age >= 300 || this.state.nowMs - this.state.capturedMs + age >= 6000)
      this.update(this.state, age);
    if (this.pending && !valid(this.state, age)) {
      this.audio.pause();
      this.pending = undefined;
    }
    if (this.busy) return;
    this.busy = true;
    try {
      const t = performance.now();
      const s = await api<Snapshot>("runs/" + this.state.id + "/snapshot");
      if (!this.state || this.state.id !== s.id) return;
      this.apply(s, t);
      if (s.id !== this.state?.id || this.stopped) return;
      const elapsed = s.nowMs - s.capturedMs;
      if (
        s.scene === "recording" ||
        s.scene === "inspection" ||
        s.scene === "stream"
      )
        return;
      if (!s.feed || s.error || s.status === "PENDING" || this.pending) return;
      if (this.guided && s.sample === 2 && this.step < 2) {
        if (!this.next) this.next = performance.now() + 850;
        if (performance.now() >= this.next) {
          await this.control(this.step === 0 ? "duplicate" : "cut");
          this.step++;
          this.next = performance.now() + 750;
        }
      } else if (elapsed >= 2000 && s.status !== "UNKNOWN") {
        await this.control("release");
      } else if (s.status === "UNKNOWN" && elapsed >= 6000)
        await this.control("release");
    } catch (e) {
      this.error(String(e));
    } finally {
      this.busy = false;
    }
  }
  async play(w: Warning) {
    this.attempted.add(w.key);
    const url = "warnings/" + w.key;
    const sent = performance.now();
    let grant: { remainingMs: number; sample: number };
    try {
      grant = await api(url + "/claim", {});
    } catch {
      if (
        !this.stopped &&
        this.state?.warnings.some((item) => item.key === w.key)
      )
        this.error("Playback claim unconfirmed. Check the audit.");
      return;
    }
    const s = this.state;
    if (
      !s ||
      this.stopped ||
      !w.key.startsWith(s.id) ||
      grant.sample !== s.sample ||
      !valid(s, performance.now() - this.since)
    )
      return;
    const until = sent + grant.remainingMs;
    if (performance.now() >= until || sessionStorage.getItem(w.key)) return;
    sessionStorage.setItem(w.key, "reserved");
    const receipt = async (kind: Receipt, latency?: number) => {
      for (let i = 0; i < 3; i++) {
        try {
          await api(url + "/receipts", { kind, latency });
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      this.error("Playback receipt unconfirmed");
    };
    this.pending = w.key;
    let started = false;
    this.audio.onplaying = () => {
      if (started) return;
      if (
        this.pending !== w.key ||
        this.state?.sample !== w.sample ||
        (this.canPlay && !this.canPlay(s)) ||
        performance.now() >= until ||
        this.stopped
      ) {
        this.audio.pause();
        if (this.pending === w.key) this.pending = undefined;
        return;
      }
      started = true;
      this.pending = undefined;
      const t = this.released.get(w.sample);
      void receipt(
        "started",
        t === undefined ? undefined : Math.round(performance.now() - t),
      );
    };
    this.audio.onended = () => {
      if (started) void receipt("ended");
    };
    try {
      if (this.block || !this.armed) throw Error("Playback blocked");
      this.audio.currentTime = 0;
      await this.audio.play();
    } catch {
      if (this.pending === w.key) {
        this.pending = undefined;
        void receipt("blocked");
      }
    }
  }
}
