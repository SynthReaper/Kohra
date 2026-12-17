import { expect, it } from "vitest";
import { header, parseTrace } from "./recording";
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
