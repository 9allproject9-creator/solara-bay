// What the Oversea Highway (highway.js) looks like. Built in ~640 m chunks so the camera culls what it can't see:
//  - the deck: one strip per chunk, painted in its shader from (u, s): asphalt with polished wheel tracks, a yellow
//    edge line by the median, dashed lane lines (solid in the tunnel), a white edge line and a rumble strip on the
//    shoulder, expansion joints over the piers, parking bays at the viewpoint; at night the lamps' pools of light
//    (the same pattern every lit material reads from shaderlib hwLight); in the tunnel, sodium light instead of sky
//  - parapets with a steel rail and a cool light line along their outer face (the road's outline over the water at
//    night), the median barrier, the box girder underneath and twin-column piers down into the sea
//  - median lamp posts every ~50 m, their halos drawn as glow points so the whole loop shows as a string of lights
//  - the North Sky Bridge's two inverted-Y pylons, 156 m tall, washed with light, with 88 stay cables that glow blue
//  - the East Island Tunnel: a lit tube (sodium rows, jet fans, green exit signs) with concrete portals
//  - green overhead sign gantries, the Sunrise Viewpoint's walk with benches, binoculars and lamps
//  - two offshore wind farms with turning rotors and red lights blinking in step
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G } from '../core/state.js';
import { atmoMat, ATMO, GLSL_NOISE, GLSL_FOG_FN } from '../engine/shaderlib.js';
import { Acc, structMaterial } from './bridges.js';
import { mulberry32 } from '../core/math.js';
import { SEA_LEVEL } from './layout.js';
import { WALL, HALF } from './highway.js';

const GS = 4, CH = 80;   // route samples per geometry station (8 m), stations per chunk
const KO = '"IBM Plex Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
// linear albedo (the town bridges use #cfccc5 = 0.62): kept a shade darker so lamp-lit walls do not burn white at night
const CONC = [0.5, 0.49, 0.46], MEDC = [0.54, 0.53, 0.5], UNDER = [0.34, 0.33, 0.31], GIRD = [0.4, 0.39, 0.36];
const RAIL = [0.4, 0.43, 0.47], POLE = [0.34, 0.37, 0.4], DARK = [0.12, 0.13, 0.14], PYL = [0.64, 0.63, 0.6];
const FOOT = [0.36, 0.35, 0.33], CABLE = [0.7, 0.72, 0.75], STEEL = [0.56, 0.59, 0.63], WOOD = [0.5, 0.34, 0.2];
const EDGE_G = [0.32, 0.62, 1.0, 0], LAMP_G = [1.5, 1.08, 0.66, 0], NOG = [0, 0, 0, 0];
const g4 = (c, k) => [c[0] * k, c[1] * k, c[2] * k, 0];

// ---------- glow points: lamp halos, aviation lights, car lights (sized in metres, never under ~1.6 px) ----------
const GLOW_U = { uScale: { value: 800 } };
let _glowMat = null;
function glowMaterial() {
  if (_glowMat) return _glowMat;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]);
  uniforms.uScale = GLOW_U.uScale;
  const m = new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aCol; attribute float aSize; attribute float aMode; attribute float aPhase;
      uniform float uScale; uniform float uLampI; uniform float uNight; uniform float uTime;
      varying vec3 vC; varying float vI; varying vec3 vWP;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * wp;
        float d = max(-mv.z, 0.5);
        // 0 street lamp, 1 blinking aviation light, 2 reflector / always at night, 3 car light
        float on = aMode < 0.5 ? smoothstep(0.0, 0.6, uLampI) : aMode < 1.5 ? step(0.55, fract(uTime * 0.5 + aPhase)) * (0.35 + 0.65 * uNight)
          : aMode < 2.5 ? smoothstep(0.1, 0.5, uNight) : smoothstep(0.12, 0.4, uNight);
        float px = aSize * uScale / d;
        gl_PointSize = clamp(px, 1.6, 46.0);
        // (a light smaller than its point gets dimmer instead, so the total falls off with distance)
        vI = on * min(1.0, px / 1.6 + 0.2) * (aMode < 0.5 ? smoothstep(10.0, 34.0, d) : 1.0);
        vC = aCol; vWP = wp.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vI; varying vec3 vWP;
      ${GLSL_FOG_FN}
      void main(){
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(c, c);
        if (r2 > 1.0 || vI < 0.002) discard;
        float a = exp(-r2 * 5.0) + 0.35 * exp(-r2 * 1.6) * (1.0 - r2);
        float f = fogFactorAt(vWP);
        gl_FragColor = vec4(vC * a * vI * (1.0 - f * 0.9), 1.0);
      }`,
  });
  m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; sh.uniforms.uScale = GLOW_U.uScale; };
  _glowMat = m;
  return m;
}

export class GlowPoints {
  constructor(scene, cap) {
    this.cap = cap; this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap); this.mode = new Float32Array(cap); this.phase = new Float32Array(cap);
    const at = (a, k) => { const b = new THREE.BufferAttribute(a, k); b.setUsage(THREE.DynamicDrawUsage); return b; };
    g.setAttribute('position', at(this.pos, 3)); g.setAttribute('aCol', at(this.col, 3));
    g.setAttribute('aSize', at(this.size, 1)); g.setAttribute('aMode', at(this.mode, 1)); g.setAttribute('aPhase', at(this.phase, 1));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.points = new THREE.Points(g, glowMaterial());
    this.points.frustumCulled = false;
    this.points.matrixAutoUpdate = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
  }
  set(i, x, y, z, c, size, mode, phase = 0) {
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
    this.size[i] = size; this.mode[i] = mode; this.phase[i] = phase;
  }
  add(x, y, z, c, size, mode, phase = 0) { if (this.n >= this.cap) return -1; this.set(this.n, x, y, z, c, size, mode, phase); return this.n++; }
  commit(n = this.n) {
    this.n = n;
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'aCol', 'aSize', 'aMode', 'aPhase']) { const a = this.geo.attributes[k]; a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); }
  }
}
export function glowScale() {
  const cam = G.camera, h = (G.renderer && G.renderer.size && G.renderer.size.y) || window.innerHeight;
  GLOW_U.uScale.value = h / (2 * Math.tan((cam.fov * Math.PI / 180) / 2));
}

// ---------- the deck's material ----------
function deckMaterial(hw) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.0 });
  const B = hw.bay, f = (v) => v.toFixed(2);
  return atmoMat(m, 'hwdeck', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aHw;\nattribute float aTun;\nattribute float aKind;\nvarying vec2 vHw;\nvarying float vTun;\nvarying float vKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHw = aHw; vTun = aTun; vKind = aKind;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vHw; varying float vTun; varying float vKind;
        uniform float uLampI; uniform vec3 uLampColor; uniform float uHwLS;
        ${GLSL_NOISE}
        float hwLampT(vec2 d, float hh){ float r2 = dot(d, d) + hh * hh; return 2.2 / (1.0 + r2 * 0.055) + exp(-dot(d, d) * 0.034) * 1.5; }
        float hwLine(float x, float hw, float aa){ return 1.0 - smoothstep(hw - aa, hw + aa, abs(x)); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float hu = vHw.x, hs = vHw.y, au = abs(hu);
        float aaU = max(fwidth(hu), 0.003) * 1.1, aaS = max(fwidth(hs), 0.003) * 1.1;
        float n1 = vnoise(vec2(hu * 1.3, hs * 0.6)), n2 = vnoise(vec2(hu * 8.0, hs * 5.0)), n3 = vnoise(vec2(hu * 0.25, hs * 0.05));
        vec3 col = vec3(0.112, 0.115, 0.122) * (0.8 + 0.22 * n1 + 0.1 * n2 + 0.16 * n3);
        float inLanes = step(1.55, au) * step(au, 12.2);
        float lc = mod(au - 1.4, 3.6) - 1.8;   // across a lane, 0 at its centre
        col *= 1.0 - 0.13 * (1.0 - smoothstep(0.2, 0.55, abs(abs(lc) - 0.85))) * inLanes;   // polished wheel tracks
        col *= 1.0 - 0.07 * (1.0 - smoothstep(0.0, 0.5, abs(lc))) * inLanes * (0.5 + n2);     // oil down the middle
        col *= mix(1.0, 1.07, step(12.4, au));                                                  // the shoulder
        float bay = step(0.5, vKind);
        col *= mix(1.0, 1.18, bay);
        // markings (worn a little)
        float wear = 0.78 + 0.22 * n2;
        float dash = mix(step(fract(hs / (uHwLS * 0.4)), 0.4), 1.0, step(0.5, vTun));
        float inBay = step(${f(B.s0 + 18)}, hs) * step(hs, ${f(B.s1 - 18)}) * step(0.0, hu);
        float edge = hwLine(au - 12.28, 0.075, aaU) * mix(1.0, step(fract(hs / 6.0), 0.5), inBay);
        float wht = edge + (hwLine(au - 5.0, 0.075, aaU) + hwLine(au - 8.6, 0.075, aaU)) * dash;
        float yel = hwLine(au - 1.48, 0.075, aaU);
        // the viewpoint's parking bays: 3 m stalls, their front line
        float sm = hs - ${f(B.p0)};
        float stall = (hwLine(sm - floor(sm / 3.0 + 0.5) * 3.0, 0.06, aaS) * step(25.3, hu) * step(hu, 31.3) + hwLine(hu - 25.3, 0.07, aaU) * step(0.0, sm) * step(sm, ${f(B.p1 - B.p0)})) * step(0.0, sm) * step(sm, ${f(B.p1 - B.p0)});
        wht = clamp(wht * (1.0 - bay) + stall * bay, 0.0, 1.0);
        yel *= 1.0 - bay;
        col = mix(col, vec3(0.86, 0.64, 0.1), yel * wear * 0.95);
        col = mix(col, vec3(0.9, 0.9, 0.87), wht * wear * 0.92);
        // rumble strip, expansion joints over the piers
        col *= 1.0 - 0.28 * step(12.55, au) * step(au, 12.95) * step(0.5, fract(hs * 2.5)) * (1.0 - bay);
        col *= 1.0 - 0.45 * hwLine(mod(hs + 20.0, 40.0) - 20.0, 0.05, aaS) * (1.0 - vTun);
        diffuseColor.rgb = col;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float sl = hs - floor(hs / uHwLS + 0.5) * uHwLS, sl2 = sl - sign(sl) * uHwLS;
          float l = hwLampT(vec2(sl, hu - 6.0), 12.0) + hwLampT(vec2(sl, hu + 6.0), 12.0) + hwLampT(vec2(sl2, hu - 6.0), 12.0) + hwLampT(vec2(sl2, hu + 6.0), 12.0);
          // the viewpoint's own lamps along its walk
          float bl = 0.0;
          for (int i = 0; i < 4; i++) bl += hwLampT(vec2(hs - (${f(B.c)} + (float(i) - 1.5) * 32.0), hu - 32.0), 6.5);
          l += bl * bay;
          totalEmissiveRadiance += diffuseColor.rgb * uLampColor * l * uLampI * 1.15 * (1.0 - vTun);
        }`)
      .replace('#include <opaque_fragment>', `
        if (vTun > 0.001) {
          float k = 0.5 + 0.5 * cos(6.2831853 * hs / 4.0);
          vec3 tl = vec3(1.0, 0.56, 0.24) * (0.62 + 0.4 * k * k) * (1.0 - 0.3 * smoothstep(9.0, 15.0, au));
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * tl * 1.7, vTun);
        }
        #include <opaque_fragment>`);
  });
}

// ---------- the sign atlas ----------
const SW = 512, SH = 192, SCOLS = 2, SROWS = 8;
function signAtlas(hw) {
  const R = hw.route, t = hw.tunnels[0];
  const km = (d) => `${(Math.round(d / 100) / 10).toFixed(1)} km`;
  const tl = t ? `L = ${Math.round(t.s1 - t.s0).toLocaleString('en-US')} m` : '';
  const G1 = hw.gantries;
  const S = [
    { t: '선라이즈 뷰포인트', e: 'SUNRISE VIEWPOINT', d: km(hw.bay.c - G1[0].s), arrow: 'ur' },
    { t: '솔라라 오버시 하이웨이', e: 'SOLARA OVERSEA HWY', d: `순환 ${km(R.L)}`, shield: true },
    { t: '노스 스카이 브리지', e: 'NORTH SKY BRIDGE', d: km(hw.pylons[0] - G1[1].s) },
    { t: '웨스트 코즈웨이', e: 'WEST CAUSEWAY · 바다 위 직선', d: '' },
    { t: '솔라라 시내 전경', e: 'CITY VIEW · LUNA ISLAND', d: '', arrow: 'r' },
    { t: '강풍 주의', e: 'CROSSWIND · 다리 위 감속', d: '', warn: true },
    { t: '이스트 아일랜드 터널', e: `EAST ISLAND TUNNEL · ${tl}`, d: t ? km(t.s0 - G1[3].s) : '' },
    { t: '노스 스카이 브리지', e: 'NORTH SKY BRIDGE', d: km(G1[3].s - hw.pylons[1]) },
    { t: '사우스 오버시', e: 'SOUTH OVERSEA · PALM COVE', d: '' },
    { t: '이스트 아일랜드 터널', e: `EAST ISLAND TUNNEL · ${tl}`, d: t ? km(G1[4].s - t.s1) : '' },
    { t: '속도 제한 없음', e: 'NO SPEED LIMIT · 안전거리 확보', d: '', blue: true },
    { t: '웨스트 코즈웨이', e: 'SUNRISE VIEWPOINT', d: km(R.L - G1[6].s + hw.bay.c) },
    { t: '팜 코브 · 솔라라 시내', e: 'PALM COVE · CITY VIEW', d: '', arrow: 'l' },
    { t: '선라이즈 뷰포인트', e: 'SUNRISE VIEWPOINT · SOLARA BAY', d: '', stone: true },
    { t: '이스트 아일랜드 터널', e: `EAST ISLAND TUNNEL  ${tl}`, d: '', plate: true },
    { t: '솔라라 오버시 하이웨이', e: 'WELCOME · 즐거운 드라이브', d: '', shield: true },
  ];
  const c = document.createElement('canvas');
  c.width = SW * SCOLS; c.height = SH * SROWS;
  const g = c.getContext('2d');
  S.forEach((sg, i) => {
    const x0 = (i % SCOLS) * SW, y0 = Math.floor(i / SCOLS) * SH;
    g.save(); g.translate(x0, y0);
    const bg = sg.stone ? '#2a2724' : sg.plate ? '#1d2329' : sg.warn ? '#e9b521' : sg.blue ? '#1d4fa0' : '#0b6a3c';
    const fg = sg.stone ? '#f1d08a' : sg.warn ? '#1a1a1a' : '#ffffff';
    g.fillStyle = bg; g.fillRect(0, 0, SW, SH);
    g.strokeStyle = fg; g.lineWidth = 5; g.beginPath(); g.roundRect(9, 9, SW - 18, SH - 18, 14); g.stroke();
    let lx = 34;
    if (sg.shield) {
      // route shield: blue with a red cap, the route number
      g.save(); g.translate(40, 34);
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, 0); g.lineTo(88, 0); g.lineTo(88, 70); g.quadraticCurveTo(88, 116, 44, 126); g.quadraticCurveTo(0, 116, 0, 70); g.closePath(); g.fill();
      g.fillStyle = '#1e4fa8'; g.beginPath(); g.moveTo(6, 30); g.lineTo(82, 30); g.lineTo(82, 70); g.quadraticCurveTo(82, 110, 44, 119); g.quadraticCurveTo(6, 110, 6, 70); g.closePath(); g.fill();
      g.fillStyle = '#d33a2c'; g.fillRect(6, 6, 76, 22);
      g.fillStyle = '#ffffff'; g.font = `800 52px ${KO}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', 44, 74);
      g.font = `700 13px ${KO}`; g.fillText('OVERSEA', 44, 17);
      g.restore();
      lx = 150;
    }
    g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tw = SW - lx - (sg.d ? 150 : 40) - (sg.arrow ? 60 : 0);
    let fs = 60; g.font = `800 ${fs}px ${KO}`;
    while (g.measureText(sg.t).width > tw && fs > 30) { fs -= 2; g.font = `800 ${fs}px ${KO}`; }
    g.fillText(sg.t, lx, sg.e ? 100 : 118);
    if (sg.e) {
      let es = 27; g.font = `600 ${es}px ${KO}`;
      while (g.measureText(sg.e).width > SW - lx - 40 && es > 15) { es -= 1; g.font = `600 ${es}px ${KO}`; }
      g.globalAlpha = 0.92; g.fillText(sg.e, lx, 150); g.globalAlpha = 1;
    }
    if (sg.d) { g.font = `800 40px ${KO}`; g.textAlign = 'right'; g.fillText(sg.d, SW - 34 - (sg.arrow ? 60 : 0), 100); }
    if (sg.arrow) {
      g.save(); g.translate(SW - 62, 82);
      g.rotate(sg.arrow === 'r' ? 0 : sg.arrow === 'l' ? Math.PI : -Math.PI / 4);
      g.fillStyle = fg; g.beginPath(); g.moveTo(-28, -9); g.lineTo(6, -9); g.lineTo(6, -24); g.lineTo(32, 0); g.lineTo(6, 24); g.lineTo(6, 9); g.lineTo(-28, 9); g.closePath(); g.fill();
      g.restore();
    }
    g.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
function signMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.0 });
  return atmoMat(m, 'hwsign', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.75 * smoothstep(0.1, 0.6, uNight);');
  });
}

// ---------- building ----------
export function buildHighway(hw, scene, seats) {
  const R = hw.route, N = R.N, ds = R.ds, L = R.L, NS = N / GS;
  const fr = {};
  // frame at sample k / at s
  const F = (k, o = fr) => { k = ((k % N) + N) % N; o.x = R.X[k]; o.z = R.Z[k]; o.y = R.Y[k]; o.tx = R.TX[k]; o.tz = R.TZ[k]; o.nx = -o.tz; o.nz = o.tx; return o; };
  const FS = (s, o = {}) => { R.at(s, o); o.nx = -o.tz; o.nz = o.tx; return o; };
  // world point on frame f: across u, height y (absolute), along a
  const W = (f, u, y, a = 0) => [f.x + f.nx * u + f.tx * a, y, f.z + f.nz * u + f.tz * a];
  // an oriented box on frame f
  const obox = (A, f, u0, u1, y0, y1, a0, a1, col, gl = NOG) => {
    const p = (u, y, a) => W(f, u, y, a);
    const n = [f.nx, 0, f.nz], t = [f.tx, 0, f.tz];
    A.quad(p(u0, y1, a0), p(u1, y1, a0), p(u1, y1, a1), p(u0, y1, a1), [0, 1, 0], col, gl);
    A.quad(p(u0, y0, a0), p(u1, y0, a0), p(u1, y0, a1), p(u0, y0, a1), [0, -1, 0], col, gl);
    A.quad(p(u1, y0, a0), p(u1, y1, a0), p(u1, y1, a1), p(u1, y0, a1), n, col, gl);
    A.quad(p(u0, y0, a0), p(u0, y1, a0), p(u0, y1, a1), p(u0, y0, a1), [-n[0], 0, -n[2]], col, gl);
    A.quad(p(u0, y0, a1), p(u1, y0, a1), p(u1, y1, a1), p(u0, y1, a1), t, col, gl);
    A.quad(p(u0, y0, a0), p(u1, y0, a0), p(u1, y1, a0), p(u0, y1, a0), [-t[0], 0, -t[2]], col, gl);
  };
  // a slanted prism from bottom centre B to top centre T (half sizes along t and n at each end)
  const slab = (A, f, B, T, hb, ht, col, gb = NOG, gt = NOG) => {
    const c = (P, h, sa, su) => [P[0] + f.tx * h[0] * sa + f.nx * h[1] * su, P[1], P[2] + f.tz * h[0] * sa + f.nz * h[1] * su];
    const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const Bc = sg.map(([a, u]) => c(B, hb, a, u)), Tc = sg.map(([a, u]) => c(T, ht, a, u));
    const mx = (B[0] + T[0]) / 2, mz = (B[2] + T[2]) / 2;
    for (let i = 0; i < 4; i++) {
      const i2 = (i + 1) % 4;
      const hx = (Bc[i][0] + Bc[i2][0] + Tc[i][0] + Tc[i2][0]) / 4 - mx, hz = (Bc[i][2] + Bc[i2][2] + Tc[i][2] + Tc[i2][2]) / 4 - mz;
      A.quad(Bc[i], Bc[i2], Tc[i2], Tc[i], [hx, 0, hz], col, null, [gb, gb, gt, gt]);
    }
    A.quad(Tc[0], Tc[1], Tc[2], Tc[3], [0, 1, 0], col, gt);
  };

  const meshes = [];
  const deckMat = deckMaterial(hw), sMat = structMaterial();
  const tunMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const glow = new GlowPoints(scene, 5200);
  const nChunks = Math.ceil(NS / CH);
  const accs = [], tAccs = [];
  for (let c = 0; c < nChunks; c++) { accs.push(new Acc()); tAccs.push(new Acc()); }
  const chunkOfS = (s) => Math.min(nChunks - 1, Math.floor(R.wrap(s) / (GS * ds) / CH));
  const stationS = (j) => j * GS * ds;
  const tunAt = (s) => hw.inTunnel(R.wrap(s));
  const deep = (j) => { const jj = ((j % NS) + NS) % NS; return !!tunAt(stationS(jj)) && hw.full[jj] === 1; };
  const fa = {}, fb = {};

  // ---- deck strips ----
  for (let c = 0; c < nChunks; c++) {
    const j0 = c * CH, j1 = Math.min(NS, (c + 1) * CH);
    const pos = [], nrm = [], hwA = [], tun = [], kind = [], idx = [];
    const vert = (f, u, s, t, kd) => { pos.push(f.x + f.nx * u, f.y, f.z + f.nz * u); nrm.push(0, 1, 0); hwA.push(u, s); tun.push(t); kind.push(kd); return pos.length / 3 - 1; };
    let prev = null, prevB = null;
    for (let j = j0; j <= j1; j++) {
      const s = stationS(j), f = F(j * GS, fa);
      const t = tunAt(s) ? 1 : 0;
      const a = vert(f, -HALF, s, t, 0), b = vert(f, HALF, s, t, 0);
      if (prev) idx.push(prev[0], prev[1], a, prev[1], b, a);
      prev = [a, b];
      // the viewpoint's bay, out to its railing
      const bw = hw.wallAt(R.wrap(s), 1);
      if (bw > WALL + 0.01 || (prevB && j > j0)) {
        const out = Math.max(HALF, bw + 0.56);
        const a2 = vert(f, HALF, s, 0, 1), b2 = vert(f, out, s, 0, 1);
        if (prevB) idx.push(prevB[0], prevB[1], a2, prevB[1], b2, a2);
        prevB = bw > WALL + 0.01 ? [a2, b2] : null;
      } else prevB = null;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('aHw', new THREE.Float32BufferAttribute(hwA, 2));
    g.setAttribute('aTun', new THREE.Float32BufferAttribute(tun, 1));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, deckMat);
    m.receiveShadow = true; m.matrixAutoUpdate = false;
    scene.add(m); meshes.push(m);
  }

  // ---- tunnel profile (u, y): curb, wall, arch ----
  const TP = [[-14.8, 0], [-14.8, 0.32], [-15.6, 0.32], [-15.6, 3.3], [-15.6, 3.75], [-15.6, 5.4]];
  for (let i = 1; i < 12; i++) { const th = Math.PI - (i / 12) * Math.PI; TP.push([15.6 * Math.cos(th), 5.4 + 4.3 * Math.sin(th)]); }
  TP.push([15.6, 5.4], [15.6, 3.75], [15.6, 3.3], [15.6, 0.32], [14.8, 0.32], [14.8, 0]);
  const SODIUM = [1.0, 0.6, 0.3];
  const tunCol = (u0, y0, u1, y1) => {
    const y = (y0 + y1) / 2, au = Math.abs((u0 + u1) / 2);
    let alb = y < 0.4 && au < 15.5 ? [0.62, 0.6, 0.56] : y < 3.4 ? [0.86, 0.84, 0.78] : y < 3.8 ? [0.12, 0.42, 0.28] : y < 5.5 ? [0.34, 0.35, 0.37] : [0.24, 0.25, 0.27];
    const lit = 0.5 + 0.55 * Math.min(1, Math.max(0, (y - 2) / 6.5));
    return [alb[0] * SODIUM[0] * lit * 1.25, alb[1] * SODIUM[1] * lit * 1.25, alb[2] * SODIUM[2] * lit * 1.25];
  };

  // ---- per segment: parapets, girder, median; tunnel tube ----
  for (let j = 0; j < NS; j++) {
    const c = Math.floor(j / CH), A = accs[c];
    const sa = stationS(j), sb = stationS(j + 1);
    const f0 = F(j * GS, fa), f1 = F((j + 1) * GS, fb);
    const ta = tunAt(sa), tb = tunAt(Math.min(sb, L - 0.01));
    const P0 = (u, y) => W(f0, u, f0.y + y), P1 = (u, y) => W(f1, u, f1.y + y);
    const side = (f, s, u) => [s * f.nx * u, 0, s * f.nz * u];
    // median barrier (everywhere)
    const MP = [[-0.42, 0], [-0.24, 0.26], [-0.14, 0.86], [0.14, 0.86], [0.24, 0.26], [0.42, 0]];
    for (let i = 0; i < MP.length - 1; i++) {
      const [u0, y0] = MP[i], [u1, y1] = MP[i + 1];
      A.quad(P0(u0, y0), P0(u1, y1), P1(u1, y1), P1(u0, y0), [-(y1 - y0) * f0.nx, (u1 - u0), -(y1 - y0) * f0.nz], MEDC);
    }
    if (!ta && !tb) {
      for (const sg of [-1, 1]) {
        const wa = hw.wallAt(R.wrap(sa), sg), wb = hw.wallAt(R.wrap(Math.min(sb, L - 0.01)), sg);
        const ib = [P0(sg * wa, 0), P1(sg * wb, 0)], it = [P0(sg * (wa + 0.14), 0.8), P1(sg * (wb + 0.14), 0.8)];
        const ot = [P0(sg * (wa + 0.56), 0.8), P1(sg * (wb + 0.56), 0.8)], ob = [P0(sg * (wa + 0.56), -0.62), P1(sg * (wb + 0.56), -0.62)];
        const inn = side(f0, -sg, 1), out = side(f0, sg, 1);
        A.quad(ib[0], ib[1], it[1], it[0], [inn[0], 0.2, inn[2]], CONC);
        A.quad(it[0], it[1], ot[1], ot[0], [0, 1, 0], CONC);
        A.quad(ot[0], ot[1], ob[1], ob[0], out, CONC);
        // the light line along the outer face
        A.quad(P0(sg * (wa + 0.575), -0.3), P1(sg * (wb + 0.575), -0.3), P1(sg * (wb + 0.575), -0.12), P0(sg * (wa + 0.575), -0.12), out, DARK, EDGE_G);
        // steel rail on posts
        A.quad(P0(sg * (wa + 0.24), 1.18), P1(sg * (wb + 0.24), 1.18), P1(sg * (wb + 0.42), 1.18), P0(sg * (wa + 0.42), 1.18), [0, 1, 0], RAIL);
        A.quad(P0(sg * (wa + 0.24), 1.04), P1(sg * (wb + 0.24), 1.04), P1(sg * (wb + 0.24), 1.18), P0(sg * (wa + 0.24), 1.18), [inn[0], 0, inn[2]], RAIL);
        A.quad(P0(sg * (wa + 0.42), 1.04), P1(sg * (wb + 0.42), 1.04), P1(sg * (wb + 0.42), 1.18), P0(sg * (wa + 0.42), 1.18), out, RAIL);
        if (j % 2 === 0) obox(A, f0, sg * (wa + 0.28) - 0.05, sg * (wa + 0.28) + 0.05, f0.y + 0.8, f0.y + 1.06, -0.05, 0.05, RAIL);
        // slab underside, girder web
        A.quad(ob[0], ob[1], P1(sg * 9.6, -0.62), P0(sg * 9.6, -0.62), [0, -1, 0], UNDER);
        A.quad(P0(sg * 9.6, -0.62), P1(sg * 9.6, -0.62), P1(sg * 7.4, -2.9), P0(sg * 7.4, -2.9), [sg * f0.nx * 0.8, -0.6, sg * f0.nz * 0.8], GIRD);
      }
      A.quad(P0(-7.4, -2.9), P0(7.4, -2.9), P1(7.4, -2.9), P1(-7.4, -2.9), [0, -1, 0], UNDER);
    } else {
      // ---- the tunnel: the tube inside (unlit, sodium-lit colours baked in), an outer shell where it's in the open ----
      const T = tAccs[c];
      for (let i = 0; i < TP.length - 1; i++) {
        const [u0, y0] = TP[i], [u1, y1] = TP[i + 1];
        const um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
        T.quad(P0(u0, y0), P0(u1, y1), P1(u1, y1), P1(u0, y0), [-um * f0.nx, 5 - ym, -um * f0.nz], tunCol(u0, y0, u1, y1));
      }
      // ceiling sodium rows every 4 m, jet fans every ~160 m, green exit signs every ~200 m
      for (let a = 0; a < GS * ds - 0.01; a += 4) for (const sg of [-1, 1]) obox(T, f0, sg * 10.4 - 0.22, sg * 10.4 + 0.22, f0.y + 8.36, f0.y + 8.56, a - 0.7, a + 0.7, [2.6, 1.45, 0.62]);
      if (j % 20 === 0) for (const sg of [-1, 1]) obox(T, f0, sg * 3.6 - 0.9, sg * 3.6 + 0.9, f0.y + 7.3, f0.y + 8.3, -2.2, 2.2, [0.22, 0.15, 0.09]);
      if (j % 25 === 12) for (const sg of [-1, 1]) obox(T, f0, sg * 15.45 - 0.08, sg * 15.45 + 0.08, f0.y + 2.25, f0.y + 2.8, -0.6, 0.6, [0.25, 2.3, 0.85]);
      if (!deep(j) || !deep(j + 1)) {
        // outer shell + underside
        const OP = [[-16.4, -0.62], [-16.4, 5.4]];
        for (let i = 1; i < 12; i++) { const th = Math.PI - (i / 12) * Math.PI; OP.push([16.4 * Math.cos(th), 5.4 + 5.1 * Math.sin(th)]); }
        OP.push([16.4, 5.4], [16.4, -0.62]);
        for (let i = 0; i < OP.length - 1; i++) {
          const [u0, y0] = OP[i], [u1, y1] = OP[i + 1];
          const um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
          A.quad(P0(u0, y0), P0(u1, y1), P1(u1, y1), P1(u0, y0), [um * f0.nx, ym - 4, um * f0.nz], CONC);
        }
        A.quad(P0(-16.4, -0.62), P0(16.4, -0.62), P1(16.4, -0.62), P1(-16.4, -0.62), [0, -1, 0], UNDER);
      }
    }
  }

  // ---- tunnel portals ----
  const signQ = [];   // sign panels: [corners BL, BR, TR, TL], normal, atlas index
  const panel = (f, cu, y0, w, h, a, faceSign, idx) => {
    // facing -t (faceSign -1: seen by traffic heading +s) or +t; the viewer's right is +n when facing -t
    const l = faceSign < 0 ? cu - w / 2 : cu + w / 2, r = faceSign < 0 ? cu + w / 2 : cu - w / 2;
    signQ.push({ p: [W(f, l, y0, a), W(f, r, y0, a), W(f, r, y0 + h, a), W(f, l, y0 + h, a)], n: [f.tx * faceSign, 0, f.tz * faceSign], i: idx });
  };
  for (const t of hw.tunnels) {
    for (const [s, dir] of [[t.s0, -1], [t.s1, 1]]) {
      const f = FS(s), A = accs[chunkOfS(s)], y = f.y;
      const inner = TP.slice(2, TP.length - 2).map(([u, yy]) => [u * 1.0, yy]);
      inner.unshift([-15.6, 0]); inner.push([15.6, 0]);
      const U = 25, YT = 17.5, YB = -1.5;
      const a = dir * 1.0;   // the face stands 1 m out from the tube's mouth
      const P = (u, yy, aa = a) => W(f, u, y + yy, aa);
      const nOut = [f.tx * dir, 0, f.tz * dir];
      // the headwall: a rectangle with the tube's outline cut out of it
      const shape = new THREE.Shape([new THREE.Vector2(-U, YB), new THREE.Vector2(U, YB), new THREE.Vector2(U, YT), new THREE.Vector2(-U, YT)]);
      shape.holes.push(new THREE.Path(inner.map(([u, yy]) => new THREE.Vector2(u, yy))));
      const sgeo = new THREE.ShapeGeometry(shape), sp = sgeo.attributes.position, si = sgeo.index;
      for (let i = 0; i < si.count; i += 3) {
        const v = [si.getX(i), si.getX(i + 1), si.getX(i + 2)].map((k) => P(sp.getX(k), sp.getY(k)));
        A.quad(v[0], v[1], v[2], v[2], nOut, CONC);
      }
      sgeo.dispose();
      for (let i = 0; i < inner.length - 1; i++) {
        const p0 = inner[i], p1 = inner[i + 1];
        // the reveal back to the tube
        const um = (p0[0] + p1[0]) / 2, ym = (p0[1] + p1[1]) / 2;
        A.quad(P(p0[0], p0[1]), P(p1[0], p1[1]), P(p1[0], p1[1], 0), P(p0[0], p0[1], 0), [-um * f.nx, 5 - ym, -um * f.nz], [0.6, 0.59, 0.56]);
      }
      // cap and sides (3 m deep, into the hill)
      A.quad(P(-U, YT), P(U, YT), P(U, YT, -dir * 3), P(-U, YT, -dir * 3), [0, 1, 0], CONC);
      for (const sg of [-1, 1]) A.quad(P(sg * U, YB), P(sg * U, YT), P(sg * U, YT, -dir * 3), P(sg * U, YB, -dir * 3), [sg * f.nx, 0, sg * f.nz], CONC);
      // a cornice line and the name plate
      obox(A, f, -U - 0.3, U + 0.3, y + YT - 1.2, y + YT, dir > 0 ? a : a - 0.6, dir > 0 ? a + 0.6 : a, [0.7, 0.69, 0.66]);
      panel(f, 0, y + 11.6, 15, 2.6, a + dir * 0.05, dir, 14);
      // portal lights either side of the plate
      for (const sg of [-1, 1]) { const p = P(sg * 9.2, 12.9, a + dir * 0.2); glow.add(p[0], p[1], p[2], [1.0, 0.75, 0.45], 1.6, 2); }
    }
  }

  // ---- piers ----
  const p0s = hw.pylons[0], p1s = hw.pylons[1];
  for (let j = 0; j < NS; j += 5) {
    const s = stationS(j);
    if (tunAt(s) || hw.inTunnel(s, 30)) continue;
    if (s > p0s - 30 && s < p1s + 30) continue;
    const f = F(j * GS, fa), A = accs[Math.floor(j / CH)];
    const top = f.y - 2.9 - 1.4, big = f.y > 22, r = big ? 1.45 : 1.0, uo = big ? 5.6 : 5.0;
    for (const sg of [-1, 1]) A.cyl(f.x + f.nx * sg * uo, f.z + f.nz * sg * uo, r, SEA_LEVEL - 6, top + 0.2, FOOT, NOG, NOG, 10);
    obox(A, f, -8.8, 8.8, top, top + 1.4, -1.0, 1.0, GIRD);
    // under the viewpoint's bay
    if (hw.wallAt(R.wrap(s), 1) > WALL + 6) {
      A.cyl(f.x + f.nx * 27, f.z + f.nz * 27, 0.9, SEA_LEVEL - 6, f.y - 1.6, FOOT, NOG, NOG, 10);
      obox(A, f, 9.6, 34, f.y - 1.8, f.y - 0.62, -0.8, 0.8, GIRD);
    }
  }

  // ---- lamps on the median ----
  const NL = Math.round(L / hw.LS);
  for (let m = 0; m < NL; m++) {
    const s = m * hw.LS;
    if (!hw.lampOK(s)) continue;
    const f = FS(s), A = accs[chunkOfS(s)], y = f.y;
    A.cyl(f.x, f.z, 0.2, y + 0.86, y + 12.3, POLE, NOG, NOG, 8);
    for (const sg of [-1, 1]) {
      A.tube([f.x, y + 11.85, f.z], [f.x + f.nx * sg * 6.2, y + 12.45, f.z + f.nz * sg * 6.2], 0.16, POLE);
      obox(A, f, sg * 6.1 - 0.6, sg * 6.1 + 0.6, y + 12.22, y + 12.48, -0.28, 0.28, DARK, LAMP_G);
      const p = W(f, sg * 6.1, y + 12.1);
      glow.add(p[0], p[1], p[2], [1.0, 0.7, 0.4], 2.4, 0);
    }
  }
  // reflectors on the parapets and the median, every 24 m
  for (let s = 0; s < L; s += 24) {
    if (tunAt(s)) continue;
    const f = FS(s);
    for (const sg of [-1, 1]) { const w = hw.wallAt(s, sg), p = W(f, sg * (w + 0.02), f.y + 0.6); glow.add(p[0], p[1], p[2], [1.0, 0.6, 0.18], 0.32, 2); }
    const p = W(f, 0, f.y + 0.7); glow.add(p[0], p[1], p[2], [0.85, 0.9, 1.0], 0.28, 2);
  }

  // ---- the North Sky Bridge ----
  for (const sp of hw.pylons) {
    const f = FS(sp), A = accs[chunkOfS(sp)], yd = f.y;
    const wash = [1.0, 0.9, 0.76];
    for (const sg of [-1, 1]) {
      slab(A, f, W(f, sg * 32, -3), W(f, sg * 2.4, 112), [2.6, 1.9], [2.0, 1.4], PYL, g4(wash, 0.75), g4(wash, 0.06));
      obox(A, f, sg * 26, sg * 38, -4, 2.5, -7, 7, FOOT);
    }
    slab(A, f, W(f, 0, 108), W(f, 0, 156), [2.8, 2.6], [2.3, 2.0], PYL, g4(wash, 0.08), g4(wash, 0.85));
    obox(A, f, -2.9, 2.9, 156, 158, -2.9, 2.9, PYL, g4(wash, 0.9));
    obox(A, f, -21, 21, yd - 3.8, yd - 1.0, -2.2, 2.2, PYL, g4(wash, 0.25));
    const av = W(f, 0, 158.8); glow.add(av[0], av[1], av[2], [1.0, 0.12, 0.08], 4.5, 1, 0.0);
    for (const sg of [-1, 1]) { const p = W(f, sg * 33, 2.8); glow.add(p[0], p[1], p[2], [1.0, 0.85, 0.65], 3.2, 2); }
    // stay cables: 11 per side, each way from the pylon
    for (const dir of [-1, 1]) for (const sg of [-1, 1]) for (let i = 0; i < 11; i++) {
      const top = W(f, sg * 1.7, 117 + i * 3.6, dir * 1.3);
      const fc = FS(sp + dir * (40 + i * 25));
      const bot = W(fc, sg * 15.75, fc.y + 0.95);
      A.tube(bot, top, 0.3, CABLE, [0.06, 0.15, 0.36, 0], [0.1, 0.22, 0.5, 0]);
      obox(A, fc, sg * 15.5 - 0.25, sg * 15.5 + 0.25, fc.y + 0.6, fc.y + 1.3, -0.4, 0.4, STEEL);
    }
  }

  // ---- sign gantries ----
  for (const gt of hw.gantries) {
    const f = FS(gt.s), A = accs[chunkOfS(gt.s)], y = f.y;
    for (const u of [-16.4, 0, 16.4]) A.cyl(f.x + f.nx * u, f.z + f.nz * u, 0.3, u ? y - 0.62 : y + 0.86, y + 8.6, STEEL, NOG, NOG, 8);
    for (const sg of [-1, 1]) obox(A, f, sg > 0 ? 15.2 : -16.9, sg > 0 ? 16.9 : -15.2, y - 0.95, y - 0.3, -0.5, 0.5, STEEL);
    for (const yy of [7.05, 8.25]) for (const aa of [-0.75, 0.45]) obox(A, f, -16.7, 16.7, y + yy, y + yy + 0.3, aa, aa + 0.3, STEEL);
    for (let u = -16; u <= 16.01; u += 2.4) for (const aa of [-0.65, 0.55]) obox(A, f, u - 0.06, u + 0.06, y + 7.3, y + 8.3, aa, aa + 0.1, STEEL);
    panel(f, 7.6, y + 5.0, 9.2, 3.45, -0.82, -1, gt.f);
    panel(f, -7.6, y + 5.0, 9.2, 3.45, 0.82, 1, gt.r);
    obox(A, f, 3.0, 12.2, y + 5.0, y + 8.45, -0.8, -0.78, [0.4, 0.42, 0.44]);
    obox(A, f, -12.2, -3.0, y + 5.0, y + 8.45, 0.78, 0.8, [0.4, 0.42, 0.44]);
    // little sign lights under each panel
    for (const [u, aa] of [[4.6, -1.3], [10.6, -1.3], [-4.6, 1.3], [-10.6, 1.3]]) { const p = W(f, u, y + 4.85, aa); glow.add(p[0], p[1], p[2], [0.9, 0.95, 1.0], 0.5, 2); }
  }

  // ---- the Sunrise Viewpoint ----
  {
    const B = hw.bay, sF0 = B.s0 + B.taper, sF1 = B.s1 - B.taper;
    const wallU = WALL + B.w;
    for (let s = sF0; s < sF1 - 0.01; s += 8) {
      const s2 = Math.min(sF1, s + 8), f = FS(s), f2 = FS(s2), A = accs[chunkOfS(s)];
      const p = (ff, u, y) => W(ff, u, ff.y + y);
      A.quad(p(f, B.walk, 0.15), p(f2, B.walk, 0.15), p(f2, wallU, 0.15), p(f, wallU, 0.15), [0, 1, 0], [0.62, 0.6, 0.57]);
      A.quad(p(f, B.walk, 0), p(f2, B.walk, 0), p(f2, B.walk, 0.15), p(f, B.walk, 0.15), [-f.nx, 0, -f.nz], [0.7, 0.69, 0.66]);
    }
    for (const s of [sF0, sF1]) {
      const f = FS(s), d = s === sF0 ? -1 : 1, A = accs[chunkOfS(s)];
      A.quad(W(f, B.walk, f.y), W(f, wallU, f.y), W(f, wallU, f.y + 0.15), W(f, B.walk, f.y + 0.15), [f.tx * d, 0, f.tz * d], [0.7, 0.69, 0.66]);
    }
    const face = (f) => Math.atan2(f.nx, f.nz);
    for (const off of [-40, -24, -8, 8, 24, 40]) {
      const f = FS(B.c + off), A = accs[chunkOfS(B.c + off)], y = f.y + 0.15, u = 33.4;
      obox(A, f, u - 0.24, u + 0.24, y + 0.42, y + 0.48, -0.9, 0.9, WOOD);
      obox(A, f, u - 0.3, u - 0.24, y + 0.55, y + 0.95, -0.9, 0.9, WOOD);
      for (const aa of [-0.78, 0.78]) obox(A, f, u - 0.26, u + 0.2, y, y + 0.42, aa - 0.04, aa + 0.04, DARK);
      for (const aa of [-0.6, 0, 0.6]) {
        const q = W(f, u + 0.04, 0, aa);
        if (seats) seats.add({ x: q[0], z: q[2], y, sh: 0.45, h: face(f), kind: 'bench', stand: 0.78, ped: false });
      }
    }
    for (const off of [-16, 16]) {
      const f = FS(B.c + off), A = accs[chunkOfS(B.c + off)], y = f.y + 0.15;
      obox(A, f, 35.05, 35.17, y, y + 1.15, -0.06, 0.06, [0.2, 0.24, 0.26]);
      obox(A, f, 34.9, 35.42, y + 1.15, y + 1.42, -0.2, 0.2, [0.12, 0.42, 0.46]);
      obox(A, f, 35.42, 35.5, y + 1.22, y + 1.36, -0.16, 0.16, DARK);
    }
    for (let i = 0; i < 4; i++) {
      const s = B.c + (i - 1.5) * 32, f = FS(s), A = accs[chunkOfS(s)], y = f.y + 0.15;
      A.cyl(f.x + f.nx * 32, f.z + f.nz * 32, 0.11, y, y + 6.2, POLE, NOG, NOG, 8);
      obox(A, f, 31.6, 32.5, y + 6.1, y + 6.35, -0.3, 0.3, DARK, LAMP_G);
      const p = W(f, 32.05, y + 6.0); glow.add(p[0], p[1], p[2], [1.0, 0.72, 0.42], 1.6, 0);
    }
    // the name stone at the way in
    const fs0 = FS(sF0 + 7), A = accs[chunkOfS(sF0 + 7)], y = fs0.y + 0.15;
    obox(A, fs0, 31.4, 35.4, y, y + 0.7, -0.5, 0.5, [0.36, 0.34, 0.32]);
    obox(A, fs0, 31.25, 35.55, y + 0.7, y + 2.6, -0.12, 0.12, [0.2, 0.19, 0.18]);
    panel(fs0, 33.4, y + 0.82, 4.1, 1.55, -0.13, -1, 13);
  }

  // ---- finish the chunks ----
  for (let c = 0; c < nChunks; c++) {
    if (accs[c].pos.length) {
      const m = new THREE.Mesh(accs[c].geometry(), sMat);
      m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
      scene.add(m); meshes.push(m);
    }
    if (tAccs[c].pos.length) {
      const g = tAccs[c].geometry();
      g.deleteAttribute('aGlow');
      const m = new THREE.Mesh(g, tunMat);
      m.matrixAutoUpdate = false;
      scene.add(m); meshes.push(m);
    }
    accs[c] = tAccs[c] = null;
  }
  // the sign panels
  {
    const pos = [], nrm = [], uv = [], idx = [];
    for (const q of signQ) {
      const cx = q.i % SCOLS, cy = Math.floor(q.i / SCOLS);
      const u0 = cx / SCOLS + 0.002, u1 = (cx + 1) / SCOLS - 0.002, v1 = 1 - cy / SROWS - 0.002, v0 = 1 - (cy + 1) / SROWS + 0.002;
      const b = pos.length / 3;
      for (const p of q.p) { pos.push(...p); nrm.push(...q.n); }
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      // (counter-clockwise as the viewer sees it, whichever way the panel faces)
      const e1 = [q.p[1][0] - q.p[0][0], q.p[1][1] - q.p[0][1], q.p[1][2] - q.p[0][2]], e2 = [q.p[2][0] - q.p[0][0], q.p[2][1] - q.p[0][1], q.p[2][2] - q.p[0][2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (cr[0] * q.n[0] + cr[1] * q.n[1] + cr[2] * q.n[2] >= 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, signMaterial(signAtlas(hw)));
    m.matrixAutoUpdate = false; m.frustumCulled = false;
    scene.add(m); meshes.push(m);
  }

  const turbines = buildTurbines(scene, glow);
  glow.commit();

  return {
    meshes, glow,
    update(dt) {
      glowScale();
      turbines.update(dt);
    },
  };
}

// ---------- offshore wind farms ----------
function buildTurbines(scene, glow) {
  const rnd = mulberry32(9091);
  const spots = [];
  const farm = (cx, cz, rows, cols, gap, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const lx = (q - (cols - 1) / 2) * gap + (r % 2) * gap * 0.5, lz = (r - (rows - 1) / 2) * gap;
      spots.push([cx + lx * c - lz * s + (rnd() - 0.5) * 40, cz + lx * s + lz * c + (rnd() - 0.5) * 40]);
    }
  };
  farm(-3150, -2350, 3, 5, 320, 0.35);
  farm(3250, 1300, 4, 3, 320, -0.25);
  const HUB = 92;
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const white = [0.9, 0.91, 0.92];
  const tower = mergeGeometries([
    col(new THREE.CylinderGeometry(3.4, 3.6, 9, 16).translate(0, 2.5, 0), [0.86, 0.68, 0.12]),
    col(new THREE.CylinderGeometry(1.7, 2.9, HUB - 7, 16, 1, true).translate(0, 7 + (HUB - 7) / 2, 0), white),
    col(new THREE.BoxGeometry(3.6, 3.8, 11).translate(0, HUB + 0.4, -1.8), white),
  ].map((g) => g.toNonIndexed()));
  tower.computeVertexNormals();
  const blades = [];
  for (let b = 0; b < 3; b++) {
    const g = new THREE.BoxGeometry(2.4, 43, 0.5, 1, 6, 1).translate(0, 23.5, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = (p.getY(i) - 2) / 43; p.setX(i, p.getX(i) * (1 - 0.72 * t) + 0.5 * t); }
    g.rotateZ((b / 3) * Math.PI * 2);
    blades.push(col(g.toNonIndexed(), white));
  }
  blades.push(col(new THREE.SphereGeometry(2.1, 12, 8).scale(1, 1, 1.5).toNonIndexed(), white));
  const rotor = mergeGeometries(blades);
  rotor.computeVertexNormals();
  const mat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 }), 'hwturb');
  const tm = new THREE.InstancedMesh(tower, mat, spots.length), rm = new THREE.InstancedMesh(rotor, mat, spots.length);
  rm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const yaw = [], ph = [], hub = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  spots.forEach(([x, z], i) => {
    const y = -Math.PI / 2 + (rnd() - 0.5) * 0.3;
    yaw.push(y); ph.push(rnd() * 6.28);
    q.setFromEuler(e.set(0, y, 0));
    tm.setMatrixAt(i, m4.compose(p.set(x, SEA_LEVEL - 2, z), q, one));
    hub.push([x + Math.sin(y) * 4.4, SEA_LEVEL - 2 + HUB + 0.4, z + Math.cos(y) * 4.4]);
    glow.add(x - Math.sin(y) * 1.5, SEA_LEVEL - 2 + HUB + 2.7, z - Math.cos(y) * 1.5, [1.0, 0.1, 0.06], 3.4, 1, 0.0);
  });
  tm.computeBoundingSphere(); rm.frustumCulled = false;
  for (const m of [tm, rm]) { m.matrixAutoUpdate = false; scene.add(m); }
  let ang = 0;
  const upd = () => {
    for (let i = 0; i < spots.length; i++) {
      q.setFromEuler(e.set(0, yaw[i], ang + ph[i], 'YXZ'));
      rm.setMatrixAt(i, m4.compose(p.set(hub[i][0], hub[i][1], hub[i][2]), q, one));
    }
    rm.instanceMatrix.needsUpdate = true;
  };
  upd();
  return { update(dt) { ang += dt * 1.15; upd(); } };
}

