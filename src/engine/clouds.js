// Volumetric cumulus clouds. The whole sky (360 degrees round, horizon to zenith) is ray-marched into a panorama
// (rgb = the light the clouds scatter toward the camera, a = how much of the sky behind still shows through), an
// eighth of it per frame, and the sky dome (atmosphere.js) lays it over the sky gradient, the sun, the moon and the
// stars. The march starts at the camera, so the clouds have parallax as you drive across the map.
//
// Where the clouds are comes from the same 2D coverage field that casts their shadows on the ground (shaderlib
// GLSL_CLOUDCOV, drifting with the wind in ATMO.uCloudOff): a shadow on the street lies under a real cloud. Their
// shape comes from a tiling 3D noise (Perlin-Worley for the billows, Worley for the cauliflower detail) built on the
// GPU once at start-up. Lighting: a short march toward the sun or moon (Beer's law), a two-lobe phase function with a
// few octaves of multiple scattering (bright silver edges round a cloud in front of the sun, soft grey undersides),
// a sky / ground ambient by height in the layer, and at night the orange glow of the streets on the cloud bases
// over the city. Distant clouds sink into the horizon haze.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATMO, GLSL_CLOUDCOV } from './shaderlib.js';

const FSV = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---- the 3D noise (R: Perlin-Worley, G/B/A: Worley fbm at 4 / 8 / 16 cells per tile), one layer per draw ----
const NOISE_FRAG = /* glsl */`
uniform float uZ;
varying vec2 vUv;
vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float worley(vec3 p, float f){
  vec3 q = p * f, id = floor(q), fr = fract(q);
  float md = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 c = mod(id + o, f);
    vec3 dv = o + h33(c + f * 17.31) - fr;
    md = min(md, dot(dv, dv));
  }
  return 1.0 - clamp(sqrt(md), 0.0, 1.0);
}
float wfbm(vec3 p, float f){ return worley(p, f) * 0.625 + worley(p, f * 2.0) * 0.25 + worley(p, f * 4.0) * 0.125; }
float gn(vec3 p, float per){
  vec3 i = floor(p), fr = fract(p);
  vec3 u = fr * fr * fr * (fr * (fr * 6.0 - 15.0) + 10.0);
  #define GR(o) dot(h33(mod(i + o, per) + per * 7.13) * 2.0 - 1.0, fr - o)
  return mix(mix(mix(GR(vec3(0.0, 0.0, 0.0)), GR(vec3(1.0, 0.0, 0.0)), u.x), mix(GR(vec3(0.0, 1.0, 0.0)), GR(vec3(1.0, 1.0, 0.0)), u.x), u.y),
             mix(mix(GR(vec3(0.0, 0.0, 1.0)), GR(vec3(1.0, 0.0, 1.0)), u.x), mix(GR(vec3(0.0, 1.0, 1.0)), GR(vec3(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
float pfbm(vec3 p, float f){ float s = 0.0, a = 0.5, fr = f; for (int i = 0; i < 4; i++){ s += a * gn(p * fr, fr); fr *= 2.0; a *= 0.5; } return s; }
float remap(float x, float a, float b, float c, float d){ return c + (x - a) * (d - c) / (b - a); }
void main(){
  vec3 p = vec3(vUv, uZ);
  float pr = clamp(pfbm(p, 4.0) * 1.1 + 0.5, 0.0, 1.0);
  float w4 = wfbm(p, 4.0);
  float pw = clamp(remap(pr, w4 - 1.0, 1.0, 0.0, 1.0), 0.0, 1.0);
  gl_FragColor = vec4(pw, w4, wfbm(p, 8.0), wfbm(p, 16.0));
}`;

// ---- the march into the panorama ----
const MARCH_FRAG = /* glsl */`
precision highp sampler3D;
uniform sampler3D tNoise;
uniform vec3 uCam, uLightDir, uLit, uAmbTop, uAmbBot, uHaze, uGlow;
uniform float uCover, uBase, uThick, uDens, uHazeDist, uTime, uFrame;
uniform vec2 uCloudOff, uTexel;
varying vec2 vUv;
const float RE = 6360000.0;
${GLSL_CLOUDCOV}
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float remap(float x, float a, float b, float c, float d){ return c + (x - a) * (d - c) / (b - a); }
// far root of a ray (from inside the sphere) through a sphere of radius R round the earth's centre
float sphFar(vec3 ro, vec3 rd, float R){ float b = dot(ro, rd), c = dot(ro, ro) - R * R, h = b * b - c; return h < 0.0 ? -1.0 : -b + sqrt(h); }
vec3 gWind;
// density at world position w (y: height above the sea), h: height fraction in the layer
float density(vec3 w, float h, bool detail){
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float th = cloudTh(uCover);
  float cn = cloudCovN(w.xz);
  float cov = smoothstep(th, th + 0.22, cn);
  if (cov < 0.01) return 0.0;
  // cumulus: a flat base and a dome. A heap grows tallest over the middle of its patch and slopes down toward the
  // edges (core: how deep inside), so a small patch makes a low, flat puff and only a big one piles up high; the
  // higher up, the more of the billow it takes to stay cloud, so the sides round in toward a cauliflower head (and
  // a little in at the foot too: the sides bulge out over a flat base instead of a skirt spreading under them)
  // instead of standing as walls. How tall the big heaps grow comes from a slower field of its own, lower and
  // flatter as the sky closes over (stratus)
  float core = smoothstep(th, th + 0.34, cn);
  vec2 q = w.xz * (1.0 / 1800.0) + uCloudOff;
  float tall = smoothstep(0.45, 0.85, ccN(q * 0.31 + 11.3));
  float top = mix(0.32, 0.8, tall) * mix(0.45, 1.0, core) * mix(1.0, 0.5, smoothstep(0.75, 1.0, uCover));
  float hn = h / max(top, 0.04);
  if (hn >= 1.0) return 0.0;
  float prof = smoothstep(0.0, 0.035, h) * mix(0.7, 1.0, smoothstep(0.0, 0.3, hn)) * (1.0 - smoothstep(0.5, 1.0, hn) * 0.85) * (1.0 - smoothstep(0.85, 1.0, hn));
  vec4 n = texture(tNoise, (w + gWind) * vec3(1.0 / 4200.0, 1.0 / 2400.0, 1.0 / 4200.0));
  float shape = remap(n.r, (n.g * 0.625 + n.b * 0.25 + n.a * 0.125) - 1.0, 1.0, 0.0, 1.0);
  float d = clamp(remap(shape * prof, 1.0 - cov * 0.92, 1.0, 0.0, 1.0), 0.0, 1.0);
  if (d <= 0.0) return 0.0;
  if (detail) {
    vec4 dn = texture(tNoise, (w + gWind * 1.3) * (1.0 / 520.0) + vec3(0.0, -uTime * 0.0009, 0.0));
    float df = dn.g * 0.625 + dn.b * 0.25 + dn.a * 0.125;
    df = mix(df, 1.0 - df, clamp(hn * 2.5, 0.0, 1.0));   // wispy at the base, billowing higher up (erode between the cells: round bumps stay)
    d = clamp(remap(d, df * 0.72, 1.0, 0.0, 1.0), 0.0, 1.0);
  }
  return d * uDens;
}
// phase, normalised so an isotropic one is 1
float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5); }
void main(){
  // each pass looks through a different point of its texel (R2 sequence): blended together, a cloud's edge comes out
  // smooth instead of stepping texel by texel
  vec2 uv = vUv + (fract(vec2(0.7548777, 0.5698403) * uFrame) - 0.5) * uTexel;
  float az = uv.x * 6.2831853;
  float sy = clamp(uv.y, 0.0, 1.0); sy *= sy;                  // sin(elevation): rows bunch up toward the horizon
  float cy = sqrt(max(1.0 - sy * sy, 0.0));
  vec3 rd = vec3(cos(az) * cy, sy, sin(az) * cy);
  float camY = clamp(uCam.y, 0.0, uBase - 60.0);
  vec3 ro = vec3(0.0, RE + camY, 0.0);
  float t0 = sphFar(ro, rd, RE + uBase), t1 = sphFar(ro, rd, RE + uBase + uThick);
  if (t0 < 0.0 || t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  t1 = min(t1, t0 + 24000.0);
  if (t0 > 95000.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  gWind = vec3(uCloudOff.x, 0.0, uCloudOff.y) * 1800.0;
  // coarse steps through clear air; on touching a cloud, one step back and fine steps (a third) until it has been
  // clear for a while again: crisp surfaces without marching the whole layer finely
  const int NMAX = 150;
  int N = int(mix(64.0, 36.0, sqrt(sy)));
  float dtC = (t1 - t0) / float(N), dtF = dtC * 0.3;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.61803399);
  float t = t0 + dtC * jit;
  float dt = dtC;
  int fine = 0, idle = 0;
  float cosT = dot(rd, uLightDir);
  float ph = min(mix(hg(cosT, 0.45), hg(cosT, -0.25), 0.3), 2.2);
  vec3 scat = vec3(0.0);
  float T = 1.0, tw = 0.0, ww = 0.0;
  vec2 camXZ = uCam.xz;
  float glowK = 0.0;
  for (int i = 0; i < NMAX; i++) {
    if (t > t1 || T < 0.012) break;
    vec3 p = ro + rd * t;
    float alt = length(p) - RE;
    float h = (alt - uBase) / uThick;
    vec3 w = vec3(camXZ.x + rd.x * t, alt, camXZ.y + rd.z * t);
    float d = density(w, h, true);
    if (d > 0.0 && fine == 0) { fine = 1; idle = 0; dt = dtF; t = max(t0, t - dtC + dtF * jit); continue; }
    if (fine == 1) { if (d > 0.0) idle = 0; else if (++idle > 8) { fine = 0; dt = dtC; } }
    if (d > 0.0) {
      // optical depth toward the light: six growing steps, the first two with the detail
      float od = 0.0, st = 55.0;
      vec3 lp = w;
      for (int k = 0; k < 6; k++) {
        lp += uLightDir * st;
        float lh = (lp.y - uBase) / uThick;
        od += density(lp, lh, k < 2) * st;
        st *= 1.75;
      }
      // multiple scattering: a few octaves with weaker extinction and a flatter phase
      float ms = 0.0, a = 1.0, b = 1.0, c = 1.0;
      for (int k = 0; k < 3; k++) {
        ms += a * mix(1.0, ph, c) * exp(-od * b);
        a *= 0.55; b *= 0.35; c *= 0.45;
      }
      // powder: the bulges facing away from the light darken at their edges (cauliflower relief)
      float powder = 1.0 - exp(-d * 2.0 * 160.0);
      ms *= mix(1.0, powder, 0.55 * (0.5 - 0.5 * cosT));
      vec3 amb = mix(uAmbBot, uAmbTop, h);
      // the city's lights on the cloud bases at night
      float gk = exp(-length(w.xz) / 4200.0) * (1.0 - h) * (1.0 - h);
      amb += uGlow * gk;
      vec3 S = (uLit * ms + amb) * d;
      float Ts = exp(-d * dt);
      vec3 Si = (S - S * Ts) / max(d, 1e-7);
      scat += T * Si;
      float dT = T * (1.0 - Ts);
      tw += t * dT; ww += dT;
      T *= Ts;
    }
    t += dt;
  }
  // distant clouds sink into the horizon haze
  float dist = ww > 1e-4 ? tw / ww : t0;
  float f = 1.0 - exp(-dist / uHazeDist);
  scat = mix(scat, uHaze * (1.0 - T), f);
  gl_FragColor = vec4(scat, T);
}`;

export class Clouds {
  constructor(renderer) {
    this.r = renderer;
    this.W = 0; this.H = 0;
    this.strips = 8;
    this.next = 0;
    this.dirty = true;
    this.catchUp = 0;   // passes still owed after a jump across the map, a few a frame instead of all at once
    this.lastCam = new THREE.Vector3(1e9, 0, 0);
    this.rt = null;
    this.U = {
      tNoise: { value: null },
      uCam: { value: new THREE.Vector3() }, uLightDir: { value: new THREE.Vector3(0, 1, 0) },
      uLit: { value: new THREE.Color(1, 1, 1) }, uAmbTop: { value: new THREE.Color(0.5, 0.6, 0.8) },
      uAmbBot: { value: new THREE.Color(0.3, 0.32, 0.36) }, uHaze: { value: new THREE.Color(0.7, 0.8, 0.9) },
      uGlow: { value: new THREE.Color(0, 0, 0) },
      uCover: { value: 0.35 }, uBase: { value: 1150 }, uThick: { value: 2300 }, uDens: { value: 0.045 },
      uHazeDist: { value: 32000 }, uTime: { value: 0 }, uFrame: { value: 0 }, uTexel: { value: new THREE.Vector2() },
      uCloudOff: ATMO.uCloudOff,
    };
    // each new pass over a strip is blended over the last one with a different step offset: the march's sampling
    // noise averages out over a few passes (the clouds drift far too slowly for the lag to show)
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.U, vertexShader: FSV, fragmentShader: MARCH_FRAG, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
      blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
    });
    this.mat.blendAlpha = 0.4;
    this.quad = new FullScreenQuad(this.mat);
    this.buildNoise(128);
    this.empty = new THREE.DataTexture(new Uint16Array([0, 0, 0, 15360]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    this.empty.needsUpdate = true;
  }

  // the tiling 3D noise, rendered on the GPU one layer at a time
  buildNoise(N) {
    const rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
    const tx = rt.texture;
    tx.format = THREE.RGBAFormat; tx.type = THREE.UnsignedByteType;
    tx.wrapS = tx.wrapT = tx.wrapR = THREE.RepeatWrapping;
    tx.minFilter = tx.magFilter = THREE.LinearFilter;
    tx.generateMipmaps = false;
    const m = new THREE.ShaderMaterial({ uniforms: { uZ: { value: 0 } }, vertexShader: FSV, fragmentShader: NOISE_FRAG, depthTest: false, depthWrite: false });
    const q = new FullScreenQuad(m);
    const prev = this.r.getRenderTarget();
    for (let z = 0; z < N; z++) {
      m.uniforms.uZ.value = (z + 0.5) / N;
      this.r.setRenderTarget(rt, z);
      q.render(this.r);
    }
    this.r.setRenderTarget(prev);
    m.dispose(); q.dispose();
    this.noiseRT = rt;
    this.U.tNoise.value = tx;
  }

  // panorama width (0: no volumetric clouds, the sky keeps its flat cloud layer)
  setSize(w) {
    if (w === this.W) return;
    if (this.rt) { this.rt.dispose(); this.rt = null; }
    this.W = w; this.H = w / 4;
    if (w > 0) this.U.uTexel.value.set(1 / this.W, 1 / this.H);
    this.strips = w >= 2048 ? 16 : 8;   // (a strip per frame: the whole sky every quarter second or so)
    if (w > 0) {
      this.rt = new THREE.WebGLRenderTarget(this.W, this.H, {
        type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      });
    }
    this.dirty = true;
  }

  get texture() { return this.rt ? this.rt.texture : this.empty; }
  get on() { return !!this.rt; }

  // render the next strip of the panorama (all of it when the sky changed at a stroke: a new hour, a new weather
  // set instantly; after a jump across the map the fresh sky comes in over a few frames, four strips at a time)
  update(camPos) {
    if (!this.rt) return;
    const U = this.U;
    U.uCam.value.copy(camPos);
    if (this.lastCam.x > 1e8) this.dirty = true;
    else if (!this.dirty && camPos.distanceToSquared(this.lastCam) > 400 * 400) { this.catchUp = this.strips * 2; this.lastCam.copy(camPos); }
    const prev = this.r.getRenderTarget(), ac = this.r.autoClear;
    this.r.autoClear = false;   // (a clear would wipe the strip the new pass blends over)
    const sw = this.W / this.strips;
    if (this.dirty) this.catchUp = 0;
    const steady = !this.dirty && this.catchUp === 0;
    const n = this.dirty ? this.strips * 2 : this.catchUp > 0 ? Math.min(4, this.catchUp) : 1;
    for (let k = 0; k < n; k++) {
      // a fresh sky: the first pass over each strip replaces what was there, the second already blends
      let s, fresh;
      if (this.dirty) { s = k % this.strips; fresh = k < this.strips; }
      else if (this.catchUp > 0) { const i = this.strips * 2 - this.catchUp; s = i % this.strips; fresh = i < this.strips; this.catchUp--; }
      else { s = this.next; fresh = false; }
      this.mat.blendAlpha = fresh ? 1 : 0.4;
      U.uFrame.value = (U.uFrame.value + 1) % 64;
      this.rt.scissor.set(s * sw, 0, sw, this.H);
      this.rt.scissorTest = true;
      this.r.setRenderTarget(this.rt);
      this.quad.render(this.r);
      if (steady) this.next = (this.next + 1) % this.strips;
    }
    if (this.dirty) { this.dirty = false; this.lastCam.copy(camPos); }
    else if (this.next === 0 && !this.catchUp) this.lastCam.copy(camPos);
    this.r.autoClear = ac;
    this.r.setRenderTarget(prev);
  }

  dispose() { if (this.rt) this.rt.dispose(); this.noiseRT.dispose(); this.mat.dispose(); this.quad.dispose(); this.empty.dispose(); }
}
