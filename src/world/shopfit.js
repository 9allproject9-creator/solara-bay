// Shop fittings built with the interior kit (units.js Kit: a along the storefront, d inward, y up from the floor):
// shelving stocked with printed packs or bottles, glass-door coolers of cans and bottles, the lit cigarette wall behind
// a convenience-store counter, an ice-cream chest, the window counter with its stools, the microwave and hot-water
// corner, the counter with its POS, a hot-snack warmer, a self-service coffee machine, an ATM, a staff door.
// Products show their printed face (atlas 'product' cells) on a box of the pack's own colour, so rows read as real
// stock from any angle.
import { PRODUCT_BG } from './interiorart.js';

// pack sizes by product category (8 atlas cells each: 0-1 snacks and food, 2 household, 3 medicine, 4 drinks,
// 5 coffee and small electronics): [w min, w max, h min, h max]
const PACK = [[0.13, 0.2, 0.17, 0.27], [0.11, 0.18, 0.14, 0.24], [0.08, 0.14, 0.18, 0.3], [0.07, 0.12, 0.08, 0.16], [0.06, 0.08, 0.12, 0.2], [0.09, 0.15, 0.12, 0.22]];
// what is inside each drink (atlas cells 32-39): cola, lemon soda, orange juice, energy drink, iced tea, sparkling
// water, sikhye, milk
const LIQUID = ['#2a1208', '#dfeec0', '#ff8a1a', '#16161a', '#a85a18', '#d8ecf6', '#e8dcc0', '#f4f4ef'];
const CAPS = ['#d23b2c', '#2f8a3a', '#ff8a1a', '#1d1d1f', '#c98a1a', '#1f5fae', '#e8e2d6', '#1f5fae'];
// red in dark green or brown glass, white in pale green, rose in clear
const WINE_GLASS = ['#24422a', '#46161c', '#3a3620', '#a9bb84', '#d99a94'], WINE_FOIL = ['#7a1f2c', '#d9b25f', '#1d1d1f', '#e8e2d6', '#c8506a'];
// half width of each bottle / can along its shelf
const DR = { can: 0.033, pet: 0.0345, soju: 0.033, beer: 0.033, wine: 0.037, whisky: 0.042, gin: 0.042 };

// a floor-to-height collision block (things you walk into)
export function solid(k, a0, a1, d0, d1, h = 1.2) { k.colBox(a0, a1, d0, d1, h); }

// a box / decal placed by a row's own axes: p along the row, q across it (along 'a': p = a, q = d; along 'd' swapped);
// s = which way across the row its front faces
function rowBox(k, along, p0, p1, q0, q1, y0, y1, c, opt) {
  if (along === 'a') k.box(Math.min(p0, p1), Math.max(p0, p1), Math.min(q0, q1), Math.max(q0, q1), y0, y1, c, opt);
  else k.box(Math.min(q0, q1), Math.max(q0, q1), Math.min(p0, p1), Math.max(p0, p1), y0, y1, c, opt);
}
function rowDecal(k, along, cell, i, p, q, y, w, h, s, opt) {
  if (along === 'a') k.decal(cell, i, p, q, y, w, h, [0, s, 0], [0, 0, 1], opt);
  else k.decal(cell, i, q, p, y, w, h, [s, 0, 0], [0, 0, 1], opt);
}

// one shelf of packs from p0 to p1, the fronts at q = df: groups of 1-4 identical facings, a few gaps
export function packRow(k, along, p0, p1, df, s, y, hMax, depth, cats) {
  let p = p0 + 0.015;
  while (p < p1 - 0.06) {
    const cat = cats[Math.floor(k.rnd() * cats.length)], i = cat * 8 + Math.floor(k.rnd() * 8);
    const P = PACK[cat];
    let w = k.r(P[0], P[1]);
    const h = Math.min(hMax - 0.015, k.r(P[2], P[3]));
    if (h < 0.05) return;
    let n = Math.min(Math.floor((p1 - 0.01 - p + 0.004) / (w + 0.004)), 1 + Math.floor(k.rnd() * 4));
    if (n < 1) { w = p1 - 0.01 - p; n = 1; if (w < 0.05) return; }
    const gw = n * (w + 0.004) - 0.004;
    if (k.rnd() < 0.05) { p += gw + 0.012; continue; }   // sold out
    rowBox(k, along, p, p + gw, df, df - s * depth * k.r(0.7, 1), y, y + h, PRODUCT_BG[i] || '#888888', { noAO: true, k: 0.78 });
    for (let f = 0; f < n; f++) rowDecal(k, along, 'product', i, p + f * (w + 0.004) + w / 2, df + s * 0.0015, y + h / 2, w, h, s);
    p += gw + k.r(0.006, 0.02);
  }
}
const packFill = (k, cats) => (along, p0, p1, df, s, y, hMax, depth) => packRow(k, along, p0, p1, df, s, y, hMax, depth, cats);
// shelves of bottles instead of packs (types: drink types to pick from)
export const bottleFill = (k, types, back = 0) => (along, p0, p1, df, s, y, hMax) => drinkRow(k, along, p0, p1, df, s, y, hMax, types, back);

// the printed price labels clipped along a shelf edge
function strips(k, along, p0, p1, df, s, y) {
  for (let p = p0; p < p1 - 0.05; p += 0.9) {
    const w = Math.min(0.9, p1 - p);
    rowDecal(k, along, 'priceStrip', 0, p + w / 2, df, y, w, 0.042, s);
  }
}
// the shelves on one face of a shelving run (its spine / back at q = spine, its front at q = ef): a kick plate, boards
// with label lips and price strips (opt.lit: a warm LED under each), stock on every level
function shelfFace(k, along, p0, p1, spine, ef, s, h, fill, opt = {}) {
  // levels spread evenly up to the top (no bare spine above the last one)
  const nl = Math.max(2, Math.round((h - 0.12) / (opt.step || 0.37))), st = (h - 0.12) / nl, lv = [];
  for (let i = 0; i < nl; i++) lv.push(0.12 + i * st);
  rowBox(k, along, p0, p1, ef, ef - s * 0.05, 0, 0.12, '#3a3c40', { noAO: true });
  for (let li = 0; li < lv.length; li++) {
    const y = lv[li], ny = li + 1 < lv.length ? lv[li + 1] : h;
    if (li > 0) {
      rowBox(k, along, p0, p1, spine, ef, y - 0.016, y, opt.board || '#d7d9dc', { noAO: true });
      rowBox(k, along, p0, p1, ef, ef + s * 0.012, y - 0.05, y, opt.lip || '#eceef0', { noAO: true });
      if (opt.lit) rowBox(k, along, p0 + 0.02, p1 - 0.02, ef - s * 0.03, ef - s * 0.05, y - 0.021, y - 0.016, '#ffe2b8', { layer: 'glow', k: 1.25 });
      strips(k, along, p0, p1, ef + s * 0.0135, s, y - 0.025);
    }
    const a0 = p0 + 0.005, a1 = p1 - 0.005, q = ef - s * 0.012, hm = ny - y - 0.025, dp = Math.abs(ef - spine) - 0.06;
    k.defer(() => fill(along, a0, a1, q, s, y, hm, dp));   // the stock comes a moment after the shelves (Kit.defer)
  }
}

// island shelving stocked both sides: plinth, pegboard spine, shelves with label channels, end panels, a category
// header on top (opt.head; opt.catsB / opt.fill / opt.fillB for different stock on the two sides)
export function gondola(k, a0, a1, d, h, cats, opt = {}) {
  const dep = 0.42;
  solid(k, a0, a1, d - dep, d + dep, h);
  k.box(a0, a1, d - dep + 0.05, d + dep - 0.05, 0, 0.12, '#2e3034', { aoK: 0.9 });
  k.box(a0 + 0.03, a1 - 0.03, d - 0.02, d + 0.02, 0.12, h, opt.back || '#c3c6ca', { noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, d - 0.05, d + 0.05, h - 0.02, h, opt.end || '#d7d9dc', { noAO: true });
  for (const e of [a0, a1 - 0.035]) k.box(e, e + 0.035, d - dep, d + dep, 0, h + 0.02, opt.end || '#a9adb2', { noAO: true });
  for (const s of [-1, 1]) {
    const fill = (s > 0 ? opt.fill : opt.fillB || opt.fill) || packFill(k, s > 0 ? cats : (opt.catsB || cats));
    shelfFace(k, 'a', a0 + 0.035, a1 - 0.035, d, d + s * dep, s, h, fill, opt);
  }
  if ((opt.head ?? -1) >= 0) {
    const L = Math.min(1.5, a1 - a0 - 0.4), c = (a0 + a1) / 2;
    k.box(c - L / 2, c + L / 2, d - 0.025, d + 0.025, h, h + 0.28, '#f2f3f4', { noAO: true });
    for (const s of [-1, 1]) k.decal('shelfHead', opt.head, c, d + s * 0.026, h + 0.14, L - 0.04, 0.24, [0, s, 0]);
  }
}
// an end display against a gondola's end at a = ae, facing s along a: promotion lip, a SALE card on top
export function endCap(k, ae, d, s, h, cats) {
  const dep = 0.36, a0 = Math.min(ae, ae + s * dep), a1 = Math.max(ae, ae + s * dep), ef = ae + s * dep;
  solid(k, a0, a1, d - 0.4, d + 0.4, h);
  k.box(a0, a1, d - 0.4, d + 0.4, 0, 0.12, '#2e3034', { aoK: 0.8 });
  for (let y = 0.12, li = 0; y < h - 0.25; y += 0.4, li++) {
    if (li > 0) {
      k.box(a0, a1, d - 0.4, d + 0.4, y - 0.016, y, '#d7d9dc', { noAO: true });
      k.box(Math.min(ef, ef + s * 0.012), Math.max(ef, ef + s * 0.012), d - 0.4, d + 0.4, y - 0.05, y, '#ffd23f', { noAO: true });
    }
    packRow(k, 'd', d - 0.38, d + 0.38, ef - s * 0.012, s, y, Math.min(0.36, h - 0.04 - y), dep - 0.04, cats);
  }
  k.box(a0, a1, d - 0.41, d + 0.41, h - 0.02, h, '#d7d9dc', { noAO: true });
  k.box(Math.min(ef, ef - s * 0.01), Math.max(ef, ef - s * 0.01), d - 0.18, d + 0.18, h, h + 0.5, '#f2f3f4', { noAO: true });
  k.decal('sale', 0, ef + s * 0.004, d, h + 0.25, 0.32, 0.45, [s, 0, 0]);
}
// shelving with its back at q = wall: along 'a' (the back wall, or a partition) facing -d (s = -1) or +d (s = +1); along
// 'd' on a side wall, s = -1 on the right wall (faces -a), +1 on the left. opt.head = a category header above it,
// opt.take = false for a partition (no wall to claim; the header goes on a board), opt.fill = bottles etc.
export function wallShelves(k, along, p0, p1, wall, h, cats, opt = {}) {
  const dep = opt.dep || 0.42, s = opt.s ?? -1, ef = wall + s * dep;
  if (along === 'a') solid(k, p0, p1, Math.min(wall, ef), Math.max(wall, ef), h);
  else solid(k, Math.min(wall, ef), Math.max(wall, ef), p0, p1, h);
  rowBox(k, along, p0, p1, wall, ef - s * 0.05, 0, 0.12, '#2e3034', { aoK: 0.9 });
  rowBox(k, along, p0, p1, wall, wall + s * 0.03, 0.12, h, opt.back || '#c3c6ca', { noAO: true });
  for (const e of [p0, p1 - 0.035]) rowBox(k, along, e, e + 0.035, wall, ef, 0, h + 0.02, opt.end || '#a9adb2', { noAO: true });
  rowBox(k, along, p0, p1, wall, ef, h, h + 0.025, opt.end || '#d7d9dc', { noAO: true });
  shelfFace(k, along, p0 + 0.035, p1 - 0.035, wall + s * 0.03, ef, s, h, opt.fill || packFill(k, cats), opt);
  const head = opt.head ?? -1;
  if (head >= 0) {
    const L = Math.min(1.6, p1 - p0 - 0.3), c = (p0 + p1) / 2;
    if (opt.take === false) {
      rowBox(k, along, c - L / 2 - 0.02, c + L / 2 + 0.02, wall, wall + s * 0.03, h + 0.025, h + 0.31, '#f2f3f4', { noAO: true });
      rowDecal(k, along, 'shelfHead', head, c, wall + s * 0.031, h + 0.17, L, 0.26, s);
    } else rowDecal(k, along, 'shelfHead', head, c, wall + s * 0.013, h + 0.25, L, 0.26, s);
  }
  if (opt.lit) k.light(along === 'a' ? (p0 + p1) / 2 : ef + s * 0.4, along === 'a' ? ef + s * 0.4 : (p0 + p1) / 2, h * 0.6, '#ffd9a8', 1.6, 2.6, 0);
  if (opt.take !== false) k.wallTake(along === 'a' ? 'back' : (s < 0 ? 'right' : 'left'), p0, p1);
}

// ---------- drinks ----------
// t: 'can', 'pet' (plastic bottle), 'soju' (green glass), 'beer' (brown glass), 'wine', 'whisky', 'gin'; i: the
// drink's atlas cell (32-39); face: which way its label looks (local [da, dd, 0])
export function drinkItem(k, t, a, d, y, i, hMax = 0.3, face = [0, -1, 0]) {
  const fa = face[0], fd = face[1];
  if (t === 'can') {
    k.lathe(a, d, [[0.027, y], [0.033, y + 0.008], [0.033, y + 0.11], [0.0275, y + 0.12]], PRODUCT_BG[i] || '#888888', { seg: 8, pat: 10, top: false });
    k.cyl(a, d, 0.0272, y + 0.12, y + 0.123, '#c9ccd0', { seg: 8, noAO: true, layer: 'metal' });
    k.decal('product', i, a + fa * 0.0335, d + fd * 0.0335, y + 0.06, 0.058, 0.08, face);
  } else if (t === 'pet') {
    const H = Math.min(hMax, 0.25);
    k.lathe(a, d, [[0.03, y], [0.0345, y + 0.012], [0.0345, y + H * 0.62], [0.03, y + H * 0.72], [0.016, y + H * 0.86], [0.0125, y + H * 0.92]], LIQUID[i % 8], { seg: 10, pat: 10, top: false });
    k.cyl(a, d, 0.0135, y + H * 0.92, y + H, CAPS[i % 8], { seg: 8, noAO: true });
    k.decal('product', i, a + fa * 0.0352, d + fd * 0.0352, y + H * 0.36, 0.056, H * 0.3, face);
  } else if (t === 'wine') {
    const H = Math.min(hMax, 0.31);
    k.lathe(a, d, [[0.034, y], [0.037, y + 0.01], [0.037, y + H * 0.62], [0.03, y + H * 0.72], [0.015, y + H * 0.82], [0.0135, y + H * 0.88]], WINE_GLASS[i % 5], { seg: 12, pat: 10, top: false });
    k.cyl(a, d, 0.015, y + H * 0.88, y + H, WINE_FOIL[i % 5], { seg: 8, noAO: true, layer: 'metal' });
    k.decal('bottle', [0, 5, 2, 0, 5][i % 5], a + fa * 0.0375, d + fd * 0.0375, y + H * 0.33, 0.066, 0.033, face);
  } else if (t === 'whisky' || t === 'gin') {
    // a flat bottle, its wide face to the front
    const H = Math.min(hMax, 0.29), across = Math.abs(fa) > 0.5, hx = across ? 0.032 : 0.042, hz = across ? 0.042 : 0.032;
    const glass = t === 'gin' ? '#c9dfe2' : ['#9a5414', '#7a3a10', '#b8742a'][i % 3];
    k.box(a - hx, a + hx, d - hz, d + hz, y, y + H * 0.68, glass, { pat: 10, noAO: true });
    k.lathe(a, d, [[0.036, y + H * 0.68], [0.03, y + H * 0.74], [0.016, y + H * 0.78], [0.0145, y + H * 0.9]], glass, { seg: 8, pat: 10, top: false });
    k.cyl(a, d, 0.017, y + H * 0.9, y + H, t === 'gin' ? '#1f5fae' : '#1d1d1f', { seg: 8, noAO: true });
    k.decal('bottle', t === 'gin' ? 4 : [1, 6, 7][i % 3], a + fa * 0.0325, d + fd * 0.0325, y + H * 0.36, 0.07, 0.035, face);
  } else {
    const H = Math.min(hMax, t === 'soju' ? 0.235 : 0.27), glass = t === 'soju' ? '#2f7a4a' : '#5a3412';
    k.lathe(a, d, [[0.03, y], [0.033, y + 0.01], [0.033, y + H * 0.56], [0.028, y + H * 0.66], [0.013, y + H * 0.84], [0.012, y + H * 0.96]], glass, { seg: 11, pat: 10, top: false });
    k.cyl(a, d, 0.0125, y + H * 0.96, y + H, t === 'soju' ? '#2f8a3a' : '#c9a46a', { seg: 8, noAO: true, layer: 'metal' });
    k.decal('bottle', t === 'soju' ? 3 : 2, a + fa * 0.0336, d + fd * 0.0336, y + H * 0.3, 0.06, 0.03, face);
  }
}
// the body colour and height of each drink (for the rows behind the front one)
const BODY = (t, i) => t === 'can' ? (PRODUCT_BG[i] || '#888888') : t === 'pet' ? LIQUID[i % 8] : t === 'wine' ? WINE_GLASS[i % 5] : t === 'whisky' ? ['#9a5414', '#7a3a10', '#b8742a'][i % 3] : t === 'gin' ? '#c9dfe2' : t === 'soju' ? '#2f7a4a' : '#5a3412';
const TALL = { can: 0.123, pet: 0.25, wine: 0.31, whisky: 0.29, gin: 0.29, soju: 0.235, beer: 0.27 };
// a shelf of drinks from p0 to p1, the front at q = df facing s; type: one type, 'mix', 'beer' or a list to pick
// from. Cans stack two high where there is room. back: depth of the stock behind the front row (a block of each
// group's colour, in a cooler)
export function drinkRow(k, along, p0, p1, df, s, y, hMax, type, back = 0) {
  const face = along === 'a' ? [0, s, 0] : [s, 0, 0];
  let p = p0 + 0.004;
  while (p < p1 - 0.06) {
    const t = Array.isArray(type) ? k.pick(type) : type === 'mix' ? k.pick(['can', 'pet', 'pet', 'can', 'soju']) : type === 'beer' ? k.pick(['can', 'beer', 'soju', 'can']) : type;
    const i = 32 + Math.floor(k.rnd() * 8), n = 2 + Math.floor(k.rnd() * 3), r = DR[t] || 0.035, two = t === 'can' && hMax > 0.26;
    const g0 = p;
    for (let f = 0; f < n && p + 2 * r < p1; f++) {
      const q = df - s * (r + 0.003);
      for (let lv = 0; lv < (two ? 2 : 1); lv++) {
        if (along === 'a') drinkItem(k, t, p + r, q, y + lv * 0.124, i, hMax, face); else drinkItem(k, t, q, p + r, y + lv * 0.124, i, hMax, face);
      }
      p += 2 * r + 0.007;
    }
    if (back > 0.1 && p > g0 + 0.01) rowBox(k, along, g0 + 0.004, p - 0.011, df - s * (2 * r + 0.012), df - s * back, y, y + Math.min(hMax, TALL[t] || 0.2) * (two ? 1.95 : 0.93), BODY(t, i), { noAO: true, k: 0.5 });
    p += 0.008;
  }
}

// a run of glass-door coolers against the back wall: dark frame, lit back, wire shelves, rows of drinks behind the
// glass doors, an LED strip down every mullion, a lit header with the category
export function coolers(k, a0, a1, dB, opt = {}) {
  const dep = 0.74, dF = dB - dep, H = 2.15, nd = Math.max(1, Math.round((a1 - a0) / 0.76)), dw = (a1 - a0) / nd;
  const fr = opt.frame || '#26272a', types = opt.types || ['can', 'pet', 'pet', 'mix', 'can', 'mix'];
  solid(k, a0, a1, dF - 0.05, dB, 2.4);
  k.box(a0, a1, dF - 0.04, dB, 0, 0.16, '#1d1e21', { aoK: 0.9 });
  k.box(a0, a1, dF - 0.04, dB, H, H + 0.34, fr, { noAO: true });
  k.box(a0 + 0.03, a1 - 0.03, dB - 0.03, dB, 0.16, H, '#dfe9f0', { layer: 'glow', k: 0.45 });
  let heads = 0;
  for (let x = a0 + 0.15; x + 1.5 <= a1; x += 1.7, heads++) k.decal('shelfHead', opt.head ?? 1, x + 0.7, dF - 0.042, H + 0.17, 1.4, 0.24, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.95 });
  if (!heads) k.decal('shelfHead', opt.head ?? 1, (a0 + a1) / 2, dF - 0.042, H + 0.17, Math.max(0.3, a1 - a0 - 0.2), 0.24 * Math.min(1, (a1 - a0 - 0.2) / 1.4), [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.95 });
  for (let i = 0; i <= nd; i++) {
    const x = a0 + i * dw;
    k.box(Math.max(a0, x - 0.02), Math.min(a1, x + 0.02), dF - 0.04, dB - 0.03, 0.16, H, fr, { noAO: true });
    for (const s of [-1, 1]) if ((s < 0 && i > 0) || (s > 0 && i < nd)) k.box(Math.min(x + s * 0.02, x + s * 0.03), Math.max(x + s * 0.02, x + s * 0.03), dF + 0.005, dF + 0.03, 0.2, H - 0.05, '#f4faff', { layer: 'glow', k: 1.15 });
  }
  for (let i = 0; i < nd; i++) {
    const x0 = a0 + i * dw + 0.02, x1 = a0 + (i + 1) * dw - 0.02;
    const lv = [0.18, 0.5, 0.82, 1.14, 1.46, 1.78];
    for (let li = 0; li < lv.length; li++) {
      const y = lv[li], ny = li + 1 < lv.length ? lv[li + 1] : H - 0.05;
      if (li > 0) {
        k.box(x0 + 0.01, x1 - 0.01, dF + 0.035, dB - 0.04, y - 0.01, y, '#aab0b8', { layer: 'metal', noAO: true });
        k.decal('priceStrip', 0, (x0 + x1) / 2, dF + 0.034, y - 0.018, x1 - x0 - 0.03, 0.032, [0, -1, 0]);
      }
      const t = types[(li + i) % types.length], hm = ny - y - 0.02;
      k.defer(() => drinkRow(k, 'a', x0 + 0.01, x1 - 0.01, dF + 0.05, -1, y, hm, t, 0.5));
    }
    k.box(x0, x1, dF - 0.032, dF - 0.022, 0.2, H - 0.03, '#ffffff', { layer: 'glass', noAO: true });
    k.box(x0, x1, dF - 0.04, dF - 0.02, 0.16, 0.21, fr, { noAO: true });
    k.box(x0, x1, dF - 0.04, dF - 0.02, H - 0.04, H, fr, { noAO: true });
    const hx = (i % 2 ? x0 + 0.07 : x1 - 0.07);
    k.tube([hx, dF - 0.075, 0.78], [hx, dF - 0.075, 1.52], 0.011, '#d9dde3', { layer: 'metal', seg: 6 });
    for (const yy of [0.82, 1.48]) k.box(hx - 0.008, hx + 0.008, dF - 0.075, dF - 0.035, yy - 0.01, yy + 0.01, '#d9dde3', { layer: 'metal', noAO: true });
    if (i % 3 === 1 || nd === 1) k.light((x0 + x1) / 2, dF + 0.3, 1.25, '#eaf4ff', 3.0, 2.8, 0);
  }
  k.wallTake('back', a0, a1);
}

// the lit cigarette wall behind a convenience-store counter: a cupboard below, rows of packs in a lit case above,
// facing -d with its front at d
export function cigCabinet(k, a0, a1, d, h = 2.25) {
  solid(k, a0, a1, d, d + 0.34, h);
  k.box(a0, a1, d + 0.02, d + 0.34, 0, 0.92, '#2a2b2e', { aoK: 0.8 });
  for (let a = a0 + 0.02; a < a1 - 0.3; a += 0.6) k.box(a, Math.min(a1 - 0.02, a + 0.58), d + 0.014, d + 0.02, 0.1, 0.88, '#35373b', { noAO: true });
  k.box(a0, a1, d + 0.12, d + 0.34, 0.92, h, '#151517', { noAO: true });
  k.box(a0, a1, d, d + 0.12, 0.92, 0.96, '#c9ccd0', { layer: 'metal', noAO: true });
  for (const e of [a0, a1 - 0.03]) k.box(e, e + 0.03, d, d + 0.12, 0.92, h, '#1d1d1f', { noAO: true });
  k.box(a0, a1, d, d + 0.12, h - 0.06, h, '#1d1d1f', { noAO: true });
  let ri = 0;
  for (let y = 1.0; y < h - 0.16; y += 0.135, ri++) {
    for (let a = a0 + 0.04; a < a1 - 0.08; a += 1.3) {
      const w = Math.min(1.3, a1 - 0.04 - a);
      k.decal('cigRow', ri + Math.floor(a * 3), a + w / 2, d + 0.115, y + 0.052, w, 0.1, [0, -1, 0]);
    }
    k.box(a0 + 0.03, a1 - 0.03, d + 0.06, d + 0.12, y - 0.012, y, '#d9dde3', { layer: 'metal', noAO: true });
    k.decal('priceStrip', 0, (a0 + a1) / 2, d + 0.059, y - 0.02, a1 - a0 - 0.08, 0.022, [0, -1, 0]);
  }
  k.box(a0 + 0.03, a1 - 0.03, d + 0.08, d + 0.1, h - 0.075, h - 0.06, '#f4faff', { layer: 'glow', k: 1.2 });
  k.light((a0 + a1) / 2, d - 0.3, 1.7, '#f4f8ff', 2.2, 2.8, 0);
}

// a chest freezer of ice creams: white body, a printed band, sliding glass lids over lit stock
export function iceChest(k, a, d, w = 1.5, dep = 0.72) {
  const a0 = a - w / 2, a1 = a + w / 2, d0 = d - dep / 2, d1 = d + dep / 2;
  solid(k, a0, a1, d0, d1, 0.86);
  k.box(a0, a1, d0, d1, 0, 0.8, '#f2f4f6', { aoK: 0.9 });
  k.box(a0 - 0.003, a1 + 0.003, d0 - 0.003, d1 + 0.003, 0.56, 0.74, '#1f6fc9', { noAO: true });
  k.decal('shelfHead', 8, a, d0 - 0.005, 0.65, Math.min(1.1, w - 0.2), 0.16, [0, -1, 0]);
  k.box(a0 - 0.01, a1 + 0.01, d0 - 0.01, d1 + 0.01, 0.8, 0.84, '#d9dde3', { noAO: true });
  k.box(a0 + 0.06, a1 - 0.06, d0 + 0.06, d1 - 0.06, 0.55, 0.56, '#e8f4ff', { layer: 'glow', k: 0.5 });
  for (let x = a0 + 0.1; x < a1 - 0.18; x += 0.11) for (let z = d0 + 0.1; z < d1 - 0.22; z += 0.16) {
    const i = Math.floor(k.rnd() * 16), hh = k.r(0.04, 0.09);
    k.box(x, x + 0.09, z, z + 0.13, 0.56, 0.56 + hh, PRODUCT_BG[i] || '#888888', { noAO: true });
    k.decal('product', i, x + 0.045, z + 0.065, 0.562 + hh, 0.088, 0.128, [0, 0, 1], [0, -1, 0]);
  }
  k.box(a0 + 0.04, a + 0.01, d0 + 0.04, d1 - 0.04, 0.825, 0.83, '#ffffff', { layer: 'glass', noAO: true });
  k.box(a - 0.01, a1 - 0.04, d0 + 0.04, d1 - 0.04, 0.835, 0.84, '#ffffff', { layer: 'glass', noAO: true });
  k.light(a, d, 1.2, '#e8f4ff', 0.8, 1.8, 0);
}

// a bar stool: round seat, chrome column, foot ring, round base
// (f: the way the sitter faces, local [da, dd]; null = it turns)
export function barStool(k, a, d, seat = '#2a2b2e', h = 0.76, f = null) {
  if (k.seat) k.seat(a, d, h + 0.06, f ? f[0] : null, f ? f[1] : null, 'stool', { stand: 0.5 });
  k.cyl(a, d, 0.2, 0, 0.025, '#3a3c40', { seg: 14, aoK: 0.7 });
  k.cyl(a, d, 0.025, 0.025, h - 0.03, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
  k.lathe(a, d, [[0.0, h - 0.03], [0.17, h - 0.03], [0.19, h], [0.185, h + 0.05], [0.0, h + 0.06]], seat, { seg: 14, pat: 17, top: false });
  k.tube([a - 0.15, d, 0.3], [a + 0.15, d, 0.3], 0.008, '#c9ccd0', { layer: 'metal', seg: 4 });
  k.tube([a, d - 0.15, 0.3], [a, d + 0.15, 0.3], 0.008, '#c9ccd0', { layer: 'metal', seg: 4 });
  k.shadowDisc(a, d, 0.2, 0.12, 0.3);
}

// a narrow counter along the window for eating, stools facing the street
export function windowBar(k, a0, a1, top = '#d8c8a8') {
  solid(k, a0, a1, 0.34, 0.8, 1.06);
  k.box(a0, a1, 0.34, 0.8, 1.02, 1.06, top, { noAO: true, pat: 2, sc: 0.6 });
  for (const e of [a0 + 0.03, a1 - 0.07]) k.box(e, e + 0.04, 0.38, 0.76, 0, 1.02, '#2a2b2e', { aoK: 0.6 });
  for (let a = a0 + 0.6; a < a1 - 0.3; a += 1.2) k.box(a - 0.015, a + 0.015, 0.36, 0.5, 0.86, 1.02, '#2a2b2e', { noAO: true });
  const n = Math.max(1, Math.floor((a1 - a0 - 0.2) / 0.62)), sp = (a1 - a0) / n;
  for (let i = 0; i < n; i++) barStool(k, a0 + sp * (i + 0.5), 1.12, '#3a3c40', 0.74, [0, -1]);
}

// the microwave and hot-water corner of a convenience store (instant noodles!): a white cabinet against a side wall
// (s = -1 left, +1 right; its face at a = wallA), microwave and urn on top
export function noodleStation(k, wallA, d, s) {
  const A = (x) => wallA - s * x;
  const B = (x0, x1, d0, d1, y0, y1, c, opt) => k.box(Math.min(A(x0), A(x1)), Math.max(A(x0), A(x1)), d0, d1, y0, y1, c, opt);
  solid(k, Math.min(A(0), A(0.48)), Math.max(A(0), A(0.48)), d - 0.62, d + 0.62, 1.0);
  B(0, 0.48, d - 0.62, d + 0.62, 0, 0.9, '#f2f2ef', { aoK: 0.9 });
  B(-0.01, 0.49, d - 0.63, d + 0.63, 0.9, 0.93, '#3a3c40', { noAO: true });
  for (const [d0, d1] of [[d - 0.6, d - 0.005], [d + 0.005, d + 0.6]]) B(0.48, 0.483, d0, d1, 0.08, 0.86, '#e6e6e2', { noAO: true });
  // microwave: body, black door glass, a green clock, buttons
  B(0.03, 0.42, d - 0.58, d - 0.06, 0.93, 1.22, '#e9eaec', { noAO: true });
  B(0.42, 0.424, d - 0.55, d - 0.2, 0.96, 1.19, '#16171a', { noAO: true });
  B(0.42, 0.425, d - 0.17, d - 0.09, 1.13, 1.16, '#7cf0a0', { layer: 'glow', k: 1.1 });
  B(0.42, 0.428, d - 0.17, d - 0.09, 0.98, 1.09, '#b5b8bd', { noAO: true });
  // hot-water urn with its tap, a stack of cups
  k.lathe(A(0.22), d + 0.3, [[0.13, 0.93], [0.14, 0.95], [0.14, 1.32], [0.12, 1.36], [0.06, 1.38]], '#d9dde3', { seg: 12, pat: 10 });
  B(0.34, 0.4, d + 0.27, d + 0.33, 1.0, 1.04, '#2a2b2e', { noAO: true });
  for (let i = 0; i < 6; i++) k.lathe(A(0.3), d + 0.05, [[0.04, 0.93 + i * 0.012], [0.05, 1.03 + i * 0.012]], '#f4f0e6', { seg: 10, top: i === 5 });
  k.decal('notice', 2, A(0.484), d + 0.3, 0.55, 0.16, 0.22, [-s, 0, 0]);
}

// a self-service coffee machine on its own small counter (faces -d)
export function coffeeKiosk(k, a, d) {
  solid(k, a - 0.4, a + 0.4, d - 0.3, d + 0.3, 1.6);
  k.box(a - 0.4, a + 0.4, d - 0.3, d + 0.3, 0, 0.9, '#2b2c30', { aoK: 0.9 });
  k.box(a - 0.42, a + 0.42, d - 0.32, d + 0.32, 0.9, 0.93, '#d8c8a8', { noAO: true, pat: 2, sc: 0.6 });
  k.box(a - 0.22, a + 0.22, d - 0.18, d + 0.25, 0.93, 1.6, '#1d1d1f', { noAO: true });
  k.box(a - 0.2, a + 0.2, d - 0.185, d - 0.18, 1.25, 1.55, '#2a2c30', { noAO: true });
  k.decal('pos', 0, a, d - 0.187, 1.42, 0.16, 0.12, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  k.box(a - 0.12, a + 0.12, d - 0.26, d - 0.12, 0.93, 0.95, '#3a3c40', { noAO: true });
  k.box(a - 0.05, a + 0.05, d - 0.2, d - 0.14, 1.12, 1.18, '#c9ccd0', { layer: 'metal', noAO: true });
  for (let i = 0; i < 4; i++) k.lathe(a + 0.3, d + 0.12, [[0.035, 0.93 + i * 0.006], [0.045, 1.05 + i * 0.006]], '#f4f0e6', { seg: 10, top: i === 3 });
  k.lathe(a - 0.32, d + 0.1, [[0.05, 0.93], [0.055, 1.06], [0.05, 1.08]], '#c9ccd0', { seg: 10, layer: 'metal' });
  k.light(a, d - 0.4, 1.4, '#ffe2b3', 0.6, 1.8, 0);
}

// an ATM against a wall, facing f (local [da, dd, 0])
export function atm(k, a, d, f) {
  const ua = Math.abs(f[0]) > 0.5, hw = 0.33, hd = 0.3;
  const ea = ua ? hd : hw, ed = ua ? hw : hd;
  solid(k, a - ea, a + ea, d - ed, d + ed, 1.7);
  k.box(a - ea, a + ea, d - ed, d + ed, 0, 1.36, '#3a3d44', { aoK: 0.9 });
  k.box(a - ea, a + ea, d - ed, d + ed, 1.36, 1.72, '#2b2d33', { noAO: true });
  const fa = a + f[0] * hd, fd = d + f[1] * hd;
  k.decal('atm', 0, fa + f[0] * 0.003, fd + f[1] * 0.003, 1.48, 0.34, 0.25, f, [0, 0, 1], { layer: 'glowTex', k: 0.9 });
  k.decal('white', 0, fa + f[0] * 0.003, fd + f[1] * 0.003, 1.65, 0.5, 0.05, f, [0, 0, 1], { layer: 'glowTex', tint: '#1f5fae', k: 1.2 });
  // the keypad ledge
  const la = fa + f[0] * 0.1, ld = fd + f[1] * 0.1;
  if (ua) k.box(Math.min(fa, la), Math.max(fa, la), d - 0.25, d + 0.25, 1.06, 1.12, '#5a5e66', { noAO: true });
  else k.box(a - 0.25, a + 0.25, Math.min(fd, ld), Math.max(fd, ld), 1.06, 1.12, '#5a5e66', { noAO: true });
  k.decal('white', 0, (fa + la) / 2, (fd + ld) / 2, 1.122, 0.14, 0.07, [0, 0, 1], [f[0], f[1], 0], { tint: '#9aa0a8' });
  k.light(fa + f[0] * 0.5, fd + f[1] * 0.5, 1.45, '#9fd4ff', 0.5, 1.6, 0);
}

// a shop counter along a, the customers' side at d0 (front faces -d): kick recess, body, top with an overhang
export function shopCounter(k, a0, a1, d0, d1, opt = {}) {
  const h = opt.h || 1.0, body = opt.body || '#f0efe9', top = opt.top || '#3a3a3c';
  solid(k, a0, a1, d0, d1, h);
  k.box(a0 + 0.03, a1 - 0.03, d0 + 0.07, d1 - 0.03, 0, 0.1, '#1d1e21', { aoK: 0.9 });
  k.box(a0, a1, d0, d1, 0.1, h - 0.04, body, { noAO: true, pat: opt.pat || 0, sc: opt.sc || 1 });
  k.box(a0 - 0.03, a1 + 0.03, d0 - 0.05, d1 + 0.02, h - 0.04, h, top, { noAO: true, pat: opt.topPat || 0, sc: opt.topSc || 1 });
  if (opt.band) k.box(a0, a1, d0 - 0.004, d0, h - 0.3, h - 0.2, opt.band, { noAO: true });
}
// a POS: cash drawer, the cashier's screen tilted towards +d, a customer display towards -d, a card reader
export function posTerminal(k, a, d, h = 1.0) {
  k.box(a - 0.2, a + 0.2, d - 0.17, d + 0.17, h, h + 0.1, '#232427', { noAO: true });
  k.box(a - 0.02, a + 0.02, d + 0.02, d + 0.06, h + 0.1, h + 0.24, '#1a1a1c', { noAO: true });
  const n = [0, 0.94, 0.34], up = [0, -0.34, 0.94];
  k.obox(a, d + 0.05, h + 0.34, [1, 0, 0], up, 0.16, 0.12, 0.018, '#1a1a1c');
  k.decal('pos', 0, a, d + 0.05 + 0.019 * 0.94, h + 0.34 + 0.019 * 0.34, 0.29, 0.21, n, up, { layer: 'glowTex', k: 0.85 });
  k.box(a - 0.07, a + 0.07, d - 0.16, d - 0.13, h + 0.1, h + 0.2, '#1a1a1c', { noAO: true });
  k.decal('white', 0, a, d - 0.161, h + 0.16, 0.12, 0.06, [0, -1, 0], [0, 0, 1], { layer: 'glowTex', tint: '#7ee0ff', k: 0.75 });
  // the card reader, its face tilted up towards the customer
  k.obox(a + 0.3, d - 0.08, h + 0.055, [1, 0, 0], [0, 0.866, 0.5], 0.04, 0.07, 0.02, '#2a2b2e');
  k.decal('white', 0, a + 0.3, d - 0.0645, h + 0.088, 0.05, 0.03, [0, -0.5, 0.866], [0, 0.866, 0.5], { layer: 'glowTex', tint: '#9fe8ff', k: 0.7 });
  k.decal('white', 0, a + 0.3, d - 0.112, h + 0.061, 0.06, 0.05, [0, -0.5, 0.866], [0, 0.866, 0.5], { tint: '#5a5e66' });
}
// a staff door in the back wall (pos = a) or a side wall (pos = d): frame, a painted leaf with a kick plate, push
// plate and lever, the STAFF ONLY plate at eye height
export function staffDoor(k, wall, pos, leaf = '#c9ccd0') {
  const W2 = k.u.uw / 2, back = k.u.ud - 0.12, hw = 0.47, H = 2.12;
  const P = (t, o) => wall === 'back' ? [pos + t, back - o] : wall === 'right' ? [W2 - 0.12 - o, pos + t] : [-W2 + 0.12 + o, pos + t];
  const n = wall === 'back' ? [0, -1, 0] : wall === 'right' ? [-1, 0, 0] : [1, 0, 0];
  const B = (t0, t1, o0, o1, y0, y1, c, opt) => { const p = P(t0, o0), q = P(t1, o1); k.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), y0, y1, c, opt); };
  B(-hw - 0.06, -hw, 0, 0.05, 0, H + 0.06, '#5a5e66', { noAO: true });
  B(hw, hw + 0.06, 0, 0.05, 0, H + 0.06, '#5a5e66', { noAO: true });
  B(-hw - 0.06, hw + 0.06, 0, 0.05, H, H + 0.06, '#5a5e66', { noAO: true });
  B(-hw, hw, 0, 0.035, 0, H, leaf, { noAO: true });
  B(-hw + 0.02, hw - 0.02, 0.035, 0.038, 0.02, 0.3, '#b9bdc2', { noAO: true, layer: 'metal' });
  const side = k.rnd() < 0.5 ? -1 : 1;
  B(side * (hw - 0.12) - 0.06, side * (hw - 0.12) + 0.06, 0.035, 0.04, 1.05, 1.25, '#d9dde3', { noAO: true, layer: 'metal' });
  const lp = P(side * (hw - 0.1), 0.06);
  k.cyl(lp[0], lp[1], 0.016, 0.98, 1.02, '#d9dde3', { seg: 8, layer: 'metal', noAO: true });
  const sp = P(0, 0.039);
  k.decal('staff', 0, sp[0], sp[1], 1.62, 0.34, 0.106, n);
  k.wallTake(wall, pos - hw - 0.1, pos + hw + 0.1);
  k.hasStaffDoor = true;
  if (wall === 'back') k.take(pos - hw, pos + hw, back - 1.0, back);
  else if (wall === 'right') k.take(W2 - 1.1, W2, pos - hw, pos + hw);
  else k.take(-W2, -W2 + 1.1, pos - hw, pos + hw);
}
// a hot-snack warmer on a counter: glass box, steamed buns and sausages on racks, a warm lamp
export function warmer(k, a, d, h = 1.0) {
  k.box(a - 0.3, a + 0.3, d - 0.2, d + 0.2, h, h + 0.06, '#c9ccd0', { layer: 'metal', noAO: true });
  k.box(a - 0.3, a + 0.3, d - 0.2, d + 0.2, h + 0.44, h + 0.5, '#c9ccd0', { layer: 'metal', noAO: true });
  k.box(a - 0.3, a + 0.3, d - 0.2, d + 0.2, h + 0.06, h + 0.44, '#ffffff', { layer: 'glass', noAO: true });
  k.box(a - 0.28, a + 0.28, d - 0.18, d + 0.18, h + 0.43, h + 0.44, '#ffcf8a', { layer: 'glow', k: 1.2 });
  for (let i = 0; i < 5; i++) k.lathe(a - 0.22 + i * 0.11, d - 0.05, [[0.04, h + 0.06], [0.05, h + 0.09], [0.045, h + 0.12], [0.02, h + 0.14]], '#f6efe2', { seg: 8 });
  for (let i = 0; i < 6; i++) k.tube([a - 0.24 + i * 0.09, d + 0.06, h + 0.25], [a - 0.24 + i * 0.09, d + 0.16, h + 0.25], 0.012, '#b5602a', { seg: 6, caps: true });
  k.box(a - 0.28, a + 0.28, d + 0.04, d + 0.18, h + 0.23, h + 0.235, '#c9ccd0', { layer: 'metal', noAO: true });
  k.light(a, d - 0.3, h + 0.3, '#ffcf8a', 0.7, 1.6, 0);
}
// a small rack of gum and sweets on the counter top at its front edge
export function impulseRack(k, a, d, h = 1.0) {
  k.box(a - 0.22, a + 0.22, d - 0.08, d + 0.08, h, h + 0.04, '#c9ccd0', { layer: 'metal', noAO: true });
  for (let r = 0; r < 3; r++) {
    const y = h + 0.04 + r * 0.07, dd = d - 0.05 + r * 0.05;
    for (let i = 0; i < 5; i++) {
      const pi = Math.floor(k.rnd() * 16);
      k.box(a - 0.2 + i * 0.08, a - 0.13 + i * 0.08, dd - 0.03, dd + 0.03, y, y + 0.06, PRODUCT_BG[pi] || '#888888', { noAO: true });
      k.decal('product', pi, a - 0.165 + i * 0.08, dd - 0.031, y + 0.03, 0.068, 0.058, [0, -1, 0]);
    }
  }
}
