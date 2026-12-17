import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player, type Snapshot } from "./client";

describe("delivery boundaries", () => {
  let p: Player;
  const update = vi.fn();
  const frame = {
    id: "run",
    seq: 2,
    monitor: "V2",
    sample: 1,
    nowMs: 30,
    capturedMs: 0,
    status: "CONFIRMED",
    warnings: ["V1", "V2"].map((cab) => ({
      key: "run-" + cab,
      cab,
      claimed: null,
      sample: 1,
    })),
  } as Snapshot;
  beforeEach(() => {
    vi.stubGlobal(
      "Audio",
      class {
        pause() {}
      },
    );
    p = new Player(update, vi.fn());
    vi.spyOn(p, "play").mockResolvedValue();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });
  it("reserves playback for the selected receiver", () => {
    p.apply(frame, performance.now());
    expect(p.play).toHaveBeenCalledExactlyOnceWith(frame.warnings[1]);
  });
  it("rejects same or older snapshots and other runs", () => {
    p.apply(frame, performance.now());
    p.apply(frame, performance.now());
    p.apply({ ...frame, seq: 1 }, performance.now());
    p.apply({ ...frame, seq: 4, id: "old" }, performance.now());
    expect(update).toHaveBeenCalledTimes(1);
  });
  it("does not play a late response", () => {
    p.apply(frame, performance.now() - 6000);
    expect(p.play).not.toHaveBeenCalled();
  });
  it("never retries a claimed warning", () => {
    p.apply(
      {
        ...frame,
        warnings: frame.warnings.map((w) => ({ ...w, claimed: 42 })),
      },
      performance.now(),
    );
    expect(p.play).not.toHaveBeenCalled();
  });
  it("does not allow actions on a stopped run", () => {
    p.stop();
    p.apply(frame, performance.now());
    expect(update).not.toHaveBeenCalled();
  });
});
