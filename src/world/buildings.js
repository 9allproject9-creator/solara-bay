// Procedural buildings. Geometry is plain boxes / cylinders merged per city chunk; all facade detail
// (window grids, glass, spandrels, shop fronts, lit interiors at night, frame bevels) is generated in
// the fragment shader from metric UVs, so it stays crisp at any distance and costs no textures.
import * as THREE from 'three';
import { atmoMat, GLSL_NOISE, GLSL_LAMPS } from '../engine/shaderlib.js';
import { CURB_H, LOT_HALF, BT, CELL } from './layout.js';
import { mulberry32, srgb } from '../core/math.js';

import { KINDS, pickKind, LOBBY_FOR } from './unitkinds.js';
export const UNITS_U = { value: new Array(32).fill(0) };
export const UNIT_H = 4.6;

export const STYLE = { GLASS: 0, OFFICE: 1, RESI: 2, SHOP: 3, DECO: 4, HOUSE: 5, PLAIN: 8, ROOF: 9 };

const PAL = {
  glassFrame: ['#1d2126', '#2c3036', '#8d949c', '#b9bec4', '#3a3f46'],
  glassTint: ['#1f4552', '#17284d', '#4a3622', '#5a6f82', '#164035', '#2b3f5c', '#3d4a52'],
  office: ['#b9ab93', '#d6d3cb', '#8b8f96', '#4a4b50', '#9a6a52', '#c9bba2', '#7d8a8c'],
  resi: ['#e5ddd0', '#c9c2b8', '#d9a88f', '#e8d7a8', '#b8c4c8', '#a99c8e', '#f0e8dc'],
  shop: ['#8c3f2d', '#c99a4b', '#3f7a74', '#e6e0d2', '#b4a48a', '#6d4c7d', '#cf6e4a', '#4e6c8f'],
  deco: ['#f4c6c3', '#bfe8d6', '#f7ebc5', '#c5dcf2', '#ddd0f2', '#f8d2b0', '#f2f2ea'],
  plainRoof: ['#5c5a57', '#6b6864', '#4c4b49'],
};

const FACADE_FN = /* glsl */`
uniform float uNight, uLitRatio, uTime, uWet;
float hashF(vec2 p){ return hash12(p); }
// returns window-ness in [0,1] for a cell-local coordinate
// interior mapping: a virtual room behind every window (back wall, floor, ceiling, side walls)
vec3 roomColor(vec2 cf, vec2 ci, float seed, vec3 V, vec3 T, vec3 Nw, float cw, float fh, float D, out float ceilL){
  vec3 vt = vec3(dot(V, T), V.y, -dot(V, Nw));
  vt.z = max(vt.z, 0.03);
  vec3 p = vec3(cf.x * cw, cf.y * fh, 0.0);
  float tx = vt.x > 0.0 ? (cw - p.x) / vt.x : (vt.x < 0.0 ? -p.x / vt.x : 1e5);
  float ty = vt.y > 0.0 ? (fh - p.y) / vt.y : (vt.y < 0.0 ? -p.y / vt.y : 1e5);
  float tz = D / vt.z;
  float t = min(min(tx, ty), tz);
  vec3 h = p + vt * t;
  float r1 = hash12(ci + seed * 51.0), r2 = hash12(ci * 1.9 + seed * 13.0);
  vec3 wallC = r1 < 0.3 ? vec3(0.74, 0.68, 0.58) : (r1 < 0.55 ? vec3(0.62, 0.66, 0.68) : (r1 < 0.8 ? vec3(0.72, 0.6, 0.5) : vec3(0.54, 0.62, 0.56)));
  vec3 floorC = r2 < 0.5 ? vec3(0.34, 0.23, 0.15) : vec3(0.3, 0.3, 0.32);
  vec3 c;
  ceilL = 0.0;
  if (t == tz) {
    vec2 uv = vec2(h.x / cw, h.y / fh);
    c = wallC;
    float f0 = 0.1 + 0.35 * r2, f1 = f0 + 0.3 + 0.25 * r1;
    float furn = step(f0, uv.x) * step(uv.x, f1) * step(uv.y, 0.26 + 0.1 * r1);
    c = mix(c, r1 < 0.5 ? vec3(0.22, 0.17, 0.14) : vec3(0.17, 0.21, 0.3), furn);
    float pic = step(0.22, uv.x) * step(uv.x, 0.46) * step(0.48, uv.y) * step(uv.y, 0.72) * step(0.45, r2);
    c = mix(c, vec3(0.55, 0.32, 0.26) * (0.6 + r1), pic);
    float door = step(0.72, uv.x) * step(uv.x, 0.9) * step(uv.y, 0.78) * step(0.62, r1);
    c = mix(c, c * 0.5, door);
  } else if (t == ty) {
    if (vt.y > 0.0) {
      c = vec3(0.82, 0.82, 0.8);
      vec2 uv = vec2(h.x / cw, h.z / D);
      ceilL = step(abs(uv.x - 0.5), 0.2) * step(abs(uv.y - 0.4), 0.16);
    } else c = floorC * (0.85 + 0.15 * step(0.5, fract(h.x * 1.7)));
  } else {
    c = wallC * 0.82;
  }
  return c * (1.0 - (h.z / D) * 0.5);
}
// ground-floor shop seen through its window (interior mapping like roomColor, plus a counter plane): stocked
// shelves, clothes rails, a cafe, an electronics store with glowing screens, or a shuttered empty unit
vec3 shopPalette(float h){
  return h < 0.2 ? vec3(0.78, 0.18, 0.14) : h < 0.4 ? vec3(0.95, 0.72, 0.16) : h < 0.55 ? vec3(0.18, 0.42, 0.75) : h < 0.7 ? vec3(0.2, 0.6, 0.32) : h < 0.85 ? vec3(0.92, 0.9, 0.86) : vec3(0.55, 0.25, 0.6);
}
vec3 shopWall(vec2 uv, float kind, float r1, vec2 cell, out float glow){
  glow = 0.0;
  vec3 wall = mix(vec3(0.82, 0.8, 0.76), vec3(0.62, 0.55, 0.48), step(0.5, r1));
  if (kind < 1.0) { // grocery / convenience: shelves of packs at their real size (about 15 x 25 cm), each its own
    // height, a price strip on every shelf edge, the top shelf only half stocked
    float rows = 8.0; float ry = fract(uv.y * rows); float row = floor(uv.y * rows);
    float bar = step(ry, 0.07);
    float strip = step(0.07, ry) * step(ry, 0.1);
    float px = floor(uv.x * 58.0), fx = fract(uv.x * 58.0);
    float hp = hash12(vec2(px, row) + cell * 3.1);
    float ph = 0.45 + 0.45 * hash12(vec2(px * 1.3, row + 7.0));
    float filled = step(ry, 0.1 + ph * 0.85) * step(0.1, ry) * step(row < 6.5 ? 0.0 : 0.5, hash12(vec2(px, row * 3.0)));
    vec3 prod = mix(shopPalette(hp), vec3(0.85, 0.82, 0.76), 0.25) * (0.62 + 0.3 * hash12(vec2(px * 1.7, row)));
    prod *= 0.85 + 0.15 * step(0.5, fract(ry * 6.0 + hp));
    float gap = step(0.84, fx) + step(fx, 0.04);
    vec3 shelfBack = vec3(0.3, 0.31, 0.33);
    vec3 c = mix(shelfBack, prod, filled * (1.0 - clamp(gap, 0.0, 1.0) * 0.8));
    c = mix(c, vec3(0.86, 0.86, 0.84), strip);
    c = mix(c, vec3(0.42, 0.43, 0.45), bar);
    return uv.y < 0.86 ? c : wall;
  } else if (kind < 2.0) { // clothes: a rail of hanging garments + a poster above
    float hang = step(0.18, uv.y) * step(uv.y, 0.6);
    float gx = floor(uv.x * 18.0);
    float len = 0.18 + 0.2 * hash12(vec2(gx, 7.0) + cell);
    vec3 cloth = shopPalette(hash12(vec2(gx, 2.0) + cell * 1.3)) * 0.85;
    float g = hang * step(0.6 - len - 0.2, uv.y) * step(0.1, fract(uv.x * 18.0));
    vec3 c = mix(wall, cloth, g);
    c = mix(c, vec3(0.2), step(abs(uv.y - 0.6), 0.012));
    float poster = step(0.3, uv.x) * step(uv.x, 0.7) * step(0.68, uv.y) * step(uv.y, 0.92);
    c = mix(c, mix(vec3(0.9, 0.5, 0.45), vec3(0.3, 0.45, 0.7), step(0.5, r1)) * (0.7 + 0.3 * vnoise(uv * 12.0)), poster);
    return c;
  } else if (kind < 3.0) { // cafe: wood panelling, menu board, warm
    vec3 wood = vec3(0.42, 0.26, 0.15) * (0.85 + 0.2 * vnoise(vec2(uv.x * 40.0, uv.y * 3.0)));
    vec3 c = uv.y < 0.42 ? wood : vec3(0.86, 0.78, 0.64);
    float board = step(0.18, uv.x) * step(uv.x, 0.82) * step(0.55, uv.y) * step(uv.y, 0.85);
    float lines = step(0.55, fract(uv.y * 26.0)) * step(0.2, fract(uv.x * 7.0 + floor(uv.y * 26.0) * 0.37)) * 0.6;
    c = mix(c, mix(vec3(0.06, 0.07, 0.07), vec3(0.85), lines), board);
    glow = board * lines * 0.3;
    return c;
  } else if (kind < 4.0) { // electronics: dark wall of lit screens
    vec2 g = fract(uv * vec2(6.0, 4.0)); vec2 gi = floor(uv * vec2(6.0, 4.0));
    float scr = step(0.08, g.x) * step(g.x, 0.92) * step(0.12, g.y) * step(g.y, 0.88) * step(0.25, uv.y) * step(uv.y, 0.9);
    vec3 img = mix(vec3(0.2, 0.5, 0.95), vec3(0.95, 0.4, 0.6), hash12(gi + cell)) * (0.6 + 0.4 * vnoise(uv * 20.0 + gi));
    glow = scr * 0.9;
    return mix(vec3(0.07, 0.07, 0.08), img, scr);
  }
  // shuttered / for lease
  float slat = step(0.5, fract(uv.y * 30.0));
  vec3 c = mix(vec3(0.44, 0.45, 0.46), vec3(0.36, 0.37, 0.38), slat);
  return uv.y < 0.92 ? c : wall * 0.6;
}
vec3 shopRoom(vec2 cf, vec2 ci, float seed, vec3 V, vec3 T, vec3 Nw, float cw, float fh, float D, out float ceilL, out float glowOut){
  vec3 vt = vec3(dot(V, T), V.y, -dot(V, Nw));
  vt.z = max(vt.z, 0.03);
  vec3 p = vec3(cf.x * cw, cf.y * fh, 0.0);
  float r1 = hash12(ci + seed * 51.0), r2 = hash12(ci * 1.9 + seed * 13.0);
  float kind = floor(r1 * 5.0);
  glowOut = 0.0; ceilL = 0.0;
  if (kind > 3.5) { float gl; vec3 c = shopWall(cf, kind, r2, ci, gl); glowOut = -1.0; return c * 0.8; } // shutter right behind the glass (closed: unlit)
  // counter plane part-way in (not for clothes)
  float zc = D * 0.4;
  float tcn = zc / vt.z; vec3 hc = p + vt * tcn;
  float tx = vt.x > 0.0 ? (cw - p.x) / vt.x : (vt.x < 0.0 ? -p.x / vt.x : 1e5);
  float ty = vt.y > 0.0 ? (fh - p.y) / vt.y : (vt.y < 0.0 ? -p.y / vt.y : 1e5);
  float tz = D / vt.z;
  float t = min(min(tx, ty), tz);
  if (kind != 1.0 && tcn < t && hc.y < fh * 0.22 && hc.x > cw * (0.12 + 0.3 * r2) && hc.x < cw * (0.62 + 0.3 * r2)) {
    vec3 cc = kind == 2.0 ? vec3(0.36, 0.22, 0.13) : vec3(0.2, 0.2, 0.22);
    return cc * (0.9 + 0.1 * step(fh * 0.2, hc.y));
  }
  vec3 h = p + vt * t;
  vec3 c;
  if (t == tz) {
    float gl; c = shopWall(vec2(h.x / cw, h.y / fh), kind, r2, ci, gl); glowOut = gl;
  } else if (t == ty) {
    if (vt.y > 0.0) {
      c = vec3(0.86, 0.86, 0.84);
      vec2 g = fract(vec2(h.x / 1.2, h.z / 1.2));
      ceilL = step(abs(g.x - 0.5), 0.3) * step(abs(g.y - 0.5), 0.12);
    } else {
      vec2 q = floor(vec2(h.x, h.z) / 0.6);
      c = (kind == 2.0 ? vec3(0.3, 0.2, 0.12) : vec3(0.62, 0.6, 0.57)) * (0.85 + 0.15 * mod(q.x + q.y, 2.0));
    }
  } else {
    // side walls: shelving for the grocery / electronics, plain otherwise
    float gl; c = (kind == 0.0 || kind == 3.0) ? shopWall(vec2(h.z / D, h.y / fh), kind, r2, ci + 9.0, gl) * 0.8 : vec3(0.7, 0.68, 0.64) * 0.8;
    glowOut = (kind == 3.0) ? gl * 0.6 : 0.0;
  }
  return c * (1.0 - (h.z / D) * 0.35);
}
float winMask(vec2 cf, vec2 marg, float soft){
  float wx = smoothstep(marg.x - soft, marg.x + soft, cf.x) * smoothstep(marg.x - soft, marg.x + soft, 1.0 - cf.x);
  float wy = smoothstep(marg.y - soft, marg.y + soft, cf.y) * smoothstep(marg.y * 0.7 - soft, marg.y * 0.7 + soft, 1.0 - cf.y);
  return wx * wy;
}
// The window opening of a cw x fh cell (x0, y0, x1, y1 in metres from the cell's lower left) and how deep the glass
// sits behind the wall face, per building style and window type: curtain walls are nearly flush (the gap between
// openings is the mullion), offices have deep punched windows, classic stone buildings the deepest reveals.
void openingFor(float style, float wt, float cw, float fh, out vec4 o, out float rd){
  vec2 marg;
  if (style < 0.5) { marg = vec2(0.035, 0.08); rd = 0.06; }
  else if (style < 1.5) { marg = vec2(0.2, 0.2); rd = 0.26; }
  else if (style < 2.5) { marg = vec2(0.24, 0.26); rd = 0.2; }
  else if (style < 3.5) { marg = vec2(0.22, 0.24); rd = 0.17; }
  else if (style < 4.5) { marg = vec2(0.28, 0.2); rd = 0.15; }
  else { marg = vec2(0.28, 0.2); rd = 0.12; }
  if (wt > 0.5 && wt < 1.5) { marg = vec2(0.0, 0.3); rd = 0.15; }        // ribbon windows
  else if (wt > 1.5 && wt < 2.5) { marg = vec2(0.3, 0.13); rd = 0.32; }  // tall classic windows
  o = vec4(marg.x * cw, marg.y * fh, (1.0 - marg.x) * cw, (1.0 - marg.y * 0.7) * fh);
}
// A view ray entering the opening o at p on the wall face, going vt (facade space: x along the facade, y up, z into
// the wall), meets the glass at depth rd or first one of the reveals (the jambs, the sill, the soffit of the lintel).
// Returns 1 for glass, 2 for a reveal; hp = the point hit (z = its depth), rn = the reveal's normal.
float recessHit(vec2 p, vec4 o, float rd, vec3 vt, bool sides, out vec3 hp, out vec3 rn){
  float tg = rd / vt.z, tx = 1e5, ty = 1e5;
  if (sides) { if (vt.x > 1e-4) tx = (o.z - p.x) / vt.x; else if (vt.x < -1e-4) tx = (o.x - p.x) / vt.x; }
  if (vt.y > 1e-4) ty = (o.w - p.y) / vt.y; else if (vt.y < -1e-4) ty = (o.y - p.y) / vt.y;
  rn = vec3(0.0);
  if (tg <= tx && tg <= ty) { hp = vec3(p, 0.0) + vt * tg; return 1.0; }
  if (tx < ty) { hp = vec3(p, 0.0) + vt * tx; rn = vec3(vt.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0); }
  else { hp = vec3(p, 0.0) + vt * ty; rn = vec3(0.0, vt.y > 0.0 ? -1.0 : 1.0, 0.0); }
  return 2.0;
}
// Direct light reaching a point inside the recess: the ray toward the light (Lt, facade space) has to leave through
// the opening - the lintel shades the top of the glass when the sun is high, a jamb the side when it is low.
float recessShade(vec3 hp, vec4 o, vec3 Lt, bool sides){
  if (hp.z < 0.002) return 1.0;
  if (Lt.z > -0.02) return 0.0;
  vec2 e = hp.xy + Lt.xy * (hp.z / -Lt.z);
  float k = 0.025;
  float s = smoothstep(o.y - k, o.y + k, e.y) * smoothstep(o.w + k, o.w - k, e.y);
  if (sides) s *= smoothstep(o.x - k, o.x + k, e.x) * smoothstep(o.z + k, o.z - k, e.x);
  return s;
}
// Other towers reflected in a window (the sky probe alone made every glass tower mirror an empty sky): a skyline
// around the horizon of the reflected ray, hazy by day, dark with a scatter of lit windows at night; the street
// below it. rgb = radiance, a = coverage.
vec4 cityReflect(vec3 R, float seed, vec3 fogC){
  float e = R.y;
  if (e > 0.36) return vec4(0.0);
  float az = atan(R.z, R.x);
  vec2 cs = vec2(cos(az), sin(az));
  float h1 = vnoise(cs * 3.2 + seed * 31.0);
  float h2 = vnoise(cs * 9.0 + seed * 17.0 + 4.1);
  float sky = 0.02 + 0.22 * h1 * h1 + 0.1 * step(0.55, h2) * h2;
  float m = 1.0 - smoothstep(sky - 0.006, sky + 0.006, e);
  vec2 wq = vec2(az * 150.0, e * 170.0);
  float lit = step(0.7, hash12(floor(wq) + seed * 7.0)) * step(0.35, fract(wq.x)) * step(0.4, fract(wq.y));
  vec3 col = fogC * (0.3 + 0.25 * h2) * (1.0 - uNight * 0.85) + vec3(1.0, 0.72, 0.42) * lit * uNight * 1.1;
  col = mix(col, fogC * 0.1 + vec3(0.015), smoothstep(0.0, -0.1, e));
  return vec4(col, m);
}
`;

function facadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  return atmoMat(m, 'facade', (sh) => {
    sh.uniforms.uUnits = UNITS_U;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aFac; attribute vec4 aBld; attribute vec3 aCol; attribute vec3 aTint; attribute vec4 aCut; attribute vec2 aCutId; attribute vec2 aMat;
        varying vec2 vMat; varying vec2 vFac; varying vec4 vBld; varying vec3 vCol; varying vec3 vTint; varying vec3 vWP; varying vec3 vWN; varying vec4 vCut; varying vec2 vCutId;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = aFac; vBld = aBld; vCol = aCol; vTint = aTint; vCut = aCut; vCutId = aCutId; vMat = aMat;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vFac; varying vec4 vBld; varying vec3 vCol; varying vec3 vTint; varying vec3 vWP; varying vec3 vWN; varying vec4 vCut; varying vec2 vCutId; varying vec2 vMat;
        uniform float uUnits[32];
        uniform vec3 uLightDir;
        vec4 gCityRefl = vec4(0.0);
        ${GLSL_NOISE}
        ${GLSL_LAMPS}
        ${FACADE_FN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vFac.y < ${UNIT_H.toFixed(2)} && (vCutId.x > 0.5 || vCutId.y > 0.5)) {
          float cid = 0.0;
          if (vCutId.x > 0.5 && vFac.x > vCut.x && vFac.x < vCut.y) cid = vCutId.x;
          if (vCutId.y > 0.5 && vFac.x > vCut.z && vFac.x < vCut.w) cid = vCutId.y;
          if (cid > 0.5) { for (int i = 0; i < 32; i++) { if (abs(uUnits[i] - cid) < 0.5) discard; } }
        }
        float style = vBld.y;
        float seed = vBld.x;
        vec3 albedo = vCol;
        float rough = 0.85;
        float metal = 0.0;
        vec3 emis = vec3(0.0);
        vec3 bumpN = vec3(0.0);
        vec3 nOver = vec3(0.0);
        float nOverK = 0.0;
        float hgt = vFac.y;
        if (style > 8.5) {
          // roof: gravel / membrane
          vec2 rp = vWP.xz;
          float n = fbm3(rp * 0.8);
          albedo = vCol * (0.7 + 0.35 * n);
          float seam = aaband(fract(rp.x / 2.0), 0.0, 0.03);
          albedo *= 1.0 - seam * 0.2;
          rough = mix(0.92, 0.4, uWet);
          albedo *= mix(1.0, 0.65, uWet);
        } else if (style > 7.5) {
          float n = vnoise(vec2(vFac.x * 1.3, hgt * 0.7));
          albedo = vCol * (0.85 + 0.2 * n);
          rough = 0.9;
        } else {
          float fh = vBld.z, cw = vBld.w, wt = vMat.y;
          bool isHouse = abs(style - 5.0) < 0.5;
          bool ground = hgt < 4.6 && !isHouse && wt < 2.5;
          bool ribbon = wt > 0.5 && wt < 1.5 && !ground;
          bool tall = wt > 1.5 && wt < 2.5 && !ground;
          vec2 cell = vec2(vFac.x / cw, (hgt - (isHouse ? 0.35 : 4.6)) / fh);
          vec2 ci = floor(cell);
          vec2 cf = fract(cell);
          vec2 fw2 = fwidth(cell);
          float fw = max(fw2.x, fw2.y);
          float fade = smoothstep(0.25, 0.7, fw);
          float pf = max(max(fwidth(vFac.x), fwidth(hgt)), 1e-4);   // pixel footprint (m)
          // ---- the opening of this cell (metres), its reveal depth ----
          float bw = cw, bh = fh;
          vec2 pc = cf * vec2(cw, fh);
          vec4 o; float rd;
          openingFor(style, wt, cw, fh, o, rd);
          float winAvg = (o.z - o.x) * (o.w - o.y) / (cw * fh);
          float rnd = hash12(ci + seed * 137.0);
          float floorR = hash12(vec2(ci.y, seed * 91.0));
          float lit = step(rnd, uLitRatio * (0.35 + 1.3 * floorR));
          if (ground) {
            // ground floor: shop-window bays two cells wide between piers, on a granite plinth, under a fascia
            bw = cw * 2.0; bh = 4.6;
            float gx = vFac.x / bw;
            ci = vec2(floor(gx), -1.0);
            pc = vec2(fract(gx) * bw, hgt);
            o = vec4(0.07 * bw, 0.42, 0.93 * bw, 3.62);
            rd = 0.34;
            winAvg = 0.6;
            rnd = hash12(ci + seed * 17.0);
            lit = step(rnd, 0.85);
            fade *= 0.3;
          }
          bool noWin = (vMat.x > 5.5 && !ground) || wt > 2.5;     // mural wall / warehouse
          if (noWin) winAvg = 0.0;
          lit = mix(lit, uLitRatio * (ground ? 0.85 : 1.0), fade);
          rd *= 1.0 - smoothstep(0.05, 0.22, fw);                   // far away the reveals would only shimmer
          // ---- the view ray in facade space: x along the facade, y up, z into the wall ----
          vec3 Nw = normalize(vWN);
          vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), Nw) + vec3(1e-5));
          vec3 Vd = normalize(vWP - cameraPosition);
          vec3 vt = vec3(dot(Vd, T), Vd.y, -dot(Vd, Nw));
          vt.z = max(vt.z, 0.03);
          vec3 Lt = vec3(dot(uLightDir, T), uLightDir.y, -dot(uLightDir, Nw));
          float openS = noWin ? 0.0 : (ribbon ? 1.0 : smoothstep(o.x - pf, o.x + pf, pc.x) * smoothstep(o.z + pf, o.z - pf, pc.x))
            * smoothstep(o.y - pf, o.y + pf, pc.y) * smoothstep(o.w + pf, o.w - pf, pc.y);
          vec3 hp = vec3(pc, 0.0), rn = vec3(0.0);
          float hitK = 0.0;                                         // 0 wall, 1 glass, 2 reveal
          if (openS > 0.0 && fade < 0.99) hitK = rd > 0.004 ? recessHit(pc, o, rd, vt, !ribbon, hp, rn) : 1.0;
          float glassK = hitK > 0.5 && hitK < 1.5 ? 1.0 : 0.0;
          float revK = hitK > 1.5 ? openS : 0.0;
          // ---- frames, mullions, transoms and glazing bars, at the glass ----
          vec2 q = hp.xy - o.xy, S = o.zw - o.xy;
          float edgeD = ribbon ? min(q.y, S.y - q.y) : min(min(q.x, S.x - q.x), min(q.y, S.y - q.y));
          float frm = 0.0;
          if (glassK > 0.5 && style > 0.5) {
            float fwid = ground ? 0.07 : tall ? 0.06 : 0.045;
            frm = 1.0 - smoothstep(fwid - pf, fwid + pf, edgeD);
            if (ribbon) frm = max(frm, 1.0 - smoothstep(0.03 - pf, 0.03 + pf, abs(fract(hp.x / cw + 0.5) - 0.5) * cw));
            else if (ground) {
              frm = max(frm, 1.0 - smoothstep(0.035 - pf, 0.035 + pf, abs(q.y - 2.55)));
              if (S.x > 4.0) frm = max(frm, 1.0 - smoothstep(0.035 - pf, 0.035 + pf, abs(q.x - S.x * 0.5)));
            } else if (tall) {
              float dx = abs(q.x - S.x * 0.5), dy = min(abs(q.y - S.y / 3.0), abs(q.y - S.y * 2.0 / 3.0));
              frm = max(frm, 1.0 - smoothstep(0.022 - pf, 0.022 + pf, min(dx, dy)));
            } else {
              if (S.x > 1.25) frm = max(frm, 1.0 - smoothstep(0.03 - pf, 0.03 + pf, abs(q.x - S.x * 0.5)));
              if (style > 1.5) frm = max(frm, 1.0 - smoothstep(0.025 - pf, 0.025 + pf, abs(q.y - S.y * 0.74)));
            }
            frm *= 1.0 - smoothstep(0.12, 0.3, fw);
          }
          float fsel = hash12(vec2(seed, 5.3));
          vec3 frameC = style < 1.5 ? vec3(0.13, 0.14, 0.15) : (fsel < 0.55 ? vec3(0.86, 0.85, 0.82) : vec3(0.15, 0.16, 0.16));
          if (style > 3.5 && style < 4.5) frameC = vec3(0.9, 0.9, 0.86);
          if (ground) frameC = vec3(0.08, 0.08, 0.09);
          // ---- wall material ----
          vec3 wall = vCol;
          float wn = vnoise(vec2(vFac.x * 0.6, hgt * 0.15)) * 0.6 + vnoise(vec2(vFac.x * 4.0, hgt * 0.5)) * 0.4;
          wall *= 0.86 + 0.22 * wn;
          wall *= 0.72 + 0.28 * smoothstep(0.0, 3.0, hgt);
          float streak = smoothstep(0.55, 1.0, vnoise(vec2(vFac.x * 2.2, hgt * 0.04))) * 0.12;
          wall *= 1.0 - streak;
          float wallRough = 0.86, wallMetal = 0.0;
          float matId = vMat.x;
          float pfw = max(fwidth(vFac.x), fwidth(hgt));
          if (matId > 0.5 && matId < 1.5) { // brick
            vec2 bq = vec2(vFac.x / 0.25, hgt / 0.075); bq.x += mod(floor(bq.y), 2.0) * 0.5;
            vec2 bf = fract(bq);
            // distance (metres) to the nearest joint; courses fade to their average well before they alias
            float dm = min(min(bf.x, 1.0 - bf.x) * 0.25, min(bf.y, 1.0 - bf.y) * 0.075);
            float aa = 1.0 - smoothstep(0.008, 0.028, pfw);
            float mortar = 1.0 - smoothstep(0.0045, 0.0045 + max(pfw, 0.002), dm);
            float bv = 0.84 + 0.26 * hash12(floor(bq) + seed * 31.0);
            wall *= mix(0.97, bv, aa) * (0.9 + 0.2 * vnoise(vec2(vFac.x, hgt) * 0.35));
            wall = mix(wall, vec3(0.56, 0.54, 0.5) * 0.8, mix(0.07, mortar * 0.6, aa));
            wallRough = 0.93;
          } else if (matId > 1.5 && matId < 2.5) { // limestone blocks
            vec2 bq = vec2(vFac.x / 1.2, hgt / 0.6); bq.x += mod(floor(bq.y), 2.0) * 0.5;
            vec2 bf = fract(bq);
            float aa = 1.0 - smoothstep(0.015, 0.06, pfw);
            float j = (1.0 - smoothstep(0.0, 0.03, min(min(bf.x, 1.0 - bf.x) * 0.5, min(bf.y, 1.0 - bf.y)))) * aa;
            wall *= 0.92 + 0.12 * hash12(floor(bq) + seed * 7.0) * aa;
            wall *= 1.0 - j * 0.32;
            wallRough = 0.8;
          } else if (matId > 2.5 && matId < 3.5) { // precast concrete panels
            vec2 bq = vec2(vFac.x / 3.0, hgt / fh); vec2 bf = fract(bq);
            float aa = 1.0 - smoothstep(0.02, 0.09, pfw);
            float j = (1.0 - smoothstep(0.0, 0.012, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)))) * aa;
            wall *= (0.92 + 0.1 * hash12(floor(bq) + seed)) * (1.0 - j * 0.4);
            wall *= 1.0 - smoothstep(0.6, 1.0, vnoise(vec2(vFac.x * 1.5, hgt * 0.3))) * 0.15;
          } else if (matId > 3.5 && matId < 4.5) { // ribbed metal cladding
            float rib = abs(fract(vFac.x / 0.35) - 0.5) * 2.0;
            float aa = clamp(1.0 - pfw * 6.0, 0.0, 1.0);
            wall *= mix(1.0, 0.82 + 0.28 * smoothstep(0.2, 0.9, rib), aa);
            wallRough = 0.42; wallMetal = 0.55;
          } else if (matId > 4.5 && matId < 5.5) { // smooth stucco
            wall = vCol * (0.94 + 0.08 * vnoise(vec2(vFac.x * 0.9, hgt * 0.9))) * (0.78 + 0.22 * smoothstep(0.0, 3.0, hgt));
            wallRough = 0.9;
          } else if (matId > 5.5) { // mural
            vec2 mp = vec2(vFac.x, hgt) / 6.0 + seed * 10.0;
            float n1 = fbm3(mp * 0.8), n2 = vnoise(mp * 2.3 + 4.0);
            vec3 c1 = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + n1 * 1.6 + seed));
            float band = smoothstep(0.45, 0.55, fract(n1 * 3.0 + n2));
            wall = mix(c1, vCol, band * 0.3) * (0.82 + 0.22 * n2) * (0.8 + 0.2 * smoothstep(0.0, 3.0, hgt));
          }
          if (style > 0.5 && style < 1.5 && !ground) {
            float pil = aaband(fract(vFac.x / cw), 0.0, 0.08) + aaband(fract(vFac.x / cw), 0.92, 1.0);
            wall *= 1.0 + pil * 0.12;
          }
          if (ground) {
            float plinth = 1.0 - smoothstep(0.4 - pf, 0.4 + pf, hgt);
            float fascia = smoothstep(3.72 - pf, 3.72 + pf, hgt);
            wall = mix(wall, vec3(0.16, 0.15, 0.15), 0.5);
            wall = mix(wall, vec3(0.06, 0.06, 0.065), plinth);
            wall = mix(wall, vec3(0.09, 0.09, 0.1), fascia * 0.75);
            wallRough = mix(wallRough, 0.35, plinth);
          } else if (!ribbon && !noWin && style > 0.5 && fade < 0.99) {
            // a pale stone sill under each window (its shadow on the wall below); a lintel and keystone over the
            // tall windows of the stone buildings
            vec3 stoneL = mix(wall, vec3(0.86, 0.84, 0.79), 0.6);
            float sx = smoothstep(o.x - 0.08 - pf, o.x - 0.08 + pf, pc.x) * smoothstep(o.z + 0.08 + pf, o.z + 0.08 - pf, pc.x);
            float sill = sx * smoothstep(o.y - 0.08 - pf, o.y - 0.08 + pf, pc.y) * smoothstep(o.y + pf, o.y - pf, pc.y);
            float under = sx * smoothstep(o.y - 0.26, o.y - 0.09, pc.y) * (1.0 - smoothstep(o.y - 0.09, o.y - 0.08, pc.y));
            wall = mix(wall, stoneL, sill);
            wall *= 1.0 - under * 0.25 * clamp(uLightDir.y * 2.0, 0.0, 1.0) * (1.0 - uNight);
            bumpN += vec3(0.0, 1.0, 0.0) * sill * 0.5;
            if (tall || (matId > 1.5 && matId < 2.5)) {
              float hx = smoothstep(o.x - 0.1 - pf, o.x - 0.1 + pf, pc.x) * smoothstep(o.z + 0.1 + pf, o.z + 0.1 - pf, pc.x);
              float head = hx * smoothstep(o.w - pf, o.w + pf, pc.y) * smoothstep(o.w + 0.2 + pf, o.w + 0.2 - pf, pc.y);
              float key = step(abs(pc.x - (o.x + o.z) * 0.5), 0.14) * smoothstep(o.w - pf, o.w + pf, pc.y) * smoothstep(o.w + 0.32 + pf, o.w + 0.32 - pf, pc.y);
              wall = mix(wall, stoneL * 1.04, max(head, key));
            }
          }
          // ---- the room (or shop) behind the glass, interior-mapped from the glass point ----
          float tone = hash12(ci + seed * 3.3);
          vec3 lc = tone < 0.55 ? vec3(1.0, 0.62, 0.3) : (tone < 0.85 ? vec3(1.0, 0.87, 0.68) : vec3(0.62, 0.78, 1.0));
          if (ground) lc = vec3(1.0, 0.88, 0.66);
          float tv = step(0.93, tone) * (0.7 + 0.3 * sin(uTime * 7.0 + rnd * 40.0));
          lc = mix(lc, vec3(0.5, 0.65, 1.0), tv);
          // by day glass mostly shows the street reflected in it; rooms behind are dim (shop fronts used to read as
          // pale lit panels at noon)
          float dayAmb = (1.0 - uNight) * (ground ? 0.085 : 0.15) + 0.012;
          float lightOn = lit * (ground ? max(uNight, 0.1) : uNight);
          vec3 roomLit = vec3(0.0);
          if (glassK > 0.5) {
            vec2 gcf = hp.xy / vec2(bw, bh);
            float ceilL = 0.0, shopGlow = 0.0;
            vec3 room = ground
              ? shopRoom(gcf, ci, seed + 7.0, Vd, T, Nw, bw, 4.6, 6.0, ceilL, shopGlow)
              : roomColor(gcf, ci, seed, Vd, T, Nw, cw, fh, 4.0, ceilL);
            roomLit = room * (dayAmb + lightOn * (ground ? 0.48 : 0.85) * lc) + ceilL * lightOn * lc * (ground ? 0.9 : 1.6) + room * max(shopGlow, 0.0) * 0.6;
            if (shopGlow < -0.5) roomLit = room * (dayAmb * 1.6 + 0.012) + room * streetLight(vWP) * 0.35;
            float blinds = step(0.74, hash12(ci + 9.7)) * (ground ? 0.0 : 1.0);
            float bl = blinds * step(1.0 - (0.25 + 0.55 * hash12(ci + 4.4)), gcf.y) * (0.8 + 0.2 * step(0.5, fract(gcf.y * fh * 8.0)));
            roomLit = mix(roomLit, vec3(0.78, 0.75, 0.68) * (dayAmb * 0.9 + lightOn * lc * 0.85), bl);
          }
          vec3 roomAvg = vec3(0.46, 0.42, 0.37) * (dayAmb * 0.55 + lightOn * 0.8 * lc);
          roomLit = mix(roomLit, roomAvg, fade);
          // ---- put it together ----
          float cwall = style < 0.5 ? 1.0 : 0.0;
          float spand = 0.0;
          if (cwall > 0.5) { float gy = hp.y / fh; spand = 1.0 - smoothstep(0.06, 0.1, gy) * smoothstep(0.82, 0.78, gy); } // curtain wall: opaque spandrel glass at each slab
          float winNear = glassK * openS * (1.0 - frm);
          float win = mix(winNear, winAvg, fade);
          float roomK = mix(winNear * (1.0 - spand * 0.75), winAvg * (cwall > 0.5 ? 0.8 : 1.0), fade);
          vec3 glassTint = vTint * 2.4 + 0.08;
          vec3 glassAlb = mix(vec3(0.012), glassTint * 0.4, cwall);
          float ao = 1.0 - 0.24 * (1.0 - smoothstep(0.0, 0.22, edgeD)) * glassK * step(0.01, rd);   // the recess's corners
          vec3 revC = cwall > 0.5 ? vCol * 0.9 : wall * 0.86;
          albedo = mix(wall, revC, revK);
          rough = mix(wallRough, cwall > 0.5 ? 0.35 : wallRough, revK);
          metal = mix(wallMetal, cwall > 0.5 ? 0.6 : wallMetal, revK);
          float frmK = frm * glassK * openS * (1.0 - fade);
          albedo = mix(albedo, frameC * ao, frmK);
          rough = mix(rough, 0.45, frmK);
          metal = mix(metal, style < 1.5 ? 0.5 : 0.1, frmK);
          albedo = mix(albedo, glassAlb, win);
          rough = mix(rough, mix(0.045, 0.06, cwall) + 0.04 * hash12(ci + 3.1), win);
          metal = mix(metal, cwall * 0.62, win);
          emis = roomLit * roomK * (cwall > 0.5 ? 0.55 : 1.0);
          if (revK > 0.0) { nOver = T * rn.x + vec3(0.0, 1.0, 0.0) * rn.y; nOverK = revK; }
          if (hitK > 0.5) gDirShade = mix(1.0, recessShade(hp, o, Lt, !ribbon), openS);
          if (win > 0.01 && (fade < 0.99 || cwall > 0.5)) gCityRefl = cityReflect(reflect(Vd, Nw), seed, fogColor) * vec4(1.0, 1.0, 1.0, win);
          // night neon: about two buildings in five run a neon tube along the shop-front canopy line and up one
          // corner (pink / cyan / violet), the coastal-city night look
          float neonSel = hash12(vec2(seed * 7.3, 1.7));
          if (!isHouse && neonSel < 0.42 && uNight > 0.02) {
            vec3 nc = neonSel < 0.14 ? vec3(1.0, 0.18, 0.62) : (neonSel < 0.28 ? vec3(0.15, 0.85, 1.0) : vec3(0.72, 0.28, 1.0));
            float band = aaband(hgt, 4.64, 4.76);
            float edge = aaband(vFac.x, 0.06, 0.15) * step(4.6, hgt) * (1.0 - step(36.0 + 30.0 * hash12(vec2(seed, 9.1)), hgt));
            float flick = 0.92 + 0.08 * sin(uTime * 2.3 + seed * 20.0);
            float on = (band + edge * 0.8) * smoothstep(0.02, 0.4, uNight) * flick;
            emis += nc * on * 3.2;
            albedo = mix(albedo, nc * 0.5, clamp(band + edge, 0.0, 1.0) * 0.6);
          }
          // wet
          albedo *= mix(1.0, 0.7, uWet * (1.0 - win));
          rough = mix(rough, rough * 0.45, uWet);
        }
        // street light spill on lower facades
        // (a pool analytic on the ground, so capped on walls: pale walls next to a lamp used to burn white)
        emis += albedo * min(streetLight(vWP), vec3(1.2)) * 0.32 * (1.0 - smoothstep(3.0, 12.0, hgt));
        diffuseColor.rgb = albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (nOverK > 0.0) normal = normalize(mix(normal, (viewMatrix * vec4(nOver, 0.0)).xyz, nOverK));
        if (dot(bumpN, bumpN) > 0.0) normal = normalize(normal + (viewMatrix * vec4(bumpN, 0.0)).xyz);`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        radiance = mix(radiance, gCityRefl.rgb, gCityRefl.a);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += emis;');
  });
}

// ---------- geometry accumulation ----------
export class GeoAcc {
  constructor() { this.pos = []; this.nrm = []; this.fac = []; this.bld = []; this.col = []; this.tint = []; this.idx = []; this.cut = []; this.cid = []; this.mat = []; }
  quad(a, b, c, d, n, uvs, bld, col, tint, cut = null, mat = null) {
    const base = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    const c0 = cut && cut[0] ? cut[0] : null, c1 = cut && cut[1] ? cut[1] : null;
    for (let i = 0; i < 4; i++) {
      this.nrm.push(...n); this.bld.push(...bld); this.col.push(col.r, col.g, col.b); this.tint.push(tint.r, tint.g, tint.b);
      this.cut.push(c0 ? c0[0] : 0, c0 ? c0[1] : 0, c1 ? c1[0] : 0, c1 ? c1[1] : 0);
      this.cid.push(c0 ? c0[2] : 0, c1 ? c1[2] : 0);
      this.mat.push(mat ? mat[0] : 0, mat ? mat[1] : 0);
    }
    this.fac.push(...uvs);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // box tier: x0..x1, z0..z1, y0..y1. hBase = facade v origin height (building ground).
  box(x0, z0, x1, z1, y0, y1, bld, col, tint, roofCol, opts = {}) {
    const vb = y0 - opts.vBase;
    const vt = y1 - opts.vBase;
    const faces = [
      // [normal, p0(BL), p1(BR)]  (bottom-left/bottom-right as seen from outside)
      [[1, 0, 0], [x1, z1], [x1, z0]],
      [[-1, 0, 0], [x0, z0], [x0, z1]],
      [[0, 0, 1], [x0, z1], [x1, z1]],
      [[0, 0, -1], [x1, z0], [x0, z0]],
    ];
    faces.forEach(([n, bl, br], fi) => {
      const w = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
      const u0 = opts.uOff || 0;
      this.quad([bl[0], y0, bl[1]], [br[0], y0, br[1]], [br[0], y1, br[1]], [bl[0], y1, bl[1]], n,
        [u0, vb, u0 + w, vb, u0 + w, vt, u0, vt], bld, col, tint, opts.cuts ? opts.cuts[fi] : null, opts.faceMat ? opts.faceMat[fi] : opts.mat);
    });
    if (!opts.noTop) {
      const rb = [bld[0], STYLE.ROOF, 0, 0];
      this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], [0, 0, 0, 0, 0, 0, 0, 0], rb, roofCol, tint);
    }
  }
  cylinder(cx, cz, r, y0, y1, seg, bld, col, tint, roofCol, vBase) {
    const vb = y0 - vBase, vt = y1 - vBase;
    const circ = 2 * Math.PI * r;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
      const am = (a0 + a1) / 2;
      const u0 = (circ * i) / seg, u1 = (circ * (i + 1)) / seg;
      // order so that the quad faces outward: from outside, BL should be at larger angle when going clockwise...
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [Math.cos(am), 0, Math.sin(am)],
        [u1, vb, u0, vb, u0, vt, u1, vt], bld, col, tint);
    }
    // roof cap (triangle fan as degenerate quads)
    const rb = [bld[0], STYLE.ROOF, 0, 0];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.quad([cx, y1, cz], [cx + Math.cos(a1) * r, y1, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y1, cz + Math.sin(a0) * r], [cx, y1, cz], [0, 1, 0],
        [0, 0, 0, 0, 0, 0, 0, 0], rb, roofCol, tint);
    }
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 2));
    g.setAttribute('aBld', new THREE.Float32BufferAttribute(this.bld, 4));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 3));
    g.setAttribute('aCut', new THREE.Float32BufferAttribute(this.cut, 4));
    g.setAttribute('aCutId', new THREE.Float32BufferAttribute(this.cid, 2));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
  get empty() { return this.pos.length === 0; }
}

// plain vertex-coloured geometry for architectural details
class DetAcc {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  quad(v0, v1, v2, v3, c) {
    const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]], e2 = [v3[0] - v0[0], v3[1] - v0[1], v3[2] - v0[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    const b = this.p.length / 3;
    this.p.push(...v0, ...v1, ...v2, ...v3);
    for (let k = 0; k < 4; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(c.r, c.g, c.b); }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  tri(a, b, c, col) { this.quad(a, b, c, c, col); }
  box(x0, y0, z0, x1, y1, z1, c) {
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], c);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c);
  }
  cyl(x, z, r, y0, y1, c, seg = 10) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], c);
      this.tri([x, y1, z], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], c);
    }
  }
  beam(a, b, w, c) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
    const f = [d[0] / L, d[1] / L, d[2] / L];
    const up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let sx = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const sl = Math.hypot(...sx); sx = sx.map((x) => (x / sl) * w / 2);
    let u = [sx[1] * f[2] - sx[2] * f[1], sx[2] * f[0] - sx[0] * f[2], sx[0] * f[1] - sx[1] * f[0]];
    const ul = Math.hypot(...u) || 1; u = u.map((x) => (x / ul) * w / 2);
    const P = (o, i, j) => [o[0] + sx[0] * i + u[0] * j, o[1] + sx[1] * i + u[1] * j, o[2] + sx[2] * i + u[2] * j];
    const A = [P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1)], B = [P(b, -1, -1), P(b, 1, -1), P(b, 1, 1), P(b, -1, 1)];
    for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; this.quad(A[k], A[k2], B[k2], B[k], c); }
  }
  get empty() { return this.p.length === 0; }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}
// box on a building face: a along the face from its min corner, o outward from the wall plane
function fbox(acc, R, fi, a0, a1, o0, o1, ya, yb, c) {
  const [rx0, rz0, rx1, rz1] = R;
  if (fi === 0) acc.box(rx1 + o0, ya, rz0 + a0, rx1 + o1, yb, rz0 + a1, c);
  else if (fi === 1) acc.box(rx0 - o1, ya, rz0 + a0, rx0 - o0, yb, rz0 + a1, c);
  else if (fi === 2) acc.box(rx0 + a0, ya, rz1 + o0, rx0 + a1, yb, rz1 + o1, c);
  else acc.box(rx0 + a0, ya, rz0 - o1, rx0 + a1, yb, rz0 - o0, c);
}
function fpt(R, fi, a, o, y) {
  const [rx0, rz0, rx1, rz1] = R;
  if (fi === 0) return [rx1 + o, y, rz0 + a];
  if (fi === 1) return [rx0 - o, y, rz0 + a];
  if (fi === 2) return [rx0 + a, y, rz1 + o];
  return [rx0 + a, y, rz0 - o];
}
const flen = (R, fi) => (fi < 2 ? R[3] - R[1] : R[2] - R[0]);
const BRICK = ['#8a3b2b', '#9c4a34', '#7a3a2a', '#a35a3c', '#6e3326', '#b06a4a', '#8e5a44'];
const STONE = ['#d8cbb0', '#cfc2a6', '#e2d8c2', '#bfae8e', '#c9bfae'];
const CONCRETE = ['#a8a49c', '#9a978f', '#b7b3aa', '#8f8c86'];
const METALC = ['#6b7078', '#8a8f96', '#4a4f56', '#5c5f63'];
const WHITE = ['#f2f0ea', '#e9e4d8', '#f4efe2', '#eae6dc', '#e6d9c3', '#d8e0e3', '#efe0cf', '#cfd8d2'];
const NEON = ['#ff4fd8', '#4fe0ff', '#7dffb0', '#ffb84f', '#b48cff'];

// split a rectangle into lots
function splitLots(rect, minSize, rnd, depth, gapMax, out) {
  const [x0, z0, x1, z1] = rect;
  const w = x1 - x0, d = z1 - z0;
  if (depth <= 0 || (w < minSize * 2 && d < minSize * 2) || (depth < 3 && rnd() < 0.18)) { out.push(rect); return; }
  const gap = rnd() < 0.5 ? rnd() * gapMax : 0;
  const t = 0.35 + rnd() * 0.3;
  if (w >= d) {
    const sx = x0 + w * t;
    splitLots([x0, z0, sx - gap / 2, z1], minSize, rnd, depth - 1, gapMax, out);
    splitLots([sx + gap / 2, z0, x1, z1], minSize, rnd, depth - 1, gapMax, out);
  } else {
    const sz = z0 + d * t;
    splitLots([x0, z0, x1, sz - gap / 2], minSize, rnd, depth - 1, gapMax, out);
    splitLots([x0, sz + gap / 2, x1, z1], minSize, rnd, depth - 1, gapMax, out);
  }
}

const pickC = (rnd, arr) => new THREE.Color(arr[Math.floor(rnd() * arr.length)]);

// rectangle minus axis-aligned holes -> list of solid rects (grid decomposition, merged along z)
function subtractRects(R, holes) {
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const xs = [R[0], R[2]], zs = [R[1], R[3]];
  for (const h of holes) { xs.push(cl(h[0], R[0], R[2]), cl(h[2], R[0], R[2])); zs.push(cl(h[1], R[1], R[3]), cl(h[3], R[1], R[3])); }
  const ux = [...new Set(xs)].sort((a, b) => a - b), uz = [...new Set(zs)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < ux.length - 1; i++) {
    if (ux[i + 1] - ux[i] < 0.02) continue;
    let run = null;
    for (let j = 0; j < uz.length - 1; j++) {
      if (uz[j + 1] - uz[j] < 0.02) continue;
      const cx = (ux[i] + ux[i + 1]) / 2, cz = (uz[j] + uz[j + 1]) / 2;
      const hole = holes.some((h) => cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3]);
      if (!hole) { if (run && Math.abs(run[3] - uz[j]) < 1e-6) run[3] = uz[j + 1]; else { run = [ux[i], uz[j], ux[i + 1], uz[j + 1]]; out.push(run); } }
      else run = null;
    }
  }
  return out;
}
// world AABB of a unit-local rectangle (a along the storefront, d inward)
export function unitAABB(u, a0, a1, d0, d1) {
  const F = u.F;
  const xs = [], zs = [];
  for (const a of [a0, a1]) for (const d of [d0, d1]) { xs.push(F.ox + F.rx * a + F.ix * d); zs.push(F.oz + F.rz * a + F.iz * d); }
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

// Build all buildings. Returns {meshes, list, signs, billboards, antennas}
export function buildBuildings(scene, blocks, world) {
  const CH = 4; // chunk size in blocks (=> 4x4 chunks)
  const accs = new Map();
  const getAcc = (bx, bz) => {
    const key = `${Math.floor(bx / CH)},${Math.floor(bz / CH)}`;
    if (!accs.has(key)) accs.set(key, new GeoAcc());
    return accs.get(key);
  };
  const dets = new Map(), dglows = new Map();
  const getDet = (bx, bz, glow = false) => {
    const key = `${Math.floor(bx / CH)},${Math.floor(bz / CH)}`, m = glow ? dglows : dets;
    if (!m.has(key)) m.set(key, new DetAcc());
    return m.get(key);
  };
  const list = [];
  const signs = [];       // {x,y,z,nx,nz,w,h,idx}
  const billboards = [];  // {x,y,z,nx,nz,w,h,idx}
  const antennas = [];    // {x,y,z}
  const extras = [];      // {kind:'tank'|'ac', ...} rendered via the same accumulator
  const units = [];       // ground-floor businesses / lobbies (see world/units.js)
  const helipads = [];    // rooftop pads {x,y,z}

  for (const b of blocks) {
    if (b.type !== BT.BUILD && b.type !== BT.GAS) continue;
    const rnd = mulberry32(b.seed);
    const acc = getAcc(b.bx, b.bz);
    const dist = b.district;
    const lots = [];
    const L = LOT_HALF;
    let minLot = 14, depth = 4, gap = 3;
    if (dist === 'downtown') { minLot = 26; depth = 2; gap = 4; }
    else if (dist === 'midtown') { minLot = 18; depth = 3; gap = 4; }
    else if (dist === 'outer') { minLot = 11; depth = 4; gap = 3; }
    else { minLot = 15; depth = 3; gap = 5; }
    if (b.special) { minLot = 60; depth = 0; }
    let lotRect = [-L, -L, L, L];
    if (b.shop) {
      const f = b.shop.face, cut = 17;
      lotRect = f === 'W' ? [-L + cut, -L, L, L] : f === 'E' ? [-L, -L, L - cut, L] : f === 'S' ? [-L, -L, L, L - cut] : [-L, -L + cut, L, L];
    }
    if (b.gas) {
      // the station's convenience store sits at the back of the forecourt
      const f = b.gas.face;
      lotRect = f === 'W' ? [L - 18, -10, L - 4, 12] : f === 'E' ? [-L + 4, -12, -L + 18, 10] : f === 'S' ? [-12, -L + 4, 10, -L + 18] : [-10, L - 18, 12, L - 4];
      depth = 0;
    }
    splitLots(lotRect, minLot, rnd, depth, gap, lots);

    const u = b.bx + 0.5, v = b.bz + 0.5;
    const re = Math.hypot(u, v);
    for (const lot of lots) {
      const [lx0, lz0, lx1, lz1] = lot;
      const lw = lx1 - lx0, ld = lz1 - lz0;
      if (lw < 6 || ld < 6) continue;
      if (dist === 'outer' && rnd() < 0.07 && !b.gas) continue; // empty lot / courtyard
      // setback
      const sb = dist === 'downtown' ? 1 + rnd() * 3 : dist === 'outer' ? rnd() * 1.2 : 0.6 + rnd() * 2;
      let x0 = b.cx + lx0 + sb, x1 = b.cx + lx1 - sb, z0 = b.cz + lz0 + sb, z1 = b.cz + lz1 - sb;
      const w = x1 - x0, d = z1 - z0;
      let style, h, fh, cw, col, tint;
      tint = pickC(rnd, PAL.glassTint);
      if (b.special) {
        style = STYLE.OFFICE; h = 26; fh = 3.8; cw = 3.0;
        col = new THREE.Color(b.special.kind === 'hospital' ? '#e9ecef' : '#5d6b85');
        tint = new THREE.Color(b.special.kind === 'hospital' ? '#5b7f99' : '#26334a');
      } else if (dist === 'downtown') {
        const cf = Math.max(0.35, 1 - re / 3.0);
        h = 70 + Math.pow(rnd(), 1.4) * 190 * cf + (re < 1 ? 50 : 0);
        if (rnd() < 0.55) { style = STYLE.GLASS; fh = 3.9; cw = 1.6; col = pickC(rnd, PAL.glassFrame); }
        else { style = STYLE.OFFICE; fh = 3.8; cw = 2.5; col = pickC(rnd, PAL.office); }
      } else if (dist === 'midtown') {
        h = 16 + Math.pow(rnd(), 1.8) * 62;
        const r = rnd();
        if (r < 0.22) { style = STYLE.GLASS; fh = 3.8; cw = 1.7; col = pickC(rnd, PAL.glassFrame); }
        else if (r < 0.62) { style = STYLE.OFFICE; fh = 3.6; cw = 2.6; col = pickC(rnd, PAL.office); }
        else { style = STYLE.RESI; fh = 3.1; cw = 3.2; col = pickC(rnd, PAL.resi); }
      } else if (b.gas) {
        h = 5.2; style = STYLE.SHOP; fh = 3.4; cw = 3.0; col = new THREE.Color('#e9e5dc');
      } else if (dist === 'outer') {
        h = 6 + rnd() * 15;
        if (rnd() < 0.6) { style = STYLE.SHOP; fh = 3.4; cw = 3.0; col = pickC(rnd, PAL.shop); }
        else { style = STYLE.RESI; fh = 3.1; cw = 3.2; col = pickC(rnd, PAL.resi); }
      } else {
        h = 12 + rnd() * 28;
        if (rnd() < 0.75) { style = STYLE.DECO; fh = 3.3; cw = 2.4; col = pickC(rnd, PAL.deco); tint = new THREE.Color('#3b6f86'); }
        else { style = STYLE.RESI; fh = 3.1; cw = 3.2; col = pickC(rnd, PAL.resi); }
      }
      h = Math.max(h, 6);
      // ---- architecture archetype (wall material, window type, colour, details) ----
      const quarter = dist === 'midtown' ? (b.cx < 0 ? (b.cz < 0 ? 'old' : 'art') : (b.cz < 0 ? 'heights' : 'marina')) : dist;
      let arch = 'plain', mat = [0, 0];
      if (b.special) { mat = [3, 1]; arch = 'civic'; }
      else if (b.gas) { mat = [5, 0]; }
      else if (style === STYLE.GLASS) arch = 'glass';
      else if (dist === 'downtown') {
        const r = rnd();
        if (r < 0.5) { mat = [2, 2]; arch = 'classic'; col = pickC(rnd, STONE); }
        else if (r < 0.8) { mat = [3, 1]; arch = 'modern'; col = pickC(rnd, CONCRETE); }
        else { mat = [4, 1]; arch = 'modern'; col = pickC(rnd, METALC); }
      } else if (quarter === 'old') {
        if (rnd() < 0.75) { mat = [1, 2]; arch = 'brick'; col = pickC(rnd, BRICK); h = Math.min(h, 34); fh = 3.4; cw = 2.2; style = STYLE.RESI; }
        else { mat = [2, 2]; arch = 'classic'; col = pickC(rnd, STONE); h = Math.min(h, 40); }
      } else if (quarter === 'art') {
        if (rnd() < 0.6) { mat = [1, 0]; arch = 'brick'; col = pickC(rnd, BRICK); h = Math.min(h, 30); }
        else { mat = [3, 1]; arch = 'loft'; col = pickC(rnd, CONCRETE); h = Math.min(h, 36); }
      } else if (quarter === 'heights') {
        if (style === STYLE.RESI || rnd() < 0.5) { mat = [5, 1]; arch = 'luxury'; col = pickC(rnd, WHITE); style = STYLE.RESI; fh = 3.3; h = Math.max(h, 30); }
        else { mat = [4, 1]; arch = 'modern'; col = pickC(rnd, METALC); }
      } else if (quarter === 'marina') {
        mat = [5, style === STYLE.RESI ? 0 : 1]; arch = 'marina'; col = pickC(rnd, WHITE); style = STYLE.RESI; fh = 3.2;
      } else if (dist === 'coast') {
        mat = [5, 0]; arch = style === STYLE.DECO ? 'deco' : 'resi';
      } else {
        const r = rnd();
        mat = r < 0.45 ? [5, 0] : r < 0.75 ? [1, 0] : [3, 0];
        if (mat[0] === 1) col = pickC(rnd, BRICK);
        arch = style === STYLE.RESI ? 'resi' : 'plain';
      }
      const seed = rnd();
      const bld = [seed, style, fh, cw];
      const roofCol = pickC(rnd, PAL.plainRoof);
      const y0 = CURB_H;
      const opts = { vBase: y0, mat };
      // murals on one blank side wall in the art district
      if (quarter === 'art' && !b.special && rnd() < 0.55) {
        const fm = [mat, mat, mat, mat];
        const side = [Math.abs(x1 - b.cx) > L - sb - 1.5, Math.abs(x0 - b.cx) > L - sb - 1.5, Math.abs(z1 - b.cz) > L - sb - 1.5, Math.abs(z0 - b.cz) > L - sb - 1.5];
        const inner = [0, 1, 2, 3].filter((i) => !side[i]);
        if (inner.length) fm[inner[Math.floor(rnd() * inner.length)]] = [6, 0];
        opts.faceMat = fm;
      }
      const tiers = [];
      const round = dist === 'downtown' && style === STYLE.GLASS && Math.abs(w - d) < 8 && rnd() < 0.3;
      // ---- ground-floor businesses / lobbies; their real interiors are streamed in by world/units.js ----
      const myUnits = [];
      let cuts = null, unitFace = -1;
      if (!round && !b.special && h >= 6) {
        const tol = b.gas ? -1 : L - sb - 1.5;
        const fr = [];
        if (Math.abs(x1 - b.cx) > tol) fr.push(0);
        if (Math.abs(x0 - b.cx) > tol) fr.push(1);
        if (Math.abs(z1 - b.cz) > tol) fr.push(2);
        if (Math.abs(z0 - b.cz) > tol) fr.push(3);
        let lenF = 0;
        for (const fc of fr) { const lf = fc < 2 ? z1 - z0 : x1 - x0; if (lf > lenF) { lenF = lf; unitFace = fc; } }
        if (b.gas) { const gf = { W: 1, E: 0, S: 2, N: 3 }[b.gas.face]; unitFace = gf; lenF = gf < 2 ? z1 - z0 : x1 - x0; }
        const depthAvail = unitFace < 2 ? x1 - x0 : z1 - z0;
        if (unitFace >= 0 && lenF >= 9 && depthAvail >= 9.5) {
          const n = lenF >= 30 && !b.gas ? 2 : 1;
          const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
          const fcuts = [];
          for (let k = 0; k < n; k++) {
            const seg = lenF / n;
            const uw = Math.max(8, Math.min(15, seg - 2.2));
            const ud = Math.max(8, Math.min(13, depthAvail - 3));
            const sc = -lenF / 2 + seg * (k + 0.5) + (rnd() - 0.5) * Math.max(0, seg - uw - 2.2);
            const lobby = (n === 2 && k === 0 && h > 14) || (n === 1 && h > 45 && rnd() < 0.5);
            const kind = b.gas ? 'store' : lobby ? LOBBY_FOR(style, dist) : pickKind(dist, rnd);
            let F, u0, u1;
            if (unitFace === 0) { const zz = zc + sc; F = { ox: x1, oz: zz, rx: 0, rz: -1, ix: -1, iz: 0 }; u0 = z1 - (zz + uw / 2); u1 = z1 - (zz - uw / 2); }
            else if (unitFace === 1) { const zz = zc + sc; F = { ox: x0, oz: zz, rx: 0, rz: 1, ix: 1, iz: 0 }; u0 = zz - uw / 2 - z0; u1 = zz + uw / 2 - z0; }
            else if (unitFace === 2) { const xx = xc + sc; F = { ox: xx, oz: z1, rx: 1, rz: 0, ix: 0, iz: -1 }; u0 = xx - uw / 2 - x0; u1 = xx + uw / 2 - x0; }
            else { const xx = xc + sc; F = { ox: xx, oz: z0, rx: -1, rz: 0, ix: 0, iz: 1 }; u0 = x1 - xx - uw / 2; u1 = x1 - xx + uw / 2; }
            const names = KINDS[kind].name;
            const u = {
              id: units.length + 1, kind, name: names[Math.floor(rnd() * names.length)], F, uw, ud, H: UNIT_H, y0, face: unitFace,
              district: dist, block: b, style, seed: Math.floor(rnd() * 1e9),
              doorA: lobby ? 0 : (rnd() < 0.5 ? -1 : 1) * (uw / 2 - 2.1),
            };
            units.push(u); myUnits.push(u);
            fcuts.push([u0, u1, u.id]);
          }
          cuts = [null, null, null, null];
          cuts[unitFace] = fcuts;
        }
      }
      let bodyX0 = x0, bodyX1 = x1, bodyZ0 = z0, bodyZ1 = z1, bodyY0 = y0;
      let formDone = false;
      const wide = Math.max(w, d), narrow = Math.min(w, d);
      if (!round && !b.special && !b.gas && dist === 'midtown' && narrow > 22 && h > 24 && rnd() < 0.4) {
        // podium with shops + an L of two slabs above
        const ph = 5.2;
        acc.box(x0, z0, x1, z1, y0, y0 + ph, [seed + 0.3, STYLE.SHOP, 3.4, 3.0], col.clone().multiplyScalar(0.92), tint, roofCol, { ...opts, cuts });
        cuts = null;
        tiers.push([x0, z0, x1, z1, y0, y0 + ph]);
        const dep = Math.max(9, narrow * 0.42), hA = h, hB = Math.max(14, h * (0.45 + rnd() * 0.3));
        const alongX = w >= d;
        const A = alongX ? [x0 + 1, z0 + 1, x1 - 1, z0 + 1 + dep] : [x0 + 1, z0 + 1, x0 + 1 + dep, z1 - 1];
        const B = alongX ? [x1 - 1 - dep, z0 + 1 + dep, x1 - 1, z1 - 1] : [x0 + 1 + dep, z1 - 1 - dep, x1 - 1, z1 - 1];
        acc.box(B[0], B[1], B[2], B[3], y0 + ph, y0 + hB, bld, col, tint, roofCol, opts);
        tiers.push([B[0], B[1], B[2], B[3], y0 + ph, y0 + hB]);
        acc.box(A[0], A[1], A[2], A[3], y0 + ph, y0 + hA, bld, col, tint, roofCol, opts);
        tiers.push([A[0], A[1], A[2], A[3], y0 + ph, y0 + hA]);
        formDone = true;
      } else if (!round && !b.special && dist === 'downtown' && wide > 40 && narrow > 18 && h > 100 && rnd() < 0.45) {
        // twin towers on a podium, joined by a sky bridge
        const ph = 9;
        acc.box(x0, z0, x1, z1, y0, y0 + ph, [seed + 0.31, STYLE.OFFICE, 4.2, 3.0], pickC(rnd, STONE), tint, roofCol, { ...opts, cuts });
        cuts = null;
        tiers.push([x0, z0, x1, z1, y0, y0 + ph]);
        const alongX = w >= d, tw = Math.min(narrow - 4, wide * 0.36);
        const c0 = alongX ? [x0 + 2, (z0 + z1) / 2 - tw / 2] : [(x0 + x1) / 2 - tw / 2, z0 + 2];
        const c1 = alongX ? [x1 - 2 - tw, (z0 + z1) / 2 - tw / 2] : [(x0 + x1) / 2 - tw / 2, z1 - 2 - tw];
        const h2 = h * (0.86 + rnd() * 0.1);
        acc.box(c1[0], c1[1], c1[0] + tw, c1[1] + tw, y0 + ph, y0 + h2, bld, col, tint, roofCol, opts);
        tiers.push([c1[0], c1[1], c1[0] + tw, c1[1] + tw, y0 + ph, y0 + h2]);
        acc.box(c0[0], c0[1], c0[0] + tw, c0[1] + tw, y0 + ph, y0 + h, bld, col, tint, roofCol, opts);
        tiers.push([c0[0], c0[1], c0[0] + tw, c0[1] + tw, y0 + ph, y0 + h]);
        const by = y0 + h2 * 0.62;
        const bx0 = alongX ? c0[0] + tw : c0[0] + tw * 0.3, bx1 = alongX ? c1[0] : c0[0] + tw * 0.7;
        const bz0 = alongX ? c0[1] + tw * 0.3 : c0[1] + tw, bz1 = alongX ? c0[1] + tw * 0.7 : c1[1];
        acc.box(bx0, bz0, bx1, bz1, by, by + 5, [seed, STYLE.GLASS, 5, 1.6], pickC(rnd, PAL.glassFrame), tint, roofCol, opts);
        world.add({ kind: 'box', minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1, minY: by, maxY: by + 5, building: true });
        world.addFloor({ minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1, y: by + 5 });
        formDone = true;
      }
      // podium
      if (!formDone && dist === 'downtown' && h > 90 && rnd() < 0.45) {
        const ph = 9 + rnd() * 8;
        const pcol = pickC(rnd, PAL.office);
        acc.box(x0, z0, x1, z1, y0, y0 + ph, [seed + 0.31, STYLE.OFFICE, 4.2, 3.0], pcol, tint, roofCol, { ...opts, cuts });
        cuts = null;
        tiers.push([x0, z0, x1, z1, y0, y0 + ph]);
        const ins = 3 + rnd() * 4;
        bodyX0 += ins; bodyX1 -= ins; bodyZ0 += ins; bodyZ1 -= ins; bodyY0 = y0 + ph;
      }
      const bw = bodyX1 - bodyX0, bd = bodyZ1 - bodyZ0;
      if (formDone) {
        // composite form already emitted
      } else if (round) {
        const r = Math.min(bw, bd) / 2;
        const cx = (bodyX0 + bodyX1) / 2, cz = (bodyZ0 + bodyZ1) / 2;
        acc.cylinder(cx, cz, r, bodyY0, y0 + h, 28, bld, col, tint, roofCol, y0);
        tiers.push([cx - r, cz - r, cx + r, cz + r, bodyY0, y0 + h]);
      } else if (h > 75 && rnd() < 0.75) {
        // setback tiers
        const nT = h > 150 ? 3 : 2;
        let tx0 = bodyX0, tx1 = bodyX1, tz0 = bodyZ0, tz1 = bodyZ1, ty = bodyY0;
        const fr = nT === 3 ? [0.55, 0.82, 1] : [0.7, 1];
        for (let t = 0; t < nT; t++) {
          const top = y0 + h * fr[t];
          acc.box(tx0, tz0, tx1, tz1, ty, top, bld, col, tint, roofCol, t === 0 ? { ...opts, cuts } : opts);
          tiers.push([tx0, tz0, tx1, tz1, ty, top]);
          const iw = (tx1 - tx0) * (0.08 + rnd() * 0.08), id = (tz1 - tz0) * (0.08 + rnd() * 0.08);
          tx0 += iw; tx1 -= iw; tz0 += id; tz1 -= id; ty = top;
        }
        if (rnd() < 0.5) { // spire
          const cx = (tx0 + tx1) / 2, cz = (tz0 + tz1) / 2, sh = 12 + rnd() * 30;
          acc.box(cx - 0.6, cz - 0.6, cx + 0.6, cz + 0.6, ty, ty + sh, [seed, STYLE.PLAIN, 3, 3], new THREE.Color('#9aa0a6'), tint, roofCol, opts);
          antennas.push({ x: cx, y: ty + sh + 0.5, z: cz });
        }
      } else {
        acc.box(bodyX0, bodyZ0, bodyX1, bodyZ1, bodyY0, y0 + h, bld, col, tint, roofCol, { ...opts, cuts });
        tiers.push([bodyX0, bodyZ0, bodyX1, bodyZ1, bodyY0, y0 + h]);
      }
      const top = tiers[tiers.length - 1];
      const topY = top[5];
      // parapet + rooftop details (not on round towers)
      if (!round) {
        const [rx0, rz0, rx1, rz1] = top;
        const pcol = col.clone().multiplyScalar(0.85);
        const pb = [seed, STYLE.PLAIN, 3, 3];
        const pt = 0.35, ph = style === STYLE.GLASS ? 1.4 : 1.0;
        if (rx1 - rx0 > 4 && rz1 - rz0 > 4) {
          acc.box(rx0, rz0, rx1, rz0 + pt, topY, topY + ph, pb, pcol, tint, pcol, opts);
          acc.box(rx0, rz1 - pt, rx1, rz1, topY, topY + ph, pb, pcol, tint, pcol, opts);
          acc.box(rx0, rz0 + pt, rx0 + pt, rz1 - pt, topY, topY + ph, pb, pcol, tint, pcol, opts);
          acc.box(rx1 - pt, rz0 + pt, rx1, rz1 - pt, topY, topY + ph, pb, pcol, tint, pcol, opts);
        }
        const nAc = Math.floor(rnd() * 5);
        for (let k = 0; k < nAc; k++) {
          const sx = 1.4 + rnd() * 2.4, sz = 1.2 + rnd() * 2, sy = 1 + rnd() * 1.6;
          const ax = rx0 + 1.5 + rnd() * Math.max(0.1, rx1 - rx0 - 3 - sx), az = rz0 + 1.5 + rnd() * Math.max(0.1, rz1 - rz0 - 3 - sz);
          acc.box(ax, az, ax + sx, az + sz, topY, topY + sy, [seed, STYLE.PLAIN, 3, 3], new THREE.Color('#8a8e92'), tint, new THREE.Color('#77797c'), opts);
        }
        if ((style === STYLE.RESI || style === STYLE.OFFICE) && h < 80 && rnd() < 0.35) {
          const cx = rx0 + 3 + rnd() * Math.max(0.1, rx1 - rx0 - 6), cz = rz0 + 3 + rnd() * Math.max(0.1, rz1 - rz0 - 6);
          acc.box(cx - 0.15, cz - 0.15, cx + 0.15, cz + 0.15, topY, topY + 2.4, [seed, STYLE.PLAIN, 3, 3], new THREE.Color('#3b3328'), tint, roofCol, opts);
          acc.cylinder(cx, cz, 1.6, topY + 2.4, topY + 5.6, 10, [seed, STYLE.PLAIN, 3, 3], new THREE.Color('#6b5640'), tint, new THREE.Color('#4b3a2a'), y0);
        }
        if (h > 60 && rnd() < 0.5) {
          const cx = rx0 + 2 + rnd() * Math.max(0.1, rx1 - rx0 - 4), cz = rz0 + 2 + rnd() * Math.max(0.1, rz1 - rz0 - 4);
          const ah = 6 + rnd() * 14;
          acc.box(cx - 0.2, cz - 0.2, cx + 0.2, cz + 0.2, topY, topY + ah, [seed, STYLE.PLAIN, 3, 3], new THREE.Color('#c7c9cc'), tint, roofCol, opts);
          antennas.push({ x: cx, y: topY + ah + 0.3, z: cz });
        }
        // rooftop billboard on midtown / outer mid-rises facing a street
        if ((dist === 'midtown' || dist === 'outer') && h > 12 && h < 60 && rnd() < 0.16) {
          const face = Math.floor(rnd() * 4);
          const bwid = Math.min(12, (face < 2 ? rz1 - rz0 : rx1 - rx0) - 2);
          if (bwid > 6) billboards.push(billboardSpot(face, rx0, rz0, rx1, rz1, topY, bwid, Math.floor(rnd() * 8)));
        }
      }
      // ---- architectural details ----
      {
        const det = getDet(b.bx, b.bz), dg = getDet(b.bx, b.bz, true);
        const C = (hex) => new THREE.Color(hex);
        const streetF = [Math.abs(x1 - b.cx) > L - sb - 1.5, Math.abs(x0 - b.cx) > L - sb - 1.5, Math.abs(z1 - b.cz) > L - sb - 1.5, Math.abs(z0 - b.cz) > L - sb - 1.5];
        const faces = [0, 1, 2, 3].filter((i) => streetF[i]);
        const R0 = [tiers[0][0], tiers[0][1], tiers[0][2], tiers[0][3]];
        const RT = [top[0], top[1], top[2], top[3]];
        const floorsAbove = Math.max(0, Math.floor((top[5] - (y0 + 4.6)) / fh));
        const light = col.clone().lerp(C('#ffffff'), 0.35), dark = col.clone().multiplyScalar(0.55);
        if (!round && (arch === 'classic' || arch === 'brick' || arch === 'civic')) {
          // cornice at the top of every tier + a stone band over the shop floor
          for (const t of tiers) {
            const R = [t[0], t[1], t[2], t[3]];
            for (let fi = 0; fi < 4; fi++) fbox(det, R, fi, -0.4, flen(R, fi) + 0.4, 0, 0.42, t[5] - 0.75, t[5] - 0.2, arch === 'brick' ? C('#cfc4b0') : light);
          }
          for (const fi of faces) fbox(det, R0, fi, -0.1, flen(R0, fi) + 0.1, 0, 0.18, y0 + 4.35, y0 + 4.75, arch === 'brick' ? C('#bdb1a0') : light);
        }
        if (arch === 'brick' && faces.length && top[5] - y0 < 36 && rnd() < 0.75) {
          // iron fire escape: platforms, rails and zig-zag stairs on a street face
          const fi = faces[Math.floor(rnd() * faces.length)], R = R0, Lf = flen(R, fi);
          if (Lf > 8) {
            const a0 = 1 + rnd() * (Lf - 5), iron = C('#26272a');
            for (let k = 1; k <= floorsAbove; k++) {
              const yf = y0 + 4.6 + (k - 1) * fh;
              fbox(det, R, fi, a0, a0 + 3.2, 0, 1.0, yf - 0.06, yf, iron);
              fbox(det, R, fi, a0, a0 + 3.2, 0.95, 1.0, yf, yf + 0.95, iron);
              fbox(det, R, fi, a0, a0 + 0.05, 0, 1.0, yf, yf + 0.95, iron);
              fbox(det, R, fi, a0 + 3.15, a0 + 3.2, 0, 1.0, yf, yf + 0.95, iron);
              if (k < floorsAbove) det.beam(fpt(R, fi, a0 + 0.4, 0.5, yf), fpt(R, fi, a0 + 2.8, 0.5, yf + fh), 0.12, iron);
            }
          }
        }
        if ((arch === 'brick' || arch === 'resi' || arch === 'loft') && faces.length) {
          // window air-conditioners
          const n = 5 + Math.floor(rnd() * 10);
          for (let k = 0; k < n; k++) {
            const fi = faces[Math.floor(rnd() * faces.length)], Lf = flen(R0, fi);
            const fl = Math.floor(rnd() * Math.max(1, floorsAbove));
            // facade U runs max->min on the +x and -z faces (see GeoAcc.box), so mirror to stay on a window
            const uw = Math.floor(rnd() * Math.max(1, Math.floor(Lf / cw))) * cw + cw * 0.5;
            if (uw > Lf - 0.5) continue;
            const a = fi === 0 || fi === 3 ? Lf - uw : uw;
            const yA = y0 + 4.6 + fl * fh + (mat[1] === 2 ? 0.13 : mat[1] === 1 ? 0.3 : 0.25) * fh + 0.02;
            if (yA + 0.5 > top[5]) continue;
            fbox(det, R0, fi, a - 0.32, a + 0.32, 0, 0.45, yA, yA + 0.42, C('#d9d9d4'));
          }
        }
        if ((arch === 'luxury' || arch === 'marina' || (arch === 'resi' && rnd() < 0.45)) && !round) {
          // balconies with glass / white rails on the street faces of the top tier
          const rail = arch === 'luxury' ? C('#9fc4d4') : C('#f2f2ee');
          for (const fi of faces.slice(0, 2)) {
            const R = RT, Lf = flen(R, fi);
            const segW = cw * 2, gapW = arch === 'marina' ? 0 : cw;
            const nf = Math.min(floorsAbove, 22);
            for (let k = 1; k <= nf; k++) {
              const yf = y0 + 4.6 + (k - 1) * fh;
              if (yf < top[4] + 0.5 || yf > top[5] - 1.2) continue;
              for (let a = 0.6; a + segW < Lf - 0.4; a += segW + gapW) {
                fbox(det, R, fi, a, a + segW, 0, 1.25, yf - 0.16, yf, C('#e9e6df'));
                fbox(det, R, fi, a, a + segW, 1.2, 1.25, yf, yf + 1.0, rail);
              }
            }
          }
        }
        if (arch === 'deco' && faces.length && !round) {
          // Art Deco: vertical fins with neon edges + eyebrow ledges at every floor
          const fi = faces[0], R = R0, Lf = flen(R, fi);
          const neon = C(NEON[Math.floor(rnd() * NEON.length)]);
          const fins = Lf > 14 ? [Lf * 0.2, Lf * 0.5, Lf * 0.8] : [Lf * 0.5];
          for (const a of fins) {
            fbox(det, R, fi, a - 0.15, a + 0.15, 0, 0.95, y0 + 4.6, top[5] + 1.8, light);
            fbox(dg, R, fi, a - 0.05, a + 0.05, 0.95, 1.0, y0 + 4.8, top[5] + 1.7, neon);
          }
          for (let k = 1; k <= Math.min(floorsAbove, 9); k++) {
            const yf = y0 + 4.6 + k * fh - 0.25;
            if (yf > top[5] - 0.3) break;
            for (const fj of faces) fbox(det, R0, fj, 0, flen(R0, fj), 0, 0.5, yf, yf + 0.08, light);
          }
          fbox(dg, R, fi, 0.2, Lf - 0.2, 0.05, 0.1, top[5] - 0.25, top[5] - 0.15, neon);
          // entrance canopy
          fbox(det, R0, fi, Lf * 0.5 - 2.4, Lf * 0.5 + 2.4, 0, 2.2, y0 + 3.4, y0 + 3.6, dark);
        }
        if ((arch === 'glass' || arch === 'modern' || arch === 'classic') && dist === 'downtown' && !round && rnd() < 0.55) {
          // lit crown along the top edge
          const crown = C(rnd() < 0.5 ? '#fff1d0' : '#a8e6ff');
          for (let fi = 0; fi < 4; fi++) fbox(dg, RT, fi, 0, flen(RT, fi), 0.02, 0.07, top[5] - 0.45, top[5] - 0.25, crown);
        }
        if (!round && (arch === 'glass' || arch === 'classic') && dist === 'downtown' && top[5] - y0 > 95 && rnd() < 0.35) {
          // pyramid cap
          const [rx0, rz0, rx1, rz1] = RT, cxp = (rx0 + rx1) / 2, czp = (rz0 + rz1) / 2, hp = Math.min(rx1 - rx0, rz1 - rz0) * 0.55, yt = top[5];
          const cap = arch === 'glass' ? C('#2c3e4f') : C('#4f8a78');
          det.tri([rx0, yt, rz1], [rx1, yt, rz1], [cxp, yt + hp, czp], cap);
          det.tri([rx1, yt, rz1], [rx1, yt, rz0], [cxp, yt + hp, czp], cap);
          det.tri([rx1, yt, rz0], [rx0, yt, rz0], [cxp, yt + hp, czp], cap);
          det.tri([rx0, yt, rz0], [rx0, yt, rz1], [cxp, yt + hp, czp], cap);
          dg.box(cxp - 0.2, yt + hp, czp - 0.2, cxp + 0.2, yt + hp + 4, czp + 0.2, C('#ff3030'));
        } else if (!round && dist === 'downtown' && top[5] - y0 > 110 && top[2] - top[0] > 20 && top[3] - top[1] > 20 && rnd() < 0.5) {
          // helipad with an H and corner lights
          const cxp = (top[0] + top[2]) / 2, czp = (top[1] + top[3]) / 2, yt = top[5];
          det.box(cxp - 7, yt, czp - 7, cxp + 7, yt + 0.3, czp + 7, C('#3a3d42'));
          det.box(cxp - 2.4, yt + 0.3, czp - 3, cxp - 1.6, yt + 0.33, czp + 3, C('#f2f2f2'));
          det.box(cxp + 1.6, yt + 0.3, czp - 3, cxp + 2.4, yt + 0.33, czp + 3, C('#f2f2f2'));
          det.box(cxp - 1.6, yt + 0.3, czp - 0.4, cxp + 1.6, yt + 0.33, czp + 0.4, C('#f2f2f2'));
          for (const [ox, oz] of [[-6.6, -6.6], [6.6, -6.6], [6.6, 6.6], [-6.6, 6.6]]) dg.box(cxp + ox - 0.2, yt + 0.3, czp + oz - 0.2, cxp + ox + 0.2, yt + 0.6, czp + oz + 0.2, C('#7dff6e'));
          world.addFloor({ minX: cxp - 7, maxX: cxp + 7, minZ: czp - 7, maxZ: czp + 7, y: yt + 0.3 });
          helipads.push({ x: cxp, y: yt + 0.3, z: czp });
        }
        if ((arch === 'luxury' || arch === 'marina') && !round && top[2] - top[0] > 14 && top[3] - top[1] > 14 && rnd() < 0.6) {
          // rooftop pool deck
          const cxp = (top[0] + top[2]) / 2, czp = (top[1] + top[3]) / 2, yt = top[5];
          det.box(cxp - 6, yt, czp - 4, cxp + 6, yt + 0.2, czp + 4, C('#9c7b5a'));
          det.box(cxp - 4.5, yt + 0.2, czp - 2.2, cxp + 4.5, yt + 0.24, czp + 2.2, C('#2aa5d8'));
          for (let k = -4; k <= 4; k += 2) det.box(cxp + k - 0.35, yt + 0.2, czp + 2.8, cxp + k + 0.35, yt + 0.55, czp + 3.8, C('#f2f2f2'));
          world.addFloor({ minX: cxp - 6, maxX: cxp + 6, minZ: czp - 4, maxZ: czp + 4, y: yt + 0.2 });
        }
        if (arch === 'brick' && !round && rnd() < 0.7) {
          // wooden water tower on legs
          const [rx0, rz0, rx1, rz1] = RT;
          const cxp = rx0 + 3 + rnd() * Math.max(0.1, rx1 - rx0 - 6), czp = rz0 + 3 + rnd() * Math.max(0.1, rz1 - rz0 - 6), yt = top[5];
          for (const [ox, oz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) det.box(cxp + ox - 0.1, yt, czp + oz - 0.1, cxp + ox + 0.1, yt + 3, czp + oz + 0.1, C('#2a2523'));
          det.cyl(cxp, czp, 1.7, yt + 3, yt + 6.2, C('#7a5a3e'), 12);
          det.cyl(cxp, czp, 1.8, yt + 6.2, yt + 6.5, C('#3a3330'), 12);
          det.cyl(cxp, czp, 0.9, yt + 6.5, yt + 7.4, C('#3a3330'), 8);
        }
      }
      // shop signs on street-facing ground floors
      if ((style === STYLE.SHOP || style === STYLE.DECO || (style === STYLE.RESI && dist !== 'midtown')) && !b.special) {
        const fronts = [];
        if (Math.abs(x1 - b.cx) > L - sb - 1.5) fronts.push([1, 0]);
        if (Math.abs(x0 - b.cx) > L - sb - 1.5) fronts.push([-1, 0]);
        if (Math.abs(z1 - b.cz) > L - sb - 1.5) fronts.push([0, 1]);
        if (Math.abs(z0 - b.cz) > L - sb - 1.5) fronts.push([0, -1]);
        for (const [nx, nz] of fronts) {
          if (rnd() < 0.35) continue;
          const fIdx = nx > 0 ? 0 : nx < 0 ? 1 : nz > 0 ? 2 : 3;
          if (myUnits.length && fIdx === unitFace) continue;
          const faceW = nx !== 0 ? d : w;
          const sw = Math.min(faceW - 1.5, 3.5 + rnd() * 2.5);
          if (sw < 2.5) continue;
          const sh = sw / 4;
          const along = (rnd() - 0.5) * Math.max(0, faceW - sw - 1);
          let sx, sz;
          if (nx !== 0) { sx = nx > 0 ? x1 + 0.12 : x0 - 0.12; sz = (z0 + z1) / 2 + along; }
          else { sz = nz > 0 ? z1 + 0.12 : z0 - 0.12; sx = (x0 + x1) / 2 + along; }
          signs.push({ x: sx, y: y0 + 4.05 + sh / 2, z: sz, nx, nz, w: sw, h: sh, idx: Math.floor(rnd() * 32) });
        }
        // vertical hotel blade sign
        if (style === STYLE.DECO && h > 16 && fronts.length && rnd() < 0.7) {
          const [nx, nz] = fronts[0];
          let sx, sz;
          if (nx !== 0) { sx = nx > 0 ? x1 + 0.9 : x0 - 0.9; sz = z0 + 2; }
          else { sz = nz > 0 ? z1 + 0.9 : z0 - 0.9; sx = x0 + 2; }
          signs.push({ x: sx, y: y0 + 9, z: sz, nx, nz, w: 1.4, h: 6.5, idx: 0, blade: true });
        }
      }
      // collision: each tier; the lowest one is hollowed out where units are
      for (let ti = 0; ti < tiers.length; ti++) {
        const t = tiers[ti];
        if (ti === 0 && myUnits.length) {
          const yU = y0 + UNIT_H;
          world.add({ kind: 'box', minX: t[0], minZ: t[1], maxX: t[2], maxZ: t[3], minY: yU, maxY: t[5], building: true });
          const holes = myUnits.map((u) => unitAABB(u, -u.uw / 2, u.uw / 2, 0, u.ud));
          for (const r of subtractRects([t[0], t[1], t[2], t[3]], holes)) world.add({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: yU, building: true });
          for (const u of myUnits) {
            // storefront with a door gap
            for (const [a0, a1] of [[-u.uw / 2, u.doorA - 0.95], [u.doorA + 0.95, u.uw / 2]]) {
              if (a1 - a0 < 0.05) continue;
              const r = unitAABB(u, a0, a1, 0, 0.3);
              world.add({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: -1, maxY: yU, building: true, glass: true });
            }
            const r = unitAABB(u, u.doorA - 0.95, u.doorA + 0.95, 0, 0.3);
            world.add({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: y0 + 3.05, maxY: yU, building: true });
          }
        } else world.add({ kind: 'box', minX: t[0], minZ: t[1], maxX: t[2], maxZ: t[3], minY: t[4] - (t[4] > 1 ? 0 : 1), maxY: t[5], building: true });
        world.addFloor({ minX: t[0], maxX: t[2], minZ: t[1], maxZ: t[3], y: t[5] });
      }
      if (!round) {
        const [rx0, rz0, rx1, rz1] = top;
        const ph = style === STYLE.GLASS ? 1.4 : 1.0, pt = 0.35;
        if (rx1 - rx0 > 4 && rz1 - rz0 > 4) {
          for (const r of [[rx0, rz0, rx1, rz0 + pt], [rx0, rz1 - pt, rx1, rz1], [rx0, rz0, rx0 + pt, rz1], [rx1 - pt, rz0, rx1, rz1]]) world.add({ kind: 'box', minX: r[0], minZ: r[1], maxX: r[2], maxZ: r[3], minY: topY, maxY: topY + ph, building: true });
        }
      }
      for (const u of myUnits) { u.top = { x0: top[0], z0: top[1], x1: top[2], z1: top[3], y: topY }; }
      list.push({ x0, z0, x1, z1, h: topY, style, block: b, units: myUnits });
    }
  }

  const detMat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }), 'bldDetail');
  const detGlowMat = atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'bldDetailGlow');
  for (const [m, matD, shadow] of [[dets, detMat, true], [dglows, detGlowMat, false]]) {
    for (const da of m.values()) {
      if (da.empty) continue;
      const me = new THREE.Mesh(da.geo(), matD);
      me.castShadow = shadow; me.receiveShadow = shadow; me.matrixAutoUpdate = false;
      scene.add(me);
    }
  }
  const mat = facadeMaterial();
  const meshes = [];
  for (const acc of accs.values()) {
    if (acc.empty) continue;
    const m = new THREE.Mesh(acc.toGeometry(), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    scene.add(m);
    meshes.push(m);
  }
  return { meshes, list, signs, billboards, antennas, material: mat, units, helipads };
}

function billboardSpot(face, rx0, rz0, rx1, rz1, topY, w, idx) {
  const h = w * 0.5;
  const y = topY + 2 + h / 2;
  switch (face) {
    case 0: return { x: rx1 - 0.6, y, z: (rz0 + rz1) / 2, nx: 1, nz: 0, w, h, idx };
    case 1: return { x: rx0 + 0.6, y, z: (rz0 + rz1) / 2, nx: -1, nz: 0, w, h, idx };
    case 2: return { x: (rx0 + rx1) / 2, y, z: rz1 - 0.6, nx: 0, nz: 1, w, h, idx };
    default: return { x: (rx0 + rx1) / 2, y, z: rz0 + 0.6, nx: 0, nz: -1, w, h, idx };
  }
}

export { CELL };
