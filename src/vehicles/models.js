// Procedural car bodies: the side silhouette is extruded across the width with rounded bevels, then
// tapered in plan view and above the beltline; the greenhouse is split into glass and painted roof.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildBusModel, buildBusDoorParts } from './busmodel.js';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function bodyShape(s) {
  const L2 = s.L / 2;
  const zf = s.wb / 2 + s.wshift, zr = -s.wb / 2 + s.wshift;
  const ra = s.wr + 0.1, wy = s.wr, gc = s.gc;
  const sh = new THREE.Shape();
  sh.moveTo(-L2 + 0.08, gc + 0.05);
  sh.lineTo(-L2, gc + 0.22);
  sh.lineTo(-L2, s.tailY - 0.12);
  sh.quadraticCurveTo(-L2, s.tailY, -L2 + 0.22, s.deckY);
  sh.lineTo(s.zRB, s.beltR);
  sh.lineTo(s.zWB, s.beltF);
  const hz = L2 - 0.36;
  sh.quadraticCurveTo((s.zWB + hz) / 2, (s.beltF + s.hoodY) / 2 + 0.035, hz, s.hoodY);
  sh.quadraticCurveTo(L2, s.hoodY - 0.02, L2, s.noseY);
  sh.lineTo(L2, gc + 0.22);
  sh.lineTo(L2 - 0.1, gc + 0.05);
  const arch = (zc) => {
    const dy = wy - (gc + 0.05);
    const half = Math.sqrt(Math.max(0.0001, ra * ra - dy * dy));
    sh.lineTo(zc + half, gc + 0.05);
    const a0 = Math.asin(Math.max(-1, Math.min(1, -dy / ra)));
    sh.absarc(zc, wy, ra, a0, Math.PI - a0, false);
  };
  arch(zf);
  arch(zr);
  sh.lineTo(-L2 + 0.08, gc + 0.05);
  return sh;
}

// ---- lofted lower body ----
// The body is a stack of cross-sections along z instead of a flat-sided extrusion: each section is a rounded
// rectangle (tight radius at the shoulder, small at the sill) whose sides lean in a little toward the top
// (tumblehome) and whose top is crowned, so hood, flanks and deck catch reflections like pressed metal. Top and
// bottom at each z come from the side silhouette (bodyShape: hood / belt / deck line and the wheel arches), the
// half-width from the plan taper, and the last few centimetres at each end round off.
function profileOf(s) {
  if (s._prof) return s._prof;
  const pts = bodyShape(s).getPoints(40);
  const segs = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; segs.push([a.x, a.y, b.x, b.y]); }
  const L2 = s.L / 2;
  const at = (z) => {
    z = Math.max(-L2 + 0.006, Math.min(L2 - 0.006, z));
    let lo = Infinity, hi = -Infinity;
    for (const [x0, y0, x1, y1] of segs) {
      if ((x0 - z) * (x1 - z) > 0) continue;
      if (Math.abs(x1 - x0) < 1e-7) { lo = Math.min(lo, y0, y1); hi = Math.max(hi, y0, y1); continue; }
      const y = y0 + ((y1 - y0) * (z - x0)) / (x1 - x0);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    return [lo, hi];
  };
  return (s._prof = { at });
}
const R_TOP = 0.095, R_BOT = 0.05, TUMBLE = 0.035, CROWN = 0.03;
function planHalf(s, z) {
  const L2 = s.L / 2;
  const tf = sm(L2 - 0.8, L2 + 0.06, z), tr = sm(-L2 + 0.65, -L2 - 0.06, z);
  return (s.W / 2) * (1 - 0.14 * tf * tf - 0.1 * tr * tr);
}
function endInset(s, z) {
  const L2 = s.L / 2, rF = 0.2, rR = 0.16;
  if (z > L2 - rF) { const u = z - (L2 - rF); return rF - Math.sqrt(Math.max(0, rF * rF - u * u)); }
  if (z < -L2 + rR) { const u = -L2 + rR - z; return rR - Math.sqrt(Math.max(0, rR * rR - u * u)); }
  return 0;
}
function sectionAt(s, z) {
  const [B0, T0] = profileOf(s).at(z);
  const e = endInset(s, z);
  const w = Math.max(0.06, planHalf(s, z) - e * 0.8);
  const T = T0 - e * 0.3, B = Math.min(B0 + e * 0.4, T - 0.06);
  const H = T - B;
  const rT = Math.min(R_TOP, H * 0.42, w * 0.5), rB = Math.min(R_BOT, H * 0.25);
  const ym = B + 0.45 * H;
  return { w, T, B, rT, rB, ym };
}
// x of the side at height y for a section (straight up to the widest line, then leaning in)
const sideX = (c, y) => c.w * (1 - TUMBLE * Math.pow(Math.max(0, (y - c.ym) / Math.max(1e-3, c.T - c.ym)), 2));
const topY = (c, x) => c.T - CROWN * Math.pow(Math.min(1, Math.abs(x) / c.w), 2);
// half-width of the finished body at (y, z): the door skins and door cards follow this
export function bodyHalfX(s, y, z) {
  const c = sectionAt(s, z);
  const xs = sideX(c, c.T - c.rT);
  const cyT = topY(c, xs - c.rT) - c.rT;
  if (y > cyT) { const dy = Math.min(c.rT, y - cyT); return xs - c.rT + Math.sqrt(Math.max(0, c.rT * c.rT - dy * dy)); }
  const cyB = c.B + c.rB;
  if (y < cyB) { const dy = Math.min(c.rB, cyB - y); return c.w - c.rB + Math.sqrt(Math.max(0, c.rB * c.rB - dy * dy)); }
  return sideX(c, y);
}
// one closed ring (x, y) around a section, the same number of points for every z
function sectionRing(c) {
  const half = [];
  // bottom from the centre line out, round the sill, up the side, round the shoulder, across the crowned top
  for (let i = 0; i < 2; i++) half.push([(c.w - c.rB) * (i / 2), c.B]);
  for (let i = 0; i <= 3; i++) { const a = -Math.PI / 2 + (i / 3) * (Math.PI / 2); half.push([c.w - c.rB + Math.cos(a) * c.rB, c.B + c.rB + Math.sin(a) * c.rB]); }
  const xs = sideX(c, c.T - c.rT);
  const cyT = topY(c, xs - c.rT) - c.rT;
  const y0 = c.B + c.rB, y1 = cyT;
  for (let i = 1; i < 4; i++) { const y = y0 + (y1 - y0) * (i / 4); half.push([sideX(c, y), y]); }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); half.push([xs - c.rT + Math.cos(a) * c.rT, cyT + Math.sin(a) * c.rT]); }
  const xt = xs - c.rT;
  for (let i = 1; i <= 3; i++) { const x = xt * (1 - i / 3); half.push([x, topY(c, x)]); }
  // right half runs bottom-centre -> top-centre; the left half mirrors it back down
  const ring = half.slice();
  for (let i = half.length - 2; i >= 1; i--) ring.push([-half[i][0], half[i][1]]);
  return ring;
}
// where the nose (front) or tail surface is at (x, y): searching in from the end until the body reaches the point
function surfaceZ(s, x, y, front) {
  const L2 = s.L / 2;
  for (let d = 0; d < 1.2; d += 0.005) {
    const z = front ? L2 - d : -L2 + d;
    const c = sectionAt(s, z);
    if (y > c.B + 0.004 && y < c.T - 0.004 && bodyHalfX(s, y, z) >= Math.abs(x)) return z;
  }
  return front ? L2 - 1.2 : -L2 + 1.2;
}
// a part sitting flush on the nose / tail at (x, y): position just proud of the surface and its tilt / turn
function onEnd(s, x, y, front, proud = 0.004) {
  const z = surfaceZ(s, x, y, front);
  const zU = surfaceZ(s, x, y + 0.04, front), zD = surfaceZ(s, x, y - 0.04, front);
  const zO = surfaceZ(s, x + Math.sign(x || 1) * 0.08, y, front), zI = surfaceZ(s, x - Math.sign(x || 1) * 0.08, y, front);
  const sg = front ? 1 : -1;
  const rx = Math.atan2((zD - zU) * sg, 0.08) * (front ? 1 : -1);
  const ry = Math.atan2((zI - zO) * sg, 0.16) * Math.sign(x || 1) * (front ? -1 : 1);
  return { z: z + sg * proud, rx: Math.max(-0.9, Math.min(0.9, rx)), ry: Math.max(-0.9, Math.min(0.9, ry)) };
}
function loftBody(s) {
  const L2 = s.L / 2;
  const zs = [];
  const n = Math.max(36, Math.round(s.L / 0.075));
  for (let i = 0; i <= n; i++) zs.push(-L2 + (s.L * i) / n);
  const rings = zs.map((z) => sectionRing(sectionAt(s, z)));
  const M = rings[0].length;
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let k = 0; k < zs.length - 1; k++) {
    const za = zs[k], zb = zs[k + 1], ra = rings[k], rb = rings[k + 1];
    for (let i = 0; i < M; i++) {
      const j = (i + 1) % M;
      const a = [ra[i][0], ra[i][1], za], b = [ra[j][0], ra[j][1], za], c = [rb[j][0], rb[j][1], zb], d = [rb[i][0], rb[i][1], zb];
      tri(a, b, c); tri(a, c, d);
    }
  }
  // end caps (fans)
  for (const [k, sgn] of [[0, -1], [zs.length - 1, 1]]) {
    const r = rings[k], z = zs[k];
    let cy = 0; for (const p of r) cy += p[1]; cy /= M;
    for (let i = 0; i < M; i++) {
      const j = (i + 1) % M;
      if (sgn > 0) tri([0, cy, z], [r[i][0], r[i][1], z], [r[j][0], r[j][1], z]);
      else tri([0, cy, z], [r[j][0], r[j][1], z], [r[i][0], r[i][1], z]);
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // faces must point out: test a side face (+x half, middle of the car)
  {
    const p = g.attributes.position.array, nrm = g.attributes.normal.array;
    let outward = 0, count = 0;
    for (let t = 0; t < p.length; t += 9) {
      const cx = (p[t] + p[t + 3] + p[t + 6]) / 3;
      if (Math.abs(cx) > s.W * 0.4) { outward += Math.sign(cx) * nrm[t]; count++; if (count > 50) break; }
    }
    if (outward < 0) {
      for (let t = 0; t < p.length; t += 9) for (let k = 0; k < 3; k++) { const a = p[t + 3 + k]; p[t + 3 + k] = p[t + 6 + k]; p[t + 6 + k] = a; }
      g.computeVertexNormals();
    }
  }
  g = toCreasedNormals(g, 0.62);
  return g;
}

function cabinShape(s) {
  const sh = new THREE.Shape();
  const yb = 0.06;
  sh.moveTo(s.zRB - 0.03, s.beltR - yb);
  sh.lineTo(s.zRB, s.beltR);
  sh.quadraticCurveTo(s.zRB + (s.zRR - s.zRB) * 0.3, s.beltR + (s.roofY - s.beltR) * 0.8, s.zRR, s.roofY - 0.035);
  sh.quadraticCurveTo((s.zRR + s.zWT) / 2, s.roofY + 0.02, s.zWT, s.roofY - 0.025);
  sh.quadraticCurveTo(s.zWT + (s.zWB - s.zWT) * 0.56, s.beltF + (s.roofY - s.beltF) * 0.5, s.zWB, s.beltF);
  sh.lineTo(s.zWB + 0.03, s.beltF - yb);
  sh.lineTo(s.zRB - 0.03, s.beltR - yb);
  return sh;
}

function extrude(shape, width, bt, bs, curveSeg) {
  const depth = Math.max(0.1, width - 2 * bt);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bt, bevelSize: bs, bevelSegments: 3, curveSegments: curveSeg, steps: 1 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  g.deleteAttribute('uv');
  return g;
}

function vcolor(g, c) {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w, h, d, x, y, z, c) => vcolor(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
// rounded box, optionally tilted about x then turned about y (for parts set into curved panels)
const rbox = (w, h, d, x, y, z, c, r = 0.03, rx = 0, ry = 0) => {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  return vcolor(g.translate(x, y, z), c);
};

// remove triangles matching drop(faceNormal, cx, cy, cz) from a non-indexed geometry
function dropTris(geo, drop) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position.array;
  const keep = [];
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), fn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tris = p.length / 9;
  for (let t = 0; t < tris; t++) {
    const i = t * 9;
    v0.fromArray(p, i); v1.fromArray(p, i + 3); v2.fromArray(p, i + 6);
    fn.crossVectors(e1.subVectors(v1, v0), e2.subVectors(v2, v0)).normalize();
    if (!drop(fn, (v0.x + v1.x + v2.x) / 3, (v0.y + v1.y + v2.y) / 3, (v0.z + v1.z + v2.z) / 3)) keep.push(t);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name], n = a.itemSize, src = a.array;
    const dst = new Float32Array(keep.length * 3 * n);
    keep.forEach((t, k) => { for (let j = 0; j < 3 * n; j++) dst[k * 3 * n + j] = src[t * 3 * n + j]; });
    out.setAttribute(name, new THREE.BufferAttribute(dst, n));
  }
  return out;
}

function splitByFace(geo, isPaint) {
  const p = geo.attributes.position.array, n = geo.attributes.normal.array;
  const A = { p: [], n: [] }, B = { p: [], n: [] };
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), fn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    v0.fromArray(p, i); v1.fromArray(p, i + 3); v2.fromArray(p, i + 6);
    fn.crossVectors(e1.subVectors(v1, v0), e2.subVectors(v2, v0)).normalize();
    const cx = (v0.x + v1.x + v2.x) / 3, cy = (v0.y + v1.y + v2.y) / 3, cz = (v0.z + v1.z + v2.z) / 3;
    const T = isPaint(fn, cx, cy, cz) ? A : B;
    for (let k = 0; k < 9; k++) { T.p.push(p[i + k]); T.n.push(n[i + k]); }
  }
  const mk = (T) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.n, 3)); return g; };
  return [mk(A), mk(B)];
}

function tinyGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -5, 0, 0, -5, 0.001, 0.001, -5, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  return g;
}

// main battle tank: sloped hull between two tracks, road wheels, and a separate traversing turret
function buildTankModel(s) {
  const W = s.W, L2 = s.L / 2;
  const P1 = [1, 1, 1], DK = [0.05, 0.05, 0.045], TR = [0.028, 0.028, 0.025], MG = [0.14, 0.14, 0.13];
  const sh = new THREE.Shape();
  sh.moveTo(-L2 + 0.1, 0.62); sh.lineTo(-L2, 1.0); sh.lineTo(-L2 + 0.25, 1.58); sh.lineTo(L2 - 1.3, 1.62); sh.lineTo(L2 - 0.05, 1.1); sh.lineTo(L2 - 0.32, 0.62); sh.lineTo(-L2 + 0.1, 0.62);
  const paintParts = [vcolor(toCreasedNormals(extrude(sh, W - 1.2, 0.06, 0.05, 2), 0.6), P1)];
  for (const sx of [-1, 1]) {
    paintParts.push(box(0.64, 0.1, s.L - 0.3, sx * (W / 2 - 0.32), 1.36, 0, P1));
    paintParts.push(box(0.62, 0.38, 0.12, sx * (W / 2 - 0.32), 1.15, L2 - 0.2, P1));
    paintParts.push(box(0.5, 0.35, 0.7, sx * (W / 2 - 0.32), 1.6, -L2 + 1.2, P1)); // stowage boxes
  }
  const trim = [];
  for (const sx of [-1, 1]) {
    const tx = sx * (W / 2 - 0.3);
    trim.push(box(0.56, 0.86, s.L - 1.1, tx, 0.66, 0, TR));
    for (const ez of [L2 - 0.55, -L2 + 0.55]) trim.push(vcolor(new THREE.CylinderGeometry(0.43, 0.43, 0.56, 14).rotateZ(Math.PI / 2).translate(tx, 0.66, ez), TR));
    for (let k = 0; k < 6; k++) { const z = -L2 + 1.05 + k * ((s.L - 2.1) / 5); trim.push(vcolor(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 14).rotateZ(Math.PI / 2).translate(tx + sx * 0.3, 0.52, z), MG)); }
    for (let k = 0; k < 14; k++) { const z = -L2 + 0.6 + k * ((s.L - 1.2) / 13); trim.push(box(0.58, 0.05, 0.12, tx, 1.11, z, MG)); }
  }
  trim.push(box(1.6, 0.04, 1.3, 0, 1.6, -L2 + 1.0, DK));
  const tp = [];
  tp.push(vcolor(new THREE.CylinderGeometry(1.35, 1.5, 0.72, 12).scale(1.0, 1, 1.25).translate(0, 0.36, -0.15), P1));
  tp.push(box(0.9, 0.55, 0.5, 0, 0.36, 1.6, P1));
  tp.push(vcolor(new THREE.CylinderGeometry(0.12, 0.14, 4.5, 12).rotateX(Math.PI / 2).translate(0, 0.38, 4.05), P1));
  tp.push(vcolor(new THREE.CylinderGeometry(0.19, 0.19, 0.45, 12).rotateX(Math.PI / 2).translate(0, 0.38, 6.1), DK));
  tp.push(vcolor(new THREE.CylinderGeometry(0.34, 0.36, 0.22, 12).translate(0.55, 0.83, -0.4), P1));
  tp.push(box(0.06, 0.06, 0.8, 0.55, 1.05, -0.1, DK));
  tp.push(box(1.9, 0.34, 0.9, 0, 0.3, -1.75, P1));
  for (const sx of [-1, 1]) tp.push(box(0.35, 0.3, 0.5, sx * 1.15, 0.45, 0.65, DK));
  const turretGeo = mergeGeometries(tp, false);
  const LW = [1.0, 0.97, 0.9], LR = [1.0, 0.04, 0.03];
  const lightGeo = mergeGeometries([box(0.22, 0.14, 0.1, -1.05, 1.32, L2 - 0.45, LW), box(0.22, 0.14, 0.1, 1.05, 1.32, L2 - 0.45, LW), box(0.2, 0.1, 0.06, -1.2, 1.35, -L2 + 0.05, LR), box(0.2, 0.1, 0.06, 1.2, 1.35, -L2 + 0.05, LR)], false);
  lightGeo.setAttribute('aCol', lightGeo.attributes.color);
  lightGeo.deleteAttribute('color');
  const glass = tinyGeo(); glass.deleteAttribute('color');
  return {
    paint: mergeGeometries(paintParts, false), glass, trim: mergeGeometries(trim, false), lights: lightGeo, bar: null, wheels: [],
    dims: { L: s.L, W: s.W, H: 2.6 }, seat: { x: 0.5, y: 0.9, z: 0.8 },
    turret: { geo: turretGeo, pivot: { x: 0, y: 1.6, z: -0.3 } },
  };
}

export function buildVehicleModel(s) {
  if (s.tank) return buildTankModel(s);
  if (s.bus) return buildBusModel(s);
  const L2 = s.L / 2;
  const zf = s.wb / 2 + s.wshift, zr = -s.wb / 2 + s.wshift;
  const ra = s.wr + 0.1;

  // ---- lower body (lofted sections, see loftBody) ----
  let body = loftBody(s);
  {
    const zc0 = s.cargo ? cabinLayout(s).zBack : s.zRB + 0.02, zc1 = s.zWB - 0.02;
    const yLo = Math.min(s.beltF, s.beltR) - 0.08, yHi = Math.max(s.beltF, s.beltR) + 0.08;
    const xIn = s.W / 2 - 0.12;
    body = dropTris(body, (n, cx, cy, cz) => Math.abs(n.y) > 0.6 && cz > zc0 && cz < zc1 && cy > yLo && cy < yHi && Math.abs(cx) < xIn);
  }

  // ---- greenhouse ----
  const Wc = s.W - 0.16;
  let cab = extrude(cabinShape(s), Wc, 0.075, 0.068, 12);
  {
    const p = cab.attributes.position;
    const belt = Math.min(s.beltF, s.beltR);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = Math.min(1, Math.max(0, (y - belt) / (s.roofY - belt)));
      let k = 1 + (s.taper - 1) * t;
      k *= 1 - 0.05 * sm(s.zWB - 0.5, s.zWB + 0.05, z);
      p.setX(i, x * k);
    }
  }
  cab = toCreasedNormals(cab, Math.PI / 5);
  const cargoZ = s.cargo ? cabinLayout(s).zBack - 0.02 : -999;
  cab = dropTris(cab, (n, cx, cy) => n.y < -0.6 && cy < Math.max(s.beltF, s.beltR) + 0.02);
  const [roof, glass] = splitByFace(cab, (n, cx, cy, cz) => n.y > 0.72 || (cy > s.roofY - 0.05 && n.y > 0.4) || (s.cargo && Math.abs(n.x) > 0.5 && cz < cargoZ));

  // paint = body + roof (+ extras painted in body colour)
  const paintParts = [body, roof];
  if (s.scoop) paintParts.push(new THREE.BoxGeometry(0.55, 0.09, 0.7).translate(0, s.hoodY + 0.05, (s.zWB + s.L / 2) / 2 - 0.1).toNonIndexed());
  if (s.bed) {
    // bed side walls are part of the body; nothing extra
  }
  for (const g of paintParts) { if (g.attributes.uv) g.deleteAttribute('uv'); }
  let paint = mergeGeometries(paintParts.map((g) => { const c = g.clone(); if (c.attributes.color) c.deleteAttribute('color'); return c; }), false);
  // vertex colours (white = take instance colour). Police: black body, white doors.
  {
    const n = paint.attributes.position.count;
    const col = new Float32Array(n * 3);
    const p = paint.attributes.position;
    for (let i = 0; i < n; i++) {
      let c = 1;
      if (s.police) {
        const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
        const door = x > s.W / 2 - 0.25 && y > s.gc + 0.2 && y < s.beltF - 0.02 && z < zf - ra && z > zr + ra;
        c = door ? 1 : 0.035;
        if (y > s.roofY - 0.1) c = 1;
      }
      col[i * 3] = c; col[i * 3 + 1] = c; col[i * 3 + 2] = c;
    }
    paint.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  // ---- trim (dark plastic, grille, plates, chrome bits) ----
  const DK = [0.035, 0.036, 0.04], GR = [0.012, 0.012, 0.014], PL = [0.75, 0.75, 0.72], CH = [0.5, 0.5, 0.52];
  const trim = [];
  // nose and tail furniture set into the curved ends: lower intake / valance, grille, number plates
  {
    const yv = s.gc + 0.13, ev = onEnd(s, 0, yv, true, -0.03), er = onEnd(s, 0, yv + 0.02, false, -0.03);
    trim.push(rbox(s.W * 0.66, 0.1, 0.1, 0, yv, ev.z, DK, 0.04, ev.rx));
    trim.push(rbox(s.W * 0.7, 0.1, 0.1, 0, yv + 0.02, er.z, DK, 0.04, er.rx));
    const gh = Math.max(0.08, Math.min(0.17, (s.noseY - s.gc) * 0.32)), gy = s.noseY - gh * 0.5 - 0.07;
    const eg = onEnd(s, 0, gy, true, -0.012);
    trim.push(rbox(s.W * 0.4, gh, 0.05, 0, gy, eg.z, GR, 0.035, eg.rx));
    const ep = onEnd(s, 0, s.gc + 0.3, true, 0.006), eb = onEnd(s, 0, s.gc + 0.36, false, 0.006);
    trim.push(rbox(0.5, 0.115, 0.02, 0, s.gc + 0.3, ep.z, PL, 0.008, ep.rx));
    trim.push(rbox(0.5, 0.115, 0.02, 0, s.gc + 0.36, eb.z, PL, 0.008, eb.rx));
  }
  for (const sx of [-1, 1]) {
    trim.push(box(0.07, 0.11, Math.max(0.2, zf - zr - 2 * ra), sx * (s.W / 2 - 0.05), s.gc + 0.09, (zf + zr) / 2, DK));
    trim.push(box(0.24, 0.12, 0.09, sx * (s.W / 2 + 0.03), s.beltF + 0.08, s.zWB - 0.18, DK));
  }
  for (const zc of [zf, zr]) trim.push(box(s.W - 0.72, ra * 1.25, ra * 2.05, 0, s.wr + 0.08, zc, GR));
  {
    const ex = -s.W / 2 + 0.42, ez = surfaceZ(s, ex, s.gc + 0.16, false);
    trim.push(vcolor(new THREE.CylinderGeometry(0.045, 0.05, 0.2, 10).rotateX(Math.PI / 2).translate(ex, s.gc + 0.12, ez + 0.02), CH));
  }
  // B-pillars
  const bz = (s.zWB + s.zRB) / 2 + 0.05;
  if (!s.cargo) for (const sx of [-1, 1]) trim.push(box(0.03, (s.roofY - s.beltF) * 0.85, 0.11, sx * (Wc / 2) * (1 + (s.taper - 1) * 0.45) + sx * 0.035, (s.beltF + s.roofY) / 2 - 0.02, bz, GR));
  if (s.spoiler) {
    trim.push(box(s.W * 0.86, 0.045, 0.32, 0, s.deckY + 0.24, -L2 + 0.26, DK));
    for (const sx of [-0.35, 0.35]) trim.push(box(0.05, 0.22, 0.12, sx * s.W, s.deckY + 0.12, -L2 + 0.3, DK));
  }
  if (s.bed) trim.push(box(s.W - 0.26, 0.03, (s.zRB - 0.06) - (-L2 + 0.16), 0, s.deckY + 0.01, ((s.zRB - 0.06) + (-L2 + 0.16)) / 2, [0.02, 0.02, 0.022]));
  if (s.police) {
    trim.push(box(s.W * 0.62, 0.36, 0.07, 0, s.gc + 0.36, L2 + 0.1, DK));
    trim.push(box(0.06, 0.36, 0.2, -s.W * 0.28, s.gc + 0.36, L2 + 0.02, DK));
    trim.push(box(0.06, 0.36, 0.2, s.W * 0.28, s.gc + 0.36, L2 + 0.02, DK));
  }
  const trimGeo = mergeGeometries(trim, false);

  // ---- lights (aCol: white = front channel, red = rear channel) ----
  const lights = [];
  const LW = [1.0, 0.97, 0.9], LR = [1.0, 0.04, 0.03], AM = [1.0, 0.88, 0.45];
  const hy = s.noseY + (s.hoodY - s.noseY) * 0.45;
  // lamps sit flush in the nose / tail, following the surface's lean and its curve round the corner
  for (const sx of [-1, 1]) {
    const xf = sx * (planHalf(s, L2 - 0.25) - 0.33), ef = onEnd(s, xf, hy, true, -0.035);
    lights.push(rbox(0.4, 0.1, 0.1, xf, hy, ef.z, LW, 0.035, ef.rx, ef.ry));
    const yt = s.tailY - 0.14, xr = sx * (planHalf(s, -L2 + 0.25) - 0.3), er = onEnd(s, xr, yt, false, -0.03);
    lights.push(rbox(0.42, 0.11, 0.09, xr, yt, er.z, LR, 0.03, er.rx, er.ry));
  }
  if (s.spoiler) lights.push(box(s.W - 0.6, 0.05, 0.08, 0, s.tailY - 0.1, -L2 + 0.02, LR));
  if (s.taxi) lights.push(box(0.72, 0.22, 0.3, 0, s.roofY + 0.11, (s.zWT + s.zRR) / 2, AM));
  const lightGeo = mergeGeometries(lights, false);
  // rename vertex colour -> aCol (custom shader attribute)
  lightGeo.setAttribute('aCol', lightGeo.attributes.color);
  lightGeo.deleteAttribute('color');

  // police light bar (separate instanced mesh with flashing shader)
  let bar = null;
  if (s.police) {
    const parts = [];
    const bzc = (s.zWT + s.zRR) / 2 + 0.1;
    parts.push(box(0.55, 0.1, 0.26, -0.3, s.roofY + 0.07, bzc, [1, 0.03, 0.03]));
    parts.push(box(0.55, 0.1, 0.26, 0.3, s.roofY + 0.07, bzc, [0.05, 0.2, 1]));
    bar = mergeGeometries(parts, false);
    bar.setAttribute('aCol', bar.attributes.color);
    bar.deleteAttribute('color');
  }

  const wheels = [];
  for (const [z, front] of [[zf, true], [zr, false]]) {
    for (const sx of [1, -1]) wheels.push({ x: sx * (s.W / 2 - 0.15), y: s.wr, z, front, right: sx < 0 });
  }
  return {
    paint, glass, trim: trimGeo, lights: lightGeo, bar, wheels,
    dims: { L: s.L, W: s.W, H: s.roofY },
    seat: { x: s.W * 0.22, y: s.gc + 0.2, z: (s.zWB + s.zRB) / 2 + 0.15 },
  };
}

// ---- shared wheel geometry (unit radius, tire width 0.68) ----
export function wheelGeometries() {
  const pts = [[0.6, -0.34], [0.88, -0.34], [0.97, -0.29], [1.0, -0.2], [1.0, 0.2], [0.97, 0.29], [0.88, 0.34], [0.6, 0.34]].map(([r, y]) => new THREE.Vector2(r, y));
  const tire = new THREE.LatheGeometry(pts, 22).rotateZ(Math.PI / 2);
  tire.deleteAttribute('uv');
  // the rim (unit radius, x the axle, outward): a lip, a hub and five spokes, open between them (it used to be a
  // solid disc, a toy wheel up close on the cars without a model)
  const parts = [];
  parts.push(new THREE.TorusGeometry(0.6, 0.045, 6, 26).rotateY(Math.PI / 2).translate(0.27, 0, 0));
  parts.push(new THREE.CylinderGeometry(0.15, 0.17, 0.1, 10).rotateZ(Math.PI / 2).translate(0.3, 0, 0));
  for (let k = 0; k < 5; k++) parts.push(new THREE.BoxGeometry(0.07, 0.47, 0.14).translate(0.29, 0.36, 0).rotateX((k / 5) * Math.PI * 2));
  const rim = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }), false);
  rim.computeVertexNormals();
  // what shows through the spokes, turning with the steering but not with the wheel (vertex colours): a dark plate
  // across the inside of the wheel (the tyre is open there), the disc (darker than the silver spokes, so the gaps
  // read as depth) and a caliper at its back
  const col = (g, c) => {
    g.deleteAttribute('uv');
    const n = g.toNonIndexed(), a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set(c, i);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return n;
  };
  const brake = mergeGeometries([
    col(new THREE.CylinderGeometry(0.6, 0.6, 0.02, 22).rotateZ(Math.PI / 2).translate(-0.12, 0, 0), [0.03, 0.03, 0.033]),
    col(new THREE.CylinderGeometry(0.47, 0.47, 0.07, 26).rotateZ(Math.PI / 2).translate(0.09, 0, 0), [0.24, 0.235, 0.23]),
    col(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 10).rotateZ(Math.PI / 2).translate(0.13, 0, 0), [0.2, 0.2, 0.2]),
    col(new THREE.BoxGeometry(0.17, 0.34, 0.17).translate(0.12, 0, -0.41), [0.11, 0.11, 0.115]),
  ], false);
  brake.computeVertexNormals();
  return { tire, rim, brake };
}

// ---- driver door, door opening, cabin interior, seat (for enter / exit / car-jack animations) ----
const sm01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function cabinLayout(s) {
  const zf = s.wb / 2 + s.wshift, ra = s.wr + 0.1;
  const z1 = Math.min(zf - ra - 0.04, s.zWB + 0.25);
  const seatZ = s.cargo ? Math.min(s.zWT - 0.25, z1 - 0.45) : Math.min((s.zWB + s.zRB) / 2 + 0.12, z1 - 0.45);
  const zBack = s.cargo ? seatZ - 0.62 : s.bed ? s.zRB + 0.06 : s.zRB + 0.12;
  return { z1, seatZ, zBack };
}
function bodyK(s, y) { return (1 - 0.04 * sm01(s.beltF - 0.3, s.beltF + 0.04, y)) * (1 - 0.05 * sm01(s.gc + 0.24, s.gc - 0.02, y)); }
function cabinX(s, y, z) {
  const Wc = s.W - 0.16, belt = Math.min(s.beltF, s.beltR);
  const t = Math.min(1, Math.max(0, (y - belt) / (s.roofY - belt)));
  return (Wc / 2) * (1 + (s.taper - 1) * t) * (1 - 0.05 * sm01(s.zWB - 0.5, s.zWB + 0.05, z));
}
export function buildDoorParts(s) {
  if (s.bus) return buildBusDoorParts(buildBusModel(s).glowGeo);
  if (s.tank) {
    const t = tinyGeo();
    return { door: t, glass: t, opening: t, interior: t, doorIn: t, cabin: t, glow: t, wheel: t, wheelPos: { x: 0, y: -5, z: 0, tilt: 0 }, doorR: t, glassR: t, openingR: t, doorInR: t, hinge: { x: s.W / 2, z: 0 }, hingeR: { x: -s.W / 2, z: 0 }, ap: { z0: 0, z1: 0, y0: 0, y1: 0, zw0: 0, zw1: 0, yw0: 0, yw1: 0, x: 99 }, seat: { x: 0.45, y: 1.0, z: 0.9 }, doorPoint: { x: s.W / 2 + 0.7, z: 0.5 } };
  }
  const zf = s.wb / 2 + s.wshift, zr = -s.wb / 2 + s.wshift, ra = s.wr + 0.1;
  const coupe = s.id === 'sports' || s.id === 'super' || s.id === 'muscle';
  const z1 = Math.min(zf - ra - 0.04, s.zWB + 0.25);
  const z0 = Math.max(z1 - (coupe ? 1.3 : 1.05), zr + ra + 0.08);
  const y0 = s.gc + 0.22, y1 = s.beltF - 0.015;
  const yw0 = s.beltF + 0.012, yw1 = s.beltF + (s.roofY - s.beltF) * 0.8;
  const zw0 = z0 + 0.05, zw1 = Math.min(z1 - 0.08, s.zWB - 0.12);
  // door panel: outer skin follows the body side, inner trim dark
  const pos = [], col = [], idx = [];
  const NY = 6, NZ = 3;
  const grid = (xoff, c, flip) => {
    const base = pos.length / 3;
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NZ; i++) {
      const y = y0 + (y1 - y0) * (j / NY), z = z0 + (z1 - z0) * (i / NZ);
      pos.push(bodyHalfX(s, y, z) + xoff, y, z);
      col.push(c, c, c);
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NZ; i++) {
      const a = base + j * (NZ + 1) + i, b = a + 1, c2 = a + NZ + 1, d = c2 + 1;
      if (flip) idx.push(a, c2, b, b, c2, d); else idx.push(a, b, c2, b, d, c2);
    }
  };
  grid(0.009, 1, true);
  const panel = new THREE.BufferGeometry();
  panel.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  panel.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  panel.setIndex(idx);
  panel.computeVertexNormals();
  // make sure the outer skin faces +X
  {
    const n = panel.attributes.normal;
    if (n.getX(0) < 0) { const ia = panel.index.array; for (let t = 0; t < ia.length; t += 3) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; } panel.computeVertexNormals(); }
  }
  const edges = [];
  const zMid = (z0 + z1) / 2;
  const xTop = bodyHalfX(s, y1, zMid);
  edges.push(box(0.04, 0.02, z1 - z0, xTop - 0.011, y1, (z0 + z1) / 2, [0.05, 0.05, 0.055]));
  edges.push(box(0.03, 0.025, 0.14, bodyHalfX(s, y1 - 0.12, z0 + 0.22) + 0.02, y1 - 0.12, z0 + 0.22, [0.04, 0.04, 0.045]));
  // window frame (painted) + glass pane, tilted with the greenhouse
  const quad = (xa, xb, ya, yb, za, zb, out) => {
    const p = [xa, ya, za, xa, ya, zb, xb, yb, zb, xb, yb, za];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(out ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  };
  const xg0 = cabinX(s, yw0, (zw0 + zw1) / 2) + 0.012, xg1 = cabinX(s, yw1, (zw0 + zw1) / 2) + 0.012;
  let glass = quad(xg0, xg1, yw0, yw1, zw0, zw1, false);
  if (glass.attributes.normal.getX(0) < 0) glass = quad(xg0, xg1, yw0, yw1, zw0, zw1, true);
  const door = mergeGeometries([panel.toNonIndexed(), ...edges.map((e) => { if (e.attributes.uv) e.deleteAttribute('uv'); return e; })], false);

  // ---- cabin colours ----
  const SEATC = { sports: [0.05, 0.05, 0.055], super: [0.34, 0.05, 0.04], muscle: [0.07, 0.065, 0.06], sedan: [0.46, 0.39, 0.31], compact: [0.17, 0.18, 0.2], taxi: [0.09, 0.09, 0.09], police: [0.07, 0.07, 0.08], suv: [0.33, 0.29, 0.25], pickup: [0.24, 0.21, 0.18], van: [0.2, 0.21, 0.22], army: [0.2, 0.22, 0.13] }[s.id] || [0.15, 0.15, 0.16];
  const STITCH = SEATC.map((c) => c * 0.72);
  const DASH = [0.04, 0.04, 0.045], CARPET = [0.045, 0.045, 0.05], SOFT = [0.11, 0.11, 0.12];
  const ACC = s.id === 'sedan' || s.id === 'suv' ? [0.33, 0.19, 0.09] : [0.42, 0.43, 0.46];
  const hipY = Math.min(s.beltF - 0.33, s.roofY - 0.9);
  const seatZ = cabinLayout(s).seatZ;

  // ---- door card (inner side of the door; trim material, swings with the door) ----
  const inn = [];
  {
    const ip = [], ic = [], ii = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NZ; i++) {
      const y = y0 + (y1 - y0) * (j / NY), z = z0 + (z1 - z0) * (i / NZ);
      ip.push(bodyHalfX(s, y, z) - 0.035, y, z);
      const insert = y > hipY + 0.02 && y < y1 - 0.06;
      const c = insert ? STITCH : DASH;
      ic.push(c[0], c[1], c[2]);
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NZ; i++) {
      const a = j * (NZ + 1) + i, b = a + 1, c2 = a + NZ + 1, d = c2 + 1;
      ii.push(a, c2, b, b, c2, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ip, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(ic, 3));
    g.setIndex(ii);
    g.computeVertexNormals();
    if (g.attributes.normal.getX(0) > 0) { const ia = g.index.array; for (let t = 0; t < ia.length; t += 3) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; } g.computeVertexNormals(); }
    inn.push(g.toNonIndexed());
    const xi = bodyHalfX(s, hipY + 0.12, (z0 + z1) / 2) - 0.09;
    inn.push(box(0.09, 0.06, (z1 - z0) * 0.62, xi, hipY + 0.12, (z0 + z1) / 2 - 0.04, SEATC));
    inn.push(box(0.03, 0.04, 0.14, xi + 0.015, hipY + 0.3, z1 - 0.22, ACC));
    inn.push(box(0.03, 0.16, (z1 - z0) * 0.55, xi + 0.035, y0 + 0.16, (z0 + z1) / 2, CARPET));
    inn.push(vcolor(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14).rotateZ(Math.PI / 2).translate(xi + 0.04, y0 + 0.32, z1 - 0.3), [0.07, 0.07, 0.075]));
  }
  const doorIn = mergeGeometries(inn, false);

  // door jamb: thin dark frame round the aperture, drawn while the door is open
  const xb0 = bodyHalfX(s, y0, (z0 + z1) / 2), xb1 = bodyHalfX(s, y1, (z0 + z1) / 2);
  const JC = [0.03, 0.03, 0.034];
  const jamb = mergeGeometries([
    box(0.1, 0.03, z1 - z0, xb0 - 0.05, y0 + 0.01, (z0 + z1) / 2, [0.12, 0.12, 0.13]),
    box(0.1, (y1 - y0), 0.04, (xb0 + xb1) / 2 - 0.05, (y0 + y1) / 2, z1 - 0.02, JC),
    box(0.1, (y1 - y0), 0.04, (xb0 + xb1) / 2 - 0.05, (y0 + y1) / 2, z0 + 0.02, JC),
  ], false);

  // ---- cabin: floor, seats, dashboard, binnacle, console, column, rear quarter walls ----
  const cab = [];
  // (rounded: seats, dash and console read as upholstered shapes through the windows, not crates)
  const B = (w, h, d, x, y, z, c, rx = 0) => { const g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(0.04, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3))); if (rx) g.rotateX(rx); g.translate(x, y, z); cab.push(vcolor(g, c)); };
  const sx = s.W * 0.22;
  const zFront = s.zWB - 0.04;
  const zBack = cabinLayout(s).zBack;
  const floorY = Math.max(s.gc + 0.18, hipY - 0.42);
  const inW = Math.max(1.1, 2 * cabinX(s, s.beltF - 0.05, seatZ) - 0.14);
  B(inW, 0.04, zFront - zBack, 0, floorY, (zFront + zBack) / 2, CARPET);
  B(0.24, 0.16, Math.max(0.2, zFront - zBack - 0.4), 0, floorY + 0.08, (zFront + zBack) / 2 + 0.1, CARPET);
  const seatTop = hipY - 0.05;
  for (const x of [sx, -sx]) {
    B(0.5, Math.max(0.05, seatTop - floorY - 0.02), 0.5, x, (seatTop + floorY) / 2, seatZ - 0.02, SEATC);
    B(0.52, 0.05, 0.52, x, seatTop + 0.005, seatZ - 0.02, STITCH);
    const bh = Math.max(0.3, Math.min(0.62, s.roofY - seatTop - 0.28)), ang = 0.22;
    const bz = seatZ - 0.3, by = seatTop + (bh / 2) * Math.cos(ang);
    B(0.5, bh, 0.12, x, by, bz - (Math.sin(ang) * bh) / 2, SEATC, -ang);
    if (s.id === 'sports' || s.id === 'super' || s.id === 'muscle') for (const e of [-0.22, 0.22]) B(0.07, bh * 0.85, 0.16, x + e, by - 0.02, bz - (Math.sin(ang) * bh) / 2 + 0.02, STITCH, -ang);
    const hy = seatTop + bh * Math.cos(ang) + 0.1;
    if (hy < s.roofY - 0.12) B(0.26, 0.18, 0.1, x, hy, bz - Math.sin(ang) * bh - 0.02, SEATC, -ang);
  }
  const rearZ = seatZ - 0.98;
  if (!s.cargo && s.id !== 'super' && rearZ - 0.3 > zBack) {
    const rw = inW - 0.14;
    B(rw, Math.max(0.05, seatTop - 0.04 - floorY), 0.48, 0, (seatTop - 0.04 + floorY) / 2, rearZ, SEATC);
    B(rw, 0.05, 0.5, 0, seatTop - 0.035, rearZ, STITCH);
    const rbh = Math.max(0.3, Math.min(0.58, s.roofY - seatTop - 0.25));
    B(rw, rbh, 0.12, 0, seatTop + rbh / 2, rearZ - 0.3, SEATC, -0.2);
  }
  B(inW, 0.04, 0.4, 0, s.beltR - 0.02, zBack + 0.18, DASH);
  B(inW, Math.max(0.05, s.beltR - floorY), 0.04, 0, (s.beltR + floorY) / 2, zBack, CARPET);
  const dashTop = s.beltF - 0.03, dashD = Math.max(0.3, Math.min(0.55, (zFront - seatZ) * 0.5));
  B(inW + 0.02, 0.26, dashD, 0, dashTop - 0.13, zFront - dashD / 2, DASH);
  B(inW, 0.32, 0.22, 0, dashTop - 0.42, zFront - 0.11, DASH);
  B(inW - 0.1, 0.03, 0.04, 0, dashTop - 0.1, zFront - dashD - 0.01, ACC);
  B(0.44, 0.09, 0.2, sx, dashTop + 0.03, zFront - dashD + 0.06, SOFT);
  B(0.3, 0.36, 0.12, 0, dashTop - 0.22, zFront - dashD - 0.02, DASH);
  const conL = Math.max(0.3, (zFront - dashD) - (seatZ - 0.25));
  B(0.22, Math.max(0.05, seatTop - floorY + 0.05), conL, 0, (seatTop + floorY) / 2 + 0.02, (zFront - dashD + seatZ - 0.25) / 2, DASH);
  B(0.035, 0.12, 0.035, 0, seatTop + 0.1, seatZ + 0.22, [0.1, 0.1, 0.11]);
  B(0.06, 0.05, 0.07, 0, seatTop + 0.18, seatZ + 0.22, ACC);
  for (const x of [-0.42, -0.1, 0.1, 0.42]) B(0.12, 0.05, 0.02, (x * inW) / 1.2, dashTop - 0.06, zFront - dashD - 0.005, [0.02, 0.02, 0.022]);
  B(0.3, 0.12, 0.02, -sx, dashTop - 0.2, zFront - dashD - 0.005, [0.06, 0.06, 0.065]);
  const wheelPos = { x: sx, y: seatTop + 0.47, z: Math.min(seatZ + 0.42, zFront - dashD - 0.05), tilt: -0.42 };
  cab.push(vcolor(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 8).rotateX(Math.PI / 2 + wheelPos.tilt).translate(sx, wheelPos.y - 0.05, wheelPos.z + 0.17), DASH));
  const zq0 = zBack, zq1 = z0 - 0.02;
  if (zq1 > zq0 + 0.1) for (const x of [1, -1]) B(0.04, Math.max(0.05, s.beltR - floorY), zq1 - zq0, x * (inW / 2 + 0.02), (s.beltR + floorY) / 2, (zq0 + zq1) / 2, DASH);
  B(0.24, 0.07, 0.03, 0, s.roofY - 0.16, s.zWT - 0.06, [0.05, 0.05, 0.055]);
  const cabin = mergeGeometries(cab, false);

  // ---- glowing instruments (basic material) ----
  const gl = [];
  const gzf = zFront - dashD + 0.06 - 0.105;
  for (const ox of [-0.095, 0.095]) {
    gl.push(vcolor(new THREE.CircleGeometry(0.066, 22).rotateY(Math.PI).rotateX(-0.25).translate(sx + ox, dashTop + 0.025, gzf), [0.03, 0.045, 0.07]));
    gl.push(vcolor(new THREE.RingGeometry(0.056, 0.064, 24, 1, -0.6, Math.PI * 1.7).rotateY(Math.PI).rotateX(-0.25).translate(sx + ox, dashTop + 0.025, gzf - 0.001), [0.45, 0.75, 1.0]));
  }
  for (const ox of [-0.095, 0.095]) gl.push(vcolor(new THREE.PlaneGeometry(0.006, 0.055).translate(0, 0.025, 0).rotateZ(ox > 0 ? -0.9 : 0.7).rotateY(Math.PI).rotateX(-0.25).translate(sx + ox, dashTop + 0.025, gzf - 0.002), [1.0, 0.25, 0.1]));
  gl.push(vcolor(new THREE.PlaneGeometry(0.22, 0.13).rotateY(Math.PI).rotateX(-0.12).translate(0, dashTop - 0.2, zFront - dashD - 0.085), [0.16, 0.42, 0.85]));
  const glow = mergeGeometries(gl, false);

  // ---- steering wheel (rotates with the steering) ----
  const wp = [];
  wp.push(vcolor(new THREE.TorusGeometry(0.175, 0.022, 8, 30), [0.03, 0.03, 0.032]));
  wp.push(vcolor(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 14).rotateX(Math.PI / 2), [0.06, 0.06, 0.065]));
  for (const a of [0, Math.PI, -Math.PI / 2]) wp.push(vcolor(new THREE.BoxGeometry(0.13, 0.026, 0.02).translate(0.1, 0, 0).rotateZ(a), [0.05, 0.05, 0.055]));
  wp.push(vcolor(new THREE.BoxGeometry(0.05, 0.02, 0.005).translate(0, 0.0, -0.033), ACC));
  const wheel = mergeGeometries(wp, false);

  // ---- headliner: only the roof of the shrunken greenhouse (rendered back faces) ----
  const Wc = s.W - 0.16;
  const belt0 = Math.min(s.beltF, s.beltR), zc = (s.zWB + s.zRB) / 2;
  const hull = extrude(cabinShape(s), Wc - 0.16, 0.05, 0.03, 6);
  {
    const p = hull.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = Math.min(1, Math.max(0, (y - belt0) / (s.roofY - belt0)));
      x *= (1 + (s.taper - 1) * t) * 0.97;
      y = y < belt0 ? belt0 - 0.3 : belt0 + (y - belt0) * 0.9 - 0.02;
      z = zc + (z - zc) * 0.93;
      p.setXYZ(i, x, y, z);
    }
    hull.computeVertexNormals();
  }
  const [interior] = splitByFace(hull.index ? hull.toNonIndexed() : hull, (n, cx, cy, cz) => n.y > 0.8 && cy > belt0 + 0.1 && cz < s.zWT + 0.02 && cz > s.zRR - 0.02);

  // passenger side = mirror image of the driver side
  const hinge = { x: s.W / 2 - 0.01, z: z1 };
  return {
    door, glass, opening: jamb, interior, doorIn, cabin, glow, wheel, wheelPos,
    doorR: mirrorX(door), glassR: mirrorX(glass), openingR: mirrorX(jamb), doorInR: mirrorX(doorIn),
    hinge, hingeR: { x: -hinge.x, z: hinge.z },
    ap: { z0, z1, y0, y1, zw0, zw1, yw0, yw1, x: s.W / 2 - 0.3 },
    seat: { x: s.W * 0.22, y: hipY, z: seatZ },
    doorPoint: { x: s.W / 2 + 0.72, z: seatZ + 0.12 },
  };
}

// mirror a geometry across x = 0 (positions, normals and triangle winding)
function mirrorX(g) {
  const m = g.index ? g.toNonIndexed() : g.clone();
  m.scale(-1, 1, 1);
  for (const name of Object.keys(m.attributes)) {
    const a = m.attributes[name], n = a.itemSize, arr = a.array;
    for (let t = 0; t + 2 < a.count; t += 3) for (let k = 0; k < n; k++) { const i1 = (t + 1) * n + k, i2 = (t + 2) * n + k; const tmp = arr[i1]; arr[i1] = arr[i2]; arr[i2] = tmp; }
  }
  return m;
}

// head-and-shoulders silhouette for NPC drivers (instanced, seen through tinted glass)
export function driverBustGeometries() {
  const torso = mergeGeometries([
    new THREE.BoxGeometry(0.36, 0.44, 0.22).translate(0, 0.3, -0.02),
    new THREE.BoxGeometry(0.09, 0.09, 0.4).translate(0.16, 0.38, 0.17),
    new THREE.BoxGeometry(0.09, 0.09, 0.4).translate(-0.16, 0.38, 0.17),
  ].map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }), false);
  const head = new THREE.SphereGeometry(0.11, 12, 10).scale(0.9, 1.08, 1).translate(0, 0.72, 0);
  head.deleteAttribute('uv');
  return { torso, head };
}
