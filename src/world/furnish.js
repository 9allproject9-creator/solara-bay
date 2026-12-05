// Furniture and soft goods built with the interior kit (units.js Kit: a along the storefront, d inward, y up from the
// floor): cafe chairs and tables with what sits on them, upholstered booths, sofas, potted plants with real leaves
// (atlas leaf clusters on crossed cards), clothes on hangers (tees, shirts, dresses, coats, trousers), garment rails,
// four-way racks, tables and shelves of folded clothes, dress forms.

export const GARMENT = ['#e07a5f', '#3d85c6', '#f2c14e', '#81b29a', '#ffffff', '#1f2a44', '#f4a6b8', '#6c5a7b', '#2b2b2b', '#c9a46a', '#a8c5d8', '#8a3b3b', '#e9e1d2', '#556b4f'];

// an axis-aligned box given in a frame facing f (local [da, dd], axis-aligned): fw along the facing, sd to its side
function frameBox(k, a, d, F, f0, f1, r0, r1, y0, y1, c, opt) {
  const R = [F[1], -F[0]];
  const p = [a + F[0] * f0 + R[0] * r0, d + F[1] * f0 + R[1] * r0], q = [a + F[0] * f1 + R[0] * r1, d + F[1] * f1 + R[1] * r1];
  k.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), y0, y1, c, opt);
}
const FACES = [[0, 1], [0, -1], [1, 0], [-1, 0]];

// a cafe chair: padded seat, splayed metal legs, two back posts and a curved back board. face: 0 = the sitter faces
// +d, 1 = -d, 2 = +a, 3 = -a
export function chair(k, a, d, face, col = '#5a4030') {
  const F = FACES[face] || FACES[0], R = [F[1], -F[0]], sh = 0.46, leg = '#26272a';
  const P = (f, r) => [a + F[0] * f + R[0] * r, d + F[1] * f + R[1] * r];
  frameBox(k, a, d, F, -0.2, 0.2, -0.21, 0.21, sh - 0.035, sh, col, { noAO: true, pat: 16 });
  frameBox(k, a, d, F, -0.185, 0.19, -0.195, 0.195, sh, sh + 0.018, col, { noAO: true, pat: 16, k: 1.08 });
  for (const [f, r] of [[0.16, 0.17], [0.16, -0.17], [-0.16, 0.17], [-0.16, -0.17]]) {
    const t = P(f, r), b = P(f * 1.2, r * 1.16);
    k.tube([b[0], b[1], 0], [t[0], t[1], sh - 0.035], 0.012, leg, { seg: 5, layer: 'metal' });
  }
  const s0 = P(0.15, 0.185), s1 = P(0.15, -0.185);
  k.tube([s0[0], s0[1], 0.17], [s1[0], s1[1], 0.17], 0.007, leg, { seg: 4, layer: 'metal' });
  for (const r of [0.17, -0.17]) { const b = P(-0.17, r), t = P(-0.215, r * 0.94); k.tube([b[0], b[1], sh], [t[0], t[1], 0.88], 0.012, leg, { seg: 5, layer: 'metal' }); }
  const bc = P(-0.2, 0);
  k.obox(bc[0], bc[1], 0.77, [R[0], R[1], 0], [-F[0] * 0.17, -F[1] * 0.17, 0.985], 0.2, 0.085, 0.012, col);
  k.shadowRect(a - 0.2, a + 0.2, d - 0.2, d + 0.2, 0.12, 0.22);
  if (k.seat) { const h = P(-0.04, 0); k.seat(h[0], h[1], sh + 0.018, F[0], F[1], 'chair'); }
}
// a bar stool (round padded seat on a chrome column with a foot ring); f: the way the sitter faces (local [da, dd]),
// null = it turns (the sitter keeps the way they came)
export function stool(k, a, d, seat = '#c0392b', h = 0.75, f = null) {
  if (k.seat) k.seat(a, d, h + 0.08, f ? f[0] : null, f ? f[1] : null, 'stool');
  k.lathe(a, d, [[0.22, 0], [0.21, 0.02], [0.05, 0.035]], '#2a2b2e', { seg: 14 });
  k.cyl(a, d, 0.028, 0.03, h - 0.02, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
  k.lathe(a, d, [[0.0, h - 0.01], [0.18, h - 0.01], [0.2, h + 0.03], [0.19, h + 0.075], [0.0, h + 0.085]], seat, { seg: 16, pat: 17, top: false });
  k.tube([a - 0.14, d, 0.3], [a + 0.14, d, 0.3], 0.008, '#c9ccd0', { layer: 'metal', seg: 4 });
  k.tube([a, d - 0.14, 0.3], [a, d + 0.14, 0.3], 0.008, '#c9ccd0', { layer: 'metal', seg: 4 });
  k.shadowDisc(a, d, 0.2, 0.12, 0.32);
}

// what sits on a cafe / restaurant table: a napkin holder, salt and pepper, a bud vase or a table number
function tableTop(k, a, d, h, w, dd) {
  const r = k.rnd(), oa = k.r(-0.1, 0.1) * (w - 0.4), od = k.r(-0.06, 0.06);
  if (r < 0.45) {
    k.box(a + oa - 0.06, a + oa + 0.06, d + od - 0.025, d + od + 0.025, h, h + 0.09, '#c9ccd0', { layer: 'metal', noAO: true });
    k.box(a + oa - 0.05, a + oa + 0.05, d + od - 0.015, d + od + 0.015, h + 0.01, h + 0.105, '#f6f4ee', { noAO: true });
    k.cyl(a + oa + 0.12, d + od, 0.017, h, h + 0.075, '#f2f2ef', { seg: 8, noAO: true });
    k.cyl(a + oa + 0.12, d + od, 0.018, h + 0.075, h + 0.09, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
    k.cyl(a + oa + 0.17, d + od, 0.017, h, h + 0.075, '#2a2b2e', { seg: 8, noAO: true });
    k.cyl(a + oa + 0.17, d + od, 0.018, h + 0.075, h + 0.09, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
  } else if (r < 0.8) {
    k.lathe(a + oa, d + od, [[0.03, h], [0.035, h + 0.04], [0.02, h + 0.11], [0.014, h + 0.14]], '#e8f2f0', { seg: 10, pat: 10 });
    k.tube([a + oa, d + od, h + 0.12], [a + oa + 0.01, d + od, h + 0.24], 0.003, '#3c7a42', { seg: 3 });
    k.cyl(a + oa + 0.01, d + od, 0.022, h + 0.235, h + 0.27, k.pick(['#f4a6b8', '#ffd36b', '#ffffff', '#d23b5c']), { seg: 6, noAO: true });
  } else {
    k.box(a + oa - 0.045, a + oa + 0.045, d + od - 0.003, d + od + 0.003, h, h + 0.13, '#1d1d1f', { noAO: true });
    k.box(a + oa - 0.03, a + oa + 0.03, d + od - 0.03, d + od + 0.03, h, h + 0.006, '#1d1d1f', { noAO: true });
  }
}
// a table: top with an edge, a pedestal and round foot (small tables) or four legs and an apron (long ones, low ones);
// dress = set things on it
export function table(k, a, d, w = 0.8, dd = 0.8, top = '#e8e2d6', h = 0.75, dress = true) {
  const t = 0.035, legs = w >= 0.95 || h < 0.6;
  // pale tops are laminate (glossy), darker ones wood
  const L = parseInt(top.slice(1, 3), 16) * 0.3 + parseInt(top.slice(3, 5), 16) * 0.59 + parseInt(top.slice(5, 7), 16) * 0.11;
  k.box(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, h - t, h, top, { col: true, noAO: true, pat: L > 190 ? 10 : 2, sc: 0.7 });
  k.box(a - w / 2 + 0.012, a + w / 2 - 0.012, d - dd / 2 + 0.012, d + dd / 2 - 0.012, h - t - 0.005, h - t, '#1d1a17', { noAO: true });
  if (legs) {
    const ia = w / 2 - 0.06, id = dd / 2 - 0.06, lc = h < 0.6 ? top : '#2a2b2e';
    for (const [sa, sd] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(a + sa * ia - 0.022, a + sa * ia + 0.022, d + sd * id - 0.022, d + sd * id + 0.022, 0, h - t, lc, { noAO: true, k: h < 0.6 ? 0.8 : 1 });
    k.box(a - ia, a + ia, d - id - 0.012, d - id + 0.012, h - t - 0.08, h - t, lc, { noAO: true, k: 0.85 });
    k.box(a - ia, a + ia, d + id - 0.012, d + id + 0.012, h - t - 0.08, h - t, lc, { noAO: true, k: 0.85 });
    k.shadowRect(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, 0.16, h < 0.6 ? 0.3 : 0.24);
  } else {
    k.cyl(a, d, 0.035, 0.04, h - t, '#2a2b2e', { seg: 8, layer: 'metal', noAO: true });
    k.lathe(a, d, [[0.25, 0], [0.24, 0.02], [0.06, 0.04], [0.045, 0.06]], '#2a2b2e', { seg: 14, layer: 'metal' });
    k.shadowDisc(a, d, Math.min(w, dd) * 0.42, 0.18, 0.28);
  }
  if (!dress) return;
  if (h < 0.6) {
    for (let i = 0; i < 1 + Math.floor(k.rnd() * 2); i++) k.decal('magazine', Math.floor(k.rnd() * 6), a + k.r(-0.2, 0.2) * w, d + k.r(-0.1, 0.1) * dd, h + 0.002 + i * 0.006, 0.21, 0.28, [0, 0, 1], [Math.cos(i * 0.5 + 0.2), Math.sin(i * 0.5 + 0.2), 0]);
  } else if (k.rnd() < 0.8) tableTop(k, a, d, h, w, dd);
}

// an upholstered booth bench along a: dark plinth, a seat cushion with a rolled front, a channel-tufted back with a
// rolled top. faceD: +1 = the sitter faces +d
export function booth(k, a, d, w, faceD, col = '#a02828') {
  const s = faceD, a0 = a - w / 2, a1 = a + w / 2;
  k.box(a0, a1, d - 0.3, d + 0.3, 0, 0.3, '#2a1f18', { col: true });
  k.box(a0 + 0.02, a1 - 0.02, Math.min(d - s * 0.22, d + s * 0.26), Math.max(d - s * 0.22, d + s * 0.26), 0.3, 0.44, col, { pat: 17, noAO: true });
  k.tube([a0 + 0.02, d + s * 0.25, 0.4], [a1 - 0.02, d + s * 0.25, 0.4], 0.05, col, { seg: 8, pat: 17, k: 0.95 });
  const b0 = d - s * 0.38, b1 = d - s * 0.22;
  k.box(a0, a1, Math.min(b0, b1), Math.max(b0, b1), 0.3, 1.14, col, { pat: 17, k: 0.82, noAO: true });
  const n = Math.max(2, Math.round((w - 0.06) / 0.17)), sp = (w - 0.06) / n;
  for (let i = 0; i < n; i++) {
    const x = a0 + 0.03 + sp * (i + 0.5);
    k.tube([x, b1 + s * 0.01, 0.48], [x, b1 + s * 0.01, 1.08], sp * 0.46, col, { seg: 8, pat: 17, caps: true });
  }
  k.tube([a0, d - s * 0.3, 1.15], [a1, d - s * 0.3, 1.15], 0.085, col, { seg: 10, pat: 17, k: 0.9, caps: true });
  if (k.seat) {
    const ns = Math.max(1, Math.floor((w - 0.1) / 0.5)), ss = (w - 0.1) / ns;
    for (let i = 0; i < ns; i++) k.seat(a0 + 0.05 + ss * (i + 0.5), d - s * 0.04, 0.44, 0, s, 'booth', { stand: 0.62 });
  }
}
// a sofa: short wooden legs, frame, seat cushions with gaps, back cushions leaning back, arms with rolled tops.
// faceD: +1 = the sitter faces +d, -1 = faces -d
export function sofa(k, a, d, w, faceD, col) {
  const s = faceD, a0 = a - w / 2, a1 = a + w / 2, n = w > 1.7 ? 3 : w > 1.05 ? 2 : 1;
  k.colBox(a0, a1, d - 0.42, d + 0.42, 0.9);
  for (const [sa, sd] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(a + sa * (w / 2 - 0.08) - 0.025, a + sa * (w / 2 - 0.08) + 0.025, d + sd * 0.34 - 0.025, d + sd * 0.34 + 0.025, 0, 0.1, '#3a2a1e', { noAO: true });
  k.box(a0, a1, d - 0.42, d + 0.42, 0.1, 0.3, col, { k: 0.8, pat: 16, noAO: true });
  k.shadowRect(a0, a1, d - 0.42, d + 0.42, 0.18, 0.4);
  const ia0 = a0 + 0.17, ia1 = a1 - 0.17, cw = (ia1 - ia0) / n;
  const f0 = d - s * 0.24, f1 = d + s * 0.42;
  for (let i = 0; i < n; i++) {
    const c0 = ia0 + i * cw + 0.006, c1 = ia0 + (i + 1) * cw - 0.006;
    k.box(c0, c1, Math.min(f0, f1), Math.max(f0, f1), 0.3, 0.45, col, { pat: 16, k: 1.06, noAO: true });
    k.tube([c0, d + s * 0.4, 0.375], [c1, d + s * 0.4, 0.375], 0.075, col, { seg: 8, pat: 16, k: 1.0 });
    k.obox((c0 + c1) / 2, d - s * 0.26, 0.66, [1, 0, 0], [0, -s * 0.26, 0.966], (c1 - c0) / 2, 0.21, 0.08, col, { pat: 16, k: 0.98 });
    if (k.seat) k.seat((c0 + c1) / 2, d - s * 0.04, 0.45, 0, s, 'sofa', { stand: 0.72 });
  }
  const bb0 = d - s * 0.42, bb1 = d - s * 0.3;
  k.box(a0, a1, Math.min(bb0, bb1), Math.max(bb0, bb1), 0.3, 0.84, col, { pat: 16, k: 0.86, noAO: true });
  for (const e of [a0, a1 - 0.17]) {
    k.box(e, e + 0.17, d - 0.42, d + 0.42, 0.3, 0.6, col, { pat: 16, k: 0.92, noAO: true });
    k.tube([e + 0.085, d - 0.42, 0.6], [e + 0.085, d + 0.42, 0.6], 0.085, col, { seg: 8, pat: 16, k: 0.92, caps: true });
  }
}

// a potted plant: a tapered pot (terracotta, white glaze or charcoal) with soil, leaves on crossed double-sided cards
// (a fiddle-leaf fig on a short trunk when tall, else a fern or a leafy bush)
export function plant(k, a, d, s = 1) {
  const pot = k.pick(['#b5653a', '#ecebe6', '#3a3c40', '#c9b8a0']);
  const pr = 0.2 * s, ph = 0.42 * s;
  k.lathe(a, d, [[pr * 0.78, 0], [pr * 0.96, ph * 0.9], [pr * 1.06, ph * 0.92], [pr * 1.06, ph], [pr * 0.98, ph]], pot, { seg: 16, col: true, pat: pot === '#ecebe6' ? 10 : 0 });
  k.cyl(a, d, pr * 0.95, ph * 0.93, ph * 0.97, '#3a2a1e', { seg: 12, noAO: true });
  k.shadowDisc(a, d, pr * 0.95, 0.16 * s, 0.4);
  const tall = s >= 1.15, cell = tall ? 0 : (k.rnd() < 0.5 ? 0 : 1);
  let y0 = ph * 0.95, W = 0.85 * s, H = 0.9 * s;
  if (tall) {
    k.tube([a, d, ph * 0.9], [a + 0.02, d + 0.01, ph + 0.5 * s], 0.022 * s, '#5a4632', { seg: 6 });
    y0 = ph + 0.25 * s; W = 0.95 * s; H = 1.05 * s;
  }
  const t0 = k.r(0, Math.PI), tint = k.r(0.85, 1.1);
  for (let i = 0; i < 3; i++) {
    const t = t0 + (i * Math.PI) / 3, n = [Math.cos(t), Math.sin(t), 0];
    k.decal('leaves', cell, a, d, y0 + H / 2, W, H, n, [0, 0, 1], { k: tint });
    k.decal('leaves', cell, a, d, y0 + H / 2, W, H, [-n[0], -n[1], 0], [0, 0, 1], { k: tint * 0.9 });
  }
}

// ---------- clothes ----------
// one garment on its hanger at x along a rail that runs along `along` (the garment is thin along the rail), the rail
// at q = d across it, its top at y = top. type: 'tee', 'shirt', 'dress', 'coat', 'pants' (random when omitted)
export function garment(k, x, d, along, col, type = null, top = 1.62) {
  const t = type || k.pick(['tee', 'tee', 'shirt', 'shirt', 'dress', 'coat', 'pants']), ua = along === 'a';
  // B: a box by (along the rail t, across it w, up y); O: a box tilted away from vertical in the across-up plane
  const B = (t0, t1, w0, w1, y0, y1, c, o) => ua ? k.box(x + t0, x + t1, d + w0, d + w1, y0, y1, c, o) : k.box(d + w0, d + w1, x + t0, x + t1, y0, y1, c, o);
  const O = (wc, yc, ang, hw, hh, th, c, o) => k.obox(ua ? x : d + wc, ua ? d + wc : x, yc, ua ? [1, 0, 0] : [0, 1, 0], ua ? [0, Math.sin(ang), Math.cos(ang)] : [Math.sin(ang), 0, Math.cos(ang)], th, hh, hw, c, o);
  // bunched on the rail: thick enough to touch the next one, a little uneven
  const th = 0.034, jl = k.r(-0.03, 0.03), jw = k.r(-0.008, 0.008), tone = k.r(0.93, 1.04);
  const F = { noAO: true, pat: 16, k: tone }, y = top - 0.14;
  B(-0.003, 0.003, -0.003, 0.003, y + 0.02, top + 0.02, '#c9ccd0', { noAO: true, layer: 'metal' });
  if (t === 'tee') {
    B(-th, th, -0.21 + jw, 0.21 + jw, y - 0.66 + jl, y, col, F);
    for (const s of [-1, 1]) O(s * 0.25 + jw, y - 0.1, -s * 0.5, 0.05, 0.1, th * 0.85, col, { ...F, k: tone * 0.94 });
    B(-th - 0.002, th + 0.002, -0.06, 0.06, y - 0.03, y + 0.004, col, { ...F, k: tone * 0.8 });
  } else if (t === 'shirt') {
    B(-th, th, -0.2 + jw, 0.2 + jw, y - 0.72 + jl, y, col, F);
    for (const s of [-1, 1]) O(s * 0.235 + jw, y - 0.31, -s * 0.06, 0.035, 0.3, th * 0.8, col, { ...F, k: tone * 0.9 });
    B(-th - 0.002, th + 0.002, -0.07, 0.07, y - 0.035, y + 0.012, col, { ...F, k: tone * 0.82 });
  } else if (t === 'dress') {
    B(-th * 0.8, th * 0.8, -0.155 + jw, 0.155 + jw, y - 0.36, y, col, F);
    for (const s of [-1, 1]) O(s * 0.12 + jw, y - 0.36 - 0.29 + jl / 2, -s * 0.2, 0.125, 0.3 - jl / 2, th, col, { ...F, k: tone * (s > 0 ? 0.96 : 1) });
  } else if (t === 'coat') {
    B(-th * 1.25, th * 1.25, -0.23 + jw, 0.23 + jw, y - 1.0 + jl, y, col, F);
    for (const s of [-1, 1]) O(s * 0.26 + jw, y - 0.36, -s * 0.06, 0.035, 0.34, th, col, { ...F, k: tone * 0.88 });
    B(-th * 1.25 - 0.003, th * 1.25 + 0.003, -0.09, 0.09, y - 0.3, y + 0.01, col, { ...F, k: tone * 0.78 });
  } else {
    B(-0.006, 0.006, -0.2, 0.2, y + 0.005, y + 0.025, '#c9ccd0', { noAO: true, layer: 'metal' });
    B(-th * 0.8, th * 0.8, -0.18, 0.18, y - 0.08, y, col, { ...F, k: tone * 0.85 });
    for (const s of [-1, 1]) O(s * 0.095, y - 0.08 - 0.44 + jl / 2, -s * 0.04, 0.085, 0.44 - jl / 2, th * 0.8, col, F);
  }
}
// a run of garments along a rail from p0 to p1: colour runs of 3-6 of the same item
function hangRun(k, p0, p1, d, along, top, types, cols = GARMENT) {
  let x = p0 + 0.07;
  while (x < p1 - 0.06) {
    const col = k.pick(cols), t = k.pick(types), n = 3 + Math.floor(k.rnd() * 4);
    for (let i = 0; i < n && x < p1 - 0.06; i++) { garment(k, x, d, along, col, t, top); x += t === 'coat' ? 0.1 : 0.085; }
    x += 0.035;
  }
}
// a garment rail: two T feet, uprights, the bar, clothes in colour runs (along a at d)
export function clothesRack(k, a0, a1, d, opt = {}) {
  const h = opt.h || 1.66, types = opt.types || ['tee', 'shirt', 'dress', 'coat', 'pants'];
  k.colBox(a0, a1, d - 0.32, d + 0.32, 1.7);
  for (const e of [a0, a1]) {
    k.box(e - 0.016, e + 0.016, d - 0.3, d + 0.3, 0, 0.03, '#b9bdc2', { layer: 'metal', noAO: true });
    for (const s of [-1, 1]) k.cyl(e, d + s * 0.28, 0.022, 0, 0.02, '#2a2b2e', { seg: 6, noAO: true });
    k.tube([e, d, 0.03], [e, d, h + 0.02], 0.014, '#c9ccd0', { layer: 'metal', seg: 6 });
  }
  k.tube([a0, d, h], [a1, d, h], 0.012, '#d9dde3', { layer: 'metal', seg: 6 });
  k.shadowRect(a0, a1, d - 0.25, d + 0.25, 0.2, 0.3);
  hangRun(k, a0, a1, d, 'a', h - 0.04, types, opt.cols);
}
// a four-way rack: a centre post with four arms (thin along each arm) of hanging clothes
export function fourWay(k, a, d) {
  k.colBox(a - 0.8, a + 0.8, d - 0.8, d + 0.8, 1.6);
  k.lathe(a, d, [[0.3, 0], [0.29, 0.03], [0.05, 0.05]], '#b9bdc2', { seg: 16, layer: 'metal' });
  k.cyl(a, d, 0.022, 0.05, 1.55, '#c9ccd0', { seg: 8, layer: 'metal', noAO: true });
  const ht = [1.42, 1.5, 1.42, 1.5];
  for (let i = 0; i < 4; i++) {
    const F = FACES[i], h = ht[i];
    k.tube([a, d, h], [a + F[0] * 0.78, d + F[1] * 0.78, h], 0.011, '#d9dde3', { layer: 'metal', seg: 5 });
    const col = k.pick(GARMENT), t = k.pick(['tee', 'shirt', 'dress']);
    for (let x = 0.2; x < 0.74; x += 0.085) {
      if (F[0] !== 0) garment(k, a + F[0] * x, d, 'a', col, t, h - 0.04);
      else garment(k, d + F[1] * x, a, 'd', col, t, h - 0.04);
    }
  }
  k.shadowDisc(a, d, 0.55, 0.25, 0.3);
}
// a stack of folded clothes: slightly uneven layers in one colour (k varies) on (a, d) at y, w x dd, n high
function foldStack(k, a, d, y, w, dd, n, col) {
  for (let i = 0; i < n; i++) {
    const oa = k.r(-0.008, 0.008), od = k.r(-0.008, 0.008), yy = y + i * 0.034;
    k.box(a - w / 2 + oa, a + w / 2 + oa, d - dd / 2 + od, d + dd / 2 + od, yy, yy + 0.032, col, { noAO: true, pat: 16, k: i % 2 ? 0.94 : 1 });
  }
}
// a table of folded clothes: a wooden top on legs with a lower shelf, stacks on both
export function foldTable(k, a, d, w = 1.4, dd = 0.8, wood = '#c9a27c') {
  k.colBox(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, 0.8);
  k.box(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, 0.72, 0.76, wood, { noAO: true, pat: 2, sc: 0.7 });
  k.box(a - w / 2 + 0.05, a + w / 2 - 0.05, d - dd / 2 + 0.05, d + dd / 2 - 0.05, 0.2, 0.23, wood, { noAO: true, pat: 2, sc: 0.7, k: 0.9 });
  for (const [sa, sd] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(a + sa * (w / 2 - 0.04) - 0.025, a + sa * (w / 2 - 0.04) + 0.025, d + sd * (dd / 2 - 0.04) - 0.025, d + sd * (dd / 2 - 0.04) + 0.025, 0, 0.72, wood, { noAO: true, k: 0.82 });
  k.shadowRect(a - w / 2, a + w / 2, d - dd / 2, d + dd / 2, 0.15, 0.3);
  const nx = Math.max(1, Math.floor(w / 0.34)), nz = Math.max(1, Math.floor(dd / 0.34));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = a - w / 2 + (i + 0.5) * (w / nx), z = d - dd / 2 + (j + 0.5) * (dd / nz), col = k.pick(GARMENT);
    foldStack(k, x, z, 0.76, 0.28, 0.24, 2 + Math.floor(k.rnd() * 5), col);
    if (k.rnd() < 0.7) foldStack(k, x, z, 0.23, 0.28, 0.24, 2 + Math.floor(k.rnd() * 4), k.pick(GARMENT));
  }
}
// folded stacks as shelf stock (for shopfit.wallShelves' fill)
export const foldFill = (k) => (along, p0, p1, df, s, y, hMax, depth) => {
  for (let p = p0 + 0.02; p + 0.3 < p1; p += 0.33) {
    const n = Math.max(1, Math.min(Math.floor((hMax - 0.02) / 0.034), 2 + Math.floor(k.rnd() * 5))), col = k.pick(GARMENT), q = df - s * Math.min(depth, 0.3) / 2;
    if (along === 'a') foldStack(k, p + 0.15, q, y, 0.29, Math.min(depth, 0.3), n, col); else foldStack(k, q, p + 0.15, y, Math.min(depth, 0.3), 0.29, n, col);
  }
};
// a dress form wearing a top: round base, chrome pole, a shaped torso in the garment colour, linen shoulders and neck
// with a turned cap
export function mannequin(k, a, d, col) {
  k.colBox(a - 0.22, a + 0.22, d - 0.22, d + 0.22, 1.7);
  k.lathe(a, d, [[0.2, 0], [0.19, 0.02], [0.04, 0.04]], '#2a2b2e', { seg: 14, layer: 'metal' });
  k.cyl(a, d, 0.014, 0.04, 0.95, '#c9ccd0', { seg: 6, layer: 'metal', noAO: true });
  k.lathe(a, d, [[0.04, 0.92], [0.15, 0.96], [0.165, 1.04], [0.13, 1.18], [0.155, 1.3], [0.17, 1.38], [0.15, 1.44]], col, { seg: 14, pat: 16, top: false });
  k.lathe(a, d, [[0.15, 1.44], [0.11, 1.48], [0.045, 1.5], [0.04, 1.6], [0.05, 1.62], [0.0, 1.64]], '#e8e2d6', { seg: 12 });
  k.shadowDisc(a, d, 0.18, 0.12, 0.35);
}

// ---------- table settings ----------
// a tablecloth over a table top at h: the cloth on top and its drop on all four sides
export function tablecloth(k, a, d, w, dd, h, col = '#f4efe6') {
  const o = 0.04, drop = 0.28, F = { noAO: true, pat: 16, sc: 0.6 };
  k.box(a - w / 2 - o, a + w / 2 + o, d - dd / 2 - o, d + dd / 2 + o, h, h + 0.008, col, F);
  for (const s of [-1, 1]) {
    k.box(a - w / 2 - o, a + w / 2 + o, d + s * (dd / 2 + o) - 0.004, d + s * (dd / 2 + o) + 0.004, h - drop, h + 0.008, col, { ...F, k: 0.92 });
    k.box(a + s * (w / 2 + o) - 0.004, a + s * (w / 2 + o) + 0.004, d - dd / 2 - o, d + dd / 2 + o, h - drop, h + 0.008, col, { ...F, k: 0.92 });
  }
}
// a place setting on a table top at h for someone facing f (+1: sitting at the smaller d, facing +d): plate with a
// folded napkin, fork and knife either side, a wine glass and a water glass beyond the plate
export function placeSetting(k, a, d, h, f) {
  k.lathe(a, d, [[0.0, h], [0.1, h], [0.13, h + 0.012], [0.135, h + 0.017], [0.0, h + 0.009]], '#fbfaf6', { seg: 16, pat: 10, top: false });
  k.box(a - 0.07, a + 0.07, d - 0.035, d + 0.035, h + 0.009, h + 0.03, k.pick(['#d8c8a8', '#f4efe6', '#8a3b3b', '#2e4a5e']), { noAO: true, pat: 16 });
  for (const s of [-1, 1]) {
    k.box(a + s * f * 0.175 - 0.008, a + s * f * 0.175 + 0.008, d - 0.09, d + 0.09, h, h + 0.005, '#d9dde3', { layer: 'metal', noAO: true });
    if (s < 0) for (const t of [-0.006, 0.006]) k.box(a - f * 0.175 + t - 0.002, a - f * 0.175 + t + 0.002, d + f * 0.09, d + f * 0.12, h, h + 0.005, '#d9dde3', { layer: 'metal', noAO: true });
  }
  const ga = a + f * 0.12, gd = d + f * 0.17;
  k.lathe(ga, gd, [[0.032, h], [0.03, h + 0.004], [0.004, h + 0.01], [0.004, h + 0.09], [0.03, h + 0.12], [0.038, h + 0.17], [0.034, h + 0.2]], '#eef6f8', { seg: 10, layer: 'glass', top: false });
  k.lathe(ga - f * 0.09, gd + f * 0.03, [[0.03, h], [0.034, h + 0.1]], '#eef6f8', { seg: 10, layer: 'glass', top: false });
}
// a candle in a glass votive, its flame lit
export function candle(k, a, d, h) {
  k.lathe(a, d, [[0.03, h], [0.035, h + 0.07]], '#ffffff', { seg: 10, layer: 'glass', top: false });
  k.cyl(a, d, 0.025, h, h + 0.04, '#f4ecd8', { seg: 10, noAO: true });
  k.lathe(a, d, [[0.0, h + 0.04], [0.007, h + 0.05], [0.0, h + 0.07]], '#ffd27a', { seg: 6, layer: 'glow' });
}
