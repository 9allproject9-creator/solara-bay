// Luna Island's plaza: the Moon Fountain. A round travertine basin; in the middle a plinth carries a crescent moon
// on a slim column (pearl white by day; at night it glows like a lantern, and a star hangs from its upper horn).
// Twelve jets arch in from the rim to land round the plinth, breathing in turn, and six bubblers rise from the
// plinth's foot. The water ripples, foams where the jets land, rings under rain, and at night lights under the
// water glow round the rim and the plinth. A ring of benches (props.js) faces it.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, ATMO, GLSL_NOISE, GLSL_LAMPS } from '../engine/shaderlib.js';
import { CURB_H } from './layout.js';
import { Acc } from './bridges.js';

const RO = 12, RIN = 11.4, RIM_H = 0.55, WATER = 0.4;        // basin outer / inner radius, rim and water heights over the plaza
const PL_R = 3.0, PL_H = 0.95;                                // the plinth
const JETS = 12, LAND = 4.7, PEAK = 4.0, BUB = 6;
const MOON_LOW = 3.3, R0 = 5.4, C1 = [2.1, 0.55], R1 = 4.75, TILT = 0.36, THICK = 0.8;
const TAU = Math.PI * 2;
const _c = new THREE.Color();
const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };
const STONE = rgb('#d9cfbf'), STONE_D = rgb('#bdb1a0'), STEEL = rgb('#8e949a');

function stoneMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.0 });
  return atmoMat(m, 'fountainStone', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aGlow;\nvarying vec4 vGlow;\nvarying vec3 vFoWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;\nvFoWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec4 vGlow;\nvarying vec3 vFoWP;\n' + GLSL_LAMPS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vGlow.rgb * smoothstep(0.05, 0.5, uNight) + diffuseColor.rgb * min(streetLight(vFoWP), vec3(2.0)) * 0.6;`);
  });
}

// the moon and the star: pearl white, lit from within at night (the star twinkles)
function moonMaterial(glow, twinkle) {
  const m = new THREE.MeshStandardMaterial({ color: 0xefe7d6, roughness: 0.34, metalness: 0.0 });
  return atmoMat(m, twinkle ? 'fountainStar' : 'fountainMoon', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMoWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMoWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;\nvarying vec3 vMoWP;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // brighter towards the foot (an uplight below) and on the rims (the glow through the thin edge)
        float edgeLit = 1.0 - abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)));
        float k = ${glow.toFixed(2)} * (0.7 + 0.9 * edgeLit * edgeLit) * mix(1.12, 0.85, clamp((vMoWP.y - ${(CURB_H + MOON_LOW).toFixed(2)}) / 11.0, 0.0, 1.0));
        ${twinkle ? 'k *= 0.8 + 0.2 * sin(uTime * 2.3) * sin(uTime * 3.7 + 1.0);' : ''}
        totalEmissiveRadiance += vec3(1.0, 0.9, 0.72) * k * smoothstep(0.05, 0.5, uNight);`);
  });
}

// the water: dark teal glass that ripples, foams where the jets land, rings under rain; lights below it at night
// (o: another basin's jets, landing radius, plinth radius and rim radius; the Moon Fountain's by default)
export function waterMaterial(cx, cz, o = {}) {
  const JETS_ = o.jets || JETS, LAND_ = o.land || LAND, PL_R_ = o.plR || PL_R, RIN_ = o.rin || RIN;
  const m = new THREE.MeshStandardMaterial({ color: 0x1d4f5c, roughness: 0.07, metalness: 0.0 });
  return atmoMat(m, 'fountainWater', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform float uTime;
        uniform float uWet;
        varying vec3 vWaWP;
        ${GLSL_NOISE}
        // the height of the water round p (local to the basin centre): a breeze chop, the rings spreading from
        // where the jets land, raindrop rings
        float waterH(vec2 p) {
          float t = uTime;
          float h = (vnoise(p * 1.7 + vec2(t * 0.6, t * 0.4)) + vnoise(p * 2.9 - vec2(t * 0.5, -t * 0.7))) * 0.018;
          float a = atan(p.y, p.x), st = ${(TAU / JETS_).toFixed(5)};
          float aj = (floor(a / st + 0.5)) * st;
          float dl = length(p - ${LAND_.toFixed(2)} * vec2(cos(aj), sin(aj)));
          h += sin(dl * 9.0 - t * 7.0) * 0.022 * exp(-dl * 0.9);
          float dr = abs(length(p) - ${(PL_R_ + 0.4).toFixed(2)});
          h += sin(dr * 10.0 - t * 6.0) * 0.012 * exp(-dr * 1.2);
          if (uWet > 0.05) {
            vec2 c = floor(p * 1.6), f = fract(p * 1.6) - 0.5;
            float ph = hash12(c), r = fract(t * 1.3 + ph);
            float d = length(f - (hash22(c) - 0.5) * 0.5);
            h += uWet * 0.02 * sin((d - r * 0.45) * 40.0) * exp(-abs(d - r * 0.45) * 30.0) * (1.0 - r);
          }
          return h;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 lp = vWaWP.xz - vec2(${cx.toFixed(2)}, ${cz.toFixed(2)});
          float e = 0.06, h0 = waterH(lp);
          vec3 nW = normalize(vec3(-(waterH(lp + vec2(e, 0.0)) - h0) / e, 1.0, -(waterH(lp + vec2(0.0, e)) - h0) / e));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 lp = vWaWP.xz - vec2(${cx.toFixed(2)}, ${cz.toFixed(2)});
          float a = atan(lp.y, lp.x), st = ${(TAU / JETS_).toFixed(5)};
          float aj = (floor(a / st + 0.5)) * st;
          float dl = length(lp - ${LAND_.toFixed(2)} * vec2(cos(aj), sin(aj)));
          float foam = exp(-dl * dl * 1.6) * (0.55 + 0.45 * vnoise(lp * 6.0 + uTime * 3.0));
          float dr = abs(length(lp) - ${(PL_R_ + 0.25).toFixed(2)});
          foam = max(foam, exp(-dr * dr * 9.0) * 0.6 * vnoise(lp * 7.0 - uTime * 2.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 0.97), clamp(foam, 0.0, 1.0) * 0.75);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec2 lp = vWaWP.xz - vec2(${cx.toFixed(2)}, ${cz.toFixed(2)});
          float r = length(lp);
          float rimL = exp(-(${RIN_.toFixed(2)} - r) * 0.55), plL = exp(-max(r - ${PL_R_.toFixed(2)}, 0.0) * 0.7);
          vec3 glow = vec3(0.45, 0.8, 1.0) * rimL * 0.9 + vec3(1.0, 0.85, 0.6) * plL * 0.55;
          totalEmissiveRadiance += glow * smoothstep(0.05, 0.5, uNight) * (0.8 + 0.2 * vnoise(lp * 1.3 + uTime * 0.7));
        }`);
  });
}

// the jets: camera-facing ribbons along a parabola (worked out in the shader, so the jets can breathe)
export function jetMaterial(cx, cy, cz) {
  const u = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  Object.assign(u, {
    uNight: ATMO.uNight, uTime: ATMO.uTime, uFogSunDir: ATMO.uFogSunDir, uFogSunColor: ATMO.uFogSunColor,
    uFogHeightFalloff: ATMO.uFogHeightFalloff, uFogBase: ATMO.uFogBase, uCentre: { value: new THREE.Vector3(cx, cy, cz) }, uDay: { value: 1 },
  });
  return new THREE.ShaderMaterial({
    uniforms: u, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aSE;       // start x, z and end x, z (round the centre)
      attribute vec4 aJet;      // u along the jet, side (-1 / 1), jet index, peak height
      uniform float uTime;
      uniform vec3 uCentre;
      varying vec3 vJ;
      #include <fog_pars_vertex>
      void main() {
        float u = aJet.x;
        float H = aJet.w * (1.0 + 0.16 * sin(uTime * 0.85 + aJet.z * 0.52));     // the jets breathe in turn
        vec3 S = vec3(aSE.x, 0.0, aSE.y), E = vec3(aSE.z, 0.0, aSE.w);
        vec3 p = uCentre + mix(S, E, u) + vec3(0.0, 4.0 * H * u * (1.0 - u), 0.0);
        vec3 tg = normalize((E - S) + vec3(0.0, 4.0 * H * (1.0 - 2.0 * u), 0.0));
        vec3 sd = normalize(cross(tg, normalize(cameraPosition - p)));
        p += sd * aJet.y * mix(0.06, 0.26, u * u);
        vec3 transformed = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        vJ = vec3(u, aJet.y, aJet.z);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uNight, uDay;
      varying vec3 vJ;
      ${GLSL_NOISE}
      #include <fog_pars_fragment>
      void main() {
        float edge = 1.0 - abs(vJ.y);
        float flow = vnoise(vec2(vJ.x * 22.0 - uTime * 7.0, vJ.y * 1.7 + vJ.z * 3.1));
        float a = smoothstep(0.0, 0.75, edge) * (0.4 + 0.6 * flow);
        a *= smoothstep(0.0, 0.05, vJ.x) * (1.0 - 0.55 * smoothstep(0.85, 1.0, vJ.x));
        float nk = smoothstep(0.1, 0.55, uNight);
        vec3 col = mix(vec3(0.86, 0.93, 0.97) * uDay, vec3(0.5, 0.82, 1.0) * 1.25, nk);
        gl_FragColor = vec4(col, a * mix(0.55, 0.7, nk));
        #include <fog_fragment>
      }`,
  });
}

function crescentShape() {
  const T = [];
  const d = Math.hypot(C1[0], C1[1]), a = (R0 * R0 - R1 * R1 + d * d) / (2 * d), h = Math.sqrt(R0 * R0 - a * a);
  const mx = (a * C1[0]) / d, my = (a * C1[1]) / d;
  const up = [mx - (h * C1[1]) / d, my + (h * C1[0]) / d], dn = [mx + (h * C1[1]) / d, my - (h * C1[0]) / d];
  T.push(up, dn);
  const s = new THREE.Shape();
  s.moveTo(up[0], up[1]);
  let a0 = Math.atan2(up[1], up[0]), a1 = Math.atan2(dn[1], dn[0]);
  if (a1 < a0) a1 += TAU;
  s.absarc(0, 0, R0, a0, a1, false);
  let b0 = Math.atan2(dn[1] - C1[1], dn[0] - C1[0]), b1 = Math.atan2(up[1] - C1[1], up[0] - C1[0]);
  if (b0 < b1) b0 += TAU;
  s.absarc(C1[0], C1[1], R1, b0, b1, true);
  return [s, up];
}
function starShape(ro, ri) {
  const s = new THREE.Shape();
  for (let k = 0; k <= 10; k++) {
    const r = k % 2 ? ri : ro, a = Math.PI / 2 + (k / 10) * TAU;
    if (k === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

export class MoonFountain {
  constructor(scene, statics, cx, cz) {
    this.cx = cx; this.cz = cz;
    const y0 = CURB_H, yw = y0 + WATER;
    // ---- the basin and the plinth ----
    const S = new Acc();
    const N = 64, ring = (r, y, t) => [cx + Math.cos(t * TAU) * r, y, cz + Math.sin(t * TAU) * r];
    const POOLGLOW = [0.2, 0.36, 0.45, 0];
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N, tm = (t0 + t1) / 2, out = [Math.cos(tm * TAU), 0, Math.sin(tm * TAU)];
      // a low step round the foot, the outer wall, the coping (overhanging a little), the inner wall down to the water
      S.quad(ring(RO + 0.45, y0, t0), ring(RO + 0.45, y0, t1), ring(RO + 0.45, y0 + 0.12, t1), ring(RO + 0.45, y0 + 0.12, t0), out, STONE_D);
      S.quad(ring(RO + 0.45, y0 + 0.12, t0), ring(RO + 0.45, y0 + 0.12, t1), ring(RO, y0 + 0.12, t1), ring(RO, y0 + 0.12, t0), [0, 1, 0], STONE_D);
      S.quad(ring(RO, y0 + 0.12, t0), ring(RO, y0 + 0.12, t1), ring(RO, y0 + RIM_H - 0.08, t1), ring(RO, y0 + RIM_H - 0.08, t0), out, STONE);
      S.quad(ring(RO + 0.08, y0 + RIM_H - 0.08, t0), ring(RO + 0.08, y0 + RIM_H - 0.08, t1), ring(RO + 0.08, y0 + RIM_H, t1), ring(RO + 0.08, y0 + RIM_H, t0), out, STONE);
      S.quad(ring(RO + 0.08, y0 + RIM_H - 0.08, t0), ring(RO + 0.08, y0 + RIM_H - 0.08, t1), ring(RO, y0 + RIM_H - 0.08, t1), ring(RO, y0 + RIM_H - 0.08, t0), [0, -1, 0], STONE);
      S.quad(ring(RO + 0.08, y0 + RIM_H, t0), ring(RO + 0.08, y0 + RIM_H, t1), ring(RIN, y0 + RIM_H, t1), ring(RIN, y0 + RIM_H, t0), [0, 1, 0], STONE);
      S.quad(ring(RIN, y0 + RIM_H, t0), ring(RIN, y0 + RIM_H, t1), ring(RIN, yw - 0.05, t1), ring(RIN, yw - 0.05, t0), [-out[0], 0, -out[2]], STONE, POOLGLOW);
      // the plinth: a drum with a coping
      S.quad(ring(PL_R, yw - 0.05, t0), ring(PL_R, yw - 0.05, t1), ring(PL_R, y0 + PL_H - 0.1, t1), ring(PL_R, y0 + PL_H - 0.1, t0), out, STONE, [0.3, 0.26, 0.2, 0]);
      S.quad(ring(PL_R + 0.12, y0 + PL_H - 0.1, t0), ring(PL_R + 0.12, y0 + PL_H - 0.1, t1), ring(PL_R + 0.12, y0 + PL_H, t1), ring(PL_R + 0.12, y0 + PL_H, t0), out, STONE);
      S.quad(ring(PL_R + 0.12, y0 + PL_H, t0), ring(PL_R + 0.12, y0 + PL_H, t1), [cx, y0 + PL_H, cz], [cx, y0 + PL_H, cz], [0, 1, 0], STONE);
    }
    // the column up to the moon
    const colTop = y0 + MOON_LOW + 0.5;
    for (let k = 0; k < 12; k++) {
      const a0 = (k / 12) * TAU, a1 = ((k + 1) / 12) * TAU, am = (a0 + a1) / 2, r = 0.26;
      S.quad([cx + Math.cos(a0) * r, y0 + PL_H, cz + Math.sin(a0) * r], [cx + Math.cos(a1) * r, y0 + PL_H, cz + Math.sin(a1) * r],
        [cx + Math.cos(a1) * r, colTop, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, colTop, cz + Math.sin(a0) * r], [Math.cos(am), 0, Math.sin(am)], STEEL, [0.12, 0.1, 0.08, 0]);
    }
    const sm = new THREE.Mesh(S.geometry(), stoneMaterial());
    sm.castShadow = true; sm.receiveShadow = true; sm.matrixAutoUpdate = false;
    scene.add(sm);
    // ---- the water ----
    const wg = new THREE.RingGeometry(PL_R - 0.02, RIN + 0.02, 96, 6);
    wg.rotateX(-Math.PI / 2);
    this.waterMat = waterMaterial(cx, cz);
    const wm = new THREE.Mesh(wg, this.waterMat);
    wm.position.set(cx, yw, cz);
    wm.receiveShadow = true;
    wm.updateMatrix(); wm.matrixAutoUpdate = false;
    scene.add(wm);
    // ---- the crescent moon and the star hanging from its upper horn ----
    const [shape, tip] = crescentShape();
    const mg = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 3, curveSegments: 56 });
    mg.translate(0, 0, -THICK / 2);
    mg.rotateZ(TILT);
    mg.translate(0, y0 + MOON_LOW + R0, 0);
    this.moonMat = moonMaterial(0.42, false);
    this.moon = new THREE.Mesh(mg, this.moonMat);
    this.moon.position.set(cx, 0, cz);
    this.moon.castShadow = true; this.moon.receiveShadow = true;
    this.moon.updateMatrix(); this.moon.matrixAutoUpdate = false;
    scene.add(this.moon);
    const c = Math.cos(TILT), s = Math.sin(TILT);
    const tx = cx + tip[0] * c - tip[1] * s, ty = y0 + MOON_LOW + R0 + tip[0] * s + tip[1] * c;
    const hang = 2.3, starY = ty - hang - 0.85;
    const stg = new THREE.ExtrudeGeometry(starShape(0.85, 0.37), { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
    stg.translate(0, 0, -0.11);
    this.starMat = moonMaterial(1.3, true);
    this.star = new THREE.Mesh(stg, this.starMat);
    this.star.position.set(tx, starY, cz);
    this.star.castShadow = true;
    scene.add(this.star);
    const cg = new THREE.CylinderGeometry(0.02, 0.02, hang + 0.05, 5);
    const cable = new THREE.Mesh(cg, atmoMat(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 }), 'fountainCable'));
    cable.position.set(tx, ty - hang / 2 - 0.05, cz);
    cable.updateMatrix(); cable.matrixAutoUpdate = false;
    scene.add(cable);
    // ---- the jets and bubblers ----
    const J = { pos: [], se: [], jet: [], idx: [] };
    const jet = (sx, sz, ex, ez, peak, j) => {
      const n = 22;
      for (let q = 0; q <= n; q++) {
        const u = q / n, base = J.pos.length / 3;
        const px = sx + (ex - sx) * u, pz = sz + (ez - sz) * u, py = 4 * peak * u * (1 - u);
        for (const sd of [-1, 1]) { J.pos.push(cx + px, yw + py, cz + pz); J.se.push(sx, sz, ex, ez); J.jet.push(u, sd, j, peak); }
        if (q < n) J.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      }
    };
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS) * TAU;
      jet(Math.cos(a) * (RIN - 0.35), Math.sin(a) * (RIN - 0.35), Math.cos(a) * LAND, Math.sin(a) * LAND, PEAK, j);
    }
    for (let j = 0; j < BUB; j++) {
      const a = (j / BUB + 1 / (2 * BUB)) * TAU, r = PL_R + 0.45;
      jet(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * (r + 0.7), Math.sin(a) * (r + 0.7), 1.3, j + JETS);
    }
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute(J.pos, 3));
    jg.setAttribute('aSE', new THREE.Float32BufferAttribute(J.se, 4));
    jg.setAttribute('aJet', new THREE.Float32BufferAttribute(J.jet, 4));
    jg.setIndex(J.idx);
    jg.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, yw + 2.5, cz), RIN + 2);
    this.jetMat = jetMaterial(cx, yw, cz);
    const jm = new THREE.Mesh(jg, this.jetMat);
    jm.renderOrder = 3;
    scene.add(jm);
    // ---- collision: the basin is a low wall all round (walk round it) ----
    statics.add({ kind: 'cyl', x: cx, z: cz, r: RO + 0.1, minY: y0 - 1, maxY: y0 + RIM_H, building: true });
  }

  update() {
    // the star turns slowly on its cable; the jets' daylight follows the sun
    this.star.rotation.y = Math.sin((G.time || 0) * 0.35) * 0.6;
    this.jetMat.uniforms.uDay.value = 0.25 + 0.75 * Math.max(0, 1 - ATMO.uNight.value * 1.4);
    // the street's reflection probe, once it exists: the water and the moon mirror the plaza
    if (!this.probed && G.probe) {
      this.probed = true;
      G.probe.use(this.waterMat, 0.9);
      G.probe.include(this.moon);
    }
  }
}
