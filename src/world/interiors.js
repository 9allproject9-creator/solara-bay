// Enterable buildings: convenience stores, diners, gun shops, a clothing boutique and a safehouse.
// Each has a real walk-in interior (tiles, shelves, counters, fridges, booths, racks, furniture),
// automatic sliding glass doors, a lit sign, collision, a staff member, a shop menu and robbery logic.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { CURB_H, LOT_HALF, SHOPS } from './layout.js';
import { mulberry32, clamp } from '../core/math.js';
import { KINDS } from './unitkinds.js';

const W2 = 10, D = 13, CEIL = 4.4, TOP = 5.1;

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

const STYLE = {
  store: { wall: '#e9e6dc', ext: '#d9573b', floorA: '#d8d6cf', floorB: '#bfbcb4', sign: '#ffd23f', sub: 'OPEN 24 HOURS' },
  diner: { wall: '#f4e3c4', ext: '#3fa7a0', floorA: '#f2f2ee', floorB: '#1f1f22', sign: '#ff5fa2', sub: 'BURGERS · SHAKES · PIE' },
  guns: { wall: '#5b5348', ext: '#2c2f33', floorA: '#4a4640', floorB: '#3e3a35', sign: '#ff4545', sub: 'FIREARMS · AMMO · ARMOR' },
  clothes: { wall: '#f3eee8', ext: '#c9a0dc', floorA: '#d9cdbd', floorB: '#cbbfaf', sign: '#7be3ff', sub: 'COASTAL FASHION' },
  safehouse: { wall: '#dcd6cc', ext: '#8a9aa6', floorA: '#8a6a4a', floorB: '#7d5f41', sign: '#93f2ad', sub: 'HOME' },
};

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
  cyl(x, z, r, y0, y1, hex, seg = 12) {
    const g = new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z);
    g.deleteAttribute('uv');
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.list.push(g.toNonIndexed());
  }
  mesh(mat) { return this.list.length ? new THREE.Mesh(mergeGeometries(this.list, false), mat) : null; }
}

export class Interiors {
  constructor(scene, blocks, statics) {
    this.scene = scene;
    this.statics = statics;
    this.shops = [];
    const solid = new Acc(), glow = new Acc(), glass = new Acc(), mirror = new Acc();
    for (const b of blocks) if (b.shop) this.shops.push(this.build(b, solid, glow, glass, mirror));
    const solidMat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }));
    const m1 = solid.mesh(solidMat); if (m1) { m1.castShadow = true; m1.receiveShadow = true; scene.add(m1); }
    const m2 = glow.mesh(atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }))); if (m2) scene.add(m2);
    this.glassMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0xbfd9e6, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.2, depthWrite: false }));
    const m3 = glass.mesh(this.glassMat); if (m3) { m3.renderOrder = 6; scene.add(m3); }
    const m4 = mirror.mesh(atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03 }))); if (m4) scene.add(m4);
    // sliding doors
    const doorGeo = new THREE.BoxGeometry(1, 3.1, 0.05);
    this.doorMat = this.glassMat;
    for (const s of this.shops) {
      s.doors = [0, 1].map(() => { const m = new THREE.Mesh(doorGeo, this.glassMat); m.renderOrder = 6; scene.add(m); return m; });
      s.doorOpen = 0;
      this.placeDoors(s);
    }
    this.light = new THREE.PointLight(0xfff1dc, 0, 18, 2);
    scene.add(this.light);
    this.cash = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.22), atmoMat(new THREE.MeshStandardMaterial({ color: 0x2f7d46, emissive: 0x2a8a4a, emissiveIntensity: 0.6, roughness: 0.6 })));
    this.cash.visible = false;
    scene.add(this.cash);
    this.cur = null;
  }

  // local shop frame: a along the storefront (right as seen from the street), d inward from the front
  frame(b) {
    const f = b.shop.face, L = LOT_HALF - 0.3;
    if (f === 'W') return { ox: b.cx - L, oz: b.cz, rx: 0, rz: 1, ix: 1, iz: 0 };
    if (f === 'E') return { ox: b.cx + L, oz: b.cz, rx: 0, rz: -1, ix: -1, iz: 0 };
    if (f === 'S') return { ox: b.cx, oz: b.cz + L, rx: 1, rz: 0, ix: 0, iz: -1 };
    return { ox: b.cx, oz: b.cz - L, rx: -1, rz: 0, ix: 0, iz: 1 };
  }

  build(b, solid, glow, glass, mirror) {
    const sh = b.shop, st = STYLE[sh.kind], F = this.frame(b);
    const P = (a, d) => [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d];
    const y0 = CURB_H;
    // local box -> world AABB
    const B = (acc, a0, a1, d0, d1, ya, yb, hex, k = 1, collide = false) => {
      const [x0, z0] = P(a0, d0), [x1, z1] = P(a1, d1);
      const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minZ = Math.min(z0, z1), maxZ = Math.max(z0, z1);
      acc.box(minX, maxX, y0 + ya, y0 + yb, minZ, maxZ, hex, k);
      if (collide) this.statics.add({ kind: 'box', minX, maxX, minZ, maxZ, minY: y0 + ya - (ya < 0.1 ? 1 : 0), maxY: y0 + yb, building: true });
    };
    const C = (acc, a, d, r, ya, yb, hex) => { const [x, z] = P(a, d); acc.cyl(x, z, r, y0 + ya, y0 + yb, hex); };
    const rnd = mulberry32(b.seed + 5);
    const shop = { b, kind: sh.kind, name: sh.name, F, P, robbedAt: -999, greeted: false };
    // ---- shell ----
    B(solid, -W2, W2, D - 0.3, D, 0, TOP, st.ext, 0.9, true);
    B(solid, -W2, -W2 + 0.3, 0, D, 0, TOP, st.ext, 0.9, true);
    B(solid, W2 - 0.3, W2, 0, D, 0, TOP, st.ext, 0.9, true);
    // interior wall linings
    B(solid, -W2 + 0.3, W2 - 0.3, D - 0.32, D - 0.3, 0, CEIL, st.wall);
    B(solid, -W2 + 0.3, -W2 + 0.32, 0.3, D - 0.3, 0, CEIL, st.wall);
    B(solid, W2 - 0.32, W2 - 0.3, 0.3, D - 0.3, 0, CEIL, st.wall);
    // front: pillars, fascia, kick plates, glass (or a wall with windows for the safehouse)
    B(solid, -W2, -W2 + 0.8, 0, 0.35, 0, TOP, st.ext, 0.8, true);
    B(solid, W2 - 0.8, W2, 0, 0.35, 0, TOP, st.ext, 0.8, true);
    B(solid, -W2, W2, 0, 0.35, 3.6, TOP, st.ext, 0.75);
    if (sh.kind === 'safehouse') {
      B(solid, -W2 + 0.8, -1.2, 0, 0.3, 0, 3.6, st.ext, 0.85, true);
      B(solid, 1.2, W2 - 0.8, 0, 0.3, 0, 3.6, st.ext, 0.85, true);
      B(glass, -7, -3, 0.1, 0.15, 1.2, 2.8, '#ffffff');
      B(glass, 3, 7, 0.1, 0.15, 1.2, 2.8, '#ffffff');
    } else {
      B(solid, -W2 + 0.8, -1.2, 0.05, 0.3, 0, 0.35, '#222326', 1, true);
      B(solid, 1.2, W2 - 0.8, 0.05, 0.3, 0, 0.35, '#222326', 1, true);
      B(glass, -W2 + 0.8, -1.2, 0.12, 0.17, 0.35, 3.6, '#ffffff');
      B(glass, 1.2, W2 - 0.8, 0.12, 0.17, 0.35, 3.6, '#ffffff');
      for (const a of [-6.5, -3.5, 3.5, 6.5]) B(solid, a - 0.05, a + 0.05, 0.1, 0.2, 0.35, 3.6, '#2a2b2e');
      // invisible collision for the glass
      for (const [a0, a1] of [[-W2 + 0.8, -1.2], [1.2, W2 - 0.8]]) {
        const [x0, z0] = P(a0, 0.05), [x1, z1] = P(a1, 0.3);
        this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: -1, maxY: y0 + 3.6, building: true });
      }
    }
    // door frame
    B(solid, -1.3, -1.2, 0.05, 0.3, 0, 3.6, '#1c1d20');
    B(solid, 1.2, 1.3, 0.05, 0.3, 0, 3.6, '#1c1d20');
    B(solid, -1.3, 1.3, 0.05, 0.3, 3.25, 3.6, '#1c1d20');
    // ceiling, roof, parapet
    B(solid, -W2 + 0.3, W2 - 0.3, 0.3, D - 0.3, CEIL, CEIL + 0.06, '#f4f4f2');
    B(solid, -W2, W2, 0, D, CEIL + 0.06, TOP - 0.05, '#6d6a66', 1, false);
    {
      const [x0, z0] = P(-W2, 0), [x1, z1] = P(W2, D);
      this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0 + CEIL, maxY: y0 + TOP + 0.3, building: true });
    }
    B(solid, -W2, W2, 0, 0.3, TOP - 0.05, TOP + 0.35, st.ext, 0.7);
    B(solid, -W2, W2, D - 0.3, D, TOP - 0.05, TOP + 0.35, st.ext, 0.7);
    // floor tiles (checker)
    for (let a = -W2 + 0.3; a < W2 - 0.3; a += 1.0) for (let d = 0.3; d < D - 0.3; d += 1.0) {
      const odd = (Math.floor(a + 20) + Math.floor(d)) % 2;
      B(solid, a, Math.min(a + 1, W2 - 0.3), d, Math.min(d + 1, D - 0.3), 0.0, 0.025, odd ? st.floorA : st.floorB);
    }
    // ceiling lights
    for (const a of [-6, 0, 6]) for (const d of [3.5, 8.5]) B(glow, a - 0.7, a + 0.7, d - 0.3, d + 0.3, CEIL - 0.04, CEIL - 0.01, '#fff4e0', 2.0);
    // sign on the fascia
    {
      const tex = signTexture(sh.name, st.sub, st.sign);
      const [sx, sz] = P(0, -0.02);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 2.25), atmoMat(new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff })));
      m.position.set(sx, y0 + 4.35, sz);
      m.rotation.y = Math.atan2(-F.ix, -F.iz);
      this.scene.add(m);
      shop.signMesh = m;
    }
    // ---- furniture per kind ----
    const k = sh.kind;
    if (k === 'store') {
      B(solid, 4.5, 8.6, 1.8, 2.6, 0, 1.05, '#f0efe9', 1, true);
      B(solid, 4.45, 8.65, 1.75, 2.65, 1.02, 1.08, '#3a2e26');
      B(solid, 5.6, 6.2, 2.0, 2.4, 1.08, 1.4, '#232427');
      B(glow, 5.65, 6.15, 1.99, 2.0, 1.2, 1.38, '#7ad3ff', 1.6);
      shop.counter = { a: 6.6, d: 2.2 }; shop.staff = { a: 6.6, d: 3.4 };
      for (const d of [5.2, 7.7, 10.2]) {
        B(solid, -7.5, -1.5, d - 0.45, d + 0.45, 0, 1.75, '#c9cbcd', 1, true);
        for (let lv = 0; lv < 3; lv++) for (let a = -7.4; a < -1.6; a += 0.32) {
          const col = ['#d23b2c', '#f2b705', '#2d7ac9', '#2c9a59', '#f07ab0', '#ffffff', '#ff8c42'][Math.floor(rnd() * 7)];
          const h = 0.16 + rnd() * 0.18;
          B(solid, a, a + 0.26, d - 0.47, d - 0.3, 0.3 + lv * 0.5, 0.3 + lv * 0.5 + h, col);
          B(solid, a, a + 0.26, d + 0.3, d + 0.47, 0.3 + lv * 0.5, 0.3 + lv * 0.5 + h, col);
        }
      }
      B(solid, -9.6, 7.2, 11.9, 12.65, 0, 2.35, '#d9dcdf', 1, true);
      for (let a = -9.4; a < 7; a += 1.3) B(glow, a, a + 1.15, 11.88, 11.9, 0.25, 2.15, '#cfefff', 1.25);
      B(solid, 8.0, 9.6, 7.5, 9.5, 0, 0.95, '#3d3f44', 1, true);
      B(solid, 8.3, 8.9, 8.0, 8.6, 0.95, 1.45, '#1b1b1d');
      B(solid, -1.0, 1.0, 0.5, 1.5, 0, 0.01, '#3a3d44');
    } else if (k === 'diner') {
      B(solid, -6.5, 6.5, 9.0, 9.9, 0, 1.1, '#c0392b', 1, true);
      B(solid, -6.6, 6.6, 8.95, 9.95, 1.08, 1.14, '#e8e4dc');
      for (let a = -6; a <= 6; a += 1.2) { C(solid, a, 8.3, 0.05, 0, 0.7, '#9aa0a6'); C(solid, a, 8.3, 0.22, 0.7, 0.78, '#d03a3a'); }
      for (const a of [-7.6, -4.4, 4.4, 7.6]) {
        B(solid, a - 1.0, a + 1.0, 1.8, 2.7, 0, 0.75, '#b03030', 1, true);
        B(solid, a - 1.0, a + 1.0, 2.6, 2.75, 0.75, 1.3, '#a02828');
        B(solid, a - 0.9, a + 0.9, 0.75, 1.65, 0.72, 0.78, '#f2f0ea', 1, true);
        C(solid, (a < 0 ? a + 0 : a), 1.2, 0.06, 0, 0.72, '#8a8f96');
      }
      B(glow, -9.6, 9.6, 0.4, 0.45, CEIL - 0.25, CEIL - 0.2, '#ff5fa2', 3);
      B(glow, -9.6, 9.6, D - 0.45, D - 0.4, CEIL - 0.25, CEIL - 0.2, '#ff5fa2', 3);
      B(solid, -3, 3, D - 0.6, D - 0.35, 1.3, 2.3, '#333');
      B(glow, -2.8, 2.8, D - 0.62, D - 0.6, 1.4, 2.2, '#ffd8a0', 1.4);
      B(solid, 8.4, 9.5, 6.5, 7.4, 0, 1.6, '#7a3a8a', 1, true);
      B(glow, 8.5, 9.4, 6.48, 6.5, 0.6, 1.4, '#ff9ae0', 2.2);
      shop.counter = { a: 0, d: 8.7 }; shop.staff = { a: 0, d: 10.7 };
    } else if (k === 'guns') {
      B(solid, -4.5, 4.5, 6.0, 7.0, 0, 0.95, '#2b2b2e', 1, true);
      B(glass, -4.4, 4.4, 6.05, 6.95, 0.95, 1.05, '#ffffff');
      for (let a = -4; a < 4; a += 1.1) B(solid, a, a + 0.6, 6.3, 6.5, 0.8, 0.86, '#141416');
      B(solid, -8, 8, D - 0.42, D - 0.34, 0.9, 3.4, '#4a4036');
      for (let r = 0; r < 4; r++) for (let a = -7.5; a < 7.5; a += 1.6) {
        B(solid, a, a + 1.1, D - 0.5, D - 0.42, 1.2 + r * 0.55, 1.32 + r * 0.55, '#151517');
        B(solid, a + 0.75, a + 0.95, D - 0.5, D - 0.42, 1.05 + r * 0.55, 1.32 + r * 0.55, '#3a2a1e');
      }
      for (const a of [-9.6, 9.58]) { B(solid, a, a + 0.02, 3, 4.2, 1.4, 2.6, '#f2f2f2'); B(solid, a - 0.01, a + 0.03, 3.4, 3.8, 1.8, 2.2, '#c0392b'); }
      shop.counter = { a: 0, d: 5.6 }; shop.staff = { a: 0, d: 8.0 };
    } else if (k === 'clothes') {
      for (const [a, d] of [[-6, 4.5], [-6, 8.5], [0, 4.5], [0, 8.5]]) {
        B(solid, a - 2.2, a + 2.2, d - 0.03, d + 0.03, 1.6, 1.65, '#c9ccd0');
        B(solid, a - 2.2, a - 2.15, d - 0.03, d + 0.03, 0, 1.6, '#c9ccd0');
        B(solid, a + 2.15, a + 2.2, d - 0.03, d + 0.03, 0, 1.6, '#c9ccd0');
        for (let x = a - 2.0; x < a + 2.0; x += 0.24) {
          const col = ['#e07a5f', '#3d85c6', '#f2c14e', '#81b29a', '#ffffff', '#1f2a44', '#f4a6b8', '#6c5a7b'][Math.floor(rnd() * 8)];
          B(solid, x, x + 0.06, d - 0.28, d + 0.28, 0.75 + rnd() * 0.2, 1.58, col);
        }
        this.statics.add({ kind: 'box', ...(() => { const [x0, z0] = P(a - 2.2, d - 0.3), [x1, z1] = P(a + 2.2, d + 0.3); return { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) }; })(), minY: -1, maxY: y0 + 1.7 });
      }
      B(mirror, -9.62, -9.6, 6, 10, 0.3, 3.0, '#ffffff');
      B(solid, 5.5, 8.8, 9.6, 10.4, 0, 1.0, '#f2ede6', 1, true);
      shop.counter = { a: 7.1, d: 9.2 }; shop.staff = { a: 7.1, d: 11.2 };
    } else if (k === 'safehouse') {
      B(solid, 4, 8.2, 8.6, 11.8, 0, 0.45, '#5a4030', 1, true);
      B(solid, 4.1, 8.1, 8.7, 11.7, 0.45, 0.7, '#f2f2f0');
      B(solid, 4.1, 8.1, 8.7, 10.6, 0.7, 0.78, '#2e5a8a');
      B(solid, 4.4, 7.8, 10.9, 11.5, 0.7, 0.88, '#ffffff');
      B(solid, 3.8, 8.4, 11.8, 12.1, 0, 1.4, '#5a4030');
      B(solid, -7, -2.5, 8.5, 9.5, 0, 0.45, '#6b6f78', 1, true);
      B(solid, -7, -2.5, 9.3, 9.6, 0.45, 1.1, '#5d616a');
      B(solid, -5.8, -3.6, 6.6, 7.6, 0, 0.42, '#3a2a1e', 1, true);
      B(solid, -6.2, -3.2, D - 0.45, D - 0.38, 1.0, 2.6, '#111');
      B(glow, -6.1, -3.3, D - 0.46, D - 0.45, 1.1, 2.5, '#5aa0ff', 1.6);
      B(solid, -9.6, -8.6, 2, 7, 0, 0.95, '#d9d4cc', 1, true);
      B(solid, -7.5, -1.5, 4.8, 7.8, 0, 0.012, '#8a3b3b');
      C(solid, 9, 2, 0.3, 0, 0.5, '#6b4a33'); C(solid, 9, 2, 0.45, 0.5, 1.3, '#2f6b3f');
      shop.counter = { a: 6, d: 8.0 }; shop.staff = null;
    }
    // interaction / interior bounds (world AABB of the room)
    const [ix0, iz0] = P(-W2 + 0.3, 0.3), [ix1, iz1] = P(W2 - 0.3, D - 0.3);
    shop.box = { minX: Math.min(ix0, ix1), maxX: Math.max(ix0, ix1), minZ: Math.min(iz0, iz1), maxZ: Math.max(iz0, iz1) };
    const [cx, cz] = P(0, D / 2);
    shop.center = { x: cx, y: y0 + CEIL - 0.6, z: cz };
    const [ex, ez] = P(0, -2.5);
    shop.entrance = { x: ex, z: ez };
    shop.inward = Math.atan2(F.ix, F.iz);
    return shop;
  }

  placeDoors(s) {
    const o = s.doorOpen;
    for (let i = 0; i < 2; i++) {
      const sgn = i ? 1 : -1;
      const a = sgn * (0.6 + o * 1.1);
      const [x, z] = s.P(a, 0.2);
      const m = s.doors[i];
      m.position.set(x, CURB_H + 1.55 + 0.1, z);
      m.rotation.y = Math.atan2(-s.F.rz, s.F.rx);
      m.scale.set(1.2, 1, 1);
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

  spawnStaff(s) {
    if (!s.staff || s.clerk || !G.peds) return;
    const ped = G.peds.spawnStaff(s);
    s.clerk = ped;
  }

  update(dt) {
    const P = G.player;
    if (!P) return;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    const [s, d] = this.nearestShop(px, pz);
    this.cur = null;
    // staff management
    for (const sh of this.shops) {
      const dd = Math.hypot(sh.center.x - px, sh.center.z - pz);
      if (dd < 90) this.spawnStaff(sh);
      else if (sh.clerk && dd > 140) { G.peds.remove(sh.clerk); sh.clerk = null; }
      if (sh.clerk && (sh.clerk.dead || !G.chars.includes(sh.clerk))) { if (!G.chars.includes(sh.clerk)) sh.clerk = null; }
      // automatic doors
      const near = P.state === 'foot' && Math.hypot(P.pos.x - sh.entrance.x, P.pos.z - sh.entrance.z) < 4.5 || this.inside(sh, P.pos.x, P.pos.z, 0.5) && Math.hypot(P.pos.x - sh.P(0, 1)[0], P.pos.z - sh.P(0, 1)[1]) < 3.5;
      const target = near ? 1 : 0;
      if (Math.abs(sh.doorOpen - target) > 0.001) { sh.doorOpen = clamp(sh.doorOpen + Math.sign(target - sh.doorOpen) * dt * 2.2, 0, 1); this.placeDoors(sh); }
    }
    // interior light follows the nearest of the old shops (the ground-floor units light themselves in their own
    // shader: this lamp under their ceiling burnt a white blotch into it and lit the street round them)
    if (s && d < 40 && !s.isUnit) {
      this.light.position.set(s.center.x, s.center.y, s.center.z);
      // (softer at night: the shop light used to burn the nearest reveal and shop front white)
      this.light.intensity = G.atmos && G.atmos.night > 0.5 ? 4.5 : 7;
    } else this.light.intensity = 0;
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
