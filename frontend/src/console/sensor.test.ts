import { expect, it } from "vitest";
import { parseReading } from "./sensor";

it("preserves measurement and source time", () => {
  const row = { visibilityM: 123.5, sensorAt: 8001 };
  expect(parseReading(JSON.stringify(row), 10000)).toEqual(row);
});
it.each([
  [100, 8000],
  [100, 10001],
  [100, null],
  [-1, 9999],
  [100001, 9999],
  ["85", 9999],
  [null, 9999],
])("rejects invalid serial values %s at %s", (visibilityM, sensorAt) => {
  expect(() =>
    parseReading(JSON.stringify({ visibilityM, sensorAt }), 10000),
  ).toThrow();
});
