// A Ferris wheel (the pier's): a white truss wheel - two rims, each an outer and an inner ring braced by a zigzag,
// joined by the gondola axles - hung on tangent spokes from a hub whose axle sits in bearings on two A-frames. It
// turns once in four minutes; sixteen pastel gondolas hang from it and stay level, swaying a little. At night LEDs
// on the rims, spokes and hub run through a few gentle patterns (a warm sweep, pastel hues turning, light running
// out along the spokes, a white twinkle), the gondolas glow warm from inside, floodlights wash the legs and a sign
// lights up in front. The lowest gondola stops level with a boarding platform.
// Local frame: the hub at the origin, the wheel turning in the x-y plane, its axle along z.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, ATMO, GLSL_LAMPS } from '../engine/shaderlib.js';
import { drawSign } from './textures.js';
import { Acc } from './bridges.js';

const RI_GAP = 1.4, SIDE = 1.7, FLANGE = 2.4, NODES = 32, CABINS = 16;
const HANG = 3.3;                         // from a gondola's axle down to its floor
const TURN = (Math.PI * 2) / 240;         // one turn in four minutes
const TAU = Math.PI * 2;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const WHITE = rgb('#f3f1ec'), HUBC = rgb('#c3c7cc'), LEGC = rgb('#ebe8e1'), DECK = rgb('#9c968c'), RAIL = rgb('#3a3f45');
const TRIM = rgb('#f7f6f2'), DARK = rgb('#2b2e33'), BOARD = rgb('#1c1e24');
const PASTEL = ['#f2a3b6', '#94d6c4', '#ffd47f', '#a4c4ea', '#c6b2e4', '#ffb088'];
const NOGLOW = [0, 0, 0, 0], PAINT = [1, 0, 0, 0];

// ---- materials ----
function steelMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.06 });
  return atmoMat(m, 'wheelSteel', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aGlow;\nvarying vec4 vGlow;\nvarying vec3 vWhWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;\nvWhWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec4 vGlow;\nvarying vec3 vWhWP;\n' + GLSL_LAMPS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vGlow.rgb * smoothstep(0.05, 0.5, uNight) + diffuseColor.rgb * min(streetLight(vWhWP), vec3(2.0)) * 0.6;`);
  });
}
// gondola bodies: the painted parts (aGlow.x) take the gondola's colour, the trim keeps its own
function cabinMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.04 });
  return atmoMat(m, 'wheelCabin', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aGlow;')
      .replace('#include <color_vertex>', `
        vColor = vec3(1.0);
        vColor *= color;
        #ifdef USE_INSTANCING_COLOR
          vColor *= mix(vec3(1.0), instanceColor.rgb, aGlow.x);
        #endif`);
  });
}
// gondola windows: dark glass by day, warm light inside at night
function glassMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x26343d, roughness: 0.1, metalness: 0.35 });
  return atmoMat(m, 'wheelGlass', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.74, 0.46) * 1.1 * smoothstep(0.08, 0.5, uNight);`);
  });
}
// the LEDs: camera-facing soft dots (never smaller than about two pixels), added on top, faded by the fog
function ledMaterial() {
  const u = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  Object.assign(u, {
    uNight: ATMO.uNight, uTime: ATMO.uTime, uFogSunDir: ATMO.uFogSunDir, uFogSunColor: ATMO.uFogSunColor,
    uFogHeightFalloff: ATMO.uFogHeightFalloff, uFogBase: ATMO.uFogBase, uWheel: { value: 0 },
  });
  return new THREE.ShaderMaterial({
    uniforms: u, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    defines: { FOG_ADDITIVE: '' },
    vertexShader: /* glsl */`
      attribute vec2 aCorner;
      attribute vec3 aLed;          // x: angle round the wheel (0..1), y: from the hub (0) to the rim (1), z: 0 rim, 1 spoke, 2 hub
      uniform float uNight, uTime, uWheel;
      varying vec3 vCol;
      varying vec2 vUv;
      #include <fog_pars_vertex>
      vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
      vec3 pattern(int i, float a, float r, float kind, float seed, float T) {
        vec3 warm = vec3(1.0, 0.8, 0.55);
        if (i == 0) {
          // warm white, a bright band sweeping round (held in the world's frame, not the wheel's)
          float s = pow(0.5 + 0.5 * cos(6.2832 * (a + uWheel / 6.2832 - T * 0.07)), 10.0);
          return warm * (0.42 + 1.25 * s);
        }
        if (i == 1) return mix(vec3(1.0), hue(a + T * 0.025), 0.82) * 0.85;        // soft pastel hues turning round
        if (i == 2) {
          // light running out along the spokes, the rims a steady cool white
          float run = pow(0.5 + 0.5 * cos(6.2832 * (r * 1.6 - T * 0.45)), 12.0);
          return kind > 0.5 ? mix(warm * 0.18, vec3(0.85, 0.9, 1.0) * 1.6, run) : vec3(0.8, 0.86, 1.0) * 0.9;
        }
        return warm * (0.35 + 1.4 * step(0.9, fract(seed * 7.0 + T * (0.6 + seed))));   // a white twinkle
      }
      void main() {
        vec3 transformed = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        mv.xy += aCorner * max(0.16, d * 0.003);
        gl_Position = projectionMatrix * mv;
        vUv = aCorner;
        #include <fog_vertex>
        float T = uTime, seed = h11(aLed.x * 91.0 + aLed.y * 17.0 + aLed.z * 5.0);
        float P = mod(T / 26.0, 4.0), f = smoothstep(0.82, 1.0, fract(P));
        int i0 = int(P), i1 = int(mod(P + 1.0, 4.0));
        vec3 col = mix(pattern(i0, aLed.x, aLed.y, aLed.z, seed, T), pattern(i1, aLed.x, aLed.y, aLed.z, seed, T), f);
        if (aLed.z > 1.5) col = vec3(1.0, 0.8, 0.55) * 1.2;                          // the hub ring stays warm
        vCol = col * 2.1 * smoothstep(0.1, 0.5, uNight);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 > 1.0) discard;
        gl_FragColor = vec4(vCol * exp(-r2 * 5.0), 1.0);
        #include <fog_fragment>
      }`,
  });
}

// ---- geometry helpers (local frame) ----
const P = (r, t, z) => [Math.cos(t * TAU) * r, Math.sin(t * TAU) * r, z];
function zcyl(acc, cx, cy, r, z0, z1, n, col, g = NOGLOW) {
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU, am = (a0 + a1) / 2;
    const p = (a, z) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    acc.quad(p(a0, z0), p(a1, z0), p(a1, z1), p(a0, z1), [Math.cos(am), Math.sin(am), 0], col, g);
  }
}
function zdisc(acc, cx, cy, r, z, dir, n, col, g = NOGLOW) {
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU;
    const p1 = [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z], p2 = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z];
    acc.quad([cx, cy, z], p1, p2, p2, [0, 0, dir], col, g);
  }
}

// an octagonal gondola hanging from its axle at the origin: [body (painted parts in aGlow.x), glass]
function gondolaGeometries() {
  const B = new Acc(), Gl = new Acc();
  const n = 8, rot = Math.PI / 8;
  const ring = (r, y) => Array.from({ length: n }, (_, k) => [Math.cos(rot + (k / n) * TAU) * r, y, Math.sin(rot + (k / n) * TAU) * r]);
  const band = (acc, r0, y0, r1, y1, col, g = NOGLOW) => {
    const A = ring(r0, y0), C = ring(r1, y1);
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      acc.quad(A[k], A[k2], C[k2], C[k], [(A[k][0] + A[k2][0]) / 2, 0, (A[k][2] + A[k2][2]) / 2], col, g);
    }
  };
  const cap = (acc, r, y, up, col, g = NOGLOW) => {
    const A = ring(r, y);
    for (let k = 0; k < n; k++) acc.quad([0, y, 0], A[k], A[(k + 1) % n], A[(k + 1) % n], [0, up, 0], col, g);
  };
  // hanger arms from the axle down to a bar across the roof
  for (const s of [-1, 1]) B.box(-0.05, -0.8, s * 0.95 - 0.05, 0.05, 0.1, s * 0.95 + 0.05, HUBC);
  B.box(-0.06, -0.86, -1.0, 0.06, -0.76, 1.0, HUBC);
  // roof (painted), its eave
  band(B, 0.48, -0.78, 1.3, -1.04, WHITE, PAINT);
  cap(B, 0.48, -0.78, 1, WHITE, PAINT);
  band(B, 1.3, -1.04, 1.3, -1.12, TRIM);
  band(B, 1.3, -1.12, 1.2, -1.2, TRIM);
  cap(B, 1.3, -1.12, -1, TRIM);
  // the window band: glass and mullions at the corners
  band(Gl, 1.17, -1.2, 1.17, -2.25, [1, 1, 1]);
  for (const [x, , z] of ring(1.19, 0)) B.box(x - 0.05, -2.25, z - 0.05, x + 0.05, -1.2, z + 0.05, TRIM);
  // the body (painted), the floor
  band(B, 1.2, -2.25, 1.2, -2.36, TRIM);
  band(B, 1.2, -2.36, 1.05, -HANG, WHITE, PAINT);
  cap(B, 1.05, -HANG, -1, DARK);
  return [B.geometry(), Gl.geometry()];
}

export class FerrisWheel {
  // o: { x, z (the hub over it), base (the ground or deck under it), R, plat (boarding platform height above base),
  //      platW (its width along x), legSpread (the A-frames' feet either side), sign (its text), signZ (where it
  //      stands, from the hub along z), pier (on a pier deck: no collider below base) }
  constructor(scene, statics, o) {
    this.o = o;
    const R = o.R, RI = R - RI_GAP;
    this.R = R;
    this.hub = o.base + o.plat + 0.05 + HANG + R;
    const hubY = this.hub, lb = o.base - hubY;          // the base in the local frame
    this.angle = 0;
    // ---- the turning wheel ----
    const W = new Acc();
    const GW = [0.03, 0.028, 0.025, 0];                 // the white steel just shows at night next to the LEDs
    const SEGS = 64;
    for (const sd of [-1, 1]) {
      const z = sd * SIDE;
      for (let k = 0; k < SEGS; k++) {
        const t0 = k / SEGS, t1 = (k + 1) / SEGS;
        W.tube(P(R, t0, z), P(R, t1, z), 0.34, WHITE, GW, GW);
        W.tube(P(RI, t0, z), P(RI, t1, z), 0.24, WHITE, GW, GW);
        W.tube(P(k % 2 ? RI : R, t0, z), P(k % 2 ? R : RI, t1, z), 0.11, WHITE, GW, GW);    // zigzag bracing
      }
      for (let k = 0; k < NODES; k++) {
        const t = k / NODES;
        W.tube(P(RI, t, z), P(R, t, z), 0.16, WHITE, GW, GW);
        // tangent spokes from the hub flange (set out wider than the rims), leading and trailing in turn
        W.tube(P(1.55, t + (k % 2 ? 0.018 : -0.018), sd * FLANGE), P(RI, t, z), 0.085, WHITE, GW, GW);
      }
    }
    // the gondola axles are the only members across between the rims (a gondola swings clear of everything else)
    for (let c = 0; c < CABINS; c++) W.tube(P(R, c / CABINS, -SIDE - 0.22), P(R, c / CABINS, SIDE + 0.22), 0.2, HUBC);
    // the hub: drum, flanges
    zcyl(W, 0, 0, 1.15, -2.6, 2.6, 20, HUBC);
    for (const sd of [-1, 1]) {
      zdisc(W, 0, 0, 1.15, sd * 2.6, sd, 20, HUBC);
      zcyl(W, 0, 0, 1.8, sd * FLANGE - 0.09, sd * FLANGE + 0.09, 24, HUBC);
      zdisc(W, 0, 0, 1.8, sd * FLANGE + sd * 0.09, sd, 24, HUBC);
      zdisc(W, 0, 0, 1.8, sd * FLANGE - sd * 0.09, -sd, 24, HUBC);
    }
    this.rot = new THREE.Group();
    this.rot.position.set(o.x, hubY, o.z);
    const wm = new THREE.Mesh(W.geometry(), steelMaterial());
    wm.castShadow = true; wm.receiveShadow = true;
    this.rot.add(wm);
    // ---- the LEDs (turn with the wheel) ----
    const L = { pos: [], corner: [], info: [], idx: [] };
    const led = (p, a, r, kind) => {
      const base = L.pos.length / 3;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { L.pos.push(p[0], p[1], p[2]); L.corner.push(cx, cy); L.info.push(a, r, kind); }
      L.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 168; k++) led(P(R + 0.06, k / 168, sd * (SIDE + 0.2)), k / 168, 1, 0);
      for (let k = 0; k < NODES; k++) {
        const t = k / NODES, a = P(1.55, t + (k % 2 ? 0.018 : -0.018), sd * FLANGE), b = P(RI, t, sd * SIDE);
        for (let q = 1; q <= 7; q++) {
          const f = q / 8;
          led([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f + sd * 0.08], t, (1.55 + (RI - 1.55) * f) / R, 1);
        }
      }
      for (let k = 0; k < 24; k++) led(P(1.95, k / 24, sd * (FLANGE + 0.12)), k / 24, 0.1, 2);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3));
    lg.setAttribute('aCorner', new THREE.Float32BufferAttribute(L.corner, 2));
    lg.setAttribute('aLed', new THREE.Float32BufferAttribute(L.info, 3));
    lg.setIndex(L.idx);
    lg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R + 2);
    this.ledMat = ledMaterial();
    const lm = new THREE.Mesh(lg, this.ledMat);
    lm.renderOrder = 2;
    this.rot.add(lm);
    scene.add(this.rot);
    // ---- the A-frames, bearings, axle, platform, railings, sign (static, local frame at the hub) ----
    const S = new Acc();
    const spread = o.legSpread, depth = 4.5;
    const legAt = (e, sd, y) => {           // a point on a leg at local height y
      const f = (y - 0.35) / (lb - 0.35);
      return [e * (0.95 + (spread - 0.95) * f), y, sd * (3.4 + (depth - 3.4) * f)];
    };
    const wash = (y) => { const k = 0.08 + 0.42 * Math.exp(-(y - lb) * 0.12); return [k, k * 0.9, k * 0.76, 0]; };   // brightest at the foot
    for (const sd of [-1, 1]) {
      for (const e of [-1, 1]) {
        // the leg in three lifts, washed by a floodlight at its foot
        const ys = [lb, lb + (0.35 - lb) * 0.3, lb + (0.35 - lb) * 0.65, 0.35];
        for (let q = 0; q < 3; q++) S.tube(legAt(e, sd, ys[q]), legAt(e, sd, ys[q + 1]), 0.62, LEGC, wash(ys[q]), wash(ys[q + 1]));
        S.box(legAt(e, sd, lb)[0] - 0.7, lb, legAt(e, sd, lb)[2] - 0.7, legAt(e, sd, lb)[0] + 0.7, lb + 0.3, legAt(e, sd, lb)[2] + 0.7, DECK);
      }
      // braces between the two legs of a frame
      for (const f of [0.22, 0.55]) {
        const y = lb + (0.35 - lb) * f;
        S.tube(legAt(-1, sd, y), legAt(1, sd, y), 0.3, LEGC, wash(y), wash(y));
      }
      // the bearing on top
      S.box(-0.85, -0.85, sd * 3.4 - 0.5, 0.85, 0.85, sd * 3.4 + 0.5, HUBC);
    }
    // X-bracing between the frames
    for (const e of [-1, 1]) {
      const ya = lb + (0.35 - lb) * 0.08, yb = lb + (0.35 - lb) * 0.45;
      S.tube(legAt(e, -1, ya), legAt(e, 1, yb), 0.18, LEGC, wash(ya), wash(yb));
      S.tube(legAt(e, 1, ya), legAt(e, -1, yb), 0.18, LEGC, wash(ya), wash(yb));
    }
    zcyl(S, 0, 0, 0.45, -3.95, 3.95, 12, HUBC);
    // the boarding platform under the lowest gondola, its edge light, railings
    const pw = o.platW / 2, pd = 3.0, pt = lb + o.plat;
    S.box(-pw, lb, -pd, pw, pt, pd, DECK);
    S.box(-pw, pt - 0.12, -pd - 0.02, pw, pt - 0.06, -pd, DECK, [0.9, 0.72, 0.5, 0]);
    S.box(-pw, pt - 0.12, pd, pw, pt - 0.06, pd + 0.02, DECK, [0.9, 0.72, 0.5, 0]);
    if (!o.pier) for (const sx of [-1, 1]) {
      // railings along the ends (the long sides stay open: people board from them; a pier has its own railings)
      const x = sx * (pw - 0.1);
      for (let z = -pd + 0.2; z <= pd - 0.2 + 1e-6; z += (2 * pd - 0.4) / 4) S.box(x - 0.04, pt, z - 0.04, x + 0.04, pt + 1.0, z + 0.04, RAIL);
      S.box(x - 0.05, pt + 0.98, -pd + 0.2, x + 0.05, pt + 1.06, pd - 0.2, RAIL);
    }
    // the sign: a lit board on two posts in front
    if (o.sign) {
      const sz = o.signZ, sw = Math.min(o.platW - 0.6, 9), y0 = lb + 3.1, y1 = y0 + 1.5;
      for (const sx of [-1, 1]) S.box(sx * (sw / 2 + 0.12) - 0.12, lb, sz - 0.12, sx * (sw / 2 + 0.12) + 0.12, y1 + 0.2, sz + 0.12, RAIL);
      S.box(-sw / 2 - 0.25, y1, sz - 0.2, sw / 2 + 0.25, y1 + 0.2, sz + 0.2, RAIL);
      S.box(-sw / 2, y0, sz - 0.1, sw / 2, y1, sz + 0.1, BOARD);
      const c = document.createElement('canvas'); c.width = 1024; c.height = 192;
      drawSign(c.getContext('2d'), 0, 0, 1024, 192, o.sign, 'neon', '#ffcfe8');
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      this.signMat = atmoMat(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.6 }), 'wheelSign');
      const g = new THREE.PlaneGeometry(sw - 0.1, 1.4);
      const toShore = Math.sign(sz) || 1;            // the board faces away from the wheel
      for (const f of [1, -1]) {
        const m = new THREE.Mesh(g, this.signMat);
        m.position.set(o.x, hubY + (y0 + y1) / 2, o.z + sz + f * toShore * 0.11);
        m.rotation.y = f * toShore > 0 ? 0 : Math.PI;
        scene.add(m);
      }
      for (const sx of [-1, 1]) statics.add({ kind: 'cyl', x: o.x + sx * (sw / 2 + 0.12), z: o.z + sz, r: 0.2, minY: o.base - 0.3, maxY: o.base + 5, building: true });
    }
    const sm = new THREE.Mesh(S.geometry(), steelMaterial());
    sm.position.set(o.x, hubY, o.z);
    sm.castShadow = true; sm.receiveShadow = true;
    sm.updateMatrix(); sm.matrixAutoUpdate = false;
    scene.add(sm);
    // ---- the gondolas ----
    const [bg, gg] = gondolaGeometries();
    this.cabins = new THREE.InstancedMesh(bg, cabinMaterial(), CABINS);
    this.glass = new THREE.InstancedMesh(gg, glassMaterial(), CABINS);
    for (let c = 0; c < CABINS; c++) this.cabins.setColorAt(c, _c.set(PASTEL[c % PASTEL.length]));
    for (const m of [this.cabins, this.glass]) {
      m.castShadow = true; m.receiveShadow = true;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(o.x, hubY, o.z), R + 4);
      scene.add(m);
    }
    this.update(0);
    // ---- colliders: legs (a stack of short columns round each lean), the platform's floor ----
    const toW = (p) => [o.x + p[0], hubY + p[1], o.z + p[2]];
    for (const sd of [-1, 1]) for (const e of [-1, 1]) {
      for (let q = 0; q < 6; q++) {
        const ya = lb + (0.35 - lb) * (q / 6), yb = lb + (0.35 - lb) * ((q + 1) / 6);
        const m = toW(legAt(e, sd, (ya + yb) / 2));
        statics.add({ kind: 'cyl', x: m[0], z: m[2], r: 0.55, minY: hubY + ya, maxY: hubY + yb, building: true });
      }
    }
    // (a step high: a floor alone, as for any step - walking up onto it needs the floor under the feet, and a wall
    // round it would stop them first; higher, it is a wall too)
    if (o.plat > 0.45) statics.add({ kind: 'box', minX: o.x - pw, maxX: o.x + pw, minZ: o.z - pd, maxZ: o.z + pd, minY: o.base - 1, maxY: o.base + o.plat, building: true });
    statics.addFloor({ minX: o.x - pw, maxX: o.x + pw, minZ: o.z - pd, maxZ: o.z + pd, y: o.base + o.plat });
  }

  update(dt) {
    this.angle = (this.angle + TURN * dt) % TAU;
    this.rot.rotation.z = this.angle;
    this.ledMat.uniforms.uWheel.value = this.angle;
    const t = G.time || 0;
    for (let c = 0; c < CABINS; c++) {
      const a = this.angle + (c / CABINS) * TAU;
      _p.set(this.o.x + Math.cos(a) * this.R, this.hub + Math.sin(a) * this.R, this.o.z);
      _q.setFromAxisAngle(_z, Math.sin(t * 0.9 + c * 1.7) * 0.022);      // a gondola sways a little on its axle
      _m.compose(_p, _q, _one);
      this.cabins.setMatrixAt(c, _m); this.glass.setMatrixAt(c, _m);
    }
    this.cabins.instanceMatrix.needsUpdate = true; this.glass.instanceMatrix.needsUpdate = true;
    if (this.signMat) this.signMat.emissiveIntensity = 0.08 + 0.8 * Math.min(1, Math.max(0, (ATMO.uNight.value - 0.05) / 0.45));
  }
}
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1), _one = new THREE.Vector3(1, 1, 1);
