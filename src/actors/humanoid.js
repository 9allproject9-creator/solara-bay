// Procedural skinned humans. A "variant" (sex, hair, top, bottom, shoes, extras) is built once into a
// shared rigid-skinned geometry; each character gets its own skeleton and 9-colour palette uniforms.
// The animator produces walk / run / sprint cycles with pelvis and shoulder motion, idle styles,
// talking gestures, aiming, punching, driving, car-jacking actions, cowering, swimming and lying down.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atmoMat, charIndoorPatch } from '../engine/shaderlib.js';
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../core/math.js';
import { PEOPLE, RealBody, pickAvatar } from './realbody.js';

export const PART = { SKIN: 0, TOP: 1, BOTTOM: 2, SHOES: 3, HAIR: 4, DARK: 5, ACCENT: 6, WHITE: 7, LIP: 8 };
const P = PART;

const BONE_ORDER = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'uaL', 'faL', 'haL', 'shR', 'uaR', 'faR', 'haR', 'thL', 'shinL', 'ftL', 'thR', 'shinR', 'ftR'];
const BONE_INDEX = Object.fromEntries(BONE_ORDER.map((b, i) => [b, i]));

function boneDefs(v) {
  const f = v.sex === 'f';
  const sh = f ? 0.145 : 0.165, hip = f ? 0.098 : 0.1, leg = f ? 0.425 : 0.44, ua = f ? 0.265 : 0.28, fa = f ? 0.24 : 0.25;
  const hipsY = 0.06 + leg * 2 + 0.04;
  return [
    ['hips', null, [0, hipsY, 0]],
    ['spine', 'hips', [0, 0.1, 0]],
    ['chest', 'spine', [0, f ? 0.19 : 0.2, 0]],
    ['neck', 'chest', [0, f ? 0.235 : 0.25, 0]],
    ['head', 'neck', [0, 0.08, 0]],
    ['shL', 'chest', [sh, f ? 0.19 : 0.2, 0]],
    ['uaL', 'shL', [0.045, 0, 0]],
    ['faL', 'uaL', [0, -ua, 0]],
    ['haL', 'faL', [0, -fa, 0]],
    ['shR', 'chest', [-sh, f ? 0.19 : 0.2, 0]],
    ['uaR', 'shR', [-0.045, 0, 0]],
    ['faR', 'uaR', [0, -ua, 0]],
    ['haR', 'faR', [0, -fa, 0]],
    ['thL', 'hips', [hip, -0.04, 0]],
    ['shinL', 'thL', [0, -leg, 0]],
    ['ftL', 'shinL', [0, -leg, 0]],
    ['thR', 'hips', [-hip, -0.04, 0]],
    ['shinR', 'thR', [0, -leg, 0]],
    ['ftR', 'shinR', [0, -leg, 0]],
  ];
}

function createBones(v) {
  const bones = {}, list = [];
  for (const [name, parent, p] of boneDefs(v)) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(p[0], p[1], p[2]);
    bones[name] = b;
    if (parent) bones[parent].add(b);
  }
  for (const n of BONE_ORDER) list.push(bones[n]);
  return { bones, list };
}

const RB = (w, h, d, r, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
const CAP = (r, len, rs = 10) => new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, rs);

function headGeo(f) {
  const g = new THREE.SphereGeometry(0.112, 20, 14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // jaw taper and chin, flatter back of head
    if (y < 0) { const t = -y / 0.112; x *= 1 - t * (f ? 0.32 : 0.24); z = z > 0 ? z * (1 + t * 0.08) : z * (1 - t * 0.2); }
    if (z < 0) z *= 0.94;
    x *= 0.9; y *= 1.08;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

function hairCap(r, thetaLen, bump = 0) {
  const g = new THREE.SphereGeometry(r, 18, 9, 0, Math.PI * 2, 0, thetaLen);
  if (bump) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + bump * (Math.sin(x * 90) * Math.sin(y * 80) * Math.sin(z * 85));
      p.setXYZ(i, x * n, y * n, z * n);
    }
    g.computeVertexNormals();
  }
  return g;
}


// vertical lofted tube with per-ring skin weights. rings: {cx, cz, y, rx, rz, b1, b2, w, part, front, back}
function tube(rings, segs, closed = true, aFrom = Math.PI, aTo = Math.PI * 3) {
  const pos = [], si = [], sw = [], pa = [], idx = [];
  const n = segs + 1;
  for (const r of rings) {
    for (let k = 0; k <= segs; k++) {
      const a = aFrom + (aTo - aFrom) * (k / segs);
      const x = Math.sin(a) * r.rx;
      let z = Math.cos(a) * r.rz;
      if (z > 0 && r.front) z *= r.front;
      if (z < 0 && r.back) z *= r.back;
      pos.push(r.cx + x, r.y, r.cz + z);
      const same = r.b1 === r.b2 || !r.w;
      si.push(r.b1, same ? 0 : r.b2, 0, 0);
      sw.push(same ? 1 : 1 - r.w, same ? 0 : r.w, 0, 0);
      pa.push(typeof r.part === 'function' ? r.part(a) : r.part);
    }
  }
  const asc = rings.length > 1 && rings[1].y > rings[0].y;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < segs; k++) {
    const A = i * n + k, B = A + 1, C = A + n, D = C + 1;
    if (asc) idx.push(A, B, C, B, D, C); else idx.push(A, C, B, B, C, D);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(pa, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    const nr = g.attributes.normal;
    for (let i = 0; i < rings.length; i++) {
      const a = i * n, b = i * n + segs;
      const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}
function capFan(r, segs, dy, part, bone) {
  const pos = [], si = [], sw = [], pa = [];
  for (let k = 0; k < segs; k++) {
    const a0 = Math.PI + (k / segs) * Math.PI * 2, a1 = Math.PI + ((k + 1) / segs) * Math.PI * 2;
    const p0 = [r.cx + Math.sin(a0) * r.rx, r.y, r.cz + Math.cos(a0) * r.rz];
    const p1 = [r.cx + Math.sin(a1) * r.rx, r.y, r.cz + Math.cos(a1) * r.rz];
    pos.push(r.cx, r.y + dy, r.cz, ...p1, ...p0);
    for (let j = 0; j < 3; j++) { si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); pa.push(part); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(pa, 1));
  g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  g.computeVertexNormals();
  return g;
}

let VARIANTS = new Map();
function buildVariant(v) {
  const key = JSON.stringify(v);
  if (VARIANTS.has(key)) return VARIANTS.get(key);
  const f = v.sex === 'f';
  const { bones, list } = createBones(v);
  bones.hips.updateMatrixWorld(true);
  const pieces = [];
  const add = (bone, geo, off, part, rot = null, scale = null) => {
    const g = geo;
    if (scale) g.scale(scale[0], scale[1], scale[2]);
    if (rot) { g.rotateX(rot[0]); g.rotateY(rot[1]); g.rotateZ(rot[2]); }
    g.translate(off[0], off[1], off[2]);
    g.applyMatrix4(bones[bone].matrixWorld);
    if (g.attributes.uv) g.deleteAttribute('uv');
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), pa = new Float32Array(n);
    const bi = BONE_INDEX[bone];
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; pa[i] = part; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(pa, 1));
    if (!g.index) { const ia = []; for (let i = 0; i < g.attributes.position.count; i++) ia.push(i); g.setIndex(ia); }
    pieces.push(g);
  };
  // ---- lofted body: continuous surfaces with weights blended across joints ----
  const WP = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  const BI = BONE_INDEX;
  const H = WP('hips').y;
  const heavy = !!v.heavy;
  const top = v.top, bottom = v.bottom;
  const dress = top === 'dress', tank = top === 'tank';
  const jacketLike = top === 'jacket' || top === 'suit';
  const belt = bottom === 'pants' || bottom === 'shorts';
  const addRaw = (g) => pieces.push(g);
  const seq = ['hips', 'spine', 'chest', 'neck'];
  // [dy, rx, rz, bone, blendToNext, frontFactor]
  const TR = f ? [
    [-0.085, 0.16, 0.11, 0, 0, 1], [0.0, 0.186, 0.126, 0, 0, 1], [0.07, 0.168, 0.114, 0, 0.3, 1], [0.085, 0.161, 0.111, 0, 0.45, 1], [0.118, 0.142, 0.103, 1, 0, 1], [0.13, 0.136, 0.1, 1, 0, 1],
    [0.2, 0.141, 0.101, 1, 0.3, 1.02], [0.26, 0.151, 0.105, 1, 0.75, 1.2], [0.32, 0.158, 0.107, 2, 0, 1.3], [0.38, 0.162, 0.1, 2, 0, 1.12],
    [0.44, 0.163, 0.095, 2, 0, 1], [0.49, 0.14, 0.083, 2, 0, 1], [0.5, 0.125, 0.078, 2, 0, 1], [0.525, 0.068, 0.06, 2, 0.4, 1],
  ] : [
    [-0.085, 0.158, 0.11, 0, 0, 1], [0.0, 0.171, 0.118, 0, 0, 1], [0.07, 0.161, 0.113, 0, 0.3, 1], [0.085, 0.159, 0.112, 0, 0.45, 1], [0.118, 0.154, 0.109, 1, 0, 1], [0.13, 0.152, 0.108, 1, 0, 1],
    [0.2, 0.158, 0.112, 1, 0.3, 1], [0.27, 0.17, 0.118, 1, 0.75, 1.03], [0.34, 0.184, 0.124, 2, 0, 1.05], [0.42, 0.19, 0.12, 2, 0, 1.02],
    [0.48, 0.185, 0.107, 2, 0, 1], [0.53, 0.152, 0.088, 2, 0, 1], [0.545, 0.12, 0.08, 2, 0.1, 1], [0.565, 0.072, 0.066, 2, 0.4, 1],
  ];
  const torsoPart = (dy, a) => {
    if (dress) return dy < 0.53 ? P.TOP : P.SKIN;
    if (dy < 0.085) return P.BOTTOM;
    if (belt && dy < 0.118) return P.DARK;
    if (dy > (f ? 0.5 : 0.545)) return P.SKIN;
    if (tank && dy > (f ? 0.4 : 0.44) && Math.abs(Math.sin(a)) > 0.45) return P.SKIN;
    return P.TOP;
  };
  const ringsFrom = (list, scale = 1, partFn = torsoPart) => list.map(([dy, rx, rz, b, bl, fr]) => {
    const belly = heavy && dy > 0.05 && dy < 0.3 ? 1.28 : 1;
    return {
      cx: 0, cz: 0, y: H + dy, rx: rx * scale * (heavy ? 1.07 : 1), rz: rz * scale, front: fr * belly, back: 0.92,
      b1: BI[seq[b]], b2: BI[seq[Math.min(3, b + 1)]], w: bl, part: (a) => partFn(dy - 1e-4, a),
    };
  });
  addRaw(tube(ringsFrom(TR), 16, true));
  // bottom cap of the pelvis
  addRaw(capFan(ringsFrom(TR)[0], 16, -0.03, P.BOTTOM, BI.hips));
  if (jacketLike) {
    const J = TR.filter((r) => r[0] > 0.05 && r[0] < (f ? 0.5 : 0.54));
    addRaw(tube(ringsFrom(J, 1.06, () => P.ACCENT), 20, false, 0.3, Math.PI * 2 - 0.3));
    addRaw(tube(ringsFrom([[f ? 0.49 : 0.53, 0.105, 0.09, 2, 0, 1], [f ? 0.55 : 0.6, 0.085, 0.078, 2, 0.5, 1]], 1, () => P.ACCENT), 16, false, 0.45, Math.PI * 2 - 0.45));
  }
  if (top === 'suit') add('chest', RB(0.03, 0.2, 0.01, 0.004), [0, 0.06, (f ? 0.11 : 0.128)], P.DARK);
  if (top === 'hoodie') {
    add('chest', new THREE.TorusGeometry(0.08, 0.036, 8, 16, Math.PI * 1.1), [0, 0.25, -0.07], P.TOP, [Math.PI / 2 + 0.35, 0, Math.PI * 1.05]);
    add('spine', RB(0.2, 0.07, 0.02, 0.008), [0, 0.03, (f ? 0.1 : 0.113) * (heavy ? 1.25 : 1)], P.TOP);
  }
  if (top === 'uniform') add('chest', RB(0.05, 0.055, 0.012, 0.005), [0.085, 0.15, 0.128], P.ACCENT);
  if (dress) add('hips', new THREE.CylinderGeometry(0.188, 0.27, 0.44, 18, 1, true), [0, -0.18, 0], P.TOP);
  if (bottom === 'skirt') add('hips', new THREE.CylinderGeometry(0.19, 0.25, 0.32, 18, 1, true), [0, -0.13, 0], P.BOTTOM);
  if (v.bag) add('chest', RB(0.26, 0.32, 0.12, 0.04), [0, 0.06, -0.165], P.ACCENT);
  // neck
  {
    const nb = WP('neck'), hb = WP('head'), k = f ? 0.88 : 1;
    addRaw(tube([
      { cx: 0, cz: 0, y: nb.y - 0.04, rx: 0.064 * k, rz: 0.062 * k, b1: BI.chest, b2: BI.neck, w: 0.5, part: P.SKIN },
      { cx: 0, cz: 0.004, y: nb.y + 0.03, rx: 0.056 * k, rz: 0.055 * k, b1: BI.neck, b2: BI.neck, w: 0, part: P.SKIN },
      { cx: 0, cz: 0.01, y: hb.y + 0.03, rx: 0.052 * k, rz: 0.054 * k, b1: BI.neck, b2: BI.head, w: 0.7, part: P.SKIN },
    ], 14, true));
  }
  // ---- neck & head ----
  const hs = f ? 0.95 : 1;
  add('head', headGeo(f), [0, 0.1, 0.012], P.SKIN, null, [hs, hs, hs]);
  for (const s of [1, -1]) {
    add('head', new THREE.SphereGeometry(0.019, 10, 8), [s * 0.037 * hs, 0.113, 0.091 * hs], P.WHITE);
    add('head', new THREE.SphereGeometry(0.0115, 8, 6), [s * 0.037 * hs, 0.113, 0.106 * hs], P.DARK);
    add('head', RB(0.036, 0.008, 0.012, 0.003, 1), [s * 0.038 * hs, 0.14, 0.1 * hs], P.HAIR, [0, 0, s * (f ? -0.12 : -0.05)]);
    add('head', new THREE.SphereGeometry(0.024, 8, 6), [s * 0.104 * hs, 0.098, 0.0], P.SKIN, null, [0.55, 1, 0.9]);
  }
  add('head', RB(0.028, 0.05, 0.034, 0.012, 2), [0, 0.092, 0.112 * hs], P.SKIN, [0.25, 0, 0]);
  add('head', RB(f ? 0.036 : 0.042, f ? 0.011 : 0.008, 0.012, 0.004, 1), [0, 0.054, 0.1 * hs], P.LIP);
  if (v.beard) add('head', new THREE.SphereGeometry(0.116, 20, 10, Math.PI * 0.16, Math.PI * 0.68, Math.PI * 0.64, Math.PI * 0.24), [0, 0.098, 0.006], P.HAIR, null, [0.92, 1.12, 1.04]);
  if (v.glasses) {
    for (const s of [1, -1]) add('head', RB(0.034, 0.024, 0.006, 0.004, 1), [s * 0.037, 0.114, 0.118], P.DARK);
    add('head', RB(0.02, 0.005, 0.005, 0.002, 1), [0, 0.118, 0.12], P.DARK);
  }
  // hair styles
  const hr = 0.121 * hs;
  switch (v.hair) {
    case 'short': add('head', hairCap(hr, 1.8), [0, 0.118, -0.008], P.HAIR, [-0.32, 0, 0], [0.93, 1.0, 1.04]); break;
    case 'buzz': add('head', hairCap(0.116 * hs, 1.62), [0, 0.112, -0.004], P.HAIR, [-0.3, 0, 0], [0.92, 1.04, 1.03]); break;
    case 'curly': add('head', hairCap(hr * 1.06, 1.9, 0.06), [0, 0.122, -0.01], P.HAIR, [-0.3, 0, 0], [0.97, 1.0, 1.05]); break;
    case 'long':
      add('head', hairCap(hr, 1.95), [0, 0.118, -0.01], P.HAIR, [-0.36, 0, 0], [0.95, 1.02, 1.05]);
      add('head', RB(0.22 * hs, 0.3, 0.06, 0.03), [0, -0.02, -0.085], P.HAIR);
      break;
    case 'pony':
      add('head', hairCap(hr, 1.85), [0, 0.118, -0.008], P.HAIR, [-0.32, 0, 0], [0.93, 1.0, 1.04]);
      add('head', new THREE.CylinderGeometry(0.03, 0.012, 0.22, 8), [0, 0.03, -0.14], P.HAIR, [-0.4, 0, 0]);
      break;
    case 'bun':
      add('head', hairCap(hr, 1.8), [0, 0.118, -0.008], P.HAIR, [-0.32, 0, 0], [0.93, 1.0, 1.04]);
      add('head', new THREE.SphereGeometry(0.048, 10, 8), [0, 0.22, -0.07], P.HAIR);
      break;
    case 'cap':
      add('head', hairCap(0.117 * hs, 1.6), [0, 0.115, -0.006], P.HAIR, [-0.3, 0, 0], [0.92, 1.0, 1.03]);
      add('head', hairCap(0.126 * hs, 1.45), [0, 0.13, -0.004], P.ACCENT, [-0.15, 0, 0], [0.95, 0.9, 1.04]);
      add('head', RB(0.15, 0.012, 0.09, 0.005, 1), [0, 0.168, 0.105], P.ACCENT, [0.12, 0, 0]);
      break;
    default: break; // bald
  }
  if (v.top === 'uniform') {
    add('head', hairCap(0.13 * hs, 1.35), [0, 0.15, -0.004], P.TOP, null, [0.95, 0.7, 1.05]);
    add('head', RB(0.16, 0.012, 0.08, 0.005, 1), [0, 0.168, 0.1], P.DARK, [0.15, 0, 0]);
    add('head', RB(0.04, 0.03, 0.01, 0.004, 1), [0, 0.2, 0.118], P.ACCENT);
  }
  // ---- arms (lofted) ----
  const sleeveFull = top === 'long' || top === 'jacket' || top === 'suit' || top === 'hoodie' || top === 'uniform';
  const sleeveShort = top === 'tee' || top === 'dress';
  const sleeveCol = jacketLike ? P.ACCENT : P.TOP;
  for (const sd of ['L', 'R']) {
    const sj = WP('ua' + sd), ej = WP('fa' + sd), wj = WP('ha' + sd);
    const k = f ? 0.85 : 1;
    const ap = (y) => {
      if (tank) return P.SKIN;
      if (sleeveShort) return y > sj.y - 0.115 ? sleeveCol : P.SKIN;
      if (sleeveFull) return y > wj.y + 0.02 ? sleeveCol : P.SKIN;
      return P.SKIN;
    };
    const R = (y, r, b1, b2, w) => ({ cx: sj.x, cz: sj.z, y, rx: r * k, rz: r * k * 0.93, b1: BI[b1], b2: BI[b2], w, part: () => ap(y - 1e-4), back: 1.04 });
    addRaw(tube([
      R(wj.y - 0.008, 0.029, 'fa' + sd, 'ha' + sd, 0.5),
      R(wj.y + 0.02, 0.031, 'fa' + sd, 'fa' + sd, 0),
      R(wj.y + 0.04, 0.033, 'fa' + sd, 'fa' + sd, 0),
      R(ej.y - 0.11, 0.043, 'fa' + sd, 'fa' + sd, 0),
      R(ej.y - 0.04, 0.045, 'fa' + sd, 'fa' + sd, 0),
      R(ej.y, 0.041, 'ua' + sd, 'fa' + sd, 0.5),
      R(ej.y + 0.04, 0.043, 'ua' + sd, 'ua' + sd, 0),
      R(sj.y - 0.17, 0.049, 'ua' + sd, 'ua' + sd, 0),
      R(sj.y - 0.115, 0.051, 'ua' + sd, 'ua' + sd, 0),
      R(sj.y - 0.08, 0.054, 'ua' + sd, 'ua' + sd, 0),
      R(sj.y - 0.015, 0.058, 'ua' + sd, 'ua' + sd, 0),
      R(sj.y + 0.04, 0.05, 'chest', 'ua' + sd, 0.6),
    ], 10, true));
    add('sh' + sd, new THREE.SphereGeometry((f ? 0.047 : 0.055), 14, 10), [0, -0.012, 0], tank ? P.SKIN : sleeveCol);
    add('ha' + sd, RB(f ? 0.06 : 0.07, 0.095, 0.042, 0.02), [0, -0.055, 0.005], P.SKIN);
    add('ha' + sd, CAP(0.014, 0.03, 6), [sd === 'L' ? -0.035 : 0.035, -0.04, 0.025], P.SKIN, [0.6, 0, 0]);
  }
  // ---- legs (lofted) ----
  for (const sd of ['L', 'R']) {
    const hj = WP('th' + sd), kj = WP('shin' + sd), aj = WP('ft' + sd);
    const k = f ? 0.92 : 1, hv = heavy ? 1.08 : 1;
    const lp = (y) => {
      if (bottom === 'pants') return P.BOTTOM;
      if (bottom === 'shorts') return y > hj.y - 0.17 ? P.BOTTOM : P.SKIN;
      return P.SKIN;
    };
    const R = (y, r, b1, b2, w, back = 1) => ({ cx: hj.x, cz: hj.z, y, rx: r * k, rz: r * k * 0.95, b1: BI[b1], b2: BI[b2], w, part: () => lp(y - 1e-4), back });
    addRaw(tube([
      R(aj.y + 0.02, 0.04, 'shin' + sd, 'ft' + sd, 0.5),
      R(aj.y + 0.1, 0.043, 'shin' + sd, 'shin' + sd, 0),
      R(kj.y - 0.22, 0.056, 'shin' + sd, 'shin' + sd, 0, 1.12),
      R(kj.y - 0.11, 0.065, 'shin' + sd, 'shin' + sd, 0, 1.26),
      R(kj.y - 0.04, 0.061, 'th' + sd, 'shin' + sd, 0.85),
      R(kj.y + 0.02, 0.062, 'th' + sd, 'shin' + sd, 0.45),
      R(kj.y + 0.1, 0.071 * hv, 'th' + sd, 'th' + sd, 0),
      R(hj.y - 0.2, 0.085 * hv, 'th' + sd, 'th' + sd, 0),
      R(hj.y - 0.17, 0.087 * hv, 'th' + sd, 'th' + sd, 0),
      R(hj.y - 0.08, 0.094 * hv, 'th' + sd, 'th' + sd, 0),
      R(hj.y + 0.0, 0.098 * hv, 'hips', 'th' + sd, 0.6),
      R(hj.y + 0.07, 0.096 * hv, 'hips', 'hips', 0),
    ], 12, true));
    // shoes
    if (v.shoes === 'heel') {
      add('ft' + sd, RB(0.075, 0.05, 0.2, 0.02), [0, -0.01, 0.05], P.SHOES);
      add('ft' + sd, RB(0.02, 0.05, 0.02, 0.006, 1), [0, -0.04, -0.035], P.SHOES);
    } else if (v.shoes === 'boot') {
      add('ft' + sd, RB(0.105, 0.09, 0.26, 0.03), [0, -0.018, 0.045], P.SHOES);
      add('ft' + sd, RB(0.092, 0.1, 0.1, 0.03), [0, 0.06, 0.0], P.SHOES);
    } else {
      add('ft' + sd, RB(0.1, 0.07, 0.25, 0.03), [0, -0.015, 0.045], P.SHOES);
      add('ft' + sd, RB(0.104, 0.022, 0.255, 0.008, 1), [0, -0.048, 0.045], P.WHITE);
    }
  }
  const geo = mergeGeometries(pieces, false);
  geo.computeBoundingSphere();
  const inverses = list.map((b) => b.matrixWorld.clone().invert());
  const res = { geo, inverses, hipsY: bones.hips.position.y };
  VARIANTS.set(key, res);
  return res;
}

function humanMaterial(pal) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 });
  return atmoMat(m, 'human2', (sh) => {
    sh.uniforms.uPal = { value: pal };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nflat varying float vPart;\nvarying vec3 vHWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvHWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPal[9];\nflat varying float vPart;\nvarying vec3 vHWP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        int ip = int(vPart + 0.5);
        vec3 pc = uPal[0];
        if (ip == 1) pc = uPal[1]; else if (ip == 2) pc = uPal[2]; else if (ip == 3) pc = uPal[3];
        else if (ip == 4) pc = uPal[4]; else if (ip == 5) pc = uPal[5]; else if (ip == 6) pc = uPal[6];
        else if (ip == 7) pc = uPal[7]; else if (ip == 8) pc = uPal[8];
        diffuseColor.rgb *= pc;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (ip == 5) roughnessFactor = 0.15; else if (ip == 7) roughnessFactor = 0.3; else if (ip == 3) roughnessFactor = 0.42;
        else if (ip == 4) roughnessFactor = 0.55; else if (ip == 0 || ip == 8) roughnessFactor = 0.52; else if (ip == 6) roughnessFactor = 0.6;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // soft skin translucency
        if (ip == 0 || ip == 8) totalEmissiveRadiance += pc * vec3(0.05, 0.012, 0.006);`);
    charIndoorPatch(sh, 'vHWP');
  });
}

// ---------- palettes & variants ----------
const SKINS = ['#f3cfb0', '#e6b391', '#cf9670', '#b0764f', '#8b5636', '#61391f', '#f7dcc4', '#d9a37f'];
const HAIRS = ['#16110e', '#2e1f14', '#5a3b22', '#8a6338', '#c9a467', '#e2cc94', '#6b1e12', '#2a2a2a', '#a3a3a3', '#3b2a4a'];
const TOPS = ['#ece8de', '#1e2a46', '#b5312e', '#2c6a4e', '#f0c04a', '#5a4a8c', '#e07a5f', '#3c84c4', '#1f1f22', '#f4a6b8', '#80b298', '#ffffff', '#6c5a7b', '#ff8c42', '#c9c2b0', '#2b4f63'];
const BOTTOMS = ['#2a3956', '#1b1b1d', '#59503f', '#8b7c66', '#3b4e3b', '#a6a097', '#2d2d38', '#6a8db2', '#3a2f28', '#d8d0bf'];
const SHOES = ['#141414', '#efefef', '#6a3d25', '#2a2a2a', '#c23b22', '#2e4a7a'];
const ACCENTS = ['#2b2b30', '#5a3a28', '#2e3d5e', '#7a1f2c', '#3e5a3a', '#c9a46a', '#d9d9d9', '#1a1a1a'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const C = (h) => new THREE.Color(h);

function finish(pal) {
  // derive lip colour from skin
  const lip = pal[0].clone().multiplyScalar(0.78).lerp(new THREE.Color('#9e3b3b'), 0.25);
  return [...pal.slice(0, 7), C('#ece9e2'), lip];
}
export function randomPalette() {
  return finish([C(pick(SKINS)), C(pick(TOPS)), C(pick(BOTTOMS)), C(pick(SHOES)), C(pick(HAIRS)), C('#0d0d0f'), C(pick(ACCENTS))]);
}
export function copPalette() {
  return finish([C(pick(SKINS)), C('#1f2f52'), C('#151b29'), C('#0d0d0d'), C(pick(HAIRS)), C('#0d0d0f'), C('#d4af37')]);
}
export function playerPalette() {
  return finish([C('#d9a27c'), C('#f3efe6'), C('#2d3b57'), C('#e9e9e9'), C('#20160f'), C('#0d0d0f'), C('#c75b39')]);
}

// random looks come from a fixed pool so skinned geometry can be shared (and never leaks)
const VARIANT_POOL = [];
const GEO_CACHE = new Map();
const vkey = (v) => `${v.sex}|${v.hair}|${v.top}|${v.bottom}|${v.shoes}|${+!!v.beard}${+!!v.glasses}${+!!v.bag}${+!!v.heavy}`;
function sharedVariant(v) {
  const k = vkey(v);
  let s = GEO_CACHE.get(k);
  if (!s) { s = buildVariant(v); GEO_CACHE.set(k, s); }
  return s;
}
export function randomVariant() {
  if (!VARIANT_POOL.length) for (let i = 0; i < 110; i++) VARIANT_POOL.push(genVariant());
  return { ...VARIANT_POOL[Math.floor(Math.random() * VARIANT_POOL.length)] };
}
function genVariant() {
  const f = Math.random() < 0.48;
  const r = Math.random;
  const v = { sex: f ? 'f' : 'm' };
  v.hair = f ? pick(['long', 'long', 'pony', 'bun', 'short', 'curly', 'cap']) : pick(['short', 'short', 'buzz', 'curly', 'cap', 'bald', 'short']);
  v.top = f ? pick(['tee', 'tee', 'tank', 'long', 'jacket', 'dress', 'hoodie']) : pick(['tee', 'tee', 'long', 'jacket', 'suit', 'hoodie', 'tank']);
  v.bottom = v.top === 'dress' ? 'none' : f ? pick(['pants', 'pants', 'shorts', 'skirt']) : pick(['pants', 'pants', 'pants', 'shorts']);
  v.shoes = f && r() < 0.35 ? 'heel' : r() < 0.2 ? 'boot' : 'sneaker';
  if (v.top === 'suit') { v.bottom = 'pants'; v.shoes = 'boot'; }
  v.beard = !f && r() < 0.3;
  v.glasses = r() < 0.15;
  v.bag = r() < 0.12;
  v.heavy = r() < 0.15;
  return v;
}
// `look` picks the realistic avatar (an avatar id or a pool name in realbody.js)
export const COP_VARIANT = { sex: 'm', hair: 'short', top: 'uniform', bottom: 'pants', shoes: 'boot', beard: false, glasses: false, bag: false, heavy: false, look: 'cop' };
export const COP_VARIANT_F = { sex: 'f', hair: 'bun', top: 'uniform', bottom: 'pants', shoes: 'boot', beard: false, glasses: false, bag: false, heavy: false, look: 'cop' };
export const PLAYER_VARIANT = { sex: 'm', hair: 'short', top: 'tee', bottom: 'pants', shoes: 'sneaker', beard: true, glasses: false, bag: false, heavy: false, look: 'player' };

// ---------- fighting ----------
// Street-fight stance (procedural rig angles, blended in while squared up). Orthodox: left side forward, the body
// turned about 25 degrees off the opponent, leaning into him on bent knees, chin down. Fists up but off the face: the
// lead one a forearm out in front at chin height, the rear one a hand's width in front of the chin, elbows down - not
// fists pressed to the cheeks with the chin up, which reads as cute rather than ready.
// (rig: spineX + leans forward, headX + drops the chin - on the realistic body a head level with the chest looks
//  ~0.3 rad up, so the stance's headX carries that back -, hipYr - turns the left shoulder toward the opponent and
//  headY + turns the head back left; arm x < 0 swings the upper arm forward / up, z abducts (+ out for the left arm,
//  - out for the right), y twists it (the rear arm's twist brings its fist in to the middle with the elbow down);
//  forearm x < 0 bends the elbow; shoulder girdle y throws a shoulder forward (left -, right +), z shrugs it (left +,
//  right -). Leaning the chest also carries the elbows forward: arm angles were solved on the realistic body for
//  where the fists end up.)
const STANCE = {
  hipYr: -0.42, chestY: -0.04, spineX: 0.26, chestX: 0.08, headX: 0.19, headY: 0.42,
  uaLx: -0.64, uaLy: 0, uaLz: 0.11, faLx: -2.14, uaRx: -1.19, uaRy: 0.78, uaRz: 0.4, faRx: -2.01,
  shLy: -0.06, shRy: 0.05, shLz: 0.05, shRz: -0.05,
};
// Feet in the stance, planted on the ground in the character's own frame: [x (left +), z (forward +), heel lift
// (rad), which way the foot points (yaw)] - lead foot ahead and left, rear foot behind and right on its ball.
// drop = how far the hips sit down.
const FEET = { L: [0.1, 0.17, 0, -0.25], R: [-0.15, -0.2, 0.3, -0.65], drop: 0.055 };
// Moves: per-channel keys [time (s), offset from the stance, ease into the key], every channel back to 0 by `dur`.
// The body leads and the fist arrives last: the hips turn first, the shoulders follow, the arm straightens in the
// last few hundredths of a second; the weight goes onto the front foot (fwd / dip move the hips, m) and the pivoting
// heel comes up (heelL / heelR, rad). hit = when the fist lands (s); fL / fR = how far each foot turns with the
// hips (0 = stays planted, the rear foot pivots on its ball for the cross and the uppercut, the lead for the hook).
// The arm keys at the hit were solved on the realistic body so the fist lands on an opponent's chin a stride away
// (straights ~0.88 m out at 1.43 m, the hook 0.73 m, the uppercut 0.72 m from below); the free hand guards the chin.
const MOVES = {
  // lead straight: no wind-up, the lead shoulder rolls in and up over the chin, the rear fist stays home
  jab: { dur: 0.34, hit: 0.1, fL: 0, fR: 0.3, keys: {
    uaLx: [[0.1, -1.36, 'i'], [0.14, -1.36]], uaLz: [[0.1, 0.48, 'i'], [0.14, 0.48]], faLx: [[0.1, 1.74, 'i'], [0.14, 1.74]],
    shLy: [[0.09, -0.2], [0.15, -0.2]], shLz: [[0.09, 0.08], [0.15, 0.08]],
    hipYr: [[0.08, -0.1], [0.15, -0.1]], chestY: [[0.09, -0.12], [0.15, -0.12]], spineX: [[0.09, 0.08], [0.15, 0.08]],
    faRx: [[0.08, -0.1], [0.2, -0.1]], headX: [[0.09, 0.04], [0.16, 0.04]],
    fwd: [[0.09, 0.04], [0.16, 0.04]], heelR: [[0.09, 0.08], [0.16, 0.08]],
  } },
  // rear straight: a small cock of the hips, then they open hard, the rear shoulder drives through, the rear heel
  // turns up and out, the weight rolls onto the front foot; the lead fist comes back to the face
  cross: { dur: 0.44, hit: 0.15, fL: 0, fR: 0.85, keys: {
    hipYr: [[0.05, -0.02], [0.15, 0.7], [0.2, 0.7]], chestY: [[0.06, 0], [0.15, 0.22], [0.2, 0.22]],
    spineX: [[0.06, 0], [0.15, 0.1], [0.21, 0.1]],
    // (the in-between keys keep the fist on a straight line from the chin to the target while the elbow opens
    // with the body turn - solved against the real avatar's arm, so it neither loops up nor pulls out first)
    uaRx: [[0.05, 0], [0.08, -0.044], [0.11, -0.182], [0.13, -0.551], [0.15, -1.05, 'i'], [0.2, -1.05]],
    faRx: [[0.05, 0], [0.08, 0.285], [0.11, 0.477], [0.13, 1.017], [0.15, 2.06, 'i'], [0.2, 2.06]],
    uaRz: [[0.05, 0], [0.08, 0.2], [0.11, -0.058], [0.13, -0.54], [0.15, -0.6], [0.2, -0.6]],
    uaRy: [[0.05, 0], [0.08, -0.338], [0.11, -0.748], [0.13, -0.632], [0.15, -0.6], [0.2, -0.6]],
    shRy: [[0.06, 0], [0.15, 0.32], [0.2, 0.32]], shLy: [[0.15, 0.1], [0.2, 0.1]], shRz: [[0.15, -0.06], [0.2, -0.06]],
    uaLx: [[0.14, -1.07], [0.22, -1.07]], uaLy: [[0.14, -0.84], [0.22, -0.84]], uaLz: [[0.14, -0.71], [0.22, -0.71]],
    faLx: [[0.14, -0.06], [0.22, -0.06]], headX: [[0.15, 0.04], [0.21, 0.04]],
    fwd: [[0.05, -0.01], [0.15, 0.06], [0.21, 0.06]], dip: [[0.15, 0.02], [0.21, 0.02]], heelR: [[0.05, 0], [0.14, 0.4], [0.21, 0.4]],
  } },
  // lead hook: the hips load the other way and the elbow comes up and out, then the body turns and swings the bent
  // arm (upper arm level and out to the side, elbow a little past a right angle) across to the jaw, lead heel up
  hook: { dur: 0.48, hit: 0.17, fL: 0.85, fR: 0, keys: {
    hipYr: [[0.07, 0.12], [0.15, -0.3], [0.22, -0.3]], chestY: [[0.07, 0.06], [0.17, -0.13], [0.22, -0.13]],
    spineX: [[0.07, 0.02], [0.17, 0.05], [0.22, 0.05]],
    // (in-between keys: the fist comes up to head height early and travels across level, instead of dipping
    // and scooping up into the jaw)
    uaLx: [[0.07, -0.05], [0.11, 0.138], [0.14, 0.113], [0.17, 0.04, 'i'], [0.23, 0.04]],
    uaLz: [[0.07, 0.43], [0.11, 1.59], [0.14, 1.689], [0.17, 1.59, 'i'], [0.23, 1.59]],
    uaLy: [[0.07, -0.1], [0.11, -0.036], [0.14, 0.044], [0.17, -0.185], [0.23, -0.185]],
    faLx: [[0.07, 0], [0.11, 0.425], [0.14, 0.758], [0.17, 0.82], [0.23, 0.82]],
    shLy: [[0.17, -0.18], [0.23, -0.18]], shLz: [[0.17, 0.1], [0.23, 0.1]],
    faRx: [[0.12, -0.1], [0.25, -0.1]], uaRz: [[0.12, 0.05], [0.25, 0.05]], headX: [[0.17, 0.05], [0.23, 0.05]],
    fwd: [[0.07, 0.01], [0.17, 0.04], [0.23, 0.04]], dip: [[0.07, 0.015], [0.17, 0.01], [0.23, 0.01]],
    heelL: [[0.07, 0], [0.15, 0.35], [0.23, 0.35]], heelR: [[0.17, 0.05], [0.23, 0.05]],
  } },
  // rear uppercut (the finisher): dip and turn into the rear side with the fist dropped by the ribs, then the legs
  // drive up, the hips open and the bent arm comes up through the middle
  upper: { dur: 0.56, hit: 0.22, fL: 0, fR: 0.85, keys: {
    dip: [[0.1, 0.055], [0.22, -0.005], [0.27, -0.005]], fwd: [[0.1, 0.02], [0.22, 0.05], [0.27, 0.05]],
    hipYr: [[0.1, -0.14], [0.19, 0.6], [0.26, 0.6]], chestY: [[0.1, -0.1], [0.21, 0.2], [0.26, 0.2]],
    spineX: [[0.1, 0.1], [0.22, -0.02], [0.27, -0.02]],
    // (the fist drops to the chest, not the belt, then travels forward low and comes up through the middle)
    uaRx: [[0.1, 0.275], [0.14, 0.408], [0.18, 0.265], [0.22, -0.18, 'i'], [0.27, -0.18]],
    faRx: [[0.1, 0.076], [0.14, 0.157], [0.18, 0.429], [0.22, 0.86], [0.27, 0.86]],
    uaRz: [[0.1, 0.2], [0.14, -0.162], [0.18, -0.469], [0.22, -0.42], [0.27, -0.42]],
    uaRy: [[0.1, -0.037], [0.14, -0.23], [0.18, -0.655], [0.22, -0.78], [0.27, -0.78]],
    shRy: [[0.1, -0.08], [0.22, 0.25], [0.27, 0.25]], shRz: [[0.1, 0.06], [0.22, -0.08], [0.27, -0.08]],
    uaLx: [[0.2, -0.37], [0.28, -0.37]], uaLy: [[0.2, -0.6], [0.28, -0.6]], uaLz: [[0.2, -0.71], [0.28, -0.71]],
    faLx: [[0.2, -0.06], [0.28, -0.06]], headX: [[0.22, 0.04], [0.27, 0.04]],
    heelR: [[0.1, 0.05], [0.2, 0.42], [0.27, 0.42]],
  } },
};
const COMBO = ['jab', 'cross', 'hook', 'upper'];
// how each punch lands: side = which way it turns the head (+ to the victim's left: a lead hook lands on the right
// of the face), pow = how hard it rocks them, dmg = damage factor, stop / shake = hit-stop (s) and camera shake,
// ko = chance a hurt opponent goes down, push / pushT = the stagger it carries them back with (m/s, s),
// reach = how far apart (m, root to root) the two must be for the fist to land on the face: whoever throws it
// steps in to that distance on the way, so a combination keeps connecting instead of punching the air
export const BLOW = {
  jab: { side: 0.25, pow: 0.9, dmg: 0.8, stop: 0.045, shake: 0.1, ko: 0, push: 0.75, pushT: 0.22, reach: 1.0 },
  cross: { side: -0.45, pow: 1.4, dmg: 1.15, stop: 0.075, shake: 0.2, ko: 0.4, push: 2.1, pushT: 0.42, reach: 0.98 },
  hook: { side: 1, pow: 1.45, dmg: 1.25, stop: 0.08, shake: 0.22, ko: 0.4, push: 1.7, pushT: 0.42, reach: 0.9 },
  // (an uppercut snaps the head straight up and back)
  upper: { side: 0, pow: 1.6, dmg: 1.4, stop: 0.09, shake: 0.26, ko: 0.6, push: 1.5, pushT: 0.45, reach: 0.88 },
};
const EASE = { l: (x) => x, i: (x) => x * x, io: (x) => x * x * (3 - 2 * x) };
// the offsets of move M at time t (s), times f, added into O
function addMove(M, t, f, O) {
  for (const k in M.keys) {
    const ks = M.keys[k];
    let i = 0, t0 = 0, v0 = 0;
    while (i < ks.length && t > ks[i][0]) { t0 = ks[i][0]; v0 = ks[i][1]; i++; }
    const t1 = i < ks.length ? ks[i][0] : M.dur, v1 = i < ks.length ? ks[i][1] : 0, e = (i < ks.length && ks[i][2]) || 'io';
    const v = (v0 + (v1 - v0) * EASE[e](t1 > t0 ? Math.min(1, (t - t0) / (t1 - t0)) : 1)) * f;
    O[k] = (O[k] || 0) + v;
    // (feet: the pivoting one turns with the hips)
    if (k === 'hipYr') { O.yawL += v * M.fL; O.yawR += v * M.fR; }
  }
}
const _mo = { fwd: 0, dip: 0, heelL: 0, heelR: 0, yawL: 0, yawR: 0, hipYr: 0, chestY: 0, spineX: 0, headX: 0, headY: 0, spineZ: 0, shift: 0 };
// blocking (offsets from the stance): the forearms come up in front of the face into a shell - wrists level with
// the jaw either side of it (the fists at the cheekbones), forearms near upright, elbows in over the ribs, chin down
// behind them, the lead shoulder up a little (solved against the real skeleton's wrist / elbow positions)
const BLOCK = {
  uaLx: -0.79, uaLz: -0.35, uaLy: -0.26, faLx: -0.3, uaRx: -0.44, uaRz: 0.35, uaRy: -0.45, faRx: 0,
  headX: 0.12, spineX: 0.06, shLz: 0.18, shRz: -0.08, shLy: 0.2, shRy: 0,
};
// First person, on top of the stance / the block: the high guard has the fists beside the face, out of a camera's
// narrower view, so seen from your own eyes they come down and out in front - the lead fist ~30 cm ahead, 13 cm
// under the eyes and 10 cm left, the rear one 24 cm ahead, 15 cm down, 12 cm right - and the body leans less, so
// the eyes stay behind them. Blocking, the forearms stand up in front of the face with a gap to look through.
// (found by a solver in the lab - tools/lab.js - aiming the knuckles at those points; the punches play on top)
const FP_GUARD = {
  spineX: -0.12, chestX: -0.04, headX: -0.15,
  uaLx: -0.26, uaLy: 0.02, uaLz: 0.15, faLx: 0.04, uaRx: 0.02, uaRy: -0.3, uaRz: -0.13, faRx: 0.32,
};
const FP_BLOCK = { uaLx: 0.15, uaLy: 0.15, faLx: 0.6, uaRx: -0.08, uaRy: 0.15, faRx: 0.23 };
// dodges, keyed like the punches (s from the start; shift = hips sideways, + to the left; spineZ + leans right)
const DODGE = {
  // sway back: the weight rocks onto the back foot and the upper body leans away out of reach, eyes still up
  sway: { dur: 0.46, fL: 0, fR: 0, keys: {
    fwd: [[0.1, -0.09], [0.26, -0.09]], dip: [[0.1, 0.015], [0.26, 0.015]], spineX: [[0.1, -0.3], [0.26, -0.3]],
    heelR: [[0.1, -0.3], [0.26, -0.3]], heelL: [[0.1, 0.12], [0.26, 0.12]], uaLx: [[0.1, -0.12], [0.26, -0.12]],
  } },
  // slips: the knees bend and the upper body dips to one side, the head moving ~20 cm off the line (the stance
  // already carries the head a little right of centre, so the slip to the left goes further to clear it)
  slipL: { dur: 0.42, fL: 0, fR: 0, keys: {
    dip: [[0.09, 0.075], [0.22, 0.075]], shift: [[0.09, 0.085], [0.22, 0.085]], spineZ: [[0.09, -0.38], [0.22, -0.38]],
    spineX: [[0.09, 0.07], [0.22, 0.07]], hipYr: [[0.09, 0.12], [0.22, 0.12]], heelL: [[0.09, -0.15], [0.22, -0.15]],
  } },
  slipR: { dur: 0.42, fL: 0, fR: 0, keys: {
    dip: [[0.09, 0.075], [0.22, 0.075]], shift: [[0.09, -0.06], [0.22, -0.06]], spineZ: [[0.09, 0.3], [0.22, 0.3]],
    spineX: [[0.09, 0.12], [0.22, 0.12]], hipYr: [[0.09, -0.1], [0.22, -0.1]], heelR: [[0.09, -0.2], [0.22, -0.2]],
  } },
};
// grappling. Holding someone by the collar (absolute values for these channels, blended over the stance): squared
// up to them, leaning in, both hands at their collar with the elbows down and in. Held by the collar: hands up on
// the forearms holding you, leaning back away from it a little, chin down and eyes on them (the realistic head sits
// tipped back at rest: less than this and the held one stares at the sky). (On a realistic body IK then puts the
// hands exactly on the other body; these angles are the arms' starting shape and the whole of it on the plain body.)
const HOLD = {
  hipYr: -0.06, chestY: 0.02, spineX: 0.2, chestX: 0.05, headX: 0.15, headY: 0.13,
  uaLx: -1.15, uaLy: 0, uaLz: -0.05, faLx: -1.3, uaRx: -1.15, uaRy: 0, uaRz: 0.05, faRx: -1.3,
  shLy: -0.1, shRy: 0.1, shLz: 0.04, shRz: -0.04,
};
const HELD = {
  hipYr: -0.1, chestY: 0, spineX: -0.04, chestX: 0, headX: 0.3, headY: 0.1,
  uaLx: -0.85, uaLy: 0, uaLz: -0.25, faLx: -1.8, uaRx: -0.85, uaRy: 0, uaRz: 0.25, faRx: -1.8,
  shLy: -0.05, shRy: 0.05, shLz: 0.08, shRz: -0.08,
};
// grapple moves, keyed like the punches (offsets from HOLD / HELD; a sided one is written going to the right and
// mirrored for the left)
const GRAB_MOVES = {
  // the hands go out to the collar with a lean and a half step in, level at its height - not dipping to the belt on
  // the way (IK finishes the job on a realistic body)
  reach: { dur: 0.34, fL: 0, fR: 0, keys: {
    uaLx: [[0.1, -0.3], [0.24, 0]], uaRx: [[0.1, -0.3], [0.24, 0]], faLx: [[0.1, 0.3], [0.24, 0]], faRx: [[0.1, 0.3], [0.24, 0]],
    spineX: [[0.12, 0.12], [0.24, 0.04], [0.34, 0]], fwd: [[0.12, 0.05], [0.24, 0.02], [0.34, 0]],
  } },
  // ... at nothing: all the way out and back empty
  miss: { dur: 0.5, fL: 0, fR: 0, keys: {
    uaLx: [[0.14, -0.45], [0.3, -0.15]], uaRx: [[0.14, -0.45], [0.3, -0.15]], faLx: [[0.14, 1.0], [0.3, 0.45]], faRx: [[0.14, 1.0], [0.3, 0.45]],
    spineX: [[0.14, 0.2], [0.3, 0.1]], fwd: [[0.14, 0.07], [0.3, 0.03]], heelR: [[0.14, 0.3], [0.3, 0.1]],
  } },
  // a knee: the collar pulled down into it, hips driving forward, up on the toes of the standing foot (the rising
  // leg itself is posed after the planted-feet solve)
  knee: { dur: 0.5, fL: 0, fR: 0, keys: {
    uaLx: [[0.08, 0.1], [0.2, 0.32], [0.28, 0.32]], uaRx: [[0.08, 0.1], [0.2, 0.32], [0.28, 0.32]],
    faLx: [[0.2, -0.25], [0.28, -0.25]], faRx: [[0.2, -0.25], [0.28, -0.25]],
    spineX: [[0.08, 0.08], [0.2, -0.12], [0.28, -0.12]], headX: [[0.2, 0.12], [0.28, 0.12]],
    fwd: [[0.08, -0.02], [0.2, 0.08], [0.28, 0.08]], dip: [[0.08, 0.02], [0.2, -0.03], [0.28, -0.03]], heelL: [[0.2, 0.3], [0.28, 0.3]],
  } },
  // a shove: a little load, then both arms drive out straight through the chest with a step in
  shove: { dur: 0.44, fL: 0, fR: 0, keys: {
    uaLx: [[0.06, 0.12], [0.13, -0.5, 'i'], [0.24, -0.5]], uaRx: [[0.06, 0.12], [0.13, -0.5, 'i'], [0.24, -0.5]],
    faLx: [[0.06, -0.2], [0.13, 1.05, 'i'], [0.24, 1.05]], faRx: [[0.06, -0.2], [0.13, 1.05, 'i'], [0.24, 1.05]],
    uaLz: [[0.13, 0.1], [0.24, 0.1]], uaRz: [[0.13, -0.1], [0.24, -0.1]], shLy: [[0.13, -0.15], [0.24, -0.15]], shRy: [[0.13, 0.15], [0.24, 0.15]],
    spineX: [[0.06, -0.06], [0.13, 0.16], [0.24, 0.16]], headX: [[0.13, -0.05], [0.24, -0.05]],
    fwd: [[0.06, -0.02], [0.13, 0.09], [0.24, 0.09]], dip: [[0.13, 0.02], [0.24, 0.02]], heelR: [[0.13, 0.35], [0.24, 0.35]],
  } },
  // a short uppercut with the free hand, the other keeping hold: the fist drops to load and the hips turn it up
  // through the chin, eyes staying on them (on a realistic body IK carries the fist to the chin; this is the plain
  // body's arm)
  punch: { dur: 0.42, fL: 0, fR: 0, keys: {
    uaRx: [[0.07, 0.45], [0.15, -0.25, 'i'], [0.22, -0.25]], faRx: [[0.07, -0.5], [0.15, 0.15, 'i'], [0.22, 0.15]],
    uaRz: [[0.07, 0.12], [0.15, -0.05], [0.22, -0.05]],
    hipYr: [[0.07, -0.08], [0.15, 0.28], [0.24, 0.28]], chestY: [[0.07, -0.06], [0.15, 0.16], [0.24, 0.16]],
    headY: [[0.07, 0.1], [0.15, -0.3], [0.24, -0.3]],
    spineX: [[0.07, 0.05], [0.15, -0.05], [0.24, -0.05]], dip: [[0.07, 0.03], [0.15, -0.02], [0.24, -0.02]],
    heelR: [[0.07, 0.1], [0.15, 0.35], [0.24, 0.35]],
  } },
  // a headbutt: the head draws back, then the collar is hauled in and the forehead driven through the nose
  headbutt: { dur: 0.5, fL: 0, fR: 0, keys: {
    spineX: [[0.09, -0.14], [0.17, 0.3, 'i'], [0.21, 0.25], [0.32, 0.04]], headX: [[0.09, -0.22], [0.17, 0.45, 'i'], [0.21, 0.38], [0.32, 0.06]],
    uaLx: [[0.09, 0.05], [0.17, 0.25], [0.24, 0.2]], uaRx: [[0.09, 0.05], [0.17, 0.25], [0.24, 0.2]],
    faLx: [[0.17, -0.45], [0.24, -0.35]], faRx: [[0.17, -0.45], [0.24, -0.35]],
    fwd: [[0.09, -0.02], [0.17, 0.08, 'i'], [0.21, 0.06], [0.32, 0]], dip: [[0.09, 0.02], [0.17, -0.02], [0.24, -0.01]],
    heelL: [[0.17, 0.2], [0.24, 0.15]], heelR: [[0.17, 0.25], [0.24, 0.2]],
  } },
  // folded over by a knee: leaning over them, the head pulled down by the collar onto the other knee, driven up
  // high (the leg itself is posed after the planted-feet solve)
  kneeHead: { dur: 0.6, fL: 0, fR: 0, keys: {
    uaLx: [[0.1, 0.35], [0.22, 0.6], [0.3, 0.55]], uaRx: [[0.1, 0.35], [0.22, 0.6], [0.3, 0.55]],
    faLx: [[0.22, -0.2], [0.3, -0.2]], faRx: [[0.22, -0.2], [0.3, -0.2]],
    spineX: [[0.1, 0.25], [0.22, 0.1], [0.3, 0.08]], headX: [[0.1, 0.12], [0.22, 0.22], [0.3, 0.2]],
    fwd: [[0.1, 0.02], [0.22, 0.07], [0.3, 0.07]], dip: [[0.1, 0.02], [0.22, -0.04], [0.3, -0.04]], heelL: [[0.16, 0.35], [0.32, 0.35]],
  } },
  // slammed back into a wall / a car (the holder is carried in behind them): a load, then the whole body drives
  // them back into it, the arms locking out
  slam: { dur: 0.5, fL: 0, fR: 0, keys: {
    spineX: [[0.08, -0.04], [0.2, 0.26, 'i'], [0.3, 0.22]], headX: [[0.2, -0.14], [0.3, -0.12]],
    uaLx: [[0.08, 0.1], [0.2, -0.25, 'i'], [0.3, -0.2]], uaRx: [[0.08, 0.1], [0.2, -0.25, 'i'], [0.3, -0.2]],
    faLx: [[0.08, -0.2], [0.2, 0.45, 'i'], [0.3, 0.4]], faRx: [[0.08, -0.2], [0.2, 0.45, 'i'], [0.3, 0.4]],
    fwd: [[0.08, -0.02], [0.2, 0.1, 'i'], [0.3, 0.09]], dip: [[0.08, 0.02], [0.2, 0.04], [0.3, 0.03]],
    heelR: [[0.2, 0.35], [0.3, 0.3]],
  } },
  // a leg reaped: a step in, the right leg swung through outside theirs and back hard through it (posed after the
  // planted-feet solve) while both hands drive them back and down over it
  trip: { dur: 0.62, fL: 0, fR: 0, keys: {
    fwd: [[0.12, 0.1], [0.3, 0.12], [0.45, 0.05]], dip: [[0.12, 0.03], [0.3, 0.07], [0.45, 0.05]],
    spineX: [[0.12, 0.12], [0.3, 0.36], [0.45, 0.28]], headX: [[0.3, -0.22], [0.45, -0.18]],
    uaLx: [[0.3, -0.15], [0.42, -0.35]], uaRx: [[0.3, -0.15], [0.42, -0.35]], faLx: [[0.3, 0.3], [0.42, 0.75]], faRx: [[0.3, 0.3], [0.42, 0.75]],
    hipYr: [[0.12, 0.1], [0.3, -0.06]], heelL: [[0.12, 0.15], [0.4, 0.2]], spineZ: [[0.15, 0.06], [0.35, 0.06]],
  } },
  // pulled past (to the right; the actor turns the body) and down: hips sink, the chest leads round, both arms
  // haul the collar down and across, eyes going with them
  yank: { dur: 0.6, fL: 0, fR: 0, sided: true, keys: {
    dip: [[0.12, 0.06], [0.3, 0.08], [0.42, 0.05]], spineX: [[0.12, 0.12], [0.3, 0.32], [0.42, 0.2]], headX: [[0.3, -0.15]],
    chestY: [[0.12, -0.15], [0.3, -0.35], [0.42, -0.25]], hipYr: [[0.12, -0.08], [0.3, -0.18]],
    uaLx: [[0.15, 0.3], [0.3, 0.6], [0.42, 0.35]], uaRx: [[0.15, 0.3], [0.3, 0.6], [0.42, 0.35]],
    faLx: [[0.3, 0.25]], faRx: [[0.3, 0.25]], uaLz: [[0.3, -0.25]], uaRz: [[0.3, -0.3]],
    spineZ: [[0.3, -0.12]], headY: [[0.3, -0.25]], heelL: [[0.2, 0.25], [0.42, 0.25]],
  } },
  // a throw to the right (the body itself pivots - the actor turns it): hips sink to load, the chest leads round,
  // leaning away from it; after letting go both arms follow through out the way they went
  throw: { dur: 0.7, fL: 0, fR: 0, sided: true, keys: {
    dip: [[0.16, 0.07], [0.42, 0.05]], spineX: [[0.16, 0.12], [0.42, 0.02]],
    chestY: [[0.16, -0.2], [0.42, -0.4], [0.56, -0.25]], hipYr: [[0.16, -0.08], [0.42, -0.15]],
    spineZ: [[0.16, -0.08], [0.42, -0.18], [0.56, -0.1]], headY: [[0.42, -0.15]],
    uaLx: [[0.42, -0.1], [0.52, -0.45]], faLx: [[0.42, 0], [0.52, 0.7]], uaLz: [[0.42, -0.2], [0.52, -0.45]],
    uaRx: [[0.42, 0.05], [0.52, -0.2]], faRx: [[0.42, 0], [0.52, 0.6]], uaRz: [[0.42, -0.25], [0.52, -0.6]],
    heelL: [[0.3, 0.25], [0.5, 0.25]], heelR: [[0.3, 0.2]],
  } },
  // the grip torn off: the arms knocked apart, rocked back
  broken: { dur: 0.42, fL: 0, fR: 0, keys: {
    uaLz: [[0.1, 0.55], [0.22, 0.4]], uaRz: [[0.1, -0.55], [0.22, -0.4]], uaLx: [[0.1, -0.25]], uaRx: [[0.1, -0.25]],
    faLx: [[0.1, 0.5]], faRx: [[0.1, 0.5]], spineX: [[0.1, -0.16], [0.24, -0.08]], headX: [[0.1, -0.1]], fwd: [[0.1, -0.05], [0.24, -0.03]],
  } },
  // held while being swung round (to the holder's right = the held one's left): hauled along by the collar, the
  // upper body leads and the feet drag, head turned to where it's going
  held_throw: { dur: 0.7, fL: 0, fR: 0, sided: true, keys: {
    spineZ: [[0.3, -0.2], [0.42, -0.25]], spineX: [[0.3, 0.1]], headY: [[0.42, 0.3]], dip: [[0.3, 0.04]],
  } },
  // held while a headbutt comes: hauled in a little by the collar, then the head and chest snap back off it
  held_headbutt: { dur: 0.5, fL: 0, fR: 0, keys: {
    spineX: [[0.1, 0.04], [0.17, 0.04], [0.24, -0.16], [0.36, -0.05]], headX: [[0.17, 0], [0.22, -0.3], [0.34, -0.08]],
    fwd: [[0.1, 0.03], [0.17, 0.03], [0.26, -0.03]],
  } },
  // folded right over and the head pulled down in front of the knee (the hips back, the knees giving), face up to it
  held_kneeHead: { dur: 0.6, fL: 0, fR: 0, keys: {
    spineX: [[0.1, 0.45], [0.2, 0.85], [0.22, 0.85]], headX: [[0.1, -0.05], [0.2, -0.3], [0.22, -0.3]],
    dip: [[0.1, 0.06], [0.2, 0.13], [0.22, 0.13]], fwd: [[0.2, -0.08], [0.22, -0.08]],
  } },
  // driven back into the wall / the car: leaning away as it comes, the back and the head hit it, the knees buckle
  held_slam: { dur: 0.5, fL: 0, fR: 0, keys: {
    spineX: [[0.12, -0.1], [0.2, -0.22], [0.3, -0.1]], headX: [[0.12, 0.05], [0.2, -0.25], [0.3, 0.05]],
    uaLz: [[0.2, 0.3], [0.32, 0.18]], uaRz: [[0.2, -0.3], [0.32, -0.18]], fwd: [[0.2, -0.05], [0.32, -0.03]], dip: [[0.2, 0.05], [0.35, 0.05]],
  } },
  // a leg reaped: driven back over it, the arms flying up for balance
  held_trip: { dur: 0.62, fL: 0, fR: 0, keys: {
    spineX: [[0.15, -0.12], [0.3, -0.35]], headX: [[0.3, 0.25]],
    uaLx: [[0.3, -0.5]], uaRx: [[0.3, -0.5]], uaLz: [[0.3, 0.5]], uaRz: [[0.3, -0.5]], faLx: [[0.3, 0.6]], faRx: [[0.3, 0.6]],
  } },
  // pulled past the holder (to the holder's right = the held one's left) and down: bent over and stumbling, the
  // arms reaching out for the ground, the head up to where it's going
  held_yank: { dur: 0.6, fL: 0, fR: 0, sided: true, keys: {
    spineX: [[0.15, 0.25], [0.3, 0.45]], headX: [[0.3, -0.25]], fwd: [[0.15, 0.06], [0.3, 0.1]], dip: [[0.3, 0.05]],
    uaLx: [[0.3, -0.6]], uaRx: [[0.3, -0.5]], faLx: [[0.3, 0.7]], faRx: [[0.3, 0.7]],
    spineZ: [[0.3, -0.15]], headY: [[0.3, 0.25]],
  } },
  // tearing free: a dip, then both forearms drive up and out through the holder's arms
  tear: { dur: 0.4, fL: 0, fR: 0, keys: {
    uaLx: [[0.07, 0.25], [0.16, -0.75], [0.26, -0.5]], uaRx: [[0.07, 0.25], [0.16, -0.75], [0.26, -0.5]],
    uaLz: [[0.07, -0.15], [0.16, 0.85], [0.26, 0.6]], uaRz: [[0.07, 0.15], [0.16, -0.85], [0.26, -0.6]],
    faLx: [[0.16, 0.9], [0.26, 0.6]], faRx: [[0.16, 0.9], [0.26, 0.6]],
    spineX: [[0.07, 0.18], [0.16, -0.12], [0.26, -0.05]], headX: [[0.16, -0.08]], fwd: [[0.16, -0.05], [0.3, -0.03]],
  } },
};
const _go = { fwd: 0, dip: 0, heelL: 0, heelR: 0, yawL: 0, yawR: 0, shift: 0, spineZ: 0 };
// a move's offsets left <-> right (a throw to the left)
function mirrorMove(O) {
  const sw = (a, b, neg) => { const t = O[a] || 0; O[a] = neg ? -(O[b] || 0) : (O[b] || 0); O[b] = neg ? -t : t; };
  sw('uaLx', 'uaRx'); sw('faLx', 'faRx'); sw('heelL', 'heelR');
  sw('uaLz', 'uaRz', true); sw('uaLy', 'uaRy', true); sw('shLy', 'shRy', true); sw('shLz', 'shRz', true);
  for (const k of ['hipYr', 'chestY', 'spineZ', 'headY', 'shift']) if (O[k]) O[k] = -O[k];
}
// the joints a grappler's hands go to, on the realistic skeleton and on the plain rig
const REAL_JOINT = { head: 'Bip01_Head', neck: 'Bip01_Neck', chest: 'Bip01_Spine2', elbowL: 'Bip01_L_Forearm', wristL: 'Bip01_L_Hand', elbowR: 'Bip01_R_Forearm', wristR: 'Bip01_R_Hand' };
const PROC_JOINT = { head: 'head', neck: 'neck', chest: 'chest', elbowL: 'faL', wristL: 'haL', elbowR: 'faR', wristR: 'haR' };
// how a body ends up lying (one is picked per fall, maybe mirrored, then jittered): on the back the front faces up,
// so limbs at rest lie in the body's plane or a little behind it; face down they lie in it or a little in front
const LIE_BACK = [
  // arms out to the sides, one knee a little up
  { uaLx: 0.12, uaLz: 1.25, faLx: -0.35, uaRx: 0.1, uaRz: -1.05, faRx: -0.55, thL: -0.05, thR: -0.35, thLz: 0.16, thRz: -0.12, knL: 0.12, knR: 0.6, headY: 0.55, headX: -0.05 },
  // one arm up by the head, the other across the belly, a knee up
  { uaLx: 0.08, uaLz: 2.35, faLx: -1.1, uaRx: -0.45, uaRz: -0.3, uaRy: -0.4, faRx: -1.7, thL: -0.02, thR: -0.85, thLz: 0.1, thRz: -0.2, knL: 0.1, knR: 1.55, headY: -0.45, headZ: 0.1 },
  // both arms flung up, legs apart
  { uaLx: 0.1, uaLz: 2.1, faLx: -0.8, uaRx: 0.1, uaRz: -1.9, faRx: -0.6, thL: 0.02, thR: -0.05, thLz: 0.26, thRz: -0.24, knL: 0.08, knR: 0.18, headY: 0.25, headX: -0.15 },
  // half on one side, knees bent over
  { uaLx: -0.25, uaLz: 0.4, faLx: -1.25, uaRx: 0.15, uaRz: -0.7, faRx: -0.4, thL: -0.65, thR: -0.45, thLz: -0.05, thRz: -0.25, knL: 1.25, knR: 0.95, hipZ: 0.28, spineZ: 0.12, headY: -0.6 },
];
const LIE_FACE = [
  // arms up by the head, face turned to the side
  { uaLx: 0.05, uaLz: 2.2, faLx: -0.9, uaRx: 0.05, uaRz: -2.05, faRx: -1.1, thL: 0.02, thR: -0.04, thLz: 0.14, thRz: -0.1, knL: 0.15, knR: 0.25, headY: 0.95, headX: -0.2 },
  // one arm along the side, the other bent up, a knee drawn up to the side
  { uaLx: 0.3, uaLz: 0.22, faLx: -0.15, uaRx: 0.05, uaRz: -1.55, faRx: -1.5, thL: 0.05, thR: -0.55, thLz: 0.08, thRz: -0.65, knL: 0.1, knR: 1.35, headY: -0.95, headX: -0.15 },
  // arms along the body, legs straight and apart
  { uaLx: 0.35, uaLz: 0.3, faLx: -0.2, uaRx: 0.32, uaRz: -0.35, faRx: -0.25, thL: 0.03, thR: 0.03, thLz: 0.2, thRz: -0.18, knL: 0.08, knR: 0.12, headY: 0.85, headX: -0.25 },
];
const LIE_KEYS = ['thL', 'thR', 'thLz', 'thRz', 'knL', 'knR', 'uaLx', 'uaLy', 'uaLz', 'faLx', 'uaRx', 'uaRy', 'uaRz', 'faRx', 'spineX', 'spineY', 'spineZ', 'headX', 'headY', 'headZ', 'hipZ'];
// left <-> right (the sideways channels change sign)
function mirrorPose(P) {
  const sw = (a, b, neg) => { const t = P[a]; P[a] = neg ? -P[b] : P[b]; P[b] = neg ? -t : t; };
  sw('thL', 'thR'); sw('knL', 'knR'); sw('uaLx', 'uaRx'); sw('faLx', 'faRx');
  sw('thLz', 'thRz', true); sw('uaLz', 'uaRz', true); sw('uaLy', 'uaRy', true);
  for (const k of ['spineY', 'spineZ', 'headY', 'headZ', 'hipZ']) P[k] = -P[k];
}
const FALL0 = { kind: 'hit', dir: 1, pose: LIE_BACK[0], r1: 0.5, r2: 0.5 };
// Two-bone leg: the angles that put the ankle at P (m, from the hip joint, in the pelvis frame) with the leg turned
// `yaw` about its own axis. The thigh turns pitch (x) * yaw (y) * abduction (z), the knee bends about its x.
// out = [thigh x, thigh z, knee]
function legSolve(px, py, pz, L, yaw, out) {
  const D = Math.min(Math.hypot(px, py, pz), 2 * L * 0.9995);
  const kn = 2 * Math.acos(D / (2 * L));
  const az = -L * Math.sin(kn);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const w = (az - px * sy) / cy;
  const R = Math.hypot(py, pz);
  const p = -Math.acos(clamp(w / Math.max(R, 1e-4), -1, 1)) - Math.atan2(py, pz);
  const v = py * Math.cos(p) + pz * Math.sin(p);
  out[0] = p; out[1] = Math.atan2(px * cy - w * sy, -v); out[2] = kn;
  return out;
}
const _leg = [0, 0, 0];
// reload choreography for the left hand: [from, to, start, end] in reload progress. Targets are gun points
// (fore / magwell / rack; _dn = 12 cm below, _bk = 7 cm back, _in = pushed into the port, _fw = in front) or the
// belt (left hip).
const BELT = { belt: true, v: new THREE.Vector3(0.17, 0.93, 0.07) };
const RL = {
  mag: [['fore', 'magwell', 0, 0.12], ['magwell', 'magwell_dn', 0.12, 0.24], ['magwell_dn', 'belt', 0.24, 0.42], ['belt', 'belt', 0.42, 0.5],
    ['belt', 'magwell_dn', 0.5, 0.66], ['magwell_dn', 'magwell', 0.66, 0.72], ['magwell', 'rack', 0.72, 0.8], ['rack', 'rack_bk', 0.8, 0.88], ['rack_bk', 'fore', 0.88, 1.01]],
  shell: [['fore', 'magwell', 0, 0.1], ['magwell', 'fore', 0.79, 0.84], ['fore', 'fore_bk', 0.84, 0.89], ['fore_bk', 'fore', 0.89, 1.01]],
  rocket: [['fore', 'belt', 0, 0.15], ['belt', 'belt', 0.15, 0.35], ['belt', 'magwell_fw', 0.35, 0.6], ['magwell_fw', 'magwell', 0.6, 0.72], ['magwell', 'fore', 0.72, 1.01]],
};
for (let i = 2; i >= 0; i--) { const t0 = 0.1 + i * 0.23; RL.shell.splice(1, 0, ['magwell', 'belt', t0, t0 + 0.1], ['belt', 'magwell', t0 + 0.1, t0 + 0.2], ['magwell', 'magwell_in', t0 + 0.2, t0 + 0.23]); }
const RL_OFF = { dn: new THREE.Vector3(0, -0.12, 0), bk: new THREE.Vector3(0, 0, -0.07), in: new THREE.Vector3(0, 0.012, 0.035), fw: new THREE.Vector3(0, 0, 0.16) };
const _rlA = new THREE.Vector3(), _rlB = new THREE.Vector3();
// getting up off the ground: limb keys over time (s) - from the back: sit up / crouch, one hand down / stand;
// face down: hands and knees / one foot forward / stand
const GU_STAND = { thL: 0, thR: 0, knL: 0.05, knR: 0.05, sp: 0.04, uaLx: 0.05, uaRx: 0.05, uaLz: 0.1, uaRz: -0.1, faLx: -0.2, faRx: -0.2, hx: 0 };
const GETUP = {
  back: [
    [0, { thL: 0, thR: 0, knL: 0.1, knR: 0.1, sp: -0.05, uaLx: 0.15, uaRx: 0.15, uaLz: 0.45, uaRz: -0.45, faLx: -0.25, faRx: -0.25, hx: 0 }],
    [0.42, { thL: -1.5708, thR: -1.5708, knL: 0.15, knR: 0.15, sp: 0.35, uaLx: 0.55, uaRx: 0.55, uaLz: 0.3, uaRz: -0.3, faLx: -0.15, faRx: -0.15, hx: -0.1 }],
    [0.8, { thL: -2.0, thR: -1.7, knL: 2.3, knR: 2.35, sp: 0.7, uaLx: -0.9, uaRx: -0.9, uaLz: 0.1, uaRz: -0.15, faLx: -1.3, faRx: -0.2, hx: -0.4 }],
    [1.25, GU_STAND],
  ],
  face: [
    [0, { thL: 0, thR: 0, knL: 0.1, knR: 0.1, sp: 0, uaLx: -1.57, uaRx: -1.57, uaLz: 0.25, uaRz: -0.25, faLx: -1.2, faRx: -1.2, hx: -0.3 }],
    [0.48, { thL: 0, thR: 0, knL: 1.55, knR: 1.55, sp: 1.45, uaLx: -1.45, uaRx: -1.45, uaLz: 0.12, uaRz: -0.12, faLx: 0, faRx: 0, hx: -0.75 }],
    [0.84, { thL: -1.55, thR: -0.1, knL: 1.6, knR: 1.85, sp: 0.75, uaLx: -0.6, uaRx: -0.4, uaLz: 0.15, uaRz: -0.15, faLx: -0.9, faRx: -0.5, hx: -0.35 }],
    [1.25, GU_STAND],
  ],
};
const _gu = {};
function getupPose(kind, T) {
  const K = GETUP[kind];
  let i = 1;
  while (i < K.length - 1 && T > K[i][0]) i++;
  const a = K[i - 1], b = K[i], k = smoothstep(a[0], b[0], T);
  for (const c in a[1]) _gu[c] = a[1][c] + (b[1][c] - a[1][c]) * k;
  return _gu;
}
function rlPoint(name, pts, out) {
  if (name === 'belt') return BELT;
  const [base, suf] = name.split('_');
  out.copy(pts[base] || pts.fore || pts.muzzle);
  if (suf) out.add(RL_OFF[suf]);
  return out;
}
// ---------- character instance ----------
export class Humanoid {
  constructor(pal = randomPalette(), scale = 1, variant = null) {
    this.variant = variant || randomVariant();
    if (pal.length < 9) pal = finish(pal.slice(0, 7));
    if (this.variant.top === 'suit') { pal[1] = new THREE.Color('#f2f2ee'); pal[6] = new THREE.Color(pick(['#1c1f26', '#2a2d36', '#3a3226', '#1d2a3d'])); }
    this.gender = this.variant.sex;
    const shared = sharedVariant(this.variant);
    const { bones, list } = createBones(this.variant);
    this.bones = bones;
    this.pal = pal;
    this.mat = humanMaterial(pal);
    const mesh = new THREE.SkinnedMesh(shared.geo, this.mat);
    mesh.add(bones.hips);
    mesh.bind(new THREE.Skeleton(list, shared.inverses.map((m) => m.clone())), new THREE.Matrix4());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.4);
    this.mesh = mesh;
    this.pmesh = mesh;  // procedural body (hidden when a realistic avatar is attached: its bones still drive the pose)
    this.pb = bones;    // procedural bones = animation source
    this.root = new THREE.Group();
    this.root.add(mesh);
    this.root.scale.setScalar(scale);
    this.scale = scale;
    this.baseHipY = shared.hipsY;
    this.s = {
      phase: Math.random() * 6, runW: 0, aimW: 0, sitW: 0, airW: 0, cowerW: 0, downW: 0, swimW: 0, punch: -1, t: Math.random() * 10,
      hit: 0, twoHand: 0, talk: 0, angry: 0, idleStyle: Math.floor(Math.random() * 5), idleT: 4 + Math.random() * 8, actW: 0, act: null, actT: 0,
      downSeed: Math.random(), look: 0, poseW: 0, poseName: null,
      fightW: 0, fightT: 0, combo: 0, punchKind: 'jab', punchT: 0, lastPunchT: 9,
      hrP: 0, hrPv: 0, hrY: 0, hrYv: 0, hitT: 9, flinch: 0, legYaw: 0, back: false,
      rc: 0, rcV: 0, carryW: 0, rlW: 0,
      blockW: 0, bhP: 0, bhV: 0, dodgeKind: null, dodgeT: 0,
      fall: null, fallT: 0, landN: 0, landT: 9, lpP: 0, lpV: 0, apP: 0, apV: 0,
      grabW: 0, heldW: 0, gutP: 0, gutV: 0,
    };
    this.grip = null; // grappling: world points for the hands (realistic body IK), set by the actor each frame
    this.ikL = null; // where the left hand goes on the gun this frame (solved on the realistic skeleton)
    this.gunPose = null; // where the gun itself should be (the right hand is placed to hold it there)
    this.real = null;
    if (PEOPLE.ready) this.attachReal(pickAvatar(this.variant.look, this.variant.sex));
  }

  // realistic avatar (Rocketbox) on top of the procedural rig; attachment points (gun hand, head) move to it
  attachReal(id) {
    const kids = this.real ? this.real.proxy.haR.children.slice() : this.pb.haR.children.slice();
    if (this.real) this.real.dispose();
    this.real = new RealBody(id, this);
    this.root.add(this.real.scene);
    this.pmesh.visible = false;
    this.mesh = this.real.mesh;
    this.mesh.castShadow = this.pmesh.castShadow;
    this.gender = this.real.sex;
    this.bones = { ...this.pb, haR: this.real.proxy.haR, haL: this.real.proxy.haL, head: this.real.proxy.head };
    for (const c of kids) this.real.proxy.haR.add(c);
  }
  // clothing store: realistic avatars come as whole people, so a new outfit is a new avatar
  setLook(id) {
    if (!this.real) return;
    this.variant = { ...this.variant, look: id };
    this.attachReal(id);
  }

  // swap to a new outfit / variant (player customisation)
  rebuild(variant, pal) {
    const shared = sharedVariant(variant);
    const pm = this.pmesh;
    if (pm.skeleton) pm.skeleton.dispose();
    this.variant = variant;
    this.gender = variant.sex;
    const { bones, list } = createBones(variant);
    pm.remove(this.pb.hips);
    const hand = this.real ? [] : this.pb.haR.children.slice();
    this.pb = bones;
    pm.geometry = shared.geo;
    pm.add(bones.hips);
    pm.bind(new THREE.Skeleton(list, shared.inverses.map((m) => m.clone())), new THREE.Matrix4());
    for (const c of hand) bones.haR.add(c);
    this.baseHipY = shared.hipsY;
    if (pal) { for (let i = 0; i < 9; i++) this.pal[i].copy(pal[i]); }
    if (this.real) this.attachReal(variant.look ? pickAvatar(variant.look, variant.sex) : this.real.id);
    else this.bones = bones;
  }

  dispose() {
    if (this.real) this.real.dispose();
    if (this.pmesh.skeleton) this.pmesh.skeleton.dispose();
    this.mat.dispose();
  }

  setVisible(v) { this.root.visible = v; }
  setHeadVisible(v) { if (this.real) this.real.setHeadVisible(v); else this.bones.head.scale.setScalar(v ? 1 : 0.0001); }
  // fists: each call throws the next punch of a jab - cross - hook - uppercut combination (back to the jab after a
  // pause) and returns the delay until the fist lands (s), so the hit can be applied at the moment of impact.
  // `force` throws that punch instead, outside the combination (a counter)
  punch(force) {
    const s = this.s;
    if (s.punch >= 0 && s.punchT < MOVES[s.punchKind].hit + 0.05) return -1; // the previous one is still landing
    if (s.punch >= 0) s.pp = { kind: s.punchKind, t: s.punchT }; // it keeps coming back while the next goes out
    if (force && MOVES[force]) s.punchKind = force;
    else { s.combo = s.lastPunchT > 1.1 ? 0 : (s.combo + 1) % COMBO.length; s.punchKind = COMBO[s.combo]; }
    s.punch = 0; s.punchT = 0; s.lastPunchT = 0; s.fightT = 2.2;
    return MOVES[s.punchKind].hit;
  }
  // a slip ('slipL' / 'slipR') or a sway back ('sway'); returns how long it lasts (s)
  dodge(kind) {
    const s = this.s, D = DODGE[kind] || DODGE.sway;
    s.dodgeKind = DODGE[kind] ? kind : 'sway'; s.dodgeT = 0; s.fightT = Math.max(s.fightT, 1.6);
    return D.dur;
  }
  // a blow taken on the raised arms knocks them back into the face (a stiff spring)
  blockHit(pow = 1) { this.s.bhV += pow * 7; }
  // a knee in the stomach: winded, the body folds over it (a soft spring - down fast, up over half a second)
  gutHit(pow = 1) { this.s.gutV += pow * 9.5; }
  // where a joint is in the world (a grappler's hands go to another body's collar / forearms)
  jointWorld(name, out) {
    const b = this.real ? this.real.byName[REAL_JOINT[name]] : this.pb[PROC_JOINT[name]];
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }
  // a fall begins (kind: 'hit' a topple, 'ko' a limp collapse, 'air' thrown, 'spin' turned round, 'limp' dead):
  // how the limbs react on the way down and how the body ends up lying are picked fresh every time
  beginFall(kind = 'hit', dir = 1) {
    const s = this.s, r = Math.random;
    const set = dir > 0 ? LIE_BACK : LIE_FACE, base = set[Math.floor(r() * set.length)];
    const P = {};
    for (const k of LIE_KEYS) P[k] = base[k] || 0;
    if (r() < 0.5) mirrorPose(P);
    for (const k of LIE_KEYS) P[k] += (r() - 0.5) * (k[0] === 'u' || k[0] === 'f' ? 0.26 : k[0] === 'h' ? 0.3 : 0.14);
    P.ftL = (dir > 0 ? 0.3 : 0.85) + r() * 0.3; P.ftR = (dir > 0 ? 0.3 : 0.85) + r() * 0.3;
    s.fall = { kind, dir, pose: P, r1: r(), r2: r() };
    s.fallT = 0; s.landN = 0; s.landT = 9;
  }
  // the body hit the ground (k 0..1): the head and limbs carry on into it and bounce back
  landImpact(k = 1) {
    const s = this.s;
    s.lpV += 10 * k; s.apV += 8 * k; s.landN++; s.landT = 0;
  }
  // side: which way the blow turns the head (+ to the character's left), pow: how hard (1 = solid punch)
  // the blow is an impulse into a stiff, damped spring (neck and spine): a quick snap, a small rebound, settled
  // in under half a second - straights throw the head back, hooks turn it round
  hitReact(side = 0, pow = 1) {
    const s = this.s;
    // a second call for the same blow (damage() reacts generically, then the punch says how it landed) replaces
    // the first instead of doubling it
    if (s.hitT === 0) { s.hrPv -= s.impP || 0; s.hrYv -= s.impY || 0; }
    s.impP = pow * 9.5 * (1 - Math.min(0.55, Math.abs(side) * 0.5)); s.impY = side * pow * 12;
    s.hrPv += s.impP; s.hrYv += s.impY;
    s.hit = Math.max(s.hit, Math.min(1, pow)); s.hitSide = side; s.hitT = 0;
  }
  // a shot's recoil: an impulse into a stiff spring (muzzle climb, shoulder pushed back, settles in a beat)
  kick(power) { this.s.rcV += power * 30; }
  talk(sec, angry = false) { this.s.talk = sec; this.s.angry = angry ? sec : 0; }
  // one-shot actions: 'reach' | 'yank' | 'pulled' | 'enter' | 'rob' | 'handsup'
  action(name, dur = 1) { this.s.act = name; this.s.actT = 0; this.s.actDur = dur; }

  animate(dt, Pm) {
    const s = this.s, b = this.pb;
    s.t += dt;
    const fem = this.gender === 'f';
    const spd = Pm.speed || 0;
    s.runW = damp(s.runW, clamp((spd - 2.2) / 3.2, 0, 1), 6, dt);
    s.aimW = damp(s.aimW, Pm.aim ? 1 : 0, 16, dt);
    s.twoHand = damp(s.twoHand, Pm.twoHand ? 1 : 0, 12, dt);
    // first person (the player's own eyes are the camera): the fists are held where those eyes can see them, and
    // the head and upper spine bend with the view, so looking down brings the eyes out over the chest
    s.fpW = damp(s.fpW || 0, Pm.fp ? 1 : 0, 10, dt);
    s.fpLook = damp(s.fpLook || 0, Pm.fp ? clamp(-(Pm.aimPitch || 0), -0.7, 1.1) * 0.35 : 0, 12, dt);
    s.sitW = damp(s.sitW, Pm.sit ? 1 : 0, 9, dt);
    s.airW = damp(s.airW, Pm.grounded === false ? 1 : 0, 9, dt);
    s.cowerW = damp(s.cowerW, Pm.cower ? 1 : 0, 8, dt);
    s.downW = damp(s.downW, Pm.down ? 1 : 0, 7, dt);
    s.swimW = damp(s.swimW, Pm.swim ? 1 : 0, 6, dt);
    s.hit = Math.max(0, s.hit - dt * 4);
    s.talk = Math.max(0, s.talk - dt);
    s.angry = Math.max(0, s.angry - dt);
    if (s.act) { s.actT += dt / (s.actDur || 1); if (s.actT >= 1) s.act = null; }
    s.actW = damp(s.actW, s.act ? 1 : 0, 14, dt);
    const cyc = lerp(fem ? 1.32 : 1.46, 2.6, s.runW) * (Pm.sprint ? 1.12 : 1);
    const move = clamp(spd / 1.1, 0, 1) * (1 - s.airW) * (1 - s.sitW) * (1 - s.downW);
    // legs follow the direction of travel when the body faces elsewhere (aiming, squaring up, rocked back by a
    // blow): up to ~75 degrees round the hips turn toward it, beyond that the walk runs backwards
    let legT = 0, back = false;
    if (Pm.moveYaw !== undefined && spd > 0.3) {
      let a = wrapAngle(Pm.moveYaw);
      back = Math.abs(a) > (s.back ? 1.75 : 2.0);
      if (back) a = wrapAngle(a + Math.PI);
      legT = clamp(a * smoothstep(0.25, 0.6, Math.abs(a)), -1.3, 1.3);
    }
    s.back = back;
    s.legYaw = damp(s.legYaw, legT, 9, dt);
    s.phase += (dt * spd / cyc) * Math.PI * 2 * (move > 0.01 ? 1 : 0) * (back ? -1 : 1);
    const ph = s.phase, sw = Math.sin(ph), cw = Math.cos(ph);
    const run = s.runW;

    // ---- locomotion ----
    const legA = lerp(0.4, 0.88, run) * move;
    const knA = lerp(0.6, 1.6, run) * move;
    let thL = -sw * legA, thR = sw * legA;
    let knL = Math.max(0, cw) * knA + 0.05 + Math.max(0, -cw) * 0.12 * move;
    let knR = Math.max(0, -cw) * knA + 0.05 + Math.max(0, cw) * 0.12 * move;
    let ftL = -(thL + knL) * 0.4 + Math.max(0, sw) * 0.25 * move, ftR = -(thR + knR) * 0.4 + Math.max(0, -sw) * 0.25 * move;
    let thLz = fem ? -0.02 : 0.03, thRz = fem ? 0.02 : -0.03;
    const armA = lerp(0.3, 0.95, run) * move;
    let uaLx = sw * armA + 0.05, uaRx = -sw * armA + 0.05;
    let uaLy = 0, uaRy = 0; // upper-arm twist (only hooks use it)
    let shLy = 0, shRy = 0, shLz = 0, shRz = 0; // shoulder girdle: y = forward / back, z = shrug
    let uaLz = (fem ? 0.06 : 0.1) + run * 0.08, uaRz = -(fem ? 0.06 : 0.1) - run * 0.08;
    let faLx = -0.2 - lerp(0.12, 1.35, run) * move - Math.max(0, -sw) * 0.25 * move;
    let faRx = -0.2 - lerp(0.12, 1.35, run) * move - Math.max(0, sw) * 0.25 * move;
    let hipX = 0, hipYr = sw * 0.12 * move, hipZ = cw * (fem ? 0.09 : 0.045) * move;
    let spineX = 0.04 + 0.18 * run * move + (Pm.sprint ? 0.08 : 0), spineY = -sw * 0.06 * move, spineZ = -hipZ * 0.6;
    let chestX = 0, chestY = -sw * 0.1 * move;
    let headX = -spineX * 0.7, headY = -hipYr - spineY - chestY, headZ = 0;
    let hipY = this.baseHipY - Math.abs(cw) * 0.035 * move + (1 - move) * Math.sin(s.t * 1.9) * 0.004;
    let hipShift = 0;

    // ---- idle styles ----
    const idle = (1 - move) * (1 - s.sitW) * (1 - s.downW) * (1 - s.cowerW) * (1 - s.aimW) * (1 - s.airW);
    if (idle > 0.01) {
      s.idleT -= dt;
      if (s.idleT <= 0) { s.idleT = 5 + Math.random() * 10; s.idleStyle = Math.floor(Math.random() * 5); }
      const w = idle * (Pm.idleStyle !== undefined ? 1 : 1);
      const st = Pm.idleStyle !== undefined ? Pm.idleStyle : s.idleStyle;
      hipShift = Math.sin(s.t * 0.5) * 0.02 * w;
      hipZ += Math.sin(s.t * 0.5) * 0.05 * w;
      chestX += Math.sin(s.t * 1.7) * 0.015 * w;
      if (st === 1) { // phone call
        uaRx = lerp(uaRx, -0.55, w); uaRz = lerp(uaRz, -0.75, w); faRx = lerp(faRx, -2.35, w);
        headZ = lerp(headZ, 0.12, w); headY += Math.sin(s.t * 0.7) * 0.15 * w;
      } else if (st === 2) { // arms crossed
        uaLx = lerp(uaLx, -0.45, w); uaRx = lerp(uaRx, -0.45, w); uaLz = lerp(uaLz, -0.1, w); uaRz = lerp(uaRz, 0.1, w);
        faLx = lerp(faLx, -2.0, w); faRx = lerp(faRx, -2.0, w);
      } else if (st === 3) { // hands on hips
        uaLz = lerp(uaLz, 0.65, w); uaRz = lerp(uaRz, -0.65, w); uaLx = lerp(uaLx, 0.2, w); uaRx = lerp(uaRx, 0.2, w);
        faLx = lerp(faLx, -1.3, w); faRx = lerp(faRx, -1.3, w);
      } else if (st === 4) { // look around
        headY += Math.sin(s.t * 0.9) * 0.6 * w; chestY += Math.sin(s.t * 0.9) * 0.12 * w;
      }
    }
    // ---- talking / angry gestures ----
    if (s.talk > 0 && s.downW < 0.5 && s.sitW < 0.5) {
      const w = Math.min(1, s.talk * 2), k = s.t * (s.angry > 0 ? 9 : 5);
      headX += Math.sin(k * 0.8) * 0.06 * w;
      if (s.angry > 0) {
        uaLx = lerp(uaLx, -0.9 + Math.sin(k) * 0.25, w); uaRx = lerp(uaRx, -0.9 + Math.sin(k + 1.4) * 0.25, w);
        uaLz = lerp(uaLz, 0.45, w); uaRz = lerp(uaRz, -0.45, w); faLx = lerp(faLx, -1.0, w); faRx = lerp(faRx, -1.0, w);
        spineX -= 0.08 * w;
      } else {
        uaRx = lerp(uaRx, -0.6 + Math.sin(k) * 0.2, w); faRx = lerp(faRx, -1.2 + Math.sin(k * 1.3) * 0.25, w);
      }
    }
    // ---- in air ----
    if (s.airW > 0.01) {
      const w = s.airW;
      thL = lerp(thL, -0.7, w); thR = lerp(thR, -0.15, w);
      knL = lerp(knL, 1.2, w); knR = lerp(knR, 0.55, w);
      uaLx = lerp(uaLx, -0.5, w); uaRx = lerp(uaRx, -0.3, w);
      uaLz = lerp(uaLz, 0.6, w); uaRz = lerp(uaRz, -0.6, w);
    }
    // ---- swim ----
    if (s.swimW > 0.01) {
      const w = s.swimW, k = Math.sin(s.t * 3.4);
      thL = lerp(thL, -0.4 + k * 0.4, w); thR = lerp(thR, -0.4 - k * 0.4, w);
      knL = lerp(knL, 0.6, w); knR = lerp(knR, 0.6, w);
      uaLx = lerp(uaLx, -0.6, w); uaRx = lerp(uaRx, -0.6, w);
      uaLz = lerp(uaLz, 1.1 + k * 0.3, w); uaRz = lerp(uaRz, -1.1 - k * 0.3, w);
      spineX = lerp(spineX, 0.35, w);
    }
    // ---- aim ----
    const pitch = Pm.aimPitch || 0;
    const gunPts = Pm.gun && Pm.gun.userData && Pm.gun.userData.pts;
    let haRx = 0, haRy = 0; // right wrist: flex (+ = muzzle down) and roll (- = gun canted toward the left hand)
    if (s.aimW > 0.01) {
      const w = s.aimW, th = s.twoHand;
      // (with a gun of known shape even a pistol gets the support hand: a two-handed grip)
      const sup = gunPts && gunPts.fore ? 1 : th;
      uaRx = lerp(uaRx, -Math.PI / 2 - pitch, w); uaRz = lerp(uaRz, 0.05, w); faRx = lerp(faRx, 0, w);
      uaLx = lerp(uaLx, lerp(uaLx, (th > 0.5 ? -1.3 : -1.42) - pitch, sup), w);
      uaLz = lerp(uaLz, lerp(uaLz, th > 0.5 ? -0.62 : -0.5, sup), w);
      faLx = lerp(faLx, lerp(faLx, th > 0.5 ? -0.6 : -0.45, sup), w);
      chestY = lerp(chestY, 0.18 * th, w);
      spineX = lerp(spineX, -pitch * 0.25, w);
      headX = lerp(headX, -pitch * 0.5, w); headY = lerp(headY, -0.18 * th, w);
    }
    // long guns are carried at the low ready, both hands on, muzzle down - not dangled from one hand
    const able = (1 - s.sitW) * (1 - s.swimW) * (1 - s.downW) * (1 - s.cowerW) * (1 - s.airW * 0.5);
    const reloading = Pm.reload !== undefined && Pm.reload >= 0;
    // (first person a handgun is held out in front too, where it can be seen)
    const fpGun = !!(Pm.fp && Pm.gun && Pm.gun.userData.sight);
    s.carryW = damp(s.carryW, gunPts && (Pm.twoHand || fpGun) && !reloading ? 1 : 0, 8, dt);
    const cyW = s.carryW * (1 - s.aimW) * able;
    if (cyW > 0.01) {
      uaRx = lerp(uaRx, -0.42, cyW); uaRz = lerp(uaRz, 0.16, cyW); faRx = lerp(faRx, -1.15, cyW); haRx += 0.5 * cyW;
      uaLx = lerp(uaLx, -0.8, cyW); uaLz = lerp(uaLz, -0.42, cyW); faLx = lerp(faLx, -1.25, cyW);
    }
    // recoil
    {
      const w = 32, z = 0.62, h = Math.min(dt, 1 / 30);
      s.rcV += (-w * w * s.rc - 2 * z * w * s.rcV) * h; s.rc += s.rcV * h;
    }
    const rc = s.rc * Math.max(s.aimW, cyW);
    if (Math.abs(rc) > 1e-4) {
      uaRx -= rc * 0.9; faRx -= rc * 0.2; haRx -= rc * 0.7; shRy -= rc * 0.45; spineX -= rc * 0.2; headX += rc * 0.1;
      uaLx -= rc * 0.6;
    }
    // reload: the gun comes in to the chest, canted toward the left hand, eyes on it; the left hand does the work
    // (placed exactly on the gun / the belt by IK on the realistic skeleton, following the RL choreography)
    const rl = reloading ? Pm.reload : -1;
    const rw = reloading ? smoothstep(0, 0.1, rl) * (1 - smoothstep(0.9, 1, rl)) * able : 0;
    s.rlW = rw;
    if (rw > 0.01) {
      uaRx = lerp(uaRx, -0.6, rw); uaRz = lerp(uaRz, 0.22, rw); uaRy = lerp(uaRy, 0, rw); faRx = lerp(faRx, -1.4, rw);
      haRx = lerp(haRx, 0.12, rw); haRy = lerp(haRy, -0.45, rw);
      uaLx = lerp(uaLx, -0.6, rw); uaLz = lerp(uaLz, -0.3, rw); faLx = lerp(faLx, -1.5, rw);
      headX = lerp(headX, 0.38, rw); headY = lerp(headY, 0.12, rw); spineX = lerp(spineX, 0.08, rw);
    }
    this.ikL = null;
    this.gunPose = null;
    if (gunPts && this.real && able > 0.5) {
      // where the gun should be (aimed / low ready / reload), for the realistic body to put the hands there
      if (Math.max(s.aimW, cyW, rw) > 0.01) this.gunPose = { gun: Pm.gun, aim: s.aimW * (1 - rw), carry: cyW, reload: rw, pitch, long: !!Pm.twoHand, rc: s.rc, fp: fpGun, ads: fpGun && !!Pm.fpAds };
      const seq = rw > 0.01 && RL[Pm.reloadKind];
      if (seq) {
        const sg = seq.find((q) => rl < q[3]) || seq[seq.length - 1];
        const k = smoothstep(sg[2], sg[3], rl);
        const a = rlPoint(sg[0], gunPts, _rlA), bb = rlPoint(sg[1], gunPts, _rlB);
        this.ikL = { gun: Pm.gun, a, b: bb, k, w: rw };
        // (reaching to the belt: the elbow goes back and out, the way an arm does)
        const belt = (a === BELT ? 1 - k : 0) + (bb === BELT ? k : 0);
        if (belt > 0) { uaLx = lerp(uaLx, 0.15, rw * belt); uaLz = lerp(uaLz, 0.3, rw * belt); faLx = lerp(faLx, -0.95, rw * belt); }
      } else {
        const gw = Math.max(s.aimW, cyW);
        if (gw > 0.01 && gunPts.fore) this.ikL = { gun: Pm.gun, a: gunPts.fore, b: gunPts.fore, k: 0, w: gw };
      }
    }
    // ---- fighting: stance + jab / cross / hook / uppercut ----
    s.lastPunchT += dt;
    s.fightT = Math.max(0, s.fightT - dt);
    // grappling (holding / held / tearing free) and the winded fold
    const GP = Pm.grab || null;
    // the grapple move under way - and one the held one was in when they were let go (thrown, tripped, kneed in the
    // face) plays on under the fall rather than snapping off
    if (GP) {
      if (GRAB_MOVES[GP.ph]) { const m = s.gm || (s.gm = {}); m.ph = GP.ph; m.t = GP.t; m.sw = GP.sw; m.role = GP.role; m.on = true; }
      else if (s.gm) s.gm.on = false;
    } else if (s.gm && s.gm.on) { s.gm.t += dt; if (s.gm.t >= GRAB_MOVES[s.gm.ph].dur) s.gm.on = false; }
    s.grabW = damp(s.grabW, GP && GP.role === 'att' ? 1 : 0, GP && GP.role === 'att' ? 16 : 8, dt);
    s.heldW = damp(s.heldW, GP && GP.role === 'vic' ? 1 : 0, GP && GP.role === 'vic' ? 18 : 8, dt);
    { const h = Math.min(dt, 1 / 30); s.gutV += (-49 * s.gutP - 10.5 * s.gutV) * h; s.gutP += s.gutV * h; }
    const fightOn = (s.fightT > 0 || Pm.pose === 'guard' || !!GP) && s.downW < 0.3 && s.sitW < 0.3 && s.swimW < 0.3 && s.cowerW < 0.3 && s.airW < 0.5;
    s.fightW = damp(s.fightW, fightOn ? 1 : 0, s.punch >= 0 ? 16 : 7, dt);
    let hipFwd = 0, thYL = 0, thYR = 0, legW = 0;
    if (s.fightW > 0.01) {
      const w = s.fightW, still = (1 - clamp(spd / 1.4, 0, 1)) * w;
      const V = { uaLx, uaLy, uaLz, faLx, uaRx, uaRy, uaRz, faRx, hipYr, chestY, chestX, spineX, headX, headY, shLy, shRy, shLz, shRz };
      for (const k in STANCE) V[k] = lerp(V[k], STANCE[k], w);
      if (s.fpW > 0.001) for (const k in FP_GUARD) V[k] += FP_GUARD[k] * w * s.fpW;
      // the move under way (and the one before it, fading out underneath), as offsets from the stance
      const O = _mo;
      for (const k in O) O[k] = 0;
      if (s.pp) {
        s.pp.t += dt;
        const f = 1 - smoothstep(0, 0.14, s.punchT);
        if (f <= 0 || s.pp.t >= MOVES[s.pp.kind].dur) s.pp = null;
        else addMove(MOVES[s.pp.kind], s.pp.t, f, O);
      }
      if (s.punch >= 0) {
        const M = MOVES[s.punchKind];
        s.punchT += dt;
        if (s.punchT >= M.dur) s.punch = -1;
        else { s.punch = s.punchT / M.dur; addMove(M, s.punchT, 1, O); }
      }
      // a dodge under way (a counter thrown out of it lets it go over the punch's first beat)
      if (s.dodgeKind) {
        const D = DODGE[s.dodgeKind];
        s.dodgeT += dt;
        if (s.dodgeT >= D.dur) s.dodgeKind = null;
        else addMove(D, s.dodgeT, s.punch >= 0 ? 1 - smoothstep(0, 0.14, s.punchT) : 1, O);
      }
      // eyes on the opponent: the head takes back most of the body's turn and lean
      O.headY -= (O.hipYr + O.chestY) * 0.75;
      O.headX -= O.spineX * 0.8;
      for (const k in V) if (O[k]) V[k] += O[k] * w;
      spineZ += O.spineZ * w; headZ -= O.spineZ * 0.6 * w; hipShift += O.shift * w;
      // grappling: holding someone by the collar / held by them - the pose takes the arms and squares the body up;
      // the move under way (the reach, a blow, a shove or a slam, a throw, the grip torn off / tearing free) goes on top
      if (s.grabW > 0.01 || s.heldW > 0.01) {
        const gw = s.grabW * w, hw = s.heldW * w;
        if (gw > 0.01) for (const k in HOLD) V[k] = lerp(V[k], HOLD[k], gw);
        if (hw > 0.01) for (const k in HELD) V[k] = lerp(V[k], HELD[k], hw);
        const GO = _go;
        for (const k in GO) GO[k] = 0;
        const GM = s.gm && s.gm.on ? s.gm : null, M = GM && GRAB_MOVES[GM.ph];
        if (M && GM.t < M.dur) { addMove(M, GM.t, 1, GO); if (M.sided && GM.sw > 0) mirrorMove(GO); }
        const mw = GM && GM.role === 'att' ? gw : hw;
        for (const k in GO) if (GO[k] && k in V) V[k] += GO[k] * mw;
        O.fwd += GO.fwd * mw; O.dip += GO.dip * mw; O.heelL += GO.heelL * mw; O.heelR += GO.heelR * mw;
        spineZ += GO.spineZ * mw; headZ -= GO.spineZ * 0.5 * mw; hipShift += GO.shift * mw;
        // held: twisting and pulling against the grip
        if (hw > 0.01 && GP && GP.ph === 'held') {
          const st = GP.str || 0, k1 = Math.sin(st * 7.3 + s.downSeed * 5), k2 = Math.sin(st * 4.1 + 1.3);
          V.hipYr += k2 * 0.07 * hw; V.chestY += k1 * 0.1 * hw; V.headY += k1 * 0.08 * hw; V.spineX -= Math.abs(k2) * 0.05 * hw;
        }
      }
      // winded: folded over at the waist, hips back, knees giving, the arms come in to the stomach
      const gp = s.gutP * w;
      if (Math.abs(gp) > 1e-3) {
        V.spineX += gp * 0.95; V.chestX += gp * 0.15; V.headX -= gp * 0.2;
        V.uaLx += gp * 0.5; V.uaRx += gp * 0.5; V.uaLz -= gp * 0.15; V.uaRz += gp * 0.15;
        O.fwd -= gp * 0.08; O.dip += gp * 0.05;
      }
      // blocking: the shell comes up fast; a blow on it knocks the arms back into the face and the head and chest
      // back a little (a stiff spring), and they come straight back
      s.blockW = damp(s.blockW, Pm.block && s.punch < 0 && !s.dodgeKind ? 1 : 0, 18, dt);
      {
        const h = Math.min(dt, 1 / 30);
        s.bhV += (-324 * s.bhP - 16.2 * s.bhV) * h; s.bhP += s.bhV * h;
      }
      if (s.blockW > 0.01 || Math.abs(s.bhP) > 1e-3) {
        const bw = s.blockW * w, bp = s.bhP * w;
        for (const k in BLOCK) V[k] += BLOCK[k] * bw;
        if (s.fpW > 0.001) for (const k in FP_BLOCK) V[k] += FP_BLOCK[k] * bw * s.fpW;
        V.uaLx += bp * 0.3; V.uaRx += bp * 0.3; V.faLx -= bp * 0.15; V.faRx -= bp * 0.15;
        V.headX -= bp * 0.2; V.spineX -= bp * 0.14; O.dip += bp * 0.025;
        O.dip += 0.03 * bw;
      }
      // between punches the weight drifts slowly from foot to foot (no bouncing)
      const drift = Math.sin(s.t * 1.15 + s.downSeed * 6) * still;
      V.hipYr += drift * 0.035;
      ({ uaLx, uaLy, uaLz, faLx, uaRx, uaRy, uaRz, faRx, hipYr, chestY, chestX, spineX, headX, headY, shLy, shRy, shLz, shRz } = V);
      // legs: the feet stay planted where the stance puts them; the hips going forward / down / round and the heels
      // coming up are solved into hip, knee and ankle angles (the pivoting foot turns with the hips)
      legW = still;
      if (still > 0.01) {
        hipFwd += (O.fwd + drift * 0.012) * still;
        hipY -= (FEET.drop + O.dip) * still;
        const L = (this.baseHipY - 0.1) / 2, hx = this.gender === 'f' ? 0.098 : 0.1;
        const c = Math.cos(hipYr), sn = Math.sin(hipYr);
        for (let i = 0; i < 2; i++) {
          const F = i ? FEET.R : FEET.L, heel = F[2] + (i ? O.heelR : O.heelL);
          const yaw = F[3] + (i ? O.yawR : O.yawL) - hipYr;
          const rx = F[0] - hipShift, rz = F[1] - hipFwd;
          const px = rx * c - rz * sn - (i ? -hx : hx), pz = rx * sn + rz * c;
          const py = 0.06 + 0.13 * Math.sin(Math.max(0, heel)) - (hipY - 0.04);
          const [p, a, kn] = legSolve(px, py, pz, L, yaw, _leg);
          const ft = heel - p - kn;
          if (i) { thR = lerp(thR, p, still); thRz = lerp(thRz, a, still); knR = lerp(knR, kn, still); ftR = lerp(ftR, ft, still); thYR = yaw; }
          else { thL = lerp(thL, p, still); thLz = lerp(thLz, a, still); knL = lerp(knL, kn, still); ftL = lerp(ftL, ft, still); thYL = yaw; }
        }
      }
      // a knee from the hold: the rear leg drives up into them, thigh level, shin hanging, toes pointed (into the
      // face of someone folded over: higher, the thigh past level)
      if (GP && GP.role === 'att' && (GP.ph === 'knee' || GP.ph === 'kneeHead')) {
        const hi = GP.ph === 'kneeHead', t = GP.t, T = hi ? 0.22 : 0.2, E = hi ? 0.6 : 0.5;
        const kk = (t < T ? smoothstep(0.02, T, t) : 1 - smoothstep(T + 0.08, E, t)) * w * s.grabW;
        if (kk > 0.001) { thR = lerp(thR, hi ? -2.25 : -1.45, kk); knR = lerp(knR, hi ? 2.0 : 1.75, kk); ftR = lerp(ftR, 0.5, kk); thRz = lerp(thRz, -0.04, kk); thYR *= 1 - kk; }
      } else if (GP && GP.role === 'att' && GP.ph === 'trip') {
        // the reap: the right leg swung through outside theirs, knee soft, then back hard through it, straight,
        // toes pointed
        const t = GP.t, kk = (t < 0.1 ? smoothstep(0.02, 0.1, t) : 1 - smoothstep(0.4, 0.6, t)) * w * s.grabW, b = smoothstep(0.16, 0.3, t);
        if (kk > 0.001) { thR = lerp(thR, lerp(-0.5, 0.6, b), kk); knR = lerp(knR, lerp(0.35, 0.08, b), kk); ftR = lerp(ftR, 0.45, kk); thRz = lerp(thRz, lerp(-0.22, -0.1, b), kk); thYR *= 1 - kk; }
      }
    } else if (s.punch >= 0) s.punch = -1;
    // ---- sit (driving) ----
    if (s.sitW > 0.01) {
      const w = s.sitW, st = Pm.steer || 0;
      thL = lerp(thL, -1.52, w); thR = lerp(thR, -1.5, w);
      knL = lerp(knL, 0.62, w); knR = lerp(knR, 0.66, w);
      ftL = lerp(ftL, -0.45, w); ftR = lerp(ftR, -0.45, w);
      thLz = lerp(thLz, 0.06, w); thRz = lerp(thRz, -0.06, w);
      uaLx = lerp(uaLx, -1.0 + st * 0.18, w); uaRx = lerp(uaRx, -1.0 - st * 0.18, w);
      faLx = lerp(faLx, -0.6, w); faRx = lerp(faRx, -0.6, w);
      uaLz = lerp(uaLz, 0.14, w); uaRz = lerp(uaRz, -0.14, w);
      spineX = lerp(spineX, -0.2, w); headX = lerp(headX, 0.12, w);
      hipY = lerp(hipY, 0.5, w); hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, 0, w);
    }
    // ---- astride a jet ski: knees out round the seat, feet back on the footwells, leaning in over the bars ----
    if (s.sitW > 0.01 && Pm.straddle) {
      const w = s.sitW;
      thL = lerp(thL, -1.25, w); thR = lerp(thR, -1.22, w);
      knL = lerp(knL, 1.95, w); knR = lerp(knR, 1.9, w);
      ftL = lerp(ftL, -0.25, w); ftR = lerp(ftR, -0.25, w);
      thLz = lerp(thLz, 0.3, w); thRz = lerp(thRz, -0.3, w);
      spineX = lerp(spineX, 0.22, w); headX = lerp(headX, 0.06, w);
    }
    // ---- sitting on a bench / passenger seat: hands rest on the thighs ----
    if (s.sitW > 0.01 && Pm.bench) {
      const w = s.sitW;
      // (the upper arms turned in so the palms lie on the thighs; the chin level, not up at the sky)
      uaLx = lerp(uaLx, -0.42, w); uaRx = lerp(uaRx, -0.42, w); faLx = lerp(faLx, -0.8, w); faRx = lerp(faRx, -0.8, w);
      uaLy = lerp(uaLy, -0.5, w); uaRy = lerp(uaRy, 0.5, w);
      uaLz = lerp(uaLz, 0.1, w); uaRz = lerp(uaRz, -0.1, w); spineX = lerp(spineX, -0.06, w); headX = lerp(headX, 0.35, w);
      if (Pm.chair) { knL = lerp(knL, 1.5, w); knR = lerp(knR, 1.42, w); ftL = lerp(ftL, 0.02, w); ftR = lerp(ftR, 0.0, w); thLz = lerp(thLz, 0.1, w); thRz = lerp(thRz, -0.1, w); }
    }
    // ---- the kind of seat (the player's, world/seats.js): a stool is perched on, feet up on its ring; a sofa or a
    // booth is leant back in; a barber chair reclines, arms out on its rests; the foot of a bed is sat on upright ----
    if (s.sitW > 0.01 && Pm.seat) {
      const w = s.sitW;
      switch (Pm.seat) {
        case 'stool':
          thL = lerp(thL, -1.22, w); thR = lerp(thR, -1.12, w); knL = lerp(knL, 1.9, w); knR = lerp(knR, 1.62, w);
          ftL = lerp(ftL, 0.38, w); ftR = lerp(ftR, 0.3, w); thLz = lerp(thLz, 0.14, w); thRz = lerp(thRz, -0.14, w);
          break;
        case 'sofa': case 'booth':
          spineX = lerp(spineX, -0.2, w); headX = lerp(headX, 0.5, w); uaLz = lerp(uaLz, 0.2, w); uaRz = lerp(uaRz, -0.2, w);
          thLz = lerp(thLz, 0.16, w); thRz = lerp(thRz, -0.16, w);
          break;
        case 'barber':
          spineX = lerp(spineX, -0.3, w); headX = lerp(headX, 0.55, w);
          uaLx = lerp(uaLx, -0.32, w); uaRx = lerp(uaRx, -0.32, w); faLx = lerp(faLx, -0.75, w); faRx = lerp(faRx, -0.75, w);
          uaLz = lerp(uaLz, 0.34, w); uaRz = lerp(uaRz, -0.34, w); knL = lerp(knL, 1.15, w); knR = lerp(knR, 1.1, w);
          break;
        case 'bed':
          knL = lerp(knL, 1.62, w); knR = lerp(knR, 1.55, w); spineX = lerp(spineX, 0.04, w);
          break;
      }
    }
    // ---- activity poses ----
    if (Pm.pose) s.poseName = Pm.pose;
    s.poseW = damp(s.poseW, Pm.pose ? 1 : 0, 7, dt);
    if (s.poseW > 0.01 && s.poseName) {
      const w = s.poseW, t = s.t;
      switch (s.poseName) {
        case 'kneel': { // crouched over a body, going through the pockets
          const k = Math.sin(t * 9), k2 = Math.sin(t * 6.3 + 1);
          thL = lerp(thL, -1.45, w); knL = lerp(knL, 1.5, w); ftL = lerp(ftL, -0.05, w);
          thR = lerp(thR, -0.05, w); knR = lerp(knR, 1.55, w); ftR = lerp(ftR, 0.35, w);
          thLz = lerp(thLz, 0.12, w); thRz = lerp(thRz, -0.08, w);
          hipY = lerp(hipY, 0.5, w); hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, 0, w);
          spineX = lerp(spineX, 0.62, w); headX = lerp(headX, 0.3, w);
          uaRx = lerp(uaRx, -0.85 + k * 0.16, w); faRx = lerp(faRx, -0.45 + k2 * 0.3, w); uaRz = lerp(uaRz, -0.12, w);
          uaLx = lerp(uaLx, -0.65 + k2 * 0.12, w); faLx = lerp(faLx, -0.55 - k * 0.25, w); uaLz = lerp(uaLz, 0.18, w);
          break;
        }
        case 'cheer': { // arms up, pumping
          const k = Math.abs(Math.sin(t * 6.5));
          uaLx = lerp(uaLx, -2.55 - k * 0.35, w); uaRx = lerp(uaRx, -2.35 + k * 0.25, w);
          uaLz = lerp(uaLz, 0.3, w); uaRz = lerp(uaRz, -0.3, w);
          faLx = lerp(faLx, -0.5 - k * 0.6, w); faRx = lerp(faRx, -0.4 - (1 - k) * 0.4, w);
          hipY += k * 0.02 * w; headX = lerp(headX, -0.12, w);
          break;
        }
        case 'film': { // phone held up in front of the face
          uaLx = lerp(uaLx, -1.15, w); uaRx = lerp(uaRx, -1.15, w); uaLz = lerp(uaLz, -0.32, w); uaRz = lerp(uaRz, 0.32, w);
          faLx = lerp(faLx, -1.35, w); faRx = lerp(faRx, -1.35, w);
          headX = lerp(headX, 0.02, w); chestY += Math.sin(t * 0.8) * 0.08 * w;
          break;
        }
        // ('guard' = the boxing stance, handled with the punches above)
        case 'smoke':
        case 'drink': { // hand to the mouth every few seconds, other hand relaxed
          const ph = (t + (s.downSeed * 5)) % 5.5, c = ph < 1.5 ? Math.sin((ph / 1.5) * Math.PI) : 0;
          uaRx = lerp(uaRx, -0.3 - 0.55 * c, w); faRx = lerp(faRx, -1.55 - 0.85 * c, w); uaRz = lerp(uaRz, -0.32 + 0.22 * c, w);
          uaLz = lerp(uaLz, 0.06, w); faLx = lerp(faLx, -0.5, w); uaLx = lerp(uaLx, 0.05, w);
          headX += c * 0.06 * w;
          break;
        }
        case 'wave': { // waving for a ride
          uaRx = lerp(uaRx, -2.65, w); uaRz = lerp(uaRz, -0.35 + Math.sin(t * 8) * 0.35, w); faRx = lerp(faRx, -0.45, w);
          break;
        }
        case 'dance': {
          const d = Math.sin(t * 7.4), e = Math.sin(t * 3.7);
          hipZ += d * 0.11 * w; hipYr += e * 0.3 * w; hipY -= Math.abs(d) * 0.04 * w;
          uaLx = lerp(uaLx, -1.25 + d * 0.6, w); uaRx = lerp(uaRx, -1.25 - d * 0.6, w); uaLz = lerp(uaLz, 0.55, w); uaRz = lerp(uaRz, -0.55, w);
          faLx = lerp(faLx, -1.55, w); faRx = lerp(faRx, -1.55, w);
          knL = lerp(knL, 0.3 + Math.max(0, d) * 0.4, w); knR = lerp(knR, 0.3 + Math.max(0, -d) * 0.4, w);
          thL = lerp(thL, -0.2 - Math.max(0, d) * 0.3, w); thR = lerp(thR, -0.2 - Math.max(0, -d) * 0.3, w);
          headX += d * 0.1 * w; chestY += e * 0.15 * w;
          break;
        }
        case 'browse': { // looking at a shelf, reaching for something
          const k = Math.sin(t * 0.9);
          uaRx = lerp(uaRx, -0.95 + k * 0.2, w); faRx = lerp(faRx, -0.5, w); uaRz = lerp(uaRz, -0.12, w);
          headX = lerp(headX, 0.22, w); spineX = lerp(spineX, 0.12, w); headY += k * 0.25 * w;
          break;
        }
        case 'type': { // hands on a counter / keyboard
          const k = Math.sin(t * 13), k2 = Math.sin(t * 11 + 2);
          uaLx = lerp(uaLx, -0.55, w); uaRx = lerp(uaRx, -0.55, w); faLx = lerp(faLx, -1.25 + k * 0.06, w); faRx = lerp(faRx, -1.25 + k2 * 0.06, w);
          uaLz = lerp(uaLz, -0.08, w); uaRz = lerp(uaRz, 0.08, w); headX = lerp(headX, 0.25, w); spineX = lerp(spineX, 0.1, w);
          break;
        }
        case 'workout': { // dumbbell curls
          const k = (Math.sin(t * 2.6) + 1) / 2;
          faLx = lerp(faLx, -0.3 - k * 1.9, w); faRx = lerp(faRx, -0.3 - (1 - k) * 1.9, w);
          uaLx = lerp(uaLx, 0.05, w); uaRx = lerp(uaRx, 0.05, w); uaLz = lerp(uaLz, 0.12, w); uaRz = lerp(uaRz, -0.12, w);
          break;
        }
        case 'lean': { // leaning back against a wall, arms crossed, one foot crossed
          uaLx = lerp(uaLx, -0.45, w); uaRx = lerp(uaRx, -0.45, w); uaLz = lerp(uaLz, -0.1, w); uaRz = lerp(uaRz, 0.1, w);
          faLx = lerp(faLx, -2.0, w); faRx = lerp(faRx, -2.0, w);
          thR = lerp(thR, -0.05, w); thRz = lerp(thRz, 0.22, w); knR = lerp(knR, 0.25, w);
          spineX = lerp(spineX, -0.1, w); hipZ += 0.04 * w;
          break;
        }
        case 'point': { // pointing a weapon / finger forward
          uaRx = lerp(uaRx, -1.5, w); faRx = lerp(faRx, -0.05, w); uaRz = lerp(uaRz, 0.05, w);
          break;
        }
      }
    }
    // ---- scripted actions ----
    if (s.actW > 0.01 && s.act) {
      const w = s.actW, t = s.actT;
      if (s.act === 'reach') { // reach for a door handle (right side)
        uaRx = lerp(uaRx, -1.15, w); uaRz = lerp(uaRz, -0.35, w); faRx = lerp(faRx, -0.35, w); chestY = lerp(chestY, -0.3, w); spineX = lerp(spineX, 0.15, w);
      } else if (s.act === 'yank') {
        // car-jack: lean in and take the driver by the collar, haul them out with a step back, then swing them
        // away toward the back of the car (the player's right) and let go
        const reach = smoothstep(0, 0.28, t), pull = smoothstep(0.3, 0.68, t), fling = smoothstep(0.68, 0.9, t);
        const lean = 0.42 * reach - 0.6 * pull + 0.14 * fling;
        spineX = lerp(spineX, lean, w); headX = lerp(headX, -lean * 0.45, w);
        uaLx = lerp(uaLx, -1.45 + 0.85 * pull - 0.25 * fling, w); uaRx = lerp(uaRx, -1.45 + 0.85 * pull - 0.1 * fling, w);
        uaLz = lerp(uaLz, -0.2 + 0.1 * pull + 0.2 * fling, w); uaRz = lerp(uaRz, 0.2 - 0.05 * pull - 0.5 * fling, w);
        faLx = lerp(faLx, -0.3 - 1.4 * pull + 0.95 * fling, w); faRx = lerp(faRx, -0.3 - 1.4 * pull + 1.1 * fling, w);
        shLy = lerp(shLy, -0.22 * reach + 0.3 * pull, w); shRy = lerp(shRy, 0.22 * reach - 0.3 * pull, w);
        chestY = lerp(chestY, -0.35 * pull - 0.45 * fling, w); hipYr = lerp(hipYr, -0.2 * pull - 0.18 * fling, w);
        thL = lerp(thL, -0.35 * reach + 0.25 * pull, w); knL = lerp(knL, 0.08 + 0.32 * reach, w);
        thR = lerp(thR, 0.4 * pull - 0.1 * fling, w); knR = lerp(knR, 0.1 + 0.28 * pull, w);
        hipY -= 0.045 * pull * w;
      } else if (s.act === 'pulled') {
        // hauled out of the driver's seat by the collar: the hands clamp on the attacker's wrists, the body comes
        // up out of the seat leaning into the pull, the feet scrabble out of the footwell - then the fling
        // throws the shoulders back and the arms out
        const grab = smoothstep(0.08, 0.35, t), out = smoothstep(0.3, 0.72, t), thrown = smoothstep(0.72, 0.98, t);
        // (flung: one arm goes out and up for balance, the other drops - not a symmetric T)
        uaLx = lerp(uaLx, -1.2 + 0.2 * thrown, w * grab); uaRx = lerp(uaRx, -1.05 + 0.75 * thrown, w * grab);
        uaLz = lerp(uaLz, -0.12 + 0.75 * thrown, w * grab); uaRz = lerp(uaRz, 0.15 - 0.3 * thrown, w * grab);
        faLx = lerp(faLx, -1.4 + 0.9 * thrown, w * grab); faRx = lerp(faRx, -1.2 + 0.5 * thrown, w * grab);
        spineX = lerp(spineX, 0.3 * out - 0.45 * thrown, w); headX = lerp(headX, -0.22 * out + 0.15 * thrown, w);
        headY += 0.5 * (1 - out) * grab * w; // (looking round at the door before it happens)
        // legs: the seat keeps them while still sitting (they swing out of the door as the body turns to it);
        // once up, a stumbling step
        const lw = w * (1 - s.sitW);
        thL = lerp(thL, -0.45 * out + 0.35 * thrown, lw); knL = lerp(knL, 0.55 * out - 0.25 * thrown, lw);
        thR = lerp(thR, -0.1 * out - 0.25 * thrown, lw); knR = lerp(knR, 0.3 * out, lw);
      } else if (s.act === 'enter') { // duck into the car
        spineX = lerp(spineX, 0.55, w); headX = lerp(headX, 0.2, w);
        thL = lerp(thL, -1.0 * t, w); knL = lerp(knL, 1.1 * t, w);
        uaRx = lerp(uaRx, -0.9, w); faRx = lerp(faRx, -0.4, w);
      } else if (s.act === 'getup') {
        // limbs of the get-up (the actor pitches the body up around its hips): sitting up, the legs turn with the
        // body so they stay flat on the ground; pushing up, the spine bends as the body rises so the back stays level
        const T = t * (s.actDur || 1.25), back = (s.getDir || 1) > 0;
        const GP = getupPose(back ? 'back' : 'face', T);
        thL = lerp(thL, GP.thL, w); thR = lerp(thR, GP.thR, w); knL = lerp(knL, GP.knL, w); knR = lerp(knR, GP.knR, w);
        // feet flat on the ground once the body is upright (pointing up while the legs lie flat)
        const upr = back ? smoothstep(0.42, 0.8, T) : smoothstep(0.3, 0.6, T);
        ftL = lerp(ftL, -(GP.thL + GP.knL) * upr * 0.9, w); ftR = lerp(ftR, -(GP.thR + GP.knR) * upr * 0.9, w);
        thLz = lerp(thLz, 0.08, w); thRz = lerp(thRz, -0.08, w);
        spineX = lerp(spineX, GP.sp, w); headX = lerp(headX, GP.hx, w); chestY = lerp(chestY, 0, w); hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, 0, w);
        uaLx = lerp(uaLx, GP.uaLx, w); uaRx = lerp(uaRx, GP.uaRx, w); uaLz = lerp(uaLz, GP.uaLz, w); uaRz = lerp(uaRz, GP.uaRz, w);
        faLx = lerp(faLx, GP.faLx, w); faRx = lerp(faRx, GP.faRx, w); uaLy = lerp(uaLy, 0, w); uaRy = lerp(uaRy, 0, w);
      } else if (s.act === 'handsup') {
        uaLx = lerp(uaLx, -2.7, w); uaRx = lerp(uaRx, -2.7, w); uaLz = lerp(uaLz, 0.35, w); uaRz = lerp(uaRz, -0.35, w);
        faLx = lerp(faLx, -0.9, w); faRx = lerp(faRx, -0.9, w);
      }
    }
    // ---- cower ----
    if (s.cowerW > 0.01) {
      const w = s.cowerW;
      thL = lerp(thL, -1.75, w); thR = lerp(thR, -1.75, w);
      knL = lerp(knL, 2.3, w); knR = lerp(knR, 2.3, w);
      ftL = lerp(ftL, -0.5, w); ftR = lerp(ftR, -0.5, w);
      uaLx = lerp(uaLx, -2.6, w); uaRx = lerp(uaRx, -2.6, w);
      uaLz = lerp(uaLz, 0.45, w); uaRz = lerp(uaRz, -0.45, w);
      faLx = lerp(faLx, -2.1, w); faRx = lerp(faRx, -2.1, w);
      spineX = lerp(spineX, 0.65, w);
      hipY = lerp(hipY, 0.46, w);
    }
    // ---- falling and lying ----
    // each fall is its own (picked in beginFall): on the way down the limbs do what that kind of fall makes people
    // do - a topple tucks the chin and throws the arms forward, going over forwards the hands reach out to catch it,
    // a knockout goes limp at the knees, a body thrown through the air flails - and it ends up lying its own way.
    // When it hits the ground the head and limbs carry on into it and bounce back: two springs, the limbs a beat
    // behind the trunk, settled in about half a second
    {
      const h = Math.min(dt, 1 / 30);
      s.lpV += (-256 * s.lpP - 10.2 * s.lpV) * h; s.lpP += s.lpV * h;
      s.apV += (-100 * s.apP - 5.6 * s.apV) * h; s.apP += s.apV * h;
    }
    if (s.downW > 0.01) {
      const w = s.downW, F = s.fall || FALL0, P = F.pose, lie = clamp(Pm.lie || 0, 0, 1), dsg = F.dir > 0 ? 1 : -1;
      s.fallT += dt; s.landT += dt;
      thL = lerp(thL, P.thL, w); thR = lerp(thR, P.thR, w); thLz = lerp(thLz, P.thLz, w); thRz = lerp(thRz, P.thRz, w);
      knL = lerp(knL, P.knL, w); knR = lerp(knR, P.knR, w); ftL = lerp(ftL, P.ftL, w); ftR = lerp(ftR, P.ftR, w);
      uaLx = lerp(uaLx, P.uaLx, w); uaLy = lerp(uaLy, P.uaLy, w); uaLz = lerp(uaLz, P.uaLz, w); faLx = lerp(faLx, P.faLx, w);
      uaRx = lerp(uaRx, P.uaRx, w); uaRy = lerp(uaRy, P.uaRy, w); uaRz = lerp(uaRz, P.uaRz, w); faRx = lerp(faRx, P.faRx, w);
      spineX = lerp(spineX, P.spineX, w); spineY = lerp(spineY, P.spineY, w); spineZ = lerp(spineZ, P.spineZ, w);
      headX = lerp(headX, P.headX, w); headY = lerp(headY, P.headY, w); headZ = lerp(headZ, P.headZ, w);
      hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, P.hipZ, w); chestX = lerp(chestX, 0, w); chestY = lerp(chestY, 0, w);
      shLy = lerp(shLy, 0, w); shRy = lerp(shRy, 0, w); shLz = lerp(shLz, 0, w); shRz = lerp(shRz, 0, w);
      // on the way down (gone once it has landed)
      const g = (1 - smoothstep(0.72, 1, lie)) * w * (s.landN ? Math.max(0, 1 - s.landT * 4) : 1);
      if (g > 0.01) {
        const mid = Math.sin(lie * Math.PI); // (most bent half way over)
        if (F.kind === 'ko' || F.kind === 'limp') {
          // out cold: the knees go first, the arms hang, the head lolls - no reaching out
          knL = lerp(knL, 1.35, g); knR = lerp(knR, 1.1, g); thL = lerp(thL, -0.75, g); thR = lerp(thR, -0.6, g);
          uaLx = lerp(uaLx, 0.05, g); uaRx = lerp(uaRx, 0.1, g); uaLz = lerp(uaLz, 0.2, g); uaRz = lerp(uaRz, -0.15, g);
          faLx = lerp(faLx, -0.35, g); faRx = lerp(faRx, -0.3, g); uaLy = lerp(uaLy, 0, g); uaRy = lerp(uaRy, 0, g);
          headX = lerp(headX, F.r1 < 0.5 ? 0.55 : -0.35, g); headY = lerp(headY, (F.r2 - 0.5) * 0.9, g); spineX = lerp(spineX, 0.25 * dsg, g);
        } else if (F.kind === 'air') {
          // thrown: arms and legs flail
          const t = s.fallT;
          uaLx = lerp(uaLx, -0.9 + Math.sin(t * 9) * 0.7, g); uaRx = lerp(uaRx, -0.7 + Math.sin(t * 9 + 2.1) * 0.7, g);
          uaLz = lerp(uaLz, 1.1, g); uaRz = lerp(uaRz, -1.0, g); faLx = lerp(faLx, -0.6, g); faRx = lerp(faRx, -0.7, g);
          thL = lerp(thL, -0.35 + Math.sin(t * 8 + 1) * 0.45, g); thR = lerp(thR, -0.15 + Math.sin(t * 8 + 3.3) * 0.45, g);
          knL = lerp(knL, 0.7, g); knR = lerp(knR, 0.5, g); headX = lerp(headX, -0.25, g);
        } else if (dsg > 0) {
          // toppling backwards: chin tucked, back rounded, arms thrown forward, knees giving
          knL = lerp(knL, 0.25 + 0.75 * mid, g); knR = lerp(knR, 0.2 + 0.6 * mid, g); thL = lerp(thL, -0.15 - 0.4 * mid, g); thR = lerp(thR, -0.1 - 0.3 * mid, g);
          uaLx = lerp(uaLx, -1.0, g); uaRx = lerp(uaRx, -0.85, g); uaLz = lerp(uaLz, F.kind === 'spin' ? 1.4 : 0.75, g); uaRz = lerp(uaRz, F.kind === 'spin' ? -1.3 : -0.7, g);
          faLx = lerp(faLx, -0.7, g); faRx = lerp(faRx, -0.6, g); uaLy = lerp(uaLy, 0, g); uaRy = lerp(uaRy, 0, g);
          headX = lerp(headX, 0.45, g); spineX = lerp(spineX, 0.35, g);
        } else {
          // going over forwards: the hands reach out to catch it, the head comes up
          knL = lerp(knL, 0.2 + 0.5 * mid, g); knR = lerp(knR, 0.15 + 0.4 * mid, g); thL = lerp(thL, -0.1 - 0.25 * mid, g); thR = lerp(thR, -0.05 - 0.2 * mid, g);
          uaLx = lerp(uaLx, -1.45, g); uaRx = lerp(uaRx, -1.35, g); uaLz = lerp(uaLz, F.kind === 'spin' ? 1.1 : 0.35, g); uaRz = lerp(uaRz, F.kind === 'spin' ? -1.0 : -0.35, g);
          faLx = lerp(faLx, -0.3, g); faRx = lerp(faRx, -0.25, g); uaLy = lerp(uaLy, 0, g); uaRy = lerp(uaRy, 0, g);
          headX = lerp(headX, -0.35, g); spineX = lerp(spineX, -0.15, g);
        }
      }
      // legs folding on the way down (knees buckling) bring the hips down with them, so the feet stay on the ground
      // the body goes over on instead of tucking up under it in the air (lying, the poses have their own legs)
      {
        const L = (this.baseHipY - 0.1) / 2;
        const fold = L * (2 - Math.cos(thL) - Math.cos(thL + knL) + 2 - Math.cos(thR) - Math.cos(thR + knR)) / 2;
        hipY -= fold * (1 - smoothstep(0.55, 1, lie)) * w;
      }
      // landing: the head knocks back against the ground, the arms and legs bounce off it
      const lp = s.lpP * w, ap = s.apP * w;
      headX -= lp * 0.5 * dsg; spineX -= lp * 0.12 * dsg; chestX -= lp * 0.08 * dsg;
      uaLx += ap * 0.55 * dsg; uaRx += ap * 0.5 * dsg; uaLz += ap * 0.3; uaRz -= ap * 0.3; faLx -= ap * 0.2; faRx -= ap * 0.2;
      thL += ap * 0.32 * dsg; thR += ap * 0.28 * dsg; knL += Math.abs(ap) * 0.25; knR += Math.abs(ap) * 0.2;
    }
    // taking a hit: the spring carries the head (and some of the chest) back / round and lets it rebound, the knees
    // give a little, and a beat later the hands come up to cover the face
    s.hitT += dt;
    {
      const w = 15, z = 0.5, h = Math.min(dt, 1 / 30);
      s.hrPv += (-w * w * s.hrP - 2 * z * w * s.hrPv) * h; s.hrP += s.hrPv * h;
      s.hrYv += (-w * w * s.hrY - 2 * z * w * s.hrYv) * h; s.hrY += s.hrYv * h;
      // (a burst of hits can't fold the neck past what a neck does)
      s.hrP = clamp(s.hrP, -0.35, 0.6); s.hrY = clamp(s.hrY, -0.75, 0.75);
    }
    const upright = (1 - s.downW) * (1 - s.cowerW);
    if (!this.real && upright > 0.01 && Math.abs(s.hrP) + Math.abs(s.hrY) > 1e-4) {
      // (a realistic avatar gets the same spring on its own spine and neck, so it works on top of motion capture)
      headX -= s.hrP * upright; spineX -= s.hrP * 0.35 * upright; chestX -= s.hrP * 0.2 * upright;
      headY += s.hrY * upright; chestY += s.hrY * 0.45 * upright; spineY += s.hrY * 0.2 * upright;
    }
    if (s.hit > 0) { const k = Math.min(1, s.hit) * upright; knL += 0.16 * k; knR += 0.16 * k; hipY -= 0.018 * k; }
    const ht = s.hitT;
    // (no hands to the face in a grapple: they're on the other one)
    s.flinch = ht < 0.8 ? smoothstep(0, 0.12, ht) * (1 - smoothstep(0.4, 0.8, ht)) * upright * (1 - s.sitW) * (1 - s.aimW) * (1 - Math.max(s.grabW, s.heldW)) : 0;
    if (s.flinch > 0.01) {
      const f = s.flinch * (1 - 0.5 * s.fightW); // (a fighter's guard is already up)
      uaLx = lerp(uaLx, -0.72, f); uaRx = lerp(uaRx, -0.72, f); uaLz = lerp(uaLz, -0.1, f); uaRz = lerp(uaRz, 0.1, f);
      uaLy = lerp(uaLy, 0, f); uaRy = lerp(uaRy, 0, f);
      faLx = lerp(faLx, -2.15, f); faRx = lerp(faRx, -2.15, f);
      headX += 0.08 * f; // chin tucked behind the hands
    }
    // the plain body turns its hips toward the direction of travel here (a realistic avatar does it on its skeleton)
    if (!this.real && Math.abs(s.legYaw) > 1e-3) { hipYr += s.legYaw; spineY -= s.legYaw * 0.55; chestY -= s.legYaw * 0.45; }
    s.look = damp(s.look, clamp(Pm.look || 0, -1.2, 1.2) * (1 - s.downW), 5, dt);
    headY += s.look * 0.72; chestY += s.look * 0.22;
    if (Pm.drunk && s.downW < 0.5) { const k = Math.sin(s.t * 1.25); spineZ += k * 0.12; headZ += Math.sin(s.t * 1.05 + 1) * 0.16; hipZ += k * 0.05; headX += 0.1; }

    // (lab: Pm.dbg adds to any channel, e.g. { spineX: 0.4 })
    if (Pm.dbg) {
      const d = Pm.dbg, a = (k) => d[k] || 0;
      hipX += a('hipX'); hipYr += a('hipYr'); hipZ += a('hipZ'); hipY += a('hipY'); hipFwd += a('hipFwd'); hipShift += a('hipShift');
      spineX += a('spineX'); spineY += a('spineY'); spineZ += a('spineZ'); chestX += a('chestX'); chestY += a('chestY');
      headX += a('headX'); headY += a('headY'); headZ += a('headZ');
      thL += a('thL'); thR += a('thR'); thLz += a('thLz'); thRz += a('thRz'); knL += a('knL'); knR += a('knR'); ftL += a('ftL'); ftR += a('ftR');
      uaLx += a('uaLx'); uaLy += a('uaLy'); uaLz += a('uaLz'); uaRx += a('uaRx'); uaRy += a('uaRy'); uaRz += a('uaRz');
      faLx += a('faLx'); faRx += a('faRx'); shLy += a('shLy'); shRy += a('shRy'); shLz += a('shLz'); shRz += a('shRz');
    }
    // (first person, the plain body: the head and spine follow the view down / up - the realistic one does it on
    // top of its motion capture, in realbody.js)
    if (!this.real && Math.abs(s.fpLook) > 1e-4) { headX += s.fpLook * 0.6; spineX += s.fpLook * 0.25; }
    b.hips.position.y = hipY;
    b.hips.position.x = hipShift;
    b.hips.position.z = hipFwd;
    b.hips.rotation.set(hipX, hipYr, hipZ);
    b.spine.rotation.set(spineX, spineY, spineZ);
    b.chest.rotation.set(chestX, chestY, 0);
    b.head.rotation.set(headX, headY, headZ);
    b.neck.rotation.set(0, 0, -hipZ * 0.3);
    const thY = -(hipYr - (this.real ? 0 : s.legYaw)) * 0.5; // thighs undo half the hip sway, not the turn of travel
    // (squared up, each foot points its own way: planted, or pivoting with the hips)
    b.thL.rotation.set(thL, lerp(thY, thYL, legW), thLz); b.thR.rotation.set(thR, lerp(thY, thYR, legW), thRz);
    b.shinL.rotation.set(knL, 0, 0); b.shinR.rotation.set(knR, 0, 0);
    b.ftL.rotation.set(ftL, 0, 0); b.ftR.rotation.set(ftR, 0, 0);
    b.uaL.rotation.set(uaLx, uaLy, uaLz); b.uaR.rotation.set(uaRx, uaRy, uaRz);
    b.shL.rotation.set(0, shLy, shLz); b.shR.rotation.set(0, shRy, shRz);
    b.faL.rotation.set(faLx, 0, 0); b.faR.rotation.set(faRx, 0, 0);
    b.haR.rotation.set(haRx, haRy, 0);
    if (this.real && this.root.visible) this.real.update(dt, Pm, s, this);
  }
}
// (lab: the stance, feet and moves can be tuned live through G.player.human.constructor.FIGHT)
Humanoid.FIGHT = { STANCE, FEET, MOVES, BLOCK, DODGE, LIE_BACK, LIE_FACE, HOLD, HELD, GRAB_MOVES };
