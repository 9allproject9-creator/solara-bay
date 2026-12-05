// Palm Cove's square: the Campanario, a white Spanish-revival bell tower standing in a round tiled fountain. A stone
// island carries the tower: a stucco shaft with corner pilasters, arched windows and a clock on each face, an open
// belfry with a bronze bell behind balustrades, and a terracotta pyramid roof with urns at its corners and a weather
// vane on top. Twelve jets arch in from the basin's rim to land round the island. At night the tower is washed with
// warm light from the water, the belfry glows gold, the clock faces are lit, and lights under the water ring the rim
// (the water and jets: world/fountain.js). It stands 34 m high, a landmark from the city across the channel. A ring
// of benches and palms (props.js) stands round it.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { ATMO } from '../engine/shaderlib.js';
import { CURB_H } from './layout.js';
import { Acc, structMaterial } from './bridges.js';
import { waterMaterial, jetMaterial } from './fountain.js';

const RO = 12, RIN = 11.4, RIM_H = 0.55, WATER = 0.4;   // the basin: outer / inner radius, rim and water heights
const ISL = 4.4, ISL_H = 0.7;                            // the stone island (half size, height over the plaza)
const HS = 3.0, SHAFT = 20, BEL0 = SHAFT + 0.35, BEL1 = 26.5, ROOF0 = 26.9, ROOF1 = 32.2;
const JETS = 12, LAND = 6.6, PEAK = 2.7;
const TAU = Math.PI * 2;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const STUCCO = rgb('#f3eee3'), PILA = rgb('#e6dccb'), STONE = rgb('#d6cab6'), STONE_D = rgb('#b9ab95');
const TILE_B = rgb('#2f6fa8'), TILE_W = rgb('#eef1f2'), TILE_Y = rgb('#e2b23c'), ROOF = rgb('#b9573a'), ROOF_D = rgb('#9a4630');
const BRONZE = rgb('#8a6a3a'), IRON = rgb('#2b2b2e'), DARK = rgb('#1d2228'), CLOCK = rgb('#f4ecd6');
const NOGLOW = [0, 0, 0, 0];
const warm = (k) => [1.0 * k, 0.78 * k, 0.5 * k, 0];

export class CoveSquare {
  constructor(scene, statics, cx, cz) {
    this.cx = cx; this.cz = cz;
    const y0 = CURB_H, yw = y0 + WATER;
    const S = new Acc();
    // ---- the basin: a low step, a wall in blue and white tiles under a yellow band, a stone coping ----
    const N = 72, ring = (r, y, t) => [cx + Math.cos(t * TAU) * r, y, cz + Math.sin(t * TAU) * r];
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N, tm = (t0 + t1) / 2, out = [Math.cos(tm * TAU), 0, Math.sin(tm * TAU)];
      S.quad(ring(RO + 0.45, y0, t0), ring(RO + 0.45, y0, t1), ring(RO + 0.45, y0 + 0.12, t1), ring(RO + 0.45, y0 + 0.12, t0), out, STONE_D);
      S.quad(ring(RO + 0.45, y0 + 0.12, t0), ring(RO + 0.45, y0 + 0.12, t1), ring(RO, y0 + 0.12, t1), ring(RO, y0 + 0.12, t0), [0, 1, 0], STONE_D);
      S.quad(ring(RO, y0 + 0.12, t0), ring(RO, y0 + 0.12, t1), ring(RO, y0 + 0.36, t1), ring(RO, y0 + 0.36, t0), out, k % 2 ? TILE_B : TILE_W);
      S.quad(ring(RO, y0 + 0.36, t0), ring(RO, y0 + 0.36, t1), ring(RO, y0 + RIM_H - 0.09, t1), ring(RO, y0 + RIM_H - 0.09, t0), out, TILE_Y);
      S.quad(ring(RO + 0.1, y0 + RIM_H - 0.09, t0), ring(RO + 0.1, y0 + RIM_H - 0.09, t1), ring(RO + 0.1, y0 + RIM_H, t1), ring(RO + 0.1, y0 + RIM_H, t0), out, STONE);
      S.quad(ring(RO + 0.1, y0 + RIM_H, t0), ring(RO + 0.1, y0 + RIM_H, t1), ring(RIN - 0.08, y0 + RIM_H, t1), ring(RIN - 0.08, y0 + RIM_H, t0), [0, 1, 0], STONE);
      const inn = [-out[0], 0, -out[2]];
      S.quad(ring(RIN - 0.08, y0 + RIM_H, t0), ring(RIN - 0.08, y0 + RIM_H, t1), ring(RIN - 0.08, yw - 0.6, t1), ring(RIN - 0.08, yw - 0.6, t0), inn, k % 2 ? TILE_W : TILE_B, [0.08, 0.2, 0.28, 0]);
      // the basin floor (tiled blue under the water)
      S.quad(ring(RIN - 0.08, yw - 0.6, t0), ring(RIN - 0.08, yw - 0.6, t1), [cx, yw - 0.6, cz], [cx, yw - 0.6, cz], [0, 1, 0], TILE_B);
    }
    // ---- the island and the tower's foot ----
    S.box(cx - ISL, y0 - 0.2, cz - ISL, cx + ISL, y0 + ISL_H, cz + ISL, STONE, warm(0.05));
    S.box(cx - ISL - 0.12, y0 + ISL_H - 0.12, cz - ISL - 0.12, cx + ISL + 0.12, y0 + ISL_H, cz + ISL + 0.12, STONE_D);
    const yb = y0 + ISL_H;
    S.box(cx - HS - 0.25, yb, cz - HS - 0.25, cx + HS + 0.25, yb + 1.0, cz + HS + 0.25, STONE_D, warm(0.3));
    // ---- the shaft: four stucco faces lit from below (a warm wash fading up), corner pilasters ----
    const Y = (y) => yb + y;
    const faces = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // outward normal of each face
    for (const [nx, nz] of faces) {
      const rx = -nz, rz = nx;   // along the face
      const P = (a, y, d = HS) => [cx + nx * d + rx * a, Y(y), cz + nz * d + rz * a];
      S.quad(P(-HS, 1.0), P(HS, 1.0), P(HS, SHAFT), P(-HS, SHAFT), [nx, 0, nz], STUCCO, null, [warm(0.42), warm(0.42), warm(0.1), warm(0.1)]);
      // arched windows: dark recesses with a stone sill and a round head (stepped), the upper ones lit some nights
      for (const [wy, lit] of [[6.2, 0], [11.4, 1]]) {
        const ww = 0.5, wh = 1.6;
        S.quad(P(-ww, wy, HS + 0.01), P(ww, wy, HS + 0.01), P(ww, wy + wh, HS + 0.01), P(-ww, wy + wh, HS + 0.01), [nx, 0, nz], DARK, lit ? [0.9, 0.62, 0.3, 0] : NOGLOW);
        for (let q = 0; q < 6; q++) {
          const a0 = -ww + (q / 6) * 2 * ww, a1 = -ww + ((q + 1) / 6) * 2 * ww, am = (a0 + a1) / 2;
          const h = Math.sqrt(Math.max(0, ww * ww - am * am));
          S.quad(P(a0, wy + wh, HS + 0.01), P(a1, wy + wh, HS + 0.01), P(a1, wy + wh + h, HS + 0.01), P(a0, wy + wh + h, HS + 0.01), [nx, 0, nz], DARK, lit ? [0.9, 0.62, 0.3, 0] : NOGLOW);
        }
        const s0 = P(-ww - 0.15, wy - 0.12, HS), s1 = P(ww + 0.15, wy, HS + 0.18);
        S.box(Math.min(s0[0], s1[0]), s0[1], Math.min(s0[2], s1[2]), Math.max(s0[0], s1[0]), s1[1], Math.max(s0[2], s1[2]), STONE);
      }
      // the clock: a lit face on a stone ring, twelve marks, the hands at ten past ten
      const cy = 16.7, R = 1.25;
      for (let k = 0; k < 24; k++) {
        const a0 = (k / 24) * TAU, a1 = ((k + 1) / 24) * TAU;
        S.quad(P(0, cy, HS + 0.02), P(Math.cos(a0) * R, cy + Math.sin(a0) * R, HS + 0.02), P(Math.cos(a1) * R, cy + Math.sin(a1) * R, HS + 0.02), P(Math.cos(a1) * R, cy + Math.sin(a1) * R, HS + 0.02), [nx, 0, nz], CLOCK, [1.0, 0.92, 0.75, 0]);
        S.quad(P(Math.cos(a0) * R, cy + Math.sin(a0) * R, HS + 0.06), P(Math.cos(a1) * R, cy + Math.sin(a1) * R, HS + 0.06), P(Math.cos(a1) * (R + 0.22), cy + Math.sin(a1) * (R + 0.22), HS + 0.06), P(Math.cos(a0) * (R + 0.22), cy + Math.sin(a0) * (R + 0.22), HS + 0.06), [nx, 0, nz], STONE);
      }
      for (let m = 0; m < 12; m++) {
        const a = (m / 12) * TAU, c = Math.cos(a), s = Math.sin(a), l0 = R - 0.22, l1 = R - 0.05, w = m % 3 ? 0.03 : 0.06;
        S.quad(P(c * l0 - s * w, cy + s * l0 + c * w, HS + 0.04), P(c * l1 - s * w, cy + s * l1 + c * w, HS + 0.04), P(c * l1 + s * w, cy + s * l1 - c * w, HS + 0.04), P(c * l0 + s * w, cy + s * l0 - c * w, HS + 0.04), [nx, 0, nz], IRON);
      }
      for (const [a, l, w] of [[Math.PI / 2 - (10 / 12) * TAU + 0.0, 0.62, 0.06], [Math.PI / 2 - (2 / 12) * TAU, 0.95, 0.04]]) {
        const c = Math.cos(a), s = Math.sin(a);
        S.quad(P(-s * w, cy + c * w, HS + 0.05), P(c * l - s * w, cy + s * l + c * w, HS + 0.05), P(c * l + s * w, cy + s * l - c * w, HS + 0.05), P(s * w, cy - c * w, HS + 0.05), [nx, 0, nz], IRON);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = cx + sx * HS, z = cz + sz * HS;
      S.box(x - 0.42, Y(1.0), z - 0.42, x + 0.42, Y(SHAFT), z + 0.42, PILA, warm(0.22));
    }
    // string courses
    const band = (y, h, o, col, g = NOGLOW) => S.box(cx - HS - o, Y(y), cz - HS - o, cx + HS + o, Y(y + h), cz + HS + o, col, g);
    band(14.4, 0.32, 0.22, STONE, warm(0.12));
    band(SHAFT - 0.1, 0.45, 0.32, STONE, warm(0.12));
    // ---- the belfry: corner piers, a round arch over each opening, a balustrade, the bell ----
    const PW = 0.85, OPEN = HS - PW, SPRING = 3.4, AR = OPEN;   // (opening half width = arch radius)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = cx + sx * (HS - PW / 2), z = cz + sz * (HS - PW / 2);
      S.box(x - PW / 2, Y(BEL0), z - PW / 2, x + PW / 2, Y(BEL1), z + PW / 2, STUCCO, [0.9, 0.62, 0.3, 0]);
    }
    const yB0 = Y(SHAFT + 0.35), yB1 = Y(BEL1 - 0.6);
    for (const [nx, nz] of faces) {
      const rx = -nz, rz = nx;
      const P = (a, y, d) => [cx + nx * d + rx * a, y, cz + nz * d + rz * a];
      // the arch: slices from the semicircle up to the band over it, front and back faces
      const nq = 10;
      for (let q = 0; q < nq; q++) {
        const a0 = -AR + (q / nq) * 2 * AR, a1 = -AR + ((q + 1) / nq) * 2 * AR, am = (a0 + a1) / 2;
        const ya = yB0 + SPRING + Math.sqrt(Math.max(0, AR * AR - am * am)) * 0.8;
        for (const [d, sgn] of [[HS, 1], [HS - PW, -1]]) {
          S.quad(P(a0, ya, d), P(a1, ya, d), P(a1, yB1, d), P(a0, yB1, d), [nx * sgn, 0, nz * sgn], STUCCO, sgn > 0 ? warm(0.1) : [0.9, 0.62, 0.3, 0]);
        }
        S.quad(P(a0, ya, HS), P(a1, ya, HS), P(a1, ya, HS - PW), P(a0, ya, HS - PW), [0, -1, 0], STUCCO, [0.9, 0.62, 0.3, 0]);
      }
      // the band over the arches and the balustrade at the opening's foot (dark iron rail, stucco base)
      const p0 = P(-AR, yB1, HS), p1 = P(AR, Y(BEL1), HS - PW);
      S.box(Math.min(p0[0], p1[0]), p0[1], Math.min(p0[2], p1[2]), Math.max(p0[0], p1[0]), p1[1], Math.max(p0[2], p1[2]), STUCCO, warm(0.1));
      const q0 = P(-AR, yB0, HS - 0.1), q1 = P(AR, yB0 + 0.35, HS - PW + 0.1);
      S.box(Math.min(q0[0], q1[0]), q0[1], Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), q1[1], Math.max(q0[2], q1[2]), STONE);
      for (let q = 0; q <= 8; q++) {
        const a = -AR + 0.15 + (q / 8) * (2 * AR - 0.3), pc = P(a, yB0 + 0.35, HS - PW / 2);
        S.box(pc[0] - 0.05, pc[1], pc[2] - 0.05, pc[0] + 0.05, pc[1] + 0.6, pc[2] + 0.05, IRON);
      }
      const r0 = P(-AR, yB0 + 0.95, HS - PW / 2 - 0.06), r1 = P(AR, yB0 + 1.03, HS - PW / 2 + 0.06);
      S.box(Math.min(r0[0], r1[0]), r0[1], Math.min(r0[2], r1[2]), Math.max(r0[0], r1[0]), r1[1], Math.max(r0[2], r1[2]), IRON);
    }
    // the belfry floor (lit from the lamp in the bell's yoke) and its ceiling
    S.box(cx - HS + 0.05, yB0 - 0.2, cz - HS + 0.05, cx + HS - 0.05, yB0, cz + HS - 0.05, STONE, [0.7, 0.5, 0.25, 0]);
    S.box(cx - HS + 0.05, yB1, cz - HS + 0.05, cx + HS - 0.05, yB1 + 0.1, cz + HS - 0.05, STUCCO, [1.0, 0.72, 0.38, 0]);
    // the bell on its yoke: a flared bronze shape in rings, a timber beam across, gold at night
    const bellY = yB1 - 0.35;
    S.box(cx - HS + PW, bellY - 0.12, cz - 0.14, cx + HS - PW, bellY + 0.12, cz + 0.14, rgb('#5a3d22'));
    const prof = [[0.16, 0], [0.42, 0.25], [0.55, 0.9], [0.66, 1.35], [0.88, 1.62], [0.92, 1.72]];
    for (let q = 0; q < prof.length - 1; q++) {
      const [ra, da] = prof[q], [rb, db] = prof[q + 1], n = 16;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU, am = (a0 + a1) / 2;
        const p = (r, d, a) => [cx + Math.cos(a) * r, bellY - 0.12 - d, cz + Math.sin(a) * r];
        S.quad(p(ra, da, a0), p(ra, da, a1), p(rb, db, a1), p(rb, db, a0), [Math.cos(am), 0.3, Math.sin(am)], BRONZE, [0.75, 0.52, 0.2, 0]);
      }
    }
    // ---- the cornice, urns at the corners, the tiled pyramid roof, the finial and the weather vane ----
    band(BEL1, 0.4, 0.3, STONE, warm(0.15));
    const yr0 = Y(ROOF0), yr1 = Y(ROOF1);
    S.prism([cx, yr0, cz], [HS + 0.15, HS + 0.15], [cx, yr1, cz], [0.18, 0.18], ROOF, warm(0.08));
    // tile courses: thin darker ridges down the slopes and along the eaves
    for (const [nx, nz] of faces) {
      const rx = -nz, rz = nx;
      for (let q = 1; q < 5; q++) {
        const t = q / 5, h = HS + 0.15 - (HS + 0.15 - 0.18) * t, y = yr0 + (yr1 - yr0) * t;
        const a = [cx + nx * (h + 0.03) - rx * h, y, cz + nz * (h + 0.03) - rz * h], b = [cx + nx * (h + 0.03) + rx * h, y, cz + nz * (h + 0.03) + rz * h];
        S.tube(a, b, 0.08, ROOF_D);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = cx + sx * (HS + 0.05), z = cz + sz * (HS + 0.05), yu = yr0;
      S.cyl(x, z, 0.22, yu, yu + 0.25, STONE, warm(0.1), warm(0.1), 8);
      S.cyl(x, z, 0.34, yu + 0.25, yu + 0.75, STONE, warm(0.1), warm(0.1), 8);
      S.cyl(x, z, 0.14, yu + 0.75, yu + 1.05, STONE, NOGLOW, NOGLOW, 8);
    }
    S.cyl(cx, cz, 0.28, yr1 - 0.1, yr1 + 0.45, STONE, NOGLOW, NOGLOW, 10);
    S.tube([cx, yr1 + 0.4, cz], [cx, yr1 + 2.3, cz], 0.07, IRON);
    S.tube([cx - 0.7, yr1 + 1.9, cz], [cx + 0.7, yr1 + 1.9, cz], 0.05, IRON);
    S.tube([cx, yr1 + 1.9, cz - 0.7], [cx, yr1 + 1.9, cz + 0.7], 0.05, IRON);
    S.box(cx + 0.1, yr1 + 2.05, cz - 0.02, cx + 0.85, yr1 + 2.25, cz + 0.02, IRON);   // the vane
    S.box(cx - 0.75, yr1 + 2.1, cz - 0.1, cx - 0.35, yr1 + 2.2, cz + 0.1, IRON);
    this.top = yr1 + 2.3;
    const sm = new THREE.Mesh(S.geometry(), structMaterial());
    sm.castShadow = true; sm.receiveShadow = true; sm.matrixAutoUpdate = false;
    scene.add(sm);
    // ---- the water (a disc; the island stands through it) and the jets ----
    const wg = new THREE.CircleGeometry(RIN - 0.06, 72).rotateX(-Math.PI / 2).translate(cx, yw, cz);
    this.waterMat = waterMaterial(cx, cz, { jets: JETS, land: LAND, plR: ISL + 0.6, rin: RIN });
    const wm = new THREE.Mesh(wg, this.waterMat);
    wm.receiveShadow = true; wm.matrixAutoUpdate = false;
    scene.add(wm);
    const J = { pos: [], se: [], jet: [], idx: [] };
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS + 1 / 24) * TAU, sx = Math.cos(a) * (RIN - 0.35), sz = Math.sin(a) * (RIN - 0.35), ex = Math.cos(a) * LAND, ez = Math.sin(a) * LAND;
      const n = 22;
      for (let q = 0; q <= n; q++) {
        const u = q / n, base = J.pos.length / 3;
        for (const sd of [-1, 1]) { J.pos.push(cx + sx + (ex - sx) * u, yw + 4 * PEAK * u * (1 - u), cz + sz + (ez - sz) * u); J.se.push(sx, sz, ex, ez); J.jet.push(u, sd, j, PEAK); }
        if (q < n) J.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      }
    }
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute(J.pos, 3));
    jg.setAttribute('aSE', new THREE.Float32BufferAttribute(J.se, 4));
    jg.setAttribute('aJet', new THREE.Float32BufferAttribute(J.jet, 4));
    jg.setIndex(J.idx);
    jg.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, yw + 2, cz), RIN + 2);
    this.jetMat = jetMaterial(cx, yw, cz);
    const jm = new THREE.Mesh(jg, this.jetMat);
    jm.renderOrder = 3;
    scene.add(jm);
    this.meshes = [sm, wm, jm];
    // ---- collision: the basin's low wall all round, the tower ----
    statics.add({ kind: 'cyl', x: cx, z: cz, r: RO + 0.1, minY: y0 - 1, maxY: y0 + RIM_H, building: true });
    statics.add({ kind: 'box', minX: cx - HS - 0.45, maxX: cx + HS + 0.45, minZ: cz - HS - 0.45, maxZ: cz + HS + 0.45, minY: y0 - 1, maxY: this.top, building: true });
  }

  update() {
    this.jetMat.uniforms.uDay.value = 0.25 + 0.75 * Math.max(0, 1 - ATMO.uNight.value * 1.4);
    if (!this.probed && G.probe) { this.probed = true; G.probe.use(this.waterMat, 0.9); }
  }
}
