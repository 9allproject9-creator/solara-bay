// The bridges to Luna Island and Palm Cove. Each deck arches over the channel (layout.js deckHeight: the ground height there,
// so cars, people and lamps simply follow it), on a box girder with a pier pair over each side span, and is held at
// mid-span by stay cables fanning from an A-frame pylon. Lamps line both edges (props.js; the street-light shader
// knows them). At night a light line runs along each deck edge, the cables are lit from their deck anchors, the
// pylon is washed with light and a red aviation light blinks on top: warm gold and cool white on Luna's, coral pink
// and aqua on Palm Cove's.
import * as THREE from 'three';
import { atmoMat, GLSL_LAMPS } from '../engine/shaderlib.js';
import { BRIDGE, BRIDGES, HALF_ROAD, SEA_LEVEL, deckHeight } from './layout.js';
import { roadMaterial } from './ground.js';

const SEG = 4;                       // deck segment length (m)
const WALK = 10.9, HW = BRIDGE.hw;   // walkway outer edge, parapet outer face (from the deck centre line)
const PAR = 0.95, FASCIA = 1.0, GIRD = 2.6;
const LIGHTS = [[1.0, 0.78, 0.45], [0.78, 0.88, 1.0], [1.0, 0.5, 0.62], [0.45, 1.0, 0.88]];   // (per bridge, BRIDGES order)
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const CONC = rgb('#cfccc5'), WALKC = rgb('#b8b4ac'), UNDER = rgb('#8f8c86'), GIRDC = rgb('#a19e97'), STEEL = rgb('#5b6168');
const PYL = rgb('#d9d6cf'), PIER = rgb('#aaa69d'), CABLE = rgb('#e2e5e9'), FOOT = rgb('#86837c');
const NOGLOW = [0, 0, 0, 0];

// vertex-coloured geometry with a night glow per vertex (rgb, a = blinks)
export class Acc {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.glow = []; this.idx = []; }
  // a quad p0..p3 (any winding) facing roughly along hint; per-vertex glows optional
  quad(p0, p1, p2, p3, hint, col, g = NOGLOW, g2 = null) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let ps = [p0, p1, p2, p3], gs = g2 || [g, g, g, g];
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { ps = [p0, p3, p2, p1]; gs = [gs[0], gs[3], gs[2], gs[1]]; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    const base = this.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      this.pos.push(...ps[k]); this.nrm.push(nx / l, ny / l, nz / l); this.col.push(...col); this.glow.push(...gs[k]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // an axis-aligned box
  box(x0, y0, z0, x1, y1, z1, col, g = NOGLOW) {
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], col, g);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, g);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], col, g);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], col, g);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, g);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], col, g);
  }
  // a prism from the bottom rectangle (centre b, half sizes bh = [x, z]) to the top one (t, th); glow per end
  prism(b, bh, t, th, col, gb = NOGLOW, gt = NOGLOW) {
    const B = [[b[0] - bh[0], b[1], b[2] - bh[1]], [b[0] + bh[0], b[1], b[2] - bh[1]], [b[0] + bh[0], b[1], b[2] + bh[1]], [b[0] - bh[0], b[1], b[2] + bh[1]]];
    const T = [[t[0] - th[0], t[1], t[2] - th[1]], [t[0] + th[0], t[1], t[2] - th[1]], [t[0] + th[0], t[1], t[2] + th[1]], [t[0] - th[0], t[1], t[2] + th[1]]];
    const cx = (b[0] + t[0]) / 2, cz = (b[2] + t[2]) / 2;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      const mx = (B[k][0] + B[k2][0] + T[k][0] + T[k2][0]) / 4 - cx, mz = (B[k][2] + B[k2][2] + T[k][2] + T[k2][2]) / 4 - cz;
      this.quad(B[k], B[k2], T[k2], T[k], [mx, 0, mz], col, null, [gb, gb, gt, gt]);
    }
    this.quad(T[0], T[1], T[2], T[3], [0, 1, 0], col, gt);
  }
  // a round column
  cyl(x, z, r, y0, y1, col, gb = NOGLOW, gt = NOGLOW, n = 10) {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (a, y) => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
      this.quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), [Math.cos(am), 0, Math.sin(am)], col, null, [gb, gb, gt, gt]);
    }
  }
  // a thin square tube from a to b (cables), glow fading from a to b
  tube(a, b, w, col, ga = NOGLOW, gb = ga) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
    const f = d.map((v) => v / l);
    const up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const sl = Math.hypot(...s); s = s.map((v) => (v / sl) * w * 0.5);
    let u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const ul = Math.hypot(...u); u = u.map((v) => (v / ul) * w * 0.5);
    const off = (p, a1, a2) => [p[0] + s[0] * a1 + u[0] * a2, p[1] + s[1] * a1 + u[1] * a2, p[2] + s[2] * a1 + u[2] * a2];
    const sides = [[1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1], [-1, 1, 1, 1]];
    for (const [a1, a2, b1, b2] of sides) {
      const hint = [s[0] * (a1 + b1) + u[0] * (a2 + b2), s[1] * (a1 + b1) + u[1] * (a2 + b2), s[2] * (a1 + b1) + u[2] * (a2 + b2)];
      this.quad(off(a, a1, a2), off(a, b1, b2), off(b, b1, b2), off(b, a1, a2), hint, col, null, [ga, ga, gb, gb]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function structMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
  return atmoMat(m, 'bridge', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aGlow;\nvarying vec4 vGlow;\nvarying vec3 vBrWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;\nvBrWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;\nvarying vec4 vGlow;\nvarying vec3 vBrWP;\n' + GLSL_LAMPS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float blink = vGlow.a > 0.5 ? step(0.62, fract(uTime * 0.55)) : 1.0;
        totalEmissiveRadiance += vGlow.rgb * smoothstep(0.05, 0.5, uNight) * blink + diffuseColor.rgb * min(streetLight(vBrWP), vec3(2.0)) * 0.6;`);
  });
}

export class Bridges {
  constructor(scene, statics) {
    this.world = statics;
    const road = { pos: [], nrm: [], idx: [] };
    const S = new Acc();
    BRIDGES.forEach((b, k) => this.build(b, k, LIGHTS[k], road, S));
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(road.pos, 3));
    rg.setAttribute('normal', new THREE.Float32BufferAttribute(road.nrm, 3));
    rg.setIndex(road.idx);
    rg.computeBoundingSphere();
    const rm = new THREE.Mesh(rg, roadMaterial());
    rm.receiveShadow = true; rm.matrixAutoUpdate = false;
    scene.add(rm);
    const sm = new THREE.Mesh(S.geometry(), structMaterial());
    sm.castShadow = true; sm.receiveShadow = true; sm.matrixAutoUpdate = false;
    scene.add(sm);
    this.meshes = [rm, sm];
  }

  build(B, bk, L, road, S) {
    const bx = B.x, z0 = B.zS, z1 = B.zN;
    const n = Math.ceil((z0 - z1) / SEG);
    const Y = (z) => deckHeight(z, bk);
    const gl = (k) => [L[0] * k, L[1] * k, L[2] * k, 0];
    // ---- the deck, segment by segment ----
    for (let k = 0; k < n; k++) {
      const za = z0 - k * SEG, zb = Math.max(z1, z0 - (k + 1) * SEG);
      const ya = Y(za), yb = Y(zb);
      // road surface (the road shader paints the lanes)
      const base = road.pos.length / 3;
      road.pos.push(bx - HALF_ROAD, ya, za, bx + HALF_ROAD, ya, za, bx + HALF_ROAD, yb, zb, bx - HALF_ROAD, yb, zb);
      const sl = (yb - ya) / (za - zb), nl = Math.hypot(sl, 1);
      for (let v = 0; v < 4; v++) road.nrm.push(0, 1 / nl, sl / nl);
      road.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      for (const sd of [-1, 1]) {
        const X = (d) => bx + sd * d;
        // curb, walkway, parapet (inner face, top), fascia with the light line, the slab's underside, girder web
        S.quad([X(HALF_ROAD), ya, za], [X(HALF_ROAD), ya + 0.15, za], [X(HALF_ROAD), yb + 0.15, zb], [X(HALF_ROAD), yb, zb], [-sd, 0, 0], CONC);
        S.quad([X(HALF_ROAD), ya + 0.15, za], [X(WALK), ya + 0.15, za], [X(WALK), yb + 0.15, zb], [X(HALF_ROAD), yb + 0.15, zb], [0, 1, 0], WALKC);
        S.quad([X(WALK), ya + 0.15, za], [X(WALK), ya + PAR, za], [X(WALK), yb + PAR, zb], [X(WALK), yb + 0.15, zb], [-sd, 0, 0], CONC);
        S.quad([X(WALK), ya + PAR, za], [X(HW), ya + PAR, za], [X(HW), yb + PAR, zb], [X(WALK), yb + PAR, zb], [0, 1, 0], CONC);
        S.quad([X(HW), ya - FASCIA, za], [X(HW), ya + PAR, za], [X(HW), yb + PAR, zb], [X(HW), yb - FASCIA, zb], [sd, 0, 0], CONC);
        S.quad([X(HW + 0.03), ya - 0.32, za], [X(HW + 0.03), ya - 0.18, za], [X(HW + 0.03), yb - 0.18, zb], [X(HW + 0.03), yb - 0.32, zb], [sd, 0, 0], CONC, gl(2.4));
        S.quad([X(HW), ya - FASCIA, za], [X(6.5), ya - FASCIA, za], [X(6.5), yb - FASCIA, zb], [X(HW), yb - FASCIA, zb], [0, -1, 0], UNDER);
        S.quad([X(6.5), ya - FASCIA, za], [X(4.5), ya - GIRD, za], [X(4.5), yb - GIRD, zb], [X(6.5), yb - FASCIA, zb], [sd, -1, 0], GIRDC);
        // steel handrail on the parapet, a post every 2 m
        const r0 = HW - 0.32, r1 = HW - 0.18;
        S.quad([X(r0), ya + 1.2, za], [X(r1), ya + 1.2, za], [X(r1), yb + 1.2, zb], [X(r0), yb + 1.2, zb], [0, 1, 0], STEEL);
        S.quad([X(r1), ya + 1.12, za], [X(r1), ya + 1.2, za], [X(r1), yb + 1.2, zb], [X(r1), yb + 1.12, zb], [sd, 0, 0], STEEL);
        S.quad([X(r0), ya + 1.12, za], [X(r0), ya + 1.2, za], [X(r0), yb + 1.2, zb], [X(r0), yb + 1.12, zb], [-sd, 0, 0], STEEL);
        for (const zp of [za - 1, za - 3]) {
          if (zp <= zb) continue;
          const yp = Y(zp), xp = X(HW - 0.25);
          S.box(xp - 0.03, yp + PAR, zp - 0.03, xp + 0.03, yp + 1.12, zp + 0.03, STEEL);
        }
      }
      S.quad([bx - 4.5, ya - GIRD, za], [bx + 4.5, ya - GIRD, za], [bx + 4.5, yb - GIRD, zb], [bx - 4.5, yb - GIRD, zb], [0, -1, 0], GIRDC);
      // the parapets hold cars in; a slab under the road stops bullets and the camera
      if (k % 2 === 0) {
        const zc = Math.max(z1, za - 2 * SEG), y0 = Math.min(ya, Y(zc)), y1 = Math.max(ya, Y(zc));
        for (const sd of [-1, 1]) {
          const xa = bx + sd * WALK, xb = bx + sd * (HW + 1.5);   // thick enough that a fast car cannot slip through
          this.world.add({ kind: 'box', minX: Math.min(xa, xb), maxX: Math.max(xa, xb), minZ: zc, maxZ: za, minY: y0 - FASCIA, maxY: y1 + 1.2, building: true });
        }
        this.world.add({ kind: 'box', minX: bx - HW, maxX: bx + HW, minZ: zc, maxZ: za, minY: y0 - GIRD, maxY: y0 - 0.3, building: true });
      }
    }
    // ---- piers under the side spans ----
    for (const t of [0.2, 0.8]) {
      const zp = z0 - t * B.len, yb = Y(zp) - GIRD;
      for (const sd of [-1, 1]) {
        S.cyl(bx + sd * 3.2, zp, 1.0, SEA_LEVEL - 6, yb - 1.1, PIER, NOGLOW, gl(0.35));
        this.world.add({ kind: 'cyl', x: bx + sd * 3.2, z: zp, r: 1.0, minY: SEA_LEVEL - 6, maxY: yb - 1.1, building: true });
      }
      S.box(bx - 5.6, yb - 1.2, zp - 1.3, bx + 5.6, yb, zp + 1.3, PIER, gl(0.12));
      this.world.add({ kind: 'box', minX: bx - 5.6, maxX: bx + 5.6, minZ: zp - 1.3, maxZ: zp + 1.3, minY: yb - 1.2, maxY: yb, building: true });
    }
    // ---- the A-frame pylon at mid-span ----
    const zc = (z0 + z1) / 2, yd = Y(zc), top = yd + 46;
    const legX = (y) => 16 - ((y - 0.8) / (top - 4 - 0.8)) * (16 - 1.1);   // the legs meet under the head
    for (const sd of [-1, 1]) {
      S.box(bx + sd * 16 - 4.6, SEA_LEVEL - 9, zc - 5, bx + sd * 16 + 4.6, 0.8, zc + 5, FOOT);
      // the leg in three lifts: washed brightest just above the deck, fading up
      const lifts = [[0.8, 0.05], [yd + 1.5, 0.85], [yd + 22, 0.45], [top - 4, 0.22]];
      for (let q = 0; q < lifts.length - 1; q++) {
        const [ya, ga] = lifts[q], [yb, gb] = lifts[q + 1];
        const wa = 1.5 - 0.6 * (ya / top), wb = 1.5 - 0.6 * (yb / top), da = 1.8 - 0.5 * (ya / top), db = 1.8 - 0.5 * (yb / top);
        S.prism([bx + sd * legX(ya), ya, zc], [wa, da], [bx + sd * legX(yb), yb, zc], [wb, db], PYL, gl(ga), gl(gb));
      }
    }
    // the strut under the deck, the head where the cables anchor, the aviation light
    const ys = yd - GIRD - 1.6;
    S.box(bx - legX(ys), ys, zc - 1.5, bx + legX(ys), yd - GIRD, zc + 1.5, PYL, gl(0.08));
    S.prism([bx, top - 5, zc], [1.5, 1.7], [bx, top + 9, zc], [1.2, 1.4], PYL, gl(0.24), gl(0.14));
    S.box(bx - 0.35, top + 9, zc - 0.35, bx + 0.35, top + 9.7, zc + 0.35, rgb('#ff3b30'), [3.2, 0.12, 0.08, 1]);
    // the pylon is solid: its footings, each leg as a stack of boxes round its lean, the strut and the head
    const solid = (x0, y0, z0, x1, y1, z1) => this.world.add({ kind: 'box', minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: y0, maxY: y1, building: true });
    // (3 m slices above the deck, so a slice never reaches in over the walkway at head height)
    const legYs = [0.8];
    for (let y = yd + 1.5; y < top - 4; y += 3) legYs.push(y);
    legYs.push(top - 4);
    for (const sd of [-1, 1]) {
      solid(bx + sd * 16 - 4.6, SEA_LEVEL - 9, zc - 5, bx + sd * 16 + 4.6, 0.8, zc + 5);
      for (let q = 0; q < legYs.length - 1; q++) {
        const xa = legX(legYs[q + 1]) - 1.5, xb = legX(legYs[q]) + 1.5;
        solid(sd > 0 ? bx + xa : bx - xb, legYs[q], zc - 1.8, sd > 0 ? bx + xb : bx - xa, legYs[q + 1], zc + 1.8);
      }
    }
    solid(bx - legX(ys), ys, zc - 1.5, bx + legX(ys), yd - GIRD, zc + 1.5);
    solid(bx - 1.5, top - 5, zc - 1.7, bx + 1.5, top + 9, zc + 1.7);
    // ---- stay cables: 10 a side each way from the head to the deck edges, lit from their anchors ----
    for (const dz of [-1, 1]) for (const sd of [-1, 1]) for (let c = 0; c < 10; c++) {
      const za = zc + dz * (14 + c * 11.2);
      const a = [bx + sd * (HW + 0.45), Y(za) + 0.25, za];
      const h = [bx + sd * 0.75, top - 3.5 + c * 1.15, zc + dz * 0.9];
      S.tube(a, h, 0.17, CABLE, gl(0.5), gl(0.1));
      S.box(a[0] - 0.25, a[1] - 0.45, za - 0.25, a[0] + 0.25, a[1] + 0.1, za + 0.25, STEEL);   // the anchor bracket
    }
  }
}
