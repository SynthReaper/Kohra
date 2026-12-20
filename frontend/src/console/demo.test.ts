import { afterEach, expect, it, vi } from "vitest";
import { DemoRun } from "./demo";
import { browserDemo, type Settings, type Snapshot } from "./client";

afterEach(() => {
  vi.restoreAllMocks();
});

function trip(scene: Settings["scene"] = "fog") {
  const time = vi.spyOn(performance, "now").mockReturnValue(0);
  const run = new DemoRun(
    {
      zone: {
        id: "nh44-demo",
        direction: "N",
        startM: 1000,
        endM: 1300,
        rangeM: 1500,
      },
      vehicles: [
        { id: "A", segment: "nh44-demo", direction: "N", m: 370, speedMps: 15 },
      ],
    },
    scene,
  );
  const first = run.request("runs") as Snapshot;
  const prefix = "runs/" + first.id;
  return {
    first,
    run,
    at(ms: number, action?: string) {
      time.mockReturnValue(ms);
      return (
        action
          ? run.request(prefix + "/controls", { action })
          : run.request(prefix + "/snapshot")
      ) as Snapshot;
    },
  };
}

it("leaves the normal build on the API transport", () => {
  expect(browserDemo).toBe(false);
});
it("counts one claim, rejects a duplicate and never replays after recovery", () => {
  const { first, run, at } = trip();
  expect(first.status).toBe("CONFLICT");
  const fog = at(2000, "release");
  const url = "warnings/" + fog.warnings[0].key + "/claim";
  expect(run.request(url)).toMatchObject({ sample: 2 });
  expect(() => run.request(url)).toThrow();
  expect(at(2500, "duplicate").duplicates).toBe(1);
  at(3500, "cut");
  expect(at(7999).status).toBe("CONFIRMED");
  expect(at(8000).status).toBe("UNKNOWN");
  expect(at(8001, "restore").decisions[0].reason).toBe("ALREADY_ISSUED");
  expect(at(8100).warnings).toHaveLength(1);
  expect(first.warnings).toHaveLength(0);
});
it("never grants a stale claim or an alert after zone entry", () => {
  const { run, at } = trip();
  const w = at(2000, "release").warnings[0];
  at(8000);
  expect(() => run.request("warnings/" + w.key + "/claim")).toThrow();
  expect(at(42000, "release").decisions[0].reason).toBe("IN_ZONE");
  expect(at(62000, "release").decisions[0].reason).toBe("PASSED_ZONE");
});
it.each(["mist", "highway"] as const)("keeps %s silent", (scene) => {
  const { first, at } = trip(scene);
  expect(first.warnings).toHaveLength(0);
  expect(at(2000, "release").warnings).toHaveLength(0);
});
