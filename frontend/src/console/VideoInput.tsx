import { roadVideo } from "./media";
import { readRoute } from "./route";
import { CameraReview } from "./CameraReview";
import { useEffect, useRef, useState } from "react";
import {
  header,
  parseTrace,
  readFrame,
  readImage,
  type Recording,
} from "./recording";
import { api, type Input, type Zone } from "./client";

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
  const manifestInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"strict" | "coverage">("strict");
  const [manifest, choose] = useState<File>();
  const [matched, match] = useState<{
    submission: NonNullable<Input["submission"]>;
    points: Recording["points"];
    zone: Zone;
    file: File;
    manifest: File;
  }>();
  const [checking, check] = useState(false);
  const [review, reviewOnly] = useState(false);
  const [selected, selectFile] = useState<File>();
  const [media, setMedia] = useState<{ file: File; url: string }>();
  const { file, url } = media ?? {};
  const [duration, setDuration] = useState(0),
    [csv, update] = useState(""),
    [z, set] = useState({ ...zone, id: "recorded-road" }),
    [cab, listen] = useState(""),
    [msg, error] = useState(""),
    [working, wait] = useState(false);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    let src: string | undefined;
    void roadVideo(selected)
      .then((file) => {
        if (cancelled) return;
        src = URL.createObjectURL(file);
        setMedia({ file, url: src });
      })
      .catch((e) => {
        if (!cancelled) error(String(e));
      });
    return () => {
      cancelled = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [selected]);
  useEffect(() => {
    match(undefined);
    check(false);
    if (!file || !duration || !manifest) return;
    let cancelled = false;
    check(true);
    error("");
    (async () => {
      if (file.size > 256 * 1024 * 1024 || manifest.size > 1500000)
        throw Error(
          "Use a video up to 256 MiB and a JSON manifest up to 1.5 MB.",
        );
      const archive = JSON.parse(await manifest.text());
      const hash = await crypto.subtle.digest(
        "SHA-256",
        await file.arrayBuffer(),
      );
      if (cancelled) return;
      const selectedSha256 = Array.from(new Uint8Array(hash), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
      const submission = {
        mode,
        archive,
        selectedSha256,
        durationMs: Math.round(duration * 1000),
      };
      const zone = { ...z, id: archive?.station?.road ?? z.id };
      const points = await api<Recording["points"]>("recordings/check", {
        submission,
        zone,
      });
      // Fail the entire batch before dispatch if even a later frame is missing.
      for (const point of points) {
        if (cancelled) return;
        await readImage(file, point.offsetMs, true, true);
      }
      if (!cancelled) match({ submission, points, zone: z, file, manifest });
    })()
      .catch((e) => {
        if (!cancelled) error(String(e));
      })
      .finally(() => {
        if (!cancelled) check(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file, duration, manifest, z, mode]);
  const verified =
    matched &&
    matched.submission.mode === mode &&
    matched.file === file &&
    matched.zone === z &&
    matched.manifest === manifest
      ? matched
      : undefined;
  let points: Recording["points"] = verified?.points ?? [],
    issue = "";
  if (!manifest && csv && duration)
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
              submission: verified?.submission,
              zone: verified
                ? { ...z, id: verified.submission.archive.station.road! }
                : z,
              monitor,
              requestId: crypto.randomUUID().replaceAll("-", ""),
              observation,
            },
            "data:image/jpeg;base64," + observation.image,
            {
              file,
              points,
              archiveRoute: verified
                ? readRoute(
                    JSON.stringify({
                      type: "LineString",
                      coordinates: verified.submission.archive.route.map(
                        (p) => [p.lon, p.lat],
                      ),
                    }),
                  )
                : undefined,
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
        For historical evidence, load a video and its source manifest. CSV-only
        runs simulate the fleet. Audio plays locally for one receiver.
      </p>
      <label>
        Road video
        <input
          type="file"
          accept="video/mp4,video/webm"
          onChange={(e) => {
            error("");
            setMode("strict");
            setDuration(0);
            setMedia(undefined);
            selectFile(e.target.files?.[0]);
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
          Source manifest (JSON)
          <input
            type="file"
            ref={manifestInput}
            accept=".json,application/json"
            onChange={(e) => {
              setMode("strict");
              choose(e.target.files?.[0]);
              update("");
              error("");
            }}
          />
        </label>
        {manifest && (
          <button
            type="button"
            onClick={() => {
              choose(undefined);
              if (manifestInput.current) manifestInput.current.value = "";
              error("");
            }}
          >
            Remove manifest
          </button>
        )}
        {manifest && (
          <label>
            Evidence matching
            <select
              value={mode}
              onChange={(e) =>
                setMode(e.target.value === "coverage" ? "coverage" : "strict")
              }
            >
              <option value="strict">Strict · exact UTC and location</option>
              <option value="coverage">
                Coverage · earlier observations allowed
              </option>
            </select>
          </label>
        )}
        <p>
          {mode === "coverage" && manifest
            ? "Requires a documented station radius up to 250 m along the road. GPS may precede the frame by 500 ms and visibility by 1,500 ms. No reused readings."
            : "Exact UTC and GPS match required at the roadside instrument."}{" "}
          Zone metres follow the manifest route. Sources are declared by the
          uploader.
        </p>
        <a href="/api/recordings/format" download="kohra-archive.schema.json">
          Download manifest schema
        </a>
        {manifest && (
          <p role="status">
            {checking
              ? "Checking video and source records…"
              : verified
                ? (mode === "coverage"
                    ? "Coverage match · "
                    : "Strict match · ") +
                  points.length +
                  " frames · " +
                  verified.submission.archive.station.id +
                  " · " +
                  new Date(
                    verified.submission.archive.frames[0].cameraAt,
                  ).toISOString() +
                  (mode === "coverage"
                    ? " · " +
                      verified.submission.archive.station.coverage!.radiusM +
                      " m radius · Max GPS age " +
                      Math.max(
                        ...points.flatMap((p) =>
                          p.vehicles.map((v) => p.cameraAt! - v.observedAt!),
                        ),
                      ) +
                      " ms · Max sensor age " +
                      Math.max(
                        ...points.map((p) => p.cameraAt! - p.sensorAt!),
                      ) +
                      " ms"
                    : "")
                : file && duration
                  ? "Unmatched · replay locked"
                  : "Choose a road video to check this manifest."}
          </p>
        )}
      </div>
      {!manifest && (
        <div className="report">
          <label>
            Measurements · CSV simulation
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
              "data:text/csv;charset=utf-8," + encodeURIComponent(header + "\n")
            }
          >
            Blank CSV template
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
      )}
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
