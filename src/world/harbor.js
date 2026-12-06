// Round-4 districts: the Solara container port (quay, container yard, animated ship-to-shore cranes,
// warehouses, a moored cargo ship you can board by the gangway), the marina (docks with bobbing yachts),
// Lighthouse Point (rotating beam at night), Solara Sky Tower (elevator to a glass observation deck at 150 m),
// the lake in Sunrise Park and beach life (lifeguard towers, umbrellas, volleyball courts).
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, ATMO } from '../engine/shaderlib.js';
import { Acc } from './landmarks.js';
import { GeoAcc, STYLE } from './buildings.js';
import { BT, CURB_H, PROM, pads, ramps, PORT_Q, SHIP, MARINA, LIGHTHOUSE, TOWER, LAKE, LUNA, COVE, GRIDS, EDGE, BRIDGE, bridgesOn, islandDist, beachHeight } from './layout.js';
import { mulberry32 } from '../core/math.js';

const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const CONT = ['#b8312f', '#2a6db0', '#e0a526', '#2f8f4e', '#d6d6d0', '#7a3f8c', '#d9622b', '#1f4e79', '#8c8c86', '#c0392b', '#16a085', '#6d4c41', '#f2f2ee', '#34495e'];
const CL = 12.19, CW = 2.44, CHT = 2.59; // 40 ft container

// vertex-coloured unlit material that is dim by day and bright at night (windows, floodlights, signs)
function nightGlowMat(key) {
  return atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), key, (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.16 + 1.75 * uNight;');
  });
}
// boats rock gently on the water (instanced meshes only)
function bobMat(key, rough = 0.45) {
  return atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0.15 }), key, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float bph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.23;
          transformed.y += sin(uTime * 1.1 + bph) * 0.11 + transformed.z * sin(uTime * 0.9 + bph * 1.7) * 0.03;
        #endif`);
  });
}
function containerTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#e6e6e6'; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 256; i += 6) {
    const g = x.createLinearGradient(i, 0, i + 6, 0);
    g.addColorStop(0, '#b4b4b4'); g.addColorStop(0.5, '#f7f7f7'); g.addColorStop(1, '#b4b4b4');
    x.fillStyle = g; x.fillRect(i, 4, 6, 56);
  }
  x.fillStyle = '#7d7d7d'; x.fillRect(0, 0, 256, 4); x.fillRect(0, 60, 256, 4); x.fillRect(0, 0, 4, 64); x.fillRect(252, 0, 4, 64);
  x.fillStyle = 'rgba(70,50,40,0.25)';
  for (let k = 0; k < 18; k++) x.fillRect(Math.random() * 256, 40 + Math.random() * 20, 2 + Math.random() * 6, 3 + Math.random() * 8);
  x.fillStyle = '#fafafa'; x.fillRect(196, 9, 44, 9);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 12;
  return t;
}
function nameTexture(text, bg = 'rgba(0,0,0,0)', fg = '#f4f4f0', w = 512, h = 96, font = '800 64px "Big Shoulders Display", sans-serif') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 12;
  return t;
}

// tapered cylinder side (r0 at y0, r1 at y1)
function taper(acc, x, z, r0, r1, y0, y1, c, seg = 16) {
  if (typeof c === 'string') c = rgb(c);
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    acc.quad([x + c1 * r0, y0, z + s1 * r0], [x + c0 * r0, y0, z + s0 * r0], [x + c0 * r1, y1, z + s0 * r1], [x + c1 * r1, y1, z + s1 * r1], c);
  }
}
// flat ring / disc at y (rIn = 0 for a disc); faces up, or down when `down`
function annulus(acc, x, z, rIn, rOut, y, c, seg = 24, down = false) {
  if (typeof c === 'string') c = rgb(c);
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    const p0i = [x + Math.cos(a0) * rIn, y, z + Math.sin(a0) * rIn], p1i = [x + Math.cos(a1) * rIn, y, z + Math.sin(a1) * rIn];
    const p0o = [x + Math.cos(a0) * rOut, y, z + Math.sin(a0) * rOut], p1o = [x + Math.cos(a1) * rOut, y, z + Math.sin(a1) * rOut];
    if (down) acc.quad(p0i, p0o, p1o, p1i, c); else acc.quad(p0i, p1i, p1o, p0o, c);
  }
}
const signMat = (tex) => atmoMat(new THREE.MeshBasicMaterial({ map: tex, transparent: true }), 'hbSign');
// inward-facing cylinder wall (seen from inside)
function innerWall(acc, x, z, r, y0, y1, c, seg = 24) {
  if (typeof c === 'string') c = rgb(c);
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
    acc.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], c);
  }
}

export class Harbor {
  constructor(scene, blocks, statics, bdata) {
    this.scene = scene;
    this.statics = statics;
    this.spots = [];
    this.lifts = [];
    this.cranes = [];
    this.anim = 0;
    this.rnd = mulberry32(4242);
    this.cont = []; // container instances {x,y,z,ry,col}
    this.boats = [[], [], []];
    const mats = {
      S: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 }), 'hbSolid'),
      M: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55 }), 'hbMetal'),
      GL: atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'hbGlow'),
      NG: nightGlowMat('hbNightGlow'),
    };
    // each zone gets its own meshes so frustum / shadow culling can skip the ones out of view
    const zone = (fn) => {
      this.S = new Acc(); this.M = new Acc(); this.GL = new Acc(); this.NG = new Acc(); this.walls = new GeoAcc();
      fn();
      for (const [k, shadow] of [['S', true], ['M', true], ['GL', false], ['NG', false]]) {
        const acc = this[k];
        if (!acc.p.length) continue;
        const m = new THREE.Mesh(acc.geo(), mats[k]);
        m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
        m.geometry.computeBoundingSphere();
        scene.add(m);
      }
      if (!this.walls.empty) {
        const m = new THREE.Mesh(this.walls.toGeometry(), bdata.material);
        m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
        m.geometry.computeBoundingSphere();
        scene.add(m);
      }
    };
    zone(() => this.port(blocks));
    zone(() => this.ship());
    zone(() => this.marina());
    zone(() => this.lighthouse());
    zone(() => this.skyTower());
    zone(() => this.lake());
    zone(() => this.beach());
    this.buildContainers();
    this.buildBoats();
  }

  col(x0, z0, x1, z1, y1, y0 = -1) {
    this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0, maxY: y1, building: true });
  }
  floor(x0, z0, x1, z1, y) { this.statics.addFloor({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), y }); }

  // a row of container stacks along x; returns nothing, registers collision per column
  stackRow(x0, x1, z, maxH, rnd, gapEvery = 5) {
    let col = 0;
    for (let x = x0 + CL / 2; x + CL / 2 <= x1; x += CL + 0.5, col++) {
      if (gapEvery && col % gapEvery === gapEvery - 1) continue; // cross lane
      let top = 0;
      for (const dz of [0, CW + 0.12]) {
        const h = Math.max(0, Math.min(maxH, Math.floor(rnd() * (maxH + 1.4))));
        for (let k = 0; k < h; k++) this.cont.push({ x, y: CURB_H + k * CHT, z: z + dz + CW / 2, ry: 0, col: CONT[Math.floor(rnd() * CONT.length)] });
        top = Math.max(top, h);
      }
      if (top > 0) {
        this.col(x - CL / 2, z, x + CL / 2, z + CW * 2 + 0.12, CURB_H + top * CHT);
        this.floor(x - CL / 2, z, x + CL / 2, z + CW * 2 + 0.12, CURB_H + top * CHT);
      }
    }
  }

  // ---------------- container port ----------------
  port(blocks) {
    const { S, M, NG } = this;
    const rnd = mulberry32(777);
    const Q = PORT_Q;
    // quay slab over the promenade + beach, sea wall, fenders, bollards
    pads.push({ x0: Q.x0, z0: Q.z0, x1: Q.x1, z1: Q.z1, y: CURB_H });
    const qg = new THREE.PlaneGeometry(Q.x1 - Q.x0, Q.z1 - Q.z0).rotateX(-Math.PI / 2).translate((Q.x0 + Q.x1) / 2, CURB_H + 0.012, (Q.z0 + Q.z1) / 2);
    const qm = new THREE.Mesh(qg, quayMaterial());
    qm.receiveShadow = true; qm.matrixAutoUpdate = false;
    this.scene.add(qm);
    S.box(Q.x0, -4, Q.z1 - 1, Q.x1, CURB_H, Q.z1, '#6f6b65', 16);
    S.box(Q.x0, -4, Q.z0, Q.x0 + 1, CURB_H, Q.z1, '#6f6b65', 16);
    S.box(Q.x1 - 1, -4, Q.z0, Q.x1, CURB_H, Q.z1, '#6f6b65', 16);
    for (let x = Q.x0 + 6; x < Q.x1 - 4; x += 12) {
      S.box(x - 0.9, -1.6, Q.z1, x + 0.9, -0.1, Q.z1 + 0.5, '#1d1d1f'); // rubber fender
      S.cyl(x + 6, Q.z1 - 1.0, 0.32, CURB_H, CURB_H + 0.75, '#26272a', 8);  // bollard
      S.cyl(x + 6, Q.z1 - 1.0, 0.42, CURB_H + 0.7, CURB_H + 0.85, '#26272a', 8);
    }
    // crane rails
    for (const z of [767.5, 793.5]) M.box(Q.x0 + 2, CURB_H, z - 0.12, Q.x1 - 2, CURB_H + 0.06, z + 0.12, '#55585c');
    // container rows on the quay (leave the crane lanes clear)
    for (const z of [713.2, 726.5, 739.8, 753.1]) this.stackRow(Q.x0 + 10, Q.x1 - 10, z, 4, rnd);
    // gantry cranes
    for (let i = 0; i < 3; i++) this.crane(368 + i * 58, i);
    // yard blocks
    for (const b of blocks) {
      if (b.type !== BT.PORT) continue;
      const x0 = b.cx - 36, x1 = b.cx + 36, z0 = b.cz - 36, z1 = b.cz + 36;
      if (b.bx === 5) { this.warehouses(b); continue; }
      if (b.bx === 2) { this.portOffice(b); continue; }
      for (let z = z0 + 1; z < z1 - 5; z += 12.6) this.stackRow(x0, x1, z, 5, rnd, 4);
      // light masts with flood lights (in the lanes between the rows)
      for (const [lx, lz] of [[x0 + 2, z0 + 9.8], [x1 - 2, z0 + 35]]) {
        M.cyl(lx, lz, 0.35, CURB_H, 24, '#7d8186', 8);
        M.box(lx - 1.6, 24, lz - 0.5, lx + 1.6, 24.4, lz + 0.5, '#5c6066');
        for (const o of [-1.2, -0.4, 0.4, 1.2]) NG.box(lx + o - 0.3, 23.7, lz - 0.35, lx + o + 0.3, 24.0, lz + 0.35, '#fff2d6');
        this.statics.add({ kind: 'cyl', x: lx, z: lz, r: 0.4, minY: -1, maxY: 24 });
      }
    }
    // perimeter fence along the yard side of the quay road gap (posts + rails)
    this.fence(PORT_Q.x0 + 2, 760.5, PORT_Q.x1 - 2, 760.5);
  }

  fence(x0, z0, x1, z1) {
    const { M } = this;
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.floor(L / 3));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      if (k % 9 === 4 || k % 9 === 5) continue; // gates every ~27 m
      M.box(x - 0.05, CURB_H, z - 0.05, x + 0.05, CURB_H + 2.1, z + 0.05, '#8a8f95');
      if (k < n && k % 9 !== 3) {
        const xn = x0 + (x1 - x0) * ((k + 1) / n), zn = z0 + (z1 - z0) * ((k + 1) / n);
        M.beam([x, CURB_H + 2.05, z], [xn, CURB_H + 2.05, zn], 0.05, '#8a8f95');
        M.beam([x, CURB_H + 1.0, z], [xn, CURB_H + 1.0, zn], 0.03, '#8a8f95');
      }
    }
  }

  crane(x, idx) {
    const { M, NG, GL } = this;
    const legC = ['#c0392b', '#2a6db0', '#e67e22'][idx % 3], beamC = '#eeeeea';
    const zL = 767.5, zW = 793.5, yTop = 36, hw = 9;
    for (const sx of [-1, 1]) for (const z of [zL, zW]) {
      M.box(x + sx * hw - 0.8, CURB_H + 0.6, z - 0.8, x + sx * hw + 0.8, yTop, z + 0.8, legC);
      M.box(x + sx * hw - 1.4, CURB_H, z - 2.2, x + sx * hw + 1.4, CURB_H + 1.4, z + 2.2, '#3a3c40'); // bogie
      this.col(x + sx * hw - 1.4, z - 2.2, x + sx * hw + 1.4, z + 2.2, yTop);
    }
    for (const sx of [-1, 1]) {
      M.box(x + sx * hw - 0.7, 12, zL, x + sx * hw + 0.7, 13.4, zW, legC);         // sill beam
      M.beam([x + sx * hw, 13.4, zL], [x + sx * hw, yTop - 1, zW], 0.5, legC);       // diagonal brace
    }
    M.box(x - hw - 0.8, yTop - 1.6, zL - 0.8, x + hw + 0.8, yTop, zL + 0.8, legC);   // portal beams
    M.box(x - hw - 0.8, yTop - 1.6, zW - 0.8, x + hw + 0.8, yTop, zW + 0.8, legC);
    // main girders: backreach over the yard -> outreach over the ship
    const zB = 748, zF = 856;
    for (const sx of [-1, 1]) M.box(x + sx * 3.6 - 0.7, yTop, zB, x + sx * 3.6 + 0.7, yTop + 2.2, zF, beamC);
    for (let z = zB + 4; z < zF; z += 8) M.box(x - 3.6, yTop + 1.8, z - 0.2, x + 3.6, yTop + 2.2, z + 0.2, beamC);
    // machinery house + operator cab
    M.box(x - 5.5, yTop + 2.2, zL - 4, x + 5.5, yTop + 6.5, zL + 10, '#f2f2ee');
    M.box(x - 1.2, yTop - 3.4, zW + 6, x + 1.2, yTop - 0.6, zW + 9, '#f2f2ee');
    NG.box(x - 1.25, yTop - 2.6, zW + 9, x + 1.25, yTop - 1.2, zW + 9.05, '#9fd3ff');
    // A-frame + forestays / backstays
    const apex = [x, yTop + 22, zW - 4];
    for (const sx of [-1, 1]) {
      M.beam([x + sx * 3.6, yTop + 2.2, zW - 10], apex, 0.9, legC);
      M.beam([x + sx * 3.6, yTop + 2.2, zW + 4], apex, 0.9, legC);
      M.beam(apex, [x + sx * 3.6, yTop + 2.2, zF - 2], 0.18, '#3a3c40');
      M.beam(apex, [x + sx * 3.6, yTop + 2.2, zB + 2], 0.18, '#3a3c40');
    }
    GL.box(x - 0.3, yTop + 22, zW - 4.3, x + 0.3, yTop + 22.6, zW - 3.7, '#ff2a2a');
    GL.box(x - 0.3, yTop + 2.2, zF - 0.6, x + 0.3, yTop + 2.8, zF, '#ff2a2a');
    for (let z = 772; z < zF - 4; z += 12) NG.box(x - 0.6, yTop - 0.05, z - 0.4, x + 0.6, yTop, z + 0.4, '#fff4dc'); // flood lights
    // trolley + spreader (animated)
    const tAcc = new Acc();
    tAcc.box(-4.6, -1.6, -3, 4.6, 0, 3, '#e8e8e2');
    tAcc.box(-1.2, -2.6, -1.4, 1.2, -1.6, 1.4, '#555a60');
    const sAcc = new Acc();
    sAcc.box(-6.1, -0.55, -1.25, 6.1, 0, 1.25, '#e3b31b');
    sAcc.box(-0.8, 0, -0.8, 0.8, 0.9, 0.8, '#3a3c40');
    const mat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }), 'hbMetalDyn');
    const trolley = new THREE.Mesh(tAcc.geo(), mat), spreader = new THREE.Mesh(sAcc.geo(), mat);
    const cg = new THREE.BoxGeometry(0.07, 1, 0.07);
    const cables = new THREE.Group();
    for (const [ox, oz] of [[-1.4, -0.7], [1.4, -0.7], [-1.4, 0.7], [1.4, 0.7]]) { const c = new THREE.Mesh(cg, mat); c.position.set(ox, 0, oz); cables.add(c); }
    const load = new THREE.Mesh(this.contGeo(), atmoMat(new THREE.MeshStandardMaterial({ map: this.contMat().map, color: CONT[(idx * 3) % CONT.length], roughness: 0.62, metalness: 0.25 }), 'hbCont'));
    for (const o of [trolley, spreader, load]) { o.castShadow = true; this.scene.add(o); }
    this.scene.add(cables);
    this.cranes.push({ x, yTop, trolley, spreader, cables, load, phase: idx * 0.37 });
  }

  warehouses(b) {
    const { S } = this;
    const defs = [[b.cx - 36, b.cz - 38 + 3, b.cx + 36, b.cz - 10, 11, -1], [b.cx - 36, b.cz + 2, b.cx + 36, b.cz + 38 - 3, 13, 1]];
    defs.forEach(([x0, z0, x1, z1, h, face], i) => {
      const col = new THREE.Color(i ? '#6f7a84' : '#8a9199');
      this.walls.box(x0, z0, x1, z1, CURB_H, CURB_H + h, [0.31 + i * 0.2, STYLE.OFFICE, 4, 3], col, new THREE.Color('#2a3440'), new THREE.Color('#6c6f73'), { vBase: CURB_H, mat: [4, 3] });
      this.col(x0, z0, x1, z1, CURB_H + h);
      this.floor(x0, z0, x1, z1, CURB_H + h);
      // roller doors + loading dock on the street face
      const zf = face < 0 ? z0 : z1, o = face;
      S.box(x0 + 2, CURB_H, Math.min(zf, zf + o * 3), x1 - 2, CURB_H + 1.2, Math.max(zf, zf + o * 3), '#77746e');
      this.col(x0 + 2, zf, x1 - 2, zf + o * 3, CURB_H + 1.2);
      this.floor(x0 + 2, zf, x1 - 2, zf + o * 3, CURB_H + 1.2);
      for (let x = x0 + 6; x < x1 - 6; x += 9) {
        S.box(x - 2.2, CURB_H + 1.2, Math.min(zf, zf + o * 0.08), x + 2.2, CURB_H + 6.2, Math.max(zf, zf + o * 0.08), '#a7adb3');
        for (let y = CURB_H + 1.6; y < CURB_H + 6.1; y += 0.45) S.box(x - 2.2, y, Math.min(zf, zf + o * 0.1), x + 2.2, y + 0.06, Math.max(zf, zf + o * 0.1), '#7f868d');
        S.box(x - 2.6, CURB_H + 6.2, Math.min(zf, zf + o * 0.6), x + 2.6, CURB_H + 6.5, Math.max(zf, zf + o * 0.6), '#4c5157');
        S.box(x - 1.8, CURB_H + 0.3, Math.min(zf + o * 3, zf + o * 3.25), x - 1.3, CURB_H + 1.1, Math.max(zf + o * 3, zf + o * 3.25), '#1d1d1f'); // bumpers
        S.box(x + 1.3, CURB_H + 0.3, Math.min(zf + o * 3, zf + o * 3.25), x + 1.8, CURB_H + 1.1, Math.max(zf + o * 3, zf + o * 3.25), '#1d1d1f');
      }
      // company lettering
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.2), signMat(nameTexture(i ? 'BAYLINE LOGISTICS' : 'SOLARA FREIGHT', 'rgba(0,0,0,0)', '#f4f4f0')));
      sign.position.set((x0 + x1) / 2, CURB_H + h - 2.4, zf + o * 0.06);
      if (face < 0) sign.rotation.y = Math.PI;
      this.scene.add(sign);
    });
  }

  portOffice(b) {
    const { S, NG } = this;
    const x0 = b.cx - 34, x1 = b.cx - 4, z0 = b.cz - 34, z1 = b.cz - 12, h = 16;
    this.walls.box(x0, z0, x1, z1, CURB_H, CURB_H + h, [0.77, STYLE.GLASS, 4, 1.6], new THREE.Color('#2c3036'), new THREE.Color('#2f5a73'), new THREE.Color('#5e6670'), { vBase: CURB_H, mat: [0, 0] });
    this.col(x0, z0, x1, z1, CURB_H + h);
    this.floor(x0, z0, x1, z1, CURB_H + h);
    // gatehouse + boom barriers at the north street
    const gx = b.cx + 14, gz = b.cz - 36;
    S.box(gx - 1.6, CURB_H, gz + 1, gx + 1.6, CURB_H + 2.8, gz + 4, '#f0efe9');
    S.box(gx - 2.0, CURB_H + 2.8, gz + 0.6, gx + 2.0, CURB_H + 3.1, gz + 4.4, '#2b2e33');
    NG.box(gx - 1.62, CURB_H + 1.2, gz + 0.98, gx + 1.62, CURB_H + 2.3, gz + 1.0, '#cfe8ff');
    this.col(gx - 1.6, gz + 1, gx + 1.6, gz + 4, CURB_H + 2.8);
    for (const s of [-1, 1]) {
      S.box(gx + s * 2.6 - 0.25, CURB_H, gz + 2.2, gx + s * 2.6 + 0.25, CURB_H + 1.1, gz + 2.7, '#2b2e33');
      for (let k = 0; k < 6; k++) S.box(gx + s * (2.6 + k * 1.2), CURB_H + 0.95, gz + 2.35, gx + s * (2.6 + (k + 1) * 1.2), CURB_H + 1.08, gz + 2.55, k % 2 ? '#f2f2f2' : '#d6262a');
    }
    // staff parking in front of the office
    for (let k = 0; k < 9; k++) {
      const x = x0 + 2 + k * 3.1, z = z1 + 6;
      this.spots.push({ x, z, heading: Math.PI, block: b });
      S.box(x - 1.55, CURB_H + 0.005, z - 2.6, x - 1.45, CURB_H + 0.012, z + 2.6, '#e8e8e2');
    }
  }

  // ---------------- cargo ship (walkable deck, gangway, bridge lift) ----------------
  ship() {
    const { S, M, NG, GL } = this;
    const { x0, x1, z0, z1, deck } = SHIP;
    const xb = x1 - 26, zc = (z0 + z1) / 2;
    const hull = '#1f3a5c', boot = '#7b2a22';
    // hull body (sides + stern), red boot-top below the waterline
    M.box(x0, -7, z0, xb, -0.4, z1, boot, 16 | 1);
    M.box(x0, -0.4, z0, xb, deck, z1, hull, 16 | 1);
    // tapered bow
    const bowPts = (y, w) => [[xb, zc - w], [x1 - 4, zc - w * 0.45], [x1, zc - 1.2], [x1, zc + 1.2], [x1 - 4, zc + w * 0.45], [xb, zc + w]];
    const ring = (y, w) => bowPts(y, w).map(([x, z]) => [x, y, z]);
    const lo = ring(-7, 12), mid = ring(-0.4, 15), hi = ring(deck + 1.5, 16);
    for (let k = 0; k < 5; k++) {
      M.quad(lo[k + 1], lo[k], mid[k], mid[k + 1], rgb(boot));
      M.quad(mid[k + 1], mid[k], hi[k], hi[k + 1], rgb(hull));
    }
    // forecastle deck over the bow
    const fd = ring(deck + 1.5, 16);
    for (let k = 1; k < 5; k++) M.tri(fd[0], fd[k + 1], fd[k], rgb('#5b4d40'));
    M.box(xb - 0.3, deck, z0, xb, deck + 1.5, z1, hull);                    // forecastle bulkhead
    this.col(xb - 0.3, z0, xb, z1, deck + 1.5, deck - 0.5);
    // main deck + bulwarks (opening at the gangway)
    S.box(x0, deck - 0.3, z0, xb, deck, z1, '#5b4d40', 0);
    this.col(x0, z0, x1, z1, deck, -9);
    this.floor(x0, z0, x1, z1, deck);
    this.floor(xb, zc - 10, x1 - 2, zc + 10, deck + 1.5);
    const GX = 398; // gangway centre (x)
    for (const [za, zb] of [[z0, z0 + 0.3], [z1 - 0.3, z1]]) {
      const gap = za === z0 ? [GX - 1.5, GX + 1.5] : null;
      const segs = gap ? [[x0, gap[0]], [gap[1], xb]] : [[x0, xb]];
      for (const [a, b] of segs) {
        M.box(a, deck, za, b, deck + 1.2, zb, hull);
        this.col(a, za, b, zb, deck + 1.2, deck - 0.5);
      }
    }
    M.box(x0, deck, z0, x0 + 0.3, deck + 1.2, z1, hull);
    this.col(x0, z0, x0 + 0.3, z1, deck + 1.2, deck - 0.5);
    // stern superstructure (6 decks) + bridge wings + funnel + mast
    const sx0 = x0 + 4, sx1 = x0 + 20, sz0 = z0 + 4, sz1 = z1 - 4, top = deck + 18;
    S.box(sx0, deck, sz0, sx1, top, sz1, '#efefea');
    for (let lv = 0; lv < 6; lv++) {
      const y = deck + 1.1 + lv * 3;
      for (const x of [sx1 + 0.02]) for (let z = sz0 + 1.5; z < sz1 - 1; z += 2.4) NG.box(x, y, z, x + 0.03, y + 1.1, z + 1.4, (lv * 7 + z) % 5 < 2 ? '#2b3440' : '#ffe2b0');
      for (let x = sx0 + 1.5; x < sx1 - 1; x += 2.4) for (const z of [sz0 - 0.03, sz1]) NG.box(x, y, z, x + 1.4, y + 1.1, z + 0.03, (lv * 5 + x) % 4 < 1.5 ? '#2b3440' : '#ffe2b0');
    }
    NG.box(sx1 + 0.02, top - 2.4, sz0 + 0.5, sx1 + 0.06, top - 0.8, sz1 - 0.5, '#9fd3ff');   // bridge windows
    S.box(sx0 + 1, top, z0 + 0.6, sx1 + 0.8, top + 0.4, z1 - 0.6, '#efefea');                 // roof overhang
    // open bridge wings (walkable) with railings
    for (const [wa, wb] of [[z0, sz0], [sz1, z1]]) {
      S.box(sx0 + 2, top - 3.3, wa, sx1, top - 3, wb, '#d8d8d2');
      this.floor(sx0 + 2, wa, sx1, wb, top - 3);
      const outer = wa === z0 ? [z0, z0 + 0.15] : [z1 - 0.15, z1];
      S.box(sx0 + 2, top - 3, outer[0], sx1, top - 1.9, outer[1], '#efefea');
      this.col(sx0 + 2, outer[0], sx1, outer[1], top - 1.9, top - 3.5);
      for (const ex of [sx0 + 2, sx1 - 0.15]) { S.box(ex, top - 3, wa, ex + 0.15, top - 1.9, wb, '#efefea'); this.col(ex, wa, ex + 0.15, wb, top - 1.9, top - 3.5); }
    }
    this.col(sx0, sz0, sx1, sz1, top, deck - 0.5);
    this.floor(sx0, sz0, sx1, sz1, top + 0.4);
    S.box(x0 + 0.5, deck, zc - 4, x0 + 6, top + 9, zc + 4, '#c0392b');   // funnel
    S.box(x0 + 0.4, top + 9, zc - 4.1, x0 + 6.1, top + 10.5, zc + 4.1, '#1d1d1f');
    this.col(x0 + 0.5, zc - 4, x0 + 6, zc + 4, top + 10.5, deck - 0.5);
    M.cyl(sx0 + 9, zc, 0.25, top, top + 9, '#d8d8d2', 8);
    M.box(sx0 + 6, top + 6, zc - 0.2, sx0 + 12, top + 6.4, zc + 0.2, '#d8d8d2');
    GL.box(sx0 + 8.8, top + 9, zc - 0.2, sx0 + 9.2, top + 9.4, zc + 0.2, '#ff2a2a');
    // hatch covers + container bays
    const rnd = mulberry32(9090);
    let bay = 0;
    for (let x = sx1 + 4; x + CL <= xb - 2; x += CL + 0.8, bay++) {
      S.box(x, deck, z0 + 3.2, x + CL, deck + 0.6, z1 - 3.2, '#2f5d3a');
      if (bay === 3 || bay === 7) { this.floor(x, z0 + 3.2, x + CL, z1 - 3.2, deck + 0.6); continue; } // open bays for walking / missions
      const hMax = 2 + Math.floor(rnd() * 4);
      let top2 = 0;
      for (let k = 0; k < 10; k++) {
        const z = z0 + 4 + k * (CW + 0.04) + CW / 2;
        const h = Math.max(1, hMax - (rnd() < 0.25 ? 1 : 0));
        for (let lv = 0; lv < h; lv++) this.cont.push({ x: x + CL / 2, y: deck + 0.6 + lv * CHT, z, ry: 0, col: CONT[Math.floor(rnd() * CONT.length)] });
        top2 = Math.max(top2, h);
      }
      this.col(x, z0 + 4, x + CL, z0 + 4 + 10 * (CW + 0.04), deck + 0.6 + top2 * CHT, deck - 0.5);
      this.floor(x, z0 + 4, x + CL, z0 + 4 + 10 * (CW + 0.04), deck + 0.6 + top2 * CHT);
      M.box(x - 0.4, deck, z0 + 3, x, deck + 0.6 + top2 * CHT + 0.4, z0 + 3.4, '#c9a227'); // lashing bridge
    }
    // name boards
    const nm = signMat(nameTexture('SOLARA STAR', 'rgba(0,0,0,0)', '#f4f4f0'));
    for (const [x, z, ry] of [[xb - 10, z0 - 0.06, Math.PI], [xb - 10, z1 + 0.06, 0], [x0 - 0.06, zc, -Math.PI / 2]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), nm);
      p.position.set(x, deck - 2.4, z); p.rotation.y = ry; this.scene.add(p);
    }
    // gangway: a walkable ramp from the quay straight up to the deck (crosses the quay edge + the water gap)
    const gz0 = 788.5, glen = 20.5;
    ramps.push({ x: GX, z: gz0, dx: 0, dz: 1, len: glen, wid: 2.4, h: deck - CURB_H, base: CURB_H, walk: true });
    for (let k = 0; k < glen; k++) {
      const a = gz0 + k, y = CURB_H + (deck - CURB_H) * (k / glen);
      M.box(GX - 1.2, y - 0.12, a, GX + 1.2, y + 0.02 + (deck - CURB_H) / glen, a + 1.02, '#8b9096');
    }
    for (const s of [-1, 1]) {
      M.beam([GX + s * 1.2, CURB_H + 1.0, gz0], [GX + s * 1.2, deck + 1.0, gz0 + glen], 0.07, '#d8d8d2');
      M.beam([GX + s * 1.2, CURB_H + 0.5, gz0], [GX + s * 1.2, deck + 0.5, gz0 + glen], 0.05, '#d8d8d2');
    }
    M.box(GX - 1.5, deck - 0.2, gz0 + glen - 0.2, GX + 1.5, deck, z0 + 1.2, '#8b9096');
    this.floor(GX - 1.5, gz0 + glen - 0.4, GX + 1.5, z0 + 1.2, deck);
    const gx0 = GX, gz = gz0;
    // lift between the deck and the bridge wing
    this.lifts.push({
      a: { x: sx1 + 1.2, y: deck, z: z0 + 6, h: Math.PI / 2 }, b: { x: sx0 + 8, y: top - 3 + 0.05, z: z0 + 2, h: Math.PI / 2 },
      upLabel: '계단으로 선교에 올라가기', downLabel: '갑판으로 내려가기', upToast: '<b>솔라라 스타</b> 선교 윙', downToast: '<b>솔라라 스타</b> 주갑판',
    });
    this.shipInfo = { deck, bridge: { x: sx0 + 8, y: top - 3, z: z0 + 2 }, gangway: { x: gx0, z: gz - 3 }, openBays: [sx1 + 4 + 3 * (CL + 0.8) + CL / 2, sx1 + 4 + 7 * (CL + 0.8) + CL / 2], zc };
  }

  // ---------------- marina ----------------
  marina() {
    const { S, NG } = this;
    const rnd = mulberry32(5150);
    const y = 0.55, wood = ['#7a5c43', '#6e523b', '#86664a'];
    // shore boardwalk linking the docks
    const bx0 = MARINA.x0, bx1 = MARINA.x0 + 6;
    pads.push({ x0: bx0, z0: MARINA.z0, x1: bx1, z1: MARINA.z1, y });
    for (let z = MARINA.z0; z < MARINA.z1; z += 1.2) S.box(bx0, y - 0.18, z, bx1, y, z + 1.14, wood[Math.floor(z) % 3]);
    for (let z = MARINA.z0 + 2; z < MARINA.z1; z += 6) for (const x of [bx0 + 0.3, bx1 - 0.3]) S.cyl(x, z, 0.22, -3, y - 0.18, '#4a3a2c', 6);
    // harbour master kiosk
    S.box(bx0 + 0.6, y, MARINA.z0 + 4, bx1 - 0.6, y + 2.8, MARINA.z0 + 10, '#f2efe6');
    S.box(bx0 + 0.2, y + 2.8, MARINA.z0 + 3.6, bx1 - 0.2, y + 3.05, MARINA.z0 + 10.4, '#1f5f8b');
    NG.box(bx1 - 0.58, y + 1.0, MARINA.z0 + 5, bx1 - 0.56, y + 2.2, MARINA.z0 + 9, '#ffe7b8');
    this.col(bx0 + 0.6, MARINA.z0 + 4, bx1 - 0.6, MARINA.z0 + 10, y + 2.8);
    const piers = [330, 400, 470, 540];
    for (const pz of piers) {
      const px0 = bx1, px1 = MARINA.x1;
      pads.push({ x0: px0, z0: pz - 1.5, x1: px1, z1: pz + 1.5, y });
      for (let x = px0; x < px1; x += 1.2) S.box(x, y - 0.18, pz - 1.5, x + 1.14, y, pz + 1.5, wood[Math.floor(x) % 3]);
      for (let x = px0 + 3; x < px1; x += 6) for (const s of [-1, 1]) S.cyl(x, pz + s * 1.3, 0.2, -4, y - 0.18, '#4a3a2c', 6);
      for (let x = px0 + 8; x < px1; x += 16) { S.cyl(x, pz - 1.3, 0.07, y, y + 3.4, '#2a2b2e', 6); NG.box(x - 0.16, y + 3.4, pz - 1.46, x + 0.16, y + 3.7, pz - 1.14, '#ffe1a6'); }
      // finger piers + boats in the slips (only where the water is deep enough)
      for (let fx = 768; fx < px1 - 4; fx += 12) {
        for (const s of [-1, 1]) {
          const za = s < 0 ? pz - 11.5 : pz + 1.5, zb = s < 0 ? pz - 1.5 : pz + 11.5;
          pads.push({ x0: fx, z0: za, x1: fx + 1.4, z1: zb, y });
          S.box(fx, y - 0.16, za, fx + 1.4, y, zb, wood[(fx + s) & 1]);
          S.cyl(fx + 0.7, s < 0 ? za + 0.4 : zb - 0.4, 0.18, -4, y + 0.3, '#4a3a2c', 6);
          if (rnd() < 0.78) {
            const kind = rnd() < 0.4 ? 1 : rnd() < 0.6 ? 0 : 2;
            const bz = (za + zb) / 2, bxp = fx + 1.4 + 2.5;
            this.boats[kind].push({ x: bxp, z: bz, ry: s < 0 ? -Math.PI / 2 : Math.PI / 2, s: 0.72 + rnd() * 0.16 });
          }
        }
      }
    }
    this.marinaInfo = { piers, y, boardwalkX: bx0 + 3 };
  }

  // ---------------- lighthouse point ----------------
  lighthouse() {
    const { S, NG, GL } = this;
    const { x, z } = LIGHTHOUSE;
    const yb = 1.2;
    // rocky outcrop + stairs from the beach
    S.cyl(x, z, 9.6, -3.5, yb, '#5a5650', 14);
    const rr = mulberry32(31);
    for (let k = 0; k < 16; k++) {
      const a = rr() * Math.PI * 2, d = 9 + rr() * 6, r = 1.5 + rr() * 2.5;
      if (Math.cos(a) > 0 && Math.abs(Math.sin(a) * d) < r + 2) continue; // keep the stairs clear
      S.cyl(x + Math.cos(a) * d, z + Math.sin(a) * d, r, -3, -0.6 + rr() * 1.8, rr() < 0.5 ? '#4d4a45' : '#67625b', 7);
    }
    pads.push({ x0: x - 8.5, z0: z - 8.5, x1: x + 8.5, z1: z + 8.5, y: yb });
    const sx0 = x + 8, slen = 8;
    ramps.push({ x: sx0 + slen, z, dx: -1, dz: 0, len: slen, wid: 2.6, h: yb + 0.42, base: -0.42, walk: true });
    for (let k = 0; k < 8; k++) S.box(sx0 + k, -0.6, z - 1.3, sx0 + k + 1, yb + 0.02 - (yb + 0.42) * (k / slen), z + 1.3, '#8c877e');
    // tower: tapered, red/white bands
    const y0 = yb, y1 = yb + 26;
    for (let k = 0; k < 6; k++) {
      const ya = y0 + (y1 - y0) * (k / 6), yb2 = y0 + (y1 - y0) * ((k + 1) / 6);
      const ra = 3.1 - 0.85 * (k / 6), rb = 3.1 - 0.85 * ((k + 1) / 6);
      taper(S, x, z, ra, rb, ya, yb2, k % 2 ? '#c0392b' : '#f4f2ec', 18);
    }
    this.statics.add({ kind: 'cyl', x, z, r: 3.1, minY: -1, maxY: y1 + 6 });
    annulus(S, x, z, 0, 3.6, y1 + 0.35, '#2b2b2b', 18);
    taper(S, x, z, 3.6, 3.6, y1, y1 + 0.35, '#2b2b2b', 18);
    for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2; S.cyl(x + Math.cos(a) * 3.45, z + Math.sin(a) * 3.45, 0.05, y1 + 0.35, y1 + 1.4, '#2b2b2b', 4); }
    taper(S, x, z, 3.5, 3.5, y1 + 1.35, y1 + 1.45, '#2b2b2b', 18);
    taper(NG, x, z, 1.9, 1.9, y1 + 0.35, y1 + 3.3, '#fff3c4', 12);  // lantern room
    taper(S, x, z, 2.2, 0.3, y1 + 3.3, y1 + 5.2, '#2b2b2b', 12);    // dome
    S.cyl(x, z, 0.35, y1 + 5.2, y1 + 5.9, '#2b2b2b', 8);
    // keeper's cottage
    const hx = x - 6.5, hz = z + 3;
    S.box(hx - 3, yb, hz - 2.5, hx + 3, yb + 3.2, hz + 2.5, '#f4f2ec');
    S.quad([hx - 3.3, yb + 3.2, hz + 2.8], [hx + 3.3, yb + 3.2, hz + 2.8], [hx + 3.3, yb + 4.9, hz], [hx - 3.3, yb + 4.9, hz], rgb('#a8432f'));
    S.quad([hx + 3.3, yb + 3.2, hz - 2.8], [hx - 3.3, yb + 3.2, hz - 2.8], [hx - 3.3, yb + 4.9, hz], [hx + 3.3, yb + 4.9, hz], rgb('#a8432f'));
    S.tri([hx - 3, yb + 3.2, hz - 2.5], [hx - 3, yb + 3.2, hz + 2.5], [hx - 3, yb + 4.9, hz], rgb('#f4f2ec'));
    S.tri([hx + 3, yb + 3.2, hz + 2.5], [hx + 3, yb + 3.2, hz - 2.5], [hx + 3, yb + 4.9, hz], rgb('#f4f2ec'));
    NG.box(hx + 3.01, yb + 1.0, hz - 1.2, hx + 3.05, yb + 2.2, hz + 0.2, '#ffd99a');
    this.col(hx - 3, hz - 2.5, hx + 3, hz + 2.5, yb + 3.2);
    // rotating beam (visible at night)
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uNight: ATMO.uNight }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying float vD; void main(){ vD = clamp(length(position) / 150.0, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uNight; varying float vD; void main(){ float k = 1.0 - vD; float a = k * k * 0.28 * smoothstep(0.2, 0.7, uNight); gl_FragColor = vec4(vec3(1.0, 0.93, 0.72) * a, a); }',
    });
    const cone = new THREE.ConeGeometry(8, 150, 20, 1, true).translate(0, -75, 0).rotateZ(Math.PI / 2);
    const beam = new THREE.Group();
    beam.position.set(x, y1 + 1.8, z);
    const b1 = new THREE.Mesh(cone, beamMat), b2 = new THREE.Mesh(cone, beamMat);
    b2.rotation.y = Math.PI;
    b1.frustumCulled = false; b2.frustumCulled = false;
    beam.add(b1); beam.add(b2);
    this.scene.add(beam);
    this.beam = beam;
  }

  // ---------------- Solara Sky Tower ----------------
  skyTower() {
    const { S, NG, GL } = this;
    const { x, z } = TOWER;
    const yb = CURB_H;
    // glass entrance pavilion
    this.walls.cylinder(x, z, 13, yb, yb + 8, 28, [0.55, STYLE.GLASS, 4, 1.6], new THREE.Color('#2c3036'), new THREE.Color('#3a6f86'), new THREE.Color('#5e6670'), yb);
    this.statics.add({ kind: 'cyl', x, z, r: 13, minY: -1, maxY: yb + 8 });
    this.floor(x - 9, z - 9, x + 9, z + 9, yb + 8);
    for (const s of [-1, 1]) S.box(x + 16.1, yb, z + s * 2.8 - 0.12, x + 16.35, yb + 3.4, z + s * 2.8 + 0.12, '#2b2e33'); // entrance canopy posts
    S.box(x + 12.5, yb + 3.4, z - 3, x + 16.5, yb + 3.7, z + 3, '#d8d8d2');
    NG.box(x + 13.05, yb + 0.1, z - 1.6, x + 13.1, yb + 3.0, z + 1.6, '#ffe9c0');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), signMat(nameTexture('SOLARA SKY TOWER', 'rgba(0,0,0,0)', '#ffffff')));
    sign.position.set(x + 16.55, yb + 4.6, z); sign.rotation.y = Math.PI / 2; this.scene.add(sign);
    // concrete shaft with ring bands + lit edge strips
    const y1 = 274;
    taper(S, x, z, 6.2, 5.4, yb + 8, y1, '#d4d0c8', 24);
    for (let y = yb + 20; y < y1; y += 12) taper(S, x, z, 6.0, 6.0, y, y + 0.6, '#bdb8ae', 24);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      NG.beam([x + Math.cos(a) * 6.25, yb + 9, z + Math.sin(a) * 6.25], [x + Math.cos(a) * 5.45, y1 - 1, z + Math.sin(a) * 5.45], 0.12, '#bfe6ff');
    }
    this.statics.add({ kind: 'cyl', x, z, r: 6.2, minY: -1, maxY: 300 });
    // observation pod: skirt, glass band, roof
    const yd = 280;
    taper(S, x, z, 5.6, 15, y1, yd, '#cfcbc3', 32);
    annulus(S, x, z, 5.6, 15, yd, '#9a958c', 32);                 // deck floor (seen from inside)
    taper(GL, x, z, 15, 15, yd, yd + 0.4, '#ffffff', 32);
    const gm = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 8, 40, 1, true).translate(x, yd + 4.4, z),
      atmoMat(new THREE.MeshStandardMaterial({ color: 0x9fc3d6, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }), 'hbGlass'));
    gm.renderOrder = 7;
    this.scene.add(gm);
    for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; S.box(x + Math.cos(a) * 15 - 0.15, yd, z + Math.sin(a) * 15 - 0.15, x + Math.cos(a) * 15 + 0.15, yd + 8.4, z + Math.sin(a) * 15 + 0.15, '#3a3d42'); }
    taper(NG, x, z, 14.6, 14.6, yd + 7.6, yd + 7.9, '#ffe7b8', 32);      // ceiling light ring
    taper(S, x, z, 6.0, 6.0, yd, yd + 8.4, '#e6e2da', 24);                  // elevator core inside the pod
    taper(S, x, z, 15.6, 12, yd + 8.4, yd + 11, '#d4d0c8', 32);
    annulus(S, x, z, 0, 12, yd + 11, '#bdb8ae', 32);
    annulus(S, x, z, 6.0, 15.6, yd + 8.4, '#efece6', 32, true);             // ceiling (faces down)
    NG.box(x + 6.05, yd + 0.1, z - 1.2, x + 6.12, yd + 2.6, z + 1.2, '#ffe9c0'); // elevator door inside
    this.floor(x - 15, z - 15, x + 15, z + 15, yd + 0.02);
    for (let k = 0; k < 24; k++) {
      const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2;
      const xa = x + Math.cos(a0) * 15.2, za = z + Math.sin(a0) * 15.2, xb = x + Math.cos(a1) * 15.2, zb = z + Math.sin(a1) * 15.2;
      this.statics.add({ kind: 'box', minX: Math.min(xa, xb) - 0.2, maxX: Math.max(xa, xb) + 0.2, minZ: Math.min(za, zb) - 0.2, maxZ: Math.max(za, zb) + 0.2, minY: yd - 2, maxY: yd + 8.5, building: true });
    }
    // antenna + aviation lights
    S.cyl(x, z, 1.3, yd + 11, yd + 45, '#d8d8d2', 10);
    S.cyl(x, z, 0.55, yd + 45, yd + 95, '#e9e9e4', 8);
    for (let y = yd + 50; y < yd + 95; y += 10) S.cyl(x, z, 0.7, y, y + 1.2, '#c0392b', 8);
    // deck furniture: coin telescopes + benches facing the glass
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2, tx = x + Math.cos(a) * 13.6, tz = z + Math.sin(a) * 13.6;
      S.cyl(tx, tz, 0.09, yd, yd + 1.1, '#3a3d42', 6);
      S.beam([tx - Math.cos(a) * 0.25, yd + 1.25, tz - Math.sin(a) * 0.25], [tx + Math.cos(a) * 0.35, yd + 1.35, tz + Math.sin(a) * 0.35], 0.22, '#2f6d9e');
      const ba = a + Math.PI / 8, bx = x + Math.cos(ba) * 11.5, bz = z + Math.sin(ba) * 11.5;
      S.box(bx - 0.9, yd + 0.42, bz - 0.9, bx + 0.9, yd + 0.5, bz + 0.9, '#8a6a4c');
      S.box(bx - 0.08, yd, bz - 0.08, bx + 0.08, yd + 0.42, bz + 0.08, '#3a3d42');
      // sit on it facing the view out (or back towards the lift)
      for (const out of [1, -1]) {
        const c0 = Math.cos(ba), s0 = Math.sin(ba), ax = Math.abs(c0) > Math.abs(s0), ox = (ax ? Math.sign(c0) : 0) * out, oz = (ax ? 0 : Math.sign(s0)) * out, h = Math.atan2(ox, oz);   // (the bench is square to the axes: its side nearest the view)
        for (const t of [-0.45, 0.45]) (this.seatList || (this.seatList = [])).push({ x: bx + ox * 0.6 - oz * t, z: bz + oz * 0.6 + ox * t, y: yd, sh: 0.5, h, kind: 'bench', stand: 0.6 });
      }
    }
    this.towerLights = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    this.towerLights.position.set(x, yd + 95.6, z);
    this.scene.add(this.towerLights);
    this.lifts.push({
      a: { x: x + 15.6, y: yb, z, h: -Math.PI / 2 }, b: { x: x + 9.5, y: yd + 0.05, z, h: Math.PI / 2 },
      upLabel: '엘리베이터 타고 전망대로 (280m)', downLabel: '엘리베이터 타고 1층으로', upToast: '<b>솔라라 스카이 타워</b> 전망대 · 280m', downToast: '<b>스카이 타워</b> 1층',
    });
    this.towerInfo = { x, z, deckY: yd };
  }

  // ---------------- Sunrise Park lake ----------------
  lake() {
    const { S, NG } = this;
    const { x, z, r } = LAKE;
    const yw = CURB_H + 0.05;
    const water = new THREE.Mesh(new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2).translate(x, yw, z),
      atmoMat(new THREE.MeshStandardMaterial({ color: 0x1f4f55, roughness: 0.06, metalness: 0.2, emissive: 0x062830, emissiveIntensity: 0.5 }), 'hbLake'));
    water.receiveShadow = true;
    this.scene.add(water);
    // stone rim
    taper(S, x, z, r + 0.9, r + 0.9, CURB_H, CURB_H + 0.45, '#9b958a', 40);
    innerWall(S, x, z, r, CURB_H - 0.3, CURB_H + 0.45, '#857f74', 40);
    annulus(S, x, z, r, r + 0.9, CURB_H + 0.45, '#b2ab9f', 40);
    for (let k = 0; k < 32; k++) {
      const a0 = (k / 32) * Math.PI * 2, a1 = ((k + 1) / 32) * Math.PI * 2;
      const xa = x + Math.cos(a0) * (r + 0.45), za = z + Math.sin(a0) * (r + 0.45), xb = x + Math.cos(a1) * (r + 0.45), zb = z + Math.sin(a1) * (r + 0.45);
      this.statics.add({ kind: 'box', minX: Math.min(xa, xb) - 0.35, maxX: Math.max(xa, xb) + 0.35, minZ: Math.min(za, zb) - 0.35, maxZ: Math.max(za, zb) + 0.35, minY: -1, maxY: CURB_H + 1.3 });
    }
    // fountain
    S.cyl(x, z, 2.4, CURB_H - 0.2, CURB_H + 0.55, '#b2ab9f', 16);
    S.cyl(x, z, 0.5, CURB_H + 0.55, CURB_H + 1.4, '#9b958a', 10);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(1.2, 5.2, 16, 1, true).rotateX(Math.PI).translate(0, 2.6, 0),
      atmoMat(new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }), 'hbJet'));
    jet.position.set(x, CURB_H + 1.4, z);
    this.scene.add(jet);
    this.jet = jet;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; NG.box(x + Math.cos(a) * 2.2 - 0.12, CURB_H + 0.5, z + Math.sin(a) * 2.2 - 0.12, x + Math.cos(a) * 2.2 + 0.12, CURB_H + 0.58, z + Math.sin(a) * 2.2 + 0.12, '#bfe6ff'); }
    this.statics.add({ kind: 'cyl', x, z, r: 2.4, minY: -1, maxY: CURB_H + 1.4 });
    // swan pedal boats
    for (let k = 0; k < 3; k++) {
      const a = 0.6 + k * 2.1, d = 9 + k * 1.5;
      this.boats[3] = this.boats[3] || [];
      this.boats[3].push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, ry: a + 1.2, s: 1, y: yw - 0.55 });
    }
  }

  // ---------------- beach life ----------------
  beach() {
    const { S, NG } = this;
    const rnd = mulberry32(6060);
    this.umb = [];
    const towerAt = (x, z, ry, col) => {
      const s = Math.sin(ry), c = Math.cos(ry);
      const L = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
      for (const [lx, lz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) { const [px, pz] = L(lx, lz); S.box(px - 0.1, -0.4, pz - 0.1, px + 0.1, 2.4, pz + 0.1, '#e9e6df'); }
      S.box(x - 1.5, 2.4, z - 1.5, x + 1.5, 2.6, z + 1.5, '#e9e6df');
      S.box(x - 1.2, 2.6, z - 1.2, x + 1.2, 4.6, z + 1.2, col);
      S.box(x - 1.6, 4.6, z - 1.6, x + 1.6, 4.85, z + 1.6, '#f4f2ec');
      NG.box(x - 0.15, 4.85, z - 0.15, x + 0.15, 5.2, z + 0.15, '#ff5a3c');
      this.col(x - 1.5, z - 1.5, x + 1.5, z + 1.5, 4.85);
    };
    const sides = [
      { f: (u, d) => [-PROM - d, u], ry: Math.PI / 2, uMin: -640, uMax: 640 },          // Sunset Beach (west)
      { f: (u, d) => [PROM + d, u], ry: -Math.PI / 2, uMin: -640, uMax: 250 },           // Coral Beach (east, south of the marina)
      { f: (u, d) => [u, -PROM - d], ry: 0, uMin: -620, uMax: 620, bridges: bridgesOn(GRIDS[0], -1) },      // North Shore
      { f: (u, d) => [u, LUNA.z0 - EDGE - d], ry: 0, uMin: LUNA.x0 - 10, uMax: LUNA.x1 + 10 },              // Luna Beach (north)
      { f: (u, d) => [u, LUNA.z1 + EDGE + d], ry: Math.PI, uMin: LUNA.x0 - 10, uMax: LUNA.x1 + 10, bridges: bridgesOn(LUNA, 1) }, // Luna's channel side
      { f: (u, d) => [u, COVE.z1 + EDGE + d], ry: Math.PI, uMin: COVE.x0 - 10, uMax: COVE.x1 + 10 },        // Palm Cove Beach (south)
      { f: (u, d) => [COVE.x0 - EDGE - d, u], ry: Math.PI / 2, uMin: COVE.z0 - 10, uMax: COVE.z1 + 10 },    // West Cove beach
      { f: (u, d) => [u, COVE.z0 - EDGE - d], ry: 0, uMin: COVE.x0 - 10, uMax: COVE.x1 + 10, bridges: bridgesOn(COVE, -1) }, // Cove's channel side
    ];
    const nearBridge = (sd, u) => sd.bridges && sd.bridges.some((b) => Math.abs(u - b.x) < BRIDGE.hw + 12);
    const tcols = ['#f2c14e', '#4fb3bf', '#f28b82', '#9ad0a5'];
    let t = 0;
    for (const sd of sides) {
      for (let u = sd.uMin + 40; u < sd.uMax - 20; u += 170) {
        if (Math.abs(u - 300) < 30 || Math.abs(u + 260) < 25 || Math.abs(u - 240) < 25 || Math.abs(u - 120) < 25 || Math.abs(u + 320) < 25 || nearBridge(sd, u)) continue;
        const [x, z] = sd.f(u, 24);
        towerAt(x, z, sd.ry, tcols[t++ % 4]);
      }
      // umbrellas + towels in clusters
      for (let k = 0; k < 34; k++) {
        const u = sd.uMin + rnd() * (sd.uMax - sd.uMin), d = 8 + rnd() * 22;
        if (Math.abs(u - 300) < 25 || Math.abs(u + 260) < 18 || Math.abs(u - 240) < 18 || nearBridge(sd, u)) continue;
        const n = 1 + Math.floor(rnd() * 3);
        for (let j = 0; j < n; j++) {
          const [x, z] = sd.f(u + j * 3.2, d + (rnd() - 0.5) * 2);
          this.umb.push({ x, z, tilt: (rnd() - 0.5) * 0.25, col: ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#ffffff', '#e67e22', '#9b59b6', '#ff6fae'][Math.floor(rnd() * 8)], towel: ['#ff8a65', '#4dd0e1', '#ffd54f', '#aed581', '#f06292', '#ffffff'][Math.floor(rnd() * 6)], ry: rnd() * Math.PI });
        }
      }
      // volleyball courts
      for (const u of [sd.uMin + 150, sd.uMax - 180]) {
        const [x, z] = sd.f(u, 30);
        const alongX = sd.ry === 0;
        const P = (a, b) => (alongX ? [x + a, z + b] : [x + b, z + a]);
        for (const s of [-1, 1]) { const [px, pz] = P(0, s * 4.6); S.cyl(px, pz, 0.07, -0.4, 2.45, '#d8d8d2', 6); }
        const [n0x, n0z] = P(0, -4.6), [n1x, n1z] = P(0, 4.6);
        S.box(Math.min(n0x, n1x) - 0.02, 1.45, Math.min(n0z, n1z) - 0.02, Math.max(n0x, n1x) + 0.02, 2.4, Math.max(n0z, n1z) + 0.02, '#2a2b2e');
        for (const [a0, b0, a1, b1] of [[-8, -4, 8, -3.9], [-8, 3.9, 8, 4], [-8, -4, -7.9, 4], [7.9, -4, 8, 4]]) {
          const [xa, za] = P(a0, b0), [xb, zb] = P(a1, b1);
          S.box(Math.min(xa, xb), -0.02, Math.min(za, zb), Math.max(xa, xb), 0.0, Math.max(za, zb), '#f2f2f2');
        }
      }
    }
  }

  // ---------------- instanced containers / boats / umbrellas ----------------
  contGeo() { if (!this._cg) this._cg = new THREE.BoxGeometry(CL, CHT, CW).translate(0, CHT / 2, 0); return this._cg; }
  contMat() { if (!this._cm) this._cm = atmoMat(new THREE.MeshStandardMaterial({ map: containerTexture(), roughness: 0.62, metalness: 0.25 }), 'hbCont'); return this._cm; }
  buildContainers() {
    if (!this.cont.length) return;
    const mesh = new THREE.InstancedMesh(this.contGeo(), this.contMat(), this.cont.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    this.cont.forEach((c, i) => {
      q.setFromAxisAngle(_Y, c.ry); p.set(c.x, c.y, c.z);
      m.compose(p, q, s); mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(c.col));
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.scene.add(mesh);
    this.containerMesh = mesh;
  }
  buildBoats() {
    const geos = [motorYacht(), sailBoat(), speedBoat(), swanBoat()];
    const mat = bobMat('hbBoat');
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    geos.forEach((g, k) => {
      const list = this.boats[k] || [];
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((b, i) => {
        q.setFromAxisAngle(_Y, b.ry); p.set(b.x, b.y !== undefined ? b.y : -1.15, b.z); s.set(b.s, b.s, b.s);
        m.compose(p, q, s); mesh.setMatrixAt(i, m);
      });
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.scene.add(mesh);
      // solid hulls: a row of posts along each boat from bow to stern (one post at the middle let a jet ski cut
      // straight through a yacht's bow and stern)
      if (k < 3) for (const b of list) {
        const hl = [6.5, 5.5, 4.0][k] * b.s, hw = [2.1, 1.8, 1.3][k] * b.s, ax = Math.cos(b.ry), az = -Math.sin(b.ry);
        const n = Math.max(2, Math.round((hl - hw) * 2 / (hw * 1.1)) + 1);
        for (let i = 0; i < n; i++) {
          const u = -(hl - hw) + (2 * (hl - hw) * i) / (n - 1), r = hw * (1 - 0.35 * Math.max(0, u / hl) ** 2);
          this.statics.add({ kind: 'cyl', x: b.x + ax * u, z: b.z + az * u, r, minY: -3, maxY: 2.4 });
        }
      }
    });
    // beach umbrellas: white poles + coloured canopies + towels
    if (this.umb.length) {
      const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.3, 5).translate(0, 1.15, 0);
      const canopy = new THREE.ConeGeometry(1.35, 0.55, 10, 1, true).translate(0, 2.25, 0);
      const towel = new THREE.BoxGeometry(0.95, 0.02, 1.85).translate(1.3, 0.01, 0.4);
      const mk = (geo, mat2, count) => { const im = new THREE.InstancedMesh(geo, mat2, count); im.castShadow = true; im.receiveShadow = true; this.scene.add(im); return im; };
      const pm = mk(pole, atmoMat(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }), 'hbPole'), this.umb.length);
      const cm = mk(canopy, atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), 'hbCanopy'), this.umb.length);
      const tm = mk(towel, atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'hbTowel'), this.umb.length);
      const e = new THREE.Euler(), col = new THREE.Color();
      this.umb.forEach((u, i) => {
        const gy = -0.05 + beachHeight(Math.max(0, islandDist(u.x, u.z)));
        e.set(u.tilt, u.ry, u.tilt * 0.5, 'YXZ'); q.setFromEuler(e); p.set(u.x, gy, u.z); s.set(1, 1, 1);
        m.compose(p, q, s);
        pm.setMatrixAt(i, m); cm.setMatrixAt(i, m);
        e.set(0, u.ry, 0); q.setFromEuler(e); m.compose(p, q, s); tm.setMatrixAt(i, m);
        cm.setColorAt(i, col.set(u.col)); tm.setColorAt(i, col.set(u.towel));
      });
      for (const im of [pm, cm, tm]) im.computeBoundingSphere();
    }
  }

  update(dt) {
    this.anim += dt;
    const t = this.anim;
    if (this.beam) this.beam.rotation.y = t * 0.55;
    if (this.towerLights) this.towerLights.visible = (t % 1.6) < 0.8;
    if (this.jet) this.jet.scale.y = 1 + Math.sin(t * 3.1) * 0.06;
    // ship-to-shore cranes: trolley out over the ship, pick, carry to the quay lane, drop, return
    for (const c of this.cranes) {
      const u = ((t / 46) + c.phase) % 1;
      let tz, drop, loaded;
      const lerp = (a, b, k) => a + (b - a) * (k < 0 ? 0 : k > 1 ? 1 : k);
      const ease = (k) => k * k * (3 - 2 * k);
      if (u < 0.28) { tz = lerp(781, 826, ease(u / 0.28)); drop = 7; loaded = false; }
      else if (u < 0.4) { tz = 826; drop = lerp(7, 11, ease((u - 0.28) / 0.12)); loaded = false; }
      else if (u < 0.52) { tz = 826; drop = lerp(11, 7, ease((u - 0.4) / 0.12)); loaded = true; }
      else if (u < 0.8) { tz = lerp(826, 781, ease((u - 0.52) / 0.28)); drop = 7; loaded = true; }
      else if (u < 0.9) { tz = 781; drop = lerp(7, 31, ease((u - 0.8) / 0.1)); loaded = true; }
      else { tz = 781; drop = lerp(31, 7, ease((u - 0.9) / 0.1)); loaded = false; }
      const ty = c.yTop - 0.1;
      c.trolley.position.set(c.x, ty, tz);
      c.spreader.position.set(c.x, ty - drop, tz);
      c.cables.position.set(c.x, ty - 0.85 - drop / 2, tz);
      c.cables.scale.set(1, Math.max(0.1, drop - 3.5), 1);
      c.load.visible = loaded;
      c.load.position.set(c.x, ty - drop - 0.55 - CHT, tz);
    }
    // lifts (ship bridge, Sky Tower elevator)
    const P = G.player;
    if (!P || G.mode !== 'play' || P.vehicle || P.state !== 'foot' || !G.hud || this.riding) return;
    for (const L of this.lifts) {
      for (const [from, to, label, toast] of [[L.a, L.b, L.upLabel, L.upToast], [L.b, L.a, L.downLabel, L.downToast]]) {
        if (Math.abs(P.pos.y - from.y) > 2.2 || Math.hypot(P.pos.x - from.x, P.pos.z - from.z) > 2.4) continue;
        G.hud.actionPrompt = `<span class="kc">E</span> ${label}`;
        if (G.input.hit('KeyE') && !G.uiOpen) this.ride(to, toast);
        return;
      }
    }
  }

  ride(to, toast) {
    const P = G.player;
    this.riding = true;
    if (G.hud) G.hud.fade(true);
    if (G.audio && G.audio.click) G.audio.click();
    setTimeout(() => {
      P.pos.set(to.x, to.y + 0.05, to.z);
      P.vel.set(0, 0, 0);
      P.heading = to.h;
      if (G.cam) G.cam.yaw = P.heading + Math.PI;
      if (G.hud) { G.hud.fade(false); if (toast) G.hud.toast(toast, 3.5); }
      this.riding = false;
    }, 700);
  }
}

const _Y = new THREE.Vector3(0, 1, 0);

// ---------- quay surface: big concrete slabs, rust, yellow edge line, lane markings ----------
function quayMaterial() {
  return atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }), 'hbQuay', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vQW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vQW;
        uniform float uWet;
        float qh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float qn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(qh(i), qh(i + vec2(1.0, 0.0)), u.x), mix(qh(i + vec2(0.0, 1.0)), qh(i + vec2(1.0, 1.0)), u.x), u.y); }
        float qband(float x, float a, float b){ float w = max(fwidth(x), 1e-4); return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 qp = vQW.xz;
        vec2 tl = fract(qp / 7.5);
        float j = max(qband(tl.x, 0.0, 0.006), qband(tl.y, 0.0, 0.006));
        vec3 qc = vec3(0.5, 0.49, 0.47) * (0.82 + 0.25 * qn(qp * 0.08) + 0.08 * qn(qp * 1.7)) * (1.0 - j * 0.35);
        qc *= 1.0 - smoothstep(0.62, 0.85, qn(qp * 0.21 + 5.0)) * 0.28;
        qc = mix(qc, vec3(0.42, 0.26, 0.15), smoothstep(0.7, 0.9, qn(qp * 0.5 + 11.0)) * 0.25);
        float edge = qband(vQW.z, ${(PORT_Q.z1 - 1.6).toFixed(2)}, ${(PORT_Q.z1 - 1.25).toFixed(2)});
        float lane = qband(vQW.z, 764.6, 764.8) + qband(vQW.z, 796.0, 796.2);
        float dash = step(0.5, fract(vQW.x / 6.0));
        qc = mix(qc, vec3(0.85, 0.66, 0.1), max(edge, lane * dash) * 0.92);
        diffuseColor.rgb = qc * mix(1.0, 0.62, uWet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, 0.25, uWet);');
  });
}

// ---------- boat models (bow toward +x local, waterline at y = 0.6) ----------
function hullShape(acc, L, W, H, col, stripe) {
  // tapered bow from x = L*0.2 to L*0.5
  const xs = -L / 2, xm = L * 0.18, xe = L / 2;
  const P = (x, y, z) => [x, y, z];
  const sec = (x, w, y) => [P(x, y, -w), P(x, y, w)];
  const top = 0.6 + H, bot = 0.0;
  // sides
  const segs = [[xs, W, W * 0.85], [xm, W, W * 0.85], [xe - 1.2, W * 0.45, W * 0.25], [xe, 0.08, 0.05]];
  for (let k = 0; k < segs.length - 1; k++) {
    const [xa, wa, wba] = segs[k], [xb, wb, wbb] = segs[k + 1];
    for (const s of [-1, 1]) {
      const a0 = [xa, bot, s * wba], a1 = [xb, bot, s * wbb], b0 = [xa, top, s * wa], b1 = [xb, top, s * wb];
      if (s > 0) acc.quad(a0, a1, b1, b0, rgb(col)); else acc.quad(a1, a0, b0, b1, rgb(col));
      const m0 = [xa, 0.62, s * (wa * 0.97 + 0.02)], m1 = [xb, 0.62, s * (wb * 0.97 + 0.02)], n0 = [xa, 0.82, s * (wa * 0.98 + 0.02)], n1 = [xb, 0.82, s * (wb * 0.98 + 0.02)];
      if (s > 0) acc.quad(m0, m1, n1, n0, rgb(stripe)); else acc.quad(m1, m0, n0, n1, rgb(stripe));
    }
    // deck
    acc.quad([xa, top, wa], [xb, top, wb], [xb, top, -wb], [xa, top, -wa], rgb('#efe9dc'));
  }
  // transom
  acc.quad([xs, bot, -W * 0.85], [xs, bot, W * 0.85], [xs, top, W], [xs, top, -W], rgb(col));
}
function motorYacht() {
  const a = new Acc();
  hullShape(a, 13, 2.1, 1.4, '#f6f6f2', '#1f3a5c');
  a.box(-4.5, 2.0, -1.7, 2.2, 3.4, 1.7, '#f6f6f2');
  a.box(-4.3, 2.5, -1.72, 2.0, 3.1, 1.72, '#22313f');
  a.box(-3.2, 3.4, -1.4, 0.6, 4.4, 1.4, '#f6f6f2');
  a.box(-3.0, 3.9, -1.42, 0.4, 4.3, 1.42, '#22313f');
  a.box(-2.6, 4.4, -0.1, -2.4, 5.4, 0.1, '#d8d8d2');
  return a.geo();
}
function sailBoat() {
  const a = new Acc();
  hullShape(a, 11, 1.8, 1.1, '#f2f0ea', '#a8322e');
  a.box(-3, 1.7, -1.1, 1.2, 2.4, 1.1, '#f2f0ea');
  a.box(-2.8, 1.95, -1.12, 1.0, 2.2, 1.12, '#22313f');
  a.box(1.4, 1.7, -0.08, 1.56, 15.5, 0.08, '#d8d8d2');
  a.box(-3.6, 3.0, -0.07, 1.4, 3.15, 0.07, '#d8d8d2');
  a.box(-3.4, 3.15, -0.18, 1.3, 3.6, 0.18, '#2f5d8a'); // furled sail cover
  return a.geo();
}
function speedBoat() {
  const a = new Acc();
  hullShape(a, 8, 1.3, 0.9, '#f4f4f0', '#d35400');
  a.box(-1.0, 1.5, -1.1, 0.6, 2.0, 1.1, '#22313f');
  a.box(-2.6, 1.5, -1.0, -1.4, 1.95, 1.0, '#c9b38f');
  return a.geo();
}
function swanBoat() {
  const a = new Acc();
  a.box(-1.2, 0.4, -0.8, 1.2, 1.0, 0.8, '#f8f8f8');
  a.box(-0.8, 1.0, -0.7, 0.4, 1.5, 0.7, '#f8f8f8');
  a.beam([1.0, 0.9, 0], [1.5, 2.2, 0], 0.32, '#f8f8f8');
  a.beam([1.5, 2.2, 0], [1.9, 2.1, 0], 0.22, '#f39c12');
  return a.geo();
}
