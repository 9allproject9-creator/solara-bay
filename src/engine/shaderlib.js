// Shared shader pieces: global uniforms, height fog with sun glow, noise, street light pools, signals.
import * as THREE from 'three';
import { CELL, LAMP_HEAD, LAMP_H, SIG_CYCLE } from '../world/layout.js';

// Uniform objects shared by reference across every material.
export const ATMO = {
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(0, 0, 0) },
  uFogHeightFalloff: { value: 0.0045 },
  uFogBase: { value: 0 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uSigTime: { value: 0 },
  uWet: { value: 0 },
  uLitRatio: { value: 0.4 },
  uLampColor: { value: new THREE.Color(1.0, 0.68, 0.38) },
  uLampI: { value: 0 },
  uWind: { value: 1 },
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
    float fogSun = pow( max( dot( fogDirN, uFogSunDir ), 0.0 ), 6.0 );
    vec3 fogCol = fogColor + uFogSunColor * fogSun;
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
ATMO.uCloudOff = { value: new THREE.Vector2() };
ATMO.uLightDir = { value: new THREE.Vector3(0, 1, 0) }; // toward the sun (the moon at night)
THREE.ShaderChunk.lights_pars_begin += /* glsl */`
// a material may shade the direct light per pixel (buildings: the sun's shadow inside a window recess)
float gDirShade = 1.0;
uniform float uCloudAmt;
uniform vec2 uCloudOff;
float csH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float csN(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(csH(i), csH(i + vec2(1.0, 0.0)), u.x), mix(csH(i + vec2(0.0, 1.0)), csH(i + vec2(1.0, 1.0)), u.x), u.y); }
float cloudShade(){
  #ifdef USE_FOG
    if (uCloudAmt < 0.01) return 1.0;
    vec2 q = vFogWorldPos.xz * 0.004 + uCloudOff;
    float n = csN(q) * 0.65 + csN(q * 2.3 + 7.1) * 0.35;
    float th = 0.78 - uCloudAmt * 0.38;
    return 1.0 - smoothstep(th, th + 0.14, n) * 0.85 * min(1.0, uCloudAmt * 1.8);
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
  return fogColor + uFogSunColor * pow(max(dot(d, uFogSunDir), 0.0), 6.0);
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

// ---------- street light pools (analytic, matches props.js lamp placement) ----------
export const GLSL_LAMPS = /* glsl */`
uniform float uLampI;
uniform vec3 uLampColor;
float lampTerm(vec2 d, float hh){
  float r2 = dot(d, d) + hh * hh;
  // bright pool under each lamp, falling off to dusk between them (night streets read as pools of light)
  return 2.2 / (1.0 + r2 * 0.055) + exp(-dot(d, d) * 0.034) * 1.5;
}
vec3 streetLight(vec3 wp){
  if (uLampI <= 0.001) return vec3(0.0);
  const float C = ${CELL.toFixed(1)};
  vec2 p = wp.xz;
  if (abs(p.x) > 760.0 || abs(p.y) > 760.0) return vec3(0.0);
  vec2 rc = floor(p / C + 0.5) * C;
  float hh = ${LAMP_H.toFixed(2)} - max(wp.y, 0.0);
  float smz = floor(p.y / C) * C + C * 0.5;
  float lz = smz + clamp(floor((p.y - smz) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  float smx = floor(p.x / C) * C + C * 0.5;
  float lx = smx + clamp(floor((p.x - smx) / 30.0 + 0.5), -1.0, 1.0) * 30.0;
  float s = 0.0;
  s += lampTerm(vec2(p.x - (rc.x + ${LAMP_HEAD.toFixed(2)}), p.y - lz), hh);
  s += lampTerm(vec2(p.x - (rc.x - ${LAMP_HEAD.toFixed(2)}), p.y - lz), hh);
  s += lampTerm(vec2(p.x - lx, p.y - (rc.y + ${LAMP_HEAD.toFixed(2)})), hh);
  s += lampTerm(vec2(p.x - lx, p.y - (rc.y - ${LAMP_HEAD.toFixed(2)})), hh);
  return uLampColor * s * uLampI;
}
`;

// ---------- lamp reflections on wet ground (needs GLSL_LAMPS) ----------
// The view ray bounces off the ground at wp and climbs at the camera's angle; it passes lamp height a distance
// D = h * (horizontal distance to the camera) / (camera height) farther on. If a lamp head sits near that point
// (tight across the ray, loose along it: wet asphalt smears reflections into long streaks toward the viewer),
// the ground mirrors it. Three heights cover the lamp head and a little of its glow.
export const GLSL_WET = /* glsl */`
uniform float uTime;
float wetHead(vec2 q, vec2 dir, float along, float across){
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
    float hgt = ${LAMP_H.toFixed(2)} - 0.6 + float(i) * 0.5 - wp.y;
    float D = hgt * dc / hc;
    vec2 q = wp.xz + dir * D;
    if (abs(q.x) > 760.0 || abs(q.y) > 760.0) continue;
    float sp = 6.0 + D * 0.5;
    s += wetHead(q, dir, sp * sp, 0.12 + D * 0.004);
  }
  // rain ripples break the streaks up
  float rip = 0.55 + 0.45 * vnoise(wp.xz * vec2(2.2, 5.0) + vec2(uTime * 1.7, -uTime * 2.3));
  vec3 col = uLampColor * s * uLampI * 0.38;
  // the lit shop fronts across the street: the shop line stands 12.5 m either side of every road centre; where the
  // reflected ray meets it at shop-window height, the ground picks up a blurred warm / neon smear
  vec2 r = mod(wp.xz, ${CELL.toFixed(1)});
  float tx = 1e5, tz = 1e5;
  if (abs(dir.x) > 0.05) { float c = dir.x > 0.0 ? (r.x < 12.5 ? 12.5 : r.x < 87.5 ? 87.5 : 112.5) : (r.x > 87.5 ? 87.5 : r.x > 12.5 ? 12.5 : -12.5); tx = (c - r.x) / dir.x; }
  if (abs(dir.y) > 0.05) { float c = dir.y > 0.0 ? (r.y < 12.5 ? 12.5 : r.y < 87.5 ? 87.5 : 112.5) : (r.y > 87.5 ? 87.5 : r.y > 12.5 ? 12.5 : -12.5); tz = (c - r.y) / dir.y; }
  float t = min(tx, tz);
  if (t < 60.0) {
    vec2 hp = wp.xz + dir * t;
    float other = tx < tz ? hp.y : hp.x;
    float om = abs(mod(other + 50.0, ${CELL.toFixed(1)}) - 50.0);
    float y = t * hc / dc;
    float band = smoothstep(0.2, 0.9, y) * (1.0 - smoothstep(3.6, 5.0, y)) * smoothstep(12.0, 15.0, om);
    // shop by shop: dark, warm-lit, or a neon tint, blended softly (it's a blurred reflection)
    vec2 hq = hp * 0.13 + 3.0;
    float lit = smoothstep(0.5, 0.78, vnoise(hq)) * (0.5 + 0.5 * vnoise(vec2(dot(wp.xz, vec2(-dir.y, dir.x)) * 2.5, uTime * 0.7)));
    float neon = vnoise(hq * 0.7 + 11.0);
    vec3 shop = mix(vec3(1.0, 0.8, 0.56), mix(vec3(1.0, 0.3, 0.72), vec3(0.3, 0.78, 1.0), smoothstep(0.4, 0.6, vnoise(hq + 5.0))), smoothstep(0.6, 0.8, neon)) * lit;
    col += shop * band * 0.085 * smoothstep(0.18, 0.6, uLampI) / (1.0 + t * 0.06);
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
      att *= lc.w <= 1.0 ? mix(1.0, clamp(cd * 1.2 + 0.08, 0.0, 1.0), lc.w) : pow(max(cd, 0.0), lc.w);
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
