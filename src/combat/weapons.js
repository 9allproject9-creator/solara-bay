// Weapons: definitions, hand-held meshes, hitscan (characters / cars / buildings / ground),
// rockets and grenades, explosions with physical impulses, NPC gunfire.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { groundHeight } from '../world/layout.js';
import { clamp, rand } from '../core/math.js';

export const WEAPONS = [
  { id: 'fist', name: '맨손', key: 1, melee: true, dmg: 24, rate: 2.6, range: 1.8 },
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

// ---- hand meshes (barrel along -Y in hand space) ----
let GUN_MAT = null;
function gunGeo(id) {
  const parts = [];
  const B = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const C = (r, h, x, y, z) => parts.push(new THREE.CylinderGeometry(r, r, h, 8).rotateX(Math.PI / 2).translate(x, y, z));
  switch (id) {
    case 'pistol': B(0.035, 0.05, 0.2, 0, 0.03, 0.06); B(0.03, 0.11, 0.05, 0, -0.03, -0.01); break;
    case 'smg': B(0.045, 0.07, 0.32, 0, 0.03, 0.08); B(0.03, 0.12, 0.05, 0, -0.04, 0.0); B(0.03, 0.14, 0.04, 0, -0.04, 0.14); C(0.014, 0.1, 0, 0.04, 0.27); break;
    case 'shotgun': B(0.05, 0.07, 0.55, 0, 0.03, 0.14); C(0.02, 0.35, 0, 0.06, 0.32); B(0.04, 0.12, 0.2, 0, -0.02, -0.18); break;
    case 'rifle': B(0.045, 0.08, 0.5, 0, 0.03, 0.12); C(0.014, 0.22, 0, 0.04, 0.45); B(0.03, 0.15, 0.05, 0, -0.06, 0.12); B(0.04, 0.1, 0.22, 0, 0.0, -0.18); break;
    case 'sniper': B(0.045, 0.07, 0.72, 0, 0.03, 0.2); C(0.016, 0.34, 0, 0.04, 0.68); C(0.028, 0.22, 0, 0.11, 0.15); B(0.04, 0.12, 0.26, 0, -0.01, -0.22); break;
    case 'rpg': C(0.065, 1.05, 0, 0.05, 0.2); B(0.03, 0.12, 0.05, 0, -0.05, 0.08); C(0.09, 0.12, 0, 0.05, 0.72); break;
    case 'grenade': parts.push(new THREE.SphereGeometry(0.045, 8, 6).translate(0, 0, 0.02)); break;
    case 'lmg':
      B(0.052, 0.09, 0.62, 0, 0.035, 0.14); C(0.017, 0.34, 0, 0.045, 0.6); C(0.024, 0.08, 0, 0.045, 0.78);
      B(0.08, 0.1, 0.13, 0.0, -0.06, 0.12); B(0.03, 0.13, 0.05, 0, -0.06, 0.0); B(0.045, 0.1, 0.24, 0, 0.0, -0.22);
      B(0.012, 0.012, 0.18, 0.025, -0.01, 0.52); B(0.012, 0.012, 0.18, -0.025, -0.01, 0.52); B(0.04, 0.03, 0.18, 0, 0.1, 0.1);
      break;
    case 'minigun':
      C(0.065, 0.26, 0, 0.04, -0.02); B(0.05, 0.05, 0.16, 0, 0.13, 0.0); B(0.03, 0.12, 0.05, 0, 0.07, -0.08);
      B(0.12, 0.13, 0.16, -0.1, -0.02, -0.04); C(0.05, 0.03, 0, 0.04, 0.44); C(0.05, 0.03, 0, 0.04, 0.2);
      break;
    case 'autoshot':
      B(0.055, 0.08, 0.5, 0, 0.03, 0.12); C(0.02, 0.3, 0, 0.055, 0.36); parts.push(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 14).rotateZ(Math.PI / 2).translate(0, -0.05, 0.12));
      B(0.03, 0.13, 0.05, 0, -0.05, -0.02); B(0.045, 0.11, 0.2, 0, -0.01, -0.2);
      break;
    default: return null;
  }
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p; }), false);
  g.computeVertexNormals();
  return g;
}
const GEO_CACHE = {};
export function makeGunMesh(id) {
  if (!GUN_MAT) GUN_MAT = atmoMat(new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.7, roughness: 0.38 }));
  if (!(id in GEO_CACHE)) GEO_CACHE[id] = gunGeo(id);
  const g = GEO_CACHE[id];
  if (!g) return null;
  const m = new THREE.Mesh(g, id === 'grenade' ? atmoMat(new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6 })) : GUN_MAT);
  m.rotation.x = Math.PI / 2;
  m.position.set(0, -0.07, 0.02);
  m.castShadow = true;
  m.userData.muzzle = new THREE.Vector3(0, id === 'rpg' ? 0.05 : 0.04, { pistol: 0.17, smg: 0.33, shotgun: 0.5, rifle: 0.56, sniper: 0.86, rpg: 0.72, lmg: 0.82, minigun: 0.62, autoshot: 0.52 }[id] || 0.1);
  if (id === 'minigun') {
    // six barrels on their own mesh so they can spin
    if (!GEO_CACHE.minigunBarrels) {
      const bs = [];
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; bs.push(new THREE.CylinderGeometry(0.011, 0.011, 0.5, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.34)); }
      const g2 = mergeGeometries(bs.map((p) => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p; }), false);
      g2.computeVertexNormals();
      GEO_CACHE.minigunBarrels = g2;
    }
    const br = new THREE.Mesh(GEO_CACHE.minigunBarrels, GUN_MAT);
    br.position.set(0, 0.04, 0);
    br.geometry.translate(0, 0, 0);
    br.castShadow = true;
    m.add(br);
    m.userData.spin = br;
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

// ray vs vehicle OBB; returns t or -1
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
    // vehicles
    for (const v of G.vehicles) {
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
      if (a.dead && !wasDead) a.knock(dx * 4, 1.5, dz * 4, 0, shooter);
      if (a.onShot) a.onShot(shooter);
      if (shooter === G.player) { G.hud && G.hud.hitmark(a.dead); }
    } else if (h.kind === 'vehicle') {
      const v = h.obj;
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
      const k = 1 - d / (radius * 1.6);
      v.damage(k * 900 * power);
      const n = Math.hypot(dx, dz) || 1;
      v.vx += (dx / n) * k * 14 * power; v.vz += (dz / n) * k * 14 * power;
      v.vy = Math.max(v.vy, k * 9 * power); v.airborne = true; v.y += 0.05;
      v.av += (Math.random() - 0.5) * 4 * k;
      v.sleeping = false;
      if (v.ai && v.ai.onShot) v.ai.onShot(G.player);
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
        if (h || p.t > 6 || p.y < groundHeight(p.x, p.z)) {
          const ex = h ? h.x : p.x, ey = h ? h.y : p.y, ez = h ? h.z : p.z;
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          this.explosion(ex, ey, ez, 8.5, 1, null);
        }
      } else {
        p.vy -= 18 * dt;
        let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
        const gy = groundHeight(nx, nz);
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
