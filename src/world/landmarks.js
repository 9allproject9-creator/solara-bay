// City variety: suburban streets of single-family houses (gable roofs, garages, driveways, hedges,
// backyard pools), gas stations (canopy, pumps, price pylon; the store is a regular enterable unit),
// a construction site with a working tower crane and a climbable concrete frame, a stadium, and a
// pier with a lit Ferris wheel. Static parts are merged into a handful of meshes; the crane and the
// wheel animate.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { BT, CURB_H, LOT_HALF, PROM } from './layout.js';
import { GeoAcc, STYLE } from './buildings.js';
import { mulberry32 } from '../core/math.js';

const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };

export class Acc {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  quad(v0, v1, v2, v3, c) {
    const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]], e2 = [v3[0] - v0[0], v3[1] - v0[1], v3[2] - v0[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    for (let k = 0; k < 4; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  tri(v0, v1, v2, c) { this.quad(v0, v1, v2, v2, c); }
  box(x0, y0, z0, x1, y1, z1, c, skip = 0) {
    if (typeof c === 'string') c = rgb(c);
    if (!(skip & 1)) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c);
    if (!(skip & 2)) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c);
    if (!(skip & 4)) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c);
    if (!(skip & 8)) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c);
    if (!(skip & 16)) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c);
    if (!(skip & 32)) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c);
  }
  // oriented beam (square section w) between two points
  beam(a, b, w, c) {
    if (typeof c === 'string') c = rgb(c);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
    const f = [d[0] / L, d[1] / L, d[2] / L];
    let up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const sl = Math.hypot(...s); s = s.map((x) => (x / sl) * w / 2);
    let u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const ul = Math.hypot(...u) || 1; u = u.map((x) => (x / ul) * w / 2);
    const P = (o, sx, uy) => [o[0] + s[0] * sx + u[0] * uy, o[1] + s[1] * sx + u[1] * uy, o[2] + s[2] * sx + u[2] * uy];
    const A = [P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1)], B = [P(b, -1, -1), P(b, 1, -1), P(b, 1, 1), P(b, -1, 1)];
    for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; this.quad(A[k], A[k2], B[k2], B[k], c); }
  }
  cyl(x, z, r, y0, y1, c, seg = 10) {
    if (typeof c === 'string') c = rgb(c);
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], c);
      this.tri([x, y1, z], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], c);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

const PASTEL = ['#f2e8d5', '#e8d5c4', '#d9e4dd', '#f0d6d6', '#e6e0f0', '#f5ebc9', '#dfe8ee', '#f4dccb', '#d7e6d0'];
const ROOFS = ['#b5543a', '#9c4a34', '#5e6670', '#3d3f44', '#c46a45', '#7a6a5a'];
const DOORS = ['#5a3a28', '#2e5a8a', '#a83232', '#2f6b3f', '#f2f2f2', '#1f1f22'];

export class Landmarks {
  constructor(scene, blocks, statics, bdata) {
    this.scene = scene;
    this.statics = statics;
    this.spots = [];
    this.anim = [];
    const S = new Acc(), GL = new Acc(), WATER = new Acc(), METAL = new Acc();
    this.walls = new GeoAcc();
    for (const b of blocks) {
      if (b.type === BT.HOUSES) this.houses(b, S, GL, WATER);
      else if (b.type === BT.GAS) this.gas(b, S, GL, METAL);
      else if (b.type === BT.SITE) this.site(b, S, GL, METAL);
      else if (b.type === BT.STADIUM) this.stadium(b, S, GL);
    }
    this.pier(S, GL);
    const add = (acc, mat, shadow) => {
      if (!acc.p.length) return null;
      const m = new THREE.Mesh(acc.geo(), mat);
      m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
      scene.add(m);
      return m;
    };
    add(S, atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 }), 'lmSolid'), true);
    add(GL, atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'lmGlow'), false);
    add(WATER, atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0.15, emissive: 0x0a3a50, emissiveIntensity: 0.6 }), 'lmWater'), false);
    add(METAL, atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.75 }), 'lmMetal'), true);
    if (!this.walls.empty) {
      const m = new THREE.Mesh(this.walls.toGeometry(), bdata.material);
      m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
      scene.add(m);
    }
  }

  col(x0, z0, x1, z1, y1, y0 = -1) { this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0, maxY: y1, building: true }); }

  // ---------------- suburban houses ----------------
  houses(b, S, GL, WATER) {
    const rnd = mulberry32(b.seed + 77);
    const R = (a, c) => a + (c - a) * rnd();
    const pk = (arr) => arr[Math.floor(rnd() * arr.length)];
    const L = LOT_HALF, y0 = CURB_H;
    const lots = [];
    for (const ac of [-25, 0, 25]) { lots.push({ side: 0, ac }); lots.push({ side: 1, ac }); }
    lots.push({ side: 2, ac: 0 }); lots.push({ side: 3, ac: 0 });
    for (const lot of lots) {
      const F = lot.side === 0 ? { ox: b.cx + L, oz: b.cz - lot.ac, rx: 0, rz: -1, ix: -1, iz: 0 }
        : lot.side === 1 ? { ox: b.cx - L, oz: b.cz + lot.ac, rx: 0, rz: 1, ix: 1, iz: 0 }
          : lot.side === 2 ? { ox: b.cx + lot.ac, oz: b.cz + L, rx: 1, rz: 0, ix: 0, iz: -1 }
            : { ox: b.cx + lot.ac, oz: b.cz - L, rx: -1, rz: 0, ix: 0, iz: 1 };
      const P = (a, d) => [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d];
      const AB = (a0, a1, d0, d1) => { const p = P(a0, d0), q = P(a1, d1); return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
      const box = (acc, a0, a1, d0, d1, ya, yb, c) => { const r = AB(a0, a1, d0, d1); acc.box(r[0], y0 + ya, r[1], r[2], y0 + yb, r[3], c); return r; };
      const front = lot.side >= 2 ? 22 : 24;
      const hw = R(9, 12), hd = R(8, 10.5), sb = R(4.5, 6.5), ha = R(-2, 2);
      const two = rnd() < 0.4, wallH = two ? 6.1 : 3.2;
      const wallCol = new THREE.Color(pk(PASTEL)), roofCol = rgb(pk(ROOFS));
      const garLeft = rnd() < 0.5;
      // body walls (facade shader with house windows), garage
      const r = AB(ha - hw / 2, ha + hw / 2, sb, sb + hd);
      this.walls.box(r[0], r[1], r[2], r[3], y0, y0 + wallH, [rnd(), STYLE.HOUSE, 2.95, 2.6], wallCol, new THREE.Color('#2b4a5e'), wallCol, { vBase: y0, noTop: true });
      this.col(r[0], r[1], r[2], r[3], y0 + wallH + 1);
      const ga0 = garLeft ? ha - hw / 2 - 4.2 : ha + hw / 2, ga1 = ga0 + 4.2;
      const g = box(S, ga0, ga1, sb + 0.8, sb + 6.8, 0, 3.0, [wallCol.r * 0.95, wallCol.g * 0.95, wallCol.b * 0.95]);
      this.col(g[0], g[1], g[2], g[3], y0 + 3.2);
      box(S, ga0 + 0.3, ga1 - 0.3, sb + 0.78, sb + 0.8, 0.05, 2.5, '#e9e6df'); // garage door
      for (let y = 0.45; y < 2.5; y += 0.5) box(S, ga0 + 0.3, ga1 - 0.3, sb + 0.775, sb + 0.78, y, y + 0.03, '#c9c5bb');
      box(S, ga0 - 0.1, ga1 + 0.1, sb + 0.7, sb + 6.9, 3.0, 3.15, roofCol);
      // gable roof, ridge parallel to the street
      const ov = 0.45, ra0 = ha - hw / 2 - ov, ra1 = ha + hw / 2 + ov, rd0 = sb - ov, rd1 = sb + hd + ov, rdm = sb + hd / 2;
      const yE = y0 + wallH, yR = yE + hd * 0.32;
      const p = (a, d, y) => { const q = P(a, d); return [q[0], y, q[1]]; };
      const rc = [roofCol[0] * 0.9, roofCol[1] * 0.9, roofCol[2] * 0.9];
      S.quad(p(ra0, rd0, yE - 0.15), p(ra1, rd0, yE - 0.15), p(ra1, rdm, yR), p(ra0, rdm, yR), roofCol);
      S.quad(p(ra1, rd1, yE - 0.15), p(ra0, rd1, yE - 0.15), p(ra0, rdm, yR), p(ra1, rdm, yR), rc);
      S.quad(p(ra1, rd0, yE - 0.15), p(ra0, rd0, yE - 0.15), p(ra0, rd0, yE - 0.27), p(ra1, rd0, yE - 0.27), [0.2, 0.18, 0.16]);
      const wc = [wallCol.r, wallCol.g, wallCol.b];
      for (const [aa, s] of [[ha - hw / 2, -1], [ha + hw / 2, 1]]) {
        const t0 = p(aa, sb, yE), t1 = p(aa, sb + hd, yE), t2 = p(aa, rdm, yR - 0.05);
        if ((s > 0) === (lot.side === 0 || lot.side === 3)) S.tri(t0, t1, t2, wc); else S.tri(t1, t0, t2, wc);
        if ((s > 0) === (lot.side === 0 || lot.side === 3)) S.tri(t1, t0, t2, wc); else S.tri(t0, t1, t2, wc);
      }
      // front door + porch light, walkway, driveway
      const da = garLeft ? ha + hw / 4 : ha - hw / 4;
      box(S, da - 0.5, da + 0.5, sb - 0.04, sb, 0, 2.15, pk(DOORS));
      box(S, da - 0.9, da + 0.9, sb - 1.4, sb, 0, 0.12, '#bdb8ae');
      box(GL, da + 0.65, da + 0.75, sb - 0.06, sb - 0.04, 2.0, 2.2, '#ffd9a0');
      box(S, da - 0.6, da + 0.6, 0, sb - 1.4, 0.0, 0.03, '#b9b4aa');
      box(S, ga0 + 0.2, ga1 - 0.2, 0, sb + 0.8, 0.0, 0.035, '#8f8b84');
      // mailbox, hedges along the lot sides, a front-yard tree
      box(S, ga1 + 0.5, ga1 + 0.6, 0.4, 0.5, 0, 1.0, '#3a3d42');
      box(S, ga1 + 0.4, ga1 + 0.7, 0.3, 0.6, 1.0, 1.25, pk(['#2e5a8a', '#a83232', '#1f1f22']));
      const hedge = rnd() < 0.6;
      for (const ae of [-front / 2 + 0.3, front / 2 - 0.3]) box(S, ae - 0.3, ae + 0.3, 0.6, 17, 0, hedge ? 0.95 : 1.05, hedge ? '#2f5a2a' : '#f2f2ee');
      const ta = garLeft ? ha + hw / 2 + 2.5 : ha - hw / 2 - 2.5;
      if (Math.abs(ta) < front / 2 - 1.5) {
        const [tx, tz] = P(ta, sb * 0.5);
        S.cyl(tx, tz, 0.16, y0, y0 + 2.4, '#5a4030', 6);
        S.cyl(tx, tz, 1.3, y0 + 2.0, y0 + 3.4, '#2f6b3f', 8);
        S.cyl(tx, tz, 0.9, y0 + 3.4, y0 + 4.2, '#3c8a50', 8);
      }
      // backyard pool with coping
      if (rnd() < 0.55 && 17 - (sb + hd) > 5) {
        const pd0 = sb + hd + 1.2, pd1 = Math.min(17, pd0 + 4), pa0 = ha - 3, pa1 = ha + 3;
        box(S, pa0 - 0.35, pa1 + 0.35, pd0 - 0.35, pd1 + 0.35, 0, 0.06, '#f0eee8');
        const w = AB(pa0, pa1, pd0, pd1);
        WATER.quad([w[0], y0 + 0.07, w[3]], [w[2], y0 + 0.07, w[3]], [w[2], y0 + 0.07, w[1]], [w[0], y0 + 0.07, w[1]], rgb('#2aa5d8'));
        for (const s of [-1, 1]) box(S, ha + s * 1.4 - 0.35, ha + s * 1.4 + 0.35, pd0 - 1.1, pd0 - 0.4, 0, 0.35, '#f2f2f2');
      }
      // parked car on the driveway
      const [cx, cz] = P((ga0 + ga1) / 2, sb - 2.2);
      this.spots.push({ x: cx, z: cz, heading: Math.atan2(-F.ix, -F.iz), block: b });
    }
  }

  // ---------------- gas station ----------------
  gas(b, S, GL, METAL) {
    const f = b.gas.face;
    const out = f === 'W' ? [-1, 0] : f === 'E' ? [1, 0] : f === 'S' ? [0, 1] : [0, -1];
    const side = [-out[1], out[0]];
    const y0 = CURB_H;
    const cx = b.cx + out[0] * 10, cz = b.cz + out[1] * 10;
    const W = (u, v) => [cx + side[0] * u + out[0] * v, cz + side[1] * u + out[1] * v];
    const B = (acc, u0, u1, v0, v1, ya, yb, c, collide = false) => {
      const p = W(u0, v0), q = W(u1, v1);
      const r = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
      acc.box(r[0], y0 + ya, r[1], r[2], y0 + yb, r[3], c);
      if (collide) this.col(r[0], r[1], r[2], r[3], y0 + yb);
    };
    // canopy
    B(S, -14, 14, -8, 8, 5.4, 6.0, '#f2f2ee');
    B(S, -14.05, 14.05, -8.05, 8.05, 5.75, 6.25, '#c8261e');
    for (const u of [-9, 0, 9]) for (const v of [-4.5, 4.5]) B(S, u - 0.25, u + 0.25, v - 0.25, v + 0.25, 0, 5.4, '#d9d9d6', true);
    for (let u = -12; u <= 12; u += 4) for (const v of [-5, 0, 5]) B(GL, u - 0.9, u + 0.9, v - 0.5, v + 0.5, 5.36, 5.39, '#f4f8ff');
    // pump islands
    for (const u of [-6, 6]) for (const v of [-4.5, 4.5]) {
      B(S, u - 3, u + 3, v - 0.6, v + 0.6, 0, 0.18, '#bdb8ae', true);
      for (const du of [-1.6, 1.6]) {
        B(S, u + du - 0.35, u + du + 0.35, v - 0.3, v + 0.3, 0.18, 1.85, '#ececea', true);
        B(S, u + du - 0.36, u + du + 0.36, v - 0.31, v + 0.31, 1.45, 1.85, '#c8261e');
        B(GL, u + du - 0.2, u + du + 0.2, v - 0.32, v - 0.31, 1.1, 1.35, '#7ad3ff');
        B(GL, u + du - 0.2, u + du + 0.2, v + 0.31, v + 0.32, 1.1, 1.35, '#7ad3ff');
      }
      for (const dv of [-2.6, 2.6]) { const [px, pz] = W(u, v + dv); this.spots.push({ x: px, z: pz, heading: Math.atan2(side[0], side[1]), block: b }); }
    }
    // price pylon at the road
    const [sx, sz] = W(-16, 15);
    S.box(sx - 0.25, y0, sz - 0.25, sx + 0.25, y0 + 6, sz + 0.25, '#3a3d42');
    S.box(sx - 1.6, y0 + 6, sz - 0.3, sx + 1.6, y0 + 9.5, sz + 0.3, '#c8261e');
    GL.box(sx - 1.4, y0 + 6.3, sz - 0.31, sx + 1.4, y0 + 7.4, sz + 0.31, '#ffd23f');
    GL.box(sx - 1.4, y0 + 7.7, sz - 0.31, sx + 1.4, y0 + 8.4, sz + 0.31, '#7dff6e');
    GL.box(sx - 1.4, y0 + 8.7, sz - 0.31, sx + 1.4, y0 + 9.3, sz + 0.31, '#ffffff');
    this.col(sx - 0.3, sz - 0.3, sx + 0.3, sz + 0.3, y0 + 6);
    // air pump + bins
    B(S, 13, 13.6, -10, -9.4, 0, 1.3, '#2d7ac9', true);
    B(S, -13, -12.4, 10, 10.6, 0, 1.0, '#2f6b3f', true);
  }

  // ---------------- construction site ----------------
  site(b, S, GL, METAL) {
    const y0 = CURB_H, L = LOT_HALF, cx = b.cx, cz = b.cz;
    // hoarding with a gate gap, warning stripe
    for (const s of [-1, 1]) {
      S.box(cx - L, y0, cz + s * L - 0.1, cx + L, y0 + 2.4, cz + s * L + 0.1, '#c9b38a');
      S.box(cx - L, y0 + 1.9, cz + s * L - 0.11, cx + L, y0 + 2.2, cz + s * L + 0.11, '#d6411e');
      this.col(cx - L, cz + s * L - 0.1, cx + L, cz + s * L + 0.1, y0 + 2.4);
    }
    for (const s of [-1, 1]) for (const [z0, z1] of [[-L, -5], [5, L]]) {
      S.box(cx + s * L - 0.1, y0, cz + z0, cx + s * L + 0.1, y0 + 2.4, cz + z1, '#c9b38a');
      S.box(cx + s * L - 0.11, y0 + 1.9, cz + z0, cx + s * L + 0.11, y0 + 2.2, cz + z1, '#d6411e');
      this.col(cx + s * L - 0.1, cz + z0, cx + s * L + 0.1, cz + z1, y0 + 2.4);
    }
    // concrete frame: 7 levels, columns, slabs (walkable), stairs up the east side
    const fx0 = cx - 18, fx1 = cx + 10, fz0 = cz - 12, fz1 = cz + 10, FH = 3.6, NF = 7;
    const conc = '#9a9690';
    for (let l = 1; l <= NF; l++) {
      const y = y0 + l * FH;
      if (l < NF) {
        S.box(fx0, y - 0.3, fz0, fx1, y, fz1, conc);
        this.statics.addFloor({ minX: fx0, maxX: fx1, minZ: fz0, maxZ: fz1, y });
      }
      for (let x = fx0; x <= fx1 + 0.01; x += 7) for (let z = fz0; z <= fz1 + 0.01; z += 5.5) {
        if (l === NF && (x + z) % 2) continue;
        S.box(x - 0.25, y - FH, z - 0.25, x + 0.25, y - (l === NF ? FH * 0.4 : 0.3), z + 0.25, conc);
        if (l === NF) for (let r = 0; r < 4; r++) S.box(x - 0.2 + (r % 2) * 0.35, y - FH * 0.4, z - 0.2 + Math.floor(r / 2) * 0.35, x - 0.15 + (r % 2) * 0.35, y - FH * 0.4 + 1.2, z - 0.15 + Math.floor(r / 2) * 0.35, '#5a3a28');
      }
    }
    for (let x = fx0; x <= fx1 + 0.01; x += 7) for (let z = fz0; z <= fz1 + 0.01; z += 5.5) this.col(x - 0.25, z - 0.25, x + 0.25, z + 0.25, y0 + (NF - 1) * FH);
    // switchback scaffold stairs on the east side (each flight: 12 steps of 0.3 m)
    const sx0 = fx1 + 0.4;
    for (let l = 0; l < NF - 1; l++) {
      const base = y0 + l * FH, dir = l % 2 ? -1 : 1, lane = sx0 + (l % 2) * 1.4;
      for (let s = 0; s < 12; s++) {
        const zs = dir > 0 ? fz0 + 1 + s * 0.5 : fz0 + 7 - s * 0.5, y = base + (s + 1) * 0.3;
        S.box(lane, y - 0.08, Math.min(zs, zs + dir * 0.5), lane + 1.3, y, Math.max(zs, zs + dir * 0.5), '#6b6f75');
        this.statics.addFloor({ minX: lane, maxX: lane + 1.3, minZ: Math.min(zs, zs + dir * 0.5), maxZ: Math.max(zs, zs + dir * 0.5), y });
      }
      const ly = base + FH, lz = dir > 0 ? fz0 + 7 : fz0 + 0.0;
      S.box(sx0, ly - 0.08, lz, sx0 + 2.8, ly, lz + 1.0, '#6b6f75');
      this.statics.addFloor({ minX: fx1 - 0.5, maxX: sx0 + 2.8, minZ: lz, maxZ: lz + 1.0, y: ly });
      METAL.beam([sx0 + 2.8, base, fz0 + 0.5], [sx0 + 2.8, base + FH + 1.1, fz0 + 0.5], 0.08, '#d6a01e');
      METAL.beam([sx0 + 2.8, base, fz0 + 8], [sx0 + 2.8, base + FH + 1.1, fz0 + 8], 0.08, '#d6a01e');
    }
    // props: containers, porta-potties, sand pile
    S.box(cx + 18, y0, cz + 20, cx + 30, y0 + 2.6, cz + 22.4, '#2d6a8a'); this.col(cx + 18, cz + 20, cx + 30, cz + 22.4, y0 + 2.6);
    S.box(cx + 18, y0, cz + 23, cx + 24, y0 + 2.6, cz + 25.4, '#b5543a'); this.col(cx + 18, cz + 23, cx + 24, cz + 25.4, y0 + 2.6);
    for (let k = 0; k < 3; k++) { S.box(cx - 30 + k * 1.4, y0, cz + 28, cx - 28.9 + k * 1.4, y0 + 2.3, cz + 29.2, '#2d7ac9'); this.col(cx - 30 + k * 1.4, cz + 28, cx - 28.9 + k * 1.4, cz + 29.2, y0 + 2.3); }
    S.cyl(cx + 22, cz - 24, 3.2, y0, y0 + 0.4, '#b89a6a', 12); S.cyl(cx + 22, cz - 24, 2.2, y0 + 0.4, y0 + 1.6, '#b89a6a', 12);
    // tower crane: lattice mast + slewing jib (animated)
    const mx = cx + 22, mz = cz - 6, H = 58;
    const yb = y0;
    for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]) METAL.beam([mx + ox, yb, mz + oz], [mx + ox, yb + H, mz + oz], 0.16, '#e0b21f');
    for (let y = 0; y < H; y += 2.4) {
      const c = '#e0b21f', a = yb + y, bb = yb + y + 2.4;
      METAL.beam([mx - 0.9, a, mz - 0.9], [mx + 0.9, bb, mz - 0.9], 0.06, c);
      METAL.beam([mx + 0.9, a, mz + 0.9], [mx - 0.9, bb, mz + 0.9], 0.06, c);
      METAL.beam([mx - 0.9, a, mz + 0.9], [mx - 0.9, bb, mz - 0.9], 0.06, c);
      METAL.beam([mx + 0.9, a, mz - 0.9], [mx + 0.9, bb, mz + 0.9], 0.06, c);
    }
    S.box(mx - 2.2, yb, mz - 2.2, mx + 2.2, yb + 1.0, mz + 2.2, '#8a8680');
    this.col(mx - 2.2, mz - 2.2, mx + 2.2, mz + 2.2, yb + H);
    const top = new Acc(), topGlow = new Acc();
    const cj = '#e0b21f';
    for (const [y, z] of [[0, -0.8], [0, 0.8], [1.6, 0]]) top.beam([-14, y, z], [44, y, z], 0.14, cj);
    for (let x = -14; x < 44; x += 2.5) {
      top.beam([x, 0, -0.8], [x + 2.5, 1.6, 0], 0.05, cj); top.beam([x, 0, 0.8], [x + 2.5, 1.6, 0], 0.05, cj);
      top.beam([x, 0, -0.8], [x, 0, 0.8], 0.05, cj);
    }
    top.beam([0, 1.6, 0], [0, 8, 0], 0.3, cj);
    top.beam([0, 8, 0], [42, 1.6, 0], 0.05, '#555'); top.beam([0, 8, 0], [-13, 1.6, 0], 0.05, '#555');
    top.box(-14, -1.6, -1.2, -9, 1.0, 1.2, '#7a7670');
    top.box(1.2, -2.6, -1.3, 3.6, -0.2, 1.3, '#e9e6df');
    topGlow.box(3.6, -2.2, -1.0, 3.62, -0.8, 1.0, '#bfe3ff');
    topGlow.box(-0.2, 8.0, -0.2, 0.2, 8.4, 0.2, '#ff2a2a');
    topGlow.box(43.6, 1.6, -0.2, 44.0, 2.0, 0.2, '#ff2a2a');
    const crane = new THREE.Group();
    crane.position.set(mx, yb + H, mz);
    const mMetal = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6 }), 'lmMetal');
    const jib = new THREE.Mesh(top.geo(), mMetal); jib.castShadow = true;
    const jg = new THREE.Mesh(topGlow.geo(), atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'lmGlow'));
    crane.add(jib); crane.add(jg);
    // trolley + hook + a bundle of steel beams
    const hook = new THREE.Group();
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1, 0.05).translate(0, -0.5, 0), atmoMat(new THREE.MeshStandardMaterial({ color: 0x222222 })));
    const load = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 0.9), atmoMat(new THREE.MeshStandardMaterial({ color: 0x8a3b2b, roughness: 0.6, metalness: 0.4 })));
    load.castShadow = true;
    hook.add(cable); hook.add(load);
    crane.add(hook);
    this.scene.add(crane);
    this.anim.push({ type: 'crane', crane, hook, cable, load, t: 0, H });
  }

  // ---------------- stadium ----------------
  stadium(b, S, GL) {
    const y0 = CURB_H, cx = b.cx, cz = b.cz;
    const N = 56, rx = 35, rz = 31, fx = 21, fz = 15;
    const E = (t, sx, sz) => [cx + Math.cos(t) * sx, cz + Math.sin(t) * sz];
    // field
    for (let k = 0; k < N; k++) {
      const t0 = (k / N) * Math.PI * 2, t1 = ((k + 1) / N) * Math.PI * 2;
      const a = E(t0, fx, fz), c = E(t1, fx, fz);
      S.tri([cx, y0 + 0.05, cz], [c[0], y0 + 0.05, c[1]], [a[0], y0 + 0.05, a[1]], rgb('#2f7a2c'));
    }
    for (let x = -18; x < 18; x += 3) S.box(cx + x, y0 + 0.051, cz - 12, cx + x + 1.5, y0 + 0.055, cz + 12, '#3a8a34');
    for (const [x0, z0, x1, z1] of [[-18, -12, 18, -11.85], [-18, 11.85, 18, 12], [-18, -12, -17.85, 12], [17.85, -12, 18, 12], [-0.08, -12, 0.08, 12]]) S.box(cx + x0, y0 + 0.056, cz + z0, cx + x1, y0 + 0.06, cz + z1, '#f2f2f2');
    // tiered stands (tread + riser), team-colour sectors
    const tiers = 9, team = ['#c8261e', '#f2f2f2', '#2d7ac9'];
    for (let r = 0; r < tiers; r++) {
      const k0 = r / tiers, k1 = (r + 1) / tiers;
      const sx0 = fx + (rx - fx) * k0, sz0 = fz + (rz - fz) * k0, sx1 = fx + (rx - fx) * k1, sz1 = fz + (rz - fz) * k1;
      const ya = y0 + 0.8 + r * 1.7, yb = ya + 1.7;
      for (let k = 0; k < N; k++) {
        const t0 = (k / N) * Math.PI * 2, t1 = ((k + 1) / N) * Math.PI * 2;
        const a0 = E(t0, sx0, sz0), a1 = E(t1, sx0, sz0), b0 = E(t0, sx1, sz1), b1 = E(t1, sx1, sz1);
        const col = rgb(team[Math.floor(k / (N / 6)) % 3]);
        const dim = [col[0] * 0.75, col[1] * 0.75, col[2] * 0.75];
        S.quad([a0[0], ya, a0[1]], [a1[0], ya, a1[1]], [a1[0], yb, a1[1]], [a0[0], yb, a0[1]], dim);
        S.quad([a0[0], yb, a0[1]], [a1[0], yb, a1[1]], [b1[0], yb, b1[1]], [b0[0], yb, b0[1]], col);
      }
    }
    // outer wall with fins, roof ring over the long sides
    const yT = y0 + 0.8 + tiers * 1.7;
    for (let k = 0; k < N; k++) {
      const t0 = (k / N) * Math.PI * 2, t1 = ((k + 1) / N) * Math.PI * 2;
      const a = E(t0, rx + 0.4, rz + 0.4), c = E(t1, rx + 0.4, rz + 0.4);
      S.quad([c[0], y0, c[1]], [a[0], y0, a[1]], [a[0], yT + 1.2, a[1]], [c[0], yT + 1.2, c[1]], rgb(k % 2 ? '#d9d4cc' : '#c9c3b9'));
      const i0 = E(t0, rx * 0.86, rz * 0.86), i1 = E(t1, rx * 0.86, rz * 0.86);
      S.quad([i0[0], yT + 4.5, i0[1]], [i1[0], yT + 4.5, i1[1]], [c[0], yT + 3.5, c[1]], [a[0], yT + 3.5, a[1]], rgb('#e9e6df'));
      S.quad([i1[0], yT + 4.45, i1[1]], [i0[0], yT + 4.45, i0[1]], [a[0], yT + 3.45, a[1]], [c[0], yT + 3.45, c[1]], rgb('#8a8680'));
      if (k % 7 === 0) S.beam([a[0], yT + 1.2, a[1]], [a[0], yT + 3.6, a[1]], 0.3, '#8a8680');
      // collision ring
      this.col(Math.min(a[0], c[0]) - 0.3, Math.min(a[1], c[1]) - 0.3, Math.max(a[0], c[0]) + 0.3, Math.max(a[1], c[1]) + 0.3, yT + 1.2);
    }
    // floodlight masts
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = cx + sx * 34, z = cz + sz * 34;
      S.cyl(x, z, 0.35, y0, y0 + 34, '#9aa0a6', 8);
      S.box(x - 2.2, y0 + 33, z - 0.4, x + 2.2, y0 + 36, z + 0.4, '#3a3d42');
      GL.box(x - 2.0, y0 + 33.2, z - 0.42 * sz, x + 2.0, y0 + 35.8, z - 0.41 * sz, '#f4f8ff');
      this.col(x - 0.4, z - 0.4, x + 0.4, z + 0.4, y0 + 34);
    }
  }

  // ---------------- pier with a Ferris wheel ----------------
  pier(S, GL) {
    const x0 = 115.2, x1 = 126.8, zA = PROM, zB = 828, y = 2.4, xc = (x0 + x1) / 2;
    // access stairs from the promenade
    for (let s = 0; s < 8; s++) {
      const ys = CURB_H + (s + 1) * 0.28, za = zA - 4 + s * 0.5;
      S.box(x0, ys - 0.28, za, x1, ys, za + 0.5, '#7a6048');
      this.statics.addFloor({ minX: x0, maxX: x1, minZ: za, maxZ: za + 0.5, y: ys });
    }
    // deck planks + piles + railings + lamps
    for (let z = zA; z < zB; z += 1.0) S.box(x0, y - 0.25, z, x1, y, z + 0.96, (Math.floor(z) % 3) ? [0.42, 0.31, 0.21] : [0.48, 0.36, 0.24]);
    this.statics.addFloor({ minX: x0, maxX: x1, minZ: zA, maxZ: zB, y });
    for (let z = zA + 3; z < zB; z += 6) for (const x of [x0 + 0.4, x1 - 0.4]) S.cyl(x, z, 0.3, -9, y - 0.25, '#4a3a2c', 8);
    for (const x of [x0, x1 - 0.12]) {
      S.box(x, y, zA, x + 0.12, y + 1.05, zB, '#e9e6df');
      this.statics.add({ kind: 'box', minX: x, maxX: x + 0.12, minZ: zA, maxZ: zB, minY: y - 0.3, maxY: y + 1.05, building: true });
    }
    S.box(x0, y, zB - 0.12, x1, y + 1.05, zB, '#e9e6df');
    this.statics.add({ kind: 'box', minX: x0, maxX: x1, minZ: zB - 0.12, maxZ: zB, minY: y - 0.3, maxY: y + 1.05, building: true });
    for (let z = zA + 10; z < zB - 4; z += 14) for (const x of [x0 + 0.3, x1 - 0.3]) {
      S.cyl(x, z, 0.08, y, y + 4.2, '#2a2b2e', 6);
      GL.box(x - 0.18, y + 4.2, z - 0.18, x + 0.18, y + 4.5, z + 0.18, '#ffe1a6');
    }
    // kiosks
    const kc = ['#c8261e', '#2d7ac9', '#2f9a59', '#f2b705'];
    for (let k = 0; k < 4; k++) {
      const z = zA + 16 + k * 13, x = k % 2 ? x1 - 2.6 : x0 + 0.4;
      S.box(x, y, z, x + 2.2, y + 2.6, z + 3, '#f2efe6');
      S.box(x - 0.2, y + 2.6, z - 0.2, x + 2.4, y + 2.8, z + 3.2, kc[k]);
      this.statics.add({ kind: 'box', minX: x, maxX: x + 2.2, minZ: z, maxZ: z + 3, minY: y - 0.3, maxY: y + 2.6, building: true });
    }
    // Ferris wheel (axis along x, faces the shore)
    const hz = zB - 22, hy = y + 25, R = 20;
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      S.beam([xc + e * 5.2, y, hz + s * 2.4], [xc, hy, hz + s * 1.5], 0.6, '#e9e6df');
      this.statics.add({ kind: 'box', minX: xc + e * 5.2 - 0.5, maxX: xc + e * 5.2 + 0.5, minZ: hz + s * 2.4 - 0.5, maxZ: hz + s * 2.4 + 0.5, minY: y - 0.3, maxY: y + 8, building: true });
    }
    const wheel = new Acc(), wglow = new Acc();
    const seg = 48;
    for (const s of [-1.1, 1.1]) {
      for (let k = 0; k < seg; k++) {
        const t0 = (k / seg) * Math.PI * 2, t1 = ((k + 1) / seg) * Math.PI * 2;
        wheel.beam([Math.cos(t0) * R, Math.sin(t0) * R, s], [Math.cos(t1) * R, Math.sin(t1) * R, s], 0.35, '#f2f2f2');
        const lr = R + 0.35;
        wglow.box(Math.cos(t0) * lr - 0.24, Math.sin(t0) * lr - 0.24, s - 0.24, Math.cos(t0) * lr + 0.24, Math.sin(t0) * lr + 0.24, s + 0.24, ['#ff4fd8', '#4fe0ff', '#ffe14f'][k % 3]);
      }
      for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        wheel.beam([0, 0, s], [Math.cos(t) * R, Math.sin(t) * R, s], 0.12, '#d9d9d6');
        if (k % 2 === 0) wglow.beam([Math.cos(t) * 2, Math.sin(t) * 2, s * 1.08], [Math.cos(t) * (R - 0.4), Math.sin(t) * (R - 0.4), s * 1.08], 0.07, k % 4 ? '#ff7ae0' : '#7ae8ff');
      }
    }
    wheel.beam([0, 0, -2.2], [0, 0, 2.2], 1.0, '#9aa0a6');
    const wg = new THREE.Group();
    wg.position.set(xc, hy, hz);
    const wm = new THREE.Mesh(wheel.geo(), atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 }), 'lmMetal'));
    wm.castShadow = true;
    const wl = new THREE.Mesh(wglow.geo(), atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'lmGlow'));
    wg.add(wm); wg.add(wl);
    this.scene.add(wg);
    // gondolas (stay level while the wheel turns)
    const gond = [];
    const gGeo = new Acc();
    gGeo.box(-1.0, -2.2, -0.9, 1.0, -0.4, 0.9, '#f2f2ee');
    gGeo.box(-1.1, -0.4, -1.0, 1.1, -0.2, 1.0, '#c8261e');
    gGeo.beam([0, -0.2, 0], [0, 0.4, 0], 0.08, '#555');
    const gMesh = new THREE.InstancedMesh(gGeo.geo(), atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 'lmSolid'), 16);
    gMesh.castShadow = true; gMesh.frustumCulled = false;
    this.scene.add(gMesh);
    for (let k = 0; k < 16; k++) gond.push((k / 16) * Math.PI * 2);
    this.anim.push({ type: 'wheel', wg, gMesh, gond, R, x: xc, y: hy, z: hz, t: 0 });
  }

  update(dt) {
    const m = _m, p = _p, q = _q, s = _s;
    for (const a of this.anim) {
      a.t += dt;
      if (a.type === 'crane') {
        a.crane.rotation.y = Math.sin(a.t * 0.045) * 2.2;
        const tx = 22 + Math.sin(a.t * 0.11) * 16;
        const drop = 18 + Math.sin(a.t * 0.07) * 14;
        a.hook.position.set(tx, -0.2, 0);
        a.cable.scale.set(1, drop, 1);
        a.load.position.set(0, -drop - 0.3, 0);
      } else if (a.type === 'wheel') {
        a.wg.rotation.z = a.t * 0.06;
        for (let k = 0; k < a.gond.length; k++) {
          const t = a.gond[k] + a.t * 0.06;
          p.set(a.x + Math.cos(t) * a.R, a.y + Math.sin(t) * a.R, a.z);
          m.compose(p, q, s);
          a.gMesh.setMatrixAt(k, m);
        }
        a.gMesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
