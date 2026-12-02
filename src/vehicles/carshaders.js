// Shader pieces shared by the procedural cars (fleet.js) and the textured car models (carmodels.js).
//
// Crash damage (GPU): up to three dents per car crumple the body toward its centre, paint is scraped to bare metal
// around them, glass cracks into shards and falls out, bumpers sag and drop off.
export const DENT_PARS = /* glsl */`
attribute vec4 aDentA; attribute vec4 aDentB; attribute vec4 aDentC; attribute vec4 aDmg;
uniform vec4 uDim;
varying float vDent; varying float vGlass;
vec3 dentDisp(vec4 d, vec3 p, inout float kmax) {
  if (d.w <= 0.0005 || d.w > 0.99) return vec3(0.0);
  vec3 q = p - d.xyz;
  float r = 0.5 + d.w * 2.4;
  float k = 1.0 - smoothstep(0.0, r, length(q * vec3(1.0, 1.35, 1.0)));
  kmax = max(kmax, k * min(1.0, d.w * 5.0));
  vec3 dir = normalize(vec3(-d.x, -0.12, -d.z) + vec3(1e-4));
  float wr = 0.78 + 0.22 * sin(p.x * 13.0 + p.z * 7.0) * sin(p.y * 11.0 + p.x * 5.0 + p.z * 3.0);
  return dir * (d.w * k * k * wr);
}`;
export const DENT_MAIN = /* glsl */`
  float dK = 0.0;
  transformed += dentDisp(aDentA, transformed, dK) + dentDisp(aDentB, transformed, dK) + dentDisp(aDentC, transformed, dK);
  vDent = dK; vGlass = aDmg.z;`;
// procedural bodies: the bumpers are whatever sits low at either end
export const BUMPER_MAIN = /* glsl */`
  if (position.y < uDim.z + 0.42) {
    float side = 0.5 + 0.5 * clamp(position.x / max(uDim.x, 0.1), -1.0, 1.0);
    if (position.z > uDim.y - 0.24) { float dr = aDmg.x; if (dr > 1.5) transformed = vec3(0.0, -60.0, 0.0); else { transformed.y -= dr * 0.3 * side; transformed.z += dr * 0.09; } }
    else if (position.z < -uDim.y + 0.24) { float dr = aDmg.y; if (dr > 1.5) transformed = vec3(0.0, -60.0, 0.0); else { transformed.y -= dr * 0.3 * (1.0 - side); transformed.z -= dr * 0.09; } }
  }`;
export const GLASS_VERT = /* glsl */`
  {
    mat4 gm = modelMatrix;
    #ifdef USE_INSTANCING
      gm = gm * instanceMatrix;
    #endif
    vGlWP = (gm * vec4(transformed, 1.0)).xyz;
    vec3 gn = objectNormal;
    if (dot(gn, position - vec3(0.0, 1.0, 0.0)) < 0.0) gn = -gn;
    vGlOut = normalize(mat3(gm) * gn);
  }`;
export const DENT_FRAG_PARS = /* glsl */`
varying float vDent; varying float vGlass; varying vec3 vGlWP; varying vec3 vGlOut;
float dH12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 dH22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec2 dVor(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 r = g + dH22(i + g) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = dH12(i + g); } else if (d < d2) { d2 = d; } }
  return vec2(sqrt(d2) - sqrt(d1), id); }`;
// fragment side of the damage (needs vLoc = the vertex position in car space)
export function dentFrag(sh, kind) {
  let f = sh.fragmentShader;
  if (kind === 'paint') {
    f = f.replace('#include <color_fragment>', `#include <color_fragment>
      float scr = smoothstep(0.3, 0.9, vDent);
      if (scr > 0.001) {
        // long scratches running along the body + scuffed primer patches in the creases
        float row = vLoc.y * 70.0 + sin(vLoc.z * 3.0) * 2.0;
        float line = dH12(vec2(floor(row), floor(vLoc.z * 1.7 + vLoc.x)));
        float scratch = step(0.78, line) * (1.0 - smoothstep(0.0, 0.45, abs(fract(row) - 0.5) * 2.0 - 0.4));
        float blot = smoothstep(0.55, 0.85, dH12(floor(vLoc.zy * 9.0 + vLoc.x * 4.0)) * 0.5 + scr * 0.5);
        vec3 bare = mix(vec3(0.42, 0.42, 0.4), vec3(0.2, 0.19, 0.18), blot * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, bare, scr * clamp(scratch * 0.9 + blot * 0.55, 0.0, 0.85));
        diffuseColor.rgb *= 1.0 - scr * 0.12;
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.72, scr);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - scr;\n#endif');
  } else if (kind === 'glass') {
    f = f.replace('#include <color_fragment>', `#include <color_fragment>
      // seen from inside (the back face) the tint is light: from the driver's seat the windscreen used to be nearly opaque
      if (dot(vGlOut, cameraPosition - vGlWP) < 0.0) diffuseColor.a *= 0.3;
      float shat = clamp(max(smoothstep(0.32, 0.8, vDent), vGlass), 0.0, 1.0);
      if (shat > 0.001) {
        vec2 vp = vec2(vLoc.z + vLoc.x * 0.8, vLoc.y + vLoc.x * 0.3) * 6.5;
        vec2 vr = dVor(vp);
        if (vr.y < shat * 0.62 - 0.05) discard;
        float crack = 1.0 - smoothstep(0.0, 0.07, vr.x);
        float fine = 1.0 - smoothstep(0.0, 0.05, dVor(vp * 3.1 + 7.0).x);
        float cc = max(crack, fine * 0.6) * shat;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.86), cc * 0.85);
        diffuseColor.a = mix(diffuseColor.a, 0.92, cc);
      }`);
  }
  // crumpled metal reads as facets
  f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    if (vDent > 0.02) { vec3 fnD = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, fnD, smoothstep(0.02, 0.3, vDent) * 0.85)); }`);
  sh.fragmentShader = f;
}
