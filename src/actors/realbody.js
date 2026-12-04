// Realistic people: Microsoft Rocketbox avatars (MIT licence, see assets/people/LICENSE.txt).
// Walking, running, standing, talking, texting, filming, dancing and cheering come from motion-capture clips,
// sampled and blended here with the gait phase locked to the real ground speed (no foot sliding). Everything
// else - aiming, punching, driving, car-jacking, cowering, lying down, swimming, jumping, scripted poses - comes
// from the procedural animator in humanoid.js, retargeted bone by bone onto the avatar skeleton. Upper and lower
// body blend separately (aim / punch while walking), feet are kept on the ground, gun hands grip.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { atmoMat, GLSL_LAMPS, charIndoorPatch } from '../engine/shaderlib.js';
import { clamp, damp } from '../core/math.js';
import { G } from '../core/state.js';
import { fetchBinary } from '../core/fetchasset.js';

// next to the page first (dev server, GitHub Pages, and the claude.ai artifact - published with the asset files
// beside its page, because its frame only allows fetches from its own origin; the models and clips there as base64
// text: see core/fetchasset.js); a copy of the page opened anywhere else falls back to the public GitHub Pages copy
const BASES = ['assets/people/', 'https://9allproject9-creator.github.io/solara-bay/assets/people/'];
let BASE = BASES[0];
export const AVATARS = {
  f_adult01: 'f', f_adult04: 'f', f_adult08: 'f', f_adult12: 'f', f_party02: 'f', biz_f01: 'f',
  m_adult04: 'm', m_adult06: 'm', m_adult09: 'm', m_adult10: 'm', m_adult12: 'm', m_adult18: 'm',
  biz_m01: 'm', biz_m04: 'm', cop_m01: 'm', cop_m03: 'm', swat_m02: 'm', army_m01: 'm',
};
const POOLS = {
  civ_f: ['f_adult01', 'f_adult04', 'f_adult08', 'f_adult12', 'f_party02', 'biz_f01'],
  civ_m: ['m_adult04', 'm_adult06', 'm_adult09', 'm_adult10', 'm_adult18', 'biz_m01', 'biz_m04'],
  cop: ['cop_m01', 'cop_m03'], swat: ['swat_m02'], army: ['army_m01'], player: ['m_adult12'],
  thug_suit: ['m_adult18', 'm_adult06'], thug_street: ['m_adult18', 'm_adult06'], thug_dock: ['m_adult09', 'm_adult06'],
};
export const PEOPLE = { ready: false, failed: false, av: {}, clips: {}, relaxed: {} };

// recent picks are avoided, so friends spawned together (and crowds) aren't identical twins
const recent = [];
export function pickAvatar(look, sex) {
  if (look && AVATARS[look]) return look;
  const pool = POOLS[look] || POOLS[sex === 'f' ? 'civ_f' : 'civ_m'];
  const fresh = pool.filter((id) => !recent.includes(id));
  const list = fresh.length ? fresh : pool;
  const id = list[Math.floor(Math.random() * list.length)];
  recent.push(id); if (recent.length > 4) recent.shift();
  return id;
}

// procedural bone -> avatar bone (Spine and Spine1 both follow the procedural "spine")
const MAP = [['hips', 'Bip01_Pelvis'], ['spine', 'Bip01_Spine'], ['spine', 'Bip01_Spine1'], ['chest', 'Bip01_Spine2'], ['neck', 'Bip01_Neck'], ['head', 'Bip01_Head'],
  ['shL', 'Bip01_L_Clavicle'], ['shR', 'Bip01_R_Clavicle'],
  ['uaL', 'Bip01_L_UpperArm'], ['faL', 'Bip01_L_Forearm'], ['haL', 'Bip01_L_Hand'], ['uaR', 'Bip01_R_UpperArm'], ['faR', 'Bip01_R_Forearm'], ['haR', 'Bip01_R_Hand'],
  ['thL', 'Bip01_L_Thigh'], ['shinL', 'Bip01_L_Calf'], ['ftL', 'Bip01_L_Foot'], ['thR', 'Bip01_R_Thigh'], ['shinR', 'Bip01_R_Calf'], ['ftR', 'Bip01_R_Foot']];
// the procedural rig's chain (parent of each bone), to get its root-space rotations. The shoulder girdle
// (sh?) drives the clavicles only: the arms take their direction straight from the chest, so throwing a shoulder
// forward moves the shoulder joint without swinging the arm off its line.
const PCHAIN = [['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ['shL', 'chest'], ['shR', 'chest'], ['uaL', 'chest'], ['faL', 'uaL'], ['haL', 'faL'],
  ['uaR', 'chest'], ['faR', 'uaR'], ['haR', 'faR'], ['thL', 'hips'], ['shinL', 'thL'], ['ftL', 'shinL'], ['thR', 'hips'], ['shinR', 'thR'], ['ftR', 'shinR']];
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
// bring the avatar's A-pose to the procedural rest pose (spine straight up, arms and legs straight down)
const ALIGN = [['Bip01_Pelvis', 'Bip01_Spine', UP], ['Bip01_Spine', 'Bip01_Spine1', UP], ['Bip01_Spine1', 'Bip01_Spine2', UP], ['Bip01_Spine2', 'Bip01_Neck', UP], ['Bip01_Neck', 'Bip01_Head', UP],
  ['Bip01_L_UpperArm', 'Bip01_L_Forearm', DOWN], ['Bip01_L_Forearm', 'Bip01_L_Hand', DOWN], ['Bip01_R_UpperArm', 'Bip01_R_Forearm', DOWN], ['Bip01_R_Forearm', 'Bip01_R_Hand', DOWN],
  ['Bip01_L_Thigh', 'Bip01_L_Calf', DOWN], ['Bip01_L_Calf', 'Bip01_L_Foot', DOWN], ['Bip01_R_Thigh', 'Bip01_R_Calf', DOWN], ['Bip01_R_Calf', 'Bip01_R_Foot', DOWN]];
const LOWER = new Set(['Bip01', 'Bip01_Pelvis', 'Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_L_Toe0', 'Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot', 'Bip01_R_Toe0']);
const LOCO = {
  m: ['m_walk_stroll_01', 'm_walk_neutral_01', 'm_walk_neutral', 'm_run_neutral_01', 'm_run_fast_01'],
  f: ['f_walk_stroll_01', 'f_walk_neutral_01', 'f_walk_neutral', 'f_run_neutral_01', 'f_run_fast_01'],
};
const IDLES = ['idle_neutral_01', 'idle_neutral_02', 'idle_neutral_03', 'idle_waiting_01', 'idle_look_around_01'];
// poses played from motion capture (the rest - cheering with arms up, kneeling, guard... - stay procedural:
// the Rocketbox cheer is a polite clap, too mild for a street-fight crowd)
const POSE_CLIP = { film: 'take_picture', dance: 'dancing_neutral' };

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
// additive turns laid on top of the blended pose, in root space: the pelvis turns toward the direction of travel
// (the upper spine turns back to face forward), the head turn of looking at something, and the hit spring
// (hy = round, from a hook / hp = back, from a straight) shared down the spine and neck, and in first person the
// bend of looking down / up with the view (fp: mostly the neck and head, a little of the upper back)
const ADD = {
  Bip01_Pelvis: { leg: 1, look: 0, hy: 0, hp: 0, fp: 0 },
  Bip01_Spine1: { leg: -0.6, look: 0, hy: 0.1, hp: 0.12, fp: 0.1 },
  Bip01_Spine2: { leg: -0.4, look: 0.18, hy: 0.25, hp: 0.22, fp: 0.15 },
  Bip01_Neck: { leg: 0, look: 0.36, hy: 0.3, hp: 0.3, fp: 0.3 },
  Bip01_Head: { leg: 0, look: 0.36, hy: 0.45, hp: 0.5, fp: 0.45 },
};

// ------------------------------------------------------------------ loading ------------------------------------------------------------------
// people pick up the street lamps at night like the ground does (analytic pools, shaderlib GLSL_LAMPS), so they
// aren't black silhouettes on lit pavements
const lampPatch = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRbWP;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRbWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRbWP;\nuniform float uNight;\nuniform float uWet;\n' + GLSL_LAMPS)
    // soaked in the rain: cloth darkens and everything picks up a wet sheen
    .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.74, uWet);')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, uWet);')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * streetLight(vec3(vRbWP.x, 0.0, vRbWP.z)) * 0.45;
      {
        // a rim of city glow along the silhouette, so people read against bright streets at night (cool sky above,
        // warm street below), barely there by day
        float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        float upF = 0.5 + 0.5 * normal.y;
        vec3 rimC = mix(vec3(1.0, 0.62, 0.38), vec3(0.45, 0.55, 0.9), upF);
        totalEmissiveRadiance += (diffuseColor.rgb * 0.6 + 0.04) * rimC * rimF * mix(0.04, 0.55, uNight);
      }`);
  charIndoorPatch(sh, 'vRbWP');
};
const skinPatch = (sh) => {
  lampPatch(sh);
  // a little warmth where light would scatter under the skin
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(0.035, 0.010, 0.005);');
};
function makeMaterials(id, roles, tl) {
  const mats = {};
  for (const r of roles) {
    const tex = tl.load(BASE + id + '_' + r + '.webp');
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const hair = r === 'opacity';
    const hard = r === 'equipment' || r === 'helmet' || r === 'pistol' || r === 'combat_knife';
    const m = new THREE.MeshStandardMaterial({ name: r, map: tex, roughness: r === 'head' ? 0.6 : hard ? 0.55 : 0.84, metalness: r === 'pistol' || r === 'combat_knife' ? 0.5 : 0 });
    if (hair) { m.alphaTest = 0.42; m.side = THREE.DoubleSide; m.alphaToCoverage = true; }
    atmoMat(m, hair ? 'rb_hair' : r === 'head' ? 'rb_skin' : 'rb_cloth', r === 'head' ? skinPatch : lampPatch);
    mats[r] = m;
  }
  return mats;
}

function prepareAvatar(id, gltf, tl) {
  const scene = gltf.scene;
  // glTF splits the multi-material mesh into one skinned mesh per material (body, head, hair, gear...)
  const meshes = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const roles = [...new Set(meshes.flatMap((m) => (Array.isArray(m.material) ? m.material : [m.material]).map((x) => x.name)))];
  const mats = makeMaterials(id, roles, tl);
  for (const m of meshes) m.material = Array.isArray(m.material) ? m.material.map((x) => mats[x.name]) : mats[m.material.name];
  // (the skeleton root Bip01 skins no vertices, so it comes back as a plain node rather than a Bone)
  const byName = {};
  scene.traverse((o) => { if (o.name && o.name.startsWith('Bip01')) byName[o.name] = o; });
  // body bones in parent-first order (facial bones are left at their bind pose)
  const order = [], parent = [];
  const walk = (b, pi) => {
    if (!PEOPLE.bodySet.has(b.name)) return;
    const i = order.length; order.push(b.name); parent.push(pi);
    for (const c of b.children) walk(c, i);
  };
  walk(byName.Bip01, -1);
  const bindQ = order.map((n) => byName[n].quaternion.clone());
  const bindP = order.map((n) => byName[n].position.clone());
  const av = { id, sex: AVATARS[id], scene, mats, order, parent, bindQ, bindP, index: Object.fromEntries(order.map((n, i) => [n, i])) };
  av.leg = byName.Bip01_L_Calf.position.length() + byName.Bip01_L_Foot.position.length();
  // avatar space = the node holding Bip01 (centimetres; that node carries the 0.01 scale)
  const space = byName.Bip01.parent;
  scene.updateMatrixWorld(true);
  av.unit = space.getWorldScale(_v).x;
  const ly = (n) => space.worldToLocal(byName[n].getWorldPosition(_v)).y;
  av.pelvisY = byName.Bip01.position.y;
  av.footY = ly('Bip01_L_Foot'); av.toeY = ly('Bip01_L_Toe0');
  calibrate(av);
  return av;
}

// match the avatar's A-pose to the procedural rest pose; the procedural rest rotations are all identity, so the
// avatar bones' matched root-space rotations ARE the retargeting offsets
function calibrate(av) {
  const root = cloneSkinned(av.scene);
  root.scale.setScalar(1); root.position.set(0, 0, 0); root.quaternion.identity();
  root.updateMatrixWorld(true);
  const get = (n) => root.getObjectByName(n);
  for (const [a, b, dir] of ALIGN) {
    const A = get(a), B = get(b);
    if (!A || !B) continue;
    const d = B.getWorldPosition(_v2).sub(A.getWorldPosition(_v));
    if (d.length() < 0.005) continue; // world units are metres here (the avatar node carries the 0.01 scale)
    d.normalize();
    const nw = _q.setFromUnitVectors(d, dir).multiply(A.getWorldQuaternion(_q2));
    A.quaternion.copy(A.parent.getWorldQuaternion(_q3).invert().multiply(nw));
    A.updateMatrixWorld(true);
  }
  av.off = {};
  for (const [, r] of MAP) av.off[r] = get(r).getWorldQuaternion(new THREE.Quaternion());
  av.neutral = av.order.map((n) => get(n).quaternion.clone());
}

function decodeClips(hdr, bin) {
  const B = hdr.bones.length;
  for (const c of hdr.clips) {
    const rot = new Int16Array(bin, c.offset, c.frames * B * 4);
    const rootY = new Int16Array(bin, c.offset + c.frames * B * 8, c.frames);
    PEOPLE.clips[c.name] = { ...c, B, rot, rootY, period: (c.frames - 1) / c.fps };
  }
}

// For each walk / run clip, on a reference avatar:
//  off = normalised time of the left heel strike (left foot furthest forward), so all clips play in step;
//  eff = the speed the planted foot actually slides back under the body (m/s). That - not the clip's recorded
//        root travel - is the ground speed the clip must be played at for the feet to stay put.
function analyzeLoco(av, clip) {
  const root = cloneSkinned(av.scene);
  root.scale.setScalar(1); root.updateMatrixWorld(true);
  const bones = av.order.map((n) => root.getObjectByName(n));
  const space = bones[0].parent;
  const hb = PEOPLE.hdrIndex, F = clip.frames - 1;
  const feet = ['L', 'R'].map((s) => ({ ft: root.getObjectByName(`Bip01_${s}_Foot`), toe: root.getObjectByName(`Bip01_${s}_Toe0`), p: [] }));
  const pel = root.getObjectByName('Bip01_Pelvis');
  let best = -1e9, bf = 0;
  for (let f = 0; f < F; f++) {
    for (let i = 0; i < bones.length; i++) {
      const k = hb[av.order[i]]; if (k === undefined) continue;
      const o = (f * clip.B + k) * 4, R = clip.rot;
      bones[i].quaternion.set(R[o], R[o + 1], R[o + 2], R[o + 3]).normalize();
    }
    bones[0].position.y = clip.rootY[f] * 0.1;
    root.updateMatrixWorld(true);
    for (const ft of feet) ft.p.push([space.worldToLocal(ft.ft.getWorldPosition(new THREE.Vector3())), space.worldToLocal(ft.toe.getWorldPosition(new THREE.Vector3()))]);
    const z = feet[0].ft.getWorldPosition(_v).z - pel.getWorldPosition(_v2).z;
    if (z > best) { best = z; bf = f; }
  }
  // a foot is planted when its heel or toes are near the ground AND it slides back with the ground; height alone
  // also catches a heel skimming forward low in a running swing
  const back = [], lowA = [];
  for (const ft of feet) {
    const minH = Math.min(...ft.p.map((p) => p[0].y)), minT = Math.min(...ft.p.map((p) => p[1].y));
    const b = [], lo = [];
    for (let i = 0; i < F; i++) {
      const j = (i + 1) % F;
      const heel = ft.p[i][0].y < minH + 2.5, toe = ft.p[i][1].y < minT + 2.5;
      const k = heel ? 0 : 1;
      b.push(-(ft.p[j][k].z - ft.p[i][k].z) * clip.fps); lo.push(heel || toe);
    }
    back.push(b); lowA.push(lo);
  }
  const vs = [];
  for (let s = 0; s < 2; s++) for (let i = 0; i < F; i++) if (lowA[s][i] && back[s][i] > 0) vs.push(back[s][i]);
  vs.sort((a, b) => a - b);
  const effCm = vs.length ? vs[Math.floor(vs.length * 0.6)] : clip.speed * 100;
  const contact = [0, 1].map((s) => {
    const c = new Float32Array(F + 1);
    for (let i = 0; i < F; i++) c[i] = lowA[s][i] && back[s][i] > effCm * 0.45 ? 1 : 0;
    c[F] = c[0];
    return c;
  });
  return { off: bf / F, eff: Math.max(0.2, effCm / 100), contact };
}

export async function loadPeople(progress) {
  try {
    let hdr = null;
    for (const b of BASES) {
      try { const r = await fetch(b + 'clips.json'); if (r.ok) { hdr = await r.json(); BASE = b; break; } } catch (e) { /* next */ }
    }
    if (!hdr) throw new Error('people assets not reachable');
    const bin = await fetchBinary(BASE + 'clips.bin');
    PEOPLE.bodySet = new Set(hdr.bones);
    PEOPLE.hdrIndex = Object.fromEntries(hdr.bones.map((n, i) => [n, i]));
    decodeClips(hdr, bin);
    const loader = new GLTFLoader(), tl = new THREE.TextureLoader();
    const ids = Object.keys(AVATARS);
    let done = 0;
    await Promise.all(ids.map(async (id) => {
      const gltf = await loader.parseAsync(await fetchBinary(BASE + id + '.glb'), BASE);
      PEOPLE.av[id] = prepareAvatar(id, gltf, tl);
      done++; if (progress) progress(done / ids.length);
    }));
    // relaxed hands (from a standing clip) and the gait offsets, per sex
    for (const sex of ['m', 'f']) {
      const av = PEOPLE.av[sex === 'm' ? 'm_adult12' : 'f_adult01'];
      const c = PEOPLE.clips[sex + '_idle_neutral_01'];
      const rel = {};
      for (const n of av.order) if (/Finger/.test(n)) { const k = PEOPLE.hdrIndex[n]; const R = c.rot; rel[n] = new THREE.Quaternion(R[k * 4], R[k * 4 + 1], R[k * 4 + 2], R[k * 4 + 3]).normalize(); }
      PEOPLE.relaxed[sex] = rel;
      PEOPLE.refLeg = PEOPLE.refLeg || {};
      PEOPLE.refLeg[sex] = av.leg;
      for (const name of LOCO[sex]) Object.assign(PEOPLE.clips[name], analyzeLoco(av, PEOPLE.clips[name]));
    }
    PEOPLE.ready = true;
  } catch (e) {
    console.warn('realistic people unavailable, using procedural humans', e);
    PEOPLE.failed = true;
    PEOPLE.error = String((e && e.stack) || e);
  }
  return PEOPLE.ready;
}

// ------------------------------------------------------------------ one character ------------------------------------------------------------------
// a clip "deck": plays one clip at a time, cross-fading into the next pick when the current one ends
class Deck {
  constructor(names) { this.names = names; this.cur = null; this.t = 0; this.prev = null; this.pt = 0; this.fade = 1; }
  pick() { const n = this.names.filter((x) => !this.cur || x !== this.cur.name); return PEOPLE.clips[n[Math.floor(Math.random() * n.length)]] || this.cur; }
  update(dt, active) {
    if (!this.cur) { this.cur = this.pick(); this.t = Math.random() * (this.cur.period * 0.6); }
    if (!active) return;
    this.t += dt; this.pt += dt; this.fade = Math.min(1, this.fade + dt / 0.6);
    if (this.t > this.cur.period - 0.65) { this.prev = this.cur; this.pt = this.t; this.cur = this.pick(); this.t = 0; this.fade = 0; }
  }
  emit(out, w) {
    if (w <= 0.001 || !this.cur) return;
    out.push([this.cur, this.t, w * this.fade]);
    if (this.fade < 1 && this.prev) out.push([this.prev, Math.min(this.pt, this.prev.period), w * (1 - this.fade)]);
  }
}

export class RealBody {
  constructor(id, human) {
    const av = PEOPLE.av[id];
    this.av = av; this.id = id; this.sex = av.sex; this.human = human;
    this.scene = cloneSkinned(av.scene);
    this.scene.name = 'real_' + id;
    const byName = {};
    const meshes = [];
    this.scene.traverse((o) => {
      if (o.isSkinnedMesh) meshes.push(o);
      if (o.name && o.name.startsWith('Bip01')) byName[o.name] = o;
    });
    // the per-material pieces share one skeleton (one bone texture to update instead of several)
    // culling sphere: 1.5 m round the hips. It is tested in the mesh's own frame, which is turned and scaled inside
    // the avatar (Z-up, centimetres), so the hips' place is worked out in that frame - written straight in as
    // (0, 95, 0) it sat on the ground behind the body, and from the body's own eyes (first person) the whole body
    // was culled away
    this.scene.updateMatrixWorld(true); // (not placed yet: this is each mesh's frame within the character)
    for (const m of meshes) {
      if (m !== meshes[0]) { m.skeleton.dispose(); m.bind(meshes[0].skeleton, m.bindMatrix); }
      m.castShadow = true; m.receiveShadow = true;
      const toMesh = new THREE.Matrix4().copy(m.matrixWorld).invert(), ms = new THREE.Vector3().setFromMatrixScale(m.matrixWorld).x || 1;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0).applyMatrix4(toMesh), 1.5 / ms);
    }
    this.meshes = meshes;
    // what the rest of the game sees as "the mesh" (shadow on/off, skeleton disposal)
    this.mesh = {
      get castShadow() { return meshes[0].castShadow; },
      set castShadow(v) { for (const m of meshes) m.castShadow = v; },
      skeleton: { dispose: () => meshes[0].skeleton.dispose() },
    };
    this.byName = byName;
    this.bones = av.order.map((n) => byName[n]);
    this.n = this.bones.length;
    this.lower = av.order.map((n) => LOWER.has(n));
    this.isFinger = av.order.map((n) => /Finger/.test(n));
    this.rightFinger = av.order.map((n) => /_R_Finger/.test(n));
    this.leftFinger = av.order.map((n) => /_L_Finger/.test(n));
    this.mapped = av.order.map((n) => { const m = MAP.find((x) => x[1] === n); return m ? m[0] : null; });
    this.relaxed = av.order.map((n) => PEOPLE.relaxed[this.sex][n] || null);
    // hand shapes: a grip (gun, wheel) and a tight punching fist with the thumb folded across
    const curl = (tight) => av.order.map((n, i) => {
      const r = this.relaxed[i]; if (!r) return null;
      // bend axis = the way the relaxed finger already curls from the straight bind pose
      const d = _q.copy(av.bindQ[i]).invert().multiply(r);
      const ang = 2 * Math.acos(clamp(Math.abs(d.w), 0, 1));
      const axis = ang > 0.05 ? _v.set(d.x, d.y, d.z).normalize().multiplyScalar(d.w < 0 ? -1 : 1) : _v.set(0, 0, 1);
      const thumb = /Finger0/.test(n), tip = /Finger\d2$/.test(n), mid = /Finger\d1$/.test(n);
      const extra = tight
        ? (thumb ? (tip ? 0.6 : mid ? 0.8 : 0.5) : tip ? 1.05 : mid ? 1.6 : 1.45)
        : (thumb ? (tip ? 0.35 : mid ? 0.45 : 0.25) : tip ? 0.75 : mid ? 1.2 : 1.05);
      return r.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, extra));
    });
    this.fist = curl(false);
    this.pfist = curl(true);
    // scratch
    this.T = av.order.map(() => new THREE.Quaternion());      // procedural targets (root space)
    this.F = av.order.map(() => new THREE.Quaternion());      // final pose (root space)
    this.P = av.order.map(() => new THREE.Vector3());         // final positions (root space, cm) for the leg chains
    this.acc = new Float32Array(this.n * 4);
    this.pw = {};
    for (const [p] of PCHAIN) this.pw[p] = new THREE.Quaternion();
    // blend state
    this.wLo = 1; this.wUp = 1; this.phase = Math.random(); this.gOff = 0; this.grip = 0; this.gripL = 0;
    this.wTalk = 0; this.wPhone = 0; this.wPose = 0; this.wDrunk = 0; this.poseClip = null; this.poseT = 0;
    this.idle = new Deck(IDLES.map((x) => this.sex + '_' + x));
    this.talk = new Deck([this.sex + '_gestic_talk_neutral_01']);
    this.angry = new Deck([this.sex + '_gestic_talk_excited_01']);
    this.phone = new Deck([this.sex + '_cell_phone_textmessage']);
    this.drunk = new Deck([this.sex + '_idle_drunk_01']);
    this.loco = LOCO[this.sex].map((n) => PEOPLE.clips[n]);
    this.ratio = av.leg / (this.loco[0].leg || av.leg);
    // ground speed of each walk / run clip for this avatar (longer legs cover more ground per step)
    this.ls = this.loco.map((c) => c.eff * (av.leg / PEOPLE.refLeg[this.sex]));
    // attachment points that behave like the procedural bones (same orientation, metre scale)
    const proxy = (bn, pn) => {
      const o = new THREE.Object3D(); o.name = 'proxy_' + pn;
      o.quaternion.copy(av.off[bn]).invert();
      o.scale.setScalar(1 / av.unit);
      byName[bn].add(o); return o;
    };
    this.proxy = { haR: proxy('Bip01_R_Hand', 'haR'), haL: proxy('Bip01_L_Hand', 'haL'), head: proxy('Bip01_Head', 'head') };
    this.outs = [];
    this.cL = 0; this.cR = 0; this.moveW = 0;
    this.locks = [0, 1].map(() => ({ on: false, w: 0, pos: new THREE.Vector3() }));
    this.legIx = ['L', 'R'].map((s) => [`Bip01_${s}_Thigh`, `Bip01_${s}_Calf`, `Bip01_${s}_Foot`, `Bip01_${s}_Toe0`].map((n) => av.index[n]));
  }

  // first person the camera is inside the head: the head mesh is left out of the picture but still casts its
  // shadow - it gets a copy of its material that writes neither colour nor depth (the shadow pass draws depth with
  // a material of its own). (Shrinking the head bone instead pulled the neck skin into a funnel in front of the
  // eyes, and took the head off the shadow.) Without a separate head mesh, the head bone is shrunk as before.
  setHeadVisible(v) {
    if (this.headShown === v) return;
    this.headShown = v;
    const hm = this.headMeshes || (this.headMeshes = this.meshes.filter((m) => !Array.isArray(m.material) && /head/i.test(m.material.name || '')));
    if (!hm.length) { this.byName.Bip01_Head.scale.setScalar(v ? 1 : 0.0001); return; }
    for (const m of hm) {
      const u = m.userData;
      if (!u.mat0) u.mat0 = m.material;
      if (!v && !u.matHid) { u.matHid = u.mat0.clone(); u.matHid.colorWrite = false; u.matHid.depthWrite = false; }
      m.material = v ? u.mat0 : u.matHid;
    }
  }

  dispose() {
    if (this.meshes[0] && this.meshes[0].skeleton) this.meshes[0].skeleton.dispose();
    for (const m of this.headMeshes || []) if (m.userData.matHid) m.userData.matHid.dispose();
    this.scene.removeFromParent();
  }

  // sample the active clips into this.acc (summed, hemisphere-aligned quaternions) and return the root height (cm)
  sample(list) {
    const acc = this.acc, av = this.av, hi = PEOPLE.hdrIndex;
    acc.fill(0);
    let wsum = 0, ry = 0;
    for (const [c, t0, w] of list) {
      let ft = t0 * c.fps;
      if (c.loop) { const P = c.frames - 1; ft %= P; if (ft < 0) ft += P; } else ft = clamp(ft, 0, c.frames - 1);
      const f0 = Math.floor(ft), f1 = Math.min(c.frames - 1, f0 + 1), a = ft - f0, R = c.rot, B = c.B;
      for (let i = 0; i < this.n; i++) {
        if (!this.lodFingers && this.isFinger[i]) continue;
        const k = hi[av.order[i]];
        const o0 = (f0 * B + k) * 4, o1 = (f1 * B + k) * 4;
        let x1 = R[o1], y1 = R[o1 + 1], z1 = R[o1 + 2], w1 = R[o1 + 3];
        const x0 = R[o0], y0 = R[o0 + 1], z0 = R[o0 + 2], w0 = R[o0 + 3];
        if (x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1 < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; }
        let x = x0 + (x1 - x0) * a, y = y0 + (y1 - y0) * a, z = z0 + (z1 - z0) * a, ww = w0 + (w1 - w0) * a;
        const inv = w / (Math.hypot(x, y, z, ww) || 1);
        x *= inv; y *= inv; z *= inv; ww *= inv;
        const j = i * 4;
        if (acc[j] * x + acc[j + 1] * y + acc[j + 2] * z + acc[j + 3] * ww < 0) { x = -x; y = -y; z = -z; ww = -ww; }
        acc[j] += x; acc[j + 1] += y; acc[j + 2] += z; acc[j + 3] += ww;
      }
      ry += (c.rootY[f0] + (c.rootY[f1] - c.rootY[f0]) * a) * 0.1 * w;
      wsum += w;
    }
    return wsum > 0 ? (ry / wsum) * this.ratio : this.av.pelvisY;
  }

  update(dt, Pm, s, human) {
    const av = this.av;
    const spd = Pm.speed || 0;
    // level of detail by distance to the camera: fingers stop updating past 15 m, and past 40 m the body
    // updates every other frame (with the time of both)
    const cam = G.camera ? G.camera.position : null, rp = human.root.position;
    const camD2 = cam ? (rp.x - cam.x) ** 2 + (rp.z - cam.z) ** 2 : 0;
    this.lodFingers = camD2 < 15 * 15;
    if (camD2 > 40 * 40) {
      this.lodAcc = (this.lodAcc || 0) + dt;
      if ((this.lodTick = !this.lodTick)) return;
      dt = this.lodAcc; this.lodAcc = 0;
    } else this.lodAcc = 0;
    // ---- how much of the body follows motion capture ----
    const poseName = Pm.pose || null;
    const clipPose = poseName && POSE_CLIP[poseName];
    // (squaring up is the fighting stance below, not a pose: circling an opponent keeps the captured gait)
    const procPose = poseName && !clipPose && poseName !== 'guard' ? s.poseW : 0;
    // fighting: the stance takes the legs while standing (walking keeps the captured gait); arms always
    const fightStill = (s.fightW || 0) * (1 - clamp(spd / 1.4, 0, 1));
    const block = Math.max(s.sitW, s.cowerW, s.downW, s.swimW, s.airW, s.act ? s.actW : 0, procPose, fightStill);
    const fullT = clamp(1 - block * 1.6, 0, 1);
    // (a solid hit also hands the upper body to the procedural hit reaction for its quarter second)
    const upT = fullT * (1 - Math.max(s.aimW, s.punch >= 0 ? 1 : 0, s.fightW || 0, s.rlW || 0, Math.min(1, Math.max(s.hit * 1.5, (s.flinch || 0) * 1.3))));
    this.wLo = damp(this.wLo, fullT, 12, dt);
    this.wUp = damp(this.wUp, upT, 14, dt);
    const mocap = this.wLo > 0.002 || this.wUp > 0.002;

    // ---- motion capture layer ----
    let rootY = av.pelvisY;
    if (mocap) {
      const out = this.outs; out.length = 0;
      const L = this.loco, ls = this.ls;
      // speed axis: idle -> stroll -> walk -> brisk walk -> run -> sprint
      const stand = clamp(1 - spd / 0.38, 0, 1);
      const moveW = this.moveW = 1 - stand;
      if (moveW > 0.001) {
        let i = 0;
        while (i < L.length - 2 && spd > ls[i + 1]) i++;
        const a = ls[i], b = ls[i + 1];
        const k = clamp((spd - a) / Math.max(0.01, b - a), 0, 1);
        const strideA = ls[i] * L[i].period, strideB = ls[i + 1] * L[i + 1].period;
        const stride = strideA + (strideB - strideA) * k;
        // (backing away plays the walk in reverse: time-reversed walking is a fair backward walk)
        this.phase = ((this.phase + (s.back ? -1 : 1) * (dt * Math.max(spd, 0.25)) / stride) % 1 + 1) % 1;
        const pa = (this.phase + L[i].off) % 1, pb2 = (this.phase + L[i + 1].off) % 1;
        if (k < 0.999) out.push([L[i], pa * L[i].period, moveW * (1 - k)]);
        if (k > 0.001) out.push([L[i + 1], pb2 * L[i + 1].period, moveW * k]);
        // which feet are planted right now (for foot locking)
        const cAt = (c, p, f) => { const x = p * (c.frames - 1), f0 = Math.floor(x); return c.contact[f][f0] + (c.contact[f][Math.min(c.frames - 1, f0 + 1)] - c.contact[f][f0]) * (x - f0); };
        this.cL = moveW * ((1 - k) * cAt(L[i], pa, 0) + k * cAt(L[i + 1], pb2, 0));
        this.cR = moveW * ((1 - k) * cAt(L[i], pa, 1) + k * cAt(L[i + 1], pb2, 1));
      } else { this.cL = 0; this.cR = 0; }
      // standing: idle, or a clip that fits what the character is doing
      const standing = spd < 0.5;
      this.wTalk = damp(this.wTalk, standing && s.talk > 0 ? 1 : 0, 6, dt);
      const phoneOn = (Pm.idleStyle !== undefined ? Pm.idleStyle : s.idleStyle) === 1;
      this.wPhone = damp(this.wPhone, standing && phoneOn && s.talk <= 0 ? 1 : 0, 4, dt);
      if (clipPose && (!this.poseClip || this.poseClip.name !== this.sex + '_' + clipPose)) { this.poseClip = PEOPLE.clips[this.sex + '_' + clipPose]; this.poseT = 0; }
      this.wPose = damp(this.wPose, clipPose ? s.poseW : 0, 6, dt);
      this.wDrunk = damp(this.wDrunk, Pm.drunk ? 1 : 0, 3, dt);
      const special = Math.min(1, this.wTalk + this.wPhone + this.wPose + this.wDrunk);
      const idleW = stand * (1 - special);
      this.idle.update(dt, idleW > 0.001); this.idle.emit(out, idleW);
      const tw = stand * this.wTalk;
      if (s.angry > 0) { this.angry.update(dt, tw > 0.001); this.angry.emit(out, tw); } else { this.talk.update(dt, tw > 0.001); this.talk.emit(out, tw); }
      this.phone.update(dt, this.wPhone > 0.001); this.phone.emit(out, stand * this.wPhone * (1 - this.wTalk));
      this.drunk.update(dt, this.wDrunk > 0.001); this.drunk.emit(out, stand * this.wDrunk * (1 - this.wTalk) * (1 - this.wPhone));
      if (this.poseClip && this.wPose > 0.001) {
        this.poseT += dt;
        if (this.poseT > this.poseClip.period) this.poseT -= this.poseClip.period * 0.7; // keep going
        out.push([this.poseClip, this.poseT, this.wPose]);
      }
      rootY = this.sample(out);
    }

    // ---- procedural layer, retargeted ----
    const pb = human.pb, pw = this.pw;
    for (const [p, par] of PCHAIN) { const q = pw[p].copy(pb[p].quaternion); if (par) q.premultiply(pw[par]); }
    const n = this.n, T = this.T, F = this.F, Pp = this.P, bones = this.bones, acc = this.acc;
    const fists = (s.fightW || 0) > 0.3;
    const gripR = this.grip = damp(this.grip, fists || (human.bones.haR && human.bones.haR.children.length) || (human.umbrella || 0) > 0.5 || (this.wheelW || 0) > 0.5 ? 1 : 0, 12, dt);
    const gripL = this.gripL = damp(this.gripL, fists || (human.ikL && human.ikL.w > 0.5) || (s.aimW > 0.5 && s.twoHand > 0.5) || (s.sitW > 0.5 && !Pm.bench) ? 1 : 0, 10, dt);
    const look = this.wUp > 0.01 ? s.look * this.wUp : 0;
    const upright = (1 - s.downW) * (1 - s.cowerW);
    const hp = (s.hrP || 0) * upright, hy = (s.hrY || 0) * upright, legYaw = (s.legYaw || 0) * this.wLo;
    // (first person: only on top of motion capture - aiming or squared up, the procedural pose bends the head itself)
    const fpL = (s.fpLook || 0) * this.wUp * upright;
    const addOn = look !== 0 || Math.abs(hp) + Math.abs(hy) > 1e-4 || Math.abs(legYaw) > 1e-4 || Math.abs(fpL) > 1e-4;
    for (let i = 0; i < n; i++) {
      if (!this.lodFingers && this.isFinger[i]) continue; // far away: fingers keep their last pose
      const pi = av.parent[i];
      const m = this.mapped[i];
      // procedural target in root space
      if (m) T[i].copy(pw[m]).multiply(av.off[av.order[i]]);
      else if (this.relaxed[i]) T[i].copy(pi >= 0 ? T[pi] : _q.identity()).multiply(this.relaxed[i]);
      else T[i].copy(pi >= 0 ? T[pi] : _q.identity()).multiply(av.neutral[i]);
      // procedural local
      const local = _q2.copy(pi >= 0 ? T[pi] : _q.identity()).invert().multiply(T[i]);
      // blend with motion capture
      const w = this.lower[i] ? this.wLo : this.wUp;
      if (mocap && w > 0.001) {
        const j = i * 4;
        _q3.set(acc[j], acc[j + 1], acc[j + 2], acc[j + 3]);
        if (_q3.lengthSq() > 1e-8) { _q3.normalize(); local.slerp(_q3, w); }
      }
      // hands: grip the gun / wheel, or clench for a fight
      if (this.isFinger[i]) {
        const g = this.rightFinger[i] ? gripR : this.leftFinger[i] ? gripL : 0;
        const shape = fists ? this.pfist[i] : this.fist[i];
        if (g > 0.01 && shape) local.slerp(shape, g);
      }
      // final root-space rotation, plus the additive turns (travel, look, hit spring) on top of everything
      F[i].copy(pi >= 0 ? F[pi] : _q.identity()).multiply(local);
      const ad = addOn ? ADD[av.order[i]] : null;
      if (ad) {
        const yaw = ad.leg * legYaw + ad.look * look + ad.hy * hy, pitch = ad.hp * hp - ad.fp * fpL;
        if (yaw !== 0 || pitch !== 0) {
          _q3.setFromAxisAngle(UP, yaw);
          if (pitch) _q3.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -pitch));
          F[i].premultiply(_q3);
          local.copy(pi >= 0 ? _q.copy(F[pi]).invert() : _q.identity()).multiply(F[i]);
        }
      }
      bones[i].quaternion.copy(local);
    }

    // ---- root: height from the clips / the procedural hips, then keep the feet on the ground ----
    const procY = av.pelvisY * (pb.hips.position.y / human.baseHipY);
    let y = procY + (rootY - procY) * this.wLo;
    const root = bones[0];
    root.position.set(av.bindP[0].x + pb.hips.position.x * 100 * (1 - this.wLo), y, av.bindP[0].z + pb.hips.position.z * 100 * (1 - this.wLo));
    const ground = 1 - Math.max(s.sitW, s.downW, s.swimW, s.airW, s.act === 'getup' ? s.actW : 0);
    if (ground > 0.01) {
      // forward kinematics for the two leg chains only (cheap), in avatar space (cm)
      Pp[0].copy(root.position);
      for (let i = 1; i < n; i++) {
        if (!this.lower[i] && av.order[i] !== 'Bip01_Spine') continue;
        const pi = av.parent[i];
        Pp[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(Pp[pi]);
      }
      // height correction from the planted foot only (both feet when standing): a running stride must still
      // leave the ground between steps, so in a flight phase the correction just holds
      let minY = 1e9;
      const both = !mocap || this.moveW < 0.5;
      for (let s = 0; s < 2; s++) {
        if (!both && (s ? this.cR : this.cL) < 0.5) continue;
        const [, , iF, iTo] = this.legIx[s];
        minY = Math.min(minY, Pp[iF].y - av.footY, Pp[iTo].y - av.toeY);
      }
      if (minY < 1e8) this.gOff = damp(this.gOff, -minY, 10, dt);
      root.position.y = y + this.gOff * ground;
      const lift = root.position.y - Pp[0].y;
      for (let i = 0; i < n; i++) if (this.lower[i] || av.order[i] === 'Bip01_Spine') Pp[i].y += lift;
      // planted feet stay where they touched down (two-bone IK on each leg); not worth it far from the camera
      const nearCam = camD2 < 40 * 40;
      if (this.wLo > 0.5 && mocap && nearCam) { this.lockFoot(0, this.cL * this.wLo, dt); this.lockFoot(1, this.cR * this.wLo, dt); }
      else { this.locks[0].on = false; this.locks[1].on = false; this.locks[0].w = this.locks[1].w = 0; }
    } else this.gOff = damp(this.gOff, 0, 6, dt);
    if ((human.gunPose || human.ikL) && camD2 < 30 * 30) this.solveGun(human);
    // driving: both hands on the steering wheel (eased in and out as the seat is taken and left)
    this.wheelW = damp(this.wheelW || 0, Pm.wheel && s.sitW > 0.5 && !Pm.bench ? 1 : 0, 8, dt);
    if (Pm.wheel) this.wheel = Pm.wheel;
    if (this.wheelW > 0.01 && this.wheel && !human.gunPose && !human.ikL && camD2 < 30 * 30) this.solveWheel(human, this.wheel, this.wheelW);
    // an umbrella in the rain (peds.js sets human.umbrella 0..1)
    const filming = (human.film || 0) > 0.01 && !human.gunPose && !human.ikL;
    if (filming) this.solveFilm(human, human.film);
    else if (this.phoneMesh) this.phoneMesh.visible = false;
    if (!filming && (human.umbrella || 0) > 0.01 && !human.gunPose && !human.ikL) this.solveUmbrella(human, human.umbrella);
    else if (this.umbMesh) this.umbMesh.visible = false;
    // grappling: both hands onto the other body (collar / forearms)
    if (human.grip && human.grip.w > 0.01 && !human.gunPose && !human.ikL && camD2 < 30 * 30) this.solveGrip(human, human.grip);
  }

  // grappling: each hand onto a point in the world - the holder's on the other one's collar, the held one's on the
  // forearms holding them - the fist on the point (the wrist a hand short of it), elbows down and a little out
  solveGrip(human, g) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones, ix = av.index;
    const iRU = ix.Bip01_R_UpperArm, iRE = ix.Bip01_R_Forearm, iRH = ix.Bip01_R_Hand;
    const iLU = ix.Bip01_L_UpperArm, iLE = ix.Bip01_L_Forearm, iLH = ix.Bip01_L_Hand, iHead = ix.Bip01_Head;
    if ([iRU, iRE, iRH, iLU, iLE, iLH, iHead].some((i) => i === undefined)) return;
    if (av.parent[iRH] !== iRE || av.parent[iRE] !== iRU || av.parent[iLH] !== iLE || av.parent[iLE] !== iLU) return;
    if (!this.armIx) {
      const set = new Set();
      for (const i0 of [iRH, iLH, iHead]) { let i = i0; while (i > 0) { set.add(i); i = av.parent[i]; } }
      this.armIx = [...set].sort((a, b) => a - b);
    }
    if (this.palm === undefined) { const f2 = ix.Bip01_L_Finger2; this.palm = f2 !== undefined ? av.bindP[f2].length() * 0.65 : 0.07 / av.unit; }
    P[0].copy(bones[0].position);
    for (const i of this.armIx) { const pi = av.parent[i]; P[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(P[pi]); }
    const inv = _m.copy(bones[0].parent.matrixWorld).invert(), rmw = human.root.matrixWorld;
    const fwd = _b1.set(0, 0, 1).transformDirection(rmw).transformDirection(inv);
    const up = _b2.set(0, 1, 0).transformDirection(rmw).transformDirection(inv);
    const left = _b3.set(1, 0, 0).transformDirection(rmw).transformDirection(inv);
    for (let side = 0; side < 2; side++) {
      const W = side ? g.R : g.L;
      if (!W) continue;
      const iU = side ? iRU : iLU, iE = side ? iRE : iLE, iH = side ? iRH : iLH;
      const tgt = _w4.copy(W).applyMatrix4(inv);
      tgt.addScaledVector(_w5.copy(tgt).sub(P[iU]).normalize(), -this.palm);
      const pole = _g10.copy(up).multiplyScalar(-0.8).addScaledVector(left, side ? -0.5 : 0.5).addScaledVector(fwd, -0.15);
      this.solveArm(iU, iE, iH, tgt, pole, Math.min(1, g.w) * ((side ? g.wR : g.wL) ?? 1), null);
    }
  }

  // filming on a phone: the right hand held up at eye height, arm's length out, the phone upright with its screen
  // to the face
  solveFilm(human, w) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones, ix = av.index;
    const iRU = ix.Bip01_R_UpperArm, iRE = ix.Bip01_R_Forearm, iRH = ix.Bip01_R_Hand, iLH = ix.Bip01_L_Hand, iHead = ix.Bip01_Head;
    if ([iRU, iRE, iRH, iLH, iHead].some((i) => i === undefined) || av.parent[iRH] !== iRE || av.parent[iRE] !== iRU) return;
    if (!this.armIx) {
      const set = new Set();
      for (const i0 of [iRH, iLH, iHead]) { let i = i0; while (i > 0) { set.add(i); i = av.parent[i]; } }
      this.armIx = [...set].sort((a, b) => a - b);
    }
    P[0].copy(bones[0].position);
    for (const i of this.armIx) { const pi = av.parent[i]; P[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(P[pi]); }
    const space = bones[0].parent;
    const inv = _m.copy(space.matrixWorld).invert(), rmw = human.root.matrixWorld;
    const fwd = _b1.set(0, 0, 1).transformDirection(rmw).transformDirection(inv);
    const up = _b2.set(0, 1, 0).transformDirection(rmw).transformDirection(inv);
    const left = _b3.set(1, 0, 0).transformDirection(rmw).transformDirection(inv);
    const s = this.proxy.haR.scale.x;
    const tgt = _g7.copy(P[iHead]).addScaledVector(fwd, 0.42 * s).addScaledVector(up, -0.06 * s).addScaledVector(left, -0.06 * s);
    const pole = _g10.copy(up).multiplyScalar(-0.85).addScaledVector(left, -0.5);
    this.solveArm(iRU, iRE, iRH, tgt, pole, Math.min(1, w * 1.3), null);
    if (!this.phoneMesh) { this.phoneMesh = makePhone(); space.add(this.phoneMesh); }
    const ph = this.phoneMesh;
    ph.visible = w > 0.3;
    ph.position.copy(P[iRH]).addScaledVector(up, 0.07 * s).addScaledVector(fwd, 0.02 * s);
    _gm.makeBasis(_g8.copy(left).negate(), _g9.copy(up), _g5.copy(fwd).negate());
    ph.quaternion.setFromRotationMatrix(_gm);
    ph.scale.setScalar(s);
  }

  // the right hand up in front of the chest holding the handle, the umbrella standing straight up from it
  solveUmbrella(human, w) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones, ix = av.index;
    const iRU = ix.Bip01_R_UpperArm, iRE = ix.Bip01_R_Forearm, iRH = ix.Bip01_R_Hand, iLH = ix.Bip01_L_Hand, iHead = ix.Bip01_Head;
    if ([iRU, iRE, iRH, iLH, iHead].some((i) => i === undefined) || av.parent[iRH] !== iRE || av.parent[iRE] !== iRU) return;
    if (!this.armIx) {
      const set = new Set();
      for (const i0 of [iRH, iLH, iHead]) { let i = i0; while (i > 0) { set.add(i); i = av.parent[i]; } }
      this.armIx = [...set].sort((a, b) => a - b);
      const f2 = ix.Bip01_L_Finger2;
      this.palm = f2 !== undefined ? av.bindP[f2].length() * 0.65 : 0.07 / av.unit;
    }
    P[0].copy(bones[0].position);
    for (const i of this.armIx) { const pi = av.parent[i]; P[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(P[pi]); }
    const space = bones[0].parent;
    const inv = _m.copy(space.matrixWorld).invert(), rmw = human.root.matrixWorld;
    const fwd = _b1.set(0, 0, 1).transformDirection(rmw).transformDirection(inv);
    const up = _b2.set(0, 1, 0).transformDirection(rmw).transformDirection(inv);
    const left = _b3.set(1, 0, 0).transformDirection(rmw).transformDirection(inv);
    const s = this.proxy.haR.scale.x; // metres -> avatar units
    const tgt = _g7.copy(P[iRU]).addScaledVector(fwd, 0.25 * s).addScaledVector(left, 0.15 * s).addScaledVector(up, -0.05 * s);
    const pole = _g10.copy(up).multiplyScalar(-0.8).addScaledVector(left, -0.55);
    this.solveArm(iRU, iRE, iRH, tgt, pole, Math.min(1, w * 1.2), null);
    if (!this.umbMesh) { this.umbMesh = makeUmbrella(); space.add(this.umbMesh); }
    const u = this.umbMesh;
    u.visible = w > 0.25;
    u.position.copy(P[iRH]).addScaledVector(fwd, 0.03 * s).addScaledVector(left, 0.02 * s);
    // straight up, leaning a touch forward into the walk; opens as it comes up
    u.quaternion.setFromUnitVectors(_g8.set(0, 1, 0), _g9.copy(up).addScaledVector(fwd, -0.2).addScaledVector(left, -0.1).normalize());
    u.scale.setScalar(s);
    const open = clamp((w - 0.25) / 0.6, 0.15, 1);
    u.children[0].scale.set(open, 1, open);
  }

  // ---- guns: first where the gun should be, then both hands onto it ----
  // The gun hangs off the right hand, so placing the gun means placing that hand: from the wanted gun transform the
  // hand's transform follows, and the right arm is solved to put it there. Wanted gun poses (root space): aiming a
  // long gun - butt in the shoulder pocket, barrel where you look; a pistol - out in front of the eyes; the low ready
  // - butt in the shoulder, muzzle down across the body; reloading - in front of the chest, canted. Then the left
  // hand goes to the gun's support point (or wherever the reload has it: magazine well, belt, charging handle).
  solveGun(human) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones;
    const ix = av.index;
    const iRU = ix.Bip01_R_UpperArm, iRE = ix.Bip01_R_Forearm, iRH = ix.Bip01_R_Hand;
    const iLU = ix.Bip01_L_UpperArm, iLE = ix.Bip01_L_Forearm, iLH = ix.Bip01_L_Hand, iHead = ix.Bip01_Head, iChest = ix.Bip01_Spine2;
    if ([iRU, iRE, iRH, iLU, iLE, iLH, iHead, iChest].some((i) => i === undefined)) return;
    if (av.parent[iRH] !== iRE || av.parent[iRE] !== iRU || av.parent[iLH] !== iLE || av.parent[iLE] !== iLU) return;
    if (!this.armIx) {
      const set = new Set();
      for (const i0 of [iRH, iLH, iHead]) { let i = i0; while (i > 0) { set.add(i); i = av.parent[i]; } }
      this.armIx = [...set].sort((a, b) => a - b);
      const f2 = ix.Bip01_L_Finger2;
      this.palm = f2 !== undefined ? av.bindP[f2].length() * 0.65 : 0.07 / av.unit;
    }
    P[0].copy(bones[0].position);
    for (const i of this.armIx) { const pi = av.parent[i]; P[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(P[pi]); }
    // the character's own axes in root space, and metres -> root units
    const inv = _m.copy(bones[0].parent.matrixWorld).invert(), rmw = human.root.matrixWorld;
    const fwd = _b1.set(0, 0, 1).transformDirection(rmw).transformDirection(inv);
    const up = _b2.set(0, 1, 0).transformDirection(rmw).transformDirection(inv);
    const left = _b3.set(1, 0, 0).transformDirection(rmw).transformDirection(inv);
    const prox = this.proxy.haR, s = prox.scale.x;
    const gp = human.gunPose, gun = (gp && gp.gun) || (human.ikL && human.ikL.gun);
    if (!gun) return;
    gun.updateMatrix();
    let poleR = null;
    if (gp) {
      const wA = gp.aim, wC = gp.carry * (1 - gp.aim), wR = gp.reload, wT = Math.min(1, wA + wC + wR);
      if (wT > 0.01) {
        const butt = gun.userData.butt || 0.3;
        // shoulder pocket: just inside the shoulder joint, a little forward and down (a launcher sits up on the
        // shoulder, a minigun is held at the hip)
        const pocket = _g1.copy(P[iRU]).addScaledVector(left, 0.045 * s).addScaledVector(fwd, 0.04 * s).addScaledVector(up, (-0.035 + (gun.userData.pocketUp || 0)) * s);
        const pose = (dir, upHint, roll, grip, out) => { // -> out.q / out.p (gun origin) in root space
          const z = _g2.copy(dir).normalize();
          const y = _g3.copy(upHint).addScaledVector(z, -upHint.dot(z)).normalize();
          const x = _g4.crossVectors(y, z);
          out.q.setFromRotationMatrix(_gm.makeBasis(x, y, z));
          if (roll) out.q.multiply(_gq.setFromAxisAngle(_g5.set(0, 0, 1), roll));
          out.p.copy(grip);
          return out;
        };
        const acc = this.gAcc || (this.gAcc = { p: new THREE.Vector3(), q: new THREE.Quaternion() }), tmp = this.gTmp || (this.gTmp = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
        let wSum = 0;
        const add = (w, o) => { if (w <= 0.001) return; wSum += w; if (wSum === w) { acc.p.copy(o.p); acc.q.copy(o.q); } else { acc.p.lerp(o.p, w / wSum); acc.q.slerp(o.q, w / wSum); } };
        const pc = Math.cos(gp.pitch), ps = Math.sin(gp.pitch);
        const aimDir = _g6.copy(fwd).multiplyScalar(pc).addScaledVector(up, ps);
        // first person: the eyes (where the camera is) and the view's own up. Aiming, the gun's sight line goes on
        // the line of sight; otherwise it is held low and to the right of the view
        const sight = gp.fp ? gun.userData.sight : null;
        const eye = sight ? this.eyeRoot(_f1, iHead, up, fwd, s) : null;
        const vUp = sight ? _f2.copy(up).addScaledVector(aimDir, -up.dot(aimDir)).normalize() : null;
        const onSight = (o, at) => { o.p.copy(at).sub(_f3.copy(sight).multiplyScalar(s).applyQuaternion(o.q)); return o; }; // gun origin that puts the sight at `at`
        if (wA > 0.001) {
          if (sight && gp.ads) {
            // aiming down the sights: the sight line on the line of sight, the rear sight / optic a set distance out
            pose(aimDir, up, 0, eye, tmp);
            add(wA, onSight(tmp, _f4.copy(eye).addScaledVector(aimDir, (gun.userData.relief || 0.3) * s)));
          } else if (sight) {
            // first person, firing from the hip: pointed where the view looks, low and to the right
            pose(aimDir, up, 0, eye, tmp);
            add(wA, onSight(tmp, _f4.copy(eye).addScaledVector(aimDir, (gp.long ? 0.3 : 0.4) * s).addScaledVector(vUp, -0.13 * s).addScaledVector(left, -0.1 * s)));
          } else if (gp.long) {
            const grip = _g7.copy(pocket).addScaledVector(aimDir, butt * s);
            add(wA, pose(aimDir, up, 0, grip, tmp));
          } else {
            // pistol: both arms out, the sights under the right eye
            const eye = _g7.copy(P[iHead]).addScaledVector(up, 0.08 * s).addScaledVector(fwd, 0.08 * s);
            const grip = eye.addScaledVector(aimDir, 0.44 * s).addScaledVector(up, -0.075 * s).addScaledVector(left, -0.02 * s);
            add(wA, pose(aimDir, up, 0, grip, tmp));
          }
        }
        if (wC > 0.001) {
          if (sight) {
            // first person, not aiming: out in front, low and to the right, muzzle a little down - at the bottom of
            // the view, rising and falling with it (only so far down: looking at your feet it stays out in front)
            const cp = Math.max(gp.pitch, -0.5), cDir = _f5.copy(fwd).multiplyScalar(Math.cos(cp)).addScaledVector(up, Math.sin(cp));
            const cUp = _f6.copy(up).addScaledVector(cDir, -up.dot(cDir)).normalize();
            const dir = _f7.copy(cDir).addScaledVector(cUp, -0.22).addScaledVector(left, 0.05).normalize();
            pose(dir, up, 0, eye, tmp);
            add(wC, onSight(tmp, _f4.copy(eye).addScaledVector(cDir, (gp.long ? 0.3 : 0.34) * s).addScaledVector(cUp, -0.13 * s).addScaledVector(left, -0.12 * s)));
          } else {
            const dir = _g7.copy(fwd).multiplyScalar(Math.cos(0.62)).addScaledVector(up, -Math.sin(0.62)).addScaledVector(left, 0.3);
            const grip = _g8.copy(pocket).addScaledVector(up, -0.05 * s).addScaledVector(dir.normalize(), butt * s);
            add(wC, pose(dir, up, 0, grip, tmp));
          }
        }
        if (wR > 0.001) {
          const dir = _g7.copy(fwd).addScaledVector(up, -0.3).addScaledVector(left, gp.long ? 0.45 : 0.55);
          const grip = sight
            ? _g8.copy(eye).addScaledVector(fwd, 0.36 * s).addScaledVector(up, -0.22 * s).addScaledVector(left, (gp.long ? -0.06 : -0.02) * s)
            : _g8.copy(P[iChest]).addScaledVector(fwd, (gp.long ? 0.3 : 0.3) * s).addScaledVector(left, (gp.long ? -0.07 : -0.02) * s).addScaledVector(up, (gp.long ? -0.02 : 0.06) * s);
          add(wR, pose(dir, up, -0.6, grip, tmp));
        }
        if (wSum > 0) {
          // recoil: the gun drives back and its muzzle climbs, then settles (spring in the humanoid)
          const rc = gp.rc || 0;
          if (rc) { acc.q.multiply(_gq.setFromAxisAngle(_g5.set(1, 0, 0), -rc * 0.32)); acc.p.addScaledVector(_g5.set(0, 0, 1).applyQuaternion(acc.q), -rc * 0.06 * s); }
          // hand transform that holds the gun there: gun = hand * proxy * gunLocal
          const handQ = _g9q.copy(acc.q).multiply(_gq.copy(prox.quaternion).multiply(gun.quaternion).invert());
          const handP = _g9.copy(acc.p).sub(_g5.copy(gun.position).multiplyScalar(s).applyQuaternion(prox.quaternion).applyQuaternion(handQ));
          // the elbow drops and points out to the side
          poleR = _g10.copy(up).multiplyScalar(-0.7).addScaledVector(left, -0.7);
          this.solveArm(iRU, iRE, iRH, handP, poleR, wT, handQ);
        }
      }
    }
    const ik = human.ikL;
    if (!ik) return;
    const at = (spec, out) => {
      if (spec.belt) return out.copy(spec.v).applyMatrix4(rmw).applyMatrix4(inv);
      return out.copy(spec).applyMatrix4(gun.matrix).multiplyScalar(s).applyQuaternion(prox.quaternion).applyQuaternion(F[iRH]).add(P[iRH]);
    };
    const tgt = at(ik.a, _v4);
    if (ik.k > 0) tgt.lerp(at(ik.b, _v5), ik.k);
    // the palm goes on the point, so the wrist stops a hand's length short of it
    tgt.addScaledVector(_v6.copy(tgt).sub(P[iLU]).normalize(), -this.palm);
    const poleL = _g10.copy(up).multiplyScalar(-0.75).addScaledVector(left, 0.45);
    if (ik.a === ik.b && ik.a.belt === undefined) { /* plain grip */ } else poleL.addScaledVector(fwd, -0.3);
    this.solveArm(iLU, iLE, iLH, tgt, poleL, Math.min(1, ik.w), null);
  }

  // the eyes in root space - between the eye bones, which hang off the head (they are not in the solved rig) - for
  // first person; without them, ahead of and above the head joint
  eyeRoot(out, iHead, up, fwd, s) {
    const L = this.byName.Bip01_LEye, R = this.byName.Bip01_REye, H = this.byName.Bip01_Head;
    if (L && R && L.parent === H && R.parent === H) return out.copy(L.position).add(R.position).multiplyScalar(0.5).applyQuaternion(this.F[iHead]).add(this.P[iHead]);
    return out.copy(this.P[iHead]).addScaledVector(up, 0.1 * s).addScaledVector(fwd, 0.08 * s);
  }

  // driving: the palms on the steering wheel's rim a little above a quarter to three, turning with the wheel up to
  // 70 degrees either way and then letting it slide round under them. wh: the rim's centre and column axis (forward)
  // in the body's own frame, in metres, its radius, and the wheel's turn about the column.
  solveWheel(human, wh, w) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones, ix = av.index;
    const iRU = ix.Bip01_R_UpperArm, iRE = ix.Bip01_R_Forearm, iRH = ix.Bip01_R_Hand;
    const iLU = ix.Bip01_L_UpperArm, iLE = ix.Bip01_L_Forearm, iLH = ix.Bip01_L_Hand, iHead = ix.Bip01_Head;
    if ([iRU, iRE, iRH, iLU, iLE, iLH, iHead].some((i) => i === undefined)) return;
    if (av.parent[iRH] !== iRE || av.parent[iRE] !== iRU || av.parent[iLH] !== iLE || av.parent[iLE] !== iLU) return;
    if (!this.armIx) {
      const set = new Set();
      for (const i0 of [iRH, iLH, iHead]) { let i = i0; while (i > 0) { set.add(i); i = av.parent[i]; } }
      this.armIx = [...set].sort((a, b) => a - b);
    }
    if (this.palm === undefined) { const f2 = ix.Bip01_L_Finger2; this.palm = f2 !== undefined ? av.bindP[f2].length() * 0.65 : 0.07 / av.unit; }
    // each hand's own axes from the bind pose: f toward the middle finger, n out of the palm (the thumb sits on one
    // side of f: n = f x thumb for the right hand, thumb x f for the left, its mirror image), kept as the inverse of
    // the rotation that carries x, y, z to f, n x f, n
    if (this.gripAx === undefined) {
      const ax = [];
      for (const [iH, iF, iT, right] of [[iLH, ix.Bip01_L_Finger2, ix.Bip01_L_Finger0, false], [iRH, ix.Bip01_R_Finger2, ix.Bip01_R_Finger0, true]]) {
        if (iF === undefined || iT === undefined || av.parent[iF] !== iH || av.parent[iT] !== iH) break;
        const f = av.bindP[iF].clone().normalize(), t = av.bindP[iT].clone();
        t.addScaledVector(f, -t.dot(f)).normalize();
        const n = right ? new THREE.Vector3().crossVectors(f, t) : new THREE.Vector3().crossVectors(t, f);
        ax.push(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, new THREE.Vector3().crossVectors(n, f), n)).invert());
      }
      this.gripAx = ax.length === 2 ? ax : null;
    }
    P[0].copy(bones[0].position);
    for (const i of this.armIx) { const pi = av.parent[i]; P[i].copy(av.bindP[i]).applyQuaternion(F[pi]).add(P[pi]); }
    const inv = _m.copy(bones[0].parent.matrixWorld).invert(), rmw = human.root.matrixWorld;
    const up = _b2.set(0, 1, 0).transformDirection(rmw).transformDirection(inv);
    const left = _b3.set(1, 0, 0).transformDirection(rmw).transformDirection(inv);
    // the rim's own axes: l toward the driver's left and u up the wheel, both across the column; a turn about the
    // column carries a point at angle phi (from l toward u) to phi + turn
    const A = _w1.copy(wh.a).normalize();
    const l = _w2.set(1, 0, 0).addScaledVector(A, -A.x).normalize();
    const u = _w3.crossVectors(A, l);
    const k = 1 / human.root.scale.x, turn = clamp(wh.turn, -1.2, 1.2);
    for (let side = 0; side < 2; side++) {
      const phi = (side ? Math.PI - 0.2 : 0.2) + turn, c = Math.cos(phi) * wh.r, sn = Math.sin(phi) * wh.r;
      const tgt = _w4.copy(wh.c).addScaledVector(l, c).addScaledVector(u, sn).multiplyScalar(k).applyMatrix4(rmw).applyMatrix4(inv);
      const iU = side ? iRU : iLU, iE = side ? iRE : iLE, iH = side ? iRH : iLH;
      // the hand round the rim: the fingers up the rim (and a little in and forward), the palm toward the dash and the
      // wheel's centre, so the rim lies across it; the wrist a hand's length down the fingers from the rim and a
      // little behind it. (Without finger bones: the wrist a hand's length short of the rim, toward the shoulder.)
      // The elbows hang down and a little out.
      let hq = null;
      if (this.gripAx) {
        const cs = Math.cos(phi), sn1 = Math.sin(phi);
        const rad = _w6.copy(l).multiplyScalar(cs).addScaledVector(u, sn1);
        // (phi grows from l toward u: up the rim on the left, down it on the right)
        const upR = _w7.copy(l).multiplyScalar(-sn1).addScaledVector(u, cs).multiplyScalar(side ? -1 : 1);
        const f = _w8.copy(upR).multiplyScalar(0.85).addScaledVector(rad, -0.3).addScaledVector(A, 0.15).transformDirection(rmw).transformDirection(inv);
        const n = _w9.copy(A).multiplyScalar(0.7).addScaledVector(rad, -0.7).transformDirection(rmw).transformDirection(inv);
        n.addScaledVector(f, -n.dot(f)).normalize();
        hq = _wq.setFromRotationMatrix(_wm.makeBasis(f, _w10.crossVectors(n, f), n)).multiply(this.gripAx[side]);
        tgt.addScaledVector(f, -this.palm).addScaledVector(n, -0.028 / av.unit);
      } else tgt.addScaledVector(_w5.copy(tgt).sub(P[iU]).normalize(), -this.palm);
      const pole = _g10.copy(up).multiplyScalar(-0.8).addScaledVector(left, side ? -0.5 : 0.5);
      this.solveArm(iU, iE, iH, tgt, pole, w, hq);
    }
  }

  // two-bone arm IK: wrist to target (law of cosines), elbow bent toward the pole direction; the hand takes the
  // given root-space rotation, or keeps its bend at the wrist. w blends from the current pose.
  solveArm(iU, iE, iH, target, poleDir, w, handQ) {
    const av = this.av, F = this.F, P = this.P, bones = this.bones;
    const S = P[iU], E = P[iE], W = P[iH];
    const tgt = _a1.copy(W).lerp(target, w);
    const l1 = av.bindP[iE].length(), l2 = av.bindP[iH].length();
    const d = clamp(tgt.distanceTo(S), Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.2);
    const dir = _a2.copy(tgt).sub(S).normalize();
    // elbow plane: the pole direction, leaning toward the current elbow when the IK is only partly on
    const pole = _a3.copy(E).sub(S); pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() > 1e-6) pole.normalize();
    const ph = _a4.copy(poleDir).addScaledVector(dir, -poleDir.dot(dir)).normalize();
    pole.multiplyScalar(1 - w).addScaledVector(ph, w);
    if (pole.lengthSq() < 1e-6) pole.copy(ph);
    pole.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const E2 = _a5.copy(S).addScaledVector(dir, a).addScaledVector(pole, hh);
    const W2 = _a6.copy(S).addScaledVector(dir, d);
    const q1 = _qa.setFromUnitVectors(_v.copy(E).sub(S).normalize(), _v2.copy(E2).sub(S).normalize());
    const handLocal = _qc.copy(F[iE]).invert().multiply(F[iH]);
    F[iU].premultiply(q1); F[iE].premultiply(q1);
    const ea = _v.copy(W).sub(E).applyQuaternion(q1).normalize();
    const q2 = _qb.setFromUnitVectors(ea, _v2.copy(W2).sub(E2).normalize());
    F[iE].premultiply(q2);
    if (handQ) F[iH].copy(F[iE]).multiply(handLocal).slerp(handQ, w);
    else F[iH].copy(F[iE]).multiply(handLocal);
    const pU = av.parent[iU];
    bones[iU].quaternion.copy(_q.copy(F[pU]).invert().multiply(F[iU]));
    bones[iE].quaternion.copy(_q.copy(F[iU]).invert().multiply(F[iE]));
    bones[iH].quaternion.copy(_q.copy(F[iE]).invert().multiply(F[iH]));
    E.copy(E2); W.copy(W2); // (positions kept current for whatever is solved next)
  }

  // foot locking: when a foot touches down its ankle position is pinned in the world; while it stays planted the
  // thigh and calf are re-solved (law of cosines, knee kept in the animated bend plane) so the body walks over it
  lockFoot(side, contact, dt) {
    const av = this.av, L = this.locks[side], ix = this.legIx[side];
    const [iT, iC, iF, iTo] = ix;
    const space = this.bones[0].parent;
    const F = this.F, Pp = this.P;
    // pivot: whichever of heel / toes is lower (relative to standing); walking hands over heel -> toes mid-stance
    const toePivot = Pp[iTo].y - av.toeY < Pp[iF].y - av.footY - 1;
    const inv = _m.copy(space.matrixWorld).invert();
    if (!L.on && contact > 0.6) { L.on = true; L.toe = toePivot; L.pos.copy(toePivot ? Pp[iTo] : Pp[iF]).applyMatrix4(space.matrixWorld); }
    else if (L.on && contact < 0.35) L.on = false;
    else if (L.on && toePivot && !L.toe) {
      // heel rolled up: re-pin at the toes, where the (corrected) foot puts them right now
      const ank = _v.copy(L.pos).applyMatrix4(inv); ank.y = Pp[iF].y;
      L.pos.copy(ank).add(_v2.copy(Pp[iTo]).sub(Pp[iF])).applyMatrix4(space.matrixWorld);
      L.toe = true;
    }
    L.w = damp(L.w, L.on ? 1 : 0, L.on ? 30 : 14, dt);
    if (L.w < 0.01) return;
    // ankle target: the pinned pivot (ground position only - heights stay animated), shifted back to the ankle
    const piv = L.toe ? Pp[iTo] : Pp[iF];
    const tgt = _v.copy(L.pos).applyMatrix4(inv);
    tgt.y = piv.y;
    if (L.toe) tgt.add(_v2.copy(Pp[iF]).sub(Pp[iTo]));
    const err = tgt.distanceTo(Pp[iF]);
    const H = Pp[iT], K = Pp[iC], A = Pp[iF];
    const l1 = av.bindP[iC].length(), l2 = av.bindP[iF].length();
    if (this.dbg) this.dbg.push([side, +err.toFixed(1), +tgt.distanceTo(H).toFixed(1), +(l1 + l2).toFixed(1), +contact.toFixed(2)]);
    // teleported / way off, or the leg would have to over-stretch: let the foot go (it lifts in a moment anyway)
    if (err > 45 || tgt.distanceTo(H) > (l1 + l2) * 0.985) { L.on = false; if (err > 45) { L.w = 0; return; } }
    tgt.lerp(Pp[iF], 1 - L.w);
    const d = clamp(tgt.distanceTo(H), Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.3);
    const dir = _v2.copy(tgt).sub(H).normalize();
    // knee bend plane from the animated pose
    const pole = _v3.copy(K).sub(H); pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-6) pole.set(0, 0, 1).addScaledVector(dir, -dir.z);
    pole.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const K2 = _v4.copy(H).addScaledVector(dir, a).addScaledVector(pole, hh);
    const T2 = _v5.copy(H).addScaledVector(dir, d);
    // thigh: swing H->K onto H->K2; calf: swing (rotated) K->A onto K2->T2; foot keeps its animated orientation
    const q1 = _qa.setFromUnitVectors(_v6.copy(K).sub(H).normalize(), _v7.copy(K2).sub(H).normalize());
    const footF = _qc.copy(F[iF]);
    F[iT].premultiply(q1);
    F[iC].premultiply(q1);
    const ka = _v6.copy(A).sub(K).applyQuaternion(q1).normalize();
    const q2 = _qb.setFromUnitVectors(ka, _v7.copy(T2).sub(K2).normalize());
    F[iC].premultiply(q2);
    const pT = av.parent[iT];
    this.bones[iT].quaternion.copy(_q.copy(F[pT]).invert().multiply(F[iT]));
    this.bones[iC].quaternion.copy(_q.copy(F[iT]).invert().multiply(F[iC]));
    F[iF].copy(footF);
    this.bones[iF].quaternion.copy(_q.copy(F[iC]).invert().multiply(F[iF]));
  }
}
// umbrellas: canopy (8 panels) + shaft + hooked handle; origin at the hand, metres; a few canopy colours shared
// a phone held up to film: dark body, a lit screen on the face side
let PHONE = null;
function makePhone() {
  if (!PHONE) PHONE = {
    body: new THREE.BoxGeometry(0.075, 0.155, 0.009),
    screen: new THREE.PlaneGeometry(0.066, 0.142).translate(0, 0, 0.0052),
    bodyMat: atmoMat(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.35, metalness: 0.4 }), 'phoneBody'),
    screenMat: atmoMat(new THREE.MeshBasicMaterial({ color: 0x9fc4e8 }), 'phoneScreen'),
  };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(PHONE.body, PHONE.bodyMat));
  g.add(new THREE.Mesh(PHONE.screen, PHONE.screenMat));
  return g;
}
const UMB_COLS = ['#141518', '#1d2a44', '#7d1d24', '#2f4a32', '#c9b48a', '#3a3a40', '#5c2a5e'];
let UMB = null;
function makeUmbrella() {
  if (!UMB) {
    const canopy = new THREE.ConeGeometry(0.56, 0.26, 8, 1, true).translate(0, 0.8, 0);
    const shaft = new THREE.CylinderGeometry(0.009, 0.009, 0.92, 5).translate(0, 0.46, 0);
    const handle = new THREE.TorusGeometry(0.05, 0.011, 4, 8, Math.PI).rotateY(Math.PI / 2).translate(0, -0.04, 0.05);
    const shaftMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5, metalness: 0.6 }), 'umbShaft');
    UMB = { canopy, shaft, handle, shaftMat, mats: UMB_COLS.map((c) => atmoMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, side: THREE.DoubleSide }), 'umbCanopy')) };
  }
  const g = new THREE.Group();
  const top = new THREE.Mesh(UMB.canopy, UMB.mats[Math.floor(Math.random() * UMB.mats.length)]);
  top.castShadow = true;
  g.add(top);
  g.add(new THREE.Mesh(UMB.shaft, UMB.shaftMat));
  g.add(new THREE.Mesh(UMB.handle, UMB.shaftMat));
  return g;
}
const _m = new THREE.Matrix4(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3(), _v6 = new THREE.Vector3(), _v7 = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
const V = () => new THREE.Vector3();
const _b1 = V(), _b2 = V(), _b3 = V(), _g1 = V(), _g2 = V(), _g3 = V(), _g4 = V(), _g5 = V(), _g6 = V(), _g7 = V(), _g8 = V(), _g9 = V(), _g10 = V();
const _a1 = V(), _a2 = V(), _a3 = V(), _a4 = V(), _a5 = V(), _a6 = V();
const _f1 = V(), _f2 = V(), _f3 = V(), _f4 = V(), _f5 = V(), _f6 = V(), _f7 = V();
const _w1 = V(), _w2 = V(), _w3 = V(), _w4 = V(), _w5 = V(), _w6 = V(), _w7 = V(), _w8 = V(), _w9 = V(), _w10 = V();
const _wq = new THREE.Quaternion(), _wm = new THREE.Matrix4();
const _gm = new THREE.Matrix4(), _gq = new THREE.Quaternion(), _g9q = new THREE.Quaternion();
