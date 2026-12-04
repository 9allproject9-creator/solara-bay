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

const HC = 4.15;            // interior ceiling height
const BUILD_R = 62, DROP_R = 95, MAX_ACTIVE = 12, PEOPLE_R = 36;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };

// ---------- geometry buffers ----------
class Buf {
  constructor() { this.p = []; this.n = []; this.c = []; this.t = []; this.i = []; }
  quad(v0, v1, v2, v3, n, c, pat, sc) {
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    for (let k = 0; k < 4; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  box(x0, y0, z0, x1, y1, z1, c, pat = 0, sc = 1, skip = 0) {
    if (!(skip & 1)) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], c, pat, sc);
    if (!(skip & 2)) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], c, pat, sc);
    if (!(skip & 4)) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c, pat, sc);
    if (!(skip & 8)) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], c, pat, sc);
    if (!(skip & 16)) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], c, pat, sc);
    if (!(skip & 32)) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], c, pat, sc);
  }
  cyl(x, z, r, y0, y1, c, seg = 12, pat = 0, sc = 1, bot = false) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [Math.cos(am), 0, Math.sin(am)], c, pat, sc);
      const b = this.p.length / 3;
      this.p.push(x, y1, z, p1[0], y1, p1[1], p0[0], y1, p0[1]);
      for (let q = 0; q < 3; q++) { this.n.push(0, 1, 0); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
      this.i.push(b, b + 1, b + 2);
      if (bot) {
        const e = this.p.length / 3;
        this.p.push(x, y0, z, p0[0], y0, p0[1], p1[0], y0, p1[1]);
        for (let q = 0; q < 3; q++) { this.n.push(0, -1, 0); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
        this.i.push(e, e + 1, e + 2);
      }
    }
  }
  // a quad with its own normal at each corner (curved surfaces shade smoothly)
  quadN(v0, v1, v2, v3, n0, n1, n2, n3, c, pat, sc) {
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    this.n.push(...n0, ...n1, ...n2, ...n3);
    for (let k = 0; k < 4; k++) { this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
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
  // back down inside itself makes an open vessel (cup, vase, lampshade): its inner face looks inward.
  lathe(x, z, prof, seg, c, pat = 0, sc = 1, top = true, bot = false) {
    const n = prof.length, pn = [];
    for (let j = 0; j < n; j++) {
      const p0 = prof[Math.max(0, j - 1)], p1 = prof[Math.min(n - 1, j + 1)];
      const dr = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dr, dy) || 1;
      pn.push([dy / L, -dr / L]);
    }
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      for (let j = 0; j < n - 1; j++) {
        const [r0, y0] = prof[j], [r1, y1] = prof[j + 1];
        if (r0 < 1e-4 && r1 < 1e-4) continue;
        const N0 = pn[j], N1 = pn[j + 1];
        this.quadN([x + c1 * r0, y0, z + s1 * r0], [x + c0 * r0, y0, z + s0 * r0], [x + c0 * r1, y1, z + s0 * r1], [x + c1 * r1, y1, z + s1 * r1],
          [c1 * N0[0], N0[1], s1 * N0[0]], [c0 * N0[0], N0[1], s0 * N0[0]], [c0 * N1[0], N1[1], s0 * N1[0]], [c1 * N1[0], N1[1], s1 * N1[0]], c, pat, sc);
      }
      const [rt, yt] = prof[n - 1];
      if (top && rt > 1e-4) {
        const b = this.p.length / 3;
        this.p.push(x, yt, z, x + c1 * rt, yt, z + s1 * rt, x + c0 * rt, yt, z + s0 * rt);
        for (let q = 0; q < 3; q++) { this.n.push(0, 1, 0); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
        this.i.push(b, b + 1, b + 2);
      }
      const [rb, yb] = prof[0];
      if (bot && rb > 1e-4) {
        const b = this.p.length / 3;
        this.p.push(x, yb, z, x + c0 * rb, yb, z + s0 * rb, x + c1 * rb, yb, z + s1 * rb);
        for (let q = 0; q < 3; q++) { this.n.push(0, -1, 0); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
        this.i.push(b, b + 1, b + 2);
      }
    }
  }
  tri(v0, v1, v2, n, c, pat = 0, sc = 1) {
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2);
    for (let k = 0; k < 3; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); this.t.push(pat, sc); }
    this.i.push(b, b + 1, b + 2);
  }
  pack() { return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), t: new Float32Array(this.t), i: new Uint32Array(this.i) }; }
}
// textured quads (printed / painted / lit pictures from the interior art atlas): position, normal, tint, uv
class TBuf {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.i = []; }
  // corners counter-clockwise seen from the front: bottom-left, bottom-right, top-right, top-left; uvr [u0, v0, u1, v1]
  quad(v0, v1, v2, v3, n, uvr, c) {
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    for (let k = 0; k < 4; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); }
    this.uv.push(uvr[0], uvr[1], uvr[2], uvr[1], uvr[2], uvr[3], uvr[0], uvr[3]);
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  pack() { return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), uv: new Float32Array(this.uv), i: new Uint32Array(this.i) }; }
}
// ambient occlusion: soft dark patches multiplied over what is already drawn (contact shadows under furniture, the
// darkening into the room's corners); a = how dark at each corner
class ABuf {
  constructor() { this.p = []; this.a = []; this.i = []; }
  quad(v0, v1, v2, v3, a0, a1, a2, a3) {
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    this.a.push(a0, a1, a2, a3);
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  pack() { return { p: new Float32Array(this.p), a: new Float32Array(this.a), i: new Uint32Array(this.i) }; }
}

// unit-local builder: a runs along the storefront, d inward, y up from the floor
class Kit {
  constructor(u, art) {
    this.u = u;
    this.art = art;
    this.L = { solid: new Buf(), glow: new Buf(), glass: new Buf(), metal: new Buf(), decal: new TBuf(), glowTex: new TBuf(), ao: new ABuf() };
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
  box(a0, a1, d0, d1, y0, y1, color, opt = {}) {
    const r = unitAABB(this.u, Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1));
    const c = typeof color === 'string' ? rgb(color) : (color || [0.5, 0.5, 0.5]);
    const k = opt.k || 1;
    this.L[opt.layer || 'solid'].box(r[0], CURB_H + y0, r[1], r[2], CURB_H + y1, r[3], [c[0] * k, c[1] * k, c[2] * k], opt.pat || 0, opt.sc || 1);
    if (opt.col) this.cols.push({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: CURB_H + Math.min(y1, 2.4) });
    this.autoShadow(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), y0, y1, opt);
  }
  cyl(a, d, r, y0, y1, color, opt = {}) {
    const [x, z] = this.P(a, d);
    const c = typeof color === 'string' ? rgb(color) : color;
    this.L[opt.layer || 'solid'].cyl(x, z, r, CURB_H + y0, CURB_H + y1, c, opt.seg || 12, opt.pat || 0, opt.sc || 1, !!opt.bot);
    if (opt.col) this.cols.push({ kind: 'cyl', x, z, r, minY: -1, maxY: CURB_H + y1 });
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
    if (opt.col) { const rm = Math.max(...prof.map((p) => p[0])); this.cols.push({ kind: 'cyl', x, z, r: rm, minY: -1, maxY: CURB_H + prof[prof.length - 1][1] }); }
    if (opt.ao) this.shadowDisc(a, d, opt.ao[0], opt.ao[1], opt.ao[2]);
  }
  // oriented box: centre (a, d, y), u / v as local [da, dd, dy] unit vectors (v roughly up), half sizes
  obox(a, d, y, u, v, hu, hv, hw, color, opt = {}) {
    const c = typeof color === 'string' ? rgb(color) : color, k = opt.k || 1;
    this.L[opt.layer || 'solid'].obox(this.W(a, d, y), this.V(u[0], u[1], u[2]), this.V(v[0], v[1], v[2]), hu, hv, hw, [c[0] * k, c[1] * k, c[2] * k], opt.pat || 0, opt.sc || 1);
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
    this.cols.push({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: CURB_H + Math.min(h, 2.4) });
  }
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
  r(a, b) { return a + (b - a) * this.rnd(); }
}

const PRODUCT = ['#d23b2c', '#f2b705', '#2d7ac9', '#2c9a59', '#f07ab0', '#ffffff', '#ff8c42', '#7a4fd1', '#1d1d1f', '#9ad1e8'];
const GARMENT = ['#e07a5f', '#3d85c6', '#f2c14e', '#81b29a', '#ffffff', '#1f2a44', '#f4a6b8', '#6c5a7b', '#2b2b2b', '#c9a46a'];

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
function stool(k, a, d, seat = '#c0392b', h = 0.75) {
  k.cyl(a, d, 0.04, 0, h, '#9aa0a6', { seg: 6 });
  k.cyl(a, d, 0.2, h, h + 0.08, seat, { seg: 10 });
}
function chair(k, a, d, face, col = '#5a4030') {
  // face: 0 = seat faces +d (toward the back), 1 = -d, 2 = +a, 3 = -a
  k.box(a - 0.22, a + 0.22, d - 0.22, d + 0.22, 0.44, 0.5, col);
  for (const [sa, sd] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.box(a + sa - 0.025, a + sa + 0.025, d + sd - 0.025, d + sd + 0.025, 0, 0.44, '#2a2b2e');
  if (face === 0) k.box(a - 0.22, a + 0.22, d - 0.24, d - 0.19, 0.5, 0.95, col);
  else if (face === 1) k.box(a - 0.22, a + 0.22, d + 0.19, d + 0.24, 0.5, 0.95, col);
  else if (face === 2) k.box(a - 0.24, a - 0.19, d - 0.22, d + 0.22, 0.5, 0.95, col);
  else k.box(a + 0.19, a + 0.24, d - 0.22, d + 0.22, 0.5, 0.95, col);
}
function table(k, a, d, w = 0.8, dd = 0.8, top = '#e8e2d6', h = 0.75) {
  k.box(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, h - 0.04, h, top, { col: true });
  k.cyl(a, d, 0.05, 0, h - 0.04, '#2a2b2e', { seg: 6 });
  k.cyl(a, d, 0.25, 0, 0.03, '#2a2b2e', { seg: 10 });
}
function booth(k, a, d, w, faceD, col = '#a02828') {
  // bench along a, backrest on the far side from faceD (+1 = sitter faces +d)
  const s = faceD;
  k.box(a - w / 2, a + w / 2, d - 0.3, d + 0.3, 0, 0.46, col, { col: true });
  k.box(a - w / 2, a + w / 2, d - s * 0.3 - 0.08, d - s * 0.3 + 0.08, 0.46, 1.2, col, { k: 0.85 });
}
function plant(k, a, d, s = 1) {
  k.cyl(a, d, 0.22 * s, 0, 0.45 * s, '#6b4a33', { seg: 10, col: true });
  k.cyl(a, d, 0.36 * s, 0.45 * s, 1.0 * s, '#2f6b3f', { seg: 8 });
  k.cyl(a, d, 0.26 * s, 1.0 * s, 1.35 * s, '#3c8a50', { seg: 8 });
}
function pendant(k, a, d, color = '#ffe7b8', y = 2.9, I = 6, shade = '#2b2c30', cone = 1.0) {
  k.box(a - 0.01, a + 0.01, d - 0.01, d + 0.01, y + 0.2, HC, '#222');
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
  k.box(aw - s * 0.3, aw - s * 0.33, d0, d1, 1.68, 1.71, '#d9dde3', { layer: 'metal' });
  for (const d of [d0, d1]) k.box(aw, aw - s * 0.33, d - 0.015, d + 0.015, 1.66, 1.7, '#d9dde3', { layer: 'metal' });
  for (let d = d0 + 0.08; d < d1 - 0.06; d += 0.11) garment(k, d, aw - s * 0.31, 'd', k.pick(GARMENT));
}
// sofa: plinth, seat cushion, back, arms; faceD +1 = the sitter faces +d, -1 = faces -d
function sofa(k, a, d, w, faceD, col) {
  k.box(a - w / 2, a + w / 2, d - 0.42, d + 0.42, 0, 0.1, '#2a2420', { col: true });
  k.box(a - w / 2, a + w / 2, d - 0.42, d + 0.42, 0.1, 0.4, col);
  k.box(a - w / 2 + 0.14, a + w / 2 - 0.14, d - 0.38, d + 0.38, 0.4, 0.5, col, { k: 1.08 });
  k.box(a - w / 2, a + w / 2, d - faceD * 0.42, d - faceD * 0.24, 0.4, 0.92, col, { k: 0.88 });
  for (const s of [-1, 1]) k.box(a + s * (w / 2 - 0.14), a + s * (w / 2), d - 0.42, d + 0.42, 0.4, 0.66, col, { k: 0.94 });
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
// a garment on a hanger; along = 'a' when the rail runs along a (the garment is thin in a), 'd' otherwise
function garment(k, x, d, along, col) {
  const L = k.pick([0.62, 0.66, 0.7, 0.95, 0.82]), w = L > 0.9 ? 0.21 : 0.24, y0 = 1.46 - L;
  const B = (t0, t1, w0, w1, ya, yb, c, o) => along === 'a' ? k.box(x + t0, x + t1, d + w0, d + w1, ya, yb, c, o) : k.box(d + w0, d + w1, x + t0, x + t1, ya, yb, c, o);
  B(-0.004, 0.004, -0.01, 0.01, 1.5, 1.6, '#2a2b2e');                 // hook
  B(-0.015, 0.015, -w + 0.05, w - 0.05, 1.42, 1.5, col, { k: 0.9 });   // shoulders
  B(-0.015, 0.015, -w, w, y0, 1.42, col);                              // body
  if (L < 0.9) B(-0.017, 0.017, -w, w, y0, y0 + 0.05, col, { k: 0.8 }); // hem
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
  const a = (u.doorA > 0 ? -1 : 1) * Math.min(W2 - 1.0, W2 * 0.5), y = HC - 0.5, r = 0.24;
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
  const pa = -a * 0.6, py = HC - 0.22;
  k.tube([pa, 0.6, py], [pa, back - 0.3, py], 0.03, '#b23026', { seg: 6 });                                         // sprinkler main
  for (let d = 1.6; d < back - 0.8; d += 2.6) { k.tube([pa, d, py], [pa, d, py - 0.12], 0.012, '#b23026', { seg: 5 }); k.cyl(pa, d, 0.025, py - 0.15, py - 0.12, '#c9a46a', { seg: 8, bot: true, noAO: true }); }
  const ta = a > 0 ? -W2 + 0.6 : W2 - 0.6;
  k.box(ta - 0.16, ta + 0.16, 0.6, back - 0.3, HC - 0.32, HC - 0.3, '#5a5d62');                                       // cable tray
  for (const s of [-1, 1]) k.box(ta + s * 0.16, ta + s * 0.165, 0.6, back - 0.3, HC - 0.32, HC - 0.26, '#5a5d62');
  for (let q = -0.1; q <= 0.11; q += 0.05) k.tube([ta + q, 0.6, HC - 0.28], [ta + q, back - 0.3, HC - 0.28], 0.012, k.pick(['#1d1d1f', '#2a2b2e', '#3a3d42', '#b0b4ba']), { seg: 4 });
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
  const lobby = !!KINDS[kind].lobby, shop = !lobby && kind !== 'vacant';
  // ceiling: air-con cassettes, sprinkler heads on a 3 m grid, smoke detectors
  if (sh.ceil !== 'open') {
    const n = sh.ac ?? 1;
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? (dA > 0 ? -W2 * 0.35 : W2 * 0.35) : (i ? 1 : -1) * W2 * 0.42, d = n === 1 ? D * 0.42 : D * (i ? 0.62 : 0.34);
      if (!k.ceilBusy(a, d, 0.55)) aircon(k, a, d);
    }
    for (let a = -W2 + 1.5; a < W2 - 0.8; a += 3.0) for (let d = 1.5; d < back - 0.6; d += 3.0) if (!k.ceilBusy(a + 0.31, d + 0.29, 0.1)) sprinkler(k, a + 0.31, d + 0.29);
  }
  for (const f of [0.3, 0.72]) if (!k.ceilBusy(-W2 * 0.1, D * f, 0.12)) smokeDetector(k, -W2 * 0.1 + 0.4, D * f);
  if (kind !== 'club' && kind !== 'vacant') cctvDome(k, dA > 0 ? -W2 + 0.45 : W2 - 0.45, back - 0.45);
  // exit sign over the door, on the header's inside face
  exitSign(k, dA, 0.3, 3.75, [0, 1, 0]);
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
  if (shop && KINDS[kind].staff) {
    const side = dA > 0 ? -1 : 1, a = dA + side * 1.75;
    if (Math.abs(a) < W2 - 0.6) openSign(k, a, 2.15, kind === 'store' ? 0 : 1);
  }
}
// ---------- styles (floor colour, pattern, scale | wall colour, pattern) ----------
const STY = {
  store: { floor: ['#dcdad3', 11, 0.6], wall: ['#ece9e1', 0], ceil: '#f2f2ee' },
  liquor: { floor: ['#8a6a4c', 2, 1], wall: ['#e2d3bd', 18], ceil: '#f2ece2' },
  pharmacy: { floor: ['#eceff1', 11, 0.6], wall: ['#f4f7f8', 0], ceil: '#ffffff' },
  cafe: { floor: ['#8a6a4a', 2, 1], wall: ['#d7c3a5', 6], ceil: '#2b2b2b' },
  restaurant: { floor: ['#6e4f3a', 14, 1.0], wall: ['#7a2f2a', 9], ceil: '#efe6d8' },
  diner: { floor: ['#f2f2ee', 1, 0.45], wall: ['#f4e3c4', 7], ceil: '#f6f2ea' },
  pizza: { floor: ['#d6cfc0', 13, 1], wall: ['#f3efe4', 7], ceil: '#f2ede2' },
  bar: { floor: ['#7a5236', 2, 1], wall: ['#9a5a44', 6], ceil: '#1c1a19' },
  club: { floor: ['#18161c', 8, 1], wall: ['#141218', 0], ceil: '#0b0a0e' },
  clothes: { floor: ['#c9a27c', 14, 1.1], wall: ['#f3eee8', 0], ceil: '#ffffff' },
  electronics: { floor: ['#cfd3d8', 8, 1], wall: ['#e9ecef', 0], ceil: '#f5f6f7' },
  barber: { floor: ['#e8e8e8', 1, 0.4], wall: ['#2e3d4f', 9], ceil: '#f2f2f2' },
  laundry: { floor: ['#d3dadd', 21, 1], wall: ['#9ad1e8', 7], ceil: '#f2f6f8' },
  gym: { floor: ['#2a2b2e', 20, 1], wall: ['#8a8f96', 0], ceil: '#4a4d52' },
  bank: { floor: ['#d9d4c8', 3, 1.5], wall: ['#e8e2d4', 9], ceil: '#faf8f2' },
  tattoo: { floor: ['#d4d4d2', 13, 1], wall: ['#4a3a3c', 6], ceil: '#18181a' },
  arcade: { floor: ['#1c1530', 4, 0.6], wall: ['#141020', 0], ceil: '#0e0b16' },
  surf: { floor: ['#b8936a', 2, 1], wall: ['#e9f6f5', 22], ceil: '#ffffff' },
  office: { floor: ['#d9d4ca', 12, 1], wall: ['#e9e6df', 0], ceil: '#f7f6f2' },
  apartment: { floor: ['#cfc6b6', 12, 1], wall: ['#efe7da', 9], ceil: '#f7f3ea' },
  hotel: { floor: ['#e6dccb', 3, 1.4], wall: ['#f2e2d0', 19], ceil: '#fff8ee' },
  vacant: { floor: ['#9c9a95', 8, 1], wall: ['#d8d5cf', 0], ceil: '#e2e0dc' },
};

// how much light the ceiling fittings give (bars, clubs, arcades and tattoo parlours have none: their own lamps only),
// and which kinds get small round downlights instead of square panels
const LUM = { store: 1.15, pharmacy: 1.2, liquor: 1.35, cafe: 0.75, restaurant: 0.8, diner: 1.0, pizza: 0.95, clothes: 1.1, electronics: 1.1, barber: 1.0, laundry: 1.0, gym: 0.9, bank: 0.9, surf: 1.0, office: 1.0, apartment: 0.7, hotel: 0.45, tattoo: 0.8, bar: 0.5, vacant: 0 };
const CANS = new Set(['cafe', 'restaurant', 'hotel', 'apartment', 'bank', 'bar']);
// the ceiling lights: lay-in 'panel's in the grid ceilings, recessed 'can' downlights in plaster, 'linear' LED bars on
// cables under an open ceiling, a 'track' of spots, surface 'spot' cylinders on rods
const FIXTURE = { store: 'panel', pharmacy: 'panel', electronics: 'panel', laundry: 'panel', office: 'panel', vacant: 'panel',
  liquor: 'can', restaurant: 'can', diner: 'can', pizza: 'can', clothes: 'can', barber: 'can', bank: 'can', hotel: 'can', apartment: 'can',
  cafe: 'track', bar: 'spot', gym: 'linear', tattoo: 'linear', surf: 'linear' };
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
    k.box(a - 0.9, a + 0.9, d - 0.018, d + 0.018, HC - 0.035, HC, '#1d1d1f');
    for (const q of [-0.6, 0, 0.6]) {
      const tilt = q === 0 ? 0 : Math.sign(q) * 0.05;
      k.tube([a + q, d, HC - 0.035], [a + q, d, HC - 0.1], 0.01, '#1d1d1f', { seg: 5 });
      k.tube([a + q - tilt * 0.4, d - 0.05, HC - 0.1], [a + q + tilt, d + 0.07, HC - 0.22], 0.042, '#1d1d1f', { seg: 10, caps: true });
      k.tube([a + q + tilt * 1.02, d + 0.072, HC - 0.222], [a + q + tilt * 1.06, d + 0.076, HC - 0.226], 0.032, col, { seg: 10, caps: true, layer: 'glow' });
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
  u.spots = [];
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
  // ceiling lights, warm or cool by kind: square panels in shops, small round downlights in lobbies, restaurants
  // and cafes. Each fitting (or group of fittings in a big room) is a real light in the unit's shader.
  const dark = kind === 'club' || kind === 'arcade';
  const lightCol = kind === 'bar' ? '#ffc890' : kind === 'store' || kind === 'pharmacy' || kind === 'laundry' || kind === 'electronics' || kind === 'gym' ? '#f2f8ff' : '#fff1d6';
  const lum = LUM[kind] ?? 1, fix = FIXTURE[kind] || 'panel', big = fix === 'panel' || fix === 'linear';
  if (!dark && lum > 0) {
    const as = [], ds = [], sa = big ? 3.2 : 2.4, sd = big ? 3.4 : 2.6;
    for (let a = -W2 + (big ? 2.2 : 1.6); a < W2 - (big ? 1.5 : 1.2); a += sa) as.push(a);
    for (let d = big ? 2.4 : 2.0; d < D - 1.2; d += sd) ds.push(d);
    if (!as.length) as.push(0);
    for (const a of as) for (const d of ds) ceilingLight(k, fix, a, d, lightCol);
    let ga = 1, gd = 1;
    while (Math.ceil(as.length / ga) * Math.ceil(ds.length / gd) > 8) { if (gd <= ga) gd++; else ga++; }
    const per = 0.6 * sa * sd * lum;
    for (let i = 0; i < as.length; i += ga) for (let j = 0; j < ds.length; j += gd) {
      const g1 = as.slice(i, i + ga), g2 = ds.slice(j, j + gd);
      const am = g1.reduce((s, v) => s + v, 0) / g1.length, dm = g2.reduce((s, v) => s + v, 0) / g2.length;
      k.light(am, dm, fix === 'linear' ? HC - 0.9 : fix === 'spot' ? HC - 0.75 : HC - 0.12, lightCol, per * g1.length * g2.length, 7 + 2 * Math.max(g1.length, g2.length), 1);
    }
  }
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
      const ca = dA > 0 ? -W2 + 2.4 : W2 - 2.4;
      counter(k, ca - 1.8, ca + 1.8, back - 2.6, back - 1.8, '#5a3c28', '#d9d2c4');
      k.box(ca - 1.6, ca - 0.6, back - 2.55, back - 1.85, 1.06, 1.5, '#ffe2b3', { layer: 'glow', k: 0.6 }); // pastry case
      k.box(ca + 0.3, ca + 1.1, back - 1.3, back - 0.7, 1.06, 1.6, '#9aa0a6', { layer: 'metal' }); // espresso machine
      register(k, ca + 1.3, back - 2.2);
      screenOn(k, ca - 1.8, ca + 1.8, back - 0.2, back - 0.13, 2.4, 3.3, '#2b2b2b', '#1a1a1a'); // menu board
      k.box(ca - 1.7, ca + 1.7, back - 0.21, back - 0.205, 2.5, 3.2, '#f6e7c8', { layer: 'glow', k: 0.5 });
      k.light(ca, back - 0.7, 2.85, '#f6e7c8', 3, 3.5, 0); k.light(ca - 1.1, back - 3.0, 1.3, '#ffe2b3', 2, 2.5, 0);
      u.counter = { a: ca, d: back - 2.2 }; u.staff = { a: ca, d: back - 1.1 };
      const ta0 = dA > 0 ? ca + 2.4 : -W2 + 1.2, ta1 = dA > 0 ? W2 - 1.2 : ca - 2.4;
      for (let a = ta0 + 0.6; a < ta1 - 0.4; a += 2.0) for (let d = 1.6; d < back - 3.4; d += 2.2) {
        table(k, a, d, 0.7, 0.7, '#e6dccb');
        chair(k, a - 0.7, d, 2); chair(k, a + 0.7, d, 3);
        if (k.rnd() < 0.5) u.spots.push({ a: a - 0.7, d, h: -Math.PI / 2, sit: true, pose: k.rnd() < 0.5 ? 'drink' : null });
      }
      for (let a = -W2 + 1; a < W2 - 1; a += 2.5) pendant(k, a, back - 2.2, '#ffd9a0', 2.6);
      plant(k, W2 - 0.6, 0.9); plant(k, -W2 + 0.6, 0.9, 0.8);
      break;
    }
    case 'restaurant': {
      counter(k, -2.5, 2.5, back - 1.6, back - 1.0, '#3a2a20', '#2a1f18', 1.1);
      k.box(-2.0, 2.0, back - 0.13, back - 0.11, 1.4, 2.2, '#ffcf8a', { layer: 'glow', k: 0.8 }); // kitchen pass
      k.light(0, back - 0.5, 1.8, '#ffcf8a', 6, 4.5, 0);
      u.counter = { a: 0, d: back - 1.3 }; u.staff = { a: 0, d: back - 0.5 };
      for (let a = -W2 + 1.6; a < W2 - 1.4; a += 2.6) for (let d = 1.8; d < back - 2.6; d += 2.5) {
        if (Math.abs(a - dA) < 1.2 && d < 2.6) continue;
        table(k, a, d, 1.0, 1.0, '#f4efe6');
        k.box(a - 0.52, a + 0.52, d - 0.52, d + 0.52, 0.42, 0.75, '#f4efe6', { k: 0.95 }); // tablecloth drape
        chair(k, a, d - 0.85, 0, '#3a2a20'); chair(k, a, d + 0.85, 1, '#3a2a20');
        k.cyl(a, d, 0.03, 0.75, 0.95, '#ffe3a0', { layer: 'glow', seg: 6 }); // candle
        if (k.rnd() < 0.55) u.spots.push({ a, d: d - 0.85, h: 0, sit: true, pose: null });
      }
      for (let a = -W2 + 1.5; a < W2 - 1; a += 3) pendant(k, a, D * 0.5, '#ffd28a', 2.7);
      for (const s of [-1, 1]) for (let d = 2.2; d < back - 1.5; d += 3.2) sconce(k, s, d, 2.2, '#ffcf8a', 3);
      plant(k, -W2 + 0.6, back - 0.6, 1.2);
      break;
    }
    case 'diner': {
      counter(k, -W2 + 1.5, W2 - 1.5, back - 2.6, back - 1.8, '#c0392b', '#e8e4dc', 1.1);
      for (let a = -W2 + 2; a <= W2 - 2; a += 1.2) stool(k, a, back - 3.2);
      u.counter = { a: 0, d: back - 2.2 }; u.staff = { a: 0, d: back - 1.0 };
      for (const a of [-W2 + 1.4, W2 - 1.4]) for (let d = 1.6; d < back - 4.4; d += 2.4) {
        booth(k, a, d - 0.7, 1.6, 1); booth(k, a, d + 0.7, 1.6, -1);
        table(k, a, d, 1.4, 0.7, '#f2f0ea');
        if (k.rnd() < 0.5) u.spots.push({ a, d: d - 0.7, h: 0, sit: true });
      }
      k.box(-W2 + 0.2, W2 - 0.2, 0.32, 0.36, HC - 0.3, HC - 0.24, '#ff5fa2', { layer: 'glow', k: 2.2 });
      k.box(W2 - 1.1, W2 - 0.2, back - 1.1, back - 0.2, 0, 1.6, '#7a3a8a', { col: true }); // jukebox
      k.box(W2 - 1.0, W2 - 0.3, back - 1.12, back - 1.1, 0.6, 1.4, '#ff9ae0', { layer: 'glow', k: 1.8 });
      k.light(W2 - 0.65, back - 1.6, 1.0, '#ff9ae0', 3, 3, 0);
      for (const s of [-1, 1]) k.light(s * W2 * 0.5, 0.7, HC - 0.3, '#ff5fa2', 3, 4.5, 0);
      break;
    }
    case 'pizza': {
      counter(k, -2.6, 2.6, back - 2.4, back - 1.6, '#f3efe4', '#2b2b2b');
      k.box(-2.4, -0.4, back - 2.35, back - 1.65, 1.06, 1.35, '#ffd8a0', { layer: 'glow', k: 0.7 }); // pizza warmer
      register(k, 1.4, back - 2.0);
      k.box(-1.6, 1.6, back - 1.0, back - 0.13, 0, 1.9, '#8a3b2b', { col: true }); // oven
      k.box(-0.6, 0.6, back - 1.02, back - 1.0, 0.7, 1.2, '#ff7a2a', { layer: 'glow', k: 2.2 });
      k.light(0, back - 1.6, 0.95, '#ff7a2a', 5, 4, 0);
      u.counter = { a: 0, d: back - 2.0 }; u.staff = { a: 0.8, d: back - 1.25 };
      for (let a = -W2 + 1.4; a < W2 - 1; a += 2.4) { if (Math.abs(a - dA) < 1.2) continue; table(k, a, 2.0, 0.8, 0.8, '#c8261e'); chair(k, a, 1.25, 0); chair(k, a, 2.75, 1); if (k.rnd() < 0.5) u.spots.push({ a, d: 1.25, h: 0, sit: true }); }
      screenOn(k, -2.6, 2.6, back - 0.2, back - 0.14, 2.3, 3.1, '#fff3d6', '#2b2b2b');
      break;
    }
    case 'bar': {
      const ba = dA > 0 ? -W2 + 1.6 : W2 - 1.6, sgn = dA > 0 ? 1 : -1;
      // long bar along the side wall
      k.box(ba - 0.5, ba + 0.5, 1.5, back - 1.2, 0, 1.05, '#3a2418', { col: true });
      k.box(ba - 0.6, ba + 0.6, 1.4, back - 1.1, 1.05, 1.11, '#6a3e22');
      for (let d = 2.0; d < back - 1.4; d += 1.1) stool(k, ba + sgn * 0.9, d, '#202020', 0.78);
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
      u.counter = { a: ba + sgn * 0.9, d: D * 0.5, side: sgn }; u.staff = { a: ba - sgn * 0.0 - sgn * 0.9 + sgn * 0.0, d: D * 0.5 };
      u.staff.a = (dA > 0 ? -W2 + 0.75 : W2 - 0.75);
      // pool table + booths
      const pa = dA > 0 ? W2 - 3.2 : -W2 + 3.2;
      k.box(pa - 0.75, pa + 0.75, back - 4.2, back - 1.6, 0, 0.82, '#3a2418', { col: true });
      k.box(pa - 0.65, pa + 0.65, back - 4.1, back - 1.7, 0.82, 0.86, '#1f6b3a');
      pendant(k, pa, back - 2.9, '#ffe2a0', 1.9, 8, '#1f4a2e', 3);
      for (let d = 1.6; d < back - 5; d += 2.4) { booth(k, pa, d - 0.7, 1.6, 1, '#4a1e1e'); booth(k, pa, d + 0.7, 1.6, -1, '#4a1e1e'); table(k, pa, d, 1.2, 0.6, '#2a1f18'); pendant(k, pa, d, '#ffd9a0', 2.1, 4); if (k.rnd() < 0.6) u.spots.push({ a: pa, d: d - 0.7, h: 0, sit: true, pose: 'drink' }); }
      screenOn(k, -1.0, 1.0, back - 0.2, back - 0.14, 2.3, 3.4, '#3a7bd5');
      for (let d = 2.0; d < back - 0.8; d += 2.6) sconce(k, sgn, d, 2.1, '#ffc27a', 4);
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
      for (let a = -W2 + 1.8; a < W2 - 1.6; a += 3.2) for (let d = 2.4; d < back - 2.8; d += 2.6) {
        k.box(a - 1.2, a + 1.2, d - 0.03, d + 0.03, 1.6, 1.65, '#c9ccd0');
        k.box(a - 1.2, a - 1.15, d - 0.03, d + 0.03, 0, 1.6, '#c9ccd0'); k.box(a + 1.15, a + 1.2, d - 0.03, d + 0.03, 0, 1.6, '#c9ccd0');
        for (let x = a - 1.02; x < a + 1.05; x += 0.11) garment(k, x, d, 'a', k.pick(GARMENT));
        k.cols.push({ kind: 'box', ...(() => { const r = unitAABB(u, a - 1.2, a + 1.2, d - 0.3, d + 0.3); return { minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3] }; })(), minY: -1, maxY: CURB_H + 1.7 });
      }
      k.box(-W2 + 0.13, -W2 + 0.15, 2.0, 5.0, 0.3, 2.8, '#ffffff', { layer: 'metal' });
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.02, back, 0, HC, k.pick(['#9fb39a', '#c87a5a', '#2e4a5e', '#d9b8a0'])); // feature wall
      if (W2 >= 6.5) {
        // two fitting rooms in the back corner, curtains half drawn
        const f0 = W2 - 3.0;
        for (const a of [f0, f0 + 1.45, W2 - 0.12]) k.box(a - 0.03, a + 0.03, back - 1.6, back, 0, 2.3, '#f3eee8');
        for (const a0 of [f0, f0 + 1.45]) {
          k.box(a0 + 0.05, a0 + 1.4, back - 1.62, back - 1.58, 2.25, 2.28, '#c9ccd0', { layer: 'metal' });
          for (let a = a0 + 0.08; a < a0 + 0.8; a += 0.09) k.box(a, a + 0.08, back - 1.64, back - 1.56, 0.12, 2.24, '#5a2a3a', { k: ((a * 11) | 0) % 2 ? 0.85 : 1 });
          k.box(a0 + 0.15, a0 + 1.3, back - 0.15, back - 0.13, 0.4, 2.0, '#ffffff', { layer: 'metal' });
        }
        k.cols.push({ kind: 'box', ...(() => { const r = unitAABB(u, f0 - 0.05, W2 - 0.1, back - 1.65, back); return { minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3] }; })(), minY: -1, maxY: CURB_H + 2.3 });
      } else wallRail(k, 1, back - 2.6, back - 0.4);
      wallRail(k, -1, 5.2, back - 0.6);
      plant(k, W2 - 0.7, 1.5, 1.1);
      counter(k, 1.0, 3.6, back - 2.2, back - 1.4, '#f2ede6', '#d8cfc2');
      register(k, 2.8, back - 1.8);
      u.counter = { a: 2.3, d: back - 1.8 }; u.staff = { a: 2.3, d: back - 0.8 };
      wallShelf(k, -W2 + 0.5, 0.5, back, 2.4, GARMENT, 0.45);
      // mannequins
      for (const a of [-W2 + 1.2, W2 - 1.2]) { k.cyl(a, 0.9, 0.18, 0.9, 1.5, k.pick(GARMENT), { seg: 10 }); k.cyl(a, 0.9, 0.11, 1.5, 1.75, '#e8e2d6', { seg: 8 }); k.cyl(a, 0.9, 0.03, 0, 0.9, '#9aa0a6', { seg: 6 }); }
      for (const a of [-W2 + 1.2, W2 - 1.2]) { k.cyl(a, 1.3, 0.07, HC - 0.32, HC - 0.1, '#1d1d1f', { seg: 8 }); k.cyl(a, 1.3, 0.055, HC - 0.34, HC - 0.32, '#fff2dd', { layer: 'glow', seg: 8, bot: true }); k.light(a, 1.15, HC - 0.45, '#fff2dd', 9, 4.5, 4); }
      u.spots.push({ a: -W2 + 2.6, d: 3.4, h: 0, pose: 'browse' });
      break;
    }
    case 'electronics': {
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.02, back, 0.5, 3.4, '#23262c');                                     // charcoal feature wall
      k.box(-W2 + 0.12, W2 - 0.12, back - 0.05, back - 0.02, 3.42, 3.5, '#6bc2ff', { layer: 'glow', k: 1.3 });   // light line over it
      sideShelf(k, -1, 1.6, back - 1.2, 2.3, ['#ffffff', '#1d1d1f', '#d9dde3', '#2d7ac9', '#e05a5a', '#f2f2f2'], 0.4);
      // TV wall
      for (let a = -W2 + 0.4; a < W2 - 1.6; a += 1.7) for (const y of [1.1, 2.2]) screenOn(k, a, a + 1.5, back - 0.2, back - 0.13, y, y + 0.85, k.pick(['#3a7bd5', '#e05a5a', '#2fbf71', '#f2a93b', '#9b59b6', '#1abc9c']));
      for (let a = -W2 + 2.4; a < W2 - 1.6; a += 3.0) for (let d = 2.2; d < back - 2.4; d += 2.4) {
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
      counter(k, W2 - 3.0, W2 - 0.6, 1.4, 2.1, '#2b2f35', '#e9ecef');
      register(k, W2 - 1.4, 1.75);
      u.counter = { a: W2 - 1.8, d: 1.75 }; u.staff = { a: W2 - 1.8, d: 2.8 };
      u.spots.push({ a: -W2 + 2.2, d: 2.2 - 0.9, h: 0, pose: 'type' });
      break;
    }
    case 'barber': {
      const n = Math.max(2, Math.min(4, Math.floor((u.uw - 3) / 2.2)));
      for (let i = 0; i < n; i++) {
        const a = -W2 + 1.6 + i * 2.2;
        k.box(a - 0.75, a + 0.75, back - 0.15, back - 0.13, 1.0, 2.4, '#ffffff', { layer: 'metal' });
        k.box(a - 0.7, a + 0.7, back - 0.2, back - 0.14, 2.45, 2.53, '#fff4e0', { layer: 'glow', k: 1.2 }); k.light(a, back - 0.7, 2.45, '#fff4e0', 3, 3.5, 0.3);
        k.box(a - 0.8, a + 0.8, back - 0.6, back - 0.13, 0.85, 0.95, '#f2f2f2', { col: true });
        k.cyl(a, back - 1.5, 0.08, 0, 0.45, '#9aa0a6', { seg: 8 });
        k.box(a - 0.3, a + 0.3, back - 1.8, back - 1.2, 0.45, 0.62, '#7a1f2c', { col: true });
        k.box(a - 0.3, a + 0.3, back - 1.25, back - 1.15, 0.62, 1.3, '#7a1f2c');
        if (i === 0) u.spots.push({ a, d: back - 1.5, h: 0, sit: true });
      }
      for (let a = -W2 + 1; a < W2 - 2; a += 0.8) chair(k, a, 1.2, 0, '#2b2b2b');
      counter(k, W2 - 2.4, W2 - 0.4, 1.6, 2.2, '#2e3d4f', '#e8e8e8');
      register(k, W2 - 1.0, 1.9);
      u.counter = { a: W2 - 1.4, d: 1.9 }; u.staff = { a: -W2 + 1.6, d: back - 2.3 };
      break;
    }
    case 'laundry': {
      for (let a = -W2 + 0.9; a < W2 - 0.9; a += 0.85) {
        k.box(a - 0.4, a + 0.4, back - 0.85, back - 0.13, 0, 0.95, '#f4f6f7', { col: true });
        k.cyl(a, back - 0.86, 0.26, 0.38, 0.39, '#5a6a75', { seg: 14 });
        k.box(a - 0.4, a + 0.4, back - 0.85, back - 0.13, 1.0, 1.95, '#e8ecef', { col: true });
        k.box(a - 0.25, a + 0.25, back - 0.86, back - 0.85, 1.25, 1.75, '#2c3e50');
      }
      k.box(-2.0, 2.0, D * 0.45 - 0.4, D * 0.45 + 0.4, 0, 0.9, '#d9d4cc', { col: true });
      for (let a = -W2 + 1; a < W2 - 1; a += 0.7) chair(k, a, 1.3, 0, '#2d7ac9');
      u.counter = null; u.staff = null;
      u.spots.push({ a: -W2 + 1.7, d: 1.3, h: 0, sit: true, pose: null });
      break;
    }
    case 'gym': {
      k.box(-W2 + 0.13, -W2 + 0.15, 1.5, back - 0.5, 0.2, 2.6, '#ffffff', { layer: 'metal' });
      for (let a = -W2 + 1.4; a < W2 - 1.4; a += 1.6) {
        k.box(a - 0.4, a + 0.4, 1.6, 3.4, 0, 0.2, '#1b1b1d', { col: true });
        k.box(a - 0.38, a - 0.33, 3.0, 3.2, 0.2, 1.3, '#555'); k.box(a + 0.33, a + 0.38, 3.0, 3.2, 0.2, 1.3, '#555');
        k.box(a - 0.38, a + 0.38, 3.05, 3.25, 1.2, 1.35, '#333');
        k.box(a - 0.3, a + 0.3, 3.15, 3.16, 1.36, 1.6, '#3dd6ff', { layer: 'glow', k: 0.8 });
      }
      for (let a = -W2 + 2; a < W2 - 2; a += 3) {
        k.box(a - 0.3, a + 0.3, back - 3.4, back - 1.6, 0, 0.45, '#1b1b1d', { col: true });
        k.box(a - 0.9, a + 0.9, back - 1.0, back - 0.9, 0, 2.0, '#5a5d63');
        k.box(a - 1.2, a + 1.2, back - 0.98, back - 0.92, 1.5, 1.55, '#9aa0a6');
        for (const s of [-1, 1]) k.cyl(a + s * 1.05, back - 0.95, 0.22, 1.42, 1.63, '#151515', { seg: 12 });
      }
      u.spots.push({ a: -W2 + 1.4, d: 2.5, h: 0, pose: null, run: true });
      u.spots.push({ a: -W2 + 2, d: back - 2.4, h: Math.PI, pose: 'workout' });
      u.counter = null; u.staff = null;
      break;
    }
    case 'bank': {
      counter(k, -W2 + 1.2, W2 - 1.2, back - 2.8, back - 2.0, '#6e5a46', '#e8e2d4', 1.1);
      for (let a = -W2 + 1.2; a <= W2 - 1.2; a += 2.0) k.box(a - 0.03, a + 0.03, back - 2.45, back - 2.35, 1.1, 2.4, '#c9a46a');
      for (let a = -W2 + 2.2; a <= W2 - 2.2; a += 4.0) { k.cyl(a, back - 2.15, 0.012, 1.12, 1.36, '#c9a46a', { seg: 6 }); k.box(a - 0.17, a + 0.17, back - 2.25, back - 2.05, 1.33, 1.42, '#1f6b3a'); k.box(a - 0.15, a + 0.15, back - 2.23, back - 2.07, 1.322, 1.332, '#ffe2a0', { layer: 'glow' }); k.light(a, back - 2.15, 1.25, '#ffe2a0', 1.5, 2.2, 0.85); }
      k.box(-W2 + 1.2, W2 - 1.2, back - 2.42, back - 2.38, 1.12, 2.4, '#ffffff', { layer: 'glass' });
      k.cyl(0, back - 0.14, 1.1, 0.4, 0.42, '#b0b4ba', { seg: 18 });
      k.box(-1.3, 1.3, back - 0.2, back - 0.13, 0.2, 2.6, '#8f949b', { layer: 'metal' }); // vault door
      for (let a = -2.5; a <= 2.5; a += 1.25) { k.cyl(a, D * 0.42, 0.04, 0, 0.95, '#c9a46a', { seg: 6 }); k.cyl(a, D * 0.42, 0.08, 0.95, 1.0, '#c9a46a', { seg: 8 }); }
      for (let a = -W2 + 1; a < -1.5; a += 0.7) chair(k, a, 1.4, 0, '#2e3d5e');
      plant(k, W2 - 0.7, 0.9, 1.2);
      u.counter = { a: 0, d: back - 2.4 }; u.staff = { a: 0, d: back - 1.3 };
      u.spots.push({ a: -0.6, d: D * 0.42 - 0.8, h: 0, pose: null });
      break;
    }
    case 'tattoo': {
      for (const a of [-W2 + 1.8, W2 - 1.8]) { k.box(a - 0.35, a + 0.35, back - 3.0, back - 1.2, 0.5, 0.75, '#1b1b1d', { col: true }); k.cyl(a, back - 2.1, 0.08, 0, 0.5, '#9aa0a6', { seg: 8 }); pendant(k, a, back - 2.1, '#ffffff', 2.2, 9); }
      for (let a = -W2 + 0.6; a < W2 - 0.6; a += 0.75) k.box(a, a + 0.6, back - 0.14, back - 0.13, 1.5, 2.3, k.pick(['#ff3d7a', '#3dd6ff', '#ffe02f', '#e8e2d6']), { layer: 'glow', k: 0.35 });
      counter(k, -1.2, 1.2, 1.6, 2.3, '#2a2224', '#111');
      register(k, 0.6, 1.95);
      u.counter = { a: 0, d: 1.95 }; u.staff = { a: 0, d: 3.0 };
      k.box(-W2 + 0.2, W2 - 0.2, 0.33, 0.36, HC - 0.32, HC - 0.26, '#ff3d7a', { layer: 'glow', k: 1.8 });
      k.light(0, 0.7, HC - 0.3, '#ff3d7a', 4, 5, 0); k.light(0, back - 0.8, 1.9, '#ffd0e0', 3, 4, 0);
      break;
    }
    case 'arcade': {
      for (let d = 2.0; d < back - 1.0; d += 2.4) for (let a = -W2 + 1.0; a < W2 - 1.0; a += 1.1) {
        if (Math.abs(a - dA) < 1.2 && d < 3) continue;
        const body = k.pick(['#1b1328', '#121a2e', '#2a0f1e', '#101a14']), art = k.pick(['#ff57e6', '#3dd6ff', '#ffe02f', '#ff7a3d', '#57ff8a']);
        const scr = k.pick(['#5a8cff', '#ff6ad5', '#6dffd6', '#ffd36b', '#ff7a3d']);
        k.box(a - 0.36, a + 0.36, d - 0.3, d + 0.35, 0, 1.78, body, { col: true });                   // cabinet body
        for (const s of [-1, 1]) {                                                                     // side art stripes
          k.box(a + s * 0.36, a + s * 0.37, d - 0.28, d + 0.3, 0.3, 0.42, art, { k: 0.9 });
          k.box(a + s * 0.36, a + s * 0.37, d - 0.28, d + 0.3, 1.25, 1.31, art, { k: 0.9 });
        }
        k.box(a - 0.36, a + 0.36, d - 0.56, d - 0.3, 0.86, 0.98, body, { k: 1.2 });                   // control deck
        k.box(a - 0.34, a + 0.34, d - 0.55, d - 0.31, 0.98, 0.985, '#2b2b33');
        k.cyl(a - 0.17, d - 0.44, 0.012, 0.985, 1.07, '#cfcfd4', { seg: 6 });                          // joystick
        k.cyl(a - 0.17, d - 0.44, 0.03, 1.07, 1.11, '#e0302f', { seg: 8 });
        for (let j = 0; j < 3; j++) k.cyl(a + 0.04 + j * 0.09, d - 0.42 - (j % 2) * 0.04, 0.022, 0.985, 1.0, ['#ff3d3d', '#ffe02f', '#3dd6ff'][j], { layer: 'glow', seg: 8 });
        k.box(a - 0.32, a + 0.32, d - 0.32, d - 0.3, 1.02, 1.56, '#08080c');                            // bezel
        k.box(a - 0.27, a + 0.27, d - 0.335, d - 0.32, 1.07, 1.51, scr, { layer: 'glow', k: 1.05 });     // screen
        k.box(a - 0.36, a + 0.36, d - 0.33, d - 0.3, 1.6, 1.78, art, { layer: 'glow', k: 0.9 });        // marquee
        k.light(a, d - 0.9, 1.3, scr, 1.6, 3, 0);
      }
      for (let a = -W2 + 1; a < W2 - 1; a += 2.4) { const nc = k.pick(['#ff57e6', '#3dd6ff']); k.box(a - 0.04, a + 0.04, 1.0, back - 1.0, HC - 0.06, HC - 0.03, nc, { layer: 'glow', k: 1.5 }); k.light(a, D * 0.5, HC - 0.3, nc, 4, 6.5, 0.4); }
      // neon strip round the walls at skirting height
      for (const s of [-1, 1]) k.box(s * (W2 - 0.12), s * (W2 - 0.15), 0.6, back - 0.1, 0.1, 0.14, s > 0 ? '#3dd6ff' : '#ff57e6', { layer: 'glow', k: 1.2 });
      u.counter = null; u.staff = { a: W2 - 1.2, d: 1.2 };
      u.spots.push({ a: -W2 + 1.0, d: 2.0 - 0.75, h: 0, pose: 'type' });
      break;
    }
    case 'surf': {
      for (let a = -W2 + 0.6; a < W2 - 0.6; a += 0.55) {
        k.box(a - 0.2, a + 0.2, back - 0.35, back - 0.25, 0.3, R(1.9, 2.6), k.pick(['#3dffd6', '#ff7a3d', '#ffe02f', '#ffffff', '#2d7ac9', '#ff57a8']));
      }
      k.box(-W2 + 0.2, W2 - 0.2, back - 0.45, back - 0.13, 0, 0.3, '#6b4a33', { col: true });
      for (let a = -W2 + 2; a < W2 - 2; a += 3) { k.box(a - 1, a + 1, D * 0.45 - 0.03, D * 0.45 + 0.03, 1.6, 1.65, '#c9ccd0'); for (let x = a - 0.9; x < a + 0.9; x += 0.14) k.box(x, x + 0.05, D * 0.45 - 0.25, D * 0.45 + 0.25, 0.7, 1.58, k.pick(['#111', '#1f3d7a', '#0e7c86', '#ff7a3d'])); }
      counter(k, -1.4, 1.4, 1.5, 2.2, '#6b4a33', '#e9f6f5');
      register(k, 0.8, 1.85);
      u.counter = { a: 0, d: 1.85 }; u.staff = { a: 0, d: 2.9 };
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
        k.box(a + 1.05, a + 1.15, back - 0.18, back - 0.14, 1.1, 1.3, '#ffffff', { layer: 'glow', k: 1.0 });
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
      if (kind === 'apartment') { const m0 = dA < 0 ? W2 - 3.4 : -W2 + 0.6; for (let a = m0; a < m0 + 2.8; a += 0.4) for (let y = 1.0; y < 2.0; y += 0.3) k.box(a, a + 0.36, 0.3, 0.42, y, y + 0.26, '#c9a46a'); } // mailboxes, away from the door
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
        if (W2 >= 6) for (const s of [-1, 1]) for (const f of [0.3, 0.68]) column(k, s * W2 * 0.55, D * f, 0.28);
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
        k.light(s * (W2 - 0.6), D * 0.5, 3.4, '#ffe2b0', 5, 5, 0.6);
      }
      k.box(-2.0, 2.0, back - 0.15, back - 0.13, 3.0, 3.9, lux ? '#c9a46a' : '#2d7ac9', { k: 0.8 });
      break;
    }
    case 'vacant':
    default: {
      for (let i = 0; i < 6; i++) { const a = R(-W2 + 1, W2 - 1), d = R(2, back - 1), s = R(0.4, 0.8); k.box(a - s / 2, a + s / 2, d - s / 2, d + s / 2, 0, s * 0.8, '#b08a5a', { col: true }); }
      k.box(-0.5, 0.5, back - 1.4, back - 0.4, 0, 2.2, '#c9a46a');
      k.box(-W2 + 0.4, -W2 + 1.6, 0.18, 0.2, 1.2, 2.0, '#ffffff', { k: 0.95 }); // FOR LEASE paper
      pendant(k, -W2 * 0.35, D * 0.4, '#ffcf8a', 2.9, 6, null); pendant(k, W2 * 0.3, D * 0.68, '#ffcf8a', 2.9, 5, null);
      u.counter = null; u.staff = null;
      break;
    }
  }
  fittings(k, u, sh);
  roomAO(k, u);
  return k;
}

// ---------- materials ----------
// up to NL lamps per unit: position + reach, colour x intensity + downward cone; uAmb = the room's bounce light
const LIGHT_PARS = `uniform vec4 uLP[${NL}]; uniform vec4 uLC[${NL}]; uniform vec3 uAmb; uniform vec4 uFront;`;
const LIGHT_LOOP = unitLampGLSL('uLP', 'uLC');
const newLU = () => ({
  uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4()) },
  uLC: { value: Array.from({ length: NL }, () => new THREE.Vector4()) },
  uAmb: { value: new THREE.Vector3(0.03, 0.028, 0.025) },
  uFront: { value: new THREE.Vector4(0, 0, -1e4, 0) },   // inward direction (x, z), its offset (depth into the shop), half width
  uSide: { value: new THREE.Vector4(1, 0, 0, 0) },       // the storefront direction (x, z), its offset, the door's position along it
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
const SUN_F = `uniform vec4 uSide; varying vec4 vSunHit;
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
    sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPat; varying vec2 vPat; varying vec3 vWPu; varying vec3 vNu;\n' + SUN_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = aPat; vWPu = (modelMatrix * vec4(position, 1.0)).xyz; vNu = normal;\n' + SUN_V('vWPu'))
      .replace('#include <shadowmap_vertex>', SUN_SHADOW_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPat; varying vec3 vWPu; varying vec3 vNu; uniform float uNight; ${LIGHT_PARS}
        ${GLSL_NOISE}
        ${SUN_F}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float patRough = -1.0;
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
            patRough = 0.1;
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
          } else { // vertical wood boards (wall cladding, counter fronts)
            float sq = uv.x / (0.12 * sc);
            float aa = clamp(1.0 - fwidth(sq) * 4.0, 0.0, 1.0);
            float b = floor(sq), f = fract(sq);
            float grain = (vnoise(vec2(sq * 3.0, uv.y * 9.0 + b * 7.0)) - 0.5) * 0.2;
            float seam = 1.0 - smoothstep(0.0, 0.05, min(f, 1.0 - f));
            c *= 0.84 + 0.24 * hash12(vec2(b, 4.2)) + grain * aa; c *= 1.0 - seam * 0.4 * aa; patRough = 0.6;
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (patRough >= 0.0) roughnessFactor = patRough;')
      .replace('#include <lights_fragment_begin>', 'gDirShade = sunGlass();\n#include <lights_fragment_begin>')
      // indoors: sky light is mostly blocked; the shop's own lamps and their bounce off its walls light the room
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uAmb;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // sky and street light come in through the glass front and fade a few metres into the room
          float skyF = mix(0.55, 0.07, smoothstep(0.4, 7.0, dot(vWPu.xz, uFront.xy) - uFront.z));
          reflectedLight.indirectDiffuse *= skyF; reflectedLight.indirectSpecular *= skyF;
        }\n` + LIGHT_LOOP);
  });
}
// printed / painted pictures (posters, menus, labels, frames' pictures): the atlas, cut out by its alpha, lit by the
// unit's lamps like its walls
function decalMaterial(LU, tex) {
  const m = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.55, metalness: 0.0, alphaTest: 0.5, envMapIntensity: 0.3 });
  return atmoMat(m, 'unitDecalL', (sh) => {
    sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPd;\n' + SUN_PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPd = (modelMatrix * vec4(position, 1.0)).xyz;\n' + SUN_V('vWPd'))
      .replace('#include <shadowmap_vertex>', SUN_SHADOW_V);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPd;\n' + LIGHT_PARS + SUN_F)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uAmb;')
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
    sh.uniforms.uLP = LU.uLP; sh.uniforms.uLC = LU.uLC; sh.uniforms.uAmb = LU.uAmb; sh.uniforms.uFront = LU.uFront; sh.uniforms.uSide = LU.uSide;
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
  const amb = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const rho = Math.min(0.6, (aF * fc[i] + aW * wc[i] + aF * cc[i]) / A);
    let flux = 0;
    for (const l of out) flux += l.I * l.c[i] * (l.down > 1 ? (2 * Math.PI) / (l.down + 1) : Math.PI * (1 + 3 * (1 - l.down)));
    amb[i] = Math.max(DARK.has(u.kind) ? [0.05, 0.036, 0.027][i] : 0.012, ((flux * rho) / (A * (1 - rho))) * 0.3 / Math.PI);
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
    this.units = units;
    this.statics = statics;
    this.active = [];
    this.dirty = false;
    this.t = 0;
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

  build(u) {
    const k = buildInterior(u, this.art);
    if (!u.mp) u.mp = this.matPool.pop() || (() => { const LU = newLU(); return { LU, solid: surfaceMaterial(LU), metal: metalMaterial(LU), decal: decalMaterial(LU, this.art.tex) }; })();
    packLights(u, k, u.mp.LU);
    u.mp.LU.uFront.value.set(u.F.ix, u.F.iz, u.F.ox * u.F.ix + u.F.oz * u.F.iz, u.uw / 2);
    u.mp.LU.uSide.value.set(u.F.rx, u.F.rz, u.F.ox * u.F.rx + u.F.oz * u.F.rz, u.doorA);
    u.geo = {};
    u.meshes = [];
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
    u.cols = k.cols.map((o) => this.statics.add({ ...o, building: true }));
    u.built = true;
    this.active.push(u);
    this.dirty = true;
  }

  drop(u) {
    for (const o of u.cols || []) this.statics.removeNow(o);
    for (const m of u.meshes || []) { this.scene.remove(m); m.geometry.dispose(); }
    u.meshes = null;
    if (u.mp) { this.matPool.push(u.mp); u.mp = null; }
    u.anim = null;
    u.cols = null; u.geo = null; u.built = false;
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
    if (u.staff && !u.clerk && KINDS[u.kind].staff) return true;
    if (!u.patrons) return true;
    return !!(u.patronQueue && u.patronQueue.length);
  }

  // spawns ONE person per call (clerk first, then the queued patrons)
  spawnPeople(u) {
    if (!G.peds) return;
    if (u.staff && !u.clerk && KINDS[u.kind].staff) {
      const ped = G.peds.spawnStaff(u);
      ped.voice.label = KINDS[u.kind].staff;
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
      if (s) {
        {
          const ped = G.peds.add(new Ped());
          const [x, z] = u.P(s.a, s.d);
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
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.3;
      // drop far units
      for (let i = this.active.length - 1; i >= 0; i--) {
        const u = this.active[i];
        if (Math.hypot(u.center.x - px, u.center.z - pz) > DROP_R) this.drop(u);
      }
      // build the nearest missing ones (one per tick keeps frame times smooth); not while driving fast past them
      let best = null, bd = BUILD_R;
      const fast = P.vehicle && P.vehicle.speed > 12;
      if (fast) { /* keep what is built */ }
      else if (this.active.length < MAX_ACTIVE) {
        for (const u of this.units) {
          if (u.built) continue;
          const d = Math.abs(u.center.x - px) + Math.abs(u.center.z - pz);
          if (d < bd * 1.3) { const e = Math.hypot(u.center.x - px, u.center.z - pz); if (e < bd) { bd = e; best = u; } }
        }
      } else {
        // swap the farthest active for a much nearer candidate
        let far = null, fd = 0;
        for (const u of this.active) { const d = Math.hypot(u.center.x - px, u.center.z - pz); if (d > fd) { fd = d; far = u; } }
        for (const u of this.units) { if (u.built) continue; const d = Math.hypot(u.center.x - px, u.center.z - pz); if (d < bd && d < fd - 20) { bd = d; best = u; } }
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
