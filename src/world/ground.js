// Ground surfaces: asphalt road grid with analytic markings, raised block slabs (sidewalks, parks,
// plazas, parking), promenade, sand beach with rounded corners, ocean and distant islands.
import * as THREE from 'three';
import { atmoMat, GLSL_NOISE, GLSL_LAMPS, GLSL_SHOPS, GLSL_WET, GLSL_LAND } from '../engine/shaderlib.js';
import { CELL, HALF_ROAD, N, COAST, PROM, BLOCK_HALF, CURB_H, BT, beachHeight, SEA_LEVEL, GRIDS, BRIDGE, BRIDGES, EDGE, bridgesOn } from './layout.js';
import { buildIslandMeshes } from './islands.js';
import { GLSL_SWELL } from './swell.js';

const VWP_VERT = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
};

const ROAD_FN = /* glsl */`
struct SurfOut { vec3 albedo; float rough; };
SurfOut roadSurface(vec3 wp){
  vec2 p = wp.xz;
  vec2 rc = floor(p / 100.0 + 0.5) * 100.0;
  vec2 d = p - rc;
  float ax = abs(d.x), az = abs(d.y);
  bool ns = ax < 8.0;
  bool ew = az < 8.0;
  // the bridges over the channels: one long road, no cross streets
  if (${[...new Set(BRIDGES.map((b) => `(p.y < ${b.zS.toFixed(1)} && p.y > ${b.zN.toFixed(1)})`))].join(' || ')}) { ew = false; az = 50.0; d.y = 50.0; }
  float n = fbm3(p * 0.33);
  float n2 = vnoise(p * 3.3);
  // sun-bleached asphalt: a touch lighter and warmer than fresh tar, so shaded streets aren't black-navy
  vec3 asph = vec3(0.078, 0.076, 0.074) * (0.78 + 0.38 * n) * (0.9 + 0.2 * n2);
  float patchN = vnoise(p * 0.05 + 3.0);
  asph *= mix(1.0, 0.78, smoothstep(0.72, 0.74, patchN));
  float mark = 0.0, yellow = 0.0, track = 0.0;
  if (!(ns && ew)) {
    float across = ns ? d.x : d.y;
    float along = ns ? p.y : p.x;
    float alongD = ns ? az : ax;
    float aa = abs(across);
    float inCross = step(8.6, alongD) * step(alongD, 12.0);
    float nearInt = step(alongD, 13.2);
    yellow = aaband(aa, 0.1, 0.22) * (1.0 - nearInt);
    float dash = step(fract(along / 9.0), 0.38);
    float lane = aaband(aa, 3.43, 3.57) * dash * (1.0 - nearInt);
    float edge = aaband(aa, 7.05, 7.2) * (1.0 - inCross);
    float zebra = inCross * step(fract((across + 8.0) / 1.15), 0.55) * step(aa, 7.4);
    float side = ns ? sign(d.y) * d.x : -sign(d.x) * d.y;
    float stopL = aaband(alongD, 12.35, 12.85) * step(0.0, side) * step(aa, 7.2) * step(0.3, aa);
    mark = max(max(lane, edge), max(zebra, stopL));
    float l1 = abs(aa - 1.95), l2 = abs(aa - 5.45);
    track = (smoothstep(0.9, 0.5, abs(l1 - 0.8)) + smoothstep(0.9, 0.5, abs(l2 - 0.8))) * 0.5;
    // street wear: rectangular repair patches over one lane, tar-sealed cracks snaking along, a manhole cover in
    // some lanes, oil drips where cars wait at the stop line
    float seg = floor(along / 14.0);
    float laneI = floor(across / 3.5);
    float ph = hash12(vec2(seg, laneI + 17.0));
    vec2 pl = vec2(fract(along / 14.0) * 14.0, across - laneI * 3.5);
    float patchR = step(0.86, ph) * step(1.0 + ph * 3.0, pl.x) * step(pl.x, 6.0 + ph * 7.0) * step(0.25, pl.y) * step(pl.y, 3.25);
    asph = mix(asph, vec3(0.05, 0.05, 0.052) * (0.9 + 0.2 * n2), patchR * 0.85);
    float snake = abs(across - (laneI + 0.5) * 3.5 - sin(along * 0.23 + seg) * 0.45 - (vnoise(vec2(along * 0.7, seg)) - 0.5) * 0.9);
    float tar = (1.0 - smoothstep(0.015, 0.045, snake)) * step(0.6, hash12(vec2(seg, laneI + 3.0))) * step(2.0, fract(along / 14.0) * 14.0) * step(fract(along / 14.0) * 14.0, 11.5);
    asph = mix(asph, vec3(0.03), tar * 0.8);
    float mhSeg = floor(along / 41.0);
    float mhOn = step(0.6, hash12(vec2(mhSeg, laneI + 9.0)));
    float mhD = length(vec2(fract(along / 41.0) * 41.0 - 20.0, across - (laneI + 0.5) * 3.5));
    float mh = mhOn * (1.0 - smoothstep(0.34, 0.37, mhD));
    float mhRing = mhOn * aaband(mhD, 0.34, 0.39);
    float grid = step(0.5, fract((along + across) * 4.0)) * 0.25;
    asph = mix(asph, vec3(0.11, 0.105, 0.1) * (0.8 + grid), mh);
    asph = mix(asph, vec3(0.05), mhRing);
    float oil = smoothstep(0.55, 0.85, fbm3(p * 0.7)) * (1.0 - smoothstep(13.0, 30.0, alongD)) * step(0.3, aa) * step(aa, 7.0) * step(0.0, side);
    asph *= 1.0 - oil * 0.35 * smoothstep(0.6, 1.0, 1.0 - abs(fract(aa / 3.5) - 0.5) * 2.0);
  } else {
    float mh = length(fract(p / 37.0) - 0.5);
    asph = mix(asph, vec3(0.08), aaband(mh, 0.0, 0.025) * 0.6);
  }
  float wear = smoothstep(0.2, 0.8, vnoise(p * 1.6));
  mark *= mix(0.5, 1.0, wear);
  yellow *= mix(0.55, 1.0, wear);
  vec3 col = asph * (1.0 - track * 0.18);
  col = mix(col, vec3(0.74, 0.74, 0.71), mark);
  col = mix(col, vec3(0.82, 0.58, 0.1), yellow);
  float rough = mix(0.93, 0.72, max(mark, yellow));
  float puddle = smoothstep(0.52, 0.68, fbm3(p * 0.11 + 7.0));
  col *= mix(1.0, 0.5, uWet);
  rough = mix(rough, mix(0.3, 0.035, puddle), uWet);
  return SurfOut(col, rough);
}
`;

const BLOCK_FN = /* glsl */`
SurfOut blockSurface(vec3 wp, float type, float seed, float ny){
  vec2 p = wp.xz;
  float wetDark = mix(1.0, 0.62, uWet);
  if (ny < 0.5) {
    vec3 c = vec3(0.42, 0.41, 0.39) * (0.85 + 0.2 * vnoise(p * 4.0));
    return SurfOut(c * wetDark, mix(0.85, 0.35, uWet));
  }
  if (type > 3.5 && type < 4.5) { // promenade: wooden boardwalk with tile borders
    bool alongX = abs(p.y) > abs(p.x);
    float across = alongX ? abs(p.y) : abs(p.x);
    float along = alongX ? p.x : p.y;
    if (across < 709.2 || across > 714.8) {
      vec2 tl = fract(p / 0.9);
      float j = aaband(tl.x, 0.0, 0.05) + aaband(tl.y, 0.0, 0.05);
      vec3 c = vec3(0.45, 0.42, 0.38) * (0.9 + 0.12 * hash12(floor(p / 0.9))) * (1.0 - 0.25 * clamp(j, 0.0, 1.0));
      return SurfOut(c * wetDark, mix(0.8, 0.3, uWet));
    }
    float plank = floor((across - 709.2) / 0.28);
    float ph = hash12(vec2(plank, floor(along / 3.7 + hash12(vec2(plank, 2.0)))));
    float seam = aaband(fract((across - 709.2) / 0.28), 0.0, 0.08);
    vec3 wood = mix(vec3(0.42, 0.29, 0.18), vec3(0.55, 0.4, 0.26), ph) * (0.85 + 0.25 * vnoise(vec2(along * 0.8, across * 9.0)));
    wood *= 1.0 - seam * 0.5;
    return SurfOut(wood * wetDark, mix(0.75, 0.25, uWet));
  }
  vec2 bc = (floor(p / 100.0) + 0.5) * 100.0;
  vec2 bl = p - bc;
  float m = max(abs(bl.x), abs(bl.y));
  if (m > 41.65) {
    vec3 c = vec3(0.4, 0.39, 0.375) * (0.88 + 0.14 * vnoise(p * 3.0));
    return SurfOut(c * wetDark, mix(0.8, 0.3, uWet));
  }
  if (m > 37.5) {
    vec2 tl = fract(p / 1.5);
    vec2 ti = floor(p / 1.5);
    float j = max(aaband(tl.x, 0.0, 0.035), aaband(tl.y, 0.0, 0.035));
    // worn concrete slabs: each slab its own shade, grime gathering along the kerb and the shop fronts, a few
    // hairline cracks and old chewing-gum spots
    vec3 c = vec3(0.285, 0.28, 0.268) * (0.84 + 0.2 * hash12(ti)) * (0.88 + 0.18 * vnoise(p * 0.7));
    c *= 1.0 - j * 0.42;
    float stain = smoothstep(0.55, 0.85, fbm3(p * 0.4 + seed));
    c *= 1.0 - stain * 0.22;
    float edge = max(1.0 - smoothstep(0.0, 0.9, 41.65 - m), 1.0 - smoothstep(0.0, 0.7, m - 37.5));
    c *= 1.0 - edge * 0.16 * (0.6 + 0.4 * vnoise(p * 2.0));
    vec2 ct = tl - 0.5;
    float crack = step(0.82, hash12(ti + 7.0)) * aaband(abs(ct.x * 0.8 + ct.y + sin(ct.x * 9.0 + ti.y) * 0.06), 0.0, 0.012);
    c *= 1.0 - crack * 0.4;
    vec2 gq = floor(p * 3.0);
    float gum = step(0.985, hash12(gq)) * (1.0 - smoothstep(0.08, 0.16, length(fract(p * 3.0) - 0.5)));
    c = mix(c, vec3(0.16, 0.155, 0.15), gum * 0.8);
    return SurfOut(c * wetDark, mix(0.86, 0.22, uWet));
  }
  if (type > 9.5) { // Sky Tower plaza: granite rings around the tower
    float rr = length(bl);
    vec2 tl = fract(p / 2.0); vec2 ti = floor(p / 2.0);
    float j = max(aaband(tl.x, 0.0, 0.02), aaband(tl.y, 0.0, 0.02));
    vec3 c = mix(vec3(0.43, 0.41, 0.38), vec3(0.29, 0.285, 0.28), aaband(fract(rr / 6.0), 0.0, 0.5)) * (0.88 + 0.16 * hash12(ti)) * (0.9 + 0.15 * fbm3(p * 0.2));
    c *= 1.0 - j * 0.25;
    return SurfOut(c * wetDark, mix(0.8, 0.12, uWet));
  }
  if (type > 8.5) { // container yard: concrete slabs, oil, yellow lane lines between the rows
    vec2 tl = fract(p / 6.0);
    float j = max(aaband(tl.x, 0.0, 0.008), aaband(tl.y, 0.0, 0.008));
    vec3 c = vec3(0.47, 0.46, 0.44) * (0.85 + 0.2 * fbm3(p * 0.15)) * (1.0 - j * 0.3);
    float oil = smoothstep(0.65, 0.85, fbm3(p * 0.3 + 3.0));
    c *= 1.0 - oil * 0.3;
    float lane = aaband(fract((bl.y + 37.5) / 15.0), 0.0, 0.014);
    c = mix(c, vec3(0.78, 0.62, 0.12), lane * 0.9);
    return SurfOut(c * wetDark, mix(0.85, 0.25, uWet));
  }
  if (type > 7.5) { // stadium surroundings: big paving slabs
    vec2 tl = fract(p / 2.4); vec2 ti = floor(p / 2.4);
    float j = max(aaband(tl.x, 0.0, 0.025), aaband(tl.y, 0.0, 0.025));
    vec3 c = vec3(0.4, 0.385, 0.36) * (0.86 + 0.14 * hash12(ti)) * (0.86 + 0.2 * fbm3(p * 0.2)) * (1.0 - j * 0.35);
    return SurfOut(c * wetDark, mix(0.75, 0.2, uWet));
  }
  if (type > 6.5) { // construction site: packed dirt, gravel and tyre ruts
    float n = fbm3(p * 0.35);
    vec3 dirt = mix(vec3(0.33, 0.25, 0.17), vec3(0.45, 0.37, 0.27), n) * (0.85 + 0.25 * vnoise(p * 3.0));
    float rut = aaband(fract((bl.x + bl.y * 0.2) / 7.0), 0.45, 0.55) * 0.25;
    dirt *= 1.0 - rut;
    return SurfOut(dirt * mix(1.0, 0.6, uWet), mix(0.97, 0.5, uWet));
  }
  if (type > 5.5) { // gas station forecourt: concrete slabs with oil stains
    vec2 tl = fract(p / 4.0);
    float j = max(aaband(tl.x, 0.0, 0.012), aaband(tl.y, 0.0, 0.012));
    vec3 c = vec3(0.52, 0.51, 0.49) * (0.88 + 0.15 * fbm3(p * 0.3));
    float oil = smoothstep(0.62, 0.8, fbm3(p * 0.5 + 7.0));
    c *= (1.0 - j * 0.35) * (1.0 - oil * 0.45);
    return SurfOut(c * wetDark, mix(0.7, 0.1, uWet));
  }
  if (type > 4.5) { // suburban lawns (mowed stripes)
    float gn = fbm3(p * 0.3);
    vec3 grass = mix(vec3(0.09, 0.2, 0.045), vec3(0.17, 0.28, 0.07), gn) * (0.85 + 0.25 * vnoise(p * 3.0));
    grass *= 0.9 + 0.1 * step(0.5, fract((bl.x + bl.y) / 3.0));
    return SurfOut(grass * mix(1.0, 0.75, uWet), mix(0.95, 0.7, uWet));
  }
  if (type > 2.5) { // parking lot
    vec3 c = vec3(0.06, 0.062, 0.066) * (0.8 + 0.35 * fbm3(p * 0.4));
    float row = mod(bl.y + 37.5, 18.0);
    float inStall = step(0.4, row) * step(row, 11.4);
    float lineX = aaband(fract((bl.x + 37.5) / 2.7), 0.0, 0.045) * inStall * step(abs(row - 5.9), 5.3);
    float lineY = aaband(row, 5.8, 5.95) * step(abs(bl.x), 34.0);
    float mk = max(lineX, lineY) * step(abs(bl.x), 34.0);
    c = mix(c, vec3(0.72), mk);
    float puddle = smoothstep(0.52, 0.68, fbm3(p * 0.11 + 3.0));
    return SurfOut(c * mix(1.0, 0.5, uWet), mix(mix(0.9, 0.7, mk), mix(0.3, 0.04, puddle), uWet));
  }
  if (type > 1.5) { // plaza
    vec2 tl = fract(p / 3.0);
    vec2 ti = floor(p / 3.0);
    float j = max(aaband(tl.x, 0.0, 0.02), aaband(tl.y, 0.0, 0.02));
    float checker = mod(ti.x + ti.y, 2.0);
    vec3 c = mix(vec3(0.46, 0.43, 0.39), vec3(0.34, 0.32, 0.3), checker) * (0.92 + 0.1 * hash12(ti));
    float ring = aaband(abs(length(bl) - 16.0), 0.0, 1.2);
    c = mix(c, vec3(0.32, 0.3, 0.3), ring);
    c *= 1.0 - j * 0.3;
    return SurfOut(c * wetDark, mix(0.7, 0.15, uWet));
  }
  if (type > 0.5) { // park
    float path = min(min(abs(bl.x - bl.y), abs(bl.x + bl.y)) / 1.41, abs(length(bl) - 21.0));
    path = min(path, min(abs(bl.x), abs(bl.y)) + step(14.0, length(bl)) * 100.0);
    float onPath = 1.0 - smoothstep(1.3, 1.6, path);
    float gn = fbm3(p * 0.25);
    vec3 grass = mix(vec3(0.07, 0.16, 0.035), vec3(0.15, 0.24, 0.06), gn) * (0.85 + 0.25 * vnoise(p * 2.5));
    grass *= 0.92 + 0.08 * step(0.5, fract(bl.x / 4.0));
    vec3 gravel = vec3(0.5, 0.45, 0.38) * (0.85 + 0.2 * vnoise(p * 6.0));
    vec3 c = mix(grass, gravel, onPath);
    return SurfOut(c * mix(1.0, 0.75, uWet), mix(0.95, 0.85, onPath) * mix(1.0, 0.7, uWet));
  }
  // building lots / courtyards
  vec2 tl = fract(p / 0.6);
  float j = max(aaband(tl.x, 0.0, 0.06), aaband(tl.y, 0.0, 0.06));
  vec3 c = vec3(0.3, 0.295, 0.285) * (0.85 + 0.2 * fbm3(p * 0.5)) * (1.0 - j * 0.2);
  return SurfOut(c * wetDark, mix(0.88, 0.3, uWet));
}
`;

export function roadMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  return atmoMat(m, 'road', (sh) => {
    VWP_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uWet;\n${GLSL_NOISE}\n${GLSL_LAMPS}\n${GLSL_SHOPS}\n${GLSL_WET}\n${ROAD_FN}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nSurfOut so = roadSurface(vWP);\ndiffuseColor.rgb = so.albedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = so.rough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += so.albedo * (streetLight(vWP) + shopSpill(vWP)) + pow(min(streetLight(vWP), vec3(2.0)), vec3(2.0)) * (1.0 - so.rough) * 0.06 + wetReflect(vWP) * mix(0.3, 1.1, 1.0 - so.rough);');
  });
}

function blockMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  return atmoMat(m, 'block', (sh) => {
    VWP_VERT(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aBlock;\nvarying vec2 vBlock;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlock = aBlock;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nvarying vec2 vBlock;\nuniform float uWet;\n${GLSL_NOISE}\n${GLSL_LAMPS}\n${GLSL_SHOPS}\n${GLSL_WET}\n${ROAD_FN}\n${BLOCK_FN}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nSurfOut so = blockSurface(vWP, vBlock.x, vBlock.y, vWN.y);\ndiffuseColor.rgb = so.albedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = so.rough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += so.albedo * (streetLight(vWP) + shopSpill(vWP)) + pow(min(streetLight(vWP), vec3(2.0)), vec3(2.0)) * (1.0 - so.rough) * 0.05 + wetReflect(vWP) * mix(0.15, 0.7, 1.0 - so.rough);');
  });
}

function sandMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  return atmoMat(m, 'sand', (sh) => {
    VWP_VERT(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uWet;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 sp = vWP.xz;
        float rip = sin(dot(sp, vec2(0.7, 0.5)) * 2.4 + vnoise(sp * 0.3) * 5.0) * 0.5 + 0.5;
        vec3 sand = vec3(0.58, 0.48, 0.33) * (0.86 + 0.16 * fbm3(sp * 0.2)) * (0.95 + 0.06 * rip);
        float wetLine = smoothstep(${(SEA_LEVEL + 0.35).toFixed(2)}, ${(SEA_LEVEL + 0.02).toFixed(2)}, vWP.y);
        float wetAll = max(wetLine, uWet * 0.6);
        sand = mix(sand, sand * vec3(0.55, 0.5, 0.45), wetAll);
        diffuseColor.rgb = sand;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.96, 0.35, wetAll);');
  });
}

// the swell grid round the camera (see buildGround): its centre x, z and half size (0: none, the flat sea everywhere)
const SEA_GRID = { value: new THREE.Vector3(0, 0, 0) };
const SEABED = 'float seabed(float d){ return d < 70.0 ? 0.12 - 0.017 * d : max(-30.0, -1.07 - (d - 70.0) * 0.06); }';
// the sea: the flat ring out to the horizon, or (grid) the fine mesh round the camera that the swell lifts and drops.
// The flat sea leaves a hole where the grid lies, and the grid keeps off the island square the flat sea never covered
function oceanMaterial(grid = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0 });
  return atmoMat(m, grid ? 'oceanSwell' : 'ocean', (sh) => {
    sh.uniforms.uGrid = SEA_GRID;
    VWP_VERT(sh);
    if (grid) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uWet;\nuniform vec3 uGrid;\n${GLSL_LAND}\n${SEABED}\n${GLSL_SWELL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec2 swp = (modelMatrix * vec4(transformed, 1.0)).xz;
            vec2 se = abs(swp - uGrid.xy);
            float sedge = 1.0 - smoothstep(uGrid.z * 0.6, uGrid.z * 0.94, max(se.x, se.y));
            transformed.y += swellH(swp, uTime, 1.0 + uWet * 0.8) * swellCalm(swp) * sedge;
          }`);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uTime;\nuniform float uWet;\nuniform float uNight;\nuniform vec3 uGrid;\n${GLSL_NOISE}
        ${GLSL_LAND}
        ${SEABED}
        ${GLSL_SWELL}
        vec2 wave(vec2 p, vec2 dir, float amp, float k, float w, float t){ float ph = dot(dir, p) * k - w * t; return dir * (amp * k * cos(ph)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${grid ? 'if (max(abs(vWP.x), abs(vWP.z)) < 742.0) discard;'
                : 'if (uGrid.z > 0.0 && max(abs(vWP.x - uGrid.x), abs(vWP.z - uGrid.y)) < uGrid.z - 0.4) discard;'}
        vec2 op = vWP.xz;
        float camDist = length(vWP - cameraPosition);
        float t = uTime;
        float storm = 1.0 + uWet * 0.8;
        float idist = islandD(op);
        vec2 g = vec2(0.0);
        // the swell (world/swell.js: the same waves the grid is lifted by and the jet skis ride), weaker over the shallows
        float sdepth = ${SEA_LEVEL.toFixed(2)} - seabed(idist);
        g += swellG(op, t, storm) * mix(0.35, 1.0, smoothstep(1.0, 7.0, sdepth));
        g += wave(op, normalize(vec2(1.0, -0.2)), 0.07, 0.61, 1.9, t);
        g += wave(op, normalize(vec2(-0.7, -0.6)), 0.04, 1.1, 2.6, t);
        float detail = 1.0 / (1.0 + camDist * 0.006);
        float e = 0.2;
        vec2 rp = op * 0.8 + vec2(t * 0.35, t * 0.22);
        float r0 = vnoise(rp), rx = vnoise(rp + vec2(e, 0.0)), rz = vnoise(rp + vec2(0.0, e));
        g += vec2(rx - r0, rz - r0) / e * 0.12 * detail;
        vec2 rp2 = op * 2.7 - vec2(t * 0.6, t * 0.4);
        float s0 = vnoise(rp2), sx = vnoise(rp2 + vec2(e, 0.0)), sz = vnoise(rp2 + vec2(0.0, e));
        g += vec2(sx - s0, sz - s0) / e * 0.05 * detail;
        g *= mix(1.0, 0.35, smoothstep(300.0, 3000.0, camDist));
        vec3 wN = normalize(vec3(-g.x, 1.0, -g.y));
        float depth = ${SEA_LEVEL.toFixed(2)} - seabed(idist);
        vec3 shallow = vec3(0.06, 0.42, 0.40);
        vec3 deep = vec3(0.006, 0.04, 0.07);
        vec3 wcol = mix(shallow, deep, smoothstep(0.0, 16.0, depth));
        wcol = mix(vec3(0.42, 0.4, 0.3), wcol, smoothstep(0.0, 1.1, depth));
        // surf: thin crests rolling in parallel to the shore, laced (not blotches), and a swash line where the water
        // runs out on the sand
        float crest = pow(max(0.5 + 0.5 * sin(idist * 0.75 - t * 1.7 + vnoise(op * 0.15) * 6.0), 0.0), 6.0);
        float lace = smoothstep(0.45, 0.8, vnoise(op * 2.2 + t * 0.15) * 0.6 + vnoise(op * 5.5 - t * 0.3) * 0.4);
        float zone = smoothstep(1.3, 0.15, depth);
        float edge = 1.0 - smoothstep(0.0, 0.025, depth);
        float foam = clamp(zone * crest * (0.25 + 0.75 * lace) + edge * lace * 0.8, 0.0, 1.0) * step(0.004, depth);
        wcol = mix(wcol, vec3(0.85, 0.88, 0.9), foam);
        diffuseColor.rgb = wcol;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.035, 0.12, smoothstep(200.0, 2500.0, camDist)), 0.7, foam);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);')
      // shallow water near the beach lets the sand show through instead of mirroring the white sky
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectSpecular *= mix(0.3, 1.0, smoothstep(0.2, 3.5, depth));
        // the moon's (and a sinking sun's) glint: a path of sparkles on the wavelets, not one blinding blob through the bloom
        float spark = smoothstep(0.42, 0.82, vnoise(op * 3.1 + vec2(t * 0.9, -t * 0.7)) * 0.6 + vnoise(op * 7.3 - vec2(t * 1.3)) * 0.4);
        spark = mix(1.0, 0.25 + 1.6 * spark, detail);
        reflectedLight.directSpecular = min(reflectedLight.directSpecular * (1.0 - 0.7 * uNight) * spark, vec3(mix(13.0, 2.5, uNight)));`);
  });
}

// ---------- geometry builders ----------
function pushQuad(pos, nrm, idx, a, b, c, d, n) {
  const base = pos.length / 3;
  pos.push(...a, ...b, ...c, ...d);
  for (let i = 0; i < 4; i++) nrm.push(...n);
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function buildRoads() {
  const pos = [], nrm = [], idx = [];
  const up = [0, 1, 0];
  for (const R of GRIDS) {
    // N-S roads (full length)
    for (let i = R.i0; i <= R.i1; i++) {
      const x = i * CELL, za = R.z0 - HALF_ROAD, zb = R.z1 + HALF_ROAD;
      pushQuad(pos, nrm, idx, [x - HALF_ROAD, 0, za], [x - HALF_ROAD, 0, zb], [x + HALF_ROAD, 0, zb], [x + HALF_ROAD, 0, za], up);
    }
    // E-W roads between N-S roads
    for (let j = R.j0; j <= R.j1; j++) {
      const z = j * CELL;
      for (let i = R.i0; i < R.i1; i++) {
        const x0 = i * CELL + HALF_ROAD, x1 = (i + 1) * CELL - HALF_ROAD;
        pushQuad(pos, nrm, idx, [x0, 0, z - HALF_ROAD], [x0, 0, z + HALF_ROAD], [x1, 0, z + HALF_ROAD], [x1, 0, z - HALF_ROAD], up);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

// raised slab (top + 4 sides) with per-vertex block attributes
function slab(pos, nrm, idx, blk, x0, z0, x1, z1, y0, y1, type, seed) {
  const add = (a, b, c, d, n) => { pushQuad(pos, nrm, idx, a, b, c, d, n); for (let i = 0; i < 4; i++) blk.push(type, seed); };
  add([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  add([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
  add([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  add([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  add([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
}

function buildSlabs(blocks) {
  const pos = [], nrm = [], idx = [], blk = [];
  for (const b of blocks) {
    slab(pos, nrm, idx, blk, b.cx - BLOCK_HALF, b.cz - BLOCK_HALF, b.cx + BLOCK_HALF, b.cz + BLOCK_HALF, 0, CURB_H, b.type, (b.seed % 1000) / 10);
  }
  // promenade rings (open where a bridge lands on them)
  const P = BT.PROMENADE, y0 = 0.0, y1 = CURB_H;
  for (const R of GRIDS) {
    const X0 = R.x0 - EDGE, X1 = R.x1 + EDGE, Z0 = R.z0 - EDGE, Z1 = R.z1 + EDGE;
    const cx0 = R.x0 - HALF_ROAD, cx1 = R.x1 + HALF_ROAD, cz0 = R.z0 - HALF_ROAD, cz1 = R.z1 + HALF_ROAD;
    const side = (za, zb, cut) => {
      let x = X0;
      for (const b of cut) { slab(pos, nrm, idx, blk, x, za, b.x - BRIDGE.hw, zb, y0, y1, P, 0); x = b.x + BRIDGE.hw; }
      slab(pos, nrm, idx, blk, x, za, X1, zb, y0, y1, P, 0);
    };
    side(cz1, Z1, bridgesOn(R, 1));
    side(Z0, cz0, bridgesOn(R, -1));
    slab(pos, nrm, idx, blk, cx1, cz0, X1, cz1, y0, y1, P, 0);
    slab(pos, nrm, idx, blk, X0, cz0, cx0, cz1, y0, y1, P, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aBlock', new THREE.Float32BufferAttribute(blk, 2));
  g.setIndex(idx);
  return g;
}

function buildBeach() {
  const ds = [-3, 0, 4, 8, 14, 20, 27, 34, 40, 46, 52, 60, 70, 84, 100, 125, 160, 220];
  const pos = [], idx = [];
  const h = (d) => (d <= 0 ? 0.1 : beachHeight(d));
  const grid = (pts, cols, rows) => { // pts: function(i,j)->[x,z,d]
    const base = pos.length / 3;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const [x, z, d] = pts(i, j);
      pos.push(x, h(d), z);
    }
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = base + j * cols + i, b = a + 1, c = a + cols, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
  };
  // each grid's beach (in the channel the higher of the two shelves shows): four sides +X, -X, +Z, -Z (u along a
  // side, d outward) and rounded corners
  for (const R of GRIDS) {
    const Lx = R.hx + EDGE, Lz = R.hz + EDGE, ox = R.cx, oz = R.cz;
    const sides = [
      [(u, d) => [ox + Lx + d, oz + u], Lz], [(u, d) => [ox - Lx - d, oz - u], Lz], [(u, d) => [ox - u, oz + Lz + d], Lx], [(u, d) => [ox + u, oz - Lz - d], Lx],
    ];
    for (const [s, L] of sides) {
      const seg = R !== GRIDS[0] ? Math.max(8, Math.round(L / 6)) : 120;
      grid((i, j) => { const u = -L + (2 * L * i) / seg; const d = ds[j]; const [x, z] = s(u, d); return [x, z, d]; }, seg + 1, ds.length);
    }
    const corners = [[ox + Lx, oz + Lz, 0], [ox - Lx, oz + Lz, Math.PI / 2], [ox - Lx, oz - Lz, Math.PI], [ox + Lx, oz - Lz, Math.PI * 1.5]];
    for (const [cx, cz, a0] of corners) {
      grid((i, j) => { const a = a0 + (Math.PI / 2) * (i / 12); const d = Math.max(ds[j], 0); return [cx + Math.cos(a) * d, cz + Math.sin(a) * d, ds[j]]; }, 13, ds.length);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // make every triangle face up
  const ia = g.index.array, p = g.attributes.position.array;
  for (let t = 0; t < ia.length; t += 3) {
    const a = ia[t] * 3, b = ia[t + 1] * 3, c = ia[t + 2] * 3;
    const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vz = p[c + 2] - p[a + 2];
    const ny = uz * vx - ux * vz;
    if (ny < 0) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; }
  }
  g.computeVertexNormals();
  return g;
}

function buildOcean() {
  const I = 742, O = 22000, y = SEA_LEVEL;
  const pos = [
    -I, y, -I, I, y, -I, I, y, I, -I, y, I,
    -O, y, -O, O, y, -O, O, y, O, -O, y, O,
  ];
  const idx = [];
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  // ring between inner (0..3) and outer (4..7); winding facing up
  quad(0, 4, 7, 3); quad(1, 5, 4, 0); quad(2, 6, 5, 1); quad(3, 7, 6, 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(24).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  // ensure up-facing winding
  const ia = g.index.array;
  for (let t = 0; t < ia.length; t += 3) {
    const a = ia[t] * 3, b = ia[t + 1] * 3, c = ia[t + 2] * 3;
    const ux = pos[b] - pos[a], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vz = pos[c + 2] - pos[a + 2];
    if (uz * vx - ux * vz < 0) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; }
  }
  return g;
}

// the outer islands' meshes (world/islands.js; the oversea highway bores through one and carves its portals)
export const MOUNDS = [];

export function buildGround(scene, blocks) {
  const road = new THREE.Mesh(buildRoads(), roadMaterial());
  road.receiveShadow = true;
  road.matrixAutoUpdate = false;
  scene.add(road);

  const slabs = new THREE.Mesh(buildSlabs(blocks), blockMaterial());
  slabs.receiveShadow = true;
  slabs.matrixAutoUpdate = false;
  scene.add(slabs);

  const beach = new THREE.Mesh(buildBeach(), sandMaterial());
  beach.receiveShadow = true;
  beach.matrixAutoUpdate = false;
  scene.add(beach);

  const ocean = new THREE.Mesh(buildOcean(), oceanMaterial());
  ocean.matrixAutoUpdate = false;
  ocean.frustumCulled = false;
  scene.add(ocean);
  // the swell grid: 480 m square of 2 m cells following the camera (snapped to its cells, so the vertices never swim),
  // the swell fading out toward its edges into the flat sea
  const GH = 240, GN = 240, GS = (GH * 2) / GN;
  const swell = new THREE.Mesh(new THREE.PlaneGeometry(GH * 2, GH * 2, GN, GN).rotateX(-Math.PI / 2), oceanMaterial(true));
  swell.matrixAutoUpdate = false;
  swell.frustumCulled = false;
  swell.visible = false;
  scene.add(swell);
  const updateSea = (cam) => {
    const cx = Math.round(cam.x / GS) * GS, cz = Math.round(cam.z / GS) * GS;
    // (high above, the swell is too small to see; deep in the city the grid would lie wholly on land)
    const on = cam.y < 170 && Math.max(Math.abs(cx), Math.abs(cz)) > 742 - GH;
    swell.visible = on;
    if (!on) { SEA_GRID.value.z = 0; return; }
    swell.position.set(cx, SEA_LEVEL, cz);
    swell.updateMatrix();
    SEA_GRID.value.set(cx, cz, GH);
  };

  for (const m of buildIslandMeshes()) {
    scene.add(m);
    MOUNDS.push(m);
  }
  return { road, slabs, beach, ocean, swell, updateSea };
}
