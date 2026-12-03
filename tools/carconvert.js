// Dev tool (driven from tools/cars.html through `npm run dev`): turns Daniel Zhabotinsky's "Low poly model" cars
// (CC BY 4.0; the downloaded originals sit in _cars_raw/, which is not in git) into the game's car assets in
// docs/assets/cars/:
//   <id>.bin    part groups in game space (z forward, y up, +x = driver side), quantized, with baked ambient
//               occlusion, door cut-out flags, bumper flags and lamp kinds per vertex
//   *.webp      the texture atlases at game size (shared between cars where the source image is the same)
//   cars.json   dimensions, wheel hubs, steering pivot, seat, door cut-out, a procedural profile fitted to the
//               model (the far-distance stand-in) and the credits
// The doors are not separate objects in these models, so the driver / passenger door is described as a region of
// the side (between the seams found in the body mesh): the game discards that region from the body while a door is
// open and draws a copy of the same triangles, clipped to the region, swinging on the hinge.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RAW = '/_cars_raw/';
const OUT = 'docs/assets/cars/';
export const AUTHOR = { name: 'Daniel Zhabotinsky', url: 'https://sketchfab.com/DanielZhabotinsky' };
// door seams (z0 rear edge, z1 front edge, y0 bottom) in the model's own length axis, read off the body mesh
// (vertical groove columns in the side skin, see the notes). winExtra: other glass pieces that belong to the door.
// texPatch { slot: { from: [u, v], to: [u0, v0, u1, v1], flat } }: a region the model maps by mistake covered with a
// piece of the same atlas (flat: with that piece's mean colour). The van's dash top and a few cabin panels sit on a
// steering-wheel picture, magnified into big blotches; their UVs start in the plain grain tile right above it, which
// is what they were meant to show, but magnified ~10x the grain itself is soft noise, so they get its mean colour.
export const CARS = [
  { id: 'ace11', src: 'ace_11_-_low_poly_model.glb', title: "Ace '11 - Low Poly model", uid: '055ff8a21b8d4d279debca089e2fafcd', types: ['compact'], door: { z0: -0.30, z1: 0.70, y0: 0.40 } },
  { id: 'kiri86', src: 'kiri_86_-_low_poly_model.glb', title: "Kiri '86 - Low poly model", uid: '5c17c582ef9549798f694b660feea42a', types: ['sedan'], door: { z0: -0.155, z1: 0.835, y0: 0.35 } },
  { id: 'fair80', src: 'fairheaven_lt_80_-_low_poly_model.glb', title: "Fairheaven LT '80 - Low poly model", uid: 'e2678da920cc4be68dbc193727919ffb', types: ['taxi', 'police'], door: { z0: -0.18, z1: 0.86, y0: 0.36 } },
  { id: 'phoenix71', src: 'phoenix_455_71_-_low_poly_model.glb', title: "Phoenix 455 '71 - Low poly model", uid: '955edc733c6d44fabc0ad7c246a15896', types: ['muscle'], door: { z0: -0.72, z1: 0.65, y0: 0.34 }, bumperCut: { front: [0.42, 0.46] } },
  { id: 'shvan92', src: 'shvan_92_-_low_poly_model.glb', title: "Shvan '92 - Low poly model", uid: '09d718c9cf72401b8534d265a06a803f', types: ['van'], door: { z0: 0.745, z1: 1.765, y0: 0.33, winExtra: /Body_glass/i }, texPatch: { intB: { from: [0.8, 0.53], to: [0.843, 0.64, 0.998, 0.721], flat: true } } },
  { id: 'urban10', src: 'urban10.glb', title: "Urban '10 - Low poly model", uid: '2866efdfa943484391ef8313768e074d', types: ['suv'], door: { z0: -0.15, z1: 0.88, y0: 0.35 } },
  { id: 'gallo99', src: 'jdm_sport_99/scene.gltf', title: "JDM Sport '99 - Low Poly model", uid: '6dd4ae19c454414d9eed2bc524515d78', types: ['sports'], door: { z0: -0.62, z1: 0.715, y0: 0.36 } },
];
const slug = (s) => s.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const modelUrl = (c) => `https://sketchfab.com/3d-models/${slug(c.title)}-${c.uid}`;

// texture slot -> [edge px, WebP quality]
const TEX_PLAN = { glass: [1024, 0.88], trimB: [1024, 0.86], trimMR: [512, 0.9], intB: [1024, 0.86], intMR: [512, 0.9], tireB: [512, 0.88], tireMR: [256, 0.9], plate: [256, 0.9], badge: [512, 0.9] };

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const log = (...a) => { console.log(...a); if (globalThis.__carlog) globalThis.__carlog(a.join(' ')); };

// ---------------------------------------------------------------- source files
async function fetchSource(src) {
  const url = RAW + src, base = url.slice(0, url.lastIndexOf('/') + 1);
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  let json, bin;
  if (dv.getUint32(0, true) === 0x46546c67) {
    const jlen = dv.getUint32(12, true);
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jlen)));
    const off = 20 + jlen;
    bin = new Uint8Array(buf, off + 8, dv.getUint32(off, true));
  } else {
    json = JSON.parse(new TextDecoder().decode(buf));
    bin = new Uint8Array(await (await fetch(base + json.buffers[0].uri)).arrayBuffer());
  }
  const images = await Promise.all(json.images.map(async (im) => {
    if (im.bufferView !== undefined) {
      const bv = json.bufferViews[im.bufferView], o = bv.byteOffset || 0;
      return { bytes: bin.slice(o, o + bv.byteLength), mime: im.mimeType };
    }
    const r = await fetch(base + im.uri);
    return { bytes: new Uint8Array(await r.arrayBuffer()), mime: /\.png$/i.test(im.uri) ? 'image/png' : 'image/jpeg' };
  }));
  const mats = {};
  for (const m of json.materials) {
    const p = m.pbrMetallicRoughness || {};
    const img = (t) => (t ? json.textures[t.index].source : -1);
    mats[m.name] = { base: img(p.baseColorTexture), mr: img(p.metallicRoughnessTexture), c: p.baseColorFactor || [1, 1, 1, 1], m: p.metallicFactor ?? 1, r: p.roughnessFactor ?? 1 };
  }
  // geometry through GLTFLoader, with every image swapped for a 1 px stand-in (the real ones are re-encoded below)
  const manager = new THREE.LoadingManager();
  const STUB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  manager.setURLModifier((u) => (/^blob:|\.(png|jpe?g)$/i.test(u) ? STUB : u));
  const gltf = await new GLTFLoader(manager).loadAsync(url);
  return { url, json, images, mats, scene: gltf.scene };
}

// ---------------------------------------------------------------- helpers
function groupOf(name, mat) {
  if (/Caliper/i.test(name)) return null;
  if (/RB1c_Tire/i.test(mat)) return /Wheel/i.test(name) ? 'wheel' : null;
  if (/Steering/i.test(name)) return 'steer';
  if (/Numberplate/i.test(mat)) return 'plate';
  if (/Carbadge/i.test(mat)) return 'badge';
  if (/Transperent|Transparent/i.test(mat)) return 'glass';
  if (/Lights_and_Glass/i.test(mat)) return 'lamps';
  if (/bodymat/i.test(mat)) return 'paint';
  if (/Interior/i.test(mat)) return 'interior';
  return 'trim';
}
function lampKind(name) {
  if (/Headlight/i.test(name)) return 1;
  if (/Brake|Taillight/i.test(name)) return 2;
  if (/Reverse/i.test(name)) return 3;
  if (/Blinker/i.test(name)) return 4;
  return 0;
}
function boxOf(g) { g.computeBoundingBox(); return g.boundingBox.clone(); }
function unionBox(list) { const b = new THREE.Box3(); for (const g of list) b.union(boxOf(g)); return b; }
function triCount(g) { return g.index.count / 3; }

// connected pieces of a mesh (vertices welded by position)
function components(g) {
  const p = g.attributes.position, idx = g.index.array, nT = idx.length / 3;
  const key = new Map(), weld = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const k = Math.round(p.getX(i) * 5000) + ',' + Math.round(p.getY(i) * 5000) + ',' + Math.round(p.getZ(i) * 5000);
    let w = key.get(k);
    if (w === undefined) { w = key.size; key.set(k, w); }
    weld[i] = w;
  }
  const par = new Int32Array(key.size).map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < nT; t++) {
    const a = find(weld[idx[t * 3]]), b = find(weld[idx[t * 3 + 1]]);
    par[b] = a;
    const c = find(weld[idx[t * 3 + 2]]);
    par[c] = find(a);
  }
  const comp = new Int32Array(nT), stats = new Map();
  for (let t = 0; t < nT; t++) {
    const r = find(weld[idx[t * 3]]);
    comp[t] = r;
    let s = stats.get(r);
    if (!s) stats.set(r, (s = { tris: 0, box: new THREE.Box3() }));
    s.tris++;
    for (let k = 0; k < 3; k++) s.box.expandByPoint(_v.fromBufferAttribute(p, idx[t * 3 + k]));
  }
  return { comp, stats };
}

// keep only some triangles (compacting the vertices)
function subset(g, keepTri) {
  const idx = g.index.array, nT = idx.length / 3;
  const map = new Int32Array(g.attributes.position.count).fill(-1);
  const out = [];
  let n = 0;
  for (let t = 0; t < nT; t++) {
    if (!keepTri(t)) continue;
    for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k]; if (map[i] < 0) map[i] = n++; out.push(map[i]); }
  }
  const r = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name], arr = new a.array.constructor(n * a.itemSize);
    for (let i = 0; i < map.length; i++) if (map[i] >= 0) for (let e = 0; e < a.itemSize; e++) arr[map[i] * a.itemSize + e] = a.array[i * a.itemSize + e];
    r.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  r.setIndex(out);
  return r;
}

// ---------------------------------------------------------------- ambient occlusion (voxel ray march)
// Every vertex looks out over its hemisphere through a 3.5 cm voxel copy of the car: body, trim, interior and wheels
// block, glass lets part of the light through, the ground under the car blocks most of it (some bounce comes back).
function bakeAO(targets, occluders, glassOcc, ground = true) {
  const CELL = 0.035;
  const box = new THREE.Box3();
  for (const g of [...occluders, ...glassOcc]) box.union(boxOf(g));
  box.expandByScalar(0.15);
  const nx = Math.ceil((box.max.x - box.min.x) / CELL), ny = Math.ceil((box.max.y - box.min.y) / CELL), nz = Math.ceil((box.max.z - box.min.z) / CELL);
  const grid = new Uint8Array(nx * ny * nz);
  const cell = (x, y, z) => {
    const i = Math.floor((x - box.min.x) / CELL), j = Math.floor((y - box.min.y) / CELL), k = Math.floor((z - box.min.z) / CELL);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -1;
    return (k * ny + j) * nx + i;
  };
  const raster = (g, val) => {
    const p = g.attributes.position, idx = g.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      _a.fromBufferAttribute(p, idx[t]); _b.fromBufferAttribute(p, idx[t + 1]); _c.fromBufferAttribute(p, idx[t + 2]);
      const e = Math.max(_a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a));
      const n = Math.max(1, Math.ceil(e / (CELL * 0.5)));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, w = j / n;
        const x = _a.x + (_b.x - _a.x) * u + (_c.x - _a.x) * w, y = _a.y + (_b.y - _a.y) * u + (_c.y - _a.y) * w, z = _a.z + (_b.z - _a.z) * u + (_c.z - _a.z) * w;
        const c = cell(x, y, z);
        if (c >= 0 && grid[c] < val) grid[c] = val;
      }
    }
  };
  for (const g of glassOcc) raster(g, 1);
  for (const g of occluders) raster(g, 2);
  // cosine-weighted hemisphere directions (Fibonacci spiral)
  const N = 48, dirs = [];
  for (let i = 0; i < N; i++) {
    const r = Math.sqrt((i + 0.5) / N), phi = i * 2.399963;
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(Math.max(0, 1 - r * r))]);
  }
  const STEP = CELL * 0.7, MAXD = 1.4, t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (const g of targets) {
    const p = g.attributes.position, nrm = g.attributes.normal, aux = g.attributes.aux;
    for (let v = 0; v < p.count; v++) {
      _v.fromBufferAttribute(p, v); _n.fromBufferAttribute(nrm, v).normalize();
      t1.set(Math.abs(_n.x) > 0.9 ? 0 : 1, Math.abs(_n.x) > 0.9 ? 1 : 0, 0).cross(_n).normalize();
      t2.crossVectors(_n, t1);
      let sum = 0;
      for (const [dx, dy, dz] of dirs) {
        const rx = t1.x * dx + t2.x * dy + _n.x * dz, ry = t1.y * dx + t2.y * dy + _n.y * dz, rz = t1.z * dx + t2.z * dy + _n.z * dz;
        // a pane counts once per ray (a slanted one spans several voxels along it) and lets most of the light
        // through, so the cabin gets the daylight its windows let in
        let T = 1, glass = false;
        for (let d = CELL * 1.6; d < MAXD; d += STEP) {
          const x = _v.x + rx * d, y = _v.y + ry * d, z = _v.z + rz * d;
          if (ground && y < 0) { T *= 0.35; break; }
          const c = cell(x, y, z);
          if (c < 0) break;
          const gv = grid[c];
          if (gv === 2) { T = 0; break; }
          if (gv === 1 && !glass) { T *= 0.8; glass = true; }
        }
        sum += T;
      }
      aux.array[v * 4] = Math.round(Math.min(1, sum / N) * 255);
    }
  }
}

// ---------------------------------------------------------------- a bumper modelled into the shell
// Some noses are one piece with the body (phoenix71's body-colour bumper): [depth, top] takes the corner of the car
// ahead of `depth` back from the front end and below `top` as the front bumper. Body and trim triangles crossing its
// edges are split along them, so the piece and the hole it leaves have straight edges (the corners the two sides
// share are copied, so the piece comes away, and sags, on its own); lamp and glass pieces reaching down into it go
// whole (the indicators). A dark panel across the nose behind it stands for the bumper beam, so the car isn't hollow
// once the bumper is gone.
function cutBumper(prims, [depth, top], L2) {
  const z0 = L2 - depth;
  // splits g's triangles along the cut (the plane z = z0 below `top`, y = top ahead of z0) and returns which of the
  // resulting triangles are inside it. A new corner takes the attributes interpolated along the edge it cuts (the
  // flag channels of aux from the nearer end); the inside and outside parts get corners of their own.
  let split = 0;
  const splitAlong = (g) => {
    const names = Object.keys(g.attributes), src = names.map((nm) => g.attributes[nm]);
    const data = src.map((a) => Array.from(a.array)), P = data[names.indexOf('position')];
    const idx = g.index.array, nT = idx.length / 3;
    const sd = (i, pl) => (pl === 0 ? P[i * 3 + 2] - z0 : top - P[i * 3 + 1]);   // > 0: inside
    const lerpV = (i, j, t) => {
      const nv = P.length / 3;
      src.forEach((a, k) => {
        const n = a.itemSize, d = data[k], fl = a.array instanceof Float32Array;
        for (let e = 0; e < n; e++) {
          const A = d[i * n + e], B = d[j * n + e];
          const v = names[k] === 'aux' && e > 0 ? (t < 0.5 ? A : B) : A + (B - A) * t;
          d.push(fl ? v : Math.round(v));
        }
        if (names[k] === 'normal') {
          const o = d.length - 3, l = Math.hypot(d[o], d[o + 1], d[o + 2]) || 1;
          d[o] /= l; d[o + 1] /= l; d[o + 2] /= l;
        }
      });
      return nv;
    };
    // Sutherland-Hodgman against one plane (sign 1 keeps the inside); keeps the polygon's winding
    const clip = (poly, pl, sign, cache) => {
      const out = [];
      for (let a = 0; a < poly.length; a++) {
        const i = poly[a], j = poly[(a + 1) % poly.length], si = sd(i, pl) * sign, sj = sd(j, pl) * sign;
        if (si >= 0) out.push(i);
        if ((si >= 0) !== (sj >= 0)) {
          const lo = Math.min(i, j), hi = Math.max(i, j), key = lo + '_' + hi + '_' + pl;
          let v = cache.get(key);
          if (v === undefined) { v = lerpV(lo, hi, sd(lo, pl) / (sd(lo, pl) - sd(hi, pl))); cache.set(key, v); }
          out.push(v);
        }
      }
      return out;
    };
    const outIdx = [], inside = [], cIn = new Map(), cOut = new Map();
    const fan = (poly, flag) => { for (let k = 1; k + 1 < poly.length; k++) { outIdx.push(poly[0], poly[k], poly[k + 1]); inside.push(flag); } };
    let n = 0;
    for (let t = 0; t < nT; t++) {
      const tri = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      const s0 = tri.map((i) => sd(i, 0)), s1 = tri.map((i) => sd(i, 1));
      const allOut = s0.every((s) => s <= 0) || s1.every((s) => s <= 0);
      const allIn = !allOut && s0.every((s) => s >= 0) && s1.every((s) => s >= 0);
      if (allIn || allOut) { outIdx.push(...tri); inside.push(allIn ? 1 : 0); continue; }
      n++;
      fan(clip(clip(tri, 0, 1, cIn), 1, 1, cIn), 1);
      fan(clip(tri, 0, -1, cOut), 0);
      fan(clip(clip(tri, 0, 1, cOut), 1, -1, cOut), 0);
    }
    if (n) {
      src.forEach((a, k) => g.setAttribute(names[k], new THREE.BufferAttribute(new a.array.constructor(data[k]), a.itemSize, a.normalized)));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(outIdx), 1));
      split += n;
    }
    return Uint8Array.from(inside);
  };
  const flagTris = (g, inside) => {
    const pos = g.attributes.position, idx = g.index.array, nT = idx.length / 3, n0 = pos.count;
    const usedOut = new Uint8Array(n0), copy = new Map(), extra = [];
    for (let t = 0; t < nT; t++) if (!inside[t]) for (let k = 0; k < 3; k++) usedOut[idx[t * 3 + k]] = 1;
    for (let t = 0; t < nT; t++) if (inside[t]) for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      if (!usedOut[v]) continue;
      let c = copy.get(v);
      if (c === undefined) { c = n0 + extra.length; copy.set(v, c); extra.push(v); }
      idx[t * 3 + k] = c;
    }
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name], n = a.itemSize, arr = new a.array.constructor((n0 + extra.length) * n);
      arr.set(a.array);
      extra.forEach((v, j) => { for (let e = 0; e < n; e++) arr[(n0 + j) * n + e] = a.array[v * n + e]; });
      g.setAttribute(name, new THREE.BufferAttribute(arr, n, a.normalized));
    }
    const aux = g.attributes.aux.array;
    for (let t = 0; t < nT; t++) if (inside[t]) for (let k = 0; k < 3; k++) aux[idx[t * 3 + k] * 4 + 2] = 1;
  };
  let tris = 0;
  for (const p of prims) {
    const g = p.geo;
    let inside;
    if (p.group === 'paint' || p.group === 'trim') inside = splitAlong(g);
    else if (p.group === 'lamps' || p.group === 'glass') {
      const nT = g.index.array.length / 3;
      inside = new Uint8Array(nT);
      const { comp, stats } = components(g);
      for (const s of stats.values()) {
        const c = s.box.getCenter(new THREE.Vector3());
        s.take = s.box.min.y < top && c.z > z0 && s.box.max.y < top + 0.15;
      }
      for (let t = 0; t < nT; t++) if (stats.get(comp[t]).take) inside[t] = 1;
    } else continue;
    const n = inside.reduce((s, x) => s + x, 0);
    if (n) { flagTris(g, inside); tris += n; }
  }
  // the beam: across the inside of the shell, just behind the cut, from the shell's lowest point there to a little
  // above the cut (behind the grille); flat dark plastic (the uv of the darkest trim nearby)
  const zb = z0 + 0.03;
  let xb = 0, yb0 = 1e9;
  for (const p of prims) if (p.group === 'paint') {
    const pos = p.geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(z - zb) > 0.06 || y > top) continue;
      xb = Math.max(xb, Math.abs(pos.getX(i))); yb0 = Math.min(yb0, y);
    }
  }
  xb -= 0.04; yb0 += 0.02;
  const yb1 = top + 0.04;
  let best = null, bd = 1e9;
  for (const p of prims) if (p.group === 'trim') {
    const pos = p.geo.attributes.position, uv = p.geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const d = pos.getX(i) ** 2 + (pos.getY(i) - (yb0 + yb1) / 2) ** 2 + (pos.getZ(i) - (zb + 0.2)) ** 2;
      if (d < bd) { bd = d; best = { p, u: uv.getX(i), v: uv.getY(i) }; }
    }
  }
  if (!best || xb < 0.3) { log(`  bumper cut: ${tris} tris (${split} split), no beam`); return; }
  const P = [-xb, yb0, zb, xb, yb0, zb, xb, yb1, zb, -xb, yb1, zb];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([best.u, best.v, best.u, best.v, best.u, best.v, best.u, best.v]), 2));
  g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
  prims.push({ name: 'BumperBeam_front', mat: best.p.mat, group: 'trim', geo: g });
  log(`  bumper cut: ${tris} tris (${split} split), beam ${(xb * 2).toFixed(2)} x ${(yb1 - yb0).toFixed(2)} m at z ${zb.toFixed(2)}`);
}

// ---------------------------------------------------------------- one car
export async function convertCar(cfg, texSaved) {
  const t0 = performance.now();
  const S = await fetchSource(cfg.src);
  S.scene.updateMatrixWorld(true);
  // model space (x length, y up, -z driver side) -> game space (z forward, +x driver side): turn -90 deg about y
  const ROT = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  const prims = [];
  S.scene.traverse((o) => {
    if (!o.isMesh) return;
    const group = groupOf(o.name, o.material.name);
    if (!group) return;
    const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const M = new THREE.Matrix4().multiplyMatrices(ROT, o.matrixWorld);
    g.applyMatrix4(M);
    if (M.determinant() < 0) { const a = g.index.array; for (let t = 0; t < a.length; t += 3) { const x = a[t + 1]; a[t + 1] = a[t + 2]; a[t + 2] = x; } }
    // plain float attributes from here on (the converter rewrites everything anyway)
    for (const k of ['position', 'normal', 'uv']) {
      const a = g.attributes[k], arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let e = 0; e < a.itemSize; e++) arr[i * a.itemSize + e] = a.getComponent(i, e);
      g.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
    }
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
    g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(g.attributes.position.count * 4).fill(0).map((x, i) => (i % 4 === 0 ? 255 : 0)), 4, true));
    prims.push({ name: o.name, mat: o.material.name, group, geo: g });
  });
  // origin: middle of the length, tyres on y = 0
  const all = unionBox(prims.map((p) => p.geo));
  const wheelBox = unionBox(prims.filter((p) => p.group === 'wheel').map((p) => p.geo));
  const zc = (all.min.z + all.max.z) / 2, yOff = -wheelBox.min.y;
  for (const p of prims) p.geo.translate(0, yOff, -zc);
  const L = all.max.z - all.min.z, L2 = L / 2;

  // ---- wheels: hubs from each wheel's box; the front-left one becomes the shared (hub-centred) wheel
  const wheels = prims.filter((p) => p.group === 'wheel').map((p) => ({ p, b: boxOf(p.geo) }));
  if (wheels.length !== 4) throw new Error(cfg.id + ': expected 4 wheels, got ' + wheels.length);
  const hubs = wheels.map(({ b }) => { const c = b.getCenter(new THREE.Vector3()); return { x: +c.x.toFixed(4), y: +c.y.toFixed(4), z: +c.z.toFixed(4), front: c.z > 0, right: c.x < 0 }; });
  const fl = wheels.find(({ b }) => b.getCenter(_v).z > 0 && _v.x > 0);
  const flc = fl.b.getCenter(new THREE.Vector3()), fls = fl.b.getSize(new THREE.Vector3());
  const wheelGeo = fl.p.geo.clone().translate(-flc.x, -flc.y, -flc.z);
  const wr = fls.y / 2, ww = fls.x;
  const zf = Math.max(...hubs.map((h) => h.z)), zr = Math.min(...hubs.map((h) => h.z));
  const wb = zf - zr, wshift = (zf + zr) / 2;

  // ---- per-vertex flags: lamp kinds (lens glass takes the kind of the lamp right behind it), bumpers
  const lampPts = [];
  for (const p of prims) if (p.group === 'lamps') {
    const k = lampKind(p.name), pos = p.geo.attributes.position, aux = p.geo.attributes.aux.array;
    for (let i = 0; i < pos.count; i++) { aux[i * 4 + 3] = k; lampPts.push([pos.getX(i), pos.getY(i), pos.getZ(i), k]); }
  }
  // (object names end with the material name, which itself says "Lights_and_Glass": test only the part before it)
  for (const p of prims) if (p.group === 'glass' && /light/i.test(p.name.split(p.mat)[0])) {
    const pos = p.geo.attributes.position, aux = p.geo.attributes.aux.array;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let best = 0.1 * 0.1, k = z > 0 ? 1 : 2;
      for (const q of lampPts) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (d < best) { best = d; k = q[3]; } }
      aux[i * 4 + 3] = k;
    }
  }
  const bumperF = prims.filter((p) => /Bumper_?Front/i.test(p.name)), bumperR = prims.filter((p) => /Bumper_?Rear/i.test(p.name));
  const bfBox = unionBox(bumperF.map((p) => p.geo)).expandByScalar(0.06), brBox = unionBox(bumperR.map((p) => p.geo)).expandByScalar(0.06);
  for (const p of prims) {
    let part = 0;
    if (/Bumper_?Front/i.test(p.name)) part = 1;
    else if (/Bumper_?Rear/i.test(p.name)) part = 2;
    else if (p.group === 'plate' || p.group === 'badge') {
      const c = boxOf(p.geo).getCenter(new THREE.Vector3());
      if (bumperF.length && bfBox.containsPoint(c)) part = 1;
      else if (bumperR.length && brBox.containsPoint(c)) part = 2;
    }
    if (part) { const aux = p.geo.attributes.aux.array; for (let i = 0; i < aux.length; i += 4) aux[i + 2] = part; }
  }
  if (cfg.bumperCut && cfg.bumperCut.front && !bumperF.length) cutBumper(prims, cfg.bumperCut.front, L2);

  // ---- door region (left side; the right one is its mirror image)
  const dg = prims.filter((p) => p.group === 'glass' && /Driver/i.test(p.name));
  if (!dg.length) throw new Error(cfg.id + ': no driver glass');
  const gb = unionBox(dg.map((p) => p.geo));
  if (gb.min.x < 0) throw new Error(cfg.id + ': driver glass is not on +x');
  const wbx = gb.clone();
  if (cfg.door.winExtra) for (const p of prims) if (p.group === 'glass' && cfg.door.winExtra.test(p.name)) {
    const b = boxOf(p.geo);
    wbx.union(new THREE.Box3(new THREE.Vector3(0, b.min.y, b.min.z), new THREE.Vector3(1, b.max.y, b.max.z)));
  }
  // body half-width: the main shell (its largest connected piece, so not the mirrors), bumpers and tyres
  let half = 0;
  for (const p of prims) {
    const pos = p.geo.attributes.position;
    if (p.group === 'paint') {
      const { comp, stats } = components(p.geo);
      let big = null;
      for (const [r, s] of stats) if (!big || s.tris > big[1].tris) big = [r, s];
      if (!/body/i.test(p.name.split(p.mat)[0]) && !/Bumper/i.test(p.name)) continue;
      const keep = /Bumper/i.test(p.name) ? null : big[0], idx = p.geo.index.array;
      for (let t = 0; t < comp.length; t++) if (keep === null || comp[t] === keep) for (let k = 0; k < 3; k++) half = Math.max(half, Math.abs(pos.getX(idx[t * 3 + k])));
    } else if (/Bumper/i.test(p.name)) for (let i = 0; i < pos.count; i++) half = Math.max(half, Math.abs(pos.getX(i)));
  }
  for (const h of hubs) half = Math.max(half, Math.abs(h.x) + ww / 2);
  const W = half * 2;
  const door = {
    ap: [cfg.door.z0 - zc, cfg.door.z1 - zc, cfg.door.y0 + yOff, gb.min.y - 0.005],
    win: [wbx.min.z - 0.02, wbx.max.z + 0.02, wbx.min.y - 0.03, wbx.max.y + 0.03],
    x: gb.min.x - 0.06,
    xi: half - 0.36,
    arch: [zf, wr, wr + 0.09],
  };
  const glassMaxX = gb.max.x;
  const inBox = (z, y) => {
    const [a0, a1, b0, b1] = door.ap, [w0, w1, v0, v1] = door.win;
    const d = (z > a0 && z < a1 && y > b0 && y < b1 && Math.hypot(z - door.arch[0], y - door.arch[1]) > door.arch[2]);
    return d || (z > w0 && z < w1 && y > v0 && y < v1);
  };
  // cut flags: 1 = region test, 2 = whole piece belongs to the door on its side (mirrors, front door handles,
  // the van's vent glass). Lamp-material pieces only ever go whole (mirror glass, indicator repeaters on mirrors).
  for (const p of prims) {
    if (!['paint', 'trim', 'glass', 'interior', 'lamps'].includes(p.group)) continue;
    const aux = p.geo.attributes.aux.array;
    for (let i = 0; i < aux.length; i += 4) aux[i + 1] = p.group === 'lamps' ? 0 : 1;
    if (p.group === 'interior') continue;
    if (p.group === 'glass' && cfg.door.winExtra && cfg.door.winExtra.test(p.name)) { for (let i = 0; i < aux.length; i += 4) aux[i + 1] = 2; continue; }
    const { comp, stats } = components(p.geo);
    const idx = p.geo.index.array;
    for (const s of stats.values()) {
      if (s.tris > 400) continue;
      const c = s.box.getCenter(new THREE.Vector3());
      if (Math.abs(c.x) < glassMaxX + 0.02) continue;
      // door handles sit inside the door panel; mirrors stand at the front corner of the window, at belt height
      const handle = s.tris < 120 && inBox(c.z, c.y) && c.y < door.ap[3];
      const mirror = c.y > door.ap[3] - 0.12 && c.y < door.win[3] + 0.1 && c.z > door.ap[0] && c.z < door.ap[1] + 0.35;
      if (handle || mirror) s.own = true;
    }
    for (let t = 0; t < comp.length; t++) if (stats.get(comp[t]).own) for (let k = 0; k < 3; k++) aux[idx[t * 3 + k] * 4 + 1] = 2;
  }

  // ---- steering wheel: pivot at its centre, axis = least-spread direction (the column), pointing forward
  const steerPrims = prims.filter((p) => p.group === 'steer');
  const steerGeo = mergeGeometries(steerPrims.map((p) => p.geo), false);
  const sb = boxOf(steerGeo), pivot = sb.getCenter(new THREE.Vector3());
  const axis = leastAxis(steerGeo.attributes.position, pivot);
  if (axis.z < 0) axis.negate();

  // ---- groups
  const G = {};
  for (const name of ['paint', 'glass', 'lamps', 'trim', 'interior', 'plate', 'badge']) {
    const list = prims.filter((p) => p.group === name).map((p) => p.geo);
    G[name] = list.length ? mergeGeometries(list, false) : null;
  }
  G.steer = steerGeo;
  G.wheel = wheelGeo;

  // ---- seat: the driver's cushion top behind the wheel (the highest upward-facing surface there; its middle in z
  // is where the hips go)
  const seatX = pivot.x;
  let seatZ = pivot.z - 0.45, cushion = -1;
  {
    const pos = G.interior.attributes.position, nrm = G.interior.attributes.normal, cand = [];
    for (let i = 0; i < pos.count; i++) {
      if (nrm.getY(i) < 0.85) continue;
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(x - seatX) < 0.22 && z > pivot.z - 0.85 && z < pivot.z - 0.12 && y > 0.3 && y < pivot.y - 0.2) cand.push([y, z]);
    }
    if (cand.length >= 4) {
      const ymax = Math.max(...cand.map((c) => c[0]));
      const top = cand.filter((c) => c[0] > ymax - 0.08).sort((a, b) => a[0] - b[0]);
      cushion = top[Math.floor(top.length / 2)][0];
      // the hips sit back from the middle of the cushion, towards the backrest
      seatZ = top.reduce((s, c) => s + c[1], 0) / top.length - 0.08;
    }
    // (bench seats run far back; the sitting pose holds the wheel ~0.42 m ahead of the hips, and the driver's eye,
    // 0.1 m behind them, then sees the wheel 0.55-0.65 m away like in a real car)
    seatZ = Math.min(pivot.z - 0.44, Math.max(pivot.z - 0.56, seatZ));
  }
  const seat = { x: seatX, y: cushion > 0 ? cushion + 0.05 : pivot.y - 0.4, z: seatZ };

  // ---- ambient occlusion
  const posed = hubs.map((h) => {
    const g = wheelGeo.clone();
    if (h.right) g.rotateY(Math.PI);
    return g.translate(h.x, h.y, h.z);
  });
  bakeAO([G.paint, G.trim, G.interior, G.lamps, G.steer, G.glass].filter(Boolean),
    [G.paint, G.trim, G.interior, G.lamps, G.steer, ...posed].filter(Boolean), [G.glass]);
  bakeAO([G.wheel], [G.wheel], [], false);

  // ---- door copies: every triangle that can show inside the region (the game clips them exactly)
  const doorCopy = (g, side, interior) => {
    if (!g) return null;
    const pos = g.attributes.position, nrm = g.attributes.normal, aux = g.attributes.aux.array, idx = g.index.array;
    const [a0, a1, b0, b1] = door.ap, [w0, w1, v0, v1] = door.win;
    return subset(g, (t) => {
      const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2];
      const cut = aux[i0 * 4 + 1];
      if (!cut) return false;
      const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
      if (Math.sign(cx) !== side) return false;
      if (cut === 2) return true;
      let zl = 1e9, zh = -1e9, yl = 1e9, yh = -1e9, sideOK = false;
      for (const i of [i0, i1, i2]) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), n = nrm.getX(i);
        zl = Math.min(zl, z); zh = Math.max(zh, z); yl = Math.min(yl, y); yh = Math.max(yh, y);
        if (interior ? Math.abs(x) > door.xi - 0.01 && n * Math.sign(x) < -0.4 : Math.abs(x) > door.x - 0.01 && Math.abs(n) > 0.4) sideOK = true;
      }
      if (!sideOK) return false;
      const e = 0.005;
      const hitDoor = zh > a0 - e && zl < a1 + e && yh > b0 - e && yl < b1 + e;
      const hitWin = zh > w0 - e && zl < w1 + e && yh > v0 - e && yl < v1 + e;
      return hitDoor || hitWin;
    });
  };
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    G['d' + s + '_paint'] = doorCopy(G.paint, side, false);
    G['d' + s + '_trim'] = doorCopy(G.trim, side, false);
    G['d' + s + '_glass'] = doorCopy(G.glass, side, false);
    G['d' + s + '_int'] = doorCopy(G.interior, side, true);
    G['d' + s + '_lamps'] = doorCopy(G.lamps, side, false);
  }

  // ---- fitted procedural profile (the far-distance stand-in and the fallback while loading)
  const prof = fitProfile(prims, { L, L2, W, gb, wr, wb, wshift, zf, zr });
  // the sitting driver's head is 0.86 m above the hips: in a low car they sink into the cushion rather than put
  // their head through the roof (same rule as the procedural cabins, models.js hipY)
  seat.y = Math.min(seat.y, prof.roofY - 0.92);

  // ---- textures
  const matOf = (group) => { const p = prims.find((q) => q.group === group); return p ? S.mats[p.mat] : null; };
  const tex = {};
  const slots = [['glass', 'glass', 'base'], ['trimB', 'trim', 'base'], ['trimMR', 'trim', 'mr'], ['intB', 'interior', 'base'], ['intMR', 'interior', 'mr'], ['tireB', 'wheel', 'base'], ['tireMR', 'wheel', 'mr'], ['plate', 'plate', 'base'], ['badge', 'badge', 'base']];
  for (const [slot, group, which] of slots) {
    const m = matOf(group);
    if (!m || m[which] < 0) continue;
    const im = S.images[m[which]];
    const sha = await sha1(im.bytes);
    // a patched image gets its own name, so a car sharing the source image keeps the plain one
    const patch = cfg.texPatch && cfg.texPatch[slot];
    const file = `${slot}_${sha.slice(0, 8)}${patch ? (patch.flat ? 'f' : 'p') : ''}.webp`;
    if (!texSaved.has(file)) {
      const [size, q] = TEX_PLAN[slot];
      const blob = await shrink(im.bytes, im.mime, size, q, patch);
      await save(OUT + file, blob);
      texSaved.set(file, blob.size);
      log(`  texture ${file} ${(blob.size / 1024).toFixed(0)} KB`);
    }
    tex[slot] = file;
  }

  // ---- write geometry
  const order = ['paint', 'glass', 'lamps', 'trim', 'interior', 'steer', 'wheel', 'plate', 'badge', 'dL_paint', 'dL_trim', 'dL_glass', 'dL_int', 'dL_lamps', 'dR_paint', 'dR_trim', 'dR_glass', 'dR_int', 'dR_lamps'];
  const bin = packGeometries(order.filter((k) => G[k] && G[k].index.count > 0).map((k) => [k, G[k]]));
  await save(OUT + cfg.id + '.bin', new Blob([bin]));
  let tris = 0;
  for (const k of ['paint', 'glass', 'lamps', 'trim', 'interior', 'steer', 'plate', 'badge']) if (G[k]) tris += triCount(G[k]);
  tris += triCount(G.wheel) * 4;
  const r4 = (x) => +x.toFixed(4);
  const meta = {
    file: cfg.id + '.bin', types: cfg.types, bytes: bin.byteLength, tris,
    credit: { title: cfg.title, url: modelUrl(cfg), author: AUTHOR.name, authorUrl: AUTHOR.url, license: 'CC-BY-4.0' },
    dims: { L: r4(L), W: r4(W), wb: r4(wb), wshift: r4(wshift), wr: r4(wr), ww: r4(ww), gc: prof.gc, roofY: prof.roofY, beltF: prof.beltF },
    prof,
    wheels: hubs,
    steer: { p: pivot.toArray().map(r4), a: axis.toArray().map(r4) },
    seat: { x: r4(seat.x), y: r4(seat.y), z: r4(seat.z) },
    doorPoint: { x: r4(half + 0.72), z: r4(seatZ + 0.12) },
    hinge: { x: r4(half - 0.03), z: r4(door.ap[1]) },
    door: { ap: door.ap.map(r4), win: door.win.map(r4), x: r4(door.x), xi: r4(door.xi), arch: door.arch.map(r4) },
    tex,
    // material factors of the source (colour / alpha, metalness, roughness), and which textures the steering wheel uses
    mat: Object.fromEntries(['glass', 'lamps', 'trim', 'interior', 'wheel', 'plate', 'badge'].map((g) => [g, matOf(g)]).filter(([, m]) => m).map(([g, m]) => [g, { c: m.c.map(r4), m: r4(m.m), r: r4(m.r) }])),
    steerTex: (() => { const sm = steerPrims[0].mat, grp = prims.find((q) => q.mat === sm && q.group !== 'steer'); return grp && grp.group === 'trim' ? 'trim' : 'interior'; })(),
  };
  log(`${cfg.id}: ${tris} tris, ${(bin.byteLength / 1024).toFixed(0)} KB, L ${L.toFixed(2)} W ${W.toFixed(2)} wb ${wb.toFixed(2)} wr ${wr.toFixed(3)}, seat y ${seat.y.toFixed(2)}${cushion < 0 ? ' (guessed)' : ''}, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return meta;
}

// smallest principal axis of a point cloud
function leastAxis(pos, c) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < pos.count; i++) {
    const d = [pos.getX(i) - c.x, pos.getY(i) - c.y, pos.getZ(i) - c.z];
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r][k] += d[r] * d[k];
  }
  // power iteration on (tr*I - C): its largest eigenvector is C's smallest
  const tr = C[0][0] + C[1][1] + C[2][2];
  let v = [0.3, 0.5, 0.8];
  for (let it = 0; it < 200; it++) {
    const w = [0, 1, 2].map((r) => tr * v[r] - (C[r][0] * v[0] + C[r][1] * v[1] + C[r][2] * v[2]));
    const l = Math.hypot(...w);
    v = w.map((x) => x / l);
  }
  return new THREE.Vector3(...v);
}

// side silhouette along the centre line -> the profile keys of src/vehicles/specs.js
function fitProfile(prims, { L, L2, W, gb, wr, wb, zf, zr }) {
  // the top of the side silhouette along the centre strip, from the triangles themselves (big flat panels such as
  // hoods have hardly any vertices near the middle)
  const N = Math.ceil(L * 100) + 1, top = new Float32Array(N).fill(-1);
  const roofPts = [], gcMin = [];
  for (const p of prims) {
    if (!['paint', 'glass', 'lamps', 'trim'].includes(p.group) || /Spoiler/i.test(p.name)) continue;
    const pos = p.geo.attributes.position, idx = p.geo.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      _a.fromBufferAttribute(pos, idx[t]); _b.fromBufferAttribute(pos, idx[t + 1]); _c.fromBufferAttribute(pos, idx[t + 2]);
      if (Math.min(Math.abs(_a.x), Math.abs(_b.x), Math.abs(_c.x)) > 0.35 && Math.sign(_a.x) === Math.sign(_b.x) && Math.sign(_b.x) === Math.sign(_c.x)) continue;
      const e = Math.max(_a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a)), n = Math.max(1, Math.ceil(e / 0.02));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, w = j / n;
        const x = _a.x + (_b.x - _a.x) * u + (_c.x - _a.x) * w;
        if (Math.abs(x) > 0.35) continue;
        const y = _a.y + (_b.y - _a.y) * u + (_c.y - _a.y) * w, z = _a.z + (_b.z - _a.z) * u + (_c.z - _a.z) * w;
        const b = Math.round((z + L2) * 100);
        if (b >= 0 && b < N && y > top[b]) top[b] = y;
      }
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (p.group === 'paint' || p.group === 'glass') roofPts.push([x, y, z]);
      // sills / floor between the wheels -> ground clearance
      if (p.group !== 'glass' && Math.abs(z - (zf + zr) / 2) < wb / 2 - wr - 0.2 && y < 0.7) gcMin.push(y);
    }
  }
  const maxIn = (z0, z1) => { let m = -1; for (let b = Math.round((z0 + L2) * 100); b <= Math.round((z1 + L2) * 100); b++) if (b >= 0 && b < N) m = Math.max(m, top[b]); return m; };
  // glass extents from the centre strip only (some windscreen objects also carry the headlamp covers)
  const glassSpan = (re) => {
    let z0 = 1e9, z1 = -1e9, y0 = 1e9;
    for (const p of prims) if (p.group === 'glass' && re.test(p.name)) {
      const pos = p.geo.attributes.position;
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < 0.35 && pos.getY(i) > gb.min.y - 0.15) { z0 = Math.min(z0, pos.getZ(i)); z1 = Math.max(z1, pos.getZ(i)); y0 = Math.min(y0, pos.getY(i)); }
    }
    return z1 > z0 ? { z0, z1, y0 } : null;
  };
  const ws = glassSpan(/Windshield/i), rg = glassSpan(/Glass_?Rear|Rear_?window/i);
  let roofY = 0;
  for (const [, y] of roofPts) roofY = Math.max(roofY, y);
  const beltF = gb.min.y;
  const zWB = ws.z1, zWT = ws.z0;
  let zRR, zRB, beltR;
  if (rg) { zRR = rg.z1; zRB = rg.z0; beltR = rg.y0; } else {
    // no rear window (panel van): roof runs to the back
    let zb = -L2;
    for (let b = 0; b < N; b++) if (top[b] > roofY - 0.04) { zb = b / 100 - L2; break; }
    zRR = zb + 0.02; zRB = zb - 0.03; beltR = beltF;
  }
  zRB = Math.max(zRB, -L2 + 0.26); zRR = Math.max(zRR, zRB + 0.05);
  // greenhouse taper: roof half-width over body half-width
  let roofHalf = 0;
  for (const [x, y, z] of roofPts) if (y > roofY - 0.06 && z < zWT && z > zRR) roofHalf = Math.max(roofHalf, Math.abs(x));
  gcMin.sort((a, b) => a - b);
  const gc = gcMin.length ? gcMin[Math.floor(gcMin.length * 0.03)] : 0.15;
  const r3 = (x) => +x.toFixed(3);
  let deckY = maxIn(-L2 + 0.15, -L2 + 0.3), tailY = maxIn(-L2, -L2 + 0.16);
  // hatchbacks / vans: the rear window runs to the tail, so the "deck" is just the rear belt (the stand-in's top
  // line would otherwise bump up behind the window)
  if (zRB < -L2 + 0.45) { deckY = beltR; tailY = Math.min(tailY, beltR); }
  return {
    noseY: r3(maxIn(L2 - 0.16, L2)), hoodY: r3(maxIn(L2 - 0.45, L2 - 0.28)), zWB: r3(zWB), beltF: r3(beltF), zWT: r3(zWT), roofY: r3(roofY),
    zRR: r3(zRR), zRB: r3(zRB), beltR: r3(beltR), deckY: r3(deckY), tailY: r3(tailY),
    taper: r3(Math.min(1, Math.max(0.65, roofHalf / Math.max(0.1, W / 2 - 0.08)))), gc: r3(Math.max(0.1, gc)),
  };
}

// ---------------------------------------------------------------- binary geometry file
// 'SBC1', header length, JSON header, then per geometry: int16 positions over its box, int16 normals, uint16 uvs over
// their range, uint8 x4 aux (ao, cut, bumper, lamp), uint16/uint32 indices. Every block starts on 4 bytes.
function packGeometries(list) {
  const blocks = [], header = { geoms: {} };
  let off = 0;
  const push = (arr) => { const o = off; blocks.push(arr); off += (arr.byteLength + 3) & ~3; return o; };
  for (const [name, g] of list) {
    const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv, aux = g.attributes.aux, n = pos.count;
    g.computeBoundingBox();
    const mn = g.boundingBox.min.toArray(), mx = g.boundingBox.max.toArray();
    const P = new Int16Array(n * 3), Nn = new Int16Array(n * 3), U = new Uint16Array(n * 2);
    let u0 = [1e9, 1e9], u1 = [-1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const u = uv.array[i * 2 + k]; u0[k] = Math.min(u0[k], u); u1[k] = Math.max(u1[k], u); }
    for (let k = 0; k < 2; k++) if (u1[k] - u0[k] < 1e-6) u1[k] = u0[k] + 1;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const ext = Math.max(1e-6, mx[k] - mn[k]);
        P[i * 3 + k] = Math.round(((pos.array[i * 3 + k] - mn[k]) / ext) * 65535 - 32768);
      }
      _n.fromBufferAttribute(nrm, i).normalize();
      Nn[i * 3] = Math.round(_n.x * 32767); Nn[i * 3 + 1] = Math.round(_n.y * 32767); Nn[i * 3 + 2] = Math.round(_n.z * 32767);
      for (let k = 0; k < 2; k++) U[i * 2 + k] = Math.round(((uv.array[i * 2 + k] - u0[k]) / (u1[k] - u0[k])) * 65535);
    }
    const idx = g.index.array, I = n < 65536 ? Uint16Array.from(idx) : Uint32Array.from(idx);
    header.geoms[name] = {
      n, i: idx.length, pos: push(P), min: mn.map((x) => +x.toFixed(5)), max: mx.map((x) => +x.toFixed(5)), nrm: push(Nn),
      uv: push(U), u0: u0.map((x) => +x.toFixed(6)), u1: u1.map((x) => +x.toFixed(6)), aux: push(Uint8Array.from(aux.array)), idx: push(I), w: I.BYTES_PER_ELEMENT,
    };
  }
  let hj = new TextEncoder().encode(JSON.stringify(header));
  const hl = (hj.byteLength + 3) & ~3;
  const out = new Uint8Array(8 + hl + off);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x31434253, true); dv.setUint32(4, hl, true);
  out.set(hj, 8);
  out.fill(32, 8 + hj.byteLength, 8 + hl);
  let o = 8 + hl;
  for (const b of blocks) { out.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), o); o += (b.byteLength + 3) & ~3; }
  return out.buffer;
}

// ---------------------------------------------------------------- textures / saving
async function sha1(bytes) {
  const h = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// halve step by step, then encode; no colour conversion (metal/roughness data stays as stored)
async function shrink(bytes, mime, size, quality, patch = null) {
  let src = await createImageBitmap(new Blob([bytes], { type: mime }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  let w = src.width, h = src.height;
  while (w / 2 >= size && h / 2 >= size) {
    const c = new OffscreenCanvas(w / 2, h / 2), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w / 2, h / 2);
    src = c; w /= 2; h /= 2;
  }
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  if (patch) {   // see texPatch (glTF UVs run from the image's top left, like the canvas)
    const [fu, fv] = patch.from, [u0, v0, u1, v1] = patch.to;
    const pw = Math.round((u1 - u0) * w), ph = Math.round((v1 - v0) * h), sx = Math.round(fu * w), sy = Math.round(fv * h);
    if (patch.flat) {
      const d = g.getImageData(sx, sy, pw, ph).data, m = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
      g.fillStyle = `rgb(${m.map((x) => Math.round(x / (d.length / 4))).join(',')})`;
      g.fillRect(Math.round(u0 * w), Math.round(v0 * h), pw, ph);
    } else g.drawImage(src, sx, sy, pw, ph, Math.round(u0 * w), Math.round(v0 * h), pw, ph);
  }
  return c.convertToBlob({ type: 'image/webp', quality });
}
export async function save(path, blob) {
  const r = await fetch('/__save?path=' + encodeURIComponent(path), { method: 'POST', body: blob });
  if (!r.ok) throw new Error('save failed ' + r.status + ' ' + path);
  return blob.size;
}

export async function convertAll(ids = null) {
  const texSaved = new Map(), cars = {};
  // converting only some of the cars keeps the others' entries in cars.json (it used to lose them)
  let prev = null;
  if (ids) {
    try { prev = (await (await fetch('/assets/cars/cars.json', { cache: 'no-store' })).json()).cars; } catch (e) { throw new Error('cars.json unreadable (convert every car instead): ' + e.message); }
  }
  for (const cfg of CARS) {
    if (ids && !ids.includes(cfg.id)) { if (prev[cfg.id]) cars[cfg.id] = prev[cfg.id]; continue; }
    cars[cfg.id] = await convertCar(cfg, texSaved);
  }
  const meta = { version: 1, author: AUTHOR, cars };
  await save(OUT + 'cars.json', new Blob([JSON.stringify(meta, null, 1)]));
  let texBytes = 0;
  for (const b of texSaved.values()) texBytes += b;
  log(`done: ${Object.keys(cars).length} cars, textures ${(texBytes / 1024).toFixed(0)} KB`);
  return meta;
}
