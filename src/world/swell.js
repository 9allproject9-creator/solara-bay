// The open sea's swell: a long, low set rolling in from the south-west and a shorter one across it. The same sum
// runs on the CPU (jet skis ride it, swimmers bob on it) and in the sea's shaders (the near water is displaced by it,
// all of it is shaded by its slopes), so what floats sits on the surface you see. It dies away over the shallows
// (the surf there is the shader's own) and inside the marina, and builds with the weather.
import { SEA_LEVEL, MARINA, islandDist, beachHeight } from './layout.js';

// direction, height (m), wavenumber (rad/m), angular speed (deep water: w = sqrt(g k))
export const SWELL = [
  { dx: 0.8, dz: 0.6, amp: 0.42, k: 0.18, w: Math.sqrt(9.8 * 0.18) },
  { dx: -0.287, dz: 0.958, amp: 0.2, k: 0.33, w: Math.sqrt(9.8 * 0.33) },
];
const CALM_D0 = 1.0, CALM_D1 = 7.0;          // depth (m) where the swell starts / is full
const MAR_D0 = 20, MAR_D1 = 90;               // distance (m) outside the marina where it starts / is full
const MCX = (MARINA.x0 + MARINA.x1) / 2, MCZ = (MARINA.z0 + MARINA.z1) / 2;
const MHX = (MARINA.x1 - MARINA.x0) / 2, MHZ = (MARINA.z1 - MARINA.z0) / 2;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// how much of the swell reaches (x, z): none over the shallows or inside the marina
export function swellCalm(x, z) {
  const depth = SEA_LEVEL - beachHeight(islandDist(x, z));
  const qx = Math.max(Math.abs(x - MCX) - MHX, 0), qz = Math.max(Math.abs(z - MCZ) - MHZ, 0);
  return ss(CALM_D0, CALM_D1, depth) * ss(MAR_D0, MAR_D1, Math.hypot(qx, qz));
}
// the swell's height above the still sea at (x, z), time t, wetness wet (the weather's 0..1)
export function swellHeight(x, z, t, wet = 0) {
  const st = 1 + wet * 0.8;
  let h = 0;
  for (const s of SWELL) h += s.amp * Math.sin((s.dx * x + s.dz * z) * s.k - s.w * t);
  return h * st * swellCalm(x, z);
}

const f = (v) => v.toFixed(4);
// GLSL: swellCalm(p), swellH(p, t, st) (without the calm), swellG(p, t, st) its slope. Needs islandD (GLSL_LAND)
// and seabed(d) declared before it.
export const GLSL_SWELL = /* glsl */`
float swellCalm(vec2 p){
  float depth = ${f(SEA_LEVEL)} - seabed(islandD(p));
  vec2 q = max(abs(p - vec2(${f(MCX)}, ${f(MCZ)})) - vec2(${f(MHX)}, ${f(MHZ)}), 0.0);
  return smoothstep(${f(CALM_D0)}, ${f(CALM_D1)}, depth) * smoothstep(${f(MAR_D0)}, ${f(MAR_D1)}, length(q));
}
float swellH(vec2 p, float t, float st){
  float h = 0.0;
${SWELL.map((s) => `  h += ${f(s.amp)} * sin(dot(vec2(${f(s.dx)}, ${f(s.dz)}), p) * ${f(s.k)} - ${f(s.w)} * t);`).join('\n')}
  return h * st;
}
vec2 swellG(vec2 p, float t, float st){
  vec2 g = vec2(0.0);
${SWELL.map((s) => `  g += vec2(${f(s.dx)}, ${f(s.dz)}) * (${f(s.amp * s.k)} * cos(dot(vec2(${f(s.dx)}, ${f(s.dz)}), p) * ${f(s.k)} - ${f(s.w)} * t));`).join('\n')}
  return g * st;
}`;
