import { expect, it } from "vitest";
import { summarize } from "./results";
it("uses measured times and counts failed trials separately", () => {
  expect(
    summarize([
      { ms: 99 },
      { failure: "timeout" },
      { ms: 4 },
      { ms: 6 },
      { ms: 7 },
    ]),
  ).toEqual({ total: 5, success: 4, median: 6.5, p95: 99 });
  expect(summarize([])).toEqual({
    total: 0,
    success: 0,
    median: null,
    p95: null,
  });
});
