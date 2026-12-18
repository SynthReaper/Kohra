// Layout is in screen pixels. Never write display offsets back to the input.
export type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
export type Pin = Point & {
  id: string;
  south: boolean;
  angle: number;
  metres: number;
};
export type Marker = Pin & { anchor: Point; name?: Box; label: string };

export function placeMarkers(
  pins: Pin[],
  selected: string,
  width: number,
  height: number,
  zone?: Point,
) {
  const small = width < 600;
  const scale = Math.min(1, width / 900, height / 380);
  const size = Math.max(0.57, scale);
  const controls = small ? 170 : 222;
  const obstacles: Box[] = [
    { x: width - controls / 2, y: 0, w: controls, h: small ? 78 : 112 },
    { x: width / 2, y: height, w: width, h: small ? 46 : 64 },
  ];
  if (!zone)
    obstacles.push({
      x: 0,
      y: 0,
      w: Math.min(width * 0.85, 660),
      h: small ? 118 : 112,
    });
  const free = (box: Box, gap = 4) =>
    box.x - box.w / 2 >= 3 &&
    box.x + box.w / 2 <= width - 3 &&
    box.y - box.h / 2 >= 3 &&
    box.y + box.h / 2 <= height - 3 &&
    obstacles.every(
      (b) =>
        Math.abs(box.x - b.x) >= (box.w + b.w) / 2 + gap ||
        Math.abs(box.y - b.y) >= (box.h + b.h) / 2 + gap,
    );
  const ordered = pins
    .slice()
    .sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
  const markers: Marker[] = [];
  for (const pin of ordered) {
    // Only visible, successfully placed vehicles count toward the map budget.
    if (markers.length === 14) break;
    if (pin.x < 0 || pin.x > width || pin.y < 0 || pin.y > height) continue;
    const radians = (pin.angle * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians)),
      sin = Math.abs(Math.sin(radians));
    const w = (42 * cos + 20 * sin + 4) * size,
      h = (42 * sin + 20 * cos + 4) * size;
    const x = Math.max(w / 2 + 4, Math.min(width - w / 2 - 4, pin.x));
    const y = Math.max(h / 2 + 4, Math.min(height - h / 2 - 4, pin.y));
    const dir = pin.south ? -1 : 1;
    const candidates = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, -dir],
      [0, dir],
      [1, dir],
      [-1, dir],
      [1, -dir],
      [-1, -dir],
      [0, 2],
      [0, -2],
      [0, 3],
      [0, -3],
    ];
    const box = candidates
      .map(([u, v]) => ({ x: x + u * (w + 6), y: y + v * (h + 6), w, h }))
      .find((b) => free(b, 1));
    if (!box) continue;
    obstacles.push(box);
    markers.push({
      ...pin,
      anchor: { x: pin.x, y: pin.y },
      x: box.x,
      y: box.y,
      label:
        pin.id.length < 4
          ? "Cab " + pin.id
          : pin.id.length > 10
            ? pin.id.slice(0, 9) + "…"
            : pin.id,
    });
  }
  const font = small ? 10 : 12;
  const zoneWidth = small ? 138 : 182;
  const zoneX = zone
    ? Math.max(zoneWidth / 2 + 5, Math.min(width - zoneWidth / 2 - 5, zone.x))
    : 0;
  const badge =
    zone && zone.x >= 0 && zone.x <= width
      ? [zone.y - 65, zone.y + 65, 22, height - 22]
          .map((y) => ({ x: zoneX, y, w: zoneWidth, h: small ? 23 : 29 }))
          .find((b) => free(b))
      : undefined;
  if (badge) obstacles.push(badge);
  for (const marker of markers) {
    if (markers.length > 6 && marker.id !== selected) continue;
    const w = Math.max(small ? 51 : 72, marker.label.length * font * 0.91 + 16),
      h = small ? 21 : 26;
    const sign =
      Math.sign(marker.y - marker.anchor.y) || (marker.south ? -1 : 1);
    const x = Math.min(width - w / 2 - 5, Math.max(w / 2 + 5, marker.x));
    const step = (small ? 34 : 49) * sign;
    const offsets = [
      [0, step],
      [0, -step],
      [w + 5, step],
      [-w - 5, step],
      [w + 5, 0],
      [-w - 5, 0],
      [0, step * 1.8],
      [0, -step * 1.8],
    ];
    if (marker.id === selected) {
      for (const dx of [w * 1.6, -w * 1.6, 0]) {
        for (const dy of [
          0,
          step,
          -step,
          step * 2,
          -step * 2,
          step * 3,
          -step * 3,
        ])
          offsets.push([dx, dy]);
      }
    }
    const box = offsets
      .map(([dx, dy]) => ({ x: x + dx, y: marker.y + dy, w, h }))
      .find((b) => free(b));
    if (box) {
      marker.name = box;
      obstacles.push(box);
    }
  }
  return { markers, badge, size, font };
}
