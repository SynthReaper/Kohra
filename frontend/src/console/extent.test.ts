import { expect, it } from "vitest";
import { extent, replayHorizon } from "./extent";
const zone = {
  id: "sample",
  direction: "N" as const,
  startM: 1000,
  endM: 1300,
};
const fleet = [
  {
    id: "West",
    segment: "sample",
    direction: "S" as const,
    m: 424,
    speedMps: 12,
  },
  {
    id: "East",
    segment: "sample",
    direction: "N" as const,
    m: 1422,
    speedMps: 14,
  },
];
it("holds a common map scale through the one-minute replay", () => {
  const view = (ms: number) => extent(zone, fleet, replayHorizon(ms));
  expect(view(0)).toEqual({ min: -656, max: 2682 });
  expect(view(67400)).toEqual(view(0));
  expect(view(89999)).toEqual(view(0));
  expect(view(90000).max).toBeGreaterThan(view(89999).max);
});
it("uses all measured positions for recorded runs without projecting future motion", () => {
  expect(extent(zone, [...fleet, { ...fleet[1], m: 2900 }])).toEqual({
    min: 424,
    max: 2900,
  });
});
