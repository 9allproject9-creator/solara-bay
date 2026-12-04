// Enterable shops on their own lots: convenience stores, diners, gun shops, a boutique and the player's safehouse.
// The building stands here always: walls, roof, the storefront's glass, mullions and door frame (the safehouse: its
// front wall with two windows), sliding glass doors, the lit sign, collision, and a plain stand-in room behind the
// glass for while the real one is not built. The real room (floor, walls, ceiling, lights, every fitting and piece of
// furniture, the clerk and the customers) is built and dropped by the unit system (world/units.js) like the shops in
// the towers' ground floors. Counter prompts, menus and the robbery logic for both kinds of shop live here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { CURB_H, LOT_HALF, SHOPS } from './layout.js';
import { clamp } from '../core/math.js';
import { KINDS } from './unitkinds.js';

const W2 = 10, D = 13, TOP = 5.1;          // the building: half width, depth, roof top
const ROOM_W = 19.6, ROOM_D = 12.8;        // the room inside, in the units' frame (its walls 2 cm inside the building's)
const GLASS = 9.4, HDR = 3.4, HC = 4.15;   // the storefront glass's half width, the header's underside, the ceiling
const WINDOWS = [[-7, -3], [3, 7]];        // the safehouse's front windows (sill 1.2 m, head 2.8 m)

function signTexture(name, sub, color) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0a10'; g.fillRect(0, 0, 1024, 192);
  g.strokeStyle = color; g.globalAlpha = 0.5; g.lineWidth = 6; g.strokeRect(10, 10, 1004, 172); g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '86px "Black Han Sans", "Malgun Gothic", sans-serif';
  g.shadowColor = color; g.shadowBlur = 28; g.fillStyle = color;
  g.fillText(name, 512, 84);
  g.shadowBlur = 6; g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; g.fillText(name, 512, 84);
  g.globalAlpha = 1; g.shadowBlur = 12;
  g.font = '700 30px "Big Shoulders Display", sans-serif'; g.fillStyle = color;
  g.fillText(sub, 512, 152);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 12;
  return t;
}

// outside colour, sign; the stand-in room's floor, walls, ceiling and lamps (as the real room's, units.js STY)
const STYLE = {
  store: { ext: '#d9573b', sign: '#ffd23f', sub: 'OPEN 24 HOURS', floor: '#dcdad3', wall: '#ece9e1', ceil: '#f2f2ee', lamp: '#f2f8ff' },
  diner: { ext: '#3fa7a0', sign: '#ff5fa2', sub: 'BURGERS · SHAKES · PIE', floor: '#f2f2ee', wall: '#f4e3c4', ceil: '#f6f2ea', lamp: '#fff1d6' },
  guns: { ext: '#2c2f33', sign: '#ff4545', sub: 'FIREARMS · AMMO · ARMOR', floor: '#8f8b84', wall: '#b8b0a2', ceil: '#7a7d82', lamp: '#fff1d6' },
  clothes: { ext: '#c9a0dc', sign: '#7be3ff', sub: 'COASTAL FASHION', floor: '#c9a27c', wall: '#f3eee8', ceil: '#ffffff', lamp: '#fff1d6' },
  safehouse: { ext: '#8a9aa6', sign: '#93f2ad', sub: 'HOME', floor: '#9a7650', wall: '#ece6da', ceil: '#f6f3ec', lamp: '#ffd9a0' },
};
const STAFF = { store: '점원', diner: '종업원', guns: '총포상 주인', clothes: '점원' };

class Acc {
  constructor() { this.list = []; }
  box(x0, x1, y0, y1, z0, z1, hex, k = 1) {
    const g = new THREE.BoxGeometry(Math.max(0.001, x1 - x0), Math.max(0.001, y1 - y0), Math.max(0.001, z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    g.deleteAttribute('uv');
    const c = new THREE.Color(hex).multiplyScalar(k);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.list.push(g.toNonIndexed());
  }
  mesh(mat) { return this.list.length ? new THREE.Mesh(mergeGeometries(this.list, false), mat) : null; }
}

export class Interiors {
  constructor(scene, blocks, statics, units) {
    this.scene = scene;
    this.statics = statics;
    this.shops = [];
    const solid = new Acc(), glass = new Acc();
    for (const b of blocks) if (b.shop) this.shops.push(this.build(b, solid, glass));
    const m1 = solid.mesh(atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 })));
    if (m1) { m1.castShadow = true; m1.receiveShadow = true; scene.add(m1); }
    this.glassMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0xbfd9e6, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.2, depthWrite: false }));
    const m3 = glass.mesh(this.glassMat); if (m3) { m3.renderOrder = 6; scene.add(m3); }
    // the stand-in rooms (unlit colours, as a lit room reads through glass from the street): one mesh each, hidden
    // while the unit system has the real room built
    const lodMat = atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }));
    for (const s of this.shops) {
      const m = s.lodAcc.mesh(lodMat);
      s.lodAcc = null;
      if (m) { scene.add(m); s.lodHide = (h) => { m.visible = !h; }; }
    }
    // sliding doors: two glass leaves per shop
    const doorGeo = new THREE.BoxGeometry(1, 3.0, 0.05);
    for (const s of this.shops) {
      s.doors = [0, 1].map(() => { const m = new THREE.Mesh(doorGeo, this.glassMat); m.renderOrder = 6; scene.add(m); return m; });
      s.doorOpen = 0;
      this.placeDoors(s);
    }
    this.cash = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.22), atmoMat(new THREE.MeshStandardMaterial({ color: 0x2f7d46, emissive: 0x2a8a4a, emissiveIntensity: 0.6, roughness: 0.6 })));
    this.cash.visible = false;
    scene.add(this.cash);
    this.cur = null;
    if (units) units.addLegacy(this.shops);
  }

  // local shop frame: a along the storefront (right as seen from the street), d inward from the front
  frame(b) {
    const f = b.shop.face, L = LOT_HALF - 0.3;
    if (f === 'W') return { ox: b.cx - L, oz: b.cz, rx: 0, rz: 1, ix: 1, iz: 0 };
    if (f === 'E') return { ox: b.cx + L, oz: b.cz, rx: 0, rz: -1, ix: -1, iz: 0 };
    if (f === 'S') return { ox: b.cx, oz: b.cz + L, rx: 1, rz: 0, ix: 0, iz: -1 };
    return { ox: b.cx, oz: b.cz - L, rx: -1, rz: 0, ix: 0, iz: 1 };
  }

  build(b, solid, glass) {
    const sh = b.shop, kind = sh.kind, st = STYLE[kind], F = this.frame(b), home = kind === 'safehouse';
    const P = (a, d) => [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d];
    const y0 = CURB_H, ext = st.ext, dark = '#2a2c30', frameC = '#1c1d20';
    const lod = new Acc();
    // local box -> world AABB (collide: a static box too, reaching below ground when it stands on it)
    const B = (acc, a0, a1, d0, d1, ya, yb, hex, k = 1, collide = false) => {
      const [x0, z0] = P(a0, d0), [x1, z1] = P(a1, d1);
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minZ = Math.min(z0, z1), maxZ = Math.max(z0, z1);
      if (acc) acc.box(minX, maxX, y0 + ya, y0 + yb, minZ, maxZ, hex, k);
      if (collide) this.statics.add({ kind: 'box', minX, maxX, minZ, maxZ, minY: y0 + ya - (ya < 0.1 ? 1 : 0), maxY: y0 + yb, building: true });
    };
    // the door: off to one side like the units' (the safehouse's in the middle of its front)
    const dA = home ? 0 : ((b.seed >>> 3) & 1 ? 1 : -1) * (ROOM_W / 2 - 2.1), dg0 = dA - 0.95, dg1 = dA + 0.95;
    const shop = {
      b, kind, name: sh.name, F, P, robbedAt: -999, greeted: false, uw: ROOM_W, ud: ROOM_D, doorA: dA,
      glassW: home ? 0 : GLASS, windows: home ? WINDOWS : null, seed: b.seed + 11, staffLabel: STAFF[kind] || null,
      staff: null, counter: null, noRob: home,
    };
    // ---- the building: walls, corner pillars, the header, roof and parapets ----
    B(solid, -W2, W2, D - 0.3, D, 0, TOP, ext, 0.9, true);
    B(solid, -W2, -W2 + 0.3, 0.28, D - 0.3, 0, TOP, ext, 0.9, true);
    B(solid, W2 - 0.3, W2, 0.28, D - 0.3, 0, TOP, ext, 0.9, true);
    B(solid, -W2, -GLASS, 0, 0.28, 0, TOP, ext, 0.8, true);
    B(solid, GLASS, W2, 0, 0.28, 0, TOP, ext, 0.8, true);
    B(solid, -GLASS, GLASS, 0, 0.28, HDR, TOP, ext, 0.75);
    B(solid, -W2 + 0.3, W2 - 0.3, 0.28, D - 0.3, HC + 0.06, TOP, '#6d6a66');
    {
      const [x0, z0] = P(-W2, 0), [x1, z1] = P(W2, D);
      this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0 + HC + 0.05, maxY: y0 + TOP + 0.3, building: true });
    }
    B(solid, -W2, W2, 0, 0.3, TOP, TOP + 0.35, ext, 0.7);
    B(solid, -W2, W2, D - 0.3, D, TOP, TOP + 0.35, ext, 0.7);
    for (const s of [-1, 1]) B(solid, s > 0 ? W2 - 0.3 : -W2, s > 0 ? W2 : -W2 + 0.3, 0.3, D - 0.3, TOP, TOP + 0.35, ext, 0.7);
    // a condenser and a hatch on the roof
    B(solid, -6.2, -4.8, 8.4, 9.3, TOP, TOP + 0.85, '#b9bcc0');
    B(solid, -6.15, -4.85, 8.38, 8.4, TOP + 0.12, TOP + 0.75, '#3a3c40');
    B(solid, 3.6, 4.5, 10.2, 11.1, TOP, TOP + 0.22, '#5a5d62');
    // ---- the front ----
    if (!home) {
      // kick plates, the glass, mullions where units.js puts them (the sun through the glass is cut by them there)
      for (const [a0, a1] of [[-GLASS, dg0], [dg1, GLASS]]) {
        if (a1 - a0 < 0.05) continue;
        B(solid, a0, a1, 0.02, 0.28, 0, 0.42, dark);
        B(glass, a0, a1, 0.13, 0.17, 0.42, HDR, '#ffffff');
        const step = Math.max(1.4, (a1 - a0) / Math.max(1, Math.round((a1 - a0) / 2.2)));
        for (let a = a0; a <= a1 + 0.01; a += step) B(solid, a - 0.05, a + 0.05, 0.08, 0.22, 0.42, HDR, dark);
        B(null, a0, a1, 0.02, 0.3, 0, HDR, null, 1, true);
      }
    } else {
      // the safehouse: a rendered front wall round two windows (black steel frames with a mullion and a transom, a
      // stone sill outside) and the door
      const wall = (a0, a1, ya, yb) => { if (a1 - a0 > 0.005 && yb - ya > 0.005) B(solid, a0, a1, 0, 0.28, ya, yb, ext, 0.85); };
      const cuts = [...WINDOWS.map(([a0, a1]) => [a0, a1, 1.2, 2.8]), [dg0 - 0.06, dg1 + 0.06, 0, HDR]].sort((p, q) => p[0] - q[0]);
      let a = -GLASS;
      for (const [a0, a1, ya, yb] of cuts) { wall(a, a0, 0, HDR); wall(a0, a1, 0, ya); wall(a0, a1, yb, HDR); a = a1; }
      wall(a, GLASS, 0, HDR);
      const fc = '#1d1e20';
      for (const [a0, a1] of WINDOWS) {
        const m = (a0 + a1) / 2;
        B(glass, a0, a1, 0.13, 0.17, 1.2, 2.8, '#ffffff');
        B(solid, a0, a0 + 0.05, 0.1, 0.2, 1.2, 2.8, fc);
        B(solid, a1 - 0.05, a1, 0.1, 0.2, 1.2, 2.8, fc);
        B(solid, a0 + 0.05, a1 - 0.05, 0.1, 0.2, 2.75, 2.8, fc);
        B(solid, a0 + 0.05, a1 - 0.05, 0.1, 0.2, 1.2, 1.25, fc);
        B(solid, m - 0.025, m + 0.025, 0.11, 0.19, 1.25, 2.75, fc);
        B(solid, a0 + 0.05, a1 - 0.05, 0.11, 0.19, 2.22, 2.26, fc);
        B(solid, a0 - 0.08, a1 + 0.08, -0.06, 0.1, 1.14, 1.205, '#cfcac0');
      }
      B(null, -GLASS, dg0 - 0.06, 0, 0.3, 0, HDR, null, 1, true);
      B(null, dg1 + 0.06, GLASS, 0, 0.3, 0, HDR, null, 1, true);
    }
    // the door frame and threshold
    B(solid, dg0 - 0.06, dg0, 0.05, 0.25, 0, HDR, frameC);
    B(solid, dg1, dg1 + 0.06, 0.05, 0.25, 0, HDR, frameC);
    B(solid, dg0 - 0.06, dg1 + 0.06, 0.05, 0.25, 3.05, HDR, frameC);
    B(solid, dg0, dg1, 0.0, 0.25, -0.02, 0.01, '#3a3d44');
    // ---- the stand-in room: floor, walls in two bands, the ceiling with its lights, linings, and the room's main
    // pieces as blocks of their colours where units.js puts them (x: from the counter-side wall) ----
    const iw = W2 - 0.3, i0 = 0.28, i1 = D - 0.3;
    const Lb = (a0, a1, d0, d1, ya, yb, c, k = 0.6) => B(lod, Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), ya, yb, c, k);
    Lb(-iw, iw, i0, i1, 0, 0.015, st.floor, 0.5);
    for (const [ya, yb, kk] of [[0, 1.3, 0.46], [1.3, HC, 0.64]]) {
      Lb(-iw, -iw + 0.01, i0, i1, ya, yb, st.wall, kk);
      Lb(iw - 0.01, iw, i0, i1, ya, yb, st.wall, kk);
      Lb(-iw, iw, i1 - 0.01, i1, ya, yb, st.wall, kk);
    }
    Lb(-iw, iw, i0, i1, HC, HC + 0.04, st.ceil, 0.62);
    Lb(-iw, iw, i0, i0 + 0.01, HDR, HC, home ? st.wall : dark, 0.6);
    if (!home) for (const s of [-1, 1]) Lb(s * GLASS, s * iw, i0, i0 + 0.01, 0, HDR, dark, 0.6);
    const sg = dA > 0 ? -1 : 1, X = (x) => sg * (iw - 0.02) - sg * x, bk = i1 - 0.02;
    if (kind === 'store') {
      Lb(X(0), X(3.2), 2.05, 2.7, 0, 1.0, '#f4f3ee', 0.7);
      Lb(X(0), X(3.2), 3.6, 4.34, 0, 2.2, '#3a3c40');
      Lb(X(1.6), X(18.8), bk - 0.7, bk, 0, 2.1, '#2a2b2e');
      Lb(X(1.7), X(18.7), bk - 0.72, bk - 0.7, 0.2, 1.95, '#cfefff', 1.5);
      for (const d of [5.4, 7.8]) {
        Lb(X(5), X(16), d - 0.42, d + 0.42, 0, 1.5, '#c3c6ca');
        for (const [ya, c] of [[0.2, '#e8302f'], [0.62, '#f2b705'], [1.04, '#2d7ac9']]) Lb(X(5.05), X(15.95), d - 0.44, d + 0.44, ya, ya + 0.3, c, 0.5);
      }
    } else if (kind === 'diner') {
      Lb(-iw + 1.5, iw - 1.5, bk - 2.6, bk - 1.95, 0, 1.05, '#c0392b', 0.65);
      Lb(-iw + 0.6, iw - 0.6, bk - 0.62, bk, 0, 0.92, '#d9dde3');
      Lb(-iw, iw, bk - 0.02, bk, 1.34, 1.98, '#ffcf8a', 1.2);
      for (const s of [-1, 1]) Lb(s * (iw - 0.5), s * (iw - 1.3), 2.2, bk - 3.6, 0, 1.14, '#c0392b', 0.55);
      for (let a = -6.8; a < 6.9; a += 1.9) for (let d = 1.9; d < 7.6; d += 2.2) if (Math.abs(a - dA) > 1.6 || d > 3.3) Lb(a - 0.35, a + 0.35, d - 0.35, d + 0.35, 0, 0.75, '#f2f0ea', 0.7);
    } else if (kind === 'guns') {
      Lb(X(0), X(12.4), 8.35, 8.97, 0, 0.45, '#3a2a20');
      Lb(X(0), X(12.4), 8.36, 8.96, 0.45, 0.63, '#6e2226', 0.75);
      Lb(X(0.25), X(12.3), bk - 0.5, bk, 0, 0.9, '#232427');
      Lb(X(0.25), X(12.3), bk - 0.04, bk, 0.95, 3.45, '#9a7a58', 0.55);
      Lb(X(0), X(0.36), 1.9, 7.6, 0, 2.1, '#c9a24a', 0.45);
      for (const d of [2.9, 4.9]) Lb(X(9), X(12), d - 0.28, d + 0.28, 0.75, 1.62, '#4a5236', 0.6);
      Lb(X(18.7), X(19.34), 2.55, 7.45, 0, 1.52, '#1f2a24', 0.6);
    } else if (kind === 'clothes') {
      for (const s of [-1, 1]) Lb(s * (iw - 0.02), s * (iw - 0.45), 1.6, bk - 1.0, 0.6, 1.75, '#c9a46a', 0.5);
      for (const [a, d, c] of [[-4.5, 3.4, '#3d85c6'], [0, 3.4, '#e07a5f'], [4.5, 5.8, '#81b29a'], [-4.5, 6.2, '#f2c14e'], [0, 7.4, '#1f2a44']]) Lb(a - 1.5, a + 1.5, d - 0.28, d + 0.28, 0.8, 1.62, c, 0.6);
      Lb(X(0.2), X(3.4), bk - 2.4, bk - 1.8, 0, 1.0, '#f2ede6', 0.7);
    } else {
      Lb(-iw, -3.6, 6.5, 6.7, 0, 2.6, st.wall, 0.62);
      Lb(-7.9, -5.1, 2.8, 3.62, 0, 0.84, '#56616b', 0.6);
      Lb(-7.4, -5.6, 4.44, 5.06, 0, 0.42, '#6b4a33', 0.6);
      Lb(2.0, 8.76, bk - 0.62, bk, 0, 0.9, '#3a4a42', 0.6);
      Lb(2.0, 8.76, bk - 0.36, bk, 1.48, 2.28, '#3a4a42', 0.6);
      Lb(3.4, 6.8, bk - 2.85, bk - 1.95, 0, 0.92, '#e8e4dc', 0.65);
      Lb(4.5, 6.5, 4.5, 5.5, 0.71, 0.75, '#8a6a4a', 0.6);
      Lb(-7.0, -5.0, bk - 2.15, bk, 0, 0.62, '#e9e4da', 0.65);
    }
    const lw = home ? 0.09 : 0.5, ld = home ? 0.09 : 0.25;
    for (const a of [-6.4, -3.2, 0, 3.2, 6.4]) for (const d of [3.2, 6.6, 10]) B(lod, a - lw, a + lw, d - ld, d + ld, HC - 0.012, HC - 0.002, st.lamp, home ? 1.5 : 2.0);
    shop.lodAcc = lod;
    // ---- the sign on the header ----
    {
      const tex = signTexture(sh.name, st.sub, st.sign);
      const [sx, sz] = P(0, -0.02);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 1.95), atmoMat(new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff })));
      m.position.set(sx, y0 + HDR + 1.02, sz);
      m.rotation.y = Math.atan2(-F.ix, -F.iz);
      this.scene.add(m);
      shop.signMesh = m;
    }
    // where the room is (prompts, the lens, people), the entrance, the way in
    const [ix0, iz0] = P(-W2 + 0.3, 0.3), [ix1, iz1] = P(W2 - 0.3, D - 0.3);
    shop.box = { minX: Math.min(ix0, ix1), maxX: Math.max(ix0, ix1), minZ: Math.min(iz0, iz1), maxZ: Math.max(iz0, iz1) };
    const [cx, cz] = P(0, D / 2);
    shop.center = { x: cx, y: y0 + HC - 0.6, z: cz };
    const [ex, ez] = P(dA, -2.5);
    shop.entrance = { x: ex, z: ez };
    shop.inward = Math.atan2(F.ix, F.iz);
    return shop;
  }

  placeDoors(s) {
    const o = s.doorOpen;
    for (let i = 0; i < 2; i++) {
      const [x, z] = s.P(s.doorA + (i ? 1 : -1) * (0.48 + o * 0.9), 0.15);
      const m = s.doors[i];
      m.position.set(x, CURB_H + 1.52, z);
      m.rotation.y = Math.atan2(-s.F.rz, s.F.rx);
      m.scale.set(0.95, 1, 1);
    }
  }

  inside(s, x, z, pad = 0) {
    return x > s.box.minX - pad && x < s.box.maxX + pad && z > s.box.minZ - pad && z < s.box.maxZ + pad;
  }

  nearestShop(x, z) {
    let best = null, bd = 1e9;
    for (const s of this.shops) { const d = Math.hypot(s.center.x - x, s.center.z - z); if (d < bd) { bd = d; best = s; } }
    if (G.units) for (const s of G.units.active) { const d = Math.hypot(s.center.x - x, s.center.z - z); if (d < bd) { bd = d; best = s; } }
    return [best, bd];
  }

  update(dt) {
    const P = G.player;
    if (!P) return;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    // the old shops' sliding doors open for the player or anyone at them (the units' own: world/units.js)
    for (const sh of this.shops) {
      const [dx, dz] = sh.P(sh.doorA, 0.15);
      const far = Math.hypot(dx - px, dz - pz) > 60;
      if (far && sh.doorOpen === 0) continue;
      let near = !far && !P.vehicle && Math.hypot(P.pos.x - dx, P.pos.z - dz) < 3.6;
      if (!near && !far && G.peds) for (const c of G.peds.list) { if (Math.abs(c.pos.x - dx) < 2.5 && Math.abs(c.pos.z - dz) < 2.5 && !c.isDown) { near = true; break; } }
      const target = near ? 1 : 0;
      if (Math.abs(sh.doorOpen - target) > 0.001) { sh.doorOpen = clamp(sh.doorOpen + Math.sign(target - sh.doorOpen) * dt * 2.2, 0, 1); this.placeDoors(sh); }
    }
    const [s, d] = this.nearestShop(px, pz);
    this.cur = null;
    if (!s) return;
    const inShop = !P.vehicle && this.inside(s, P.pos.x, P.pos.z);
    if (inShop) {
      this.cur = s;
      if (!s.greeted && s.clerk && !s.clerk.dead) {
        s.greeted = true;
        const greet = s.isUnit ? KINDS[s.kind].greet : ({ store: 'clerkGreet', diner: 'dinerGreet', guns: 'gunGreet', clothes: 'clothesGreet' }[s.kind] || 'clerkGreet');
        if (greet) s.clerk.say(greet, { priority: 2, cooldown: 20000 });
        if (G.hud) G.hud.toast(s.isUnit && !s.menu ? `<b>${s.name}</b>` + (s.elevator ? ' · 안쪽 엘리베이터에서 <span class="kc">E</span> 를 누르면 옥상으로 올라가요.' : '') : `<b>${s.name}</b> · 카운터 앞에서 <span class="kc">E</span> 를 누르면 이용할 수 있어요.`);
      }
    } else if (d > 25) s.greeted = false;
    if (inShop && !s.greeted && s.isUnit && !s.clerk) { s.greeted = true; if (G.hud) G.hud.toast(`<b>${s.name}</b>` + (s.elevator ? ' · 안쪽 엘리베이터에서 <span class="kc">E</span> 를 누르면 옥상으로 올라가요.' : ''), 3.5); }
    this.updateRobbery(s, dt, inShop);
    // interaction prompt
    if (G.hud) {
      let prompt = '';
      if (inShop && s.counter && !s.rob && (!s.isUnit || s.menu)) {
        const [cx, cz] = s.P(s.counter.a, s.counter.d - 1.0);
        if (Math.hypot(P.pos.x - cx, P.pos.z - cz) < 2.2 && (s.kind === 'safehouse' || (s.clerk && !s.clerk.dead))) {
          prompt = `<span class="kc">E</span> ${s.kind === 'safehouse' ? '저장 · 잠자기 · 옷장' : s.kind === 'guns' ? '무기 구매' : s.kind === 'clothes' ? '옷 구매' : s.kind === 'hotel' ? '객실 · 저장' : '메뉴 보기'}`;
          if (G.input.hit('KeyE') && !G.uiOpen) G.shop.open(s);
        }
      }
      if (inShop && s.elevator && !prompt) {
        const [ex, ez] = s.P(s.elevator.a, s.elevator.d);
        if (Math.hypot(P.pos.x - ex, P.pos.z - ez) < 2.0) {
          prompt = '<span class="kc">E</span> 엘리베이터 타고 옥상으로';
          if (G.input.hit('KeyE') && !G.uiOpen && G.units) G.units.ride(s, true);
        }
      }
      G.hud.missionPrompt = prompt;
    }
  }


  // aim at the clerk -> hands up -> money from the register onto the counter -> grab it -> police
  updateRobbery(s, dt, inShop) {
    const P = G.player;
    const c = s.clerk;
    if (!c || c.dead || s.kind === 'safehouse' || s.noRob) { if (s.rob) { this.cash.visible = false; s.rob = null; } return; }
    const R = s.rob;
    const aimingAt = () => {
      if (!P.aiming || P.weapon.melee || !inShop) return false;
      const cam = G.camera.position, dir = new THREE.Vector3();
      G.cam.aimDir(dir);
      const tx = c.pos.x - cam.x, ty = c.pos.y + 1.3 - cam.y, tz = c.pos.z - cam.z;
      const L = Math.hypot(tx, ty, tz);
      return L < 16 && (tx * dir.x + ty * dir.y + tz * dir.z) / L > 0.94;
    };
    if (!R) {
      if (aimingAt()) {
        if (G.time - s.robbedAt < 240) {
          c.human.action('handsup', 2.5);
          if (G.hud && !s.robNote) { s.robNote = true; G.hud.toast('계산대가 비어 있어요. 조금 뒤에 다시 털 수 있어요.'); setTimeout(() => { s.robNote = false; }, 6000); }
          return;
        }
        s.rob = { stage: 'hands', t: 0, total: 0 };
        c.human.action('handsup', 999);
        c.say(s.kind === 'bank' ? 'tellerRobbed' : 'clerkRobbed', { priority: 3, range: 40, cooldown: 2000 });
        if (G.speech) setTimeout(() => G.speech.say('playerRob', P.voice, { priority: 2, cooldown: 4000 }), 1600);
      }
      return;
    }
    R.t += dt;
    const [cx, cz] = s.P(s.counter.a, s.counter.d);
    const face = Math.atan2(-s.F.ix, -s.F.iz);
    if (R.stage === 'hands') {
      c.heading = face;
      if (R.t > 1.4) { R.stage = 'register'; R.t = 0; c.human.action('reach', 1.3); }
    } else if (R.stage === 'register') {
      // turn to the register, scoop the cash
      c.heading = face + 0.9 * Math.sin(Math.min(1, R.t / 0.4) * Math.PI / 2);
      if (R.t > 1.2) { R.stage = 'place'; R.t = 0; c.human.action('reach', 0.7); }
    } else if (R.stage === 'place') {
      c.heading = face;
      if (R.t > 0.5 && !this.cash.visible) {
        this.cash.visible = true;
        this.cash.position.set(cx, CURB_H + 1.14, cz);
        this.cash.rotation.y = face + 0.3;
        R.amount = s.kind === 'bank' ? 2500 + Math.floor(Math.random() * 30) * 100 : 300 + Math.floor(Math.random() * 12) * 100;
      }
      if (R.t > 0.8) { R.stage = 'wait'; R.t = 0; c.human.action('handsup', 999); }
    } else if (R.stage === 'wait') {
      c.heading = face;
      if (this.cash.visible && Math.hypot(P.pos.x - cx, P.pos.z - cz) < 2.0) {
        this.cash.visible = false;
        P.addMoney(R.amount);
        s.robbedAt = G.time;
        G.hud.big('강도 성공', `+$${R.amount.toLocaleString('en-US')}`, '', 2.5);
        if (G.police) setTimeout(() => G.police.crime(s.kind === 'bank' ? 'bankrob' : 'robbery', s.center.x, s.center.z), s.kind === 'bank' ? 600 : 2500);
        R.stage = 'done'; R.t = 0;
      }
      if (R.t > 25) R.stage = 'done';
    } else if (R.stage === 'done') {
      if (R.t > 4) { c.human.action('handsup', 0.01); s.rob = null; }
    }
  }
}

export { SHOPS };
