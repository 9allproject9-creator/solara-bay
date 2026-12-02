// Textured car models for the cars near the camera: Daniel Zhabotinsky's "Low poly model" cars (CC BY 4.0, see
// CAR_META.cars[id].credit), converted by tools/carconvert.js into docs/assets/cars/. Each vehicle type that has a
// model gets a ModelTier: instanced meshes for the body parts, wheels, steering wheel and the two front doors, filled
// every frame with the cars of that type that are close to the camera and on screen. The procedural bodies of
// fleet.js stay for the rest (their proportions are fitted to the models, see specs.js), and for everything while
// the files load or if they can't be loaded.
//
// Doors: the models have no separate doors, so the converter describes each front door as a region of the side
// (between the seams of the body panels). While a door is open the body materials discard that region and a copy
// of the same triangles, clipped to the region, swings on the hinge.
//
// Per-vertex `aux` (from the converter): x baked ambient occlusion, y door flag (0 never part of a door, 1 part of
// it inside the door region, 2 the whole piece belongs to the door on its side: mirrors, handles), z bumper
// (1 front, 2 rear), w lamp kind (1 head, 2 tail / brake, 3 reverse, 4 indicator).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATMO, atmoMat, withLamps, softGlints } from '../engine/shaderlib.js';
import { CAR_META } from './specs.js';
import { DENT_PARS, DENT_MAIN, GLASS_VERT, DENT_FRAG_PARS, dentFrag } from './carshaders.js';

const BASES = ['assets/cars/', 'https://9allproject9-creator.github.io/solara-bay/assets/cars/'];

// ---------------------------------------------------------------- loading
async function fetchAsset(file) {
  let err = null;
  for (const b of BASES) {
    try {
      const r = await fetch(b + file);
      if (r.ok) return r;
      err = new Error(r.status + ' ' + file);
    } catch (e) { err = e; }
  }
  throw err;
}

// <id>.bin: u32 magic "SBC1", u32 header length, JSON header, then 4-byte aligned blocks (quantized positions,
// normals, uvs, aux bytes, indices) per part
function parseBin(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x31434253) throw new Error('not a car file');
  const hl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl, out = {};
  for (const [name, h] of Object.entries(head.geoms)) {
    const n = h.n;
    const P = new Int16Array(buf, base + h.pos, n * 3), N = new Int16Array(buf, base + h.nrm, n * 3), U = new Uint16Array(buf, base + h.uv, n * 2);
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const sc = [0, 1, 2].map((k) => Math.max(1e-6, h.max[k] - h.min[k]) / 65535);
    for (let i = 0; i < n * 3; i++) { const k = i % 3; pos[i] = h.min[k] + (P[i] + 32768) * sc[k]; nrm[i] = N[i] / 32767; }
    for (let i = 0; i < n * 2; i++) { const k = i & 1; uv[i] = h.u0[k] + (U[i] / 65535) * (h.u1[k] - h.u0[k]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(buf.slice(base + h.aux, base + h.aux + n * 4)), 4, true));
    g.setIndex(new THREE.BufferAttribute((h.w === 2 ? new Uint16Array(buf, base + h.idx, h.i) : new Uint32Array(buf, base + h.idx, h.i)).slice(), 1));
    g.computeBoundingSphere();
    out[name] = g;
  }
  return out;
}

const texCache = new Map();
function loadTex(file, srgb) {
  const key = file + (srgb ? ':s' : ':l');
  if (!texCache.has(key)) texCache.set(key, (async () => {
    const blob = await (await fetchAsset(file)).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new THREE.Texture(bmp);
    t.flipY = false; // glTF texture space (the converter keeps the source uvs)
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  })());
  return texCache.get(key);
}
// texture slot -> sRGB colour data or not
const SLOTS = { glass: true, trimB: true, trimMR: false, intB: true, intMR: false, tireB: true, tireMR: false, plate: true, badge: true };
async function loadTextures(tex) {
  const out = {};
  await Promise.all(Object.entries(tex).map(async ([slot, file]) => { if (slot in SLOTS) out[slot] = await loadTex(file, SLOTS[slot]); }));
  return out;
}

// every model in CAR_META, in parallel; models that fail are left out (their types keep the procedural body)
export async function loadCarModels(onProgress) {
  const ids = Object.keys(CAR_META.cars);
  const out = {};
  let done = 0;
  await Promise.all(ids.map(async (id) => {
    const meta = CAR_META.cars[id];
    try {
      const [buf, tex] = await Promise.all([fetchAsset(meta.file).then((r) => r.arrayBuffer()), loadTextures(meta.tex)]);
      out[id] = new CarModel(id, meta, parseBin(buf), tex);
    } catch (e) { console.warn('car model', id, e); }
    done++;
    if (onProgress) onProgress(done / ids.length);
  }));
  return out;
}

// ---------------------------------------------------------------- shaders
// bumpers come flagged from the converter (aux.z): they sag on the side that was hit and drop off when broken
const BUMPER_AUX = /* glsl */`
  {
    float bp = floor(aux.z * 255.0 + 0.5);
    if (bp > 0.5) {
      float side = 0.5 + 0.5 * clamp(position.x / max(uDim.x, 0.1), -1.0, 1.0);
      float dr = bp < 1.5 ? aDmg.x : aDmg.y;
      if (dr > 1.5) transformed = vec3(0.0, -60.0, 0.0);
      else if (bp < 1.5) { transformed.y -= dr * 0.3 * side; transformed.z += dr * 0.09; }
      else { transformed.y -= dr * 0.3 * (1.0 - side); transformed.z -= dr * 0.09; }
    }
  }`;
// lamp glow per vertex (aLight: head, tail / brake, indicator signal, reverse); indicators blink amber on their side
// (+x is the left side), both sides for hazards
const LAMP_VERT = /* glsl */`
  {
    float kd = floor(aux.w * 255.0 + 0.5);
    float I = 0.0; vec3 T = vec3(1.0);
    if (kd > 0.5 && kd < 1.5) I = aLight.x;
    else if (kd > 1.5 && kd < 2.5) I = aLight.y;
    else if (kd > 2.5 && kd < 3.5) I = aLight.w;
    else if (kd > 3.5) {
      float sd = position.x > 0.0 ? 1.0 : -1.0;
      float on = (abs(aLight.z) > 1.5 ? 1.0 : step(0.5, aLight.z * sd));
      #ifdef USE_INSTANCING
        on *= step(0.5, fract(uTime * 1.5 + instanceMatrix[3][0] * 0.37));
      #endif
      I = 0.06 + on * 7.0; T = vec3(1.0, 0.55, 0.12);
    }
    vLampI = I; vLampT = T;
  }`;
// is this fragment part of a front door? (the region in z / y between the panel seams, minus the wheel arch, plus
// the window; only the side skin counts, or for the cabin the door card facing in)
const doorFn = (int) => /* glsl */`
bool carDoorPart() {
  if (vCut > 1.5) return true;
  if (vCut < 0.5) return false;
  ${int ? 'if (!(vLocN.x * sign(vLoc.x) < -0.45 && abs(vLoc.x) > uXi)) return false;' : 'if (!(abs(vLocN.x) > 0.45 && abs(vLoc.x) > uApX)) return false;'}
  bool d = vLoc.z > uAp.x && vLoc.z < uAp.y && vLoc.y > uAp.z && vLoc.y < uAp.w && length(vLoc.zy - uArch.xy) > uArch.z;
  bool w = vLoc.z > uWin.x && vLoc.z < uWin.y && vLoc.y > uWin.z && vLoc.y < uWin.w;
  return d || w;
}`;

// Cabin light (carMat o.fill). The game's light is mostly sun with a low sky ambient, and under the roof the sun
// is gone, so a cabin lit only by the ambient goes black (the eye would adapt: from the driver's seat a dashboard
// reads fine). The fill is that adaptation: a share of the cabin's own colour, day / night, set every frame.
export const CAB = { uCabFill: { value: 0.5 }, day: 7, night: 0.15 };
// the source interiors are textured near black (about 1 % reflectance): brought up to dark plastic / fabric
const INT_GAIN = 2.6;

// o: kind ('paint' | 'glass' | 'lamps' | 'trim' | 'int' | 'plate' | 'wheel'), door (0 none, 1 body: cut while open,
// 2 door copy: only the door), dmg (dents / bumpers / shattering), lamp (glow), burnt (dark when burnt out),
// police (two-tone paint), fill (cabin self-light so it doesn't go black behind tinted glass)
function carMat(base, key, u, o) {
  return atmoMat(base, key, (sh) => {
    Object.assign(sh.uniforms, u);
    if (o.fill) sh.uniforms.uCabFill = CAB.uCabFill;
    let vp = 'attribute vec4 aux;\nvarying float vAO;\nvarying vec3 vLoc;\nvarying vec3 vLocN;\n';
    let vm = 'vAO = aux.x; vLoc = position; vLocN = normal;\n';
    let fp = 'varying float vAO;\nvarying vec3 vLoc;\nvarying vec3 vLocN;\n', fm = '';
    if (o.door) {
      vp += 'varying float vCut;\n'; vm += 'vCut = floor(aux.y * 255.0 + 0.5);\n';
      fp += 'varying float vCut;\nuniform vec4 uAp; uniform vec4 uWin; uniform vec3 uArch; uniform float uApX; uniform float uXi;\n' + doorFn(o.kind === 'int');
      if (o.door === 1) {
        vp += 'attribute vec2 aDoor;\nvarying vec2 vDoor;\n'; vm += 'vDoor = aDoor;\n'; fp += 'varying vec2 vDoor;\n';
        fm += 'if ((vLoc.x > 0.0 ? vDoor.x : vDoor.y) > 0.5 && carDoorPart()) discard;\n';
      } else fm += 'if (!carDoorPart()) discard;\n';
    }
    if (o.dmg) {
      vp += 'varying vec3 vGlWP; varying vec3 vGlOut; varying float vBurnt;\n' + DENT_PARS;
      vm += DENT_MAIN + BUMPER_AUX + '\nvBurnt = aDmg.w;\n';
      fp += DENT_FRAG_PARS + '\nvarying float vBurnt;\n';
    }
    if (o.lamp) {
      vp += 'attribute vec4 aLight;\nuniform float uTime;\nflat varying float vLampI;\nflat varying vec3 vLampT;\n'; vm += LAMP_VERT;
      fp += 'flat varying float vLampI;\nflat varying vec3 vLampT;\n';
    }
    if (o.police) fp += 'uniform vec4 uTone; uniform float uRoofY;\n';
    if (o.fill) fp += 'uniform float uCabFill;\n';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + vp)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vm);
    if (o.dmg) {
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + GLASS_VERT);
      dentFrag(sh, o.kind === 'paint' ? 'paint' : o.kind === 'glass' ? 'glass' : 'other');
    }
    let col = '';
    // police: black body, white doors and roof (instance colour is white)
    if (o.police) col += `
      {
        bool side = abs(vLocN.x) > 0.3 && vLoc.y > uTone.z && vLoc.y < uTone.w && vLoc.z > uTone.x && vLoc.z < uTone.y;
        bool roof = vLoc.y > uRoofY && vLocN.y > 0.5;
        if (!(side || roof)) diffuseColor.rgb *= 0.035;
      }`;
    if (o.burnt) col += '\ndiffuseColor.rgb *= mix(1.0, 0.07, vBurnt);';
    let em = '';
    // o.gain brightens the dark diffuse colours only (up to 0.3; the metal parts of the texture keep their F0), and
    // the fill stops at the level of dark plastic, so pale parts (a white mirror face) don't glow
    const gain = (o.gain || 1).toFixed(3);
    if (o.lamp) em += '\ntotalEmissiveRadiance += diffuseColor.rgb * vLampT * vLampI;';
    if (o.fill) em += `\ntotalEmissiveRadiance += min(diffuseColor.rgb * ${gain}, vec3(0.08)) * (1.0 - metalnessFactor) * uCabFill * (0.4 + 0.6 * vAO);`;
    // the cabin is lit by what comes through the windows and bounces off the seats, dash and door cards, which the
    // baked occlusion (everything it hits counts as black) can't see: inside, it only takes part of the light away
    const aoExpr = o.fill ? '0.3 + 0.7 * vAO' : 'vAO';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fp)
      .replace('void main() {', 'void main() {\n' + fm)
      .replace('#include <color_fragment>', '#include <color_fragment>' + col)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + em)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>' + (o.gain ? `\nmaterial.diffuseColor = min(material.diffuseColor * ${gain}, max(material.diffuseColor, vec3(0.3)));` : ''))
      // baked occlusion: fully on the ambient / reflected light, a little on the sun (contact shadows the shadow map
      // can't resolve: wheel wells, sills, under the bumpers)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        {
          float aoK = ${aoExpr};
          reflectedLight.indirectDiffuse *= aoK;
          reflectedLight.indirectSpecular *= mix(1.0, aoK, 0.85);
          reflectedLight.directDiffuse *= mix(1.0, aoK, 0.4);
          reflectedLight.directSpecular *= mix(1.0, aoK, 0.4);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= aoK;
          #endif
        }`);
    softGlints(sh);
  });
}

// ---------------------------------------------------------------- one loaded model
class CarModel {
  constructor(id, meta, geoms, tex) {
    this.id = id; this.meta = meta; this.geoms = geoms; this.tex = tex;
    const d = meta.door, dims = meta.dims;
    this.u = {
      uDim: { value: new THREE.Vector4(dims.W / 2, dims.L / 2, dims.gc, 0) },
      uAp: { value: new THREE.Vector4(...d.ap) },
      uWin: { value: new THREE.Vector4(...d.win) },
      uArch: { value: new THREE.Vector3(...d.arch) },
      uApX: { value: d.x },
      uXi: { value: d.xi },
    };
    // police paint: the white band covers both doors (front door seam back to the rear wheel arch), below the windows
    const zr = Math.min(...meta.wheels.map((w) => w.z));
    this.uPol = Object.assign({}, this.u, {
      uTone: { value: new THREE.Vector4(zr + dims.wr + 0.16, d.ap[1], dims.gc + 0.14, d.ap[3] - 0.01) },
      uRoofY: { value: meta.prof.roofY - 0.1 },
    });
    this.mats = {};
  }
  mat(kind, variant = '') {
    const k = kind + variant;
    return this.mats[k] || (this.mats[k] = this.makeMat(kind, variant));
  }
  makeMat(kind, variant) {
    const T = this.tex, M = this.meta.mat || {}, u = this.u;
    const f = (g, key, dflt) => (M[g] && M[g][key] !== undefined ? M[g][key] : dflt);
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const copy = kind.endsWith('Copy') ? 2 : 1;
    switch (kind) {
      case 'paint': case 'paintCopy': {
        const pol = variant === 'pol';
        const m = carMat(new THREE.MeshPhysicalMaterial({ metalness: 0.42, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.06 }), 'cm_' + kind + (pol ? '_pol' : ''), pol ? this.uPol : u, { kind: 'paint', door: copy, dmg: true, police: pol });
        return withLamps(m, 0.32, 0.16);
      }
      case 'trim': case 'trimCopy': // (variant 'cab': a cabin part drawn with the trim texture, the steering wheel)
        return withLamps(carMat(std({ map: T.trimB, metalnessMap: T.trimMR, roughnessMap: T.trimMR, metalness: f('trim', 'm', 1), roughness: f('trim', 'r', 1) }), 'cm_' + kind + variant, u, { kind: 'trim', door: copy, dmg: true, burnt: true, fill: variant === 'cab' }), 0.25, 0.06);
      case 'glass': case 'glassCopy': {
        const c = f('glass', 'c', [1, 1, 1, 0.8]);
        return withLamps(carMat(std({ map: T.glass, color: new THREE.Color(c[0], c[1], c[2]), transparent: true, opacity: c[3], metalness: f('glass', 'm', 0), roughness: f('glass', 'r', 0.06), side: THREE.DoubleSide }), 'cm_' + kind, u, { kind: 'glass', door: copy, dmg: true, lamp: copy === 1 }), 0.0, 0.12);
      }
      case 'interior': case 'intCopy': // (a little of the street lamps' light gets in through the windows)
        return withLamps(carMat(std({ map: T.intB, metalnessMap: T.intMR, roughnessMap: T.intMR, metalness: f('interior', 'm', 1), roughness: f('interior', 'r', 1) }), 'cm_' + kind, u, { kind: 'int', door: copy, dmg: true, burnt: true, fill: true, gain: INT_GAIN }), 0.15, 0.0);
      case 'lamps': case 'lampsCopy':
        return carMat(std({ map: T.glass, metalness: f('lamps', 'm', 0), roughness: f('lamps', 'r', 0.06) }), 'cm_' + kind, u, { kind: 'lamps', door: copy, dmg: true, lamp: copy === 1, burnt: true });
      case 'plate':
        return carMat(std({ map: T.plate, alphaTest: 0.5, metalness: f('plate', 'm', 0), roughness: Math.max(0.3, f('plate', 'r', 0.3)) }), 'cm_plate', u, { kind: 'plate', dmg: true, burnt: true });
      case 'badge':
        return carMat(std({ map: T.badge, alphaTest: 0.4, metalness: f('badge', 'm', 0.8), roughness: f('badge', 'r', 0.11) }), 'cm_badge', u, { kind: 'plate', dmg: true, burnt: true });
      case 'wheel':
        return withLamps(carMat(std({ map: T.tireB, metalnessMap: T.tireMR, roughnessMap: T.tireMR, metalness: f('wheel', 'm', 0.9), roughness: f('wheel', 'r', 1) }), 'cm_wheel', u, { kind: 'wheel' }), 0.2, 0.1);
    }
    throw new Error('car material ' + kind);
  }
}

// ---------------------------------------------------------------- per vehicle type: the near-camera instances
const _mA = new THREE.Matrix4(), _mB = new THREE.Matrix4(), _mC = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _X = new THREE.Vector3(1, 0, 0);
const _FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const WHITE = new THREE.Color(1, 1, 1);
const DENT_NAMES = ['aDentA', 'aDentB', 'aDentC'];

function shareGeo(g) {
  const o = new THREE.BufferGeometry();
  for (const k in g.attributes) o.setAttribute(k, g.attributes[k]);
  o.setIndex(g.index);
  o.boundingSphere = g.boundingSphere;
  return o;
}
function writeDmg(dents, dmg, i, v) {
  const D = v.dents;
  for (let k = 0; k < 3; k++) { const d = D && D[k]; dents[k].setXYZW(i, d ? d.x : 0, d ? d.y : 0, d ? d.z : 0, d ? d.s : 0); }
  const gb = v.destroyed ? 1 : Math.max(0, Math.min(0.85, (1 - v.health / v.maxHealth - 0.5) * 2));
  dmg.setXYZW(i, v.bumperF || 0, v.bumperR || 0, gb, v.destroyed ? 1 : 0);
}

// roof sign of the taxis (drawn with the fleet's lamp shader: amber, lit with the headlights)
function taxiSign(prof) {
  const box = (g, c) => {
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(c, i * 3);
    if (g.attributes.uv) g.deleteAttribute('uv');
    g.setAttribute('aCol', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const z = (prof.zWT + prof.zRR) / 2, y = prof.roofY;
  return mergeGeometries([
    box(new THREE.BoxGeometry(0.5, 0.03, 0.2).translate(0, y + 0.015, z), [0.02, 0.02, 0.02]),
    box(new RoundedBoxGeometry(0.62, 0.17, 0.25, 2, 0.035).translate(0, y + 0.11, z), [1.0, 0.86, 0.42]),
  ], false);
}

export class ModelTier {
  // t: the fleet's vehicle type record, model: a CarModel, opts: { cap, lightMat }
  constructor(scene, t, model, opts) {
    const cap = this.cap = opts.cap;
    this.model = model;
    this.cab = CAB; // (for tuning from the console)
    const meta = this.meta = model.meta;
    this.steerP = new THREE.Vector3(...meta.steer.p);
    this.steerA = new THREE.Vector3(...meta.steer.a).normalize();
    this.all = [];
    this.n = 0; this.nl = 0; this.nr = 0;
    const ia = (k, n = cap) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aDoor = ia(2); this.aLight = ia(4); this.dents = [ia(4), ia(4), ia(4)]; this.dmg = ia(4);
    this.side = { L: { dents: [ia(4), ia(4), ia(4)], dmg: ia(4) }, R: { dents: [ia(4), ia(4), ia(4)], dmg: ia(4) } };
    const G = model.geoms;
    const variant = t.spec.police ? 'pol' : '';
    const mk = (geo, mat, n, shadow, recv) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0; m.visible = false; m.frustumCulled = false;
      m.castShadow = shadow; m.receiveShadow = recv;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      this.all.push(m);
      return m;
    };
    const bodyGeo = (g) => {
      const o = shareGeo(g);
      o.setAttribute('aDoor', this.aDoor); o.setAttribute('aLight', this.aLight); o.setAttribute('aDmg', this.dmg);
      this.dents.forEach((a, k) => o.setAttribute(DENT_NAMES[k], a));
      return o;
    };
    // body: one instance per car
    this.body = [];
    const part = (name, kind, shadow, recv, v = '') => {
      if (!G[name]) return null;
      const m = mk(bodyGeo(G[name]), model.mat(kind, v), cap, shadow, recv);
      this.body.push(m);
      return m;
    };
    this.paint = part('paint', 'paint', true, true, variant);
    this.paint.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    this.paint.instanceColor.setUsage(THREE.DynamicDrawUsage);
    part('trim', 'trim', true, true);
    part('interior', 'interior', false, true);
    part('lamps', 'lamps', false, true);
    part('plate', 'plate', false, true);
    part('badge', 'badge', false, true);
    this.steer = mk(bodyGeo(G.steer), meta.steerTex === 'trim' ? model.mat('trim', 'cab') : model.mat('interior'), cap, false, true);
    part('glass', 'glass', false, false);
    // wheels: four per car (the model's front-left wheel, hub-centred; turned round for the right side)
    this.wheel = mk(G.wheel, model.mat('wheel'), cap * 4, true, true);
    // front doors: copies of the door region, one instance per open door
    const doorSet = (S) => {
      const at = this.side[S], list = [];
      const out = { list, paint: null };
      for (const [p, kind, shadow, recv] of [['paint', 'paintCopy', true, true], ['trim', 'trimCopy', true, true], ['int', 'intCopy', false, true], ['lamps', 'lampsCopy', false, true], ['glass', 'glassCopy', false, false]]) {
        const g0 = G['d' + S + '_' + p];
        if (!g0) continue;
        const g = shareGeo(g0);
        g.setAttribute('aDmg', at.dmg);
        at.dents.forEach((a, k) => g.setAttribute(DENT_NAMES[k], a));
        const m = mk(g, model.mat(kind, p === 'paint' ? variant : ''), cap, shadow, recv);
        if (p === 'paint') {
          m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
          m.instanceColor.setUsage(THREE.DynamicDrawUsage);
          out.paint = m;
        }
        list.push(m);
      }
      return out;
    };
    this.doorL = doorSet('L');
    this.doorR = doorSet('R');
    // taxi roof sign
    this.sign = null;
    if (t.spec.taxi && opts.lightMat) {
      const g = taxiSign(meta.prof);
      this.signAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      this.signAttr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aLight', this.signAttr);
      this.sign = mk(g, opts.lightMat, cap, false, false);
    }
  }

  // materials that should mirror the reflection probe, with their strength
  probeMats() {
    const M = this.model.mats, out = [];
    for (const [k, s] of [['paint', 0.85], ['paintpol', 0.85], ['paintCopy', 0.85], ['paintCopypol', 0.85], ['glass', 1], ['glassCopy', 1], ['trim', 0.5], ['trimCopy', 0.5], ['lamps', 0.8], ['wheel', 0.6], ['badge', 0.6]]) if (M[k]) out.push([M[k], s]);
    return out;
  }

  begin() {
    this.n = 0; this.nl = 0; this.nr = 0;
    CAB.uCabFill.value = CAB.day + (CAB.night - CAB.day) * ATMO.uNight.value;
  }

  // one car: m = its body matrix, L = [head, tail / brake, signal, reverse] lamp levels
  add(v, m, L) {
    if (this.n >= this.cap) return false;
    const n = this.n++;
    for (const mesh of this.body) mesh.setMatrixAt(n, m);
    this.paint.setColorAt(n, v.paintCol || WHITE);
    // steering wheel turns about its column
    _q.setFromAxisAngle(this.steerA, -(v.steer || 0) * 6.5);
    const sp = this.steerP;
    _mA.makeTranslation(sp.x, sp.y, sp.z).multiply(_mB.makeRotationFromQuaternion(_q)).multiply(_mC.makeTranslation(-sp.x, -sp.y, -sp.z)).premultiply(m);
    this.steer.setMatrixAt(n, _mA);
    // wheels: steer (front), spin, right side turned round; they stay down while the body bounces
    const W = this.meta.wheels;
    for (let k = 0; k < 4; k++) {
      const w = W[k];
      _e.set(0, w.front ? v.steer || 0 : 0, 0); _q.setFromEuler(_e);
      _q.multiply(_wq.setFromAxisAngle(_X, v.wheelSpin || 0));
      if (w.right) _q.multiply(_FLIP);
      _p.set(w.x, w.y + (v.bounce || 0) * 0.6, w.z);
      _mA.compose(_p, _q, _one).premultiply(m);
      this.wheel.setMatrixAt(n * 4 + k, _mA);
    }
    const oL = (v.doorL || 0) > 0.02, oR = (v.doorR || 0) > 0.02;
    this.aDoor.setXY(n, oL ? 1 : 0, oR ? 1 : 0);
    writeDmg(this.dents, this.dmg, n, v);
    this.aLight.setXYZW(n, L[0], L[1], L[2], L[3]);
    if (this.sign) { this.sign.setMatrixAt(n, m); this.signAttr.setXYZ(n, L[0], L[1], 0); }
    if (oL) this.addDoor(this.doorL, this.side.L, this.nl++, v, m, v.doorL * 1.15, 1);
    if (oR) this.addDoor(this.doorR, this.side.R, this.nr++, v, m, v.doorR * 1.15, -1);
    return true;
  }

  addDoor(set, at, j, v, m, ang, sd) {
    const h = this.meta.hinge, hx = h.x * sd;
    _mA.makeTranslation(hx, 0, h.z).multiply(_mB.makeRotationY(-ang * sd)).multiply(_mC.makeTranslation(-hx, 0, -h.z)).premultiply(m);
    for (const mesh of set.list) mesh.setMatrixAt(j, _mA);
    if (set.paint) set.paint.setColorAt(j, v.paintCol || WHITE);
    writeDmg(at.dents, at.dmg, j, v);
  }

  end() {
    const fin = (mesh, n) => {
      mesh.count = n; mesh.visible = n > 0;
      if (n) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
    };
    for (const mesh of this.body) fin(mesh, this.n);
    fin(this.steer, this.n);
    fin(this.wheel, this.n * 4);
    if (this.sign) { fin(this.sign, this.n); if (this.n) this.signAttr.needsUpdate = true; }
    for (const mesh of this.doorL.list) fin(mesh, this.nl);
    for (const mesh of this.doorR.list) fin(mesh, this.nr);
    if (this.n) {
      this.aDoor.needsUpdate = true; this.aLight.needsUpdate = true; this.dmg.needsUpdate = true;
      for (const a of this.dents) a.needsUpdate = true;
    }
    for (const [S, k] of [['L', this.nl], ['R', this.nr]]) if (k) { const at = this.side[S]; at.dmg.needsUpdate = true; for (const a of at.dents) a.needsUpdate = true; }
  }
}

// credits for the in-game list and the README
export function carCredits() {
  return Object.values(CAR_META.cars).map((c) => c.credit);
}
