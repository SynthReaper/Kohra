import { useEffect, useRef, useState } from "react";
import { api } from "./client";
import { readImage } from "./recording";

type Result = {
  offsetMs: number;
  camera: {
    label: string;
    score: number | null;
    candidate: string;
    scene?: string;
  };
};
function describe({ camera }: Result) {
  if (camera.scene === "tunnel") return "Tunnel likely · weather unknown";
  if (camera.candidate === "uncertain" || camera.score === null)
    return "Uncertain";
  return (
    camera.label.replace("rain/strom", "rain/storm") +
    " · " +
    (camera.score * 100).toFixed(1) +
    "%"
  );
}
export function CameraReview({
  file,
  url,
  duration,
  back,
}: {
  file: File;
  url: string;
  duration: number;
  back: () => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [samples, save] = useState<Result[]>([]);
  const [paused, pause] = useState(false);
  const [ended, end] = useState(false);
  const [issue, error] = useState("");
  const step = Math.max(1, Math.ceil(duration / 100));
  const count = Math.ceil(duration / step);
  const complete = ended && samples.length === count;
  useEffect(() => {
    const el = player.current!;
    let closed = false,
      working = false,
      index = 0;
    const timer = setInterval(async () => {
      const offsetMs = index * step * 1000;
      if (
        working ||
        index >= count ||
        el.currentTime * 1000 < offsetMs ||
        (el.paused && !el.ended)
      )
        return;
      working = true;
      try {
        const image = await readImage(file, offsetMs);
        if (closed) return;
        const result = await api<Result>("vision/review", { image, offsetMs });
        if (!closed) {
          index++;
          save((old) => [result, ...old]);
        }
      } catch (e) {
        if (!closed) {
          clearInterval(timer);
          el.pause();
          error(String(e));
        }
      } finally {
        working = false;
      }
    }, 60);
    return () => {
      closed = true;
      clearInterval(timer);
      el.pause();
    };
  }, [file, step, count]);
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              mode: "camera-only",
              duration,
              complete,
              samples: [...samples].reverse(),
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "camera-review.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section className="options inspect camera-review">
      <h3>Camera only · conditions unknown</h3>
      <p>
        No visibility sensor or GPS supplied. Fleet decisions and audio are
        disabled.
      </p>
      <video
        ref={player}
        src={url}
        muted
        autoPlay
        playsInline
        onPause={() => pause(true)}
        onPlaying={() => pause(false)}
        onEnded={() => end(true)}
        onError={() => error("Unable to play the clip.")}
      />
      <div className="formend">
        <strong role="status">
          {complete
            ? "Complete"
            : issue
              ? "Stopped"
              : ended
                ? "Finishing"
                : paused
                  ? "Paused"
                  : "Playing"}{" "}
          · {samples.length}/{count} samples
        </strong>
        {!ended && !issue && (
          <button
            onClick={() => {
              const v = player.current!;
              if (v.paused) void v.play().catch(() => error("Playback failed"));
              else v.pause();
            }}
          >
            {paused ? "Resume" : "Pause"}
          </button>
        )}
        <button disabled={!samples.length} onClick={download}>
          Export review
        </button>
        <button onClick={back}>Back to inputs</button>
      </div>
      {issue && <p role="alert">{issue}</p>}
      <div className="report" style={{ maxHeight: 180, overflow: "auto" }}>
        {samples.map((r) => (
          <p key={r.offsetMs}>
            <b>{r.offsetMs / 1000} s</b> · {describe(r)}
          </p>
        ))}
      </div>
    </section>
  );
}
