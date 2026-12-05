// Enterable ground floors in almost every building: convenience stores, cafes, restaurants, bars,
// clubs, banks, gyms, laundromats, barbers, boutiques, electronics stores, arcades, lobbies with an
// elevator to the roof... A unit's interior is generated when the player comes near and dropped when
// far. Active interiors are merged into a few shared meshes (patterned floors / walls, glowing lights
// and screens, glass, polished metal) plus one instanced mesh for all sliding doors, so the draw-call
// cost stays flat. Neon signs, awnings and rooftop elevator huts for every unit are built once.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, GLSL_NOISE, NL_UNIT as NL, unitLampGLSL, CHAR_LAMPS } from '../engine/shaderlib.js';
import { CURB_H } from './layout.js';
import { UNITS_U, UNIT_H, unitAABB } from './buildings.js';
import { KINDS } from './unitkinds.js';
import { drawSign, signMaterial, GLOW } from './textures.js';
import { mulberry32 } from '../core/math.js';
import { Ped } from '../ai/peds.js';
import { InteriorArt } from './interiorart.js';
import * as SF from './shopfit.js';
import * as FN from './furnish.js';
import * as FO from './fitout.js';
import * as FF from './funfit.js';
import * as GF from './gunfit.js';
import * as HF from './homefit.js';
import { chair, stool, table, booth, sofa, plant, garment, GARMENT } from './furnish.js';

const HC = 4.15;            // interior ceiling height
const BUILD_R = 62, DROP_R = 95, MAX_ACTIVE = 12, PEOPLE_R = 36;
const _c = new THREE.Color();
// hex colour -> [r, g, b] (parsed once per colour; a fresh array each call, as lamp colours get blended in place)
const RGB = new Map();
const rgb = (hex) => { let v = RGB.get(hex); if (!v) { _c.set(hex); v = [_c.r, _c.g, _c.b]; RGB.set(hex, v); } return [v[0], v[1], v[2]]; };

// ---------- geometry buffers ----------
// cos / sin round a circle of seg steps (shared by every cylinder and lathe of that many sides)
const TRIG = new Map();
function trig(seg) {
  let t = TRIG.get(seg);
  if (!t) {
    t = { c: new Float64Array(seg), s: new Float64Array(seg) };
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; t.c[k] = Math.cos(a); t.s[k] = Math.sin(a); }
    TRIG.set(seg, t);
  }
  return t;
}
// a typed array that grows as it is filled: half the memory of a plain array of numbers and none of it left for the
// garbage collector when a big shop has been built (pack hands out an exact-size copy). The buffers are kept from
// shop to shop (takeLayers / giveLayers), so once grown they are not grown again. DBG.bytes counts what is allocated.
class Grow {
  constructor(T) { this.T = T; this.a = new T(1024); this.length = 0; DBG.bytes += this.a.byteLength; }
  room(k) {
    if (this.length + k <= this.a.length) return;
    const b = new this.T(Math.max(this.a.length * 2, this.length + k));
    DBG.bytes += b.byteLength;
    b.set(this.a.subarray(0, this.length));
    this.a = b;
  }
  reset() { this.length = 0; }
  push(...v) { this.room(v.length); for (let j = 0; j < v.length; j++) this.a[this.length++] = v[j]; return this.length; }
  p1(x) { if (this.length + 1 > this.a.length) this.room(1); this.a[this.length++] = x; }
  p2(x, y) { if (this.length + 2 > this.a.length) this.room(2); const a = this.a, l = this.length; a[l] = x; a[l + 1] = y; this.length = l + 2; }
  p3(x, y, z) { if (this.length + 3 > this.a.length) this.room(3); const a = this.a, l = this.length; a[l] = x; a[l + 1] = y; a[l + 2] = z; this.length = l + 3; }
  out() { const o = this.a.slice(0, this.length); DBG.bytes += o.byteLength; return o; }
}
const F32 = () => new Grow(Float32Array), U32 = () => new Grow(Uint32Array);
class Buf {
  constructor() { this.p = F32(); this.n = F32(); this.c = F32(); this.t = F32(); this.i = U32(); }
  // one vertex (position, normal, colour, pattern)
  vert(x, y, z, nx, ny, nz, c, pat, sc) { this.p.p3(x, y, z); this.n.p3(nx, ny, nz); this.c.p3(c[0], c[1], c[2]); this.t.p2(pat, sc); }
  quad(v0, v1, v2, v3, n, c, pat, sc) {
    const b = this.p.length / 3, nx = n[0], ny = n[1], nz = n[2];
    this.vert(v0[0], v0[1], v0[2], nx, ny, nz, c, pat, sc); this.vert(v1[0], v1[1], v1[2], nx, ny, nz, c, pat, sc);
    this.vert(v2[0], v2[1], v2[2], nx, ny, nz, c, pat, sc); this.vert(v3[0], v3[1], v3[2], nx, ny, nz, c, pat, sc);
    this.i.p3(b, b + 1, b + 2); this.i.p3(b, b + 2, b + 3);
  }
  // an axis-aligned face from its four corners' coordinates (no corner arrays: boxes make most of a room)
  face(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, nx, ny, nz, c, pat, sc) {
    const b = this.p.length / 3;
    this.vert(x0, y0, z0, nx, ny, nz, c, pat, sc); this.vert(x1, y1, z1, nx, ny, nz, c, pat, sc);
    this.vert(x2, y2, z2, nx, ny, nz, c, pat, sc); this.vert(x3, y3, z3, nx, ny, nz, c, pat, sc);
    this.i.p3(b, b + 1, b + 2); this.i.p3(b, b + 2, b + 3);
  }
  box(x0, y0, z0, x1, y1, z1, c, pat = 0, sc = 1, skip = 0) {
    if (!(skip & 1)) this.face(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, c, pat, sc);
    if (!(skip & 2)) this.face(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, c, pat, sc);
    if (!(skip & 4)) this.face(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, c, pat, sc);
    if (!(skip & 8)) this.face(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, c, pat, sc);
    if (!(skip & 16)) this.face(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, c, pat, sc);
    if (!(skip & 32)) this.face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, c, pat, sc);
  }
  // a flat disc of seg steps at height y (lid / base): ny 1 faces up, -1 down
  disc(x, z, r, y, ny, c, seg, pat, sc) {
    const T = trig(seg), b = this.p.length / 3;
    this.vert(x, y, z, 0, ny, 0, c, pat, sc);
    for (let k = 0; k < seg; k++) this.vert(x + T.c[k] * r, y, z + T.s[k] * r, 0, ny, 0, c, pat, sc);
    for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg; if (ny > 0) this.i.p3(b, b + 1 + k1, b + 1 + k); else this.i.p3(b, b + 1 + k, b + 1 + k1); }
  }
  // upright cylinder with a lid (and a base with bot); 8 sides or more shade round, fewer stay faceted
  cyl(x, z, r, y0, y1, c, seg = 12, pat = 0, sc = 1, bot = false) {
    const T = trig(seg);
    if (seg >= 8) {
      const b = this.p.length / 3;
      for (let k = 0; k < seg; k++) {
        const cs = T.c[k], sn = T.s[k], px = x + cs * r, pz = z + sn * r;
        this.vert(px, y0, pz, cs, 0, sn, c, pat, sc); this.vert(px, y1, pz, cs, 0, sn, c, pat, sc);
      }
      for (let k = 0; k < seg; k++) { const a0 = b + 2 * k, a1 = b + 2 * ((k + 1) % seg); this.i.p3(a1, a0, a0 + 1); this.i.p3(a1, a0 + 1, a1 + 1); }
    } else {
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg, am = ((k + 0.5) / seg) * Math.PI * 2;
        const p0x = x + T.c[k] * r, p0z = z + T.s[k] * r, p1x = x + T.c[k1] * r, p1z = z + T.s[k1] * r;
        this.face(p1x, y0, p1z, p0x, y0, p0z, p0x, y1, p0z, p1x, y1, p1z, Math.cos(am), 0, Math.sin(am), c, pat, sc);
      }
    }
    this.disc(x, z, r, y1, 1, c, seg, pat, sc);
    if (bot) this.disc(x, z, r, y0, -1, c, seg, pat, sc);
  }
  // a quad with its own normal at each corner (curved surfaces shade smoothly)
  quadN(v0, v1, v2, v3, n0, n1, n2, n3, c, pat, sc) {
    const b = this.p.length / 3;
    this.vert(v0[0], v0[1], v0[2], n0[0], n0[1], n0[2], c, pat, sc); this.vert(v1[0], v1[1], v1[2], n1[0], n1[1], n1[2], c, pat, sc);
    this.vert(v2[0], v2[1], v2[2], n2[0], n2[1], n2[2], c, pat, sc); this.vert(v3[0], v3[1], v3[2], n3[0], n3[1], n3[2], c, pat, sc);
    this.i.p3(b, b + 1, b + 2); this.i.p3(b, b + 2, b + 3);
  }
  // oriented box: centre o, unit axes u, v (world; w = u x v), half sizes hu, hv, hw
  obox(o, u, v, hu, hv, hw, c, pat = 0, sc = 1) {
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const C = (su, sv, sw) => [o[0] + u[0] * su * hu + v[0] * sv * hv + w[0] * sw * hw, o[1] + u[1] * su * hu + v[1] * sv * hv + w[1] * sw * hw, o[2] + u[2] * su * hu + v[2] * sv * hv + w[2] * sw * hw];
    const ng = (q) => [-q[0], -q[1], -q[2]];
    this.quad(C(1, -1, 1), C(1, -1, -1), C(1, 1, -1), C(1, 1, 1), u, c, pat, sc);
    this.quad(C(-1, -1, -1), C(-1, -1, 1), C(-1, 1, 1), C(-1, 1, -1), ng(u), c, pat, sc);
    this.quad(C(-1, -1, 1), C(1, -1, 1), C(1, 1, 1), C(-1, 1, 1), w, c, pat, sc);
    this.quad(C(1, -1, -1), C(-1, -1, -1), C(-1, 1, -1), C(1, 1, -1), ng(w), c, pat, sc);
    this.quad(C(-1, 1, 1), C(1, 1, 1), C(1, 1, -1), C(-1, 1, -1), v, c, pat, sc);
    this.quad(C(-1, -1, -1), C(1, -1, -1), C(1, -1, 1), C(-1, -1, 1), ng(v), c, pat, sc);
  }
  // surface of revolution round the vertical axis at (x, z): prof = [[r, y], ...] from the bottom up (world y),
  // smooth normals; a lid on top (and the bottom with bot) where the profile ends off the axis. A profile that comes
  // back down inside itself makes an open vessel (cup, vase, lampshade): its inner face looks inward. One ring of
  // vertices per profile point, shared by the quads above and below it.
  lathe(x, z, prof, seg, c, pat = 0, sc = 1, top = true, bot = false) {
    const n = prof.length, T = trig(seg), b = this.p.length / 3;
    for (let j = 0; j < n; j++) {
      const p0 = prof[Math.max(0, j - 1)], p1 = prof[Math.min(n - 1, j + 1)];
      const dr = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dr, dy) || 1, nr = dy / L, ny = -dr / L;
      const r = prof[j][0], y = prof[j][1];
      for (let k = 0; k < seg; k++) { const cs = T.c[k], sn = T.s[k]; this.vert(x + cs * r, y, z + sn * r, cs * nr, ny, sn * nr, c, pat, sc); }
    }
    for (let j = 0; j < n - 1; j++) {
      if (prof[j][0] < 1e-4 && prof[j + 1][0] < 1e-4) continue;
      const r0 = b + j * seg, r1 = r0 + seg;
      for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg; this.i.p3(r0 + k1, r0 + k, r1 + k); this.i.p3(r0 + k1, r1 + k, r1 + k1); }
    }
    const [rt, yt] = prof[n - 1], [rb, yb] = prof[0];
    if (top && rt > 1e-4) this.disc(x, z, rt, yt, 1, c, seg, pat, sc);
    if (bot && rb > 1e-4) this.disc(x, z, rb, yb, -1, c, seg, pat, sc);
  }
  tri(v0, v1, v2, n, c, pat = 0, sc = 1) {
    const b = this.p.length / 3;
    this.vert(v0[0], v0[1], v0[2], n[0], n[1], n[2], c, pat, sc); this.vert(v1[0], v1[1], v1[2], n[0], n[1], n[2], c, pat, sc);
    this.vert(v2[0], v2[1], v2[2], n[0], n[1], n[2], c, pat, sc);
    this.i.p3(b, b + 1, b + 2);
  }
  pack() { return { p: this.p.out(), n: this.n.out(), c: this.c.out(), t: this.t.out(), i: this.i.out() }; }
  reset() { this.p.reset(); this.n.reset(); this.c.reset(); this.t.reset(); this.i.reset(); }
}
// textured quads (printed / painted / lit pictures from the interior art atlas): position, normal, tint, uv
class TBuf {
  constructor() { this.p = F32(); this.n = F32(); this.c = F32(); this.uv = F32(); this.i = U32(); }
  // corners counter-clockwise seen from the front: bottom-left, bottom-right, top-right, top-left; uvr [u0, v0, u1, v1]
  quad(v0, v1, v2, v3, n, uvr, c) {
    const b = this.p.length / 3, P = this.p, N = this.n, C = this.c;
    P.p3(v0[0], v0[1], v0[2]); P.p3(v1[0], v1[1], v1[2]); P.p3(v2[0], v2[1], v2[2]); P.p3(v3[0], v3[1], v3[2]);
    for (let k = 0; k < 4; k++) { N.p3(n[0], n[1], n[2]); C.p3(c[0], c[1], c[2]); }
    this.uv.p2(uvr[0], uvr[1]); this.uv.p2(uvr[2], uvr[1]); this.uv.p2(uvr[2], uvr[3]); this.uv.p2(uvr[0], uvr[3]);
    this.i.p3(b, b + 1, b + 2); this.i.p3(b, b + 2, b + 3);
  }
  pack() { return { p: this.p.out(), n: this.n.out(), c: this.c.out(), uv: this.uv.out(), i: this.i.out() }; }
  reset() { this.p.reset(); this.n.reset(); this.c.reset(); this.uv.reset(); this.i.reset(); }
}
// ambient occlusion: soft dark patches multiplied over what is already drawn (contact shadows under furniture, the
// darkening into the room's corners); a = how dark at each corner
class ABuf {
  constructor() { this.p = F32(); this.a = F32(); this.i = U32(); }
  quad(v0, v1, v2, v3, a0, a1, a2, a3) {
    const b = this.p.length / 3, P = this.p;
    P.p3(v0[0], v0[1], v0[2]); P.p3(v1[0], v1[1], v1[2]); P.p3(v2[0], v2[1], v2[2]); P.p3(v3[0], v3[1], v3[2]);
    this.a.p2(a0, a1); this.a.p2(a2, a3);
    this.i.p3(b, b + 1, b + 2); this.i.p3(b, b + 2, b + 3);
  }
  pack() { return { p: this.p.out(), a: this.a.out(), i: this.i.out() }; }
  reset() { this.p.reset(); this.a.reset(); this.i.reset(); }
}

// (debug, tools/lab.js) tag: each collision box remembers which furniture made it (layoutCheck); bytes: typed arrays
// allocated for interiors so far; noPool: fresh buffers for every room (as before they were kept, for A/B)
const DBG = { tag: false, bytes: 0, noPool: false };
const layers = () => ({ solid: new Buf(), glow: new Buf(), glass: new Buf(), metal: new Buf(), decal: new TBuf(), glowTex: new TBuf(), ao: new ABuf() });
// a set of layers to draw a room or its stock into, emptied, from the ones given back (two kept: the room being built
// and the stock being made)
const LPOOL = [];
const takeLayers = () => { const L = DBG.noPool ? null : LPOOL.pop(); if (!L) return layers(); for (const n in L) L[n].reset(); return L; };
const giveLayers = (L) => { if (L && !DBG.noPool && LPOOL.length < 2 && !LPOOL.includes(L)) LPOOL.push(L); };
function colWhy() {
  const out = [];
  for (const l of new Error().stack.split('\n').slice(2)) {
    const m = l.match(/at (?:new )?([\w$.]+) \(/);
    if (!m || /^Kit\./.test(m[1])) continue;
    out.push(m[1]);
    if (out.length >= 3 || m[1] === 'furnishUnit' || m[1] === 'fittings') break;
  }
  return out.join(' < ');
}
// unit-local builder: a runs along the storefront, d inward, y up from the floor
class Kit {
  constructor(u, art) {
    this.u = u;
    this.art = art;
    this.L = takeLayers();
    this.later = [];   // shelf stock left for after the room is up (defer)
    this.cols = [];
    this.lights = [];
    this.rugs = [];
    this.taken = [];   // floor spots claimed by things without a collision box (wall art below, standing signs)
    this.ceilUsed = []; this.wallUsed = [];
    this.rnd = mulberry32(u.seed);
  }
  // local point / direction -> world (a along the storefront, d inward, y up from the floor)
  W(a, d, y) { const [x, z] = this.P(a, d); return [x, CURB_H + y, z]; }
  V(da, dd, dy) { const F = this.u.F; return [F.rx * da + F.ix * dd, dy, F.rz * da + F.iz * dd]; }
  // a textured rectangle centred on (a, d, y), w x h, facing n with its top towards up (local [da, dd, dy] unit
  // vectors). cell: an atlas cell name (+ variant i) or a uv rect. layer 'decal' (lit by the shop) or 'glowTex' (lit
  // from inside: screens, light boxes, exit signs); tint multiplies it (above 1 on glowTex = brighter than white)
  decal(cell, i, a, d, y, w, h, n, up = [0, 0, 1], opt = {}) {
    const uvr = typeof cell === 'string' ? this.art.uv(cell, i) : cell;
    const N = this.V(n[0], n[1], n[2]), U = this.V(up[0], up[1], up[2]);
    const R = [U[1] * N[2] - U[2] * N[1], U[2] * N[0] - U[0] * N[2], U[0] * N[1] - U[1] * N[0]];
    const c = this.W(a, d, y), hw = w / 2, hh = h / 2;
    const Pt = (sr, su) => [c[0] + R[0] * sr * hw + U[0] * su * hh, c[1] + R[1] * sr * hw + U[1] * su * hh, c[2] + R[2] * sr * hw + U[2] * su * hh];
    const t = opt.tint ? (typeof opt.tint === 'string' ? rgb(opt.tint) : opt.tint) : [1, 1, 1];
    const k = opt.k || 1;
    this.L[opt.layer || 'decal'].quad(Pt(-1, -1), Pt(1, -1), Pt(1, 1), Pt(-1, 1), N, uvr, [t[0] * k, t[1] * k, t[2] * k]);
  }
  // a picture flat on a wall: 'back' (pos = a), 'right' / 'left' (pos = d), 'front' (the inside of the header over the
  // glass, pos = a); off = distance out from the wall face
  onWall(wall, pos, y, w, h, cell, i = 0, opt = {}) {
    const W2 = this.u.uw / 2, back = this.u.ud - 0.12, off = opt.off ?? 0.012;
    if (wall !== 'front') this.wallTake(wall, pos - w / 2, pos + w / 2);
    if (wall === 'back') this.decal(cell, i, pos, back - off, y, w, h, [0, -1, 0], [0, 0, 1], opt);
    else if (wall === 'right') this.decal(cell, i, W2 - 0.12 - off, pos, y, w, h, [-1, 0, 0], [0, 0, 1], opt);
    else if (wall === 'left') this.decal(cell, i, -W2 + 0.12 + off, pos, y, w, h, [1, 0, 0], [0, 0, 1], opt);
    else this.decal(cell, i, pos, 0.3 + off, y, w, h, [0, 1, 0], [0, 0, 1], opt);
  }
  // a framed picture / poster: a thin frame box on the wall, the picture just in front of it (fw = frame width,
  // mat = a pale mount round the picture)
  framed(wall, pos, y, w, h, cell, i = 0, frame = '#2a2420', fw = 0.04, mat = 0) {
    const W2 = this.u.uw / 2, back = this.u.ud - 0.12, t = 0.03, ow = w / 2 + fw + mat, oh = h / 2 + fw + mat;
    if (wall === 'back') this.box(pos - ow, pos + ow, back - t, back, y - oh, y + oh, frame, { noAO: true });
    else if (wall === 'right') this.box(W2 - 0.12 - t, W2 - 0.12, pos - ow, pos + ow, y - oh, y + oh, frame, { noAO: true });
    else if (wall === 'left') this.box(-W2 + 0.12, -W2 + 0.12 + t, pos - ow, pos + ow, y - oh, y + oh, frame, { noAO: true });
    if (mat > 0) this.onWall(wall, pos, y, w + 2 * mat, h + 2 * mat, 'white', 0, { off: t + 0.003, tint: '#f2eee6' });
    this.onWall(wall, pos, y, w, h, cell, i, { off: t + 0.006 });
  }
  // soft contact shadow on the floor round a local footprint: spread s, darkness k
  shadowRect(a0, a1, d0, d1, s, k, y = null) {
    if (y === null) { y = 0.026; for (const r of this.rugs) if ((a0 + a1) / 2 > r[0] && (a0 + a1) / 2 < r[1] && (d0 + d1) / 2 > r[2] && (d0 + d1) / 2 < r[3]) y = 0.05; }
    const A = this.L.ao, Q = (a, d) => this.W(a, d, y);
    const i0 = Q(a0, d0), i1 = Q(a1, d0), i2 = Q(a1, d1), i3 = Q(a0, d1);
    const o0 = Q(a0 - s, d0 - s), o1 = Q(a1 + s, d0 - s), o2 = Q(a1 + s, d1 + s), o3 = Q(a0 - s, d1 + s);
    A.quad(i0, i1, i2, i3, k, k, k, k);
    A.quad(o0, o1, i1, i0, 0, 0, k, k); A.quad(o1, o2, i2, i1, 0, 0, k, k);
    A.quad(o2, o3, i3, i2, 0, 0, k, k); A.quad(o3, o0, i0, i3, 0, 0, k, k);
  }
  shadowDisc(a, d, r, s, k, y = 0.026) {
    const A = this.L.ao, n = 12, c = this.W(a, d, y);
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = this.W(a + Math.cos(t0) * r, d + Math.sin(t0) * r, y), p1 = this.W(a + Math.cos(t1) * r, d + Math.sin(t1) * r, y);
      const q0 = this.W(a + Math.cos(t0) * (r + s), d + Math.sin(t0) * (r + s), y), q1 = this.W(a + Math.cos(t1) * (r + s), d + Math.sin(t1) * (r + s), y);
      A.quad(c, c, p1, p0, k, k, k, k);
      A.quad(p0, p1, q1, q0, k, k, 0, 0);
    }
  }
  // automatic contact shadow for something standing on the floor
  autoShadow(a0, a1, d0, d1, y0, y1, opt) {
    if (opt.noAO || y0 > 0.06 || y1 - y0 < 0.08) return;
    const lay = opt.layer || 'solid';
    if (lay !== 'solid' && lay !== 'metal') return;
    const h = Math.min(y1 - y0, 2), small = Math.max(a1 - a0, d1 - d0) < 0.12;
    const s = opt.aoS ?? (small ? 0.035 : Math.min(0.26, 0.05 + h * 0.11)), k = (opt.aoK ?? 1) * (small ? 0.3 : Math.min(0.55, 0.26 + h * 0.16));
    this.shadowRect(a0, a1, d0, d1, s, k);
  }
  // a lamp lighting this unit (its own shader evaluates up to NL of them): I ~ candela, R = reach in metres,
  // down 0 = bare bulb, 1 = shaded downlight, above 1 = a spotlight cone (cos^down) pointing straight down;
  // tag = always kept, animated (club lights)
  light(a, d, y, color, I, R = 5, down = 0, tag = null) {
    const [x, z] = this.P(a, d);
    this.lights.push({ a, d, ly: y, x, y: CURB_H + y, z, c: typeof color === 'string' ? rgb(color) : color.slice(), I, R, down, tag });
  }
  P(a, d) { const F = this.u.F; return [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d]; }
  // a place to sit (world/seats.js, C in game): the hips at local (a, d), the seat sh above the floor, the sitter
  // facing local [fa, fd] (null: a stool that turns, the sitter keeps the way they came); stand = how far in front of
  // the seat they get up to
  seat(a, d, sh, fa, fd, kind = 'chair', ext = null) {
    const [x, z] = this.P(a, d);
    let h = null;
    if (fa !== null && fa !== undefined) { const v = this.V(fa, fd, 0); h = Math.atan2(v[0], v[2]); }
    const s = { x, z, y: CURB_H, sh, h, kind, stand: 0.55 };
    if (ext) Object.assign(s, ext);
    (this.seats || (this.seats = [])).push(s);
    return s;
  }
  box(a0, a1, d0, d1, y0, y1, color, opt = {}) {
    const r = unitAABB(this.u, Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1));
    const c = typeof color === 'string' ? rgb(color) : (color || [0.5, 0.5, 0.5]);
    const k = opt.k || 1;
    this.L[opt.layer || 'solid'].box(r[0], CURB_H + y0, r[1], r[2], CURB_H + y1, r[3], [c[0] * k, c[1] * k, c[2] * k], opt.pat || 0, opt.sc || 1);
    if (opt.col) this.col({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: CURB_H + Math.min(y1, 2.4) });
    this.autoShadow(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), y0, y1, opt);
  }
  cyl(a, d, r, y0, y1, color, opt = {}) {
    const [x, z] = this.P(a, d);
    const c0 = typeof color === 'string' ? rgb(color) : color, kk = opt.k || 1, c = [c0[0] * kk, c0[1] * kk, c0[2] * kk];
    this.L[opt.layer || 'solid'].cyl(x, z, r, CURB_H + y0, CURB_H + y1, c, opt.seg || 12, opt.pat || 0, opt.sc || 1, !!opt.bot);
    if (opt.col) this.col({ kind: 'cyl', x, z, r, minY: -1, maxY: CURB_H + y1 });
    if (!opt.noAO && y0 <= 0.06 && y1 - y0 >= 0.08 && (!opt.layer || opt.layer === 'solid' || opt.layer === 'metal')) {
      const h = Math.min(y1 - y0, 2);
      this.shadowDisc(a, d, r, r < 0.08 ? 0.04 : Math.min(0.22, 0.04 + h * 0.1), (opt.aoK ?? 1) * (r < 0.08 ? 0.3 : Math.min(0.5, 0.25 + h * 0.15)));
    }
  }
  // surface of revolution standing at (a, d): prof [[r, y], ...] in metres from the floor (see Buf.lathe)
  lathe(a, d, prof, color, opt = {}) {
    const [x, z] = this.P(a, d);
    const c = typeof color === 'string' ? rgb(color) : color, k = opt.k || 1;
    this.L[opt.layer || 'solid'].lathe(x, z, prof.map(([r, y]) => [r, CURB_H + y]), opt.seg || 12, [c[0] * k, c[1] * k, c[2] * k], opt.pat || 0, opt.sc || 1, opt.top !== false, !!opt.bot);
    if (opt.col) { let rm = 0; for (const p of prof) rm = Math.max(rm, p[0]); this.col({ kind: 'cyl', x, z, r: rm, minY: -1, maxY: CURB_H + prof[prof.length - 1][1] }); }
    if (opt.ao) this.shadowDisc(a, d, opt.ao[0], opt.ao[1], opt.ao[2]);
  }
  // oriented box: centre (a, d, y), u / v as local [da, dd, dy] unit vectors (v roughly up), half sizes
  obox(a, d, y, u, v, hu, hv, hw, color, opt = {}) {
    const c = typeof color === 'string' ? rgb(color) : color, k = opt.k || 1;
    this.L[opt.layer || 'solid'].obox(this.W(a, d, y), this.V(u[0], u[1], u[2]), this.V(v[0], v[1], v[2]), hu, hv, hw, [c[0] * k, c[1] * k, c[2] * k], opt.pat || 0, opt.sc || 1);
  }
  // a flat plate cut to an outline (surfboards, skateboard decks, cabinet sides): centre (a, d, y), U / V local unit
  // vectors [da, dd, dy] along its face, pts = [[u, v], ...] round the edge (either winding, star-shaped about opt.c,
  // default the centre), th thick; the rim shades round unless a corner is sharp (or opt.sharp)
  plate(a, d, y, U, V, pts, th, color, opt = {}) {
    const c0 = typeof color === 'string' ? rgb(color) : color, kk = opt.k || 1, c = [c0[0] * kk, c0[1] * kk, c0[2] * kk];
    const B = this.L[opt.layer || 'solid'], pat = opt.pat || 0, sc = opt.sc || 1, h = th / 2, cc = opt.c || [0, 0];
    const Uw = this.V(U[0], U[1], U[2]), Vw = this.V(V[0], V[1], V[2]), O = this.W(a, d, y);
    const N = [Uw[1] * Vw[2] - Uw[2] * Vw[1], Uw[2] * Vw[0] - Uw[0] * Vw[2], Uw[0] * Vw[1] - Uw[1] * Vw[0]];
    let ar = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; ar += p[0] * q[1] - q[0] * p[1]; }
    const Q = ar < 0 ? pts.slice().reverse() : pts, n = Q.length;
    const at = (u, v, s) => [O[0] + Uw[0] * u + Vw[0] * v + N[0] * s, O[1] + Uw[1] * u + Vw[1] * v + N[1] * s, O[2] + Uw[2] * u + Vw[2] * v + N[2] * s];
    for (const s of [1, -1]) {
      const b = B.p.length / 3;
      B.p.push(...at(cc[0], cc[1], s * h));
      for (const p of Q) B.p.push(...at(p[0], p[1], s * h));
      for (let q = 0; q <= n; q++) { B.n.push(N[0] * s, N[1] * s, N[2] * s); B.c.push(c[0], c[1], c[2]); B.t.push(pat, sc); }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (s > 0) B.i.push(b, b + 1 + i, b + 1 + j); else B.i.push(b, b + 1 + j, b + 1 + i); }
    }
    const en = [];
    for (let i = 0; i < n; i++) { const p = Q[i], q = Q[(i + 1) % n], eu = q[0] - p[0], ev = q[1] - p[1], L = Math.hypot(eu, ev) || 1; en.push([ev / L, -eu / L]); }
    const wn = (m) => { const L = Math.hypot(m[0], m[1]) || 1; return [(Uw[0] * m[0] + Vw[0] * m[1]) / L, (Uw[1] * m[0] + Vw[1] * m[1]) / L, (Uw[2] * m[0] + Vw[2] * m[1]) / L]; };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, e = en[i], ep = en[(i + n - 1) % n], ex = en[j], p = Q[i], q = Q[j];
      const n0 = opt.sharp || e[0] * ep[0] + e[1] * ep[1] < 0.7 ? wn(e) : wn([e[0] + ep[0], e[1] + ep[1]]);
      const n1 = opt.sharp || e[0] * ex[0] + e[1] * ex[1] < 0.7 ? wn(e) : wn([e[0] + ex[0], e[1] + ex[1]]);
      B.quadN(at(p[0], p[1], -h), at(q[0], q[1], -h), at(q[0], q[1], h), at(p[0], p[1], h), n0, n1, n1, n0, c, pat, sc);
    }
  }
  // a round tube between two local points [a, d, y] (pipes, rails, rods, legs at an angle); caps with opt.caps
  tube(p0, p1, r, color, opt = {}) {
    const c0 = typeof color === 'string' ? rgb(color) : color, kk = opt.k || 1, c = [c0[0] * kk, c0[1] * kk, c0[2] * kk];
    const A = this.W(p0[0], p0[1], p0[2]), B = this.W(p1[0], p1[1], p1[2]);
    const t = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(t[0], t[1], t[2]) || 1;
    t[0] /= L; t[1] /= L; t[2] /= L;
    const h = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let e1 = [t[1] * h[2] - t[2] * h[1], t[2] * h[0] - t[0] * h[2], t[0] * h[1] - t[1] * h[0]];
    const l1 = Math.hypot(e1[0], e1[1], e1[2]); e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
    const e2 = [e1[1] * t[2] - e1[2] * t[1], e1[2] * t[0] - e1[0] * t[2], e1[0] * t[1] - e1[1] * t[0]];
    const seg = opt.seg || 8, buf = this.L[opt.layer || 'solid'], pat = opt.pat || 0, sc = opt.sc || 1, r1 = opt.r1 ?? r;
    const N = (q) => [e1[0] * Math.cos(q) + e2[0] * Math.sin(q), e1[1] * Math.cos(q) + e2[1] * Math.sin(q), e1[2] * Math.cos(q) + e2[2] * Math.sin(q)];
    const at = (P, n, rr) => [P[0] + n[0] * rr, P[1] + n[1] * rr, P[2] + n[2] * rr];
    for (let i = 0; i < seg; i++) {
      const n0 = N((i / seg) * Math.PI * 2), n1 = N(((i + 1) / seg) * Math.PI * 2);
      buf.quadN(at(A, n1, r), at(A, n0, r), at(B, n0, r1), at(B, n1, r1), n1, n0, n0, n1, c, pat, sc);
      if (opt.caps) {
        buf.tri(B, at(B, n1, r1), at(B, n0, r1), t, c, pat, sc);
        buf.tri(A, at(A, n0, r), at(A, n1, r), [-t[0], -t[1], -t[2]], c, pat, sc);
      }
    }
  }
  // world -> local (a, d)
  local(x, z) { const F = this.u.F, dx = x - F.ox, dz = z - F.oz; return [dx * F.rx + dz * F.rz, dx * F.ix + dz * F.iz]; }
  // is this floor rectangle clear of everything built so far that you would bump into?
  free(a0, a1, d0, d1) {
    const r = unitAABB(this.u, Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1));
    for (const c of this.cols) {
      if (c.kind === 'cyl') { if (c.x + c.r > r[0] && c.x - c.r < r[2] && c.z + c.r > r[1] && c.z - c.r < r[3]) return false; }
      else if (c.maxX > r[0] && c.minX < r[2] && c.maxZ > r[1] && c.minZ < r[3]) return false;
    }
    for (const f of this.taken) if (f[1] > a0 && f[0] < a1 && f[3] > d0 && f[2] < d1) return false;
    return true;
  }
  take(a0, a1, d0, d1) { this.taken.push([a0, a1, d0, d1]); }
  // a collision block with nothing drawn (furniture built from many small parts)
  colBox(a0, a1, d0, d1, h = 1.2) {
    const r = unitAABB(this.u, Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1));
    this.col({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: CURB_H + Math.min(h, 2.4) });
  }
  col(o) { if (DBG.tag) o.why = colWhy(); this.cols.push(o); }
  // the ceiling: what hangs or sits there already (lights, air-con, ducts)
  ceilTake(a0, a1, d0, d1) { this.ceilUsed.push([a0, a1, d0, d1]); }
  ceilBusy(a, d, r) { for (const c of this.ceilUsed) if (a + r > c[0] && a - r < c[1] && d + r > c[2] && d - r < c[3]) return true; return false; }
  // the walls ('back': pos = a, 'left' / 'right': pos = d): pictures, screens, shelves; anything with a collision box
  // within 0.7 m of the wall counts too
  wallTake(wall, p0, p1) { this.wallUsed.push([wall, Math.min(p0, p1), Math.max(p0, p1)]); }
  wallFree(wall, pos, half) {
    for (const w of this.wallUsed) if (w[0] === wall && w[2] > pos - half && w[1] < pos + half) return false;
    const W2 = this.u.uw / 2, back = this.u.ud - 0.12;
    for (const c of this.cols) {
      const pts = c.kind === 'cyl' ? [[c.x - c.r, c.z - c.r], [c.x + c.r, c.z + c.r]] : [[c.minX, c.minZ], [c.maxX, c.maxZ]];
      const l0 = this.local(pts[0][0], pts[0][1]), l1 = this.local(pts[1][0], pts[1][1]);
      const a0 = Math.min(l0[0], l1[0]), a1 = Math.max(l0[0], l1[0]), d0 = Math.min(l0[1], l1[1]), d1 = Math.max(l0[1], l1[1]);
      if (wall === 'back' && d1 > back - 0.7 && a1 > pos - half && a0 < pos + half) return false;
      if (wall === 'left' && a0 < -W2 + 0.82 && d1 > pos - half && d0 < pos + half) return false;
      if (wall === 'right' && a1 > W2 - 0.82 && d1 > pos - half && d0 < pos + half) return false;
    }
    return true;
  }
  pick(arr) { return arr[Math.floor(this.rnd() * arr.length)]; }
  // work that can wait (the stock on the shelves: thousands of packs and bottles): kept for Units.stock, which runs a
  // few ms of it a frame once the room is up. Each piece gets its own random stream, so it makes the same thing
  // whenever it runs.
  defer(fn) {
    const seed = (this.rnd() * 4294967296) >>> 0;
    if (this.later) this.later.push([fn, seed]); else this.runWith(fn, seed);
  }
  runWith(fn, seed) { const r = this.rnd; this.rnd = mulberry32(seed); try { fn(); } finally { this.rnd = r; } }
  r(a, b) { return a + (b - a) * this.rnd(); }
}

const PRODUCT = ['#d23b2c', '#f2b705', '#2d7ac9', '#2c9a59', '#f07ab0', '#ffffff', '#ff8c42', '#7a4fd1', '#1d1d1f', '#9ad1e8'];

// ---------- furniture pieces ----------
function wallShelf(k, a0, a1, dBack, h, colors = PRODUCT, depth = 0.4) {
  k.box(a0, a1, dBack - depth, dBack, 0, 0.12, '#3a3c40', { col: true });
  k.box(a0, a1, dBack - 0.04, dBack, 0, h, '#bfc2c6');
  for (let y = 0.35; y < h - 0.2; y += 0.42) {
    k.box(a0, a1, dBack - depth, dBack, y - 0.025, y, '#d0d2d4');
    for (let a = a0 + 0.05; a < a1 - 0.2; a += k.r(0.14, 0.3)) {
      const w = k.r(0.1, 0.22), hh = k.r(0.1, 0.32);
      k.box(a, a + w, dBack - depth + 0.05, dBack - 0.06, y, y + hh, k.pick(colors));
    }
  }
}
function counter(k, a0, a1, d0, d1, body = '#f0efe9', top = '#3a2e26', h = 1.05) {
  k.box(a0, a1, d0, d1, 0, h - 0.04, body, { col: true });
  k.box(a0 - 0.05, a1 + 0.05, d0 - 0.05, d1 + 0.05, h - 0.04, h + 0.02, top);
}
function register(k, a, d, h = 1.05) {
  k.box(a - 0.22, a + 0.22, d - 0.15, d + 0.15, h + 0.02, h + 0.14, '#232427');
  k.box(a - 0.16, a + 0.16, d + 0.08, d + 0.12, h + 0.14, h + 0.36, '#1a1a1c');
  k.box(a - 0.14, a + 0.14, d + 0.075, d + 0.08, h + 0.16, h + 0.34, '#7ad3ff', { layer: 'glow', k: 1.3 });
}
function pendant(k, a, d, color = '#ffe7b8', y = 2.9, I = 6, shade = '#2b2c30', cone = 1.0) {
  k.box(a - 0.01, a + 0.01, d - 0.01, d + 0.01, y + 0.2, HC, '#222');
  k.ceilTake(a - 0.08, a + 0.08, d - 0.08, d + 0.08);
  if (shade) {
    k.cyl(a, d, 0.24, y + 0.02, y + 0.22, shade, { seg: 14 });                       // metal shade
    k.cyl(a, d, 0.2, y, y + 0.02, color, { layer: 'glow', seg: 14, bot: true });       // its lit underside
    k.light(a, d, y - 0.1, color, I, 4.5, cone);
  } else {
    k.cyl(a, d, 0.012, y + 0.16, y + 0.2, '#1a1a1a', { seg: 6 });
    k.cyl(a, d, 0.055, y, y + 0.16, color, { layer: 'glow', seg: 8, bot: true });      // bare filament bulb
    k.light(a, d, y + 0.05, color, I, 4.5, 0.15);
  }
}
// a wall sconce on a side wall (s = +1 right wall, -1 left wall): brass plate, glowing shade, light washing the wall
function sconce(k, s, d, y, color = '#ffd9a0', I = 3) {
  const aw = s * (k.u.uw / 2 - 0.12);
  k.box(aw - s * 0.01, aw - s * 0.05, d - 0.09, d + 0.09, y - 0.22, y + 0.06, '#c9a46a');
  k.box(aw - s * 0.07, aw - s * 0.27, d - 0.12, d + 0.12, y - 0.04, y + 0.2, color, { layer: 'glow', k: 0.9 });
  k.light(aw - s * 0.45, d, y + 0.05, color, I, 3.8, 0);
  k.wallTake(s > 0 ? 'right' : 'left', d - 0.15, d + 0.15);
}
function screenOn(k, a0, a1, d0, d1, y0, y1, color, bezel = '#111') {
  k.box(a0 - 0.04, a1 + 0.04, d0, d1, y0 - 0.04, y1 + 0.04, bezel);
  // the glowing face sits on the side facing the room (smaller d)
  k.box(a0, a1, d0 - 0.006, d0 - 0.002, y0, y1, color, { layer: 'glow', k: 1.1 });
  k.light((a0 + a1) / 2, d0 - 0.45, (y0 + y1) / 2, color, 1.3 * (a1 - a0) * (y1 - y0), 3.5, 0);
}
// shelves along a side wall (s = +1 right wall, -1 left wall)
function sideShelf(k, s, d0, d1, h, colors = PRODUCT, depth = 0.4) {
  const aw = s * (k.u.uw / 2 - 0.12);
  k.box(aw, aw - s * depth, d0, d1, 0, 0.12, '#3a3c40', { col: true });
  k.box(aw, aw - s * 0.04, d0, d1, 0, h, '#bfc2c6');
  for (let y = 0.35; y < h - 0.2; y += 0.42) {
    k.box(aw, aw - s * depth, d0, d1, y - 0.025, y, '#d0d2d4');
    for (let d = d0 + 0.05; d < d1 - 0.2; d += k.r(0.14, 0.3)) {
      const w = k.r(0.1, 0.22), hh = k.r(0.1, 0.32);
      k.box(aw - s * 0.06, aw - s * (depth - 0.05), d, d + w, y, y + hh, k.pick(colors));
    }
  }
}
// a chrome rail on a side wall with clothes hanging from it
function wallRail(k, s, d0, d1) {
  const aw = s * (k.u.uw / 2 - 0.12);
  k.tube([aw - s * 0.32, d0, 1.7], [aw - s * 0.32, d1, 1.7], 0.013, '#d9dde3', { layer: 'metal', seg: 6 });
  for (const d of [d0 + 0.03, d1 - 0.03]) { k.box(aw, aw - s * 0.34, d - 0.012, d + 0.012, 1.69, 1.72, '#d9dde3', { layer: 'metal', noAO: true }); k.box(aw, aw - s * 0.012, d - 0.03, d + 0.03, 1.6, 1.78, '#c9ccd0', { layer: 'metal', noAO: true }); }
  let d = d0 + 0.08;
  while (d < d1 - 0.06) { const col = k.pick(GARMENT), t = k.pick(['tee', 'shirt', 'dress', 'coat']); for (let i = 0; i < 3 + Math.floor(k.rnd() * 4) && d < d1 - 0.06; i++) { garment(k, d, aw - s * 0.32, 'd', col, t, 1.68); d += t === 'coat' ? 0.1 : 0.085; } d += 0.035; }
  k.wallTake(s > 0 ? 'right' : 'left', d0, d1);
}
// a column: gilt base and capital, marble shaft
function column(k, a, d, r, shaft = '#ece6da', trim = '#c9a46a') {
  k.cyl(a, d, r + 0.08, 0, 0.2, trim, { seg: 16 });
  k.cyl(a, d, r, 0.2, HC - 0.28, shaft, { seg: 16, pat: 3, sc: 0.5, col: true });
  k.cyl(a, d, r + 0.06, HC - 0.28, HC - 0.2, trim, { seg: 16 });
  k.cyl(a, d, r + 0.12, HC - 0.2, HC, shaft, { seg: 16 });
}
// a vase of flowers
function flowers(k, a, d, y, s = 1) {
  k.cyl(a, d, 0.13 * s, y, y + 0.3 * s, '#e8e2d6', { seg: 12 });
  for (let i = 0; i < 9; i++) { const t = k.r(0, 6.28), rr = k.r(0.03, 0.2) * s, h0 = y + (0.28 + k.r(0, 0.12)) * s; k.cyl(a + Math.cos(t) * rr, d + Math.sin(t) * rr, 0.035 * s, h0, h0 + 0.16 * s, '#3c7a42', { seg: 5 }); }
  for (let i = 0; i < 16; i++) { const t = k.r(0, 6.28), rr = k.r(0, 0.24) * s, h0 = y + (0.4 + k.r(0, 0.2)) * s; k.cyl(a + Math.cos(t) * rr, d + Math.sin(t) * rr, 0.05 * s, h0, h0 + 0.07 * s, k.pick(['#f4a6b8', '#ffffff', '#d23b5c', '#ffd36b', '#c49bff', '#ff8c6b']), { seg: 6 }); }
}
// a framed picture on a side wall: a coastal landscape in three bands (sky, sea, sand) or a sunset
function artSide(k, s, d, y, w, h) {
  const aw = s * (k.u.uw / 2 - 0.12);
  const pal = k.pick([['#8fc3e0', '#2a6f8a', '#e6c98f'], ['#f2a96b', '#c4587a', '#3a2f5a'], ['#cfe3ea', '#5d9a7a', '#2f4a3a'], ['#ffd9a0', '#ff8c6b', '#2a6f8a']]);
  k.box(aw, aw - s * 0.05, d - w / 2 - 0.07, d + w / 2 + 0.07, y - 0.07, y + h + 0.07, '#b8924f');
  for (let i = 0; i < 3; i++) k.box(aw - s * 0.05, aw - s * 0.06, d - w / 2, d + w / 2, y + h * (1 - (i + 1) / 3), y + h * (1 - i / 3), pal[i]);
}
function rug(k, a0, a1, d0, d1, col) { k.box(a0, a1, d0, d1, 0.02, 0.045, col, { pat: 4, sc: 0.5 }); k.rugs.push([a0, a1, d0, d1]); }

// ---------- the room shell and its fittings ----------
// what each kind's room is made of: ceiling 'grid' (suspended mineral tiles), 'open' (exposed, painted, its ducts and
// pipes on show), 'flat' plaster, 'cove' plaster with a lit recess round the edge; skirting colour; a cornice; how
// many four-way air-con cassettes
const SHELL = {
  store: { ceil: 'grid', skirt: '#8f9398', ac: 2 }, liquor: { ceil: 'flat', skirt: '#2a1d16', ac: 1 },
  pharmacy: { ceil: 'grid', skirt: '#c9cfd3', ac: 1 }, cafe: { ceil: 'open', skirt: '#2a1f18', duct: '#3a3a3c' },
  restaurant: { ceil: 'cove', skirt: '#2a1d16', cornice: '#e8ddca', ac: 1 }, diner: { ceil: 'flat', skirt: '#a8281f', ac: 1 },
  pizza: { ceil: 'flat', skirt: '#2b2b2b', ac: 1 }, bar: { ceil: 'open', skirt: '#1a1310', duct: '#2a2624' },
  club: { ceil: 'open', skirt: '#0a0a0c', duct: '#151418' }, clothes: { ceil: 'cove', skirt: '#e2ddd4', ac: 1 },
  electronics: { ceil: 'grid', skirt: '#3a3d42', ac: 2 }, barber: { ceil: 'flat', skirt: '#14213d', cornice: '#f2f2f2', ac: 1 },
  laundry: { ceil: 'grid', skirt: '#4f7f9c', ac: 1 }, gym: { ceil: 'open', skirt: '#1b1b1d', duct: '#5a5e64', ac: 0 },
  bank: { ceil: 'cove', skirt: '#3a2e26', cornice: '#efe9dc', ac: 2 }, tattoo: { ceil: 'open', skirt: '#111111', duct: '#202022' },
  arcade: { ceil: 'open', skirt: '#0e0b16', duct: '#17131f' }, surf: { ceil: 'open', skirt: '#6b4a33', duct: '#e8eef0' },
  office: { ceil: 'grid', skirt: '#3a3d42', ac: 2 }, apartment: { ceil: 'flat', skirt: '#6b5a48', cornice: '#f4efe6', ac: 1 },
  hotel: { ceil: 'cove', skirt: '#3a2a1e', cornice: '#f6efe2', ac: 1 }, vacant: { ceil: 'grid', skirt: '#6a6a6a', ac: 0 },
  guns: { ceil: 'open', skirt: '#1d1d1f', duct: '#7a7e84' }, safehouse: { ceil: 'flat', skirt: '#f2efe8', cornice: '#f6f3ec', ac: 0 },
};
// soft darkening where the walls meet the floor and the ceiling and up the back corners: light bouncing round a room
// reaches its edges least
function roomAO(k, u, kf = 0.3, kc = 0.2, kv = 0.2) {
  const A = k.L.ao, W2 = u.uw / 2, back = u.ud - 0.12, aL = -W2 + 0.12, aR = W2 - 0.12, f = 0.3;
  const P = (a, d, y) => k.W(a, d, y);
  const yf = 0.022, yc = HC - 0.003, e = 0.003, bw = 0.5, cw = 0.6, wh = 0.38, th = 0.55, vw = 0.5;
  A.quad(P(aL, back - bw, yf), P(aR, back - bw, yf), P(aR, back, yf), P(aL, back, yf), 0, 0, kf, kf);
  A.quad(P(aL + bw, f, yf), P(aL + bw, back, yf), P(aL, back, yf), P(aL, f, yf), 0, 0, kf, kf);
  A.quad(P(aR - bw, back, yf), P(aR - bw, f, yf), P(aR, f, yf), P(aR, back, yf), 0, 0, kf, kf);
  A.quad(P(aL, back - e, 0), P(aR, back - e, 0), P(aR, back - e, wh), P(aL, back - e, wh), kf, kf, 0, 0);
  A.quad(P(aL + e, f, 0), P(aL + e, back, 0), P(aL + e, back, wh), P(aL + e, f, wh), kf, kf, 0, 0);
  A.quad(P(aR - e, back, 0), P(aR - e, f, 0), P(aR - e, f, wh), P(aR - e, back, wh), kf, kf, 0, 0);
  A.quad(P(aL, back - e, HC - th), P(aR, back - e, HC - th), P(aR, back - e, HC), P(aL, back - e, HC), 0, 0, kc, kc);
  A.quad(P(aL + e, f, HC - th), P(aL + e, back, HC - th), P(aL + e, back, HC), P(aL + e, f, HC), 0, 0, kc, kc);
  A.quad(P(aR - e, back, HC - th), P(aR - e, f, HC - th), P(aR - e, f, HC), P(aR - e, back, HC), 0, 0, kc, kc);
  A.quad(P(aL, back - cw, yc), P(aR, back - cw, yc), P(aR, back, yc), P(aL, back, yc), 0, 0, kc, kc);
  A.quad(P(aL + cw, f, yc), P(aL + cw, back, yc), P(aL, back, yc), P(aL, f, yc), 0, 0, kc, kc);
  A.quad(P(aR - cw, back, yc), P(aR - cw, f, yc), P(aR, f, yc), P(aR, back, yc), 0, 0, kc, kc);
  A.quad(P(aL, f + cw, yc), P(aR, f + cw, yc), P(aR, f, yc), P(aL, f, yc), 0, 0, kc * 0.7, kc * 0.7);
  A.quad(P(aL, back - e, 0), P(aL + vw, back - e, 0), P(aL + vw, back - e, HC), P(aL, back - e, HC), kv, 0, 0, kv);
  A.quad(P(aR - vw, back - e, 0), P(aR, back - e, 0), P(aR, back - e, HC), P(aR - vw, back - e, HC), 0, kv, kv, 0);
  A.quad(P(aL + e, back - vw, 0), P(aL + e, back, 0), P(aL + e, back, HC), P(aL + e, back - vw, HC), 0, kv, kv, 0);
  A.quad(P(aR - e, back, 0), P(aR - e, back - vw, 0), P(aR - e, back - vw, HC), P(aR - e, back, HC), kv, 0, 0, kv);
}
// floor, walls, ceiling, skirting, cornice, the ceiling's own make-up
function roomShell(k, u, st, sh) {
  const W2 = u.uw / 2, D = u.ud, back = D - 0.12;
  const wp = st.wall[1] || 18;
  k.box(-W2, W2, 0.25, D, -0.03, 0.02, st.floor[0], { pat: st.floor[1], sc: st.floor[2], noAO: true }); // 2 cm above the block slab: no z-fighting with the lot paving under the shop
  k.box(-W2, W2, 0.25, D, HC, HC + 0.05, st.ceil, { pat: sh.ceil === 'grid' ? 15 : sh.ceil === 'open' ? 0 : 18, noAO: true });
  k.box(-W2, W2, back, D, 0, HC, st.wall[0], { pat: wp, noAO: true });
  k.box(-W2, -W2 + 0.12, 0.25, D, 0, HC, st.wall[0], { pat: wp, noAO: true });
  k.box(W2 - 0.12, W2, 0.25, D, 0, HC, st.wall[0], { pat: wp, noAO: true });
  const sk = sh.skirt || '#2a2a2c', skh = 0.1, t = 0.016;
  k.box(-W2 + 0.12, W2 - 0.12, back - t, back, 0, skh, sk, { noAO: true });
  k.box(-W2 + 0.12, -W2 + 0.12 + t, 0.3, back - t, 0, skh, sk, { noAO: true });
  k.box(W2 - 0.12 - t, W2 - 0.12, 0.3, back - t, 0, skh, sk, { noAO: true });
  if (sh.cornice) {
    for (const [o, y0] of [[0.05, HC - 0.09], [0.025, HC - 0.15]]) {
      k.box(-W2 + 0.12, W2 - 0.12, back - o, back, y0, HC, sh.cornice, { noAO: true });
      k.box(-W2 + 0.12, -W2 + 0.12 + o, 0.3, back - o, y0, HC, sh.cornice, { noAO: true });
      k.box(W2 - 0.12 - o, W2 - 0.12, 0.3, back - o, y0, HC, sh.cornice, { noAO: true });
    }
  }
  if (sh.ceil === 'cove') {
    // a dropped band round the edge; LED tape on its top lights the recess
    const bw = 0.55, y0 = HC - 0.32, y1 = HC - 0.13, c = st.ceil;
    const bands = [[-W2 + 0.12, W2 - 0.12, back - bw, back], [-W2 + 0.12, -W2 + 0.12 + bw, 0.3, back - bw], [W2 - 0.12 - bw, W2 - 0.12, 0.3, back - bw], [-W2 + 0.12 + bw, W2 - 0.12 - bw, 0.3, 0.3 + bw]];
    for (const [a0, a1, d0, d1] of bands) k.box(a0, a1, d0, d1, y0, y1, c, { pat: 18, noAO: true });
    for (const [a0, a1, d0, d1] of bands) k.box(a0, a1, d0, d1, y1 - 0.004, y1 + 0.004, c, { noAO: true, k: 1.0 });
    const ia0 = -W2 + 0.12 + bw, ia1 = W2 - 0.12 - bw, id0 = 0.3 + bw, id1 = back - bw, lc = '#ffe3b8', g = 0.045;
    k.box(ia0, ia1, id1 - g, id1 - g + 0.012, y1, y1 + 0.02, lc, { layer: 'glow', k: 1.3 });
    k.box(ia0, ia1, id0 + g - 0.012, id0 + g, y1, y1 + 0.02, lc, { layer: 'glow', k: 1.3 });
    k.box(ia0 + g - 0.012, ia0 + g, id0, id1, y1, y1 + 0.02, lc, { layer: 'glow', k: 1.3 });
    k.box(ia1 - g, ia1 - g + 0.012, id0, id1, y1, y1 + 0.02, lc, { layer: 'glow', k: 1.3 });
  }
  if (sh.ceil === 'open') openCeiling(k, u, st, sh);
}
// exposed ceiling: a spiral duct down the room on hangers, its grilles, a sprinkler main, a cable tray
function openCeiling(k, u, st, sh) {
  const W2 = u.uw / 2, back = u.ud - 0.12, dc = sh.duct || '#4a4c50';
  // (everything hangs below the steel beams under the deck, 0.35 m deep: see openDeck)
  const a = (u.doorA > 0 ? -1 : 1) * Math.min(W2 - 1.0, W2 * 0.5), y = HC - 0.63, r = 0.24;
  k.ductA = a; k.ceilTake(a - r - 0.1, a + r + 0.1, 0.4, back - 0.3);
  k.tube([a, 0.5, y], [a, back - 0.4, y], r, dc, { seg: 14, caps: true });
  for (let d = 0.9; d < back - 0.6; d += 1.2) k.tube([a, d, y], [a, d + 0.03, y], r + 0.012, dc, { seg: 14, k: 0.85 });    // seams
  for (let d = 1.4; d < back - 0.8; d += 2.4) {
    k.box(a - r - 0.01, a - r, d - 0.02, d + 0.02, y, HC, '#6a6d72');                                                 // hanger straps
    k.box(a + r, a + r + 0.01, d - 0.02, d + 0.02, y, HC, '#6a6d72');
  }
  for (let d = 2.2; d < back - 1.0; d += 3.2) {                                                                       // supply grilles on its side
    const s = a > 0 ? -1 : 1;
    k.box(a + s * (r - 0.02), a + s * (r + 0.015), d - 0.25, d + 0.25, y - 0.09, y + 0.05, '#2a2b2e');
    for (let q = -0.2; q <= 0.21; q += 0.05) k.box(a + s * (r + 0.015), a + s * (r + 0.02), d + q - 0.006, d + q + 0.006, y - 0.08, y + 0.04, '#8a8d92');
  }
  const pa = -a * 0.6, py = HC - 0.42;
  k.tube([pa, 0.6, py], [pa, back - 0.3, py], 0.03, '#b23026', { seg: 6 });                                         // sprinkler main
  for (let d = 1.6; d < back - 0.8; d += 2.6) { k.tube([pa, d, py], [pa, d, py - 0.12], 0.012, '#b23026', { seg: 5 }); k.cyl(pa, d, 0.025, py - 0.15, py - 0.12, '#c9a46a', { seg: 8, bot: true, noAO: true }); }
  const ta = a > 0 ? -W2 + 0.6 : W2 - 0.6;
  k.box(ta - 0.16, ta + 0.16, 0.6, back - 0.3, HC - 0.48, HC - 0.46, '#5a5d62');                                      // cable tray
  for (const s of [-1, 1]) k.box(ta + s * 0.16, ta + s * 0.165, 0.6, back - 0.3, HC - 0.48, HC - 0.42, '#5a5d62');
  for (let q = -0.1; q <= 0.11; q += 0.05) k.tube([ta + q, 0.6, HC - 0.44], [ta + q, back - 0.3, HC - 0.44], 0.012, k.pick(['#1d1d1f', '#2a2b2e', '#3a3d42', '#b0b4ba']), { seg: 4 });
  for (let d = 1.2; d < back - 0.6; d += 2.4) for (const s of [-1, 1]) k.box(ta + s * 0.165, ta + s * 0.175, d - 0.015, d + 0.015, HC - 0.48, HC, '#5a5d62', { noAO: true });   // its hangers
}
// the structure of an open ceiling, once the room's lights and fittings have taken their places under it: a
// corrugated steel deck (its ribs run front to back) on steel I-beams across the room about every 3 m, kept clear of
// the light fittings and track rails hanging there; painted like the deck
function openDeck(k, u, st) {
  const W2 = u.uw / 2, back = u.ud - 0.12, dc = st.ceil;
  for (let a = -W2 + 0.12 + 0.1; a < W2 - 0.12 - 0.1; a += 0.3) k.box(a - 0.05, a + 0.05, 0.3, back, HC - 0.05, HC, dc, { k: 0.9, noAO: true });
  // short things on the ceiling (fittings, rails) that a beam must miss; the long runs (duct, pipe, tray) pass under
  const busy = k.ceilUsed.filter((c) => c[3] - c[2] < u.ud * 0.5);
  const clear = (d) => !busy.some((c) => d + 0.25 > c[2] && d - 0.25 < c[3]);
  const fl = 0.09, yb = HC - 0.4, yt = HC - 0.05;
  for (let d = 1.6; d < back - 0.7;) {
    let at = null;
    for (let s = 0; s <= 0.9 && at === null; s += 0.1) for (const e of [d + s, d - s]) if (e > 1.0 && e < back - 0.6 && clear(e)) { at = e; break; }
    if (at === null) { d += 1.0; continue; }
    k.box(-W2 + 0.12, W2 - 0.12, at - fl, at + fl, yb, yb + 0.016, dc, { k: 0.82, noAO: true });             // bottom flange
    k.box(-W2 + 0.12, W2 - 0.12, at - 0.006, at + 0.006, yb + 0.016, yt - 0.016, dc, { k: 0.78, noAO: true });  // web
    k.box(-W2 + 0.12, W2 - 0.12, at - fl, at + fl, yt - 0.016, yt, dc, { k: 0.86, noAO: true });              // top flange
    for (const s of [-1, 1]) k.box(s * (W2 - 0.12) - (s > 0 ? 0.16 : 0), s * (W2 - 0.12) + (s > 0 ? 0 : 0.16), at - 0.13, at + 0.13, yb - 0.1, yt, dc, { k: 0.8, noAO: true });   // its bearing plates on the walls
    d = at + 3.0;
  }
}
// a four-way ceiling cassette air conditioner (every Korean shop has one): white panel, a louvred outlet on each side
// of the intake grille, a status light
function aircon(k, a, d) {
  const y = HC - 0.035;
  k.box(a - 0.46, a + 0.46, d - 0.46, d + 0.46, y, HC, '#f1f1ef', { noAO: true });
  for (const [a0, a1, d0, d1] of [[-0.34, 0.34, 0.29, 0.37], [-0.34, 0.34, -0.37, -0.29], [0.29, 0.37, -0.34, 0.34], [-0.37, -0.29, -0.34, 0.34]]) {
    k.box(a + a0, a + a1, d + d0, d + d1, y - 0.004, y, '#2a2c30');
    k.box(a + a0 + 0.01, a + a1 - 0.01, d + d0 + 0.012, d + d1 - 0.012, y - 0.018, y - 0.008, '#e8e8e6');             // the vane
  }
  k.box(a - 0.25, a + 0.25, d - 0.25, d + 0.25, y - 0.008, y, '#e2e2de');
  for (let q = -0.2; q <= 0.21; q += 0.04) k.box(a + q - 0.004, a + q + 0.004, d - 0.24, d + 0.24, y - 0.011, y - 0.008, '#bdbdb8');
  k.box(a + 0.38, a + 0.42, d + 0.38, d + 0.4, y - 0.006, y, '#5fd38a', { layer: 'glow', k: 1.2 });
}
function smokeDetector(k, a, d) {
  k.cyl(a, d, 0.065, HC - 0.04, HC, '#f4f4f2', { seg: 12, bot: true, noAO: true });
  k.cyl(a, d, 0.04, HC - 0.048, HC - 0.04, '#e8e8e4', { seg: 10, bot: true, noAO: true });
  k.cyl(a + 0.03, d, 0.005, HC - 0.05, HC - 0.047, '#ff3d2e', { layer: 'glow', seg: 5, bot: true });
}
function sprinkler(k, a, d) {
  k.cyl(a, d, 0.03, HC - 0.012, HC, '#e9ecef', { seg: 10, bot: true, noAO: true });
  k.cyl(a, d, 0.006, HC - 0.055, HC - 0.012, '#c9a46a', { seg: 5, noAO: true });
  k.cyl(a, d, 0.02, HC - 0.062, HC - 0.055, '#c9a46a', { seg: 8, bot: true, noAO: true });
}
function cctvDome(k, a, d) {
  k.cyl(a, d, 0.1, HC - 0.04, HC, '#f2f2f0', { seg: 14, bot: true, noAO: true });
  k.lathe(a, d, [[0.0, HC - 0.15], [0.05, HC - 0.143], [0.075, HC - 0.11], [0.085, HC - 0.07], [0.086, HC - 0.04]], '#141416', { seg: 14, top: false });
}
// the green running-man sign over an exit, in its white housing; along = a or d (the sign's face direction is n)
function exitSign(k, a, d, y, n) {
  const w = 0.4, h = 0.2, t = 0.06;
  if (n[1] !== 0) k.box(a - w / 2 - 0.02, a + w / 2 + 0.02, d - (n[1] > 0 ? 0 : t), d + (n[1] > 0 ? t : 0), y - h / 2 - 0.02, y + h / 2 + 0.02, '#f2f2f0', { noAO: true });
  else k.box(a - (n[0] > 0 ? 0 : t), a + (n[0] > 0 ? t : 0), d - w / 2 - 0.02, d + w / 2 + 0.02, y - h / 2 - 0.02, y + h / 2 + 0.02, '#f2f2f0', { noAO: true });
  k.decal('exit', 0, a + n[0] * (t + 0.003), d + n[1] * (t + 0.003), y, w, h, n, [0, 0, 1], { layer: 'glowTex', k: 1.05 });
  k.light(a + n[0] * 0.3, d + n[1] * 0.3, y, '#5fd38a', 0.25, 1.6, 0);
}
// a red extinguisher standing on the floor (s: the wall side it stands against: 'left', 'right', 'back'), its sign
// on the wall above
function extinguisher(k, a, d, wall) {
  k.lathe(a, d, [[0.0, 0.0], [0.072, 0.0], [0.078, 0.02], [0.078, 0.41], [0.068, 0.46], [0.035, 0.49], [0.022, 0.5]], '#c8221c', { seg: 12, ao: [0.08, 0.05, 0.45] });
  k.cyl(a, d, 0.018, 0.5, 0.55, '#2a2b2e', { seg: 6 });
  const fx = wall === 'back' ? [0, -1, 0] : wall === 'left' ? [1, 0, 0] : [-1, 0, 0];
  const lever = [-fx[1], fx[0], 0];
  k.tube([a, d, 0.555], [a + lever[0] * 0.09, d + lever[1] * 0.09, 0.565], 0.008, '#1d1d1f', { seg: 4 });
  k.tube([a - fx[0] * 0.02, d - fx[1] * 0.02, 0.53], [a - fx[0] * 0.07 + lever[0] * 0.05, d - fx[1] * 0.07 + lever[1] * 0.05, 0.26], 0.011, '#1d1d1f', { seg: 5 });
  k.decal('white', 0, a + fx[0] * 0.079, d + fx[1] * 0.079, 0.25, 0.09, 0.12, fx, [0, 0, 1], { tint: '#f4f0e0' });
  if (wall === 'back') k.onWall('back', a, 1.55, 0.2, 0.25, 'fire');
  else k.onWall(wall, d, 1.55, 0.2, 0.25, 'fire');
}
// a light switch / socket plate on a side wall
function wallPlate(k, s, d, y, n = 2) {
  const aw = s * (k.u.uw / 2 - 0.12);
  k.box(aw, aw - s * 0.012, d - 0.04 - (n - 1) * 0.035, d + 0.04 + (n - 1) * 0.035, y - 0.06, y + 0.06, '#f4f4f2', { noAO: true });
  for (let i = 0; i < n; i++) { const dd = d + (i - (n - 1) / 2) * 0.07; k.box(aw - s * 0.012, aw - s * 0.018, dd - 0.022, dd + 0.022, y - 0.035, y + 0.035, '#e8e8e4', { noAO: true }); }
}
// the OPEN neon in the window, facing the street (its black backing faces the room), and the opening hours on the glass
function openSign(k, a, y, hoursI) {
  k.box(a - 0.3, a + 0.3, 0.205, 0.22, y - 0.14, y + 0.14, '#0b0b0d', { noAO: true });
  k.decal('open', 0, a, 0.2, y, 0.56, 0.245, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 1.25 });
  k.tube([a - 0.2, 0.21, y + 0.14], [a - 0.2, 0.21, 3.4], 0.002, '#9a9a9a', { seg: 3 });
  k.tube([a + 0.2, 0.21, y + 0.14], [a + 0.2, 0.21, 3.4], 0.002, '#9a9a9a', { seg: 3 });
  k.light(a, 0.6, y, '#ff3d5a', 0.6, 2.2, 0);
  if (hoursI >= 0) k.decal('hours', hoursI, a + (a > k.u.doorA ? -0.55 : 0.55), 0.124, 1.45, 0.24, 0.336, [0, -1, 0], [0, 0, 1]);
}
// the fittings every room gets once the furniture is in: air-con, sprinklers, smoke detectors, a dome camera, the
// exit sign over the door, an extinguisher in a free corner, light switches, a door mat, signs in the window
function fittings(k, u, sh) {
  const W2 = u.uw / 2, D = u.ud, back = D - 0.12, kind = u.kind, dA = u.doorA;
  const KD = KINDS[kind] || { staff: u.staffLabel || null }, home = kind === 'safehouse';
  const lobby = !!KD.lobby, shop = !lobby && kind !== 'vacant' && !home;
  // ceiling: air-con cassettes, sprinkler heads on a 3 m grid, smoke detectors
  if (sh.ceil !== 'open') {
    const n = sh.ac ?? 1;
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? (dA > 0 ? -W2 * 0.35 : W2 * 0.35) : (i ? 1 : -1) * W2 * 0.42, d = n === 1 ? D * 0.42 : D * (i ? 0.62 : 0.34);
      if (!k.ceilBusy(a, d, 0.55)) aircon(k, a, d);
    }
    if (!home) for (let a = -W2 + 1.5; a < W2 - 0.8; a += 3.0) for (let d = 1.5; d < back - 0.6; d += 3.0) if (!k.ceilBusy(a + 0.31, d + 0.29, 0.1)) sprinkler(k, a + 0.31, d + 0.29);
  } else openDeck(k, u, STY[kind] || STY.store);
  for (const f of [0.3, 0.72]) if (!k.ceilBusy(-W2 * 0.1, D * f, 0.12)) smokeDetector(k, -W2 * 0.1 + 0.4, D * f);
  if (kind !== 'club' && kind !== 'vacant' && !home) cctvDome(k, dA > 0 ? -W2 + 0.45 : W2 - 0.45, back - 0.45);
  // exit sign over the door, on the header's inside face
  if (!home) exitSign(k, dA, 0.3, 3.75, [0, 1, 0]);
  // a staff door in a back corner (or a side wall near the back) for staffed shops that have none yet
  if (shop && KD.staff && !k.hasStaffDoor && kind !== 'club') {
    const order = dA > 0 ? [-1, 1] : [1, -1], tries = [];
    for (const s of order) tries.push(['back', s * (W2 - 0.74)]);
    for (const s of order) tries.push([s > 0 ? 'right' : 'left', back - 0.75]);
    for (const [wall, pos] of tries) {
      const fl = wall === 'back' ? [pos - 0.5, pos + 0.5, back - 1.1, back] : wall === 'right' ? [W2 - 1.1, W2, pos - 0.5, pos + 0.5] : [-W2, -W2 + 1.1, pos - 0.5, pos + 0.5];
      if (k.wallFree(wall, pos, 0.6) && k.free(...fl)) { SF.staffDoor(k, wall, pos); break; }
    }
  }
  // a poster or two that suit the shop on a free stretch of side wall
  const PK = { pharmacy: [8], surf: [9], bar: [11], store: [3], diner: [3], arcade: [1, 2], electronics: [2], liquor: [3], pizza: [3] }[kind];
  if (PK) {
    const left = PK.slice();
    for (const s of dA > 0 ? [-1, 1] : [1, -1]) for (let d = 1.7; d < back - 1.2 && left.length; d += 0.9) {
      const wall = s > 0 ? 'right' : 'left';
      if (k.wallFree(wall, d, 0.42)) k.framed(wall, d, 1.75, 0.5, 0.75, 'poster', left.shift());
    }
  }
  // extinguisher: a clear spot by a side wall near the front, else by the back wall
  const tries = [];
  for (const s of dA > 0 ? [-1, 1] : [1, -1]) for (const d of [0.75, 1.25, back - 0.5, back - 1.2, D * 0.5]) tries.push([s, d]);
  for (const [s, d] of tries) {
    const a = s * (W2 - 0.24);
    if (Math.abs(a - dA) < 1.6 && d < 1.6) continue;
    if (k.free(a - 0.14, a + 0.14, d - 0.14, d + 0.14) && k.wallFree(s > 0 ? 'right' : 'left', d, 0.25)) { extinguisher(k, a, d, s > 0 ? 'right' : 'left'); k.take(a - 0.15, a + 0.15, d - 0.15, d + 0.15); break; }
  }
  // light switches beside the door
  const ss = dA > 0 ? 1 : -1;
  if (k.wallFree(ss > 0 ? 'right' : 'left', 0.7, 0.15)) wallPlate(k, ss, 0.7, 1.25, 3);
  // door mat
  k.box(dA - 0.85, dA + 0.85, 0.32, 1.22, 0.02, 0.034, lobby ? '#3a2a22' : '#2b2c2e', { pat: 4, sc: 0.25, noAO: true });
  k.rugs.push([dA - 0.85, dA + 0.85, 0.32, 1.22]);
  // the window: OPEN neon and hours beside the door
  if (shop && KD.staff) {
    const side = dA > 0 ? -1 : 1, a = dA + side * 1.75;
    if (Math.abs(a) < W2 - 0.6) openSign(k, a, 2.15, kind === 'store' ? 0 : 1);
  }
}
// ---------- styles (floor colour, pattern, scale | wall colour, pattern) ----------
const STY = {
  store: { floor: ['#dcdad3', 11, 0.6], wall: ['#ece9e1', 0], ceil: '#f2f2ee' },
  liquor: { floor: ['#8a6a4c', 2, 1], wall: ['#e2d3bd', 18], ceil: '#f2ece2' },
  pharmacy: { floor: ['#eceff1', 11, 0.6], wall: ['#f4f7f8', 0], ceil: '#ffffff' },
  cafe: { floor: ['#8a6a4a', 2, 1], wall: ['#d7c3a5', 6], ceil: '#d9d5cd' },
  restaurant: { floor: ['#6e4f3a', 14, 1.0], wall: ['#7a2f2a', 9], ceil: '#efe6d8' },
  diner: { floor: ['#f2f2ee', 1, 0.45], wall: ['#f4e3c4', 7], ceil: '#f6f2ea' },
  pizza: { floor: ['#d6cfc0', 13, 1], wall: ['#f3efe4', 7], ceil: '#f2ede2' },
  bar: { floor: ['#7a5236', 2, 1], wall: ['#9a5a44', 6], ceil: '#1c1a19' },
  club: { floor: ['#18161c', 8, 1], wall: ['#141218', 0], ceil: '#0b0a0e' },
  clothes: { floor: ['#c9a27c', 14, 1.1], wall: ['#f3eee8', 0], ceil: '#ffffff' },
  electronics: { floor: ['#cfd3d8', 8, 1], wall: ['#e9ecef', 0], ceil: '#f5f6f7' },
  barber: { floor: ['#e8e8e8', 1, 0.4], wall: ['#2e3d4f', 9], ceil: '#f2f2f2' },
  laundry: { floor: ['#d3dadd', 21, 1], wall: ['#9ad1e8', 7], ceil: '#f2f6f8' },
  gym: { floor: ['#45474c', 20, 1], wall: ['#c4c8cc', 0], ceil: '#a4a8ae' },
  bank: { floor: ['#d9d4c8', 3, 1.5], wall: ['#e8e2d4', 9], ceil: '#faf8f2' },
  tattoo: { floor: ['#d4d4d2', 13, 1], wall: ['#d8d0c8', 6], ceil: '#3a3a3e' },
  arcade: { floor: ['#1c1530', 4, 0.6], wall: ['#2a2140', 0], ceil: '#16121f' },
  surf: { floor: ['#b8936a', 2, 1], wall: ['#e9f6f5', 22], ceil: '#ffffff' },
  office: { floor: ['#d9d4ca', 12, 1], wall: ['#e9e6df', 0], ceil: '#f7f6f2' },
  apartment: { floor: ['#cfc6b6', 12, 1], wall: ['#efe7da', 9], ceil: '#f7f3ea' },
  hotel: { floor: ['#e6dccb', 3, 1.4], wall: ['#f2e2d0', 19], ceil: '#fff8ee' },
  vacant: { floor: ['#9c9a95', 8, 1], wall: ['#d8d5cf', 0], ceil: '#e2e0dc' },
  guns: { floor: ['#8f8b84', 8, 1], wall: ['#b8b0a2', 9], ceil: '#8e9196' },
  safehouse: { floor: ['#9a7650', 2, 1], wall: ['#ece6da', 18], ceil: '#f6f3ec' },
};

// how much light the ceiling fittings give (bars, clubs, arcades and tattoo parlours have none: their own lamps only),
// and which kinds get small round downlights instead of square panels
const LUM = { store: 1.15, pharmacy: 1.2, liquor: 1.35, cafe: 1.05, restaurant: 0.8, diner: 1.0, pizza: 0.95, clothes: 1.1, electronics: 1.1, barber: 1.0, laundry: 1.0, gym: 1.6, bank: 0.9, surf: 1.0, office: 1.0, apartment: 0.7, hotel: 0.45, tattoo: 1.15, bar: 0.5, vacant: 0, guns: 1.45, safehouse: 0.8 };
const CANS = new Set(['cafe', 'restaurant', 'hotel', 'apartment', 'bank', 'bar']);
// the ceiling lights: lay-in 'panel's in the grid ceilings, recessed 'can' downlights in plaster, 'linear' LED bars on
// cables under an open ceiling, a 'track' of spots, surface 'spot' cylinders on rods
const FIXTURE = { store: 'panel', pharmacy: 'panel', electronics: 'panel', laundry: 'panel', office: 'panel', vacant: 'panel',
  liquor: 'can', restaurant: 'can', diner: 'can', pizza: 'can', clothes: 'can', barber: 'can', bank: 'can', hotel: 'can', apartment: 'can',
  cafe: 'track', bar: 'spot', gym: 'linear', tattoo: 'linear', surf: 'linear', guns: 'linear', safehouse: 'can' };
function ceilingLight(k, fix, a, d, col) {
  if (fix === 'panel') {
    // on the ceiling grid (world 0.6 m): the long side across two tiles
    const [x, z] = k.P(a, d), F = k.u.F, alongX = Math.abs(F.rx) > 0.5;
    const sx = alongX ? Math.round(x / 0.6) * 0.6 : (Math.floor(x / 0.6) + 0.5) * 0.6;
    const sz = alongX ? (Math.floor(z / 0.6) + 0.5) * 0.6 : Math.round(z / 0.6) * 0.6;
    [a, d] = k.local(sx, sz);
    k.box(a - 0.6, a + 0.6, d - 0.3, d + 0.3, HC - 0.012, HC, '#d6d8da', { noAO: true });
    k.decal('panel', 0, a, d, HC - 0.0125, 1.18, 0.58, [0, 0, -1], [0, 1, 0], { layer: 'glowTex', tint: col, k: 1.1 });
    k.ceilTake(a - 0.62, a + 0.62, d - 0.32, d + 0.32);
  } else if (fix === 'can') {
    k.cyl(a, d, 0.125, HC - 0.01, HC, '#ecebe6', { seg: 16, bot: true, noAO: true });
    k.cyl(a, d, 0.092, HC - 0.016, HC - 0.01, col, { layer: 'glow', seg: 16, bot: true });
    k.ceilTake(a - 0.14, a + 0.14, d - 0.14, d + 0.14);
  } else if (fix === 'spot') {
    k.box(a - 0.008, a + 0.008, d - 0.008, d + 0.008, HC - 0.52, HC, '#1a1a1a');
    k.cyl(a, d, 0.07, HC - 0.7, HC - 0.52, '#1d1d1f', { seg: 12 });
    k.cyl(a, d, 0.055, HC - 0.705, HC - 0.7, col, { layer: 'glow', seg: 12, bot: true });
    k.ceilTake(a - 0.1, a + 0.1, d - 0.1, d + 0.1);
  } else if (fix === 'linear') {
    if (k.ductA !== undefined && Math.abs(a - k.ductA) < 0.7) a = k.ductA + (a < k.ductA ? -0.75 : 0.75);
    const y = HC - 0.85;
    for (const q of [-0.6, 0.6]) k.tube([a, d + q, y + 0.06], [a, d + q, HC], 0.0025, '#8a8d92', { seg: 3 });
    k.box(a - 0.035, a + 0.035, d - 0.8, d + 0.8, y, y + 0.06, '#26272a');
    k.box(a - 0.026, a + 0.026, d - 0.78, d + 0.78, y - 0.004, y, col, { layer: 'glow', k: 1.12 });
    k.ceilTake(a - 0.1, a + 0.1, d - 0.85, d + 0.85);
  } else if (fix === 'track') {
    // (under an open ceiling the rail is fixed to the deck's ribs, 5 cm down)
    const H = k.ductA !== undefined ? HC - 0.05 : HC;
    k.box(a - 0.9, a + 0.9, d - 0.018, d + 0.018, H - 0.035, H, '#1d1d1f');
    for (const q of [-0.6, 0, 0.6]) {
      const tilt = q === 0 ? 0 : Math.sign(q) * 0.05;
      k.tube([a + q, d, H - 0.035], [a + q, d, H - 0.1], 0.01, '#1d1d1f', { seg: 5 });
      k.tube([a + q - tilt * 0.4, d - 0.05, H - 0.1], [a + q + tilt, d + 0.07, H - 0.22], 0.042, '#1d1d1f', { seg: 10, caps: true });
      k.tube([a + q + tilt * 1.02, d + 0.072, H - 0.222], [a + q + tilt * 1.06, d + 0.076, H - 0.226], 0.032, col, { seg: 10, caps: true, layer: 'glow' });
    }
    k.ceilTake(a - 0.95, a + 0.95, d - 0.1, d + 0.12);
  }
}
const DARK = new Set(['club', 'bar', 'arcade']);

// ---------- interior generator ----------
function buildInterior(u, art) {
  const k = new Kit(u, art);
  const W2 = u.uw / 2, D = u.ud, kind = u.kind;
  const st = STY[kind] || STY.store;
  const ext = '#2a2c30';
  u.spots = []; u.closed = [];   // closed: staff-only floor shut off on purpose [a0, a1, d0, d1] (tools/lab.js layoutCheck)
  // floor, ceiling, walls, skirting, cornice, the ceiling's make-up
  const sh = SHELL[kind] || SHELL.store;
  roomShell(k, u, st, sh);
  // storefront: kick plates, mullions, header, glass, door frame
  const dA = u.doorA, dg0 = dA - 0.95, dg1 = dA + 0.95;
  for (const [a0, a1] of [[-W2, dg0], [dg1, W2]]) {
    if (a1 - a0 < 0.05) continue;
    k.box(a0, a1, 0.02, 0.28, 0, 0.42, ext);
    k.box(a0, a1, 0.13, 0.17, 0.42, 3.4, '#ffffff', { layer: 'glass' });
    for (let a = a0; a <= a1 + 0.01; a += Math.max(1.4, (a1 - a0) / Math.max(1, Math.round((a1 - a0) / 2.2)))) k.box(a - 0.05, a + 0.05, 0.08, 0.22, 0.42, 3.4, ext);
  }
  k.box(-W2, W2, 0.0, 0.3, 3.4, UNIT_H, ext);
  k.box(dg0 - 0.06, dg0, 0.05, 0.25, 0, 3.4, '#1c1d20');
  k.box(dg1, dg1 + 0.06, 0.05, 0.25, 0, 3.4, '#1c1d20');
  k.box(dg0 - 0.06, dg1 + 0.06, 0.05, 0.25, 3.05, 3.4, '#1c1d20');
  k.box(dg0, dg1, 0.0, 0.25, -0.02, 0.01, '#3a3d44');
  roomLights(k, u);
  furnishUnit(k, u);
  fittings(k, u, sh);
  roomAO(k, u);
  return k;
}
// the room inside one of the old free-standing shops (world/interiors.js stands the building round it: walls, roof,
// storefront glass and doors, always there). Linings cover the backs of the building's front pillars and header, or in
// the safehouse the inside of its front wall round the windows and the door, with reveals, sills and skirting.
function legacyInterior(u, art) {
  const k = new Kit(u, art);
  const W2 = u.uw / 2, kind = u.kind, dA = u.doorA;
  const st = STY[kind] || STY.store, sh = SHELL[kind] || SHELL.store;
  u.spots = []; u.closed = [];
  roomShell(k, u, st, sh);
  const home = !!u.windows, lc = home ? st.wall[0] : '#2a2c30', wp = home ? st.wall[1] || 18 : 0;
  const lin = (a0, a1, y0, y1) => { if (a1 - a0 > 0.005 && y1 - y0 > 0.005) k.box(a0, a1, 0.28, 0.3, y0, y1, lc, { pat: wp, noAO: true }); };
  lin(-W2, W2, 3.4, HC);
  if (!home) for (const s of [-1, 1]) lin(s > 0 ? u.glassW : -W2, s > 0 ? W2 : -u.glassW, 0, 3.4);
  else {
    const g0 = dA - 1.01, g1 = dA + 1.01;
    const cuts = [...u.windows.map(([a0, a1]) => [a0, a1, 1.2, 2.8]), [g0, g1, 0, 3.05]].sort((p, q) => p[0] - q[0]);
    let a = -W2;
    for (const [a0, a1, y0, y1] of cuts) { lin(a, a0, 0, 3.4); lin(a0, a1, 0, y0); lin(a0, a1, y1, 3.4); a = a1; }
    lin(a, W2, 0, 3.4);
    for (const [a0, a1] of u.windows) {
      k.box(a0, a0 + 0.02, 0.17, 0.3, 1.2, 2.8, lc, { noAO: true });
      k.box(a1 - 0.02, a1, 0.17, 0.3, 1.2, 2.8, lc, { noAO: true });
      k.box(a0, a1, 0.17, 0.3, 2.78, 2.8, lc, { noAO: true });
      k.box(a0 - 0.08, a1 + 0.08, 0.17, 0.35, 1.17, 1.22, '#f4f1ea', { noAO: true });
    }
    for (const [a0, a1] of [[-W2 + 0.12, g0], [g1, W2 - 0.12]]) k.box(a0, a1, 0.3, 0.316, 0, 0.1, sh.skirt || '#2a2a2c', { noAO: true });
  }
  roomLights(k, u);
  furnishUnit(k, u);
  fittings(k, u, sh);
  roomAO(k, u);
  return k;
}
// ceiling lights for a room of this kind (fittings and the lamps of its shader)
function roomLights(k, u) {
  const W2 = u.uw / 2, D = u.ud, kind = u.kind;
  // ceiling lights, warm or cool by kind: square panels in shops, small round downlights in lobbies, restaurants
  // and cafes. Each fitting (or group of fittings in a big room) is a real light in the unit's shader.
  const dark = kind === 'club' || kind === 'arcade';
  const lightCol = kind === 'bar' ? '#ffc890' : kind === 'store' || kind === 'pharmacy' || kind === 'laundry' || kind === 'electronics' || kind === 'gym' ? '#f2f8ff' : '#fff1d6';
  const lum = LUM[kind] ?? 1, fix = FIXTURE[kind] || 'panel', big = fix === 'panel' || fix === 'linear';
  u.canGrid = null;
  if (!dark && lum > 0) {
    const as = [], ds = [], sa = big ? 3.2 : 2.4, sd = big ? 3.4 : 2.6;
    for (let a = -W2 + (big ? 2.2 : 1.6); a < W2 - (big ? 1.5 : 1.2); a += sa) as.push(a);
    for (let d = big ? 2.4 : 2.0; d < D - 1.2; d += sd) ds.push(d);
    if (!as.length) as.push(0);
    for (const a of as) for (const d of ds) ceilingLight(k, fix, a, d, lightCol);
    if (fix === 'can') u.canGrid = [as[0], sa, ds[0], sd, as.length, ds.length];
    let ga = 1, gd = 1;
    while (Math.ceil(as.length / ga) * Math.ceil(ds.length / gd) > 8) { if (gd <= ga) gd++; else ga++; }
    const per = 0.6 * sa * sd * lum;
    for (let i = 0; i < as.length; i += ga) for (let j = 0; j < ds.length; j += gd) {
      const g1 = as.slice(i, i + ga), g2 = ds.slice(j, j + gd);
      const am = g1.reduce((s, v) => s + v, 0) / g1.length, dm = g2.reduce((s, v) => s + v, 0) / g2.length;
      // (linear pendants under an open ceiling send a third of their light up: pools of light on the deck over them)
      k.light(am, dm, fix === 'linear' ? HC - 0.9 : fix === 'spot' ? HC - 0.75 : HC - 0.12, lightCol, per * g1.length * g2.length, 7 + 2 * Math.max(g1.length, g2.length), fix === 'linear' ? -0.3 : 1);
    }
  }
}
// the furniture of one kind of room (also used by the old free-standing shops, world/interiors.js)
function furnishUnit(k, u) {
  const W2 = u.uw / 2, D = u.ud, kind = u.kind, dA = u.doorA;
  const back = D - 0.12;
  const R = (a, b) => k.r(a, b);
  switch (kind) {
    case 'store': {
      // a 24-hour convenience store: the counter by the window on the far side from the door with the lit cigarette
      // wall behind the clerk, glass-door drink coolers along the back, island shelving, the window counter with
      // stools and an ice-cream chest, the ATM and the noodle corner by the door, a staff door in the back corner
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12), wD = sd * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24;   // x: distance from the counter-side wall
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const cLen = Math.min(3.2, u.uw * 0.3), [cA0, cA1] = span(0, cLen);
      SF.shopCounter(k, cA0, cA1, 2.05, 2.7, { body: '#f4f3ee', top: '#2c2d30', band: '#e8302f' });
      const posA = X(cLen * 0.38);
      SF.posTerminal(k, posA, 2.42);
      SF.impulseRack(k, X(cLen * 0.62), 2.12);
      SF.warmer(k, X(cLen - 0.4), 2.42);
      u.counter = { a: posA, d: 2.4 }; u.staff = { a: posA, d: 3.35 };
      SF.cigCabinet(k, cA0, cA1, 4.0);
      SF.wallShelves(k, 'a', cA0, cA1, 4.34, 2.1, [1, 1, 0], { s: 1, take: false, head: 3 });
      // the back wall: staff door in the corner, then coolers (an open chiller of lunch boxes at the far end)
      const cf = back - 0.74;
      SF.staffDoor(k, 'back', X(0.8));
      const kx0 = 1.55, chill = xMax - kx0 > 6 ? 2.3 : 0;
      SF.coolers(k, ...span(kx0, xMax - chill), back, { head: 1 });
      if (chill) SF.wallShelves(k, 'a', ...span(xMax - chill + 0.04, xMax), back, 2.0, [0, 1, 1], { dep: 0.7, head: 9, lit: true, back: '#2a2b2e', end: '#2a2b2e' });
      // door side: ATM by the window, the noodle corner, then household goods on the wall
      SF.atm(k, X(xMax - 0.3), 1.75, [sg, 0, 0]);
      SF.noodleStation(k, wD, 3.1, sd);
      if (cf - 1.25 - 4.0 > 1.2) SF.wallShelves(k, 'd', 4.0, cf - 1.25, wD, 2.0, [2, 2, 5], { s: -sd, head: 2 });
      // counter side, behind the cash wrap
      const side = cf - 1.25 - 5.0 > 1.2;
      if (side) SF.wallShelves(k, 'd', 5.0, cf - 1.25, wC, 2.0, [5, 2, 3], { s: -sg });
      // the window: ice-cream chest next to the counter, then the window counter up to the door
      const winEnd = u.uw - 3.43;
      let wx = cLen + 0.3;
      if (winEnd - wx > 3.4) { SF.iceChest(k, X(wx + 0.75), 0.74); wx += 1.85; }
      if (winEnd - wx > 1.4) { SF.windowBar(k, ...span(wx, winEnd)); u.spots.push({ a: X((wx + winEnd) / 2), d: 1.3, h: Math.PI, pose: 'drink' }); }
      // island shelving: past the cash wrap near the front, from the side shelves further back
      const xg1 = xMax - 2.05, cats = [[0, 0, 1], [1, 1, 0], [2, 2, 5], [0, 1, 5]], heads = [0, 3, 2, -1];
      for (let d = 3.3, r = 0; d + 0.42 + 1.2 < cf; d += 2.1, r++) {
        const xg0 = d - 0.42 < 4.76 + 1.2 ? cLen + 1.5 : side ? 1.72 : 1.2;
        if (xg1 - xg0 < 1.2) continue;
        const parts = xg1 - xg0 > 5.2 ? [[xg0, (xg0 + xg1) / 2 - 0.6], [(xg0 + xg1) / 2 + 0.6, xg1]] : [[xg0, xg1]];
        for (const [p0, p1] of parts) SF.gondola(k, ...span(p0, p1), d, r === 0 ? 1.55 : 1.75, cats[r % 4], { head: heads[r % 4], catsB: cats[(r + 1) % 4] });
        SF.endCap(k, X(xg1), d, -sg, r === 0 ? 1.55 : 1.75, [0, 4, 1]);
        u.spots.push({ a: X(R(xg0 + 0.5, xg1 - 0.5)), d: d - 0.95, h: 0, pose: 'browse' });
      }
      u.spots.push({ a: X(R(kx0 + 0.6, xMax - chill - 0.6)), d: cf - 0.7, h: 0, pose: 'browse' });
      break;
    }
    case 'liquor': {
      // a bottle shop: the counter on the far side from the door with the lit premium shelf behind the clerk, whisky
      // and the beer / soju coolers along the back, wine on the side walls and on low islands
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12), wD = sd * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const cLen = Math.min(2.8, u.uw * 0.27), [cA0, cA1] = span(0, cLen);
      SF.shopCounter(k, cA0, cA1, 2.0, 2.65, { body: '#3a2a1e', top: '#1b1916', pat: 22, sc: 1 });
      const posA = X(cLen * 0.42);
      SF.posTerminal(k, posA, 2.36);
      u.counter = { a: posA, d: 2.33 }; u.staff = { a: posA, d: 3.3 };
      const wood = { back: '#6a4a32', end: '#4e3626', board: '#8a6646', lip: '#3a2a1e', lit: true };
      SF.wallShelves(k, 'a', cA0, cA1, 4.3, 2.3, null, { ...wood, s: -1, take: false, head: 5, lit: true, fill: SF.bottleFill(k, ['whisky', 'whisky', 'gin', 'wine']) });
      SF.wallShelves(k, 'a', cA0, cA1, 4.3, 1.9, null, { ...wood, lit: false, s: 1, take: false, fill: SF.bottleFill(k, ['soju', 'soju', 'beer']) });
      // the back wall: staff door, whisky, then the coolers
      const cf = back - 0.74, xw = Math.max(2.6, xMax * 0.5);
      SF.staffDoor(k, 'back', X(0.8), '#5a3e2a');
      SF.wallShelves(k, 'a', ...span(1.45, xw), back, 2.4, null, { ...wood, head: 5, lit: true, fill: SF.bottleFill(k, ['whisky', 'gin', 'whisky', 'whisky']) });
      SF.coolers(k, ...span(xw + 0.05, xMax), back, { types: ['beer', 'can', 'beer', 'soju', 'beer'], head: 6 });
      // wine on the side walls
      const wine = SF.bottleFill(k, ['wine']);
      if (back - 1.65 - 5.0 > 1.2) SF.wallShelves(k, 'd', 5.0, back - 1.65, wC, 2.2, null, { ...wood, s: -sg, fill: wine });
      if (cf - 1.2 - 1.5 > 1.2) SF.wallShelves(k, 'd', 1.5, cf - 1.2, wD, 2.2, null, { ...wood, s: -sd, fill: wine, head: 5 });
      // low wine islands
      const xg1 = xMax - 0.42 - 1.3;
      for (let d = 3.3; d + 0.42 + 1.25 < cf; d += 2.2) {
        const xg0 = d - 0.42 < 4.72 + 1.2 ? cLen + 1.4 : 1.72;
        if (xg1 - xg0 < 1.2) continue;
        const parts = xg1 - xg0 > 4.6 ? [[xg0, (xg0 + xg1) / 2 - 0.6], [(xg0 + xg1) / 2 + 0.6, xg1]] : [[xg0, xg1]];
        for (const [p0, p1] of parts) SF.gondola(k, ...span(p0, p1), d, 1.45, null, { ...wood, fill: wine, fillB: SF.bottleFill(k, ['wine', 'wine', 'whisky']) });
        u.spots.push({ a: X(R(xg0 + 0.5, xg1 - 0.5)), d: d - 0.95, h: 0, pose: 'browse' });
      }
      u.spots.push({ a: X(R(xw + 0.6, xMax - 0.6)), d: cf - 0.7, h: 0, pose: 'browse' });
      break;
    }
    case 'pharmacy': {
      // a pharmacy: the dispensing counter across the back with boxed medicine on the shelves behind, a lit green
      // cross, a small drinks cooler, health products on the side walls and on low islands
      const cD0 = back - 2.3, cD1 = back - 1.65;
      SF.shopCounter(k, -2.4, 2.4, cD0, cD1, { body: '#ffffff', top: '#d8e6dd', band: '#14935a' });
      SF.posTerminal(k, 1.0, cD0 + 0.36);
      SF.impulseRack(k, -0.9, cD0 + 0.08);
      u.counter = { a: 0, d: cD0 + 0.33 }; u.staff = { a: 0, d: back - 1.1 };
      SF.wallShelves(k, 'a', -2.8, 2.8, back, 2.3, [3, 3, 3, 2], { head: 10 });
      k.box(-0.27, 0.27, back - 0.04, back, 2.98, 3.52, '#f4f7f8', { noAO: true });
      k.box(-0.08, 0.08, back - 0.06, back - 0.04, 3.03, 3.47, '#33e07a', { layer: 'glow', k: 1.4 });
      k.box(-0.22, 0.22, back - 0.06, back - 0.04, 3.17, 3.33, '#33e07a', { layer: 'glow', k: 1.4 });
      k.light(0, back - 0.6, 3.2, '#4dff88', 1.4, 3.0, 0);
      const nd = Math.floor((W2 - 0.12 - 2.95 - 0.05) / 0.74);
      if (nd >= 1) SF.coolers(k, 2.95, 2.95 + nd * 0.74, back, { types: ['pet', 'can', 'pet', 'can'], head: 1 });
      for (const s of [-1, 1]) if (back - 2.1 - 1.6 > 1.2) SF.wallShelves(k, 'd', 1.6, back - 2.1, s * (W2 - 0.12), 2.1, s > 0 ? [3, 2, 2] : [3, 3, 2], { s: -s, head: s > 0 ? 7 : 4 });
      const g0 = -W2 + 1.75, g1 = W2 - 1.75;
      for (let d = 2.7, r = 0; d + 0.42 + 1.4 < cD0; d += 2.1, r++) {
        if (g1 - g0 < 1.2) break;
        const parts = g1 - g0 > 4.8 ? [[g0, -0.6], [0.6, g1]] : [[g0, g1]];
        for (const [p0, p1] of parts) SF.gondola(k, p0, p1, d, 1.45, r % 2 ? [3, 2] : [3, 3, 5], { head: r % 2 ? 7 : 11 });
        u.spots.push({ a: R(g0 + 0.5, g1 - 0.5), d: d - 0.95, h: 0, pose: 'browse' });
      }
      break;
    }
    case 'cafe': {
      // a specialty coffee bar: the counter on the far side from the door (a lit pastry case at its open end, the till,
      // grinders and the espresso machine facing the barista, take-away cups waiting at the wall end), a back bar with a
      // brewer, a blender, syrups and pitchers under shelves of beans, jars and cups, the menu board over it; a window
      // bar, tables, a sofa in the back corner, plants, a poster, beans and mugs for sale
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', wDs = sd > 0 ? 'right' : 'left';
      const cw = Math.min(4.6, Math.max(3.6, u.uw * 0.4)), d0 = back - 2.55, d1 = back - 1.9, dm = (d0 + d1) / 2;
      const wood = k.pick(['#5a3c28', '#3a2a20', '#7a5a3e']), stone = '#e4ddd0';
      SF.shopCounter(k, ...span(0, cw - 1.25), d0, d1, { body: wood, top: stone, pat: 22, topPat: 12, topSc: 0.6 });
      FO.pastryCase(k, ...span(cw - 1.25, cw), d0, d1, wood);
      FO.espresso(k, X(cw - 2.95), dm, 1.0, 1, k.pick(['#b3262b', '#1f3d5a', '#2a2b2e', '#d9c9a8']));
      FO.grinder(k, X(cw - 2.25), dm - 0.04, 1.0, 1); FO.grinder(k, X(cw - 2.0), dm - 0.04, 1.0, 1);
      const posA = X(cw - 1.6);
      SF.posTerminal(k, posA, dm + 0.05, 1.0);
      u.counter = { a: posA, d: dm }; u.staff = { a: posA, d: back - 1.2 };
      k.lathe(X(cw - 1.95), dm - 0.24, [[0.05, 1.0], [0.055, 1.14], [0.05, 1.15]], '#ffffff', { seg: 10, layer: 'glass' });   // tip jar
      for (let i = 0, x = 0.25; i < 4 && x < cw - 3.5; i++, x += 0.16) {                                                     // take-away cups
        k.lathe(X(x), dm - 0.15, [[0.03, 1.0], [0.042, 1.15]], '#f4f0e6', { seg: 10 });
        k.cyl(X(x), dm - 0.15, 0.044, 1.06, 1.1, '#b08a5a', { seg: 10, noAO: true });
        k.cyl(X(x), dm - 0.15, 0.045, 1.15, 1.165, '#2a2b2e', { seg: 10, noAO: true });
      }
      // the back bar
      SF.shopCounter(k, ...span(0, cw), back - 0.62, back, { h: 0.92, body: '#2a2b2e', top: stone, topPat: 12, topSc: 0.6 });
      FO.coffeeWarmer(k, X(0.55), back - 0.3, 0.92);
      const bx = X(1.15);
      k.box(bx - 0.1, bx + 0.1, back - 0.4, back - 0.2, 0.92, 1.05, '#1d1d1f', { noAO: true });
      k.lathe(bx, back - 0.3, [[0.06, 1.05], [0.09, 1.3], [0.085, 1.31]], '#ffffff', { seg: 10, layer: 'glass', top: false });
      k.cyl(bx, back - 0.3, 0.088, 1.31, 1.35, '#1d1d1f', { seg: 10, noAO: true });
      for (let i = 0; i < 6; i++) {
        const sx = X(1.5 + i * 0.09);
        k.lathe(sx, back - 0.22, [[0.03, 0.92], [0.03, 1.12], [0.012, 1.16], [0.012, 1.2]], ['#7a3a1a', '#c98a1a', '#f2d2a0', '#5a1e2e', '#e8e0d0', '#3a6a2a'][i], { seg: 8, pat: 10 });
        k.tube([sx, back - 0.22, 1.2], [sx, back - 0.22, 1.26], 0.006, '#1d1d1f', { seg: 4 });
        k.tube([sx, back - 0.22, 1.26], [sx, back - 0.29, 1.26], 0.005, '#1d1d1f', { seg: 4 });
      }
      for (let i = 0; i < 3; i++) k.lathe(X(2.15 + i * 0.12), back - 0.3, [[0.035, 0.92], [0.045, 1.05], [0.04, 1.05], [0.03, 0.94], [0, 0.94]], '#d9dde3', { seg: 10, layer: 'metal' });
      for (let x = 2.6; x < cw - 0.2; x += 0.13) for (let j = 0; j < 2; j++) k.lathe(X(x), back - 0.36 + j * 0.13, [[0.03, 0.92], [0.04, 1.0], [0.034, 1.0], [0.026, 0.95], [0, 0.95]], '#f4f0e6', { seg: 8 });
      for (const y of [1.5, 1.92]) {
        k.box(...span(0.15, cw - 0.15), back - 0.3, back, y - 0.04, y, '#6a4a32', { pat: 2, noAO: true });
        for (let x = 0.3; x < cw - 0.3; x += k.r(0.17, 0.26)) {
          const t = k.rnd(), sx = X(x);
          if (t < 0.4) {
            k.box(sx - 0.06, sx + 0.06, back - 0.2, back - 0.1, y, y + 0.2, k.pick(['#b08a5a', '#1d1d1f', '#f4f0e6', '#7a3a1a']), { noAO: true });
            k.box(sx - 0.04, sx + 0.04, back - 0.202, back - 0.2, y + 0.05, y + 0.12, k.pick(['#f4f0e6', '#d9b25f', '#c8281e']), { noAO: true });
          } else if (t < 0.7) {
            k.lathe(sx, back - 0.15, [[0.05, y], [0.05, y + 0.16], [0.03, y + 0.18]], '#ffffff', { seg: 10, layer: 'glass' });
            k.cyl(sx, back - 0.15, 0.046, y, y + 0.12, '#3a2216', { seg: 10, noAO: true });
          } else for (let j = 0; j < 2; j++) k.lathe(sx + (j - 0.5) * 0.09, back - 0.15, [[0.03, y], [0.04, y + 0.08], [0.034, y + 0.08], [0.026, y + 0.03], [0, y + 0.03]], k.pick(['#f4f0e6', '#2a2b2e', '#c98a6a', '#5a7a6a']), { seg: 8 });
        }
      }
      FO.menuBoard(k, X(cw / 2), 2.85, Math.min(2.4, cw - 0.5), 'menuCafe');
      const shade = k.pick(['#2b2c30', '#d9c9a8', '#1f3d5a']);
      for (let i = 0; i < 3; i++) { const pa = X(cw * (i + 0.5) / 3); if (k.ductA === undefined || Math.abs(pa - k.ductA) > 0.4) pendant(k, pa, dm, '#ffd9a0', 2.55, 2.5, shade); }
      // the window bar on the counter side of the door
      const wb1 = xDoor - 1.4;
      if (wb1 - 0.3 > 1.3) SF.windowBar(k, ...span(0.3, wb1), '#8a6a4a');
      // a sofa and a low table in the back corner past the counter
      const sx0 = cw + 1.3, sw = Math.min(2.2, xMax - sx0 - 0.3);
      let tEnd = back - 1.2;
      if (sw >= 1.5) {
        const sa = X(sx0 + 0.1 + sw / 2);
        FN.sofa(k, sa, back - 0.5, sw, -1, k.pick(['#2e4a3e', '#6a3a2a', '#3a3f5a', '#8a6a4a']));
        table(k, sa, back - 1.35, Math.min(1.1, sw - 0.5), 0.55, '#3a2a1e', 0.45);
        u.spots.push({ a: sa - sw * 0.25, d: back - 0.55, h: Math.PI, sit: true, pose: 'drink' });
        tEnd = back - 2.3;
      }
      // two-seat tables (none in the queue at the counter or in the door's way)
      for (let x = 1.15; x < xMax - 0.95; x += 2.05) for (let d = 2.45; ; d += 1.95) {
        const lim = x - 0.95 < cw + 0.6 ? d0 - 1.25 : tEnd;
        if (d + 0.6 > lim) break;
        if (x > xDoor - 2.1 && d < 3.2) continue;
        const ta = X(x);
        table(k, ta, d, 0.7, 0.7, k.pick(['#e6dccb', '#f2efe8', '#c9a27c']));
        chair(k, ta - 0.62, d, 2, wood); chair(k, ta + 0.62, d, 3, wood);
        if (k.rnd() < 0.5) u.spots.push({ a: ta - 0.62, d, h: -Math.PI / 2, sit: true, pose: k.rnd() < 0.5 ? 'drink' : null });
      }
      // walls: a poster, beans and mugs for sale, a picture; plants
      if (k.wallFree(wDs, D * 0.45, 0.4)) k.framed(wDs, D * 0.45, 1.75, 0.56, 0.84, 'poster', 10);
      if (D * 0.45 + 2.05 < back - 1.0 && k.wallFree(wDs, D * 0.45 + 1.4, 0.7)) FO.productShelf(k, sd, D * 0.45 + 0.75, D * 0.45 + 2.05, 1.15, 3);
      if (k.wallFree(wCs, 2.6, 0.45)) k.framed(wCs, 2.6, 1.8, 0.7, 0.52, 'picture', Math.floor(k.rnd() * 8), '#2a2420', 0.03, 0.05);
      FN.plant(k, X(xMax - 0.35), 1.0, 1.1);
      FN.plant(k, X(cw + 0.55), back - 0.45, 0.9);
      u.spots.push({ a: X(Math.max(0.6, cw - 3.6)), d: d0 - 0.6, h: 0, pose: null });
      break;
    }
    case 'restaurant': {
      counter(k, -2.5, 2.5, back - 1.6, back - 1.0, '#3a2a20', '#2a1f18', 1.1);
      k.box(-2.0, 2.0, back - 0.13, back - 0.11, 1.4, 2.2, '#ffcf8a', { layer: 'glow', k: 0.8 }); // kitchen pass
      k.light(0, back - 0.5, 1.8, '#ffcf8a', 6, 4.5, 0);
      u.counter = { a: 0, d: back - 1.3 }; u.staff = { a: 0, d: back - 0.5 };
      for (let a = -W2 + 1.6; a < W2 - 1.4; a += 2.6) for (let d = 1.8; d < back - 2.6; d += 2.5) {
        if (Math.abs(a - dA) < 1.2 && d < 2.6) continue;
        table(k, a, d, 1.0, 1.0, '#f4efe6', 0.75, false);
        FN.tablecloth(k, a, d, 1.0, 1.0, 0.75);
        chair(k, a, d - 0.85, 0, '#3a2a20'); chair(k, a, d + 0.85, 1, '#3a2a20');
        FN.placeSetting(k, a, d - 0.3, 0.758, 1); FN.placeSetting(k, a, d + 0.3, 0.758, -1);
        FN.candle(k, a + 0.12, d, 0.758);
        if (k.rnd() < 0.55) u.spots.push({ a, d: d - 0.85, h: 0, sit: true, pose: null });
      }
      for (let a = -W2 + 1.5; a < W2 - 1; a += 3) pendant(k, a, D * 0.5, '#ffd28a', 2.7);
      for (const s of [-1, 1]) for (let d = 2.2; d < back - 1.5; d += 3.2) sconce(k, s, d, 2.2, '#ffcf8a', 3);
      plant(k, -W2 + 0.6, back - 0.6, 1.2);
      break;
    }
    case 'diner': {
      // a fifties diner: the long counter with a chrome edge and red stools, pies under glass domes, ketchup and
      // mustard; the back bar with coffee warmers and a milkshake mixer under the lit kitchen pass and the menu board;
      // red wainscot with a chrome rail, booths along the walls (none in the door's way), tables between, a jukebox
      const cD0 = back - 2.6, cD1 = back - 1.95, cDm = (cD0 + cD1) / 2, red = '#c0392b', chromeC = '#d9dde3';
      const side = dA > 0 ? -1 : 1;              // the wall away from the door
      for (const s of [-1, 1]) { const aw = s * (W2 - 0.12); k.box(Math.min(aw, aw - s * 0.015), Math.max(aw, aw - s * 0.015), 0.3, back, 0.1, 0.9, red, { noAO: true }); k.box(Math.min(aw, aw - s * 0.03), Math.max(aw, aw - s * 0.03), 0.3, back, 0.9, 0.94, chromeC, { layer: 'metal', noAO: true }); }
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.015, back, 0.1, 0.9, red, { noAO: true });
      SF.shopCounter(k, -W2 + 1.5, W2 - 1.5, cD0, cD1, { h: 1.05, body: red, top: '#e8e4dc', band: chromeC, topPat: 12, topSc: 0.5 });
      k.box(-W2 + 1.47, W2 - 1.47, cD0 - 0.06, cD0 - 0.05, 1.005, 1.05, chromeC, { layer: 'metal', noAO: true });
      for (let a = -W2 + 2.0; a <= W2 - 2.0; a += 0.75) SF.barStool(k, a, cD0 - 0.5, red, 0.74, [0, 1]);
      SF.posTerminal(k, 0, cDm + 0.05, 1.05);
      u.counter = { a: 0, d: cDm }; u.staff = { a: 0, d: back - 1.2 };
      for (let a = -W2 + 2.2; a < W2 - 2.0; a += 2.2) if (Math.abs(a) > 0.7) FO.pieDome(k, a, cDm + 0.05, 1.05);
      for (let a = -W2 + 1.75; a < W2 - 1.7; a += 1.5) {
        k.lathe(a, cD0 + 0.12, [[0.025, 1.05], [0.028, 1.2], [0.01, 1.24]], '#c8281e', { seg: 8, pat: 10 });
        k.lathe(a + 0.07, cD0 + 0.12, [[0.025, 1.05], [0.028, 1.2], [0.01, 1.24]], '#f2c14e', { seg: 8, pat: 10 });
        k.box(a + 0.14, a + 0.24, cD0 + 0.07, cD0 + 0.17, 1.05, 1.17, chromeC, { layer: 'metal', noAO: true });
      }
      for (let a = -W2 + 2.2; a < W2 - 1.8; a += 2.4) pendant(k, a, cDm, '#ffe2b0', 2.55, 2.5, chromeC);
      // the back bar, the kitchen pass, the menu
      SF.shopCounter(k, -W2 + 0.6, W2 - 0.6, back - 0.62, back, { h: 0.92, body: chromeC, top: '#e8e4dc' });
      for (const a of [-1.9, -1.35]) FO.coffeeWarmer(k, a, back - 0.3, 0.92);
      const ma = 1.5, mint = '#5ab89a';
      k.box(ma - 0.12, ma + 0.12, back - 0.4, back - 0.15, 0.92, 0.96, mint, { noAO: true });
      k.box(ma - 0.06, ma + 0.06, back - 0.22, back - 0.15, 0.96, 1.42, mint, { noAO: true });
      k.box(ma - 0.12, ma + 0.12, back - 0.4, back - 0.15, 1.42, 1.5, mint, { noAO: true });
      for (const x of [-0.07, 0.07]) k.lathe(ma + x, back - 0.3, [[0.035, 0.98], [0.045, 1.2], [0.042, 1.2], [0.033, 1.0], [0, 1.0]], chromeC, { seg: 10, layer: 'metal' });
      k.box(-0.9, 0.9, back - 0.01, back, 1.34, 1.98, '#ffcf8a', { layer: 'glow', k: 0.55 });
      k.box(-0.95, 0.95, back - 0.04, back, 1.98, 2.04, '#c3c7cc', { layer: 'metal', noAO: true });
      for (const s of [-1, 1]) k.box(s * 0.98 - 0.03, s * 0.98 + 0.03, back - 0.04, back, 1.3, 2.04, '#c3c7cc', { layer: 'metal', noAO: true });
      k.box(-0.95, 0.95, back - 0.3, back, 1.3, 1.34, chromeC, { layer: 'metal', noAO: true });
      for (const a of [-0.45, 0.45]) { k.cyl(a, back - 0.15, 0.06, 1.8, 1.9, '#2a2b2e', { seg: 10, noAO: true }); k.cyl(a, back - 0.15, 0.05, 1.79, 1.8, '#ff5a2a', { seg: 10, layer: 'glow', bot: true, noAO: true }); }
      k.tube([-0.85, back - 0.05, 1.93], [0.85, back - 0.05, 1.93], 0.006, '#c3c7cc', { seg: 4, layer: 'metal' });
      for (let i = 0; i < 5; i++) k.decal('white', 0, -0.66 + i * 0.32 + k.r(-0.04, 0.04), back - 0.056, 1.86, 0.08, 0.12, [0, -1, 0], [0, 0, 1], { tint: '#fbfaf2' });
      k.light(0, back - 0.6, 1.6, '#ffcf8a', 2.5, 3.5, 0);
      FO.menuBoard(k, 0, 2.85, Math.min(2.8, u.uw - 3.0), 'menuDiner');
      // booths along both walls, kept out of the door's way; the jukebox by the window on the far wall
      const bc = k.pick([red, '#2a8a8a', '#d9a02a']);
      for (const s of [-1, 1]) {
        const a = s * (W2 - 1.0), start = s === side ? 2.75 : 3.75;
        for (let d = start; d + 1.1 < cD0 - 0.9; d += 2.3) {
          booth(k, a, d - 0.7, 1.6, 1, bc); booth(k, a, d + 0.7, 1.6, -1, bc);
          table(k, a, d, 1.4, 0.7, '#f2f0ea');
          k.box(a - 0.71, a + 0.71, d - 0.36, d + 0.36, 0.71, 0.716, chromeC, { layer: 'metal', noAO: true });
          if (k.rnd() < 0.5) u.spots.push({ a, d: d - 0.7, h: 0, sit: true });
        }
      }
      FO.jukebox(k, side, 1.0, k.pick(['#7a2f6a', '#8a1f2a', '#1f4a6a']));
      // two-seat tables between the booth rows
      for (let a = -W2 + 3.0; a < W2 - 2.9; a += 1.9) for (let d = 1.9; d + 0.95 < cD0 - 1.2; d += 2.2) {
        if (Math.abs(a - dA) < 1.6 && d < 3.3) continue;
        table(k, a, d, 0.7, 0.7, '#f2f0ea'); chair(k, a, d - 0.62, 0, red); chair(k, a, d + 0.62, 1, red);
        if (k.rnd() < 0.4) u.spots.push({ a, d: d - 0.62, h: 0, sit: true });
      }
      k.box(-W2 + 0.2, W2 - 0.2, 0.32, 0.36, HC - 0.3, HC - 0.24, '#ff5fa2', { layer: 'glow', k: 2.2 });
      for (const s of [-1, 1]) k.light(s * W2 * 0.5, 0.7, HC - 0.3, '#ff5fa2', 3, 4.5, 0);
      break;
    }
    case 'pizza': {
      // a pizzeria: the wood-fired dome oven against the back wall with a steel prep table (ingredient pans, dough
      // balls, a peel) and the menu board beside it; the front counter with a heated case of whole pies, the till,
      // shakers and a stack of boxes; a drinks cooler past its end; booths along the wall, tables under enamel pendants,
      // a pie on a stand here and there
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wDs = sd > 0 ? 'right' : 'left';
      const kx = Math.min(xMax - 1.7, 6.4), d0 = back - 3.6, d1 = back - 2.95, dm = (d0 + d1) / 2;
      FO.domeOven(k, X(1.25), HC);
      const pk = X(2.38);
      k.tube([pk, back - 0.06, 0.62], [pk, back - 0.09, 1.75], 0.016, '#b08a5a', { seg: 6 });
      k.obox(pk, back - 0.07, 0.36, [1, 0, 0], [0, -0.05, 0.9987], 0.11, 0.26, 0.006, '#c9a46a');
      const p0 = 2.55, p1 = kx - 0.1;
      if (p1 - p0 > 0.9) {
        SF.shopCounter(k, ...span(p0, p1), back - 0.7, back, { h: 0.9, body: '#b9bdc2', top: '#d9dde3' });
        const pc = ['#c8281e', '#f2e6c8', '#3a7a2a', '#7a1f1a', '#1d1d1f', '#d9b88a', '#f2c14e'];
        for (let x = p0 + 0.12, i = 0; x < p1 - 0.12; x += 0.17, i++) k.box(...span(x - 0.075, x + 0.075), back - 0.25, back - 0.08, 0.86, 0.905, pc[i % pc.length], { noAO: true });
        for (let i = 0; i < 6 && p0 + 0.3 + i * 0.16 < p1 - 0.2; i++) k.lathe(X(p0 + 0.3 + i * 0.16), back - 0.48, [[0.065, 0.9], [0.06, 0.93], [0.035, 0.96], [0, 0.97]], '#f2e2c4', { seg: 10 });
        FO.menuBoard(k, X((p0 + p1) / 2), 2.75, Math.min(2.6, p1 - p0 - 0.1), 'menuPizza');
      }
      SF.shopCounter(k, ...span(0, kx), d0, d1, { h: 1.0, body: '#2e4a5e', top: '#2b2b2b', pat: 13, sc: 0.5, topPat: 12, band: '#c8281e' });
      const wx = Math.min(1.9, kx * 0.36);
      FO.sliceWarmer(k, ...span(0.2, wx), dm, 1.0);
      const posA = X(wx + 0.5);
      SF.posTerminal(k, posA, dm + 0.05, 1.0);
      u.counter = { a: posA, d: dm }; u.staff = { a: posA, d: d1 + 0.5 };
      for (let i = 0; i < 9; i++) { const bx = X(kx - 0.4) + k.r(-0.01, 0.01); k.box(bx - 0.21, bx + 0.21, dm - 0.21, dm + 0.21, 1.0 + i * 0.05, 1.048 + i * 0.05, i % 2 ? '#f4efe4' : '#e8dcc4', { noAO: true }); }
      for (const [x, c] of [[wx + 0.95, '#c8281e'], [wx + 1.1, '#f2e6c8'], [wx + 1.25, '#6a8a3a']]) {
        k.lathe(X(x), dm - 0.18, [[0.035, 1.0], [0.035, 1.11], [0.03, 1.13]], '#ffffff', { seg: 8, layer: 'glass' });
        k.cyl(X(x), dm - 0.18, 0.03, 1.0, 1.08, c, { seg: 8, noAO: true });
        k.cyl(X(x), dm - 0.18, 0.033, 1.13, 1.16, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
      }
      const cx1 = Math.min(xMax, kx + 0.3 + 2.22);
      if (cx1 - kx - 0.3 >= 0.74) SF.coolers(k, ...span(kx + 0.3, cx1), back, { types: ['can', 'pet', 'can', 'pet'], head: 1 });
      // booths along the counter-side wall, tables in rows
      const bc = k.pick(['#8a1f1a', '#2e4a3e', '#3a2418']);
      for (let dc = 1.6; dc + 1.08 < d0 - 0.3; dc += 2.3) {
        const ba = X(0.78);
        booth(k, ba, dc - 0.7, 1.4, 1, bc); booth(k, ba, dc + 0.7, 1.4, -1, bc);
        table(k, ba, dc, 1.2, 0.6, '#8a5a3a', 0.75, false);
        if (k.rnd() < 0.6) FO.pizzaOnStand(k, ba, dc, 0.75);
        pendant(k, ba, dc, '#ffd9a0', 2.45, 2.2, '#b3262b');
        if (k.rnd() < 0.5) u.spots.push({ a: ba, d: dc - 0.7, h: 0, sit: true });
      }
      for (let x = 2.4, ix = 0; x < xMax - 0.55; x += 1.75, ix++) for (let d = 1.75, iy = 0; ; d += 2.2, iy++) {
        const lim = x - 0.5 < kx + 0.3 ? d0 - 1.3 : back - (x - 0.5 < cx1 + 0.3 ? 1.9 : 0.9);
        if (d + 0.95 > lim) break;
        if (x > xDoor - 1.5 && d < 3.3) continue;
        const ta = X(x);
        const pie = k.rnd() < 0.35;
        table(k, ta, d, 0.8, 0.8, '#8a5a3a', 0.75, !pie);
        chair(k, ta, d - 0.68, 0, '#2b2b2b'); chair(k, ta, d + 0.68, 1, '#2b2b2b');
        if (pie) FO.pizzaOnStand(k, ta, d, 0.75);
        if ((ix + iy) % 2 === 0) pendant(k, ta, d, '#ffd9a0', 2.45, 2.6, '#b3262b');
        if (k.rnd() < 0.5) u.spots.push({ a: ta, d: d - 0.68, h: 0, sit: true });
      }
      for (let d = 2.4; d < back - 1.5; d += 2.6) if (k.wallFree(wDs, d, 0.45)) k.framed(wDs, d, 1.75, 0.7, 0.52, 'picture', Math.floor(k.rnd() * 8), '#3a2418', 0.035, 0.04);
      if (k.wallFree(wDs, back - 1.0, 0.3)) k.framed(wDs, back - 1.0, 1.7, 0.4, 0.6, 'chalkFood', 0, '#5a3a24', 0.04, 0);
      break;
    }
    case 'bar': {
      const ba = dA > 0 ? -W2 + 1.6 : W2 - 1.6, sgn = dA > 0 ? 1 : -1;
      // long bar along the side wall: a brass foot rail, beer taps facing the bartender
      k.box(ba - 0.5, ba + 0.5, 1.5, back - 1.2, 0, 1.05, '#3a2418', { col: true });
      k.box(ba - 0.6, ba + 0.6, 1.4, back - 1.1, 1.05, 1.11, '#6a3e22');
      k.tube([ba + sgn * 0.68, 1.55, 0.22], [ba + sgn * 0.68, back - 1.25, 0.22], 0.025, '#c9a46a', { seg: 8, layer: 'metal' });
      for (let d = 1.8; d < back - 1.3; d += 1.5) k.tube([ba + sgn * 0.5, d, 0.3], [ba + sgn * 0.68, d, 0.22], 0.012, '#c9a46a', { seg: 5, layer: 'metal' });
      const td = D * 0.42;
      k.box(ba - 0.06, ba + 0.06, td - 0.35, td + 0.35, 1.11, 1.42, '#c9ccd0', { layer: 'metal', noAO: true });
      k.box(Math.min(ba - sgn * 0.05, ba - sgn * 0.25), Math.max(ba - sgn * 0.05, ba - sgn * 0.25), td - 0.35, td + 0.35, 1.11, 1.13, '#2a2b2e', { noAO: true });
      for (let i = 0; i < 4; i++) {
        const dd = td - 0.27 + i * 0.18;
        k.tube([ba - sgn * 0.06, dd, 1.36], [ba - sgn * 0.13, dd, 1.36], 0.012, '#c9ccd0', { seg: 6, layer: 'metal' });
        k.tube([ba - sgn * 0.12, dd, 1.36], [ba - sgn * 0.12, dd, 1.56], 0.018, k.pick(['#1d1d1f', '#c8281e', '#f2c14e', '#2f6b3f']), { seg: 6, caps: true });
      }
      for (let d = 2.0; d < back - 1.4; d += 1.1) stool(k, ba + sgn * 0.9, d, '#202020', 0.78, [-sgn, 0]);
      for (let d = 2.3; d < back - 1.5; d += 1.6) pendant(k, ba, d, '#ffb86b', 2.35, 6, null); // bare filament bulbs over the bar
      k.box(ba + sgn * 0.52, ba + sgn * 0.55, 1.5, back - 1.2, 0.9, 0.93, '#ffa040', { layer: 'glow', k: 1.4 }); // amber strip under the bar top
      for (const f of [0.3, 0.65]) k.light(ba + sgn * 0.75, D * f, 0.85, '#ffa040', 3, 3.5, 0);
      const wa = dA > 0 ? -W2 + 0.12 : W2 - 0.12;
      for (let y = 1.2; y < 2.9; y += 0.55) {
        k.box(wa, wa + sgn * 0.35, 1.8, back - 1.4, y - 0.03, y, '#2a2a2a');
        k.box(wa + sgn * 0.02, wa + sgn * 0.04, 1.8, back - 1.4, y, y + 0.5, '#ffb35c', { layer: 'glow', k: 0.5 });
        for (let d = 1.9; d < back - 1.5; d += R(0.12, 0.2)) k.cyl(wa + sgn * 0.18, d, 0.04, y, y + R(0.22, 0.34), k.pick(['#2f6b3f', '#5a3a1e', '#7a1f2c', '#c9a46a', '#d6e8f2']), { seg: 6 });
      }
      for (const f of [0.35, 0.7]) k.light(wa + sgn * 0.6, D * f, 2.0, '#ffb35c', 5, 4.5, 0); // back-bar glow
      u.counter = { a: ba + sgn * 0.9, d: D * 0.5, side: sgn };
      u.staff = { a: dA > 0 ? -W2 + 0.75 : W2 - 0.75, d: D * 0.5 };
      // a pool table under its lamp with cues on the wall beside it, booths in front
      const pa = dA > 0 ? W2 - 3.2 : -W2 + 3.2;
      FO.poolTable(k, pa, back - 2.9);
      FO.billiardLamp(k, pa, back - 2.9, 1.72, HC);
      FO.cueRack(k, dA > 0 ? 1 : -1, back - 2.9);
      u.spots.push({ a: pa + (dA > 0 ? 1.15 : -1.15), d: back - 3.4, h: dA > 0 ? Math.PI / 2 : -Math.PI / 2, pose: 'drink' });
      // (booth pairs stop a good cue's length short of the pool table)
      for (let d = 1.6; d + 0.7 + 0.38 + 1.1 <= back - 2.9 - 1.38; d += 2.4) { booth(k, pa, d - 0.7, 1.6, 1, '#4a1e1e'); booth(k, pa, d + 0.7, 1.6, -1, '#4a1e1e'); table(k, pa, d, 1.2, 0.6, '#2a1f18'); pendant(k, pa, d, '#ffd9a0', 2.1, 4); if (k.rnd() < 0.6) u.spots.push({ a: pa, d: d - 0.7, h: 0, sit: true, pose: 'drink' }); }
      k.box(-1.04, 1.04, back - 0.08, back, 2.26, 3.44, '#111111', { noAO: true });
      k.decal('tv', Math.floor(k.rnd() * 10), 0, back - 0.082, 2.85, 2.0, 1.125, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.95 });
      k.wallTake('back', -1.1, 1.1);
      k.light(0, back - 0.6, 2.85, '#9fc4ff', 2.0, 3.5, 0);
      for (let d = 2.0; d < back - 0.8; d += 2.6) if (k.wallFree(sgn > 0 ? 'right' : 'left', d, 0.2)) sconce(k, sgn, d, 2.1, '#ffc27a', 4);
      k.box(-W2 + 0.2, W2 - 0.2, 0.33, 0.36, HC - 0.32, HC - 0.26, '#59d6ff', { layer: 'glow', k: 1.8 });
      for (const s of [-1, 1]) k.light(s * W2 * 0.5, 0.7, HC - 0.3, '#59d6ff', 3, 4.5, 0);
      for (let d = 2.2; d < back - 1.6; d += 2.6) u.spots.push({ a: ba + sgn * 0.9, d, h: dA > 0 ? Math.PI / 2 : -Math.PI / 2, sit: true, pose: 'drink' });
      break;
    }
    case 'club': {
      // dance floor of glowing tiles, DJ booth at the back, bar on a side
      const fa0 = -W2 + 1.5, fa1 = fa0 + Math.max(1, Math.floor(W2 * 2 - 3)), fd0 = 2.0, fd1 = fd0 + Math.max(1, Math.floor(back - 5.0));
      k.box(fa0, fa1, fd0, fd1, 0.0, 0.03, '#5a5464', { pat: 10 });
      for (let a = fa0; a <= fa1 + 0.01; a += 1.0) k.box(a - 0.015, a + 0.015, fd0, fd1, 0.03, 0.044, '#ff2fd0', { layer: 'glow', k: 0.9 });
      for (let d = fd0; d <= fd1 + 0.01; d += 1.0) k.box(fa0, fa1, d - 0.015, d + 0.015, 0.03, 0.044, '#3dd6ff', { layer: 'glow', k: 0.9 });
      for (let a = fa0; a < fa1 - 0.5; a += 1.0) for (let d = fd0; d < fd1 - 0.5; d += 1.0) {
        const hue = (((Math.floor(a) * 7 + Math.floor(d) * 13) % 5) + 5) % 5;
        if (hue < 2) k.box(a + 0.08, a + 0.92, d + 0.08, d + 0.92, 0.03, 0.038, ['#ff2fd0', '#7a3dff'][hue], { layer: 'glow', k: 0.3 });
      }
      const fdm = (fd0 + fd1) / 2, sweep = { ra: Math.max(0.5, (fa1 - fa0) / 2 - 0.6), rd: Math.max(0.5, (fd1 - fd0) / 2 - 0.6) };
      for (let i = 0; i < 3; i++) k.light((fa0 + fa1) / 2, fdm, 2.6, '#ff2fd0', 60, 5.5, 22, { kind: 'spot', ...sweep });
      k.light((fa0 + fa1) / 2, fdm, HC - 0.8, '#ff2fd0', 7, 9, 0, { kind: 'wash' });
      k.box(-1.6, 1.6, back - 2.2, back - 1.2, 0, 1.15, '#1a1a1e', { col: true });
      k.box(-1.5, 1.5, back - 2.21, back - 2.2, 0.3, 1.0, '#d26bff', { layer: 'glow', k: 1.4 });
      k.box(-0.8, 0.8, back - 1.9, back - 1.4, 1.15, 1.25, '#222');
      for (const a of [-W2 + 1, W2 - 1]) k.box(a - 0.5, a + 0.5, back - 1.4, back - 0.2, 0, 2.2, '#101012', { col: true });
      k.light(0, back - 2.7, 0.75, '#d26bff', 4, 4, 0);
      for (const s of [-1, 1]) {
        const aw = s * (W2 - 0.12);
        k.box(aw, aw - s * 0.03, 0.6, back - 0.1, 0.08, 0.12, '#3dd6ff', { layer: 'glow', k: 1.2 });
        k.box(aw, aw - s * 0.03, 0.6, back - 0.1, 2.6, 2.64, '#ff2fd0', { layer: 'glow', k: 1.2 });
        k.light(s * (W2 - 0.8), D * 0.35, 1.4, s > 0 ? '#3dd6ff' : '#7a3dff', 4, 5, 0);
        k.light(s * (W2 - 0.8), D * 0.7, 1.4, s > 0 ? '#ff2fd0' : '#3dd6ff', 4, 5, 0);
      }
      k.box(-W2 + 0.15, W2 - 0.15, back - 0.03, back, 2.6, 2.64, '#ff2fd0', { layer: 'glow', k: 1.2 });
      u.staff = { a: 0, d: back - 0.8 }; u.counter = null;
      for (let i = 0; i < 6; i++) u.spots.push({ a: R(-W2 + 2, W2 - 2), d: R(2.5, back - 3.5), h: R(0, 6.28), pose: 'dance' });
      for (let a = -W2 + 1; a < W2; a += 2.2) k.box(a - 0.06, a + 0.06, D * 0.5 - 0.06, D * 0.5 + 0.06, HC - 0.4, HC - 0.3, k.pick(['#ff2fd0', '#3dd6ff', '#ffe02f']), { layer: 'glow', k: 2.5 });
      break;
    }
    case 'clothes': {
      // a boutique: a painted feature wall, wall bays of hanging rails and shelves of folded clothes, garment rails and
      // four-way racks on the floor, a table of folded clothes at the front, dress forms in the window under their
      // spots, fitting rooms with curtains in the back corner on the door side, the till at the back
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const feat = k.pick(['#9fb39a', '#c87a5a', '#2e4a5e', '#d9b8a0']), wood = '#c9a27c';
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.02, back, 0, HC, feat, { pat: 18 });
      // the till
      const [cA0, cA1] = span(0.9, Math.min(3.3, u.uw * 0.3));
      SF.shopCounter(k, cA0, cA1, back - 2.3, back - 1.7, { body: '#f2ede6', top: '#d8cfc2', topPat: 12 });
      const posA = X(Math.min(2.6, u.uw * 0.22));
      SF.posTerminal(k, posA, back - 1.98);
      u.counter = { a: posA, d: back - 2.0 }; u.staff = { a: posA, d: back - 1.05 };
      for (let i = 0; i < 3; i++) { const ba = X(1.15 + i * 0.16); k.box(ba - 0.07, ba + 0.07, back - 2.08, back - 1.98, 1.0, 1.32, k.pick(['#e9dcc4', '#ffffff', '#1d1d1f']), { noAO: true }); }
      // fitting rooms in the back corner on the door side
      const fit = u.uw >= 11;
      if (fit) {
        const fx = [xMax - 2.9, xMax - 1.45, xMax];
        for (const x of fx) k.box(...span(x - 0.03, x + 0.03), back - 1.6, back, 0, 2.3, '#f3eee8', { noAO: x === xMax });
        for (let i = 0; i < 2; i++) {
          const [r0, r1] = span(fx[i] + 0.05, fx[i + 1] - 0.05);
          k.box(r0, r1, back - 1.62, back - 1.58, 2.25, 2.28, '#c9ccd0', { layer: 'metal', noAO: true });
          for (let x = fx[i] + 0.08; x < fx[i] + 0.8; x += 0.09) k.box(...span(x, x + 0.08), back - 1.64, back - 1.56, 0.12, 2.24, '#5a2a3a', { noAO: true, k: ((x * 11) | 0) % 2 ? 0.85 : 1 });
          const [m0, m1] = span(fx[i] + 0.25, fx[i + 1] - 0.25);
          k.box(m0, m1, back - 0.15, back - 0.13, 0.4, 2.0, '#ffffff', { layer: 'metal', noAO: true });
          const sa = X(fx[i] + 0.95);
          k.box(sa - 0.2, sa + 0.2, back - 0.5, back - 0.2, 0, 0.42, '#c9a27c', { pat: 2, sc: 0.6 });
        }
        k.colBox(...span(fx[0] - 0.05, xMax), back - 1.65, back, 2.3);
      }
      // wall bays: counter side (rails and folded shelves), door side (rails)
      const fold = { s: -sg, fill: FN.foldFill(k), back: '#ece6dc', end: wood, board: '#d8c8a8', lip: wood };
      let bi = 0;
      for (let d0 = 1.6; d0 + 1.2 < back - 2.6; d0 += 1.95, bi++) {
        const d1 = Math.min(d0 + 1.8, back - 2.6);
        if (bi % 2) SF.wallShelves(k, 'd', d0, d1, wC, 2.0, null, fold); else wallRail(k, sg, d0, d1);
      }
      for (let d0 = 2.0; d0 + 1.2 < (fit ? back - 1.9 : back - 0.6); d0 += 1.95) wallRail(k, sd, d0, Math.min(d0 + 1.8, fit ? back - 1.9 : back - 0.6));
      // the floor: a table of folded clothes at the front, then rows of rails and four-way racks
      FN.foldTable(k, X(u.uw * 0.4), 2.35, 1.6, 0.85, wood);
      // a row that would reach the queue in front of the till (or the fitting-room curtains) leaves that stretch empty
      const x0 = 1.65, x1 = xMax - 1.65, tillX = Math.min(3.3, u.uw * 0.3);
      for (let d = 4.0, r = 0; d < back - 3.1; d += 1.85, r++) {
        const rx0 = d + 0.85 > back - 3.2 ? Math.max(x0, tillX + 1.2) : x0;
        const rx1 = fit && d + 0.85 > back - 2.5 ? Math.min(x1, xMax - 3.9) : x1;
        let x = rx0 + (r % 2) * 0.4;
        const rails = [];
        while (x < rx1 - 1.0) {
          if ((r + Math.floor(x)) % 3 === 2 && x + 1.6 <= rx1) { FN.fourWay(k, X(x + 0.8), d); x += 2.6; continue; }
          const L = Math.min(2.2, rx1 - x);
          if (L < 1.0) break;
          FN.clothesRack(k, ...span(x, x + L), d);
          rails.push([x, x + L]);
          x += L + 1.1;
        }
        // a customer looks through one of the row's rails (a four-way rack stands out too far to stand where they do)
        if (rx1 - rx0 > 2 && rails.length) { const [p0, p1] = rails[Math.floor(k.rnd() * rails.length)]; u.spots.push({ a: X(R(p0 + 0.3, p1 - 0.3)), d: d - 0.75, h: 0, pose: 'browse' }); }
      }
      // dress forms in the window under spotlights
      for (const x of [1.1, u.uw * 0.5]) {
        const a = X(x);
        if (Math.abs(a - dA) < 1.5) continue;
        FN.mannequin(k, a, 0.95, k.pick(FN.GARMENT));
        k.cyl(a, 1.3, 0.07, HC - 0.32, HC - 0.1, '#1d1d1f', { seg: 8 }); k.cyl(a, 1.3, 0.055, HC - 0.34, HC - 0.32, '#fff2dd', { layer: 'glow', seg: 8, bot: true });
        k.light(a, 1.15, HC - 0.45, '#fff2dd', 9, 4.5, 4);
      }
      FN.plant(k, X(xMax - 0.5), 1.5, 1.2);
      break;
    }
    case 'electronics': {
      // a charcoal feature wall of TVs at the back, accessories on the door-side wall, oak tables of laptops, phones and
      // tablets in rows, the till by the window on the far side from the door (the tables beside it stop short: an
      // aisle to its front and room for the clerk behind it)
      const sg = dA > 0 ? -1 : 1, sd = -sg;
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.02, back, 0.5, 3.4, '#23262c');                                     // charcoal feature wall
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.05, back - 0.02, 3.42, 3.5, '#6bc2ff', { layer: 'glow', k: 1.3 });   // light line over it
      sideShelf(k, sd, 1.6, back - 1.2, 2.3, ['#ffffff', '#1d1d1f', '#d9dde3', '#2d7ac9', '#e05a5a', '#f2f2f2'], 0.4);
      // TV wall
      for (let a = -W2 + 0.4; a < W2 - 1.6; a += 1.7) for (const y of [1.1, 2.2]) screenOn(k, a, a + 1.5, back - 0.2, back - 0.13, y, y + 0.85, k.pick(['#3a7bd5', '#e05a5a', '#2fbf71', '#f2a93b', '#9b59b6', '#1abc9c']));
      // table centres tc from the door-side wall
      let firstT = null;
      for (let d = 2.2; d < back - 2.4; d += 2.4) for (let tc = 2.4; tc <= u.uw - (d - 0.5 < 3.4 ? 5.1 : 2.0); tc += 3.0) {
        const a = sd * (W2 - tc);
        if (firstT === null && d === 2.2) firstT = a;
        k.box(a - 0.92, a + 0.92, d - 0.42, d + 0.42, 0, 0.88, '#ecebe8', { col: true });
        k.box(a - 1.0, a + 1.0, d - 0.5, d + 0.5, 0.88, 0.93, '#c8a27a', { pat: 2, sc: 0.5 });        // oak top
        for (const q of [-0.32, 0.32]) {                                                              // laptops
          k.box(a + q - 0.2, a + q + 0.2, d - 0.12, d + 0.12, 0.93, 0.95, '#2a2b2e');
          k.box(a + q - 0.2, a + q + 0.2, d + 0.12, d + 0.135, 0.94, 1.2, '#2a2b2e');
          k.box(a + q - 0.185, a + q + 0.185, d + 0.11, d + 0.12, 0.955, 1.185, k.pick(['#9fd4ff', '#ffd1a8', '#b8f0c8', '#e0c8ff']), { layer: 'glow', k: 0.85 });
        }
        for (const e of [-0.8, 0.8]) for (const dd of [-0.26, 0.0, 0.26]) {                         // phones and tablets
          const tab = (dd === 0), hw = tab ? 0.09 : 0.04, hd = tab ? 0.12 : 0.08;
          k.box(a + e - hw, a + e + hw, d + dd - hd, d + dd + hd, 0.93, 0.942, '#141416');
          k.box(a + e - hw + 0.008, a + e + hw - 0.008, d + dd - hd + 0.008, d + dd + hd - 0.008, 0.942, 0.95, k.pick(['#6bc2ff', '#ff7aa8', '#ffd36b', '#8be0b0', '#c49bff']), { layer: 'glow', k: 0.75 });
        }
        k.light(a, d - 0.3, 1.4, '#9fd4ff', 2, 2.8, 0);
      }
      counter(k, Math.min(sg * (W2 - 3.0), sg * (W2 - 0.6)), Math.max(sg * (W2 - 3.0), sg * (W2 - 0.6)), 1.4, 2.1, '#2b2f35', '#e9ecef');
      register(k, sg * (W2 - 1.4), 1.75);
      u.counter = { a: sg * (W2 - 1.8), d: 1.75 }; u.staff = { a: sg * (W2 - 1.8), d: 2.8 };
      if (firstT !== null) u.spots.push({ a: firstT, d: 2.2 - 0.9, h: 0, pose: 'type' });
      break;
    }
    case 'barber': {
      // a barbershop: chairs facing lit mirrors along the back wall (a backwash sink at the door end when there is
      // room), the reception desk and till on the counter side, a leather sofa and a magazine table to wait at by the
      // window, the pole in the window, the price list, pomades on glass shelves, pictures
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', wDs = sd > 0 ? 'right' : 'left';
      const sink = xMax >= 9.2, xs1 = xMax - (sink ? 1.45 : 0.3);
      const n = Math.max(2, Math.min(5, Math.floor((xs1 - 0.25) / 1.85)));
      const col = k.pick(['#7a1f2c', '#1d1d1f', '#3a2418', '#2e3d4f']);
      for (let i = 0; i < n; i++) {
        const a = X(0.25 + 0.925 + i * 1.85);
        FO.barberStation(k, a, 1.5);
        FO.barberChair(k, a, back - 1.45, 1, col);
        if (i === n - 1) for (let j = 0; j < 4; j++) k.box(a - 0.72, a - 0.52, back - 0.42, back - 0.2, 0.9 + j * 0.055, 0.95 + j * 0.055, '#f4f4f2', { noAO: true, pat: 16 });
        if (i === 0) for (let j = 0; j < 14; j++) k.decal('disc', 0, a + k.r(-0.6, 0.6), back - 1.45 + k.r(-0.7, 0.5), 0.0235 + j * 0.0001, k.r(0.03, 0.07), k.r(0.03, 0.07), [0, 0, 1], [1, 0, 0], { tint: k.pick(['#2a2018', '#3a2a1e', '#1d1a17']) });
      }
      u.spots.push({ a: X(1.175), d: back - 1.45, h: 0, sit: true });
      if (sink) FO.shampooSink(k, X(xMax - 0.7));
      // a towel cabinet with the steriliser in the gap before the sink; a double-sided island of stations in a deep shop
      const xe = 0.25 + n * 1.85 + 0.15;
      if (xs1 - xe >= 1.0) FO.towelCabinet(k, X(xe + 0.5), 0.9);
      const dI = (3.3 + back - 2.4) / 2;
      if (back - 2.4 - 3.3 >= 4.7) {
        const n2 = Math.max(1, Math.min(3, Math.floor((xMax - 5.2) / 1.85))), L = n2 * 1.85, xi0 = (xMax - L) / 2;
        FO.barberIsland(k, ...span(xi0, xi0 + L), dI, n2);
        for (let i = 0; i < n2; i++) {
          const a = X(xi0 + 0.925 + i * 1.85);
          FO.barberChair(k, a, dI - 1.35, 1, col); FO.barberChair(k, a, dI + 1.35, -1, col);
        }
      }
      // the reception desk with the till
      SF.shopCounter(k, ...span(0.25, 1.95), 2.25, 2.85, { h: 1.0, body: '#2e3d4f', top: '#e8e8e8', topPat: 12, topSc: 0.5 });
      const posA = X(1.1);
      SF.posTerminal(k, posA, 2.6, 1.0);
      u.counter = { a: posA, d: 2.55 }; u.staff = { a: posA, d: 3.45 };
      k.box(...span(1.55, 1.82), 2.33, 2.52, 1.0, 1.03, '#f4f0e6', { noAO: true });
      // waiting: a sofa with its back to the window, a low table of magazines
      const w0 = 2.45, w1 = xDoor - 1.4;
      if (w1 - w0 >= 1.3) {
        const sa = X((w0 + w1) / 2), sw = Math.min(2.2, w1 - w0);
        FN.sofa(k, sa, 0.82, sw, 1, k.pick(['#3a2418', '#1d1d1f', '#5a2a1e']));
        table(k, sa, 1.75, Math.min(1.0, sw - 0.4), 0.5, '#2a1f18', 0.42);
        u.spots.push({ a: sa - sw * 0.25, d: 0.85, h: 0, sit: true });
      }
      // the pole in the window on a wall bracket
      FO.barberPole(k, X(0.25), 0.62);
      if (back - 2.4 - 3.3 >= 4.7) { FO.displayStand(k, X(xMax * 0.5), 3.6); FN.plant(k, X(xMax * 0.5 + 1.2), 3.6, 1.0); }
      for (const y of [1.26, 2.18]) k.box(...span(0, 0.17), 0.6, 0.64, y, y + 0.04, '#d9dde3', { layer: 'metal', noAO: true });
      // walls: the price list behind the desk, pomades and pictures on the far wall
      if (k.wallFree(wCs, 3.6, 0.45)) k.framed(wCs, 3.6, 1.75, 0.62, 0.62, 'priceBarber', 0, '#1d1d1f', 0.03, 0);
      if (back - 2.3 - 2.6 > 1.0 && k.wallFree(wDs, 3.4, 0.6)) FO.productShelf(k, sd, 2.6, Math.min(back - 2.3, 4.2), 1.05, 3);
      for (let d = 4.7; d < back - 2.4; d += 1.6) if (k.wallFree(wDs, d, 0.4)) k.framed(wDs, d, 1.8, 0.5, 0.375, 'picture', Math.floor(k.rnd() * 8), '#1d1d1f', 0.025, 0.04);
      break;
    }
    case 'laundry': {
      // a self-service laundromat: washers under stacked dryers along the back wall with a lit header, an island of
      // washers back to back, folding tables and carts, seats along the window, a detergent vending machine, a change
      // machine, the price list, notices, a wall clock, a TV
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12), wD = sd * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', wDs = sd > 0 ? 'right' : 'left';
      const nb = Math.max(2, Math.floor((xMax - 1.15 - 0.25) / 0.72));
      k.colBox(...span(0.25, 0.25 + nb * 0.72), back - 0.68, back, 2.0);
      for (let i = 0; i < nb; i++) {
        const a = X(0.25 + 0.36 + i * 0.72);
        FO.washer(k, a, back - 0.34, 0, -1, false);
        FO.washer(k, a, back - 0.34, 0.88, -1, true);
      }
      k.box(...span(0.2, 0.3 + nb * 0.72), back - 0.7, back, 1.76, 1.84, '#3a6a8a', { noAO: true });
      k.box(...span(0.22, 0.28 + nb * 0.72), back - 0.706, back - 0.7, 1.78, 1.82, '#7ed6ff', { layer: 'glow', k: 0.9 });
      FO.vending(k, X(xMax - 0.5), back - 0.42, [0, -1], k.pick(['#1f5fae', '#c8281e', '#2f8a3a']));
      // the island
      const dI = Math.min(back - 2.75, Math.max(3.45, (1.3 + back - 0.68) / 2 - 0.4));
      const ni = Math.max(2, Math.floor((xMax - 2.5) / 0.72)), xi0 = (xMax - ni * 0.72) / 2;
      k.colBox(...span(xi0, xi0 + ni * 0.72), dI - 0.66, dI + 0.66, 1.1);
      for (let i = 0; i < ni; i++) {
        const a = X(xi0 + 0.36 + i * 0.72);
        FO.washer(k, a, dI - 0.33, 0, -1, false); FO.washer(k, a, dI + 0.33, 0, 1, false);
        if (k.rnd() < 0.3) k.lathe(a + k.r(-0.15, 0.15), dI - 0.33 + k.r(-0.1, 0.1), [[0.06, 0.88], [0.065, 1.08], [0.025, 1.12], [0.025, 1.16]], k.pick(['#1f5fae', '#f2c14e', '#e8302f', '#ffffff']), { seg: 8, pat: 10 });
      }
      k.box(...span(xi0 - 0.03, xi0 + ni * 0.72 + 0.03), dI - 0.02, dI + 0.02, 0.0, 1.1, '#d5dade', { noAO: true });
      FO.laundryCart(k, X(Math.max(0.55, xi0 - 0.6)), dI);
      // folding tables in the back aisle when it is wide
      const aisle = back - 0.68 - (dI + 0.66);
      if (aisle > 3.2) {
        const dF = dI + 0.66 + aisle / 2;
        for (let x = 1.4; x < xMax - 1.6; x += 2.4) {
          table(k, X(x), dF, 1.6, 0.75, '#e8e8e4', 0.9, false);
          k.box(X(x) - 0.25, X(x) + 0.05, dF - 0.18, dF + 0.18, 0.9, 1.08, k.pick(['#81b29a', '#f2c14e', '#a8c5d8', '#f4a6b8']), { noAO: true, pat: 16 });
          for (let j = 0; j < 3; j++) k.box(X(x) + 0.2, X(x) + 0.5, dF - 0.16, dF + 0.14, 0.9 + j * 0.04, 0.935 + j * 0.04, k.pick(['#ffffff', '#3d85c6', '#e07a5f', '#2b2b2b']), { noAO: true, pat: 16 });
        }
        FO.laundryCart(k, X(xMax - 0.8), dF);
      }
      // seats along the window on the counter side of the door
      const s1 = xDoor - 1.4;
      if (s1 - 0.4 > 1.1) {
        const [a0, a1] = span(0.4, s1), ns = Math.max(2, Math.floor((a1 - a0) / 0.55)), sp = (a1 - a0) / ns;
        FO.seatRow(k, a0, a1, 0.85, 1, '#2d7ac9');
        for (let i = 0; i < ns; i += 2) u.spots.push({ a: a0 + sp * (i + 0.5), d: 0.85, h: 0, sit: true });
      }
      // the change machine, price list and a notice on the door-side wall; a clock and a TV opposite
      const cmD = Math.min(back - 1.6, 3.2);
      if (k.wallFree(wDs, cmD, 0.35)) {
        k.box(Math.min(wD, wD - sd * 0.3), Math.max(wD, wD - sd * 0.3), cmD - 0.25, cmD + 0.25, 0.85, 1.75, '#d9dde3', { layer: 'metal', noAO: true });
        k.decal('white', 0, wD - sd * 0.302, cmD, 1.45, 0.3, 0.2, [-sd, 0, 0], [0, 0, 1], { layer: 'glowTex', tint: '#7ee0ff', k: 0.8 });
        k.decal('white', 0, wD - sd * 0.302, cmD, 1.12, 0.24, 0.1, [-sd, 0, 0], [0, 0, 1], { tint: '#2a2b2e' });
        k.wallTake(wDs, cmD - 0.3, cmD + 0.3); k.take(Math.min(wD, wD - sd * 0.35), Math.max(wD, wD - sd * 0.35), cmD - 0.3, cmD + 0.3);
      }
      if (k.wallFree(wDs, cmD + 1.0, 0.4)) k.framed(wDs, cmD + 1.0, 1.65, 0.62, 0.62, 'priceLaundry', 0, '#1f5fae', 0.03, 0);
      if (k.wallFree(wDs, cmD + 1.75, 0.15)) k.onWall(wDs, cmD + 1.75, 1.55, 0.21, 0.3, 'notice', 4);
      if (k.wallFree(wCs, D * 0.42, 0.3)) k.onWall(wCs, D * 0.42, 2.55, 0.4, 0.4, 'clock');
      const tvD = D * 0.62;
      if (k.wallFree(wCs, tvD, 0.6)) {
        k.box(Math.min(wC, wC - sg * 0.07), Math.max(wC, wC - sg * 0.07), tvD - 0.56, tvD + 0.56, 2.25, 2.91, '#111111', { noAO: true });
        k.decal('tv', Math.floor(k.rnd() * 10), wC - sg * 0.072, tvD, 2.58, 1.07, 0.6, [-sg, 0, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
        k.wallTake(wCs, tvD - 0.6, tvD + 0.6);
      }
      u.counter = null; u.staff = null;
      break;
    }
    case 'gym': {
      // a fitness club: the front desk by the window with shakers on the wall behind it, treadmills facing the street,
      // a mirrored back wall with the dumbbell rack, a bench press, a power rack in the corner, kettlebells, mats,
      // lockers, the price list, a poster, a red band round the walls
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', red = '#d8262c';
      k.box(...span(0, 0.012), 0.3, back, 2.45, 2.75, red, { noAO: true });
      k.box(...span(xMax - 0.012, xMax), 0.3, back, 2.45, 2.75, red, { noAO: true });
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.012, back, 2.45, 2.75, red, { noAO: true });
      // the front desk
      SF.shopCounter(k, ...span(0.25, 2.25), 2.1, 2.7, { h: 1.05, body: '#1d1d1f', top: '#d9dde3', band: red });
      const posA = X(1.2);
      SF.posTerminal(k, posA, 2.45, 1.05);
      u.counter = { a: posA, d: 2.4 }; u.staff = { a: posA, d: 3.3 };
      if (k.wallFree(wCs, 3.0, 0.65)) FO.productShelf(k, sg, 2.4, 3.6, 1.15, 3);
      if (k.wallFree(wCs, 4.3, 0.4)) k.framed(wCs, 4.3, 1.7, 0.62, 0.62, 'priceGym', 0, '#1d1d1f', 0.03, 0);
      if (k.wallFree(wCs, 5.3, 0.45)) k.framed(wCs, 5.3, 1.75, 0.56, 0.84, 'poster', 6);
      // treadmills facing the window (a metre's aisle past the desk's end: the way to the desk's front); a runner is
      // held on the belt (ai/peds.js)
      let ti = 0;
      for (let x = 3.75; x <= xDoor - 1.85 && ti < 6; x += 1.05, ti++) {
        FO.treadmill(k, X(x), 1.5, -1);
        if (ti < 2) u.spots.push({ a: X(x), d: 1.6, h: Math.PI, run: true });
      }
      // stationary bikes behind them
      for (let x = 3.75, i = 0; x <= xDoor - 1.85 && i < 5; x += 1.0, i++) FO.exerciseBike(k, X(x), 3.3, -1);
      // the mirror wall with the dumbbell rack, a bench in front of it
      const m1 = Math.min(xMax - 2.4, 5.4);
      k.box(...span(0.2, m1), back - 0.025, back, 0.25, 2.3, FO.MIRROR, { pat: 23, noAO: true });
      k.wallTake('back', ...span(0.2, m1));
      FO.dumbbellRack(k, ...span(0.4, Math.min(m1 - 0.2, 3.6)), back - 0.66, -1);
      u.spots.push({ a: X(1.4), d: back - 1.3, h: 0, pose: 'workout' });
      if (back - 2.1 - 0.75 > 3.0) FO.benchPress(k, X(Math.min(m1 - 0.9, 4.4)), back - 2.1, 1);
      FO.powerRack(k, X(xMax - 1.1), back - 1.0);
      if (xMax - 2.35 - (m1 + 0.2) >= 1.0) FO.kettlebells(k, ...span(m1 + 0.2, Math.min(xMax - 2.35, m1 + 2.6)), back - 0.3);
      if (back - 2.6 > 4.4) FO.punchingBag(k, X(m1 + 1.0), back - 2.6, HC);
      // lockers on the door-side wall with the cable tower past them; mats in the open middle
      if (Math.min(back - 2.4, 5.4) - 2.9 >= 1.2) FO.lockers(k, sd, 2.9, Math.min(back - 2.4, 5.4), k.pick(['#5a6a7a', '#3a4a5a', '#7a2a2a']));
      if (back - 3.0 - 0.55 > Math.min(back - 2.4, 5.4) && k.wallFree(sd > 0 ? 'right' : 'left', back - 3.0, 0.55)) FO.cableTower(k, sd, back - 3.0);
      // a deep gym gets rows of benches, racks and mats down the middle
      const md = 4.6;
      if (back - 2.9 - 4.2 >= 4.0) {
        for (let d = 5.3, r = 0; d + 1.0 < back - 2.9; d += 2.5, r++) for (let x = 1.6, c = 0; x < xMax - 2.6; x += 3.1, c++) {
          const t = (r + c) % 3;
          if (t === 0) FO.benchPress(k, X(x), d, 1);
          else if (t === 1) FO.powerRack(k, X(x), d);
          else FO.mats(k, X(x) - 0.75, d, 3);
        }
        u.spots.push({ a: X(1.6), d: 5.3 - 1.12, h: 0, pose: 'workout' });
      } else if (md + 0.9 < back - 2.9) FO.mats(k, X(xMax - 3.6), md, 3);
      break;
    }
    case 'bank': {
      // a bank branch: numbered teller windows behind a glass screen across the back, a monitor and a banker's lamp at
      // each, the round vault door behind; a ticket kiosk by the entrance and the queue display, rows of waiting seats
      // facing the windows, two ATMs on the door-side wall, a brochure rack, a savings poster, plants
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12), wD = sd * (W2 - 0.12);
      const X = (x) => wC - sg * x, xDoor = u.uw - 2.22;
      const wCs = sg > 0 ? 'right' : 'left';
      const cD0 = back - 2.8, cD1 = back - 2.15;
      SF.shopCounter(k, -W2 + 1.0, W2 - 1.0, cD0, cD1, { h: 1.05, body: '#6e5a46', top: '#e8e2d4', pat: 22, topPat: 3, topSc: 0.5 });
      const nw = Math.max(2, Math.min(4, Math.floor((u.uw - 2.0) / 2.2))), ws = (u.uw - 2.0) / nw;
      k.box(-W2 + 1.0, W2 - 1.0, cD0 + 0.28, cD0 + 0.31, 1.06, 2.35, '#ffffff', { layer: 'glass', noAO: true });
      k.box(-W2 + 0.95, W2 - 0.95, cD0 + 0.25, cD0 + 0.34, 2.35, 2.62, '#3a2e26', { noAO: true });
      for (let i = 0; i < nw; i++) {
        const a = -W2 + 1.0 + ws * (i + 0.5);
        k.decal('bankSign', i, a, cD0 + 0.245, 2.485, 0.6, 0.2, [0, -1, 0]);
        if (i > 0) k.box(a - ws / 2 - 0.03, a - ws / 2 + 0.03, cD0 + 0.25, cD0 + 0.34, 1.05, 2.35, '#c9a46a', { noAO: true });
        k.box(a - 0.25, a + 0.25, cD0 + 0.255, cD0 + 0.335, 1.05, 1.08, '#c9a46a', { noAO: true });
        k.box(a + 0.2, a + 0.24, cD0 + 0.45, cD0 + 0.5, 1.05, 1.2, '#2a2b2e', { noAO: true });
        k.box(a - 0.05, a + 0.45, cD0 + 0.42, cD0 + 0.45, 1.18, 1.48, '#1d1d1f', { noAO: true });
        k.box(a - 0.04, a + 0.44, cD0 + 0.45, cD0 + 0.452, 1.19, 1.47, '#7ec8ff', { layer: 'glow', k: 0.6 });
        k.cyl(a - 0.35, cD0 + 0.45, 0.06, 1.05, 1.07, '#c9a46a', { seg: 10, noAO: true });
        k.cyl(a - 0.35, cD0 + 0.45, 0.01, 1.07, 1.3, '#c9a46a', { seg: 6, noAO: true });
        k.box(a - 0.5, a - 0.2, cD0 + 0.4, cD0 + 0.5, 1.3, 1.38, '#1f6b3a', { noAO: true });
        k.box(a - 0.49, a - 0.21, cD0 + 0.41, cD0 + 0.49, 1.295, 1.3, '#ffe2a0', { layer: 'glow' });
        k.light(a - 0.35, cD0 + 0.45, 1.2, '#ffe2a0', 1.0, 2.0, 0.85);
        if (i > 0) chair(k, a, back - 1.75, 1, '#2a2b2e');
      }
      u.counter = { a: -W2 + 1.0 + ws * 0.5, d: cD0 + 0.15 }; u.staff = { a: -W2 + 1.0 + ws * 0.5, d: back - 1.65 };
      // the vault door: a square steel surround, the round door, its hub and spoked wheel
      const vy = 1.35;
      k.box(-1.3, 1.3, back - 0.06, back, vy - 1.3, vy + 1.3, '#7a7e84', { layer: 'metal', noAO: true });
      k.tube([0, back - 0.06, vy], [0, back - 0.2, vy], 1.08, '#b0b4ba', { seg: 28, caps: true, layer: 'metal' });
      k.tube([0, back - 0.2, vy], [0, back - 0.24, vy], 0.95, '#9aa0a6', { seg: 28, caps: true, layer: 'metal' });
      k.tube([0, back - 0.24, vy], [0, back - 0.34, vy], 0.12, '#d9dde3', { seg: 14, caps: true, layer: 'metal' });
      for (let i = 0; i < 3; i++) { const t = i * Math.PI / 3; k.tube([-Math.cos(t) * 0.5, back - 0.32, vy - Math.sin(t) * 0.5], [Math.cos(t) * 0.5, back - 0.32, vy + Math.sin(t) * 0.5], 0.025, '#d9dde3', { seg: 6, layer: 'metal' }); }
      for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; k.tube([Math.cos(t) * 0.86, back - 0.24, vy + Math.sin(t) * 0.86], [Math.cos(t) * 0.86, back - 0.26, vy + Math.sin(t) * 0.86], 0.035, '#d9dde3', { seg: 8, caps: true, layer: 'metal' }); }
      k.wallTake('back', -1.35, 1.35);
      // the ticket kiosk by the entrance, the queue display on the counter-side wall
      FO.ticketKiosk(k, X(xDoor - 1.6), 1.9, [0, -1]);
      if (k.wallFree(wCs, 1.6, 0.4)) {
        k.box(Math.min(wC, wC - sg * 0.08), Math.max(wC, wC - sg * 0.08), 1.25, 1.95, 2.3, 2.62, '#1d1d1f', { noAO: true });
        k.decal('white', 0, wC - sg * 0.082, 1.6, 2.46, 0.6, 0.22, [-sg, 0, 0], [0, 0, 1], { layer: 'glowTex', tint: '#ff4a2a', k: 0.8 });
        k.wallTake(wCs, 1.2, 2.0);
      }
      // waiting seats facing the windows, an aisle down the middle
      let nr = 0;
      for (let d = cD0 - 2.3; d > 2.6 && nr < 3; d -= 1.4, nr++) {
        FO.seatRow(k, -W2 + 1.6, -0.6, d, 1, '#2e3d5e'); FO.seatRow(k, 0.6, W2 - 1.6, d, 1, '#2e3d5e');
        if (k.rnd() < 0.7) u.spots.push({ a: -W2 + 1.6 + 0.3, d, h: 0, sit: true });
      }
      // ATMs on the door-side wall, a brochure rack and a poster on the counter side
      for (const d of [3.0, 3.75]) if (d + 0.4 < cD0 - 0.6 && k.wallFree(sd > 0 ? 'right' : 'left', d, 0.35)) SF.atm(k, wD - sd * 0.3, d, [-sd, 0, 0]);
      if (k.wallFree(wCs, 2.7, 0.3)) for (let r = 0; r < 3; r++) for (let j = 0; j < 2; j++) {
        const dd = 2.7 + (j - 0.5) * 0.24, y = 1.05 + r * 0.3;
        k.box(Math.min(wC, wC - sg * 0.06), Math.max(wC, wC - sg * 0.06), dd - 0.1, dd + 0.1, y - 0.08, y + 0.04, '#ffffff', { layer: 'glass', noAO: true });
        k.decal('flyer', (r * 2 + j) % 6, wC - sg * 0.035, dd, y + 0.04, 0.16, 0.23, [-sg, 0, 0], [0, 0, 1]);
      }
      if (k.wallFree(wCs, 3.7, 0.4)) k.framed(wCs, 3.7, 1.75, 0.56, 0.84, 'poster', 7);
      FN.plant(k, X(0.45), 0.85, 1.2); FN.plant(k, X(u.uw - 0.7), back - 0.5, 1.1);
      break;
    }
    case 'tattoo': {
      // a tattoo studio: the front desk with framed flash designs behind it, a leather sofa and portfolios by the
      // window, stations along the back (bench, stool, ink tray, lamp) between black partitions with flash sheets over
      // them, aftercare on glass shelves, neon over the window
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', wDs = sd > 0 ? 'right' : 'left';
      SF.shopCounter(k, ...span(0.25, 2.2), 2.15, 2.75, { h: 1.0, body: '#2a2224', top: '#111111', pat: 22 });
      const posA = X(1.2);
      SF.posTerminal(k, posA, 2.5, 1.0);
      u.counter = { a: posA, d: 2.45 }; u.staff = { a: posA, d: 3.35 };
      k.box(...span(1.62, 1.95), 2.24, 2.56, 1.0, 1.06, '#1d1d1f', { noAO: true });
      const F = k.art.uv('flash', 0), sub = (c, r) => [F[0] + (F[2] - F[0]) * c / 4, F[3] - (F[3] - F[1]) * (r + 1) / 3, F[0] + (F[2] - F[0]) * (c + 1) / 4, F[3] - (F[3] - F[1]) * r / 3];
      for (let r = 0; r < 2; r++) for (let j = 0; j < 4; j++) { const dd = 2.45 + j * 0.5; if (k.wallFree(wCs, dd, 0.2)) k.framed(wCs, dd, 1.45 + r * 0.55, 0.36, 0.36, sub(j, r + (j % 2)), 0, '#1d1d1f', 0.025, 0.03); }
      // stations along the back between partitions
      const ns = Math.max(1, Math.min(3, Math.floor((xMax - 0.6) / 2.6))), sw = (xMax - 0.4) / ns;
      for (let i = 0; i < ns; i++) {
        const a = X(0.2 + sw * (i + 0.5));
        FO.tattooStation(k, a, back - 1.6, 1);
        k.framed('back', a, 2.25, 0.8, 0.6, 'flash', 0, '#1d1d1f', 0.03, 0.03);
        if (i > 0) { const pa = X(0.2 + sw * i); k.box(pa - 0.04, pa + 0.04, back - 2.6, back, 0, 1.6, '#1d1d1f', { col: true }); }
      }
      // waiting by the window, aftercare on the far wall (the sofa leaves an aisle past the desk's end to its front)
      const w0 = 3.5, w1 = xDoor - 1.4;
      if (w1 - w0 >= 1.3) {
        const sa = X((w0 + w1) / 2), swd = Math.min(2.2, w1 - w0);
        FN.sofa(k, sa, 0.82, swd, 1, '#1d1d1f');
        table(k, sa, 1.75, Math.min(1.0, swd - 0.4), 0.5, '#2a2224', 0.42);
        u.spots.push({ a: sa - swd * 0.25, d: 0.85, h: 0, sit: true });
      }
      if (back - 2.8 - 2.7 > 1.0 && k.wallFree(wDs, 3.3, 0.6)) FO.productShelf(k, sd, 2.7, Math.min(back - 2.8, 3.9), 1.1, 3);
      if (xMax >= 10.5 && back - 2.7 > 5.2) {   // a consultation table in a wide studio
        const ta = X(xMax * 0.55);
        table(k, ta, 4.1, 0.8, 0.8, '#2a2224', 0.75, false);
        chair(k, ta - 0.65, 4.1, 2, '#1d1d1f'); chair(k, ta + 0.65, 4.1, 3, '#1d1d1f');
        k.box(ta - 0.15, ta + 0.15, 3.98, 4.2, 0.75, 0.79, '#1d1d1f', { noAO: true });
        pendant(k, ta, 4.1, '#fff4e0', 2.3, 2.2, '#1d1d1f');
      }
      FN.plant(k, X(0.4), 0.7, 0.9);
      k.box(-W2 + 0.2, W2 - 0.2, 0.33, 0.36, HC - 0.32, HC - 0.26, '#ff3d7a', { layer: 'glow', k: 1.8 });
      k.light(0, 0.7, HC - 0.3, '#ff3d7a', 4, 5, 0);
      break;
    }
    case 'arcade': {
      // an arcade: blacklight carpet, upright cabinets along the back wall and back to back in an island, claw
      // machines along the door-side wall, the prize counter by the window with the prize wall behind it, a dance
      // machine and racing seats in the window, air hockey, a basketball machine, the change machine by the door
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left';
      const fWall = sd > 0 ? 3 : 1, fAway = sd > 0 ? 1 : 3;   // facing away from the door-side wall / towards it
      FF.glowCarpet(k, -W2 + 0.12, W2 - 0.12, 0.35, back);
      let ci = Math.floor(k.rnd() * 6);
      const play = (a, d, h) => { if (k.rnd() < 0.45) u.spots.push({ a, d, h, pose: 'type' }); };
      // the prize counter and the prize wall
      const pc1 = Math.min(2.6, xMax * 0.3);
      FF.prizeCounter(k, ...span(0.25, pc1), 2.2, 2.75);
      const posA = X(pc1 * 0.5);
      u.counter = { a: posA, d: 2.47 }; u.staff = { a: posA, d: 3.3 };
      const pEnd = Math.min(5.6, back - 2.4);
      FF.prizeWall(k, wCs, 2.95, pEnd, W2, back);
      // the window: a dance machine and a pair of racing seats facing in, players' backs to the street (an aisle of a
      // metre and more past the counter's end: the way to the prize counter's front)
      let fx = pc1 + 1.15;
      if (fx + 1.9 < xDoor - 1.1) { FF.danceMachine(k, X(fx + 0.9), 1.6, 0); u.spots.push({ a: X(fx + 0.9), d: 1.3, h: 0, pose: null }); fx += 2.15; }
      if (fx + 1.9 < xDoor - 1.1) for (let i = 0; i < 2; i++) { FF.racer(k, X(fx + 0.47 + i * 0.94), 1.5, 0, ci + i); if (i === 0) u.spots.push({ a: X(fx + 0.47), d: 1.0, h: 0, sit: true, pose: 'type' }); }
      FF.changeMachine(k, X(xMax - 0.27), 1.25, fWall);
      // claw machines along the door-side wall
      const nc = Math.max(0, Math.min(6, Math.floor((back - 1.25 - 2.6) / 0.9)));
      for (let i = 0; i < nc; i++) FF.clawMachine(k, X(xMax - 0.45), 2.6 + 0.45 + i * 0.9, fWall, ci + i);
      // a basketball machine along the counter-side wall past the prize wall
      const hb = back - 0.3 - (pEnd + 0.5) >= 2.6;
      if (hb) { FF.hoops(k, X(0.62), pEnd + 0.5 + 1.3, 0); u.spots.push({ a: X(0.62), d: pEnd + 0.2, h: 0, pose: null }); }
      // cabinets along the back wall
      const r0 = hb ? 1.4 : 0.5, r1 = xMax - 0.45, nr = Math.floor((r1 - r0) / 0.8);
      for (let i = 0; i < nr; i++) { const a = X(r0 + 0.4 + i * ((r1 - r0) / nr)); FF.cabinet(k, a, back - 0.47, 0, ci++); play(a, back - 1.38, 0); }
      // the middle: a back-to-back island of cabinets and the air hockey table, or air hockey alone in a small arcade
      const m0 = 3.4, m1 = back - 1.05;
      const ix0 = hb ? 2.0 : 1.4, ix1 = xMax - (nc ? 1.6 : 0.8);
      if (m1 - m0 >= 5.0) {
        const dm = (m0 + m1) / 2, hockey = ix1 - ix0 >= 6.4, cx1 = hockey ? ix1 - 3.6 : ix1, n2 = Math.floor((cx1 - ix0) / 0.8);
        for (let i = 0; i < n2; i++) {
          const a = X(ix0 + 0.4 + i * 0.8);
          FF.cabinet(k, a, dm - 0.45, 0, ci++); play(a, dm - 1.38, 0);
          FF.cabinet(k, a, dm + 0.45, 2, ci++); play(a, dm + 1.38, Math.PI);
        }
        if (hockey) { const ha = X(ix1 - 1.75); FF.airHockey(k, ha, dm, fAway, HC); u.spots.push({ a: X(ix1 - 1.75 + 1.4), d: dm, h: sg > 0 ? Math.PI / 2 : -Math.PI / 2, pose: null }); }
      } else if (ix1 - ix0 >= 3.4) {
        const dm = (m0 + m1) / 2;
        FF.airHockey(k, X((ix0 + ix1) / 2), dm, fAway, HC);
        u.spots.push({ a: X((ix0 + ix1) / 2 - 1.4), d: dm, h: sg > 0 ? -Math.PI / 2 : Math.PI / 2, pose: null });
      }
      // neon strips hung on wires under the steel beams (clear of the duct and the sprinkler drops), and round the
      // walls at skirting height
      const pipeA = k.ductA !== undefined ? -k.ductA * 0.6 : null;
      for (let a0 = -W2 + 1; a0 < W2 - 1; a0 += 2.4) {
        let a = a0;
        if (k.ductA !== undefined && Math.abs(a - k.ductA) < 0.55) a = k.ductA + (a < k.ductA ? -0.55 : 0.55);
        if (pipeA !== null && Math.abs(a - pipeA) < 0.15) a = pipeA + (a < pipeA ? -0.15 : 0.15);
        const nc2 = k.pick(['#ff57e6', '#3dd6ff']), y = HC - 0.53;
        k.box(a - 0.03, a + 0.03, 1.0, back - 1.0, y, y + 0.03, nc2, { layer: 'glow', k: 1.5 });
        k.box(a - 0.042, a + 0.042, 1.0, back - 1.0, y + 0.03, y + 0.055, '#141018', { noAO: true });   // its channel
        for (let d = 1.4; d < back - 1.1; d += 2.6) k.tube([a, d, y + 0.055], [a, d, HC - 0.05], 0.002, '#4a4a50', { seg: 3 });
        k.light(a, D * 0.5, y - 0.2, nc2, 6.5, 7.5, 0.4);
      }
      for (const f of [0.3, 0.7]) k.light(0, D * f, HC - 0.6, '#b8a8ff', 5, 9, 0.8);   // a dim violet wash so the room reads
      for (const s of [-1, 1]) k.box(s * (W2 - 0.12), s * (W2 - 0.15), 0.6, back - 0.1, 0.1, 0.14, s > 0 ? '#3dd6ff' : '#ff57e6', { layer: 'glow', k: 1.2 });
      break;
    }
    case 'surf': {
      // a surf shop: boards standing nose up along the back wall, the counter in the back corner with a pegboard of
      // fins, leashes and wax behind it and a staff door beside it, floor racks of boards lying flat, a longboard hung
      // from the ceiling, wetsuits under a row of skateboard decks on the door-side wall, tees and shorts on the
      // counter side, a folding table of tees, a board and a mannequin in the window
      const sg = dA > 0 ? -1 : 1, sd = -sg, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24, xDoor = u.uw - 2.22;
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const wCs = sg > 0 ? 'right' : 'left', wDs = sd > 0 ? 'right' : 'left';
      // the counter, the accessories behind it, the staff door
      const cx1 = Math.min(2.8, Math.max(2.2, xMax * 0.24)), c0 = back - 2.35, c1 = back - 1.7, cm = (c0 + c1) / 2;
      SF.shopCounter(k, ...span(0, cx1), c0, c1, { body: '#8a6a4a', top: '#e9e2d4', pat: 2, sc: 0.5, topPat: 12, topSc: 0.6 });
      const posA = X(cx1 * 0.58);
      SF.posTerminal(k, posA, cm + 0.05, 1.0);
      u.counter = { a: posA, d: cm }; u.staff = { a: posA, d: back - 1.15 };
      FF.sunglassStand(k, X(cx1 - 0.3), c0 + 0.22, 1.0);
      for (let i = 0; i < 5; i++) k.cyl(X(0.35 + (i % 3) * 0.09), cm - 0.12 + Math.floor(i / 3) * 0.09, 0.038, 1.0, 1.03, k.pick(['#f4efe0', '#ffd23f', '#ff9ac8']), { seg: 10, noAO: true });
      SF.staffDoor(k, wCs, back - 0.8);
      FF.surfAccessories(k, 'back', ...span(0.2, cx1 + 0.15), W2, back, 1.15);
      const tvA = X((cx1 + 0.35) / 2);
      k.box(tvA - 0.52, tvA + 0.52, back - 0.06, back, 2.42, 3.02, '#111114', { noAO: true });
      k.decal('tv', k.pick([9, 4, 3]), tvA, back - 0.062, 2.72, 0.98, 0.551, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.95 });
      // the board wall
      FF.boardWall(k, ...span(cx1 + 0.4, xMax - 0.1), back);
      for (let x = cx1 + 1.2; x < xMax - 0.5; x += 2.4) k.light(X(x), back - 1.0, 3.3, '#fff4e0', 3.2, 4.0, 2.5);
      u.spots.push({ a: X(Math.min(xMax - 1.0, cx1 + 2.2)), d: back - 1.15, h: 0, pose: 'browse' });
      // wetsuits and decks on the door-side wall, clothes on the counter side
      const ws0 = 2.3, ws1 = back - 0.9;
      if (ws1 - ws0 > 1.4) {
        FF.wetsuitRail(k, sd, ws0, ws1, W2);
        FF.deckWall(k, wDs, ws0, ws1, 2.62, W2, back);
        u.spots.push({ a: X(xMax - 0.95), d: (ws0 + ws1) / 2, h: sd > 0 ? -Math.PI / 2 : Math.PI / 2, pose: 'browse' });
      }
      const cr1 = c0 - 0.75;
      if (cr1 - 1.4 > 1.2) {
        FF.wallRail(k, sg, 1.4, cr1, W2, ['tee', 'tee', 'shirt', 'pants']);
        for (const [i, d] of [[0, (1.4 + cr1) / 2 - 0.8], [1, (1.4 + cr1) / 2 + 0.8]]) if (d + 0.4 < cr1) k.framed(wCs, d, 2.55, 0.7, 0.52, 'picture', i, '#e9e2d4', 0.03, 0.04);
      }
      // floor racks of boards and a fold table of tees in the middle
      const fr0 = 2.7, fr1 = back - 1.45, dmR = (fr0 + fr1) / 2;
      let rx = Math.max(cx1 + 0.9, 2.2);
      const rxMax = Math.min(xDoor - 1.6, xMax - 1.5);
      // one row of racks in the middle, two in a deep shop (the front row starts nearer the window)
      const rows = fr1 - fr0 >= 6.6 ? [fr1 - 1.45, fr0 + 1.5] : fr1 - fr0 >= 2.9 ? [dmR] : [];
      rows.forEach((dm, ri) => {
        let x = rx;
        const xs = ri ? rxMax - 1.2 : rxMax;
        for (let n = 0; n < 3 && x < xs; n++, x += 1.75) { FF.boardRack(k, X(x), dm, fr1 - fr0 >= 3.3 ? 4 : 3); if (n === 0 && ri === 0) u.spots.push({ a: X(x + 0.75), d: dm, h: sg > 0 ? Math.PI / 2 : -Math.PI / 2, pose: 'browse' }); }
      });
      if (xDoor - 2.2 > 2.4) FN.foldTable(k, X(1.55), 2.75, 1.2, 0.72, '#c9a27c');
      // a round table of caps, flip-flops and sunscreen on a woven rug by the way in
      const tx = Math.min(xDoor - 2.0, Math.max(rx + 1.2, xMax * 0.55)), td = rows.length === 2 ? 1.75 : 2.6;
      if (k.free(X(tx) - 0.8, X(tx) + 0.8, td - 0.8, td + 0.8) && tx > 3.2) { rug(k, X(tx) - 1.15, X(tx) + 1.15, td - 0.95, td + 0.95, '#c9b28a'); FF.displayTable(k, X(tx), td, 0.6); u.spots.push({ a: X(tx), d: td - 0.9, h: 0, pose: 'browse' }); }
      // a longboard hung from the ceiling over the middle
      const hA = X(Math.min(xMax * 0.5, xDoor - 1.0));
      FF.hangingBoard(k, k.ductA !== undefined && Math.abs(hA - k.ductA) < 1.6 ? hA + (hA > k.ductA ? 0.8 : -0.8) : hA, D * 0.45, 3.15, HC, k.pick([0, 5]));
      // the window: a board on a stand showing its deck to the street, a mannequin, a plant
      const wx = Math.min(1.6, xDoor - 2.6);
      if (wx > 0.7) {
        const tilt = 0.12, V = [0, Math.sin(tilt), Math.cos(tilt)], wa = X(wx), bi = k.pick([1, 3, 6]), L = FF.boardLen(bi);
        FF.surfboard(k, wa, 0.85 + (L / 2) * Math.sin(tilt), 0.1 + (L / 2) * Math.cos(tilt), [1, 0, 0], V, bi);
        k.box(wa - 0.3, wa + 0.3, 0.6, 1.0, 0, 0.1, '#6b4a33', { pat: 2 });
        k.tube([wa, 1.0, 0.1], [wa, 1.12, 0.9], 0.015, '#2a2b2e', { seg: 5 });
        k.colBox(wa - 0.32, wa + 0.32, 0.55, 1.2, 1.8);
        if (wx + 1.0 < xDoor - 1.6) FN.mannequin(k, X(wx + 0.95), 1.0, k.pick(['#0e7c86', '#ff7a3d', '#ffd23f', '#2d7ac9']));
      }
      FN.plant(k, X(0.45), 0.85, 1.15);
      break;
    }
    case 'office':
    case 'apartment':
    case 'hotel': {
      const lux = kind === 'hotel';
      // reception desk / concierge
      const ra = dA === 0 ? -W2 + 2.6 : 0;
      counter(k, ra - 1.6, ra + 1.6, D * 0.45, D * 0.45 + 0.8, lux ? '#5a3c28' : '#e8e8e8', lux ? '#c9a46a' : '#3a3d44', 1.1);
      k.box(ra - 1.55, ra + 1.55, D * 0.45 - 0.02, D * 0.45, 0.82, 0.88, lux ? '#ffcf7a' : '#9fd4ff', { layer: 'glow', k: 0.9 }); // light band on the desk front
      k.box(ra - 0.3, ra + 0.3, D * 0.45 + 0.1, D * 0.45 + 0.12, 1.12, 1.4, '#7ad3ff', { layer: 'glow' });
      u.counter = { a: ra, d: D * 0.45 + 0.4 }; u.staff = { a: ra, d: D * 0.45 + 1.4 };
      // elevator bank on the back wall
      const n = Math.min(3, Math.max(1, Math.floor((u.uw - 3) / 2.6)));
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * 2.4 + (dA === 0 ? 2.0 : 0);
        k.box(a - 0.9, a + 0.9, back - 0.16, back - 0.13, 0, 2.6, '#9aa0a6', { layer: 'metal' });
        k.box(a - 0.02, a + 0.02, back - 0.17, back - 0.16, 0, 2.5, '#5a5d63');
        k.box(a - 1.0, a + 1.0, back - 0.18, back - 0.13, 2.6, 2.85, '#3a3d42');
        k.box(a - 0.25, a + 0.25, back - 0.19, back - 0.18, 2.66, 2.78, '#ffb35c', { layer: 'glow', k: 1.2 });
        k.box(a + 1.04, a + 1.16, back - 0.15, back - 0.13, 1.0, 1.4, '#c9ccd0', { layer: 'metal', noAO: true });
        k.decal('lift', 0, a + 1.1, back - 0.152, 1.2, 0.1, 0.2, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
      }
      u.elevator = { a: dA === 0 ? 2.0 : 0, d: back - 1.0 };
      // seating, plants, art
      const sa = dA > 0 ? -W2 + 2.2 : W2 - 2.2;   // the lounge on the side away from the door
      const sc = lux ? k.pick(['#2e4a3e', '#7a1f2c', '#3a3f6a']) : kind === 'office' ? '#3a3d42' : '#8a6a4a';
      sofa(k, sa, 2.6, 2.0, -1, sc);
      if (lux) { sofa(k, sa - 0.62, 0.95, 0.9, 1, sc); sofa(k, sa + 0.62, 0.95, 0.9, 1, sc); }
      table(k, sa, 1.75, 1.0, 0.55, lux ? '#3a2a1e' : '#2b2b2b', 0.42);
      if (lux) flowers(k, sa, 1.75, 0.42, 0.7);
      u.spots.push({ a: sa, d: 2.55, h: Math.PI, sit: true });
      if (kind === 'apartment') { const la = sa + (sa > 0 ? -1.35 : 1.35); k.cyl(la, 2.75, 0.14, 0, 0.03, '#2a2b2e', { seg: 10 }); k.cyl(la, 2.75, 0.015, 0.03, 1.5, '#2a2b2e', { seg: 6 }); k.cyl(la, 2.75, 0.2, 1.45, 1.75, '#fff1d6', { layer: 'glow', seg: 12, bot: true }); k.light(la, 2.75, 1.6, '#ffd9a0', 4, 4, 0); }
      plant(k, -W2 + 0.7, back - 0.8, 1.4); plant(k, W2 - 0.7, back - 0.8, 1.4);
      if (kind === 'apartment') {   // a bank of mailboxes on the side wall by the entrance, parcel lockers across from it, a notice board
        const mw = -W2 + 0.12, md = 1.85;
        k.box(mw, mw + 0.34, md - 0.78, md + 0.78, 0, 2.05, '#7a5a3e', { col: true });
        k.decal('mailbox', 0, mw + 0.342, md, 1.3, 1.44, 1.2, [1, 0, 0]);
        k.wallTake('left', md - 0.85, md + 0.85);
        const lk1 = Math.min(back - 1.6, 1.0 + 2.4);
        if (lk1 - 1.0 >= 1.3) FF.parcelLockers(k, 1, 1.0, lk1, W2);
        const nd = Math.min(back - 1.6, md + 2.1);
        if (k.wallFree('left', nd, 0.7)) FF.noticeBoard(k, -1, nd, W2);
        rug(k, sa - 1.3, sa + 1.3, 1.05, 3.25, '#8a7a66');
        for (const s of [-1, 1]) pendant(k, ra + s * 0.9, D * 0.45 + 0.4, '#ffd9a0', 2.75, 2.2, '#2b2c30');
      }
      if (kind === 'office') FF.directoryBoard(k, u.elevator.a - 2.55, D * 0.72 - 0.2, 0);
      if (!lux) {
        // a stone feature wall behind the lifts, a brass band and a cove of light over them; benches round a planter
        const ec = u.elevator.a, e0 = ec - (n - 1) * 1.2 - 1.6, e1 = ec + (n - 1) * 1.2 + 1.6;
        k.box(Math.max(-W2 + 0.12, e0), Math.min(W2 - 0.12, e1), back - 0.012, back, 0.02, HC, kind === 'office' ? '#4a4d52' : '#8a8276', { pat: 12, sc: 0.5, noAO: true });
        k.box(Math.max(-W2 + 0.12, e0), Math.min(W2 - 0.12, e1), back - 0.03, back - 0.012, 3.05, 3.09, '#c9a46a', { layer: 'metal', noAO: true });
        k.box(Math.max(-W2 + 0.12, e0), Math.min(W2 - 0.12, e1), back - 0.05, back - 0.03, 3.09, 3.115, '#fff1d6', { layer: 'glow', k: 0.9, noAO: true });
        k.wallTake('back', e0, e1);
        if (W2 >= 6 && D * 0.42 + 2.6 < D * 0.72 - 0.9) FF.planterIsland(k, W2 - 2.7, D * 0.42, D * 0.42 + 2.4, kind === 'office' ? '#6a6d72' : '#a89c88');
        // a deep lobby: two armchairs and a coffee table in the back corner behind the desk, a painting over them
        if (D > 10.2 && dA === 0) {
          const la = -W2 + 1.75, ld = back - 2.3, col = kind === 'office' ? '#2b2d33' : k.pick(['#8a6a4a', '#5a6a5a', '#7a5a5a']);
          rug(k, la - 1.0, la + 1.0, ld - 1.45, ld + 1.45, kind === 'office' ? '#4a4d52' : '#b8a888');
          sofa(k, la, ld - 0.95, 0.9, 1, col); sofa(k, la, ld + 0.95, 0.9, -1, col);
          table(k, la, ld, 0.7, 0.7, kind === 'office' ? '#2b2b2b' : '#5a4030', 0.42);
          plant(k, la + 1.25, ld + 1.1, 1.05);
          if (kind !== 'office' && k.wallFree('left', ld, 0.7)) k.framed('left', ld, 1.8, 1.2, 0.9, 'picture', k.pick([0, 1, 4, 6]), '#2a2420', 0.04, 0.08);
          u.spots.push({ a: la, d: ld - 0.95, h: 0, sit: true });
        }
      }
      if (lux) FF.luggageCart(k, ra + 2.3, D * 0.45 + 0.6);
      if (lux) {
        const cy = HC - 0.95, cd = D * 0.5 - 0.6;
        k.box(-0.012, 0.012, cd - 0.012, cd + 0.012, cy + 0.55, HC, '#8a6a3a');
        k.cyl(0, cd, 0.75, cy, cy + 0.05, '#c9a46a', { seg: 20, bot: true });
        k.cyl(0, cd, 0.45, cy + 0.32, cy + 0.36, '#c9a46a', { seg: 16, bot: true });
        for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; k.cyl(Math.cos(t) * 0.68, cd + Math.sin(t) * 0.68, 0.035, cy + 0.05, cy + 0.17, '#fff1d0', { layer: 'glow', seg: 6 }); }
        for (let i = 0; i < 8; i++) { const t = ((i + 0.5) / 8) * Math.PI * 2; k.cyl(Math.cos(t) * 0.4, cd + Math.sin(t) * 0.4, 0.03, cy + 0.36, cy + 0.46, '#fff1d0', { layer: 'glow', seg: 6 }); }
        k.cyl(0, cd, 0.16, cy - 0.25, cy + 0.55, '#ffe9b0', { layer: 'glow', seg: 10, bot: true });
        k.light(0, cd, cy, '#ffe2b0', 24, 10, 0.15);
        for (const s of [-1, 1]) for (const f of [0.32, 0.68]) sconce(k, s, D * f, 2.4, '#ffd9a0', 3);
        for (const s of [-1, 1]) artSide(k, s, D * 0.5, 1.45, 1.3, 0.9);
        // (columns clear of the lounge's sofa on the one side and the desk's prompt spot on the other)
        if (W2 >= 6) for (const s of [-1, 1]) for (const f of [0.3, 0.68]) column(k, s * Math.min(W2 * 0.55, W2 - 3.85), D * f, 0.28);
        rug(k, -2.4, 2.4, 1.2, D * 0.45 - 0.5, '#7a1f2c');
        if (ra === 0) { k.cyl(0, D * 0.25, 0.55, 0.0, 0.72, '#3a2a1e', { seg: 18, col: true }); k.cyl(0, D * 0.25, 0.6, 0.72, 0.76, '#e8e2d6', { seg: 18, pat: 3, sc: 0.4 }); flowers(k, 0, D * 0.25, 0.76, 1.1); }
      }
      else rug(k, -1.5, 1.5, 0.4, 2.0, '#3a3d42');
      if (kind === 'office') {
        // security gates before the lifts and a wall of oak slats
        const ga = u.elevator.a, gd = D * 0.72;
        for (let i = 0; i < 4; i++) {
          const a = ga - 1.35 + i * 0.9;
          k.box(a - 0.1, a + 0.1, gd - 0.45, gd + 0.45, 0, 1.0, '#c9ccd0', { layer: 'metal', col: true });
          k.box(a - 0.09, a + 0.09, gd - 0.47, gd - 0.45, 0.78, 0.92, '#5fd38a', { layer: 'glow', k: 1.1 });
          if (i < 3) k.box(a + 0.1, a + 0.36, gd - 0.015, gd + 0.015, 0.45, 1.15, '#ffffff', { layer: 'glass' });
        }
        const s = sa > 0 ? -1 : 1, aw = s * (W2 - 0.12);
        for (let d = 1.2; d < back - 1.2; d += 0.11) k.box(aw, aw - s * 0.07, d, d + 0.045, 0.25, 3.6, '#b98a5a', { pat: 2, sc: 0.4 });
        k.box(aw - s * 0.06, aw - s * 0.08, 1.2, back - 1.2, 3.62, 3.66, '#fff1d6', { layer: 'glow', k: 1.0 });
        k.wallTake(s > 0 ? 'right' : 'left', 1.2, back - 1.2);
        k.light(s * (W2 - 0.6), D * 0.5, 3.4, '#ffe2b0', 5, 5, 0.6);
      }
      if (lux) k.box(-2.0, 2.0, back - 0.15, back - 0.13, 3.0, 3.9, '#c9a46a', { k: 0.8 });
      break;
    }
    case 'guns': {
      // a gun shop: glass counters of handguns across the room with the long-gun wall behind them and the till in a gap
      // between them; a waist-high partition with a gate closes the staff side off at the counters' end. Ammunition on
      // the counter-side wall and a gondola, hunting clothes on rails and vests on forms, gun safes along the door-side
      // wall under the shop's logo with a slatwall of accessories behind them, the range door at the back between paper
      // targets, antlers over the ammunition, dressed forms in the window
      const sg = dA > 0 ? -1 : 1, wC = sg * (W2 - 0.12);
      const X = (x) => wC - sg * x, xMax = u.uw - 0.24;   // x: distance from the counter-side wall
      const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
      const sideC = sg > 0 ? 'right' : 'left', sideD = sg > 0 ? 'left' : 'right';
      const xDoor = (wC - dA) * sg, cd0 = Math.min(8.35, back - 4.3), cd1 = cd0 + 0.62;
      const xEnd = Math.min(12.4, xDoor - 4.6), svc0 = xEnd * 0.42, svc1 = svc0 + 1.6;
      const felt = k.pick(['#6e2226', '#2c4a38', '#b5a88e']);
      for (const [x0, x1] of [[0, svc0], [svc1, xEnd]]) {
        const n = Math.max(1, Math.round((x1 - x0) / 2.6)), w = (x1 - x0) / n;
        for (let i = 0; i < n; i++) GF.gunCase(k, ...span(x0 + i * w + 0.01, x0 + (i + 1) * w - 0.01), cd0, cd1, 1.0, felt);
      }
      SF.shopCounter(k, ...span(svc0 + 0.01, svc1 - 0.01), cd0, cd1, { h: 1.0, body: '#3a2a20', top: '#1d1d1f', pat: 22, sc: 0.8, band: '#c9a24a' });
      SF.posTerminal(k, X(svc0 + 0.45), cd0 + 0.32);
      u.counter = { a: X(svc0 + 1.05), d: cd0 + 0.31 }; u.staff = { a: X(svc0 + 1.05), d: cd1 + 0.75 };
      {
        // the partition: panels on a plinth between posts, the gate with its STAFF ONLY plate towards the shop
        const pa = X(xEnd + 0.03), g0 = cd1 + 0.55, g1 = g0 + 0.9, wood = '#3a2a20';
        k.colBox(pa - 0.04, pa + 0.04, cd1, back, 1.0);
        for (const [q0, q1] of [[cd1, g0], [g1, back]]) {
          k.box(pa - 0.022, pa + 0.022, q0, q1, 0, 0.08, '#1d1a17', { noAO: true });
          k.box(pa - 0.02, pa + 0.02, q0, q1, 0.08, 0.96, wood, { pat: 22, sc: 0.8, noAO: true });
          k.box(pa - 0.035, pa + 0.035, q0, q1, 0.96, 1.0, '#5a3c26', { pat: 2, noAO: true });
        }
        k.box(pa - 0.018, pa + 0.018, g0 + 0.04, g1 - 0.04, 0.12, 0.92, '#4a3626', { pat: 22, sc: 0.8, noAO: true });
        k.box(pa - 0.026, pa + 0.026, g0 + 0.04, g1 - 0.04, 0.92, 0.96, '#5a3c26', { pat: 2, noAO: true });
        for (const q of [cd1 + 0.035, g0, g1, back - 0.035]) k.box(pa - 0.035, pa + 0.035, q - 0.035, q + 0.035, 0, 1.05, '#2a1f18', { noAO: true });
        k.decal('staff', 0, pa - sg * 0.0195, (g0 + g1) / 2, 0.72, 0.34, 0.106, [-sg, 0, 0]);
        k.shadowRect(pa - 0.04, pa + 0.04, cd1, back, 0.12, 0.3);
        u.closed.push([...span(0, xEnd + 0.07), cd1, back]);   // behind the counters: staff only, shut by the gate
      }
      GF.longGunWall(k, ...span(0.25, xEnd - 0.1), back, HC, k.rnd() < 0.5 ? [0, 1, 2, 3] : [2, 0, 3, 1]);
      SF.staffDoor(k, sideC, Math.min(back - 1.4, cd1 + 1.6));
      rug(k, ...span(0.1, xEnd), cd0 - 0.95, cd0 - 0.08, '#2a2b2e');
      // ammunition by calibre on the counter-side wall, a gondola of ammunition and boxed accessories
      const shelfOpt = { back: '#2a2b2e', end: '#1d1d1f', board: '#3a3c40', lip: '#c9a24a', step: 0.3 };
      SF.wallShelves(k, 'd', 1.9, cd0 - 0.75, wC, 2.1, [0], { ...shelfOpt, s: -sg, dep: 0.36, fill: GF.ammoFill(k), head: 12 });
      const gx1 = Math.min(8.2, xEnd - 2.0);
      if (gx1 - 3.2 > 1.5) SF.gondola(k, ...span(3.2, gx1), 4.2, 1.45, [0], { ...shelfOpt, fill: GF.ammoFill(k), fillB: GF.gearFill(k), head: 13 });
      // hunting clothes, vests on forms, the safes under the logo, accessories on slatwall
      const CAMO = ['#4a5236', '#6b6a4a', '#5a4a32', '#3a3d30', '#8a7a5a', '#2a2b2e', '#b0601e'];
      for (const d of [2.9, 4.9]) FN.clothesRack(k, ...span(9, 12), d, { cols: CAMO, types: ['coat', 'coat', 'shirt', 'pants', 'tee'] });
      for (const d of [2.9, 4.9]) { FN.mannequin(k, X(13.3), d, k.pick(CAMO)); GF.vest(k, X(13.3), d, k.pick(['#3a3d30', '#4a5236', '#1d1d1f', '#6b6a4a'])); }
      const SAFE = ['#1f2a24', '#2a2b2e', '#5a1a1a', '#1d2a3a'];
      let sn = 0, sEnd = 2.9;
      for (let d = 2.9; d < cd0 - 1.2; d += 0.84) { GF.gunSafe(k, X(xMax - 0.33), d, [sg, 0], SAFE[sn++ % SAFE.length]); sEnd = d; }
      k.framed(sideD, (2.9 + sEnd) / 2, 2.55, 2.2, 0.66, 'gunLogo', 0, '#1a1a1c', 0.03);
      GF.gearWall(k, sideD, cd0 - 0.6, back - 1.2, W2, back);
      // the range door between paper targets, NO LOADED FIREARMS over one of them
      const rx = Math.min(xMax - 1.0, Math.max(xEnd + 1.6, xDoor - 1.2));
      GF.rangeDoor(k, 'back', X(rx), W2, back);
      k.onWall('back', X(rx - 1.4), 1.6, 0.5, 0.75, 'target', 0);
      k.onWall('back', X(rx + 1.35), 1.6, 0.5, 0.75, 'target', 1);
      k.onWall('back', X(rx - 1.4), 2.25, 0.5, 0.16, 'noloaded');
      for (const d of [3.4, 6.2]) GF.antlers(k, sideC, d, 3.05, W2, back);
      // the window: forms in hunting jackets, one in a vest, under a spot
      for (const [x, v] of [[1.1, 0], [2.4, 1]]) { FN.mannequin(k, X(x), 0.95, k.pick(CAMO)); if (v) GF.vest(k, X(x), 0.95, '#4a5236'); }
      k.light(X(1.75), 1.0, 3.0, '#fff1d6', 1.6, 3.0, 3);
      u.spots.push({ a: X(1.2), d: cd0 - 0.7, h: 0, pose: 'browse' }, { a: X(xEnd - 1.0), d: cd0 - 0.7, h: 0, pose: 'browse' },
        { a: X(0.95), d: 4.6, h: -sg * Math.PI / 2, pose: 'browse' }, { a: X(xMax - 1.15), d: 4.0, h: sg * Math.PI / 2, pose: 'browse' },
        { a: X(10.5), d: 3.9, h: 0, pose: 'browse' });
      break;
    }
    case 'safehouse': {
      // the player's safehouse, a loft flat in one room: the living room at the front faces a partition with the TV
      // (the bed on its far side, with the wardrobe, a gun safe and the bathroom door along that wall); the kitchen along
      // the back wall with an island and stools; a dining table under pendants by a sideboard; a desk under the planning
      // board by the window; a console with a mirror and a coat stand in the hall; curtains at the windows
      const aL = -W2 + 0.12, aR = W2 - 0.12, wallCol = STY.safehouse.wall[0];
      // living room
      HF.mediaWall(k, aL, -3.6, 6.5, wallCol, 4);
      rug(k, -8.7, -4.3, 2.3, 5.95, '#b9a88a');
      FN.sofa(k, -6.5, 3.2, 2.8, 1, '#56616b');
      FN.sofa(k, -3.2, 3.6, 0.95, 1, '#8a6a4a');
      FN.table(k, -6.5, 4.75, 1.25, 0.62, '#6b4a33', 0.42, true);
      HF.floorLamp(k, -8.9, 2.4);
      HF.bookcase(k, 'left', 3.2, 5.6, W2, back);
      FN.plant(k, -9.1, 0.95, 1.2);
      k.framed('left', 1.75, 1.65, 0.8, 0.6, 'picture', 2, '#2a2420', 0.03, 0.06);
      // the bedroom behind the partition
      rug(k, -8.0, -4.0, back - 2.6, back - 0.6, '#8a3b3b');
      HF.bed(k, -6.0, back, 1.8, 2.15, '#e9e4da', '#3a4a5a');
      for (const s of [-1, 1]) { HF.nightstand(k, -6.0 + s * 1.2, back - 0.24); HF.tableLamp(k, -6.0 + s * 1.2, back - 0.24, 0.56); }
      k.framed('back', -6.0, 2.05, 1.5, 0.75, 'picture', 6, '#2a2420', 0.035);
      HF.wardrobe(k, 'left', 7.2, 9.6, W2, back);
      GF.gunSafe(k, aL + 0.33, 10.2, [1, 0], '#2a2b2e');
      HF.interiorDoor(k, 'left', back - 1.0, W2, back);
      // the kitchen: the run along the back wall, the fridge in the corner, the island with stools under pendants
      HF.kitchenRun(k, 2.0, aR - 0.92, back, HC);
      HF.fridge(k, aR - 0.92, aR - 0.02, back);
      HF.island(k, 3.4, 6.8, back - 2.85, back - 1.95);
      for (const a of [3.9, 5.1, 6.3]) SF.barStool(k, a, back - 3.1, '#2a2b2e', 0.66, [0, 1]);
      for (const a of [4.1, 5.1, 6.1]) pendant(k, a, back - 2.4, '#ffe2b0', 2.75, 2.2, '#1d1d1f', 1.0);
      HF.herbPot(k, 6.3, back - 2.35, 0.92);
      // dining: the table on a rug under two pendants, the sideboard with a lamp, flowers and a picture over it
      rug(k, 3.3, 7.7, 3.4, 6.6, '#c9b8a0');
      FN.table(k, 5.5, 5.0, 2.0, 1.0, '#8a6a4a', 0.75, false);
      for (const a of [4.85, 5.5, 6.15]) { FN.chair(k, a, 4.28, 0, '#3a2e26'); FN.chair(k, a, 5.72, 1, '#3a2e26'); }
      flowers(k, 5.5, 5.0, 0.75, 0.75);
      for (const a of [4.9, 6.1]) pendant(k, a, 5.0, '#ffe2b0', 2.55, 2.4, '#e8e2d6', 1.0);
      {
        const s0 = 4.2, s1 = 6.2, f = aR - 0.45;
        k.box(f, aR, s0, s1, 0.1, 0.8, '#6b4a33', { col: true, pat: 22, sc: 0.6 });
        k.box(f + 0.03, aR, s0 + 0.03, s1 - 0.03, 0, 0.1, '#1d1a17', { noAO: true });
        k.box(f - 0.02, aR, s0 - 0.02, s1 + 0.02, 0.8, 0.84, '#5a4030', { pat: 2, noAO: true });
        const dw = (s1 - s0 - 0.04) / 3;
        for (let i = 0; i < 3; i++) {
          const q0 = s0 + 0.02 + i * dw + 0.004, q1 = q0 + dw - 0.008, m = (q0 + q1) / 2;
          k.box(f - 0.016, f, q0, q1, 0.14, 0.76, '#7a5a40', { pat: 22, sc: 0.6, noAO: true });
          k.box(f - 0.03, f - 0.016, m - 0.05, m + 0.05, 0.62, 0.635, '#c9a46a', { layer: 'metal', noAO: true });
        }
        HF.tableLamp(k, aR - 0.22, s0 + 0.35, 0.84);
        flowers(k, aR - 0.22, s1 - 0.35, 0.84, 0.6);
        k.framed('right', (s0 + s1) / 2, 1.85, 1.1, 0.8, 'picture', 4, '#c9a46a', 0.04, 0.08);
        k.wallTake('right', s0, s1);
      }
      {
        // a split air-conditioner high on the right wall
        const d0 = 7.3, d1 = 8.25, y0 = 2.92, y1 = 3.22;
        k.box(aR - 0.22, aR, d0, d1, y0, y1, '#f4f4f2', { noAO: true, pat: 10 });
        k.box(aR - 0.226, aR - 0.22, d0 + 0.04, d1 - 0.04, y0 + 0.02, y0 + 0.07, '#3a3c40', { noAO: true });
        k.box(aR - 0.226, aR - 0.22, d1 - 0.12, d1 - 0.09, y1 - 0.06, y1 - 0.05, '#7ad3ff', { layer: 'glow', k: 1.2 });
        k.wallTake('right', d0, d1);
      }
      // the desk under the planning board, the hall by the door
      HF.workDesk(k, 'right', 0.75, 2.55, W2, back);
      k.framed('right', 1.65, 1.85, 1.45, 1.05, 'heist', 0, '#5a3c26', 0.04);
      FN.table(k, 1.6, 0.52, 1.0, 0.36, '#6b4a33', 0.8, false);
      HF.tableLamp(k, 1.95, 0.52, 0.8);
      k.lathe(1.3, 0.52, [[0.0, 0.8], [0.09, 0.81], [0.11, 0.85], [0.1, 0.85]], '#2a2b2e', { seg: 12 });
      k.box(1.25, 1.95, 0.3, 0.33, 1.25, 2.05, '#c9a46a', { noAO: true });
      k.box(1.29, 1.91, 0.33, 0.336, 1.29, 2.01, '#e8eef2', { layer: 'metal', noAO: true });
      HF.coatStand(k, -1.75, 0.75);
      // curtains drawn back from the windows on a rod
      for (const [w0, w1] of u.windows || [[-7, -3], [3, 7]]) {
        HF.curtain(k, w0 - 0.75, w0 + 0.05, 0.36, 0.05, 3.15, '#d9cfbf');
        HF.curtain(k, w1 - 0.05, w1 + 0.75, 0.36, 0.05, 3.15, '#d9cfbf');
        k.tube([w0 - 0.85, 0.385, 3.2], [w1 + 0.85, 0.385, 3.2], 0.014, '#2a2b2e', { seg: 6, caps: true });
        for (const a of [w0 - 0.8, w1 + 0.8]) k.box(a - 0.015, a + 0.015, 0.3, 0.4, 3.17, 3.23, '#2a2b2e', { noAO: true });
      }
      // lived in: a throw and cushions on the sofa; pizza, beers and a controller on the coffee table; an olive duffel
      // on the gun safe, an open one spilling cash by the bed
      HF.throwOver(k, -7.9, 1, 3.2, 1);
      HF.pizzaBox(k, -6.83, 4.76, 0.42, 0.25);
      for (const [a, d] of [[-6.42, 4.62], [-6.31, 4.9], [-6.06, 4.66]]) HF.beerBottle(k, a, d, 0.42);
      HF.gamepad(k, -6.18, 4.95, 0.42, 0.6);
      HF.duffel(k, aL + 0.33, 10.2, [0, 1], 1.52, '#4a5240');
      HF.duffel(k, -8.35, 10.95, [0, 1], 0, '#1d1f22', true);
      // the middle of the loft: a pool table under its lamp
      FO.poolTable(k, 0.0, 5.0);
      FO.billiardLamp(k, 0.0, 5.0, 1.72, HC);
      // a slatted oak screen floor to ceiling between the bed and the gym corner (the way into the bedroom is the gap
      // between it and the partition); a tall plant at its end
      {
        const sa = -3.75, d0 = 8.0, d1 = back;
        k.colBox(sa - 0.05, sa + 0.05, d0, d1, HC);
        for (const [y0, y1] of [[0, 0.05], [HC - 0.05, HC]]) k.box(sa - 0.05, sa + 0.05, d0, d1, y0, y1, '#3a2a1e', { noAO: true });
        for (let d = d0 + 0.02; d < d1 - 0.03; d += 0.105) k.box(sa - 0.035, sa + 0.035, d, d + 0.045, 0.05, HC - 0.05, '#b8915e', { noAO: true, k: k.r(0.88, 1.06) });
        plant(k, -3.1, 8.45, 1.25);
      }
      // the gym corner: bare brick on the back wall, rubber flooring, a mirror over the dumbbell rack, kettlebells, a
      // bench press with a towel over it and a bottle by it, a heavy bag, a pull-up bar on the brick, a plyo box
      {
        k.box(-3.68, 1.98, back - 0.016, back, 0, HC, '#a5583f', { pat: 6, noAO: true });
        k.box(-3.62, 1.9, 9.3, back - 0.016, 0.02, 0.032, '#4a4d52', { pat: 20, noAO: true });
        const m0 = -3.3, m1 = -0.6, f = back - 0.016;
        k.box(m0, m1, f - 0.014, f, 0.25, 2.3, FO.MIRROR, { pat: 23, noAO: true });
        for (const [x0, x1, y0, y1] of [[m0 - 0.025, m1 + 0.025, 0.225, 0.25], [m0 - 0.025, m1 + 0.025, 2.3, 2.325], [m0 - 0.025, m0, 0.25, 2.3], [m1, m1 + 0.025, 0.25, 2.3]]) k.box(x0, x1, f - 0.02, f, y0, y1, '#1d1d1f', { noAO: true });
        k.wallTake('back', m0, m1);
        FO.dumbbellRack(k, -3.1, -1.3, back - 0.66, -1);
        FO.kettlebells(k, -1.2, -0.35, back - 0.3);
        const ba = -2.0, bd = back - 2.3;
        FO.benchPress(k, ba, bd, 1);
        k.box(ba - 0.17, ba + 0.17, bd + 0.3, bd + 0.52, 0.46, 0.47, '#e8e4dc', { pat: 16, sc: 0.3, noAO: true });
        for (const s of [-1, 1]) k.box(Math.min(ba + s * 0.17, ba + s * 0.18), Math.max(ba + s * 0.17, ba + s * 0.18), bd + 0.3, bd + 0.52, 0.27, 0.47, '#e8e4dc', { pat: 16, sc: 0.3, noAO: true, k: 0.9 });
        k.lathe(ba + 0.32, bd + 0.75, [[0.0, 0.032], [0.036, 0.032], [0.037, 0.22], [0.03, 0.245], [0.016, 0.255], [0.0, 0.26]], '#3a9ad9', { seg: 10, pat: 10 });
        FO.punchingBag(k, 0.75, back - 1.6, HC, '#1d1d1f');
        for (const x of [0.0, 1.2]) {
          k.box(x - 0.05, x + 0.05, f - 0.012, f, 2.12, 2.42, '#2a2b2e', { noAO: true });
          k.box(x - 0.022, x + 0.022, back - 0.5, f - 0.012, 2.25, 2.3, '#2a2b2e', { noAO: true });
        }
        k.tube([-0.1, back - 0.46, 2.275], [1.3, back - 0.46, 2.275], 0.016, '#d9dde3', { seg: 8, layer: 'metal', caps: true });
        k.box(1.15, 1.75, back - 0.64, back - 0.14, 0.03, 0.52, '#b8915e', { col: true, pat: 2, sc: 0.5 });
        k.box(1.149, 1.751, back - 0.641, back - 0.139, 0.22, 0.28, '#1d1d1f', { noAO: true });
        // a track of spots on the ceiling over it, turned to wash the brick (its light joins the nearest group of the
        // ceiling's downlights in the shader: the room has no lamp slot to spare)
        const td = back - 2.4, ty = HC - 0.04;
        k.box(-3.2, 1.0, td - 0.018, td + 0.018, ty, HC, '#1d1d1f', { noAO: true });
        k.ceilTake(-3.25, 1.05, td - 0.05, td + 0.05);
        for (const a of [-2.7, -1.6, -0.5, 0.6]) {
          const c0 = [a, td + 0.02, ty - 0.1], c1 = [a, td + 0.13, ty - 0.23], n = [0, 0.65, -0.76];
          k.tube([a, td, ty], [a, td + 0.01, ty - 0.1], 0.008, '#1d1d1f', { seg: 4 });
          k.tube(c0, c1, 0.045, '#1d1d1f', { seg: 10, caps: true });
          k.tube(c1, [c1[0], c1[1] + n[1] * 0.004, c1[2] + n[2] * 0.004], 0.036, '#fff4dc', { seg: 10, caps: true, layer: 'glow', k: 1.4 });
        }
        k.light(-1.8, 9.5, HC - 0.25, '#fff1d6', 4, 9, 1);
      }
      // the save / sleep / wardrobe point: the foot of the bed
      u.counter = { a: -6.0, d: back - 2.65 + 1.0 }; u.staff = null;
      break;
    }
    case 'vacant':
    default: {
      // an empty shop to let: what the last tenant left and the fit-out crew brought (world/fitout.js)
      FO.vacantRoom(k, u, back, HC);
      { const pa = dA > 0 ? -W2 + 1.0 : W2 - 1.0; k.box(pa - 0.6, pa + 0.6, 0.18, 0.2, 1.2, 2.0, '#ffffff', { k: 0.95 }); }   // FOR LEASE paper in the glass away from the door
      pendant(k, -W2 * 0.35, D * 0.4, '#ffcf8a', 2.9, 6, null); pendant(k, W2 * 0.3, D * 0.68, '#ffcf8a', 2.9, 5, null);
      u.counter = null; u.staff = null;
      break;
    }
  }
}

// ---------- materials ----------
// up to NL lamps per unit: position + reach, colour x intensity + downward cone; uAmb = the room's bounce light
// uAmbC: the bounce light that faces looking down get (the lit floor's); unitAmb(n): the bounce light for a view-space
// normal, from uAmb (floor, looking up) through the walls to uAmbC (ceiling)
const LIGHT_PARS = `uniform vec4 uLP[${NL}]; uniform vec4 uLC[${NL}]; uniform vec3 uAmb; uniform vec3 uAmbC; uniform vec4 uFront;
vec3 unitAmb(vec3 nV) { float ny = dot(nV, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)); return uAmb + (uAmbC - uAmb) * clamp(0.5 - 0.5 * ny, 0.0, 1.0); }`;
const LIGHT_LOOP = unitLampGLSL('uLP', 'uLC');
const newLU = () => ({
  uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4()) },
  uLC: { value: Array.from({ length: NL }, () => new THREE.Vector4()) },
  uAmb: { value: new THREE.Vector3(0.03, 0.028, 0.025) },
  uAmbC: { value: new THREE.Vector3(0.03, 0.028, 0.025) },
  uFront: { value: new THREE.Vector4(0, 0, -1e4, 0) },   // inward direction (x, z), its offset (depth into the shop), half width
  uSide: { value: new THREE.Vector4(1, 0, 0, 0) },       // the storefront direction (x, z), its offset, the door's position along it
  uWin: { value: new THREE.Vector4(-1e4, 1e4, 0, 0) },   // a home's two window spans along its front (a shop: glass right across)
  uMir: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },   // how bright the floor, walls, ceiling look (mirrors)
  uCan: { value: new THREE.Vector4(0, 1, 0, 1) }, uCanN: { value: new THREE.Vector2(0, 0) },   // the round downlights' grid: first a, step, first d, step; counts
});

// The sun reaches a room only through its glass front. The city's shadow map can't tell: three.js draws shadow
// casters back faces only, so inside a building's shell every point reads as lit (the sun streaked across shop
// floors and walls in odd diagonal bands). Per vertex: where the ray towards the sun crosses the storefront plane
// (a along the front, y above the floor; both are linear in the position, so they interpolate exactly), and the
// sun's shadow is looked up at that crossing instead (a building across the street, an awning). Per pixel: lit
// only if that crossing is in the glass (not the kick plates, the header, a mullion or the door's frame).
const SUN_PARS_V = 'uniform vec4 uFront; uniform vec4 uSide; uniform vec3 uLightDir; varying vec4 vSunHit; vec3 gSunShift = vec3(0.0);';
const SUN_V = (wp) => `{
  vec3 Ls = normalize(uLightDir);
  float li = dot(Ls.xz, uFront.xy);
  float dP = dot(${wp}.xz, uFront.xy) - uFront.z;
  float tS = max(dP, 0.0) / max(-li, 0.06);
  vSunHit = vec4(dot(${wp}.xz, uSide.xy) - uSide.z + dot(Ls.xz, uSide.xy) * tS, ${wp}.y - ${CURB_H.toFixed(3)} + Ls.y * tS, li, dP);
  gSunShift = Ls * tS;
}`;
const SUN_SHADOW_V = `#ifdef USE_SHADOWMAP
  vec4 wpKeepS = worldPosition; worldPosition.xyz += gSunShift;
#endif
#include <shadowmap_vertex>
#ifdef USE_SHADOWMAP
  worldPosition = wpKeepS;
#endif`;
const SUN_F = `uniform vec4 uSide; uniform vec4 uWin; varying vec4 vSunHit;
// a home's front (the safehouse): glass only in its two windows (uWin: their spans along it; sills at 1.2 m, heads at
// 2.8) and the door, glazed full height; elsewhere it is wall. 1 in the glass. (A shop - uWin.x < -1000 - is glass
// right across and its mullions are handled by the caller.) pa, py: the softening along the front and up it.
float homeGlass(float a, float y, float pa, float py) {
  if (uWin.x < -1000.0) return 1.0;
  float wy = smoothstep(1.2 - py, 1.2 + py, y) * (1.0 - smoothstep(2.8 - py, 2.8 + py, y));
  float w1 = smoothstep(uWin.x - pa, uWin.x + pa, a) * (1.0 - smoothstep(uWin.y - pa, uWin.y + pa, a));
  float w2 = smoothstep(uWin.z - pa, uWin.z + pa, a) * (1.0 - smoothstep(uWin.w - pa, uWin.w + pa, a));
  float dr = (1.0 - smoothstep(0.95 - pa, 0.95 + pa, abs(a - uSide.w))) * (1.0 - smoothstep(3.05 - py, 3.05 + py, y));
  return max(max(w1, w2) * wy, dr);
}
float sunMullion(float a, float s0, float s1, float pen) {
  float L = s1 - s0;
  if (L < 0.05 || a < s0 - 0.1 || a > s1 + 0.1) return 0.0;
  float st = max(1.4, L / max(1.0, floor(L / 2.2 + 0.5)));
  float n = clamp(floor((a - s0) / st + 0.5), 0.0, floor((L + 0.01) / st));
  return 1.0 - smoothstep(0.05 - pen, 0.05 + pen, abs(a - s0 - n * st));
}
float sunGlass() {
  float dP = vSunHit.w;
  if (dP < 0.12) return 1.0;
  if (vSunHit.z > -0.02) return 0.0;
  float a = vSunHit.x, y = vSunHit.y, W2 = uFront.w, dA = uSide.w;
  float pen = 0.012 + dP * 0.0045;
  if (uWin.x > -1000.0) return homeGlass(a, y, pen, pen) * 0.8;
  float m = smoothstep(-W2 - pen, -W2 + pen, a) * (1.0 - smoothstep(W2 - pen, W2 + pen, a));
  float door = 1.0 - step(0.95, abs(a - dA));
  float y0 = door > 0.5 ? 0.0 : 0.42, y1 = door > 0.5 ? 3.05 : 3.4;
  m *= smoothstep(y0 - pen, y0 + pen, y) * (1.0 - smoothstep(y1 - pen, y1 + pen, y));
  m *= smoothstep(0.03 - pen, 0.03 + pen, abs(abs(a - dA) - 0.98));
  m *= 1.0 - max(sunMullion(a, -W2, dA - 0.95, pen), sunMullion(a, dA + 0.95, W2, pen));
  return m * 0.8;
}`;


function surfaceMaterial(LU) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02, envMapIntensity: 0.35 });
  return atmoMat(m, 'unitSurfL', (sh) => {
    sh.uniforms.uMir = LU.uMir; sh.uniforms.uCan = LU.uCan; sh.uniforms.uCanN = LU.uCanN; sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uAmbC = LU.uAmbC; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide; sh.uniforms.uWin = LU.uWin;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPat; varying vec2 vPat; varying vec3 vWPu; varying vec3 vNu;\n' + SUN_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = aPat; vWPu = (modelMatrix * vec4(position, 1.0)).xyz; vNu = normal;\n' + SUN_V('vWPu'))
      .replace('#include <shadowmap_vertex>', SUN_SHADOW_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPat; varying vec3 vWPu; varying vec3 vNu; uniform float uNight; uniform vec3 uMir[3]; uniform vec4 uCan; uniform vec2 uCanN; ${LIGHT_PARS}
        ${GLSL_NOISE}
        ${SUN_F}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float patRough = -1.0, patGloss = 0.0;
        if (vPat.x > 0.5) {
          vec3 an = abs(vNu);
          vec2 uv = an.y > 0.5 ? vWPu.xz : (an.x > 0.5 ? vec2(vWPu.z, vWPu.y) : vec2(vWPu.x, vWPu.y));
          float sc = max(vPat.y, 0.05);
          vec3 c = diffuseColor.rgb;
          float id = vPat.x;
          if (id < 1.5) { // checker tiles with grout
            vec2 q = uv / sc; vec2 f = fract(q); vec2 i = floor(q);
            float chk = mod(i.x + i.y, 2.0);
            float g = 1.0 - smoothstep(0.0, 0.035, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            c = mix(c, c * 0.42, chk); c = mix(c, vec3(0.62) * clamp(dot(c, vec3(0.3, 0.59, 0.11)) * 4.0, 0.12, 1.0), g * 0.55); patRough = 0.42;
          } else if (id < 2.5) { // wood planks
            vec2 q = uv / sc; float row = floor(q.y * 5.5); float off = hash12(vec2(row, 3.1)) * 3.0;
            float plank = floor(q.x * 0.8 + off); float tone = hash12(vec2(plank, row));
            float grain = vnoise(vec2(q.x * 9.0, q.y * 60.0)) * 0.18;
            float seam = 1.0 - smoothstep(0.0, 0.04, min(fract(q.y * 5.5), 1.0 - fract(q.y * 5.5)));
            c *= 0.78 + 0.35 * tone + grain; c *= 1.0 - seam * 0.45; patRough = 0.55;
          } else if (id < 3.5) { // stone / marble tiles
            vec2 q = uv / sc; vec2 f = fract(q); vec2 i = floor(q);
            float vein = smoothstep(0.75, 0.95, abs(sin((q.x + q.y) * 3.0 + fbm3(q * 2.0) * 6.0)));
            float g = 1.0 - smoothstep(0.0, 0.02, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            c *= 0.92 + 0.12 * hash12(i); c = mix(c, c * 0.72, vein * 0.5); c = mix(c, c * 0.6, g); patRough = 0.3;
          } else if (id < 4.5) { // carpet
            c *= 0.85 + 0.3 * vnoise(uv * 40.0 / sc); patRough = 0.96;
          } else if (id < 5.5) { // mosaic
            vec2 q = uv / (0.1 * sc); vec2 f = fract(q);
            c *= 0.8 + 0.35 * hash12(floor(q));
            float g = 1.0 - smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            c = mix(c, vec3(0.85), g * 0.5); patRough = 0.3;
          } else if (id < 6.5) { // brick (mortar fades out with distance to avoid moire)
            vec2 q = vec2(uv.x / 0.25, uv.y / 0.075); q.x += mod(floor(q.y), 2.0) * 0.5;
            vec2 f = fract(q);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 2.5, 0.0, 1.0);
            float g = 1.0 - smoothstep(0.0, 0.09, min(min(f.x, 1.0 - f.x) * 0.3, min(f.y, 1.0 - f.y)));
            c *= mix(1.0, 0.82 + 0.3 * hash12(floor(q)), aa);
            c = mix(c, mix(c, vec3(0.55, 0.53, 0.5), 0.45) * 1.15, g * 0.65 * aa); patRough = 0.9;
          } else if (id < 7.5) { // subway tiles
            vec2 q = vec2(uv.x / 0.2, uv.y / 0.1); q.x += mod(floor(q.y), 2.0) * 0.5;
            vec2 f = fract(q);
            float g = 1.0 - smoothstep(0.0, 0.05, min(min(f.x, 1.0 - f.x) * 0.5, min(f.y, 1.0 - f.y)));
            c = mix(c, c * 0.8, g * 0.8); patRough = 0.18;
          } else if (id < 8.5) { // polished concrete
            c *= 0.86 + 0.24 * fbm3(uv * 0.7); patRough = 0.35;
          } else if (id < 9.5) { // wainscot: darker panel below the chair rail
            float hgt = vWPu.y - ${CURB_H.toFixed(2)};
            float low = 1.0 - step(1.05, hgt);
            float rail = 1.0 - smoothstep(0.0, 0.03, abs(hgt - 1.05));
            float panel = 1.0 - smoothstep(0.0, 0.02, min(fract(uv.x / 0.9), 1.0 - fract(uv.x / 0.9))) ;
            c = mix(c, c * 0.55, low); c = mix(c, c * 0.45, panel * low * 0.6); c = mix(c, vec3(0.9, 0.86, 0.78), rail * 0.7);
          } else if (id < 10.5) { // glossy lacquer / glass tiles
            patRough = 0.1; patGloss = 1.0;
          } else if (id < 11.5) { // large porcelain tiles: thin grout, every tile a hair different
            vec2 q = uv / sc; vec2 f = fract(q); vec2 i = floor(q);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 4.0, 0.0, 1.0);
            float g = 1.0 - smoothstep(0.0, 0.004 / sc, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            c *= 0.95 + 0.07 * hash12(i) + 0.06 * (fbm3(uv * 1.6 + i * 3.1) - 0.5);
            c = mix(c, c * 0.78 + 0.05, g * aa); patRough = 0.2;
          } else if (id < 12.5) { // terrazzo: stone chips in the cement
            vec2 q = uv * 26.0 / sc;
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 1.5, 0.0, 1.0);
            float chip = smoothstep(0.66, 0.7, vnoise(q) * 0.75 + hash12(floor(q * 0.5)) * 0.25);
            vec3 chipC = mix(vec3(0.3, 0.29, 0.27), vec3(0.93, 0.9, 0.84), hash12(floor(q * 0.8) + 3.7));
            chipC = mix(chipC, vec3(0.62, 0.36, 0.3), step(0.85, hash12(floor(q * 0.8) + 9.1)));
            c = mix(c * (0.95 + 0.07 * vnoise(uv * 2.5)), chipC, chip * 0.65 * aa); patRough = 0.28;
          } else if (id < 13.5) { // small hexagon tiles
            vec2 q = uv / (0.085 * sc);
            vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
            vec2 a1 = mod(q, r) - h, b1 = mod(q - h, r) - h;
            vec2 gv = dot(a1, a1) < dot(b1, b1) ? a1 : b1;
            vec2 ag = abs(gv); float e = max(dot(ag, normalize(r)), ag.x);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 2.5, 0.0, 1.0);
            c *= 0.92 + 0.12 * hash12(floor((q - gv) * 2.0));
            c = mix(c, vec3(0.7) * clamp(dot(c, vec3(0.33)) * 2.5, 0.25, 1.1), smoothstep(0.43, 0.47, e) * 0.75 * aa); patRough = 0.28;
          } else if (id < 14.5) { // parquet: squares of three planks, each square turned a quarter
            vec2 q = uv / (0.45 * sc); vec2 cell = floor(q); vec2 f = fract(q);
            bool turn = mod(cell.x + cell.y, 2.0) > 0.5;
            vec2 pf = turn ? f.yx : f;
            float pl = floor(pf.y * 3.0);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 6.0, 0.0, 1.0);
            float tone = hash12(cell * 3.1 + pl * 1.7);
            float grain = (vnoise(vec2(pf.x * 7.0, pf.y * 55.0) + cell * 7.0) - 0.5) * 0.2;
            float ps = min(fract(pf.y * 3.0), 1.0 - fract(pf.y * 3.0)) / 3.0;
            float seam = 1.0 - smoothstep(0.0, 0.01, min(min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)), ps));
            c *= 0.82 + 0.28 * tone + grain * aa; c *= 1.0 - seam * 0.45 * aa; patRough = 0.45;
          } else if (id < 15.5) { // suspended ceiling: mineral-fibre tiles in a white metal grid
            vec2 q = uv / (0.6 * sc); vec2 f = fract(q);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 5.0, 0.0, 1.0);
            float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 0.6 * sc;
            float bar = 1.0 - smoothstep(0.011, 0.014, e);
            float rim = smoothstep(0.014, 0.035, e);
            float fis = (vnoise(uv * 70.0) - 0.5) * 0.14 + (hash12(floor(uv * 260.0)) - 0.5) * 0.08;
            c = c * (1.0 + fis * aa) * mix(1.0, mix(0.86, 1.0, rim), aa);
            c = mix(c, c * 1.06 + 0.02, bar * aa); patRough = 0.95;
          } else if (id < 16.5) { // woven upholstery
            vec2 q = uv * 240.0;
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 0.4, 0.0, 1.0);
            float w = sin(q.x) * sin(q.y) * 0.5 + 0.5;
            c *= 0.88 + 0.16 * mix(0.5, w, aa) + 0.08 * (vnoise(uv * 13.0) - 0.5); patRough = 0.95;
          } else if (id < 17.5) { // leather: fine pebbled grain, a soft sheen
            float n = vnoise(uv * 150.0) * 0.5 + vnoise(uv * 37.0) * 0.5;
            float aa = clamp(1.0 - max(fwidth(uv.x), fwidth(uv.y)) * 60.0, 0.0, 1.0);
            c *= 0.88 + 0.22 * mix(0.5, n, aa); patRough = 0.4;
          } else if (id < 18.5) { // painted plaster: a little uneven
            c *= 0.955 + 0.06 * fbm3(uv * 1.2) + 0.025 * vnoise(uv * 21.0); patRough = 0.86;
          } else if (id < 19.5) { // striped wallpaper with a faint damask
            float sq = uv.x / (0.16 * sc); float s = fract(sq);
            float aa = clamp(1.0 - fwidth(sq) * 3.0, 0.0, 1.0);
            float band = smoothstep(0.0, 0.03, s) * (1.0 - smoothstep(0.47, 0.5, s));
            float dam = vnoise(vec2(uv.x * 26.0, uv.y * 15.0));
            c *= mix(1.0, 0.88 + 0.16 * band, aa) * (0.97 + 0.05 * dam * aa); patRough = 0.8;
          } else if (id < 20.5) { // rubber flooring with coloured flecks
            vec2 q = uv * 110.0; float h = hash12(floor(q));
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 0.6, 0.0, 1.0);
            vec3 fl = mix(vec3(0.55), vec3(0.18, 0.4, 0.75), step(0.5, hash12(floor(q) + 1.3)));
            c = mix(c, fl, step(0.92, h) * 0.55 * aa); c *= 0.9 + 0.12 * vnoise(uv * 7.0); patRough = 0.82;
          } else if (id < 21.5) { // vinyl tiles: 30 cm squares, each mottled and turned
            vec2 q = uv / (0.3 * sc); vec2 f = fract(q); vec2 i = floor(q);
            float aa = clamp(1.0 - max(fwidth(q.x), fwidth(q.y)) * 4.0, 0.0, 1.0);
            vec2 sp = hash12(i) > 0.5 ? f : f.yx;
            float mot = fbm3(sp * vec2(2.5, 8.0) + i * 5.0);
            float g = 1.0 - smoothstep(0.0, 0.012, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            c *= 0.88 + 0.2 * mix(0.5, mot, aa) + 0.05 * (hash12(i + 2.0) - 0.5); c = mix(c, c * 0.82, g * aa); patRough = 0.3;
          } else if (id < 22.5) { // vertical wood boards (wall cladding, counter fronts)
            float sq = uv.x / (0.12 * sc);
            float aa = clamp(1.0 - fwidth(sq) * 4.0, 0.0, 1.0);
            float b = floor(sq), f = fract(sq);
            float grain = (vnoise(vec2(sq * 3.0, uv.y * 9.0 + b * 7.0)) - 0.5) * 0.2;
            float seam = 1.0 - smoothstep(0.0, 0.05, min(f, 1.0 - f));
            c *= 0.84 + 0.24 * hash12(vec2(b, 4.2)) + grain * aa; c *= 1.0 - seam * 0.4 * aa; patRough = 0.6;
          } else { // a mirror: silvered glass, all but black in itself; the reflection block below draws what it mirrors
            c = vec3(0.015, 0.016, 0.018); patRough = 0.04; patGloss = 2.0;
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (patRough >= 0.0) roughnessFactor = patRough;')
      .replace('#include <lights_fragment_begin>', 'gDirShade = sunGlass();\n#include <lights_fragment_begin>')
      // indoors: sky light is mostly blocked; the shop's own lamps and their bounce off its walls light the room
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * unitAmb(normal);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // sky and street light come in through the glass front and fade a few metres into the room
          float skyF = mix(0.55, 0.07, smoothstep(0.4, 7.0, dot(vWPu.xz, uFront.xy) - uFront.z));
          reflectedLight.indirectDiffuse *= skyF; reflectedLight.indirectSpecular *= skyF;
          // glossy things (bottles, lacquer, porcelain, machines) mirror the lit room, strongest at a glancing angle
          // (Fresnel): dark glass reads as glass, not black plastic. What they mirror: the room's own glow, every lamp
          // as a small bright disc (a fitting is not a point: on a bottle it draws the long highlight down its side or
          // a spark on its shoulder) and the shop window, bright by day, its mullions across it. The pixel's footprint
          // in reflected directions (fwidth) blurs them so a thin bottle doesn't sparkle.
          vec3 gRv = reflect(-geometryViewDir, geometryNormal);
          float gBlur = max(0.012, length(fwidth(gRv)) * 0.5);
          vec3 gRw = (vec4(gRv, 0.0) * viewMatrix).xyz;
          float gPd = dot(vWPu.xz, uFront.xy) - uFront.z, gRd = dot(gRw.xz, uFront.xy);
          float gT = gPd / max(-gRd, 0.02);
          float gHa = dot(vWPu.xz, uSide.xy) - uSide.z + gT * dot(gRw.xz, uSide.xy), gHy = vWPu.y - ${CURB_H.toFixed(3)} + gT * gRw.y;
          vec2 gFw = fwidth(vec2(gHa, gHy)) + 1e-4;
          if (patGloss > 0.0) {
            float fr = pow(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 5.0);
            // (a mirror - patGloss 2 - gives back nearly everything at any angle; of the room it shows the room's glow
            // the way it looks: the lit floor below the horizon, walls and ceiling above it)
            bool gMir = patGloss > 1.5;
            float gF0 = gMir ? 0.85 : 0.04;
            float gNy = dot(gRv, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            vec3 gEnv = gNy < 0.0 ? mix(uMir[1], uMir[0], 1.0 - smoothstep(-0.45, -0.04, gNy)) : mix(uMir[1], uMir[2], smoothstep(0.12, 0.6, gNy));
            reflectedLight.indirectSpecular += mix(vec3(gF0), vec3(1.0), fr) * (gMir ? gEnv : uAmb * 1.6);
            vec3 gS = vec3(0.0);
            vec3 gDn = (viewMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz;
            // (each lamp stands for a merged group of fittings: on a bottle that is a spark, but a mirror would show a
            // disc where no fitting hangs - it keeps the lamps' own sharp highlights only)
            if (!gMir) for (int i = 0; i < ${NL}; i++) {
              vec4 lp = uLP[i];
              if (lp.w <= 0.0) break;
              vec3 lv = (viewMatrix * vec4(lp.xyz, 1.0)).xyz - geometryPosition;
              float d2 = dot(lv, lv);
              if (d2 >= lp.w * lp.w) continue;
              float dl = sqrt(d2); vec3 L = lv / dl;
              float ang = acos(clamp(dot(gRv, L), -1.0, 1.0)), al = atan(0.3, dl), rr = max(al, gBlur);
              // the disc, and a faint halo round it (the glass is never perfectly clean)
              float cov = (1.0 - smoothstep(rr * 0.55, rr * 1.45, ang)) * (al * al) / (rr * rr) + 0.03 * exp(-ang * ang * 22.0);
              if (cov <= 0.001) continue;
              vec4 lc = uLC[i];
              float cd = dot(-L, gDn);
              float cone = lc.w < 0.0 ? clamp(cd * 1.2 + 0.08, 0.0, 1.0) - lc.w * clamp(0.08 - cd * 1.2, 0.0, 1.0)
                : lc.w <= 1.0 ? mix(1.0, clamp(cd * 1.2 + 0.08, 0.0, 1.0), lc.w) : pow(max(cd, 0.0), lc.w);
              gS += lc.rgb * (cone * cov / (3.14159 * 0.09));   // the lamp's radiance: its intensity over a 0.3 m disc
            }
            if (gRd < -0.02 && gPd > 0.05) {
              // (a home's front is wall but for its windows and door: homeGlass)
              bool gHome = uWin.x > -1000.0;
              float q = abs(fract(gHa / 1.8 + 0.5) - 0.5) * 1.8;   // distance to the nearest mullion
              float mull = gHome ? 1.0 : mix(smoothstep(0.035 - gFw.x, 0.035 + gFw.x, q), 0.96, clamp(gFw.x / 0.15, 0.0, 1.0));
              float win = (gHome ? 1.0 : 1.0 - smoothstep(uFront.w - 0.2 - gFw.x, uFront.w - 0.2 + gFw.x, abs(gHa)))
                * smoothstep(0.35 - gFw.y, 0.35 + gFw.y, gHy) * (1.0 - smoothstep(3.05 - gFw.y, 3.05 + gFw.y, gHy)) * homeGlass(gHa, gHy, gFw.x, gFw.y);
              // (daylight outside is many times brighter than the shop: its window is the brightest thing glass can
              // mirror - the pavement and the cars low in it, the sky and the sunlit fronts across the street above)
              vec3 gDay = mix(vec3(1.35, 1.38, 1.42), vec3(2.9, 3.05, 3.3), smoothstep(0.9, 2.3, gHy));
              // (a mirror gives the window back as bright as it looks: the bottles' streaks are pushed up to be seen at all)
              gS += mix(gDay * (gMir ? 0.33 : 1.0), vec3(0.05, 0.05, 0.07), uNight) * win * mull;
            }
            // a mirror shows the ceiling's round downlights where they really are (their grid: uCan, uCanN)
            if (gMir && uCanN.x > 0.5 && gRw.y > 0.03) {
              float tc = (${(CURB_H + HC - 0.012).toFixed(3)} - vWPu.y) / gRw.y;
              vec2 hc = vWPu.xz + gRw.xz * tc;
              float ca = dot(hc, uSide.xy) - uSide.z, cd = dot(hc, uFront.xy) - uFront.z;
              vec2 cf = fwidth(vec2(ca, cd));
              float ci = clamp(floor((ca - uCan.x) / uCan.y + 0.5), 0.0, uCanN.x - 1.0), cj = clamp(floor((cd - uCan.z) / uCan.w + 0.5), 0.0, uCanN.y - 1.0);
              float cr = length(vec2(ca - uCan.x - ci * uCan.y, cd - uCan.z - cj * uCan.w)), cw = max(cf.x, cf.y) + 0.004;
              gS += vec3(3.2, 3.0, 2.6) * (1.0 - smoothstep(0.092 - cw, 0.092 + cw, cr)) * (1.0 - step(0.0, -cd));
            }
            reflectedLight.indirectSpecular += gS * (gF0 + (1.0 - gF0) * fr);
          }
        }\n` + LIGHT_LOOP);
  });
}
// printed / painted pictures (posters, menus, labels, frames' pictures): the atlas, cut out by its alpha, lit by the
// unit's lamps like its walls
function decalMaterial(LU, tex) {
  const m = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.55, metalness: 0.0, alphaTest: 0.5, envMapIntensity: 0.3 });
  return atmoMat(m, 'unitDecalL', (sh) => {
    sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uAmbC = LU.uAmbC; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide; sh.uniforms.uWin = LU.uWin;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPd;\n' + SUN_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPd = (modelMatrix * vec4(position, 1.0)).xyz;\n' + SUN_V('vWPd'))
      .replace('#include <shadowmap_vertex>', SUN_SHADOW_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPd;\n' + LIGHT_PARS + SUN_F)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * unitAmb(normal);')
      .replace('#include <lights_fragment_begin>', 'gDirShade = sunGlass();\n#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float skyF = mix(0.55, 0.07, smoothstep(0.4, 7.0, dot(vWPd.xz, uFront.xy) - uFront.z));
          reflectedLight.indirectDiffuse *= skyF; reflectedLight.indirectSpecular *= skyF;
        }\n` + LIGHT_LOOP);
  });
}
// contact shadows / corner darkening: multiplies the colour already in the frame by (1 - a)
function aoMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vA; void main(){ float a = clamp(vA, 0.0, 1.0); a = a * a * (3.0 - 2.0 * a); gl_FragColor = vec4(vec3(1.0 - a), 1.0); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}
// polished metal (mirrors, elevator doors, machines): the unit's lamps give it highlights
function metalMaterial(LU) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1.0, roughness: 0.08 });
  return atmoMat(m, 'unitMetalL', (sh) => {
    sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uAmbC = LU.uAmbC; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide; sh.uniforms.uWin = LU.uWin;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPm;\n' + SUN_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPm = (modelMatrix * vec4(position, 1.0)).xyz;\n' + SUN_V('vWPm'))
      .replace('#include <shadowmap_vertex>', SUN_SHADOW_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPm;\n' + LIGHT_PARS + SUN_F)
      .replace('#include <lights_fragment_begin>', 'gDirShade = sunGlass();\n#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float skyF = mix(0.6, 0.1, smoothstep(0.4, 7.0, dot(vWPm.xz, uFront.xy) - uFront.z));
          reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * skyF + material.specularColor * uAmb * 2.5;
        }\n` + LIGHT_LOOP);
  });
}

// The unit's lamps for its shader: lamps closer than 1.4 m merge (a TV wall, a row of screens), the strongest NL
// (animated ones first) are evaluated per pixel, and every lamp's light bouncing off the room's walls, floor and
// ceiling becomes uAmb (an integrating sphere: flux x reflectance / (area x (1 - reflectance)), damped for the
// furniture and the glass front), so a white shop is bright all over and a dark bar stays moody
function packLights(u, k, LU) {
  const st = STY[u.kind] || STY.store;
  const src = k.lights.filter((l) => l.I > 0).sort((p, q) => q.I - p.I);
  const out = [];
  for (const l of src) {
    let m = null;
    if (!l.tag) for (const o of out) {
      if (o.tag || Math.abs(Math.min(o.down, 1.5) - Math.min(l.down, 1.5)) > 0.35) continue;
      if (Math.hypot(o.x - l.x, o.y - l.y, o.z - l.z) < 1.4) { m = o; break; }
    }
    if (m) {
      const w = m.I + l.I;
      m.x = (m.x * m.I + l.x * l.I) / w; m.y = (m.y * m.I + l.y * l.I) / w; m.z = (m.z * m.I + l.z * l.I) / w;
      for (let i = 0; i < 3; i++) m.c[i] = (m.c[i] * m.I + l.c[i] * l.I) / w;
      m.R = Math.max(m.R, l.R) + 0.3; m.I = w;
    } else out.push({ ...l, c: l.c.slice() });
  }
  out.sort((p, q) => (q.tag ? 1e9 : q.I) - (p.tag ? 1e9 : p.I));
  const W = u.uw, D = u.ud;
  const aF = W * D, aW = 2 * HC * D + W * HC + W * (HC - 3.4), A = 2 * aF + aW;
  const fc = rgb(st.floor[0]), wc = rgb(st.wall[0]), cc = rgb(st.ceil);
  const amb = [0, 0, 0], ambC = [0, 0, 0];
  // a lamp's flux (per unit intensity)
  const lf = (l) => (l.down < 0 ? Math.PI * (1 - l.down) : l.down > 1 ? (2 * Math.PI) / (l.down + 1) : Math.PI * (1 + 3 * (1 - l.down)));
  // what the lamps the shader evaluates really put on the floor and on the walls (its own falloff and cones, sampled
  // on a grid; / pi, in uAmb's units): their first bounce is what lights the ceiling and the undersides of things
  const eF = [0, 0, 0], eW = [0, 0, 0], lit = out.slice(0, NL), Fr = u.F;
  const cl01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const irr = (a, d, y, na, nd, ny, e) => {
    const x = Fr.ox + Fr.rx * a + Fr.ix * d, z = Fr.oz + Fr.rz * a + Fr.iz * d, wy = CURB_H + y;
    const nx = Fr.rx * na + Fr.ix * nd, nz = Fr.rz * na + Fr.iz * nd;
    for (const l of lit) {
      const lx = l.x - x, ly = l.y - wy, lz = l.z - z, d2 = lx * lx + ly * ly + lz * lz, r2 = l.R * l.R;
      if (d2 >= r2 || d2 < 1e-6) continue;
      const dl = Math.sqrt(d2), win = 1 - (d2 * d2) / (r2 * r2), cd = ly / dl;
      const cone = l.down < 0 ? cl01(cd * 1.2 + 0.08) - l.down * cl01(0.08 - cd * 1.2) : l.down <= 1 ? 1 - l.down + l.down * cl01(cd * 1.2 + 0.08) : Math.pow(Math.max(cd, 0), l.down);
      const s = ((win * win) / (d2 + 0.6)) * cone * Math.max(0, (lx * nx + ly * ny + lz * nz) / dl) * l.I;
      e[0] += l.c[0] * s; e[1] += l.c[1] * s; e[2] += l.c[2] * s;
    }
  };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) irr(-W / 2 + ((i + 0.5) * W) / 6, ((j + 0.5) * D) / 6, 0, 0, 0, 1, eF);
  for (let j = 0; j < 5; j++) for (const y of [0.9, 2.2]) {
    irr(-W / 2 + 0.13, ((j + 0.5) * D) / 5, y, 1, 0, 0, eW); irr(W / 2 - 0.13, ((j + 0.5) * D) / 5, y, -1, 0, 0, eW);
    irr(-W / 2 + ((j + 0.5) * W) / 5, D - 0.13, y, 0, -1, 0, eW);
  }
  for (let i = 0; i < 3; i++) {
    const rho = Math.min(0.6, (aF * fc[i] + aW * wc[i] + aF * cc[i]) / A);
    let flux = 0;
    for (const l of out) flux += l.I * l.c[i] * lf(l);
    amb[i] = Math.max(DARK.has(u.kind) ? [0.05, 0.036, 0.027][i] : 0.012, ((flux * rho) / (A * (1 - rho))) * 0.3 / Math.PI);
    // what faces looking down (the ceiling, the undersides of things) get on top: the first bounce off the lit floor
    // (its reflectance x its irradiance x the view factor up to it, 0.55) and off the walls (0.35), less what the
    // furniture covers. A room lit only from above has a ceiling several times darker than its walls, not black.
    ambC[i] = Math.max(amb[i], 0.75 * (fc[i] * (eF[i] / (36 * Math.PI)) * 0.55 + wc[i] * (eW[i] / (30 * Math.PI)) * 0.35));
  }
  const LP = LU.uLP.value, LC = LU.uLC.value;
  u.anim = null;
  for (let i = 0; i < NL; i++) {
    const l = out[i];
    if (!l) { LP[i].set(0, 0, 0, 0); LC[i].set(0, 0, 0, 0); continue; }
    LP[i].set(l.x, l.y, l.z, l.R);
    LC[i].set(l.c[0] * l.I, l.c[1] * l.I, l.c[2] * l.I, l.down);
    if (l.tag) {
      if (!u.anim) u.anim = [];
      u.anim.push({ i, n: u.anim.length, kind: l.tag.kind, a: l.a, d: l.d, y: l.ly, I: l.I, R: l.R, down: l.down, ra: l.tag.ra || 0, rd: l.tag.rd || 0 });
    }
  }
  LU.uAmb.value.set(amb[0], amb[1], amb[2]);
  LU.uAmbC.value.set(ambC[0], ambC[1], ambC[2]);
  // what a mirror shows of the room: the floor and the walls as bright as the lamps (and the bounce) make them, the
  // ceiling lit by the bounce off them
  const M = LU.uMir.value;
  M[0].set(...[0, 1, 2].map((i) => fc[i] * (eF[i] / (36 * Math.PI) + amb[i])));
  M[1].set(...[0, 1, 2].map((i) => wc[i] * (eW[i] / (30 * Math.PI) + (amb[i] + ambC[i]) * 0.5)));
  M[2].set(...[0, 1, 2].map((i) => cc[i] * ambC[i]));
}

// club lights: spots sweeping the dance floor in slow figures of eight, hues drifting apart, the light under the
// floor pulsing on a 123 bpm beat
function animLights(u, t) {
  const LP = u.mp.LU.uLP.value, LC = u.mp.LU.uLC.value;
  const beat = Math.pow(0.5 + 0.5 * Math.cos(t * Math.PI * 2 * 2.05), 4);
  for (const s of u.anim) {
    let a = s.a, d = s.d;
    if (s.kind === 'spot') { a += Math.sin(t * (0.61 + 0.17 * s.n) + s.n * 2.1) * s.ra; d += Math.sin(t * (0.43 + 0.13 * s.n) * 2 + s.n * 1.3) * s.rd; }
    _c.setHSL((t * 0.05 + s.n * 0.31) % 1, 1, 0.5);
    const [x, z] = u.P(a, d);
    const I = s.I * (s.kind === 'wash' ? 0.5 + 0.8 * beat : 0.85 + 0.15 * beat);
    LP[s.i].set(x, CURB_H + s.y, z, s.R);
    LC[s.i].set(_c.r * I, _c.g * I, _c.b * I, s.down);
  }
}

// How each kind's sign is made: neon tubes only for the night trade, a backlit light box for chains and services,
// painted letters on a board for cafes, boutiques, barbers and lobbies (bg / fg: board and letter colours). The sign
// carries the shop's own (Korean) name.
const SIGN_LOOK = {
  bar: ['neon'], club: ['neon'], arcade: ['neon'], tattoo: ['neon'], diner: ['neon'], hotel: ['neon'],
  store: ['box', '#f6f4ee', '#d7372b'], liquor: ['box', '#2b1d14', '#ffcf7a'], pharmacy: ['box', '#f4fbf6', '#14935a'],
  electronics: ['box', '#14304f', '#ffffff'], laundry: ['box', '#e9f7ff', '#1673b8'], gym: ['box', '#1a1a1a', '#ff4d4d'],
  bank: ['box', '#f5f3ec', '#123a6b'], pizza: ['box', '#c8281e', '#fff6e0'],
  cafe: ['letters', '#3a2a20', '#f3e3c3'], restaurant: ['letters', '#1e1e22', '#d9b25f'], clothes: ['letters', '#efe9e1', '#151515'],
  barber: ['letters', '#14213d', '#ffffff'], surf: ['letters', '#0e7c86', '#ffffff'], office: ['letters', '#2a2c30', '#d0d4d8'],
  apartment: ['letters', '#2a2c30', '#c9a46a'], vacant: ['letters', '#d8d8d4', '#444444'],
};
export const signLook = (kind) => SIGN_LOOK[kind] || ['letters', '#2a2c30', '#e8e8e8'];
// one cell per distinct shop name (entries: [{ kind, name }]); cells match the sign's 6.5 x 0.95 m shape
function signAtlas(entries) {
  const cols = 4, rows = Math.ceil(entries.length / cols);
  const cw = 512, ch = 76;
  const cv = document.createElement('canvas');
  cv.width = cw * cols; cv.height = ch * rows;
  const g = cv.getContext('2d');
  g.fillStyle = '#0b0a10'; g.fillRect(0, 0, cv.width, cv.height);
  entries.forEach((e, i) => {
    const L = signLook(e.kind);
    drawSign(g, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch, e.name, L[0], L[0] === 'neon' ? KINDS[e.kind].color : L[2], L[1]);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 12;
  return { tex: t, cols, rows };
}

export class Units {
  constructor(scene, units, statics) {
    this.scene = scene;
    this.units = units.slice();   // the old free-standing shops join this list (addLegacy), not the buildings' own
    this.statics = statics;
    this.active = [];
    this.dirty = false;
    this.t = 0;
    this.dbg = DBG;
    for (const u of units) {
      const F = u.F;
      u.isUnit = true;
      u.P = (a, d) => [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d];
      const [cx, cz] = u.P(0, u.ud / 2);
      u.center = { x: cx, y: CURB_H + HC - 0.6, z: cz };
      const [ex, ez] = u.P(u.doorA, -2.0);
      u.entrance = { x: ex, z: ez };
      const r = unitAABB(u, -u.uw / 2 + 0.15, u.uw / 2 - 0.15, 0.3, u.ud - 0.15);
      u.box = { minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3] };
      u.inward = Math.atan2(F.ix, F.iz);
      u.menu = KINDS[u.kind].menu;
      u.noRob = !KINDS[u.kind].rob;
      u.staffLabel = KINDS[u.kind].staff;
      u.robbedAt = -999;
      u.doorOpen = 0;
    }
    // shared materials
    this.art = new InteriorArt();
    this.surf = surfaceMaterial(newLU());
    this.matPool = [];   // per-unit materials (each its own lamp uniforms), reused so their shader programs stay alive
    this.clock = 0;
    this.glowMat = atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'unitGlow');
    this.glassMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0xbfd9e6, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.25, depthWrite: false }), 'unitGlass');
    this.metalMat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1.0, roughness: 0.08 }), 'unitMetal');
    this.glowTexMat = atmoMat(new THREE.MeshBasicMaterial({ map: this.art.tex, vertexColors: true, alphaTest: 0.5 }), 'unitGlowTex');
    this.aoMat = aoMaterial();
    this.layers = {};
    for (const [name, mat] of [['solid', this.surf], ['glow', this.glowMat], ['glass', this.glassMat], ['metal', this.metalMat]]) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      m.frustumCulled = false;
      m.receiveShadow = name === 'solid';
      if (name === 'glass') m.renderOrder = 6;
      m.visible = false;
      scene.add(m);
      this.layers[name] = m;
    }
    // one set of the per-unit materials made now, with empty hidden meshes like the layers above, so the loading
    // screen's warm-up compiles their shaders too (the first shop built used to stop the game for 0.2-0.9 s)
    {
      const LU = newLU(), mp = { LU, solid: surfaceMaterial(LU), metal: metalMaterial(LU), decal: decalMaterial(LU, this.art.tex) };
      this.matPool.push(mp);
      for (const [mat, rs] of [[mp.solid, true], [mp.metal, false], [mp.decal, true], [this.glowTexMat, false], [this.aoMat, false]]) {
        const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
        m.frustumCulled = false; m.receiveShadow = rs; m.visible = false;
        scene.add(m);
      }
    }
    // sliding doors for every active unit: one instanced mesh
    this.doors = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 3.0, 0.05), this.glassMat, MAX_ACTIVE * 2);
    this.doors.count = 0; this.doors.renderOrder = 6; this.doors.frustumCulled = false;
    scene.add(this.doors);
    this.buildStatic(scene);
  }

  // neon signs, awnings and rooftop elevator huts for all units (static, merged)
  buildStatic(scene) {
    const entries = [], entryOf = new Map();
    for (const u of this.units) {
      const key = u.kind + '|' + u.name;
      if (!entryOf.has(key)) { entryOf.set(key, entries.length); entries.push({ kind: u.kind, name: u.name }); }
    }
    const atlas = signAtlas(entries);
    const sp = [], su = [], si = [], sgl = [];
    const aw = new Buf(), hut = new Buf();
    for (const u of this.units) {
      const ki = entryOf.get(u.kind + '|' + u.name);
      const F = u.F;
      // sign on the header band
      const sw = Math.min(u.uw - 1.2, 6.5), sh = 0.95, y0 = CURB_H + 3.52, y1 = y0 + sh;
      const off = -0.07; // just outside the facade
      const A = [F.ox + F.rx * (-sw / 2) + F.ix * off, F.oz + F.rz * (-sw / 2) + F.iz * off];
      const B = [F.ox + F.rx * (sw / 2) + F.ix * off, F.oz + F.rz * (sw / 2) + F.iz * off];
      const b = sp.length / 3;
      sp.push(A[0], y0, A[1], B[0], y0, B[1], B[0], y1, B[1], A[0], y1, A[1]);
      const cu = ki % atlas.cols, cr = Math.floor(ki / atlas.cols);
      const u0 = cu / atlas.cols, u1 = (cu + 1) / atlas.cols, v1 = 1 - cr / atlas.rows, v0 = 1 - (cr + 1) / atlas.rows;
      su.push(u0, v0, u1, v0, u1, v1, u0, v1);
      si.push(b, b + 1, b + 2, b, b + 2, b + 3);
      const gl = GLOW[signLook(u.kind)[0]];
      for (let q = 0; q < 4; q++) sgl.push(gl[0], gl[1]);
      // fabric awning (striped) over the storefront
      const K = KINDS[u.kind];
      if (K.awning) {
        const c1 = rgb(K.awning[0]), c2 = rgb(K.awning[1]);
        const n = Math.max(4, Math.round(u.uw / 0.7));
        const yTop = CURB_H + 3.45, yLow = CURB_H + 2.85, out = 1.5;
        for (let s = 0; s < n; s++) {
          const a0 = -u.uw / 2 + (u.uw * s) / n, a1 = -u.uw / 2 + (u.uw * (s + 1)) / n;
          const p = (a, d, y) => [F.ox + F.rx * a + F.ix * d, y, F.oz + F.rz * a + F.iz * d];
          const c = s % 2 ? c2 : c1;
          const ny = 0.92, nh = 0.38;
          const nx = -F.ix * nh, nz = -F.iz * nh;
          aw.quad(p(a0, -out, yLow), p(a1, -out, yLow), p(a1, -0.02, yTop), p(a0, -0.02, yTop), [nx, ny, nz], c, 0, 1);
          aw.quad(p(a1, -out, yLow), p(a0, -out, yLow), p(a0, -0.02, yTop), p(a1, -0.02, yTop), [-nx, -ny, -nz], [c[0] * 0.5, c[1] * 0.5, c[2] * 0.5], 0, 1);
          aw.quad(p(a0, -out, yLow - 0.25), p(a1, -out, yLow - 0.25), p(a1, -out, yLow), p(a0, -out, yLow), [-F.ix, 0, -F.iz], c, 0, 1);
        }
      }
      // rooftop elevator hut for lobbies
      if (K.lobby && u.top) {
        const t = u.top;
        const hx = Math.min(t.x1 - 2.2, Math.max(t.x0 + 2.2, (t.x0 + t.x1) / 2)), hz = Math.min(t.z1 - 2.2, Math.max(t.z0 + 2.2, (t.z0 + t.z1) / 2));
        hut.box(hx - 1.4, t.y, hz - 1.4, hx + 1.4, t.y + 2.9, hz + 1.4, rgb('#8d8a84'));
        hut.box(hx - 1.5, t.y + 2.9, hz - 1.5, hx + 1.5, t.y + 3.05, hz + 1.5, rgb('#5a5853'));
        // door facing +x
        hut.box(hx + 1.4, t.y, hz - 0.55, hx + 1.43, t.y + 2.2, hz + 0.55, rgb('#3a3d42'));
        u.roof = { x: hx + 2.3, z: hz, y: t.y, hut: { x: hx, z: hz } };
        this.statics.add({ kind: 'box', minX: hx - 1.4, maxX: hx + 1.4, minZ: hz - 1.4, maxZ: hz + 1.4, minY: t.y - 0.5, maxY: t.y + 3.05, building: true });
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    sg.setIndex(si);
    sg.computeVertexNormals();
    sg.setAttribute('aGlow', new THREE.Float32BufferAttribute(sgl, 2));
    const signs = new THREE.Mesh(sg, signMaterial(atlas.tex, 'unitSign'));
    signs.matrixAutoUpdate = false;
    scene.add(signs);
    for (const [buf, name, mat] of [[aw, 'awn', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })], [hut, 'hut', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })]]) {
      if (!buf.p.length) continue;
      const g = this.toGeo(buf.pack());
      const m = new THREE.Mesh(g, atmoMat(mat, name));
      m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
      scene.add(m);
    }
  }

  toGeoT(pk) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pk.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(pk.n, 3));
    g.setAttribute('color', new THREE.BufferAttribute(pk.c, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(pk.uv, 2));
    g.setIndex(new THREE.BufferAttribute(pk.i, 1));
    return g;
  }
  toGeoA(pk) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pk.p, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(pk.a, 1));
    g.setIndex(new THREE.BufferAttribute(pk.i, 1));
    return g;
  }
  toGeo(pk) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pk.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(pk.n, 3));
    g.setAttribute('color', new THREE.BufferAttribute(pk.c, 3));
    g.setAttribute('aPat', new THREE.BufferAttribute(pk.t, 2));
    g.setIndex(new THREE.BufferAttribute(pk.i, 1));
    return g;
  }

  // the old free-standing shops (world/interiors.js): their rooms are built and dropped here like the units' own, in
  // the same budget, with their clerk and customers; the building, doors, prompts and robbery stay with Interiors
  addLegacy(shops) {
    for (const s of shops) { s.legacy = true; s.id = 0; s.built = false; this.units.push(s); }
  }

  build(u) {
    const k = u.legacy ? legacyInterior(u, this.art) : buildInterior(u, this.art);
    if (!u.mp) u.mp = this.matPool.pop() || (() => { const LU = newLU(); return { LU, solid: surfaceMaterial(LU), metal: metalMaterial(LU), decal: decalMaterial(LU, this.art.tex) }; })();
    packLights(u, k, u.mp.LU);
    u.mp.LU.uFront.value.set(u.F.ix, u.F.iz, u.F.ox * u.F.ix + u.F.oz * u.F.iz, u.legacy ? u.glassW : u.uw / 2);
    u.mp.LU.uSide.value.set(u.F.rx, u.F.rz, u.F.ox * u.F.rx + u.F.oz * u.F.rz, u.doorA);
    const wn = u.windows;
    if (wn && wn.length) u.mp.LU.uWin.value.set(wn[0][0], wn[0][1], wn[1] ? wn[1][0] : 0, wn[1] ? wn[1][1] : 0);
    else u.mp.LU.uWin.value.set(-1e4, 1e4, 0, 0);
    const cg = u.canGrid;
    if (cg) { u.mp.LU.uCan.value.set(cg[0], cg[1], cg[2], cg[3]); u.mp.LU.uCanN.value.set(cg[4], cg[5]); } else u.mp.LU.uCanN.value.set(0, 0);
    u.geo = {};
    u.meshes = [];
    u.cols = [];
    this.addMeshes(u, k);
    giveLayers(k.L);
    // the shelf stock comes next, into emptied buffers, a few ms a frame (stock)
    if (k.later.length) { u.later = { k, i: 0 }; k.L = takeLayers(); k.cols = []; } else { u.later = null; k.L = null; }
    if (u.lodHide) u.lodHide(true);
    u.built = true;
    this.active.push(u);
    this.dirty = true;
  }

  // what a Kit has drawn and its collision boxes, into the scene for unit u
  addMeshes(u, k) {
    const mats = { solid: u.mp.solid, glow: this.glowMat, glass: this.glassMat, metal: u.mp.metal, decal: u.mp.decal, glowTex: this.glowTexMat, ao: this.aoMat };
    for (const name of ['solid', 'glow', 'glass', 'metal', 'decal', 'glowTex', 'ao']) {
      const pk = k.L[name].pack();
      if (!pk.p.length) continue;
      const m = new THREE.Mesh(name === 'ao' ? this.toGeoA(pk) : pk.uv ? this.toGeoT(pk) : this.toGeo(pk), mats[name]);
      m.matrixAutoUpdate = false;
      m.receiveShadow = name === 'solid' || name === 'decal';
      if (name === 'glass') m.renderOrder = 6;
      if (name === 'ao') m.renderOrder = 5;
      this.scene.add(m);
      u.meshes.push(m);
    }
    for (const o of k.cols) u.cols.push(this.statics.add({ ...o, building: true }));
    // its seats (the ones the deferred stock added too), for as long as the room stands
    if (k.seats && G.world && G.world.seats) {
      for (let i = k.seatN || 0; i < k.seats.length; i++) G.world.seats.add(k.seats[i], u);
      k.seatN = k.seats.length;
    }
  }
  // the deferred shelf stock of the built units: up to budget ms a frame, the shop nearest the player first; a unit's
  // stock becomes meshes when it is all made (a big shop's packs and bottles take a few frames instead of one long one)
  stock(budget, px, pz) {
    const t0 = performance.now();
    for (;;) {
      let u = null, bd = Infinity;
      for (const v of this.active) if (v.later) { const d = px === undefined ? 0 : Math.abs(v.center.x - px) + Math.abs(v.center.z - pz); if (d < bd) { bd = d; u = v; } }
      if (!u) return;
      const L = u.later, k = L.k, q = k.later;
      while (L.i < q.length && performance.now() - t0 < budget) { const [fn, seed] = q[L.i++]; k.runWith(fn, seed); }
      if (L.i < q.length) return;
      this.addMeshes(u, k);
      giveLayers(k.L); k.L = null;
      u.later = null;
      if (performance.now() - t0 >= budget) return;
    }
  }
  // all of a unit's stock at once (the player is in the shop: bare shelves must not be seen)
  finishStock(u) {
    const L = u.later, k = L.k, q = k.later;
    while (L.i < q.length) { const [fn, seed] = q[L.i++]; k.runWith(fn, seed); }
    this.addMeshes(u, k);
    giveLayers(k.L); k.L = null;
    u.later = null;
  }
  // the unit whose room holds (x, z), or the nearest within pad m of it (its doorway; not the shop next door), or null
  unitAt(x, z, pad) {
    let best = null, bd = pad;
    for (const u of this.units) {
      const b = u.box;
      if (!b || x < b.minX - pad || x > b.maxX + pad || z < b.minZ - pad || z > b.maxZ + pad) continue;
      const d = Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));
      if (d <= bd) { bd = d; best = u; if (d === 0) break; }
    }
    return best;
  }
  drop(u) {
    if (G.world && G.world.seats) G.world.seats.removeOwner(u);
    if (u.later) giveLayers(u.later.k.L);
    u.later = null;
    for (const o of u.cols || []) this.statics.removeNow(o);
    for (const m of u.meshes || []) { this.scene.remove(m); m.geometry.dispose(); }
    u.meshes = null;
    if (u.mp) { this.matPool.push(u.mp); u.mp = null; }
    u.anim = null;
    u.cols = null; u.geo = null; u.built = false;
    if (u.lodHide) u.lodHide(false);
    this.clearPeople(u);
    const i = this.active.indexOf(u);
    if (i >= 0) this.active.splice(i, 1);
    this.dirty = true;
  }

  clearPeople(u) {
    if (u.clerk && G.peds && G.chars.includes(u.clerk)) G.peds.remove(u.clerk);
    u.clerk = null;
    for (const p of u.patrons || []) if (G.peds && G.chars.includes(p)) G.peds.remove(p);
    u.patrons = null;
  }

  merge() {
    this.dirty = false;
    const ids = UNITS_U.value;
    for (let i = 0; i < ids.length; i++) ids[i] = i < this.active.length ? this.active[i].id : 0;
  }

  mergeAllLegacy() {
    for (const name of ['solid', 'glow', 'glass', 'metal']) {
      let nv = 0, ni = 0;
      for (const u of this.active) { if (!u.geo) continue; const g = u.geo[name]; nv += g.p.length / 3; ni += g.i.length; }
      const mesh = this.layers[name];
      mesh.geometry.dispose();
      if (!nv) { mesh.visible = false; mesh.geometry = new THREE.BufferGeometry(); continue; }
      const p = new Float32Array(nv * 3), n = new Float32Array(nv * 3), c = new Float32Array(nv * 3), t = new Float32Array(nv * 2), idx = new Uint32Array(ni);
      let ov = 0, oi = 0;
      for (const u of this.active) {
        if (!u.geo) continue;
        const g = u.geo[name];
        p.set(g.p, ov * 3); n.set(g.n, ov * 3); c.set(g.c, ov * 3); t.set(g.t, ov * 2);
        for (let q = 0; q < g.i.length; q++) idx[oi + q] = g.i[q] + ov;
        ov += g.p.length / 3; oi += g.i.length;
      }
      mesh.geometry = this.toGeo({ p, n, c, t, i: idx });
      mesh.visible = true;
    }
    const ids = UNITS_U.value;
    for (let i = 0; i < ids.length; i++) ids[i] = i < this.active.length ? this.active[i].id : 0;
  }

  // staff behind the counter + customers sitting / browsing / dancing
  needsPeople(u) {
    if (u.staff && !u.clerk && (u.legacy || KINDS[u.kind].staff)) return true;
    if (!u.patrons) return true;
    return !!(u.patronQueue && u.patronQueue.length);
  }

  // spawns ONE person per call (clerk first, then the queued patrons)
  spawnPeople(u) {
    if (!G.peds) return;
    if (u.staff && !u.clerk && (u.legacy || KINDS[u.kind].staff)) {
      const ped = G.peds.spawnStaff(u);
      ped.voice.label = u.staffLabel || '점원';
      if (u.kind === 'club' || u.kind === 'arcade') { ped.home.heading = Math.atan2(-u.F.ix, -u.F.iz); }
      u.clerk = ped;
      return;
    }
    if (!u.patrons) {
      u.patrons = [];
      const night = G.atmos ? (G.atmos.hour > 19 || G.atmos.hour < 5) : false;
      u.patronQueue = [];
      for (const s of u.spots || []) {
        if (u.patronQueue.length >= 5) break;
        if (Math.random() < (u.kind === 'club' ? (night ? 0.9 : 0.35) : 0.7)) u.patronQueue.push(s);
      }
    }
    {
      const s = u.patronQueue && u.patronQueue.shift();
      // (not into the seat the player is sitting in)
      const pl = G.player, sp = s && u.P(s.a, s.d);
      if (s && !(pl && pl.seat && Math.hypot(pl.seat.x - sp[0], pl.seat.z - sp[1]) < 0.5)) {
        {
          const ped = G.peds.add(new Ped());
          const [x, z] = sp;
          const heading = Math.atan2(u.F.ix, u.F.iz) + (s.h || 0);
          ped.pos.set(x, CURB_H, z);
          ped.heading = heading;
          ped.state = 'patron';
          ped.keep = true;
          ped.home = { x, z, heading, sit: !!s.sit, run: !!s.run };
          ped.patron = true;
          ped.pose = s.pose || null;
          ped.voice.label = '손님';
          u.patrons.push(ped);
        }
      }
    }
  }

  update(dt) {
    const P = G.player;
    if (!P) return;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    // the shop the player is in or at the door of (after a teleport, a respawn, a stop right outside): its room and
    // its stock now, in this frame - an empty room or bare shelves must never be seen from inside
    const here = P.vehicle ? null : this.unitAt(px, pz, 2.4);   // (the box starts inside the glass)
    if (here) {
      if (!here.built) {
        if (this.active.length >= MAX_ACTIVE) {
          let far = null, fd = -1;
          for (const u of this.active) { const d = Math.hypot(u.center.x - px, u.center.z - pz); if (d > fd) { fd = d; far = u; } }
          if (far) this.drop(far);
        }
        try { this.build(here); } catch (e) { console.warn('unit build failed', here.kind, e); here.built = true; here.geo = null; }
      }
      if (here.later) this.finishStock(here);
    }
    this.stock(4, px, pz);
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.3;
      // drop far units
      for (let i = this.active.length - 1; i >= 0; i--) {
        const u = this.active[i];
        if (Math.hypot(u.center.x - px, u.center.z - pz) > DROP_R + (u.legacy ? 20 : 0)) this.drop(u);
      }
      // build the nearest missing ones (one per tick keeps frame times smooth); not while driving fast past them
      let best = null, bd = BUILD_R;
      const fast = P.vehicle && P.vehicle.speed > 12;
      if (fast) { /* keep what is built */ }
      else if (this.active.length < MAX_ACTIVE) {
        for (const u of this.units) {
          if (u.built) continue;
          const pr = u.legacy ? 20 : 0;   // the old shops (a whole building each) come in first
          const d = Math.abs(u.center.x - px) + Math.abs(u.center.z - pz) - pr;
          if (d < bd * 1.3) { const e = Math.hypot(u.center.x - px, u.center.z - pz) - pr; if (e < bd) { bd = e; best = u; } }
        }
      } else {
        // swap the farthest active for a much nearer candidate
        let far = null, fd = 0;
        for (const u of this.active) { const d = Math.hypot(u.center.x - px, u.center.z - pz) - (u.legacy ? 20 : 0); if (d > fd) { fd = d; far = u; } }
        for (const u of this.units) { if (u.built) continue; const d = Math.hypot(u.center.x - px, u.center.z - pz) - (u.legacy ? 20 : 0); if (d < bd && d < fd - 20) { bd = d; best = u; } }
        if (best && far) this.drop(far);
      }
      if (best) { try { this.build(best); } catch (e) { console.warn("unit build failed", best.kind, e); best.built = true; best.geo = null; } }
      // people (clearing is cheap; spawning is budgeted below)
      for (const u of this.active) {
        const d = Math.hypot(u.center.x - px, u.center.z - pz);
        if (d > PEOPLE_R + 20 && (u.clerk || u.patrons)) this.clearPeople(u);
      }
    }
    // one shop person per 0.12 s: creating a skinned character is the expensive part
    this.pt = (this.pt || 0) - dt;
    if (this.pt <= 0) {
      this.pt = 0.12;
      let best = null, bd = PEOPLE_R;
      for (const u of this.active) {
        const d = Math.hypot(u.center.x - px, u.center.z - pz);
        if (d < bd && this.needsPeople(u)) { bd = d; best = u; }
      }
      if (best) this.spawnPeople(best);
    }
    if (this.dirty) this.merge();
    // club lights
    this.clock += dt;
    for (const u of this.active) if (u.anim && u.mp) animLights(u, this.clock);
    // the lamps of the shop the player (or the camera) is in light the people in it too
    {
      const cam = G.camera && G.camera.position;
      let iu = null;
      for (const u of this.active) {
        if (!u.mp) continue;
        const b = u.box;
        if ((px > b.minX - 0.5 && px < b.maxX + 0.5 && pz > b.minZ - 0.5 && pz < b.maxZ + 0.5) || (cam && cam.x > b.minX && cam.x < b.maxX && cam.z > b.minZ && cam.z < b.maxZ)) { iu = u; break; }
      }
      if (iu !== this.charU || (iu && iu.anim)) {
        this.charU = iu;
        const CL = CHAR_LAMPS;
        if (iu) {
          const LU = iu.mp.LU;
          for (let i = 0; i < NL; i++) { CL.uCLP.value[i].copy(LU.uLP.value[i]); CL.uCLC.value[i].copy(LU.uLC.value[i]); }
          CL.uCAmb.value.copy(LU.uAmb.value);
          const b = iu.box;
          CL.uCBox.value.set(b.minX - 0.3, b.minZ - 0.3, b.maxX + 0.3, b.maxZ + 0.3);
        } else {
          CL.uCLP.value[0].w = 0;
          CL.uCBox.value.set(1e9, 1e9, -1e9, -1e9);
        }
      }
    }
    // sliding doors (open for the player or anyone near the entrance)
    let n = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(0.95, 1, 1), p = new THREE.Vector3();
    for (const u of this.active) {
      if (u.legacy) continue;   // the old shops' doors are their own (world/interiors.js)
      const [dx, dz] = u.P(u.doorA, 0.15);
      let near = !P.vehicle && Math.hypot(P.pos.x - dx, P.pos.z - dz) < 3.6;
      if (!near && G.peds) for (const c of G.peds.list) { if (Math.abs(c.pos.x - dx) < 2.5 && Math.abs(c.pos.z - dz) < 2.5 && !c.isDown) { near = true; break; } }
      u.doorOpen = Math.max(0, Math.min(1, u.doorOpen + (near ? 1 : -1) * dt * 2.2));
      q.setFromAxisAngle(_Y, Math.atan2(-u.F.rz, u.F.rx));
      for (const sgn of [-1, 1]) {
        if (n >= this.doors.instanceMatrix.count) break;
        const a = u.doorA + sgn * (0.48 + u.doorOpen * 0.9);
        const [x, z] = u.P(a, 0.15);
        p.set(x, CURB_H + 1.52, z);
        m.compose(p, q, s);
        this.doors.setMatrixAt(n++, m);
      }
    }
    this.doors.count = n;
    this.doors.instanceMatrix.needsUpdate = true;
    // rooftop elevator huts: ride back down to the lobby
    if (!P.vehicle && P.state === 'foot' && G.hud) {
      for (const u of this.units) {
        if (!u.roof) continue;
        if (Math.abs(P.pos.y - u.roof.y) > 2 || Math.hypot(P.pos.x - u.roof.x, P.pos.z - u.roof.z) > 2.2) continue;
        G.hud.actionPrompt = '<span class="kc">E</span> 엘리베이터 타고 로비로';
        if (G.input.hit('KeyE') && !G.uiOpen) this.ride(u, false);
        break;
      }
    }
  }

  // elevator: lobby <-> roof with a quick fade
  ride(u, up) {
    const P = G.player;
    if (this.riding) return;
    this.riding = true;
    if (G.hud) G.hud.fade(true);
    if (G.audio && G.audio.click) G.audio.click();
    setTimeout(() => {
      if (up && u.roof) {
        P.pos.set(u.roof.x, u.roof.y + 0.05, u.roof.z);
        P.heading = Math.PI / 2;
        if (G.cam) G.cam.yaw = P.heading + Math.PI;
        if (G.hud) G.hud.toast(`<b>${u.name}</b> 옥상 · 높이 ${Math.round(u.roof.y)}m`, 3.5);
      } else {
        const [x, z] = u.P(u.elevator ? u.elevator.a : 0, (u.elevator ? u.elevator.d : u.ud - 1) - 0.8);
        P.pos.set(x, CURB_H, z);
        P.heading = Math.atan2(-u.F.ix, -u.F.iz);
        if (G.cam) G.cam.yaw = P.heading + Math.PI;
      }
      P.vel.set(0, 0, 0);
      if (G.hud) G.hud.fade(false);
      this.riding = false;
    }, 700);
  }
}

const _Y = new THREE.Vector3(0, 1, 0);
