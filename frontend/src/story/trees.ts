import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Procedural winter trees. Two species:
 *  - bare broadleaf: recursive branching with curved, tapering limbs, frost on upward faces and fine twigs as lines
 *  - conifer: trunk with ~18 tiers of drooping, flattened branch sprays, snow on their tops
 * Each species has a few variants, rendered as InstancedMesh so ~200 detailed trees cost a handful of draw calls.
 */

type Rng = () => number;
export const rngFrom = (seed: number): Rng => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

const UP = new THREE.Vector3(0, 1, 0);
const BARK = new THREE.Color("#3b3836");
const BARK_DARK = new THREE.Color("#2a2826");
const FROST = new THREE.Color("#e9eff6");
const NEEDLE = new THREE.Color("#22382f");
const NEEDLE_2 = new THREE.Color("#2d4a3d");
const SNOW = new THREE.Color("#f3f7fb");

function perpendicular(dir: THREE.Vector3, rng: Rng) {
  const a = Math.abs(dir.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0);
  const p = new THREE.Vector3().crossVectors(dir, a).normalize();
  return p.applyAxisAngle(dir, rng() * Math.PI * 2);
}

function colorize(g: THREE.BufferGeometry, paint: (n: THREE.Vector3, p: THREE.Vector3, out: THREE.Color) => void) {
  const pos = g.attributes.position, nor = g.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const n = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i);
    p.fromBufferAttribute(pos, i);
    paint(n, p, c);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

export interface TreeVariant {
  body: THREE.BufferGeometry;
  twigs?: Float32Array; // line segment pairs in local space
}

export function bareTree(seed: number, height: number): TreeVariant {
  const rng = rngFrom(seed);
  const parts: THREE.BufferGeometry[] = [];
  const twigs: number[] = [];
  const q = new THREE.Quaternion();
  const maxDepth = 4;

  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, depth: number) => {
    const len = a.distanceTo(b);
    if (len < 1e-3) return;
    const radial = depth <= 1 ? 7 : depth <= 2 ? 5 : 3;
    const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
    g.translate(0, len / 2, 0);
    q.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    g.applyQuaternion(q);
    g.translate(a.x, a.y, a.z);
    parts.push(g);
  };

  const grow = (p: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    // Two sub-segments with a bend, so limbs curve rather than kink.
    const bend = perpendicular(dir, rng).multiplyScalar(0.18 + rng() * 0.22);
    const mid = p.clone().addScaledVector(dir, len * 0.5);
    const dir2 = dir.clone().add(bend).addScaledVector(UP, depth > 1 ? 0.12 : 0.04).normalize();
    const end = mid.clone().addScaledVector(dir2, len * 0.5);
    limb(p, mid, r, r * 0.86, depth);
    limb(mid, end, r * 0.86, r * 0.7, depth);

    if (depth >= maxDepth) {
      // Fine twigs: short forked lines, the fuzzy crown you see on a bare tree in mist.
      for (let k = 0; k < 5; k++) {
        const td = dir2.clone().add(perpendicular(dir2, rng).multiplyScalar(0.6 + rng() * 0.6)).addScaledVector(UP, 0.25).normalize();
        const a = end.clone().addScaledVector(dir2, -len * 0.25 * rng());
        const b = a.clone().addScaledVector(td, len * (0.35 + rng() * 0.4));
        twigs.push(a.x, a.y, a.z, b.x, b.y, b.z);
        const td2 = td.clone().add(perpendicular(td, rng).multiplyScalar(0.7)).normalize();
        const c = b.clone().addScaledVector(td2, len * 0.22);
        twigs.push(b.x, b.y, b.z, c.x, c.y, c.z);
      }
      return;
    }
    const n = depth === 0 ? 3 + Math.floor(rng() * 2) : 2 + (rng() < 0.55 ? 1 : 0);
    const twist = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const start = i === 0 ? end.clone() : mid.clone().lerp(end, 0.35 + rng() * 0.6);
      const az = twist + (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.6;
      const spread = (depth === 0 ? 0.55 : 0.42) + rng() * 0.35;
      const side = new THREE.Vector3().crossVectors(dir2, Math.abs(dir2.y) < 0.95 ? UP : new THREE.Vector3(1, 0, 0)).normalize().applyAxisAngle(dir2, az);
      const child = dir2.clone().multiplyScalar(Math.cos(spread)).addScaledVector(side, Math.sin(spread)).addScaledVector(UP, 0.12).normalize();
      grow(start, child, len * (0.66 + rng() * 0.14), r * (i === 0 ? 0.7 : 0.58), depth + 1);
    }
  };

  const trunkDir = new THREE.Vector3((rng() - 0.5) * 0.12, 1, (rng() - 0.5) * 0.12).normalize();
  grow(new THREE.Vector3(0, -0.4, 0), trunkDir, height * 0.36, height * 0.024, 0);

  const body = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  parts.forEach((g) => g.dispose());
  body.computeBoundingSphere();
  colorize(body, (n, p, c) => {
    c.copy(BARK).lerp(BARK_DARK, Math.max(0, 0.4 - p.y / height));
    // Hoarfrost on upward-facing bark, more of it higher up where branches are thin.
    const frost = THREE.MathUtils.smoothstep(n.y, 0.15, 0.85) * (0.35 + 0.55 * THREE.MathUtils.clamp(p.y / height, 0, 1));
    c.lerp(FROST, frost);
  });
  return { body, twigs: new Float32Array(twigs) };
}

export function conifer(seed: number, height: number): TreeVariant {
  const rng = rngFrom(seed);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.05, height * 0.022, height, 6, 1, true);
  trunk.translate(0, height / 2 - 0.3, 0);
  parts.push(trunk.toNonIndexed());
  const tiers = 18;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const y = height * (0.12 + 0.86 * k) + (rng() - 0.5) * 0.25;
    const reach = Math.pow(1 - k, 0.95) * height * 0.3 + 0.35;
    const blades = Math.max(4, Math.round(5 + reach * 2.6));
    const off = rng() * Math.PI * 2;
    for (let b = 0; b < blades; b++) {
      const len = reach * (0.78 + rng() * 0.38);
      const g = new THREE.ConeGeometry(0.3 + reach * 0.16, len, 4, 1);
      g.rotateZ(-Math.PI / 2); // tip along +x
      g.translate(len / 2, 0, 0);
      g.scale(1, 0.32, 1); // flatten into a spray
      g.rotateZ(-(0.18 + rng() * 0.3 + k * 0.1)); // droop
      g.rotateY(off + (b / blades) * Math.PI * 2 + (rng() - 0.5) * 0.5);
      g.translate(0, y, 0);
      parts.push(g.toNonIndexed());
      g.dispose();
    }
  }
  const tip = new THREE.ConeGeometry(0.35, height * 0.12, 5);
  tip.translate(0, height * 0.99, 0);
  parts.push(tip.toNonIndexed());
  const body = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  body.computeVertexNormals();
  body.computeBoundingSphere();
  colorize(body, (n, p, c) => {
    if (Math.hypot(p.x, p.z) < 0.12 && p.y < height * 0.95) return void c.copy(BARK_DARK);
    c.copy(NEEDLE).lerp(NEEDLE_2, (Math.sin(p.x * 3.1 + p.z * 2.3 + p.y) + 1) * 0.25);
    c.lerp(SNOW, THREE.MathUtils.smoothstep(n.y, 0.35, 0.8) * 0.9);
  });
  return { body };
}

export interface Forest {
  group: THREE.Group;
  count: number;
}

/** Scatter trees beside the corridor. `count` is the total number of trees. */
/** `clear` lists [x, z, radius] circles kept free of trees: camera stations and the sensor mast. */
export function buildForest(count: number, clear: [number, number, number][] = [], seed = 11): Forest {
  const rng = rngFrom(seed);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: false });
  const variants: { v: TreeVariant; kind: "bare" | "pine"; mats: THREE.Matrix4[] }[] = [
    { v: bareTree(101, 15), kind: "bare", mats: [] },
    { v: bareTree(202, 13), kind: "bare", mats: [] },
    { v: bareTree(303, 17), kind: "bare", mats: [] },
    { v: bareTree(404, 12), kind: "bare", mats: [] },
    { v: conifer(505, 13), kind: "pine", mats: [] },
    { v: conifer(606, 16), kind: "pine", mats: [] },
    { v: conifer(707, 11), kind: "pine", mats: [] },
  ];
  const p = new THREE.Vector3(), s = new THREE.Vector3(), qq = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0, tries = 0; i < count && tries < count * 20; tries++) {
    const side = i % 2 ? 1 : -1;
    // Denser rows near the verge so silhouettes read; sparse further out into the fields.
    const near = rng() < 0.55;
    const x = side * (near ? 15 + rng() * 14 : 30 + rng() * 120);
    const z = 60 - rng() * 980;
    if (clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) continue;
    i++;
    const pine = rng() < 0.42;
    const pool = variants.filter((v) => (v.kind === "pine") === pine);
    const v = pool[Math.floor(rng() * pool.length)];
    const k = 0.75 + rng() * 0.55;
    p.set(x, 0, z);
    e.set((rng() - 0.5) * 0.05, rng() * Math.PI * 2, (rng() - 0.5) * 0.05);
    qq.setFromEuler(e);
    s.set(k, k * (0.9 + rng() * 0.25), k);
    v.mats.push(new THREE.Matrix4().compose(p, qq, s));
  }
  const twigAll: number[] = [];
  const tmp = new THREE.Vector3();
  for (const { v, mats } of variants) {
    if (!mats.length) continue;
    const mesh = new THREE.InstancedMesh(v.body, mat, mats.length);
    mats.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (v.twigs) {
      for (const m of mats) {
        for (let j = 0; j < v.twigs.length; j += 3) {
          tmp.set(v.twigs[j], v.twigs[j + 1], v.twigs[j + 2]).applyMatrix4(m);
          twigAll.push(tmp.x, tmp.y, tmp.z);
        }
      }
    }
  }
  if (twigAll.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(twigAll, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#4a4b50", transparent: true, opacity: 0.85 }));
    lines.frustumCulled = false;
    group.add(lines);
  }
  return { group, count };
}
