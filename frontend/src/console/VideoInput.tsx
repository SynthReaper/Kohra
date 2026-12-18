import { CameraReview } from "./CameraReview";
import { useEffect, useState } from "react";
import { header, parseTrace, readFrame, type Recording } from "./recording";
import type { Input, Zone } from "./client";

export function VideoInput({
  zone,
  stopReplay,
  start,
  busy,
}: {
  zone: Zone;
  start: (i: Input, url: string, r: Recording) => void;
  busy: boolean;
  stopReplay: () => void;
}) {
  const [review, reviewOnly] = useState(false);
  const [file, setFile] = useState<File>(),
    [url, setUrl] = useState(""),
    [duration, setDuration] = useState(0),
    [csv, update] = useState(""),
    [z, set] = useState({ ...zone, id: "recorded-road" }),
    [cab, listen] = useState(""),
    [msg, error] = useState(""),
    [working, wait] = useState(false);
  useEffect(() => {
    if (!file) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  let points: Recording["points"] = [],
    issue = "";
  if (csv && duration)
    try {
      points = parseTrace(csv, duration, z.id);
    } catch (e) {
      issue = String(e);
    }
  if (review && file && url)
    return (
      <CameraReview
        file={file}
        url={url}
        duration={duration}
        back={() => reviewOnly(false)}
      />
    );
  const ids = points[0]?.vehicles.map((v) => v.id) ?? [];
  const monitor = ids.includes(cab) ? cab : ids[0];
  return (
    <form
      className="options inspect"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file || !points.length || busy || working) return;
        if (z.startM >= z.endM) {
          error("The end must follow the start.");
          return;
        }
        wait(true);
        error("");
        try {
          const observation = await readFrame(file, points[0]);
          start(
            {
              source: "recording",
              zone: z,
              monitor,
              requestId: crypto.randomUUID().replaceAll("-", ""),
              observation,
            },
            "data:image/jpeg;base64," + observation.image,
            {
              file,
              points,
              realtime:
                (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                  "value",
                ) === "realtime",
            },
          );
        } catch (e) {
          error(String(e));
        } finally {
          wait(false);
        }
      }}
    >
      <p>
        Play at 1× from the first CSV timestamp or analyze sampled frames only.
        Vehicle positions interpolate between readings. Local AI evaluates CSV
        timestamps. Audio is simulated for one receiver.
      </p>
      <label>
        Road video
        <input
          type="file"
          accept="video/mp4,video/webm"
          onChange={(e) => {
            error("");
            setDuration(0);
            setFile(e.target.files?.[0]);
          }}
        />
      </label>
      {file && url && (
        <video
          key={url}
          src={url}
          controls
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onError={() =>
            error("Unsupported video. Choose a playable MP4 or WebM.")
          }
        />
      )}
      {file && duration > 0 && (
        <button
          type="button"
          disabled={busy || working}
          onClick={() => {
            stopReplay();
            reviewOnly(true);
          }}
        >
          Review video only
        </button>
      )}
      <div className="report">
        <label>
          Measurements
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              update("");
              error("");
              if (f)
                try {
                  if (f.size > 5000000) throw Error("CSV exceeds 5 MB");
                  update(await f.text());
                } catch (e) {
                  error(String(e));
                }
            }}
          />
        </label>
        <a
          download="kohra-template.csv"
          href={
            "data:text/csv;charset=utf-8," +
            encodeURIComponent(
              header +
                "\n0,700,F1,N,150,12\n0,700,F2,S,850,10\n60,120,F1,N,870,12\n60,120,F2,S,250,10\n",
            )
          }
        >
          Example CSV · synthetic values
        </a>
        <p>
          One row per vehicle and time. Use seconds from clip start, metres
          increasing northward and speed in m/s. Up to 100 timestamps. Paste
          rows or load a CSV.
        </p>
        <textarea
          aria-label="CSV rows"
          placeholder={header}
          value={csv}
          onChange={(e) => update(e.target.value)}
        />
      </div>
      <div className="fields">
        <label>
          Zone start (m)
          <input
            type="number"
            min="0"
            max="999999"
            required
            value={z.startM}
            onChange={(e) => set({ ...z, startM: +e.target.value })}
          />
        </label>
        <label>
          Zone end (m)
          <input
            type="number"
            min="1"
            max="1000000"
            required
            value={z.endM}
            onChange={(e) => set({ ...z, endM: +e.target.value })}
          />
        </label>
        <label>
          Carriageway
          <select
            value={z.direction}
            onChange={(e) =>
              set({ ...z, direction: e.target.value as "N" | "S" })
            }
          >
            <option value="N">North</option>
            <option value="S">South</option>
          </select>
        </label>
        <label>
          Listen to
          <select
            value={monitor ?? ""}
            onChange={(e) => listen(e.target.value)}
          >
            {ids.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
      </div>
      {(issue || msg) && <p role="alert">{issue || msg}</p>}
      <div className="formend">
        <span>
          {points.length} timestamps · {duration.toFixed(1)} s clip
        </span>
        <button
          className="apply"
          value="realtime"
          disabled={busy || working || !points.length}
        >
          Play in real time
        </button>
        <button disabled={busy || working || !points.length}>
          Analyze recording
        </button>
      </div>
    </form>
  );
}
