// Procedural skinned humans. A "variant" (sex, hair, top, bottom, shoes, extras) is built once into a
// shared rigid-skinned geometry; each character gets its own skeleton and 9-colour palette uniforms.
// The animator produces walk / run / sprint cycles with pelvis and shoulder motion, idle styles,
// talking gestures, aiming, punching, driving, car-jacking actions, cowering, swimming and lying down.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atmoMat } from '../engine/shaderlib.js';
import { clamp, damp, lerp } from '../core/math.js';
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
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nflat varying float vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPal[9];\nflat varying float vPart;')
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
    };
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
  punch() { if (this.s.punch < 0) this.s.punch = 0; }
  hitReact() { this.s.hit = 1; }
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
    s.phase += (dt * spd / cyc) * Math.PI * 2 * (move > 0.01 ? 1 : 0);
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
    if (s.aimW > 0.01) {
      const w = s.aimW, th = s.twoHand;
      uaRx = lerp(uaRx, -Math.PI / 2 - pitch, w); uaRz = lerp(uaRz, 0.05, w); faRx = lerp(faRx, 0, w);
      uaLx = lerp(uaLx, lerp(uaLx, -1.3 - pitch, th), w);
      uaLz = lerp(uaLz, lerp(uaLz, -0.62, th), w);
      faLx = lerp(faLx, lerp(faLx, -0.6, th), w);
      chestY = lerp(chestY, 0.18 * th, w);
      spineX = lerp(spineX, -pitch * 0.25, w);
      headX = lerp(headX, -pitch * 0.5, w); headY = lerp(headY, -0.18 * th, w);
    }
    // ---- punch ----
    if (s.punch >= 0) {
      s.punch += dt / 0.32;
      const t = s.punch;
      const k = t < 0.35 ? t / 0.35 : Math.max(0, 1 - (t - 0.35) / 0.65);
      uaRx = lerp(-0.6, -1.58, k); faRx = lerp(-1.7, -0.08, k); uaRz = -0.1;
      chestY = 0.4 * k; hipYr = 0.15 * k;
      uaLx = -1.0; faLx = -1.9; uaLz = 0.2;
      if (s.punch >= 1) s.punch = -1;
    }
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
    // ---- sitting on a bench / passenger seat: hands rest on the thighs ----
    if (s.sitW > 0.01 && Pm.bench) {
      const w = s.sitW;
      uaLx = lerp(uaLx, -0.42, w); uaRx = lerp(uaRx, -0.42, w); faLx = lerp(faLx, -1.05, w); faRx = lerp(faRx, -1.05, w);
      uaLz = lerp(uaLz, 0.1, w); uaRz = lerp(uaRz, -0.1, w); spineX = lerp(spineX, -0.06, w); headX = lerp(headX, 0.05, w);
      if (Pm.chair) { knL = lerp(knL, 1.5, w); knR = lerp(knR, 1.42, w); ftL = lerp(ftL, 0.02, w); ftR = lerp(ftR, 0.0, w); thLz = lerp(thLz, 0.1, w); thRz = lerp(thRz, -0.1, w); }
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
        case 'guard': { // boxing stance with a bounce
          const b2 = Math.sin(t * 5.5);
          uaLx = lerp(uaLx, -1.05, w); uaRx = lerp(uaRx, -0.85, w); uaLz = lerp(uaLz, 0.32, w); uaRz = lerp(uaRz, -0.32, w);
          faLx = lerp(faLx, -2.1, w); faRx = lerp(faRx, -2.25, w);
          if (move < 0.2) { thL = lerp(thL, -0.28, w); thR = lerp(thR, 0.16, w); knL = lerp(knL, 0.38, w); knR = lerp(knR, 0.32, w); }
          spineX = lerp(spineX, 0.14, w); hipYr = lerp(hipYr, 0.22, w); chestY = lerp(chestY, -0.12, w);
          hipY -= (0.05 - b2 * 0.015) * w * (1 - move);
          break;
        }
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
      } else if (s.act === 'yank') { // grab with both hands and pull back
        const k = t < 0.35 ? t / 0.35 : 1;
        uaLx = lerp(uaLx, lerp(-1.4, -0.7, k), w); uaRx = lerp(uaRx, lerp(-1.4, -0.7, k), w);
        uaLz = lerp(uaLz, -0.25, w); uaRz = lerp(uaRz, 0.25, w);
        faLx = lerp(faLx, lerp(-0.3, -1.4, k), w); faRx = lerp(faRx, lerp(-0.3, -1.4, k), w);
        spineX = lerp(spineX, lerp(0.35, -0.3, k), w); chestY = lerp(chestY, lerp(0, 0.5, k), w);
        thL = lerp(thL, -0.35, w); knL = lerp(knL, 0.5, w); thR = lerp(thR, 0.25, w);
      } else if (s.act === 'pulled') { // victim flailing while being dragged
        const k = Math.sin(s.t * 14);
        uaLx = lerp(uaLx, -2.2 + k * 0.4, w); uaRx = lerp(uaRx, -1.6 - k * 0.4, w);
        uaLz = lerp(uaLz, 0.9, w); uaRz = lerp(uaRz, -0.9, w);
        faLx = lerp(faLx, -0.8, w); faRx = lerp(faRx, -1.2, w);
        thL = lerp(thL, -0.9, w); thR = lerp(thR, -0.4, w); knL = lerp(knL, 1.2, w); knR = lerp(knR, 0.6, w);
        spineX = lerp(spineX, -0.35, w); headX = lerp(headX, -0.3, w);
      } else if (s.act === 'enter') { // duck into the car
        spineX = lerp(spineX, 0.55, w); headX = lerp(headX, 0.2, w);
        thL = lerp(thL, -1.0 * t, w); knL = lerp(knL, 1.1 * t, w);
        uaRx = lerp(uaRx, -0.9, w); faRx = lerp(faRx, -0.4, w);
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
    // ---- lying down ----
    if (s.downW > 0.01) {
      const w = s.downW, q = s.downSeed;
      thL = lerp(thL, 0.1 + q * 0.3, w); thR = lerp(thR, -0.2 - q * 0.6, w);
      thLz = lerp(thLz, 0.15, w); thRz = lerp(thRz, -0.2, w);
      knL = lerp(knL, 0.25 + q * 0.4, w); knR = lerp(knR, 0.15 + (1 - q) * 1.1, w);
      uaLx = lerp(uaLx, -0.3 - q, w); uaRx = lerp(uaRx, 0.25, w);
      uaLz = lerp(uaLz, 1.25 + q * 0.4, w); uaRz = lerp(uaRz, -0.9 - (1 - q) * 0.5, w);
      faLx = lerp(faLx, -0.3 - q * 0.8, w); faRx = lerp(faRx, -0.5, w);
      spineX = lerp(spineX, 0, w); headY = lerp(headY, (q - 0.5) * 1.2, w); headX = lerp(headX, 0, w);
      hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, 0, w);
    }
    if (s.hit > 0) { spineX -= s.hit * 0.25; headX -= s.hit * 0.3; }
    s.look = damp(s.look, clamp(Pm.look || 0, -1.2, 1.2) * (1 - s.downW), 5, dt);
    headY += s.look * 0.72; chestY += s.look * 0.22;
    if (Pm.drunk && s.downW < 0.5) { const k = Math.sin(s.t * 1.25); spineZ += k * 0.12; headZ += Math.sin(s.t * 1.05 + 1) * 0.16; hipZ += k * 0.05; headX += 0.1; }

    b.hips.position.y = hipY;
    b.hips.position.x = hipShift;
    b.hips.rotation.set(hipX, hipYr, hipZ);
    b.spine.rotation.set(spineX, spineY, spineZ);
    b.chest.rotation.set(chestX, chestY, 0);
    b.head.rotation.set(headX, headY, headZ);
    b.neck.rotation.set(0, 0, -hipZ * 0.3);
    b.thL.rotation.set(thL, -hipYr * 0.5, thLz); b.thR.rotation.set(thR, -hipYr * 0.5, thRz);
    b.shinL.rotation.set(knL, 0, 0); b.shinR.rotation.set(knR, 0, 0);
    b.ftL.rotation.set(ftL, 0, 0); b.ftR.rotation.set(ftR, 0, 0);
    b.uaL.rotation.set(uaLx, 0, uaLz); b.uaR.rotation.set(uaRx, 0, uaRz);
    b.faL.rotation.set(faLx, 0, 0); b.faR.rotation.set(faRx, 0, 0);
    if (this.real && this.root.visible) this.real.update(dt, Pm, s, this);
  }
}
