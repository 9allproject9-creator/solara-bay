// Weapons: definitions, hand-held meshes, hitscan (characters / cars / buildings / ground),
// rockets and grenades, explosions with physical impulses, NPC gunfire.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { groundHeight } from '../world/layout.js';
import { clamp, rand } from '../core/math.js';

export const WEAPONS = [
  { id: 'fist', name: '맨손', key: 1, melee: true, dmg: 24, rate: 3.1, range: 1.55 },
  { id: 'pistol', name: '권총', key: 2, dmg: 30, rate: 4.5, clip: 12, spread: 0.01, range: 160, sound: 'pistol', start: 72 },
  { id: 'smg', name: '기관단총', key: 3, dmg: 17, rate: 13, clip: 32, spread: 0.032, range: 120, sound: 'smg', auto: true, twoHand: true, start: 160 },
  { id: 'shotgun', name: '산탄총', key: 4, dmg: 14, pellets: 9, rate: 1.25, clip: 8, spread: 0.07, range: 45, sound: 'shotgun', twoHand: true, kick: 0.5, start: 40 },
  { id: 'rifle', name: '돌격소총', key: 5, dmg: 33, rate: 9, clip: 30, spread: 0.015, range: 230, sound: 'rifle', auto: true, twoHand: true, start: 180 },
  { id: 'sniper', name: '저격소총', key: 6, dmg: 170, rate: 0.9, clip: 5, spread: 0, range: 650, sound: 'sniper', twoHand: true, zoom: true, start: 25 },
  { id: 'rpg', name: '로켓 발사기', key: 7, rate: 0.75, clip: 1, range: 400, projectile: 'rocket', twoHand: true, sound: 'rpg', start: 10 },
  { id: 'grenade', name: '수류탄', key: 8, rate: 1.1, clip: 1, projectile: 'grenade', sound: 'throw', start: 10 },
  { id: 'lmg', name: '경기관총', key: 9, dmg: 28, rate: 12, clip: 100, spread: 0.026, range: 220, sound: 'lmg', auto: true, twoHand: true, kick: 0.1, start: 300, reload: 3.2 },
  { id: 'minigun', name: '미니건', key: 0, dmg: 20, rate: 32, clip: 600, spread: 0.04, range: 180, sound: 'minigun', auto: true, twoHand: true, spin: 0.5, kick: 0.045, start: 1200, reload: 4.2 },
  { id: 'autoshot', name: '자동 산탄총', key: null, dmg: 12, pellets: 8, rate: 3.6, clip: 20, spread: 0.075, range: 42, sound: 'autoshot', auto: true, twoHand: true, kick: 0.32, start: 60, reload: 2.4 },
];
export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

// ---- hand-held guns ----
// Built from rounded parts in a few finishes (gunmetal, black polymer, wood, olive drab, lens glass), one draw call
// per finish; the parts that move (pistol slide, magazine, shotgun pump, minigun barrels) are meshes of their own.
// Gun space: z = along the barrel, y = up, x = the gun's left; the origin is the firing hand's grip. The mesh is
// turned so the barrel runs along the hand's -Y. Points (gun space) tell the support hand where to go.
const MATS = {};
const FINISHES = ['metal', 'poly', 'wood', 'olive', 'glass', 'brass', 'lens', 'dot'];
function gunMats() {
  if (MATS.metal) return MATS;
  const S = (o) => atmoMat(new THREE.MeshStandardMaterial(o));
  // (dark, as guns are, but light enough that the shapes still read in the hand)
  MATS.metal = S({ color: 0x3d4046, metalness: 0.7, roughness: 0.36 });
  MATS.poly = S({ color: 0x242528, metalness: 0.05, roughness: 0.55 });
  MATS.wood = S({ color: 0x6b3f20, metalness: 0, roughness: 0.5 });
  MATS.olive = S({ color: 0x4b5337, metalness: 0.08, roughness: 0.66 });
  MATS.glass = S({ color: 0x0b1a33, metalness: 0.95, roughness: 0.06 });
  MATS.brass = S({ color: 0xc9a24c, metalness: 0.9, roughness: 0.28 });
  // an optic you can see through: a faint tinted lens and its red aiming dot
  MATS.lens = S({ color: 0x9cc4d6, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false });
  MATS.dot = new THREE.MeshBasicMaterial({ color: 0xff3322 });
  return MATS;
}
class GunParts {
  constructor() { this.p = {}; }
  add(f, g) { g.deleteAttribute('uv'); (this.p[f] ||= []).push(g.index ? g.toNonIndexed() : g); return this; }
  // rounded box, tilted about x (+ leans the top forward: grips rake back)
  box(f, w, h, d, x, y, z, rx = 0, r = 0.0045) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45));
    if (rx) g.rotateX(rx);
    return this.add(f, g.translate(x, y, z));
  }
  // cylinder along z (or x / y); r1 = front radius
  cyl(f, r0, r1, len, x, y, z, seg = 14, axis = 'z') {
    const g = new THREE.CylinderGeometry(r1, r0, len, seg);
    if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
    return this.add(f, g.translate(x, y, z));
  }
  ball(f, r, x, y, z) { return this.add(f, new THREE.SphereGeometry(r, 10, 8).translate(x, y, z)); }
  // open tube along z, to look through (an optic): outer / inner radius
  tube(f, ro, ri, len, x, y, z, seg = 20) {
    const h = len / 2, P2 = (a, b) => new THREE.Vector2(a, b);
    const g = new THREE.LatheGeometry([P2(ri, -h), P2(ro, -h), P2(ro, h), P2(ri, h), P2(ri, -h)], seg);
    g.rotateX(Math.PI / 2);
    return this.add(f, g.translate(x, y, z));
  }
  // trigger guard: a half ring hanging under the frame
  guard(f, r, x, y, z) { return this.add(f, new THREE.TorusGeometry(r, 0.0032, 6, 12, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(x, y, z)); }
  merge(into) { if (into) for (const f in this.p) (into.p[f] ||= []).push(...this.p[f]); return into; }
  build() {
    const geos = [], mats = [];
    for (const f of FINISHES) if (this.p[f]) { geos.push(mergeGeometries(this.p[f], false)); mats.push(f); }
    if (!geos.length) return null;
    return { geo: mergeGeometries(geos, true), mats };
  }
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function gunDesign(id) {
  const b = new GunParts(), mv = {}; // mv: moving parts (slide / mag / pump / spin)
  let pts;
  switch (id) {
    case 'pistol': {
      b.box('poly', 0.028, 0.02, 0.15, 0, 0.016, 0.07);          // dust cover
      b.box('poly', 0.029, 0.112, 0.046, 0, -0.04, -0.004, 0.26); // grip
      b.box('poly', 0.03, 0.012, 0.022, 0, 0.007, -0.03);         // beavertail
      b.guard('poly', 0.017, 0, 0.006, 0.036);
      b.box('metal', 0.004, 0.016, 0.006, 0, -0.003, 0.03, -0.3); // trigger
      const s = mv.slide = new GunParts();
      s.box('metal', 0.03, 0.033, 0.19, 0, 0.042, 0.066, 0, 0.005);
      s.box('metal', 0.004, 0.007, 0.007, 0, 0.061, 0.152).box('metal', 0.022, 0.007, 0.008, 0, 0.061, -0.02);
      s.box('poly', 0.004, 0.012, 0.034, -0.0142, 0.047, 0.075);  // ejection port (right side)
      for (let k = 0; k < 4; k++) s.box('poly', 0.0312, 0.022, 0.0025, 0, 0.042, -0.018 + k * 0.007, 0, 0.001); // serrations
      s.cyl('poly', 0.0055, 0.0055, 0.004, 0, 0.044, 0.1615);
      const m = mv.mag = new GunParts();
      m.box('metal', 0.022, 0.1, 0.034, 0, -0.045, -0.006, 0.26).box('poly', 0.031, 0.009, 0.048, 0, -0.099, -0.02, 0.26);
      pts = { fore: V3(0.032, -0.045, -0.008), magwell: V3(0, -0.105, -0.022), rack: V3(0, 0.048, -0.01), eject: V3(-0.018, 0.05, 0.075), muzzle: V3(0, 0.044, 0.17) };
      break;
    }
    case 'smg': {
      b.box('metal', 0.044, 0.058, 0.24, 0, 0.034, 0.07);
      b.box('metal', 0.018, 0.008, 0.2, 0, 0.067, 0.07).box('metal', 0.014, 0.016, 0.012, 0, 0.078, -0.03).box('metal', 0.006, 0.022, 0.008, 0, 0.078, 0.17);
      b.cyl('metal', 0.017, 0.017, 0.15, 0, 0.034, 0.26, 16).cyl('poly', 0.006, 0.006, 0.004, 0, 0.034, 0.336);
      b.box('poly', 0.03, 0.1, 0.042, 0, -0.035, -0.005, 0.24);
      b.guard('poly', 0.016, 0, 0.004, 0.035).box('metal', 0.004, 0.015, 0.006, 0, -0.002, 0.03, -0.3);
      b.box('poly', 0.03, 0.03, 0.046, 0, -0.005, 0.11);
      b.box('metal', 0.007, 0.007, 0.2, 0.017, 0.03, -0.14).box('metal', 0.007, 0.007, 0.2, -0.017, 0.03, -0.14);
      b.box('poly', 0.036, 0.075, 0.014, 0, 0.015, -0.245).box('metal', 0.04, 0.03, 0.02, 0, 0.03, -0.045);
      b.box('metal', 0.012, 0.01, 0.02, 0.026, 0.05, 0.15);       // charging handle (left)
      mv.mag = new GunParts().box('metal', 0.022, 0.16, 0.036, 0, -0.075, 0.115, -0.08);
      pts = { fore: V3(0, -0.005, 0.2), magwell: V3(0, -0.155, 0.122), rack: V3(0.03, 0.05, 0.15), eject: V3(-0.024, 0.05, 0.08), muzzle: V3(0, 0.034, 0.34) };
      break;
    }
    case 'shotgun': {
      b.box('metal', 0.046, 0.068, 0.2, 0, 0.032, 0.05);
      b.cyl('metal', 0.012, 0.012, 0.52, 0, 0.058, 0.41, 16).cyl('poly', 0.009, 0.009, 0.004, 0, 0.058, 0.672);
      b.cyl('metal', 0.011, 0.011, 0.44, 0, 0.026, 0.37).cyl('metal', 0.013, 0.013, 0.02, 0, 0.026, 0.6).ball('brass', 0.0035, 0, 0.072, 0.66);
      b.box('wood', 0.04, 0.06, 0.12, 0, 0.012, -0.1, -0.1).box('wood', 0.042, 0.11, 0.2, 0, -0.008, -0.23, -0.06);
      b.box('poly', 0.044, 0.12, 0.016, 0, -0.012, -0.335, -0.06);
      b.guard('metal', 0.016, 0, -0.002, 0.0).box('metal', 0.004, 0.015, 0.006, 0, -0.008, -0.004, -0.3);
      const p = mv.pump = new GunParts().box('wood', 0.044, 0.042, 0.17, 0, 0.028, 0.3);
      for (let k = 0; k < 5; k++) p.box('poly', 0.0455, 0.0435, 0.005, 0, 0.028, 0.24 + k * 0.03, 0, 0.002);
      pts = { fore: V3(0, 0.006, 0.3), magwell: V3(0, -0.006, 0.09), rack: V3(0, 0.006, 0.3), eject: V3(-0.024, 0.04, 0.06), muzzle: V3(0, 0.058, 0.67) };
      break;
    }
    case 'rifle': {
      b.box('metal', 0.038, 0.05, 0.25, 0, 0.044, 0.06).box('metal', 0.034, 0.038, 0.16, 0, 0.006, 0.04);
      b.box('poly', 0.048, 0.05, 0.25, 0, 0.042, 0.31);
      for (let k = 0; k < 4; k++) { b.box('metal', 0.0485, 0.008, 0.03, 0, 0.042, 0.22 + k * 0.055, 0, 0.002); }
      b.box('metal', 0.02, 0.008, 0.25, 0, 0.071, 0.31).box('metal', 0.02, 0.008, 0.16, 0, 0.073, 0.05);
      b.cyl('metal', 0.0085, 0.0085, 0.14, 0, 0.044, 0.5).cyl('metal', 0.012, 0.011, 0.05, 0, 0.044, 0.592).cyl('poly', 0.006, 0.006, 0.004, 0, 0.044, 0.618);
      b.box('metal', 0.016, 0.05, 0.016, 0, 0.068, 0.45);
      // (an open red-dot optic: a tube you look through, a faint lens at the front with the dot on it)
      b.box('metal', 0.022, 0.016, 0.03, 0, 0.085, 0.06).tube('metal', 0.017, 0.0145, 0.055, 0, 0.11, 0.06, 20).cyl('lens', 0.0145, 0.0145, 0.002, 0, 0.11, 0.086, 20).ball('dot', 0.0009, 0, 0.11, 0.0848);
      b.box('metal', 0.03, 0.008, 0.016, 0, 0.072, -0.06);
      b.box('poly', 0.03, 0.1, 0.04, 0, -0.04, -0.03, 0.3);
      b.box('metal', 0.006, 0.006, 0.07, 0, -0.018, 0.03).box('metal', 0.004, 0.015, 0.006, 0, -0.006, 0.026, -0.3);
      b.cyl('metal', 0.015, 0.015, 0.12, 0, 0.044, -0.13);
      b.box('poly', 0.04, 0.06, 0.17, 0, 0.03, -0.22, 0.05).box('poly', 0.044, 0.125, 0.02, 0, 0.012, -0.315).box('poly', 0.03, 0.04, 0.12, 0, -0.012, -0.25, -0.25);
      b.box('metal', 0.036, 0.028, 0.05, 0, -0.012, 0.115);
      mv.mag = new GunParts().box('metal', 0.024, 0.06, 0.042, 0, -0.03, 0.115, -0.05).box('metal', 0.024, 0.06, 0.042, 0, -0.085, 0.124, -0.2).box('metal', 0.024, 0.06, 0.042, 0, -0.138, 0.144, -0.35);
      pts = { fore: V3(0, 0.008, 0.3), magwell: V3(0, -0.17, 0.155), rack: V3(0, 0.076, -0.062), eject: V3(-0.022, 0.05, 0.07), muzzle: V3(0, 0.044, 0.62) };
      break;
    }
    case 'sniper': {
      b.cyl('metal', 0.019, 0.019, 0.24, 0, 0.042, 0.05, 16);
      b.cyl('metal', 0.016, 0.0105, 0.58, 0, 0.042, 0.46, 14).box('metal', 0.03, 0.026, 0.06, 0, 0.042, 0.78).cyl('poly', 0.006, 0.006, 0.004, 0, 0.042, 0.811);
      b.cyl('metal', 0.0155, 0.0155, 0.24, 0, 0.11, 0.05, 16).cyl('metal', 0.0155, 0.025, 0.05, 0, 0.11, 0.195, 16).cyl('metal', 0.025, 0.025, 0.05, 0, 0.11, 0.245, 18);
      b.cyl('glass', 0.022, 0.022, 0.003, 0, 0.11, 0.271, 18).cyl('metal', 0.019, 0.016, 0.06, 0, 0.11, -0.1, 16).cyl('glass', 0.014, 0.014, 0.003, 0, 0.11, -0.131, 16);
      b.cyl('metal', 0.009, 0.009, 0.024, 0, 0.133, 0.05, 10, 'y').cyl('metal', 0.009, 0.009, 0.024, -0.023, 0.11, 0.05, 10, 'x');
      b.box('metal', 0.028, 0.05, 0.014, 0, 0.078, -0.01).box('metal', 0.028, 0.05, 0.014, 0, 0.078, 0.12);
      b.cyl('metal', 0.004, 0.004, 0.05, -0.03, 0.044, -0.03, 8, 'x').ball('metal', 0.009, -0.056, 0.044, -0.03);
      b.box('olive', 0.05, 0.048, 0.36, 0, 0.012, 0.27).box('olive', 0.048, 0.05, 0.22, 0, 0.018, 0.04).box('olive', 0.038, 0.09, 0.12, 0, -0.025, -0.11, 0.35);
      b.box('olive', 0.044, 0.12, 0.22, 0, 0.0, -0.25).box('olive', 0.038, 0.03, 0.12, 0, 0.072, -0.22).box('poly', 0.046, 0.13, 0.016, 0, 0.0, -0.365);
      b.cyl('metal', 0.005, 0.005, 0.2, 0.016, -0.018, 0.33, 8).cyl('metal', 0.005, 0.005, 0.2, -0.016, -0.018, 0.33, 8).box('metal', 0.03, 0.015, 0.03, 0, -0.012, 0.43);
      b.guard('metal', 0.016, 0, -0.012, -0.04).box('metal', 0.004, 0.015, 0.006, 0, -0.018, -0.044, -0.3);
      mv.mag = new GunParts().box('metal', 0.03, 0.055, 0.085, 0, -0.018, 0.055);
      pts = { fore: V3(0, -0.018, 0.25), magwell: V3(0, -0.05, 0.06), rack: V3(-0.056, 0.044, -0.03), eject: V3(-0.022, 0.05, 0.04), muzzle: V3(0, 0.042, 0.81) };
      break;
    }
    case 'lmg': {
      b.box('metal', 0.056, 0.09, 0.3, 0, 0.036, 0.05).box('metal', 0.054, 0.018, 0.18, 0, 0.088, 0.06);
      b.cyl('metal', 0.016, 0.016, 0.4, 0, 0.046, 0.42, 14).cyl('poly', 0.025, 0.025, 0.18, 0, 0.046, 0.29, 16).cyl('metal', 0.02, 0.018, 0.07, 0, 0.046, 0.65).cyl('poly', 0.008, 0.008, 0.004, 0, 0.046, 0.686);
      b.box('metal', 0.008, 0.06, 0.012, 0, 0.08, 0.57);
      b.box('metal', 0.014, 0.014, 0.16, 0, 0.13, 0.32).box('metal', 0.012, 0.06, 0.012, 0, 0.1, 0.25).box('metal', 0.012, 0.06, 0.012, 0, 0.1, 0.39);
      b.box('poly', 0.032, 0.1, 0.042, 0, -0.04, -0.03, 0.28);
      b.box('poly', 0.046, 0.08, 0.26, 0, 0.02, -0.21).box('poly', 0.05, 0.13, 0.02, 0, 0.0, -0.345);
      b.cyl('metal', 0.006, 0.006, 0.26, 0.022, 0.0, 0.48, 8).cyl('metal', 0.006, 0.006, 0.26, -0.022, 0.0, 0.48, 8);
      b.box('poly', 0.04, 0.008, 0.2, 0, 0.074, 0.3);
      b.guard('metal', 0.016, 0, -0.004, 0.0);
      mv.mag = new GunParts().box('olive', 0.085, 0.11, 0.12, 0.03, -0.055, 0.1, 0, 0.008);
      pts = { fore: V3(0, 0.016, 0.31), magwell: V3(0.03, -0.12, 0.1), rack: V3(0.032, 0.06, 0.12), eject: V3(-0.03, 0.03, 0.06), muzzle: V3(0, 0.046, 0.69) };
      break;
    }
    case 'minigun': {
      b.cyl('metal', 0.065, 0.065, 0.24, 0, 0.04, -0.03, 18).cyl('poly', 0.06, 0.06, 0.04, 0, 0.04, -0.17, 18);
      b.cyl('metal', 0.05, 0.05, 0.025, 0, 0.04, 0.2, 18).cyl('metal', 0.05, 0.05, 0.025, 0, 0.04, 0.46, 18);
      b.box('metal', 0.016, 0.016, 0.22, 0, 0.14, 0.0).box('metal', 0.014, 0.05, 0.014, 0, 0.115, -0.09).box('metal', 0.014, 0.05, 0.014, 0, 0.115, 0.09);
      b.box('poly', 0.03, 0.12, 0.04, 0, -0.03, -0.12, 0.2);
      b.box('olive', 0.05, 0.04, 0.2, 0.09, -0.02, -0.03).box('olive', 0.12, 0.13, 0.16, 0.12, -0.08, -0.06, 0, 0.008);
      const s = mv.spin = new GunParts();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; s.cyl('metal', 0.011, 0.011, 0.5, Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.34, 8); }
      s.cyl('metal', 0.012, 0.012, 0.5, 0, 0, 0.34, 8);
      pts = { fore: V3(0, 0.15, 0.0), eject: V3(-0.06, -0.04, 0.0), muzzle: V3(0, 0.04, 0.6) };
      break;
    }
    case 'rpg': {
      b.cyl('olive', 0.042, 0.042, 1.0, 0, 0.05, 0.18, 16).cyl('olive', 0.042, 0.05, 0.06, 0, 0.05, 0.68, 16).cyl('olive', 0.05, 0.042, 0.1, 0, 0.05, -0.36, 16);
      b.box('poly', 0.03, 0.1, 0.04, 0, -0.04, 0.0, 0.2).box('poly', 0.03, 0.09, 0.04, 0, -0.035, 0.22, 0.1);
      // (the optic on the left: a short tube on a mount, a faint lens at the front with its aiming dot - seen
      // through, not a solid block in front of the eye)
      b.box('metal', 0.016, 0.03, 0.04, 0.045, 0.084, 0.12).tube('metal', 0.012, 0.0095, 0.045, 0.045, 0.11, 0.12, 16).cyl('lens', 0.0095, 0.0095, 0.002, 0.045, 0.11, 0.141, 16).ball('dot', 0.0008, 0.045, 0.11, 0.1398);
      b.box('wood', 0.092, 0.092, 0.16, 0, 0.05, 0.06, 0, 0.01);
      const m = mv.mag = new GunParts();
      m.cyl('olive', 0.03, 0.03, 0.12, 0, 0.05, 0.75).cyl('olive', 0.03, 0.046, 0.1, 0, 0.05, 0.86).cyl('olive', 0.046, 0.004, 0.16, 0, 0.05, 0.99);
      pts = { fore: V3(0, -0.07, 0.22), magwell: V3(0, 0.05, 0.85), muzzle: V3(0, 0.05, 0.72) };
      break;
    }
    case 'autoshot': {
      b.box('metal', 0.05, 0.07, 0.24, 0, 0.032, 0.06);
      b.cyl('metal', 0.016, 0.016, 0.3, 0, 0.052, 0.34).box('poly', 0.05, 0.045, 0.2, 0, 0.05, 0.27).cyl('poly', 0.011, 0.011, 0.004, 0, 0.052, 0.492);
      b.box('metal', 0.02, 0.008, 0.2, 0, 0.072, 0.1);
      b.box('poly', 0.03, 0.1, 0.04, 0, -0.04, -0.03, 0.28);
      b.box('poly', 0.044, 0.09, 0.22, 0, 0.015, -0.2).box('poly', 0.048, 0.12, 0.018, 0, 0.0, -0.315);
      b.guard('metal', 0.016, 0, -0.002, 0.0);
      mv.mag = new GunParts().cyl('metal', 0.075, 0.075, 0.06, 0, -0.06, 0.12, 22, 'x').box('metal', 0.03, 0.04, 0.05, 0, -0.005, 0.12);
      pts = { fore: V3(0, 0.024, 0.27), magwell: V3(0, -0.14, 0.12), rack: V3(0.03, 0.05, 0.12), eject: V3(-0.026, 0.045, 0.07), muzzle: V3(0, 0.052, 0.49) };
      break;
    }
    case 'grenade': {
      b.add('olive', new THREE.SphereGeometry(0.03, 14, 10).scale(1, 1, 1.18).translate(0, 0, 0.02));
      b.cyl('metal', 0.01, 0.01, 0.02, 0, 0, 0.058).box('metal', 0.008, 0.004, 0.07, 0, 0.03, 0.025, 0.2);
      b.add('metal', new THREE.TorusGeometry(0.009, 0.0016, 5, 12).translate(0.014, 0, 0.065));
      pts = { muzzle: V3(0, 0, 0.02) };
      break;
    }
    default: return null;
  }
  return { b, mv, pts };
}
// first person: the point in gun space the eye lines up through (rear sight / optic / over the carry handle) and how
// far in front of the eye it sits when aiming: [x, y, z, relief] in metres (+x is the gun's left)
const SIGHTS = { pistol: [0, 0.0645, -0.02, 0.46], smg: [0, 0.0875, -0.03, 0.22], shotgun: [0, 0.076, -0.05, 0.22],
  rifle: [0, 0.11, 0.033, 0.12], sniper: [0, 0.11, -0.131, 0.07], lmg: [0, 0.145, 0.24, 0.25], autoshot: [0, 0.078, 0.0, 0.22],
  rpg: [0.045, 0.11, 0.0975, 0.08] };
const GEO_CACHE = {};
// detail = false (NPCs): the moving parts are baked into the gun - fewer draw calls, nothing to animate
export function makeGunMesh(id, detail = true) {
  const key = id + (detail ? '' : '_lo');
  if (!(key in GEO_CACHE)) {
    const d = gunDesign(id);
    if (!d) GEO_CACHE[key] = null;
    else {
      const parts = {};
      for (const k in d.mv) {
        if (detail || k === 'spin') { const r = d.mv[k].build(); if (r) parts[k] = r; }
        else d.mv[k].merge(d.b);
      }
      GEO_CACHE[key] = { main: d.b.build(), parts, pts: d.pts };
    }
  }
  const D = GEO_CACHE[key];
  if (!D) return null;
  const M = gunMats(), mats = (r) => r.mats.map((f) => M[f]);
  const m = new THREE.Mesh(D.main.geo, mats(D.main));
  m.rotation.x = Math.PI / 2;
  m.position.set(0, -0.07, 0.02);
  m.castShadow = true;
  // (each gun its own copy of its points: the shotgun's support hand rides the pump)
  const pts = m.userData.pts = {};
  for (const k in D.pts) pts[k] = D.pts[k].clone();
  if (pts.fore) pts.foreBase = pts.fore.clone();
  m.userData.muzzle = D.pts.muzzle.clone();
  // grip to butt (how far forward of the shoulder the hand sits when the gun is shouldered)
  if (!D.main.geo.boundingBox) D.main.geo.computeBoundingBox();
  m.userData.butt = id === 'rpg' ? 0.24 : id === 'minigun' ? 0.2 : Math.max(0.12, -D.main.geo.boundingBox.min.z);
  m.userData.pocketUp = id === 'rpg' ? 0.11 : id === 'minigun' ? -0.34 : 0;
  const sg = SIGHTS[id];
  if (sg) { m.userData.sight = V3(sg[0], sg[1], sg[2]); m.userData.relief = sg[3]; }
  for (const k in D.parts) {
    const c = new THREE.Mesh(D.parts[k].geo, mats(D.parts[k]));
    c.castShadow = true;
    if (k === 'spin') c.position.set(0, 0.04, 0);
    m.add(c);
    m.userData[k] = c;
  }
  return m;
}

export class Inventory {
  constructor() {
    this.owned = new Set(['fist']);
    this.ammo = {};   // reserve
    this.clip = {};
    this.current = 'fist';
  }
  give(id, amount) {
    const w = WEAPON_BY_ID[id];
    if (!w) return;
    this.owned.add(id);
    if (w.melee) return;
    this.ammo[id] = (this.ammo[id] || 0) + (amount ?? w.start * 2);
    if (!this.clip[id]) { const n = Math.min(w.clip, this.ammo[id]); this.clip[id] = n; this.ammo[id] -= n; }
  }
  giveAll() { for (const w of WEAPONS) this.give(w.id, w.melee ? 0 : w.start * 4); }
  has(id) { return this.owned.has(id); }
  get weapon() { return WEAPON_BY_ID[this.current]; }
}

const _hit = {};
const _ray = new THREE.Vector3();
const _dq = new THREE.Quaternion(), _de = new THREE.Euler();

// ray vs vehicle OBB; returns t or -1
const NO_LIST = [];
export function rayVehicle(v, ox, oy, oz, dx, dy, dz, maxT) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  // world -> local (x lateral, z forward): rotate by -heading around Y
  const lx0 = ox - v.x, lz0 = oz - v.z;
  const px = lx0 * c - lz0 * s, pz = lx0 * s + lz0 * c, py = oy - v.y;
  const qx = dx * c - dz * s, qz = dx * s + dz * c, qy = dy;
  let t0 = 0, t1 = maxT;
  const slab = (p, d, mn, mx) => {
    if (Math.abs(d) < 1e-9) return p >= mn && p <= mx;
    let a = (mn - p) / d, b = (mx - p) / d;
    if (a > b) { const t = a; a = b; b = t; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  if (!slab(px, qx, -v.halfW, v.halfW)) return -1;
  if (!slab(py, qy, 0.15, v.spec.roofY)) return -1;
  if (!slab(pz, qz, -v.halfL, v.halfL)) return -1;
  return t0;
}

export class Weapons {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.rocketGeo = new THREE.CylinderGeometry(0.05, 0.07, 0.55, 8).rotateX(Math.PI / 2);
    this.rocketMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.5 }));
    this.nadeGeo = new THREE.SphereGeometry(0.07, 8, 6);
    this.debris = []; // dropped magazines
  }

  // an emptied magazine drops out of the gun, clatters down and lies where it lands for a while
  dropMag(mag, vel) {
    const g = mag.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    mag.updateMatrixWorld(true);
    const c = g.boundingBox.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    const m = new THREE.Mesh(g, mag.material);
    m.position.copy(c).negate(); m.castShadow = true;
    holder.add(m);
    mag.matrixWorld.decompose(holder.position, holder.quaternion, holder.scale);
    holder.position.copy(c).applyMatrix4(mag.matrixWorld);
    this.scene.add(holder);
    this.debris.push({ o: holder, v: new THREE.Vector3(vel ? vel.x * 0.6 : 0, -0.5, vel ? vel.z * 0.6 : 0), av: new THREE.Vector3(rand(-5, 5), rand(-2, 2), rand(-5, 5)), t: 0, rest: false, hits: 0 });
    if (this.debris.length > 8) { const d = this.debris.shift(); this.scene.remove(d.o); }
  }
  updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i], o = d.o;
      d.t += dt;
      if (d.t > 14) { this.scene.remove(o); this.debris.splice(i, 1); continue; }
      if (d.rest) continue;
      d.v.y -= 9.8 * dt;
      o.position.addScaledVector(d.v, dt);
      o.quaternion.multiply(_dq.setFromEuler(_de.set(d.av.x * dt, d.av.y * dt, d.av.z * dt)));
      const gy = Math.max(groundHeight(o.position.x, o.position.z, o.position.y), G.world.statics.floorAt(o.position.x, o.position.z, o.position.y + 0.3)) + 0.018;
      if (o.position.y < gy) {
        o.position.y = gy;
        if (d.v.y < -1.2 && d.hits < 2) {
          d.v.y *= -0.28; d.v.x *= 0.5; d.v.z *= 0.5; d.av.multiplyScalar(0.4);
          if (d.hits++ === 0 && G.audio) G.audio.impact(0.07, o.position.x, o.position.y, o.position.z, 'metal');
        } else {
          // settles flat: keep its heading, lie on its side
          d.rest = true;
          _de.setFromQuaternion(o.quaternion, 'YXZ');
          o.quaternion.setFromEuler(_de.set(0, _de.y, Math.PI / 2, 'YXZ'));
        }
      }
    }
  }

  // generic hitscan; ignore = shooter actor/vehicle. returns {t, kind, obj, x,y,z, nx,ny,nz}
  trace(ox, oy, oz, dx, dy, dz, maxT, ignore, ignoreVeh) {
    let best = maxT, res = null;
    // statics
    const o = G.world.statics.raycast(ox, oy, oz, dx, dy, dz, maxT, _hit);
    if (o) { best = _hit.t; res = { kind: o.prop ? 'prop' : 'static', obj: o, t: best, nx: _hit.nx, ny: _hit.ny, nz: _hit.nz }; }
    // ground (approx: march-free plane test at local ground height)
    if (dy < -1e-4) {
      let t = (0.15 - oy) / dy;
      if (t > 0 && t < best) {
        const gx = ox + dx * t, gz = oz + dz * t;
        const gh = groundHeight(gx, gz);
        t = (gh - oy) / dy;
        if (t > 0 && t < best) { best = t; res = { kind: 'ground', obj: null, t, nx: 0, ny: 1, nz: 0 }; }
      }
    }
    // vehicles (and the jet skis, which live in their own list)
    for (const list of [G.vehicles, G.jetskis ? G.jetskis.list : NO_LIST]) for (const v of list) {
      if (v === ignoreVeh) continue;
      const ddx = v.x - ox, ddz = v.z - oz;
      const along = ddx * dx + ddz * dz;
      if (along < -v.halfL || along > best + v.halfL) continue;
      const t = rayVehicle(v, ox, oy, oz, dx, dy, dz, best);
      if (t >= 0 && t < best) { best = t; res = { kind: 'vehicle', obj: v, t, nx: -dx, ny: -dy, nz: -dz }; }
    }
    // characters
    for (const a of G.chars) {
      if (a === ignore || a.hidden || a.vehicle) continue;
      const ddx = a.pos.x - ox, ddz = a.pos.z - oz;
      const along = ddx * dx + ddz * dz;
      if (along < -1 || along > best + 1) continue;
      const t = a.rayHit(ox, oy, oz, dx, dy, dz, best);
      if (t >= 0 && t < best) { best = t; res = { kind: 'char', obj: a, t, part: a.lastPart, nx: -dx, ny: -dy, nz: -dz }; }
    }
    if (res) { res.x = ox + dx * res.t; res.y = oy + dy * res.t; res.z = oz + dz * res.t; }
    return res;
  }

  applyHit(h, dmg, shooter, dx, dz, w) {
    if (!h) return;
    const fx = G.fx;
    if (h.kind === 'char') {
      const a = h.obj;
      const mult = h.part === 'head' ? 2.6 : h.part === 'legs' ? 0.7 : 1;
      const wasDead = a.dead;
      a.damage(dmg * mult, shooter, dx, dz);
      if (fx) fx.blood(h.x, h.y, h.z, dx, 0, dz, h.part === 'head' ? 1.4 : 1);
      if (G.audio && G.audio.vocal && !a.isPlayer && !wasDead && h.part !== 'head') G.audio.vocal(a.dead ? 'death' : dmg * mult > 40 ? 'painBig' : 'pain', a.human && a.human.gender === 'f', h.x, h.y, h.z);
      if (!a.dead && (dmg * mult > 60 || (w && w.id === 'shotgun' && Math.random() < 0.4))) a.knock(dx * 5, 2, dz * 5, 0, shooter);
      if (a.dead && !wasDead) a.knock(dx * 4, 1.5, dz * 4, 0, shooter, { kind: Math.random() < 0.6 ? 'limp' : 'hit' });
      if (a.onShot) a.onShot(shooter);
      if (shooter === G.player) { G.hud && G.hud.hitmark(a.dead); }
    } else if (h.kind === 'vehicle') {
      const v = h.obj;
      // a jet ski rider sits out in the open: a hit above the seat is a hit on them, not the hull
      const rider = v.isBoat && h.y - v.y > 1.0 ? (v.driver === 'player' ? G.player : v.riderActor || null) : null;
      if (rider && !rider.dead) {
        rider.damage(dmg, shooter, dx, dz);
        if (fx) fx.blood(h.x, h.y, h.z, dx, 0, dz, 1);
        if (shooter === G.player) G.hud && G.hud.hitmark(rider.dead);
        return;
      }
      v.damage(dmg * 0.55);
      if (w && w.id === 'sniper') v.damage(120);
      if (fx) fx.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, 'car');
      if (G.audio) G.audio.impact(0.25, h.x, h.y, h.z, 'metal');
      if (v.ai && v.ai.onShot) v.ai.onShot(shooter);
      if (shooter === G.player) G.hud && G.hud.hitmark(false);
    } else if (h.kind === 'prop') {
      if (fx) fx.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, 'metal');
      if (h.obj.prop && dmg > 25 && G.world.props) G.world.props.breakProp(h.obj.prop, dx * 3, dz * 3);
    } else {
      if (fx) fx.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, 'concrete');
    }
    if (G.cheats.explosiveAmmo && shooter === G.player && h.kind !== 'char') this.explosion(h.x, h.y, h.z, 4, 0.5, null);
  }

  // shooter fires weapon w from muzzle position along aim (dx,dy,dz)
  fire(shooter, w, mx, my, mz, ax, ay, az, aimOrigin = null, spreadMul = 1) {
    if (w.projectile) return this.launch(shooter, w, mx, my, mz, ax, ay, az);
    const pellets = w.pellets || 1;
    const isPlayer = shooter === G.player;
    const ignoreVeh = shooter && shooter.vehicle;
    for (let i = 0; i < pellets; i++) {
      const sp = (w.spread || 0) * spreadMul;
      _ray.set(ax + rand(-sp, sp), ay + rand(-sp, sp), az + rand(-sp, sp)).normalize();
      // aim point: from camera for the player (so bullets go where the crosshair is)
      let target = null;
      if (aimOrigin) {
        const h0 = this.trace(aimOrigin.x, aimOrigin.y, aimOrigin.z, _ray.x, _ray.y, _ray.z, w.range, shooter, ignoreVeh);
        const T = h0 ? h0.t : w.range;
        target = new THREE.Vector3(aimOrigin.x + _ray.x * T, aimOrigin.y + _ray.y * T, aimOrigin.z + _ray.z * T);
      } else {
        target = new THREE.Vector3(mx + _ray.x * w.range, my + _ray.y * w.range, mz + _ray.z * w.range);
      }
      let dx = target.x - mx, dy = target.y - my, dz = target.z - mz;
      const L = Math.hypot(dx, dy, dz) || 1;
      dx /= L; dy /= L; dz /= L;
      const h = this.trace(mx, my, mz, dx, dy, dz, L + 0.5, shooter, ignoreVeh);
      const ex = h ? h.x : target.x, ey = h ? h.y : target.y, ez = h ? h.z : target.z;
      if (G.fx && (i === 0 || Math.random() < 0.3)) G.fx.tracer(mx, my, mz, ex, ey, ez);
      if (h) this.applyHit(h, w.dmg, shooter, dx, dz, w);
    }
    if (G.fx) G.fx.muzzle(mx, my, mz, ax, ay, az, w.id === 'shotgun' || w.id === 'sniper');
    if (G.audio) G.audio.gunshot(w.sound, mx, my, mz, isPlayer);
    if (G.peds) G.peds.alarm(mx, mz, w.id === 'pistol' ? 50 : 70, shooter);
    if (isPlayer && G.police) G.police.crime('shoot', mx, mz);
  }

  launch(shooter, w, mx, my, mz, ax, ay, az) {
    if (w.projectile === 'rocket') {
      const m = new THREE.Mesh(this.rocketGeo, this.rocketMat);
      m.position.set(mx, my, mz);
      m.lookAt(mx + ax, my + ay, mz + az);
      this.scene.add(m);
      this.projectiles.push({ kind: 'rocket', mesh: m, x: mx, y: my, z: mz, vx: ax * 62, vy: ay * 62, vz: az * 62, t: 0, shooter });
      if (G.audio) G.audio.gunshot('rpg', mx, my, mz, shooter === G.player);
      if (G.fx) G.fx.muzzle(mx, my, mz, -ax, -ay, -az, true);
    } else {
      const m = new THREE.Mesh(this.nadeGeo, atmoMat(new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6 })));
      m.position.set(mx, my, mz);
      m.castShadow = true;
      this.scene.add(m);
      this.projectiles.push({ kind: 'grenade', mesh: m, x: mx, y: my, z: mz, vx: ax * 17, vy: ay * 17 + 4, vz: az * 17, t: 0, shooter });
      if (G.audio) G.audio.whoosh(mx, my, mz);
    }
    if (shooter === G.player && G.police) G.police.crime('shoot', mx, mz);
  }

  explosion(x, y, z, radius = 8, power = 1, source = null) {
    if (G.fx) G.fx.explosion(x, y, z, Math.max(0.6, radius / 8));
    if (G.audio) G.audio.explosion(x, y, z, power);
    const P = G.player;
    if (P && G.cam) {
      const d = Math.hypot(P.pos.x - x, P.pos.z - z);
      G.cam.shake(clamp(1.3 - d / 40, 0, 1) * power);
    }
    for (const v of G.vehicles) {
      if (v === source) continue;
      const dx = v.x - x, dz = v.z - z, dy = v.y + 0.6 - y;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius * 1.6) continue;
      let k = 1 - d / (radius * 1.6);
      // invincible and driving: the blast only nudges your car (rockets used to fling it and keep you helpless)
      const godCar = v.driver === 'player' && G.cheats.god;
      if (!godCar) v.damage(k * 900 * power);
      else k *= 0.15;
      const n = Math.hypot(dx, dz) || 1;
      v.vx += (dx / n) * k * 14 * power; v.vz += (dz / n) * k * 14 * power;
      if (!godCar) { v.vy = Math.max(v.vy, k * 9 * power); v.airborne = true; v.y += 0.05; }
      v.av += (Math.random() - 0.5) * 4 * k;
      v.sleeping = false;
      if (v.ai && v.ai.onShot) v.ai.onShot(G.player);
    }
    // jet skis: wrecked by a close blast, thrown up and away by a farther one
    if (G.jetskis) for (const j of G.jetskis.list) {
      if (j === source || j.destroyed) continue;
      const dx = j.x - x, dz = j.z - z, dy = j.y + 0.5 - y, d = Math.hypot(dx, dy, dz);
      if (d > radius * 1.6) continue;
      const k = 1 - d / (radius * 1.6), n = Math.hypot(dx, dz) || 1;
      j.damage(k * 900 * power);
      j.vx += (dx / n) * k * 12 * power; j.vz += (dz / n) * k * 12 * power;
      j.vy = Math.max(j.vy, k * 7 * power); j.airborne = true; j.airTime = 0;
    }
    for (const a of G.chars) {
      if (a.vehicle) continue;
      const dx = a.pos.x - x, dz = a.pos.z - z, dy = a.pos.y + 1 - y;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius * 1.3) continue;
      const k = 1 - d / (radius * 1.3);
      const n = Math.hypot(dx, dz) || 1;
      a.knock((dx / n) * 10 * k + rand(-1, 1), 4 + 7 * k, (dz / n) * 10 * k + rand(-1, 1), (a.isPlayer && G.cheats.god ? 0 : 160 * k * power), source === null && G.player ? G.player : source);
    }
    if (G.world.props) {
      const list = G.world.statics.query(x - radius, z - radius, x + radius, z + radius);
      for (const o of list) if (o.prop && Math.hypot(o.x - x, o.z - z) < radius) G.world.props.breakProp(o.prop, (o.x - x) * 2, (o.z - z) * 2);
    }
    if (G.peds) G.peds.alarm(x, z, 90, null, 'explosion');
    const d0 = G.player ? Math.hypot(G.player.pos.x - x, G.player.pos.z - z) : 999;
    if (G.police && d0 < 140) G.police.crime('explosion', x, z);
  }

  // NPC (cop) shooting at the player with inaccuracy
  npcFire(shooter, w, mx, my, mz, tx, ty, tz, accuracy) {
    let dx = tx - mx, dy = ty - my, dz = tz - mz;
    const L = Math.hypot(dx, dy, dz) || 1;
    const miss = (1 - accuracy) * 0.12 + 0.01;
    dx = dx / L + rand(-miss, miss); dy = dy / L + rand(-miss, miss) * 0.6; dz = dz / L + rand(-miss, miss);
    const n = Math.hypot(dx, dy, dz);
    this.fire(shooter, w, mx, my, mz, dx / n, dy / n, dz / n, null, 0.6);
  }

  update(dt) {
    if (this.debris.length) this.updateDebris(dt);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      const ox = p.x, oy = p.y, oz = p.z;
      if (p.kind === 'rocket') {
        p.vy -= 1.2 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
        if (G.fx) { G.fx.smoke(ox, oy, oz, 0.75, 0.45); G.fx.fire(ox, oy, oz, 0.5); }
        const dx = p.x - ox, dy = p.y - oy, dz = p.z - oz, L = Math.hypot(dx, dy, dz);
        const h = L > 0 ? this.trace(ox, oy, oz, dx / L, dy / L, dz / L, L, p.shooter, p.shooter && p.shooter.vehicle) : null;
        if (h || p.t > 6 || p.y < groundHeight(p.x, p.z, p.y)) {
          const ex = h ? h.x : p.x, ey = h ? h.y : p.y, ez = h ? h.z : p.z;
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          this.explosion(ex, ey, ez, 8.5, 1, null);
        }
      } else {
        p.vy -= 18 * dt;
        let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
        const gy = groundHeight(nx, nz, p.y);
        if (ny < gy + 0.07) { ny = gy + 0.07; p.vy = Math.abs(p.vy) * 0.35; p.vx *= 0.6; p.vz *= 0.6; if (Math.abs(p.vy) > 1.5 && G.audio) G.audio.impact(0.12, nx, ny, nz, 'metal'); }
        const pos = { x: nx, z: nz };
        if (G.world.statics.resolveCircle(pos, ny, 0.1, 0.08)) { p.vx *= -0.4; p.vz *= -0.4; nx = pos.x; nz = pos.z; }
        p.x = nx; p.y = ny; p.z = nz;
        p.mesh.position.set(nx, ny, nz);
        p.mesh.rotation.x += dt * 8;
        if (p.t > 2.6) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          this.explosion(p.x, p.y, p.z, 7.5, 0.9, null);
        }
      }
    }
  }
}
