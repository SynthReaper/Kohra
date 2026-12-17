import { it, expect } from "vitest";
import { valid, type Snapshot } from "./client";
const state = {
  status: "CONFIRMED",
  nowMs: 7000,
  capturedMs: 2000,
} as Snapshot;
it("expires at exactly six seconds", () => {
  expect(valid(state, 999)).toBe(true);
  expect(valid(state, 1000)).toBe(false);
});
it("holds when disconnected or uncertain", () => {
  expect(valid({ ...state, nowMs: 2100 }, 2000)).toBe(false);
  for (const status of ["CONFLICT", "UNKNOWN", "PENDING"])
    expect(valid({ ...state, status }, 0)).toBe(false);
});
