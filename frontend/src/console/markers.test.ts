import { expect, it } from "vitest";
import { placeMarkers } from "./markers";

const pin = {
  id: "A",
  x: 260,
  y: 108,
  metres: 16150,
  angle: -22,
  south: false,
};
it.each([
  [334, 230],
  [940, 380],
  [1440, 850],
])("separates cabs at the same metre on %i x %i maps", (width, height) => {
  const point = { ...pin, x: width * 0.87, y: height * 0.4 };
  const { markers, badge, size } = placeMarkers(
    [
      { ...point, id: "C" },
      point,
      { ...point, id: "B", x: width * 0.1, y: height * 0.73, south: true },
    ],
    "A",
    width,
    height,
    { x: width / 2, y: height / 2 },
  );
  expect(markers.map((m) => m.id)).toEqual(["A", "C", "B"]);
  expect(markers[0].x).toBe(point.x);
  expect(markers[1].anchor).toEqual({ x: point.x, y: point.y });
  expect(markers[1].metres).toBe(point.metres);
  expect(markers.every((m) => m.name)).toBe(true);
  const boxes = [
    ...markers.map((m) => ({ ...m, w: 46.5 * size, h: 34.3 * size })),
    ...markers.map((m) => m.name!),
    ...(badge ? [badge] : []),
  ];
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      expect(
        Math.abs(a.x - b.x) >= (a.w + b.w) / 2 ||
          Math.abs(a.y - b.y) >= (a.h + b.h) / 2,
      ).toBe(true);
    }
});
it("prioritizes the selected vehicle in a dense group without pinning offscreen vehicles to edges", () => {
  const fleet = Array.from({ length: 14 }, (_, i) => ({
    ...pin,
    id: String(i),
  }));
  const { markers } = placeMarkers(
    [...fleet, { ...pin, x: -10 }],
    "13",
    620,
    310,
  );
  expect(markers[0].id).toBe("13");
  expect(markers[0].name).toBeDefined();
  expect(markers.some((m) => m.id === "A")).toBe(false);
  expect(new Set(markers.map((m) => [m.x, m.y].join())).size).toBe(
    markers.length,
  );
});

it("counts only visible markers toward the limit and keeps the selected cab", () => {
  const fleet = Array.from({ length: 500 }, (_, i) => ({
    ...pin,
    id: String(i),
    x: (i - 480) * 65,
    y: 160,
  }));
  const { markers } = placeMarkers(fleet, "499", 1440, 400);
  expect(markers).toHaveLength(14);
  expect(markers[0].id).toBe("499");
  expect(markers.every((m) => m.anchor.x >= 0)).toBe(true);
});

it("leaves room for a wrapped route panel and all five recorded labels", () => {
  const controls = [
    { x: 83, y: 43, w: 142, h: 58 },
    { x: 261, y: 20, w: 140, h: 30 },
    { x: 92, y: 216, w: 156, h: 18 },
  ];
  const fleet = ["Pine", "Oak", "Park", "Fir", "Cedar"].map((id, i) => ({
    ...pin,
    id,
    x: [146, 189, 164, 157, 146][i],
    y: [170, 115, 124, 127, 169][i],
    south: i === 1,
  }));
  const { markers } = placeMarkers(
    fleet,
    "Pine",
    338,
    230,
    undefined,
    controls,
  );
  expect(markers).toHaveLength(5);
  for (const marker of markers) {
    const a = marker.name!;
    expect(a).toBeDefined();
    for (const b of controls)
      expect(
        Math.abs(a.x - b.x) >= (a.w + b.w) / 2 ||
          Math.abs(a.y - b.y) >= (a.h + b.h) / 2,
      ).toBe(true);
  }
});

it("does not displace a passing car when only the rectangular screen bounds intersect", () => {
  const a = { ...pin, x: 300, y: 200, carScale: 0.85, angle: -30 };
  const b = {
    ...a,
    x: 311,
    y: 200 + 11 * Math.sqrt(3),
    angle: 150,
    south: true,
    id: "B",
  };
  for (const selected of ["A", "B"]) {
    const { markers } = placeMarkers([a, b], selected, 940, 400);
    expect(markers).toHaveLength(2);
    for (const m of markers)
      expect([m.x, m.y]).toEqual([m.anchor.x, m.anchor.y]);
  }
});

it("keeps passing cars in opposite lanes on a diagonal bend", () => {
  const a = { ...pin, x: 300, y: 200, carScale: 0.5, angle: -45 };
  const b = { ...a, x: 318.4, y: 218.4, angle: 135, south: true, id: "B" };
  const { markers } = placeMarkers([a, b], "A", 940, 400);
  expect(markers.map((m) => [m.x, m.y])).toEqual([
    [300, 200],
    [318.4, 218.4],
  ]);
  const colliding = placeMarkers([a, { ...b, x: 300, y: 200 }], "A", 940, 400);
  expect(colliding.markers[1].x).not.toBe(300);
});
