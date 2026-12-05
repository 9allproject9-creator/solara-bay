// Kind-specific fittings built with the interior kit (units.js Kit: a along the storefront, d inward, y up from the
// floor): the cafe's espresso machine, grinders and pastry case, the pizzeria's wood-fired dome oven and slice
// warmer, barber chairs, stations and pole, washers, dryers, carts and a vending machine, gym machines and weights,
// a tattoo station with its lamp, a pool table under its lamp, a diner's pie domes and coffee warmers, a bank's
// ticket kiosk and waiting benches. Most take a facing s along d (+1: the working side / front looks towards +d).
import { PRODUCT_BG } from './interiorart.js';

const STEEL = '#c3c7cc', CHROME = '#d9dde3', BLACK = '#1d1d1f';
// a mirror: silvered glass, dark in itself - pattern 23 draws the room, the lamps and the window it reflects
export const MIRROR = '#1c2024';

// a box in a frame facing s along d: x along a from the centre a, z towards the front (d + s * z)
function fb(k, a, d, s, x0, x1, z0, z1, y0, y1, c, opt) {
  k.box(a + Math.min(x0, x1), a + Math.max(x0, x1), Math.min(d + s * z0, d + s * z1), Math.max(d + s * z0, d + s * z1), y0, y1, c, opt);
}

// ---------- cafe ----------
// an espresso machine on a counter top at h, its group heads facing s: steel body with coloured side panels, two group
// heads with portafilters, steam wands, a drip tray, gauges, cups warming on top
export function espresso(k, a, d, h, s = 1, accent = '#b3262b') {
  fb(k, a, d, s, -0.38, 0.38, -0.26, 0.16, h, h + 0.44, STEEL, { layer: 'metal', noAO: true });
  for (const x of [-0.4, 0.38]) fb(k, a, d, s, x, x + 0.02, -0.25, 0.15, h + 0.02, h + 0.42, accent, { noAO: true, pat: 10 });
  fb(k, a, d, s, -0.36, 0.36, 0.16, 0.3, h, h + 0.035, '#3a3d42', { layer: 'metal', noAO: true });
  fb(k, a, d, s, -0.38, 0.38, 0.12, 0.17, h + 0.3, h + 0.44, '#2a2b2e', { noAO: true });
  for (const x of [-0.17, 0.17]) {
    const [ga, gd] = [a + x, d + s * 0.2];
    k.cyl(ga, gd, 0.042, h + 0.2, h + 0.3, CHROME, { seg: 10, layer: 'metal', noAO: true });
    k.cyl(ga, gd, 0.036, h + 0.17, h + 0.2, '#2a2b2e', { seg: 10, noAO: true });
    k.tube([ga, gd + s * 0.03, h + 0.185], [ga, gd + s * 0.19, h + 0.19], 0.012, BLACK, { seg: 6, caps: true });
    k.lathe(ga, gd, [[0.022, h + 0.035], [0.028, h + 0.09]], '#f4f0e6', { seg: 8, top: false });
  }
  for (const x of [-0.33, 0.33]) k.tube([a + x, d + s * 0.18, h + 0.3], [a + x * 1.05, d + s * 0.24, h + 0.1], 0.006, CHROME, { seg: 4, layer: 'metal' });
  for (const x of [-0.08, 0.08]) k.decal('disc', 0, a + x, d + s * 0.172, h + 0.37, 0.05, 0.05, [0, s, 0], [0, 0, 1], { layer: 'glowTex', tint: '#f4f0e6', k: 0.8 });
  for (let i = 0; i < 6; i++) k.lathe(a - 0.25 + i * 0.1, d - s * 0.05, [[0.025, h + 0.44], [0.032, h + 0.5]], '#f4f0e6', { seg: 8, top: false });
}
// a coffee grinder: base, a dial, a smoked hopper of beans
export function grinder(k, a, d, h, s = 1) {
  fb(k, a, d, s, -0.09, 0.09, -0.12, 0.1, h, h + 0.34, '#2a2b2e', { noAO: true });
  fb(k, a, d, s, -0.06, 0.06, 0.1, 0.16, h, h + 0.02, '#3a3d42', { noAO: true });
  k.lathe(a, d - s * 0.01, [[0.05, h + 0.34], [0.09, h + 0.5], [0.095, h + 0.54]], '#4a3020', { seg: 10, layer: 'glass' });
  k.lathe(a, d - s * 0.01, [[0.045, h + 0.34], [0.08, h + 0.46]], '#3a2216', { seg: 8 });
}
// pastries for a lit case: croissants, muffins, slices of cake, cookies on a tray from a0 to a1 at d, y
function pastries(k, a0, a1, d, y, dep) {
  for (let a = a0 + 0.07; a < a1 - 0.07; a += 0.14) for (let z = -dep / 2 + 0.07; z < dep / 2 - 0.05; z += 0.14) {
    const t = Math.floor(k.rnd() * 4), x = a + k.r(-0.01, 0.01), q = d + z;
    if (t === 0) k.tube([x - 0.05, q, y + 0.025], [x + 0.05, q + 0.01, y + 0.025], 0.026, '#d9953f', { seg: 6, caps: true, r1: 0.02 });
    else if (t === 1) { k.lathe(x, q, [[0.03, y], [0.036, y + 0.04], [0.045, y + 0.05], [0.03, y + 0.075], [0.0, y + 0.08]], k.pick(['#6a3a1e', '#c98a4a', '#3a2216']), { seg: 8 }); }
    else if (t === 2) { k.box(x - 0.045, x + 0.045, q - 0.03, q + 0.03, y, y + 0.07, '#f2e6d0', { noAO: true }); k.box(x - 0.045, x + 0.045, q - 0.03, q + 0.03, y + 0.07, y + 0.085, k.pick(['#5a2a1a', '#f4a6b8', '#ffffff']), { noAO: true }); }
    else k.cyl(x, q, 0.04, y, y + 0.012, '#c98a4a', { seg: 8, noAO: true });
  }
}
// a lit pastry case standing in a counter run from a0 to a1, its customer side at d0 (front faces -d): body, two
// trays of pastries behind sloped glass, a warm light strip
export function pastryCase(k, a0, a1, d0, d1, body = '#5a3c28') {
  k.colBox(a0, a1, d0, d1, 1.4);
  k.box(a0, a1, d0 + 0.04, d1, 0, 0.92, body, { pat: 22, noAO: true });
  k.box(a0 + 0.02, a1 - 0.02, d0 + 0.07, d1 - 0.02, 0, 0.1, '#1d1a17', { aoK: 0.9 });
  k.box(a0, a1, d0, d1, 0.92, 0.95, '#d9d2c4', { noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.08, d1 - 0.05, 0.95, 0.955, '#f4ecd8', { layer: 'glow', k: 0.5 });
  pastries(k, a0 + 0.03, a1 - 0.03, (d0 + d1) / 2 + 0.03, 0.955, d1 - d0 - 0.16);
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.15, d1 - 0.08, 1.15, 1.16, '#ffffff', { layer: 'glass', noAO: true });
  pastries(k, a0 + 0.03, a1 - 0.03, (d0 + d1) / 2 + 0.05, 1.16, d1 - d0 - 0.26);
  k.obox((a0 + a1) / 2, d0 + 0.08, 1.15, [1, 0, 0], [0, 0.42, 0.907], (a1 - a0) / 2 - 0.01, 0.22, 0.004, '#ffffff', { layer: 'glass' });
  k.box(a0 + 0.01, a1 - 0.01, d0 + 0.17, d1, 1.36, 1.4, body, { noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.2, d0 + 0.24, 1.355, 1.36, '#fff0d0', { layer: 'glow', k: 1.2 });
  for (const e of [a0, a1 - 0.012]) k.box(e, e + 0.012, d0 + 0.04, d1, 0.95, 1.4, '#ffffff', { layer: 'glass', noAO: true });
  k.light((a0 + a1) / 2, d0 - 0.2, 1.2, '#ffe2b3', 1.0, 2.0, 0);
}
// a menu board on the back wall: a black frame with the atlas menu (cell) lit from inside, centred on a at y
export function menuBoard(k, a, y, w, cell) {
  const back = k.u.ud - 0.12, h = w / 2.56;
  k.box(a - w / 2 - 0.05, a + w / 2 + 0.05, back - 0.05, back, y - h / 2 - 0.05, y + h / 2 + 0.05, BLACK, { noAO: true });
  k.decal(cell, 0, a, back - 0.052, y, w, h, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  k.wallTake('back', a - w / 2 - 0.1, a + w / 2 + 0.1);
  k.light(a, back - 0.8, y, '#fff2dd', 0.9 * w, 2.6, 0);
}

// ---------- pizzeria ----------
// a wood-fired dome oven against the back wall: tiled stand with a log store, a brick dome, its mouth glowing with
// the fire, a steel flue to the ceiling
export function domeOven(k, a, HC) {
  const back = k.u.ud - 0.12, dc = back - 0.95;
  k.colBox(a - 1.0, a + 1.0, back - 1.95, back, 1.9);
  k.box(a - 0.95, a + 0.95, back - 1.85, back, 0, 1.0, '#2e4a5e', { pat: 13, sc: 0.5 });
  k.box(a - 0.6, a + 0.6, back - 1.86, back - 1.4, 0.12, 0.8, '#1a1412', { noAO: true });
  for (let i = 0; i < 9; i++) { const x = a - 0.5 + (i % 5) * 0.24 + (i > 4 ? 0.12 : 0), y = 0.2 + (i > 4 ? 0.13 : 0) + (i > 7 ? 0.13 : 0); k.tube([x, back - 1.84, y], [x, back - 1.45, y], 0.06, '#7a5236', { seg: 6, caps: true }); }
  k.lathe(a, dc, [[0.9, 1.0], [0.89, 1.15], [0.8, 1.45], [0.6, 1.68], [0.3, 1.82], [0.0, 1.85]], '#a8553a', { seg: 18, pat: 6, sc: 0.7 });
  k.box(a - 0.48, a + 0.48, back - 1.9, back - 1.6, 1.0, 1.55, '#8a4430', { pat: 6, sc: 0.7, noAO: true });
  k.box(a - 0.25, a + 0.25, back - 1.902, back - 1.9, 1.06, 1.28, '#ff8a3a', { layer: 'glow', k: 2.0 });
  k.decal('disc', 0, a, back - 1.903, 1.28, 0.5, 0.5, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', tint: '#ff8a3a', k: 2.0 });
  k.box(a - 0.5, a + 0.5, back - 1.95, back - 1.88, 0.98, 1.04, '#2a2b2e', { noAO: true });
  k.cyl(a, dc + 0.2, 0.13, 1.8, HC, STEEL, { seg: 12, layer: 'metal', noAO: true });
  k.light(a, back - 2.4, 1.2, '#ff7a2a', 5, 4.2, 0);
}
// a heated glass case of whole pizzas on a counter top at h (customers at -d)
export function sliceWarmer(k, a0, a1, d, h) {
  k.box(a0, a1, d - 0.25, d + 0.25, h, h + 0.04, STEEL, { layer: 'metal', noAO: true });
  k.box(a0, a1, d - 0.25, d + 0.25, h + 0.42, h + 0.46, STEEL, { layer: 'metal', noAO: true });
  k.box(a0, a1, d - 0.25, d + 0.25, h + 0.04, h + 0.42, '#ffffff', { layer: 'glass', noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, d - 0.22, d + 0.22, h + 0.41, h + 0.42, '#ffcf8a', { layer: 'glow', k: 1.3 });
  for (const y of [h + 0.04, h + 0.22]) {
    if (y > h + 0.1) k.box(a0 + 0.02, a1 - 0.02, d - 0.23, d + 0.23, y - 0.005, y, CHROME, { layer: 'metal', noAO: true });
    for (let x = a0 + 0.23; x < a1 - 0.2; x += 0.44) {
      k.cyl(x, d, 0.2, y, y + 0.018, '#d9a05b', { seg: 16, noAO: true });
      const top = k.pick(['#e2493a', '#f2c14e', '#c8401e']);
      k.cyl(x, d, 0.18, y + 0.018, y + 0.024, top, { seg: 16, noAO: true });
      for (let i = 0; i < 7; i++) { const t = k.r(0, 6.28), r = k.r(0.03, 0.15); k.cyl(x + Math.cos(t) * r, d + Math.sin(t) * r, 0.016, y + 0.024, y + 0.03, k.pick(['#8a1f1a', '#3a6a2a', '#f6efe2', '#2a2a2a']), { seg: 6, noAO: true }); }
    }
  }
  k.light((a0 + a1) / 2, d - 0.4, h + 0.3, '#ffcf8a', 0.8, 1.8, 0);
}

// ---------- barber ----------
// a barber chair facing s (towards the mirror): chrome pump base and column, padded seat, arms on chrome stands, a
// reclining back with a headrest, a footrest
export function barberChair(k, a, d, s = 1, col = '#7a1f2c') {
  k.colBox(a - 0.34, a + 0.34, d - 0.4, d + 0.4, 1.2);
  k.lathe(a, d, [[0.3, 0], [0.29, 0.03], [0.12, 0.06], [0.1, 0.12]], CHROME, { seg: 16, layer: 'metal' });
  k.cyl(a, d, 0.06, 0.12, 0.42, CHROME, { seg: 10, layer: 'metal', noAO: true });
  fb(k, a, d, s, -0.25, 0.25, -0.24, 0.24, 0.42, 0.56, col, { pat: 17, noAO: true });
  k.tube([a - 0.25, d + s * 0.24, 0.5], [a + 0.25, d + s * 0.24, 0.5], 0.06, col, { seg: 8, pat: 17 });
  for (const x of [-0.3, 0.3]) {
    fb(k, a, d, s, x - 0.045, x + 0.045, -0.2, 0.2, 0.68, 0.73, col, { pat: 17, noAO: true });
    k.tube([a + x, d + s * 0.12, 0.56], [a + x, d + s * 0.12, 0.68], 0.01, CHROME, { seg: 5, layer: 'metal' });
    k.tube([a + x, d - s * 0.15, 0.56], [a + x, d - s * 0.15, 0.68], 0.01, CHROME, { seg: 5, layer: 'metal' });
  }
  k.obox(a, d - s * 0.27, 0.88, [1, 0, 0], [0, -s * 0.24, 0.97], 0.24, 0.32, 0.06, col, { pat: 17 });
  k.obox(a, d - s * 0.36, 1.27, [1, 0, 0], [0, -s * 0.24, 0.97], 0.12, 0.07, 0.05, col, { pat: 17, k: 0.9 });
  k.tube([a, d - s * 0.33, 1.19], [a, d - s * 0.35, 1.22], 0.012, CHROME, { seg: 5, layer: 'metal' });
  k.tube([a, d + s * 0.24, 0.45], [a, d + s * 0.4, 0.18], 0.015, CHROME, { seg: 5, layer: 'metal' });
  fb(k, a, d, s, -0.18, 0.18, 0.36, 0.5, 0.15, 0.18, CHROME, { layer: 'metal', noAO: true });
  if (k.seat) k.seat(a, d - s * 0.06, 0.56, 0, s, 'barber', { stand: 0.78 });
}
// a barber's station against the back wall at a: mirror with a lit top, a counter with drawers, clippers, a spray
// bottle, a jar of blue disinfectant with combs, a hair dryer
export function barberStation(k, a, w = 1.5) {
  const back = k.u.ud - 0.12;
  k.box(a - w / 2, a + w / 2, back - 0.04, back - 0.025, 1.0, 2.35, MIRROR, { pat: 23, noAO: true });
  k.box(a - w / 2 - 0.04, a + w / 2 + 0.04, back - 0.025, back, 0.96, 2.39, '#1d1d1f', { noAO: true });
  k.box(a - w / 2 + 0.05, a + w / 2 - 0.05, back - 0.1, back - 0.04, 2.4, 2.47, '#fff4e0', { layer: 'glow', k: 1.2 });
  k.colBox(a - w / 2, a + w / 2, back - 0.5, back, 0.92);
  k.box(a - w / 2, a + w / 2, back - 0.48, back - 0.04, 0.1, 0.86, '#2e3d4f', { noAO: true });
  for (let i = 0; i < 3; i++) k.box(a - w / 2 + 0.05 + i * (w - 0.1) / 3, a - w / 2 + (i + 1) * (w - 0.1) / 3, back - 0.485, back - 0.48, 0.5, 0.82, '#3a4c60', { noAO: true });
  k.box(a - w / 2 - 0.02, a + w / 2 + 0.02, back - 0.5, back - 0.04, 0.86, 0.9, '#e8e8e8', { noAO: true, pat: 12 });
  k.box(a - 0.5, a - 0.38, back - 0.3, back - 0.24, 0.9, 0.93, BLACK, { noAO: true });
  k.lathe(a - 0.25, back - 0.25, [[0.03, 0.9], [0.032, 1.05], [0.012, 1.08], [0.01, 1.13]], '#e8f4ff', { seg: 8, pat: 10 });
  k.lathe(a + 0.05, back - 0.22, [[0.05, 0.9], [0.052, 1.08]], '#2a8adf', { seg: 10, layer: 'glass', top: false });
  k.cyl(a + 0.05, back - 0.22, 0.045, 0.9, 1.04, '#2a8adf', { seg: 10, layer: 'glow', k: 0.5, noAO: true });
  for (let i = 0; i < 3; i++) k.box(a + 0.03 + i * 0.015, a + 0.04 + i * 0.015, back - 0.24, back - 0.2, 1.0, 1.14, BLACK, { noAO: true });
  k.tube([a + 0.35, back - 0.25, 0.95], [a + 0.5, back - 0.25, 0.95], 0.04, '#2a2b2e', { seg: 8, caps: true });
  k.tube([a + 0.43, back - 0.25, 0.9], [a + 0.43, back - 0.25, 0.95], 0.018, '#2a2b2e', { seg: 6 });
  k.light(a, back - 0.6, 2.3, '#fff4e0', 2.2, 3.2, 0.3);
  k.wallTake('back', a - w / 2 - 0.05, a + w / 2 + 0.05);
}
// a barber pole: a glass tube of red, white and blue bands between chrome caps, lit, on a wall bracket
export function barberPole(k, a, d) {
  k.cyl(a, d, 0.085, 1.22, 1.3, CHROME, { seg: 12, layer: 'metal', noAO: true });
  k.cyl(a, d, 0.085, 2.14, 2.24, CHROME, { seg: 12, layer: 'metal', noAO: true });
  k.lathe(a, d, [[0.095, 2.24], [0.06, 2.32], [0.0, 2.34]], CHROME, { seg: 12, layer: 'metal' });
  const C = ['#e8302f', '#ffffff', '#1f5fae', '#ffffff'];
  for (let i = 0; i < 14; i++) k.cyl(a, d, 0.07, 1.3 + i * 0.06, 1.36 + i * 0.06, C[i % 4], { seg: 12, layer: 'glow', k: 0.85, noAO: true });
  k.lathe(a, d, [[0.08, 1.3], [0.08, 2.14]], '#ffffff', { seg: 12, layer: 'glass', top: false });
  k.light(a, d + 0.3, 1.7, '#ffe8e8', 0.6, 1.8, 0);
}

// ---------- laundromat ----------
// a front-loading washer (or a dryer) facing s: enamel cabinet, control strip with a lit display, a round door
// (chrome ring, glass, the drum behind), a detergent drawer
export function washer(k, a, d, y0, s = -1, dryer = false) {
  const H = dryer ? 0.85 : 0.88, body = dryer ? '#e4e8eb' : '#f4f6f7';
  fb(k, a, d, s, -0.33, 0.33, -0.32, 0.32, y0, y0 + H, body, { pat: 10, noAO: y0 > 0 });
  fb(k, a, d, s, -0.33, 0.33, 0.32, 0.325, y0 + H - 0.14, y0 + H - 0.01, '#d5dade', { noAO: true });
  fb(k, a, d, s, 0.08, 0.2, 0.32, 0.327, y0 + H - 0.1, y0 + H - 0.05, '#0b1a2a', { noAO: true });
  fb(k, a, d, s, 0.09, 0.19, 0.327, 0.328, y0 + H - 0.095, y0 + H - 0.055, dryer ? '#ff9a3d' : '#7ee0ff', { layer: 'glow', k: 1.1, noAO: true });
  if (!dryer) fb(k, a, d, s, -0.3, -0.08, 0.32, 0.33, y0 + H - 0.12, y0 + H - 0.04, '#e9edf0', { noAO: true });
  const cy = y0 + (H - 0.14) / 2 + 0.02, f = d + s * 0.32;
  k.tube([a, f, cy], [a, f + s * 0.03, cy], 0.24, CHROME, { seg: 18, caps: true, layer: 'metal' });
  k.tube([a, f + s * 0.03, cy], [a, f + s * 0.032, cy], 0.19, '#2a2c30', { seg: 18, caps: true });
  k.tube([a, f + s * 0.033, cy], [a, f + s * 0.045, cy], 0.185, '#ffffff', { seg: 18, caps: true, layer: 'glass' });
  fb(k, a, d, s, 0.2, 0.24, 0.35, 0.37, cy - 0.06, cy + 0.06, '#9aa0a8', { noAO: true });
}
// a laundry cart: chrome frame on casters, a wire basket, a hanging rail
export function laundryCart(k, a, d) {
  for (const [x, z] of [[-0.3, -0.22], [0.3, -0.22], [-0.3, 0.22], [0.3, 0.22]]) {
    k.cyl(a + x, d + z, 0.03, 0, 0.06, BLACK, { seg: 6, noAO: true });
    k.tube([a + x, d + z, 0.06], [a + x, d + z, 1.6], 0.012, CHROME, { seg: 5, layer: 'metal' });
  }
  for (const y of [0.35, 0.8]) for (const z of [-0.22, 0.22]) k.tube([a - 0.3, d + z, y], [a + 0.3, d + z, y], 0.007, CHROME, { seg: 4, layer: 'metal' });
  for (const y of [0.35, 0.8]) for (const x of [-0.3, 0.3]) k.tube([a + x, d - 0.22, y], [a + x, d + 0.22, y], 0.007, CHROME, { seg: 4, layer: 'metal' });
  k.box(a - 0.29, a + 0.29, d - 0.21, d + 0.21, 0.35, 0.36, '#b9bdc2', { layer: 'metal', noAO: true });
  k.box(a - 0.25, a + 0.25, d - 0.18, d + 0.18, 0.36, 0.55, k.pick(['#81b29a', '#f2c14e', '#a8c5d8', '#ffffff']), { noAO: true, pat: 16 });
  k.tube([a - 0.3, d, 1.6], [a + 0.3, d, 1.6], 0.012, CHROME, { seg: 5, layer: 'metal' });
  k.shadowRect(a - 0.3, a + 0.3, d - 0.22, d + 0.22, 0.12, 0.2);
}
// a vending machine facing f (local [da, dd]): cabinet, a glass front of products on spiral shelves, a lit side panel
// with the keypad
export function vending(k, a, d, f, col = '#c8281e') {
  const ua = Math.abs(f[0]) > 0.5, hw = 0.45, hd = 0.4;
  const ea = ua ? hd : hw, ed = ua ? hw : hd;
  k.colBox(a - ea, a + ea, d - ed, d + ed, 1.9);
  k.box(a - ea, a + ea, d - ed, d + ed, 0, 1.85, col, { aoK: 0.9, pat: 10 });
  const fa = a + f[0] * hd, fd = d + f[1] * hd, R = [f[1], -f[0]];
  const at = (r, o) => [fa + R[0] * r + f[0] * o, fd + R[1] * r + f[1] * o];
  for (let row = 0; row < 5; row++) for (let i = 0; i < 5; i++) {
    const [x, z] = at(-0.36 + i * 0.13 + 0.06, -0.06), pi = Math.floor(k.rnd() * 48);
    k.decal('product', pi, x, z, 0.62 + row * 0.22, 0.09, 0.12, [f[0], f[1], 0]);
  }
  const g0 = at(-0.42, 0.005), g1 = at(0.18, 0.015);
  k.box(Math.min(g0[0], g1[0]), Math.max(g0[0], g1[0]), Math.min(g0[1], g1[1]), Math.max(g0[1], g1[1]), 0.5, 1.75, '#ffffff', { layer: 'glass', noAO: true });
  const b0 = at(-0.42, -0.1), b1 = at(0.18, -0.09);
  k.box(Math.min(b0[0], b1[0]), Math.max(b0[0], b1[0]), Math.min(b0[1], b1[1]), Math.max(b0[1], b1[1]), 0.5, 1.75, '#f4faff', { layer: 'glow', k: 0.55 });
  const [px, pz] = at(0.31, 0.003);
  k.decal('white', 0, px, pz, 1.3, 0.16, 0.6, [f[0], f[1], 0], [0, 0, 1], { layer: 'glowTex', tint: '#ffe8c8', k: 0.9 });
  const [sx, sz] = at(0.31, 0.004);
  k.decal('white', 0, sx, sz, 1.2, 0.08, 0.1, [f[0], f[1], 0], [0, 0, 1], { tint: '#2a2b2e' });
  const [tx, tz] = at(-0.12, 0.004);
  k.decal('white', 0, tx, tz, 0.3, 0.5, 0.14, [f[0], f[1], 0], [0, 0, 1], { tint: '#1d1d1f' });
  k.light(fa + f[0] * 0.5, fd + f[1] * 0.5, 1.2, '#eaf4ff', 0.9, 2.2, 0);
}

// ---------- gym ----------
// a treadmill, the runner facing s: deck and belt, motor hood, uprights, side rails, a console with a lit screen
export function treadmill(k, a, d, s = -1) {
  k.colBox(a - 0.42, a + 0.42, d - 0.95, d + 0.95, 1.4);
  fb(k, a, d, s, -0.4, 0.4, -0.9, 0.7, 0, 0.18, '#2a2b2e', { aoK: 0.9 });
  fb(k, a, d, s, -0.27, 0.27, -0.88, 0.62, 0.18, 0.2, '#141416', { noAO: true });
  fb(k, a, d, s, -0.4, 0.4, 0.62, 0.92, 0, 0.3, '#3a3c40', { noAO: true });
  for (const x of [-0.36, 0.36]) {
    k.tube([a + x, d + s * 0.8, 0.28], [a + x, d + s * 0.62, 1.25], 0.03, '#5a5e64', { seg: 6, layer: 'metal' });
    k.tube([a + x, d + s * 0.66, 1.05], [a + x, d + s * 0.1, 1.0], 0.018, '#5a5e64', { seg: 6, layer: 'metal' });
  }
  k.obox(a, d + s * 0.62, 1.32, [1, 0, 0], [0, s * 0.5, 0.866], 0.36, 0.13, 0.04, '#2a2b2e');
  k.decal('white', 0, a, d + s * 0.62 - s * 0.041 * 0.866, 1.32 + 0.041 * 0.5, 0.42, 0.18, [0, -s * 0.866, 0.5], [0, s * 0.5, 0.866], { layer: 'glowTex', tint: '#3dd6ff', k: 0.75 });
}
// a flat bench with an upright rack, a loaded barbell on its hooks
export function benchPress(k, a, d, s = 1) {
  k.colBox(a - 0.8, a + 0.8, d - 0.7, d + 0.7, 1.4);
  fb(k, a, d, s, -0.14, 0.14, -0.6, 0.6, 0.38, 0.46, '#1d1d1f', { pat: 17, noAO: true });
  fb(k, a, d, s, -0.05, 0.05, -0.55, 0.55, 0.0, 0.38, '#3a3c40', { noAO: true });
  for (const z of [-0.5, 0.5]) fb(k, a, d, s, -0.25, 0.25, z - 0.03, z + 0.03, 0, 0.04, '#3a3c40');
  for (const x of [-0.5, 0.5]) {
    fb(k, a, d, s, x - 0.035, x + 0.035, -0.62, -0.55, 0, 1.25, '#2a2b2e');
    fb(k, a, d, s, x - 0.035, x + 0.035, -0.75, -0.42, 0, 0.04, '#2a2b2e');
  }
  const bz = d - s * 0.5;
  k.tube([a - 1.0, bz, 1.12], [a + 1.0, bz, 1.12], 0.014, CHROME, { seg: 6, layer: 'metal' });
  for (const sx of [-1, 1]) for (const [o, r] of [[0.66, 0.225], [0.72, 0.17]]) k.tube([a + sx * o, bz, 1.12], [a + sx * (o + 0.045), bz, 1.12], r, BLACK, { seg: 14, caps: true });
}
// a two-tier dumbbell rack along a facing s, pairs of hex dumbbells growing heavier along it
export function dumbbellRack(k, a0, a1, d, s = -1) {
  k.colBox(a0, a1, Math.min(d, d - s * 0.6), Math.max(d, d - s * 0.6), 0.9);
  for (const x of [a0 + 0.05, (a0 + a1) / 2, a1 - 0.05]) {
    k.box(x - 0.03, x + 0.03, Math.min(d, d - s * 0.6), Math.max(d, d - s * 0.6), 0, 0.04, '#2a2b2e');
    k.tube([x, d - s * 0.12, 0.04], [x, d - s * 0.12, 0.42], 0.025, '#2a2b2e', { seg: 6 });
    k.tube([x, d - s * 0.45, 0.04], [x, d - s * 0.45, 0.78], 0.025, '#2a2b2e', { seg: 6 });
  }
  for (const [z, y] of [[0.12, 0.42], [0.45, 0.78]]) {
    k.box(a0, a1, Math.min(d - s * (z - 0.1), d - s * (z + 0.1)), Math.max(d - s * (z - 0.1), d - s * (z + 0.1)), y - 0.03, y, '#3a3c40', { noAO: true });
    let x = a0 + 0.12, wgt = z < 0.3 ? 1 : 0.6;
    while (x < a1 - 0.12) {
      const r = 0.045 + wgt * 0.03;
      for (const off of [-0.06, 0.06]) {
        const zz = d - s * (z + off);
        k.tube([x - 0.11, zz, y + r], [x - 0.05, zz, y + r], r, BLACK, { seg: 6, caps: true });
        k.tube([x + 0.05, zz, y + r], [x + 0.11, zz, y + r], r, BLACK, { seg: 6, caps: true });
        k.tube([x - 0.05, zz, y + r], [x + 0.05, zz, y + r], 0.016, CHROME, { seg: 5, layer: 'metal' });
      }
      x += 0.3; wgt = Math.min(1.4, wgt + 0.12);
    }
  }
}
// a power rack: four uprights, crossbars, a barbell on the hooks, plates on storage pegs
export function powerRack(k, a, d) {
  k.colBox(a - 0.7, a + 0.7, d - 0.65, d + 0.65, 2.3);
  for (const [x, z] of [[-0.6, -0.55], [0.6, -0.55], [-0.6, 0.55], [0.6, 0.55]]) k.box(a + x - 0.04, a + x + 0.04, d + z - 0.04, d + z + 0.04, 0, 2.25, '#2a2b2e', { noAO: true });
  for (const z of [-0.55, 0.55]) k.box(a - 0.64, a + 0.64, d + z - 0.03, d + z + 0.03, 2.2, 2.26, '#2a2b2e', { noAO: true });
  for (const x of [-0.6, 0.6]) k.box(a + x - 0.03, a + x + 0.03, d - 0.58, d + 0.58, 2.2, 2.26, '#2a2b2e', { noAO: true });
  k.box(a - 0.7, a + 0.7, d - 0.65, d + 0.65, 0, 0.03, '#3a2a1e', { pat: 2 });
  k.tube([a - 1.05, d - 0.5, 1.4], [a + 1.05, d - 0.5, 1.4], 0.014, CHROME, { seg: 6, layer: 'metal' });
  for (const sx of [-1, 1]) k.tube([a + sx * 0.75, d - 0.5, 1.4], [a + sx * 0.8, d - 0.5, 1.4], 0.225, '#b3262b', { seg: 14, caps: true });
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) k.tube([a + sx * (0.64 + i * 0.045), d + 0.55, 0.3], [a + sx * (0.68 + i * 0.045), d + 0.55, 0.3], 0.225 - i * 0.04, BLACK, { seg: 14, caps: true });
}
// kettlebells in a row along a on the floor
export function kettlebells(k, a0, a1, d) {
  for (let x = a0 + 0.12, i = 0; x < a1 - 0.1; x += 0.26, i++) {
    const r = 0.07 + Math.min(i, 6) * 0.008;
    k.lathe(x, d, [[r * 0.6, 0], [r, r * 0.6], [r * 0.95, r * 1.3], [r * 0.5, r * 1.75], [0, r * 1.8]], i % 3 === 2 ? '#b3262b' : BLACK, { seg: 10 });
    k.tube([x - r * 0.6, d, r * 1.7], [x - r * 0.5, d, r * 2.6], 0.012, BLACK, { seg: 5 });
    k.tube([x + r * 0.6, d, r * 1.7], [x + r * 0.5, d, r * 2.6], 0.012, BLACK, { seg: 5 });
    k.tube([x - r * 0.5, d, r * 2.6], [x + r * 0.5, d, r * 2.6], 0.012, BLACK, { seg: 5 });
  }
}
// exercise mats laid out on the floor, a few rolled up in a corner
export function mats(k, a, d, n = 3) {
  for (let i = 0; i < n; i++) k.box(a - 0.3 + i * 0.75, a + 0.3 + i * 0.75, d - 0.9, d + 0.9, 0.0, 0.012, k.pick(['#5a7a9a', '#7a5a8a', '#4f7a5a', '#a85a48']), { noAO: true });
}

// ---------- tattoo ----------
// a tattoo station: an adjustable black bench, a rolling stool, a tray of inks on a stand, an articulated lamp
export function tattooStation(k, a, d, s = 1) {
  k.colBox(a - 0.4, a + 0.4, d - 1.0, d + 1.0, 0.9);
  fb(k, a, d, s, -0.2, 0.2, -0.85, 0.85, 0, 0.06, '#2a2b2e');
  fb(k, a, d, s, -0.05, 0.05, -0.5, 0.5, 0.06, 0.55, '#3a3c40', { noAO: true });
  fb(k, a, d, s, -0.3, 0.3, -0.95, 0.35, 0.55, 0.66, BLACK, { pat: 17, noAO: true });
  k.obox(a, d + s * 0.62, 0.78, [1, 0, 0], [0, s * 0.85, 0.53], 0.3, 0.3, 0.055, BLACK, { pat: 17 });
  const sz = d - s * 0.4, sa = a + 0.75;
  k.lathe(sa, sz, [[0.22, 0.03], [0.04, 0.06]], '#2a2b2e', { seg: 5 });
  for (let i = 0; i < 5; i++) { const t = (i / 5) * 6.283; k.cyl(sa + Math.cos(t) * 0.22, sz + Math.sin(t) * 0.22, 0.025, 0, 0.04, BLACK, { seg: 6, noAO: true }); }
  k.cyl(sa, sz, 0.025, 0.06, 0.5, CHROME, { seg: 6, layer: 'metal', noAO: true });
  k.cyl(sa, sz, 0.18, 0.5, 0.58, BLACK, { seg: 14, pat: 17 });
  // the artist's rolling stool (facing the bench), and the bench's edge on the other side
  if (k.seat) { k.seat(sa, sz, 0.58, -1, 0, 'stool', { stand: 0.5 }); k.seat(a - 0.14, d - s * 0.3, 0.66, -1, 0, 'stool', { stand: 0.5 }); }
  const ta = a - 0.7, tz = d + s * 0.2;
  k.lathe(ta, tz, [[0.2, 0.0], [0.04, 0.04]], '#2a2b2e', { seg: 5 });
  k.cyl(ta, tz, 0.018, 0.04, 0.9, CHROME, { seg: 6, layer: 'metal', noAO: true });
  k.box(ta - 0.22, ta + 0.22, tz - 0.16, tz + 0.16, 0.9, 0.92, CHROME, { layer: 'metal', noAO: true });
  for (let i = 0; i < 8; i++) k.cyl(ta - 0.16 + (i % 4) * 0.1, tz - 0.08 + Math.floor(i / 4) * 0.12, 0.018, 0.92, 0.98, k.pick(['#1d1d1f', '#c8281e', '#1f5fae', '#2f8a3a', '#f2c14e', '#7a3dbf']), { seg: 6, noAO: true });
  const la = a - 0.45, lz = d - s * 0.9;
  k.lathe(la, lz, [[0.18, 0], [0.03, 0.04]], '#2a2b2e', { seg: 12 });
  k.tube([la, lz, 0.04], [la, lz, 1.5], 0.016, '#2a2b2e', { seg: 6 });
  k.tube([la, lz, 1.5], [a - 0.1, d - s * 0.25, 1.75], 0.014, '#2a2b2e', { seg: 6 });
  k.lathe(a - 0.05, d - s * 0.15, [[0.0, 1.62], [0.13, 1.64], [0.07, 1.74], [0.0, 1.75]], '#2a2b2e', { seg: 12 });
  k.cyl(a - 0.05, d - s * 0.15, 0.11, 1.615, 1.625, '#fff8ec', { seg: 12, layer: 'glow', bot: true, k: 1.4, noAO: true });
  k.light(a - 0.05, d - s * 0.15, 1.55, '#fff8ec', 2.4, 3.0, 2.5);
}

// ---------- bar ----------
// a pool table along d: turned legs, a wooden frame with diamond-inlaid rails, green cushions and felt, six pockets,
// balls racked and scattered, two cues lying on it
export function poolTable(k, a, d) {
  const W = 0.75, L = 1.3, h = 0.8;
  k.colBox(a - W - 0.08, a + W + 0.08, d - L - 0.08, d + L + 0.08, h);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.lathe(a + x * (W - 0.12), d + z * (L - 0.15), [[0.07, 0], [0.09, 0.05], [0.06, 0.2], [0.08, 0.45], [0.07, 0.62]], '#3a2418', { seg: 10 });
  k.box(a - W, a + W, d - L, d + L, 0.6, h - 0.045, '#4a2c1c', { pat: 2, noAO: true });
  k.box(a - W + 0.12, a + W - 0.12, d - L + 0.12, d + L - 0.12, h - 0.045, h - 0.04, '#1f6b3a', { noAO: true, pat: 16, sc: 0.5 });
  for (const s of [-1, 1]) {
    k.box(a - W, a + W, Math.min(d + s * (L - 0.06), d + s * L), Math.max(d + s * (L - 0.06), d + s * L), h - 0.045, h + 0.02, '#4a2c1c', { noAO: true, pat: 2 });
    k.box(Math.min(a + s * (W - 0.06), a + s * W), Math.max(a + s * (W - 0.06), a + s * W), d - L, d + L, h - 0.045, h + 0.02, '#4a2c1c', { noAO: true, pat: 2 });
    k.box(Math.min(a + s * (W - 0.06), a + s * (W - 0.12)), Math.max(a + s * (W - 0.06), a + s * (W - 0.12)), d - L + 0.12, d + L - 0.12, h - 0.045, h - 0.005, '#17552c', { noAO: true });
    k.box(a - W + 0.12, a + W - 0.12, Math.min(d + s * (L - 0.06), d + s * (L - 0.12)), Math.max(d + s * (L - 0.06), d + s * (L - 0.12)), h - 0.045, h - 0.005, '#17552c', { noAO: true });
  }
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]) k.cyl(a + x * (W - 0.1), d + z * (L - 0.1), 0.055, h - 0.044, h - 0.038, BLACK, { seg: 10, noAO: true });
  const BALL = ['#f2c14e', '#1f5fae', '#c8281e', '#7a3dbf', '#ff7a1a', '#2f8a3a', '#7a1f2c', BLACK];
  for (let i = 0; i < 10; i++) {
    const row = i < 1 ? 0 : i < 3 ? 1 : i < 6 ? 2 : 3, j = i - [0, 1, 3, 6][row];
    const bx = a + (j - row / 2) * 0.058, bz = d + L * 0.5 + row * 0.05;
    k.lathe(bx, bz, [[0.0, h - 0.04], [0.02, h - 0.032], [0.028, h - 0.012], [0.02, h + 0.008], [0.0, h + 0.016]], BALL[i % 8], { seg: 8, pat: 10 });
  }
  k.lathe(a + 0.2, d - L * 0.45, [[0.0, h - 0.04], [0.02, h - 0.032], [0.028, h - 0.012], [0.02, h + 0.008], [0.0, h + 0.016]], '#f6f4ee', { seg: 8, pat: 10 });
  k.tube([a - 0.45, d - 0.8, h - 0.01], [a + 0.1, d + 0.55, h - 0.005], 0.012, '#c9a46a', { seg: 5, r1: 0.007 });
}
// a billiard lamp over a pool table along d: a long hood on two chains, three green shades lit underneath
export function billiardLamp(k, a, d, y, HC) {
  for (const z of [-0.55, 0.55]) k.tube([a, d + z, y + 0.12], [a, d + z, HC], 0.006, '#9a8a6a', { seg: 4 });
  k.box(a - 0.05, a + 0.05, d - 0.7, d + 0.7, y + 0.1, y + 0.14, '#3a2418', { noAO: true });
  for (const z of [-0.5, 0, 0.5]) {
    k.lathe(a, d + z, [[0.2, y], [0.19, y + 0.02], [0.08, y + 0.1], [0.03, y + 0.12]], '#1f4a2e', { seg: 14, top: false });
    k.cyl(a, d + z, 0.17, y + 0.005, y + 0.012, '#ffe7b0', { seg: 14, layer: 'glow', bot: true, k: 1.2, noAO: true });
  }
  k.light(a, d, y - 0.1, '#ffe2a0', 8, 3.4, 3);
}
// cues in a wall rack (along a side wall at s, pos d)
export function cueRack(k, s, d) {
  const aw = s * (k.u.uw / 2 - 0.12);
  k.box(aw, aw - s * 0.04, d - 0.35, d + 0.35, 1.45, 1.55, '#3a2418', { noAO: true });
  k.box(aw, aw - s * 0.06, d - 0.35, d + 0.35, 0.25, 0.32, '#3a2418', { noAO: true });
  for (let i = 0; i < 6; i++) k.tube([aw - s * 0.04, d - 0.28 + i * 0.11, 0.3], [aw - s * 0.03, d - 0.28 + i * 0.11, 1.62], 0.012, '#c9a46a', { seg: 5, r1: 0.007 });
  k.wallTake(s > 0 ? 'right' : 'left', d - 0.4, d + 0.4);
}

// ---------- diner / bank ----------
// a cake stand with a glass dome over a pie, on a counter top at h
export function pieDome(k, a, d, h) {
  k.lathe(a, d, [[0.08, h], [0.03, h + 0.02], [0.025, h + 0.1], [0.16, h + 0.11], [0.16, h + 0.12]], '#e8e8e4', { seg: 14, pat: 10 });
  k.cyl(a, d, 0.13, h + 0.12, h + 0.16, '#d9a05b', { seg: 14, noAO: true });
  k.cyl(a, d, 0.12, h + 0.16, h + 0.165, k.pick(['#8a1f2c', '#f2c14e', '#6a3a1e']), { seg: 14, noAO: true });
  k.lathe(a, d, [[0.17, h + 0.12], [0.17, h + 0.3], [0.12, h + 0.36], [0.02, h + 0.38], [0.02, h + 0.42]], '#ffffff', { seg: 14, layer: 'glass' });
}
// a drip coffee warmer with two glass pots on lit plates, on a counter top at h
export function coffeeWarmer(k, a, d, h) {
  k.box(a - 0.22, a + 0.22, d - 0.15, d + 0.15, h, h + 0.04, '#2a2b2e', { noAO: true });
  k.box(a - 0.22, a + 0.22, d + 0.05, d + 0.15, h + 0.04, h + 0.42, '#2a2b2e', { noAO: true });
  k.box(a - 0.22, a + 0.22, d - 0.15, d + 0.15, h + 0.42, h + 0.46, '#2a2b2e', { noAO: true });
  for (const x of [-0.1, 0.1]) {
    k.cyl(a + x, d - 0.04, 0.07, h + 0.04, h + 0.045, '#ff4a2a', { seg: 10, layer: 'glow', k: 0.8, noAO: true });
    k.lathe(a + x, d - 0.04, [[0.05, h + 0.045], [0.07, h + 0.09], [0.065, h + 0.15], [0.035, h + 0.2]], '#ffffff', { seg: 10, layer: 'glass', top: false });
    k.lathe(a + x, d - 0.04, [[0.048, h + 0.046], [0.066, h + 0.09], [0.06, h + 0.12]], '#2a1408', { seg: 10 });
    k.cyl(a + x, d - 0.04, 0.04, h + 0.2, h + 0.22, BLACK, { seg: 10, noAO: true });
  }
}
// a ticket kiosk (take a number) facing f: a slim pedestal with a lit screen and a slot
export function ticketKiosk(k, a, d, f) {
  k.colBox(a - 0.22, a + 0.22, d - 0.22, d + 0.22, 1.4);
  k.box(a - 0.2, a + 0.2, d - 0.2, d + 0.2, 0, 0.05, '#2a2b2e');
  k.box(a - 0.12, a + 0.12, d - 0.1, d + 0.1, 0.05, 1.05, '#d9dde3', { noAO: true, layer: 'metal' });
  k.obox(a, d, 1.22, [Math.abs(f[1]), Math.abs(f[0]), 0], [-f[0] * 0.34, -f[1] * 0.34, 0.94], 0.2, 0.18, 0.05, '#e8e8e8');
  k.decal('white', 0, a + f[0] * 0.052 * 0.94, d + f[1] * 0.052 * 0.94, 1.22 + 0.052 * 0.34, 0.3, 0.24, [f[0] * 0.94, f[1] * 0.94, 0.34], [-f[0] * 0.34, -f[1] * 0.34, 0.94], { layer: 'glowTex', tint: '#7ec8ff', k: 0.85 });
  k.decal('white', 0, a + f[0] * 0.105, d + f[1] * 0.105, 0.95, 0.2, 0.05, [f[0], f[1], 0], [0, 0, 1], { tint: '#1f5fae' });
}
// a row of linked waiting seats on a steel beam along a, the sitters facing s along d
export function seatRow(k, a0, a1, d, s = -1, col = '#2e3d5e') {
  const n = Math.max(2, Math.floor((a1 - a0) / 0.55)), sp = (a1 - a0) / n;
  k.tube([a0, d, 0.36], [a1, d, 0.36], 0.025, '#9aa0a8', { seg: 6, layer: 'metal' });
  for (const x of [a0 + 0.1, a1 - 0.1]) { k.tube([x, d - 0.2, 0], [x, d, 0.36], 0.02, '#9aa0a8', { seg: 5, layer: 'metal' }); k.tube([x, d + 0.2, 0], [x, d, 0.36], 0.02, '#9aa0a8', { seg: 5, layer: 'metal' }); }
  for (let i = 0; i < n; i++) {
    const x = a0 + sp * (i + 0.5);
    k.box(x - 0.24, x + 0.24, d - 0.22, d + 0.22, 0.38, 0.45, col, { pat: 16, noAO: true });
    k.obox(x, d - s * 0.24, 0.66, [1, 0, 0], [0, -s * 0.2, 0.98], 0.24, 0.2, 0.025, col, { pat: 16 });
    if (k.seat) k.seat(x, d - s * 0.03, 0.45, 0, s, 'chair', { stand: 0.6 });
  }
  k.shadowRect(a0, a1, d - 0.22, d + 0.22, 0.14, 0.25);
}
// glass shelves of small products on a wall (s side wall, from d0 to d1): barbers' pomades, tattoo aftercare
export function productShelf(k, s, d0, d1, y0, n = 3) {
  const aw = s * (k.u.uw / 2 - 0.12);
  for (let i = 0; i < n; i++) {
    const y = y0 + i * 0.32;
    k.box(aw, aw - s * 0.22, d0, d1, y, y + 0.012, '#e8f4f8', { layer: 'glass', noAO: true });
    for (const d of [d0 + 0.05, d1 - 0.05]) k.box(aw, aw - s * 0.2, d - 0.008, d + 0.008, y - 0.03, y, CHROME, { layer: 'metal', noAO: true });
    for (let d = d0 + 0.06; d < d1 - 0.06; d += 0.075) { const pi = 16 + Math.floor(k.rnd() * 16); k.lathe(aw - s * 0.1, d, [[0.028, y + 0.012], [0.03, y + 0.1], [0.018, y + 0.12]], PRODUCT_BG[pi] || '#888888', { seg: 8, pat: 10 }); }
  }
  k.wallTake(s > 0 ? 'right' : 'left', d0, d1);
}
// a pizza on a raised chrome stand on a table top at h
export function pizzaOnStand(k, a, d, h) {
  k.lathe(a, d, [[0.07, h], [0.05, h + 0.01], [0.015, h + 0.02], [0.015, h + 0.11], [0.2, h + 0.12], [0.205, h + 0.13]], CHROME, { seg: 14, layer: 'metal' });
  k.cyl(a, d, 0.19, h + 0.13, h + 0.148, '#d9a05b', { seg: 16, noAO: true });
  k.cyl(a, d, 0.17, h + 0.148, h + 0.154, k.pick(['#e2493a', '#f2c14e', '#c8401e']), { seg: 16, noAO: true });
  for (let i = 0; i < 8; i++) { const t = k.r(0, 6.28), r = k.r(0.03, 0.14); k.cyl(a + Math.cos(t) * r, d + Math.sin(t) * r, 0.016, h + 0.154, h + 0.16, k.pick(['#8a1f1a', '#3a6a2a', '#f6efe2', '#2a2a2a']), { seg: 6, noAO: true }); }
  k.tube([a - 0.17, d + 0.02, h + 0.157], [a, d, h + 0.157], 0.003, '#c9b9a0', { seg: 3 });
}
// a jukebox against a side wall (s: +1 right wall, -1 left wall) at d: an enamel cabinet with an arched top, a lit
// bubble arch, the album in the window, the title strips under glass, a chrome grille, coloured light tubes
export function jukebox(k, s, d, col = '#7a2f6a') {
  const aw = s * (k.u.uw / 2 - 0.12), f = -s, A = (x) => aw + f * x;
  const B = (x0, x1, d0, d1, y0, y1, c, opt) => k.box(Math.min(A(x0), A(x1)), Math.max(A(x0), A(x1)), d0, d1, y0, y1, c, opt);
  k.colBox(Math.min(A(0), A(0.62)), Math.max(A(0), A(0.62)), d - 0.42, d + 0.42, 1.6);
  B(0.02, 0.58, d - 0.4, d + 0.4, 0, 1.15, col, { pat: 10, aoK: 0.9 });
  k.tube([A(0.03), d, 1.15], [A(0.57), d, 1.15], 0.4, col, { seg: 18, caps: true, pat: 10 });
  k.decal('disc', 0, A(0.574), d, 1.15, 0.78, 0.78, [f, 0, 0], [0, 0, 1], { layer: 'glowTex', tint: '#ffb35c', k: 1.4 });
  k.decal('disc', 0, A(0.578), d, 1.15, 0.6, 0.6, [f, 0, 0], [0, 0, 1], { tint: '#3a1a2e' });
  k.decal('record', Math.floor(k.rnd() * 6), A(0.582), d, 1.27, 0.24, 0.24, [f, 0, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  k.decal('white', 0, A(0.582), d, 0.93, 0.56, 0.3, [f, 0, 0], [0, 0, 1], { layer: 'glowTex', tint: '#ffd9a0', k: 1.0 });
  for (let i = 0; i < 4; i++) k.decal('white', 0, A(0.588), d, 0.83 + i * 0.065, 0.46, 0.022, [f, 0, 0], [0, 0, 1], { tint: '#7a3a1a' });
  B(0.58, 0.6, d - 0.26, d + 0.26, 0.18, 0.62, CHROME, { layer: 'metal', noAO: true });
  for (let i = 0; i < 7; i++) B(0.6, 0.605, d - 0.23, d + 0.23, 0.22 + i * 0.055, 0.24 + i * 0.055, '#2a2b2e', { noAO: true });
  for (const [z, c] of [[-0.37, '#ff7ad9'], [0.37, '#7ad9ff']]) k.tube([A(0.6), d + z, 0.06], [A(0.6), d + z, 1.12], 0.028, c, { seg: 8, layer: 'glow', k: 1.2 });
  k.light(A(1.0), d, 1.0, '#ff9ae0', 2.5, 3.2, 0);
  k.wallTake(s > 0 ? 'right' : 'left', d - 0.45, d + 0.45);
}
// a backwash unit against the back wall at a: a cabinet with a tilted black basin and a mixer tap, a reclining chair
// in front of it, the sitter facing away from the wall
export function shampooSink(k, a, col = '#1d1d1f') {
  const back = k.u.ud - 0.12;
  k.colBox(a - 0.38, a + 0.38, back - 1.8, back, 1.0);
  k.box(a - 0.36, a + 0.36, back - 0.55, back, 0, 0.8, '#e8e8e4', { pat: 10, aoK: 0.9 });
  k.lathe(a, back - 0.36, [[0.1, 0.8], [0.22, 0.84], [0.26, 0.95], [0.24, 0.955], [0.2, 0.88], [0.07, 0.84], [0, 0.835]], BLACK, { seg: 16, pat: 10 });
  k.tube([a, back - 0.06, 0.8], [a, back - 0.06, 1.12], 0.014, CHROME, { seg: 6, layer: 'metal' });
  k.tube([a, back - 0.06, 1.12], [a, back - 0.2, 1.08], 0.012, CHROME, { seg: 6, layer: 'metal' });
  k.box(a - 0.05, a + 0.05, back - 0.08, back - 0.04, 0.98, 1.02, CHROME, { layer: 'metal', noAO: true });
  k.box(a - 0.12, a + 0.12, back - 1.45, back - 0.95, 0, 0.36, '#2a2b2e', { aoK: 0.8 });
  k.box(a - 0.26, a + 0.26, back - 1.5, back - 0.88, 0.36, 0.5, col, { pat: 17, noAO: true });
  k.obox(a, back - 0.68, 0.66, [1, 0, 0], [0, 0.77, 0.64], 0.25, 0.3, 0.05, col, { pat: 17 });
  k.obox(a, back - 1.66, 0.38, [1, 0, 0], [0, -0.82, -0.57], 0.22, 0.2, 0.04, col, { pat: 17 });
  for (const x of [-0.3, 0.3]) k.box(a + x - 0.04, a + x + 0.04, back - 1.4, back - 0.95, 0.5, 0.62, col, { pat: 17, noAO: true });
}
// a bank of steel lockers on a side wall (s) from d0 to d1: two tiers of doors with vents, handles and number plates
export function lockers(k, s, d0, d1, col = '#5a6a7a') {
  const aw = s * (k.u.uw / 2 - 0.12), f = -s, A = (x) => aw + f * x;
  const B = (x0, x1, q0, q1, y0, y1, c, opt) => k.box(Math.min(A(x0), A(x1)), Math.max(A(x0), A(x1)), q0, q1, y0, y1, c, opt);
  k.colBox(Math.min(A(0), A(0.5)), Math.max(A(0), A(0.5)), d0, d1, 1.9);
  B(0, 0.48, d0, d1, 0, 0.12, '#2a2b2e', { aoK: 0.9 });
  B(0, 0.48, d0, d1, 0.12, 1.86, col, { noAO: true });
  B(0, 0.5, d0 - 0.01, d1 + 0.01, 1.86, 1.9, col, { noAO: true, k: 0.9 });
  const n = Math.max(1, Math.round((d1 - d0) / 0.38)), w = (d1 - d0) / n;
  for (let i = 0; i < n; i++) for (const [y0, y1] of [[0.14, 0.98], [1.0, 1.84]]) {
    const q0 = d0 + i * w + 0.008, q1 = d0 + (i + 1) * w - 0.008;
    B(0.48, 0.484, q0, q1, y0, y1, col, { noAO: true, k: 1.08 });
    for (let v = 0; v < 4; v++) B(0.484, 0.487, q0 + 0.06, q1 - 0.06, y1 - 0.09 - v * 0.03, y1 - 0.08 - v * 0.03, '#2a2b2e', { noAO: true });
    B(0.484, 0.5, q1 - 0.07, q1 - 0.045, (y0 + y1) / 2 - 0.06, (y0 + y1) / 2 + 0.06, CHROME, { layer: 'metal', noAO: true });
    B(0.484, 0.488, q0 + 0.05, q0 + 0.13, y1 - 0.27, y1 - 0.21, '#f4f0e0', { noAO: true });
  }
  k.wallTake(s > 0 ? 'right' : 'left', d0, d1);
}
// a double-sided island of barber stations along a from a0 to a1 at d: a black spine with mirrors on both faces under a
// lit cap, a counter with tools on each side (n stations a side)
export function barberIsland(k, a0, a1, d, n) {
  k.colBox(a0, a1, d - 0.52, d + 0.52, 1.0);
  k.box(a0, a1, d - 0.06, d + 0.06, 0, 2.4, '#1d1d1f', { aoK: 0.8 });
  k.box(a0 - 0.02, a1 + 0.02, d - 0.12, d + 0.12, 2.4, 2.5, '#1d1d1f', { noAO: true });
  k.box(a0 + 0.04, a1 - 0.04, d - 0.125, d + 0.125, 2.385, 2.4, '#fff4e0', { layer: 'glow', k: 1.0 });
  const w = (a1 - a0) / n;
  for (const s of [-1, 1]) {
    const q = (z0, z1) => [Math.min(d + s * z0, d + s * z1), Math.max(d + s * z0, d + s * z1)];
    k.box(a0, a1, ...q(0.06, 0.5), 0.1, 0.86, '#2e3d4f', { noAO: true });
    k.box(a0, a1, ...q(0.07, 0.48), 0.0, 0.1, '#14181e', { noAO: true });
    k.box(a0 - 0.02, a1 + 0.02, ...q(0.06, 0.52), 0.86, 0.9, '#e8e8e8', { pat: 12, noAO: true });
    for (let i = 0; i < n; i++) {
      const a = a0 + w * (i + 0.5);
      k.box(a - 0.66, a + 0.66, ...q(0.06, 0.068), 1.0, 2.3, MIRROR, { pat: 23, noAO: true });
      k.box(a - 0.7, a + 0.7, ...q(0.06, 0.064), 0.97, 2.33, '#1d1d1f', { noAO: true });
      k.lathe(a - 0.3, d + s * 0.3, [[0.03, 0.9], [0.032, 1.05], [0.012, 1.08], [0.01, 1.13]], '#e8f4ff', { seg: 8, pat: 10 });
      k.lathe(a, d + s * 0.28, [[0.05, 0.9], [0.052, 1.08]], '#2a8adf', { seg: 10, layer: 'glass', top: false });
      k.cyl(a, d + s * 0.28, 0.045, 0.9, 1.04, '#2a8adf', { seg: 10, layer: 'glow', k: 0.5, noAO: true });
      k.box(a + 0.3, a + 0.42, d + s * 0.26, d + s * 0.32, 0.9, 0.93, BLACK, { noAO: true });
      k.light(a, d + s * 0.8, 2.3, '#fff4e0', 1.6, 3.0, 0.3);
    }
  }
}
// a cabinet against the back wall at a (w wide): open shelves of rolled and folded towels over a UV steriliser with a
// glass door and a violet glow
export function towelCabinet(k, a, w = 0.9) {
  const back = k.u.ud - 0.12;
  k.colBox(a - w / 2, a + w / 2, back - 0.46, back, 2.0);
  k.box(a - w / 2, a + w / 2, back - 0.45, back, 0, 0.08, '#14181e', { aoK: 0.9 });
  k.box(a - w / 2, a + w / 2, back - 0.45, back, 0.08, 1.0, '#e8e8e8', { noAO: true, pat: 10 });
  k.box(a - w / 2 + 0.05, a + w / 2 - 0.05, back - 0.452, back - 0.45, 0.2, 0.9, '#9a5aff', { layer: 'glow', k: 0.55 });
  k.box(a - w / 2 + 0.04, a + w / 2 - 0.04, back - 0.46, back - 0.452, 0.18, 0.92, '#ffffff', { layer: 'glass', noAO: true });
  for (const x of [-w / 2, w / 2 - 0.03]) k.box(a + x, a + x + 0.03, back - 0.45, back, 1.0, 2.0, '#e8e8e8', { noAO: true });
  k.box(a - w / 2, a + w / 2, back - 0.45, back, 1.97, 2.0, '#e8e8e8', { noAO: true });
  for (const y of [1.0, 1.33, 1.66]) {
    k.box(a - w / 2 + 0.03, a + w / 2 - 0.03, back - 0.44, back, y, y + 0.025, '#e8e8e8', { noAO: true });
    const c = k.pick(['#f4f4f2', '#2e3d4f', '#f4f4f2', '#c8281e']);
    for (let x = -w / 2 + 0.1; x < w / 2 - 0.08; x += 0.13) for (let j = 0; j < 2; j++) k.tube([a + x, back - 0.42, y + 0.07 + j * 0.12], [a + x, back - 0.12, y + 0.07 + j * 0.12], 0.058, c, { seg: 8, caps: true, pat: 16 });
  }
  k.wallTake('back', a - w / 2, a + w / 2);
}
// a stationary bike, the rider facing s along d: a curved frame, a flywheel under a guard, a padded saddle on its post,
// handlebars and a small console
export function exerciseBike(k, a, d, s = -1) {
  k.colBox(a - 0.3, a + 0.3, d - 0.6, d + 0.6, 1.2);
  for (const z of [-0.5, 0.5]) k.box(a - 0.28, a + 0.28, d + s * z - 0.04, d + s * z + 0.04, 0, 0.06, '#2a2b2e', { aoK: 0.6 });
  k.tube([a, d - s * 0.45, 0.06], [a, d - s * 0.12, 0.62], 0.035, '#2a2b2e', { seg: 8 });
  k.tube([a, d - s * 0.05, 0.06], [a, d + s * 0.32, 1.02], 0.04, '#2a2b2e', { seg: 8 });
  k.tube([a - 0.03, d + s * 0.18, 0.42], [a + 0.03, d + s * 0.18, 0.42], 0.24, '#3a3c40', { seg: 16, caps: true });
  k.tube([a - 0.04, d + s * 0.18, 0.42], [a + 0.04, d + s * 0.18, 0.42], 0.1, '#c8281e', { seg: 12, caps: true });
  k.tube([a, d - s * 0.12, 0.62], [a, d - s * 0.14, 0.82], 0.022, '#c9ccd0', { seg: 6, layer: 'metal' });
  k.obox(a, d - s * 0.16, 0.86, [1, 0, 0], [0, 0, 1], 0.09, 0.03, 0.13, '#1d1d1f', { pat: 17 });
  k.tube([a - 0.24, d + s * 0.38, 1.05], [a + 0.24, d + s * 0.38, 1.05], 0.016, '#2a2b2e', { seg: 6 });
  for (const x of [-0.24, 0.24]) k.tube([a + x, d + s * 0.38, 1.05], [a + x, d + s * 0.2, 1.08], 0.016, '#2a2b2e', { seg: 6 });
  k.obox(a, d + s * 0.36, 1.14, [1, 0, 0], [0, s * 0.5, 0.866], 0.1, 0.06, 0.02, '#1d1d1f');
  k.decal('white', 0, a, d + s * 0.36 - s * 0.021 * 0.866, 1.14 + 0.021 * 0.5, 0.15, 0.08, [0, -s * 0.866, 0.5], [0, s * 0.5, 0.866], { layer: 'glowTex', tint: '#3dd6ff', k: 0.7 });
}
// a heavy punching bag on a chain from the ceiling at (a, d)
export function punchingBag(k, a, d, HC, col = '#c8281e') {
  k.colBox(a - 0.22, a + 0.22, d - 0.22, d + 0.22, 1.8);
  k.lathe(a, d, [[0.0, 0.62], [0.16, 0.64], [0.18, 0.7], [0.18, 1.62], [0.16, 1.68], [0.0, 1.7]], col, { seg: 16, pat: 17 });
  for (const y of [0.9, 1.4]) k.cyl(a, d, 0.183, y, y + 0.04, '#1d1d1f', { seg: 16, noAO: true });
  for (let i = 0; i < 4; i++) { const t = i * Math.PI / 2 + 0.4; k.tube([a + Math.cos(t) * 0.14, d + Math.sin(t) * 0.14, 1.69], [a, d, 1.95], 0.005, '#9a9ea4', { seg: 3 }); }
  k.tube([a, d, 1.95], [a, d, HC], 0.012, '#9a9ea4', { seg: 5, layer: 'metal' });
  k.shadowDisc(a, d, 0.2, 0.15, 0.25);
}
// a cable tower against a side wall (s), pos d: two uprights, a pulley carriage, a weight stack behind a guard, a
// pull-up bar across the top
export function cableTower(k, s, d) {
  const aw = s * (k.u.uw / 2 - 0.12), f = -s, A = (x) => aw + f * x;
  const B = (x0, x1, q0, q1, y0, y1, c, opt) => k.box(Math.min(A(x0), A(x1)), Math.max(A(x0), A(x1)), q0, q1, y0, y1, c, opt);
  k.colBox(Math.min(A(0), A(0.75)), Math.max(A(0), A(0.75)), d - 0.5, d + 0.5, 2.3);
  B(0.05, 0.75, d - 0.5, d + 0.5, 0, 0.05, '#2a2b2e', { aoK: 0.8 });
  for (const z of [-0.42, 0.42]) B(0.3, 0.38, d + z - 0.04, d + z + 0.04, 0.05, 2.25, '#2a2b2e', { noAO: true });
  B(0.3, 0.38, d - 0.46, d + 0.46, 2.18, 2.25, '#2a2b2e', { noAO: true });
  for (let i = 0; i < 14; i++) B(0.1, 0.26, d - 0.12, d + 0.12, 0.08 + i * 0.045, 0.118 + i * 0.045, i < 3 ? '#c8281e' : '#1d1d1f', { noAO: true });
  B(0.08, 0.28, d - 0.15, d + 0.15, 0.06, 1.0, '#ffffff', { layer: 'glass', noAO: true });
  k.tube([A(0.18), d, 0.75], [A(0.18), d, 2.1], 0.012, '#c9ccd0', { seg: 5, layer: 'metal' });
  k.tube([A(0.34), d - 0.42, 1.5], [A(0.62), d - 0.42, 1.45], 0.008, '#1d1d1f', { seg: 4 });
  k.tube([A(0.6), d - 0.5, 1.45], [A(0.6), d - 0.34, 1.45], 0.016, '#c9ccd0', { seg: 6, layer: 'metal' });
  k.tube([A(0.55), d - 0.5, 2.22], [A(0.55), d + 0.5, 2.22], 0.018, '#c9ccd0', { seg: 6, layer: 'metal' });
  k.wallTake(s > 0 ? 'right' : 'left', d - 0.55, d + 0.55);
}
// a display stand for retail products: a round pedestal with three glass tiers of bottles and jars
export function displayStand(k, a, d) {
  k.colBox(a - 0.35, a + 0.35, d - 0.35, d + 0.35, 1.3);
  k.lathe(a, d, [[0.34, 0], [0.33, 0.05], [0.08, 0.08], [0.06, 1.3]], '#1d1d1f', { seg: 16 });
  for (const [y, r] of [[0.5, 0.32], [0.85, 0.26], [1.18, 0.2]]) {
    k.cyl(a, d, r, y, y + 0.012, '#e8f4f8', { seg: 16, layer: 'glass', noAO: true });
    const n = Math.round(r * 22);
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2, pi = 16 + Math.floor(k.rnd() * 16); k.lathe(a + Math.cos(t) * (r - 0.06), d + Math.sin(t) * (r - 0.06), [[0.025, y + 0.012], [0.027, y + 0.09], [0.015, y + 0.11]], PRODUCT_BG[pi] || '#888888', { seg: 8, pat: 10 }); }
  }
}

// ---------- an empty shop to let ----------
// What the last tenant left and the fit-out crew brought: taped cardboard boxes stacked in the back corner on the far
// side from the door and a short row along that wall, flattened cartons leaning on the back wall, a stepladder under
// the bare wires of a removed light, a drop cloth with a paint bucket and a roller tray, filler patches on the door-side
// wall, the shadows and screw holes of the shelving that hung on the far wall, the outline of the old counter on the
// floor, a broom in a corner, post piled up inside the door. Every collision box keeps clear of the others.
const KRAFT = ['#b08a5a', '#a8804e', '#c09a68', '#9a7448', '#b8956a'];
// a carton w long (along yaw from +a) by dd deep by h high standing at y0; open: no tape, the dark inside showing (the
// caller adds the flaps)
function carton(k, a, d, y0, w, dd, h, yaw, col, label, open = false) {
  const c = Math.cos(yaw), s = Math.sin(yaw), U = [c, s, 0], V = [0, 0, 1];
  k.obox(a, d, y0 + h / 2, U, V, w / 2, h / 2, dd / 2, col, { pat: 2, sc: 2.5 });
  if (open) { k.obox(a, d, y0 + h + 0.001, U, V, w / 2 - 0.012, 0.001, dd / 2 - 0.012, '#2e2418'); return; }
  // the tape along the top seam and down both ends
  k.obox(a, d, y0 + h + 0.0015, U, V, w / 2 + 0.002, 0.0015, 0.026, '#7d6040');
  for (const e of [-1, 1]) k.obox(a + c * e * (w / 2 + 0.0015), d + s * e * (w / 2 + 0.0015), y0 + h - 0.06, U, V, 0.0015, 0.06, 0.026, '#7d6040');
  // a shipping label on the long face that looks towards -d at yaw 0 (the room side of a stack on the back wall)
  if (label) k.obox(a + s * (dd / 2 + 0.002), d - c * (dd / 2 + 0.002), y0 + h * 0.62, U, V, 0.07, 0.05, 0.0015, '#f2efe8');
}
export function vacantRoom(k, u, back, HC) {
  const W2 = u.uw / 2, D = u.ud, dA = u.doorA;
  const sg = dA > 0 ? -1 : 1, wF = sg * (W2 - 0.12), X = (x) => wF - sg * x, xMax = u.uw - 0.24;
  const span = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
  const sideF = sg > 0 ? 'right' : 'left', sideD = sg > 0 ? 'left' : 'right';
  // the stack in the back corner: 2 x 2 columns of 1-3 cartons, nudged and turned a little
  let top = 0;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const n = 1 + Math.floor(k.rnd() * 3) - (i + j === 2 ? 1 : 0);
    let y = 0;
    for (let q = 0; q < Math.max(1, n); q++) {
      const w = k.r(0.5, 0.58), dd = k.r(0.4, 0.48), h = k.r(0.34, 0.44);
      carton(k, X(0.2 + w / 2 + i * 0.64 + k.r(-0.02, 0.02)), back - 0.2 - dd / 2 - j * 0.54 + k.r(-0.02, 0.02), y, w, dd, h, k.r(-0.08, 0.08) * (q ? 1 : 0.4), k.pick(KRAFT), j === 1 && k.rnd() < 0.6);
      y += h;
    }
    top = Math.max(top, y);
  }
  k.colBox(...span(0.15, 1.5), back - 1.3, back - 0.12, Math.min(top, 1.4));
  k.shadowRect(...span(0.15, 1.5), back - 1.3, back - 0.12, 0.2, 0.4);
  k.wallTake('back', ...span(0.0, 1.55)); k.wallTake(sideF, back - 1.35, back);
  // a short row along the far wall half way in, one carton open with its flaps up
  const rd = Math.max(2.6, D * 0.48);
  for (let i = 0; i < 2; i++) {
    const w = 0.56, dd = 0.44, h = k.r(0.36, 0.42), d = rd - 0.33 + i * 0.66, a = X(0.18 + dd / 2);
    carton(k, a, d, 0, w, dd, h, i === 1 ? Math.PI / 2 : Math.PI / 2 + k.r(-0.06, 0.06), k.pick(KRAFT), false, i === 1);
    // the flaps of the opened one, folded back out over its long sides
    if (i === 1) for (const e of [-1, 1]) k.obox(a + e * (dd / 2 + 0.066), d, h + 0.088, [e * 0.6, 0, 0.8], [0, 1, 0], 0.11, w / 2 - 0.01, 0.003, '#a07a4c', { pat: 2, sc: 2.5 });
  }
  k.colBox(...span(0.12, 0.7), rd - 0.66, rd + 0.66, 0.45);
  k.wallTake(sideF, rd - 0.7, rd + 0.7);
  // flattened cartons leaning on the back wall (wide rooms)
  if (u.uw >= 6.5) {
    const t = 0.2, ct = Math.cos(t), st = Math.sin(t);
    for (let i = 0; i < 3; i++) {
      const w = k.r(0.8, 1.0), h = k.r(0.6, 0.78), x = 1.95 + i * 0.42;
      k.obox(X(x + w / 2), back - 0.04 - (h / 2) * st - i * 0.018, (h / 2) * ct, [1, 0, 0], [0, st, ct], w / 2, h / 2, 0.005, k.pick(KRAFT), { pat: 2, sc: 2.5 });
    }
    k.colBox(...span(1.9, 3.85), back - 0.26, back - 0.12, 0.8);
    k.wallTake('back', ...span(1.9, 3.85));
  }
  // the stepladder under the bare wires of a removed light, a paint can on its top
  const la = X(Math.min(u.uw * 0.5, xMax - 2.4)), ld = Math.max(3.0, D * 0.42);
  const AL = '#b9bdc2';
  for (const e of [-1, 1]) {
    k.tube([la + e * 0.23, ld - 0.34, 0], [la + e * 0.19, ld - 0.02, 1.22], 0.018, AL, { seg: 6, layer: 'metal' });
    k.tube([la + e * 0.23, ld + 0.36, 0], [la + e * 0.19, ld + 0.03, 1.18], 0.016, AL, { seg: 6, layer: 'metal' });
    k.cyl(la + e * 0.23, ld - 0.34, 0.024, 0, 0.03, '#2a2b2e', { seg: 6, noAO: true });
    k.cyl(la + e * 0.23, ld + 0.36, 0.022, 0, 0.03, '#2a2b2e', { seg: 6, noAO: true });
  }
  for (const [y, z] of [[0.3, -0.27], [0.6, -0.19], [0.9, -0.11]]) k.box(la - 0.21, la + 0.21, ld + z - 0.05, ld + z + 0.05, y - 0.02, y, AL, { layer: 'metal', noAO: true });
  k.box(la - 0.2, la + 0.2, ld - 0.12, ld + 0.12, 1.2, 1.23, '#3a3c40', { noAO: true });
  for (const e of [-1, 1]) k.tube([la + e * 0.21, ld - 0.08, 0.62], [la + e * 0.21, ld + 0.24, 0.62], 0.006, '#2a2b2e', { seg: 4 });   // the spreader bars
  k.lathe(la + 0.06, ld, [[0.085, 1.23], [0.085, 1.35], [0.0, 1.355]], '#e9e6df', { seg: 12, layer: 'metal' });
  k.box(la + 0.06 - 0.05, la + 0.06 + 0.05, ld - 0.086, ld - 0.084, 1.26, 1.33, '#c8452e', { noAO: true });
  k.colBox(la - 0.26, la + 0.26, ld - 0.38, ld + 0.4, 1.25);
  k.shadowRect(la - 0.25, la + 0.25, ld - 0.36, ld + 0.38, 0.12, 0.25);
  k.cyl(la, ld, 0.07, HC - 0.03, HC, '#f2f0ea', { seg: 10, noAO: true });   // the blanked-off box in the ceiling
  for (const [e, c] of [[-0.02, '#2a2b2e'], [0.02, '#8a5a2e'], [0.0, '#4a8a4a']]) k.tube([la + e, ld + e * 0.5, HC - 0.03], [la + e * 3, ld + 0.04 + e, HC - 0.34 - Math.abs(e) * 2], 0.005, c, { seg: 4 });
  // a drop cloth by the door-side wall with a paint bucket and a roller tray, filler patches on the wall above
  const cd0 = Math.max(3.4, D * 0.55), cx0 = xMax - 1.55;
  if (cd0 + 1.1 < back - 0.8) {
    k.box(...span(cx0, xMax - 0.05), cd0, cd0 + 1.05, 0.002, 0.008, '#e6e0d4', { pat: 16, sc: 0.6, noAO: true });
    for (let i = 0; i < 7; i++) { const a = X(k.r(cx0 + 0.1, xMax - 0.15)), d = k.r(cd0 + 0.08, cd0 + 0.97); k.cyl(a, d, k.r(0.012, 0.035), 0.008, 0.0095, k.pick(['#f4f2ec', '#c9d6dc', '#f4f2ec']), { seg: 7, noAO: true }); }
    const ba = X(xMax - 0.38), bd = cd0 + 0.32;
    k.lathe(ba, bd, [[0.135, 0.008], [0.15, 0.36], [0.158, 0.37], [0.158, 0.385], [0.0, 0.388]], '#f4f3ef', { seg: 16, col: true, ao: [0.15, 0.05, 0.35] });
    k.box(ba - 0.07, ba + 0.07, bd - 0.153, bd - 0.151, 0.14, 0.26, '#2e6aa8', { noAO: true });   // the brand label
    k.tube([ba - 0.155, bd, 0.33], [ba, bd + 0.02, 0.47], 0.004, '#2a2b2e', { seg: 4 });
    k.tube([ba, bd + 0.02, 0.47], [ba + 0.155, bd, 0.33], 0.004, '#2a2b2e', { seg: 4 });
    const ta = X(xMax - 0.95), td = cd0 + 0.62;
    k.box(ta - 0.18, ta + 0.18, td - 0.21, td + 0.21, 0.008, 0.06, '#8a8d92', { layer: 'metal' });
    k.box(ta - 0.15, ta + 0.15, td - 0.02, td + 0.18, 0.06, 0.063, '#efe8d8', { noAO: true });   // paint in the well
    k.tube([ta - 0.12, td - 0.1, 0.1], [ta + 0.12, td - 0.1, 0.1], 0.042, '#efe6d0', { seg: 10, caps: true });
    k.tube([ta + 0.12, td - 0.1, 0.1], [ta + 0.17, td - 0.1, 0.14], 0.006, '#c9ccd0', { seg: 4, layer: 'metal' });
    k.tube([ta + 0.17, td - 0.1, 0.14], [ta + 0.17, td - 0.42, 0.2], 0.014, '#1d1d1f', { seg: 6, caps: true });
    k.colBox(...span(xMax - 1.2, xMax - 0.7), td - 0.25, td + 0.25, 0.15);
    const wa = sg > 0 ? -W2 + 0.12 : W2 - 0.12, f = sg > 0 ? 1 : -1;
    for (let i = 0; i < 4; i++) { const d = k.r(cd0 - 0.2, cd0 + 1.4), y = k.r(0.7, 2.1), w = k.r(0.12, 0.34), h = k.r(0.08, 0.26); k.box(wa, wa + f * 0.004, d - w / 2, d + w / 2, y - h / 2, y + h / 2, '#efebe4', { noAO: true }); }
    k.take(...span(cx0, xMax), cd0, cd0 + 1.05); k.wallTake(sideD, cd0 - 0.4, cd0 + 1.6);
    // the crew's tripod work light aimed at that wall (the power is on, the shop's own lights are out), its cable
    // running to a socket
    const wa2 = X(xMax - 2.05), wd = cd0 + 0.55, f2 = sg > 0 ? -1 : 1;   // f2: towards the door-side wall
    for (let i = 0; i < 3; i++) { const t = (i / 3) * Math.PI * 2 + 0.5; k.tube([wa2 + Math.cos(t) * 0.36, wd + Math.sin(t) * 0.36, 0.0], [wa2, wd, 0.55], 0.012, '#d8a21e', { seg: 5 }); }
    k.tube([wa2, wd, 0.5], [wa2, wd, 1.62], 0.016, '#2a2b2e', { seg: 6, layer: 'metal' });
    k.tube([wa2, wd - 0.26, 1.62], [wa2, wd + 0.26, 1.62], 0.014, '#2a2b2e', { seg: 6, layer: 'metal' });
    for (const e of [-0.2, 0.2]) {
      const n = [f2 * 0.94, 0, -0.34];
      k.obox(wa2 + f2 * 0.03, wd + e, 1.66, [0, 1, 0], [-n[2] * f2, 0, Math.abs(n[0])], 0.12, 0.09, 0.05, '#d8a21e');
      k.obox(wa2 + f2 * 0.082, wd + e, 1.645, [0, 1, 0], [-n[2] * f2, 0, Math.abs(n[0])], 0.1, 0.07, 0.002, '#fffaf0', { layer: 'glow', k: 1.6 });
    }
    k.light(wa2 + f2 * 1.15, wd, 1.5, '#f1f4ff', 8, 7.5, 0.3);   // (out towards the wall it lights, not on the stand)
    k.colBox(wa2 - 0.3, wa2 + 0.3, wd - 0.3, wd + 0.3, 1.7);
    k.tube([wa2, wd, 0.01], [X(xMax - 0.02), wd + 0.9, 0.01], 0.006, '#1d1d1f', { seg: 4 });
    k.tube([X(xMax - 0.02), wd + 0.9, 0.01], [X(xMax - 0.02), wd + 0.9, 0.3], 0.006, '#1d1d1f', { seg: 4 });
    k.box(...span(xMax - 0.012, xMax), wd + 0.84, wd + 0.96, 0.27, 0.39, '#f2f0ea', { noAO: true });
  }
  // where the shelving hung on the far wall: paler panels, screw holes in pairs
  const sw = sg > 0 ? W2 - 0.12 : -W2 + 0.12, sf = -sg;
  for (let i = 0; i < 3; i++) {
    const d0 = 1.7 + i * 1.25;
    if (d0 + 1.0 > rd - 0.8 && d0 < rd + 0.8) continue;
    if (d0 + 1.0 > back - 1.4) break;
    k.box(sw, sw + sf * 0.003, d0, d0 + 1.0, 0.25, 2.1, '#e2dfd8', { noAO: true });
    k.wallTake(sideF, d0, d0 + 1.0);
    for (const d of [d0 + 0.06, d0 + 0.94]) for (let y = 0.5; y < 2.05; y += 0.5) k.box(sw + sf * 0.003, sw + sf * 0.0045, d - 0.006, d + 0.006, y - 0.006, y + 0.006, '#3a3836', { noAO: true });
  }
  // the old counter's outline on the floor (a paler, cleaner patch, bolt holes at its corners)
  {
    const [o0, o1] = span(0.9, Math.min(3.5, xMax * 0.4)), q0 = 1.9, q1 = 2.55;
    k.box(o0, o1, q0, q1, 0.0, 0.003, '#a9a7a2', { pat: 8, noAO: true });
    for (const a of [o0 + 0.06, o1 - 0.06]) for (const d of [q0 + 0.06, q1 - 0.06]) k.cyl(a, d, 0.008, 0.003, 0.004, '#2a2a2a', { seg: 6, noAO: true });
  }
  // a broom against the wall in the back corner on the door side
  {
    const a0 = X(xMax - 0.1), a1 = X(xMax - 0.32), d = back - 0.45;
    k.tube([a1, d, 0.1], [a0, d + 0.02, 1.3], 0.012, '#8a6a42', { seg: 6 });
    k.obox(a1 - (a0 - a1) * 0.02, d, 0.05, [0, 1, 0], [-(a0 - a1) / Math.abs(a0 - a1) * 0.2, 0, 0.98], 0.15, 0.05, 0.03, '#2a2b2e');
    k.take(...span(xMax - 0.4, xMax), d - 0.2, d + 0.2); k.wallTake(sideD, d - 0.25, d + 0.25);
  }
  // post on the door mat inside the door
  for (let i = 0; i < 6; i++) {
    const a = dA + k.r(-0.55, 0.55), d = k.r(0.45, 0.95), t = k.r(-0.8, 0.8);
    k.obox(a, d, 0.036 + i * 0.0015, [Math.cos(t), Math.sin(t), 0], [0, 0, 1], k.r(0.09, 0.12), 0.0012, k.r(0.05, 0.07), k.pick(['#f4f2ec', '#f4f2ec', '#e8dcc0', '#dfe8f0']), { noAO: true });
  }
}
