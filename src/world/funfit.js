// Fit-outs for the fun shops and the lobbies. The surf shop: boards standing in a wall rack and lying on floor
// racks, a longboard hung from the ceiling, wetsuits, skateboard decks, fins, leashes and wax. The arcade: upright
// cabinets, claw machines, air hockey, a basketball machine, racing seats, a dance machine, the prize counter, a
// change machine. Lobbies: parcel lockers, a notice board, a floor directory, a luggage cart. Same frame as units.js:
// a along the storefront, d inward from the glass, y up from the floor.
import { SURF, boardOutline, deckOutline } from './interiorart.js';
import { garment, GARMENT } from './furnish.js';

const WOOD = '#b98a5a', DARKW = '#6b4a33', CHROME = '#d9dde3', STEEL = '#c3c7cc', BLACK = '#1d1d1f';
const BOARD_L = [1.85, 2.75, 1.65, 2.2], BOARD_W = [0.5, 0.58, 0.54, 0.55];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const BY_SHAPE = [0, 1, 2, 3].map((s) => SURF.map((b, i) => (b.shape === s ? i : -1)).filter((i) => i >= 0));
const FIN = [[0.06, 0], [0.025, 0.055], [-0.03, 0.105], [-0.05, 0.1], [-0.045, 0]];
export const boardLen = (i) => BOARD_L[SURF[i % SURF.length].shape];

// walls as frames: at(p, o) = the point p along the wall, o out from its face; n = into the room; t = along it
function wallFrame(wall, W2, back) {
  if (wall === 'back') return { at: (p, o) => [p, back - o], n: [0, -1, 0], t: [1, 0, 0] };
  if (wall === 'right') return { at: (p, o) => [W2 - 0.12 - o, p], n: [-1, 0, 0], t: [0, -1, 0] };
  return { at: (p, o) => [-W2 + 0.12 + o, p], n: [1, 0, 0], t: [0, 1, 0] };
}
function wbox(k, F, p0, p1, o0, o1, y0, y1, c, opt) {
  const [a0, d0] = F.at(p0, o0), [a1, d1] = F.at(p1, o1);
  k.box(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), y0, y1, c, opt);
}

// ---------- boards ----------
// a surfboard centred on (a, d, y): U across it, V along it to the nose (local unit vectors); the deck with its art
// faces U x V, the fins stand off the bottom near the tail
export function surfboard(k, a, d, y, U, V, i) {
  const B = SURF[i % SURF.length], L = BOARD_L[B.shape], W = BOARD_W[B.shape], th = 0.06;
  k.plate(a, d, y, U, V, boardOutline(B.shape, 20).map(([x, v]) => [x * W / 2, v * L / 2]), th, B.base, { pat: 10 });
  const n = cross(U, V), o = th / 2 + 0.002;
  k.decal('surfArt', i % SURF.length, a + n[0] * o, d + n[1] * o, y + n[2] * o, W * 0.985, L * 0.99, n, V);
  const tv = -L / 2 + 0.17, nb = [-n[0], -n[1], -n[2]];
  for (const x of B.shape === 1 ? [0] : B.shape === 2 ? [-0.1, 0.1] : [-0.1, 0, 0.1]) {
    const q = th / 2, fa = a + U[0] * x + V[0] * tv + nb[0] * q, fd = d + U[1] * x + V[1] * tv + nb[1] * q, fy = y + U[2] * x + V[2] * tv + nb[2] * q;
    k.plate(fa, fd, fy, V, nb, x === 0 && B.shape === 1 ? FIN.map(([p, h]) => [p * 1.5, h * 1.6]) : FIN, 0.008, '#2a2b2e', { c: [0, 0.04] });
  }
}
// boards standing nose up along the back wall from a0 to a1, leaning back a little and grouped by shape (longboards,
// funboards, shortboards, fish): a padded floor rail, a batten with pegs on the wall
export function boardWall(k, a0, a1, back) {
  const n = Math.floor((a1 - a0) / 0.36);
  if (n < 2) return;
  const step = (a1 - a0) / n, tilt = 0.075, V = [0, Math.sin(tilt), Math.cos(tilt)];
  k.box(a0, a1, back - 0.45, back, 0, 0.1, DARKW, { pat: 2 });
  k.box(a0 + 0.02, a1 - 0.02, back - 0.42, back - 0.26, 0.1, 0.13, '#2a2b2e', { noAO: true });
  k.box(a0, a1, back - 0.07, back, 1.9, 2.0, DARKW, { pat: 2, noAO: true });
  k.colBox(a0, a1, back - 0.45, back, 2.0);
  k.wallTake('back', a0, a1);
  const groups = [[0.22, 1], [0.36, 3], [0.8, 0], [1.01, 2]];
  for (let j = 0; j < n; j++) {
    const a = a0 + (j + 0.5) * step, f = (j + 0.5) / n, shape = groups.find((g) => f < g[0])[1], L = BOARD_L[shape];
    surfboard(k, a, back - 0.34 + (L / 2) * Math.sin(tilt), 0.13 + (L / 2) * Math.cos(tilt), [1, 0, 0], V, k.pick(BY_SHAPE[shape]));
    if (j < n - 1) k.tube([a + step / 2, back - 0.07, 1.95], [a + step / 2, back - 0.21, 1.97], 0.011, CHROME, { layer: 'metal', seg: 5 });
  }
}
// a free-standing rack of boards lying deck up with their noses to the front: wooden end frames with padded arms on
// `tiers` levels; the boards run along d over them. Returns the longest board's length (its footprint along d)
export function boardRack(k, a, dm, tiers = 4) {
  const top = 0.28 + tiers * 0.32;
  for (const fd of [dm - 0.62, dm + 0.62]) {
    for (const s of [-1, 1]) k.box(a + s * 0.31 - 0.03, a + s * 0.31 + 0.03, fd - 0.03, fd + 0.03, 0.05, top, WOOD, { pat: 2 });
    k.box(a - 0.37, a + 0.37, fd - 0.08, fd + 0.08, 0, 0.05, WOOD, { pat: 2 });
    for (let t = 0; t < tiers; t++) { const y = 0.28 + t * 0.32; k.box(a - 0.34, a + 0.34, fd - 0.05, fd + 0.05, y - 0.035, y, '#2a2b2e', { noAO: true }); }
    k.box(a - 0.34, a + 0.34, fd - 0.035, fd + 0.035, top, top + 0.035, WOOD, { noAO: true, pat: 2 });
  }
  let maxL = 0;
  for (let t = 0; t < tiers; t++) {
    const shape = k.pick([0, 0, 2, 3, 3, 1]), i = k.pick(BY_SHAPE[shape]);
    maxL = Math.max(maxL, BOARD_L[shape]);
    surfboard(k, a, dm, 0.28 + t * 0.32 + 0.031, [-1, 0, 0], [0, -1, 0], i);
  }
  k.colBox(a - 0.38, a + 0.38, dm - maxL / 2, dm + maxL / 2, 1.5);
  k.shadowRect(a - 0.33, a + 0.33, dm - 0.7, dm + 0.7, 0.25, 0.3);
  return maxL;
}
// a longboard hung flat under the ceiling on two wires, the art side down
export function hangingBoard(k, a, d, y, HC, i) {
  const L = boardLen(i);
  surfboard(k, a, d, y, [0, 1, 0], [1, 0, 0], i);
  for (const s of [-1, 1]) k.tube([a + s * L * 0.3, d, y + 0.03], [a + s * L * 0.3, d, HC], 0.003, '#8a9098', { seg: 3 });
  k.ceilTake(a - L / 2, a + L / 2, d - 0.35, d + 0.35);
}

// ---------- wetsuits, decks, accessories ----------
// a wetsuit on a hanger at x along a rail that runs along `along` ('a' / 'd'), at q across it: black neoprene with a
// coloured chest panel and seams, the arms down its sides, long legs
function wetsuit(k, x, q, along, panel, top) {
  const ua = along === 'a';
  const B = (t0, t1, w0, w1, y0, y1, c, o) => { const lo = Math.min(w0, w1), hi = Math.max(w0, w1); if (ua) k.box(x + t0, x + t1, q + lo, q + hi, y0, y1, c, o); else k.box(q + lo, q + hi, x + t0, x + t1, y0, y1, c, o); };
  const th = 0.038, y = top - 0.12, NEO = '#151517', F = { noAO: true, pat: 16 }, jl = k.r(-0.04, 0.04);
  B(-0.003, 0.003, -0.003, 0.003, y + 0.02, top + 0.02, '#c9ccd0', { noAO: true, layer: 'metal' });
  B(-0.006, 0.006, -0.2, 0.2, y - 0.012, y + 0.01, '#2a2b2e', { noAO: true });
  B(-th, th, -0.18, 0.18, y - 0.62, y, NEO, F);
  B(-th - 0.002, th + 0.002, -0.18, 0.18, y - 0.27, y - 0.03, panel, F);
  B(-th - 0.003, th + 0.003, -0.18, 0.18, y - 0.3, y - 0.285, '#3a3c40', F);
  for (const s of [-1, 1]) {
    B(-th * 0.8, th * 0.8, s * 0.18, s * 0.245, y - 0.68, y - 0.04, NEO, F);
    B(-th * 0.8 - 0.002, th * 0.8 + 0.002, s * 0.18, s * 0.245, y - 0.2, y - 0.04, panel, F);
    B(-th * 0.85, th * 0.85, s * 0.015, s * 0.165, y - 1.4 + jl, y - 0.6, NEO, F);
  }
}
// wetsuits on a rail along a side wall (s = 1 right, -1 left) from d0 to d1, in runs of a colour
export function wetsuitRail(k, s, d0, d1, W2, top = 2.0) {
  const aw = s * (W2 - 0.12), q = aw - s * 0.32;
  for (const d of [d0, d1]) k.tube([aw, d, top], [q, d, top], 0.012, CHROME, { layer: 'metal', seg: 6 });
  k.tube([q, d0, top], [q, d1, top], 0.013, CHROME, { layer: 'metal', seg: 6 });
  let x = d0 + 0.08;
  while (x < d1 - 0.07) {
    const col = k.pick(['#0e7c86', '#c8281e', '#2d7ac9', '#6a6d72', '#ff7a3d', '#1d1d1f', '#ffd23f']), n = 2 + Math.floor(k.rnd() * 3);
    for (let i = 0; i < n && x < d1 - 0.07; i++) { wetsuit(k, x, q, 'd', col, top - 0.02); x += 0.092; }
    x += 0.03;
  }
  k.colBox(Math.min(aw, q - s * 0.28), Math.max(aw, q - s * 0.28), d0, d1, 2.0);
  k.wallTake(s > 0 ? 'right' : 'left', d0, d1);
}
// clothes on a wall rail along a side wall (s = 1 right, -1 left) from d0 to d1, in runs of a colour
export function wallRail(k, s, d0, d1, W2, types, top = 1.75) {
  const aw = s * (W2 - 0.12), q = aw - s * 0.3;
  for (const d of [d0, d1]) k.tube([aw, d, top], [q, d, top], 0.012, CHROME, { layer: 'metal', seg: 6 });
  k.tube([q, d0, top], [q, d1, top], 0.013, CHROME, { layer: 'metal', seg: 6 });
  let x = d0 + 0.07;
  while (x < d1 - 0.06) {
    const col = k.pick(GARMENT), t = k.pick(types), n = 3 + Math.floor(k.rnd() * 4);
    for (let i = 0; i < n && x < d1 - 0.06; i++) { garment(k, x, q, 'd', col, t, top - 0.04); x += 0.085; }
    x += 0.035;
  }
  k.colBox(Math.min(aw, q - s * 0.26), Math.max(aw, q - s * 0.26), d0, d1, 1.8);
  k.wallTake(s > 0 ? 'right' : 'left', d0, d1);
}
// skateboard decks in a row on a wall, graphics out, centred at height y, from p0 to p1 along the wall
export function deckWall(k, wall, p0, p1, y, W2, back) {
  const n = Math.floor((p1 - p0) / 0.3);
  if (n < 1) return;
  const F = wallFrame(wall, W2, back), step = (p1 - p0) / n, L = 0.81, Wd = 0.21, th = 0.014, V = [0, 0, 1];
  const pts = deckOutline(Wd / L, 8).map(([x, v]) => [x * Wd / 2, v * L / 2]), o = th / 2 + 0.002, i0 = Math.floor(k.rnd() * 6);
  for (let j = 0; j < n; j++) {
    const [a, d] = F.at(p0 + (j + 0.5) * step, 0.035);
    k.plate(a, d, y, F.t, V, pts, th, '#d9b98a', {});
    k.decal('deck', (i0 + j) % 6, a + F.n[0] * o, d + F.n[1] * o, y, Wd * 0.985, L * 0.99, F.n, V);
    for (const dy of [-0.25, 0.25]) { const [pa, pd] = F.at(p0 + (j + 0.5) * step, 0); k.tube([pa, pd, y + dy], [pa + F.n[0] * 0.028, pd + F.n[1] * 0.028, y + dy], 0.006, '#2a2b2e', { seg: 4 }); }
  }
  k.wallTake(wall, p0, p1);
}
// a pegboard of surf accessories on a wall from p0 to p1: fin sets on cards, leashes coiled on hooks, and a shelf of
// wax pucks and boxes below
export function surfAccessories(k, wall, p0, p1, W2, back, y0 = 1.15) {
  const F = wallFrame(wall, W2, back), up = [0, 0, 1];
  wbox(k, F, p0, p1, 0, 0.02, y0, y0 + 1.05, '#d9c9a8', { noAO: true, pat: 2, sc: 0.5 });
  wbox(k, F, p0, p1, 0, 0.24, y0 - 0.06, y0 - 0.03, DARKW, { noAO: true, pat: 2 });
  let p = p0 + 0.18, j = 0;
  while (p < p1 - 0.15) {
    if (j % 3 !== 2) {   // a fin set: a card with two or three fins
      const [a, d] = F.at(p, 0.022);
      k.decal('white', 0, a + F.n[0] * 0.001, d + F.n[1] * 0.001, y0 + 0.62, 0.17, 0.26, F.n, up, { tint: k.pick(['#ffffff', '#1d1d1f', '#0e7c86', '#ffd23f']) });
      const col = k.pick(['#1d1d1f', '#5a6068', '#2d7ac9', '#ff7a3d', '#3dd6c4']), nf = k.rnd() < 0.5 ? 2 : 3;
      for (let f = 0; f < nf; f++) {
        const [fa, fd] = F.at(p + (f - (nf - 1) / 2) * 0.055, 0.03);
        k.plate(fa, fd, y0 + 0.56, F.t, up, FIN.map(([u, v]) => [u * 0.8, v * 0.8]), 0.006, col, { c: [0, 0.03] });
      }
    } else {             // a leash coiled on a hook
      const [ha, hd] = F.at(p, 0);
      k.tube([ha, hd, y0 + 0.82], [ha + F.n[0] * 0.07, hd + F.n[1] * 0.07, y0 + 0.84], 0.006, CHROME, { layer: 'metal', seg: 4 });
      const col = k.pick(['#1d1d1f', '#2d7ac9', '#3a8a4a', '#c8281e']);
      for (const r of [0.075, 0.068, 0.082]) {
        let prev = null;
        for (let q = 0; q <= 12; q++) {
          const t = (q / 12) * Math.PI * 2, [ca, cd] = F.at(p + Math.cos(t) * r, 0.05);
          const pt = [ca, cd, y0 + 0.74 + Math.sin(t) * r];
          if (prev) k.tube(prev, pt, 0.006, col, { seg: 4 });
          prev = pt;
        }
      }
      wbox(k, F, p - 0.04, p + 0.04, 0.035, 0.065, y0 + 0.5, y0 + 0.62, col, { noAO: true });
    }
    p += 0.26; j++;
  }
  // the wax shelf
  for (let x = p0 + 0.08; x < p1 - 0.08; x += 0.1) {
    const [a, d] = F.at(x, 0.12);
    if (k.rnd() < 0.35) { k.box(a - 0.04, a + 0.04, d - 0.04, d + 0.04, y0 - 0.03, y0 + 0.08, k.pick(['#ffd23f', '#ff57a8', '#3dd6c4', '#ffffff']), { noAO: true }); continue; }
    const n = 1 + Math.floor(k.rnd() * 4), col = k.pick(['#f4efe0', '#ffd23f', '#ff9ac8', '#9fe8d8']);
    for (let i = 0; i < n; i++) { k.cyl(a, d, 0.038, y0 - 0.03 + i * 0.03, y0 - 0.002 + i * 0.03, col, { seg: 10, noAO: true }); }
    k.cyl(a, d, 0.039, y0 - 0.03 + n * 0.03 - 0.004, y0 - 0.03 + n * 0.03, k.pick(['#c8281e', '#1f5fae', '#1d1d1f']), { seg: 10, noAO: true });
  }
  k.wallTake(wall, p0, p1);
}
// a round display table: caps, flip-flops, sunscreen and a tray of sunglasses on a turned wooden top
export function displayTable(k, a, d, r = 0.6) {
  const h = 0.78;
  k.lathe(a, d, [[0.32, 0], [0.3, 0.04], [0.06, 0.08], [0.05, h - 0.06], [0.1, h - 0.03]], DARKW, { seg: 16 });
  k.cyl(a, d, r, h - 0.035, h, '#c9a27c', { seg: 24, pat: 2, sc: 0.6, bot: true });
  k.colBox(a - r, a + r, d - r, d + r, 1.0);
  k.shadowDisc(a, d, 0.3, 0.2, 0.4);
  for (let i = 0; i < 4; i++) {                      // caps
    const t = (i / 4) * Math.PI * 2 + 0.4, ca = a + Math.cos(t) * r * 0.62, cd = d + Math.sin(t) * r * 0.62, col = k.pick(['#1d1d1f', '#0e7c86', '#f2efe8', '#c8281e', '#2d7ac9']);
    k.lathe(ca, cd, [[0.085, h], [0.08, h + 0.04], [0.06, h + 0.075], [0.03, h + 0.09], [0.0005, h + 0.095]], col, { seg: 12, pat: 16 });
    k.obox(ca + Math.cos(t) * 0.1, cd + Math.sin(t) * 0.1, h + 0.006, [Math.cos(t), Math.sin(t), 0], [0, 0, 1], 0.06, 0.004, 0.075, col, {});
  }
  const sole = [[0.045, 0.12], [0.05, 0.03], [0.04, -0.07], [0.03, -0.12], [-0.03, -0.12], [-0.04, -0.07], [-0.045, 0.03], [-0.035, 0.12], [0, 0.135]];
  for (let i = 0; i < 2; i++) {                      // flip-flops in pairs
    const col = k.pick(['#ffd23f', '#3dd6c4', '#ff57a8', '#1d1d1f']);
    for (const s of [-1, 1]) {
      const fa = a + (i ? 0.18 : -0.2) + s * 0.055, fd = d + (i ? -0.12 : 0.15);
      k.plate(fa, fd, h + 0.012, [1, 0, 0], [0, 1, 0], sole, 0.022, col, { c: [0, 0] });
      k.tube([fa, fd + 0.07, h + 0.024], [fa - 0.03, fd - 0.02, h + 0.04], 0.005, '#f2f2f2', { seg: 3 });
      k.tube([fa, fd + 0.07, h + 0.024], [fa + 0.03, fd - 0.02, h + 0.04], 0.005, '#f2f2f2', { seg: 3 });
    }
  }
  for (let i = 0; i < 5; i++) {                      // sunscreen
    const sa = a - 0.06 + (i % 3) * 0.06, sd = d - 0.02 + Math.floor(i / 3) * 0.06;
    k.lathe(sa, sd, [[0.022, h], [0.024, h + 0.13], [0.012, h + 0.15], [0.01, h + 0.17]], k.pick(['#ff7a3d', '#ffd23f', '#ffffff', '#2d7ac9']), { seg: 8 });
  }
  k.box(a + 0.12, a + 0.36, d + 0.12, d + 0.3, h, h + 0.02, BLACK, { noAO: true });
  for (let i = 0; i < 4; i++) k.obox(a + 0.18 + (i % 2) * 0.12, d + 0.17 + Math.floor(i / 2) * 0.08, h + 0.03, [1, 0, 0], [0, 0, 1], 0.05, 0.012, 0.004, ['#1d1d1f', '#5a3a1a', '#2d7ac9', '#c8281e'][i], {});
}
// a spinner of sunglasses on a counter top at (a, d, h)
export function sunglassStand(k, a, d, h) {
  k.cyl(a, d, 0.09, h, h + 0.02, BLACK, { seg: 12, noAO: true });
  k.cyl(a, d, 0.012, h + 0.02, h + 0.55, CHROME, { seg: 6, layer: 'metal', noAO: true });
  for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
    const t = (q / 4) * Math.PI * 2 + r * 0.4, y = h + 0.17 + r * 0.1, ca = a + Math.cos(t) * 0.07, cd = d + Math.sin(t) * 0.07;
    const col = ['#1d1d1f', '#5a3a1a', '#c8281e', '#ffffff'][(r + q) % 4];
    k.obox(ca, cd, y, [-Math.sin(t), Math.cos(t), 0], [0, 0, 1], 0.06, 0.018, 0.006, col, {});
  }
}

// ---------- arcade ----------
const FR = [[0, -1], [1, 0], [0, 1], [-1, 0]];
// a frame for a machine facing f (0: -d, 1: +a, 2: +d, 3: -a) round (a, d): x to its side, z forward to the player
function rf(k, a, d, f) {
  const [fa, fd] = FR[f], ra = -fd, rd = fa;
  const P = (x, z) => [a + ra * x + fa * z, d + rd * x + fd * z];
  const v = (x, z, y) => [ra * x + fa * z, rd * x + fd * z, y];
  const rect = (x0, x1, z0, z1) => { const [pa, pd] = P(x0, z0), [qa, qd] = P(x1, z1); return [Math.min(pa, qa), Math.max(pa, qa), Math.min(pd, qd), Math.max(pd, qd)]; };
  return {
    P, v,
    box: (x0, x1, z0, z1, y0, y1, c, o = {}) => { const r = rect(x0, x1, z0, z1); k.box(r[0], r[1], r[2], r[3], y0, y1, c, o); },
    col: (x0, x1, z0, z1, h) => { const r = rect(x0, x1, z0, z1); k.colBox(r[0], r[1], r[2], r[3], h); },
    ceil: (x0, x1, z0, z1) => { const r = rect(x0, x1, z0, z1); k.ceilTake(r[0], r[1], r[2], r[3]); },
    shadow: (x0, x1, z0, z1, s, kk) => { const r = rect(x0, x1, z0, z1); k.shadowRect(r[0], r[1], r[2], r[3], s, kk); },
    cyl: (x, z, r, y0, y1, c, o = {}) => { const [pa, pd] = P(x, z); k.cyl(pa, pd, r, y0, y1, c, o); },
    lathe: (x, z, prof, c, o = {}) => { const [pa, pd] = P(x, z); k.lathe(pa, pd, prof, c, o); },
    tube: (p, q, r, c, o = {}) => { const [pa, pd] = P(p[0], p[1]), [qa, qd] = P(q[0], q[1]); k.tube([pa, pd, p[2]], [qa, qd, q[2]], r, c, o); },
    decal: (cell, i, x, z, y, w, h, n, up, o = {}) => { const [pa, pd] = P(x, z); k.decal(cell, i, pa, pd, y, w, h, n, up, o); },
    obox: (x, z, y, u, vv, hu, hv, hw, c, o = {}) => { const [pa, pd] = P(x, z); k.obox(pa, pd, y, u, vv, hu, hv, hw, c, o); },
    plate: (x, z, y, U, V, pts, th, c, o = {}) => { const [pa, pd] = P(x, z); k.plate(pa, pd, y, U, V, pts, th, c, o); },
    light: (x, z, y, c, I, R, dn = 0) => { const [pa, pd] = P(x, z); k.light(pa, pd, y, c, I, R, dn); },
  };
}
// a round ball (lathe) of radius r centred at height y
function ball(R, x, z, y, r, col, seg = 8, opt = {}) {
  R.lathe(x, z, [[0.0005, y - r], [r * 0.7, y - r * 0.71], [r, y], [r * 0.7, y + r * 0.71], [0.0005, y + r]], col, { seg, ...opt });
}
// a plush toy: a round body, a head with two ears
function plush(R, x, z, y, r, col) {
  ball(R, x, z, y, r, col, 8, { pat: 16 });
  ball(R, x, z, y + r * 1.25, r * 0.62, col, 8, { pat: 16 });
  for (const s of [-1, 1]) ball(R, x + s * r * 0.45, z, y + r * 1.75, r * 0.22, col, 6, { pat: 16 });
}
const CAB_SIDE = [[0.25, 0], [-0.45, 0], [-0.45, 1.85], [0.26, 1.85], [0.26, 1.6], [0.32, 1.02], [0.58, 0.94], [0.58, 0.8], [0.25, 0.7]];
const SCR_LIGHT = ['#7a8cff', '#ff7a3d', '#ff9a3d', '#3dd6ff', '#3d6bff', '#ffd23f'];
// an upright arcade cabinet facing f: shaped side panels, a control panel sloping to the player (one or two sets of
// stick and buttons), the screen tilted back in its bezel, the lit marquee over it, the coin door below
export function cabinet(k, a, d, f, i) {
  const R = rf(k, a, d, f), side = ['#c8281e', '#1f5fae', '#f2c14e', '#1d1d1f', '#2a8a4a', '#6a2a8a'][i % 6], body = '#141418';
  for (const s of [-1, 1]) R.plate(s * 0.335, 0, 0, R.v(0, 1, 0), [0, 0, 1], CAB_SIDE, 0.025, side, { c: [-0.1, 0.9], pat: 10 });
  R.box(-0.325, 0.325, -0.45, -0.42, 0, 1.85, body);
  R.box(-0.325, 0.325, -0.45, 0.26, 1.82, 1.85, body);
  R.box(-0.325, 0.325, 0.22, 0.25, 0.1, 0.7, body);
  R.box(-0.325, 0.325, 0.22, 0.255, 0, 0.1, '#2a2b2e', { noAO: true });
  R.box(-0.325, 0.325, 0.25, 0.58, 0.72, 0.8, body, { noAO: true });
  R.box(-0.325, 0.325, 0.55, 0.58, 0.8, 0.94, body, { noAO: true, k: 1.4 });
  // the control panel
  const pv = R.v(0, 0.294, 0.956), right = R.v(1, 0, 0);
  R.obox(0, 0.441, 0.951, right, pv, 0.325, 0.03, 0.136, '#2b2b33', {});
  const two = i % 3 === 0;
  for (const px of two ? [-0.2, 0.08] : [-0.08]) {
    const t = 0.45, z = 0.58 - 0.26 * t, yt = 0.94 + 0.08 * t + 0.002;
    R.cyl(px, z, 0.007, yt, yt + 0.07, '#cfcfd4', { seg: 5, noAO: true });
    ball(R, px, z, yt + 0.085, 0.022, ['#e0302f', '#1d1d1f', '#ffd23f'][i % 3], 8);
    for (let j = 0; j < 3; j++) { const bz = 0.58 - 0.26 * (0.42 + (j % 2) * 0.12); R.cyl(px + 0.08 + j * 0.045, bz, 0.016, yt - 0.005, yt + 0.008, ['#ff3d3d', '#ffe02f', '#3dd6ff'][j], { layer: 'glow', seg: 8, noAO: true }); }
  }
  // the screen, tilted back
  const su = R.v(0, -0.103, 0.995), sn = R.v(0, 0.995, 0.103);
  R.obox(0, 0.27, 1.308, right, su, 0.325, 0.29, 0.02, '#08080c', {});
  R.decal('arcade', i % 6, 0, 0.2935, 1.3105, 0.38, 0.5, sn, su, { layer: 'glowTex', k: 1.0 });
  // the marquee
  R.box(-0.325, 0.325, 0.18, 0.33, 1.6, 1.84, body);
  R.decal('marquee', i % 6, 0, 0.332, 1.72, 0.6, 0.16, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex', k: 1.1 });
  // the coin door
  R.box(-0.12, 0.12, 0.25, 0.262, 0.28, 0.62, '#3a3c40', { layer: 'metal', noAO: true });
  for (const x of [-0.05, 0.05]) R.box(x - 0.018, x + 0.018, 0.262, 0.266, 0.47, 0.53, '#ff3d2e', { layer: 'glow', k: 1.0 });
  R.light(0, 0.9, 1.3, SCR_LIGHT[i % 6], 1.3, 2.6, 0);
  R.col(-0.36, 0.36, -0.45, 0.58, 1.85);
  R.shadow(-0.35, 0.35, -0.45, 0.25, 0.12, 0.45);
}
// a claw machine facing f: a coloured base with a lit trim, the glass box with a heap of plush toys, the prize chute
// in the front corner, the gantry and claw, the lit top sign; the stick and button on a ledge in front
export function clawMachine(k, a, d, f, i) {
  const R = rf(k, a, d, f), col = ['#ff3d8a', '#ffb02e', '#3dd6ff', '#9a6bff'][i % 4];
  R.box(-0.42, 0.42, -0.42, 0.42, 0, 0.85, col, { pat: 10 });
  R.box(-0.425, 0.425, 0.42, 0.425, 0.1, 0.13, '#ffffff', { layer: 'glow', k: 0.9, noAO: true });
  R.box(-0.43, 0.43, -0.43, 0.43, 0.84, 0.87, CHROME, { layer: 'metal', noAO: true });
  R.box(0.12, 0.36, 0.42, 0.432, 0.2, 0.46, BLACK, { noAO: true });
  R.box(0.14, 0.34, 0.432, 0.436, 0.24, 0.42, '#3a3c40', { noAO: true });
  R.box(-0.42, 0.42, 0.42, 0.56, 0.86, 0.92, '#2b2b33', { noAO: true });
  R.cyl(-0.15, 0.49, 0.007, 0.92, 0.99, '#cfcfd4', { seg: 5, noAO: true });
  ball(R, -0.15, 0.49, 1.005, 0.022, '#e0302f', 8);
  R.cyl(0.12, 0.49, 0.03, 0.92, 0.94, '#ffe02f', { layer: 'glow', seg: 10, noAO: true });
  // the glass box
  for (const [x, z] of [[-0.415, -0.415], [0.415, -0.415], [-0.415, 0.415], [0.415, 0.415]]) R.box(x - 0.015, x + 0.015, z - 0.015, z + 0.015, 0.87, 1.85, CHROME, { layer: 'metal', noAO: true });
  R.box(-0.4, 0.4, 0.405, 0.412, 0.87, 1.85, '#ffffff', { layer: 'glass' });
  R.box(-0.4, 0.4, -0.412, -0.405, 0.87, 1.85, '#ffffff', { layer: 'glass' });
  for (const s of [-1, 1]) R.box(s * 0.405 - 0.0035, s * 0.405 + 0.0035, -0.4, 0.4, 0.87, 1.85, '#ffffff', { layer: 'glass' });
  R.box(-0.4, 0.4, -0.4, 0.4, 0.87, 0.875, '#2a1a3a', { noAO: true });
  R.box(0.16, 0.4, 0.16, 0.4, 0.875, 1.12, '#ffffff', { layer: 'glass' });
  // the heap of plush, higher in the middle
  const pc = ['#ffb6c8', '#ffe08a', '#a8e0ff', '#c8a8ff', '#ffffff', '#a8f0b8', '#c98a5a', '#ff8a8a'];
  for (let j = 0; j < 22; j++) {
    const x = k.r(-0.33, 0.33), z = k.r(-0.33, 0.33);
    if (x > 0.08 && z > 0.08) continue;
    const r = k.r(0.05, 0.075), rise = (1 - Math.max(Math.abs(x), Math.abs(z)) / 0.4) * 0.14;
    plush(R, x, z, 0.875 + r + rise + k.r(0, 0.05), r, k.pick(pc));
  }
  // gantry and claw
  for (const z of [-0.37, 0.37]) R.box(-0.4, 0.4, z - 0.01, z + 0.01, 1.78, 1.8, STEEL, { layer: 'metal', noAO: true });
  const cx = k.r(-0.2, 0.15), cz = k.r(-0.2, 0.1);
  R.box(cx - 0.015, cx + 0.015, -0.38, 0.38, 1.76, 1.78, STEEL, { layer: 'metal', noAO: true });
  R.box(cx - 0.04, cx + 0.04, cz - 0.04, cz + 0.04, 1.71, 1.76, '#2a2b2e', { noAO: true });
  R.tube([cx, cz, 1.71], [cx, cz, 1.47], 0.003, '#9aa0a6', { seg: 3 });
  R.cyl(cx, cz, 0.032, 1.41, 1.47, CHROME, { layer: 'metal', seg: 10, noAO: true });
  for (let q = 0; q < 3; q++) {
    const t = (q / 3) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    R.tube([cx + c * 0.02, cz + s * 0.02, 1.415], [cx + c * 0.06, cz + s * 0.06, 1.34], 0.005, CHROME, { layer: 'metal', seg: 4 });
    R.tube([cx + c * 0.06, cz + s * 0.06, 1.34], [cx + c * 0.035, cz + s * 0.035, 1.29], 0.005, CHROME, { layer: 'metal', seg: 4 });
  }
  // the top sign
  R.box(-0.43, 0.43, -0.43, 0.43, 1.85, 2.08, col, { k: 0.75, noAO: true });
  R.decal('clawTop', 0, 0, 0.432, 1.965, 0.8, 0.24, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex', k: 1.05 });
  R.box(-0.4, 0.4, -0.4, 0.4, 1.845, 1.85, '#ffffff', { layer: 'glow', k: 0.9, noAO: true });
  R.light(0, 0, 1.75, '#fff0f6', 1.6, 2.2, 0.6);
  R.col(-0.43, 0.43, -0.43, 0.56, 2.1);
  R.shadow(-0.42, 0.42, -0.42, 0.42, 0.12, 0.45);
}
// an air hockey table along z: a pedestal, the blue apron, the white field with glowing lines and goal creases, red
// rails with the goal slots, a puck and two mallets, score boxes at the ends and a lamp over it
export function airHockey(k, a, d, f, HC) {
  const R = rf(k, a, d, f), L = 1.05, W = 0.58, ys = 0.785;
  R.box(-W + 0.1, W - 0.1, -L + 0.15, L - 0.15, 0, 0.68, BLACK);
  R.box(-W, W, -L, L, 0.68, 0.78, '#1f5fae', { pat: 10, noAO: true });
  R.box(-W + 0.06, W - 0.06, -L + 0.06, L - 0.06, 0.78, ys, '#f4f6f8', { pat: 10, noAO: true });
  for (const s of [-1, 1]) R.box(s * W - 0.03, s * W + 0.03, -L, L, 0.78, 0.84, '#e8302f', { noAO: true });
  for (const e of [-1, 1]) for (const s of [-1, 1]) R.box(s > 0 ? 0.16 : -W, s > 0 ? W : -0.16, e * L - 0.03, e * L + 0.03, 0.78, 0.84, '#e8302f', { noAO: true });
  R.box(-W + 0.06, W - 0.06, -0.006, 0.006, ys, ys + 0.002, '#ff3d3d', { layer: 'glow', k: 0.9, noAO: true });
  const arc = (cz, r, t0, t1, n, c) => { let prev = null; for (let q = 0; q <= n; q++) { const t = t0 + (t1 - t0) * (q / n), p = [Math.cos(t) * r, cz + Math.sin(t) * r, ys + 0.002]; if (prev) R.tube(prev, p, 0.004, c, { layer: 'glow', seg: 3 }); prev = p; } };
  arc(0, 0.15, 0, Math.PI * 2, 16, '#ff3d3d');
  arc(-L + 0.06, 0.22, 0, Math.PI, 10, '#3d8aff');
  arc(L - 0.06, 0.22, Math.PI, Math.PI * 2, 10, '#3d8aff');
  R.cyl(0.12, 0.25, 0.04, ys, ys + 0.01, '#e8302f', { seg: 12, noAO: true });
  for (const [z, c] of [[-L + 0.32, '#e8302f'], [L - 0.32, '#2d7ac9']]) { R.cyl(0.05, z, 0.05, ys, ys + 0.025, c, { seg: 12, noAO: true }); R.cyl(0.05, z, 0.022, ys + 0.025, ys + 0.07, c, { seg: 10, noAO: true }); }
  for (const e of [-1, 1]) {
    R.box(-0.16, 0.16, e * L - (e > 0 ? 0 : 0.08), e * L + (e > 0 ? 0.08 : 0), 0.84, 1.02, BLACK, { noAO: true });
    R.decal('score', 0, 0, e * L - e * 0.002, 0.93, 0.28, 0.105, R.v(0, -e, 0), [0, 0, 1], { layer: 'glowTex' });
  }
  R.box(-0.55, 0.55, -0.16, 0.16, 2.52, 2.58, BLACK, { noAO: true });
  R.box(-0.53, 0.53, -0.14, 0.14, 2.515, 2.52, '#ffffff', { layer: 'glow', noAO: true });
  for (const s of [-1, 1]) R.tube([s * 0.45, 0, 2.58], [s * 0.45, 0, HC], 0.004, '#2a2b2e', { seg: 3 });
  R.ceil(-0.55, 0.55, -0.16, 0.16);
  R.light(0, 0, 2.4, '#ffffff', 3, 3.5, 1);
  R.col(-W - 0.03, W + 0.03, -L - 0.05, L + 0.05, 0.9);
  R.shadow(-W + 0.1, W - 0.1, -L + 0.15, L - 0.15, 0.2, 0.45);
}
// a basketball machine: the player stands at the front end (+z); a ramp rolls the balls back to them between glass
// side walls; the backboard, rim and net at the far end, the scoreboard over it
export function hoops(k, a, d, f) {
  const R = rf(k, a, d, f), W = 0.48, z0 = -1.3, z1 = 1.3, red = '#e8302f';
  R.box(-W, W, z0, z1, 0, 0.8, BLACK);
  R.box(-W - 0.01, W + 0.01, z1 - 0.01, z1, 0.12, 0.76, red, { noAO: true });
  R.box(-0.06, 0.06, z1, z1 + 0.006, 0.5, 0.56, '#ff3d2e', { layer: 'glow', noAO: true });
  const rl = Math.hypot(2.25, 0.18);
  R.obox(0, (z0 + 0.15 + z1 - 0.1) / 2, 0.89 - 0.02, R.v(1, 0, 0), R.v(0, 0.18 / rl, 2.25 / rl), W - 0.02, 0.02, rl / 2, '#2a2b2e', { pat: 4 });
  for (const s of [-1, 1]) {
    R.box(s * W - 0.008, s * W + 0.008, z0, z1 - 0.3, 0.8, 2.1, '#ffffff', { layer: 'glass' });
    R.box(s * W - 0.03, s * W + 0.03, z0, z0 + 0.06, 0.8, 2.25, red, { noAO: true });
    R.box(s * W - 0.03, s * W + 0.03, z1 - 0.36, z1 - 0.3, 0.8, 2.12, red, { noAO: true });
    R.box(s * W - 0.02, s * W + 0.02, z0, z1 - 0.3, 2.1, 2.13, red, { noAO: true });
  }
  R.box(-0.4, 0.4, z0 + 0.06, z0 + 0.1, 1.5, 2.25, '#f4f6f8', { pat: 10, noAO: true });
  for (const [x0, x1, y0, y1] of [[-0.13, 0.13, 1.78, 1.8], [-0.13, 0.13, 1.6, 1.62], [-0.13, -0.11, 1.6, 1.8], [0.11, 0.13, 1.6, 1.8]]) R.box(x0, x1, z0 + 0.1, z0 + 0.104, y0, y1, red, { noAO: true });
  const rc = z0 + 0.1 + 0.17;
  R.box(-0.02, 0.02, z0 + 0.1, z0 + 0.13, 1.63, 1.67, '#ff7a1a', { noAO: true });
  let prev = null;
  for (let q = 0; q <= 14; q++) { const t = (q / 14) * Math.PI * 2, p = [Math.cos(t) * 0.15, rc + Math.sin(t) * 0.15, 1.65]; if (prev) R.tube(prev, p, 0.008, '#ff7a1a', { seg: 4 }); prev = p; }
  for (let q = 0; q < 10; q++) { const t = (q / 10) * Math.PI * 2; R.tube([Math.cos(t) * 0.15, rc + Math.sin(t) * 0.15, 1.645], [Math.cos(t + 0.3) * 0.085, rc + Math.sin(t + 0.3) * 0.085, 1.42], 0.003, '#f4f4f4', { seg: 3 }); }
  R.box(-W, W, z0, z0 + 0.25, 2.25, 2.62, BLACK, { noAO: true });
  R.decal('score', 0, 0, z0 + 0.252, 2.44, 0.62, 0.232, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  R.box(-W, W, z0 + 0.25, z0 + 0.258, 2.585, 2.61, '#ffe02f', { layer: 'glow', noAO: true });
  for (let j = 0; j < 7; j++) { const z = z1 - 0.22 - Math.floor(j / 4) * 0.2; ball(R, -W + 0.12 + (j % 4) * 0.24, z, 0.89 - (z - 0.025) * 0.08 + 0.085, 0.085, '#e8701a', 10, { pat: 16 }); }
  R.light(0, z0 + 0.6, 2.0, '#ffffff', 1.6, 2.6, 0.5);
  R.col(-W - 0.03, W + 0.03, z0, z1, 2.62);
  R.shadow(-W, W, z0, z1, 0.15, 0.45);
}
// a sit-down racing game: the seat at the front, the wheel and pedals, the screen housing at the back with a racing
// game on it and the marquee on top (the player faces -z)
export function racer(k, a, d, f, i) {
  const R = rf(k, a, d, f), seat = ['#c8281e', '#1f5fae', '#f2c14e'][i % 3];
  R.box(-0.42, 0.42, -0.86, -0.36, 0, 1.6, BLACK);
  R.box(-0.44, 0.44, -0.88, -0.32, 1.6, 1.84, seat, { noAO: true });
  R.decal('marquee', 1, 0, -0.318, 1.72, 0.8, 0.2, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  R.box(-0.4, 0.4, -0.362, -0.355, 0.86, 1.4, '#08080c', { noAO: true });
  R.decal('tv', 8, 0, -0.353, 1.13, 0.74, 0.416, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  R.box(-0.42, 0.42, -0.36, -0.1, 0.7, 0.84, '#2a2b2e', { noAO: true });
  R.tube([0, -0.16, 0.9], [0, -0.3, 0.82], 0.03, '#2a2b2e', { seg: 6 });
  let prev = null;
  for (let q = 0; q <= 14; q++) { const t = (q / 14) * Math.PI * 2, p = [Math.cos(t) * 0.15, -0.12 - Math.sin(t) * 0.15 * 0.42, 0.98 + Math.sin(t) * 0.15 * 0.906]; if (prev) R.tube(prev, p, 0.016, '#1a1a1c', { seg: 5 }); prev = p; }
  R.tube([-0.15, -0.12, 0.98], [0.15, -0.12, 0.98], 0.012, '#2a2b2e', { seg: 4 });
  for (const x of [-0.09, 0.09]) R.obox(x, -0.18, 0.13, R.v(1, 0, 0), R.v(0, 0.5, 0.866), 0.035, 0.006, 0.08, STEEL, { layer: 'metal' });
  R.box(-0.45, 0.45, -0.36, 0.95, 0, 0.05, '#2a2b2e', { pat: 4 });
  R.box(-0.26, 0.26, 0.28, 0.76, 0.05, 0.36, BLACK, { noAO: true });
  R.obox(0, 0.5, 0.42, R.v(1, 0, 0), R.v(0, -0.17, 0.985), 0.25, 0.05, 0.25, seat, { pat: 16 });
  R.obox(0, 0.8, 0.78, R.v(1, 0, 0), R.v(0, 0.26, 0.966), 0.25, 0.36, 0.06, seat, { pat: 16 });
  for (const s of [-1, 1]) R.obox(s * 0.25, 0.79, 0.74, R.v(1, 0, 0), R.v(0, 0.26, 0.966), 0.03, 0.3, 0.09, BLACK, { pat: 16 });
  for (const s of [-1, 1]) R.box(s * 0.42 - 0.006, s * 0.42 + 0.006, -0.4, -0.37, 0.2, 1.55, '#ff57e6', { layer: 'glow', k: 0.8, noAO: true });
  R.light(0, -0.1, 1.15, '#ff9a5a', 1.3, 2.4, 0);
  R.col(-0.45, 0.45, -0.88, 0.95, 1.84);
  R.shadow(-0.45, 0.45, -0.88, 0.95, 0.12, 0.4);
  if (k.seat) { const [ha, hd] = R.P(0, 0.56), fv = R.v(0, -1, 0); k.seat(ha, hd, 0.5, fv[0], fv[1], 'racer', { stand: -0.95 }); }
}
// a dance machine: the cabinet with its big screen and speakers at the back, the steel pad with four glowing arrows in
// front, a bar behind the player (who faces -z)
export function danceMachine(k, a, d, f) {
  const R = rf(k, a, d, f);
  R.box(-0.6, 0.6, -0.95, -0.25, 0, 2.05, BLACK);
  R.box(-0.62, 0.62, -0.97, -0.23, 2.05, 2.3, '#3a1a5a', { noAO: true });
  R.decal('marquee', 3, 0, -0.228, 2.175, 1.0, 0.25, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  R.box(-0.52, 0.52, -0.252, -0.25, 1.12, 1.78, '#08080c', { noAO: true });
  R.decal('clubvis', 0, 0, -0.247, 1.45, 0.98, 0.551, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  for (const s of [-1, 1]) {
    R.box(s > 0 ? 0.6 : -0.88, s > 0 ? 0.88 : -0.6, -0.8, -0.32, 0, 1.55, '#141418');
    const sx = s * 0.74;
    for (const [yc, r] of [[1.15, 0.1], [0.62, 0.075]]) {
      let prev = null;
      for (let q = 0; q <= 14; q++) { const t = (q / 14) * Math.PI * 2, p = [sx + Math.cos(t) * r, -0.318, yc + Math.sin(t) * r]; if (prev) R.tube(prev, p, 0.008, '#ff57e6', { layer: 'glow', seg: 3 }); prev = p; }
      R.box(sx - r * 0.75, sx + r * 0.75, -0.322, -0.318, yc - r * 0.75, yc + r * 0.75, '#2a2a30', { noAO: true });
    }
    R.box(s > 0 ? 0.6 : -0.88, s > 0 ? 0.88 : -0.6, -0.33, -0.32, 1.5, 1.55, '#3dd6ff', { layer: 'glow', k: 0.9, noAO: true });
  }
  R.box(-0.78, 0.78, -0.22, 1.02, 0, 0.1, '#2a2b2e');
  R.box(-0.8, 0.8, -0.24, 1.04, 0.0, 0.03, '#c9ccd0', { layer: 'metal', noAO: true });
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    const x = -0.31 + c * 0.31, z = 0.1 + r * 0.31, arrow = (c === 1) !== (r === 1);
    if (!arrow) { R.box(x - 0.14, x + 0.14, z - 0.14, z + 0.14, 0.1, 0.105, '#9aa0a6', { layer: 'metal', noAO: true }); continue; }
    const up = c === 0 ? R.v(-1, 0, 0) : c === 2 ? R.v(1, 0, 0) : r === 0 ? R.v(0, -1, 0) : R.v(0, 1, 0);
    R.decal('arrow', 0, x, z, 0.104, 0.28, 0.28, [0, 0, 1], up, { layer: 'glowTex', k: 0.95 });
  }
  for (const s of [-1, 1]) R.tube([s * 0.72, 0.98, 0.1], [s * 0.72, 0.98, 1.05], 0.02, CHROME, { layer: 'metal', seg: 6 });
  R.tube([-0.72, 0.98, 1.05], [0.72, 0.98, 1.05], 0.02, CHROME, { layer: 'metal', seg: 6 });
  R.light(0, 0.3, 1.7, '#c86bff', 2.2, 3.2, 0);
  R.col(-0.88, 0.88, -0.97, -0.22, 2.3);
  R.col(-0.8, 0.8, 0.93, 1.03, 1.1);
  R.shadow(-0.6, 0.6, -0.95, -0.25, 0.15, 0.5);
}
// the prize counter: a glass-topped case lit inside with toys and boxed prizes
export function prizeCounter(k, a0, a1, d0, d1) {
  k.box(a0, a1, d0, d1, 0, 0.62, '#2a1a3a');
  k.box(a0, a1, d0 - 0.004, d0, 0.56, 0.6, '#ff3dd8', { layer: 'glow', k: 1.0, noAO: true });
  k.box(a0 + 0.02, a1 - 0.02, d0 + 0.02, d1 - 0.02, 0.62, 0.64, '#f2f2f2', { noAO: true });
  k.box(a0 + 0.02, a1 - 0.02, d0 + 0.02, d1 - 0.02, 0.64, 1.0, '#ffffff', { layer: 'glass' });
  k.box(a0, a1, d0, d1, 1.0, 1.03, BLACK, { noAO: true });
  k.colBox(a0, a1, d0, d1, 1.05);
  for (let a = a0 + 0.12; a < a1 - 0.1; a += 0.16) {
    const d = d0 + 0.18 + (k.rnd() < 0.5 ? 0 : 0.16);
    if (k.rnd() < 0.5) k.box(a - 0.05, a + 0.05, d - 0.04, d + 0.04, 0.64, 0.64 + k.r(0.08, 0.2), k.pick(['#ff57a8', '#3dd6ff', '#ffd23f', '#57ff8a', '#ffffff']), { noAO: true });
    else { const R = rf(k, a, d, 0); plush(R, 0, 0, 0.64 + 0.05, 0.05, k.pick(['#ffb6c8', '#ffe08a', '#a8e0ff', '#c8a8ff', '#ffffff'])); }
  }
  k.light((a0 + a1) / 2, (d0 + d1) / 2, 0.92, '#fff4fa', 1.0, 1.8, 0);
}
// shelves of plush and boxed toys on a wall from p0 to p1, the prize sign over them
export function prizeWall(k, wall, p0, p1, W2, back) {
  const F = wallFrame(wall, W2, back);
  for (const y of [0.85, 1.3, 1.75, 2.2]) {
    wbox(k, F, p0, p1, 0, 0.36, y - 0.03, y, '#f2f2f2', { noAO: true });
    for (let p = p0 + 0.12; p < p1 - 0.1; p += k.r(0.16, 0.22)) {
      const [a, d] = F.at(p, 0.18);
      if (k.rnd() < 0.3) { const s = k.r(0.08, 0.13); k.box(a - s, a + s, d - 0.08, d + 0.08, y, y + k.r(0.15, 0.32), k.pick(['#ff57a8', '#3dd6ff', '#ffd23f', '#57ff8a', '#ff7a3d', '#ffffff']), { noAO: true }); continue; }
      const R = rf(k, a, d, 0), r = k.r(0.055, 0.09);
      plush(R, 0, 0, y + r, r, k.pick(['#ffb6c8', '#ffe08a', '#a8e0ff', '#c8a8ff', '#ffffff', '#a8f0b8', '#c98a5a']));
    }
  }
  wbox(k, F, p0, p1, 0, 0.02, 0.5, 2.5, '#2a1a3a', { noAO: true });
  const pm = (p0 + p1) / 2, [sa, sd] = F.at(pm, 0.03);
  k.decal('prize', 0, sa, sd, 2.82, Math.min(2.2, p1 - p0), Math.min(2.2, p1 - p0) * 80 / 256, F.n, [0, 0, 1], { layer: 'glowTex', k: 1.05 });
  k.light(sa + F.n[0] * 0.6, sd + F.n[1] * 0.6, 2.4, '#ffd9f4', 2.2, 3.0, 0.6);
  k.wallTake(wall, p0, p1);
}
// a change machine facing f: a steel cabinet, the lit panel, the note slot, the coin cup
export function changeMachine(k, a, d, f) {
  const R = rf(k, a, d, f);
  R.box(-0.3, 0.3, -0.25, 0.2, 0, 1.65, '#c9ccd0', { layer: 'metal' });
  R.box(-0.28, 0.28, 0.2, 0.206, 1.22, 1.6, '#ffd23f', { layer: 'glow', k: 0.85, noAO: true });
  R.decal('card', 0, 0, 0.208, 1.41, 0.5, 0.21, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex' });
  R.box(-0.09, 0.09, 0.2, 0.215, 1.0, 1.06, BLACK, { noAO: true });
  R.box(-0.06, 0.06, 0.215, 0.218, 1.025, 1.035, '#57ff8a', { layer: 'glow', noAO: true });
  R.box(-0.12, 0.12, 0.2, 0.3, 0.42, 0.44, '#9aa0a6', { layer: 'metal', noAO: true });
  R.box(-0.12, 0.12, 0.2, 0.205, 0.44, 0.62, '#3a3c40', { noAO: true });
  R.col(-0.31, 0.31, -0.26, 0.3, 1.65);
}
// blacklight carpet over the floor: tiles of the glowing pattern from a0..a1 x d0..d1
export function glowCarpet(k, a0, a1, d0, d1, T = 2.2) {
  const c = k.art.uv('carpet', 0);
  for (let a = a0; a < a1 - 0.01; a += T) for (let d = d0; d < d1 - 0.01; d += T) {
    const fw = Math.min(1, (a1 - a) / T), fh = Math.min(1, (d1 - d) / T);
    const uv = [c[0], c[1], c[0] + (c[2] - c[0]) * fw, c[1] + (c[3] - c[1]) * fh];
    k.decal(uv, 0, a + (T * fw) / 2, d + (T * fh) / 2, 0.024, T * fw, T * fh, [0, 0, 1], [0, 1, 0], { layer: 'glowTex', k: 0.55 });
  }
}

// ---------- lobbies ----------
// parcel lockers against a side wall (s = 1 right, -1 left) from d0 to d1: a grid of steel doors with handles round
// the column with the touch screen and keypad
export function parcelLockers(k, s, d0, d1, W2) {
  const aw = s * (W2 - 0.12), af = aw - s * 0.5, A0 = Math.min(aw, af), A1 = Math.max(aw, af), fa = af - s * 0.004;
  k.box(A0, A1, d0, d1, 0, 2.0, '#8a8e94', { col: true });
  const cols = Math.max(3, Math.round((d1 - d0) / 0.45)), cw = (d1 - d0) / cols, mid = Math.floor(cols / 2);
  const rows = [0.08, 0.5, 0.78, 1.06, 1.34, 1.62, 1.95];
  for (let c = 0; c < cols; c++) {
    const e0 = d0 + c * cw + 0.006, e1 = d0 + (c + 1) * cw - 0.006;
    if (c === mid) {
      k.box(Math.min(af, fa), Math.max(af, fa), e0, e1, 0.08, 1.95, '#2a2c30', { noAO: true });
      k.decal('parcel', 0, fa - s * 0.002, (e0 + e1) / 2, 1.38, Math.min(0.36, cw - 0.06), Math.min(0.36, cw - 0.06) * 80 / 112, [-s, 0, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
      k.box(Math.min(fa, fa - s * 0.02), Math.max(fa, fa - s * 0.02), (e0 + e1) / 2 - 0.08, (e0 + e1) / 2 + 0.08, 1.0, 1.16, '#3a3c40', { noAO: true });
      k.box(Math.min(fa, fa - s * 0.01), Math.max(fa, fa - s * 0.01), (e0 + e1) / 2 - 0.1, (e0 + e1) / 2 + 0.1, 0.6, 0.66, BLACK, { noAO: true });
      continue;
    }
    for (let r = 0; r < rows.length - 1; r++) {
      const y0 = rows[r] + 0.006, y1 = rows[r + 1] - 0.006;
      k.box(Math.min(af, fa), Math.max(af, fa), e0, e1, y0, y1, '#dadde1', { noAO: true, pat: 10 });
      const hd = s > 0 ? e0 + 0.05 : e1 - 0.05;
      k.box(Math.min(fa, fa - s * 0.015), Math.max(fa, fa - s * 0.015), hd - 0.008, hd + 0.008, (y0 + y1) / 2 - 0.05, (y0 + y1) / 2 + 0.05, '#5a5e66', { noAO: true });
    }
  }
  k.box(Math.min(af, af - s * 0.02), Math.max(af, af - s * 0.02), d0, d1, 1.95, 2.0, '#0f4c8a', { noAO: true });
  k.wallTake(s > 0 ? 'right' : 'left', d0 - 0.05, d1 + 0.05);
}
// a cork notice board on a side wall at d: a wooden frame, notices pinned up a little askew
export function noticeBoard(k, s, d, W2, y = 1.55, w = 1.2, h = 0.85) {
  const aw = s * (W2 - 0.12), n = [-s, 0, 0];
  k.box(Math.min(aw, aw - s * 0.03), Math.max(aw, aw - s * 0.03), d - w / 2 - 0.04, d + w / 2 + 0.04, y - h / 2 - 0.04, y + h / 2 + 0.04, '#6b4a33', { noAO: true, pat: 2 });
  k.box(Math.min(aw, aw - s * 0.034), Math.max(aw, aw - s * 0.034), d - w / 2, d + w / 2, y - h / 2, y + h / 2, '#b8875a', { noAO: true, pat: 4, sc: 0.3 });
  const spots = [[-0.4, 0.15], [-0.08, 0.2], [0.27, 0.12], [-0.3, -0.22], [0.05, -0.18], [0.38, -0.2]];
  spots.forEach(([x, z], j) => {
    if (k.rnd() < 0.15) return;
    const t = k.r(-0.07, 0.07), ap = aw - s * (0.036 + j * 0.0005);
    k.decal('notice', (j + Math.floor(k.rnd() * 6)) % 6, ap, d + x * w, y + z * h, 0.2, 0.28, n, [0, Math.sin(t), Math.cos(t)]);
    k.box(Math.min(ap, ap - s * 0.012), Math.max(ap, ap - s * 0.012), d + x * w - 0.008, d + x * w + 0.008, y + z * h + 0.12, y + z * h + 0.136, k.pick(['#e8302f', '#2d7ac9', '#ffd23f', '#3a8a4a']), { noAO: true });
  });
  k.wallTake(s > 0 ? 'right' : 'left', d - w / 2 - 0.05, d + w / 2 + 0.05);
}
// a free-standing floor directory facing f: a stone foot, a dark slab with the lit guide
export function directoryBoard(k, a, d, f) {
  const R = rf(k, a, d, f);
  R.box(-0.45, 0.45, -0.2, 0.2, 0, 0.1, '#8a8478', { pat: 12 });
  R.box(-0.42, 0.42, -0.06, 0.06, 0.1, 2.0, '#1d1e21');
  R.box(-0.42, 0.42, -0.065, 0.065, 1.96, 2.0, '#c9a46a', { layer: 'metal', noAO: true });
  R.decal('directory', 0, 0, 0.062, 1.2, 0.74, 1.11, R.v(0, 1, 0), [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  R.col(-0.45, 0.45, -0.2, 0.2, 2.0);
}
// a planter island running along d from d0 to d1 at a: a stone box of shrubs with timber benches either side
export function planterIsland(k, a, d0, d1, stone = '#8a8478') {
  k.box(a - 0.32, a + 0.32, d0, d1, 0, 0.5, stone, { pat: 12, sc: 0.6 });
  k.box(a - 0.27, a + 0.27, d0 + 0.05, d1 - 0.05, 0.5, 0.52, '#3a2a1e', { noAO: true });
  k.colBox(a - 0.32, a + 0.32, d0, d1, 1.0);
  const n = Math.max(2, Math.round((d1 - d0) / 0.55));
  for (let i = 0; i < n; i++) {
    const d = d0 + (i + 0.5) * (d1 - d0) / n, t0 = k.r(0, Math.PI), s = k.r(0.85, 1.1), cell = k.rnd() < 0.5 ? 0 : 1;
    for (let j = 0; j < 3; j++) {
      const t = t0 + (j * Math.PI) / 3, nn = [Math.cos(t), Math.sin(t), 0];
      k.decal('leaves', cell, a, d, 0.5 + 0.34 * s, 0.7 * s, 0.68 * s, nn, [0, 0, 1], { k: 0.95 });
      k.decal('leaves', cell, a, d, 0.5 + 0.34 * s, 0.7 * s, 0.68 * s, [-nn[0], -nn[1], 0], [0, 0, 1], { k: 0.85 });
    }
  }
  for (const s of [-1, 1]) {
    const ba = a + s * 0.72;
    for (let j = 0; j < 4; j++) k.box(ba - 0.2 + j * 0.105, ba - 0.2 + j * 0.105 + 0.085, d0 + 0.15, d1 - 0.15, 0.42, 0.46, '#b98a5a', { pat: 2, sc: 0.5, noAO: true });
    for (const d of [d0 + 0.35, d1 - 0.35]) k.box(ba - 0.19, ba + 0.19, d - 0.03, d + 0.03, 0, 0.42, '#2a2b2e');
    k.colBox(ba - 0.22, ba + 0.22, d0 + 0.15, d1 - 0.15, 0.5);
    if (k.seat) { const ns = Math.max(1, Math.floor((d1 - d0 - 0.4) / 0.6)), ss = (d1 - d0 - 0.3) / ns; for (let i = 0; i < ns; i++) k.seat(ba - s * 0.04, d0 + 0.15 + ss * (i + 0.5), 0.46, s, 0, 'bench', { stand: 0.6 }); }
  }
}
// a hotel luggage cart: a carpeted deck on castors, brass uprights with an arched top and a hanging rail, two
// suitcases and a garment bag
export function luggageCart(k, a, d) {
  const brass = '#c9a46a', R = rf(k, a, d, 0);
  R.box(-0.5, 0.5, -0.3, 0.3, 0.13, 0.18, '#7a1f2c', { pat: 4 });
  R.box(-0.52, 0.52, -0.32, 0.32, 0.11, 0.13, brass, { layer: 'metal', noAO: true });
  for (const [x, z] of [[-0.42, -0.24], [0.42, -0.24], [-0.42, 0.24], [0.42, 0.24]]) R.cyl(x, z, 0.05, 0.0, 0.11, '#2a2b2e', { seg: 10 });
  for (const s of [-1, 1]) {
    R.tube([s * 0.48, -0.26, 0.18], [s * 0.48, -0.26, 1.7], 0.018, brass, { layer: 'metal', seg: 6 });
    R.tube([s * 0.48, 0.26, 0.18], [s * 0.48, 0.26, 1.7], 0.018, brass, { layer: 'metal', seg: 6 });
    R.tube([s * 0.48, -0.26, 1.7], [s * 0.48, 0.26, 1.7], 0.018, brass, { layer: 'metal', seg: 6 });
  }
  let prev = null;
  for (let q = 0; q <= 10; q++) { const t = (q / 10) * Math.PI, p = [-Math.cos(t) * 0.48, 0, 1.7 + Math.sin(t) * 0.18]; if (prev) R.tube(prev, p, 0.018, brass, { layer: 'metal', seg: 6 }); prev = p; }
  R.tube([-0.48, 0, 1.7], [0.48, 0, 1.7], 0.012, brass, { layer: 'metal', seg: 5 });
  const cs = [k.pick(['#2a3a5a', '#7a1f2c', '#c9ccd0', '#1d1d1f']), k.pick(['#3a6a5a', '#b08a5a', '#5a3a6a', '#d9c9a8'])];
  R.box(-0.42, 0.02, -0.22, 0.04, 0.18, 0.86, cs[0], { pat: 10 });
  R.box(-0.26, -0.14, -0.1, -0.08, 0.86, 0.92, BLACK, { noAO: true });
  R.box(0.06, 0.44, -0.2, 0.06, 0.18, 0.7, cs[1], { pat: 10 });
  R.box(0.2, 0.3, -0.08, -0.06, 0.7, 0.75, BLACK, { noAO: true });
  R.box(-0.2, 0.2, 0.08, 0.16, 0.6, 1.66, '#1d2a3a', { pat: 16, noAO: true });
  k.colBox(a - 0.53, a + 0.53, d - 0.33, d + 0.33, 1.9);
  R.shadow(-0.5, 0.5, -0.3, 0.3, 0.12, 0.4);
}
