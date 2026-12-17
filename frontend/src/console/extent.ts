import type { Vehicle, Zone } from "./client";

// Fix the reference frame for a whole recording or simulation interval.
// Only the visual scale uses projected positions. Policy sees measured positions.
export function extent(
  zone: Pick<Zone, "startM" | "endM">,
  fleet: Vehicle[],
  durationSeconds = 0,
) {
  let min = zone.startM - 100,
    max = zone.endM + 100;
  for (const v of fleet) {
    const end =
      v.m + (v.direction === "N" ? 1 : -1) * v.speedMps * durationSeconds;
    min = Math.min(min, v.m, end);
    max = Math.max(max, v.m, end);
  }
  return { min, max };
}

export function replayHorizon(nowMs: number) {
  return 90 * (1 + Math.floor(nowMs / 90000));
}
