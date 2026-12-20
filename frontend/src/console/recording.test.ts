import { expect, it } from "vitest";
import { fleetAt, header, parseTrace, pastTrack } from "./recording";
import { readRoute } from "./route";
const row = "0,300,X,N,10,15";
const parse = (rows: string) => parseTrace(header + "\n" + rows, 65, "test");
it("uses real media offsets and independent fleet positions", () => {
  const points = parse(row + "\n0,300,Y,S,22,8\n60.125,111,X,N,700,12");
  expect(points.map((x) => x.offsetMs)).toEqual([0, 60125]);
  expect(points[0].vehicles.map((x) => x.id)).toEqual(["X", "Y"]);
  expect(points[1].vehicles[0].m).toBe(700);
});
it.each([
  "",
  row + "\n" + row,
  "0,NaN,X,N,0,0",
  row + "\n1,300,X,N,95,10",
  "0,42,X,Q,10,5",
  "65,150,A,S,5,1",
  row + "\n0,250,Y,N,1,2",
  "12,200,Z,N,1,1\n" + row,
  "0,1,X,N,-1,3",
  "0,1,X,N,1,99",
])("rejects invalid data %s", (rows) => expect(() => parse(rows)).toThrow());
const route = (coordinates: number[][]) =>
  readRoute(JSON.stringify({ type: "LineString", coordinates }));
it("locates vehicles along route and excludes out of bounds positions", () => {
  const r = route([
    [77, 29],
    [77, 29.01],
  ]);
  expect(r.length).toBeCloseTo(1111.95);
  expect(r.at(r.length / 2)?.y).toBeCloseTo(230);
  expect(r.at(-1)).toBeNull();
  expect(r.at(1112)).toBeNull();
});
it.each([
  [
    [77, 29],
    [77, 28.9],
  ],
  [
    [77, 29],
    [77, 29],
  ],
  [
    [181, 0],
    [182, 1],
  ],
])("rejects unsuitable tracks", (a, b) =>
  expect(() => route([a, b])).toThrow(),
);

it("interpolates by ID on the video clock without rewriting the measurements", () => {
  const a = parse(
    "0,100,A,N,100,10\n0,100,B,S,600,12\n2.5,200,B,S,570,12\n2.5,200,A,N,130,14",
  );
  expect(fleetAt(a, 625).map((v) => v.m)).toEqual([107.5, 592.5]);
  expect(fleetAt(a, 1250)[0].speedMps).toBe(12);
  expect(fleetAt(a, 2500)).toBe(a[1].vehicles);
  expect(fleetAt(a, 59000)).toEqual(a[1].vehicles);
  expect(pastTrack(a, a[1].offsetMs)).toBe(false);
  expect(pastTrack(a, a[1].offsetMs + 1)).toBe(true);
  expect(pastTrack([], 0)).toBe(true);
  expect(a[0].vehicles[0].m).toBe(100);
});
it("does not invent a car before its first sample, across a reversal or after removal", () => {
  const a = parse(
    "1,100,A,N,100,10\n1,100,B,S,600,12\n5,200,A,S,140,15\n5,200,C,N,20,5",
  );
  expect(fleetAt(a, 999)).toEqual([]);
  expect(fleetAt(a, 3000)).toEqual(a[0].vehicles);
  expect(fleetAt(a, 5000).map((v) => v.id)).toEqual(["A", "C"]);
});

it.each(["N,60", "S,140"])(
  "rejects contradictory travel %s before playing any frame",
  (pair) => {
    const direction = pair[0];
    expect(() =>
      parse(`0,100,X,${direction},100,10\n4,100,X,${pair},10`),
    ).toThrow(/contradicts/);
  },
);
