// The shop map: what every street front shows at night, for the ground to light and mirror it.
// A street front is the line 12.5 m off a street centre where the shop fronts stand. Each gets a row of texels, one
// per metre along it, in three bands: the lit shop windows (colour x brightness; alpha: (setback + 1) / 9, how far
// the front stands back from the line, 0 where there is none), the signs and neon tubes over them, and tall vertical neon (deco fins, corner tubes, LED edges, hotel
// blade signs; alpha: their top). The ground shader (engine/shaderlib.js GLSL_SHOPS) reads it for the light the shop
// windows spill on the pavement and for the reflections of windows, signs and neon in wet streets.
import * as THREE from 'three';
import { ATMO, SHOP_MAP } from '../engine/shaderlib.js';
import { CURB_H } from './layout.js';
import { KINDS } from './unitkinds.js';
import { signLook } from './units.js';
import { signTint } from './textures.js';
import { mulberry32 } from '../core/math.js';

const { W, LAT0, J0, BANDS, SCALE, PER_O, LINES, H } = SHOP_MAP;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const WARM = rgb('#fff1d6'), COOL = rgb('#f2f8ff'), SHOPLIT = [1.0, 0.88, 0.66];
// how bright a unit's room looks through its glass at night (about its lighting level in units.js)
const LIT = { store: 0.6, pharmacy: 0.62, liquor: 0.45, cafe: 0.42, restaurant: 0.42, diner: 0.52, pizza: 0.5, clothes: 0.55, electronics: 0.56,
  barber: 0.5, laundry: 0.52, gym: 0.46, bank: 0.46, surf: 0.5, office: 0.5, apartment: 0.36, hotel: 0.32, tattoo: 0.42, bar: 0.26, club: 0.34,
  arcade: 0.38, vacant: 0.03 };
const COOLK = new Set(['store', 'pharmacy', 'laundry', 'electronics', 'gym', 'office']);
const roomColor = (kind) => kind === 'club' ? rgb('#ff4fd8') : kind === 'arcade' ? rgb('#c46bff') : kind === 'bar' ? rgb('#ffc890') : COOLK.has(kind) ? COOL : WARM;

// facades: buildings.js shopFacades; units: buildings.js units; signs: the extra shop signs (props.js draws them)
export function buildShopStrip(facades, units, signs) {
  const acc = new Float32Array(W * H * 3);
  const sbv = new Float32Array(W * LINES).fill(-1);   // setback per texel of each line (-1: no front there)
  const taken = new Uint8Array(W * LINES);            // texels a unit's own windows fill
  const tops = new Float32Array(W * LINES);           // the tallest vertical neon per texel
  // the front line of a wall at coordinate pos (z for o = 0, x for o = 1) whose outward normal points along n (+-1)
  const lineOf = (o, pos, n) => {
    const j = Math.round((pos + n * 12.5) / 100), s = n > 0 ? -1 : 1;
    const sb = s * (pos - j * 100) - 12.5;
    if (Math.abs(j) > J0 || sb < -0.6 || sb > 8) return null;
    return { row: o * PER_O + (j + J0) * 2 + (s > 0 ? 1 : 0), sb: Math.max(0, sb) };
  };
  const texels = (l0, l1, fn) => {
    const a = Math.max(l0, LAT0), b = Math.min(l1, LAT0 + W);
    for (let k = Math.floor(a - LAT0); k < Math.ceil(b - LAT0); k++) {
      const cov = Math.min(b, LAT0 + k + 1) - Math.max(a, LAT0 + k);
      if (cov > 0) fn(k, cov);
    }
  };
  // colour c x brightness I over [l0, l1] of a band (box-filtered: a texel half covered gets half)
  const add = (L, band, l0, l1, c, I, skipTaken = false) => texels(l0, l1, (k, cov) => {
    if (skipTaken && taken[L.row * W + k]) return;
    const i = ((L.row * BANDS + band) * W + k) * 3;
    acc[i] += c[0] * I * cov; acc[i + 1] += c[1] * I * cov; acc[i + 2] += c[2] * I * cov;
  });
  const front = (L, l0, l1) => texels(l0, l1, (k, cov) => { const q = L.row * W + k; if (cov > 0.3 && (sbv[q] < 0 || L.sb < sbv[q])) sbv[q] = L.sb; });
  const tall = (L, lat, wd, c, I, top) => {
    add(L, 2, lat - wd / 2, lat + wd / 2, c, I);
    texels(lat - 0.6, lat + 0.6, (k) => { const q = L.row * W + k; tops[q] = Math.max(tops[q], top); });
  };

  // 1. units: their own windows (the colour of their lighting) and signs (neon bright, light boxes less, boards dim)
  for (const u of units) {
    const F = u.F, o = Math.abs(F.iz) > 0.5 ? 0 : 1;
    const L = lineOf(o, o === 0 ? F.oz : F.ox, o === 0 ? -F.iz : -F.ix);
    if (!L) continue;
    const c0 = o === 0 ? F.ox : F.oz, ra = o === 0 ? F.rx : F.rz;
    const span = (a0, a1) => { const p = c0 + ra * a0, q = c0 + ra * a1; return [Math.min(p, q), Math.max(p, q)]; };
    const [w0, w1] = span(-u.uw / 2 + 0.25, u.uw / 2 - 0.25);
    front(L, w0 - 0.25, w1 + 0.25);
    texels(w0 - 0.25, w1 + 0.25, (k) => { taken[L.row * W + k] = 1; });
    add(L, 0, w0, w1, roomColor(u.kind), LIT[u.kind] ?? 0.45);
    const sw = Math.min(u.uw - 1.2, 6.5), [s0, s1] = span(-sw / 2, sw / 2), look = signLook(u.kind);
    if (look[0] === 'neon') add(L, 1, s0, s1, rgb(KINDS[u.kind].color), 0.55);
    else if (look[0] === 'box') add(L, 1, s0, s1, rgb(look[1]), 0.3);
    else add(L, 1, s0, s1, WARM, 0.03);
  }
  // 2. buildings: the shop floor's bays (most lit, as in the facade shader), deco neon, LED edges
  for (const f of facades) {
    const [X0, Z0, X1, Z1] = f.R;
    for (const fi of f.faces) {
      const o = fi < 2 ? 1 : 0, n = fi === 0 || fi === 2 ? 1 : -1;
      const L = lineOf(o, [X1, X0, Z1, Z0][fi], n);
      if (!L) continue;
      const m0 = fi < 2 ? Z0 : X0, m1 = fi < 2 ? Z1 : X1, l0 = m0 + f.r, l1 = m1 - f.r, w = l1 - l0;
      if (w < 1) continue;
      front(L, l0, l1);
      if (f.win) {
        // bays two cells wide, centred on the run (only whole cells carry windows)
        const cw = f.bw / 2, nb = Math.floor((Math.floor((w + 1e-4) / cw) * cw) / f.bw + 1e-3);
        const st = l0 + (w - nb * f.bw) / 2, rnd = mulberry32(Math.floor(f.seed * 1e7) + fi * 7919);
        for (let k = 0; k < nb; k++) if (rnd() < 0.85) add(L, 0, st + (k + 0.07) * f.bw, st + (k + 0.93) * f.bw, SHOPLIT, 0.3, true);
      }
      if (f.deco) {
        if (f.decoFull) add(L, 1, l0, l1, f.deco, 0.17);
        for (const fn of f.fins) if (fn.fi === fi) tall(L, m0 + fn.a, 0.1, f.deco, 1.8, fn.top);
        for (const cn of f.corners) { const lat = fi < 2 ? cn.z : cn.x; if (lat > m0 - 0.6 && lat < m1 + 0.6) tall(L, lat, 0.1, f.deco, 1.8, cn.top); }
      }
      for (const ld of f.leds) { const lat = fi < 2 ? ld.z : ld.x; if (lat > m0 - 0.6 && lat < m1 + 0.6) tall(L, lat, 0.12, ld.c, 1.8, ld.top); }
    }
  }
  // 3. the other signs on the shop floors, and the hotels' blade signs
  for (const s of signs) {
    if (s.idx === 32 || s.idx === 33) continue;   // hospital / police, high up on their buildings
    const o = s.nx !== 0 ? 1 : 0, n = o === 1 ? s.nx : s.nz;
    const L = lineOf(o, (o === 1 ? s.x : s.z) - n * (s.blade ? 0.9 : 0.12), n);   // the wall behind it
    if (!L) continue;
    const lat = o === 1 ? s.z : s.x, [style, hex] = signTint(s.idx);
    if (s.blade) tall(L, lat, 0.5, rgb(hex), 0.6, s.y + s.h / 2 - CURB_H);
    else add(L, 1, lat - s.w / 2, lat + s.w / 2, rgb(hex), style === 'neon' ? 0.55 : 0.3);
  }
  // pack: rgb / SCALE in bytes; band 0 alpha = (setback + 1) / 9 (0: no front), band 2 alpha = top / 80
  const data = new Uint8Array(W * H * 4);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let row = 0; row < LINES; row++) {
    for (let band = 0; band < BANDS; band++) {
      for (let k = 0; k < W; k++) {
        const i = (row * BANDS + band) * W + k, q = row * W + k;
        data[i * 4] = byte(acc[i * 3] / SCALE); data[i * 4 + 1] = byte(acc[i * 3 + 1] / SCALE); data[i * 4 + 2] = byte(acc[i * 3 + 2] / SCALE);
        data[i * 4 + 3] = band === 0 ? (sbv[q] < 0 ? 0 : byte((sbv[q] + 1) / 9)) : band === 2 ? byte(tops[q] / 80) : 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  ATMO.uShopTex.value = tex;
  return tex;
}
