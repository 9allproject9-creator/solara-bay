// The Solara Oversea Highway: a 16 km loop of six-lane motorway out at sea, ringing the bay 1.8-2.6 km from the
// town, reached only by teleport (the phone's 하이웨이 app). A low causeway skims the water down the west side past
// the Sunrise Viewpoint (a pull-off where you can park and sit facing the town across the water as the sun comes up
// behind its skyline), the road climbs onto the North Sky Bridge, a cable-stayed span 45 m up between two lit
// pylons, sweeps down past Luna Island, bores ~0.9 km through the east island in a sodium-lit tunnel and comes back
// along the south past Palm Cove on long viaducts. Wind farms turn offshore. Lamps every 50 m on the median make a
// string of lights across the sea at night, and traffic runs the whole loop (ai/hwtraffic.js).
//
// The road is a closed centripetal Catmull-Rom curve through CTRL, resampled every ~2 m: s runs along it (0..L),
// u across it (right of the direction of increasing s positive). Forward traffic (increasing s) keeps to u > 0.
// Everything else asks route.project(x, z) for (s, u) through a 10 m grid of nearest samples.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { hooks } from './layout.js';
import { ATMO } from '../engine/shaderlib.js';
import { MOUNDS } from './ground.js';
import { moundHeight, carveIsland } from './islands.js';
import { buildHighway } from './hwbuild.js';
import { HwTraffic } from '../ai/hwtraffic.js';
import { clamp, smoothstep, damp } from '../core/math.js';

// control points: x, z, deck height
export const CTRL = [
  [-2050, 1100, 5], [-2120, 0, 5], [-2080, -1000, 6], [-1850, -1800, 14], [-1300, -2300, 30],
  [-700, -2480, 45], [-100, -2500, 45], [550, -2420, 32], [1300, -2150, 16], [1950, -1700, 9],
  [2500, -1350, 8], [2720, -800, 8], [2650, -150, 8], [2450, 600, 6], [2250, 1450, 10],
  [1650, 2150, 18], [700, 2560, 14], [-350, 2620, 7], [-1300, 2380, 5], [-1850, 1850, 5],
];
// cross-section (u, m): median barrier to +-MED, lanes centred at LANE_U (inner/fast, middle, outer/slow), edge
// lines at 1.48 and 12.28, shoulder to the parapet's inner face at WALL, its outer face at HALF
export const LANE_U = [3.2, 6.8, 10.4];
export const WALL = 14.8, HALF = 15.36, MED = 0.42;
export const HW_NAME = '솔라라 오버시 하이웨이';
const GC = 10, G0 = -3000, GN = 600;   // nearest-sample grid: 10 m cells over x, z in [-3000, 3000]

export class Route {
  constructor(ctrl) {
    const n = ctrl.length, SUB = 80, dense = [];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const ci = [];
    for (let i = 0; i < n; i++) {
      const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
      const t0 = 0, t1 = t0 + Math.sqrt(dist(p0, p1)), t2 = t1 + Math.sqrt(dist(p1, p2)), t3 = t2 + Math.sqrt(dist(p2, p3));
      ci.push(dense.length);
      for (let k = 0; k < SUB; k++) {
        const t = t1 + (t2 - t1) * k / SUB;
        const L = (a, b, ta, tb) => [(tb - t) / (tb - ta) * a[0] + (t - ta) / (tb - ta) * b[0], (tb - t) / (tb - ta) * a[1] + (t - ta) / (tb - ta) * b[1]];
        const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
        dense.push(L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2));
      }
    }
    const M = dense.length, cum = new Float64Array(M + 1);
    for (let i = 0; i < M; i++) cum[i + 1] = cum[i] + dist(dense[i], dense[(i + 1) % M]);
    const L = cum[M];
    // N samples (a multiple of 4: the geometry stations are every 4th), ds apart, closing exactly
    const N = Math.round(L / 2 / 4) * 4, ds = L / N;
    this.N = N; this.ds = ds; this.L = L;
    this.X = new Float32Array(N); this.Z = new Float32Array(N); this.Y = new Float32Array(N);
    this.TX = new Float32Array(N); this.TZ = new Float32Array(N);
    let j = 0;
    for (let k = 0; k < N; k++) {
      const s = k * ds;
      while (j < M - 1 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      const a = dense[j], b = dense[(j + 1) % M];
      this.X[k] = a[0] + (b[0] - a[0]) * f; this.Z[k] = a[1] + (b[1] - a[1]) * f;
    }
    for (let k = 0; k < N; k++) {
      const a = (k - 1 + N) % N, b = (k + 1) % N;
      const dx = this.X[b] - this.X[a], dz = this.Z[b] - this.Z[a], l = Math.hypot(dx, dz) || 1;
      this.TX[k] = dx / l; this.TZ[k] = dz / l;
    }
    // heights: a periodic Hermite curve through the control heights (Catmull-Rom slopes), smoothed twice over 60 m
    this.cs = ci.map((i) => cum[i]);
    const cs = this.cs, H = ctrl.map((c) => c[2]);
    const sd = (a, b) => ((b - a) % L + L) % L;   // distance along from a to b
    const slope = (i) => (H[(i + 1) % n] - H[(i - 1 + n) % n]) / (sd(cs[(i - 1 + n) % n], cs[i]) + sd(cs[i], cs[(i + 1) % n]));
    let ii = 0;
    const raw = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const s = k * ds;
      while (ii < n - 1 && cs[ii + 1] <= s) ii++;
      const i2 = (ii + 1) % n, h = sd(cs[ii], cs[i2]), t = sd(cs[ii], s) / h;
      const t2 = t * t, t3 = t2 * t;
      raw[k] = (2 * t3 - 3 * t2 + 1) * H[ii] + (t3 - 2 * t2 + t) * h * slope(ii) + (-2 * t3 + 3 * t2) * H[i2] + (t3 - t2) * h * slope(i2);
    }
    for (let pass = 0; pass < 2; pass++) {
      const W = 15;
      for (let k = 0; k < N; k++) { let a = 0; for (let o = -W; o <= W; o++) a += raw[(k + o + N) % N]; this.Y[k] = a / (2 * W + 1); }
      raw.set(this.Y);
    }
    // nearest-sample grid (within 50 m of the centre line)
    this.near = new Int32Array(GN * GN).fill(-1);
    const nd = new Float32Array(GN * GN).fill(1e9);
    for (let k = 0; k < N; k++) {
      const cx = Math.floor((this.X[k] - G0) / GC), cz = Math.floor((this.Z[k] - G0) / GC);
      for (let i = cx - 5; i <= cx + 5; i++) for (let jj = cz - 5; jj <= cz + 5; jj++) {
        if (i < 0 || jj < 0 || i >= GN || jj >= GN) continue;
        const x = (i + 0.5) * GC + G0, z = (jj + 0.5) * GC + G0, d = (x - this.X[k]) ** 2 + (z - this.Z[k]) ** 2;
        if (d < 2500 && d < nd[i * GN + jj]) { nd[i * GN + jj] = d; this.near[i * GN + jj] = k; }
      }
    }
    this.q = { k: 0, s: 0, u: 0, y: 0, tx: 0, tz: 1 };
  }

  wrap(s) { const L = this.L; return ((s % L) + L) % L; }
  // signed distance along the loop from a to b (shortest way round)
  delta(a, b) { const L = this.L; let d = ((b - a) % L + L) % L; if (d > L / 2) d -= L; return d; }

  // the centre line at s: { x, z, y, tx, tz } (out reused)
  at(s, out = {}) {
    const N = this.N, f0 = this.wrap(s) / this.ds, k = Math.floor(f0) % N, k2 = (k + 1) % N, f = f0 - Math.floor(f0);
    out.x = this.X[k] + (this.X[k2] - this.X[k]) * f; out.z = this.Z[k] + (this.Z[k2] - this.Z[k]) * f;
    out.y = this.Y[k] + (this.Y[k2] - this.Y[k]) * f;
    let tx = this.TX[k] + (this.TX[k2] - this.TX[k]) * f, tz = this.TZ[k] + (this.TZ[k2] - this.TZ[k]) * f;
    const l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l;
    return out;
  }

  // the nearest point of the centre line to (x, z) within ~50 m: { k, s, u, y, tx, tz } (one shared object) or null
  project(x, z) {
    const i = Math.floor((x - G0) / GC), j = Math.floor((z - G0) / GC);
    if (i < 0 || j < 0 || i >= GN || j >= GN) return null;
    let k = this.near[i * GN + j];
    if (k < 0) return null;
    const X = this.X, Z = this.Z, N = this.N;
    let d = (x - X[k]) ** 2 + (z - Z[k]) ** 2;
    for (let it = 0; it < 16; it++) {
      const a = k + 1 === N ? 0 : k + 1, b = k === 0 ? N - 1 : k - 1;
      const da = (x - X[a]) ** 2 + (z - Z[a]) ** 2, db = (x - X[b]) ** 2 + (z - Z[b]) ** 2;
      if (da < d) { k = a; d = da; } else if (db < d) { k = b; d = db; } else break;
    }
    const tx = this.TX[k], tz = this.TZ[k], dx = x - X[k], dz = z - Z[k];
    const al = dx * tx + dz * tz;
    const q = this.q;
    q.k = k; q.u = -dx * tz + dz * tx; q.s = this.wrap(k * this.ds + al); q.tx = tx; q.tz = tz;
    const k2 = al >= 0 ? (k + 1) % N : (k - 1 + N) % N;
    q.y = this.Y[k] + (this.Y[k2] - this.Y[k]) * Math.min(1, Math.abs(al) / this.ds);
    return q;
  }
}

const _c = new Float32Array(8);

export class Highway {
  constructor(scene, statics, seats) {
    this.scene = scene;
    const R = this.route = new Route(CTRL);
    const L = R.L;
    // lamps on the median every ~50 m (a whole number of them round the loop, so the light pattern closes)
    this.LS = L / Math.round(L / 50);
    this.findTunnels();
    // the Sunrise Viewpoint: a pull-off on the town side of the west causeway (u > 0)
    const bc = R.cs[1] + 220;
    this.bay = { c: bc, s0: bc - 100, s1: bc + 100, taper: 45, w: 21, walk: 31.3, p0: bc - 45, p1: bc + 45 };
    this.pylons = [R.cs[5], R.cs[6]];
    // overhead sign gantries: s, and the sign panels facing forward / reverse traffic (hwbuild.js SIGNS)
    this.gantries = [
      { s: 400, f: 0, r: 1 }, { s: 2650, f: 2, r: 3 }, { s: 5300, f: 4, r: 5 }, { s: 6950, f: 6, r: 7 },
      { s: this.tunnels.length ? this.tunnels[0].s1 + 1150 : 10250, f: 8, r: 9 }, { s: 12900, f: 10, r: 10 }, { s: 15000, f: 11, r: 12 },
    ];
    const t0 = this.tunnels.length ? this.tunnels[0].s0 : R.cs[10];
    const tKm = this.tunnels.length ? ((this.tunnels[0].s1 - this.tunnels[0].s0) / 1000).toFixed(1) : '1';
    // teleport spots: s, u, heading along +s (dir 1) or across toward u > 0 (park)
    this.spots = [
      { name: '선라이즈 뷰포인트', sub: '서쪽 코즈웨이 · 바다 건너 시내가 보이는 전망 쉼터', s: bc + 1.5, u: 28.3, park: true },
      { name: '노스 스카이 브리지', sub: '45 m 높이 사장교로 올라가는 오르막', s: R.cs[4] - 260, u: 13.4 },
      { name: '이스트 아일랜드 터널', sub: '섬을 관통하는 ' + tKm + ' km 나트륨등 터널 앞', s: t0 - 520, u: 13.4 },
      { name: '사우스 오버시', sub: '팜 코브와 항구를 오른쪽에 두고 달리는 남쪽 고가', s: R.cs[15] + 300, u: 13.4 },
    ];
    this.sections = this.makeSections();
    this.fogK = 1; this.tunnelK = 0;
    this.saved = null;
    this.buildMap();
    hooks.deck = (x, z, y) => this.deck(x, z, y);
    hooks.name = (x, z) => this.name(x, z);
    statics.extra = (pos, y, h, r) => this.resolveCircle(pos, y, h, r);
    this.parts = buildHighway(this, scene, seats);
    this.traffic = new HwTraffic(this, scene);
  }

  // ---- where the road runs inside the east island: tunnels ----
  findTunnels() {
    const R = this.route, N = R.N, GS = 4;
    // (the islands are one height function: world/islands.js)
    const inside = (x, y, z) => y < moundHeight(x, z);
    const NS = N / GS, cov = new Uint8Array(NS), full = new Uint8Array(NS);
    for (let j = 0; j < NS; j++) {
      const k = j * GS, x = R.X[k], z = R.Z[k], y = R.Y[k], nx = -R.TZ[k], nz = R.TX[k];
      let a = 0, b = 0;
      for (const [u, h] of [[-16, 9.8], [16, 9.8], [-16, 1], [16, 1], [0, 5]]) { if (inside(x + nx * u, y + h, z + nz * u)) a++; else b++; }
      cov[j] = a > 0 ? 1 : 0; full[j] = b === 0 ? 1 : 0;
    }
    this.tunnels = [];
    for (let j = 0; j < NS; j++) {
      if (!cov[j] || cov[(j - 1 + NS) % NS]) continue;
      let e = j; while (cov[(e + 1) % NS] && e - j < NS) e++;
      // (one station of margin each side: the portal stands just clear of the hillside)
      this.tunnels.push({ s0: (j - 1) * GS * R.ds, s1: (e + 1) * GS * R.ds, name: '이스트 아일랜드 터널' });
    }
    this.full = full;   // per station: the tube wholly inside the hill (no outside shell needed)
    this.carvePortals();
  }
  // cut the hillside back where it would reach into the tube or over the approach road: near the portals the
  // ground between the deck and the tube's crown drops below the deck, leaving a rock cutting either side
  carvePortals() {
    const R = this.route;
    for (const t of this.tunnels) {
      for (const m of MOUNDS) {
        carveIsland(m, (x, y, z) => {
          const p = R.project(x, z);
          if (!p || Math.abs(p.u) > 21) return null;
          const s = R.wrap(p.s);
          if (s < t.s0 - 40 || s > t.s1 + 40) return null;
          return y > p.y - 2.5 && y < p.y + 12.5 ? p.y - 2.5 : null;
        });
      }
    }
  }
  inTunnel(s, m = 0) { for (const t of this.tunnels) if (s > t.s0 - m && s < t.s1 + m) return t; return null; }
  lampOK(s) { return !this.inTunnel(s, 24); }

  // the inner face of the wall on side (+1: u > 0, -1): the parapet, or out round the viewpoint's bay
  wallAt(s, side) {
    if (side < 0) return WALL;
    const B = this.bay;
    if (s <= B.s0 || s >= B.s1) return WALL;
    const t = s < B.s0 + B.taper ? (s - B.s0) / B.taper : s > B.s1 - B.taper ? (B.s1 - s) / B.taper : 1;
    return WALL + B.w * smoothstep(0, 1, t);
  }
  bayFull(s) { const B = this.bay; return s > B.s0 + B.taper && s < B.s1 - B.taper; }

  // ---- the deck as ground (layout.hooks.deck) ----
  deck(x, z, y) {
    const q = this.route.project(x, z);
    if (!q) return -Infinity;
    let top = q.y;
    if (q.u > HALF) {
      const bw = this.wallAt(q.s, 1);
      if (bw <= WALL || q.u > bw + 0.6) return -Infinity;
      if (q.u > this.bay.walk && this.bayFull(q.s)) top += 0.15;
    } else if (q.u < -HALF) return -Infinity;
    if (y < top - 1.2) return -Infinity;
    return top;
  }

  // ---- walls: the parapets (or the bay's railing) and the median barrier ----
  collideVehicle(v) {
    const q = this.route.project(v.x, v.z);
    if (!q || q.u > 60 || q.u < -60 || v.y < q.y - 1.5 || v.y > q.y + 3) return;
    const nx = -q.tz, nz = q.tx, u0 = q.u, s = q.s;
    const c = v.corners(_c);
    let mx = -1e9, mn = 1e9, ix = 0, im = 0;
    for (let i = 0; i < 8; i += 2) {
      const uc = u0 + (c[i] - v.x) * nx + (c[i + 1] - v.z) * nz;
      if (uc > mx) { mx = uc; ix = i; }
      if (uc < mn) { mn = uc; im = i; }
    }
    const wr = this.wallAt(s, 1);
    if (mx > wr) v.impact(-nx, -nz, mx - wr + 0.001, c[ix], c[ix + 1], null);
    else if (mn < -WALL) v.impact(nx, nz, -WALL - mn + 0.001, c[im], c[im + 1], null);
    if (u0 >= 0) { if (mn < MED) v.impact(nx, nz, MED - mn + 0.001, c[im], c[im + 1], null); }
    else if (mx > -MED) v.impact(-nx, -nz, mx + MED + 0.001, c[ix], c[ix + 1], null);
  }

  // people (StaticWorld.resolveCircle's extra)
  resolveCircle(pos, y, h, r) {
    if (pos.x < 1500 && pos.x > -1500 && pos.z < 1500 && pos.z > -1500) return false;
    const q = this.route.project(pos.x, pos.z);
    if (!q || y < q.y - 1.5 || y > q.y + 2.5) return false;
    const wr = this.wallAt(q.s, 1), u = q.u;
    let push = 0;
    if (u > wr - r) push = wr - r - u;
    else if (u < -WALL + r) push = -WALL + r - u;
    else if (u >= 0 && u < MED + r) push = MED + r - u;
    else if (u < 0 && u > -MED - r) push = -MED - r - u;
    if (!push) return false;
    pos.x += -q.tz * push; pos.z += q.tx * push;
    return true;
  }

  // ---- names for the HUD ----
  makeSections() {
    const cs = this.route.cs, t = this.tunnels[0];
    return [
      [cs[2], '노스웨스트 커브'], [cs[4] - 150, '노스 스카이 브리지'], [cs[7] + 150, '노스이스트 고가'], [cs[9], '이스트 아일랜드 구간'],
      [cs[13], '사우스이스트 커브'], [cs[15] - 200, '사우스 오버시'], [cs[18] + 300, '웨스트 코즈웨이'],
    ].map(([s, n]) => ({ s, n, t }));
  }
  sectionName(s) {
    if (this.inTunnel(s)) return this.tunnels[0].name;
    const B = this.bay;
    if (s > B.s0 && s < B.s1) return '선라이즈 뷰포인트';
    let name = this.sections[this.sections.length - 1].n;
    for (const sec of this.sections) if (s >= sec.s) name = sec.n;
    return name;
  }
  name(x, z) {
    const q = this.route.project(x, z);
    if (!q || Math.abs(q.u) > 50) return null;
    return '오버시 하이웨이 · ' + this.sectionName(q.s);
  }
  // on (or right by) the road
  near(x, z) { const q = this.route.project(x, z); return !!q && Math.abs(q.u) < 45; }

  // ---- the GPU's map of the road (shaderlib hwLight) ----
  buildMap() {
    const R = this.route, n = 360, data = new Float32Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * 20 - 3600, z = (j + 0.5) * 20 - 3600;
      const q = R.project(x, z);
      if (!q || Math.abs(q.u) > 48) continue;
      const o = (j * n + i) * 4;
      const kind = this.inTunnel(q.s) && Math.abs(q.u) < 20 ? 2 : 1;
      data[o] = q.s; data[o + 1] = q.u; data[o + 2] = Math.atan2(q.tx, q.tz); data[o + 3] = kind * 1000 + q.y;
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    ATMO.uHwMap.value = tex;
    ATMO.uHwLS.value = this.LS;
    ATMO.uHwOn.value = 1;
  }

  // ---- per frame ----
  update(dt) {
    const cp = G.camera.position;
    const far = Math.max(Math.abs(cp.x), Math.abs(cp.z));
    // the haze thins out over the open sea, so the town reads across the water (atmosphere.js)
    this.fogK = 1 - 0.74 * smoothstep(1350, 2100, far);
    let inT = 0;
    if (far > 1500) {
      const q = this.route.project(cp.x, cp.z);
      if (q && Math.abs(q.u) < 15.6 && cp.y < q.y + 9.6 && cp.y > q.y - 1) {
        const t = this.inTunnel(q.s);
        if (t) inT = clamp(Math.min(q.s - t.s0, t.s1 - q.s) / 40, 0, 1);
      }
    }
    this.tunnelK = damp(this.tunnelK, inT, 8, dt);
    if (this.parts) this.parts.update(dt);
    if (this.traffic) this.traffic.update(dt);
  }

  // ---- teleport ----
  playerXZ() { const P = G.player, v = P.vehicle; return v ? [v.x, v.z] : [P.pos.x, P.pos.z]; }
  get here() { const [x, z] = this.playerXZ(); return this.near(x, z); }

  // fade to black, run fn, fade back in
  fade(fn) {
    let el = document.getElementById('hwFade');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hwFade';
      el.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .35s ease;z-index:40';
      document.body.appendChild(el);
    }
    el.style.opacity = '1';
    setTimeout(() => {
      try { fn(); } finally {
        if (G.fleet) G.fleet.lodSnap = true;
        setTimeout(() => { el.style.opacity = '0'; }, 120);
      }
    }, 380);
  }

  // can the player go right now? (a message if not)
  blocked() {
    const P = G.player;
    if (P.state === 'dead' || P.state === 'busted') return '지금은 이동할 수 없어요.';
    if (P.state !== 'foot' && P.state !== 'drive' && P.state !== 'sit' && P.state !== 'bus') return '타고 내리는 중에는 이동할 수 없어요.';
    if (P.vehicle && P.vehicle.isHeli) return '헬기는 하이웨이에 가져갈 수 없어요. 내려서 다시 시도하세요.';
    if (P.vehicle && P.vehicle.isBoat) return '제트스키는 하이웨이에 가져갈 수 없어요. 내려서 다시 시도하세요.';
    if (P.vehicle && P.vehicle.spec.tank) return '전차는 하이웨이에 올라갈 수 없어요.';
    return null;
  }

  teleport(i, carType = null) {
    const why = this.blocked();
    if (why) { G.hud.toast(why); return false; }
    const sp = this.spots[i];
    this.fade(() => {
      const P = G.player;
      if (P.leaveSeat) P.leaveSeat();
      if (P.leaveBus) P.leaveBus(true, true);
      // remember where in town we left from (only the first hop: hopping along the highway keeps it)
      if (!this.here) {
        const v = P.vehicle;
        this.saved = v ? { x: v.x, z: v.z, h: v.heading } : { x: P.pos.x, z: P.pos.z, h: P.heading };
      }
      if (G.police) G.police.clear(true);
      if (G.missions && G.missions.active) { G.missions.end(false); G.hud.toast('진행 중이던 일은 취소됐어요.'); }
      const R = this.route, c = R.at(sp.s), nx = -c.tz, nz = c.tx;
      const x = c.x + nx * sp.u, z = c.z + nz * sp.u;
      const heading = sp.park ? Math.atan2(nx, nz) : Math.atan2(c.tx, c.tz);
      this.traffic.clearAround(x, z, 70);
      let v = P.vehicle;
      if (!v) {
        v = G.fleet.spawn(carType || 'super', x, z, heading);
        if (!v) { G.hud.toast('지금은 차를 더 부를 수 없어요.'); return; }
        v.persistent = true; v.keep = true;
        P.enterTarget = v;
        P.finishEnter();
      }
      this.place(v, x, z, heading);
      // (parked nose to the railing: headlights off till you drive, or they blaze off the benches a few metres ahead)
      v.lightsParked = !!sp.park;
      P.pos.set(v.x, v.y, v.z);
      G.cam.yaw = heading + Math.PI;
      G.hud.big(HW_NAME, `${sp.name} · ${(R.L / 1000).toFixed(1)} km 순환 · 속도 제한 없음`, 'story', 4);
      G.hud.toast('폰의 <b>하이웨이</b> 앱에서 다른 구간으로 가거나 <b>마을로 돌아갈</b> 수 있어요.');
    });
    return true;
  }

  // set a vehicle down at rest
  place(v, x, z, heading) {
    v.x = x; v.z = z; v.heading = heading;
    v.y = this.deck(x, z, Infinity);
    if (!isFinite(v.y)) v.y = 0;
    v.vx = v.vz = v.vy = 0; v.av = 0; v.steer = 0;
    v.airborne = false; v.airTime = 0; v.sinking = 0; v.splashed = false; v.pitch = 0;
    v.sleeping = false;
  }

  goHome() {
    const why = this.blocked();
    if (why) { G.hud.toast(why); return; }
    const to = this.saved || { x: 0, z: 40.5, h: 0 };
    this.fade(() => {
      const P = G.player;
      if (P.leaveSeat) P.leaveSeat();
      const v = P.vehicle;
      let x = to.x, z = to.z;
      // (step forward along the heading while another car is parked on the spot)
      for (let k = 0; k < 6; k++) {
        if (!G.vehicles.some((o) => o !== v && (o.x - x) ** 2 + (o.z - z) ** 2 < 36)) break;
        x += Math.sin(to.h) * 7; z += Math.cos(to.h) * 7;
      }
      if (v) {
        v.x = x; v.z = z; v.heading = to.h;
        v.y = G.world.groundHeight(x, z);
        v.vx = v.vz = v.vy = 0; v.av = 0; v.airborne = false; v.sinking = 0; v.sleeping = false;
        P.pos.set(x, v.y, z);
      } else {
        P.pos.set(x, G.world.groundHeight(x, z), z);
        P.vel.set(0, 0, 0);
      }
      G.cam.yaw = to.h + Math.PI;
      this.saved = null;
      G.hud.toast('마을로 돌아왔어요.');
    });
  }

  // ---- maps ----
  drawRadar(g, px, pz, zoom, k) {
    const q = this.route.project(px, pz);
    let k0 = -1;
    if (q) k0 = q.k;
    else if (Math.max(Math.abs(px), Math.abs(pz)) > 1500) {
      // (off the road out at sea: the nearest stretch, if any is in range)
      let bd = 1e12;
      for (let k2 = 0; k2 < this.route.N; k2 += 25) { const d = (this.route.X[k2] - px) ** 2 + (this.route.Z[k2] - pz) ** 2; if (d < bd) { bd = d; k0 = k2; } }
      if (bd > 900 * 900) k0 = -1;
    }
    if (k0 < 0) return;
    const R = this.route, N = R.N;
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => {
      g.beginPath();
      for (let o = -700; o <= 700; o += 4) {
        const kk = (k0 + o + N) % N;
        if (o === -700) g.moveTo(R.X[kk] - px, R.Z[kk] - pz); else g.lineTo(R.X[kk] - px, R.Z[kk] - pz);
      }
    };
    path(); g.strokeStyle = '#aab6c0'; g.lineWidth = Math.max(34, 9 * k / zoom); g.stroke();
    path(); g.strokeStyle = '#4c5966'; g.lineWidth = Math.max(30, 7 * k / zoom); g.stroke();
    path(); g.strokeStyle = 'rgba(244,214,120,0.85)'; g.lineWidth = Math.max(0.8, 1.2 * k / zoom); g.stroke();
    g.restore();
  }

  drawMap(g, mz) {
    const R = this.route, N = R.N;
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    const path = (k0, k1) => { g.beginPath(); for (let k = k0; k <= k1; k += 5) { const kk = k % N; if (k === k0) g.moveTo(R.X[kk], R.Z[kk]); else g.lineTo(R.X[kk], R.Z[kk]); } };
    path(0, N); g.strokeStyle = '#9aa6b1'; g.lineWidth = Math.max(36, 5 / mz); g.stroke();
    path(0, N); g.strokeStyle = '#46525e'; g.lineWidth = Math.max(30, 3.6 / mz); g.stroke();
    for (const t of this.tunnels) {
      path(Math.floor(t.s0 / R.ds), Math.ceil(t.s1 / R.ds));
      g.setLineDash([24 / Math.max(mz, 0.05) * 0.4, 16 / Math.max(mz, 0.05) * 0.4]); g.strokeStyle = '#1f262d'; g.lineWidth = Math.max(26, 3 / mz); g.stroke(); g.setLineDash([]);
    }
    path(Math.floor(this.pylons[0] / R.ds) - 150, Math.ceil(this.pylons[1] / R.ds) + 150);
    g.strokeStyle = '#8fd0ff'; g.lineWidth = Math.max(10, 1.4 / mz); g.stroke();
    const fs = Math.max(13 / mz, 26);
    g.font = `700 ${fs}px "IBM Plex Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const label = (s, txt, off) => {
      const c = R.at(s), nx = -c.tz, nz = c.tx;
      const x = c.x + nx * off, z = c.z + nz * off;
      g.lineWidth = fs * 0.22; g.strokeStyle = 'rgba(4,12,20,0.9)'; g.strokeText(txt, x, z);
      g.fillStyle = '#ffe2a8'; g.fillText(txt, x, z);
    };
    const cs = R.cs;
    label(cs[0] + 500, '솔라라 오버시 하이웨이', -fs * 3.2);
    label(this.bay.c, '☀ 선라이즈 뷰포인트', fs * 4.2);
    label((this.pylons[0] + this.pylons[1]) / 2, '노스 스카이 브리지', -fs * 2.4);
    if (this.tunnels[0]) label((this.tunnels[0].s0 + this.tunnels[0].s1) / 2, '이스트 아일랜드 터널', -fs * 4.5);
    label(cs[16], '사우스 오버시', -fs * 2.4);
    g.restore();
  }
}
