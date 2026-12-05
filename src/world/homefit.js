// Fit-out for the player's safehouse, a loft flat: a made bed with nightstands and lamps, a wardrobe, a kitchen along
// the back wall (cabinets, sink, oven and cooktop under a chimney hood, a fridge) with an island, a media wall with
// the TV, a bookcase, a desk under the planning board, curtains, floor and table lamps, a coat stand, an interior
// door. Same frame as units.js: a along the front, d inward from it, y up from the floor.
import { garment } from './furnish.js';

const CHROME = '#d9dde3', WHITE = '#f2f0ea', BLACK = '#1d1d1f', PLINTH = '#1d1a17';

function wallFrame(wall, W2, back) {
  if (wall === 'back') return { at: (p, o) => [p, back - o], n: [0, -1, 0], t: [1, 0, 0] };
  if (wall === 'right') return { at: (p, o) => [W2 - 0.12 - o, p], n: [-1, 0, 0], t: [0, 1, 0] };
  return { at: (p, o) => [-W2 + 0.12 + o, p], n: [1, 0, 0], t: [0, 1, 0] };
}
function wbox(k, F, p0, p1, o0, o1, y0, y1, c, opt) {
  const [a0, d0] = F.at(p0, o0), [a1, d1] = F.at(p1, o1);
  k.box(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), y0, y1, c, opt);
}
function wcol(k, F, p0, p1, o0, o1, h) {
  const [a0, d0] = F.at(p0, o0), [a1, d1] = F.at(p1, o1);
  k.colBox(Math.min(a0, a1), Math.max(a0, a1), Math.min(d0, d1), Math.max(d0, d1), h);
}

// ---------- bedroom ----------
// a made double bed with its head against the back of it at dHead (the foot towards -d): plinth, wood frame, a
// channel-tufted headboard, mattress, a duvet over the sides and foot folded back under the pillows, a throw
export function bed(k, a, dHead, w = 1.8, L = 2.15, duvet = '#e9e4da', accent = '#3a4a5a') {
  const a0 = a - w / 2, a1 = a + w / 2, d0 = dHead - L, d1 = dHead, F = { pat: 16, sc: 0.5, noAO: true };
  k.colBox(a0, a1, d0, d1, 0.62);
  k.box(a0 + 0.06, a1 - 0.06, d0 + 0.06, d1 - 0.1, 0, 0.1, PLINTH, { aoK: 0.9 });
  k.box(a0, a1, d0, d1 - 0.06, 0.1, 0.32, '#6b4a33', { pat: 2, sc: 0.8, noAO: true });
  k.box(a0 - 0.05, a1 + 0.05, d1 - 0.08, d1, 0.1, 1.25, '#5a4030', { pat: 2, noAO: true });
  k.box(a0 + 0.02, a1 - 0.02, d1 - 0.12, d1 - 0.08, 0.4, 1.18, '#8a8076', { pat: 16, sc: 0.6, noAO: true });
  for (let x = a0 + 0.2; x < a1 - 0.1; x += 0.3) k.box(x - 0.006, x + 0.006, d1 - 0.124, d1 - 0.118, 0.42, 1.16, '#6e665e', { noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.03, d1 - 0.13, 0.32, 0.56, WHITE, F);
  const fold = d1 - 0.75;
  k.box(a0, a1, d0, fold, 0.56, 0.62, duvet, F);
  k.box(a0 - 0.012, a0, d0, fold, 0.3, 0.62, duvet, { ...F, k: 0.92 });
  k.box(a1, a1 + 0.012, d0, fold, 0.3, 0.62, duvet, { ...F, k: 0.92 });
  k.box(a0, a1, d0 - 0.012, d0, 0.3, 0.62, duvet, { ...F, k: 0.92 });
  k.box(a0 + 0.005, a1 - 0.005, fold - 0.22, fold + 0.02, 0.62, 0.65, WHITE, F);
  k.box(a0 - 0.016, a1 + 0.016, d0 + 0.15, d0 + 0.6, 0.62, 0.645, accent, { pat: 16, sc: 0.4, noAO: true });
  k.box(a0 - 0.028, a0 - 0.016, d0 + 0.15, d0 + 0.6, 0.38, 0.645, accent, { pat: 16, sc: 0.4, noAO: true, k: 0.9 });
  k.box(a1 + 0.016, a1 + 0.028, d0 + 0.15, d0 + 0.6, 0.38, 0.645, accent, { pat: 16, sc: 0.4, noAO: true, k: 0.9 });
  const n = w > 1.3 ? 2 : 1, pw = (w - 0.2) / n;
  for (let i = 0; i < n; i++) {
    const pa = a0 + 0.1 + (i + 0.5) * pw;
    k.obox(pa, d1 - 0.26, 0.72, [1, 0, 0], [0, 0.38, 0.925], pw / 2 - 0.03, 0.17, 0.07, WHITE, { pat: 16, sc: 0.4 });
    k.obox(pa, d1 - 0.43, 0.68, [1, 0, 0], [0, 0.45, 0.893], pw / 2 - 0.11, 0.13, 0.06, i ? accent : '#d9cfc0', { pat: 16, sc: 0.4 });
  }
  k.shadowRect(a0, a1, d0, d1, 0.18, 0.35);
  // sitting on the foot of the bed
  if (k.seat) for (let i = 0; i < n; i++) k.seat(n > 1 ? a + (i - 0.5) * w * 0.45 : a, d0 + 0.24, 0.6, 0, -1, 'bed', { stand: 0.62 });
}
// a nightstand (front to -d) with a drawer
export function nightstand(k, a, d, col = '#6b4a33') {
  k.box(a - 0.25, a + 0.25, d - 0.21, d + 0.21, 0.06, 0.56, col, { col: true, pat: 2, sc: 0.6 });
  k.box(a - 0.23, a + 0.23, d - 0.19, d + 0.19, 0, 0.06, PLINTH, { noAO: true });
  k.box(a - 0.235, a + 0.235, d - 0.214, d - 0.21, 0.32, 0.53, col, { noAO: true, k: 1.1, pat: 2, sc: 0.6 });
  k.box(a - 0.06, a + 0.06, d - 0.232, d - 0.214, 0.42, 0.435, '#c9a46a', { noAO: true, layer: 'metal' });
}
// a table lamp standing at height y: a glazed ceramic base, the shade lit from inside, its lamp
export function tableLamp(k, a, d, y, shade = '#efe6d2', base = '#c9b8a0') {
  k.lathe(a, d, [[0.07, y], [0.075, y + 0.02], [0.05, y + 0.06], [0.065, y + 0.19], [0.035, y + 0.3], [0.012, y + 0.34]], base, { seg: 12, pat: 10 });
  k.cyl(a, d, 0.006, y + 0.34, y + 0.4, '#c9a46a', { seg: 5, noAO: true, layer: 'metal' });
  k.lathe(a, d, [[0.16, y + 0.35], [0.11, y + 0.56]], shade, { seg: 16, layer: 'glow', k: 0.85, top: false });
  k.light(a, d, y + 0.45, '#ffd9a0', 0.9, 2.6, 0);
}
// a floor lamp: weighted base, a thin pole, a lit drum shade
export function floorLamp(k, a, d, shade = '#efe6d2') {
  k.lathe(a, d, [[0.16, 0], [0.16, 0.02], [0.03, 0.045]], '#2a2b2e', { seg: 14, ao: [0.16, 0.08, 0.4] });
  k.cyl(a, d, 0.012, 0.04, 1.46, '#2a2b2e', { seg: 6, noAO: true, layer: 'metal' });
  k.lathe(a, d, [[0.22, 1.4], [0.17, 1.68]], shade, { seg: 16, layer: 'glow', k: 0.85, top: false });
  k.light(a, d, 1.55, '#ffd9a0', 1.3, 3.2, 0);
}
// a wardrobe against a wall from p0 to p1: plinth, cornice, doors in pairs with long bar handles meeting in the middle
export function wardrobe(k, wall, p0, p1, W2, back, col = '#e9e4da') {
  const F = wallFrame(wall, W2, back), dep = 0.6, H = 2.3;
  wcol(k, F, p0, p1, 0, dep, H);
  wbox(k, F, p0, p1, 0, dep, 0.08, H, col, { pat: 10, noAO: true });
  wbox(k, F, p0 + 0.02, p1 - 0.02, 0, dep - 0.03, 0, 0.08, PLINTH, { aoK: 0.9 });
  wbox(k, F, p0 - 0.01, p1 + 0.01, 0, dep + 0.02, H, H + 0.04, col, { noAO: true, k: 0.95 });
  const n = Math.max(2, Math.round((p1 - p0) / 0.6)), dw = (p1 - p0) / n;
  for (let i = 0; i < n; i++) {
    const q0 = p0 + i * dw + 0.004, q1 = p0 + (i + 1) * dw - 0.004;
    wbox(k, F, q0, q1, dep, dep + 0.018, 0.1, H - 0.02, col, { noAO: true, pat: 10, k: 1.04 });
    const hp = i % 2 ? q0 + 0.06 : q1 - 0.06;
    wbox(k, F, hp - 0.008, hp + 0.008, dep + 0.018, dep + 0.04, 0.85, 1.45, '#2a2b2e', { noAO: true, layer: 'metal' });
  }
  k.wallTake(wall, p0, p1);
}

// ---------- kitchen ----------
// a kitchen along the back wall from a0 to a1: base cabinets on a plinth with drawer banks at the ends, the sink under
// a tap, a dishwasher beside it, an oven under the cooktop and a chimney hood to the ceiling, a stone worktop, a tiled
// splashback, wall cabinets with an LED strip under them; a kettle, a toaster, a knife block, a board, fruit
export function kitchenRun(k, a0, a1, back, HC, body = '#3a4a42', top = '#e8e4dc') {
  const D = 0.62, H = 0.9, ub = 1.48, ut = 2.28, ud = 0.36, L = a1 - a0;
  k.colBox(a0, a1, back - D, back, H);
  k.box(a0 + 0.02, a1 - 0.02, back - D + 0.07, back, 0, 0.1, PLINTH, { aoK: 0.9 });
  k.box(a0, a1, back - D + 0.03, back, 0.1, H - 0.04, body, { noAO: true });
  k.box(a0 - 0.01, a1 + 0.01, back - D - 0.02, back, H - 0.04, H, top, { pat: 3, sc: 0.6, noAO: true });
  k.box(a0, a1, back - 0.012, back, H, ub, '#f2f0ea', { pat: 7, sc: 0.5, noAO: true });
  const cook = a0 + Math.round((L * 0.62) / 0.6) * 0.6 - 0.3, sink = a0 + Math.max(1, Math.round((L * 0.25) / 0.6)) * 0.6 - 0.3, dw = sink + 0.6;
  for (let a = a0; a < a1 - 0.05; a += 0.6) {
    const e = Math.min(a + 0.6, a1), m = (a + e) / 2, f = back - D;
    if (Math.abs(m - cook) < 0.05) {
      k.box(a + 0.01, e - 0.01, f, f + 0.03, 0.12, 0.84, '#1a1a1c', { noAO: true, pat: 10 });
      k.box(a + 0.06, e - 0.06, f - 0.003, f, 0.2, 0.62, '#2a2c30', { noAO: true, pat: 10 });
      k.box(a + 0.06, e - 0.06, f - 0.004, f, 0.74, 0.8, '#0e0e10', { noAO: true });
      k.decal('white', 0, m, f - 0.005, 0.77, 0.08, 0.025, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', tint: '#ffb05a', k: 0.8 });
      k.tube([a + 0.08, f - 0.045, 0.68], [e - 0.08, f - 0.045, 0.68], 0.011, CHROME, { layer: 'metal', seg: 6, caps: true });
      for (const x of [a + 0.08, e - 0.08]) k.tube([x, f, 0.68], [x, f - 0.045, 0.68], 0.008, CHROME, { layer: 'metal', seg: 5 });
    } else if (Math.abs(m - dw) < 0.05) {
      k.box(a + 0.005, e - 0.005, f, f + 0.03, 0.12, 0.84, '#c3c7cc', { noAO: true, layer: 'metal' });
      k.box(m - 0.2, m + 0.2, f - 0.03, f, 0.78, 0.8, CHROME, { noAO: true, layer: 'metal' });
    } else if (a === a0 || e >= a1 - 0.01) {
      for (const [y0, y1] of [[0.12, 0.38], [0.4, 0.62], [0.64, 0.84]]) {
        k.box(a + 0.005, e - 0.005, f, f + 0.03, y0, y1, body, { noAO: true, k: 1.08 });
        k.box(m - 0.12, m + 0.12, f - 0.028, f, y1 - 0.06, y1 - 0.046, CHROME, { noAO: true, layer: 'metal' });
      }
    } else {
      k.box(a + 0.005, e - 0.005, f, f + 0.03, 0.12, 0.84, body, { noAO: true, k: 1.08 });
      k.box(m - 0.12, m + 0.12, f - 0.028, f, 0.76, 0.774, CHROME, { noAO: true, layer: 'metal' });
    }
  }
  // sink and tap
  k.box(sink - 0.38, sink + 0.38, back - 0.52, back - 0.1, H - 0.003, H + 0.001, '#3a3c40', { noAO: true, layer: 'metal' });
  k.box(sink - 0.34, sink + 0.34, back - 0.48, back - 0.14, H - 0.006, H + 0.002, '#1f2124', { noAO: true });
  k.cyl(sink, back - 0.06, 0.024, H, H + 0.06, CHROME, { layer: 'metal', seg: 10, noAO: true });
  k.tube([sink, back - 0.06, H + 0.05], [sink, back - 0.06, H + 0.33], 0.014, CHROME, { layer: 'metal', seg: 8 });
  k.tube([sink, back - 0.06, H + 0.33], [sink, back - 0.27, H + 0.31], 0.014, CHROME, { layer: 'metal', seg: 8 });
  k.tube([sink, back - 0.27, H + 0.31], [sink, back - 0.275, H + 0.25], 0.013, CHROME, { layer: 'metal', seg: 8, caps: true });
  k.tube([sink + 0.07, back - 0.06, H + 0.12], [sink + 0.07, back - 0.13, H + 0.14], 0.007, CHROME, { layer: 'metal', seg: 5, caps: true });
  // cooktop and hood
  k.box(cook - 0.3, cook + 0.3, back - 0.56, back - 0.06, H, H + 0.006, '#111214', { noAO: true, pat: 10 });
  for (const [x, z, r] of [[-0.14, -0.4, 0.09], [0.14, -0.4, 0.07], [-0.14, -0.2, 0.07], [0.14, -0.2, 0.09]]) k.decal('disc', 0, cook + x, back + z, H + 0.0075, r * 2, r * 2, [0, 0, 1], [0, 1, 0], { tint: '#3a2624' });
  k.box(cook - 0.295, cook + 0.295, back - 0.5, back, 1.84, 1.98, '#b9bdc2', { layer: 'metal', noAO: true });
  k.box(cook - 0.275, cook + 0.275, back - 0.48, back - 0.02, 1.836, 1.84, '#3a3c40', { noAO: true });
  k.box(cook - 0.16, cook + 0.16, back - 0.3, back, 1.98, HC, '#b9bdc2', { layer: 'metal', noAO: true });
  k.ceilTake(cook - 0.3, cook + 0.3, back - 0.5, back);
  k.light(cook, back - 0.3, 1.8, '#fff1d6', 0.7, 1.8, 1);
  // wall cabinets either side of the hood
  for (let a = a0; a < a1 - 0.05; a += 0.6) {
    const e = Math.min(a + 0.6, a1), m = (a + e) / 2;
    if (Math.abs(m - cook) < 0.5) continue;
    k.box(a + 0.003, e - 0.003, back - ud, back, ub, ut, body, { noAO: true, k: 1.02 });
    k.box(a + 0.008, e - 0.008, back - ud - 0.02, back - ud, ub + 0.005, ut - 0.005, body, { noAO: true, k: 1.1 });
    k.box(m - 0.007, m + 0.007, back - ud - 0.04, back - ud - 0.02, ub + 0.04, ub + 0.26, CHROME, { noAO: true, layer: 'metal' });
  }
  k.box(a0 + 0.05, a1 - 0.05, back - ud + 0.03, back - ud + 0.05, ub - 0.012, ub - 0.004, '#fff2d8', { layer: 'glow', k: 1.4 });
  k.light((a0 + a1) / 2, back - 0.35, ub - 0.12, '#ffe9c8', 1.2, 2.6, 1);
  // out on the worktop
  const ka = a0 + 0.35;
  k.lathe(ka, back - 0.25, [[0.075, H], [0.085, H + 0.02], [0.08, H + 0.17], [0.05, H + 0.2], [0.0, H + 0.21]], '#e8e4dc', { seg: 12, pat: 10 });
  k.tube([ka - 0.06, back - 0.25, H + 0.06], [ka - 0.11, back - 0.25, H + 0.16], 0.01, '#2a2b2e', { seg: 5 });
  const ta = cook - 0.85;
  if (Math.abs(ta - sink) > 0.6) {
    k.box(ta - 0.14, ta + 0.14, back - 0.3, back - 0.14, H, H + 0.19, '#c3c7cc', { layer: 'metal', noAO: true });
    for (const x of [-0.05, 0.05]) k.box(ta + x - 0.015, ta + x + 0.015, back - 0.28, back - 0.16, H + 0.19, H + 0.191, '#111', { noAO: true });
  }
  const kb = cook + 0.6;
  if (kb < a1 - 0.3) {
    k.obox(kb, back - 0.18, H + 0.12, [1, 0, 0], [0, 0.26, 0.966], 0.06, 0.12, 0.08, '#6b4a33', { pat: 2 });
    for (const x of [-0.03, 0, 0.03]) k.tube([kb + x, back - 0.15, H + 0.24], [kb + x, back - 0.13, H + 0.33], 0.009, BLACK, { seg: 5, caps: true });
    k.box(kb + 0.12, kb + 0.5, back - 0.5, back - 0.22, H, H + 0.025, '#b8915e', { pat: 2, noAO: true });
  }
  const fb = a1 - 0.45;
  k.lathe(fb, back - 0.3, [[0.04, H], [0.13, H + 0.05], [0.15, H + 0.1], [0.14, H + 0.1]], '#f2f0ea', { seg: 14, pat: 10 });
  for (const [x, z, c] of [[-0.05, -0.02, '#d23b2c'], [0.05, 0.03, '#f2b705'], [0.0, 0.05, '#7ab648'], [0.04, -0.05, '#ff8c42']]) k.lathe(fb + x, back - 0.3 + z, [[0.0, H + 0.06], [0.04, H + 0.09], [0.04, H + 0.12], [0.0, H + 0.15]], c, { seg: 8 });
  k.wallTake('back', a0, a1);
}
// a tall stainless fridge-freezer in a back corner: two doors, long bar handles, the water dispenser
export function fridge(k, a0, a1, back) {
  const D = 0.7, H = 1.86, m = (a0 + a1) / 2, f = back - D;
  k.box(a0, a1, f, back, 0.02, H, '#c3c7cc', { col: true, layer: 'metal' });
  k.box(a0 + 0.004, m - 0.003, f - 0.03, f, 0.05, H - 0.02, '#cdd1d6', { layer: 'metal', noAO: true });
  k.box(m + 0.003, a1 - 0.004, f - 0.03, f, 0.05, H - 0.02, '#cdd1d6', { layer: 'metal', noAO: true });
  for (const x of [m - 0.05, m + 0.05]) {
    k.tube([x, f - 0.07, 0.72], [x, f - 0.07, 1.56], 0.014, CHROME, { layer: 'metal', seg: 8, caps: true });
    for (const y of [0.76, 1.52]) k.tube([x, f - 0.03, y], [x, f - 0.07, y], 0.01, CHROME, { layer: 'metal', seg: 5 });
  }
  k.box(a0 + 0.1, a0 + 0.3, f - 0.033, f - 0.03, 1.05, 1.35, '#2a2c30', { noAO: true });
  k.decal('white', 0, a0 + 0.2, f - 0.034, 1.3, 0.12, 0.03, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', tint: '#7ad3ff', k: 0.7 });
  k.box(a0, a1, f, back, H, H + 0.02, '#2a2b2e', { noAO: true });
  k.wallTake('back', a0, a1);
}
// a kitchen island: a waterfall stone top, drawers on the kitchen (+d) side, the overhang for stools on the -d side
export function island(k, a0, a1, d0, d1, body = '#3a4a42', top = '#e8e4dc') {
  const H = 0.92, ov = 0.3;
  k.colBox(a0, a1, d0, d1, H);
  k.box(a0 + 0.06, a1 - 0.06, d0 + ov, d1 - 0.05, 0, 0.1, PLINTH, { aoK: 0.9 });
  k.box(a0 + 0.04, a1 - 0.04, d0 + ov, d1, 0.1, H - 0.04, body, { noAO: true });
  k.box(a0, a1, d0, d1, H - 0.04, H, top, { pat: 3, sc: 0.6, noAO: true });
  for (const a of [a0, a1 - 0.04]) k.box(a, a + 0.04, d0, d1, 0, H - 0.04, top, { pat: 3, sc: 0.6, noAO: true });
  for (let a = a0 + 0.06; a < a1 - 0.3; a += 0.6) {
    const e = Math.min(a + 0.58, a1 - 0.06), m = (a + e) / 2;
    for (const [y0, y1] of [[0.12, 0.46], [0.5, 0.84]]) {
      k.box(a, e, d1, d1 + 0.02, y0, y1, body, { noAO: true, k: 1.08 });
      k.box(m - 0.1, m + 0.1, d1 + 0.02, d1 + 0.045, y1 - 0.06, y1 - 0.047, CHROME, { noAO: true, layer: 'metal' });
    }
  }
  const m = (a0 + a1) / 2;
  k.lathe(m + 0.4, (d0 + d1) / 2, [[0.04, H], [0.06, H + 0.08], [0.045, H + 0.24], [0.03, H + 0.27]], '#2f6b5a', { seg: 12, pat: 10 });
  for (const t of [-0.6, 0.5, 1.6]) k.tube([m + 0.4, (d0 + d1) / 2, H + 0.25], [m + 0.4 + Math.cos(t) * 0.12, (d0 + d1) / 2 + Math.sin(t) * 0.08, H + 0.55], 0.004, '#4a7a3a', { seg: 3 });
  k.lathe(m - 0.5, (d0 + d1) / 2 - 0.05, [[0.0, H], [0.03, H + 0.004], [0.04, H + 0.03], [0.042, H + 0.1], [0.036, H + 0.1]], '#f2f0ea', { seg: 10 });
}

// ---------- living room ----------
// a free-standing partition (front face at d, facing -d) with the TV on it over a long low console: a soundbar, a games
// console, books, a small plant; the partition's back is plain wall for whatever stands behind it
export function mediaWall(k, a0, a1, d, wallCol, tvI = 4, H = 2.6) {
  const t = 0.2, m = (a0 + a1) / 2;
  k.box(a0, a1, d, d + t, 0, H, wallCol, { col: true, pat: 18 });
  k.box(a0 - 0.01, a1 + 0.01, d - 0.01, d + t + 0.01, H, H + 0.04, '#e8e2d6', { noAO: true });
  for (const [q0, q1] of [[d - 0.012, d], [d + t, d + t + 0.012]]) k.box(a0, a1, q0, q1, 0, 0.1, '#5a4a3a', { noAO: true });
  const c0 = m - 1.3, c1 = m + 1.3;
  k.box(c0, c1, d - 0.42, d, 0.12, 0.5, '#6b4a33', { pat: 22, sc: 0.6, col: true });
  k.box(c0 + 0.05, c1 - 0.05, d - 0.4, d, 0, 0.12, PLINTH, { noAO: true });
  for (let a = c0 + 0.65; a < c1 - 0.1; a += 0.65) k.box(a - 0.003, a + 0.003, d - 0.423, d - 0.42, 0.14, 0.48, '#3a2a1e', { noAO: true });
  k.box(m - 0.75, m + 0.75, d - 0.045, d, 1.05, 1.9, '#111214', { noAO: true });
  k.decal('tv', tvI, m, d - 0.046, 1.475, 1.44, 0.81, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  k.box(m - 0.45, m + 0.45, d - 0.3, d - 0.2, 0.5, 0.57, BLACK, { noAO: true });
  k.box(m + 0.62, m + 0.98, d - 0.34, d - 0.1, 0.5, 0.56, '#f2f2f2', { noAO: true, pat: 10 });
  k.box(m + 0.64, m + 0.96, d - 0.342, d - 0.34, 0.522, 0.528, '#3a9ad9', { layer: 'glow', k: 1.2 });
  for (let i = 0; i < 6; i++) k.box(c0 + 0.12 + i * 0.045, c0 + 0.155 + i * 0.045, d - 0.32, d - 0.1, 0.5, 0.5 + 0.18 + (i % 3) * 0.02, ['#7a1f2c', '#1f4e8c', '#e8e2d6', '#2f6b3f', '#c98a1a', '#1d1d1f'][i], { noAO: true });
  k.lathe(c1 - 0.25, d - 0.22, [[0.05, 0.5], [0.07, 0.58], [0.068, 0.66], [0.06, 0.66]], '#ecebe6', { seg: 12, pat: 10 });
  k.decal('leaves', 0, c1 - 0.25, d - 0.22, 0.8, 0.32, 0.3, [0, -1, 0], [0, 0, 1]);
  k.decal('leaves', 1, c1 - 0.25, d - 0.22, 0.8, 0.32, 0.3, [1, 0, 0], [0, 0, 1]);
}
// a bookcase against a wall from p0 to p1: back, sides, shelves; each shelf rows of books (spines printed) and a few
// ornaments
export function bookcase(k, wall, p0, p1, W2, back, H = 2.2, col = '#3a2e26') {
  const F = wallFrame(wall, W2, back), dep = 0.34, n = F.n;
  wcol(k, F, p0, p1, 0, dep, H);
  wbox(k, F, p0, p1, 0, 0.02, 0, H, col, { noAO: true });
  for (const p of [p0, p1 - 0.03]) wbox(k, F, p, p + 0.03, 0, dep, 0, H, col, { noAO: true });
  const levels = 5, step = (H - 0.1) / levels;
  for (let i = 0; i <= levels; i++) wbox(k, F, p0 + 0.03, p1 - 0.03, 0.02, dep, i * step + (i ? 0.075 : 0), i * step + 0.1, col, { noAO: i > 0 });
  for (let i = 0; i < levels; i++) {
    const y = i * step + 0.1, bh = 0.225;
    let p = p0 + 0.05;
    while (p < p1 - 0.15) {
      const w = Math.min(p1 - 0.05 - p, k.r(0.28, 0.75));
      if (k.rnd() < 0.16 && w > 0.2) {
        const [oa, od] = F.at(p + 0.1, 0.17);
        k.lathe(oa, od, [[0.04, y], [0.06, y + 0.06], [0.03, y + 0.16], [0.035, y + 0.2], [0.03, y + 0.2]], k.pick(['#c9b8a0', '#2f6b5a', '#e8e2d6', '#b5653a']), { seg: 10, pat: 10 });
        p += 0.22; continue;
      }
      if (w < 0.12) break;
      wbox(k, F, p, p + w, 0.06, 0.29, y, y + bh * k.r(0.88, 1), '#3a2a20', { noAO: true });
      const uv = k.art.uv('books', Math.floor(k.rnd() * 3)), f = Math.min(1, w / 0.9), sub = [uv[0], uv[1], uv[0] + (uv[2] - uv[0]) * f, uv[3]];
      const [ca, cd] = F.at(p + w / 2, 0.2905);
      k.decal(sub, 0, ca, cd, y + bh / 2, w, bh, n);
      p += w + k.r(0.01, 0.04);
    }
  }
  k.wallTake(wall, p0, p1);
}
// a curtain of folds hanging from a0 to a1 just in front of the wall at d (folds alternate in and out)
export function curtain(k, a0, a1, d, y0, y1, col = '#d9cfbf') {
  const n = Math.max(3, Math.round((a1 - a0) / 0.09)), w = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * w, o = i % 2 ? 0.035 : 0;
    k.box(a, a + w * 1.04, d + o, d + o + 0.022, y0, y1, col, { pat: 16, sc: 0.5, noAO: true, k: i % 2 ? 0.88 : 1.0 });
  }
}
// an office chair facing f ([da, dd]): five-star base on casters, gas lift, seat, mesh back, armrests
export function officeChair(k, a, d, f, col = '#2a2b2e') {
  const [fa, fd] = f, ra = -fd, rd = fa;
  for (let i = 0; i < 5; i++) {
    const t = (i / 5) * Math.PI * 2 + 0.2, ex = a + Math.cos(t) * 0.3, ez = d + Math.sin(t) * 0.3;
    k.tube([a, d, 0.1], [ex, ez, 0.07], 0.016, BLACK, { seg: 5 });
    k.cyl(ex, ez, 0.025, 0.0, 0.05, BLACK, { seg: 8, noAO: true });
  }
  k.cyl(a, d, 0.03, 0.08, 0.42, '#5a5e66', { seg: 8, layer: 'metal', noAO: true });
  k.shadowDisc(a, d, 0.28, 0.12, 0.3);
  const P = (x, y) => [a + ra * x + fa * y, d + rd * x + fd * y];
  const sc = P(0, 0.02);
  k.obox(sc[0], sc[1], 0.47, [ra, rd, 0], [fa, fd, 0], 0.24, 0.24, 0.04, col, { pat: 16, sc: 0.4 });
  const bc = P(0, -0.26);
  k.obox(bc[0], bc[1], 0.82, [ra, rd, 0], [-fa * 0.17, -fd * 0.17, 0.985], 0.22, 0.3, 0.025, col, { pat: 16, sc: 0.3 });
  k.tube([...P(0, -0.2), 0.47], [...P(0, -0.25), 0.6], 0.02, BLACK, { seg: 5 });
  for (const s of [-1, 1]) {
    const p = P(s * 0.25, 0.0), q = P(s * 0.25, 0.12);
    k.tube([p[0], p[1], 0.48], [p[0], p[1], 0.66], 0.012, BLACK, { seg: 5 });
    k.tube([p[0], p[1], 0.67], [q[0], q[1], 0.67], 0.022, BLACK, { seg: 6, caps: true });
  }
  if (k.seat) { const h = P(0, -0.04); k.seat(h[0], h[1], 0.51, fa, fd, 'chair', { stand: 0.5 }); }
}
// a desk against a wall (from p0 to p1 along it): two monitors, keyboard, mouse, a lamp, papers, a mug; the chair
export function workDesk(k, wall, p0, p1, W2, back) {
  const F = wallFrame(wall, W2, back), n = F.n, dep = 0.7, H = 0.74, m = (p0 + p1) / 2;
  wcol(k, F, p0, p1, 0, dep, H);
  wbox(k, F, p0, p1, 0, dep, H - 0.035, H, '#2a2b2e', { noAO: true, pat: 10 });
  for (const p of [p0 + 0.03, p1 - 0.07]) wbox(k, F, p, p + 0.04, 0.05, dep - 0.05, 0, H - 0.035, '#5a5e66', { layer: 'metal' });
  wbox(k, F, p0 + 0.07, p1 - 0.07, 0.05, 0.07, 0.3, H - 0.035, '#2a2b2e', { noAO: true });
  for (const s of [-1, 1]) {
    const pm = m + s * 0.33;
    wbox(k, F, pm - 0.1, pm + 0.1, 0.1, 0.28, H, H + 0.015, BLACK, { noAO: true });
    wbox(k, F, pm - 0.02, pm + 0.02, 0.14, 0.17, H, H + 0.3, BLACK, { noAO: true });
    wbox(k, F, pm - 0.3, pm + 0.3, 0.17, 0.195, H + 0.12, H + 0.48, '#111214', { noAO: true });
    const [sa, sd] = F.at(pm, 0.1955);
    k.decal('tv', s > 0 ? 3 : 8, sa, sd, H + 0.3, 0.57, 0.33, n, [0, 0, 1], { layer: 'glowTex', k: 0.75 });
  }
  wbox(k, F, m - 0.22, m + 0.22, 0.42, 0.56, H, H + 0.02, '#2a2b2e', { noAO: true });
  wbox(k, F, m + 0.3, m + 0.36, 0.45, 0.55, H, H + 0.025, '#2a2b2e', { noAO: true });
  const [pa, pd] = F.at(m - 0.62, 0.45);
  k.decal('white', 0, pa, pd, H + 0.002, 0.21, 0.297, [0, 0, 1], [n[0], n[1], 0], { tint: '#f6f4ee' });
  const [ma, md] = F.at(p1 - 0.25, 0.48);
  k.lathe(ma, md, [[0.0, H], [0.04, H], [0.042, H + 0.1], [0.038, H + 0.1]], '#c8281e', { seg: 10 });
  const [la, ld] = F.at(p0 + 0.2, 0.18);
  k.cyl(la, ld, 0.07, H, H + 0.02, BLACK, { seg: 10, noAO: true });
  k.tube([la, ld, H + 0.02], [la, ld, H + 0.42], 0.01, BLACK, { seg: 5 });
  const [ha, hd] = F.at(p0 + 0.32, 0.3);
  k.tube([la, ld, H + 0.42], [ha, hd, H + 0.38], 0.01, BLACK, { seg: 5 });
  k.lathe(ha, hd, [[0.02, H + 0.4], [0.07, H + 0.31]], BLACK, { seg: 10, top: false });
  k.light(ha, hd, H + 0.25, '#ffe2b0', 0.5, 1.6, 2);
  const [ca, cd] = F.at(m + 0.05, 1.08);
  officeChair(k, ca, cd, [-n[0], -n[1]]);
}
// a standing coat stand with a coat and a scarf on its hooks
export function coatStand(k, a, d) {
  k.lathe(a, d, [[0.2, 0], [0.2, 0.02], [0.03, 0.05]], '#2a2b2e', { seg: 14, ao: [0.2, 0.08, 0.35] });
  k.cyl(a, d, 0.018, 0.04, 1.78, '#3a2a1e', { seg: 8, noAO: true });
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * Math.PI * 2 + 0.4;
    k.tube([a, d, 1.66], [a + Math.cos(t) * 0.15, d + Math.sin(t) * 0.15, 1.74], 0.008, '#3a2a1e', { seg: 4, caps: true });
  }
  garment(k, a + 0.12, d, 'a', '#3a3d42', 'coat', 1.78);
  k.box(a - 0.14, a - 0.1, d - 0.05, d + 0.05, 1.05, 1.7, '#c8281e', { pat: 16, sc: 0.4, noAO: true });
}
// an interior door in a wall: a painted frame, a wood leaf with two panels, a lever handle, hinges
export function interiorDoor(k, wall, pos, W2, back, leaf = '#b8915e') {
  const F = wallFrame(wall, W2, back), hw = 0.45, H = 2.1, fc = '#f2efe8';
  wbox(k, F, pos - hw - 0.07, pos - hw, 0, 0.04, 0, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos + hw, pos + hw + 0.07, 0, 0.04, 0, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos - hw - 0.07, pos + hw + 0.07, 0, 0.04, H, H + 0.07, fc, { noAO: true });
  wbox(k, F, pos - hw, pos + hw, 0, 0.03, 0, H, leaf, { noAO: true, pat: 2, sc: 0.7 });
  for (const [y0, y1] of [[0.18, 0.95], [1.12, 1.95]]) wbox(k, F, pos - hw + 0.12, pos + hw - 0.12, 0.03, 0.036, y0, y1, leaf, { noAO: true, pat: 2, sc: 0.7, k: 0.9 });
  const [la, ld] = F.at(pos + hw - 0.1, 0.03), [ea, ed] = F.at(pos + hw - 0.1, 0.08), [ta, td] = F.at(pos + hw - 0.24, 0.08);
  k.tube([la, ld, 1.02], [ea, ed, 1.02], 0.012, '#c9ccd0', { layer: 'metal', seg: 6 });
  k.tube([ea, ed, 1.02], [ta, td, 1.02], 0.011, '#c9ccd0', { layer: 'metal', seg: 6, caps: true });
  k.wallTake(wall, pos - hw - 0.1, pos + hw + 0.1);
  if (wall === 'back') k.take(pos - hw, pos + hw, back - 0.9, back);
  else if (wall === 'right') k.take(W2 - 1.0, W2, pos - hw, pos + hw);
  else k.take(-W2, -W2 + 1.0, pos - hw, pos + hw);
}
// a pot of herbs standing at height y (three crossed cards of leaves)
export function herbPot(k, a, d, y) {
  k.lathe(a, d, [[0.045, y], [0.06, y + 0.11], [0.065, y + 0.12]], '#b5653a', { seg: 10 });
  k.cyl(a, d, 0.055, y + 0.1, y + 0.11, '#3a2a1e', { seg: 8, noAO: true });
  for (const n of [[1, 0, 0], [0.5, 0.866, 0], [-0.5, 0.866, 0]]) k.decal('leaves', 1, a, d, y + 0.2, 0.2, 0.2, n, [0, 0, 1]);
}

// ---------- lived-in things ----------
// a banded brick of cash at (a, d, y) - y its underside - turned ang about the vertical, tipped by tilt about its length
export function cash(k, a, d, y, ang = 0, tilt = 0) {
  const c = Math.cos(ang), s = Math.sin(ang), ct = Math.cos(tilt), st = Math.sin(tilt);
  const u = [c, s, 0], v = [-s * ct, c * ct, st], w = [s * st, -c * st, ct], hw = 0.016;
  const o = [a + w[0] * hw, d + w[1] * hw, y + w[2] * hw];
  k.obox(o[0], o[1], o[2], u, v, 0.078, 0.034, hw, '#8fa37a', { noAO: true });
  k.obox(o[0], o[1], o[2], u, v, 0.013, 0.0345, hw + 0.0006, '#efe6c8', { noAO: true });
}
// a duffel bag lying along t ([ta, td], a unit vector) with its underside at y (0: on the floor, with a collision box):
// a soft barrel with piped end panels, the zip along the top, carry straps round it meeting in a handle over the top;
// open = unzipped, banded cash in its mouth
export function duffel(k, a, d, t, y = 0, col = '#1d1f22', open = false) {
  const [ta, td] = t, na = -td, nd = ta, L = 0.66, r = 0.15, h = y + r;
  const P = (x, z) => [a + ta * x + na * z, d + td * x + nd * z];
  const at = (x, z, yy) => { const p = P(x, z); return [p[0], p[1], yy]; };
  if (y === 0) {
    const e0 = P(-L / 2 - 0.02, -r), e1 = P(L / 2 + 0.02, r);
    k.colBox(Math.min(e0[0], e1[0]), Math.max(e0[0], e1[0]), Math.min(e0[1], e1[1]), Math.max(e0[1], e1[1]), 2 * r);
    k.shadowRect(Math.min(e0[0], e1[0]), Math.max(e0[0], e1[0]), Math.min(e0[1], e1[1]), Math.max(e0[1], e1[1]), 0.12, 0.35);
  }
  k.tube(at(-L / 2, 0, h), at(L / 2, 0, h), r, col, { seg: 14, pat: 16, sc: 0.35 });
  for (const s of [-1, 1]) k.tube(at(s * L / 2, 0, h), at(s * (L / 2 + 0.014), 0, h), r * 1.03, '#2a2b2e', { seg: 14, caps: true, k: 0.8 });
  for (const x of [-0.13, 0.13]) k.tube(at(x - 0.017, 0, h), at(x + 0.017, 0, h), r * 1.025, '#3a3c40', { seg: 14 });
  k.tube(at(-0.13, 0, h + r), at(-0.07, 0, h + r + 0.085), 0.011, '#3a3c40', { seg: 5 });
  k.tube(at(-0.07, 0, h + r + 0.085), at(0.07, 0, h + r + 0.085), 0.016, '#2a2b2e', { seg: 6 });
  k.tube(at(0.07, 0, h + r + 0.085), at(0.13, 0, h + r), 0.011, '#3a3c40', { seg: 5 });
  const m = P(0, 0), uu = [ta, td, 0], vv = [na, nd, 0];
  if (!open) {
    k.tube(at(-L / 2 + 0.03, 0, h + r * 0.995), at(L / 2 - 0.03, 0, h + r * 0.995), 0.006, '#141416', { seg: 4 });
    const z = P(L / 2 - 0.06, 0.012);
    k.obox(z[0], z[1], h + r + 0.004, uu, vv, 0.018, 0.007, 0.003, CHROME, { layer: 'metal', noAO: true });
    return;
  }
  // the mouth gapes: a dark slot along the top, packed with bricks of cash; a few spilled on the floor beside it
  k.obox(m[0], m[1], h + r - 0.012, uu, vv, L / 2 - 0.07, 0.065, 0.014, '#0b0b0c', { noAO: true });
  const ang = Math.atan2(td, ta);
  for (const [x, z, tl] of [[-0.17, -0.03, 0.12], [-0.17, 0.035, -0.1], [0.0, -0.032, -0.08], [0.0, 0.03, 0.14], [0.17, 0.0, 0.05]]) {
    const p = P(x, z);
    cash(k, p[0], p[1], h + r - 0.006, ang, tl);
  }
  if (y === 0) {
    const p = P(0.05, r + 0.13), q = P(-0.13, r + 0.1);
    cash(k, p[0], p[1], 0.02, ang + 0.4); cash(k, q[0], q[1], 0.02, ang - 0.3); cash(k, p[0], p[1], 0.052, ang + 0.15);
  }
}
// an open pizza box at height y, turned ang: the kraft tray, the pizza in it, the lid standing open behind
export function pizzaBox(k, a, d, y, ang = 0) {
  const s = 0.34, c = Math.cos(ang), sn = Math.sin(ang), u = [c, sn, 0], v = [-sn, c, 0], kr = '#c9a46a';
  const P = (x, z) => [a + c * x - sn * z, d + sn * x + c * z];
  k.obox(a, d, y + 0.002, u, v, s / 2, s / 2, 0.002, kr, { noAO: true });
  for (const [x, z, hx, hz] of [[0, -s / 2, s / 2, 0.002], [0, s / 2, s / 2, 0.002], [-s / 2, 0, 0.002, s / 2], [s / 2, 0, 0.002, s / 2]]) {
    const p = P(x, z);
    k.obox(p[0], p[1], y + 0.02, u, v, hx, hz, 0.02, kr, { noAO: true });
  }
  k.cyl(a, d, 0.155, y + 0.004, y + 0.016, '#d9a05b', { seg: 18, noAO: true });
  k.cyl(a, d, 0.136, y + 0.016, y + 0.019, '#e9b54e', { seg: 18, noAO: true });
  for (let i = 0; i < 8; i++) {
    const t = i * 2.4 + 0.3, rr = i ? 0.05 + (i % 3) * 0.03 : 0;
    const p = P(Math.cos(t) * rr, Math.sin(t) * rr);
    k.cyl(p[0], p[1], 0.019, y + 0.019, y + 0.022, '#a8322a', { seg: 8, noAO: true });
  }
  const f = 1.31, wl = [v[0] * Math.cos(f), v[1] * Math.cos(f), Math.sin(f)], hg = P(0, s / 2);
  k.obox(hg[0] + wl[0] * s / 2, hg[1] + wl[1] * s / 2, y + 0.04 + wl[2] * s / 2, u, wl, s / 2, s / 2, 0.002, kr, { noAO: true });
}
// a long-neck beer bottle standing at height y: brown glass, a paper label, the cap
export function beerBottle(k, a, d, y, col = '#4a2a0c') {
  k.lathe(a, d, [[0.0, y], [0.029, y], [0.031, y + 0.008], [0.031, y + 0.15], [0.027, y + 0.172], [0.013, y + 0.2], [0.012, y + 0.232], [0.0135, y + 0.236], [0.0, y + 0.24]], col, { seg: 10, pat: 10 });
  k.cyl(a, d, 0.0316, y + 0.045, y + 0.11, '#e8d9a0', { seg: 10, noAO: true });
  k.cyl(a, d, 0.0138, y + 0.234, y + 0.243, '#c9a46a', { seg: 8, noAO: true, layer: 'metal' });
}
// a game controller lying at height y, turned ang: the body, two grips, the thumbsticks, a lit button
export function gamepad(k, a, d, y, ang = 0, col = '#1d1d1f') {
  const c = Math.cos(ang), sn = Math.sin(ang), u = [c, sn, 0], v = [-sn, c, 0];
  const P = (x, z) => [a + c * x - sn * z, d + sn * x + c * z];
  k.obox(a, d, y + 0.014, u, v, 0.06, 0.03, 0.012, col);
  for (const s of [-1, 1]) {
    const p = P(s * 0.048, -0.005), q = P(s * 0.066, -0.048);
    k.tube([p[0], p[1], y + 0.016], [q[0], q[1], y + 0.014], 0.019, col, { seg: 8, caps: true });
    const st = P(s * 0.026, 0.006);
    k.cyl(st[0], st[1], 0.009, y + 0.026, y + 0.033, '#3a3c40', { seg: 8, noAO: true });
  }
  const b = P(0.046, 0.012);
  k.cyl(b[0], b[1], 0.005, y + 0.026, y + 0.029, '#3dd6ff', { seg: 6, noAO: true, layer: 'glow', k: 0.9 });
}
// a knitted throw folded over the arm of a sofa (FN.sofa) centred on d: the arm's outer face at a0, s = +1 when the
// sofa runs on towards +a, f = +1 when its sitter faces +d; two scatter cushions lean into the corner by it
export function throwOver(k, a0, s, d, f = 1, col = '#c99a3a', cushion = '#e8e2d6') {
  const lo = (x0, x1, d0, d1, y0, y1, c, kk) => k.box(Math.min(x0, x1), Math.max(x0, x1), d0, d1, y0, y1, c, { pat: 16, sc: 0.3, noAO: true, k: kk });
  lo(a0 - s * 0.012, a0 + s * 0.182, d - 0.22, d + 0.2, 0.68, 0.705, col, 1);
  lo(a0 - s * 0.012, a0, d - 0.22, d + 0.2, 0.22, 0.7, col, 0.85);
  lo(a0 + s * 0.17, a0 + s * 0.182, d - 0.22, d + 0.2, 0.46, 0.7, col, 0.9);
  for (const [x, c, hs] of [[0.4, cushion, 0.2], [0.82, col, 0.18]]) k.obox(a0 + s * x, d - f * 0.12, 0.43 + hs * 0.91, [1, 0, 0], [0, -f * 0.42, 0.91], hs, hs, 0.06, c, { pat: 16, sc: 0.3 });
}
