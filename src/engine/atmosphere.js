// Time of day, procedural sky (scattering gradient, clouds, stars, moon), sun/moon light with
// texel-snapped shadows, image based lighting from the sky, weather, rain and lightning.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { clamp, lerp, damp, smoothstep, rand } from '../core/math.js';
import { ATMO, GLSL_NOISE } from './shaderlib.js';
import { Clouds } from './clouds.js';

const K = [
  // hour, zenith, horizon, sun/moon light, light I, hemi sky, hemi ground, hemi I, exposure, night, cloud lit, cloud dark, sky glow
  [0.0, '#02040b', '#0d1528', '#a8bcff', 0.46, '#28305a', '#1e1512', 1.15, 1.32, 1.0, '#2a3550', '#0a0e18', '#000000'],
  [4.6, '#03061a', '#141c38', '#a8bcff', 0.4, '#28305a', '#1e1512', 1.1, 1.3, 1.0, '#2c3655', '#0a0e18', '#000000'],
  [5.6, '#0f1a3e', '#4a3f63', '#ff7a4a', 0.12, '#3a3f66', '#100c10', 0.5, 1.08, 0.72, '#7a5d78', '#1c1828', '#7a3a2a'],
  [6.4, '#2c4f8e', '#f2a06e', '#ff9a5c', 1.35, '#7d8fb8', '#3a2a22', 0.65, 1.08, 0.22, '#ffc6a0', '#6a5068', '#ff8a50'],
  [7.6, '#2f6cd0', '#d6dcea', '#ffd6a8', 3.0, '#adbcd6', '#725a42', 0.7, 1.0, 0.0, '#fff4e6', '#8a96aa', '#ffd2a0'],
  [12.0, '#1d61da', '#c4d8ee', '#fff0d6', 3.8, '#b2c2d8', '#7a6248', 0.74, 0.95, 0.0, '#ffffff', '#9aa6b8', '#fff0dc'],
  [16.6, '#2a5fc4', '#e6cdb0', '#ffd8a0', 3.4, '#aebbd6', '#7a6246', 0.72, 0.98, 0.0, '#fff1dc', '#9a9aa8', '#ffd2a0'],
  [17.9, '#38498e', '#ffa266', '#ff8239', 1.9, '#9a90b0', '#4d3a2c', 0.66, 1.03, 0.06, '#ffc08a', '#7a5a6a', '#ff8a40'],
  [18.7, '#262b6a', '#d9775c', '#ff6a32', 0.62, '#56609a', '#2a2430', 0.56, 1.05, 0.35, '#f79270', '#4a3448', '#ff6a34'],
  [19.6, '#0d1238', '#4a2f58', '#a8bcff', 0.24, '#33305a', '#1a1214', 0.8, 1.2, 0.82, '#5a3f66', '#141226', '#40203a'],
  [21.0, '#03061a', '#171e3c', '#a8bcff', 0.42, '#2a3160', '#221813', 1.15, 1.32, 1.0, '#2c3655', '#0a0e18', '#000000'],
  [24.0, '#02040b', '#0d1528', '#a8bcff', 0.46, '#28305a', '#1e1512', 1.15, 1.32, 1.0, '#2a3550', '#0a0e18', '#000000'],
].map((k) => ({
  h: k[0], zen: new THREE.Color(k[1]), hor: new THREE.Color(k[2]), light: new THREE.Color(k[3]), li: k[4],
  hs: new THREE.Color(k[5]), hg: new THREE.Color(k[6]), hi: k[7], exp: k[8], night: k[9],
  cl: new THREE.Color(k[10]), cd: new THREE.Color(k[11]), glow: new THREE.Color(k[12]),
}));

const _tc = new THREE.Color();

export const WEATHERS = {
  clear: { name: '맑음', cloud: 0.34, fog: 1.0, sun: 1.0, rain: 0, wet: 0, storm: 0, dark: 0 },
  cloudy: { name: '흐림', cloud: 0.78, fog: 1.5, sun: 0.5, rain: 0, wet: 0, storm: 0, dark: 0.3 },
  rain: { name: '비', cloud: 0.93, fog: 2.6, sun: 0.28, rain: 0.75, wet: 1, storm: 0, dark: 0.5 },
  storm: { name: '폭풍우', cloud: 1.0, fog: 3.2, sun: 0.16, rain: 1.0, wet: 1, storm: 1, dark: 0.66 },
  fog: { name: '안개', cloud: 0.6, fog: 7.5, sun: 0.55, rain: 0, wet: 0.35, storm: 0, dark: 0.2 },
};

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */`
uniform vec3 uSunDir, uMoonDir, uZenith, uHorizon, uGround, uSunGlow, uSunDisk, uCloudLit, uCloudDark, uFogCol, uHorShade;
uniform float uNight, uCloudCover, uTime, uFlash, uEnvPass, uDusk, uVol;
uniform sampler2D tClouds;
varying vec3 vDir;
${GLSL_NOISE}
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  float h = max(y, 0.0);
  // the horizon away from the sun is cooler than toward it (violet and blue at dusk, opposite the orange)
  float awayS = 0.5 - 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5));
  vec3 horC = uHorizon + uHorShade * awayS;
  vec3 col = mix(horC, uZenith, pow(h, 0.5));
  float below = smoothstep(0.0, -0.22, y);
  // the volumetric clouds (engine/clouds.js): rgb what they scatter toward us, a what still shows through
  vec4 vc = vec4(0.0, 0.0, 0.0, 1.0);
  if (uVol > 0.5 && y > -0.03) vc = texture2D(tClouds, vec2(fract(atan(d.z, d.x) * 0.15915494), sqrt(max(y, 0.0))));
  col = mix(col, uGround, below);
  float mu = dot(d, uSunDir);
  float sunUp = smoothstep(-0.14, 0.04, uSunDir.y);
  col += uSunGlow * (pow(max(mu, 0.0), 6.0) * 0.45 + pow(max(mu, 0.0), 60.0) * 0.7) * sunUp;
  vec2 dh = normalize(d.xz + 1e-5), sh = normalize(uSunDir.xz + 1e-5);
  float az = max(dot(dh, sh), 0.0);
  col += uSunGlow * pow(az, 3.0) * exp(-h * 5.0) * 0.4 * uDusk * (1.0 - below);
  if (uEnvPass < 0.5 && uNight > 0.01 && y > 0.0) {
    vec3 sp = d * 160.0;
    vec3 cell = floor(sp);
    float hs = hash13(cell);
    if (hs > 0.985) {
      vec3 sPos = cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 4.1)) - 0.5) * 0.5;
      float sd = length(sp - sPos);
      float tw = 0.55 + 0.45 * sin(uTime * (1.0 + hs * 5.0) + hs * 91.0);
      vec3 sc = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.7), hash13(cell + 7.0));
      col += sc * smoothstep(0.28, 0.0, sd) * uNight * tw * (hs - 0.985) * 200.0 * smoothstep(0.02, 0.2, y);
    }
  }
  float md = dot(d, uMoonDir);
  float moonUp = smoothstep(-0.06, 0.06, uMoonDir.y);
  float disk = smoothstep(0.99945, 0.9997, md);
  float crater = 0.85 + 0.15 * vnoise(d.xy * 900.0);
  float envDim = uEnvPass > 0.5 ? 0.12 : 1.0;
  col += vec3(0.92, 0.94, 1.0) * (disk * 2.6 * crater * envDim + pow(max(md, 0.0), 350.0) * 0.3 * envDim + pow(max(md, 0.0), 24.0) * 0.04) * uNight * moonUp;
  float sdisk = smoothstep(0.99962, 0.99984, mu);
  // (a thick cloud hides the sun outright: the disk is so bright that what little light gets through would still
  // show it as a pale coin)
  col += uSunDisk * sdisk * sunUp * (uEnvPass > 0.5 ? 0.12 : 1.0) * (1.0 - smoothstep(0.75, 1.0, uCloudCover) * 0.9) * smoothstep(0.04, 0.55, vc.a);
  if (y > -0.02) {
    float yy = max(y, 0.0);
    vec2 cp = d.xz / (yy + 0.12) * 0.85;
    vec2 wind = vec2(uTime * 0.0065, uTime * 0.0028);
    float n = fbm5(cp * 1.35 + wind);
    float cov = uCloudCover;
    float c = smoothstep(1.0 - cov, 1.0 - cov + 0.3, n + 0.14);
    float n2 = fbm3(cp * 1.35 + wind + uSunDir.xz * 0.07);
    float shade = clamp(0.6 + (n - n2) * 2.8, 0.0, 1.0);
    vec3 cl = mix(uCloudDark, uCloudLit, shade);
    cl += uSunGlow * pow(max(mu, 0.0), 7.0) * 0.6 * sunUp;
    c *= smoothstep(-0.01, 0.16, y);
    if (uVol > 0.5) {
      // with the volumetric clouds below, this flat layer becomes thin high cirrus: streaked along the wind, pale,
      // half see-through
      float ci = fbm3(cp * vec2(0.55, 2.4) + wind * 1.6 + 31.0);
      c = smoothstep(0.62 - cov * 0.2, 0.95, ci) * smoothstep(-0.01, 0.2, y) * (0.55 - cov * 0.3);
      cl = mix(uCloudLit, uCloudDark, 0.25) + uSunGlow * pow(max(mu, 0.0), 5.0) * 0.8 * sunUp;
    }
    col = mix(col, cl, c * 0.93);
  }
  if (uVol > 0.5 && y > -0.03) {
    float hz = smoothstep(-0.03, 0.004, y);
    col = col * mix(1.0, vc.a, hz) + vc.rgb * hz;
    col += uFlash * vec3(0.7, 0.75, 1.0) * (1.0 - vc.a) * hz * 1.6;   // lightning inside the clouds
  }
  col = mix(col, uFogCol + uHorShade * awayS, exp(-h * 16.0) * 0.8 * (1.0 - below));
  col += uFlash * vec3(0.55, 0.6, 0.8) * (0.4 + 0.6 * h);
  gl_FragColor = vec4(col, 1.0);
}`;

const RAIN_VERT = /* glsl */`
attribute vec3 aOff;
attribute float aRnd;
uniform vec3 uCam;
uniform float uT, uAmount;
uniform vec2 uWindXZ;
varying float vA;
void main(){
  vec3 box = vec3(44.0, 26.0, 44.0);
  float spd = 15.0 + aRnd * 5.0;
  vec3 p = aOff * box;
  p.y -= uT * spd;
  p.xz += uWindXZ * uT;
  vec3 rel = mod(p - uCam + box * 0.5, box) - box * 0.5;
  vec3 wp = uCam + rel;
  vec3 vel = normalize(vec3(uWindXZ.x, -spd, uWindXZ.y));
  vec3 toCam = normalize(uCam - wp);
  vec3 side = normalize(cross(vel, toCam));
  float len = 0.55 + aRnd * 0.45;
  float on = step(aRnd, uAmount);
  wp += side * position.x * 0.016 * on - vel * position.y * len * on;
  vA = on * (1.0 - smoothstep(10.0, 22.0, length(rel))) * (0.5 + 0.5 * aRnd);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const RAIN_FRAG = /* glsl */`
uniform vec3 uRainCol;
varying float vA;
void main(){
  if (vA < 0.01) discard;
  gl_FragColor = vec4(uRainCol, vA * 0.33);
}`;

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 17.2;
    this.timeSpeed = 1 / 60;   // game hours per real second (1 day = 24 min)
    this.timeFrozen = false;
    this.night = 0;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3();
    this.weatherId = 'clear';
    this.w = { ...WEATHERS.clear };
    this.flash = 0;
    this.lightningT = 6;
    this.flashSeq = [];
    this.nextWeatherChange = 60 * 8;

    // working colors
    this.c = { zen: new THREE.Color(), hor: new THREE.Color(), light: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), cl: new THREE.Color(), cd: new THREE.Color(), glow: new THREE.Color() };

    // ---- lights ----
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 900;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;
    this.hemi = new THREE.HemisphereLight(0xaaccff, 0x554433, 0.7);
    scene.add(this.hemi);
    // sunlight bounced off the lit facades and pavement fills the shade warm (only while the sun is up)
    this.bounce = new THREE.AmbientLight(0xffd2a0, 0);
    scene.add(this.bounce);

    scene.fog = new THREE.FogExp2(0xb4cfef, 0.0006);

    // ---- sky ----
    this.clouds = new Clouds(renderer);
    const U = {
      tClouds: { value: this.clouds.texture }, uVol: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uSunGlow: { value: new THREE.Color() }, uSunDisk: { value: new THREE.Color() },
      uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() },
      uHorShade: { value: new THREE.Vector3() },
      uNight: { value: 0 }, uCloudCover: { value: 0.35 }, uTime: { value: 0 }, uFlash: { value: 0 }, uEnvPass: { value: 0 }, uDusk: { value: 0 },
    };
    this.skyU = U;
    const skyMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    const skyGeo = new THREE.SphereGeometry(5000, 48, 24);
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    // separate scene for the environment map (dimmer sun disk, no stars)
    const envMat = new THREE.ShaderMaterial({ uniforms: { ...U, uEnvPass: { value: 1 } }, vertexShader: SKY_VERT.replace('gl_Position = p.xyww;', 'gl_Position = p;'), fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(skyGeo, envMat));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
    this.envRT = null;
    this.envTimer = 0;
    this.envSun = new THREE.Vector3(9, 9, 9);
    this.envCloud = -1;

    // ---- rain ----
    this.buildRain(8000);
    this.update(0, true);
  }

  buildRain(n) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const off = new Float32Array(n * 3), rnd = new Float32Array(n);
    for (let i = 0; i < n; i++) { off[i * 3] = Math.random(); off[i * 3 + 1] = Math.random(); off[i * 3 + 2] = Math.random(); rnd[i] = Math.random(); }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 1));
    g.instanceCount = n;
    this.rainU = { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uAmount: { value: 0 }, uWindXZ: { value: new THREE.Vector2(2, 1) }, uRainCol: { value: new THREE.Color(0.6, 0.65, 0.75) } };
    const m = new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false });
    this.rain = new THREE.Mesh(g, m);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 5;
    this.scene.add(this.rain);
    this.rainMax = n;
  }

  setQuality(q) {
    if (q.shadow > 0) {
      this.sun.castShadow = true;
      if (this.sun.shadow.mapSize.x !== q.shadow) {
        this.sun.shadow.mapSize.set(q.shadow, q.shadow);
        if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
      }
    } else {
      this.sun.castShadow = false;
    }
    this.shadowRange = q.shadowRange || 80;
    const cam = this.sun.shadow.camera;
    cam.left = -this.shadowRange; cam.right = this.shadowRange; cam.top = this.shadowRange; cam.bottom = -this.shadowRange;
    cam.updateProjectionMatrix();
    this.clouds.setSize(q.clouds || 0);
    this.skyU.tClouds.value = this.clouds.texture;
    this.skyU.uVol.value = this.clouds.on ? 1 : 0;
    this.rainCount = q.rain;
    this.envSize = q.env;
    this.envTimer = 99;
  }

  setHour(h) { this.hour = ((h % 24) + 24) % 24; this.envTimer = 99; if (this.clouds) this.clouds.dirty = true; }
  setWeather(id, instant = false) {
    if (!WEATHERS[id]) return;
    this.weatherId = id;
    if (instant) { Object.assign(this.w, WEATHERS[id]); if (this.clouds) this.clouds.dirty = true; }
    this.nextWeatherChange = 60 * rand(6, 14);
  }
  get weatherName() { return WEATHERS[this.weatherId].name; }

  sample(h) {
    let i = 0;
    while (i < K.length - 2 && K[i + 1].h <= h) i++;
    const a = K[i], b = K[i + 1];
    const t = clamp((h - a.h) / (b.h - a.h), 0, 1);
    const c = this.c;
    c.zen.copy(a.zen).lerp(b.zen, t); c.hor.copy(a.hor).lerp(b.hor, t); c.light.copy(a.light).lerp(b.light, t);
    c.hs.copy(a.hs).lerp(b.hs, t); c.hg.copy(a.hg).lerp(b.hg, t); c.cl.copy(a.cl).lerp(b.cl, t); c.cd.copy(a.cd).lerp(b.cd, t);
    c.glow.copy(a.glow).lerp(b.glow, t);
    return { li: lerp(a.li, b.li, t), hi: lerp(a.hi, b.hi, t), exp: lerp(a.exp, b.exp, t), night: lerp(a.night, b.night, t) };
  }

  computeDirs(h) {
    const a = (h - 6.2) / 12.6 * Math.PI;
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.95, 0.32 * Math.sin(a) + 0.28).normalize();
    let hm = h < 12 ? h + 24 : h;
    const b = (hm - 18.6) / 11.4 * Math.PI;
    this.moonDir.set(-Math.cos(b) * 0.9, Math.sin(b) * 0.85, -0.35).normalize();
  }

  update(dt, force = false) {
    if (!this.timeFrozen) this.hour = (this.hour + dt * this.timeSpeed) % 24;
    // weather blend
    const tw = WEATHERS[this.weatherId];
    const k = force ? 1 : 1 - Math.exp(-dt * 0.25);
    for (const key of ['cloud', 'fog', 'sun', 'rain', 'wet', 'storm', 'dark']) this.w[key] += (tw[key] - this.w[key]) * k;
    if (G.mode === 'play' && !force) {
      this.nextWeatherChange -= dt;
      if (this.nextWeatherChange <= 0) {
        const r = Math.random();
        this.setWeather(r < 0.55 ? 'clear' : r < 0.75 ? 'cloudy' : r < 0.9 ? 'rain' : r < 0.96 ? 'storm' : 'fog');
      }
    }

    const s = this.sample(this.hour);
    this.computeDirs(this.hour);
    const w = this.w;
    const c = this.c;
    this.night = s.night;
    const sunUp = this.sunDir.y > -0.04;
    this.lightDir.copy(sunUp ? this.sunDir : this.moonDir);
    if (!sunUp && this.moonDir.y < 0.05) this.lightDir.set(0.3, 0.8, 0.2).normalize();

    // overcast desaturation / darkening
    const gray = (col, amt, mul) => { const l = col.r * 0.2126 + col.g * 0.7152 + col.b * 0.0722; col.lerp(new THREE.Color(l, l, l * 1.05), amt).multiplyScalar(mul); };
    const dk = w.dark;
    gray(c.zen, dk * 0.85, 1 - dk * 0.45);
    gray(c.hor, dk * 0.8, 1 - dk * 0.35);
    gray(c.cl, dk * 0.7, 1 - dk * 0.55);
    gray(c.cd, dk * 0.5, 1 - dk * 0.5);
    gray(c.hs, dk * 0.5, 1 - dk * 0.2);

    // lights
    const flash = this.flash;
    const li = s.li * (sunUp ? lerp(1, w.sun, 1) : lerp(1, 0.4, dk));
    this.sun.color.copy(c.light);
    this.sun.intensity = li + flash * 6;
    if (flash > 0) this.sun.color.lerp(new THREE.Color(0.8, 0.85, 1), Math.min(1, flash * 2));
    this.hemi.color.copy(c.hs);
    this.hemi.groundColor.copy(c.hg);
    this.hemi.intensity = s.hi * (1 - dk * 0.15) + flash * 1.5;
    // the sky probe lights the shade bluish: keep it lower by day so shaded streets stay neutral-warm
    this.scene.environmentIntensity = lerp(0.6, 0.55, s.night) * (1 - dk * 0.25);
    this.bounce.color.copy(c.light).lerp(new THREE.Color(1, 0.8, 0.6), 0.4);
    this.bounce.intensity = (sunUp ? 0.42 * smoothstep(-0.02, 0.25, this.sunDir.y) : 0) * (1 - dk * 0.7);
    // inside one of the oversea highway's tunnels the sky's fill light stays outside (world/highway.js tunnelK)
    const hw = G.world && G.world.highway;
    const tun = hw ? hw.tunnelK : 0;
    if (tun > 0) { this.hemi.intensity *= 1 - 0.85 * tun; this.scene.environmentIntensity *= 1 - 0.85 * tun; this.bounce.intensity *= 1 - tun; }

    // sky uniforms
    const U = this.skyU;
    U.uSunDir.value.copy(this.sunDir);
    U.uMoonDir.value.copy(this.moonDir);
    U.uZenith.value.copy(c.zen);
    U.uHorizon.value.copy(c.hor);
    U.uGround.value.copy(c.hor).multiplyScalar(0.35).lerp(new THREE.Color(0.05, 0.06, 0.07), 0.5);
    U.uSunGlow.value.copy(c.glow).multiplyScalar(1 - dk * 0.8);
    U.uSunDisk.value.copy(c.light).multiplyScalar(60);
    U.uCloudLit.value.copy(c.cl);
    U.uCloudDark.value.copy(c.cd);
    U.uNight.value = s.night * (1 - w.cloud * 0.7);
    U.uCloudCover.value = w.cloud;
    U.uTime.value = G.time;
    U.uFlash.value = flash;
    const elev = this.sunDir.y;
    U.uDusk.value = smoothstep(0.42, 0.05, elev) * smoothstep(-0.2, -0.02, elev);

    // fog
    const fog = this.scene.fog;
    fog.color.copy(c.hor);
    U.uFogCol.value.copy(c.hor);
    // (far out over the open sea the haze thins, so the town reads across the water: highway.js fogK)
    fog.density = 0.00062 * w.fog * (1 + s.night * 0.25) * (hw ? hw.fogK : 1);
    // aerial perspective: away from a low sun the haze turns toward the zenith's colour (violet-blue at dusk), a
    // little bluer away from the sun all day; nothing at night or under a closed sky
    {
      const low = smoothstep(0.75, 0.06, elev) * smoothstep(-0.16, 0.0, elev);
      const amt = (0.12 + 0.72 * low) * (1 - dk * 0.85);
      _tc.copy(c.zen).lerp(c.hor, 0.3).sub(c.hor).multiplyScalar(amt);
      ATMO.uFogShade.value.set(_tc.r, _tc.g, _tc.b);
      U.uHorShade.value.set(_tc.r, _tc.g, _tc.b).multiplyScalar(0.8);
    }
    ATMO.uFogSunDir.value.copy(this.sunDir);
    ATMO.uLightDir.value.copy(this.lightDir);
    ATMO.uFogSunColor.value.copy(U.uSunGlow.value).multiplyScalar(0.38 * smoothstep(-0.14, 0.04, elev));

    // shared material uniforms
    const nightF = clamp(s.night + dk * 0.25, 0, 1);
    ATMO.uNight.value = nightF;
    ATMO.uGlint.value = 0.12 + 0.28 * nightF; // vehicle sun / moon highlights (shaderlib softGlints)
    ATMO.uTime.value = G.time;
    ATMO.uSigTime.value = G.simTime;
    ATMO.uWet.value = w.wet;
    // cloud shadows drift with the wind while the sun is up (shaderlib cloudShade)
    ATMO.uCloudAmt.value = (w.cloud || 0) * smoothstep(0.0, 0.15, this.sunDir.y);
    ATMO.uCloudOff.value.x += dt * 0.006; ATMO.uCloudOff.value.y += dt * 0.0035;
    ATMO.uCloudCov.value = w.cloud || 0;
    this.cloudLight(c, s, nightF);
    ATMO.uLampI.value = 0.95 * smoothstep(0.18, 0.5, nightF);
    const hr = this.hour;
    ATMO.uLitRatio.value = hr > 17 || hr < 1 ? 0.42 : hr < 5 ? 0.16 : hr < 8 ? 0.3 : 0.25;
    this.exposure = s.exp;
    this.lampsOn = ATMO.uLampI.value > 0.3;

    // rain
    const rainAmt = w.rain;
    this.rain.visible = rainAmt > 0.02 && this.rainCount > 0;
    this.rain.geometry.instanceCount = Math.min(this.rainMax, this.rainCount || 0);
    this.rainU.uAmount.value = rainAmt;
    this.rainU.uT.value = G.time;
    this.rainU.uRainCol.value.copy(c.hs).multiplyScalar(0.6).addScalar(0.12);

    // lightning
    if (w.storm > 0.5 && !force) {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = rand(5, 14);
        this.flashSeq = [0.0, 0.08, 0.16, 0.3].map((t, i) => ({ t: t + rand(0, 0.05), v: i === 2 ? 0.25 : rand(0.6, 1.1) }));
        this.flashT = 0;
        const delay = rand(0.4, 2.5);
        setTimeout(() => G.audio && G.audio.thunder(), delay * 1000);
      }
    }
    if (this.flashSeq.length) {
      this.flashT += dt;
      let v = 0;
      for (const f of this.flashSeq) { const d = this.flashT - f.t; if (d > 0 && d < 0.12) v = Math.max(v, f.v * (1 - d / 0.12)); }
      this.flash = v;
      if (this.flashT > 0.6) { this.flashSeq = []; this.flash = 0; }
    }

    // environment map refresh
    this.envTimer += dt;
    const angle = this.envSun.angleTo(this.sunDir);
    if (force || this.envTimer > 25 || angle > 0.035 || Math.abs(this.envCloud - w.cloud) > 0.06) this.refreshEnv();
  }

  // the volumetric clouds' light (engine/clouds.js): the sun while it is up and just below the horizon (the cloud
  // bases stay lit pink a while after sunset), then the moon; colours from the time-of-day table
  cloudLight(c, s, nightF) {
    const CU = this.clouds.U, w = this.w, dk = w.dark || 0;
    const sy = this.sunDir.y;
    if (sy > -0.07) {
      CU.uLightDir.value.copy(this.sunDir);
      CU.uLit.value.copy(c.cl).multiplyScalar(1.05 * (0.25 + 0.75 * smoothstep(-0.07, 0.03, sy)) * (1 - dk * 0.35));
    } else {
      if (this.moonDir.y > 0.03) CU.uLightDir.value.copy(this.moonDir); else CU.uLightDir.value.set(0.3, 0.8, 0.2).normalize();
      CU.uLit.value.copy(c.cl).multiplyScalar(0.6);
    }
    CU.uAmbTop.value.copy(c.cd).multiplyScalar(0.72).add(_tc.copy(c.zen).multiplyScalar(0.32));
    CU.uAmbBot.value.copy(c.cd).multiplyScalar(0.5).add(_tc.copy(c.hg).multiplyScalar(0.22));
    CU.uHaze.value.copy(c.hor);
    CU.uGlow.value.setRGB(1.0, 0.5, 0.24).multiplyScalar(0.045 * smoothstep(0.3, 0.8, nightF) * (1 + dk * 0.8));
    CU.uCover.value = w.cloud || 0;
    CU.uBase.value = lerp(1150, 700, dk);
    CU.uThick.value = lerp(2300, 1700, dk);
    CU.uDens.value = lerp(0.045, 0.06, dk);
    CU.uHazeDist.value = 32000 / Math.max(0.5, w.fog || 1);
    CU.uTime.value = G.time;
  }

  refreshEnv() {
    this.envTimer = 0;
    this.envSun.copy(this.sunDir);
    this.envCloud = this.w.cloud;
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 12000, { size: this.envSize || 256 });
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  // Follow a focus point with the sun shadow camera, snapping to shadow texels to prevent shimmering.
  follow(camera, focus) {
    this.sky.position.copy(camera.position);
    this.clouds.update(camera.position);
    this.rainU.uCam.value.copy(camera.position);
    if (!this.sun.castShadow) return;
    const r = this.shadowRange;
    const dir = this.lightDir;
    const texel = (2 * r) / this.sun.shadow.mapSize.x;
    // light-space basis
    const fwd = dir.clone().negate();
    const up = Math.abs(fwd.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const upv = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const px = Math.round(focus.dot(right) / texel) * texel;
    const py = Math.round(focus.dot(upv) / texel) * texel;
    const pz = focus.dot(fwd);
    const snapped = right.multiplyScalar(px).add(upv.multiplyScalar(py)).add(fwd.clone().multiplyScalar(pz));
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(dir, 420);
    this.sun.target.updateMatrixWorld();
  }
}
