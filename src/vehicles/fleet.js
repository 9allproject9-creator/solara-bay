// Fleet: owns every vehicle. Renders all cars of a type with a handful of InstancedMeshes
// (paint / glass / trim / lights / light bar) plus shared tire & rim instances, ground light
// decals and blob shadows. Steps physics in fixed substeps with static + vehicle collisions.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, ATMO, GLSL_FOG_FN, withLamps } from '../engine/shaderlib.js';
import { VTYPES, PAINTS, SPORTS_PAINTS } from './specs.js';
import { buildVehicleModel, wheelGeometries, buildDoorParts, driverBustGeometries } from './models.js';
import { buildBusSign } from './busmodel.js';
import { Vehicle, collideBox, collideCyl, collideVehicles } from './vehicle.js';
import { DENT_PARS, DENT_MAIN, BUMPER_MAIN, GLASS_VERT, DENT_FRAG_PARS, dentFrag } from './carshaders.js';
import { ModelTier, lodFade, lodDiscard } from './carmodels.js';
import { makeBlobTexture, makeGlowTexture } from '../world/textures.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { pick, clamp } from '../core/math.js';

const CAP = 40;
const DEF_SIGN = ['SOLARA BAY', 'TRANSIT'];   // (a bus off its route: parked, or taken)
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// (lamps: on the procedural bodies, or with near set the textured models' taxi sign, which take part in the LOD
// cross-fade from opposite sides; the police light bar stays in both drawings)
function lightMaterial(isBar, near = false) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]);
  const m = new THREE.ShaderMaterial({
    uniforms, fog: true,
    vertexShader: /* glsl */`
      attribute vec3 aCol;
      attribute ${isBar ? 'vec2' : 'vec3'} aLight;
      ${isBar ? '' : 'attribute float aFade;'}
      uniform float uTime;
      varying vec3 vC;
      varying vec3 vWP;
      varying float vFade;
      void main(){
        vFade = ${isBar ? '0.0' : 'aFade'};
        float inten;
        ${isBar ? `
          float left = step(position.x, 0.0);
          float ph = fract(uTime * 2.6);
          float flash = left > 0.5 ? step(ph, 0.5) : step(0.5, ph);
          flash *= 0.6 + 0.4 * step(0.25, fract(uTime * 10.0));
          inten = mix(0.25, 14.0 * flash + 0.3, aLight.x);
        ` : `
          float rear = step(0.5, aCol.r - aCol.g);
          inten = mix(aLight.x, aLight.y, rear);
          // the taxi's roof sign (the only amber part) is a backlit panel, far dimmer than a headlight
          if (aCol.g > 0.6 && aCol.b < 0.6) inten = 0.3 + clamp((aLight.x - 0.6) / 8.4, 0.0, 1.0) * 1.9;
        `}
        vC = aCol * inten;
        ${isBar ? '' : `
          // turn signals: the outer ends of the lamps on that side blink amber (|z| > 1.5: hazards, both sides)
          float side = position.x > 0.0 ? 1.0 : -1.0;
          float sigOn = (abs(aLight.z) > 1.5 ? 1.0 : step(0.5, aLight.z * side)) * step(0.62, abs(position.x)) * step(0.5, fract(uTime * 1.5 + instanceMatrix[3][0] * 0.37));
          vC = mix(vC, vec3(1.0, 0.42, 0.03) * 10.0, sigOn);
        `}
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC;
      varying vec3 vWP;
      varying float vFade;
      ${GLSL_FOG_FN}
      void main(){
        ${lodDiscard(!near)}
        float f = fogFactorAt(vWP); gl_FragColor = vec4(mix(vC, fogColorAt(vWP), f), 1.0);
      }`,
  });
  m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; };
  return m;
}

function makeBeamTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const u = (x / 63) * 2 - 1, v = y / 127;           // v: 0 near car .. 1 far
    const spread = 0.25 + v * 0.75;
    const lat = Math.max(0, 1 - Math.abs(u) / spread);
    const along = Math.sin(Math.min(1, v * 1.2) * Math.PI) * (1 - v * 0.55);
    const a = Math.pow(lat, 1.6) * along;
    const i = (y * 64 + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.floor(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  return t;
}

import { Humanoid, randomPalette, copPalette, COP_VARIANT } from '../actors/humanoid.js';

// plain (non-aperture) materials with crash damage: doors, door glass, trim, turret
function dentMat(base, key, dim, kind) {
  const u = { uDim: { value: dim } };
  return atmoMat(base, key, (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vGlWP; varying vec3 vGlOut;\n' + DENT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;\n' + DENT_MAIN + (kind === 'trim' ? BUMPER_MAIN : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + GLASS_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;\n' + DENT_FRAG_PARS);
    dentFrag(sh, kind);
    lodFade(sh, true);
  });
}

// flying / resting crash debris: body chips, black plastic, glass shards, whole bumpers
const _dq = new THREE.Quaternion(), _dv = new THREE.Vector3(), _de = new THREE.Euler(), _dmx = new THREE.Matrix4(), _dps = new THREE.Vector3(), _dsc = new THREE.Vector3();
class Debris {
  constructor(scene, cap = 260) {
    this.cap = cap;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), atmoMat(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.35 }), 'debris'), cap);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.list = [];
  }
  spawn(x, y, z, vx, vy, vz, sx, sy, sz, color, life = 28, yaw = Math.random() * 6.28) {
    if (this.list.length >= this.cap) this.list.shift();
    _de.set((Math.random() - 0.5) * 2, yaw, (Math.random() - 0.5) * 2);
    this.list.push({ x, y, z, vx, vy, vz, q: new THREE.Quaternion().setFromEuler(_de), w: new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 16), sx, sy, sz, c: new THREE.Color(color), life, rest: false, yaw });
  }
  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const d = L[i];
      d.life -= dt;
      if (d.life <= 0) { L.splice(i, 1); continue; }
      if (d.rest) continue;
      d.vy -= 9.8 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const wl = d.w.length();
      if (wl > 0.01) { _dq.setFromAxisAngle(_dv.copy(d.w).divideScalar(wl), wl * dt); d.q.premultiply(_dq); }
      const gy = groundHeight(d.x, d.z, d.y);
      if (gy < SEA_LEVEL - 0.3 && d.y < SEA_LEVEL) { d.life = Math.min(d.life, 1.5); continue; }
      if (d.y < gy + d.sy * 0.5) {
        d.y = gy + d.sy * 0.5;
        if (d.vy < -1.6) { d.vy *= -0.28; d.vx *= 0.62; d.vz *= 0.62; d.w.multiplyScalar(0.55); }
        else {
          d.vy = 0;
          const k = 1 - Math.min(1, 7 * dt);
          d.vx *= k; d.vz *= k; d.w.multiplyScalar(k);
          if (Math.hypot(d.vx, d.vz) < 0.25) {
            // settle flat on the road, keeping only the heading
            _dv.set(1, 0, 0).applyQuaternion(d.q);
            d.q.setFromAxisAngle(_Y, Math.atan2(-_dv.z, _dv.x));
            d.rest = true;
          }
        }
      }
    }
    const m = this.mesh;
    for (let i = 0; i < L.length; i++) {
      const d = L[i];
      const fade = Math.min(1, d.life / 1.2);
      _dps.set(d.x, d.y, d.z); _dsc.set(d.sx * fade, d.sy * fade, d.sz * fade);
      _dmx.compose(_dps, d.q, _dsc);
      m.setMatrixAt(i, _dmx);
      m.setColorAt(i, d.c);
    }
    m.count = L.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
const _Y = new THREE.Vector3(0, 1, 0);

// swap two corners of every triangle whose winding faces against its stored normal
function fixWinding(g) {
  if (!g || !g.attributes.position || !g.attributes.normal) return;
  const p = g.attributes.position, n = g.attributes.normal, idx = g.index;
  const tri = idx ? idx.count / 3 : p.count / 3;
  const v = (i) => (idx ? idx.getX(i) : i);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3(), nn = new THREE.Vector3();
  let flipped = 0;
  for (let t = 0; t < tri; t++) {
    const i0 = v(t * 3), i1 = v(t * 3 + 1), i2 = v(t * 3 + 2);
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    fn.subVectors(b, a).cross(c.sub(a));
    nn.fromBufferAttribute(n, i0).add(_fwTmp.fromBufferAttribute(n, i1)).add(_fwTmp.fromBufferAttribute(n, i2));
    if (fn.dot(nn) >= 0) continue;
    flipped++;
    if (idx) { idx.setX(t * 3 + 1, i2); idx.setX(t * 3 + 2, i1); continue; }
    for (const k in g.attributes) {
      const at = g.attributes[k];
      if (at.isInstancedBufferAttribute) continue;
      for (let e = 0; e < at.itemSize; e++) { const x = at.array[i1 * at.itemSize + e]; at.array[i1 * at.itemSize + e] = at.array[i2 * at.itemSize + e]; at.array[i2 * at.itemSize + e] = x; }
      at.needsUpdate = true;
    }
  }
  if (idx && flipped) idx.needsUpdate = true;
}
const _fwTmp = new THREE.Vector3();

// paint / glass material that cuts the door aperture out of the body while a door is open, so the real
// cabin (seats, dash, wheel) shows through the opening
function apertureMat(base, ap, key, dim, kind) {
  const u = {
    uAp: { value: new THREE.Vector4(ap.z0 + 0.02, ap.z1 - 0.02, ap.y0 + 0.01, ap.y1) },
    uWin: { value: new THREE.Vector4(ap.zw0 - 0.02, ap.zw1 + 0.02, ap.yw0 - 0.03, ap.yw1 + 0.03) },
    uApX: { value: ap.x },
    uDim: { value: dim },
  };
  return atmoMat(base, key, (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDoor;\nvarying vec3 vLoc;\nvarying vec3 vLocN;\nvarying vec2 vDoor; varying vec3 vGlWP; varying vec3 vGlOut;\n' + DENT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vLocN = normal; vDoor = aDoor;\n' + DENT_MAIN)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + GLASS_VERT);
    dentFrag(sh, kind);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uAp; uniform vec4 uWin; uniform float uApX;\nvarying vec3 vLoc; varying vec3 vLocN; varying vec2 vDoor;\n' + DENT_FRAG_PARS)
      .replace('void main() {', `void main() {
        float sideOpen = vLoc.x > 0.0 ? vDoor.x : vDoor.y;
        if (sideOpen > 0.02 && abs(vLoc.x) > uApX && abs(vLocN.x) > 0.45) {
          bool inDoor = vLoc.z > uAp.x && vLoc.z < uAp.y && vLoc.y > uAp.z && vLoc.y < uAp.w;
          bool inWin = vLoc.z > uWin.x && vLoc.z < uWin.y && vLoc.y > uWin.z && vLoc.y < uWin.w;
          if (inDoor || inWin) discard;
        }`);
    lodFade(sh, true);
  });
}

const _ce = new THREE.Euler(), _cv = new THREE.Vector3();
function carPoint(v, lx, ly, lz) {
  _ce.set(v.pitch + v.visPitch + v.rockP, v.heading, -v.visRoll - v.rockR, 'YXZ');
  _cv.set(lx, ly, lz).applyEuler(_ce);
  return _cv.set(_cv.x + v.x, _cv.y + v.y - v.bounce, _cv.z + v.z);
}

// real (skinned) drivers in the cars closest to the camera; farther cars keep the cheap silhouettes
class DriverPool {
  constructor(scene) { this.scene = scene; this.civ = []; this.cop = []; this.pas = []; }
  make(cop) {
    const h = new Humanoid(cop ? copPalette() : randomPalette(), 1, cop ? COP_VARIANT : null);
    h.root.visible = false;
    h.root.rotation.order = 'YXZ';
    h.mesh.castShadow = false;
    this.scene.add(h.root);
    const o = { h, v: null };
    (cop ? this.cop : this.civ).push(o);
    return o;
  }
  update(dt, cx, cz) {
    const want = [];
    for (const v of G.vehicles) {
      if (!v.driver || v.driver === 'player' || v.jackHide || v.isHeli || !v.seat || v.spec.tank || v.destroyed) continue;
      const d2 = (v.x - cx) ** 2 + (v.z - cz) ** 2;
      if (d2 < 50 * 50) want.push([d2, v]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const keep = new Set(want.slice(0, 12).map((w) => w[1]));
    for (const pool of [this.civ, this.cop]) for (const o of pool) {
      if (o.v && (!keep.has(o.v) || o.v.removed || !o.v.driver || o.v.jackHide)) { o.v.puppet = null; o.v = null; o.h.root.visible = false; }
    }
    for (const v of keep) {
      if (v.puppet) continue;
      const cop = !!(v.driver && v.driver.cop) && v.type === 'police';
      const pool = cop ? this.cop : this.civ;
      let o = pool.find((p) => !p.v);
      if (!o && pool.length < (cop ? 4 : 10)) o = this.make(cop);
      if (!o) continue;
      o.v = v; v.puppet = o;
      if (!cop) { const pal = randomPalette(); for (let i = 0; i < o.h.pal.length && i < pal.length; i++) o.h.pal[i].copy(pal[i]); }
    }
    for (const pool of [this.civ, this.cop]) for (const o of pool) {
      const v = o.v;
      if (!v) continue;
      const st = v.seat;
      o.h.root.position.copy(carPoint(v, st.x, st.y - 0.5, st.z));
      o.h.root.rotation.set(v.pitch + v.visPitch + v.rockP, v.heading, -v.visRoll - v.rockR);
      o.h.root.visible = true;
      o.h.animate(dt, { speed: 0, grounded: true, sit: true, steer: clamp((v.steer || 0) * 2.2, -1, 1) });
    }
    this.passengers(dt, cx, cz);
  }
  // the people riding the buses near the camera (v.riders: { si: seat index into v.seats, pal }), seated, hands on
  // their knees; at most 16 at a time, nearest buses first
  passengers(dt, cx, cz) {
    const near = [];
    for (const v of G.vehicles) {
      if (!v.riders || !v.riders.length || !v.seats || v.destroyed) continue;
      const d2 = (v.x - cx) ** 2 + (v.z - cz) ** 2;
      if (d2 < 48 * 48) near.push([d2, v]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const keep = new Set();
    for (const [, v] of near) for (const r of v.riders) { if (keep.size >= 16) break; keep.add(r); r.v = v; }
    for (const o of this.pas) if (o.r && !keep.has(o.r)) { o.r.pup = null; o.r = null; o.h.root.visible = false; }
    for (const r of keep) {
      if (r.pup) continue;
      let o = this.pas.find((p) => !p.r);
      if (!o && this.pas.length < 16) {
        const h = new Humanoid(randomPalette(), 1, null);
        h.root.visible = false; h.root.rotation.order = 'YXZ'; h.mesh.castShadow = false;
        this.scene.add(h.root);
        o = { h, r: null };
        this.pas.push(o);
      }
      if (!o) continue;
      o.r = r; r.pup = o;
      const pal = r.pal || (r.pal = randomPalette());
      for (let i = 0; i < o.h.pal.length && i < pal.length; i++) o.h.pal[i].copy(pal[i]);
    }
    for (const o of this.pas) {
      const r = o.r;
      if (!r) continue;
      const v = r.v, st = v.seats[r.si];
      o.h.root.position.copy(carPoint(v, st.x, st.y - 0.5, st.z));
      o.h.root.rotation.set(v.pitch + v.visPitch + v.rockP, v.heading + (st.h || 0), -v.visRoll - v.rockR);
      o.h.root.visible = true;
      o.h.animate(dt, { speed: 0, grounded: true, sit: true, bench: true });
    }
  }
}

export class Fleet {
  constructor(scene) {
    this.scene = scene;
    this.paintMat = atmoMat(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.06 }), 'paint');
    this.glassMat = atmoMat(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.045, 0.055), metalness: 0.5, roughness: 0.04, transparent: true, opacity: 0.87, side: THREE.DoubleSide }), 'glass');
    // (the procedural bodies' own materials all take part in the LOD cross-fade, as its far side: every geometry
    // drawn with them carries its type's aFade, and their program keys are their own)
    const far = (sh) => lodFade(sh, true);
    this.cabinMat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 }), 'cabinF', (sh) => {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * mix(0.2, 0.08, uNight);');
      lodFade(sh, true);
    });
    this.glowMat = atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true }), 'glowF', far);
    this.drivers = new DriverPool(scene);
    this.openMat = atmoMat(new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'opening');
    this.interiorMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0x77756f, roughness: 0.92, side: THREE.BackSide }), 'interiorF', far);
    this.trimMat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.55 }), 'trim');
    this.lightMat = lightMaterial(false);
    this.lightMatNear = lightMaterial(false, true);
    this.barMat = lightMaterial(true);
    this.types = {};
    for (const id of Object.keys(VTYPES)) {
      const spec = VTYPES[id];
      const model = buildVehicleModel(spec);
      const t = { id, spec, model, list: [], meshes: {} };
      const mk = (name, geo, mat, shadow) => {
        const m = new THREE.InstancedMesh(geo, mat, CAP);
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = shadow; m.receiveShadow = name === 'paint';
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(m);
        t.meshes[name] = m;
        return m;
      };
      // glass faces whose winding disagrees with their normal were culled from outside (pickup cab windows
      // looked missing): turn those triangles round so front faces point the way the normals do
      fixWinding(model.glass);
      const dp0 = buildDoorParts(spec);
      const ad = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2);
      ad.setUsage(THREE.DynamicDrawUsage);
      model.paint.setAttribute('aDoor', ad);
      model.glass.setAttribute('aDoor', ad);
      t.doorAttr = ad;
      // crash damage attributes, shared by every body part of this type
      const dmgA = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
      t.dentAttrs = [dmgA(), dmgA(), dmgA()];
      t.dmgAttr = dmgA();
      const giveDmg = (g) => { if (!g) return; t.dentAttrs.forEach((a, k) => g.setAttribute(['aDentA', 'aDentB', 'aDentC'][k], a)); g.setAttribute('aDmg', t.dmgAttr); };
      for (const g of [model.paint, model.glass, model.trim, dp0.door, dp0.doorR, dp0.glass, dp0.glassR, model.turret && model.turret.geo]) giveDmg(g);
      // LOD cross-fade (how much of each car this drawing leaves to its textured model; 0 for the types without one)
      t.fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
      t.fadeAttr.setUsage(THREE.DynamicDrawUsage);
      for (const g of [model.paint, model.glass, model.trim, model.lights, model.turret && model.turret.geo, dp0.interior, dp0.cabin, dp0.glow,
        dp0.door, dp0.doorR, dp0.glass, dp0.glassR, dp0.opening, dp0.openingR, dp0.doorIn, dp0.doorInR, dp0.wheel]) if (g) g.setAttribute('aFade', t.fadeAttr);
      const dim = new THREE.Vector4(spec.W / 2, spec.L / 2, spec.gc || 0.15, 0);
      t.paintMat = apertureMat(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.06 }), dp0.ap, 'paintAp', dim, 'paint');
      t.glassMat = apertureMat(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.045, 0.055), metalness: 0.5, roughness: 0.04, transparent: true, opacity: 0.87, side: THREE.DoubleSide }), dp0.ap, 'glassAp', dim, 'glass');
      t.trimMatD = dentMat(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.55 }), 'trimD', dim, 'trim');
      t.doorPaintMat = dentMat(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.06 }), 'paintD', dim, 'paint');
      t.doorGlassMat = dentMat(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.035, 0.045, 0.055), metalness: 0.5, roughness: 0.04, transparent: true, opacity: 0.87, side: THREE.DoubleSide }), 'glassD', dim, 'glass');
      // night: the bodies pick up the street lamps (they were black shapes on lit roads)
      withLamps(t.paintMat, 0.32, 0.16); withLamps(t.doorPaintMat, 0.32, 0.16); withLamps(t.trimMatD, 0.25, 0.06);
      withLamps(t.glassMat, 0.0, 0.12); withLamps(t.doorGlassMat, 0.0, 0.12);
      // the bus: lighter glass, the seats and the people inside show through it
      if (spec.bus) for (const gm of [t.glassMat, t.doorGlassMat]) { gm.opacity = 0.5; gm.color.setRGB(0.05, 0.075, 0.09); }
      // and its destination signs, one instanced mesh per destination (v.sign: [front, back], from its line)
      if (spec.bus) t.signs = new Map();
      const paint = mk('paint', model.paint, t.paintMat, true);
      paint.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
      paint.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mk('glass', model.glass, t.glassMat, false);
      mk('trim', model.trim, t.trimMatD, true);
      const dp = dp0;
      t.doorParts = dp;
      // the procedural steering wheel's rim (a torus, tilted about x and turned about its own axis) for the driver's
      // hands; the textured models bring their own (attachModels)
      const wp = dp.wheelPos;
      dp.rim = wp && wp.y > -1 ? { c: [wp.x, wp.y, wp.z], a: [0, -Math.sin(wp.tilt), Math.cos(wp.tilt)], r: dp.wheelR || 0.175 } : null;
      fixWinding(dp.glass); fixWinding(dp.glassR);
      mk('interior', dp.interior, this.interiorMat, false);
      mk('cabin', dp.cabin, this.cabinMat, false);
      mk('glow', dp.glow, this.glowMat, false);
      const dm = (geo, mat) => {
        const m = new THREE.InstancedMesh(geo, mat, CAP);
        m.count = 0; m.frustumCulled = false; m.castShadow = mat === this.paintMat || mat === t.doorPaintMat;
        // painted door skins take the car's own shadow like the body around them (they used to stand out lighter)
        m.receiveShadow = mat === t.doorPaintMat;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(m);
        return m;
      };
      t.doorMesh = dm(dp.door, t.doorPaintMat);
      t.doorMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
      t.doorGlass = dm(dp.glass, t.doorGlassMat);
      t.opening = dm(dp.opening, this.cabinMat);
      t.doorIn = dm(dp.doorIn, this.cabinMat);
      t.doorMeshR = dm(dp.doorR, t.doorPaintMat);
      t.doorMeshR.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
      t.doorGlassR = dm(dp.glassR, t.doorGlassMat);
      t.openingR = dm(dp.openingR, this.cabinMat);
      t.doorInR = dm(dp.doorInR, this.cabinMat);
      t.wheelMesh = dm(dp.wheel, this.cabinMat);
      t.doorSet = [t.doorMesh, t.doorGlass, t.opening, t.doorIn, t.doorMeshR, t.doorGlassR, t.openingR, t.doorInR, t.wheelMesh];
      if (model.turret) {
        t.turret = dm(model.turret.geo, t.doorPaintMat);
        t.turret.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
      }
      const lg = model.lights;
      const la = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
      la.setUsage(THREE.DynamicDrawUsage);
      lg.setAttribute('aLight', la);
      t.lightAttr = la;
      mk('lights', lg, this.lightMat, false);
      if (model.bar) {
        const ba = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2);
        ba.setUsage(THREE.DynamicDrawUsage);
        model.bar.setAttribute('aLight', ba);
        t.barAttr = ba;
        mk('bar', model.bar, this.barMat, false);
      }
      this.types[id] = t;
    }
    // shared wheels
    const wg = wheelGeometries();
    const WC = CAP * 4 * 6;
    this.wheelFade = new THREE.InstancedBufferAttribute(new Float32Array(WC), 1);
    this.wheelFade.setUsage(THREE.DynamicDrawUsage);
    wg.tire.setAttribute('aFade', this.wheelFade); wg.rim.setAttribute('aFade', this.wheelFade);
    this.tires = new THREE.InstancedMesh(wg.tire, atmoMat(new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 }), 'tireF', far), WC);
    this.rims = new THREE.InstancedMesh(wg.rim, withLamps(atmoMat(new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1.0, roughness: 0.28 }), 'rimF', far), 0.2, 0.1), WC);
    for (const m of [this.tires, this.rims]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
    wg.brake.setAttribute('aFade', this.wheelFade);
    this.brakes = new THREE.InstancedMesh(wg.brake, withLamps(atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 }), 'brakeP', far), 0.2, 0.1), WC);
    this.brakes.count = 0; this.brakes.frustumCulled = false; this.brakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.brakes);
    // blob shadows + headlight beams
    const MAXV = CAP * 6;
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), atmoMat(new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.62, polygonOffset: true, polygonOffsetFactor: -2 })), MAXV);
    this.blobs.count = 0; this.blobs.frustumCulled = false; this.blobs.renderOrder = 2;
    scene.add(this.blobs);
    const beamMat = new THREE.MeshBasicMaterial({ map: makeBeamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1.0, 0.86, 0.62), polygonOffset: true, polygonOffsetFactor: -3 });
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), atmoMat(beamMat, 'beam'), MAXV);
    this.beams.count = 0; this.beams.frustumCulled = false; this.beams.renderOrder = 3;
    this.beams.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXV * 3).fill(1), 3);
    this.beams.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.beams);
    // player headlights (real lights, no shadows)
    this.head = [new THREE.SpotLight(0xffe2b8, 0, 70, 0.42, 0.55, 1.4), new THREE.SpotLight(0xffe2b8, 0, 70, 0.42, 0.55, 1.4)];
    for (const l of this.head) { scene.add(l); scene.add(l.target); }
    // siren flash light near player
    this.sirenLight = new THREE.PointLight(0xff2040, 0, 30, 1.6);
    scene.add(this.sirenLight);
    this.debris = new Debris(scene);
    // NPC driver silhouettes
    const bg = driverBustGeometries();
    const bmat = atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
    this.bustT = new THREE.InstancedMesh(bg.torso, bmat, MAXV);
    this.bustH = new THREE.InstancedMesh(bg.head, bmat, MAXV);
    for (const m of [this.bustT, this.bustH]) {
      m.count = 0; m.frustumCulled = false;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXV * 3).fill(1), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
  }

  spawn(typeId, x, z, heading, color = null) {
    const t = this.types[typeId];
    if (!t || t.list.length >= CAP) return null;
    const spec = t.spec;
    let col = color;
    if (!col) {
      if (spec.taxi) col = '#f2b705';
      else if (spec.police) col = '#ffffff';
      else if (spec.tank) col = '#5b6140';
      else if (spec.bus) col = '#178a94';
      else if (spec.military) col = '#4b5320';
      else if (typeId === 'sports' || typeId === 'super' || typeId === 'muscle') col = pick(SPORTS_PAINTS);
      else col = pick(PAINTS);
    }
    const v = new Vehicle(typeId, x, z, heading, col);
    v.doorL = 0; v.doorTarget = 0; v.doorR = 0; v.doorRTarget = 0;
    v.look = { shirt: new THREE.Color().setHSL(Math.random(), 0.45, 0.25 + Math.random() * 0.3), skin: new THREE.Color(['#e8b896', '#c98f68', '#8d5b3c', '#5c3a24', '#f0cfb2'][Math.floor(Math.random() * 5)]) };
    v.seat = t.doorParts.seat; v.doorPoint = t.doorParts.doorPoint; v.rim = t.doorParts.rim;
    v.slot = t.list.length;
    t.list.push(v);
    G.vehicles.push(v);
    this.applyColor(v);
    t.meshes.paint.count = t.list.length;
    return v;
  }

  // textured models are ready (carmodels.loadCarModels): the types that have one draw it near the camera
  attachModels(models) {
    for (const id in this.types) {
      const t = this.types[id], mdl = t.spec.model && models[t.spec.model];
      if (!mdl || t.tier) continue;
      t.tier = new ModelTier(this.scene, t, mdl, { cap: CAP, lightMat: this.lightMatNear });
      // the driver sits in the model's seat and gets in at its door (the far stand-in is close enough)
      t.doorParts.seat = mdl.meta.seat;
      t.doorParts.doorPoint = mdl.meta.doorPoint;
      t.doorParts.rim = mdl.rim;
      for (const v of t.list) { v.seat = mdl.meta.seat; v.doorPoint = mdl.meta.doorPoint; v.rim = mdl.rim; }
      if (G.probe) for (const [m, k] of t.tier.probeMats()) G.probe.use(m, k);
    }
  }
  probeMats() {
    const out = [];
    for (const t of Object.values(this.types)) if (t.tier) out.push(...t.tier.probeMats());
    return out;
  }

  applyColor(v) {
    const t = this.types[v.type];
    _c.set(v.color);
    if (v.destroyed) _c.setRGB(0.04, 0.035, 0.03);
    v.paintCol = (v.paintCol || new THREE.Color()).copy(_c);
    t.meshes.paint.setColorAt(v.slot, _c);
    t.meshes.paint.instanceColor.needsUpdate = true;
    t.doorMesh.setColorAt(v.slot, _c);
    t.doorMesh.instanceColor.needsUpdate = true;
    t.doorMeshR.setColorAt(v.slot, _c);
    t.doorMeshR.instanceColor.needsUpdate = true;
    if (t.turret) { t.turret.setColorAt(v.slot, _c); t.turret.instanceColor.needsUpdate = true; }
  }
  setColor(v) { this.applyColor(v); }

  // the instanced mesh of one bus destination (made the first time a bus shows it)
  signMesh(t, sign) {
    const key = sign[0] + '|' + sign[1];
    let m = t.signs.get(key);
    if (m) return m;
    const geo = buildBusSign(sign[0], sign[1]);
    if (!geo.getAttribute('aFade')) geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1));
    m = new THREE.InstancedMesh(geo, this.glowMat, CAP);
    m.count = 0; m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(m);
    t.signs.set(key, m);
    return m;
  }

  remove(v) {
    const t = this.types[v.type];
    const i = v.slot;
    const last = t.list.pop();
    if (last !== v) { t.list[i] = last; last.slot = i; this.applyColor(last); }
    v.slot = -1;
    v.removed = true;
    const gi = G.vehicles.indexOf(v);
    if (gi >= 0) G.vehicles.splice(gi, 1);
  }

  update(dt) {
    const vs = G.vehicles;
    if (dt <= 0) return;
    const n = Math.max(1, Math.ceil(dt / (1 / 110)));
    const h = dt / n;
    const statics = G.world.statics;
    const hw = G.world.highway;
    for (let i = 0; i < vs.length; i++) vs[i].stepRock(dt);
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        const idle = !v.driver && !v.ai && v.speed < 0.05 && !v.airborne && Math.abs(v.av) < 0.01 && v.vy === 0;
        v.sleeping = idle && v.age > 1;
        if (v.sleeping) continue;
        v.step(h);
      }
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        if (v.sleeping) continue;
        const r = v.halfL + 1;
        const list = statics.query(v.x - r, v.z - r, v.x + r, v.z + r);
        for (let k = 0; k < list.length; k++) {
          const o = list[k];
          if (o.kind === 'box') collideBox(v, o); else collideCyl(v, o);
        }
        // the oversea highway's parapets and median barrier
        if (hw && (v.x > 1500 || v.x < -1500 || v.z > 1500 || v.z < -1500)) hw.collideVehicle(v);
      }
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
        const a = vs[i], b = vs[j];
        if (a.sleeping && b.sleeping) continue;
        if (collideVehicles(a, b)) { a.sleeping = false; b.sleeping = false; }
      }
    }
    this.debris.update(dt);
    for (const id in this.types) { const tr = this.types[id].tier; if (tr) tr.updateBits(dt); }
    // damage effects
    for (const v of vs) {
      v.age += dt;
      v.doorL += clamp((v.doorTarget || 0) - (v.doorL || 0), -dt * 3.6, dt * 3.6);
      v.doorR += clamp((v.doorRTarget || 0) - (v.doorR || 0), -dt * 3.6, dt * 3.6);
      if (v.spec.bus) v.doorR = v.doorL;   // (the bus's front door: two leaves, both swing out together)
      if (v.destroyed) {
        v.smokeT = (v.smokeT || 0) + dt;
        if (G.fx && v.smokeT < 30 && Math.random() < dt * 12) G.fx.smoke(v.x, v.y + 1.2, v.z, 0.05, 1.6);
        if (G.fx && v.smokeT < 8 && Math.random() < dt * 20) G.fx.fire(v.x + (Math.random() - 0.5), v.y + 1.0, v.z + (Math.random() - 0.5), 1.2);
        continue;
      }
      const hp = v.health / v.maxHealth;
      const [hx, hz] = v.local(0, v.halfL - 0.8);
      if (v.burning > 0) {
        v.burning -= dt;
        if (G.fx && Math.random() < dt * 30) G.fx.fire(hx + (Math.random() - 0.5) * 0.8, v.y + 1.0, hz + (Math.random() - 0.5) * 0.8, 1.0);
        if (G.fx && Math.random() < dt * 10) G.fx.smoke(hx, v.y + 1.4, hz, 0.05, 1.3);
        if (v.burning <= 0) v.explode();
      } else if (hp < 0.4 && G.fx && Math.random() < dt * (hp < 0.2 ? 14 : 6)) {
        G.fx.smoke(hx, v.y + 1.1, hz, hp < 0.2 ? 0.08 : 0.45, 0.8);
      }
      // skid marks / tire smoke
      if (G.fx && !v.airborne && v.slip > 0.45 && v.speed > 4 && !v.onSand) {
        for (const lx of [-v.halfW + 0.25, v.halfW - 0.25]) {
          const [wx, wz] = v.local(lx, -v.b);
          G.fx.skid(v, lx, wx, wz, v.heading, v.slip);
          if (v.slip > 0.8 && Math.random() < dt * 25) G.fx.tireSmoke(wx, v.y + 0.2, wz);
        }
      } else if (G.fx) G.fx.skidBreak(v);
      // wet roads: a mist of spray kicked up behind the wheels (cars near the camera)
      if (G.fx && ATMO.uWet.value > 0.3 && !v.airborne && !v.onSand && Math.abs(v.speed) > 8 && Math.random() < dt * Math.abs(v.speed) * 0.9 * ATMO.uWet.value) {
        const cp = G.camera.position;
        if ((v.x - cp.x) ** 2 + (v.z - cp.z) ** 2 < 70 * 70) {
          const [wx, wz] = v.local((Math.random() < 0.5 ? -1 : 1) * (v.halfW - 0.25), -v.b - 0.3);
          G.fx.spray(wx, v.y + 0.25, wz, -Math.sin(v.heading) * v.speed * 0.15, -Math.cos(v.heading) * v.speed * 0.15);
        }
      }
      if (G.fx && v.onSand && v.speed > 6 && Math.random() < dt * 20) {
        const [wx, wz] = v.local(0, -v.b);
        G.fx.dust(wx, v.y + 0.3, wz);
      }
    }
  }

  // write instance transforms
  sync(camera, dt = 0.016) {
    this.drivers.update(dt, camera.position.x, camera.position.z);
    const night = ATMO.uLampI.value, wet = ATMO.uWet.value;
    const lightsOnBase = night > 0.15 || (G.atmos && G.atmos.w.dark > 0.45);
    let wi = 0, bi = 0, beam = 0, bustN = 0;
    const cx = camera.position.x, cz = camera.position.z;
    let player = null;
    let nearestCop = null, ncd = 1e9;
    const lod = (G.q && G.q.carLod) || 60, lod2 = lod * lod;
    // (the LOD cross-fade runs on real time: paused for photo mode, a car caught halfway would stay dithered)
    const fadeStep = Math.min(0.1, G.rawDt || dt) * 3;
    // (and a camera cut, a jump of more than 8 m in a frame, or lodSnap set, switches every car at once)
    const cut = this.lodSnap || !this._camP || this._camP.distanceToSquared(camera.position) > 64;
    this.lodSnap = false;
    (this._camP || (this._camP = new THREE.Vector3())).copy(camera.position);
    camera.updateMatrixWorld();
    _fr.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const id in this.types) {
      const t = this.types[id];
      const list = t.list;
      const tier = t.tier;
      if (tier) tier.begin();
      if (t.signs) for (const sm of t.signs.values()) sm.count = 0;
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        const y = v.y - v.bounce - (v.sinking > 0 ? Math.min(1.6, v.sinking * 0.6) : 0);
        _e.set(v.pitch + v.visPitch + v.rockP, v.heading, -v.visRoll - v.rockR + (v.destroyed ? 0.05 : 0));
        _q.setFromEuler(_e);
        _p.set(v.x, y, v.z);
        _m.compose(_p, _q, _s);
        // textured model when near the camera and on screen (or close enough for its shadow to matter), else the
        // procedural body; the procedural instances of model-drawn cars collapse to nothing. Crossing the switch
        // distance on screen, a car fades from one to the other in a third of a second (v.lodT: 0 procedural .. 1
        // model, both drawn in between, see lodFade), and a model stays one until 8% farther out, so a car on the
        // line doesn't keep fading back and forth; off screen, or coming onto it, it switches at once
        let f = 0;
        if (tier) {
          const dx = v.x - cx, dz = v.z - cz, d2 = dx * dx + dz * dz;
          const lim = v.lodT > 0 ? lod2 * 1.17 : lod2;
          let vis = false;
          if (d2 < lim * 1.5) { _sph.center.set(v.x, y + 0.8, v.z); _sph.radius = v.halfL + 0.8; vis = _fr.intersectsSphere(_sph); }
          const want = d2 < 225 || (vis && d2 < lim) ? 1 : 0;
          if (!cut && vis && v.lodVis && v.lodT !== undefined) v.lodT = want ? Math.min(1, v.lodT + fadeStep) : Math.max(0, v.lodT - fadeStep);
          else v.lodT = want;
          v.lodVis = vis;
          // (a full tier would drop the car altogether: past its capacity the procedural body stays)
          if (v.lodT > 0 && tier.n >= tier.cap) v.lodT = 0;
          f = v.lodT;
        }
        const drawP = f < 1, near = f > 0;
        t.fadeAttr.setX(i, f);
        // (the police light bar stays: it sits on the fitted roof line, which is the model's)
        for (const k in t.meshes) t.meshes[k].setMatrixAt(i, !drawP && k !== 'bar' ? ZERO : _m);
        if (t.signs && drawP) { const sm = this.signMesh(t, v.sign || DEF_SIGN); if (sm.count < CAP) sm.setMatrixAt(sm.count++, _m); }
        if (!drawP) { for (const dm of t.doorSet) dm.setMatrixAt(i, ZERO); }
        else {
          const h = t.doorParts.hinge, ang = (v.doorL || 0) * 1.15;
          _dm.makeTranslation(h.x, 0, h.z).multiply(_dr.makeRotationY(-ang)).multiply(_dt.makeTranslation(-h.x, 0, -h.z));
          _dm.premultiply(_m);
          t.doorMesh.setMatrixAt(i, _dm);
          t.doorGlass.setMatrixAt(i, _dm);
          t.doorIn.setMatrixAt(i, _dm);
          t.opening.setMatrixAt(i, (v.doorL || 0) > 0.01 ? _m : ZERO);
          const hr = t.doorParts.hingeR, angR = (v.doorR || 0) * 1.15;
          _dm.makeTranslation(hr.x, 0, hr.z).multiply(_dr.makeRotationY(angR)).multiply(_dt.makeTranslation(-hr.x, 0, -hr.z));
          _dm.premultiply(_m);
          t.doorMeshR.setMatrixAt(i, _dm);
          t.doorGlassR.setMatrixAt(i, _dm);
          t.doorInR.setMatrixAt(i, _dm);
          t.openingR.setMatrixAt(i, (v.doorR || 0) > 0.01 ? _m : ZERO);
          t.doorAttr.setXY(i, v.doorL || 0, v.doorR || 0);
          const wp = t.doorParts.wheelPos;
          _dm.makeTranslation(wp.x, wp.y, wp.z).multiply(_dr.makeRotationX(wp.tilt)).multiply(_dt.makeRotationZ(-(v.steer || 0) * 6.5));
          _dm.premultiply(_m);
          t.wheelMesh.setMatrixAt(i, _dm);
        }
        if (t.turret) {
          const pv = t.model.turret.pivot;
          _dm.makeTranslation(pv.x, pv.y, pv.z).multiply(_dr.makeRotationY((v.turretYaw ?? v.heading) - v.heading));
          _dm.premultiply(_m);
          t.turret.setMatrixAt(i, _dm);
        }
        if (v.driver && v.driver !== 'player' && !v.jackHide && !v.puppet && bustN < this.bustT.instanceMatrix.count) {
          const dx = v.x - cx, dz = v.z - cz;
          if (dx * dx + dz * dz < 140 * 140) {
            const st = v.seat;
            _dt.makeTranslation(st.x, st.y, st.z).premultiply(_m);
            this.bustT.setMatrixAt(bustN, _dt); this.bustH.setMatrixAt(bustN, _dt);
            this.bustT.setColorAt(bustN, v.look.shirt); this.bustH.setColorAt(bustN, v.look.skin);
            bustN++;
          }
        }
        // crash damage
        {
          const D = v.dents;
          for (let k = 0; k < 3; k++) { const d = D && D[k]; t.dentAttrs[k].setXYZW(i, d ? d.x : 0, d ? d.y : 0, d ? d.z : 0, d ? d.s : 0); }
          const gb = v.destroyed ? 1 : Math.max(0, Math.min(0.85, (1 - v.health / v.maxHealth - 0.5) * 2));
          t.dmgAttr.setXYZW(i, v.bumperF || 0, v.bumperR || 0, gb, 0);
        }
        // lights
        if (v.lightsParked && (v.speed > 1.5 || v.inThrottle > 0 || v.inBrake > 0 || v.inSteer)) v.lightsParked = false;
        v.lightsOn = lightsOnBase && !v.destroyed && (v.driver || v.ai) && !v.lightsParked;
        const front = v.destroyed || v.lightsBrokenF ? 0 : v.lightsOn ? 9 : 0.6;
        const rear = v.destroyed || v.lightsBrokenR ? 0 : (v.braking ? 3.6 + 5.4 * night : v.lightsOn ? 3.2 : 0.4);
        // (signal from the traffic AI: +1 left, -1 right, 2 hazards)
        const signal = v.destroyed ? 0 : (v.ai && v.ai.signal) || (v.alarmT > 0 ? 2 : 0);
        t.lightAttr.setXYZ(i, front, rear, signal);
        if (t.barAttr) t.barAttr.setXY(i, v.siren ? 1 : 0, 0);
        if (near) {
          _L[0] = front; _L[1] = rear; _L[2] = signal; _L[3] = v.destroyed || v.lightsBrokenR || !v.reversing ? 0 : 4.5;
          tier.add(v, _m, _L, 1 - f);
        }
        // wheels (model-drawn cars bring their own)
        const spec = v.spec;
        if (drawP) for (const w of t.model.wheels) {
          if (wi >= this.tires.instanceMatrix.count) break;
          this.wheelFade.setX(wi, f);
          _m2.identity();
          const steer = w.front ? v.steer : 0;
          _e.set(0, steer, 0); _q.setFromEuler(_e);
          _p.set(w.x, w.y + v.bounce * 0.6, w.z);
          _s.set(spec.wr, spec.wr, spec.wr);
          // (the brakes steer but don't spin; a right wheel's are turned over about the forward axis, so the caliper
          // stays at the back)
          _qB.copy(_q); if (w.right) _qB.multiply(_ZF);
          this.brakes.setMatrixAt(wi, _mB.compose(_p, _qB, _s).premultiply(_m));
          _q.multiply(_wq.setFromAxisAngle(_X, v.wheelSpin));
          if (w.right) _q.multiply(_FLIP);
          _m2.compose(_p, _q, _s);
          _s.set(1, 1, 1);
          _m2.premultiply(_m);
          this.tires.setMatrixAt(wi, _m2);
          this.rims.setMatrixAt(wi, _m2);
          wi++;
        }
        // blob shadow
        const gy = groundHeight(v.x, v.z, v.y + 0.3);
        _e.set(0, v.heading, 0); _q.setFromEuler(_e);
        _p.set(v.x, gy + 0.03, v.z);
        _m2.compose(_p, _q, _s.set(v.spec.W * 1.25, 1, v.spec.L * 1.12));
        _s.set(1, 1, 1);
        this.blobs.setMatrixAt(bi++, _m2);
        // headlight beams on the ground
        if (v.lightsOn && !v.airborne) {
          const dx = v.x - cx, dz = v.z - cz;
          if (dx * dx + dz * dz < 250 * 250) {
            // on wet asphalt the headlight glare runs much farther ahead
            const [bx, bz] = v.local(0, v.halfL);
            _p.set(bx, groundHeight(bx, bz) + 0.04, bz);
            _m2.compose(_p, _q, _s.set(8.5, 1, 26 * (1 + wet * 0.6)));
            _s.set(1, 1, 1);
            this.beams.setColorAt(beam, _c.setRGB(1.0 + wet * 0.5, 0.9 + wet * 0.45, 0.72 + wet * 0.36));
            this.beams.setMatrixAt(beam++, _m2);
            // and the tail lights smear red behind the car (brighter while braking)
            // (a thin streak under each lamp, running toward the viewer as a reflection does)
            const br = (v.braking ? 0.7 : 0.26) * wet;
            for (const sx of [-0.36, 0.36]) {
              if (wet <= 0.1 || v.lightsBrokenR || beam >= this.beams.instanceMatrix.count - 1) break;
              const [tx, tz] = v.local(sx * v.spec.W, -v.halfL);
              _p.set(tx, groundHeight(tx, tz) + 0.045, tz);
              _e.set(0, Math.atan2(cx - tx, cz - tz), 0); _qT.setFromEuler(_e);
              _m2.compose(_p, _qT, _s.set(0.6, 1, 6.5 * wet));
              _s.set(1, 1, 1);
              this.beams.setColorAt(beam, _c.setRGB(1.1 * br, 0.05 * br, 0.035 * br));
              this.beams.setMatrixAt(beam++, _m2);
            }
          }
        }
        if (v.driver === 'player') player = v;
        if (v.siren) {
          const d = (v.x - cx) ** 2 + (v.z - cz) ** 2;
          if (d < ncd) { ncd = d; nearestCop = v; }
        }
      }
      for (const k in t.meshes) {
        const m = t.meshes[k];
        m.count = list.length;
        m.instanceMatrix.needsUpdate = true;
      }
      for (const m of t.doorSet) { m.count = list.length; m.instanceMatrix.needsUpdate = true; m.visible = list.length > 0; }
      for (const k in t.meshes) t.meshes[k].visible = list.length > 0;
      t.doorAttr.needsUpdate = true; t.fadeAttr.needsUpdate = true;
      for (const a of t.dentAttrs) a.needsUpdate = true;
      t.dmgAttr.needsUpdate = true;
      if (t.turret) { t.turret.count = list.length; t.turret.instanceMatrix.needsUpdate = true; }
      if (t.signs) for (const sm of t.signs.values()) { sm.instanceMatrix.needsUpdate = true; sm.visible = sm.count > 0; }
      t.lightAttr.needsUpdate = true;
      if (t.barAttr) t.barAttr.needsUpdate = true;
      if (tier) tier.end();
    }
    this.bustT.count = bustN; this.bustH.count = bustN;
    for (const m of [this.bustT, this.bustH]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.tires.count = wi; this.rims.count = wi; this.brakes.count = wi;
    this.tires.instanceMatrix.needsUpdate = true; this.rims.instanceMatrix.needsUpdate = true; this.brakes.instanceMatrix.needsUpdate = true; this.wheelFade.needsUpdate = true;
    this.blobs.count = bi; this.blobs.instanceMatrix.needsUpdate = true;
    this.beams.count = beam; this.beams.instanceMatrix.needsUpdate = true;
    if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true;
    this.beams.material.opacity = 1;
    this.beams.visible = beam > 0;
    this.beams.material.color.setScalar(night * 1.25);

    // player headlights
    const on = player && player.lightsOn;
    for (let k = 0; k < 2; k++) {
      const l = this.head[k];
      l.intensity = on ? 160 : 0;
      if (on) {
        const [lx, lz] = player.local(k ? 0.6 : -0.6, player.halfL);
        l.position.set(lx, player.y + 0.75, lz);
        const [tx, tz] = player.local(k ? 1.2 : -1.2, player.halfL + 20);
        l.target.position.set(tx, player.y - 1.5, tz);
        l.target.updateMatrixWorld();
      }
    }
    // siren light
    if (nearestCop && ncd < 120 * 120) {
      // red / blue alternating wash (was a 90-strength hard strobe that whited out the street at night)
      const ph = Math.floor(G.time * 4.2) % 2;
      this.sirenLight.color.setHex(ph ? 0xff1a30 : 0x2a55ff);
      this.sirenLight.intensity = 28 * (0.45 + 0.55 * (ATMO.uNight.value)) * (0.75 + 0.25 * Math.sin(G.time * 26));
      this.sirenLight.position.set(nearestCop.x, nearestCop.y + 2.2, nearestCop.z);
    } else this.sirenLight.intensity = 0;
  }
}

const _X = new THREE.Vector3(1, 0, 0);
const _dm = new THREE.Matrix4(), _dr = new THREE.Matrix4(), _dt = new THREE.Matrix4();
const _wq = new THREE.Quaternion();
const _FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), _qT = new THREE.Quaternion();
const _ZF = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI), _qB = new THREE.Quaternion(), _mB = new THREE.Matrix4();
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere(), _L = [0, 0, 0, 0];
