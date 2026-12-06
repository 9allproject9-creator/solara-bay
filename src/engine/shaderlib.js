// Shared shader pieces: global uniforms, height fog with sun glow, noise, street light pools, signals.
import * as THREE from 'three';
import { CELL, LAMP_HEAD, LAMP_H, SIG_CYCLE, CURB_H, GRIDS, EDGE, BRIDGE, BRIDGES } from '../world/layout.js';

// Uniform objects shared by reference across every material.
export const ATMO = {
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(0, 0, 0) },
  uFogHeightFalloff: { value: 0.0045 },
  uFogBase: { value: 0 },
  // aerial perspective: how the haze's colour shifts looking away from the sun (cooler, bluer; violet at dusk), as a
  // difference from fogColor so a material without it keeps the plain fog
  uFogShade: { value: new THREE.Vector3(0, 0, 0) },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uSigTime: { value: 0 },
  uWet: { value: 0 },
  uLitRatio: { value: 0.4 },
  uLampColor: { value: new THREE.Color(1.0, 0.68, 0.38) },
  uLampI: { value: 0 },
  uWind: { value: 1 },
  // the oversea highway (world/highway.js): a map of where its deck is (see hwLight), on once it is built
  uHwMap: { value: (() => { const t = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; })() },
  uHwOn: { value: 0 },
  uHwLS: { value: 50 },
};

export function addAtmo(shader) {
  for (const k in ATMO) shader.uniforms[k] = ATMO[k];
}

// Wrap a material so it receives shared uniforms and an optional shader patch.
export function atmoMat(mat, key = 'atmo', patch = null) {
  mat.onBeforeCompile = (sh, r) => { addAtmo(sh); if (patch) patch(sh, r); };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ---------- global fog override (exponential height fog + sun in-scattering) ----------
THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogWorldPos;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vec4 fogWP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fogWP = instanceMatrix * fogWP;
  #endif
  #ifdef USE_BATCHING
    fogWP = batchingMatrix * fogWP;
  #endif
  fogWP = modelMatrix * fogWP;
  vFogWorldPos = fogWP.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 uFogSunDir;
  uniform vec3 uFogSunColor;
  uniform float uFogHeightFalloff;
  uniform float uFogBase;
  uniform vec3 uFogShade;
  varying vec3 vFogWorldPos;
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  {
    vec3 fogRay = vFogWorldPos - cameraPosition;
    float fogDist = length( fogRay );
    float fh = max( uFogHeightFalloff, 1e-4 );
    float fogInt = fogDensity * fogDist * exp( -fh * max( cameraPosition.y - uFogBase, 0.0 ) );
    float ry = fogRay.y * fh;
    if ( abs( ry ) > 1e-3 ) fogInt *= ( 1.0 - exp( -ry ) ) / ry;
    float fogFactor = clamp( 1.0 - exp( -max( fogInt, 0.0 ) ), 0.0, 1.0 );
    vec3 fogDirN = fogRay / max( fogDist, 1e-3 );
    float fogMu = dot( fogDirN, uFogSunDir );
    vec3 fogCol = fogColor + uFogShade * ( 0.5 - 0.5 * fogMu ) + uFogSunColor * pow( max( fogMu, 0.0 ), 6.0 );
    #ifdef FOG_ADDITIVE
      gl_FragColor.rgb *= ( 1.0 - fogFactor );
    #else
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
    #endif
  }
#endif`;

// ---------- cloud shadows ----------
// Big soft cloud shadows drifting over the city: every lit material with fog (it has the world position from the
// fog varying) dims its directional light under a moving noise field. Coverage follows the weather's cloudiness
// (ATMO.uCloudAmt, set by atmosphere.js); materials outside atmoMat read 0 and are left alone.
ATMO.uCloudAmt = { value: 0 };
ATMO.uCloudCov = { value: 0.35 };   // the weather's cloudiness (the clouds' coverage threshold, engine/clouds.js)
ATMO.uCloudOff = { value: new THREE.Vector2() };
ATMO.uLightDir = { value: new THREE.Vector3(0, 1, 0) }; // toward the sun (the moon at night)
ATMO.uCloudL = ATMO.uLightDir;   // (the same vector under a name no material declares itself)
// Where the clouds are: a smooth 2D field drifting with the wind (uCloudOff, in units of 1.8 km). The volumetric
// clouds (engine/clouds.js) grow where it is high and the ground shadows below are read from the same field, so a
// shadow on the street lies under a real cloud. (Needs uCloudOff declared.)
export const GLSL_CLOUDCOV = /* glsl */`
float ccH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float ccN(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ccH(i), ccH(i + vec2(1.0, 0.0)), u.x), mix(ccH(i + vec2(0.0, 1.0)), ccH(i + vec2(1.0, 1.0)), u.x), u.y); }
float cloudCovN(vec2 xz){
  vec2 q = xz * (1.0 / 1800.0) + uCloudOff;
  return ccN(q) * 0.62 + ccN(q * 2.37 + 7.1) * 0.28 + ccN(q * 5.1 + 3.3) * 0.1;
}
// the coverage field's threshold for the weather's cloudiness (0.34 clear .. 1 storm)
float cloudTh(float cover){ return 0.74 - cover * 0.45; }`;
THREE.ShaderChunk.lights_pars_begin += /* glsl */`
// a material may shade the direct light per pixel (buildings: the sun's shadow inside a window recess)
float gDirShade = 1.0;
uniform float uCloudAmt, uCloudCov;
uniform vec2 uCloudOff;
uniform vec3 uCloudL;
${GLSL_CLOUDCOV}
// the shadow of the cloud overhead: follow the light up to the middle of the cloud layer and read the coverage there
float cloudShade(){
  #ifdef USE_FOG
    if (uCloudAmt < 0.01) return 1.0;
    float ly = max(uCloudL.y, 0.12);
    vec2 pc = vFogWorldPos.xz + uCloudL.xz / ly * (1700.0 - vFogWorldPos.y);
    float th = cloudTh(uCloudCov);
    float c = smoothstep(th + 0.03, th + 0.2, cloudCovN(pc));
    return 1.0 - c * 0.82 * min(1.0, uCloudAmt * 2.2);
  #else
    return 1.0;
  #endif
}
`;
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= cloudShade() * gDirShade;');

// Fog for custom ShaderMaterials: call fogFactorAt(worldPos) in the fragment shader.
export const GLSL_FOG_FN = /* glsl */`
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec3 uFogSunDir;
uniform vec3 uFogSunColor;
uniform float uFogHeightFalloff;
uniform float uFogBase;
uniform vec3 uFogShade;
float fogFactorAt(vec3 wp) {
  vec3 fogRay = wp - cameraPosition;
  float fogDist = length(fogRay);
  float fh = max(uFogHeightFalloff, 1e-4);
  float fogInt = fogDensity * fogDist * exp(-fh * max(cameraPosition.y - uFogBase, 0.0));
  float ry = fogRay.y * fh;
  if (abs(ry) > 1e-3) fogInt *= (1.0 - exp(-ry)) / ry;
  return clamp(1.0 - exp(-max(fogInt, 0.0)), 0.0, 1.0);
}
vec3 fogColorAt(vec3 wp) {
  vec3 d = normalize(wp - cameraPosition);
  float mu = dot(d, uFogSunDir);
  return fogColor + uFogShade * (0.5 - 0.5 * mu) + uFogSunColor * pow(max(mu, 0.0), 6.0);
}`;

export const FOG_UNIFORMS = () => THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);

// ---------- noise ----------
export const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; } return s; }
float fbm5(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; } return s; }
float aastep(float th, float x){ float w = max(fwidth(x), 1e-5) * 0.7; return smoothstep(th - w, th + w, x); }
float aaband(float x, float a, float b){ return aastep(a, x) * (1.0 - aastep(b, x)); }
`;

// ---------- the land (world/layout.js): the promenades, the bridge decks, where the street lamps stand ----------
const f1 = (v) => v.toFixed(1);
export const GLSL_LAND = /* glsl */`
// signed distance outside the nearest promenade (the city's, the islands')
float islandD(vec2 p){
  float d = 1e9;
${GRIDS.map((R) => `  { vec2 q = abs(p - vec2(${f1(R.cx)}, ${f1(R.cz)})) - vec2(${f1(R.hx + EDGE)}, ${f1(R.hz + EDGE)}); d = min(d, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0)); }`).join('\n')}
  return d;
}
// the height of the bridge deck at p (near a bridge; 0 elsewhere)
float deckY(vec2 p){
${BRIDGES.map((b) => `  if (p.y < ${f1(b.zS)} && p.y > ${f1(b.zN)} && abs(p.x - (${f1(b.x)})) < ${f1(BRIDGE.hw + 30)}) return ${f1(BRIDGE.H)} * sin(3.14159265 * (${f1(b.zS)} - p.y) / ${f1(b.len)});`).join('\n')}
  return 0.0;
}
// which street lamps stand round p: 1 a street grid's (along and across its roads), 2 a bridge's (only along it), 0 none
float lampZone(vec2 p){
${GRIDS.map((R, k) => `  if (abs(p.x - (${f1(R.cx)})) < ${f1(R.hx + (k ? 40 : 60))} && abs(p.y - (${f1(R.cz)})) < ${f1(R.hz + (k ? 40 : 60))}) return 1.0;`).join('\n')}
  return deckY(p) > 0.0 ? 2.0 : 0.0;
}
`;

// ---------- street light pools (analytic, matches props.js lamp placement) ----------
export const GLSL_LAMPS = /* glsl */`
${GLSL_LAND}
uniform float uLampI;
uniform vec3 uLampColor;
float lampTerm(vec2 d, float hh){
  float r2 = dot(d, d) + hh * hh;
  // bright pool under each lamp, falling off to dusk between them (night streets read as pools of light)
  return 2.2 / (1.0 + r2 * 0.055) + exp(-dot(d, d) * 0.034) * 1.5;
}
// The oversea highway far out at sea (world/highway.js): uHwMap holds, every 20 m over x, z in [-3600, 3600], the
// deck's distance along the road (s), the cell centre's offset across it (u, right of travel positive), the road's
// heading and the deck height + 1000 x kind (1 open road, 2 inside a tunnel; 0 no road near). Lamps stand on the
// median every uHwLS metres, a head over each carriageway 12 m up; in a tunnel the ceiling's sodium rows light
// everything day and night (gHwTun: how far inside, so a lit material can drop the sun there).
uniform sampler2D uHwMap;
uniform float uHwOn, uHwLS;
float gHwTun = 0.0;
vec3 hwLight(vec3 wp){
  vec2 c = (wp.xz + 3600.0) / 20.0;
  if (c.x < 0.0 || c.y < 0.0 || c.x >= 360.0 || c.y >= 360.0) return vec3(0.0);
  vec2 fc = floor(c);
  vec4 t = texture(uHwMap, (fc + 0.5) / 360.0);
  if (t.w < 500.0) return vec3(0.0);
  float kind = floor(t.w / 1000.0 + 0.001), dy = wp.y - (t.w - kind * 1000.0);
  vec2 d = wp.xz - ((fc + 0.5) * 20.0 - 3600.0);
  vec2 tg = vec2(sin(t.z), cos(t.z));
  float s = t.x + dot(d, tg), u = t.y + dot(d, vec2(-tg.y, tg.x));
  if (abs(u) > 42.0 || dy < -3.0) return vec3(0.0);
  if (kind > 1.5) {
    gHwTun = 1.0 - smoothstep(15.2, 17.0, abs(u));
    float k = 0.5 + 0.5 * cos(6.2831853 * s / 4.0);
    return vec3(1.0, 0.56, 0.24) * (0.7 + 0.9 * k * k * k) * gHwTun;
  }
  if (uLampI <= 0.001 || dy > 15.0) return vec3(0.0);
  float sl = s - floor(s / uHwLS + 0.5) * uHwLS, sl2 = sl - sign(sl) * uHwLS;
  float hh = 12.0 - clamp(dy, 0.0, 10.0);
  float l = lampTerm(vec2(sl, u - 6.0), hh) + lampTerm(vec2(sl, u + 6.0), hh) + lampTerm(vec2(sl2, u - 6.0), hh) + lampTerm(vec2(sl2, u + 6.0), hh);
  // (the heads shine down: nothing above them, the stay cables and pylon legs, catches their pools)
  return uLampColor * l * uLampI * 1.15 * (1.0 - smoothstep(9.0, 15.0, dy));
}
vec3 streetLight(vec3 wp){
  if (uHwOn > 0.5 && max(abs(wp.x), abs(wp.z)) > 1500.0) return hwLight(wp);
  if (uLampI <= 0.001) return vec3(0.0);
  const float C = ${CELL.toFixed(1)};
  vec2 p = wp.xz;
  float zone = lampZone(p);
  if (zone < 0.5) return vec3(0.0);
  vec2 rc = floor(p / C + 0.5) * C;
  float hh = ${LAMP_H.toFixed(2)} + deckY(p) - max(wp.y, 0.0);
  float smz = floor(p.y / C) * C + C * 0.5;
  float lz = smz + clamp(floor((p.y - smz) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  float smx = floor(p.x / C) * C + C * 0.5;
  float lx = smx + clamp(floor((p.x - smx) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  float s = 0.0;
  s += lampTerm(vec2(p.x - (rc.x + ${LAMP_HEAD.toFixed(2)}), p.y - lz), hh);
  s += lampTerm(vec2(p.x - (rc.x - ${LAMP_HEAD.toFixed(2)}), p.y - lz), hh);
  if (zone < 1.5) {
    s += lampTerm(vec2(p.x - lx, p.y - (rc.y + ${LAMP_HEAD.toFixed(2)})), hh);
    s += lampTerm(vec2(p.x - lx, p.y - (rc.y - ${LAMP_HEAD.toFixed(2)})), hh);
  }
  return uLampColor * s * uLampI;
}
`;

// ---------- the shop map (world/shopstrip.js) ----------
// One row of texels per street front (the line 12.5 m off each street centre where the shop fronts stand), a texel a
// metre along it; bands: 0 the lit shop windows (alpha: the front's setback / 8 m), 1 the signs and neon tubes over
// them, 2 tall vertical neon (alpha: its top / 80 m). Colours are stored / SCALE.
export const SHOP_MAP = { W: 2640, LAT0: -1320, J0: 13, BANDS: 3, SCALE: 4 };   // streets j = -13..13 (Luna Island's north road, Palm Cove's south one)
SHOP_MAP.PER_O = (2 * SHOP_MAP.J0 + 1) * 2;
SHOP_MAP.LINES = SHOP_MAP.PER_O * 2;
SHOP_MAP.H = SHOP_MAP.LINES * SHOP_MAP.BANDS;
ATMO.uShopTex = { value: null };
export const GLSL_SHOPS = /* glsl */`
uniform sampler2D uShopTex;
// front line o (0: a line of constant z, running along x; 1: of constant x), street j (centre at 100 j), side s (+1: the
// line at 100 j + 12.5), position lat along it, band
vec4 shopTap(float o, float j, float s, float lat, float band){
  float r = o * ${SHOP_MAP.PER_O.toFixed(1)} + (j + ${SHOP_MAP.J0.toFixed(1)}) * 2.0 + (s > 0.0 ? 1.0 : 0.0);
  return texture(uShopTex, vec2((lat - (${SHOP_MAP.LAT0.toFixed(1)})) / ${SHOP_MAP.W.toFixed(1)}, (r * ${SHOP_MAP.BANDS.toFixed(1)} + band + 0.5) / ${SHOP_MAP.H.toFixed(1)}));
}
// how far the shop front stands back from its line (from a band 0 tap; -1: no front there)
float shopSb(vec4 t0){ return t0.a * 9.0 - 1.0; }
// light from the lit shop windows and the signs over them, falling on the ground in front (needs GLSL_LAMPS): a window
// band is a lit vertical strip, and its view factor from a point x m out (in 2D) sets the light there; the pool widens
// and softens away from the glass (blurred along the front)
vec3 shopSpill(vec3 wp){
  if (uLampI <= 0.001) return vec3(0.0);
  vec3 acc = vec3(0.0);
  float hb = wp.y - ${CURB_H.toFixed(2)};
  for (int k = 0; k < 2; k++) {
    float across = k == 0 ? wp.z : wp.x, lat = k == 0 ? wp.x : wp.z;
    float j = floor(across / 100.0 + 0.5), da = across - j * 100.0, s = da >= 0.0 ? 1.0 : -1.0, ad = abs(da);
    if (ad < 6.0 || ad > 21.0 || abs(j) > ${SHOP_MAP.J0.toFixed(1)}) continue;
    float o = float(k);
    float x = 12.5 + max(shopSb(shopTap(o, j, s, lat, 0.0)), 0.0) - ad;     // metres in front of the shop front
    if (x < 0.0 || x > 9.0) continue;
    float h0 = 0.42 - hb, h1 = 3.62 - hb, g0 = 3.5 - hb, g1 = 5.0 - hb;
    float fw = 0.5 * (x * inversesqrt(x * x + h0 * h0 + 1e-4) - x * inversesqrt(x * x + h1 * h1));
    float fs = 0.5 * (x * inversesqrt(x * x + g0 * g0) - x * inversesqrt(x * x + g1 * g1));
    float bl = 0.4 + 0.6 * x;
    vec3 w = vec3(0.0), sg = vec3(0.0);
    for (int i = -1; i <= 1; i++) {
      float wt = i == 0 ? 0.5 : 0.25, lq = lat + float(i) * bl;
      w += shopTap(o, j, s, lq, 0.0).rgb * wt;
      sg += shopTap(o, j, s, lq, 1.0).rgb * wt;
    }
    acc += w * fw + sg * fs;
  }
  return acc * ${(SHOP_MAP.SCALE * 14.0).toFixed(1)} * smoothstep(0.02, 0.5, uLampI);
}
`;

// ---------- lamp reflections on wet ground (needs GLSL_LAMPS, GLSL_SHOPS) ----------
// The view ray bounces off the ground at wp and climbs at the camera's angle; it passes lamp height a distance
// D = h * (horizontal distance to the camera) / (camera height) farther on. If a lamp head sits near that point
// (tight across the ray, loose along it: wet asphalt smears reflections into long streaks toward the viewer),
// the ground mirrors it. Three heights cover the lamp head and a little of its glow.
export const GLSL_WET = /* glsl */`
uniform float uTime;
float wetHead(vec2 q, vec2 dir, float along, float across, float zone){
  const float C = ${CELL.toFixed(1)};
  vec2 rc = floor(q / C + 0.5) * C;
  float smz = floor(q.y / C) * C + C * 0.5;
  float lz = smz + clamp(floor((q.y - smz) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  float smx = floor(q.x / C) * C + C * 0.5;
  float lx = smx + clamp(floor((q.x - smx) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  vec2 h[4];
  h[0] = vec2(rc.x + ${LAMP_HEAD.toFixed(2)}, lz); h[1] = vec2(rc.x - ${LAMP_HEAD.toFixed(2)}, lz);
  h[2] = vec2(lx, rc.y + ${LAMP_HEAD.toFixed(2)}); h[3] = vec2(lx, rc.y - ${LAMP_HEAD.toFixed(2)});
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    if (zone > 1.5 && i > 1) break;          // on a bridge only the lamps along it
    vec2 d = h[i] - q;
    float a = dot(d, dir);
    vec2 pp = d - dir * a;
    s += exp(-dot(pp, pp) / across) * exp(-a * a / along);
  }
  return s;
}
vec3 wetReflect(vec3 wp){
  if (uWet < 0.05 || uLampI <= 0.001) return vec3(0.0);
  vec3 v = wp - cameraPosition;
  float dc = length(v.xz);
  if (dc < 0.5) return vec3(0.0);
  float hc = max(cameraPosition.y - wp.y, 0.4);
  vec2 dir = v.xz / dc;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float hgt = ${LAMP_H.toFixed(2)} - 0.6 + float(i) * 0.5 + deckY(wp.xz) - wp.y;
    float D = hgt * dc / hc;
    vec2 q = wp.xz + dir * D;
    float zq = lampZone(q);
    if (zq < 0.5) continue;
    float sp = 6.0 + D * 0.5;
    s += wetHead(q, dir, sp * sp, 0.12 + D * 0.004, zq);
  }
  // rain ripples break the streaks up
  float rip = 0.55 + 0.45 * vnoise(wp.xz * vec2(2.2, 5.0) + vec2(uTime * 1.7, -uTime * 2.3));
  vec3 col = uLampColor * s * uLampI * 0.38;
  // the shop fronts (the shop map: windows, signs and neon of every street front): the reflected ray meets the next
  // front line it crosses; if that front faces the ray, the wet ground mirrors what the front shows at that height,
  // smeared toward the viewer (the more, the farther the ray runs) and broken up by the rain
  vec2 r = mod(wp.xz, ${CELL.toFixed(1)});
  float tx = 1e5, tz = 1e5;
  if (abs(dir.x) > 0.05) { float c = dir.x > 0.0 ? (r.x < 12.5 ? 12.5 : r.x < 87.5 ? 87.5 : 112.5) : (r.x > 87.5 ? 87.5 : r.x > 12.5 ? 12.5 : -12.5); tx = (c - r.x) / dir.x; }
  if (abs(dir.y) > 0.05) { float c = dir.y > 0.0 ? (r.y < 12.5 ? 12.5 : r.y < 87.5 ? 87.5 : 112.5) : (r.y > 87.5 ? 87.5 : r.y > 12.5 ? 12.5 : -12.5); tz = (c - r.y) / dir.y; }
  float t = min(tx, tz);
  if (t < 90.0) {
    bool cx = tx < tz;
    float o = cx ? 1.0 : 0.0, dcomp = cx ? dir.x : dir.y;
    vec2 hp = wp.xz + dir * t;
    float L = cx ? hp.x : hp.y;
    float j = floor(L / 100.0 + 0.5), s = L - j * 100.0 > 0.0 ? 1.0 : -1.0;
    if (dcomp * s > 0.0 && abs(j) <= ${SHOP_MAP.J0.toFixed(1)}) {
      float sb = max(shopSb(shopTap(o, j, s, cx ? hp.y : hp.x, 0.0)), 0.0);
      float t2 = t + sb / abs(dcomp);
      vec2 hp2 = wp.xz + dir * t2;
      float lat = cx ? hp2.y : hp2.x;
      float hgt = wp.y + t2 * hc / dc - ${CURB_H.toFixed(2)};
      hgt += (vnoise(wp.xz * vec2(3.0, 7.0) + uTime * vec2(1.3, -1.9)) - 0.5) * 0.5;
      float e = 0.2 + t2 * 0.09, bl = 0.12 + t2 * 0.015;
      vec3 w = vec3(0.0), sg = vec3(0.0), tl = vec3(0.0);
      for (int i = -1; i <= 1; i++) {
        float wt = i == 0 ? 0.5 : 0.25, lq = lat + float(i) * bl;
        w += shopTap(o, j, s, lq, 0.0).rgb * wt;
        sg += shopTap(o, j, s, lq, 1.0).rgb * wt;
        tl += shopTap(o, j, s, lq, 2.0).rgb * wt;
      }
      float top = shopTap(o, j, s, lat, 2.0).a * 80.0;
      float dm = abs(fract(lat / 2.4 + 0.5) - 0.5) * 2.4;                    // the glazing bars of the shop windows
      w *= mix(0.3, 1.0, smoothstep(0.06, 0.12 + bl, dm));
      vec2 pd = vec2(-dir.y, dir.x);
      float stq = vnoise(vec2(dot(wp.xz, pd) * 3.0, dot(wp.xz, dir) * 0.3 + uTime * 0.6));
      float streak = 0.25 + 1.1 * stq * stq;                                   // the wet surface smears it into streaks
      float mw = smoothstep(0.42 - e, 0.42 + e, hgt) * (1.0 - smoothstep(3.62 - e, 3.62 + e, hgt));
      float ms = smoothstep(3.5 - e, 3.5 + e, hgt) * (1.0 - smoothstep(5.0 - e, 5.0 + e, hgt));
      float mt = smoothstep(4.8 - e, 4.8 + e, hgt) * (1.0 - smoothstep(top - e, top + e, hgt));
      col += (w * mw + sg * ms + tl * mt) * ${(SHOP_MAP.SCALE * 0.5).toFixed(1)} * streak * smoothstep(0.05, 0.5, uLampI) / (1.0 + t2 * 0.012);
    }
  }
  // wet asphalt mirrors only at grazing angles (Fresnel), so the road at your feet stays dark
  float fr = pow(1.0 - clamp(hc / length(v), 0.0, 1.0), 5.0);
  return col * rip * uWet * (0.06 + 0.94 * fr) * 1.6;
}
`;

// Sun and moon highlights on very smooth vehicle surfaces (glass, clear coat, chrome). The lights are points, so at
// roughness ~0.05 their highlight is a tiny spot thousands of times brighter than the surface; on a low-poly
// windshield it takes the shape of the facets and blooms into a glowing square. Give the light a size instead: the
// direct lights see at least roughness ATMO.uGlint (a little by day, a lot at night, when the "moonlight" stands
// for the whole night sky), while the reflections of the probe keep the material's own roughness.
// Even so, the sun's highlight on chrome (a wiper, a window strip) or clear coat stays at radiance ~1000 over many
// pixels, and the bloom turns it into a glowing lamp (one sat on the sports car's dash). Direct highlights stop at
// ATMO.uSpecMax: still far above white, so a glint still sparkles, with a small halo.
ATMO.uGlint = { value: 0.12 };
ATMO.uSpecMax = { value: 12 };
export function softGlints(sh) {
  if (sh.fragmentShader.includes('sgRough')) return;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uGlint;\nuniform float uSpecMax;')
    .replace('#include <lights_fragment_begin>', `
      float sgRough = material.roughness;
      material.roughness = max(material.roughness, uGlint);
      #ifdef USE_CLEARCOAT
        float sgRoughCc = material.clearcoatRoughness;
        material.clearcoatRoughness = max(material.clearcoatRoughness, uGlint);
      #endif
      #include <lights_fragment_begin>
      material.roughness = sgRough;
      reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(uSpecMax));
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness = sgRoughCc;
        clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(uSpecMax));
      #endif`);
}

// Street lamps on a lit (Standard/Physical) material that may be instanced: a share of its colour lit by the pools
// (kd) plus a soft sheen on upward faces (ks), the lamps overhead caught in a hood or roof. Wraps whatever
// onBeforeCompile the material already has. (Only vehicles use it, so it also softens their sun / moon glints.)
export function withLamps(mat, kd, ks) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    addAtmo(sh);
    softGlints(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLsWP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 lsP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lsP = instanceMatrix * lsP;
        #endif
        vLsWP = (modelMatrix * lsP).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLsWP;\n' + GLSL_LAMPS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 lsL = streetLight(vLsWP);
          gDirShade *= 1.0 - gHwTun;   // (no sun inside a highway tunnel)
          float lsUp = max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0);
          totalEmissiveRadiance += diffuseColor.rgb * lsL * ${kd.toFixed(3)} + lsL * lsUp * lsUp * ${ks.toFixed(3)};
        }`);
  };
  mat.customProgramCacheKey = () => (key ? key() : 'm') + '_L';
  return mat;
}

// ---------- traffic signals (mirrors layout.signalState) ----------
// ---------- shop lamps ----------
// A shop interior's own lamps (up to NL_UNIT, see units.js) evaluated per pixel: position + reach, colour x intensity +
// a downward bias (0 bare bulb, 1 shaded downlight, above 1 a cos^n spot cone). The same lamps light the people in
// the shop the player is in through CHAR_LAMPS, which Units.update fills each frame.
export const NL_UNIT = 12;
export const unitLampGLSL = (P, C) => /* glsl */`
  {
    vec3 dnV = (viewMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz;
    for (int i = 0; i < ${NL_UNIT}; i++) {
      vec4 lp = ${P}[i];
      if (lp.w <= 0.0) break;
      vec3 lv = (viewMatrix * vec4(lp.xyz, 1.0)).xyz - geometryPosition;
      float d2 = dot(lv, lv), r2 = lp.w * lp.w;
      if (d2 >= r2) continue;
      vec4 lc = ${C}[i];
      vec3 L = lv * inversesqrt(max(d2, 1e-6));
      float win = 1.0 - (d2 * d2) / (r2 * r2);
      float att = win * win / (d2 + 0.6);
      float cd = dot(-L, dnV);
      // w <= 1: from all round (0) to a downward hemisphere (1); w > 1: a downward cone; w < 0: a downward hemisphere
      // with -w of it going up as well (a pendant that lights the ceiling over it)
      att *= lc.w < 0.0 ? clamp(cd * 1.2 + 0.08, 0.0, 1.0) - lc.w * clamp(0.08 - cd * 1.2, 0.0, 1.0)
        : lc.w <= 1.0 ? mix(1.0, clamp(cd * 1.2 + 0.08, 0.0, 1.0), lc.w) : pow(max(cd, 0.0), lc.w);
      IncidentLight il;
      il.direction = L; il.color = lc.rgb * att; il.visible = true;
      RE_Direct(il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
  }`;
const lampSlots = () => Array.from({ length: NL_UNIT }, () => new THREE.Vector4());
export const CHAR_LAMPS = {
  uCLP: { value: lampSlots() }, uCLC: { value: lampSlots() },
  uCAmb: { value: new THREE.Vector3() }, uCBox: { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) },
};
// character material patch: wp = a world-position varying the shader already has. Inside the shop's box the
// sky light is mostly blocked and the shop's bounce light fills in.
export function charIndoorPatch(sh, wp) {
  Object.assign(sh.uniforms, CHAR_LAMPS);
  const inside = `(${wp}.x > uCBox.x && ${wp}.x < uCBox.z && ${wp}.z > uCBox.y && ${wp}.z < uCBox.w)`;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uCLP[${NL_UNIT}]; uniform vec4 uCLC[${NL_UNIT}]; uniform vec3 uCAmb; uniform vec4 uCBox;`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nif ${inside} totalEmissiveRadiance += diffuseColor.rgb * uCAmb;`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nif ${inside} { reflectedLight.indirectDiffuse *= 0.45; reflectedLight.indirectSpecular *= 0.6; }\n` + unitLampGLSL('uCLP', 'uCLC'));
}

export const GLSL_SIGNAL = /* glsl */`
uniform float uSigTime;
float sigState(float offs, float axis){
  float c = mod(uSigTime + offs, ${SIG_CYCLE.toFixed(1)});
  if (axis < 0.5) return (c >= 0.5 && c < 11.0) ? 0.0 : ((c >= 11.0 && c < 13.5) ? 1.0 : 2.0);
  return (c >= 14.0 && c < 24.0) ? 0.0 : (c >= 24.0 ? 1.0 : 2.0);
}
`;
