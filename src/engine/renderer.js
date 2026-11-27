// WebGL2 renderer + HDR post chain: Render(MSAA) -> Bloom -> Grade -> Output(ACES + sRGB) -> FXAA
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G } from '../core/state.js';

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
    uSat: { value: 1.08 },
    uContrast: { value: 1.06 },
    uVignette: { value: 0.32 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uDamage: { value: 0 },
    uGrain: { value: 0.022 },
    uTime: { value: 0 },
    uCA: { value: 0.0018 },
    uFlash: { value: 0 },
    uDesat: { value: 0 },
    uWater: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uExposure, uSat, uContrast, uVignette, uDamage, uGrain, uTime, uCA, uFlash, uDesat, uWater;
    uniform vec3 uTint;
    varying vec2 vUv;
    float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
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
      c *= uExposure * uTint;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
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
    this.r.setPixelRatio(Math.max(0.5, Math.min(pr, 2)));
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
    const c = new EffectComposer(this.r, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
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
    this.r.setPixelRatio(Math.max(0.5, Math.min(pr, 2)));
    this.build();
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
    }
  }

  get gradeU() { return this.grade.uniforms; }

  render() {
    this.grade.uniforms.uTime.value = G.time;
    this.composer.render();
  }
}
