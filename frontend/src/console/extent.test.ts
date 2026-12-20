import { expect, it } from "vitest";
import { extent, replayHorizon, scriptedFleet } from "./extent";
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
  const cars = [
    ...fleet,
    { ...fleet[1], id: "Approach", m: 370, speedMps: 15 },
  ];
  const duration = replayHorizon(zone, cars);
  expect(duration).toBe(77);
  expect(extent(zone, cars, duration)).toEqual({ min: -500, max: 2500 });
  expect(
    replayHorizon({ ...zone, direction: "S" }, [{ ...fleet[0], m: 1600 }]),
  ).toBe(65);
});
it("moves in both directions between samples without modifying source positions", () => {
  const sample = fleet.map((v) => ({ ...v, atMs: 500 }));
  expect(scriptedFleet(sample, 750).map((v) => v.m)).toEqual([421, 1425.5]);
  expect(scriptedFleet(sample, 1001)).toEqual(sample);
  expect(scriptedFleet(fleet, 750)).toEqual(fleet);
  expect(sample.map((v) => v.m)).toEqual([424, 1422]);
});
it("uses all measured positions for recorded runs without projecting future motion", () => {
  expect(extent(zone, [...fleet, { ...fleet[1], m: 2900 }])).toEqual({
    min: 424,
    max: 2900,
  });
});
