// Fit-out for the gun shop (아이언사이트 총포상): glass display counters of handguns laid out on felt, the long-gun wall
// behind them (hunting rifles, carbines, shotguns and lever-actions standing in padded racks under category boards),
// ammunition shelves, a slatwall of carded accessories, gun safes, the range door with paper targets, antler mounts,
// track spots, a tactical vest on a form. Same frame as units.js: a along the storefront, d inward from the glass,
// y up from the floor. Every gun is built from its side outline: convex plates of different thickness, so the parts
// that overlap never fight for the same surface.
import { AMMO_BG } from './interiorart.js';

const BLACK = '#1c1d1f', CHROME = '#d9dde3', STAINLESS = '#b9bcc0', DARKWOOD = '#3a2a20', LEDGE = '#5a3c26';

// walls as frames: at(p, o) = the point p along the wall, o out from its face; n = into the room; t = along it
function wallFrame(wall, W2, back) {
  if (wall === 'back') return { at: (p, o) => [p, back - o], n: [0, -1, 0], t: [1, 0, 0] };
  if (wall === 'right') return { at: (p, o) => [W2 - 0.12 - o, p], n: [-1, 0, 0], t: [0, 1, 0] };
  return { at: (p, o) => [-W2 + 0.12 + o, p], n: [1, 0, 0], t: [0, 1, 0] };
}
function wbox(k, F, p0, p1, o0, o1, y0, y1, c, opt) {
  const [a0, d0] = F.at(p0, o0), [a1, d1] = F.at(p1, o1);
  k.box(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), y0, y1, c, opt);
}
// a box / decal placed by a row's own axes (along 'a': p = a, q = d; along 'd' swapped); s = the way its front faces
function rowBox(k, along, p0, p1, q0, q1, y0, y1, c, opt) {
  if (along === 'a') k.box(Math.min(p0, p1), Math.max(p0, p1), Math.min(q0, q1), Math.max(q0, q1), y0, y1, c, opt);
  else k.box(Math.min(q0, q1), Math.max(q0, q1), Math.min(p0, p1), Math.max(p0, p1), y0, y1, c, opt);
}
function rowDecal(k, along, cell, i, p, q, y, w, h, s) {
  if (along === 'a') k.decal(cell, i, p, q, y, w, h, [0, s, 0], [0, 0, 1]);
  else k.decal(cell, i, q, p, y, w, h, [s, 0, 0], [0, 0, 1]);
}
// one convex part of a gun's outline as a plate, fanned from its own middle
function part(k, a, d, y, U, V, pts, th, c, opt = {}) {
  let cu = 0, cv = 0;
  for (const p of pts) { cu += p[0]; cv += p[1]; }
  k.plate(a, d, y, U, V, pts, th, c, { ...opt, c: [cu / pts.length, cv / pts.length], sharp: true });
}

// ---------- guns ----------
// a handgun in side view: u from the back of the slide to the muzzle, v up (metres); [part, outline, thickness]
const HG = [
  ['slide', [[-0.095, 0.03], [0.095, 0.03], [0.095, 0.06], [0.089, 0.066], [-0.09, 0.066], [-0.095, 0.06]], 0.024],
  ['frame', [[-0.085, 0.031], [0.092, 0.031], [0.092, 0.014], [-0.07, 0.01]], 0.022],
  ['frame', [[-0.072, 0.016], [-0.032, 0.016], [-0.047, -0.078], [-0.088, -0.078], [-0.092, -0.07]], 0.03],
  ['frame', [[-0.032, -0.019], [0.036, -0.023], [0.042, -0.03], [-0.03, -0.027]], 0.012],
  ['frame', [[0.03, 0.014], [0.044, 0.014], [0.046, -0.029], [0.034, -0.026]], 0.012],
  ['mag', [[-0.089, -0.078], [-0.047, -0.078], [-0.047, -0.087], [-0.09, -0.087]], 0.026],
];
// a handgun lying on its side: (a, d, y) its middle, U along the barrel to the muzzle, V up its side (local unit
// vectors); s = size, L = slide length
export function handgun(k, a, d, y, U, V, slide = BLACK, frame = BLACK, s = 1, L = 1) {
  for (const [name, pts, th] of HG) {
    const c = name === 'slide' ? slide : name === 'mag' ? '#2a2b2e' : frame;
    part(k, a, d, y, U, V, pts.map(([u, v]) => [u * s * L, v * s]), th * s, c, { layer: c === STAINLESS ? 'metal' : 'solid' });
  }
}
// long guns in side view: u from the butt to the muzzle, v towards the sights; scope [u0, u1, v, r]
const LG = [
  { L: 1.08, scope: [0.4, 0.72, 0.085, 0.019], parts: [   // bolt-action hunting rifle: walnut, blued steel, a scope
    ['wood', [[0, -0.075], [0, 0.06], [0.04, 0.058], [0.3, 0.03], [0.36, 0.02], [0.36, -0.03], [0.05, -0.07]], 0.042],
    ['wood', [[0.3, -0.02], [0.36, -0.025], [0.38, -0.058], [0.335, -0.055]], 0.034],
    ['wood', [[0.36, 0.02], [0.72, 0.02], [0.74, 0.005], [0.72, -0.018], [0.45, -0.033], [0.36, -0.03]], 0.04],
    ['steel', [[0.34, 0.018], [0.34, 0.048], [0.58, 0.048], [0.6, 0.04], [0.6, 0.018]], 0.026],
    ['steel', [[0.59, 0.019], [0.59, 0.038], [1.08, 0.032], [1.08, 0.019]], 0.02],
    ['steel', [[0.38, -0.03], [0.44, -0.034], [0.44, -0.04], [0.38, -0.036]], 0.012],
    ['steel', [[0.45, 0.046], [0.47, 0.046], [0.47, 0.07], [0.45, 0.07]], 0.02],
    ['steel', [[0.63, 0.044], [0.65, 0.044], [0.65, 0.07], [0.63, 0.07]], 0.02],
  ] },
  { L: 0.9, scope: [0.3, 0.42, 0.088, 0.021], parts: [    // AR-pattern carbine, all black, a red-dot sight
    ['black', [[0, -0.06], [0, 0.05], [0.06, 0.05], [0.2, 0.03], [0.2, -0.005], [0.06, -0.06]], 0.04],
    ['black', [[0.19, -0.015], [0.19, 0.04], [0.24, 0.06], [0.62, 0.06], [0.62, 0.0], [0.38, -0.015]], 0.034],
    ['black', [[0.62, 0.022], [0.62, 0.045], [0.9, 0.036], [0.9, 0.024]], 0.02],
    ['black', [[0.31, -0.012], [0.365, -0.012], [0.385, -0.13], [0.33, -0.14]], 0.026],
    ['black', [[0.205, -0.012], [0.25, -0.012], [0.235, -0.1], [0.198, -0.106]], 0.03],
    ['black', [[0.23, -0.028], [0.31, -0.028], [0.31, -0.034], [0.23, -0.034]], 0.012],
    ['black', [[0.33, 0.058], [0.4, 0.058], [0.4, 0.07], [0.33, 0.07]], 0.024],
  ] },
  { L: 1.15, parts: [   // pump shotgun: stock and fore-end, receiver, the barrel over its magazine tube
    ['wood', [[0, -0.07], [0, 0.055], [0.3, 0.03], [0.33, 0.026], [0.33, -0.03], [0.06, -0.065]], 0.042],
    ['steel', [[0.32, -0.03], [0.32, 0.038], [0.36, 0.042], [0.53, 0.042], [0.53, -0.032]], 0.034],
    ['steel', [[0.53, 0.0], [0.53, 0.024], [1.15, 0.021], [1.15, 0.001]], 0.022],
    ['steel', [[0.53, -0.003], [0.98, -0.003], [0.98, -0.022], [0.53, -0.022]], 0.02],
    ['wood', [[0.6, 0.004], [0.84, 0.004], [0.84, -0.036], [0.6, -0.036]], 0.038],
    ['steel', [[0.34, -0.03], [0.41, -0.034], [0.41, -0.04], [0.34, -0.036]], 0.012],
  ] },
  { L: 1.0, parts: [    // lever-action: walnut, a brass receiver, the lever loop
    ['wood', [[0, -0.07], [0, 0.055], [0.32, 0.028], [0.34, 0.024], [0.34, -0.035], [0.06, -0.065]], 0.04],
    ['brass', [[0.33, -0.035], [0.33, 0.03], [0.5, 0.03], [0.5, -0.03]], 0.032],
    ['steel', [[0.5, 0.004], [0.5, 0.026], [1.0, 0.023], [1.0, 0.006]], 0.02],
    ['steel', [[0.5, -0.002], [0.92, -0.002], [0.92, -0.018], [0.5, -0.018]], 0.018],
    ['wood', [[0.5, 0.004], [0.72, 0.004], [0.72, -0.03], [0.5, -0.03]], 0.036],
    ['steel', [[0.3, -0.035], [0.42, -0.045], [0.42, -0.056], [0.3, -0.046]], 0.012],
  ] },
];
export const longGunLen = (type) => LG[type % LG.length].L;
// a long gun with its butt at (a, d, y): U along it to the muzzle, V towards the sights (local unit vectors)
export function longGun(k, a, d, y, U, V, type) {
  const G = LG[type % LG.length];
  const col = { wood: k.pick(['#6a3c22', '#7a4a2a', '#5a3420', '#8a5a32']), steel: '#26282c', black: BLACK, brass: '#b8913a' };
  if (type % LG.length === 2 && k.rnd() < 0.4) col.wood = '#232426';   // a synthetic-stock shotgun
  if (type % LG.length === 0 && k.rnd() < 0.3) col.wood = '#4a4f3a';   // a green synthetic hunting stock
  for (const [ck, pts, th] of G.parts) part(k, a, d, y, U, V, pts, th, col[ck], { layer: ck === 'brass' ? 'metal' : 'solid' });
  if (G.scope) {
    const [u0, u1, v, r] = G.scope;
    const at = (u) => [a + U[0] * u + V[0] * v, d + U[1] * u + V[1] * v, y + U[2] * u + V[2] * v];
    k.tube(at(u0), at(u1), r, BLACK, { seg: 8, caps: true });
    if (u1 - u0 > 0.2) {
      k.tube(at(u1 - 0.08), at(u1), r, BLACK, { seg: 8, caps: true, r1: r * 1.45 });
      k.tube(at(u0), at(u0 + 0.06), r * 1.25, BLACK, { seg: 8, caps: true, r1: r });
    }
  }
}

// ---------- counters and walls ----------
// a glass display counter (the customer at d0, the staff behind d1): a dark wood base, felt decks on two levels with
// handguns laid out on them and price cards, glass front, top and ends on black aluminium, an LED strip under the top
export function gunCase(k, a0, a1, d0, d1, h = 1.0, felt = '#3a1a1c') {
  k.colBox(a0, a1, d0, d1, h);
  k.box(a0 + 0.04, a1 - 0.04, d0 + 0.06, d1 - 0.02, 0, 0.1, '#141416', { aoK: 0.9 });
  k.box(a0, a1, d0, d1, 0.1, 0.42, DARKWOOD, { pat: 22, sc: 0.8, noAO: true });
  k.box(a0 - 0.01, a1 + 0.01, d0 - 0.01, d1 + 0.01, 0.42, 0.45, '#18181a', { noAO: true });
  const dm = (d0 + d1) / 2, yl = 0.47, yh = 0.63;
  k.box(a0 + 0.015, a1 - 0.015, d0 + 0.015, d1 - 0.015, 0.45, yl, felt, { pat: 16, sc: 0.35, noAO: true });
  k.box(a0 + 0.015, a1 - 0.015, dm, d1 - 0.015, yl, yh, felt, { pat: 16, sc: 0.35, noAO: true, k: 0.9 });
  const g = 0.008, fr = '#151517';
  k.box(a0, a1, d0, d0 + g, 0.45, h - g, '#ffffff', { layer: 'glass' });
  k.box(a0, a1, d1 - g, d1, 0.45, h - g, '#ffffff', { layer: 'glass' });
  k.box(a0, a0 + g, d0 + g, d1 - g, 0.45, h - g, '#ffffff', { layer: 'glass' });
  k.box(a1 - g, a1, d0 + g, d1 - g, 0.45, h - g, '#ffffff', { layer: 'glass' });
  k.box(a0, a1, d0, d1, h - g, h, '#ffffff', { layer: 'glass' });
  for (const a of [a0, a1]) for (const d of [d0, d1]) k.box(a - 0.012, a + 0.012, d - 0.012, d + 0.012, 0.45, h + 0.004, fr, { noAO: true, layer: 'metal' });
  for (const d of [d0, d1]) k.box(a0, a1, d - 0.012, d + 0.012, h - 0.022, h + 0.004, fr, { noAO: true, layer: 'metal' });
  for (const a of [a0, a1]) k.box(a - 0.012, a + 0.012, d0, d1, h - 0.022, h + 0.004, fr, { noAO: true, layer: 'metal' });
  // the staff side: the sliding doors' pulls
  for (let a = a0 + 0.45; a < a1 - 0.3; a += 0.9) k.box(a - 0.01, a + 0.01, d1 + 0.002, d1 + 0.012, 0.6, 0.8, '#c9ccd0', { noAO: true, layer: 'metal' });
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.012, d0 + 0.03, h - 0.032, h - 0.022, '#fff3dc', { layer: 'glow', k: 1.5 });
  k.light((a0 + a1) / 2, dm, h - 0.08, '#fff1dc', 0.35 * (a1 - a0), 1.2, 1);
  // handguns in rows, muzzles along the counter, a few turned round; a price card by each (a row at a time, after
  // the room is up: Kit.defer)
  for (const [d, y] of [[d0 + 0.16, yl], [dm + 0.14, yh]]) k.defer(() => {
    for (let a = a0 + 0.2; a < a1 - 0.14; a += 0.27) {
      if (k.rnd() < 0.08) continue;
      const th = k.r(-0.3, 0.3) + (k.rnd() < 0.5 ? 0 : Math.PI), c = Math.cos(th), s = Math.sin(th);
      const look = k.rnd(), sz = k.r(0.85, 1.05);
      const slide = look < 0.18 ? STAINLESS : look < 0.26 ? '#3a3d42' : BLACK, frame = look > 0.85 ? '#a8916a' : look > 0.75 ? '#4a5236' : BLACK;
      handgun(k, a, d, y + 0.016 * sz, [c, s, 0], [-s, c, 0], slide, frame, sz, k.r(0.92, 1.12));
      k.decal('white', 0, a + 0.02, d - 0.105, y + 0.002, 0.055, 0.032, [0, 0, 1], [0, 1, 0], { tint: '#f6f2e8' });
    }
  });
}
// the long-gun wall behind the counters (a0..a1 along the back wall): drawers under a wood ledge, dark boarded backing,
// two tiers of guns standing in padded racks (butts on a ledge, barrels through a notched bar), grouped by kind in
// sections under category boards lit by spots. order: the kind of gun in each section
export function longGunWall(k, a0, a1, back, HC, order = [0, 1, 2, 3]) {
  k.box(a0, a1, back - 0.5, back, 0, 0.9, '#232427', { col: true });
  for (let a = a0 + 0.04; a < a1 - 0.3; a += 0.62) {
    const e = Math.min(a + 0.58, a1 - 0.04), m = (a + e) / 2;
    for (const [y0, y1] of [[0.12, 0.44], [0.48, 0.86]]) {
      k.box(a, e, back - 0.506, back - 0.5, y0, y1, '#2e2f33', { noAO: true });
      k.box(m - 0.08, m + 0.08, back - 0.522, back - 0.506, y1 - 0.08, y1 - 0.065, '#c9ccd0', { noAO: true, layer: 'metal' });
    }
  }
  k.box(a0 - 0.02, a1 + 0.02, back - 0.53, back, 0.9, 0.95, LEDGE, { pat: 2, noAO: true });
  k.box(a0, a1, back - 0.03, back, 0.95, 3.45, '#9a7a58', { pat: 22, sc: 1.2, noAO: true });
  k.box(a0 - 0.03, a1 + 0.03, back - 0.06, back, 3.45, 3.5, LEDGE, { noAO: true });
  k.wallTake('back', a0, a1);
  const tiers = [[0.95, 1.86], [2.22, 3.1]];
  tiers.forEach(([yb, ybar], ti) => {
    if (ti) k.box(a0, a1, back - 0.32, back - 0.03, yb - 0.04, yb, LEDGE, { pat: 2, noAO: true });
    k.box(a0 + 0.02, a1 - 0.02, back - 0.3, back - 0.05, yb, yb + 0.02, '#151516', { noAO: true });
    k.box(a0, a1, back - 0.22, back - 0.03, ybar - 0.03, ybar + 0.03, '#1e1f21', { noAO: true });
  });
  const secs = Math.max(1, Math.round((a1 - a0) / 3.0)), sw = (a1 - a0) / secs;
  for (let si = 0; si < secs; si++) {
    const s0 = a0 + si * sw, type = order[si % order.length];
    tiers.forEach(([yb], ti) => k.defer(() => {   // the guns of a section's tier come after the room is up
      const m = Math.max(1, Math.floor((sw - 0.2) / 0.24)), st = (sw - 0.2) / m;
      for (let j = 0; j < m; j++) {
        if (k.rnd() < 0.06) continue;
        const t = ti && k.rnd() < 0.25 ? (type + 1) % 4 : type;
        longGun(k, s0 + 0.1 + (j + 0.5) * st, back - 0.15 + (j % 2 ? 0.035 : -0.035), yb + 0.02, [0, 0, 1], [-1, 0, 0], t);
      }
    }));
    k.box(s0 + 0.25, s0 + sw - 0.25, back - 0.05, back - 0.03, 3.53, 3.85, '#141416', { noAO: true });
    k.decal('gunHead', type, s0 + sw / 2, back - 0.0505, 3.69, Math.min(2.6, sw - 0.56), 0.29, [0, -1, 0]);
    k.light(s0 + sw / 2, back - 1.1, 3.55, '#fff1d6', 4.2, 5.5, 0.55);   // (the track spots' wash: up to the headers too)
  }
  trackSpots(k, a0 + 0.4, a1 - 0.4, back - 1.6, k.ductA !== undefined ? HC - 0.05 : HC, [0, 1]);   // (on the open deck's ribs)
}
// a ceiling track of spot heads aimed (aim: local [da, dd]) at a wall
export function trackSpots(k, a0, a1, d, HC, aim) {
  k.box(a0, a1, d - 0.02, d + 0.02, HC - 0.04, HC, '#1d1d1f', { noAO: true });
  k.ceilTake(a0, a1, d - 0.1, d + 0.1);
  for (let a = a0 + 0.3; a < a1 - 0.1; a += 1.1) {
    const y = HC - 0.16, tip = [a + aim[0] * 0.12, d + aim[1] * 0.12, y - 0.08];
    k.tube([a, d, HC - 0.04], [a, d, y], 0.008, '#1d1d1f', { seg: 4 });
    k.tube([a - aim[0] * 0.05, d - aim[1] * 0.05, y + 0.03], tip, 0.035, '#1d1d1f', { seg: 10, caps: true, r1: 0.045 });
    k.tube([tip[0] - aim[0] * 0.004, tip[1] - aim[1] * 0.004, tip[2] + 0.002], [tip[0] + aim[0] * 0.003, tip[1] + aim[1] * 0.003, tip[2] - 0.002], 0.038, '#fff4dc', { seg: 10, caps: true, layer: 'glow', k: 1.4 });
  }
}
// what goes on each level of ammunition shelving (for SF.wallShelves / SF.gondola's fill): stacks of printed boxes by
// calibre, bigger boxes for rifle rounds and shotgun shells
export function ammoFill(k) {
  return (along, p0, p1, df, s, y, hMax) => {
    let p = p0 + 0.02;
    while (p < p1 - 0.12) {
      const i = Math.floor(k.rnd() * AMMO_BG.length), big = i >= 5;
      const w = big ? 0.125 : 0.1, h = big ? 0.072 : 0.058, dep = big ? 0.1 : 0.075;
      const n = Math.min(Math.floor((p1 - 0.02 - p) / (w + 0.004)), 2 + Math.floor(k.rnd() * 4));
      if (n < 1) break;
      const st = Math.max(1, Math.min(Math.floor((hMax - 0.03) / h), 1 + Math.floor(k.rnd() * 3)));
      for (let f = 0; f < n; f++) {
        const pc = p + f * (w + 0.004) + w / 2, top = Math.max(1, st - (k.rnd() < 0.3 ? 1 : 0));
        for (let z = 0; z < top; z++) {
          const yc = y + z * h;
          rowBox(k, along, pc - w / 2, pc + w / 2, df, df - s * dep, yc, yc + h - 0.003, AMMO_BG[i], { noAO: true, k: 0.85 });
          rowDecal(k, along, 'ammo', i, pc, df + s * 0.0015, yc + h / 2, w - 0.004, h - 0.006, s);
        }
      }
      p += n * (w + 0.004) + k.r(0.015, 0.04);
    }
  };
}
// boxed accessories standing on a shelf (scopes, lights, cleaning kits, ear defenders...), their printed card in front
export function gearFill(k) {
  return (along, p0, p1, df, s, y, hMax) => {
    const h = Math.min(hMax - 0.02, 0.21), w = h * 0.667;
    if (h < 0.08) return;
    let p = p0 + 0.02;
    while (p < p1 - w - 0.01) {
      const i = Math.floor(k.rnd() * 6), n = 1 + Math.floor(k.rnd() * 3), dep = k.r(0.07, 0.12);
      for (let f = 0; f < n && p < p1 - w - 0.01; f++) {
        rowBox(k, along, p, p + w, df, df - s * dep, y, y + h, '#e9e6de', { noAO: true });
        rowDecal(k, along, 'gear', i, p + w / 2, df + s * 0.0015, y + h / 2, w - 0.004, h - 0.004, s);
        p += w + 0.006;
      }
      p += k.r(0.012, 0.04);
    }
  };
}
// slatwall on a wall from p0 to p1 (a groove every 76 mm) with hooks of carded accessories
export function gearWall(k, wall, p0, p1, W2, back, y0 = 0.5, y1 = 2.6) {
  const F = wallFrame(wall, W2, back);
  wbox(k, F, p0, p1, 0, 0.022, y0, y1, '#d9d4ca', { noAO: true });
  for (let y = y0 + 0.07; y < y1 - 0.02; y += 0.076) wbox(k, F, p0, p1, 0.022, 0.0235, y - 0.009, y, '#77726a', { noAO: true });
  wbox(k, F, p0 - 0.02, p1 + 0.02, 0, 0.03, y1, y1 + 0.04, '#2a2b2e', { noAO: true });
  wbox(k, F, p0 - 0.02, p1 + 0.02, 0, 0.03, y0 - 0.04, y0, '#2a2b2e', { noAO: true });
  k.wallTake(wall, p0, p1);
  for (let p = p0 + 0.16; p < p1 - 0.12; p += 0.24) for (let y = y0 + 0.42; y < y1 - 0.2; y += 0.34) {
    if (k.rnd() < 0.18) continue;
    const i = Math.floor(k.rnd() * 6), m = 2 + Math.floor(k.rnd() * 3);
    const [ha, hd] = F.at(p, 0.022), [ta, td] = F.at(p, 0.26);
    k.tube([ha, hd, y + 0.03], [ta, td, y + 0.05], 0.0035, CHROME, { layer: 'metal', seg: 4 });
    wbox(k, F, p - 0.07, p + 0.07, 0.04, 0.04 + m * 0.03, y - 0.19, y + 0.022, '#e9e6de', { noAO: true });
    const [ca, cd] = F.at(p, 0.0405 + m * 0.03);
    k.decal('gear', i, ca, cd, y - 0.084, 0.14, 0.21, F.n);
  }
}
// a gun safe standing with its door facing f ([da, dd]): the heavy body, the door slab, hinges, a chrome five-spoke
// handle, the dial, a gold badge and a price tag
export function gunSafe(k, a, d, f, col = '#1f2a24', w = 0.72, dep = 0.62, h = 1.52) {
  const [fa, fd] = f, ra = -fd, rd = fa;
  const P = (x, y) => [a + ra * x + fa * y, d + rd * x + fd * y];
  const B = (x0, x1, y0, y1, z0, z1, c, opt) => { const p = P(x0, y0), q = P(x1, y1); k.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), z0, z1, c, opt); };
  B(-w / 2, w / 2, -dep / 2, dep / 2, 0.03, h, col, { col: true, pat: 10 });
  B(-w / 2 + 0.03, w / 2 - 0.03, -dep / 2 + 0.03, dep / 2 - 0.03, 0, 0.03, '#111214', { noAO: true });
  B(-w / 2 + 0.04, w / 2 - 0.04, dep / 2, dep / 2 + 0.03, 0.09, h - 0.05, col, { pat: 10, k: 1.12, noAO: true });
  for (const z of [0.3, h - 0.3]) { const c = P(-w / 2 + 0.03, dep / 2 + 0.015); k.cyl(c[0], c[1], 0.016, z - 0.07, z + 0.07, '#2a2b2e', { seg: 8, noAO: true }); }
  const hc = P(w * 0.16, dep / 2 + 0.03), hz = h * 0.5, out = (o) => [hc[0] + fa * o, hc[1] + fd * o];
  k.tube([...out(0), hz], [...out(0.05), hz], 0.03, CHROME, { layer: 'metal', caps: true, seg: 10 });
  for (let i = 0; i < 5; i++) {
    const t = (i / 5) * Math.PI * 2 + 0.3, cx = Math.cos(t) * 0.14, cz = Math.sin(t) * 0.14, o = out(0.045);
    const tip = [o[0] + ra * cx, o[1] + rd * cx, hz + cz];
    k.tube([o[0], o[1], hz], tip, 0.008, CHROME, { layer: 'metal', seg: 5 });
    k.tube([tip[0] - fa * 0.01, tip[1] - fd * 0.01, tip[2]], [tip[0] + fa * 0.015, tip[1] + fd * 0.015, tip[2]], 0.016, CHROME, { layer: 'metal', seg: 6, caps: true });
  }
  k.tube([hc[0], hc[1], hz + 0.27], [hc[0] + fa * 0.03, hc[1] + fd * 0.03, hz + 0.27], 0.048, CHROME, { layer: 'metal', caps: true, seg: 14 });
  k.tube([hc[0] + fa * 0.02, hc[1] + fd * 0.02, hz + 0.27], [hc[0] + fa * 0.045, hc[1] + fd * 0.045, hz + 0.27], 0.036, '#1a1a1c', { caps: true, seg: 14 });
  const bc = P(0, dep / 2 + 0.0305);
  k.decal('white', 0, bc[0], bc[1], h - 0.2, 0.22, 0.05, [fa, fd, 0], [0, 0, 1], { tint: '#c9a24a' });
  k.decal('white', 0, bc[0] - ra * 0.18, bc[1] - rd * 0.18, 0.6, 0.11, 0.07, [fa, fd, 0], [0, 0, 1], { tint: '#f4f0e4' });
}
// the door to the range: steel frame and leaf, a wired-glass vision panel with the dark range beyond, a push bar, the
// red board over it and a RANGE HOT lamp; the floor in front kept clear
export function rangeDoor(k, wall, pos, W2, back) {
  const F = wallFrame(wall, W2, back), hw = 0.5, H = 2.15, fc = '#3a3d42';
  wbox(k, F, pos - hw - 0.07, pos - hw, 0, 0.06, 0, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos + hw, pos + hw + 0.07, 0, 0.06, 0, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos - hw - 0.07, pos + hw + 0.07, 0, 0.06, H, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos - hw, pos + hw, 0, 0.04, 0, H, '#5d6168', { noAO: true, pat: 10 });
  wbox(k, F, pos - hw + 0.02, pos + hw - 0.02, 0.04, 0.043, 0.02, 0.28, '#b9bdc2', { noAO: true, layer: 'metal' });
  wbox(k, F, pos - 0.16, pos + 0.16, 0.04, 0.05, 1.33, 1.87, '#2a2b2e', { noAO: true });
  wbox(k, F, pos - 0.13, pos + 0.13, 0.05, 0.051, 1.36, 1.84, '#0c0d0e', { noAO: true });
  wbox(k, F, pos - 0.13, pos + 0.13, 0.052, 0.056, 1.36, 1.84, '#ffffff', { layer: 'glass' });
  const [x0, z0] = F.at(pos - hw + 0.09, 0.11), [x1, z1] = F.at(pos + hw - 0.09, 0.11);
  k.tube([x0, z0, 1.02], [x1, z1, 1.02], 0.02, '#c9ccd0', { layer: 'metal', seg: 8, caps: true });
  for (const p of [pos - hw + 0.09, pos + hw - 0.09]) { const [ba, bd] = F.at(p, 0.04), [ea, ed] = F.at(p, 0.11); k.tube([ba, bd, 1.02], [ea, ed, 1.02], 0.016, '#9a9ea4', { layer: 'metal', seg: 6 }); }
  wbox(k, F, pos - 0.62, pos + 0.62, 0, 0.03, H + 0.13, H + 0.51, '#1a1a1c', { noAO: true });
  const [sa, sd] = F.at(pos, 0.031);
  k.decal('range', 0, sa, sd, H + 0.32, 1.18, 0.37, F.n);
  const [la, ld] = F.at(pos + hw + 0.32, 0.05);
  k.cyl(la, ld, 0.06, H + 0.24, H + 0.4, '#1d1d1f', { seg: 10, noAO: true });
  wbox(k, F, pos + hw + 0.25, pos + hw + 0.39, 0.06, 0.1, H + 0.26, H + 0.38, '#ff2a1a', { layer: 'glow', k: 1.6 });
  k.light(la + F.n[0] * 0.3, ld + F.n[1] * 0.3, H + 0.3, '#ff3a2a', 0.5, 2.0, 0);
  k.wallTake(wall, pos - hw - 0.1, pos + hw + 0.5);
  if (wall === 'back') k.take(pos - hw, pos + hw, back - 1.1, back);
  else if (wall === 'right') k.take(W2 - 1.2, W2, pos - hw, pos + hw);
  else k.take(-W2, -W2 + 1.2, pos - hw, pos + hw);
}
// a deer's antlers on a shield-shaped walnut plaque high on a wall
export function antlers(k, wall, pos, y, W2, back) {
  const F = wallFrame(wall, W2, back), T = F.t;
  const [ca, cd] = F.at(pos, 0.035);
  k.plate(ca, cd, y, T, [0, 0, 1], [[-0.15, 0.17], [0.15, 0.17], [0.16, -0.03], [0, -0.21], [-0.16, -0.03]], 0.04, '#5a3420', { c: [0, 0] });
  const P = (t, o, h) => { const [a, d] = F.at(pos + t, o); return [a, d, y + h]; }, bone = '#d8cbb0';
  for (const s of [-1, 1]) {
    const pts = [[0.04, 0.09, 0.1], [0.2, 0.15, 0.24], [0.3, 0.2, 0.45], [0.26, 0.22, 0.66]];
    for (let i = 0; i < 3; i++) {
      const [t0, o0, h0] = pts[i], [t1, o1, h1] = pts[i + 1];
      k.tube(P(s * t0, o0, h0), P(s * t1, o1, h1), 0.026 - i * 0.005, bone, { seg: 6, r1: 0.021 - i * 0.005, caps: i === 2 });
    }
    for (const [i, dt, dh] of [[1, -0.02, 0.2], [2, 0.08, 0.16], [2, -0.07, 0.19]]) {
      const [t0, o0, h0] = pts[i];
      k.tube(P(s * t0, o0, h0), P(s * (t0 + dt), o0 + 0.02, h0 + dh), 0.014, bone, { seg: 5, r1: 0.006, caps: true });
    }
  }
  k.wallTake(wall, pos - 0.4, pos + 0.4);
}
// a tactical vest (plate carrier with pouches) worn by a dress form facing -d
export function vest(k, a, d, col = '#3a3d30') {
  k.box(a - 0.175, a + 0.175, d - 0.2, d - 0.13, 1.06, 1.42, col, { pat: 16, sc: 0.4, noAO: true });
  k.box(a - 0.175, a + 0.175, d + 0.13, d + 0.2, 1.06, 1.42, col, { pat: 16, sc: 0.4, noAO: true });
  for (const s of [-1, 1]) {
    k.box(a + s * 0.19 - 0.02, a + s * 0.19 + 0.02, d - 0.2, d + 0.2, 1.08, 1.3, col, { pat: 16, sc: 0.4, noAO: true, k: 0.9 });
    k.box(a + s * 0.1 - 0.03, a + s * 0.1 + 0.03, d - 0.2, d + 0.2, 1.4, 1.46, col, { pat: 16, sc: 0.4, noAO: true, k: 0.95 });
  }
  for (const x of [-0.11, 0, 0.11]) k.box(a + x - 0.045, a + x + 0.045, d - 0.235, d - 0.2, 1.08, 1.23, col, { pat: 16, sc: 0.4, noAO: true, k: 1.1 });
  k.box(a - 0.06, a + 0.06, d - 0.215, d - 0.2, 1.3, 1.36, '#c9c4b4', { noAO: true });
}
