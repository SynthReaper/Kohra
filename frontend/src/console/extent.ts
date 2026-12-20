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

// The scripted trip ends fifteen seconds after the last approaching cab clears
// the zone. A fixed camera prevents a zoom jump or a moving finish line.
export function replayHorizon(
  zone: Pick<Zone, "direction" | "startM" | "endM">,
  fleet: Vehicle[],
) {
  let seconds = 0;
  for (const v of fleet) {
    if (v.speedMps <= 0 || v.direction !== zone.direction) continue;
    const remaining = v.direction === "N" ? zone.endM - v.m : v.m - zone.startM;
    seconds = Math.max(seconds, remaining / v.speedMps);
  }
  return Math.ceil(seconds) + 15;
}

// Scripted positions carry their own sample clock. Use that timestamp,
// never the wall clock, and never extrapolate an uploaded fix.
export function scriptedFleet(
  fleet: (Vehicle & { atMs?: number })[],
  ms: number,
) {
  return fleet.map((v) => {
    const dt = ms - (v.atMs ?? ms);
    if (dt < 0 || dt > 500) return v;
    return {
      ...v,
      m: v.m + ((v.direction === "N" ? 1 : -1) * v.speedMps * dt) / 1000,
    };
  });
}
