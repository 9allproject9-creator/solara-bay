// City layout: a square island with a Manhattan-style road grid, and Luna Island across a channel to the north,
// joined to it by two bridges. Roads run along x = k*CELL and z = k*CELL (the city: k in [-N, N]). Blocks sit between them.
import { mulberry32 } from '../core/math.js';

export const CELL = 100;
export const ROAD_W = 16;
export const HALF_ROAD = 8;
export const SIDEWALK = 4.5;
export const CURB_H = 0.15;
export const N = 7;
export const CITY_HALF = N * CELL;          // 700: outermost road centerline
export const COAST = CITY_HALF + HALF_ROAD; // 708: outer edge of the perimeter road
export const PROM = COAST + 8;              // 716: outer edge of the promenade
export const BLOCK_HALF = CELL / 2 - HALF_ROAD; // 42: block slab half size
export const LOT_HALF = BLOCK_HALF - SIDEWALK;  // 37.5: buildable lot half size
export const LANE_W = 3.5;
export const LANE_OFF = [1.95, 5.45];       // lane centers from road centerline (inner, outer)
export const STOP_D = 12.8;                 // stop line distance from intersection center
export const SEA_LEVEL = -0.6;
export const LAMP_POLE = 8.8;               // lamp pole offset from road centerline
export const LAMP_HEAD = 7.0;               // lamp head offset (over the curb lane)
export const LAMP_H = 7.6;
export const SIG_CYCLE = 26;

// ---- the street grids: the city, Luna Island across the channel to the north, Palm Cove across the one to the
// south-west ----
// A grid's roads run along x = 100 i (i0..i1) and z = 100 j (j0..j1); its perimeter road is edged by an 8 m promenade,
// then the beach. Blocks sit between the roads.
export const GRIDS = [
  { name: 'city', i0: -N, i1: N, j0: -N, j1: N },
  { name: 'luna', i0: -4, i1: 3, j0: -13, j1: -10 },
  { name: 'cove', i0: -7, i1: -1, j0: 10, j1: 13 },
];
for (const R of GRIDS) {
  R.x0 = R.i0 * CELL; R.x1 = R.i1 * CELL; R.z0 = R.j0 * CELL; R.z1 = R.j1 * CELL;   // outermost road centre lines
  R.cx = (R.x0 + R.x1) / 2; R.cz = (R.z0 + R.z1) / 2; R.hx = (R.x1 - R.x0) / 2; R.hz = (R.z1 - R.z0) / 2;
}
export const LUNA = GRIDS[1];
export const COVE = GRIDS[2];
export const ISLANDS = GRIDS.slice(1);
export const EDGE = PROM - CITY_HALF;   // 16: from the outermost road centre line to the promenade's outer edge
// within grid R's promenade (shrunk by m) / within its perimeter road's outer edge
export const inProm = (R, x, z, m = 0) => Math.abs(x - R.cx) < R.hx + EDGE - m && Math.abs(z - R.cz) < R.hz + EDGE - m;
export const inCoast = (R, x, z) => Math.abs(x - R.cx) <= R.hx + HALF_ROAD && Math.abs(z - R.cz) <= R.hz + HALF_ROAD;
export function gridAt(x, z, m = 0) { for (const R of GRIDS) if (inProm(R, x, z, m)) return R; return null; }
// the bridges: decks along x = 100 i over a channel, from the outer edge of one grid's perimeter road to the next
// one's (zN: the north end, zS: the south end), arching up to H at mid-span; road +-8 m, then a walkway each side to
// the parapet's outer face at hw
export const BRIDGE = { H: 8, hw: 11.3 };
export const BRIDGES = [
  { i: -3, zN: LUNA.z1 + HALF_ROAD, zS: -COAST, name: '문게이트 브리지' },
  { i: 2, zN: LUNA.z1 + HALF_ROAD, zS: -COAST, name: '스타라이트 브리지' },
  { i: -5, zN: COAST, zS: COVE.z0 - HALF_ROAD, name: '코브 브리지' },
  { i: -2, zN: COAST, zS: COVE.z0 - HALF_ROAD, name: '선셋 코즈웨이' },
];
for (const b of BRIDGES) { b.x = b.i * CELL; b.len = b.zS - b.zN; }
// the deck's height at z on bridge k
export const deckHeight = (z, k) => { const b = BRIDGES[k]; return BRIDGE.H * Math.sin(Math.PI * Math.min(1, Math.max(0, (b.zS - z) / b.len))); };
export function bridgeAt(x, z) {
  for (let k = 0; k < BRIDGES.length; k++) { const b = BRIDGES[k]; if (z > b.zN && z < b.zS && Math.abs(x - b.x) < BRIDGE.hw) return k; }
  return -1;
}
// the bridges' mid-span nodes: no cross streets, no signals
export const bridgeNode = (i, j) => BRIDGES.some((b) => b.i === i && j * CELL > b.zN && j * CELL < b.zS);
// the bridges that land on grid R's north (side -1) or south (side +1) promenade
export const bridgesOn = (R, side) => BRIDGES.filter((b) => (side < 0 ? b.zS === R.z0 - HALF_ROAD : b.zN === R.z1 + HALF_ROAD));

export const BT = { BUILD: 0, PARK: 1, PLAZA: 2, PARKING: 3, PROMENADE: 4, HOUSES: 5, GAS: 6, SITE: 7, STADIUM: 8, PORT: 9, TOWER: 10 };
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // +X, +Z, -X, -Z

// Signed distance outside grid R's promenade, and outside the nearest one (positive = on the beach / in the sea)
export function gridDist(R, x, z) {
  const qx = Math.abs(x - R.cx) - R.hx - EDGE, qz = Math.abs(z - R.cz) - R.hz - EDGE;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}
export function islandDist(x, z) {
  let d = Infinity;
  for (const R of GRIDS) d = Math.min(d, gridDist(R, x, z));
  return d;
}
// the grid nearest to (x, z)
export function nearestGrid(x, z) {
  let best = GRIDS[0], bd = Infinity;
  for (const R of GRIDS) { const d = gridDist(R, x, z); if (d < bd) { bd = d; best = R; } }
  return best;
}
export function beachHeight(d) {
  if (d < 70) return 0.12 - 0.017 * d;
  return Math.max(-30, -1.07 - (d - 70) * 0.06);
}

// Stunt ramps registered by the world builder: {x,z,dx,dz,len,wid,h}
export const ramps = [];

// Raised walkable/drivable rectangles outside the street grid (port quay, marina docks, lighthouse rock): {x0,z0,x1,z1,y}
export const pads = [];
export function padHeight(x, z) {
  let h = -Infinity;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && p.y > h) h = p.y;
  }
  return h;
}

// ---- round 4 districts (see world/harbor.js) ----
export const PORT_Q = { x0: 228, x1: 622, z0: 708, z1: 800 };          // container quay over the south (+z) promenade and beach
export const SHIP = { x0: 330, x1: 512, z0: 810, z1: 842, deck: 9.0 };  // moored cargo ship
export const MARINA = { x0: 716, x1: 836, z0: 300, z1: 566 };          // east (+x) shore docks
export const LIGHTHOUSE = { x: -752, z: -752 };
export const TOWER = { bx: 0, bz: -2, x: 50, z: -150 };
export const LAKE = { bx: 2, bz: 2, x: 250, z: 250, r: 17 };

export function rampHeight(x, z) {
  let h = -Infinity;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const lx = x - r.x, lz = z - r.z;
    const along = lx * r.dx + lz * r.dz;
    if (along < 0 || along > r.len) continue;
    const across = -lx * r.dz + lz * r.dx;
    if (Math.abs(across) > r.wid * 0.5) continue;
    const v = r.base + r.h * (along / r.len);
    if (v > h) h = v;
  }
  return h;
}

// The ground under (x, z) for a body at height y (leave y out for the topmost surface). On a bridge, a body more
// than UNDER_DECK below the deck's surface is under the bridge: its ground is the sand or the sea bed beneath.
export const UNDER_DECK = 1.0;
export function baseGround(x, z, y = Infinity) {
  const bk = bridgeAt(x, z);
  if (bk >= 0) {
    const d = deckHeight(z, bk) + (Math.abs(x - BRIDGES[bk].x) > HALF_ROAD ? CURB_H : 0);
    if (y > d - UNDER_DECK) return d;
  }
  const R = gridAt(x, z);
  if (!R) return beachHeight(islandDist(x, z));
  if (!inCoast(R, x, z)) return CURB_H;
  const lx = x - Math.round(x / CELL) * CELL;
  const lz = z - Math.round(z / CELL) * CELL;
  if (Math.abs(lx) < HALF_ROAD || Math.abs(lz) < HALF_ROAD) return 0;
  return CURB_H;
}

// Surfaces that other modules add far out at sea (world/highway.js sets deck(x, z, y): its deck's height there, or
// -Infinity) and the names they give their places (name(x, z): a district name or null)
export const hooks = { deck: null, name: null };
const FAR = 1500;   // (beyond every street grid, their beaches and the bridges between them)

export function groundHeight(x, z, y = Infinity) {
  let b = baseGround(x, z, y);
  if (hooks.deck && (x > FAR || x < -FAR || z > FAR || z < -FAR)) { const d = hooks.deck(x, z, y); if (d > b) b = d; }
  if (pads.length && (Math.abs(x) > 700 || Math.abs(z) > 700)) { const p = padHeight(x, z); if (p > b) b = p; }
  if (ramps.length) { const r = rampHeight(x, z); if (r > b) return r; }
  return b;
}

export function isRoad(x, z) {
  const bk = bridgeAt(x, z);
  if (bk >= 0) return Math.abs(x - BRIDGES[bk].x) < HALF_ROAD;
  const R = gridAt(x, z);
  if (!R || !inCoast(R, x, z)) return false;
  const lx = x - Math.round(x / CELL) * CELL;
  const lz = z - Math.round(z / CELL) * CELL;
  return Math.abs(lx) < HALF_ROAD || Math.abs(lz) < HALF_ROAD;
}

// Traffic signal state for intersection (i,j). axis 0 = traffic moving along X, 1 = along Z.
// returns 0 green, 1 yellow, 2 red. Mirrored exactly in GLSL (see shaderlib).
export function sigOffset(i, j) {
  return (((i * 3.1 + j * 1.7) % SIG_CYCLE) + SIG_CYCLE) % SIG_CYCLE;
}
export function signalState(i, j, axis, t) {
  const c = (((t + sigOffset(i, j)) % SIG_CYCLE) + SIG_CYCLE) % SIG_CYCLE;
  if (axis === 0) return c >= 0.5 && c < 11 ? 0 : c >= 11 && c < 13.5 ? 1 : 2;
  return c >= 14 && c < 24 ? 0 : c >= 24 ? 1 : 2;
}

export const nodeValid = (i, j) => GRIDS.some((R) => i >= R.i0 && i <= R.i1 && j >= R.j0 && j <= R.j1) || bridgeNode(i, j);
// the nearest road node of the grid nearest to (x, z)
export function nearestNode(x, z) {
  const R = nearestGrid(x, z);
  return [Math.max(R.i0, Math.min(R.i1, Math.round(x / CELL))), Math.max(R.j0, Math.min(R.j1, Math.round(z / CELL)))];
}

// ---------- districts ----------
export function blockDistrict(bx, bz) {
  if (bx < -N || bx >= N || bz < -N || bz >= N) return bz > 0 ? 'cove' : 'luna';
  const u = bx + 0.5, v = bz + 0.5;
  const re = Math.hypot(u, v), r = Math.max(Math.abs(u), Math.abs(v));
  if (re < 2.6) return 'downtown';
  if (r > 5.9) return 'coast';
  if (re < 4.7) return 'midtown';
  return 'outer';
}

// enterable shops (kind, block, the side the storefront faces)
export const SHOPS = [
  { kind: 'store', name: '24/7 편의점', bx: -7, bz: 0, face: 'W' },
  { kind: 'guns', name: '아이언사이트 총포상', bx: -7, bz: 1, face: 'W' },
  { kind: 'diner', name: '선셋 다이너', bx: -7, bz: -1, face: 'W' },
  { kind: 'clothes', name: '코스트 부티크', bx: -6, bz: 1, face: 'N' },
  { kind: 'safehouse', name: '세이프하우스', bx: -6, bz: 0, face: 'W' },
  { kind: 'store', name: '24/7 편의점', bx: 2, bz: 3, face: 'S' },
  { kind: 'guns', name: '아이언사이트 총포상', bx: 3, bz: -2, face: 'E' },
  { kind: 'diner', name: '선셋 다이너', bx: -2, bz: 5, face: 'N' },
];
export const PARK_BLOCKS = new Set(['1,1', '2,1', '1,2', '2,2', '-5,-2', '4,-4']);
export const GAS_BLOCKS = new Map([['4,1', 'W'], ['-5,3', 'E'], ['1,-5', 'S'], ['-4,-4', 'N'], ['5,4', 'W']]);
export const SITE_BLOCKS = new Set(['0,-3']);
export const STADIUM_BLOCKS = new Set(['5,-1']);
export const PORT_BLOCKS = new Set(['2,6', '3,6', '4,6', '5,6']);
export const TOWER_BLOCKS = new Set([`${TOWER.bx},${TOWER.bz}`]);
export const SPECIAL = {
  hospital: [{ bx: -4, bz: 1, name: '솔라라 종합병원' }, { bx: 3, bz: -6, name: '노스 메디컬' }],
  police: [{ bx: 2, bz: -3, name: '솔라라 경찰서' }, { bx: -3, bz: 4, name: '남부 경찰서' }],
};

export function districtName(x, z) {
  if (hooks.name && (x > FAR || x < -FAR || z > FAR || z < -FAR)) { const n = hooks.name(x, z); if (n) return n; }
  if (x > 200 && x < PORT_Q.x1 + 10 && z > 600 && z < SHIP.z1 + 20) return '솔라라 컨테이너 항만';
  if (x > 700 && x < MARINA.x1 + 20 && z > MARINA.z0 - 10 && z < MARINA.z1 + 10) return '솔라라 마리나';
  if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 45) return '등대곶';
  if (Math.abs(x - TOWER.x) < 50 && Math.abs(z - TOWER.z) < 50) return '스카이 타워 광장';
  if (Math.abs(x - LAKE.x) < 50 && Math.abs(z - LAKE.z) < 50) return '선라이즈 호수공원';
  const bk = bridgeAt(x, z);
  if (bk >= 0) return BRIDGES[bk].name;
  const NG = nearestGrid(x, z);
  if (NG === LUNA) {
    const L = LUNA, dl = gridDist(L, x, z);
    if (dl > 4) return '루나 비치';
    if (!inCoast(L, x, z)) return '루나 프롬나드';
    return z > L.z1 - CELL ? '루나 하버프런트' : z < L.z0 + CELL ? '루나 노스엔드' : '루나 스트립';
  }
  if (NG === COVE) {
    const C = COVE, dc = gridDist(C, x, z);
    if (dc > 4) return z > C.z1 ? '팜 코브 비치' : x < C.x0 ? '웨스트 코브 해변' : x > C.x1 ? '코브 포인트' : '코브 채널';
    if (!inCoast(C, x, z)) return '코브 프롬나드';
    if (Math.abs(x - COVE_SQ.x) < 50 && Math.abs(z - COVE_SQ.z) < 50) return '코브 스퀘어';
    if (z < C.z0 + CELL) return '코브 리조트';
    if (z > C.z1 - CELL) return '팜 코브 힐스';
    return x < -400 ? '웨스트 코브' : '팜 코브';
  }
  const d = islandDist(x, z);
  if (d > 4) {
    if (Math.abs(x) > Math.abs(z)) return x > 0 ? '코랄 비치' : '선셋 비치';
    return z > 0 ? '하버 비치' : '노스 쇼어';
  }
  if (Math.abs(x) > COAST || Math.abs(z) > COAST) return '오션 프롬나드';
  const bx = Math.floor(x / CELL), bz = Math.floor(z / CELL);
  if (PARK_BLOCKS.has(`${bx},${bz}`) && bx >= 1 && bx <= 2 && bz >= 1 && bz <= 2) return '선라이즈 파크';
  const dist = blockDistrict(bx, bz);
  if (dist === 'downtown') return '솔라라 다운타운';
  if (dist === 'midtown') {
    if (x >= 0 && z < 0) return '하이츠';
    if (x < 0 && z < 0) return '올드타운';
    if (x >= 0) return '마리나 디스트릭트';
    return '아트 디스트릭트';
  }
  if (dist === 'coast') {
    if (Math.abs(x) > Math.abs(z)) return x > 0 ? '코랄 쇼어' : '웨스트 엔드';
    return z > 0 ? '포트 사이드' : '노스 힐스';
  }
  if (Math.abs(x) > Math.abs(z)) return x > 0 ? '이스트 빌리지' : '웨스트 빌리지';
  return z > 0 ? '사우스 게이트' : '노스 게이트';
}

// ---------- block plan ----------
export function planBlocks(seed = 20261126) {
  const rnd = mulberry32(seed);
  const blocks = [];
  const specialAt = new Map();
  for (const h of SPECIAL.hospital) specialAt.set(`${h.bx},${h.bz}`, { kind: 'hospital', name: h.name });
  for (const p of SPECIAL.police) specialAt.set(`${p.bx},${p.bz}`, { kind: 'police', name: p.name });
  const shopAt = new Map(SHOPS.map((sh) => [`${sh.bx},${sh.bz}`, sh]));
  for (let bx = -N; bx < N; bx++) {
    for (let bz = -N; bz < N; bz++) {
      const key = `${bx},${bz}`;
      const district = blockDistrict(bx, bz);
      let type = BT.BUILD;
      const r = rnd();
      if (shopAt.has(key)) type = BT.BUILD;
      else if (PARK_BLOCKS.has(key)) type = BT.PARK;
      else if (specialAt.has(key)) type = BT.BUILD;
      else if (district === 'downtown' && r < 0.1) type = BT.PLAZA;
      else if ((district === 'midtown' || district === 'outer') && r < 0.09) type = BT.PARKING;
      else if (district === 'outer' && r > 0.95) type = BT.PARK;
      else if (district === 'coast' && r < 0.07) type = BT.PARKING;
      if (!shopAt.has(key) && !specialAt.has(key) && !PARK_BLOCKS.has(key)) {
        if (GAS_BLOCKS.has(key)) type = BT.GAS;
        else if (SITE_BLOCKS.has(key)) type = BT.SITE;
        else if (STADIUM_BLOCKS.has(key)) type = BT.STADIUM;
        else if (PORT_BLOCKS.has(key)) type = BT.PORT;
        else if (TOWER_BLOCKS.has(key)) type = BT.TOWER;
        else if (district === 'outer' && type === BT.BUILD && r > 0.52 && r < 0.9) type = BT.HOUSES;
      }
      blocks.push({
        bx, bz, key, district, type,
        cx: (bx + 0.5) * CELL, cz: (bz + 0.5) * CELL,
        seed: Math.floor(rnd() * 1e9),
        special: specialAt.get(key) || null,
        shop: shopAt.get(key) || null,
        gas: type === BT.GAS ? { face: GAS_BLOCKS.get(key) } : null,
      });
    }
  }
  // Luna Island: nightlife blocks round a central plaza (its own random stream: the city stays as it was)
  const rl = mulberry32(seed + 5150);
  const L = GRIDS[1];
  for (let bx = L.i0; bx < L.i1; bx++) {
    for (let bz = L.j0; bz < L.j1; bz++) {
      const key = `${bx},${bz}`;
      blocks.push({
        bx, bz, key, district: 'luna', type: LUNA_PLAZA.has(key) ? BT.PLAZA : BT.BUILD,
        cx: (bx + 0.5) * CELL, cz: (bz + 0.5) * CELL, seed: Math.floor(rl() * 1e9), special: null, shop: null, gas: null,
      });
    }
  }
  // Palm Cove: white resort blocks facing the city across the channel, a square and a park in the middle, villas
  // with pools on the quiet south side (its own random stream too)
  const rc = mulberry32(seed + 6160);
  const C = GRIDS[2];
  for (let bx = C.i0; bx < C.i1; bx++) {
    for (let bz = C.j0; bz < C.j1; bz++) {
      const key = `${bx},${bz}`;
      const type = COVE_TYPES.get(key) ?? (bz === C.j1 - 1 ? BT.HOUSES : BT.BUILD);
      blocks.push({
        bx, bz, key, district: 'cove', type,
        cx: (bx + 0.5) * CELL, cz: (bz + 0.5) * CELL, seed: Math.floor(rc() * 1e9), special: null, shop: null,
        gas: type === BT.GAS ? { face: 'N' } : null,
      });
    }
  }
  return blocks;
}
export const LUNA_PLAZA = new Set(['-1,-12']);
// Palm Cove's own blocks (the rest: resort and town blocks, villas along the south road)
export const COVE_TYPES = new Map([['-4,11', BT.PLAZA], ['-5,11', BT.PARK], ['-7,11', BT.HOUSES], ['-2,11', BT.HOUSES], ['-3,12', BT.BUILD], ['-6,12', BT.PARK]]);
export const COVE_SQ = { x: -350, z: 1150 };

// where each extra grid's blocks start in the block list (the city's 4 N^2 first)
const GRID_BASE = [0];
for (let k = 1, n = 4 * N * N; k < GRIDS.length; k++) { GRID_BASE.push(n); n += (GRIDS[k].i1 - GRIDS[k].i0) * (GRIDS[k].j1 - GRIDS[k].j0); }
export function blockOf(blocks, bx, bz) {
  if (bx >= -N && bx < N && bz >= -N && bz < N) return blocks[(bx + N) * (2 * N) + (bz + N)];
  for (let k = 1; k < GRIDS.length; k++) {
    const L = GRIDS[k];
    if (bx >= L.i0 && bx < L.i1 && bz >= L.j0 && bz < L.j1) return blocks[GRID_BASE[k] + (bx - L.i0) * (L.j1 - L.j0) + (bz - L.j0)] || null;
  }
  return null;
}
export function blockAt(blocks, x, z) {
  return blockOf(blocks, Math.floor(x / CELL), Math.floor(z / CELL));
}
