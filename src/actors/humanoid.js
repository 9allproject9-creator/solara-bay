// Procedural skinned humans. A "variant" (sex, hair, top, bottom, shoes, extras) is built once into a
// shared rigid-skinned geometry; each character gets its own skeleton and 9-colour palette uniforms.
// The animator produces walk / run / sprint cycles with pelvis and shoulder motion, idle styles,
// talking gestures, aiming, punching, driving, car-jacking actions, cowering, swimming and lying down.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atmoMat } from '../engine/shaderlib.js';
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

// ---------- boxing ----------
// guard stance (procedural rig angles): torso turned so the left shoulder leads, chin tucked behind the fists
// (arm angles: x < 0 swings the upper arm forward / up, z abducts (+ out for the left arm, - out for the right),
//  y twists it; forearm x < 0 bends the elbow)
const GUARD = {
  hipYr: -0.32, chestY: -0.08, spineX: 0.24, headX: -0.1, headY: 0.36,
  // elbows tucked to the ribs, fists in front of the chin (rear fist tighter to the face), shoulders up a touch
  uaLx: -0.55, uaLy: 0, uaLz: -0.22, faLx: -2.45, uaRx: -0.45, uaRy: 0, uaRz: 0.22, faRx: -2.55,
  shLy: 0, shRy: 0, shLz: 0.1, shRz: -0.1,
  thL: -0.24, knL: 0.34, ftL: 0.02, thR: 0.2, knR: 0.4, ftR: -0.18, thLz: 0.05, thRz: -0.07, drop: 0.07,
};
const STANCE_LEGS = new Set(['thL', 'knL', 'ftL', 'thR', 'knR', 'ftR', 'thLz', 'thRz']);
// punch end poses; dur = seconds, hit = fraction of dur when the fist lands (full extension), pre = wind-up.
// Shoulders: sh?y throws the punching shoulder forward (left: -, right: +) and draws the other one back.
const PUNCH = {
  // lead straight: no wind-up, snaps out off the shoulder, rear fist stays on the chin
  // (arm angles are relative to a chest leaning ~0.3 rad into the punch: -1.85 puts the fist level with the chin)
  jab: { dur: 0.26, hit: 0.36, pre: 0, ext: { uaLx: -1.85, uaLz: -0.08, faLx: -0.06, shLy: -0.34, shRy: -0.08, hipYr: -0.46, chestY: -0.3, headY: 0.62, spineX: 0.31, fwd: 0.05 } },
  // rear straight: hips and shoulders turn through, rear heel pivots, weight goes forward
  cross: { dur: 0.34, hit: 0.4, pre: 0.05, ext: { uaRx: -1.85, uaRz: 0.12, faRx: -0.06, shRy: 0.4, shLy: 0.1, hipYr: 0.22, chestY: 0.32, headY: -0.36, spineX: 0.34, ftR: -0.48, knR: 0.55, thR: 0.06, fwd: 0.1 } },
  // lead hook: upper arm level and out to the side, twisted so the 90-degree elbow swings the fist across
  // horizontally (z abducts 90, y twists 45; derived so the elbow hinge ends up vertical); the body turn drives it
  hook: { dur: 0.38, hit: 0.44, pre: 0.12, ext: { uaLx: 0, uaLy: -0.785, uaLz: 1.571, faLx: -1.57, shLy: -0.26, shLz: 0.2, hipYr: -0.7, chestY: -0.38, headY: 0.92, spineX: 0.3, ftL: -0.25, fwd: 0.03 } },
};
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
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
// optional small wind-up, snap out, short hold at full extension, quick return to guard
function punchCurve(t, hit, pre = 0) {
  const a = pre > 0 ? 0.12 : 0.04, hold = 0.07;
  if (t < a) return pre > 0 ? -pre * Math.sin((t / a) * Math.PI) : 0;
  if (t < hit) return easeOut((t - a) / (hit - a));
  if (t < hit + hold) return 1;
  return 1 - easeInOut(Math.min(1, (t - hit - hold) / (1 - hit - hold)));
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
      fightW: 0, fightT: 0, combo: 0, punchKind: 'jab', lastPunchT: 9,
      hrP: 0, hrPv: 0, hrY: 0, hrYv: 0, hitT: 9, flinch: 0, legYaw: 0, back: false,
      rc: 0, rcV: 0, carryW: 0, rlW: 0,
    };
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
  // boxing: each call throws the next punch of a jab - cross - hook combination (back to the jab after a pause)
  // and returns the delay until the fist lands, so the hit can be applied at the moment of impact
  punch() {
    const s = this.s;
    if (s.punch >= 0 && s.punch < 0.55) return -1; // still extending the previous one
    if (s.punch >= 0) s.pp = { kind: s.punchKind, t: s.punch }; // it keeps pulling back while the next goes out
    s.combo = s.lastPunchT > 1.1 ? 0 : (s.combo + 1) % 4;
    s.punchKind = ['jab', 'cross', 'hook', 'cross'][s.combo];
    s.punch = 0; s.lastPunchT = 0; s.fightT = 2.6;
    const K = PUNCH[s.punchKind];
    return K.dur * K.hit;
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
    s.carryW = damp(s.carryW, gunPts && Pm.twoHand && !reloading ? 1 : 0, 8, dt);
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
      if (Math.max(s.aimW, cyW, rw) > 0.01) this.gunPose = { gun: Pm.gun, aim: s.aimW * (1 - rw), carry: cyW, reload: rw, pitch, long: !!Pm.twoHand, rc: s.rc };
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
    // ---- boxing: guard stance + jab / cross / hook ----
    // (orthodox: left side forward; fists at the chin, elbows in; punches drive from the hips and land straight)
    s.lastPunchT += dt;
    s.fightT = Math.max(0, s.fightT - dt);
    const fightOn = (s.fightT > 0 || Pm.pose === 'guard') && s.downW < 0.3 && s.sitW < 0.3 && s.swimW < 0.3 && s.cowerW < 0.3 && s.airW < 0.5;
    s.fightW = damp(s.fightW, fightOn ? 1 : 0, s.punch >= 0 ? 16 : 9, dt);
    let hipFwd = 0;
    if (s.fightW > 0.01) {
      const w = s.fightW, still = (1 - clamp(spd / 1.4, 0, 1)) * w;
      const V = { uaLx, uaLy, uaLz, faLx, uaRx, uaRy, uaRz, faRx, hipYr, chestY, spineX, headX, headY, thL, knL, ftL, thR, knR, ftR, thLz, thRz, shLy, shRy, shLz, shRz };
      for (const k in GUARD) if (k in V) V[k] = lerp(V[k], GUARD[k], STANCE_LEGS.has(k) ? still : w);
      // a slight, slow rhythm in the knees while standing in guard (not a dance)
      const bob = (Math.sin(s.t * 4.2) * 0.5 + 0.5) * still;
      V.knL += bob * 0.035; V.knR += bob * 0.035;
      hipY -= (GUARD.drop + bob * 0.01) * still;
      // the punch in flight (plus the previous one still pulling back, so nothing snaps)
      const throwP = (kind, prog) => {
        const K = PUNCH[kind], c = punchCurve(Math.min(1, prog), K.hit, K.pre) * w;
        for (const k in K.ext) {
          if (k === 'fwd') { hipFwd += K.ext.fwd * c; continue; }
          V[k] += (K.ext[k] - V[k]) * c;
        }
      };
      if (s.pp && s.pp.t < 1) { s.pp.t += dt / PUNCH[s.pp.kind].dur; throwP(s.pp.kind, s.pp.t); }
      if (s.punch >= 0) {
        s.punch += dt / PUNCH[s.punchKind].dur;
        throwP(s.punchKind, s.punch);
        if (s.punch >= 1) s.punch = -1;
      }
      ({ uaLx, uaLy, uaLz, faLx, uaRx, uaRy, uaRz, faRx, hipYr, chestY, spineX, headX, headY, thL, knL, ftL, thR, knR, ftR, thLz, thRz, shLy, shRy, shLz, shRz } = V);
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
    // ---- lying down ----
    if (s.downW > 0.01) {
      const w = s.downW, q = s.downSeed;
      // going over: the knees buckle and the body folds on the way down instead of falling like a plank
      const fold = Math.sin(clamp(Pm.lie || 0, 0, 1) * Math.PI) * w;
      if (fold > 0.01) { knL += 0.9 * fold; knR += 0.7 * fold; thL -= 0.5 * fold; thR -= 0.35 * fold; spineX += 0.35 * fold; }
      thL = lerp(thL, 0.1 + q * 0.3, w); thR = lerp(thR, -0.2 - q * 0.6, w);
      thLz = lerp(thLz, 0.15, w); thRz = lerp(thRz, -0.2, w);
      knL = lerp(knL, 0.25 + q * 0.4, w); knR = lerp(knR, 0.15 + (1 - q) * 1.1, w);
      // arms land loose and uneven (one flung up and bent by the head, the other near the body) - both straight
      // out to the sides read as a T-pose "airplane"
      uaLx = lerp(uaLx, -0.2 - q * 0.9, w); uaRx = lerp(uaRx, 0.15 + (1 - q) * 0.35, w);
      uaLz = lerp(uaLz, 0.3 + q * 0.95, w); uaRz = lerp(uaRz, -0.2 - (1 - q) * 0.75, w);
      faLx = lerp(faLx, -0.5 - q * 1.0, w); faRx = lerp(faRx, -0.25 - (1 - q) * 0.9, w);
      spineX = lerp(spineX, 0, w); headY = lerp(headY, (q - 0.5) * 1.2, w); headX = lerp(headX, 0, w);
      hipYr = lerp(hipYr, 0, w); hipZ = lerp(hipZ, 0, w);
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
    s.flinch = ht < 0.8 ? smoothstep(0, 0.12, ht) * (1 - smoothstep(0.4, 0.8, ht)) * upright * (1 - s.sitW) * (1 - s.aimW) : 0;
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

    b.hips.position.y = hipY;
    b.hips.position.x = hipShift;
    b.hips.position.z = hipFwd;
    b.hips.rotation.set(hipX, hipYr, hipZ);
    b.spine.rotation.set(spineX, spineY, spineZ);
    b.chest.rotation.set(chestX, chestY, 0);
    b.head.rotation.set(headX, headY, headZ);
    b.neck.rotation.set(0, 0, -hipZ * 0.3);
    const thY = -(hipYr - (this.real ? 0 : s.legYaw)) * 0.5; // thighs undo half the hip sway, not the turn of travel
    b.thL.rotation.set(thL, thY, thLz); b.thR.rotation.set(thR, thY, thRz);
    b.shinL.rotation.set(knL, 0, 0); b.shinR.rotation.set(knR, 0, 0);
    b.ftL.rotation.set(ftL, 0, 0); b.ftR.rotation.set(ftR, 0, 0);
    b.uaL.rotation.set(uaLx, uaLy, uaLz); b.uaR.rotation.set(uaRx, uaRy, uaRz);
    b.shL.rotation.set(0, shLy, shLz); b.shR.rotation.set(0, shRy, shRz);
    b.faL.rotation.set(faLx, 0, 0); b.faR.rotation.set(faRx, 0, 0);
    b.haR.rotation.set(haRx, haRy, 0);
    if (this.real && this.root.visible) this.real.update(dt, Pm, s, this);
  }
}
