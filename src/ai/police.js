// Police response: crimes raise a 6-star heat meter. More stars = more patrol cars, then two police
// helicopters; hold out at five stars and the military rolls in (army jeeps with soldiers, tanks and
// an attack helicopter). Patrol cars path-find over the road grid and pursue / ram, officers get out
// through the doors to arrest or shoot, and walk back to their cars once the suspect is lost.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { Ped } from './peds.js';
import { copPalette, COP_VARIANT, COP_VARIANT_F } from '../actors/humanoid.js';
import { WEAPON_BY_ID, makeGunMesh } from '../combat/weapons.js';
import { Driver, snapToLane, laneStart, edgeValid } from './traffic.js';
import { CELL, N, DIRS, nodeValid, groundHeight } from '../world/layout.js';
import { clamp, rand, randInt, dampAngle, lerp, wrapAngle } from '../core/math.js';
import { voiceProfile } from '../audio/speech.js';
const RADIO = { gender: 'm', pitch: 0.7, rate: 1.12, seed: 0.41, label: '경찰 무전', id: 'radio' };
const LOUD = { gender: 'm', pitch: 0.82, rate: 1.08, seed: 0.62, label: '경찰 확성기', id: 'loud' };
const COMMAND = { gender: 'm', pitch: 0.62, rate: 1.0, seed: 0.83, label: '군 지휘부', id: 'command' };

const CRIMES = {
  shoot: [0.45, 1, true], assault: [0.7, 1, true], runover: [1.5, 1, true], carjack: [0.9, 1, true], kill: [2.4, 2, false],
  hitcop: [3.2, 2, false], robbery: [5, 2, false], bankrob: [14, 3, false], killcop: [6, 3, false], stealcop: [3, 2, false], explosion: [2.6, 2, false], vandal: [0.15, 0, true], crash: [0.3, 0, true],
};
const LEVELS = [0.4, 4, 10, 20, 34, 56];
const MAX_HEAT = 6;
const COP_GUN = { ...WEAPON_BY_ID.pistol, dmg: 8, sound: 'pistol' };
const SOLDIER_GUN = { ...WEAPON_BY_ID.rifle, dmg: 7, sound: 'rifle', spread: 0.02 };
const HELI_GUN = { ...WEAPON_BY_ID.rifle, dmg: 6, sound: 'rifle', spread: 0.02 };
const TANK_GUN = { ...WEAPON_BY_ID.rpg, sound: 'rpg' };
const SOLDIER_VARIANT = { sex: 'm', hair: 'cap', top: 'uniform', bottom: 'pants', shoes: 'boot', beard: false, glasses: false, bag: false, heavy: false, look: 'army' };
const SWAT_VARIANT = { ...COP_VARIANT, look: 'swat' };
function militaryPalette() {
  const p = copPalette();
  const set = (i, hex) => { if (p[i]) p[i].set(hex); };
  set(1, '#4b5320'); set(2, '#3d4426'); set(3, '#1c1b14'); set(4, '#3a3f22'); set(6, '#6b6f4a');
  return p;
}

// BFS over intersections
function roadPath(x, z, heading, tx, tz) {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const clampN = (v) => Math.max(-N, Math.min(N, v));
  const si = clampN(Math.round((x + fx * 25) / CELL)), sj = clampN(Math.round((z + fz * 25) / CELL));
  const ei = clampN(Math.round(tx / CELL)), ej = clampN(Math.round(tz / CELL));
  const key = (i, j) => (i + N) * 64 + (j + N);
  const prev = new Map();
  const q = [[si, sj]];
  prev.set(key(si, sj), null);
  while (q.length) {
    const [i, j] = q.shift();
    if (i === ei && j === ej) break;
    for (const [dx, dz] of DIRS) {
      const ni = i + dx, nj = j + dz;
      if (!nodeValid(ni, nj) || prev.has(key(ni, nj))) continue;
      prev.set(key(ni, nj), [i, j]);
      q.push([ni, nj]);
    }
  }
  const out = [];
  let cur = [ei, ej];
  while (cur) { out.unshift({ x: cur[0] * CELL, z: cur[1] * CELL }); cur = prev.get(key(cur[0], cur[1])); }
  out.push({ x: tx, z: tz, final: true });
  return out;
}

class PoliceDriver {
  constructor(v) {
    this.v = v;
    this.mode = 'police';
    this.path = [];
    this.replanT = 0;
    this.stuckT = 0;
    this.revT = 0;
    this.deployed = false;
    this.stun = 0;
  }
  onCrash(dv) { if (dv > 9) this.stun = 0.6; }
  onShot() {}
  update(dt) {
    const v = this.v, P = G.player;
    if (v.destroyed || v.sinking) { v.inThrottle = 0; v.inBrake = 0.4; v.siren = false; if (v.destroyed) { v.ai = null; v.driver = null; } return; }
    v.parkBrake = !!this.hold;
    if (this.hold) { v.inThrottle = 0; v.inBrake = 1; v.inSteer = 0; return; }
    v.siren = !!v.spec.police;
    if (this.stun > 0) { this.stun -= dt; v.inThrottle = 0; v.inBrake = 0.3; return; }
    const tv = P.vehicle;
    const tx = tv ? tv.x : P.pos.x, tz = tv ? tv.z : P.pos.z, ty = tv ? tv.y : P.pos.y;
    const dx = tx - v.x, dz = tz - v.z;
    const d = Math.hypot(dx, dz);
    if (this.revT > 0) { this.revT -= dt; v.inThrottle = 0; v.inBrake = 1; v.inSteer = this.revSteer; if (this.revT <= 0) this.path = []; return; }
    const los = d < 90 && G.world.statics.los(v.x, v.y + 1.3, v.z, tx, ty + 1, tz, true);
    if (los) G.police.spotted();
    if (los && tv && d < 50 && G.speech && v.spec.police) G.speech.say('copPursuit', LOUD, { x: v.x, z: v.z, priority: 2, cooldown: 13000, range: 70 });
    if (this.aimTurret) this.aimTurret(dt, tx, ty, tz, d, los);
    // deploy crew next to an on-foot (or stopped) suspect
    const stopTarget = !tv || (tv.speed < 2.5 && this.soldiers);
    if (!this.noDeploy && stopTarget && d < (this.soldiers ? 36 : 32) && (los || d < 26) && !P.dead) {
      v.inThrottle = 0; v.inBrake = 1; v.inSteer = 0; v.parkBrake = v.speed < 3;
      if (v.speed < 2.5 && !this.deployed) {
        this.deployed = true;
        G.police.deploy(v, this.soldiers ? 3 : 2, !!this.soldiers);
        v.ai = null; v.driver = null; v.keepSiren = !!v.spec.police;
      }
      return;
    }
    if (this.standOff && los && d < this.standOff) { v.inThrottle = 0; v.inBrake = 1; v.inSteer = 0; v.parkBrake = v.speed < 3; return; }
    // out of sight / far: drive the lanes toward the suspect (turn choice steered at every junction)
    if (!((los || (d < 45 && !tv)) && d < 70)) {
      if (!this.nav || this.nav.lost) {
        const e = snapToLane(v.x, v.z, v.heading);
        this.nav = e ? new Driver(v, e, 'nav') : null;
        if (this.nav) { this.nav.siren = !!v.spec.police || !!this.soldiers || v.type === 'tank'; this.nav.cruise = v.type === 'tank' ? 16 : 27; this.nav.aggr = 1; }
      }
      if (this.nav) {
        this.nav.goal = { x: tx, z: tz };
        this.nav.update(dt, { vehicles: G.vehicles, chars: G.chars });
        return;
      }
    } else this.nav = null;
    let px, pz;
    if (los && d < 70 && tv) {
      const lead = clamp(d / 25, 0, 1.3);
      px = tx + tv.vx * lead; pz = tz + tv.vz * lead;
    } else if (d < 70) {
      // suspect on foot: pull up on the road next to them instead of mounting the sidewalk
      const rx = Math.round(tx / CELL) * CELL, rz = Math.round(tz / CELL) * CELL;
      if (Math.abs(tx - rx) < Math.abs(tz - rz)) { px = rx + Math.sign(tx - rx || 1) * 4.5; pz = tz; }
      else { px = tx; pz = rz + Math.sign(tz - rz || 1) * 4.5; }
    } else {
      this.replanT -= dt;
      if (this.replanT <= 0 || !this.path.length) { this.replanT = 1.0; this.path = roadPath(v.x, v.z, v.heading, tx, tz); }
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      while (this.path.length > 1) {
        const w = this.path[0];
        const wx = w.x - v.x, wz = w.z - v.z;
        if (wx * wx + wz * wz < 14 * 14 || (wx * fx + wz * fz < 0 && wx * wx + wz * wz < 40 * 40)) this.path.shift(); else break;
      }
      const look = 6 + v.speed * 0.3;
      let w = this.path[0];
      for (const p of this.path) { w = p; if ((p.x - v.x) ** 2 + (p.z - v.z) ** 2 > look * look) break; }
      px = w.x; pz = w.z;
    }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const tdx = px - v.x, tdz = pz - v.z;
    const ang = Math.atan2(fz * tdx - fx * tdz, tdx * fx + tdz * fz);
    const ld = Math.max(2, Math.hypot(tdx, tdz));
    const delta = Math.atan(2 * v.spec.wb * Math.sin(ang) / ld);
    v.inSteer = clamp(-delta / v.spec.steer, -1, 1);
    const sharp = Math.abs(ang) > 0.9;
    let want = d > 50 ? 40 : clamp(d * 1.1, 10, 34);
    if (sharp && v.speed > 14) want = 12;
    if (Math.abs(ang) > 2.2 && d < 30) { v.inThrottle = 0; v.inBrake = 1; v.inSteer = -v.inSteer; return; }
    const vF = v.forwardSpeed;
    v.inThrottle = vF < want ? 1 : 0;
    v.inBrake = vF > want + 4 ? 0.7 : 0;
    v.inHandbrake = sharp && v.speed > 16;
    if (v.speed < 1 && v.inThrottle > 0) { this.stuckT += dt; if (this.stuckT > 1.6) { this.stuckT = 0; this.revT = 1.3; this.revSteer = (this.flip = -(this.flip || 1)); } }
    else this.stuckT = 0;
    // wedged on a sidewalk for a while: back out harder, or (out of sight) drop back onto the road
    this.lowT = v.speed < 1.5 ? (this.lowT || 0) + dt : 0;
    if (this.lowT > 5 && d > 30) {
      this.lowT = 0;
      if (G.traffic && !G.traffic.inView(v.x, 1, v.z, 4)) this.relocate(tx, tz);
      else { this.revT = 2.4; this.revSteer = (this.flip = -(this.flip || 1)); }
    }
  }
  relocate(tx, tz) {
    const v = this.v;
    const i = Math.round(v.x / CELL), j = Math.round(v.z / CELL);
    let best = null, bd = 1e9;
    for (let d = 0; d < 4; d++) {
      if (!edgeValid(i, j, d)) continue;
      const [x, z] = laneStart(i, j, d, 0);
      if (G.vehicles.some((o) => o !== v && (o.x - x) ** 2 + (o.z - z) ** 2 < 49)) continue;
      const dd = Math.hypot(tx - (x + DIRS[d][0] * 30), tz - (z + DIRS[d][1] * 30));
      if (dd < bd) { bd = dd; best = { x, z, h: Math.atan2(DIRS[d][0], DIRS[d][1]) }; }
    }
    if (!best) return;
    v.x = best.x; v.z = best.z; v.heading = best.h;
    v.vx = 0; v.vz = 0; v.av = 0;
    this.path = []; this.revT = 0; this.stuckT = 0;
  }
}

// tank: chases over the road grid, stops at range, traverses the turret and fires shells
class TankDriver extends PoliceDriver {
  constructor(v) {
    super(v);
    this.mode = 'police';
    this.noDeploy = true;
    this.standOff = 38;
    this.fireCd = rand(3, 5);
    v.turretYaw = v.heading;
  }
  onCrash() {}
  aimTurret(dt, tx, ty, tz, d, los) {
    const v = this.v;
    const want = Math.atan2(tx - v.x, tz - v.z);
    v.turretYaw = dampAngle(v.turretYaw ?? v.heading, want, 1.1, dt);
    this.fireCd -= dt;
    if (los && d < 140 && d > 9 && this.fireCd <= 0 && Math.abs(wrapAngle(want - v.turretYaw)) < 0.1 && !G.player.dead) {
      this.fireCd = rand(4.5, 6.5);
      const ty0 = v.y + 2.45, sy = Math.sin(v.turretYaw), cy = Math.cos(v.turretYaw);
      const mx = v.x + sy * 4.6, mz = v.z + cy * 4.6;
      const err = clamp(d / 30, 0.6, 3.5);
      const ax = tx + rand(-err, err) - mx, ay = ty + 0.8 - ty0, az = tz + rand(-err, err) - mz;
      const L = Math.hypot(ax, ay, az) || 1;
      G.weapons.launch(v, TANK_GUN, mx, ty0, mz, ax / L, ay / L, az / L);
      v.vx -= sy * 1.2; v.vz -= cy * 1.2;
      if (G.fx) G.fx.smoke(mx, ty0, mz, 0.4, 2.2);
      if (G.cam && G.cam.shake) G.cam.shake(clamp(1 - d / 120, 0, 1) * 0.6);
    }
  }
}

export class Cop extends Ped {
  constructor(pal = null, variant = null, gunId = 'pistol') {
    // patrol officers; the tactical team (SWAT) turns up from four stars
    super(pal || copPalette(), rand(0.97, 1.07), variant || (G.police && G.police.heat >= 4 ? SWAT_VARIANT : Math.random() < 0.22 ? COP_VARIANT_F : COP_VARIANT));
    this.isCop = true;
    this.health = this.maxHealth = 110;
    this.gun = makeGunMesh(gunId, false);
    this.human.bones.haR.add(this.gun);
    this.gunSpec = COP_GUN;
    this.state = 'cop';
    this.shootCd = rand(0.6, 1.4);
    this.aim = false;
    this.voice = voiceProfile(this.human.gender, '경찰');
  }
  onShot() { /* cops don't flee */ }
  flee() {}
  updateAI(dt) {
    const police = G.police;
    if (!police || police.heat <= 0) {
      this.aim = false;
      // walk back to the patrol car, get in, and leave
      const v = this.homeCar;
      if (v && !v.removed && !v.destroyed && v.crewWait && Math.hypot(v.x - this.pos.x, v.z - this.pos.z) < 140) {
        this.startCar(v, this.homeSide || 'L', 'enter', (c) => police.crewBoarded(c, v));
        return [0, 0, 0];
      }
      if (this.state === 'cop') { this.state = 'walk'; this.calm(); }
      return super.updateAI(dt);
    }
    this.state = 'cop';
    this.pose = null;
    const P = G.player;
    const tv = P.vehicle;
    const tx = tv ? tv.x : P.pos.x, tz = tv ? tv.z : P.pos.z, ty = tv ? tv.y + 1 : P.pos.y + 1.2;
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const los = d < 90 && G.world.statics.los(this.pos.x, this.pos.y + 1.6, this.pos.z, tx, ty, tz, true);
    if (los) police.spotted();
    this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 8, dt);
    const lethal = this.isSoldier || police.heat >= 2 || P.weapon.id !== 'fist' && !tv && P.aiming;
    let speed = 0, dvx = 0, dvz = 0;
    if (!lethal && !tv && !P.dead) {
      // arrest
      this.aim = d < 10;
      if (d > 1.3) { speed = d > 6 ? 5 : 2.2; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
      if (d < 2.0) police.arrestProgress(dt);
    } else {
      this.aim = los && d < (this.isSoldier ? 70 : 45);
      if (!los || d > (this.isSoldier ? 30 : 22)) { speed = 5.2; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
      this.shootCd -= dt;
      if (this.aim && this.shootCd <= 0 && !P.dead) {
        this.shootCd = this.isSoldier ? rand(0.16, 0.42) : rand(0.45, 1.0);
        this.say(this.isSoldier ? 'soldierShout' : 'copShoot', { priority: 2, cooldown: 14000, range: 60 });
        const muzzle = new THREE.Vector3();
        this.gun.updateMatrixWorld(true);
        muzzle.copy(this.gun.userData.muzzle);
        this.gun.localToWorld(muzzle);
        const sp = tv ? tv.speed : P.speedNow;
        const acc = clamp((this.isSoldier ? 1.0 : 0.95) - d / 70 - sp / 40, 0.15, 0.9);
        G.weapons.npcFire(this, this.gunSpec, muzzle.x, muzzle.y, muzzle.z, tx, ty, tz, acc);
      }
    }
    return [dvx, dvz, speed];
  }
  animExtra() { return { aim: this.aim && this.state === 'cop' && !this.isDown, aimPitch: 0, twoHand: !!this.isSoldier, gun: this.gun && !this.isDown ? this.gun : null }; }
  update(dt) {
    super.update(dt);
    this.gun.visible = !this.isDown && this.state !== 'riding';
  }
}

export class Soldier extends Cop {
  constructor() {
    super(militaryPalette(), SOLDIER_VARIANT, 'rifle');
    this.isSoldier = true;
    this.health = this.maxHealth = 150;
    this.armor = 50;
    this.gunSpec = SOLDIER_GUN;
    this.voice = voiceProfile('m', '군인');
  }
}

export class Police {
  constructor(scene) {
    this.scene = scene;
    this.points = 0;
    this.heat = 0;
    this.lostT = 0;
    this.seenRecently = false;
    this.spawnT = 0;
    this.armyT = 0;
    this.cops = [];
    this.arrestT = 0;
    this.lastSeen = new THREE.Vector3();
    this.helis = [];
    this.escT = 0;
  }

  get evading() { return this.heat > 0 && this.lostT > 1.5; }
  get heli() { return this.helis[0] || null; }

  crime(type, x, z) {
    if (G.cheats.noWanted) return;
    const c = CRIMES[type];
    if (!c) return;
    const [pts, minLevel, needWitness] = c;
    if (needWitness && this.heat === 0) {
      let witnessed = Math.random() < 0.35;
      if (!witnessed) for (const a of G.chars) {
        if (a.isPlayer || a.dead) continue;
        const d = Math.hypot(a.pos.x - x, a.pos.z - z);
        if (d < (a.isCop ? 70 : 32)) { witnessed = true; break; }
      }
      if (!witnessed) for (const v of G.vehicles) if (v.type === 'police' && Math.hypot(v.x - x, v.z - z) < 80) { witnessed = true; break; }
      if (!witnessed) return;
    }
    this.points += pts;
    let lvl = 0;
    for (const t of LEVELS) if (this.points >= t) lvl++;
    lvl = Math.max(lvl, Math.min(MAX_HEAT, minLevel && this.heat < minLevel ? minLevel : 0));
    if (minLevel && this.points < LEVELS[minLevel - 1]) this.points = LEVELS[minLevel - 1];
    const prev = this.heat;
    this.heat = Math.min(MAX_HEAT, Math.max(this.heat, lvl));
    if (this.heat > prev) this.raised(prev);
    this.lostT = Math.min(this.lostT, 0.5);
  }

  raised(prev) {
    this.lostT = 0;
    this.lastSeen.copy(G.player.pos);
    if (G.hud) G.hud.heatUp(this.heat);
    if (G.feed && this.heat >= 2 && this.heat > prev) G.feed.post('wanted', G.player.pos.x, G.player.pos.z, true);
    if (prev === 0 && G.audio) G.audio.stinger('wanted');
    if (this.heat >= 2 && G.speech) {
      const spk = this.heat >= 6 ? COMMAND : RADIO;
      setTimeout(() => { if (this.heat > 0) G.speech.say('radio' + Math.min(6, this.heat), spk, { priority: 3, cooldown: 1000 }); }, 900);
    }
    if (this.heat >= 6 && prev < 6 && G.hud) {
      G.hud.big('군대 출동', '주 방위군이 투입됐습니다 · 탱크 주의', 'dead', 4);
      if (G.audio) G.audio.stinger('wanted');
    } else if (this.heat === 5 && prev < 5 && G.hud) G.hud.toast('특공대와 헬기 2대가 추가로 투입됐어요. <b>계속 버티면 군대가 출동합니다.</b>', 5);
  }

  setHeat(h) {
    if (h <= 0) return this.clear();
    const prev = this.heat;
    this.points = LEVELS[Math.min(LEVELS.length - 1, h - 1)];
    this.heat = Math.min(MAX_HEAT, h);
    this.lostT = 0;
    if (this.heat > prev) this.raised(prev);
    else if (G.hud) G.hud.heatUp(this.heat);
  }

  spotted() { this.lostT = 0; this.lastSeen.copy(G.player.pos); }
  arrestProgress(dt) {
    if (this.arrestT < 0.05) { const c = this.cops[0]; if (c) c.say('copArrest', { priority: 3, cooldown: 8000 }); }
    this.arrestT += dt;
    this.arrestFrame = G.time;
    if (this.arrestT > 2.4 && G.player.state === 'foot') { G.player.bust(); this.arrestT = 0; }
  }
  active(ped) { return this.heat > 0 && this.cops.includes(ped); }

  forget(v) { /* vehicle removed */ }

  clear(msg = false) {
    const had = this.heat > 0;
    this.heat = 0; this.points = 0; this.lostT = 0; this.arrestT = 0; this.escT = 0;
    for (const v of G.vehicles) {
      if (v.ai && v.ai.mode === 'police') {
        v.siren = false;
        const e = snapToLane(v.x, v.z, v.heading);
        v.ai = e ? new Driver(v, e) : null;
        if (!v.ai) v.driver = null;
        v.persistent = false;
      }
      if (v.keepSiren) { v.keepSiren = false; v.siren = false; }
      // parked patrol cars wait for their officers to walk back
      if (v.crew && v.crew.length && !v.driver) { v.crewWait = true; v.crewT = 0; }
    }
    for (const h of this.helis) h.leave = true;
    if (had && msg && G.hud) G.hud.toast('경찰을 <b>따돌렸습니다</b>.');
    if (had && msg && G.speech) G.speech.say('copLost', RADIO, { priority: 3, cooldown: 3000 });
    if (had && G.hud) G.hud.heatUp(0);
  }

  // an officer is back in the car; once the whole crew is in (or gone) the car drives off
  crewBoarded(c, v) {
    if (c.homeSide === 'L') { c.ride.driver = true; v.driver = { npc: true, cop: true }; v.jackHide = true; }
    const ready = v.crew.every((m) => m.dead || !G.chars.includes(m) || m.state === 'riding');
    if (ready && !v.removed) {
      v.crewWait = false;
      if (!v.driver) v.driver = { npc: true, cop: !!v.spec.police };
      const e = snapToLane(v.x, v.z, v.heading);
      v.ai = e ? new Driver(v, e) : null;
      v.crew = [];
    }
  }

  makeCop() { const c = new Cop(); this.cops.push(c); return c; }

  // officers / soldiers climb out through the doors (driver side, then passenger side)
  deploy(v, n, soldiers = false) {
    v.crew = [];
    for (let k = 0; k < n; k++) {
      const cop = soldiers ? new Soldier() : new Cop();
      const side = k === 1 ? 'R' : 'L';
      cop.homeCar = v; cop.homeSide = side;
      G.peds.add(cop);
      this.cops.push(cop);
      v.crew.push(cop);
      if (k < 2 && v.doorPoint) {
        cop.startCar(v, side, 'exit', (c) => { c.state = 'cop'; }, { leaveOpen: true });
        cop.cs.t = -k * 0.3;
      } else {
        const [x, z] = v.local(-v.halfW - 0.8, -0.9 - k * 0.5);
        cop.pos.set(x, v.y, z);
        cop.heading = v.heading;
      }
      if (k === 0) setTimeout(() => cop.say(soldiers ? 'soldierShout' : 'copFreeze', { priority: 3, range: 60, cooldown: 6000 }), 700);
    }
    v.doorTarget = 1; v.doorRTarget = 1;
  }

  spawnUnit(type = 'police') {
    const P = G.player;
    const t = G.traffic;
    const p = P.vehicle ? { x: P.vehicle.x, z: P.vehicle.z } : P.pos;
    const pi = Math.round(p.x / CELL), pj = Math.round(p.z / CELL);
    for (let tries = 0; tries < 14; tries++) {
      const i = pi + randInt(-3, 3), j = pj + randInt(-3, 3);
      const d = randInt(0, 3);
      if (!edgeValid(i, j, d)) continue;
      const [x, z] = laneStart(i, j, d, 0);
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist < 70 || dist > 220) continue;
      if (t.inView(x, 1, z, 4) && dist < 170) continue;
      if (G.vehicles.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (type === 'tank' ? 225 : 100))) continue;
      const v = G.fleet.spawn(type, x, z, Math.atan2(DIRS[d][0], DIRS[d][1]));
      if (!v) return null;
      v.driver = { npc: true, cop: true };
      if (type === 'tank') { v.ai = new TankDriver(v); v.military = true; v.jackHide = true; }
      else if (type === 'army') { v.ai = new PoliceDriver(v); v.ai.soldiers = true; v.military = true; }
      else { v.ai = new PoliceDriver(v); v.siren = true; }
      return v;
    }
    return null;
  }

  update(dt) {
    const P = G.player;
    // prune cops list
    this.cops = this.cops.filter((c) => G.chars.includes(c) && !c.dead);
    if (G.time - (this.arrestFrame || 0) > 0.3) this.arrestT = Math.max(0, this.arrestT - dt);
    this.helis = this.helis.filter((h) => !h.removed);
    // abandoned patrol cars: give up waiting for the crew after a while
    for (const v of G.vehicles) if (v.crewWait && (v.crewT = (v.crewT || 0) + dt) > 60) { v.crewWait = false; v.crew = []; }
    if (this.heat <= 0) return;
    if (P.dead || P.state === 'busted') return;
    this.lostT += dt;
    const evadeTime = 9 + this.heat * 3.5;
    if (this.lostT > evadeTime) { this.clear(true); return; }
    // five stars held long enough -> the military
    if (this.heat === 5) {
      if (this.lostT < 4) this.escT += dt;
      if (this.escT > 55) this.setHeat(6);
    }
    // patrol cars
    const want = [0, 2, 3, 5, 6, 8, 8][this.heat];
    let units = 0, jeeps = 0, tanks = 0;
    for (const v of G.vehicles) {
      if (!v.ai || v.ai.mode !== 'police' || v.destroyed) continue;
      if (v.type === 'tank') tanks++; else if (v.type === 'army') jeeps++; else units++;
    }
    this.spawnT -= dt;
    if (units < want && this.spawnT <= 0) { this.spawnT = this.heat >= 4 ? 1.4 : 2.2; this.spawnUnit('police'); }
    if (this.heat >= 6) {
      this.armyT -= dt;
      if (this.armyT <= 0) {
        this.armyT = 3;
        if (jeeps < 3) this.spawnUnit('army');
        else if (tanks < 2) this.spawnUnit('tank');
      }
    }
    // helicopters: one at three stars, two at five, plus an attack helicopter with the army
    const policeHelis = this.helis.filter((h) => !h.army && !h.leave).length;
    const armyHelis = this.helis.filter((h) => h.army && !h.leave).length;
    const heliWant = this.heat >= 5 ? 2 : this.heat >= 3 ? 1 : 0;
    if (G.helis && policeHelis < heliWant && (this.heliT = (this.heliT || 0) - dt) <= 0) { this.heliT = 6; this.helis.push(G.helis.spawnPolice(false)); }
    if (G.helis && this.heat >= 6 && armyHelis < 1 && (this.aheliT = (this.aheliT || 0) - dt) <= 0) { this.aheliT = 20; this.helis.push(G.helis.spawnPolice(true)); }
  }
}

export { COP_GUN, HELI_GUN, TANK_GUN, roadPath };
