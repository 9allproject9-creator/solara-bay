// Street detail that makes blocks read as lived-in places: bus shelters (glass, bench, lit ad, stop sign),
// street-name blades at every intersection, alley dumpsters with trash bags, wooden utility poles and sagging
// wires in the residential rings, downtown planters, newspaper / vending boxes, parking meters, string lights
// over the Art District streets, scaffolding on a few facades and manhole covers in the lanes.
// Everything is merged per 350 m chunk so frustum + shadow culling stay effective.
import * as THREE from 'three';
import { atmoMat } from '../engine/shaderlib.js';
import { Acc } from './landmarks.js';
import { BT, CELL, N, CURB_H, PROM, LAMP_POLE, HALF_ROAD, LANE_OFF, LUNA, COVE, gridAt, blockOf } from './layout.js';
import { mulberry32 } from '../core/math.js';
import { busServices, edgeKey, rightBlock, shelterEdge } from './busroutes.js';

const CHUNK = 350;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };

// N-S roads (x = i*100, i = -7..7) and E-W roads (z = j*100)
const NS_NAMES = [
  ['웨스트엔드 로', 'WESTEND RD'], ['선셋 애비뉴', 'SUNSET AVE'], ['파인 스트리트', 'PINE ST'], ['올드타운 로', 'OLDTOWN RD'],
  ['갤러리 로', 'GALLERY RD'], ['머큐리 애비뉴', 'MERCURY AVE'], ['시청 로', 'CITY HALL RD'], ['솔라라 대로', 'SOLARA BLVD'],
  ['그랜드 애비뉴', 'GRAND AVE'], ['하이츠 로', 'HEIGHTS RD'], ['팜 스트리트', 'PALM ST'], ['마리나 로', 'MARINA RD'],
  ['코랄 애비뉴', 'CORAL AVE'], ['라군 로', 'LAGOON RD'], ['이스트비치 로', 'EAST BEACH RD'],
];
const EW_NAMES = [
  ['노스쇼어 로', 'NORTH SHORE RD'], ['힐사이드 로', 'HILLSIDE RD'], ['메이플 스트리트', 'MAPLE ST'], ['센트럴 애비뉴', 'CENTRAL AVE'],
  ['1번가', '1ST STREET'], ['2번가', '2ND STREET'], ['브로드 로', 'BROAD RD'], ['오션 대로', 'OCEAN BLVD'],
  ['3번가', '3RD STREET'], ['선라이즈 로', 'SUNRISE RD'], ['4번가', '4TH STREET'], ['카나리 로', 'CANARY RD'],
  ['5번가', '5TH STREET'], ['도크 로', 'DOCK RD'], ['하버프런트 로', 'HARBORFRONT RD'],
];
// Luna Island's cross streets, north to south (its avenues carry on the city's names)
const LUNA_EW = [['노스포인트 로', 'NORTH POINT RD'], ['루나 스트립', 'LUNA STRIP'], ['문라이트 애비뉴', 'MOONLIGHT AVE'], ['루나 하버 로', 'LUNA HARBOR RD']];
// Palm Cove's, north (the channel) to south (the beach)
const COVE_EW = [['코브 채널 로', 'COVE CHANNEL RD'], ['팜 코브 애비뉴', 'PALM COVE AVE'], ['비치하우스 로', 'BEACHHOUSE RD'], ['라군 쇼어 로', 'LAGOON SHORE RD']];
export function streetNameAt(x, z) {
  // nearest road: returns the Korean name of the street the point is on (for the HUD / story)
  const i = Math.round(x / CELL), j = Math.round(z / CELL);
  const dx = Math.abs(x - i * CELL), dz = Math.abs(z - j * CELL);
  if (dx < dz && i >= -N && i <= N) return NS_NAMES[i + N][0];
  if (j >= -N && j <= N) return EW_NAMES[j + N][0];
  if (j >= LUNA.j0 && j <= LUNA.j1) return LUNA_EW[j - LUNA.j0][0];
  if (j >= COVE.j0 && j <= COVE.j1) return COVE_EW[j - COVE.j0][0];
  return null;
}

function nameAtlas() {
  const cw = 512, chh = 128, cols = 2, rows = 19;
  const c = document.createElement('canvas'); c.width = cw * cols; c.height = chh * rows;
  const x = c.getContext('2d');
  const all = [...NS_NAMES, ...EW_NAMES, ...LUNA_EW, ...COVE_EW];
  all.forEach(([ko, en], k) => {
    const ox = (k % cols) * cw, oy = Math.floor(k / cols) * chh;
    x.fillStyle = '#17643f'; x.fillRect(ox, oy, cw, chh);
    x.strokeStyle = '#f2f2ec'; x.lineWidth = 6; x.strokeRect(ox + 8, oy + 8, cw - 16, chh - 16);
    x.fillStyle = '#f7f7f2'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '52px "Black Han Sans", sans-serif';
    x.fillText(ko, ox + cw / 2, oy + 52);
    x.font = '700 26px "Big Shoulders Display", sans-serif';
    x.fillText(en, ox + cw / 2, oy + 98);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 12;
  return { tex: t, cols, rows };
}
function adTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const x = c.getContext('2d');
  const ads = [
    ['#0f1c2e', '#ffb347', 'SOLARA', 'COLA', '#ffffff'], ['#f4efe6', '#d62828', 'BURGER', 'BAY', '#1d3557'],
    ['#1b1b1b', '#7cff6b', 'NEON', 'FM 98.7', '#ffffff'], ['#2b2d42', '#8ecae6', 'SKY', 'TOWER', '#ffffff'],
  ];
  // 2x2 atlas, each 128x256
  ads.forEach(([bg, ac, a, b, fg], k) => {
    const ox = (k % 2) * 128, oy = Math.floor(k / 2) * 256;
    x.fillStyle = bg; x.fillRect(ox, oy, 128, 256);
    x.fillStyle = ac; x.beginPath(); x.arc(ox + 64, oy + 92, 42, 0, Math.PI * 2); x.fill();
    x.fillStyle = fg; x.textAlign = 'center';
    x.font = '800 30px "Big Shoulders Display", sans-serif'; x.fillText(a, ox + 64, oy + 176);
    x.font = '700 22px "Big Shoulders Display", sans-serif'; x.fillText(b, ox + 64, oy + 210);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// textured quad accumulator (street-name blades, ad panels)
class UVAcc {
  constructor() { this.p = []; this.n = []; this.uv = []; this.i = []; }
  quad(a, b, c, d, uv) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    const o = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) this.n.push(...n);
    this.uv.push(...uv);
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

export class StreetDetail {
  constructor(scene, blocks, statics, bdata) {
    this.scene = scene;
    this.statics = statics;
    this.chunks = new Map();
    this.shelters = [];   // bus stops {x, z, nx, nz, a0, seats} (the buses, the story, ambient peds)
    this.seatList = [];   // the shelters' bench seats (world.seats)
    this.meterSides = new Set();   // block sides with parking meters along the curb (no bus stop goes there)
    const rnd = mulberry32(8181);
    this.atlas = nameAtlas();
    const shelterSides = new Set();
    // shop doors (world x, z on the storefront): a shelter must not stand right in front of one
    this.doors = (bdata.units || []).filter((u) => u.F && u.doorA !== undefined).map((u) => [u.F.ox + u.doorA * u.F.rx, u.F.oz + u.doorA * u.F.rz]);
    for (const b of blocks) this.blockDetail(b, rnd, shelterSides);
    this.ensureBusStops(blocks);
    this.nameSigns();
    this.dumpsters(bdata.list, rnd);
    this.utilityLines(blocks);
    this.stringLights();
    this.scaffolds(bdata.list, rnd);
    this.manholes(rnd);
    this.build();
  }

  ch(x, z) {
    const k = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = this.chunks.get(k);
    if (!c) { c = { S: new Acc(), M: new Acc(), NG: new Acc(), GL: new Acc(), SIGN: new UVAcc(), AD: new UVAcc(), NET: new Acc() }; this.chunks.set(k, c); }
    return c;
  }
  col(x0, z0, x1, z1, y1, y0 = -1) { this.statics.add({ kind: 'box', minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: y0, maxY: y1 }); }

  // frame on a block side: side 0 = +z, 1 = -z, 2 = +x, 3 = -x; P(a, o) = point at `a` along the side, `o` from the block centre
  frame(b, side) {
    const nx = side === 2 ? 1 : side === 3 ? -1 : 0, nz = side === 0 ? 1 : side === 1 ? -1 : 0;
    const tx = -nz, tz = nx;
    return { nx, nz, tx, tz, P: (a, o) => [b.cx + tx * a + nx * o, b.cz + tz * a + nz * o] };
  }
  // axis-aligned box in a block-side frame: a0..a1 along the side, o0..o1 outward, y0..y1
  fbox(acc, F, a0, a1, o0, o1, y0, y1, c) {
    const [xa, za] = F.P(a0, o0), [xb, zb] = F.P(a1, o1);
    acc.box(Math.min(xa, xb), y0, Math.min(za, zb), Math.max(xa, xb), y1, Math.max(za, zb), c);
  }

  blockDetail(b, rnd, shelterSides) {
    const dist = b.district;
    const urban = dist === 'downtown' || dist === 'midtown';
    if (b.type === BT.PORT || b.type === BT.STADIUM || b.type === BT.SITE) return;
    const r2 = mulberry32(b.seed + 991);
    for (let side = 0; side < 4; side++) {
      const F = this.frame(b, side);
      const [mx, mz] = F.P(0, 40);
      if (!gridAt(mx, mz, 20)) continue;
      const c = this.ch(mx, mz);
      // ---- bus shelter ----
      const pShelter = b.type === BT.HOUSES ? 0.12 : urban ? 0.32 : dist === 'coast' ? 0.28 : 0.18;
      let shelter = false;
      if (b.type !== BT.GAS && r2() < pShelter) {
        const a0 = this.shelterSpot(b, F, r2() < 0.5 ? 15 : -15);
        if (a0 !== null) { shelter = true; this.shelter(c, F, a0); }
      }
      // ---- downtown planters ----
      if (dist === 'downtown' && b.type === BT.BUILD) {
        for (const a of [-26, 26]) {
          this.fbox(c.S, F, a - 0.9, a + 0.9, 38.7, 39.5, CURB_H, CURB_H + 0.62, '#9d978d');
          this.fbox(c.S, F, a - 0.82, a + 0.82, 38.78, 39.42, CURB_H + 0.62, CURB_H + 0.66, '#4a3a2c');
          for (let k = 0; k < 3; k++) {
            const [px, pz] = F.P(a - 0.55 + k * 0.55, 39.1);
            c.S.cyl(px, pz, 0.32 + r2() * 0.08, CURB_H + 0.62, CURB_H + 1.05 + r2() * 0.25, r2() < 0.5 ? '#2f5d2a' : '#3b6b2c', 7);
          }
          const [xa, za] = F.P(a - 0.9, 38.7), [xb, zb] = F.P(a + 0.9, 39.5);
          this.col(xa, za, xb, zb, CURB_H + 0.66);
        }
      }
      // ---- newspaper / vending boxes near one corner ----
      if (urban && b.type !== BT.HOUSES && r2() < 0.45) {
        const a = (r2() < 0.5 ? -1 : 1) * 33;
        const cols = ['#c0392b', '#1f5f8b', '#f1c40f', '#2e8b57', '#e67e22'];
        const n = 2 + Math.floor(r2() * 2);
        for (let k = 0; k < n; k++) {
          const ak = a + (k - (n - 1) / 2) * 0.6;
          this.fbox(c.S, F, ak - 0.24, ak + 0.24, 38.4, 38.85, CURB_H, CURB_H + 1.0, cols[Math.floor(r2() * cols.length)]);
          this.fbox(c.GL, F, ak - 0.18, ak + 0.18, 38.86, 38.87, CURB_H + 0.62, CURB_H + 0.9, '#d8e6ee');
        }
        const [xa, za] = F.P(a - n * 0.3 - 0.1, 38.4), [xb, zb] = F.P(a + n * 0.3 + 0.1, 38.85);
        this.col(xa, za, xb, zb, CURB_H + 1.0);
      }
      // ---- parking meters along the curb ----
      if (urban && b.type === BT.BUILD && !shelter && r2() < 0.5) {
        this.meterSides.add(`${b.bx},${b.bz},${side}`);
        for (const a of [-26, -18, -11, 11, 18, 26]) {
          const [px, pz] = F.P(a, 41.65);
          c.M.cyl(px, pz, 0.045, CURB_H, CURB_H + 1.12, '#5b6066', 6);
          this.fbox(c.M, F, a - 0.11, a + 0.11, 41.57, 41.73, CURB_H + 1.12, CURB_H + 1.42, '#3a3f45');
          this.fbox(c.NG, F, a - 0.07, a + 0.07, 41.74, 41.745, CURB_H + 1.26, CURB_H + 1.36, '#9be37a');
        }
      }
    }
  }

  // every bus service (world/busroutes.js) passes a shelter on its right-hand curb at least every ~300 m: where the
  // random ones leave a longer gap, one more goes on the block side that faces the curb lane (down the block, so the
  // bus has room to pull in after the corner)
  ensureBusStops(blocks) {
    const have = new Set(this.shelters.map((s) => edgeKey(shelterEdge(s))));
    const skip = new Set([BT.PORT, BT.STADIUM, BT.SITE, BT.GAS]);
    for (const svc of busServices()) {
      const E = svc.edges;
      // counted round the loop from a stop the line already has (or from anywhere)
      let k0 = E.findIndex((e) => have.has(edgeKey(e)));
      if (k0 < 0) k0 = 0;
      let gap = 0;
      for (let n = 1; n <= E.length; n++) {
        const e = E[(k0 + n) % E.length];
        gap += 100;
        if (have.has(edgeKey(e))) { gap = 0; continue; }
        if (gap < 300) continue;
        const { bx, bz, side } = rightBlock(e);
        const b = blockOf(blocks, bx, bz);
        if (!b || skip.has(b.type) || this.meterSides.has(`${bx},${bz},${side}`)) continue;
        const F = this.frame(b, side);
        const [mx, mz] = F.P(0, 40);
        if (!gridAt(mx, mz, 20)) continue;
        const a0 = this.shelterSpot(b, F, 15);
        if (a0 === null) continue;
        this.shelter(this.ch(mx, mz), F, a0);
        have.add(edgeKey(e));
        gap = 0;
      }
    }
  }

  // where along the side the shelter goes: the wanted spot, else the other end or a bit along, so that its back glass
  // never closes off a shop door that stands less than ~1.6 m behind it; null = no free spot on this side
  shelterSpot(b, F, want) {
    const near = [];
    for (const [x, z] of this.doors) {
      const dx = x - b.cx, dz = z - b.cz, o = dx * F.nx + dz * F.nz;
      if (o > 36.75 && o < 40.5) near.push(dx * F.tx + dz * F.tz);
    }
    for (const a0 of [want, -want, want * 1.35, -want * 1.35, want * 0.65, -want * 0.65]) {
      if (!near.some((a) => Math.abs(a - a0) < 3.4)) return a0;
    }
    return null;
  }

  shelter(c, F, a0) {
    const y0 = CURB_H, oB = 38.4, oF = 40.0, w = 2.2;
    { const [sx0, sz0] = F.P(a0, 39.2); this.shelters.push({ x: sx0, z: sz0, nx: F.nx, nz: F.nz, a0, seats: [] }); }
    const post = '#3a3f45';
    for (const a of [a0 - w, a0 + w]) for (const o of [oB, oF]) this.fbox(c.M, F, a - 0.05, a + 0.05, o - 0.05, o + 0.05, y0, y0 + 2.45, post);
    this.fbox(c.M, F, a0 - w - 0.15, a0 + w + 0.15, oB - 0.2, oF + 0.3, y0 + 2.45, y0 + 2.6, '#d8dadc');      // roof
    this.fbox(c.NG, F, a0 - w + 0.2, a0 + w - 0.2, oB + 0.2, oF - 0.1, y0 + 2.43, y0 + 2.45, '#fff1d6');   // roof light
    this.fbox(c.GL, F, a0 - w, a0 + w, oB - 0.02, oB + 0.02, y0 + 0.2, y0 + 2.35, '#bcd6e2');               // back glass
    this.fbox(c.GL, F, a0 - w - 0.02, a0 - w + 0.02, oB, oF - 0.3, y0 + 0.2, y0 + 2.35, '#bcd6e2');          // side glass
    this.fbox(c.M, F, a0 - w + 0.3, a0 + w - 1.6, oB + 0.15, oB + 0.6, y0 + 0.44, y0 + 0.5, '#8d949b');     // bench
    for (const a of [a0 - w + 0.5, a0 + w - 1.8]) this.fbox(c.M, F, a - 0.04, a + 0.04, oB + 0.3, oB + 0.4, y0, y0 + 0.44, post);
    // four seats on it, facing the road (every other one for the people waiting)
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = F.P(a0 - 0.65 + (i - 1.5) * 0.6, oB + 0.36);
      const sh = this.shelters[this.shelters.length - 1];
      const q = { x: sx, z: sz, y: y0, sh: 0.5, h: Math.atan2(F.nx, F.nz), kind: 'bench', ped: i % 2 === 0, stand: 0.6, shelter: sh };
      this.seatList.push(q); sh.seats.push(q);
    }
    // lit advertising panel at the open end
    const aA = a0 + w - 0.05;
    this.fbox(c.M, F, aA - 0.08, aA + 0.08, oB + 0.05, oF - 0.15, y0 + 0.15, y0 + 2.3, '#2b2e33');
    const [xa, za] = F.P(aA + 0.085, oB + 0.15), [xb, zb] = F.P(aA + 0.085, oF - 0.25);
    const [xc, zc] = F.P(aA - 0.085, oF - 0.25), [xd, zd] = F.P(aA - 0.085, oB + 0.15);
    const k = Math.floor(Math.random() * 4), u0 = (k % 2) * 0.5, v1 = 1 - Math.floor(k / 2) * 0.5, v0 = v1 - 0.5;
    c.AD.quad([xa, y0 + 0.3, za], [xb, y0 + 0.3, zb], [xb, y0 + 2.15, zb], [xa, y0 + 2.15, za], [u0, v0, u0 + 0.5, v0, u0 + 0.5, v1, u0, v1]);
    c.AD.quad([xc, y0 + 0.3, zc], [xd, y0 + 0.3, zd], [xd, y0 + 2.15, zd], [xc, y0 + 2.15, zc], [u0, v0, u0 + 0.5, v0, u0 + 0.5, v1, u0, v1]);
    // collision: back + side glass, ad panel
    { const [x0, z0] = F.P(a0 - w, oB - 0.06), [x1, z1] = F.P(a0 + w, oB + 0.06); this.col(x0, z0, x1, z1, y0 + 2.4); }
    { const [x0, z0] = F.P(a0 - w - 0.06, oB), [x1, z1] = F.P(a0 - w + 0.06, oF - 0.3); this.col(x0, z0, x1, z1, y0 + 2.4); }
    { const [x0, z0] = F.P(aA - 0.1, oB), [x1, z1] = F.P(aA + 0.1, oF - 0.15); this.col(x0, z0, x1, z1, y0 + 2.4); }
    // bus stop sign at the curb
    const aS = a0 + (a0 > 0 ? 3.4 : -3.4);
    const [sx, sz] = F.P(aS, 41.45);
    c.M.cyl(sx, sz, 0.05, y0, y0 + 2.9, '#9aa0a6', 6);
    this.fbox(c.S, F, aS - 0.32, aS + 0.32, 41.42, 41.48, y0 + 2.25, y0 + 2.95, '#1f5fa8');
    this.fbox(c.S, F, aS - 0.26, aS + 0.26, 41.485, 41.49, y0 + 2.62, y0 + 2.86, '#f4f4f0');
    this.fbox(c.S, F, aS - 0.26, aS + 0.26, 41.41, 41.415, y0 + 2.62, y0 + 2.86, '#f4f4f0');
    this.statics.add({ kind: 'cyl', x: sx, z: sz, r: 0.1, minY: -1, maxY: y0 + 2.9 });
  }

  // green street-name blades on the signal pole at every intersection
  nameSigns() {
    const { cols, rows } = this.atlas;
    const at = [];
    for (let i = -N + 1; i <= N - 1; i++) for (let j = -N + 1; j <= N - 1; j++) at.push([i, j, 15 + (j + N)]);
    for (let i = LUNA.i0 + 1; i <= LUNA.i1 - 1; i++) for (let j = LUNA.j0 + 1; j <= LUNA.j1 - 1; j++) at.push([i, j, 30 + (j - LUNA.j0)]);
    for (let i = COVE.i0 + 1; i <= COVE.i1 - 1; i++) for (let j = COVE.j0 + 1; j <= COVE.j1 - 1; j++) at.push([i, j, 34 + (j - COVE.j0)]);
    for (const [i, j, ewK] of at) {
      const cx = i * CELL, cz = j * CELL;
      const px = cx + 9.2, pz = cz + 9.2;
      const c = this.ch(px, pz);
      const y = 3.6;
      c.M.box(px - 0.06, y - 0.6, pz - 0.06, px + 0.06, y + 0.55, pz + 0.06, '#3a3f45');
      const blade = (k, alongX) => {
        const col = k % cols, row = Math.floor(k / cols);
        const u0 = col / cols, u1 = (col + 1) / cols, v1 = 1 - row / rows, v0 = 1 - (row + 1) / rows;
        const L = 2.3, H = 0.42, t = 0.025;
        // blade hangs from the pole out over the corner toward the named road
        if (alongX) {
          const x0 = px - L - 0.08, x1 = px - 0.08, z = pz;
          c.SIGN.quad([x0, y, z + t], [x1, y, z + t], [x1, y + H, z + t], [x0, y + H, z + t], [u0, v0, u1, v0, u1, v1, u0, v1]);
          c.SIGN.quad([x1, y, z - t], [x0, y, z - t], [x0, y + H, z - t], [x1, y + H, z - t], [u0, v0, u1, v0, u1, v1, u0, v1]);
          c.M.box(x0, y + H, z - t, x1, y + H + 0.03, z + t, '#2b2e33');
        } else {
          const z0 = pz - L - 0.08, z1 = pz - 0.08, x = px, yy = y + 0.5;
          c.SIGN.quad([x - t, yy, z0], [x - t, yy, z1], [x - t, yy + H, z1], [x - t, yy + H, z0], [u0, v0, u1, v0, u1, v1, u0, v1]);
          c.SIGN.quad([x + t, yy, z1], [x + t, yy, z0], [x + t, yy + H, z0], [x + t, yy + H, z1], [u0, v0, u1, v0, u1, v1, u0, v1]);
          c.M.box(x - t, yy + H, z0, x + t, yy + H + 0.03, z1, '#2b2e33');
        }
      };
      blade(ewK, true);            // E-W road (z = cz) — blade parallel to x
      blade(i + N, false);         // N-S road (x = cx) — blade parallel to z
    }
  }

  // dumpsters + bags beside the inner (alley) walls of buildings
  dumpsters(list, rnd) {
    const byBlock = new Map();
    for (const o of list) { const k = o.block.key; if (!byBlock.has(k)) byBlock.set(k, []); byBlock.get(k).push(o); }
    const cols = ['#2f6b3a', '#1f4e79', '#7a3f2a', '#3d4a52'];
    const free = (x0, z0, x1, z1, others) => {
      for (const o of others) if (x1 > o.x0 - 0.3 && x0 < o.x1 + 0.3 && z1 > o.z0 - 0.3 && z0 < o.z1 + 0.3) return false;
      return true;
    };
    for (const o of list) {
      const b = o.block;
      if (b.special || b.gas || b.type !== BT.BUILD) continue;
      const others = byBlock.get(b.key);
      const faces = [
        { inner: o.x1 < b.cx + 33, n: [1, 0] }, { inner: o.x0 > b.cx - 33, n: [-1, 0] },
        { inner: o.z1 < b.cz + 33, n: [0, 1] }, { inner: o.z0 > b.cz - 33, n: [0, -1] },
      ];
      for (const f of faces) {
        if (!f.inner || rnd() > 0.32) continue;
        const [nx, nz] = f.n;
        // along the face, near its end closest to the street
        let x0, z0, x1, z1;
        if (nx !== 0) {
          const zEnd = Math.abs(o.z1 - b.cz) > Math.abs(o.z0 - b.cz) ? o.z1 - 3.2 : o.z0 + 1.3;
          const xw = nx > 0 ? o.x1 + 0.25 : o.x0 - 1.35;
          x0 = xw; x1 = xw + 1.1; z0 = zEnd; z1 = zEnd + 1.9;
        } else {
          const xEnd = Math.abs(o.x1 - b.cx) > Math.abs(o.x0 - b.cx) ? o.x1 - 3.2 : o.x0 + 1.3;
          const zw = nz > 0 ? o.z1 + 0.25 : o.z0 - 1.35;
          z0 = zw; z1 = zw + 1.1; x0 = xEnd; x1 = xEnd + 1.9;
        }
        if (!free(x0, z0, x1, z1, others)) continue;
        const c = this.ch(x0, z0);
        const y0 = CURB_H, col = cols[Math.floor(rnd() * cols.length)];
        c.M.box(x0, y0 + 0.18, z0, x1, y0 + 1.25, z1, col);
        c.M.box(x0 - 0.04, y0 + 1.25, z0 - 0.04, x1 + 0.04, y0 + 1.36, z1 + 0.04, '#1c1d1f');
        for (const [wx, wz] of [[x0 + 0.15, z0 + 0.15], [x1 - 0.15, z0 + 0.15], [x1 - 0.15, z1 - 0.15], [x0 + 0.15, z1 - 0.15]]) c.S.cyl(wx, wz, 0.09, y0, y0 + 0.18, '#151515', 6);
        this.col(x0, z0, x1, z1, y0 + 1.36);
        // trash bags
        const nb = 1 + Math.floor(rnd() * 4);
        for (let k = 0; k < nb; k++) {
          const bx = (nx !== 0 ? (x0 + x1) / 2 + nx * (0.2 + rnd() * 0.6) : x1 + 0.35 + rnd() * 0.9), bz = (nx !== 0 ? z1 + 0.35 + rnd() * 0.9 : (z0 + z1) / 2 + nz * (0.2 + rnd() * 0.6));
          const r = 0.25 + rnd() * 0.15;
          c.S.cyl(bx, bz, r, y0, y0 + r * 1.5, rnd() < 0.7 ? '#18191b' : '#2c3a2a', 7);
          c.S.cyl(bx, bz, r * 0.35, y0 + r * 1.5, y0 + r * 1.75, '#18191b', 5);
        }
      }
    }
  }

  // wooden utility poles with sagging lines along the residential streets
  utilityLines(blocks) {
    const rows = new Map(); // key = side line -> poles
    for (const b of blocks) {
      if (!(b.type === BT.HOUSES || (b.district === 'outer' && b.type === BT.BUILD))) continue;
      for (const sz of [1, -1]) {
        const z = b.cz + sz * 41.6;
        if (Math.abs(z) > PROM - 12) continue;
        const key = z.toFixed(1);
        if (!rows.has(key)) rows.set(key, []);
        for (const a of [-36, -12, 12, 36]) rows.get(key).push(b.cx + a);
      }
    }
    for (const [key, xs] of rows) {
      const z = parseFloat(key);
      xs.sort((a, b) => a - b);
      const top = 8.6, armH = 8.3;
      for (let k = 0; k < xs.length; k++) {
        const x = xs[k];
        const c = this.ch(x, z);
        c.S.cyl(x, z, 0.14, 0, top, '#5a4632', 7);
        c.S.box(x - 0.07, armH - 0.06, z - 1.05, x + 0.07, armH + 0.06, z + 1.05, '#4a3a2c');
        for (const oz of [-0.9, 0, 0.9]) c.M.cyl(x, z + oz, 0.05, armH + 0.06, armH + 0.24, '#d9dfe3', 5);
        if (k % 3 === 1) { c.M.cyl(x + 0.32, z, 0.3, 6.6, 7.6, '#7d848b', 8); c.M.cyl(x + 0.32, z, 0.32, 7.6, 7.7, '#5f666d', 8); }
        this.statics.add({ kind: 'cyl', x, z, r: 0.2, minY: -1, maxY: top });
        const xn = xs[k + 1];
        if (xn === undefined || xn - x > 34) continue;
        // three power lines + one lower phone line, each sagging in 5 segments
        for (const [oz, h] of [[-0.9, armH + 0.24], [0, armH + 0.24], [0.9, armH + 0.24], [0.35, 6.4]]) {
          const seg = 5, sag = 0.35 + (xn - x) * 0.012;
          let prev = [x, h, z + oz];
          for (let s = 1; s <= seg; s++) {
            const t = s / seg, px = x + (xn - x) * t, py = h - sag * 4 * t * (1 - t);
            const cur = [px, py, z + oz];
            this.ch(px, z).M.beam(prev, cur, 0.028, '#1d1e20');
            prev = cur;
          }
        }
      }
    }
  }

  // warm bulb strings zig-zagging over the Art District streets
  stringLights() {
    const warm = ['#ffd38a', '#ffb36b', '#fff0c2', '#ff9a8a', '#a8e6ff'];
    const string = (a, b) => {
      const n = Math.max(6, Math.floor(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.9));
      const sag = 0.6;
      let prev = a;
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
        const c = this.ch(p[0], p[2]);
        c.M.beam(prev, p, 0.02, '#202124');
        if (s < n) c.NG.box(p[0] - 0.07, p[1] - 0.16, p[2] - 0.07, p[0] + 0.07, p[1] - 0.04, p[2] + 0.07, warm[s % warm.length]);
        prev = p;
      }
    };
    const y = 7.0, o = LAMP_POLE;
    for (let i = -4; i <= 0; i++) {           // N-S roads x = i*100, z 0..400
      const x = i * CELL;
      const zs = [];
      for (let j = 0; j < 4; j++) for (const k of [-1, 0, 1]) zs.push(j * CELL + CELL / 2 + k * 30);
      for (let k = 0; k + 1 < zs.length; k++) string([x + (k % 2 ? o : -o), y, zs[k]], [x + (k % 2 ? -o : o), y, zs[k + 1]]);
    }
    for (let j = 1; j <= 3; j++) {           // E-W roads z = j*100, x -400..0
      const z = j * CELL;
      const xs = [];
      for (let i = -4; i < 0; i++) for (const k of [-1, 0, 1]) xs.push(i * CELL + CELL / 2 + k * 30);
      for (let k = 0; k + 1 < xs.length; k++) string([xs[k], y, z + (k % 2 ? o : -o)], [xs[k + 1], y, z + (k % 2 ? -o : o)]);
    }
  }

  // tube-and-plank scaffolding with a green safety net on a few facades
  scaffolds(list, rnd) {
    let n = 0;
    for (const o of list) {
      if (n >= 12) break;
      const b = o.block;
      if (b.special || b.gas || b.type !== BT.BUILD || o.h > 45 || o.h < 12 || rnd() > 0.06) continue;
      // pick a street face
      const faces = [];
      if (o.x1 > b.cx + 34) faces.push(0); if (o.x0 < b.cx - 34) faces.push(1); if (o.z1 > b.cz + 34) faces.push(2); if (o.z0 < b.cz - 34) faces.push(3);
      if (!faces.length) continue;
      const fi = faces[Math.floor(rnd() * faces.length)];
      n++;
      const top = Math.min(o.h, 4.6 + 3.2 * 5);
      const L = fi < 2 ? o.z1 - o.z0 : o.x1 - o.x0;
      const P = (a, d, y) => fi === 0 ? [o.x1 + d, y, o.z0 + a] : fi === 1 ? [o.x0 - d, y, o.z0 + a] : fi === 2 ? [o.x0 + a, y, o.z1 + d] : [o.x0 + a, y, o.z0 - d];
      const c = this.ch(...[P(L / 2, 0, 0)[0], P(L / 2, 0, 0)[2]]);
      const tube = '#9aa0a6';
      for (let a = 0.4; a <= L - 0.3; a += 2.4) for (const d of [0.35, 1.45]) c.M.beam(P(a, d, CURB_H), P(a, d, top + 1), 0.06, tube);
      for (let y = CURB_H + 2; y <= top + 0.9; y += 2) {
        for (const d of [0.35, 1.45]) c.M.beam(P(0.4, d, y), P(L - 0.3, d, y), 0.05, tube);
        if (y > 3) {
          const p0 = P(0.3, 0.3, y + 0.02), p1 = P(L - 0.2, 1.5, y + 0.07);
          c.S.box(Math.min(p0[0], p1[0]), y + 0.02, Math.min(p0[2], p1[2]), Math.max(p0[0], p1[0]), y + 0.07, Math.max(p0[2], p1[2]), '#a9875e');
        }
      }
      // safety net on the outer face from the first deck up
      const q0 = P(0.3, 1.52, 3.2), q1 = P(L - 0.2, 1.52, 3.2), q2 = P(L - 0.2, 1.52, top + 1), q3 = P(0.3, 1.52, top + 1);
      const flip = fi === 1 || fi === 2;
      if (flip) c.NET.quad(q1, q0, q3, q2, rgb('#2f6b3f')); else c.NET.quad(q0, q1, q2, q3, rgb('#2f6b3f'));
    }
  }

  // manhole covers in the lanes (instanced flat discs)
  manholes(rnd) {
    const pts = [];
    for (let i = -N; i <= N; i++) for (let j = -N; j < N; j++) {
      for (let k = 0; k < 2; k++) {
        const along = j * CELL + 20 + rnd() * 60, lane = (rnd() < 0.5 ? -1 : 1) * LANE_OFF[rnd() < 0.5 ? 0 : 1];
        pts.push([i * CELL + lane, along]);   // N-S road
        pts.push([along, i * CELL + lane]);   // E-W road
      }
    }
    const rl = mulberry32(31337);
    const lane = () => (rl() < 0.5 ? -1 : 1) * LANE_OFF[rl() < 0.5 ? 0 : 1];
    for (let k = 0; k < 2; k++) {
      for (let i = LUNA.i0; i <= LUNA.i1; i++) for (let j = LUNA.j0; j < LUNA.j1; j++) pts.push([i * CELL + lane(), j * CELL + 20 + rl() * 60]);
      for (let j = LUNA.j0; j <= LUNA.j1; j++) for (let i = LUNA.i0; i < LUNA.i1; i++) pts.push([i * CELL + 20 + rl() * 60, j * CELL + lane()]);
    }
    for (let k = 0; k < 2; k++) {
      for (let i = COVE.i0; i <= COVE.i1; i++) for (let j = COVE.j0; j < COVE.j1; j++) pts.push([i * CELL + lane(), j * CELL + 20 + rl() * 60]);
      for (let j = COVE.j0; j <= COVE.j1; j++) for (let i = COVE.i0; i < COVE.i1; i++) pts.push([i * CELL + 20 + rl() * 60, j * CELL + lane()]);
    }
    const g = new THREE.CircleGeometry(0.42, 18).rotateX(-Math.PI / 2);
    const tex = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const x = cv.getContext('2d');
      x.fillStyle = '#2a2a2b'; x.beginPath(); x.arc(32, 32, 31, 0, 7); x.fill();
      x.strokeStyle = '#4a4a4c'; x.lineWidth = 3; x.beginPath(); x.arc(32, 32, 27, 0, 7); x.stroke();
      x.strokeStyle = '#3a3a3c'; x.lineWidth = 2;
      for (let k = -20; k <= 20; k += 6) { x.beginPath(); x.moveTo(12, 32 + k); x.lineTo(52, 32 + k); x.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const m = new THREE.InstancedMesh(g, atmoMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'manhole'), pts.length);
    const mx = new THREE.Matrix4();
    pts.forEach(([x, z], k) => { mx.makeRotationY(rnd() * 6.28); mx.setPosition(x, 0.012, z); m.setMatrixAt(k, mx); });
    m.receiveShadow = true;
    m.computeBoundingSphere();
    this.scene.add(m);
  }

  build() {
    const mats = {
      S: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.02 }), 'sdSolid'),
      M: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 }), 'sdMetal'),
      NG: atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'sdNightGlow', (sh) => {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.2 + 1.7 * uNight;');
      }),
      GL: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.35, depthWrite: false }), 'sdGlass'),
      NET: atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }), 'sdNet'),
      SIGN: atmoMat(new THREE.MeshStandardMaterial({ map: this.atlas.tex, roughness: 0.45, metalness: 0.2 }), 'sdSign'),
      AD: atmoMat(new THREE.MeshBasicMaterial({ map: adTexture() }), 'sdAd', (sh) => {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.55 + 0.9 * uNight;');
      }),
    };
    const shadow = { S: true, M: true };
    for (const c of this.chunks.values()) {
      for (const k of Object.keys(mats)) {
        const acc = c[k];
        if (!acc.p.length) continue;
        const g = acc.geo();
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, mats[k]);
        m.castShadow = !!shadow[k]; m.receiveShadow = k === 'S' || k === 'M';
        m.matrixAutoUpdate = false;
        if (k === 'GL' || k === 'NET') m.renderOrder = 5;
        this.scene.add(m);
      }
    }
  }

  update() {}
}
