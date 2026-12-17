type Vertex = { x: number; y: number; m: number };
export function readRoute(json: string) {
  const obj = JSON.parse(json);
  const line = obj?.type === "Feature" ? obj.geometry : obj;
  if (
    line?.type !== "LineString" ||
    !Array.isArray(line.coordinates) ||
    line.coordinates.length < 2 ||
    line.coordinates.length > 10000
  )
    throw Error("Use a GeoJSON LineString with 2 to 10,000 points.");
  const vertices: Vertex[] = [];
  let length = 0;
  for (const pair of line.coordinates) {
    if (
      !Array.isArray(pair) ||
      !Number.isFinite(pair[0]) ||
      !Number.isFinite(pair[1]) ||
      Math.abs(pair[0]) > 180 ||
      Math.abs(pair[1]) >= 89
    )
      throw Error("Invalid longitude or latitude.");
    const [lon, lat] = pair,
      [x0, y0] = line.coordinates[0];
    const x = (lon - x0) * 111195 * Math.cos((y0 * Math.PI) / 180),
      y = (y0 - lat) * 111195;
    const prev = vertices.at(-1);
    if (prev) {
      const step = Math.hypot(x - prev.x, y - prev.y);
      if (!step) continue;
      length += step;
    }
    vertices.push({ x, y, m: length });
  }
  if (length < 10 || length > 100000 || vertices.at(-1)!.y >= 0)
    throw Error("Supply a south-to-north track between 10 m and 100 km.");
  const xs = vertices.map((v) => v.x),
    ys = vertices.map((v) => v.y);
  const mid = (a: number[]) => (Math.max(...a) + Math.min(...a)) / 2;
  const scale = Math.min(
    820 / (Math.max(...xs) - Math.min(...xs)),
    340 / (Math.max(...ys) - Math.min(...ys)),
  );
  const mx = mid(xs),
    my = mid(ys);
  for (const v of vertices) {
    v.x = 500 + (v.x - mx) * scale;
    v.y = 230 + (v.y - my) * scale;
  }
  function at(m: number) {
    if (m < 0 || m > length) return null;
    let lo = 0,
      hi = vertices.length - 1;
    while (hi - lo > 1) {
      const i = (hi + lo) >> 1;
      if (vertices[i].m < m) lo = i;
      else hi = i;
    }
    const a = vertices[lo],
      b = vertices[hi],
      t = (m - a.m) / (b.m - a.m);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  const path = (start = 0, end = length) =>
    [at(start), ...vertices.filter((v) => v.m > start && v.m < end), at(end)]
      .map((v) => v?.x + "," + v?.y)
      .join(" ");
  return { length, at, path };
}
