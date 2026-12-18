import { useEffect, useState, type RefObject } from "react";
import type { Recording } from "./recording";

export type Playback = {
  clip: Recording;
  video: RefObject<HTMLVideoElement | null>;
};

// Read the decoder's clock on every draw. Never integrate a timer or simulate
// motion while the media is buffering, paused or in a background tab.
export function useMediaTime(playback: Playback | undefined, interval: number) {
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!playback) return;
    const video = playback.video.current!;
    let request = 0,
      last = -Infinity;
    const sync = () => setTime(video.currentTime * 1000);
    const tick = (now: number) => {
      if (now - last >= interval) {
        sync();
        last = now;
      }
      request = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(request);
      sync();
    };
    const start = () => {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(tick);
    };
    video.addEventListener("playing", start);
    video.addEventListener("pause", stop);
    video.addEventListener("seeked", sync);
    video.addEventListener("ended", stop);
    sync();
    if (!video.paused) start();
    return () => {
      cancelAnimationFrame(request);
      video.removeEventListener("playing", start);
      video.removeEventListener("pause", stop);
      video.removeEventListener("seeked", sync);
      video.removeEventListener("ended", stop);
    };
  }, [playback, interval]);
  return time;
}
