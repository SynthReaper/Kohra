// Layout is in screen pixels. Never write display offsets back to the input.
export type Point = { x: number; y: number };
export type Box = Point & {
  w: number;
  h: number;
  radius?: number;
  body?: { angle: number; scale: number };
};
export type Pin = Point & {
  id: string;
  south: boolean;
  angle: number;
  metres: number;
  carScale?: number;
};
export type Marker = Pin & { anchor: Point; name?: Box; label: string };

// A pair of angled cars can share an axis-aligned bounding box while
// occupying separate lanes. Test the four body axes before displacing one.
function separate(a: Box, b: Box) {
  if (!a.body || !b.body) return false;
  const reach = (body: NonNullable<Box["body"]>, axis: number) =>
    body.scale *
    (21 * Math.abs(Math.cos(body.angle - axis)) +
      10 * Math.abs(Math.sin(body.angle - axis)));
  for (const axis of [
    a.body.angle,
    b.body.angle,
    a.body.angle + Math.PI / 2,
    b.body.angle + Math.PI / 2,
  ]) {
    const distance = Math.abs(
      (a.x - b.x) * Math.cos(axis) + (a.y - b.y) * Math.sin(axis),
    );
    if (distance >= reach(a.body, axis) + reach(b.body, axis) + 0.5)
      return true;
  }
  return false;
}

// Keep each label connected to its own vehicle even in a tight cluster.
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

export const markerScale = (width: number, height: number) =>
  Math.max(0.57, Math.min(1, width / 900, height / 380));
export function placeMarkers(
  pins: Pin[],
  selected: string,
  width: number,
  height: number,
  zone?: Point,
  reserved: Box[] = [],
) {
  const small = width < 600;
  const size = markerScale(width, height);
  const obstacles = [...reserved];
  const free = (box: Box, gap = 4) =>
    box.x - box.w / 2 >= 3 &&
    box.x + box.w / 2 <= width - 3 &&
    box.y - box.h / 2 >= 3 &&
    box.y + box.h / 2 <= height - 3 &&
    obstacles.every(
      (b) =>
        // Rotated cars in opposite lanes can have overlapping rectangular
        // bounds even when their enclosing circles are completely separate.
        (box.radius !== undefined &&
          b.radius !== undefined &&
          Math.hypot(box.x - b.x, box.y - b.y) >= box.radius + b.radius) ||
        separate(box, b) ||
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
    const car = pin.carScale ?? (zone ? 1 : 0);
    const w = (car ? (42 * cos + 20 * sin + 4) * car : 32) * size,
      h = (car ? (42 * sin + 20 * cos + 4) * car : 32) * size;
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
    const radius = pin.carScale
      ? Math.hypot(21, 10) * pin.carScale * size
      : undefined;
    const box = candidates
      .map(([u, v]) => ({
        x: x + u * (w + 6),
        y: y + v * (h + 6),
        w,
        h,
        radius,
        body: pin.carScale
          ? { angle: radians, scale: pin.carScale * size }
          : undefined,
      }))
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
    for (const dx of [
      w + 5,
      -w - 5,
      w * 1.6,
      -w * 1.6,
      0,
      2 * w + 10,
      -2 * w - 10,
    ]) {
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
    let box: Box | undefined;
    for (const [dx, dy] of offsets) {
      const candidate = { x: x + dx, y: marker.y + dy, w, h };
      if (!free(candidate)) continue;
      box ??= candidate;
      if (
        markers.some(
          (other) =>
            other.name && crosses(marker, candidate, other, other.name),
        )
      )
        continue;
      box = candidate;
      break;
    }
    if (box) {
      marker.name = box;
      obstacles.push(box);
    }
  }
  return { markers, badge, size, font };
}
