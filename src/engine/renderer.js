// WebGL2 renderer + HDR post chain: Render(MSAA) -> AO -> Bloom -> Grade -> Output(ACES + sRGB) -> FXAA
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G } from '../core/state.js';

// Screen-space ambient occlusion from the depth buffer alone (no second scene render - the game is CPU-bound, the
// GPU has room): half-resolution occlusion from 12 spiral samples around each pixel, then a depth-aware blur that
// lays it over the scene. Corners, kerbs, the feet of walls and the gaps under cars darken the way they do in daylight;
// it fades out with distance (the fog takes over there) and never touches the sky.
const FSV = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH_FN = /* glsl */`
  uniform float uNear, uFar;
  float viewZ(float d){ return (uNear * uFar) / ((uFar - uNear) * d - uFar); }`;
class AOPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false });
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uNear: { value: 0.3 }, uFar: { value: 1000 }, uRadius: { value: 0.95 }, uIntensity: { value: 2.4 } },
      vertexShader: FSV, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */`
        uniform sampler2D tDepth; uniform mat4 uProj, uProjInv; uniform float uRadius, uIntensity;
        ${DEPTH_FN}
        varying vec2 vUv;
        vec3 viewPos(vec2 uv, float d){ vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
        void main(){
          float d = texture2D(tDepth, vUv).x;
          if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
          vec3 P = viewPos(vUv, d);
          float dist = -P.z;
          if (dist > 75.0) { gl_FragColor = vec4(1.0); return; }
          vec3 N = normalize(cross(dFdx(P), dFdy(P)));
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 scale = vec2(uProj[0][0], uProj[1][1]) * (uRadius / dist) * 0.5;
          float occ = 0.0;
          for (int i = 0; i < 16; i++) {
            float fi = (float(i) + ign) / 16.0;
            float a = ign * 6.2832 + float(i) * 2.39996;
            vec2 suv = vUv + vec2(cos(a), sin(a)) * scale * sqrt(fi);
            float sd = texture2D(tDepth, suv).x;
            vec3 S = viewPos(suv, sd);
            vec3 v = S - P;
            float l = length(v) + 1e-4;
            occ += max(0.0, dot(N, v / l) - 0.05) * (1.0 - smoothstep(uRadius * 0.6, uRadius * 1.7, l));
          }
          float ao = pow(clamp(1.0 - occ / 16.0 * uIntensity, 0.0, 1.0), 1.4);
          ao = mix(ao, 1.0, smoothstep(45.0, 75.0, dist));
          gl_FragColor = vec4(ao, ao, ao, 1.0);
        }`,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tAO: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.3 }, uFar: { value: 1000 }, uStrength: { value: 0.85 } },
      vertexShader: FSV, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse, tAO, tDepth; uniform vec2 uTexel; uniform float uStrength;
        ${DEPTH_FN}
        varying vec2 vUv;
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          float z0 = -viewZ(texture2D(tDepth, vUv).x);
          float sum = 0.0, wsum = 0.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 o = vec2(float(x), float(y)) * uTexel;
            float z = -viewZ(texture2D(tDepth, vUv + o).x);
            float w = exp(-abs(z - z0) / (z0 * 0.04 + 0.02));
            sum += texture2D(tAO, vUv + o).r * w; wsum += w;
          }
          float ao = sum / max(wsum, 1e-4);
          c.rgb *= mix(1.0, ao, uStrength);
          gl_FragColor = c;
        }`,
    });
    this.quad = new FullScreenQuad(null);
  }
  setSize(w, h) {
    this.rt.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    this.compMat.uniforms.uTexel.value.set(2 / w, 2 / h);
  }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera, depth = readBuffer.depthTexture;
    this.needsSwap = !!depth;
    if (!depth) return; // (no depth to work from: leave the image as it is)
    for (const m of [this.aoMat, this.compMat]) { m.uniforms.uNear.value = cam.near; m.uniforms.uFar.value = cam.far; m.uniforms.tDepth.value = depth; }
    this.aoMat.uniforms.uProj.value.copy(cam.projectionMatrix);
    this.aoMat.uniforms.uProjInv.value.copy(cam.projectionMatrixInverse);
    renderer.setRenderTarget(this.rt);
    this.quad.material = this.aoMat; this.quad.render(renderer);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tAO.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.material = this.compMat; this.quad.render(renderer);
  }
  dispose() { this.rt.dispose(); this.aoMat.dispose(); this.compMat.dispose(); this.quad.dispose(); }
}

// Sun shafts: at quarter resolution, each pixel marches toward the sun's spot on screen and adds up the sky it
// passes (depth at the far plane); buildings, trees and cars in between cut the light into rays. Rendered into its
// own target (the scene buffers are left alone, so the AO pass after it still finds its depth); the grade pass
// adds it in sun colour. Needs the depth texture (AO-capable qualities).
class SunShaftPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 } },
      vertexShader: FSV, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse, tDepth; uniform vec2 uSun; uniform float uAspect;
        varying vec2 vUv;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 d = (uSun - vUv);
          float len = length(d * vec2(uAspect, 1.0));
          const int N = 24;
          vec2 st = d * min(1.0, 0.9 / max(len, 1e-3)) / float(N);
          vec2 p = vUv + st * h12(gl_FragCoord.xy);
          float acc = 0.0, w = 1.0;
          for (int i = 0; i < N; i++) {
            float sky = step(0.99999, texture2D(tDepth, p).r);
            vec3 c = texture2D(tDiffuse, p).rgb;
            acc += sky * min(dot(c, vec3(0.3333)), 4.0) * w;
            w *= 0.935;
            p += st;
          }
          // brightest near the sun, fading out across the frame
          float fall = exp(-len * 1.7);
          gl_FragColor = vec4(vec3(acc / float(N) * fall), 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
    this.strength = 0;
  }
  setSize(w, h) { this.rt.setSize(Math.max(2, Math.floor(w / 4)), Math.max(2, Math.floor(h / 4))); this.mat.uniforms.uAspect.value = w / Math.max(1, h); }
  render(renderer, writeBuffer, readBuffer) {
    const depth = readBuffer.depthTexture;
    if (!depth || this.strength < 0.03) { this.active = false; return; }
    this.active = true;
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
  }
  dispose() { this.rt.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

// Replaces NaN / Inf pixels before bloom: one bad pixel would otherwise be smeared over half the screen.
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
      gl_FragColor = vec4(min(c, vec3(30000.0)), 1.0);
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1 },
    uSat: { value: 1.16 },
    uContrast: { value: 1.1 },
    uVignette: { value: 0.32 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    // split toning (set per time of day in main.js): shadows lean cool, highlights warm
    uShTint: { value: new THREE.Color(0.95, 1.0, 1.06) },
    uHiTint: { value: new THREE.Color(1.06, 1.0, 0.92) },
    uDamage: { value: 0 },
    uGrain: { value: 0.022 },
    uTime: { value: 0 },
    uCA: { value: 0.0018 },
    uFlash: { value: 0 },
    uDesat: { value: 0 },
    uWater: { value: 0 },
    uSpeedBlur: { value: 0 },
    tRays: { value: null },
    uLensRain: { value: 0 },
    uAspect: { value: 1 },
    uRays: { value: 0 },
    uRayCol: { value: new THREE.Color(1, 0.8, 0.55) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uExposure, uSat, uContrast, uVignette, uDamage, uGrain, uTime, uCA, uFlash, uDesat, uWater, uSpeedBlur, uRays, uLensRain, uAspect;
    uniform vec3 uTint, uShTint, uHiTint, uRayCol;
    uniform sampler2D tRays;
    varying vec2 vUv;
    float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    // raindrops on the lens: a grid of cells, a few of which hold a bead that forms, creeps down and dries. A bead is
    // a tiny convex lens right on the glass: it shows the scene just behind it, a little magnified and soft (the lens
    // is focused far past it), with a glint at the top and a bright crescent along the bottom where it gathers light.
    // Beads keep to the edges of the frame - the middle, where you look, stays clear. (They used to flip and enlarge
    // a far patch of the picture: at night on a lit wet road that patch was the black sky, so the screen filled with
    // dark circles.) Returns the uv offset (xy), the glint (z) and the coverage (w).
    vec4 lensDrops(vec2 uv, float sc, float t, float seed){
      vec2 q = uv * vec2(uAspect, 1.0) * sc;
      vec2 id = floor(q), f = fract(q) - 0.5;
      vec2 cc = (id + 0.5) / (sc * vec2(uAspect, 1.0)) - 0.5;
      float edge = smoothstep(0.17, 0.5, length(cc));
      float r0 = h12(id + seed);
      if (r0 > 0.22 * edge) return vec4(0.0);
      float ph = fract(t * (0.035 + 0.05 * h12(id + seed + 3.0)) + r0 * 7.0);
      vec2 c = (vec2(h12(id + seed + 1.0), h12(id + seed + 2.0)) - 0.5) * 0.5;
      c.y += 0.12 - ph * 0.22;
      float r = (0.08 + 0.12 * h12(id + seed + 4.0)) * smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.62, 0.9, ph));
      vec2 d = f - c; d.y *= 0.92;
      float L = length(d);
      if (r < 0.012 || L > r) return vec4(0.0);
      float k = L / r;
      vec2 dn = d / r;
      vec2 off = -dn * (0.25 + 0.75 * k * k) * r * 1.3 / (sc * vec2(uAspect, 1.0));
      float glint = smoothstep(0.34, 0.0, length(dn - vec2(-0.32, 0.4)));
      float crescent = smoothstep(0.55, 0.92, k) * smoothstep(0.05, -0.75, dn.y);
      return vec4(off, glint * 0.75 + crescent * 0.35, 1.0 - smoothstep(0.8, 1.0, k));
    }
    void main(){
      vec2 dir = vUv - 0.5;
      float d2 = dot(dir, dir);
      vec2 uv = vUv;
      if (uWater > 0.0) uv += vec2(sin(vUv.y * 40.0 + uTime * 3.0), cos(vUv.x * 30.0 + uTime * 2.4)) * 0.004 * uWater;
      vec3 c = texture2D(tDiffuse, uv).rgb;
      if (uCA > 0.0) {
        c.r = texture2D(tDiffuse, uv - dir * uCA * (0.4 + d2 * 4.0)).r;
        c.b = texture2D(tDiffuse, uv + dir * uCA * (0.4 + d2 * 4.0)).b;
      }
      if (uLensRain > 0.01) {
        vec4 dA = lensDrops(vUv, 7.0, uTime, 0.0);
        vec4 dd = dA.w > 0.0 ? dA : lensDrops(vUv, 13.0, uTime * 1.3, 17.0);
        if (dd.w > 0.0) {
          vec2 du = uv + dd.xy, bo = vec2(0.001, 0.001 * uAspect);
          vec3 s = (texture2D(tDiffuse, du + bo).rgb + texture2D(tDiffuse, du - bo).rgb
            + texture2D(tDiffuse, du + vec2(bo.x, -bo.y)).rgb + texture2D(tDiffuse, du - vec2(bo.x, -bo.y)).rgb) * 0.25;
          float sl = min(dot(s, vec3(0.3333)), 2.0);
          s = s * 1.04 + dd.z * (s * 0.7 + 0.025 + sl * 0.2);
          c = mix(c, s, dd.w * uLensRain);
        }
      }
      // speed blur: at high speed the edges of the frame streak toward the centre (the middle stays sharp);
      // the fringe-free blur replaces the chromatic split there, so the two don't fight
      if (uSpeedBlur > 0.001) {
        float k = uSpeedBlur * smoothstep(0.08, 0.5, length(dir));
        vec3 acc = c; float wsum = 1.0;
        for (int i = 1; i <= 8; i++) { float w = 1.0 - float(i) / 10.0; acc += texture2D(tDiffuse, uv - dir * k * 0.022 * float(i)).rgb * w; wsum += w; }
        c = mix(c, acc / wsum, smoothstep(0.0, 0.15, k));
      }
      if (uRays > 0.001) c += texture2D(tRays, vUv).rgb * uRayCol * uRays;
      c *= uExposure * uTint;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c *= mix(uShTint, vec3(1.0), smoothstep(0.02, 0.45, l));
      c *= mix(vec3(1.0), uHiTint, smoothstep(0.35, 2.2, l));
      c = mix(vec3(l), c, uSat * (1.0 - uDesat));
      c = max((c - 0.18) * uContrast + 0.18, 0.0);
      c = mix(c, vec3(0.05, 0.25, 0.32) * (l + 0.05) * 2.2, uWater * 0.65);
      float vig = smoothstep(0.95, 0.22, length(dir) * 1.25);
      c *= mix(1.0, vig, uVignette);
      float edge = smoothstep(0.25, 0.75, length(dir) * 1.3);
      c = mix(c, vec3(0.55, 0.02, 0.03) * (l * 1.4 + 0.08), clamp(uDamage * edge, 0.0, 1.0));
      c += uFlash;
      c += (h12(vUv * 1000.0 + fract(uTime * 7.31) * 100.0) - 0.5) * uGrain * (sqrt(max(l, 0.0)) + 0.03);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Renderer {
  constructor(container) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    r.domElement.classList.add('gl');
    r.domElement.tabIndex = 0;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.prepend(r.domElement);
    this.r = r;
    this.composer = null;
    this.size = new THREE.Vector2();
    window.addEventListener('resize', () => this.resize());
  }

  setup(scene, camera, q) {
    this.scene = scene; this.camera = camera; this.q = q;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * q.pr;
    this.basePr = Math.max(0.5, Math.min(pr, 2));
    this.renderScale = 1;
    this.r.setPixelRatio(this.basePr);
    this.r.setSize(window.innerWidth, window.innerHeight, false);
    this.build();
  }

  build() {
    const q = this.q;
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      for (const p of this.composer.passes) p.dispose && p.dispose();
    }
    this.r.getDrawingBufferSize(this.size);
    const rt = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { type: THREE.HalfFloatType, samples: q.msaa });
    if (q.ao) { rt.depthTexture = new THREE.DepthTexture(this.size.x, this.size.y); rt.depthTexture.type = THREE.UnsignedIntType; }
    const c = new EffectComposer(this.r, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.shafts = null;
    if (q.ao) { this.shafts = new SunShaftPass(); c.addPass(this.shafts); }
    // (right after the scene render: the depth it reads is on the buffer the scene was just drawn into)
    this.ao = null;
    if (q.ao && G.settings.ao !== false) { this.ao = new AOPass(this.camera); c.addPass(this.ao); }
    this.bloom = null;
    if (q.bloom) {
      c.addPass(new ShaderPass(SanitizeShader));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(this.size.x, this.size.y), 0.55, 0.62, 1.05);
      c.addPass(this.bloom);
    }
    this.grade = new ShaderPass(GradeShader);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    this.fxaa = null;
    if (q.fxaa) {
      this.fxaa = new ShaderPass(FXAAShader);
      c.addPass(this.fxaa);
    }
    this.composer = c;
    this.resize();
  }

  setQuality(q) {
    this.q = q;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * q.pr;
    this.basePr = Math.max(0.5, Math.min(pr, 2));
    this.r.setPixelRatio(this.basePr * (this.renderScale || 1));
    this.build();
  }

  // dynamic resolution (see main.js): internal render scale relative to the quality preset's pixel ratio
  setRenderScale(s) {
    this.renderScale = s;
    this.r.setPixelRatio(Math.max(0.35, this.basePr * s));
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.r.setSize(w, h, false);
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    if (this.composer) {
      this.composer.setPixelRatio(this.r.getPixelRatio());
      this.composer.setSize(w, h);
      this.r.getDrawingBufferSize(this.size);
      if (this.fxaa) this.fxaa.material.uniforms.resolution.value.set(1 / this.size.x, 1 / this.size.y);
      if (this.grade) this.grade.uniforms.uAspect.value = w / Math.max(1, h);
    }
  }

  get gradeU() { return this.grade.uniforms; }

  render() {
    this.grade.uniforms.uTime.value = G.time;
    const sh = this.shafts;
    this.grade.uniforms.uRays.value = sh && sh.active !== false ? sh.strength : 0;
    if (sh) this.grade.uniforms.tRays.value = sh.rt.texture;
    this.composer.render();
  }
}
