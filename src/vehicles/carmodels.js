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
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { fetchBinary } from '../core/fetchasset.js';

// (next to the page first - the artifact carries them too, its frame can't fetch from elsewhere; the meshes there as
// base64 text, see core/fetchasset.js - then GitHub Pages)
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
async function fetchMesh(file) {
  let err = null;
  for (const b of BASES) {
    try { return await fetchBinary(b + file); } catch (e) { err = e; }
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
      const [buf, tex] = await Promise.all([fetchMesh(meta.file), loadTextures(meta.tex)]);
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
// uDash: strength of the instrument lights (on with the headlights).
export const CAB = { uCabFill: { value: 0.5 }, day: 7, night: 0.15, uDash: { value: 1 } };
// the source interiors are textured near black (about 1 % reflectance): brought up to dark plastic / fabric
const INT_GAIN = 2.6;
// except the van's, painted lighter (grey grain plastic, pale panels): dimmed so the gain brings it to the same dark
// plastic as the others. (Its dash top used to show big dark smudges: the model maps it onto a steering-wheel
// picture in the atlas, which the converter now covers with the grain tile above it, see texPatch in carconvert.js.)
const INT_TINT = { shvan92: 0.55 };

// Instruments. Clusters painted in the interior atlas glow at night where they are light (uv: the cluster's rectangle
// in the atlas; t: [luminance where the glow starts, where it is full, where it fades out again, strength];
// c: [the colour level taken as white, how much of the blurred texture is taken off first, the saturation where the
// glow starts to fade out (0: no limit)]). The dark modern faces light their thin markings (against the blurred
// texture, so the painted shading of the faces stays dark).
// Plain cluster faces get two drawn dials, revs and speed, with live needles, pale by day and lit at night
// (dial: [the face's distance ahead of the steering column point, centre x, centre y, dial radius, half spacing]).
// The '71's round gauges are painted ~20 texels across (blotchy, and their chrome rings as bright as the faces), so
// they are drawn whole over the paint (g: up to 5 gauges [centre x, centre y, outer radius of the chrome ring, needle:
// -1 revs, -2 speed, else a fixed reading 0..1], gz: the cluster's plane ahead of the column point): cream faces with
// dark ticks and numbers and an orange needle, chrome rings, flood-lit at night inside the ring only.
const DASH = {
  ace11: { uv: [0.035, 0.315, 0.135, 0.38], t: [0.004, 0.02, 10, 2.0], c: [0.035, 1] },
  gallo99: { uv: [0.035, 0.315, 0.135, 0.38], t: [0.004, 0.02, 10, 2.0], c: [0.035, 1] },
  phoenix71: { gz: 0.219, g: [[0.1903, 0.0361, 0.0335, 0.72], [0.1168, 0.0361, 0.0335, 0.45], [0.0448, 0.0361, 0.0335, 0.6], [-0.0555, 0.0561, 0.0575, -1], [-0.196, 0.0561, 0.0595, -2]] },
  kiri86: { dial: [0.23, -0.04, 0.055, 0.046, 0.1] },
  fair80: { dial: [0.23, -0.015, 0.097, 0.048, 0.105] },
  shvan92: { dial: [0.23, -0.06, 0.052, 0.05, 0.115] },
  urban10: { dial: [0.185, -0.01, -0.005, 0.04, 0.07] },
};
// one dial: d from its centre on the face (x is the driver's left), R its radius, val the needle 0..1, aa the size
// of a pixel there; the scale runs 270 degrees clockwise from the bottom left
const DIAL_FN = /* glsl */`
float dialMark(vec2 d, float R, float val, float aa) {
  float r = length(d);
  float ang = atan(-d.x, d.y);
  float ring = 1.0 - smoothstep(0.0, aa, abs(r - R) - 0.0009);
  float st = 4.712 / 16.0;
  float arc = abs(fract(ang / st + 0.5) - 0.5) * st * r;
  float tick = (1.0 - smoothstep(0.0, aa, arc - 0.0008)) * step(R - 0.0095, r) * step(r, R - 0.0015) * step(abs(ang), 2.37);
  float na = mix(-2.356, 2.356, clamp(val, 0.0, 1.0));
  vec2 nd = vec2(-sin(na), cos(na));
  float along = dot(d, nd), across = abs(d.x * nd.y - d.y * nd.x);
  float needle = (1.0 - smoothstep(0.0, aa, across - 0.001)) * step(-0.006, along) * step(along, R - 0.004);
  float hub = 1.0 - smoothstep(0.0, aa, r - 0.0035);
  float face = (1.0 - smoothstep(R - aa, R, r)) * 0.04;
  return max(max(ring * 0.5, tick * 0.85), max(max(needle * 1.5, hub), face));
}
// a 3 x 5 pixel digit: p 0..1 across its cell (x to the viewer's right, y up)
float gDigit(vec2 p, int n) {
  if (p.x < 0.0 || p.x >= 1.0 || p.y < 0.0 || p.y >= 1.0) return 0.0;
  int bits = n == 0 ? 31599 : n == 1 ? 9362 : n == 2 ? 29671 : n == 3 ? 29647 : n == 4 ? 23497
    : n == 5 ? 31183 : n == 6 ? 31215 : n == 7 ? 29257 : n == 8 ? 31727 : 31695;
  return float((bits >> (int(p.y * 5.0) * 3 + 2 - int(p.x * 3.0))) & 1);
}
// one round gauge (DASH .g): d from its centre (x is the driver's left), Ro the outer radius of its chrome ring, val
// the needle 0..1, sw half its scale's sweep (centred on the top, clockwise), lab the numbers (0 none, 1 revs 0-8,
// 2 speed 0-240), aa the size of a pixel there. Returns x: the face, y: the chrome ring, z: the face's dark markings,
// w: the needle (antialiased coverages); red: the rev counter's red band (6000-8000)
vec4 gaugeFace(vec2 d, float Ro, float val, float sw, int lab, float aa, out float red) {
  float r = length(d), Rf = Ro * 0.79;
  float face = 1.0 - smoothstep(Rf - aa, Rf, r);
  float ring = smoothstep(Ro * 0.84 - aa, Ro * 0.84, r) * (1.0 - smoothstep(Ro * 0.97 - aa, Ro * 0.97, r));
  float ang = atan(-d.x, d.y);
  float inS = step(abs(ang), sw + 0.02);
  float n = lab > 0 ? 8.0 : 4.0, st = 2.0 * sw / n, a = (ang + sw) / st;
  float fa = abs(fract(a + 0.5) - 0.5) * st * r;
  float major = (1.0 - smoothstep(0.0, aa, fa - Ro * 0.013)) * step(Rf * 0.8, r) * step(r, Rf * 0.95);
  float mn = lab > 0 ? 5.0 : 2.0;
  float fm = abs(fract(a * mn + 0.5) - 0.5) * st / mn * r;
  float minor = (1.0 - smoothstep(0.0, aa, fm - Ro * 0.006)) * step(Rf * 0.88, r) * step(r, Rf * 0.95);
  float marks = max(major, minor * 0.85) * inS;
  red = lab == 1 ? step(6.0, a) * step(a, 8.0) * step(Rf * 0.9, r) * step(r, Rf * 0.95) * face : 0.0;
  if (lab > 0) {
    // the major tick's number, upright, inside the scale
    float k = clamp(floor(a + 0.5), 0.0, n), ka = k * st - sw;
    vec2 pc = Rf * 0.63 * vec2(-sin(ka), cos(ka));
    int num = lab == 1 ? int(k) : int(k) * 30;
    int nDig = num >= 100 ? 3 : num >= 10 ? 2 : 1;
    float h = Ro * 0.12, cw = h * 0.6, gp = h * 0.25;
    float tw = float(nDig) * cw + float(nDig - 1) * gp;
    vec2 lp = vec2(pc.x - d.x + tw * 0.5, d.y - pc.y + h * 0.5);
    float di = floor(lp.x / (cw + gp));
    if (di >= 0.0 && di < float(nDig)) {
      int place = nDig - 1 - int(di);
      int dv = (num / (place == 2 ? 100 : place == 1 ? 10 : 1)) % 10;
      marks = max(marks, gDigit(vec2((lp.x - di * (cw + gp)) / cw, lp.y / h), dv) * inS);
    }
  }
  float na = mix(-sw, sw, clamp(val, 0.0, 1.0));
  vec2 nd = vec2(-sin(na), cos(na));
  float along = dot(d, nd), across = abs(d.x * nd.y - d.y * nd.x);
  float nw = mix(Ro * 0.026, Ro * 0.009, clamp(along / Rf, 0.0, 1.0));
  float needle = (1.0 - smoothstep(0.0, aa, across - nw)) * step(-Ro * 0.18, along) * step(along, Rf * 0.92);
  float hub = 1.0 - smoothstep(Ro * 0.085 - aa, Ro * 0.085, r);
  return vec4(face, ring, max(marks, hub) * face, needle * face * (1.0 - hub));
}`;

// LOD cross-fade (Fleet.sync): a car changing between its textured model and its procedural body draws both for a
// moment, each in one half of a screen-door pattern that slides from one to the other. aFade is how much of this
// drawing is hidden (0 all shown); the model keeps the pixels whose noise is at least its hidden share, the
// procedural body the rest, so between them every pixel shows exactly one. (A noise fixed to the screen: one that
// changed each frame would shimmer, with no temporal filter here to smooth it.)
export function lodDiscard(far) {
  return `
    if (vFade > 0.0) {
      float lodN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (${far ? 'lodN >= 1.0 - vFade' : 'lodN < vFade'}) discard;
    }`;
}
export function lodFade(sh, far) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('void main() {', 'void main() {' + lodDiscard(far));
}

// o: kind ('paint' | 'glass' | 'lamps' | 'trim' | 'int' | 'plate' | 'wheel'), door (0 none, 1 body: cut while open,
// 2 door copy: only the door), dmg (dents / bumpers / shattering), lamp (glow), burnt (dark when burnt out),
// police (two-tone paint), fill (cabin self-light so it doesn't go black behind tinted glass), dash (instrument
// lights, see DASH)
function carMat(base, key, u, o) {
  return atmoMat(base, key, (sh) => {
    Object.assign(sh.uniforms, u);
    if (o.fill) sh.uniforms.uCabFill = CAB.uCabFill;
    if (o.dash) sh.uniforms.uDashK = CAB.uDash;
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
    if (o.dash) {
      if (!o.lamp) vp += 'attribute vec4 aLight;\n';
      // (head lamp level: 9 with the lights on, 0.6 off, 0 broken; aGauge: speed, revs 0..1)
      vp += 'attribute vec2 aGauge;\nflat varying float vDashI;\nflat varying vec2 vGauge;\n';
      vm += 'vDashI = clamp((aLight.x - 0.6) / 8.4, 0.0, 1.0); vGauge = aGauge;\n';
      fp += 'flat varying float vDashI;\nflat varying vec2 vGauge;\nuniform vec3 uDashP; uniform vec4 uDashUV; uniform vec4 uDashT; uniform vec3 uDashC; uniform vec4 uDial; uniform float uDialDx; uniform float uDashK;\nuniform vec4 uGauge[5]; uniform float uGaugeZ;\n' + DIAL_FN;
    }
    if (o.police) fp += 'uniform vec4 uTone; uniform float uRoofY; uniform vec2 uCab;\n';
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
        bool cab = vLoc.y > uTone.w && vLoc.z > uCab.x && vLoc.z < uCab.y;
        if (!(side || roof || cab)) diffuseColor.rgb *= 0.035;
      }`;
    // drawn dials (DASH): pale markings on the face uDial.x ahead of the column point (within 4.5 cm of it: some faces
    // lean back); the pixel size is taken outside any branch, derivatives need every pixel of the quad
    if (o.dash) col += `
      float dashG = 0.0;
      {
        float dAA = length(fwidth(vLoc));
        vec3 q = vLoc - uDashP;
        if (uDial.w > 0.0 && abs(q.z - uDial.x) < 0.045 && normalize(vLocN).z < -0.8) {
          dashG = max(dialMark(q.xy - vec2(uDial.y + uDialDx, uDial.z), uDial.w, vGauge.y, dAA),
                      dialMark(q.xy - vec2(uDial.y - uDialDx, uDial.z), uDial.w, vGauge.x, dAA));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6), min(dashG, 1.0) * 0.8);
        }
      }
      // round gauges drawn over the paint (DASH .g): inside the outer edge of the ring nothing of the texture is left
      float gCov = 0.0, gFace = 0.0, gRing = 0.0, gMark = 0.0, gNeed = 0.0, gRed = 0.0;
      {
        float gAA = length(fwidth(vLoc));
        vec3 q = vLoc - uDashP;
        if (uGauge[0].z > 0.0 && abs(q.z - uGaugeZ) < 0.02 && normalize(vLocN).z < -0.8) {
          for (int i = 0; i < 5; i++) {
            vec4 G = uGauge[i];
            if (G.z <= 0.0) break;
            vec2 d = q.xy - G.xy;
            float r = length(d);
            if (r > G.z + gAA) continue;
            float val = G.w < -1.5 ? vGauge.x : G.w < -0.5 ? vGauge.y : G.w;
            vec4 g = gaugeFace(d, G.z, val, G.z > 0.045 ? 2.356 : 0.87, G.w < -1.5 ? 2 : G.w < -0.5 ? 1 : 0, gAA, gRed);
            gCov = 1.0 - smoothstep(G.z - gAA, G.z, r); gFace = g.x; gRing = g.y; gMark = g.z; gNeed = g.w;
            // cream face (its blue under 0.115: the gain lifts it to 0.27, where 0.115-0.3 would all come out 0.3), a
            // little darker under the hood of its bezel; dark red needle (lit orange at night); the chrome brighter on
            // the crown of its bevel
            vec3 fc = vec3(0.4, 0.37, 0.104) * (1.0 - 0.3 * smoothstep(0.2, 1.0, d.y / (G.z * 0.79)));
            fc = mix(mix(mix(fc, vec3(0.3, 0.012, 0.006), gRed), vec3(0.012), gMark), vec3(0.3, 0.02, 0.008), gNeed);
            float bev = 1.0 - abs(clamp((r / G.z - 0.84) / 0.13, 0.0, 1.0) * 2.0 - 1.0);
            vec3 gc = mix(mix(vec3(0.018), vec3(0.45 + 0.3 * bev), gRing), fc, gFace);
            diffuseColor.rgb = mix(diffuseColor.rgb, gc, gCov);
          }
        }
      }`;
    if (o.burnt) col += '\ndiffuseColor.rgb *= mix(1.0, 0.07, vBurnt);';
    let em = '';
    // o.gain brightens the dark diffuse colours only (up to 0.3; the metal parts of the texture keep their F0), and
    // the fill stops at the level of dark plastic, so pale parts (a white mirror face) don't glow
    const gain = (o.gain || 1).toFixed(3);
    if (o.lamp) em += '\ntotalEmissiveRadiance += diffuseColor.rgb * vLampT * vLampI;';
    if (o.fill) em += `\ntotalEmissiveRadiance += min(diffuseColor.rgb * ${gain}, vec3(0.08)) * (1.0 - metalnessFactor) * uCabFill * (0.4 + 0.6 * vAO);`;
    // instrument lights (DASH), with the headlights: the painted cluster inside uDashUV (only on the dash, so nothing
    // else drawn from that part of the atlas lights up), and the drawn dials
    if (o.dash) em += `
      if (vDashI > 0.0) {
        vec3 dTint = vec3(1.0, 0.78, 0.5);
        #ifdef USE_MAP
        const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
        float lBlur = dot(texture2D(map, vMapUv, 4.0).rgb, LW); // (sampled before the branch: its mip level needs the whole quad)
        vec3 q = vLoc - uDashP;
        if (vMapUv.x > uDashUV.x && vMapUv.x < uDashUV.z && vMapUv.y > uDashUV.y && vMapUv.y < uDashUV.w
            && q.z > 0.0 && q.z < 0.6 && abs(q.x) < 0.45 && q.y > -0.2 && q.y < 0.35) {
          float l = dot(diffuseColor.rgb, LW);
          float lc = l - uDashC.y * lBlur;
          float m = smoothstep(uDashT.x, uDashT.y, lc) * (1.0 - smoothstep(uDashT.z, uDashT.z + 0.12, l));
          if (uDashC.z > 0.0) {
            float dMx = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
            float dSat = (dMx - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b)) / max(dMx, 0.001);
            m *= 1.0 - smoothstep(uDashC.z, uDashC.z + 0.12, dSat);
          }
          totalEmissiveRadiance += min(diffuseColor.rgb, vec3(uDashC.x)) / uDashC.x * dTint * (m * uDashT.w * uDashK * vDashI);
        }
        #endif
        totalEmissiveRadiance += dTint * (min(dashG, 1.5) * 2.2 * uDashK * vDashI);
        // the round gauges: the face flood-lit (its markings stay dark), the needle lit orange, the rings dark
        totalEmissiveRadiance += (mix(dTint, vec3(1.0, 0.1, 0.04), gRed) * (gFace * (1.0 - gMark) * (1.0 - gNeed) * 0.45) + vec3(1.0, 0.32, 0.08) * (gNeed * 1.6)) * uDashK * vDashI;
      }`;
    // the cabin is lit by what comes through the windows and bounces off the seats, dash and door cards, which the
    // baked occlusion (everything it hits counts as black) can't see: inside, it only takes part of the light away
    const aoExpr = o.fill ? '0.3 + 0.7 * vAO' : 'vAO';
    // the plastic trim is textured close to a mirror (roughness 0.07 on some models): fine on the upright gloss-black
    // parts, but the sun off a level one (the cowl under the windscreen) was a blinding blob, so the level plastic is
    // satin, as real cowls and sills are; chrome keeps its shine
    if (o.kind === 'trim') sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (metalnessFactor < 0.5) roughnessFactor = max(roughnessFactor, mix(0.2, 0.45, smoothstep(0.4, 0.8, normalize(vLocN).y)));`);
    // the drawn gauges' own surfaces (not the atlas's): chrome rings, faces under a glass
    if (o.dash) sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (gCov > 0.0) {
        metalnessFactor = mix(metalnessFactor, gRing, gCov);
        roughnessFactor = mix(roughnessFactor, mix(0.4, 0.22, gRing), gCov);
      }`);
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
    lodFade(sh, false);
    // the sun in a flat pane, widened by the glint floor and flattened by the cap, was a white blob as big as the
    // window's corner: on glass the floor is halved (a smaller, sharper glint, as the sun's reflection is) and the
    // cap is a sixth
    if (o.kind === 'glass') {
      sh.fragmentShader = sh.fragmentShader
        .replace('max(material.roughness, uGlint)', 'max(material.roughness, uGlint * 0.5)')
        .replace('vec3(uSpecMax))', 'vec3(uSpecMax / 6.0))');
    }
  });
}

// ---------------------------------------------------------------- door jambs
// The models are shells, so an open door was paper thin at its edges and so was the opening it left. The jambs close
// both: a strip along the door's outline (the region the shaders cut), from the outer skin in to the door card, in
// the body colour; on the body it faces into the opening, on the door it faces out and swings with it. Only where
// the cut really goes through the skin (not across glass, or a frameless door's window).

// the x of every crossing of the given triangles by a line across the car (along x) at (z, y)
function crossings(geos) {
  let nt = 0;
  for (const g of geos) if (g) nt += g.index.count / 3;
  const T = new Float32Array(nt * 9), C = 0.05, cells = new Map();
  let t = 0;
  for (const g of geos) {
    if (!g) continue;
    const p = g.attributes.position.array, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3, t++) {
      let z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < 3; k++) {
        const a = ix[i + k] * 3, o = t * 9 + k * 3;
        T[o] = p[a + 2]; T[o + 1] = p[a + 1]; T[o + 2] = p[a];
        z0 = Math.min(z0, T[o]); z1 = Math.max(z1, T[o]); y0 = Math.min(y0, T[o + 1]); y1 = Math.max(y1, T[o + 1]);
      }
      for (let zi = Math.floor(z0 / C); zi <= Math.floor(z1 / C); zi++) {
        for (let yi = Math.floor(y0 / C); yi <= Math.floor(y1 / C); yi++) {
          const k = zi * 4096 + yi;
          let l = cells.get(k);
          if (!l) cells.set(k, (l = []));
          l.push(t);
        }
      }
    }
  }
  return (z, y) => {
    const l = cells.get(Math.floor(z / C) * 4096 + Math.floor(y / C)), xs = [];
    if (l) {
      for (const t of l) {
        const o = t * 9, z1 = T[o], y1 = T[o + 1], z2 = T[o + 3], y2 = T[o + 4], z3 = T[o + 6], y3 = T[o + 7];
        const d = (y2 - y3) * (z1 - z3) + (z3 - z2) * (y1 - y3);
        if (Math.abs(d) < 1e-12) continue;
        const a = ((y2 - y3) * (z - z3) + (z3 - z2) * (y - y3)) / d, b = ((y3 - y1) * (z - z3) + (z1 - z3) * (y - y3)) / d;
        if (a >= 0 && b >= 0 && a + b <= 1) xs.push(a * T[o + 2] + b * T[o + 5] + (1 - a - b) * T[o + 8]);
      }
    }
    return xs;
  };
}

// the door region's outline in (z, y) as the shaders cut it ((door rectangle minus the wheel arch) plus the window),
// traced at 1 cm with marching squares on its distance field (f < 0 inside), corners kept, straight runs merged
function doorOutline(d) {
  const [z0, z1, y0, y1] = d.ap, [wz0, wz1, wy0, wy1] = d.win, [az, ay, ar] = d.arch;
  const box = (z, y, a0, a1, b0, b1) => {
    const qz = Math.abs(z - (a0 + a1) / 2) - (a1 - a0) / 2, qy = Math.abs(y - (b0 + b1) / 2) - (b1 - b0) / 2;
    return Math.hypot(Math.max(qz, 0), Math.max(qy, 0)) + Math.min(Math.max(qz, qy), 0);
  };
  const f = (z, y) => Math.min(Math.max(box(z, y, z0, z1, y0, y1), ar - Math.hypot(z - az, y - ay)), box(z, y, wz0, wz1, wy0, wy1));
  const h = 0.01, Z0 = Math.min(z0, wz0) - 0.03, Y0 = y0 - 0.03;
  const nz = Math.ceil((Math.max(z1, wz1) + 0.03 - Z0) / h), ny = Math.ceil((Math.max(y1, wy1) + 0.03 - Y0) / h), w = nz + 1;
  const F = new Float32Array(w * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nz; i++) F[j * w + i] = f(Z0 + i * h, Y0 + j * h);
  const pts = new Map(), link = new Map();
  const cross = (i, j, horiz) => {
    const k = 2 * (j * w + i) + (horiz ? 0 : 1);
    if (!pts.has(k)) {
      const a = F[j * w + i], b = horiz ? F[j * w + i + 1] : F[(j + 1) * w + i], s = a / (a - b);
      pts.set(k, horiz ? [Z0 + (i + s) * h, Y0 + j * h] : [Z0 + i * h, Y0 + (j + s) * h]);
    }
    return k;
  };
  const join = (a, b) => {
    for (const [p, q] of [[a, b], [b, a]]) { let l = link.get(p); if (!l) link.set(p, (l = [])); l.push(q); }
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nz; i++) {
      const c = [F[j * w + i] < 0, F[j * w + i + 1] < 0, F[(j + 1) * w + i + 1] < 0, F[(j + 1) * w + i] < 0];
      const e = [];
      if (c[0] !== c[1]) e.push(cross(i, j, true));
      if (c[1] !== c[2]) e.push(cross(i + 1, j, false));
      if (c[2] !== c[3]) e.push(cross(i, j + 1, true));
      if (c[3] !== c[0]) e.push(cross(i, j, false));
      if (e.length >= 2) join(e[0], e[1]);
      if (e.length === 4) join(e[2], e[3]);
    }
  }
  // the longest closed chain
  let best = [];
  const seen = new Set();
  for (const start of link.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let prev = -1, cur = start;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur); loop.push(pts.get(cur));
      const nx = link.get(cur).find((k) => k !== prev && !seen.has(k));
      prev = cur; cur = nx;
    }
    if (loop.length > best.length) best = loop;
  }
  // merge straight runs (a point within 2 mm of the line through its neighbours goes)
  let L = best;
  for (let changed = true; changed && L.length > 4;) {
    changed = false;
    for (let i = 0; i < L.length && L.length > 4; i++) {
      const a = L[(i + L.length - 1) % L.length], p = L[i], b = L[(i + 1) % L.length];
      const dz = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dz, dy);
      if (len > 1e-6 && Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dz) / len < 0.002) { L.splice(i, 1); i--; changed = true; }
    }
  }
  return { loop: L, f };
}

// the two jamb strips of one side (sd: +1 left, -1 right), or null where the outline crosses no skin at all
function jambGeos(outline, skin, card, sd) {
  const { loop, f } = outline;
  const inward = (a, b) => { // unit normal of the edge a-b pointing into the door region
    const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
    let n = [-dy / l, dz / l];
    const mz = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (f(mz + n[0] * 0.004, my + n[1] * 0.004) > f(mz - n[0] * 0.004, my - n[1] * 0.004)) n = [-n[0], -n[1]];
    return n;
  };
  const outer = (z, y) => { let best = null; for (const x of skin(z, y)) if (x * sd > 0.15 && (best === null || x * sd > best * sd)) best = x; return best; };
  // samples every 3 cm or less along each edge: where the skin is on both sides of the cut, and how deep the door is
  const S = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length], n = inward(a, b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(len / 0.03));
    for (let s = 0; s <= k; s++) {
      const z = a[0] + (b[0] - a[0]) * (s / k), y = a[1] + (b[1] - a[1]) * (s / k);
      const xi = outer(z + n[0] * 0.015, y + n[1] * 0.015), xo = outer(z - n[0] * 0.015, y - n[1] * 0.015);
      const ok = xi !== null && xo !== null && Math.abs(xi - xo) < 0.04;
      const x = ok ? (xi + xo) / 2 : 0;
      let dep = 0.08;
      if (ok) {
        let c = null;
        for (const cx of card(z + n[0] * 0.015, y + n[1] * 0.015)) if (cx * sd > 0.2 && cx * sd < x * sd - 0.005 && (c === null || cx * sd > c * sd)) c = cx;
        if (c !== null) dep = Math.min(0.14, Math.max(0.035, (x - c) * sd));
      }
      S.push({ z, y, x, dep, ok, n, edge: i, s, k });
    }
  }
  const pos = [], nrm = [], posD = [], nrmD = [];
  for (let i = 0; i + 1 < S.length; i++) {
    const A = S[i], B = S[i + 1];
    if (A.edge !== B.edge || !A.ok || !B.ok) continue;
    const n = A.n, q = [
      [A.x, A.y, A.z], [A.x - sd * A.dep, A.y, A.z], [B.x, B.y, B.z], [B.x - sd * B.dep, B.y, B.z],
    ];
    for (const [P, N, flip] of [[pos, nrm, 1], [posD, nrmD, -1]]) {
      const nn = [0, n[1] * flip, n[0] * flip];
      // two triangles, wound to face nn
      let t1 = [0, 1, 2], t2 = [2, 1, 3];
      const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (cx * nn[0] + cy * nn[1] + cz * nn[2] < 0) { t1 = [0, 2, 1]; t2 = [2, 3, 1]; }
      for (const v of [...t1, ...t2]) { P.push(...q[v]); N.push(...nn); }
    }
  }
  if (!pos.length) return null;
  const mkGeo = (P, N) => {
    const g = new THREE.BufferGeometry(), n = P.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    // aux: some baked shade (deep in the opening), the whole piece belongs to the door
    const aux = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { aux[i * 4] = 150; aux[i * 4 + 1] = 2; }
    g.setAttribute('aux', new THREE.BufferAttribute(aux, 4, true));
    g.setIndex([...Array(n).keys()]);
    g.computeBoundingSphere();
    return g;
  };
  return { body: mkGeo(pos, nrm), door: mkGeo(posD, nrmD) };
}

// ---------------------------------------------------------------- fallen bumpers
// The bumper that comes off is the model's own: the triangles flagged as that bumper (aux.z: 1 front, 2 rear) in
// each part, kept in model space, with the centre and half size of the whole piece.
const BUMPER_PARTS = ['paint', 'trim', 'lamps', 'plate', 'badge'];
function bumperPiece(geoms, flag) {
  const parts = [], lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  for (const kind of BUMPER_PARTS) {
    const g = geoms[kind];
    if (!g) continue;
    const aux = g.attributes.aux.array, ix = g.index.array, keep = [];
    for (let i = 0; i < ix.length; i += 3) if (aux[ix[i] * 4 + 2] === flag && aux[ix[i + 1] * 4 + 2] === flag && aux[ix[i + 2] * 4 + 2] === flag) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    if (!keep.length) continue;
    const remap = new Map(), src = [];
    const idx = keep.map((v) => { if (!remap.has(v)) { remap.set(v, src.length); src.push(v); } return remap.get(v); });
    const o = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const k = a.itemSize, out = new a.array.constructor(src.length * k);
      src.forEach((v, j) => { for (let c = 0; c < k; c++) out[j * k + c] = a.array[v * k + c]; });
      o.setAttribute(name, new THREE.BufferAttribute(out, k, a.normalized));
    }
    o.setIndex(idx);
    o.computeBoundingBox(); o.computeBoundingSphere();
    lo.min(o.boundingBox.min); hi.max(o.boundingBox.max);
    parts.push([kind, o]);
  }
  if (!parts.length) return null;
  return { parts, c: lo.clone().add(hi).multiplyScalar(0.5), half: hi.clone().sub(lo).multiplyScalar(0.5) };
}

// ---------------------------------------------------------------- brakes
// The converter dropped the source's brake calipers and the models have nothing behind the spokes, so the gaps
// between them were black holes. A disc a little inboard of the hub face and a caliper over its rear edge fill them
// (in the wheel's frame: x the axle, outward on the left wheel, hub-centred); they steer with a front wheel but
// don't spin. Caliper colour by model (painted red on the sports car, bare cast iron elsewhere).
const CALIPER = { gallo99: [0.62, 0.035, 0.03] };
function brakeGeo(id, wheel, wr) {
  const p = wheel.attributes.position;
  let hubX = 1, rimR = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), r = Math.hypot(p.getY(i), p.getZ(i));
    if (r < 0.85 * wr && x > -0.06) { hubX = Math.min(hubX, x); if (x > 0.02) rimR = Math.max(rimR, r); }
  }
  if (hubX > 0.5 || rimR < 0.1) return null;
  const rD = Math.max(0.11, rimR * 0.86), x0 = hubX - 0.035;
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const disc = col(new THREE.CylinderGeometry(rD, rD, 0.022, 28).rotateZ(Math.PI / 2).translate(x0, 0, 0).toNonIndexed(), [0.34, 0.33, 0.32]);
  const cal = col(new RoundedBoxGeometry(0.056, 0.115, 0.066, 2, 0.014).translate(x0, 0, -(rD - 0.022)).toNonIndexed(), CALIPER[id] || [0.11, 0.11, 0.115]);
  for (const g of [disc, cal]) g.deleteAttribute('uv');
  const g = mergeGeometries([disc, cal], false);
  g.computeBoundingSphere();
  return g;
}
let _brakeMat = null;
function brakeMat() {
  return _brakeMat || (_brakeMat = withLamps(atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 }), 'brakeF', (sh) => lodFade(sh, false)), 0.2, 0.1));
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
      uDashP: { value: new THREE.Vector3(...meta.steer.p) },
      uDashUV: { value: new THREE.Vector4(...((DASH[id] && DASH[id].uv) || [2, 2, 2, 2])) },
      uDashT: { value: new THREE.Vector4(...((DASH[id] && DASH[id].t) || [1, 2, 10, 0])) },
      uDashC: { value: new THREE.Vector3(...[...((DASH[id] && DASH[id].c) || [1, 0]), 0].slice(0, 3)) },
      uDial: { value: new THREE.Vector4(...((DASH[id] && DASH[id].dial) || [0, 0, 0, 0]).slice(0, 4)) },
      uDialDx: { value: (DASH[id] && DASH[id].dial && DASH[id].dial[4]) || 0 },
      uGauge: { value: [0, 1, 2, 3, 4].map((i) => new THREE.Vector4(...((DASH[id] && DASH[id].g && DASH[id].g[i]) || [0, 0, 0, 0]))) },
      uGaugeZ: { value: (DASH[id] && DASH[id].gz) || 0 },
    };
    // police paint: the white band covers both doors (front door seam back to the rear wheel arch), below the
    // windows, and the whole roof above them, pillars and all, as a black-and-white's is (uCab: the run of the
    // greenhouse, the windscreen's foot to the rear window's, so the hood and boot stay black)
    const zr = Math.min(...meta.wheels.map((w) => w.z));
    let cz0 = 1e9, cz1 = -1e9;
    {
      const gp = geoms.glass && geoms.glass.attributes.position;
      if (gp) for (let i = 0; i < gp.count; i++) if (gp.getY(i) > d.ap[3] + 0.03) { const z = gp.getZ(i); cz0 = Math.min(cz0, z); cz1 = Math.max(cz1, z); }
      if (cz0 > cz1) { cz0 = 0; cz1 = 0; }
    }
    this.uPol = Object.assign({}, this.u, {
      uTone: { value: new THREE.Vector4(zr + dims.wr + 0.16, d.ap[1], dims.gc + 0.14, d.ap[3] - 0.01) },
      uRoofY: { value: meta.prof.roofY - 0.1 },
      uCab: { value: new THREE.Vector2(cz0, cz1) },
    });
    this.mats = {};
    // the steering wheel's rim, for the driver's hands (realbody.solveWheel): its centre, the column axis (forward)
    // and the radius of the tube's centre line (the farthest point from the column, less the tube)
    {
      const sp = meta.steer.p, A = new THREE.Vector3(...meta.steer.a).normalize(), pos = geoms.steer.attributes.position;
      let r2 = 0;
      for (let i = 0; i < pos.count; i++) {
        _p.set(pos.getX(i) - sp[0], pos.getY(i) - sp[1], pos.getZ(i) - sp[2]);
        const al = _p.dot(A);
        r2 = Math.max(r2, _p.lengthSq() - al * al);
      }
      this.rim = { c: sp.slice(), a: A.toArray(), r: Math.min(0.22, Math.max(0.13, Math.sqrt(r2) - 0.016)) };
    }
    // door jambs, both sides (see jambGeos)
    this.jamb = { L: null, R: null };
    try {
      const ol = doorOutline(d), skin = crossings([geoms.paint, geoms.trim]), card = crossings([geoms.interior]);
      this.jamb = { L: jambGeos(ol, skin, card, 1), R: jambGeos(ol, skin, card, -1) };
    } catch (e) { console.warn('car jambs', id, e); }
    this.bumper = { 1: bumperPiece(geoms, 1), 2: bumperPiece(geoms, 2) };
    try { this.brake = brakeGeo(id, geoms.wheel, dims.wr); } catch (e) { this.brake = null; console.warn('car brakes', id, e); }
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
      case 'jamb': { // door jambs: the body colour, satin (in clear coat a flat strip lit up whole in the sun)
        const pol = variant === 'pol';
        return withLamps(carMat(std({ metalness: 0.3, roughness: 0.5 }), 'cm_jamb' + (pol ? '_pol' : ''), pol ? this.uPol : u, { kind: 'paint', door: 2, dmg: true, police: pol }), 0.32, 0.16);
      }
      case 'trim': case 'trimCopy': // (variant 'cab': a cabin part drawn with the trim texture, the steering wheel)
        return withLamps(carMat(std({ map: T.trimB, metalnessMap: T.trimMR, roughnessMap: T.trimMR, metalness: f('trim', 'm', 1), roughness: f('trim', 'r', 1) }), 'cm_' + kind + variant, u, { kind: 'trim', door: copy, dmg: true, burnt: true, fill: variant === 'cab' }), 0.25, 0.06);
      case 'glass': case 'glassCopy': {
        const c = f('glass', 'c', [1, 1, 1, 0.8]);
        return withLamps(carMat(std({ map: T.glass, color: new THREE.Color(c[0], c[1], c[2]), transparent: true, opacity: c[3], metalness: f('glass', 'm', 0), roughness: f('glass', 'r', 0.06), side: THREE.DoubleSide }), 'cm_' + kind, u, { kind: 'glass', door: copy, dmg: true, lamp: copy === 1 }), 0.0, 0.12);
      }
      case 'interior': case 'intCopy': // (a little of the street lamps' light gets in through the windows)
        return withLamps(carMat(std({ map: T.intB, color: new THREE.Color().setScalar(INT_TINT[this.id] || 1), metalnessMap: T.intMR, roughnessMap: T.intMR, metalness: f('interior', 'm', 1), roughness: f('interior', 'r', 1) }), 'cm_' + kind, u, { kind: 'int', door: copy, dmg: true, burnt: true, fill: true, gain: INT_GAIN, dash: copy === 1 }), 0.15, 0.0);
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
const _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _X = new THREE.Vector3(1, 0, 0), _Yax = new THREE.Vector3(0, 1, 0);
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
const _FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
// (the brakes of a right wheel: turned over about the forward axis instead, so the caliper stays at the back)
const _ZFLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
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
    this.aDoor = ia(2); this.aLight = ia(4); this.aGauge = ia(2); this.dents = [ia(4), ia(4), ia(4)]; this.dmg = ia(4);
    // (aFade: the LOD cross-fade, see lodFade; the wheels have four instances a car, the open doors their own slots)
    this.fade = ia(1); this.fadeW = ia(1, cap * 4);
    this.side = { L: { dents: [ia(4), ia(4), ia(4)], dmg: ia(4), fade: ia(1) }, R: { dents: [ia(4), ia(4), ia(4)], dmg: ia(4), fade: ia(1) } };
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
      o.setAttribute('aDoor', this.aDoor); o.setAttribute('aLight', this.aLight); o.setAttribute('aGauge', this.aGauge); o.setAttribute('aDmg', this.dmg);
      o.setAttribute('aFade', this.fade);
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
    const gw = shareGeo(G.wheel);
    gw.setAttribute('aFade', this.fadeW);
    this.wheel = mk(gw, model.mat('wheel'), cap * 4, true, true);
    // brake discs and calipers, one set per wheel (see brakeGeo)
    this.brake = null;
    if (model.brake) { const gb = shareGeo(model.brake); gb.setAttribute('aFade', this.fadeW); this.brake = mk(gb, brakeMat(), cap * 4, false, true); }
    // front doors: copies of the door region, one instance per open door
    const doorSet = (S) => {
      const at = this.side[S], list = [];
      const out = { list, paint: null };
      for (const [p, kind, shadow, recv] of [['paint', 'paintCopy', true, true], ['trim', 'trimCopy', true, true], ['int', 'intCopy', false, true], ['lamps', 'lampsCopy', false, true], ['glass', 'glassCopy', false, false]]) {
        const g0 = G['d' + S + '_' + p];
        if (!g0) continue;
        const g = shareGeo(g0);
        g.setAttribute('aDmg', at.dmg); g.setAttribute('aFade', at.fade);
        at.dents.forEach((a, k) => g.setAttribute(DENT_NAMES[k], a));
        const m = mk(g, model.mat(kind, p === 'paint' ? variant : ''), cap, shadow, recv);
        if (p === 'paint') {
          m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
          m.instanceColor.setUsage(THREE.DynamicDrawUsage);
          out.paint = m;
        }
        list.push(m);
      }
      // the jambs: the door's edge swings with it, the opening's stays with the body (both in the paint colour; they
      // cast shadows like the panels they close, so an open door's shadow has its thickness)
      const jb = model.jamb && model.jamb[S];
      if (jb && out.paint) {
        const sideGeo = (g0) => {
          const g = shareGeo(g0);
          g.setAttribute('aDmg', at.dmg); g.setAttribute('aFade', at.fade);
          at.dents.forEach((a, k) => g.setAttribute(DENT_NAMES[k], a));
          return g;
        };
        const mat = model.mat('jamb', variant);
        const edge = mk(sideGeo(jb.door), mat, cap, true, true);
        edge.instanceColor = out.paint.instanceColor;
        list.push(edge);
        out.jamb = mk(sideGeo(jb.body), mat, cap, true, true);
        out.jamb.instanceColor = out.paint.instanceColor;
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
      g.setAttribute('aFade', this.fade);
      this.sign = mk(g, opts.lightMat, cap, false, false);
    }
    // fallen bumpers (dropBumper): a few of each end, drawn with the body's own materials (nothing open, lit, dented
    // or broken on them)
    this.bits = [];
    this.bitMesh = { 1: [], 2: [] };
    const BC = this.bitCap = 4;
    const zeros = (k) => new THREE.InstancedBufferAttribute(new Float32Array(BC * k), k);
    const z1 = zeros(1), z2 = zeros(2), z4 = zeros(4);
    for (const end of [1, 2]) {
      const B = model.bumper && model.bumper[end];
      if (!B) continue;
      for (const [kind, g0] of B.parts) {
        const g = shareGeo(g0);
        g.setAttribute('aDoor', z2); g.setAttribute('aLight', z4); g.setAttribute('aGauge', z2); g.setAttribute('aDmg', z4); g.setAttribute('aFade', z1);
        for (const n of DENT_NAMES) g.setAttribute(n, z4);
        const m = mk(g, model.mat(kind, kind === 'paint' ? variant : ''), BC, true, true);
        if (kind === 'paint') m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BC * 3).fill(1), 3);
        this.bitMesh[end].push(m);
      }
    }
  }

  // the car's front (or rear) bumper comes off: the model's own piece, thrown with the given velocity
  dropBumper(v, front, vx, vy, vz) {
    const end = front ? 1 : 2, B = this.model.bumper && this.model.bumper[end];
    if (!B || !this.bitMesh[end].length) return false;
    const same = this.bits.filter((b) => b.end === end);
    if (same.length >= this.bitCap) this.bits.splice(this.bits.indexOf(same[0]), 1);
    const c = B.c, ch = Math.cos(v.heading), sh = Math.sin(v.heading);
    this.bits.push({
      end, B, x: v.x + c.x * ch + c.z * sh, y: v.y + c.y, z: v.z - c.x * sh + c.z * ch, vx, vy, vz,
      q: new THREE.Quaternion().setFromAxisAngle(_Yax, v.heading),
      w: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 7),
      col: (v.paintCol || WHITE).clone(), life: 40, rest: false,
    });
    return true;
  }

  // fallen bumpers: tumble, bounce, slide to rest on their face or back, sink away at the end
  updateBits(dt) {
    const L = this.bits;
    for (let i = L.length - 1; i >= 0; i--) {
      const d = L[i];
      d.life -= dt;
      if (d.life <= 0) { L.splice(i, 1); continue; }
      if (d.rest) continue;
      d.vy -= 9.8 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const wl = d.w.length();
      if (wl > 0.01) { _q.setFromAxisAngle(_p.copy(d.w).divideScalar(wl), wl * dt); d.q.premultiply(_q); }
      const gy = groundHeight(d.x, d.z, d.y);
      if (gy < SEA_LEVEL - 0.3 && d.y < SEA_LEVEL) { d.life = Math.min(d.life, 1.5); continue; }
      // the lowest point of the piece's box, as it is turned
      const h = d.B.half;
      _bx.set(1, 0, 0).applyQuaternion(d.q); _by.set(0, 1, 0).applyQuaternion(d.q); _bz.set(0, 0, 1).applyQuaternion(d.q);
      const ext = Math.abs(_bx.y) * h.x + Math.abs(_by.y) * h.y + Math.abs(_bz.y) * h.z;
      if (d.y < gy + ext) {
        d.y = gy + ext;
        if (d.vy < -1.6) { d.vy *= -0.25; d.vx *= 0.6; d.vz *= 0.6; d.w.multiplyScalar(0.5); }
        else {
          d.vy = 0;
          const k = 1 - Math.min(1, 6 * dt);
          d.vx *= k; d.vz *= k; d.w.multiplyScalar(k);
          if (Math.hypot(d.vx, d.vz) < 0.25) {
            // settle the long side level, on whichever side keeps it lowest: a slim bar flat on its face or back, a
            // deep wrap-around fascia upright (or upside down) on its ends
            const yaw = Math.atan2(-_bx.z, _bx.x);
            d.q.setFromAxisAngle(_Yax, yaw);
            if (h.y <= h.z) {
              if (_by.y < 0) d.q.multiply(_q.setFromAxisAngle(_bz.set(0, 0, 1), Math.PI));
              d.y = gy + h.y;
            } else {
              d.q.multiply(_q.setFromAxisAngle(_X, _bz.y >= 0 ? -Math.PI / 2 : Math.PI / 2));
              d.y = gy + h.z;
            }
            d.rest = true;
          }
        }
      }
    }
    const n = { 1: 0, 2: 0 };
    for (const d of L) {
      const k = n[d.end]++, sink = Math.max(0, 1 - d.life / 1.5) * (d.B.half.z * 2 + 0.05);
      _p.set(d.x, d.y - sink, d.z);
      _mA.compose(_p, d.q, _one).multiply(_mB.makeTranslation(-d.B.c.x, -d.B.c.y, -d.B.c.z));
      for (const m of this.bitMesh[d.end]) { m.setMatrixAt(k, _mA); if (m.instanceColor) m.setColorAt(k, d.col); }
    }
    for (const end of [1, 2]) {
      for (const m of this.bitMesh[end]) {
        m.count = n[end]; m.visible = n[end] > 0;
        if (n[end]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      }
    }
  }

  // materials that should mirror the reflection probe, with their strength
  probeMats() {
    const M = this.model.mats, out = [];
    for (const [k, s] of [['paint', 0.85], ['paintpol', 0.85], ['paintCopy', 0.85], ['paintCopypol', 0.85], ['glass', 1], ['glassCopy', 1], ['trim', 0.5], ['trimCopy', 0.5], ['lamps', 0.8], ['wheel', 0.6], ['badge', 0.6], ['jamb', 0.4], ['jambpol', 0.4]]) if (M[k]) out.push([M[k], s]);
    return out;
  }

  begin() {
    this.n = 0; this.nl = 0; this.nr = 0;
    CAB.uCabFill.value = CAB.day + (CAB.night - CAB.day) * ATMO.uNight.value;
  }

  // one car: m = its body matrix, L = [head, tail / brake, signal, reverse] lamp levels, hide = how much of it the
  // LOD cross-fade leaves to the procedural body (0 none)
  add(v, m, L, hide = 0) {
    if (this.n >= this.cap) return false;
    const n = this.n++;
    for (const mesh of this.body) mesh.setMatrixAt(n, m);
    this.fade.setX(n, hide);
    for (let k = 0; k < 4; k++) this.fadeW.setX(n * 4 + k, hide);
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
      if (this.brake) {
        _q.setFromEuler(_e);
        if (w.right) _q.multiply(_ZFLIP);
        _mA.compose(_p, _q, _one).premultiply(m);
        this.brake.setMatrixAt(n * 4 + k, _mA);
      }
    }
    const oL = (v.doorL || 0) > 0.02, oR = (v.doorR || 0) > 0.02;
    this.aDoor.setXY(n, oL ? 1 : 0, oR ? 1 : 0);
    writeDmg(this.dents, this.dmg, n, v);
    this.aLight.setXYZW(n, L[0], L[1], L[2], L[3]);
    // instrument needles: speed (0-240 km/h) and revs (0-8000), at rest with the engine off
    const run = !!v.driver && !v.destroyed;
    this.aGauge.setXY(n, run ? Math.min(1, Math.abs(v.speed || 0) * 3.6 / 240) : 0, run ? Math.min(1, (v.rpm || 0) / 8000) : 0);
    if (this.sign) { this.sign.setMatrixAt(n, m); this.signAttr.setXYZ(n, L[0], L[1], 0); }
    if (oL) this.addDoor(this.doorL, this.side.L, this.nl++, v, m, v.doorL * 1.15, 1, hide);
    if (oR) this.addDoor(this.doorR, this.side.R, this.nr++, v, m, v.doorR * 1.15, -1, hide);
    return true;
  }

  addDoor(set, at, j, v, m, ang, sd, hide) {
    at.fade.setX(j, hide);
    const h = this.meta.hinge, hx = h.x * sd;
    _mA.makeTranslation(hx, 0, h.z).multiply(_mB.makeRotationY(-ang * sd)).multiply(_mC.makeTranslation(-hx, 0, -h.z)).premultiply(m);
    for (const mesh of set.list) mesh.setMatrixAt(j, _mA);
    if (set.jamb) set.jamb.setMatrixAt(j, m);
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
    if (this.brake) fin(this.brake, this.n * 4);
    if (this.sign) { fin(this.sign, this.n); if (this.n) this.signAttr.needsUpdate = true; }
    for (const mesh of this.doorL.list) fin(mesh, this.nl);
    for (const mesh of this.doorR.list) fin(mesh, this.nr);
    if (this.doorL.jamb) fin(this.doorL.jamb, this.nl);
    if (this.doorR.jamb) fin(this.doorR.jamb, this.nr);
    if (this.n) {
      this.aDoor.needsUpdate = true; this.aLight.needsUpdate = true; this.aGauge.needsUpdate = true; this.dmg.needsUpdate = true;
      this.fade.needsUpdate = true; this.fadeW.needsUpdate = true;
      for (const a of this.dents) a.needsUpdate = true;
    }
    for (const [S, k] of [['L', this.nl], ['R', this.nr]]) if (k) { const at = this.side[S]; at.dmg.needsUpdate = true; at.fade.needsUpdate = true; for (const a of at.dents) a.needsUpdate = true; }
  }
}

// credits for the in-game list and the README
export function carCredits() {
  return Object.values(CAR_META.cars).map((c) => c.credit);
}
