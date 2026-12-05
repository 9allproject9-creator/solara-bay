// The six outer islands. They began as faceted backdrops seen from town; the oversea highway (world/highway.js)
// now runs 160-340 m off three of them and bores through the east one, so they are terrain: one height function
// (the mesh samples it, the highway asks it where its tunnel runs) with a sand rim at the waterline on the gentle
// shores and cliffs on the others, scrub and pine forest, bare rock on the steep faces, wind-burnt grass on top.
import * as THREE from 'three';
import { atmoMat, GLSL_NOISE } from '../engine/shaderlib.js';
import { SEA_LEVEL } from './layout.js';
import { mulberry32, smoothstep } from '../core/math.js';

const SPOTS = [[3200, -800], [-2900, 1900], [600, 3600], [-1800, -3300], [3900, 2600], [-4200, -600]];
// sizes as the old faceted build drew them (it took two numbers per vertex of its 960: skip them the same way)
export const ISLANDS = (() => {
  const rnd = mulberry32(42);
  return SPOTS.map(([x, z], k) => {
    const r = 500 + rnd() * 600, h = 120 + rnd() * 260;
    for (let i = 0; i < 1920; i++) rnd();
    return { x, z, r, rz: r * 0.71, h, k, step: k < 4 ? 12 : 20 };
  });
})();

// ---------- smooth value noise (deterministic; a JS twin of the shaders') ----------
function hash(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z, n) { let s = 0, a = 0.5; for (let i = 0; i < n; i++) { s += a * vnoise(x, z); x = x * 2.03 + 13.1; z = z * 2.03 + 7.7; a *= 0.5; } return s; }
// ridged: sharp crests, the spurs and gullies running down a hillside
function ridged(x, z, n) { let s = 0, a = 0.5; for (let i = 0; i < n; i++) { const v = 1 - Math.abs(vnoise(x, z) * 2 - 1); s += a * v * v; x = x * 2.07 + 5.3; z = z * 2.07 + 9.1; a *= 0.5; } return s; }

// island I's ground height at x, z (-1e9 well out at sea); out.rid / out.soft: the ridge value and how gentle the shore is
const _o = { rid: 0, soft: 0 };
function islandH(I, x, z, out = _o) {
  const a = (x - I.x) / I.r, b = (z - I.z) / I.rz;
  let rho = Math.sqrt(a * a + b * b);
  if (rho > 1.3) return -1e9;
  const ca = rho > 1e-6 ? a / rho : 1, sa = rho > 1e-6 ? b / rho : 0;
  // a ragged coast (the outline swells and bites in by up to ~8 %), and round it shores that run gently out
  // under the water (beaches) or drop in as cliffs
  const wob = 1 + 0.16 * (fbm(ca * 1.7 + I.k * 7.3, sa * 1.7 + I.k * 2.1, 3) - 0.5);
  const soft = smoothstep(0.42, 0.6, fbm(ca * 1.3 + I.k * 4.1 + 20, sa * 1.3 + 3, 2));
  rho /= wob;
  const n = 0.75 + 0.35 * Math.sin(a * 3.1 + 0.1) * Math.cos(b * 2.7) + 0.15 * Math.sin(a * 9 + b * 7);
  const q = Math.max(0, 1 - rho * rho);
  const prof = Math.sqrt(q) * (1 - soft) + Math.pow(q, 0.85) * soft;
  const rid = ridged(x / 230 + I.k * 3.1, z / 230 - I.k * 1.3, 4);
  const body = I.h * n * prof * (0.8 + 0.5 * rid);
  // the rim: the slope eases out to a sand shelf a little above the water before it goes under
  const apron = (8.3 + 2.4 * soft) * smoothstep(1.06 + 0.1 * soft, 0.96, rho);
  const lumps = (fbm(x / 41, z / 41, 3) - 0.5) * 6 * smoothstep(1.0, 0.86, rho);
  out.rid = rid; out.soft = soft;
  return SEA_LEVEL - 8 + body + apron + lumps;
}
// the highest island ground at x, z (-1e9 at open sea)
export function moundHeight(x, z) {
  let y = -1e9;
  for (const I of ISLANDS) {
    if (Math.abs(x - I.x) > I.r * 1.3 || Math.abs(z - I.z) > I.rz * 1.3) continue;
    const v = islandH(I, x, z); if (v > y) y = v;
  }
  return y;
}

// ---------- paint: sand at the water, scrub and pine forest, rock where it is steep, dry grass on top ----------
const C = {
  wet: [0.24, 0.2, 0.14], sand: [0.56, 0.48, 0.33], scrub: [0.11, 0.15, 0.055], grass: [0.2, 0.22, 0.09],
  forest: [0.045, 0.085, 0.035], rock: [0.2, 0.185, 0.165], cliff: [0.26, 0.235, 0.2], dry: [0.33, 0.29, 0.17],
};
const mix3 = (o, c, k) => { o[0] += (c[0] - o[0]) * k; o[1] += (c[1] - o[1]) * k; o[2] += (c[2] - o[2]) * k; };
function paint(geo) {
  const I = geo.userData.island, p = geo.attributes.position, nm = geo.attributes.normal, col = geo.attributes.color;
  const o = [0, 0, 0], tmp = { rid: 0, soft: 0 };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = nm.getY(i);
    islandH(I, x, z, tmp);
    const e = y - SEA_LEVEL, slope = 1 - ny;
    const f = fbm(x / 95 + I.k, z / 95, 3), g = fbm(x / 23, z / 23, 2);
    // vegetation: forest in the hollows and on the lower slopes, scrub and grass on the spurs
    o[0] = C.scrub[0]; o[1] = C.scrub[1]; o[2] = C.scrub[2];
    mix3(o, C.grass, smoothstep(0.45, 0.7, g) * 0.7);
    const forest = smoothstep(0.44, 0.56, f + (0.32 - tmp.rid) * 0.6) * (1 - smoothstep(I.h * 0.55, I.h * 0.85, e));
    mix3(o, C.forest, forest);
    mix3(o, C.dry, smoothstep(I.h * 0.58, I.h * 0.95, e + (g - 0.5) * 40) * 0.85);
    // rock on the steep faces (sea cliffs a paler, salt-stained stone)
    const rock = smoothstep(0.3, 0.52, slope + (g - 0.5) * 0.12);
    mix3(o, e < 40 ? C.cliff : C.rock, rock);
    // the shore: a sand shelf on the gentle shores, wet sand at the water
    const shore = (1 - smoothstep(2.2, 4.5, e + (g - 0.5) * 2)) * (1 - smoothstep(0.32, 0.5, slope));
    mix3(o, C.sand, shore);
    mix3(o, C.wet, 1 - smoothstep(0.2, 1.1, e));
    // gullies hold shade
    const ao = 0.78 + 0.22 * smoothstep(0.1, 0.45, tmp.rid);
    col.setXYZ(i, o[0] * ao, o[1] * ao, o[2] * ao);
  }
  col.needsUpdate = true;
}

function islandGeometry(I) {
  const st = I.step, x0 = I.x - I.r * 1.18, z0 = I.z - I.rz * 1.18;
  const nx = Math.ceil((I.r * 2.36) / st) + 1, nz = Math.ceil((I.rz * 2.36) / st) + 1;
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = Math.max(islandH(I, x0 + i * st, z0 + j * st), SEA_LEVEL - 14);
  // keep the cells with any corner near or above the water; vertices re-indexed to the kept ones
  const map = new Int32Array(nx * nz).fill(-1), pos = [], idx = [];
  const vtx = (i, j) => { const k = j * nx + i; if (map[k] < 0) { map[k] = pos.length / 3; pos.push(x0 + i * st, H[k], z0 + j * st); } return map[k]; };
  const lo = SEA_LEVEL - 3;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], d = H[(j + 1) * nx + i + 1];
    if (a < lo && b < lo && c < lo && d < lo) continue;
    const va = vtx(i, j), vb = vtx(i + 1, j), vc = vtx(i, j + 1), vd = vtx(i + 1, j + 1);
    // split along the shorter-rise diagonal (no saw-tooth on the ridges)
    if (Math.abs(a - d) < Math.abs(b - c)) idx.push(va, vc, vd, va, vd, vb);
    else idx.push(va, vc, vb, vb, vc, vd);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere(); g.computeBoundingBox();
  g.userData.island = I;
  paint(g);
  return g;
}

let _mat = null;
function islandMaterial() {
  if (_mat) return _mat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  _mat = atmoMat(m, 'islands', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIsWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIsWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIsWP;\n' + GLSL_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // break the 12 m cells up: tree crowns and clearings, stones, streaks down the rock
        {
          vec2 p = vIsWP.xz;
          float big = fbm3(p * 0.021), mid = vnoise(p * 0.11), fine = vnoise(p * 0.55 + vec2(vIsWP.y * 0.3));
          float green = smoothstep(0.0, 0.05, diffuseColor.g - diffuseColor.r);
          diffuseColor.rgb *= 0.74 + 0.36 * big + green * (0.32 * mid - 0.12) + 0.14 * (fine - 0.5);
          float streak = vnoise(vec2(p.x * 0.06 + p.y * 0.06, vIsWP.y * 0.7));
          diffuseColor.rgb *= 1.0 - (1.0 - green) * 0.18 * smoothstep(0.55, 0.9, streak);
        }`);
  });
  return _mat;
}

export function buildIslandMeshes() {
  const mat = islandMaterial();
  return ISLANDS.map((I) => {
    const m = new THREE.Mesh(islandGeometry(I), mat);
    m.matrixAutoUpdate = false;
    m.receiveShadow = true;
    return m;
  });
}

// lower every vertex that fn moves (fn(x, y, z) -> a new y, or null to leave it), then re-shade and re-paint
export function carveIsland(mesh, fn) {
  const g = mesh.geometry, p = g.attributes.position;
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    const y = fn(p.getX(i), p.getY(i), p.getZ(i));
    if (y !== null && y !== undefined) { p.setY(i, y); n++; }
  }
  if (!n) return 0;
  p.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere(); g.computeBoundingBox();
  paint(g);
  return n;
}
