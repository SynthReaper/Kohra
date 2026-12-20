import { useEffect, useState } from "react";
import { api, type Snapshot } from "./client";
type Audit = {
  events: Snapshot["events"];
  recentSamples: {
    sample: number;
    input: {
      offsetMs?: number;
      nowMs: number;
      sensor: { visibilityM: number };
      camera: { label: string; score: number | null; durationMs: number };
      vehicles: {
        id: string;
        m: number;
        speedMps: number;
        direction: string;
      }[];
    };
    output: { evidence: string; decisions: Snapshot["decisions"] } | null;
  }[];
};
export function History({
  s,
  stamp,
  trace,
}: {
  s: Snapshot;
  stamp: (ms: number) => string;
  trace: () => void;
}) {
  const [data, save] = useState<Audit>(),
    [q, search] = useState(""),
    [msg, error] = useState(""),
    [minute, set] = useState("all");
  const latest = s.events[0];
  useEffect(() => {
    let live = true;
    api<Audit>("runs/" + s.id + "/audit")
      .then((a) => {
        if (live) {
          save(a);
          error("");
        }
      })
      .catch((e) => {
        if (live) error(String(e));
      });
    return () => {
      live = false;
    };
  }, [s.id, latest?.ms, latest?.message]);
  const match = (text: string) =>
    text.toLowerCase().includes(q.trim().toLowerCase());
  const samples = data?.recentSamples ?? [];
  const minutes = [
    ...new Set(
      samples.map((r) =>
        Math.floor((r.input.offsetMs ?? r.input.nowMs) / 60000),
      ),
    ),
  ];
  const period = samples.filter(
    (r) =>
      minute === "all" ||
      Math.floor((r.input.offsetMs ?? r.input.nowMs) / 60000) ===
        Number(minute),
  );
  const meters = period.map((r) => r.input.sensor.visibilityM);
  const events = (data?.events ?? s.events).filter((e) => match(e.message));
  return (
    <div className="options history">
      <div className="formend">
        <small>
          Run {s.id} · {s.sample} samples · {s.duplicates} duplicates
        </small>
        <button onClick={trace}>Export JSON</button>
      </div>
      <input
        type="search"
        aria-label="Filter history"
        placeholder="Find a vehicle, status or event"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {msg && <p role="alert">{msg}</p>}
      <label>
        {s.scene === "recording" ? "Video" : "Run"} minute
        <select value={minute} onChange={(e) => set(e.target.value)}>
          <option value="all">All minutes</option>
          {minutes.map((m) => (
            <option key={m} value={m}>
              {stamp(m * 60000)} to {stamp((m + 1) * 60000)}
            </option>
          ))}
        </select>
      </label>
      {period.length > 0 && (
        <div className="summary">
          <b>{period.length} samples</b>
          <span>
            Visibility {Math.min(...meters)} to {Math.max(...meters)} m
          </span>
          <span>
            {period.filter((r) => r.output?.evidence === "CONFLICT").length}{" "}
            conflicts
          </span>
          <span>
            {period.reduce(
              (sum, r) =>
                sum +
                (r.output?.decisions.filter((v) => v.action === "WARN")
                  .length ?? 0),
              0,
            )}{" "}
            authorizations
          </span>
        </div>
      )}
      <h3>Decision history</h3>
      {period.map((r) => {
        const rows = r.output?.decisions ?? [];
        const title = [
          stamp(r.input.offsetMs ?? r.input.nowMs),
          r.input.sensor.visibilityM + " m",
          r.input.camera.label,
          r.output?.evidence ?? "No result",
        ].join(" · ");
        if (
          !match(title) &&
          !rows.some((v) => match([v.vehicle, v.action, v.reason].join(" ")))
        )
          return null;
        return (
          <details key={r.sample}>
            <summary>{title}</summary>
            <small>
              {r.input.camera.score === null
                ? "Tunnel likely · weather unknown"
                : "Model score " +
                  (r.input.camera.score * 100).toFixed(1) +
                  "%"}{" "}
              · {r.input.camera.durationMs ?? "—"} ms · Run time{" "}
              {stamp(r.input.nowMs)}
            </small>
            {rows.map((v, i) => (
              <p key={v.vehicle}>
                <b>{v.vehicle}</b> {r.input.vehicles[i]?.direction}{" "}
                {r.input.vehicles[i]?.m} m · {r.input.vehicles[i]?.speedMps} m/s
                · · {v.action} · {v.reason}
              </p>
            ))}
          </details>
        );
      })}
      <h3>Processing timeline · {events.length} events</h3>
      {events.map((e, i) => (
        <div className="event" key={i}>
          <time>{stamp(e.ms)}</time>
          <span>{e.message}</span>
        </div>
      ))}
      {!events.length && <p>No matching events</p>}
    </div>
  );
}
