import type { readRoute } from "./route";
import type { Input, Vehicle } from "./client";
import { roadVideo } from "./media";
export type Point = {
  cameraAt?: number;
  sensorAt?: number;
  offsetMs: number;
  visibilityM: number;
  vehicles: Vehicle[];
};
export type Recording = {
  archiveRoute?: ReturnType<typeof readRoute>;
  file: File;
  points: Point[];
  realtime?: boolean;
};
export const header = "seconds,visibilityM,id,direction,m,speedMps";
export function parseTrace(csv: string, duration: number, segment: string) {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== header)
    throw Error("Expected CSV columns " + header);
  const points: Point[] = [];
  const last = new Map<
    string,
    { offsetMs: number; m: number; direction: string }
  >();
  for (const [index, line] of lines.entries()) {
    const cells = line.split(",").map((v) => v.trim());
    const [time, visibility, id, direction, position, speed] = cells;
    const offsetMs = Math.round(Number(time) * 1000),
      visibilityM = Number(visibility),
      m = Number(position),
      speedMps = Number(speed);
    const fail = (why: string) =>
      Error("CSV line " + (index + 2) + " · " + why);
    if (
      cells.length !== 6 ||
      ![time, visibility, position, speed].every((x) =>
        /^\d+(\.\d+)?$/.test(x),
      ) ||
      !/^[\w-]{1,32}$/.test(id) ||
      (direction !== "N" && direction !== "S")
    )
      throw fail(
        "Use six fields, numeric measurements, a vehicle ID and N or S.",
      );
    if (
      !Number.isFinite(duration) ||
      offsetMs >= duration * 1000 ||
      offsetMs > 3600000 ||
      visibilityM > 100000 ||
      m > 1000000 ||
      speedMps > 80
    )
      throw fail("Check video duration and measurement ranges.");
    let point = points.at(-1);
    if (point && point.offsetMs > offsetMs)
      throw fail("Sort by increasing seconds.");
    if (!point || point.offsetMs !== offsetMs) {
      point = { offsetMs, visibilityM, vehicles: [] };
      points.push(point);
      if (points.length > 100) throw fail("Maximum 100 timestamps.");
    }
    if (
      point.vehicles.length >= 500 ||
      point.visibilityM !== visibilityM ||
      point.vehicles.some((v) => v.id === id)
    )
      throw fail("Use one visibility and up to 500 unique IDs per timestamp.");
    const previous = last.get(id);
    if (
      previous &&
      Math.abs(m - previous.m) * 1000 >
        80 * (offsetMs - previous.offsetMs) + 1e-6
    )
      throw fail(
        id +
          " moves faster than 80 m/s between timestamps. Check units and positions.",
      );
    if (
      previous?.direction === direction &&
      (m - previous.m) * (direction === "N" ? 1 : -1) < -1
    )
      throw fail(id + " displacement contradicts direction.");
    last.set(id, { offsetMs, m, direction });
    point.vehicles.push({ id, segment, direction, m, speedMps });
  }
  if (!points.length) throw Error("Add at least one measurement.");
  return points;
}

export async function readFrame(
  file: File,
  point: Point,
): Promise<Input["observation"]> {
  return {
    ...point,
    sourceId: "clip_" + point.offsetMs,
    image: await readImage(file, point.offsetMs, point.cameraAt != null),
  };
}

export async function readImage(
  file: File,
  offsetMs: number,
  exact = false,
  checkOnly = false,
) {
  const media = await roadVideo(file);
  const video = document.createElement("video");
  const src = URL.createObjectURL(media);
  video.muted = true;
  if (exact && !video.requestVideoFrameCallback) {
    URL.revokeObjectURL(src);
    throw Error("Use a browser that exposes video frame timestamps.");
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        reject(
          Error("Cannot decode frame. Use a browser-supported MP4 or WebM."),
        );
      };
      const timer = setTimeout(fail, 12000);
      video.onerror = fail;
      video.onloadedmetadata = () => {
        if (exact) {
          video.requestVideoFrameCallback((_, frame) => {
            clearTimeout(timer);
            if (Math.round(frame.mediaTime * 1000) !== offsetMs)
              reject(
                Error(
                  "Decoded frame timestamp differs from the source manifest.",
                ),
              );
            else resolve();
          });
        }
        // Seek just inside the millisecond-rounded presentation interval.
        video.currentTime = (offsetMs + (exact ? 0.5 : 0)) / 1000;
      };
      video.onseeked = () => {
        if (exact) return;
        clearTimeout(timer);
        resolve();
      };
      video.src = src;
    });
    if (checkOnly) return "";
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      1280 / Math.max(video.videoWidth, video.videoHeight),
    );
    canvas.width = video.videoWidth * scale;
    canvas.height = video.videoHeight * scale;
    canvas
      .getContext("2d")!
      .drawImage(video, 0, 0, canvas.width, canvas.height);
    // Yield during JPEG encoding so large frames do not block map interaction.
    const image = await new Promise<string>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob)
            return reject(Error("Cannot encode the selected video frame."));
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        },
        "image/jpeg",
        0.9,
      );
    });
    return image;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(src);
  }
}

// The video can outlast its track. Preserve the last fix for review only.
export function pastTrack(points: Point[], ms: number) {
  const last = points.at(-1);
  return !last || ms > last.offsetMs;
}

// Display only. Do not create observations between actual CSV timestamps.
export function fleetAt(points: Point[], ms: number): Vehicle[] {
  const i = points.findIndex((p) => p.offsetMs > ms);
  if (i < 0) return points.at(-1)?.vehicles ?? [];
  if (i === 0) return [];
  const a = points[i - 1],
    b = points[i];
  if (ms === a.offsetMs) return a.vehicles;
  const next = new Map(b.vehicles.map((v) => [v.id, v]));
  const fraction = (ms - a.offsetMs) / (b.offsetMs - a.offsetMs);
  return a.vehicles.map((v) => {
    const end = next.get(v.id);
    if (!end || end.direction !== v.direction || end.segment !== v.segment)
      return v;
    return {
      ...v,
      m: v.m + (end.m - v.m) * fraction,
      speedMps: v.speedMps + (end.speedMps - v.speedMps) * fraction,
    };
  });
}
