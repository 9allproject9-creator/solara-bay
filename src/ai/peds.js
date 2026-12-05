// Pedestrians: two-way sidewalk walking, signal-aware street crossings, friends walking side by side
// and chatting, activities (phone calls, window shopping, benches, smoking), head turns toward the
// player, reactions to staring / aimed guns / gunfire / cars / fights, lootable bodies, and getting in
// and out of cars through the doors. Street scenes (brawls, muggings, vendors, drop-offs) live in
// scenes.js and drive peds through the 'script', 'argue', 'brawl' and 'crowd' states.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { Actor } from '../actors/actor.js';
import { Humanoid, randomPalette, randomVariant, BLOW } from '../actors/humanoid.js';
import { CELL, N, SIG_CYCLE, sigOffset, blockAt, blockOf, groundHeight } from '../world/layout.js';
import { clamp, rand, randInt, damp, dampAngle, pick, wrapAngle, smoothstep } from '../core/math.js';
import { voiceProfile } from '../audio/speech.js';
import { CONVOS } from '../game/dialogue.js';
import { GRAB, grabbable, paired, startGrab, endGrab, release, stepGrab, stepHeld, npcHoldAI, grabAnim, gripTargets } from '../combat/grapple.js';

const ANGRY = new Set(['hitByCar', 'nearMiss', 'jacked', 'crashed', 'bump', 'punched', 'fightBack', 'honk', 'copFreeze', 'copArrest',
  'stareAngry', 'stareThreat', 'stareFight', 'stareLeave', 'argue', 'fightTaunt', 'muggerDemand', 'soldierShout']);
export const LANE_C = 39.4, LANE_H = 0.72;
const STARE_OK = new Set(['walk', 'idle', 'wait', 'follow', 'stare', 'sit', 'goto']);
const WALKERS = new Set(['walk', 'cross', 'follow', 'goto', 'wait']);
let UID = 1;
const _dir = new THREE.Vector3();

export function ringPoint(cx, cz, R, s) {
  const P = 8 * R;
  s = ((s % P) + P) % P;
  const seg = Math.floor(s / (2 * R)), t = s - seg * 2 * R;
  switch (seg) {
    case 0: return [cx - R + t, cz - R];
    case 1: return [cx + R, cz - R + t];
    case 2: return [cx + R - t, cz + R];
    default: return [cx - R, cz + R - t];
  }
}
export function ringParam(cx, cz, R, x, z) {
  const lx = x - cx, lz = z - cz;
  if (Math.abs(lz + R) <= Math.abs(lx - R) && Math.abs(lz + R) <= Math.abs(lz - R) && Math.abs(lz + R) <= Math.abs(lx + R)) return clamp(lx + R, 0, 2 * R);
  if (Math.abs(lx - R) <= Math.abs(lz - R) && Math.abs(lx - R) <= Math.abs(lx + R)) return 2 * R + clamp(lz + R, 0, 2 * R);
  if (Math.abs(lz - R) <= Math.abs(lx + R)) return 4 * R + clamp(R - lx, 0, 2 * R);
  return 6 * R + clamp(R - lz, 0, 2 * R);
}

// seconds of red left for traffic on `axis` at intersection (i, j); 0 if green / yellow
function redLeft(i, j, axis, t) {
  const c = (((t + sigOffset(i, j)) % SIG_CYCLE) + SIG_CYCLE) % SIG_CYCLE;
  if (axis === 0) { if (c >= 13.5) return SIG_CYCLE - c + 0.5; if (c < 0.5) return 0.5 - c; return 0; }
  return c < 14 ? 14 - c : 0;
}

export function variantOf(sex, over = {}) {
  let v = randomVariant();
  for (let k = 0; k < 16 && sex && v.sex !== sex; k++) v = randomVariant();
  return { ...v, ...over };
}
const jogVariant = () => {
  const f = Math.random() < 0.45;
  return { sex: f ? 'f' : 'm', hair: f ? 'pony' : pick(['short', 'buzz', 'cap']), top: f ? 'tank' : pick(['tee', 'tank']), bottom: 'shorts', shoes: 'sneaker', beard: !f && Math.random() < 0.2, glasses: false, bag: false, heavy: false };
};

export class Ped extends Actor {
  constructor(pal, scale, variant = null) {
    super(new Humanoid(pal || randomPalette(), scale || rand(0.93, 1.07), variant));
    this.uid = UID++;
    this.state = 'walk';
    this.block = null;
    this.laneJ = rand(-0.2, 0.2);
    this.setDir(Math.random() < 0.5 ? 1 : -1);
    this.s = 0;
    this.baseSpeed = rand(0.95, 1.3);   // natural strolling pace (m/s)
    this.walkSpeed = this.baseSpeed;
    this.timer = 0;
    this.threat = null;
    const g = this.human.gender || 'm';
    this.tough = Math.random() < (g === 'f' ? 0.05 : 0.2);
    this.timid = !this.tough && Math.random() < (g === 'f' ? 0.55 : 0.25);
    this.age = 0;
    this.target = null;
    this.punchCd = 0;
    this.voice = voiceProfile(g);
    this.wasDown = false;
    this.walked = 0; this.nextAct = rand(12, 50);
    this.stareT = 0; this.stareStage = 0; this.stareCalm = 0; this.stareCd = 0; this.aimedT = 0;
    this.pose = null; this.idleStyle = undefined; this.faceH = undefined;
    this.group = null; this.leader = null; this.slot = 0;
    this.avx = 0; this.avz = 0;
    this.loot = null;
    this.animAcc = 0;
  }

  setDir(d) { this.dir = d; this.R = LANE_C + d * LANE_H + this.laneJ; }

  say(cat, opts = {}) {
    if (!G.speech || this.dead) return 0;
    const dur = G.speech.say(cat, this.voice, { x: this.pos.x, z: this.pos.z, ...opts });
    if (dur) this.human.talk(Math.min(dur, 4), ANGRY.has(cat));
    return dur;
  }
  sayLine(line, opts = {}) {
    if (!G.speech || this.dead) return 0;
    const dur = G.speech.say('convo', this.voice, { x: this.pos.x, z: this.pos.z, line, cooldown: 0, ...opts });
    if (dur) this.human.talk(Math.min(dur, 4), !!opts.angry);
    return dur;
  }
  get phone() { return this.idleStyle === 1 || (this.human.s.idleStyle === 1 && this.speedNow < 0.2); }

  setBlock(b, s = null) {
    this.block = b;
    if (s === null) s = ringParam(b.cx, b.cz, this.R, this.pos.x, this.pos.z);
    this.s = s;
  }

  // back to ordinary life (walking the block, following the group leader, or the shop counter)
  resume() {
    this.pose = null; this.idleStyle = undefined; this.faceH = undefined; this.foe = null; this.go = null;
    this.stareStage = 0;
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    if (this.keep && this.home) { this.state = this.patron ? 'patron' : 'clerk'; return; }
    if (this.leader && G.chars.includes(this.leader) && !this.leader.isDown) { this.state = 'follow'; return; }
    this.leader = null;
    const b = blockAt(G.world.blocks, this.pos.x, this.pos.z);
    if (b) { this.state = 'walk'; this.setBlock(b); } else { this.state = 'flee'; this.timer = 3; this.threat = { x: this.pos.x - 1, z: this.pos.z }; }
  }
  calm() { this.threat = null; this.resume(); }
  // a bystander at a safe distance gets a phone out and films what's going on
  beginFilm(x, z) {
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    this.pose = null; this.idleStyle = undefined; this.go = null;
    this.state = 'film'; this.timer = rand(7, 15); this.filmAt = { x, z };
  }
  leaveScene() { const sc = this.scene; this.scene = null; if (sc && sc.onLeave) sc.onLeave(this); }

  onShot(by) {
    if (this.dead) return;
    if (this.state === 'clerk') { this.human.action('handsup', 6); return; }
    if (this.state === 'car' || this.state === 'riding') return;
    this.leaveScene();
    if (this.tough && by === G.player && this.state !== 'fight' && Math.random() < 0.6) { this.pose = null; this.state = 'fight'; this.timer = 20; return; }
    this.flee(by ? by.pos.x : this.pos.x, by ? by.pos.z : this.pos.z, rand(8, 14));
  }

  groupMates() { return this.group && this.group.members ? this.group.members.filter((m) => m !== this && !m.dead) : []; }

  // squares up to the player
  startFight(by, ally = false) {
    if (this.dead || this.state === 'car' || this.state === 'riding') return;
    this.leaveScene();
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    this.pose = null; this.idleStyle = undefined; this.faceH = undefined;
    this.state = 'fight';
    this.timer = rand(16, 26);
    this.koDecided = false;
    if (G.audio && G.audio.vocal && Math.random() < 0.6) G.audio.vocal('effort', this.human.gender === 'f', this.pos.x, this.pos.y + 1.6, this.pos.z);
    this.say(ally ? 'fightTaunt' : 'fightBack', { priority: 2, range: 40, cooldown: 2500 });
  }

  // hit with a fist by the player: decide by temperament, friends join in or run, onlookers react
  onPunched(by) {
    if (this.dead || this.state === 'car' || this.state === 'riding' || this.state === 'jacked') return;
    if (this.state === 'clerk') { this.human.action('handsup', 4); return; }
    if (G.audio && G.audio.vocal) G.audio.vocal('pain', this.human.gender === 'f', this.pos.x, this.pos.y + 1.6, this.pos.z);
    if (this.state === 'fight') { this.timer = Math.max(this.timer, 14); return; }
    const P = G.player;
    const armed = P.weapon && !P.weapon.melee;
    const female = this.human.gender === 'f';
    const mates = this.groupMates();
    let fight = this.tough ? 0.92 : this.timid ? 0.1 : female ? 0.32 : 0.62;
    if (mates.length) fight += 0.15;
    if (armed) fight *= 0.25;
    if (this.health < this.maxHealth * 0.4) fight *= 0.4;
    const fights = Math.random() < fight;
    if (fights) this.startFight(by);
    else this.flee(by.pos.x, by.pos.z, rand(8, 13));
    for (const f of mates) {
      if (f.isDown || f.state === 'fight' || f.state === 'car' || f.state === 'riding') continue;
      const fem = f.human.gender === 'f';
      const join = fights ? (f.tough ? 0.95 : f.timid ? 0.15 : fem ? 0.38 : 0.72) * (armed ? 0.3 : 1) : 0.08;
      if (Math.random() < join) setTimeout(() => { if (!f.dead && !f.isDown) f.startFight(by, true); }, rand(150, 800));
      else f.flee(by.pos.x, by.pos.z, rand(7, 12));
    }
    // bystanders: a few run, a few stop and watch / film the fight
    if (G.peds) {
      for (const o of G.peds.list) {
        if (o === this || o.dead || o.isDown || o.keep || o.isCop || mates.includes(o)) continue;
        if (o.state !== 'walk' && o.state !== 'idle' && o.state !== 'sit') continue;
        const d = Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z);
        if (d > 13) continue;
        const r = Math.random();
        if (r < 0.22 || o.timid && r < 0.5) o.flee(this.pos.x, this.pos.z, rand(5, 9));
        else if (fights && r < 0.6) {
          o.state = 'idle'; o.timer = rand(6, 11);
          o.faceH = Math.atan2(this.pos.x - o.pos.x, this.pos.z - o.pos.z);
          o.pose = Math.random() < 0.45 ? 'film' : null;
          if (Math.random() < 0.3) o.say('crowdCheer', { priority: 1, range: 30, cooldown: 6000 });
        }
      }
    }
  }

  flee(x, z, t = 10) {
    if (this.state === 'clerk') { this.human.action('handsup', 4); return; }
    if (this.dead || this.state === 'fight' || this.state === 'car' || this.state === 'riding') return;
    this.leaveScene();
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    this.pose = null; this.idleStyle = undefined; this.faceH = undefined;
    this.state = Math.random() < 0.22 && this.state !== 'flee' ? 'cower' : 'flee';
    this.timer = this.state === 'cower' ? rand(2.5, 5) : t;
    this.threat = { x, z };
  }

  makeLoot() {
    const v = this.human.variant || {};
    let cash = Math.random() < 0.15 ? 0 : Math.round(rand(4, 95));
    if (v.top === 'suit') cash = Math.round(rand(60, 420));
    if (Math.random() < 0.012) cash += Math.round(rand(800, 2400));
    if (this.stolen) cash += this.stolen;
    const items = [];
    if (this.isSoldier) items.push({ ammo: 'rifle', n: randInt(30, 60) });
    else if (this.isCop) items.push({ ammo: 'pistol', n: randInt(12, 30) });
    else if (Math.random() < 0.08) items.push({ ammo: 'pistol', n: randInt(6, 17) });
    if (Math.random() < 0.15) items.push({ heal: randInt(10, 25) });
    if (Math.random() < 0.06) items.push({ ticket: true });
    this.loot = { cash, items, looted: false };
  }

  die(by) {
    super.die(by);
    this.leaveScene();
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    this.pose = null;
    this.state = 'dead';
    this.timer = 45;
    this.makeLoot();
    if (by === G.player || by === 'player') {
      G.player.stats.kills++;
      if (G.police && !this.noCrime) G.police.crime(this.isSoldier ? 'killcop' : this.isCop ? 'killcop' : 'kill', this.pos.x, this.pos.z);
    }
  }

  // ---------------- staring ----------------
  onStared() {
    const t = this.stareT;
    if (this.stareCd > 0) return;
    if (this.stareStage === 0) {
      if (t > 1.3) { this.beginStare(); this.say('stareNotice', { priority: 2, range: 26, cooldown: 2500 }); }
    } else if (this.stareStage === 1 && t > 3.8) {
      this.stareStage = 2;
      this.say('stareAngry', { priority: 2, range: 26, cooldown: 2500 });
    } else if (this.stareStage === 2 && t > 6.4) {
      this.stareStage = 3;
      if (this.tough || (!this.timid && Math.random() < 0.3)) { this.fighty = true; this.say('stareThreat', { priority: 2, range: 26, cooldown: 2500 }); }
      else { this.say('stareScared', { priority: 2, range: 26, cooldown: 2500 }); this.endStare(true); }
    } else if (this.stareStage === 3 && t > 8.8 && this.fighty) {
      this.say('stareFight', { priority: 3, range: 30, cooldown: 2500 });
      this.stareStage = 0; this.stareT = 0; this.stareCd = 30; this.fighty = false;
      if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
      this.pose = null; this.idleStyle = undefined;
      this.state = 'fight'; this.timer = 25;
    }
  }
  beginStare() {
    this.stareStage = 1;
    if (this.state === 'sit') return; // stays on the bench, just turns the head
    this.state = 'stare';
    this.pose = null; this.idleStyle = undefined;
  }
  endStare(scared = false) {
    const stage = this.stareStage;
    this.stareStage = 0; this.stareT = 0; this.stareCd = 14; this.fighty = false;
    if (scared) {
      this.resume();
      this.walkSpeed = this.baseSpeed * 1.4;
      setTimeout(() => { this.walkSpeed = this.baseSpeed; }, 9000);
      return;
    }
    if (stage >= 2) this.say('stareLeave', { priority: 1, range: 22, cooldown: 2500 });
    if (this.state === 'stare') this.resume();
  }

  // ---------------- walking helpers ----------------
  startCross() {
    const b = this.block;
    if (!b) return false;
    const x = this.pos.x, z = this.pos.z;
    const [ax, az] = ringPoint(b.cx, b.cz, this.R, this.s + this.dir * 2);
    let dx = Math.sign(Math.round(ax - x)), dz = Math.sign(Math.round(az - z));
    if (Math.abs(ax - x) > Math.abs(az - z)) dz = 0; else dx = 0;
    if (!dx && !dz) return false;
    const span = CELL - 2 * this.R;
    const tx = x + dx * span, tz = z + dz * span;
    const nb = blockAt(G.world.blocks, tx + dx * 3, tz + dz * 3);
    if (!nb) return false;
    const curb = 42 - this.R - 0.4;
    const c = { tx, tz, nb, wx: x + dx * curb, wz: z + dz * curb };
    if (dz) { c.axis = 0; c.i = Math.round(x / CELL); c.j = Math.round((z + tz) / 2 / CELL); }
    else { c.axis = 1; c.i = Math.round((x + tx) / 2 / CELL); c.j = Math.round(z / CELL); }
    this.cross = c;
    this.state = 'wait';
    this.timer = rand(18, 36); // patience before jaywalking
    if (Math.random() < 0.25 && !this.group) this.idleStyle = 1;
    return true;
  }
  roadClear(c) {
    for (const v of G.vehicles) if (v.speed > 2.5 && (v.x - c.wx) ** 2 + (v.z - c.wz) ** 2 < 26 * 26) return false;
    return true;
  }
  inwardHeading() {
    const b = this.block;
    if (!b) return this.heading;
    const lx = this.pos.x - b.cx, lz = this.pos.z - b.cz;
    return Math.abs(lx) > Math.abs(lz) ? Math.atan2(-Math.sign(lx), 0) : Math.atan2(0, -Math.sign(lz));
  }
  startActivity() {
    if (this.leader || this.jogger) return;
    const r = Math.random();
    if (r < 0.32 && G.world.props && G.world.props.nearBench) {
      const sp = G.world.props.nearBench(this.pos.x, this.pos.z, 16);
      if (sp) { this.seatAt(sp); return; }
    }
    const inward = this.inwardHeading();
    this.state = 'idle';
    if (r < 0.56) { this.timer = rand(4, 9); this.faceH = inward; this.idleStyle = Math.random() < 0.5 ? 4 : 2; }
    else if (r < 0.76) { this.timer = rand(6, 14); this.idleStyle = 1; this.faceH = this.heading + rand(-0.8, 0.8); }
    else if (r < 0.9) { this.timer = rand(7, 13); this.pose = Math.random() < 0.5 ? 'smoke' : 'drink'; this.faceH = inward + Math.PI; }
    else { this.timer = rand(3, 6); this.idleStyle = 4; }
  }
  seatAt(spot) {
    spot.taken = this;
    const fx = Math.sin(spot.h), fz = Math.cos(spot.h);
    this.go = { x: spot.x + fx * 0.06, z: spot.z + fz * 0.06, then: 'sit', spot, near: 1.1 };
    this.state = 'goto';
    this.timer = 0;
  }
  goTo(x, z, opts = {}) { this.go = { x, z, ...opts }; this.state = 'goto'; this.timer = 0; }
  arrive() {
    const g = this.go;
    this.go = null;
    if (!g) { this.resume(); return; }
    if (g.then === 'sit') { this.seat = { x: g.x, z: g.z, h: g.spot.h, spot: g.spot }; this.state = 'sit'; this.timer = rand(14, 36); return; }
    if (g.then === 'vanish') { this.vanish = true; return; }
    if (g.cb) { g.cb(this); return; }
    this.resume();
  }

  // the player's punch is on its way (lands in hitIn s): squared up in a fight, they may read it - the guard comes
  // up in time, or they slip it. A jab is the hardest to see coming; a tough guy reads more of them
  onIncoming(by, hitIn, kind) {
    if (this.state !== 'fight' || this.isDown || this.getup || this.dodgeK || this.human.s.punch >= 0) return;
    if (kind === 'grab') {
      // hands going for the collar go round a guard: slip them or be caught (not while reeling or grabbing)
      if (!(this.staggerT > 0) && !this.grab && Math.random() < 0.16 * (this.tough ? 1.4 : 1)) {
        this.blockT = 0; this.dodgeK = pick(['slipL', 'slipR', 'sway']); this.dodgeT = 0; this.dodgeMv = 0;
        this.dodgeDur = this.human.dodge(this.dodgeK);
      }
      return;
    }
    if (this.blockT > 0) { this.blockT = Math.max(this.blockT, 0.35); return; } // (already covered up)
    const sk = this.tough ? 1.4 : 1, r = Math.random();
    // still reeling from the last one: no reading this one - but after two in a row they cover up
    if (this.staggerT > 0) {
      if (this.flurryN >= 2 && G.time - this.flurryT < 1.6 && r < 0.45 * sk) { this.staggerT = 0; this.blockT = rand(0.6, 0.9); this.flurryN = 0; }
      return;
    }
    const pDodge = hitIn > 0.12 ? 0.13 * sk : 0, pBlock = (kind === 'jab' ? 0.2 : 0.32) * sk;
    if (r < pDodge) {
      this.dodgeK = pick(['slipL', 'slipR', 'sway']); this.dodgeT = 0; this.dodgeMv = 0;
      this.dodgeDur = this.human.dodge(this.dodgeK);
    } else if (r < pDodge + pBlock) this.blockT = rand(0.55, 0.85);
  }
  // (rocked by a punch: counts the blows landing one after another)
  stagger(kind, fx, fz) {
    this.flurryN = (G.time - (this.flurryT ?? -9) < 1.6 ? this.flurryN : 0) + 1; this.flurryT = G.time;
    super.stagger(kind, fx, fz);
  }
  evading() { return !!this.dodgeK && this.dodgeT > 0.02 && this.dodgeT < 0.34; }
  blockingFrom(p) { return this.blockT > 0 && Math.abs(wrapAngle(Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.heading)) < 1.25; }
  // slipped one or took it on the arms: straight back in with a punch of their own
  onEvaded() { this.punchCd = Math.min(this.punchCd, rand(0.05, 0.2)); }
  onBlocked() { this.blockT = Math.max(this.blockT, 0.3); this.punchCd = Math.min(this.punchCd, rand(0.15, 0.4)); }

  // a punch on its way carries the puncher in to where it lands (as it does the player): the step closes the gap
  // as the fist arrives, instead of a blow thrown at the air from the circling distance
  lunge(dt, dx, dz, d, dvx, dvz, speed) {
    if (!(this.lungeT > 0)) return [dvx, dvz, speed];
    this.lungeT -= dt;
    const reach = (BLOW[this.human.s.punchKind] || BLOW.jab).reach;
    if (d <= reach + 0.02) return [dvx, dvz, speed];
    const v = Math.min(4.5, (d - reach) / Math.max(0.06, this.lungeT + dt));
    return [(dx / d) * v, (dz / d) * v, v];
  }

  // grappling: held (the hold carries the body; tearing free is in stepHeld), or holding / reaching (the knees and
  // the throw are npcHoldAI's). Returns the velocity to move at, or null when not grappling
  updateGrapple(dt) {
    if (this.tearT !== undefined) { this.tearT += dt; if (this.tearT >= GRAB.tear) this.tearT = undefined; }
    this.grabCd = Math.max(0, (this.grabCd || 0) - dt);
    if (this.heldBy && !this.isDown) return stepHeld(this, dt);
    if (this.grab) {
      stepGrab(this, dt);
      if (this.grab) { npcHoldAI(this); this.punchCd = Math.max(this.punchCd, 0.45); }
      else this.grabCd = Math.max(this.grabCd, rand(2.5, 4));
      return [0, 0];
    }
    return null;
  }

  // ---------------- AI ----------------
  updateAI(dt) {
    let dvx = 0, dvz = 0, speed = 0;
    const p = this.pos;
    this.punchCd = Math.max(0, this.punchCd - dt);
    this.stareCd = Math.max(0, this.stareCd - dt);
    this.blockT = Math.max(0, (this.blockT || 0) - dt);
    // a slip / sway under way: a short step goes with it (back for a sway, a little to the side for a slip)
    if (this.dodgeK) {
      this.dodgeT += dt;
      const k = smoothstep(0.03, 0.2, this.dodgeT), step = (k - this.dodgeMv) * (this.dodgeK === 'sway' ? 0.16 : 0.1);
      this.dodgeMv = k;
      if (step > 0) {
        const h = this.heading, s = this.dodgeK === 'slipL' ? 1 : -1;
        if (this.dodgeK === 'sway') this.moveSafe(-Math.sin(h) * step, -Math.cos(h) * step);
        else this.moveSafe(Math.cos(h) * step * s, -Math.sin(h) * step * s);
      }
      if (this.dodgeT >= this.dodgeDur) this.dodgeK = null;
    }
    if (this.hitAt && (this.hitAt.t -= dt) <= 0) {
      const w = this.hitAt.who;
      this.hitAt = null;
      const dd = w ? Math.hypot(w.pos.x - p.x, w.pos.z - p.z) : 99;
      if (w && !w.dead && !w.isDown && dd < 2.1) {
        const k = this.human.s.punchKind, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        const B = BLOW[k] || BLOW.jab, side = B.side, pow = B.pow * 0.9;
        if (w === G.player) {
          // the player slipped it (a counter is on), was out of reach, took it on the guard, or took it
          if (w.vehicle) { /* (got in a car meanwhile) */ }
          else if (w.evading && w.evading()) w.onEvade(this);
          else if (dd >= 1.8) { /* a miss */ }
          else if (w.blockingFrom && w.blockingFrom(p)) w.onBlock(this, B);
          else { w.damage(7, this, fx, fz); w.human.hitReact(side, pow); if (G.audio) G.audio.punch(w.pos.x, w.pos.z); if (G.cam) G.cam.shake(0.14); }
        } else if (dd < 1.8 && Math.random() < 0.72) {
          w.health = Math.max(1, w.health - rand(6, 11));
          w.human.hitReact(side, pow);
          w.stagger(k, fx, fz);
          if (G.audio) G.audio.punch(w.pos.x, w.pos.z);
          if (w.health < 45) {
            w.knock(Math.sin(this.heading) * 2.4, 1.6, Math.cos(this.heading) * 2.4, 0, this,
              { kind: Math.random() < 0.35 ? 'ko' : k === 'hook' ? 'spin' : 'hit', spin: k === 'hook' ? side * (2 + Math.random() * 1.5) : 0 });
            w.downT = rand(4.5, 6.5);
            if (this.scene && this.scene.onKO) this.scene.onKO(w, this);
          }
        }
      }
    }
    switch (this.state) {
      case 'walk': {
        if (!this.block) { const b = blockAt(G.world.blocks, p.x, p.z); if (!b) break; this.setBlock(b); }
        if (this.timer > 0) { this.timer -= dt; break; }
        const sp = this.walkSpeed;
        this.s += this.dir * sp * dt;
        this.walked += sp * dt;
        const [tx, tz] = ringPoint(this.block.cx, this.block.cz, this.R, this.s + this.dir * 2.4);
        let dx = tx - p.x, dz = tz - p.z;
        const d = Math.hypot(dx, dz) || 1;
        speed = sp * (d > 4 ? 1.12 : 1);
        dx /= d; dz /= d;
        if (this.drunk) {
          const w = Math.sin(this.age * 1.3 + this.uid) * 0.55, c = Math.cos(w), s = Math.sin(w);
          const nx = dx * c - dz * s; dz = dx * s + dz * c; dx = nx;
        }
        dvx = dx * speed + this.avx; dvz = dz * speed + this.avz;
        const R = this.R, P2 = 2 * R, seg = ((this.s % P2) + P2) % P2;
        if ((seg < 0.4 || seg > P2 - 0.4) && !this.cornerLock) {
          this.cornerLock = true;
          const r = Math.random();
          if (r < (this.jogger ? 0.5 : 0.36)) this.startCross();
          else if (r < 0.41 && !this.group && !this.jogger) { this.setDir(-this.dir); this.setBlock(this.block); }
        } else if (seg > 1.2 && seg < P2 - 1.2) this.cornerLock = false;
        if (this.walked > this.nextAct && seg > 6 && seg < P2 - 6) { this.walked = 0; this.nextAct = rand(30, 85); this.startActivity(); }
        break;
      }
      case 'wait': {
        const c = this.cross;
        if (!c) { this.resume(); break; }
        const dx = c.wx - p.x, dz = c.wz - p.z, d = Math.hypot(dx, dz);
        if (d > 0.35) { speed = Math.min(this.walkSpeed, 0.5 + d); dvx = (dx / d) * speed + this.avx; dvz = (dz / d) * speed + this.avz; this.faceH = undefined; }
        else this.faceH = Math.atan2(c.tx - p.x, c.tz - p.z);
        this.timer -= dt;
        const left = redLeft(c.i, c.j, c.axis, G.simTime);
        if ((left > 8.5 && d < 1.5) || (this.timer <= 0 && this.roadClear(c)) || (this.jogger && left > 4)) {
          this.state = 'cross'; this.idleStyle = undefined; this.faceH = undefined;
        }
        break;
      }
      case 'cross': {
        const c = this.cross;
        if (!c) { this.resume(); break; }
        const dx = c.tx - p.x, dz = c.tz - p.z, d = Math.hypot(dx, dz);
        speed = this.jogger ? this.walkSpeed : 1.45 + (this.walkSpeed - 1.1) * 0.5;
        dvx = (dx / (d || 1)) * speed + this.avx * 0.5; dvz = (dz / (d || 1)) * speed + this.avz * 0.5;
        if (d < 0.6) { this.state = 'walk'; this.setBlock(c.nb); this.cornerLock = true; this.cross = null; }
        break;
      }
      case 'idle': {
        this.timer -= dt;
        if (this.timer <= 0) { this.pose = null; this.idleStyle = undefined; this.faceH = undefined; this.state = 'walk'; if (this.block) this.setBlock(this.block); }
        break;
      }
      case 'goto': {
        const g = this.go;
        if (!g) { this.resume(); break; }
        const dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz);
        if (d > 0.3) { speed = Math.min(g.speed || this.walkSpeed, 0.45 + d * 1.6); dvx = (dx / d) * speed + this.avx * 0.6; dvz = (dz / d) * speed + this.avz * 0.6; }
        this.timer += dt;
        if (d < (g.near ? 0.35 : 0.45) || this.timer > 30) this.arrive();
        break;
      }
      case 'sit': {
        const g = this.seat;
        if (!g) { this.resume(); break; }
        p.x += (g.x - p.x) * Math.min(1, dt * 6); p.z += (g.z - p.z) * Math.min(1, dt * 6);
        this.faceH = g.h;
        this.timer -= dt;
        if (this.timer <= 0 && this.stareStage === 0) this.resume();
        break;
      }
      case 'follow': {
        const L = this.leader;
        if (!L || L.dead || L.isDown || !G.chars.includes(L)) { this.leader = null; this.resume(); break; }
        if (L.state === 'flee' || L.state === 'cower') { this.flee(L.threat ? L.threat.x : p.x, L.threat ? L.threat.z : p.z, rand(6, 10)); break; }
        if (L.state === 'fight') { this.faceH = Math.atan2(L.pos.x - p.x, L.pos.z - p.z); break; }
        const fx = Math.sin(L.heading), fz = Math.cos(L.heading), rx = -fz, rz = fx;
        const moving = L.speedNow > 0.35;
        let tx, tz;
        if (moving) {
          const side = this.slot === 1 ? 1 : this.slot === 2 ? -1 : 0, back = this.slot >= 3 ? 0.95 : 0;
          tx = L.pos.x + rx * side * 0.8 - fx * back; tz = L.pos.z + rz * side * 0.8 - fz * back;
        } else {
          const hh = L.heading + (this.slot === 1 ? -1.2 : this.slot === 2 ? 1.2 : Math.PI);
          tx = L.pos.x + Math.sin(hh) * 1.05; tz = L.pos.z + Math.cos(hh) * 1.05;
        }
        const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
        let vx = L.vel.x + dx * 2.2, vz = L.vel.z + dz * 2.2;
        const vm = Math.hypot(vx, vz), cap = Math.max(2.4, Math.hypot(L.vel.x, L.vel.z) * 1.6);
        if (vm > cap) { vx *= cap / vm; vz *= cap / vm; }
        if (!moving && d < 0.15) { vx = 0; vz = 0; }
        dvx = vx; dvz = vz; speed = Math.hypot(vx, vz);
        this.faceH = !moving && d < 0.45 ? Math.atan2(L.pos.x - p.x, L.pos.z - p.z) : undefined;
        break;
      }
      case 'film': {
        const t = this.filmAt || { x: p.x + 1, z: p.z };
        this.faceH = Math.atan2(t.x - p.x, t.z - p.z);
        this.timer -= dt;
        // the player walking right up makes them back off; otherwise they film until bored
        const P = G.player, pd = Math.hypot(P.pos.x - p.x, P.pos.z - p.z);
        if (pd < 4 && !P.vehicle) { this.flee(P.pos.x, P.pos.z, rand(5, 8)); break; }
        if (this.timer <= 0) this.resume();
        break;
      }
      case 'chat': {
        // talking with the player (npcchat.js): stand still, face them
        const P = G.player;
        this.faceH = Math.atan2(P.pos.x - p.x, P.pos.z - p.z);
        if (!this.chatting) this.resume();
        break;
      }
      case 'stare': {
        const P = G.player;
        const dx = P.pos.x - p.x, dz = P.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
        this.faceH = Math.atan2(dx, dz);
        if (this.stareStage >= 3 && this.fighty && d > 1.8) { speed = 1.5; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
        if (this.stareCalm > 2.6 || d > 17 || P.vehicle || P.isDown) this.endStare(false);
        break;
      }
      case 'flee': {
        this.timer -= dt;
        const t = this.threat || { x: p.x - 1, z: p.z };
        let dx = p.x - t.x, dz = p.z - t.z;
        const d = Math.hypot(dx, dz) || 1;
        dx /= d; dz /= d;
        const wob = Math.sin(this.age * 1.7 + this.uid) * 0.35;
        const c = Math.cos(wob), s = Math.sin(wob);
        speed = (this.timer > 4 ? 3.9 : 3.2) + this.baseSpeed * 0.8;   // a real run, not a sprint the whole way
        dvx = (dx * c - dz * s) * speed; dvz = (dx * s + dz * c) * speed;
        if (this.speedNow < 1 && this.age % 1 < dt) this.threat = { x: p.x + rand(-5, 5), z: p.z + rand(-5, 5) };
        if (this.timer <= 0) this.calm();
        break;
      }
      case 'clerk': {
        const h = this.home;
        if (h) {
          const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
          if (d > 0.45) { speed = 1.4; dvx = (dx / d) * speed; dvz = (dz / d) * speed; this.faceH = undefined; }
          else if (!this.robbing) this.faceH = h.heading;
        }
        break;
      }
      case 'cower':
        this.timer -= dt;
        if (this.timer <= 0) { this.state = 'flee'; this.timer = rand(6, 10); }
        break;
      case 'fight': {
        this.timer -= dt;
        const pl = G.player;
        const dx = pl.pos.x - p.x, dz = pl.pos.z - p.z;
        const d = Math.hypot(dx, dz) || 0.001;
        this.pose = d < 4 ? 'guard' : null;
        if (pl.vehicle || pl.dead || d > 30 || this.timer <= 0) { this.calm(); break; }
        // a gun changes most minds; a beating too
        if (pl.aiming && pl.weapon && !pl.weapon.melee && d < 25 && !this.tough && Math.random() < dt * 1.6) { this.state = 'walk'; this.flee(pl.pos.x, pl.pos.z, rand(8, 12)); break; }
        if (this.health < this.maxHealth * 0.3 && Math.random() < dt * (this.tough ? 0.15 : 0.7)) { this.state = 'walk'; this.flee(pl.pos.x, pl.pos.z, rand(8, 12)); break; }
        if (d > 1.2) { speed = d < 3.2 ? 2.0 : 3.4; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
        else {
          const s = Math.sin(this.age * 1.7 + this.uid) * 1.0;   // circle the opponent
          dvx = (-dz / d) * s; dvz = (dx / d) * s; speed = Math.abs(s);
          if (d < 0.8) { dvx -= (dx / d) * 1.3; dvz -= (dz / d) * 1.3; }
        }
        this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 10, dt);
        // (slipping: the dodge carries the body; covered up: a slow shuffle)
        if (this.dodgeK) { dvx = 0; dvz = 0; speed = 0; }
        else if (this.blockT > 0) { dvx *= 0.4; dvz *= 0.4; speed *= 0.4; }
        if (d < 1.25 && !this.dodgeK && !(this.blockT > 0) && !this.hitAt && this.human.s.punch < 0 && !(this.grabCd > 0) && !pl.grab && grabbable(pl)
          && Math.random() < (pl.blocking ? 1.3 : 0.12) * (this.tough ? 1.5 : 1) * dt) {
          startGrab(this, pl); this.grabCd = rand(3, 5);
          break;
        }
        if (d < 1.32 && this.punchCd <= 0 && !this.dodgeK) { // (in close: the step-in covers the rest)
          this.punchCd = rand(0.75, 1.35);
          const ht = this.human.punch();
          if (ht >= 0) { this.hitAt = { t: ht, who: pl }; this.lungeT = ht; this.blockT = 0; }
          if (G.audio && G.audio.vocal && Math.random() < 0.35) G.audio.vocal('effort', this.human.gender === 'f', p.x, p.y + 1.6, p.z);
          if (Math.random() < 0.22) this.say('fightTaunt', { priority: 2, cooldown: 6000 });
        }
        [dvx, dvz, speed] = this.lunge(dt, dx, dz, d, dvx, dvz, speed);
        break;
      }
      case 'argue': {
        const f = this.foe;
        if (!f || !G.chars.includes(f) || f.dead) { this.resume(); break; }
        const dx = f.pos.x - p.x, dz = f.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
        this.faceH = Math.atan2(dx, dz);
        if (d > 1.75) { speed = 1.3; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
        else if (d < 1.2) { speed = 0.7; dvx = (-dx / d) * speed; dvz = (-dz / d) * speed; }
        break;
      }
      case 'brawl': {
        const f = this.foe;
        if (!f || f.dead || !G.chars.includes(f)) { this.resume(); break; }
        const dx = f.pos.x - p.x, dz = f.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
        this.faceH = Math.atan2(dx, dz);
        this.pose = 'guard';
        if (f.isDown) break;
        if (d > 1.05) { speed = 2.2; dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
        else if (d < 0.72) { speed = 1.1; dvx = (-dx / d) * speed; dvz = (-dz / d) * speed; }
        else { const s = Math.sin(this.age * 1.3 + this.uid) * 0.9; dvx = (-dz / d) * s; dvz = (dx / d) * s; }
        if (d < 1.35 && this.punchCd <= 0) {
          this.punchCd = rand(0.75, 1.6);
          const ht = this.human.punch();
          if (ht >= 0) { this.hitAt = { t: ht, who: f }; this.lungeT = ht; }
        }
        [dvx, dvz, speed] = this.lunge(dt, dx, dz, d, dvx, dvz, speed);
        break;
      }
      case 'crowd': {
        const c = this.spot;
        if (!c) { this.resume(); break; }
        const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
        if (d > 0.4) { speed = Math.min(2.4, 0.5 + d); dvx = (dx / d) * speed + this.avx * 0.5; dvz = (dz / d) * speed + this.avz * 0.5; this.faceH = undefined; }
        else this.faceH = Math.atan2(c.cx - p.x, c.cz - p.z);
        break;
      }
      case 'patron': {
        const h = this.home;
        if (h && !h.sit) {
          const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
          if (d > 0.3) { speed = Math.min(1.3, 0.4 + d); dvx = (dx / d) * speed; dvz = (dz / d) * speed; this.faceH = undefined; }
          else this.faceH = h.heading;
        } else if (h) this.faceH = h.heading;
        break;
      }
      case 'vendor':
      case 'hail':
      case 'script': {
        const g = this.go;
        if (g) {
          const dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz);
          if (d > 0.3) { speed = Math.min(g.speed || 1.4, 0.4 + d * 2); dvx = (dx / d) * speed; dvz = (dz / d) * speed; }
        }
        break;
      }
    }
    return [dvx, dvz, speed];
  }

  updateJacked(dt) {
    const J = this.jack, v = J.v;
    J.t += dt;
    if (!v || v.removed) { this.state = 'flee'; this.timer = 6; this.jack = null; return; }
    // (in step with the player's yank: grabbed 0-0.3 s, hauled out 0.3-0.72 s, flung 0.72-0.95 s)
    const st = v.seat;
    const seat = G.player.carPoint(v, st.x, st.y - 0.5, st.z);
    const sx = seat.x, sy = seat.y, sz = seat.z;
    // (out of the door's side: the bus's is its front door, on the right)
    const sd = v.doorPoint && v.doorPoint.x < 0 ? -1 : 1, dz0 = sd < 0 ? v.doorPoint.z : st.z;
    const [ox, oz] = v.local(sd * (v.halfW + 0.45), dz0 - 0.2);   // just outside the door, on their feet
    const [fx, fz] = v.local(sd * (v.halfW + 1.3), dz0 - 0.95);   // where the fling carries them
    const t = J.t;
    const out = smoothstep(0.3, 0.72, t), thrown = smoothstep(0.72, 0.95, t);
    // out of the seat across the sill, hunched (only standing up as they clear the door: the sit pose lets go at
    // 0.52 s), then carried on by the fling
    const gy = groundHeight(ox, oz);
    this.pos.set(sx + (ox - sx) * out + (fx - ox) * thrown, sy + (gy - sy) * out + (groundHeight(fx, fz) - gy) * thrown,
      sz + (oz - sz) * out + (fz - oz) * thrown);
    // from facing the windscreen, round to face the one dragging them out; the fling spins them on toward the rear
    const outH = sd > 0 ? Math.atan2(Math.cos(v.heading), -Math.sin(v.heading)) : Math.atan2(-Math.cos(v.heading), Math.sin(v.heading));
    this.heading = v.heading + wrapAngle(outH - v.heading) * out + 0.8 * thrown;
    this.human.animate(dt, { speed: 0, grounded: true, sit: t < 0.52 });
    this.syncMesh();
    if (t >= 0.92) {
      const ax = fx - ox, az = fz - oz, al = Math.hypot(ax, az) || 1;
      this.jack = null;
      v.jackHide = false;
      this.state = this.tough ? 'fight' : 'flee';
      this.timer = this.tough ? 15 : rand(8, 14);
      this.threat = { x: v.x, z: v.z };
      // let go mid-swing: they stumble on and go down (no superhuman throw)
      this.knock((ax / al) * 2.6, 1.0, (az / al) * 2.6, 6, G.player);
      if (this.say) this.say(this.isCop ? 'copFreeze' : 'jacked', { priority: 3, range: 55, cooldown: 3000 });
      if (this.tough) this.pendingLine = 'fightBack';
    }
  }

  // ---------------- getting in / out of cars ----------------
  // side 'L' = driver door (local +X), 'R' = passenger door. mode 'enter' | 'exit'.
  startCar(v, side, mode, after = null, opts = {}) {
    this.leaveScene();
    if (this.seat) { this.seat.spot.taken = null; this.seat = null; }
    this.cs = { v, side, mode, stage: mode === 'enter' ? 'walk' : 'open', t: 0, after, ...opts };
    this.state = 'car';
    this.pose = null; this.idleStyle = undefined; this.faceH = undefined;
    if (mode === 'exit') { this.pos.copy(this.seatPos(v, side)); this.heading = v.heading; this.setDoor(v, side, 1); if (G.audio) G.audio.door(v.x, v.z); }
  }
  seatPos(v, side) {
    const st = v.seat;
    return G.player.carPoint(v, side === 'L' ? st.x : -st.x, st.y - 0.5, st.z).clone();
  }
  setDoor(v, side, val) { if (side === 'L') v.doorTarget = val; else v.doorRTarget = val; }
  updateCar(dt) {
    const q = this.cs, v = q && q.v;
    if (!v || v.removed || v.destroyed || this.dead) { this.cs = null; this.state = 'flee'; this.timer = 5; this.threat = { x: this.pos.x - 1, z: this.pos.z }; return; }
    q.t += dt;
    const sg = q.side === 'L' ? 1 : -1, dp = v.doorPoint;
    const [dx, dz] = v.local(sg * dp.x, dp.z);
    const face = sg > 0 ? Math.atan2(-Math.cos(v.heading), Math.sin(v.heading)) : Math.atan2(Math.cos(v.heading), -Math.sin(v.heading));
    let anim = { speed: 0, grounded: true };
    switch (q.stage) {
      case 'walk': {
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        const rx0 = this.pos.x - v.x, rz0 = this.pos.z - v.z;
        const lx = (rx0 * fz - rz0 * fx) * sg, lz = rx0 * fx + rz0 * fz;
        let tx = dx, tz = dz;
        if (lx < v.halfW + 0.25) {
          const s2 = lz >= dp.z ? 1 : -1;
          const [cx, cz] = v.local(sg * (v.halfW + 0.95), s2 * (v.halfL + 0.85));
          if (lx < v.halfW - 0.2 || Math.abs(lz) < v.halfL + 0.4) { tx = cx; tz = cz; }
        }
        const ex = tx - this.pos.x, ez = tz - this.pos.z, d = Math.max(1e-3, Math.hypot(ex, ez));
        if (Math.hypot(dx - this.pos.x, dz - this.pos.z) < 0.32 || q.t > 10) {
          q.stage = 'open'; q.t = 0;
          this.human.action('reach', 0.5);
          this.setDoor(v, q.side, 1);
          if (G.audio) G.audio.door(v.x, v.z);
          break;
        }
        const sp = Math.min(q.fast ? 4.6 : 1.7, 0.6 + d * 2);
        this.physics(dt, (ex / d) * sp, (ez / d) * sp, 10);
        if (this.speedNow > 0.2) this.heading = dampAngle(this.heading, Math.atan2(this.vel.x, this.vel.z), 7, dt);
        anim = { speed: this.speedNow, grounded: true };
        break;
      }
      case 'open':
        if (q.mode === 'enter') {
          this.pos.set(dx, groundHeight(dx, dz), dz);
          this.heading = dampAngle(this.heading, face, 12, dt);
          if (q.t > 0.45) { q.stage = 'in'; q.t = 0; this.human.action('enter', 0.8); }
        } else {
          this.pos.copy(this.seatPos(v, q.side)); this.heading = v.heading;
          anim.sit = true;
          if (q.t > 0.45) { q.stage = 'out'; q.t = 0; }
        }
        break;
      case 'in': {
        const k = Math.min(1, q.t / 0.8), e = k * k * (3 - 2 * k);
        const s = this.seatPos(v, q.side), gy = groundHeight(dx, dz);
        this.pos.set(dx + (s.x - dx) * e, gy + (s.y - gy) * e, dz + (s.z - dz) * e);
        this.heading = dampAngle(this.heading, k < 0.35 ? face : v.heading, 9, dt);
        anim.sit = k > 0.4;
        if (k >= 1) { q.stage = 'close'; q.t = 0; }
        break;
      }
      case 'out': {
        const k = Math.min(1, q.t / 0.7), e = k * k * (3 - 2 * k);
        const s = this.seatPos(v, q.side), gy = groundHeight(dx, dz);
        this.pos.set(s.x + (dx - s.x) * e, s.y + (gy - s.y) * e, s.z + (dz - s.z) * e);
        this.heading = dampAngle(this.heading, k < 0.5 ? v.heading : face + Math.PI, 8, dt);
        anim.sit = k < 0.45;
        if (k >= 1) { q.stage = 'close'; q.t = 0; }
        break;
      }
      case 'close':
        if (q.mode === 'enter') { this.pos.copy(this.seatPos(v, q.side)); this.heading = v.heading; anim.sit = true; }
        if (q.t > 0.25 && !q.closed) {
          q.closed = true;
          if (!q.leaveOpen) { this.setDoor(v, q.side, 0); setTimeout(() => { if (G.audio && !v.removed) G.audio.door(v.x, v.z); }, 200); }
        }
        if (q.t > 0.55) {
          this.cs = null;
          if (q.mode === 'enter') { this.state = 'riding'; this.ride = { v, side: q.side, driver: q.side === 'L' }; } else this.resume();
          if (q.after) q.after(this);
        }
        break;
    }
    this.vel.set(0, 0, 0);
    if (q.stage !== 'walk') this.speedNow = 0;
    this.human.animate(dt, anim);
    this.syncMesh();
    this.human.root.visible = !this.hidden;
  }
  updateRiding(dt) {
    const r = this.ride, v = r && r.v;
    if (!v || v.removed) { this.ride = null; this.removeMe = true; return; }
    this.pos.copy(this.seatPos(v, r.side));
    this.heading = v.heading;
    this.vel.set(0, 0, 0); this.speedNow = 0;
    const cam = G.camera.position;
    const d2 = (this.pos.x - cam.x) ** 2 + (this.pos.z - cam.z) ** 2;
    this.visible = d2 < 110 * 110;
    if (this.visible) this.human.animate(dt, { speed: 0, grounded: true, sit: true, bench: !r.driver, steer: r.driver ? (v.steer || 0) * 2 : 0 });
    this.syncMesh();
    this.human.root.visible = this.visible && !this.hidden;
  }

  update(dt) {
    this.age += dt;
    if (this.state === 'jacked' && this.jack) { this.updateJacked(dt); return; }
    if (this.state === 'car' && this.cs) { this.updateCar(dt); return; }
    if (this.state === 'riding') { this.updateRiding(dt); return; }
    const downNow = this.isDown;
    if (this.wasDown && !downNow && !this.dead) {
      if (this.pendingLine) { this.say(this.pendingLine, { priority: 2, range: 45 }); this.pendingLine = null; }
      if (this.scene && this.scene.onGetUp) this.scene.onGetUp(this);
    }
    this.wasDown = downNow;
    let dvx = 0, dvz = 0;
    const grap = this.updateGrapple(dt);
    if (grap) [dvx, dvz] = grap;
    else if (!this.isDown && !this.getup) [dvx, dvz] = this.updateAI(dt);
    else if (!this.dead && this.downT < 0.2 && !this.scene) {
      if (this.state === 'fight' && !this.koDecided) { this.koDecided = true; if (this.tough || Math.random() < 0.4) { this.timer = Math.max(this.timer, 10); } else { this.state = 'flee'; this.timer = rand(5, 9); this.threat = { x: G.player.pos.x, z: G.player.pos.z }; } }
      else if (this.state !== 'fight') { this.state = 'flee'; this.timer = rand(5, 9); if (!this.threat) this.threat = { x: G.player.pos.x, z: G.player.pos.z }; }
    }
    const seated = (this.state === 'sit' || (this.state === 'patron' && this.home && this.home.sit)) && !this.isDown;
    // (a runner is held on the treadmill's belt the same way: the machine's collision box would push them off it)
    const onBelt = this.state === 'patron' && this.home && this.home.run && !this.isDown;
    if (seated || onBelt) {
      if (this.state === 'patron') { this.pos.x = this.home.x; this.pos.z = this.home.z; this.heading = this.home.heading; }
      this.pos.y = groundHeight(this.pos.x, this.pos.z) + (onBelt ? 0.2 : 0);
      this.vel.set(0, 0, 0); this.speedNow = 0; this.grounded = true;
    } else if (grap) {
      // (held: straight to the hold point - walls still stop it; holding: standing to it)
      this.physics(dt, dvx, dvz, this.heldBy ? 1 / Math.max(dt, 1e-3) : 14);
    } else if (this.staggerT > 0 && !this.isDown) {
      // rocked by a punch: the blow's momentum dies away over a step or two before the AI drives again
      this.staggerT -= dt;
      const f = Math.exp(-6.5 * dt);
      this.physics(dt, this.vel.x * f, this.vel.z * f, 1 / Math.max(dt, 1e-3));
    } else {
      const lunging = this.lungeT > 0 && (this.state === 'fight' || this.state === 'brawl');
      this.physics(dt, dvx, dvz, this.isDown ? 0 : lunging ? 18 : (this.state === 'flee' || this.state === 'fight' ? 9 : 6));
    }
    if (!grap && !this.isDown && !this.getup && this.state !== 'fight' && !(this.staggerT > 0)) {
      if (this.speedNow > 0.25 && this.state !== 'brawl') this.heading = dampAngle(this.heading, Math.atan2(this.vel.x, this.vel.z), this.state === 'flee' ? 9 : 5.5, dt);
      else if (this.faceH !== undefined) this.heading = dampAngle(this.heading, this.faceH, 6, dt);
    }
    const cam = G.camera.position;
    const d2 = (this.pos.x - cam.x) ** 2 + (this.pos.z - cam.z) ** 2;
    this.visible = d2 < 150 * 150;
    this.human.mesh.castShadow = d2 < 50 * 50;
    if (this.visible) {
      let look = 0;
      if (!this.isDown && this.state !== 'stare' && this.state !== 'fight' && this.state !== 'brawl') {
        const P = G.player;
        const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
        const dx = px - this.pos.x, dz = pz - this.pos.z;
        if (dx * dx + dz * dz < (P.vehicle ? 140 : 50)) { const a = wrapAngle(Math.atan2(dx, dz) - this.heading); if (Math.abs(a) < 1.8) look = clamp(a, -1.15, 1.15); }
      }
      // umbrellas: about two in three people put one up when it rains (walking, waiting, standing about outside);
      // folded away to run, fight, sit, phone or when inside a shop
      {
        if (this.umbSeed === undefined) this.umbSeed = Math.random();
        const rain = G.atmos && G.atmos.w ? G.atmos.w.rain || 0 : 0;
        const want = rain > 0.25 && this.umbSeed < 0.65 && !this.isCop && !this.dead && !this.isDown && !seated && !this.swimming
          && (WALKERS.has(this.state) || this.state === 'idle') && this.speedNow < 2.6 && this.idleStyle !== 1;
        this.human.umbrella = damp(this.human.umbrella || 0, want ? 1 : 0, want ? 2.5 : 6, dt);
        this.human.film = damp(this.human.film || 0, this.state === 'film' && !this.isDown ? 1 : 0, 5, dt);
      }
      this.animAcc += dt;
      if (!(d2 > 55 * 55 && ((this.uid + G.frame) & 1))) {
        const Pm = {
          speed: this.state === 'patron' && this.home && this.home.run ? 3.0 : this.speedNow, grounded: this.grounded, cower: this.state === 'cower' && !grap, down: this.isDown, swim: this.swimming,
          sprint: this.speedNow > 5, sit: seated, bench: true, chair: seated, pose: this.isDown || this.getup ? null : this.pose,
          look, idleStyle: this.idleStyle, drunk: this.drunk, lie: this.lie, block: this.blockT > 0 && !this.isDown,
          // squared up or rocked back: the legs go the way the body travels, not the way it faces
          moveYaw: this.staggerT > 0 || this.state === 'fight' || this.state === 'brawl' || grap ? wrapAngle(Math.atan2(this.vel.x, this.vel.z) - this.heading) : undefined,
          grab: grabAnim(this),
        };
        if (this.animExtra) Object.assign(Pm, this.animExtra());
        gripTargets(this, this.animAcc);
        this.human.animate(this.animAcc, Pm);
        this.animAcc = 0;
      }
      if (G.fx && d2 < 80 * 80 && !seated) G.fx.charBlob(this.pos.x, this.pos.y, this.pos.z, 0.9 + this.lie * 0.8);
    }
    this.syncMesh();
    this.human.root.visible = this.visible && !this.hidden;
  }
}

export class Peds {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.groups = [];
    this.spawnT = 0;
    this.convo = null;
    this.convoT = 4;
    this.ambT = 6;
    this.convoBag = [];
    G.frame = G.frame || 0;
  }

  add(ped) {
    this.list.push(ped);
    G.chars.push(ped);
    this.scene.add(ped.human.root);
    return ped;
  }
  remove(ped) {
    ped.removed = true;
    if (ped.grab) endGrab(ped);
    if (ped.heldBy) release(ped);
    const i = this.list.indexOf(ped);
    if (i >= 0) this.list.splice(i, 1);
    const j = G.chars.indexOf(ped);
    if (j >= 0) G.chars.splice(j, 1);
    if (ped.seat) { ped.seat.spot.taken = null; ped.seat = null; }
    ped.leaveScene();
    if (ped.group) {
      const g = ped.group, k = g.members.indexOf(ped);
      if (k >= 0) g.members.splice(k, 1);
      if (g.members.length && k === 0) { // promote the next member to leader
        const L = g.members[0];
        L.leader = null; L.resume();
        for (let m = 1; m < g.members.length; m++) { g.members[m].leader = L; g.members[m].slot = m; }
      }
      if (g.members.length < 2) { for (const m of g.members) { m.group = null; m.leader = null; } const gi = this.groups.indexOf(g); if (gi >= 0) this.groups.splice(gi, 1); }
      ped.group = null;
    }
    this.scene.remove(ped.human.root);
    ped.human.dispose();
  }

  // a walker on a pavement ring near the player, mostly in the blocks ahead of the camera (that's where the
  // street should look busy), kept out of view when close
  spawnOne(minD = 28, maxD = 100) {
    const p = G.player.pos;
    const yaw = G.cam ? G.cam.yaw : 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const ahead = G.cam && Math.random() < 0.7 ? 40 : 0;
    const ox = p.x + fx * ahead, oz = p.z + fz * ahead;
    // two in three walkers go on the pavements of the street being looked down (a point near the line of sight)
    // rather than round the back of the blocks: rings are shared by four streets, so the street in view used to
    // get a quarter of the people
    const onStreet = Math.random() < 0.65;
    let fallback = null;
    for (let t = 0; t < 16; t++) {
      const bx = Math.floor(ox / CELL) + randInt(-1, 1), bz = Math.floor(oz / CELL) + randInt(-1, 1);
      const b = blockOf(G.world.blocks, bx, bz);
      if (!b) continue;
      const s = rand(0, 8 * LANE_C);
      const [x, z] = ringPoint(b.cx, b.cz, LANE_C, s);
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d < minD || d > maxD) continue;
      if (d < 62 && G.traffic && G.traffic.inView(x, 1, z, 1.5)) continue;
      const lateral = Math.abs(dx * fz - dz * fx);
      if (onStreet && lateral > 16) { if (!fallback) fallback = [b, x, z]; continue; }
      return this.spawnAt(b, x, z);
    }
    return fallback ? this.spawnAt(...fallback) : null;
  }

  spawnAt(b, x, z) {
    const hour = G.atmos ? G.atmos.hour : 12;
    const night = hour >= 21 || hour < 4.5;
    const r = Math.random();
    let kind = 'solo';
    if (r < 0.2) kind = 'pair';
    else if (r < 0.27) kind = 'trio';
    else if (!night && r < 0.32) kind = 'jog';
    else if (night && r < 0.42) kind = 'drunk';
    const leader = kind === 'jog' ? new Ped(null, null, jogVariant()) : new Ped();
    if (kind === 'jog') { leader.jogger = true; leader.baseSpeed = leader.walkSpeed = rand(2.5, 3.0); }
    if (kind === 'drunk') { leader.drunk = true; leader.baseSpeed = leader.walkSpeed = rand(0.8, 1.05); }
    leader.pos.set(x, groundHeight(x, z), z);
    leader.setBlock(b);
    const [ax, az] = ringPoint(b.cx, b.cz, leader.R, leader.s + leader.dir);
    leader.heading = Math.atan2(ax - x, az - z);
    this.add(leader);
    if (kind === 'pair' || kind === 'trio') {
      const g = { members: [leader], lastTalk: G.time - rand(10, 40) };
      leader.group = g;
      leader.baseSpeed = leader.walkSpeed = rand(0.92, 1.2);
      const couple = kind === 'pair' && Math.random() < 0.4;
      const n = kind === 'pair' ? 1 : 2;
      const fx = Math.sin(leader.heading), fz = Math.cos(leader.heading);
      for (let k = 0; k < n; k++) {
        const sex = couple ? (leader.human.gender === 'f' ? 'm' : 'f') : null;
        const f = new Ped(null, null, sex ? variantOf(sex) : null);
        f.leader = leader; f.group = g; f.slot = k + 1; f.state = 'follow';
        const side = k === 0 ? 1 : -1;
        f.pos.set(x - fz * side * 0.8, leader.pos.y, z + fx * side * 0.8);
        f.heading = leader.heading;
        this.add(f);
        g.members.push(f);
      }
      this.groups.push(g);
    }
    return leader;
  }

  // shop staff standing behind the counter
  spawnStaff(shop) {
    const ped = new Ped();
    const [x, z] = shop.P(shop.staff.a, shop.staff.d);
    const heading = Math.atan2(-shop.F.ix, -shop.F.iz);
    ped.pos.set(x, groundHeight(x, z), z);
    ped.heading = heading;
    ped.state = 'clerk';
    ped.keep = true;
    ped.home = { x, z, heading };
    ped.voice.label = shop.staffLabel || (shop.kind === 'guns' ? '총포상 주인' : shop.kind === 'diner' ? '종업원' : '점원');
    return this.add(ped);
  }

  // start the scripted pull-out of a car's driver (player car-jack)
  jackStart(v) {
    const driver = v.driver;
    const ped = driver && driver.cop && G.police ? G.police.makeCop() : new Ped();
    ped.hidden = false;
    ped.vehicle = null;
    const st = v.seat;
    const seat = G.player.carPoint(v, st.x, st.y - 0.5, st.z);
    ped.pos.copy(seat);
    ped.heading = v.heading;
    ped.state = 'jacked';
    ped.jack = { v, t: 0 };
    ped.human.action('pulled', 1.0);
    // already sitting at the wheel on the first frame (a fresh body would otherwise sit down in front of you)
    const hs = ped.human.s; hs.sitW = 1; hs.actW = 1;
    if (ped.human.real) { ped.human.real.wLo = 0; ped.human.real.wUp = 0; }
    this.add(ped);
    v.jackHide = true;
    v.driver = null;
    v.ai = null;
    v.siren = false;
    v.inThrottle = 0; v.inBrake = 1; v.inSteer = 0; v.inHandbrake = true; v.parkBrake = true;
    return ped;
  }

  // an NPC driver leaves the car: through the door when the car is (nearly) stopped, else tumbling out
  ejectDriver(v, driver, voluntary = false) {
    v.driver = null;
    v.ai = null;
    v.inThrottle = 0; v.inBrake = 0.5; v.inSteer = 0;
    const ped = driver && driver.isCop ? driver : new Ped();
    ped.hidden = false;
    ped.vehicle = null;
    if (!G.chars.includes(ped)) this.add(ped);
    if (voluntary && v.doorPoint && v.speed < 7) {
      v.inBrake = 1; v.inHandbrake = true;
      v.jackHide = true;
      ped.startCar(v, 'L', 'exit', (pp) => {
        v.jackHide = false;
        pp.state = 'flee'; pp.timer = rand(8, 14); pp.threat = { x: G.player.pos.x, z: G.player.pos.z };
        pp.say(pp.isCop ? 'copFreeze' : 'panic', { priority: 3, range: 55, cooldown: 4000 });
      }, { leaveOpen: true });
      return ped;
    }
    const [x, z] = v.local(v.halfW + 0.8, 0.2);
    ped.pos.set(x, v.y, z);
    ped.heading = v.heading;
    if (!voluntary) ped.knock(Math.cos(v.heading) * 3, 2, -Math.sin(v.heading) * 3, 5, G.player);
    ped.state = 'flee';
    ped.timer = rand(8, 14);
    ped.threat = { x: v.x, z: v.z };
    if (!voluntary && ped.tough) { ped.state = 'fight'; ped.timer = 15; }
    if (ped.say) setTimeout(() => ped.say(ped.isCop ? 'copFreeze' : 'jacked', { priority: 3, range: 55, cooldown: 4000 }), voluntary ? 300 : 1300);
    return ped;
  }

  alarm(x, z, radius, source, cat = 'panic') {
    if (G.birds) G.birds.scare(x, z, Math.max(radius, 25));
    if (G.feed) {
      const P = G.player.pos, near = Math.hypot(x - P.x, z - P.z) < 120;
      if (cat === 'explosion') G.feed.post('explosion', x, z, near);
      else if (cat === 'panic' && source === G.player) G.feed.post('gunfire', x, z, true);
    }
    let spk = null, sd = 1e9;
    const cam = G.camera.position;
    for (const p of this.list) {
      if (p.dead || p.isCop || p.isDown) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z), dc = Math.hypot(p.pos.x - cam.x, p.pos.z - cam.z);
      if (d < radius && dc < sd) { sd = dc; spk = p; }
    }
    if (spk) spk.say(cat, { priority: 2, cooldown: 9000 });
    // one startled yelp from the crowd (the shouted panic line above does the talking)
    if (G.audio && G.audio.vocal && cat === 'panic') {
      let n = 0;
      for (const p of this.list) {
        if (n >= 1 || p.dead || p.isCop || p.keep || p === spk) continue;
        if (Math.hypot(p.pos.x - x, p.pos.z - z) < radius && Math.random() < 0.3) { n++; G.audio.vocal('scream', p.human.gender === 'f', p.pos.x, p.pos.y + 1.6, p.pos.z); }
      }
    }
    let filmers = 0;
    for (const p of this.list) {
      if (p.dead || p.isCop) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      // onlookers far enough away (and a few braver ones inside the radius) film it on their phones instead
      const filmer = filmers < 5 && !p.keep && !p.isDown && p.state !== 'flee' && p.state !== 'fight' && p.state !== 'film' && (WALKERS.has(p.state) || p.state === 'idle' || p.state === 'stare')
        && d > 12 && d < radius * 1.3 && Math.random() < (d < radius ? 0.3 : 0.45);
      if (filmer) { filmers++; p.beginFilm(x, z); if (filmers === 1 && G.feed) setTimeout(() => G.feed.post('video', x, z, true), 6000 + Math.random() * 5000); continue; }
      if (d < radius && p.state !== 'flee' && p.state !== 'fight') p.flee(x, z, rand(8, 14));
    }
  }

  // nearest unlooted body (torso position) within reach
  lootable(x, z) {
    let best = null, bd = 1.9 * 1.9;
    for (const p of this.list) {
      if (!p.dead || !p.loot || p.loot.looted || p.lie < 0.8) continue;
      const s = -p.lieDir, fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const tx = p.pos.x + fx * 0.6 * s, tz = p.pos.z + fz * 0.6 * s;
      const d = (tx - x) ** 2 + (tz - z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  witnessLoot(x, z) {
    let spk = null, sd = 17;
    for (const p of this.list) {
      if (p.dead || p.isDown || p.isCop || p.keep) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d < sd && G.world.statics.los(p.pos.x, p.pos.y + 1.6, p.pos.z, x, 1, z)) { sd = d; spk = p; }
    }
    if (!spk) return;
    spk.say('lootWitness', { priority: 2, range: 30, cooldown: 5000 });
    for (const p of this.list) if (!p.dead && !p.isCop && !p.keep && Math.hypot(p.pos.x - x, p.pos.z - z) < 9 && WALKERS.has(p.state)) p.flee(x, z, rand(5, 9));
  }

  pickConvo() {
    if (!this.convoBag.length) {
      this.convoBag = CONVOS.map((_, i) => i);
      for (let i = this.convoBag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.convoBag[i], this.convoBag[j]] = [this.convoBag[j], this.convoBag[i]]; }
    }
    return CONVOS[this.convoBag.pop()];
  }

  updateConvo(dt) {
    const now = G.time;
    const c = this.convo;
    if (c) {
      if (c.idx >= c.lines.length || c.members.some((m) => m.dead || m.isDown || !G.chars.includes(m) || m.state === 'flee' || m.state === 'cower')) { this.convo = null; return; }
      if (now >= c.next) {
        const ln = c.lines[c.idx];
        const spk = c.members[ln[0] % c.members.length];
        const dur = spk.sayLine({ en: ln[1], ko: ln[2] }, { priority: 1, range: 24 });
        if (dur) { c.idx++; c.next = now + dur + 0.25; c.fails = 0; }
        else { c.next = now + 0.6; if (++c.fails > 8) this.convo = null; }
      }
      return;
    }
    this.convoT -= dt;
    if (this.convoT > 0) return;
    this.convoT = 2.5;
    const cam = G.camera.position;
    let best = null, bd = 18;
    for (const g of this.groups) {
      const L = g.members[0];
      if (!L || L.isDown || g.members.length < 2 || now - g.lastTalk < 45) continue;
      if (!WALKERS.has(L.state) && L.state !== 'idle') continue;
      const d = Math.hypot(L.pos.x - cam.x, L.pos.z - cam.z);
      if (d < bd) { bd = d; best = g; }
    }
    if (!best) return;
    best.lastTalk = now;
    const lines = this.pickConvo();
    this.convo = { members: best.members.slice(), lines, idx: 0, next: now + 0.3, fails: 0 };
    const L = best.members[0];
    if (L.state === 'walk' && Math.random() < 0.55) {
      L.state = 'idle';
      L.timer = lines.reduce((a, l) => a + Math.max(1.8, l[1].length * 0.068) + 0.3, 0) + 1.5;
      L.idleStyle = 0;
      L.faceH = L.heading + 0.7;
    }
  }

  updateStare(dt) {
    const P = G.player;
    const cam = G.camera.position;
    let best = null, bestScore = -1;
    if (P.state === 'foot' && !P.isDown && !G.uiOpen && G.cam && G.cam.aimDir) {
      G.cam.aimDir(_dir);
      for (const p of this.list) {
        if (p.isDown || p.isCop || p.keep || !p.visible || p.stareCd > 0 || !STARE_OK.has(p.state)) continue;
        const pd = Math.hypot(p.pos.x - P.pos.x, p.pos.z - P.pos.z);
        if (pd > 11) continue;
        const hx = p.pos.x - cam.x, hy = p.pos.y + 1.5 * p.human.scale - cam.y, hz = p.pos.z - cam.z;
        const d = Math.hypot(hx, hy, hz);
        if (d < 0.8) continue;
        const dot = (hx * _dir.x + hy * _dir.y + hz * _dir.z) / d;
        if (dot < Math.cos(Math.max(0.12, Math.atan2(1.0, d)))) continue;
        const score = dot - pd * 0.01;
        if (score > bestScore) { bestScore = score; best = p; }
      }
      if (best && !G.world.statics.los(cam.x, cam.y, cam.z, best.pos.x, best.pos.y + 1.5, best.pos.z)) best = null;
    }
    for (const p of this.list) {
      if (p === best) { p.stareT += dt; p.stareCalm = 0; }
      else if (p.stareT > 0 || p.stareStage > 0) { p.stareT = Math.max(0, p.stareT - dt * 0.3); p.stareCalm += dt; }
    }
    if (best) best.onStared();
  }

  updateAimReactions(dt) {
    const P = G.player;
    if (P.state !== 'foot' || !P.aiming || P.weapon.melee || !G.cam || !G.cam.aimDir) { for (const p of this.list) p.aimedT = 0; return; }
    G.cam.aimDir(_dir);
    const cam = G.camera.position;
    for (const p of this.list) {
      if (p.isDown || p.isCop || p.keep || p.aimReact || !(WALKERS.has(p.state) || p.state === 'idle' || p.state === 'sit' || p.state === 'stare' || p.state === 'crowd')) continue;
      const hx = p.pos.x - cam.x, hy = p.pos.y + 1.2 - cam.y, hz = p.pos.z - cam.z, d = Math.hypot(hx, hy, hz);
      if (d > 40) continue;
      const dot = (hx * _dir.x + hy * _dir.y + hz * _dir.z) / d;
      if (dot > Math.cos(Math.max(0.05, Math.atan2(0.7, d)))) {
        p.aimedT += dt;
        if (p.aimedT > 0.35) {
          p.aimReact = true;
          if (p.seat) { p.seat.spot.taken = null; p.seat = null; }
          p.leaveScene();
          p.state = 'script'; p.go = null; p.pose = null; p.idleStyle = undefined;
          p.faceH = Math.atan2(P.pos.x - p.pos.x, P.pos.z - p.pos.z);
          p.human.action('handsup', 1.3);
          p.say('panic', { priority: 2, cooldown: 5000 });
          setTimeout(() => { p.aimReact = false; if (!p.dead && p.state === 'script') p.flee(P.pos.x, P.pos.z, rand(8, 14)); }, 1100);
        }
      } else p.aimedT = Math.max(0, p.aimedT - dt);
    }
  }

  update(dt) {
    G.frame = (G.frame || 0) + 1;
    const P = G.player.pos;
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.update(dt);
      if (p.removeMe || p.vanish) { this.remove(p); continue; }
      const d = Math.hypot(p.pos.x - P.x, p.pos.z - P.z);
      if (p.keep && !p.dead) continue;
      if (p.state === 'riding' && d < 400) continue;
      if (d > 150 || (d > 85 && !p.dead && G.traffic && !G.traffic.inView(p.pos.x, 1, p.pos.z, 1.5)) || (p.dead && (p.age > 60 || d > 80) && (p.timer -= dt) < 0) || p.pos.y < -20) {
        if (!p.isCop || !G.police || !G.police.active(p)) this.remove(p);
      }
    }
    // soft avoidance (sidestepping) + overlap separation
    for (const a of L) { a.avx = 0; a.avz = 0; }
    const pl = G.player;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.isDown || a.state === 'car' || a.state === 'riding' || a.state === 'sit') continue;
      const aw = WALKERS.has(a.state) && a.speedNow > 0.3;
      const fax = Math.sin(a.heading), faz = Math.cos(a.heading);
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.isDown || b.state === 'car' || b.state === 'riding' || b.state === 'sit') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 4.84 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        if (d < 0.62 && !paired(a, b)) {
          const push = (0.62 - d) * 0.45;
          a.moveSafe(-(dx / d) * push, -(dz / d) * push);
          b.moveSafe((dx / d) * push, (dz / d) * push);
        }
        if (a.group && a.group === b.group) continue;
        const w = (1 - d / 2.2) * 1.1;
        if (aw && dx * fax + dz * faz > 0.25) { const rx = -faz, rz = fax, side = dx * rx + dz * rz > 0 ? -1 : 1; a.avx += rx * side * w; a.avz += rz * side * w; }
        if (WALKERS.has(b.state) && b.speedNow > 0.3) {
          const fbx = Math.sin(b.heading), fbz = Math.cos(b.heading);
          if (-dx * fbx - dz * fbz > 0.25) { const rx = -fbz, rz = fbx, side = -dx * rx - dz * rz > 0 ? -1 : 1; b.avx += rx * side * w; b.avz += rz * side * w; }
        }
      }
      // the player
      if (a.bumpCd > 0) a.bumpCd -= dt;
      if (!pl.vehicle && !pl.isDown && !paired(a, pl)) {
        const dx = pl.pos.x - a.pos.x, dz = pl.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.45 && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = 0.67 - d, nx = dx / d, nz = dz / d;
          // people have weight: the player is held back about as much as the pedestrian gives way
          a.moveSafe(-nx * push * 0.55, -nz * push * 0.55);
          pl.moveSafe(nx * push * 0.45, nz * push * 0.45);
          const closing = -(pl.vel.x * nx + pl.vel.z * nz); // player's speed into this person
          if (closing > 6 && !a.isCop && !a.keep && a.state !== 'fight' && !a.isDown) {
            // sprinting into someone knocks them off their feet
            a.knock(-nx * 2.4, 1.0, -nz * 2.4, 2, pl);
            a.say('bump', { priority: 2, cooldown: 4000 });
            pl.vel.x *= 0.4; pl.vel.z *= 0.4;
          } else if (closing > 3.5 && !a.isDown) {
            // running into them: a stagger and a complaint (once per bump)
            if (!(a.bumpCd > 0)) {
              a.bumpCd = 0.7;
              a.human.hitReact(0, 0.45);
              a.moveSafe(-nx * 0.12, -nz * 0.12);
              if (!a.isCop) a.say('bump', { cooldown: 6000 });
            }
            pl.vel.x *= 0.6; pl.vel.z *= 0.6;
          } else if (!a.isDown && !a.isCop) {
            // leaning on someone: they turn round, complain, and a tough one pushes back into a fight
            a.bumpT = (a.bumpT || 0) + dt;
            if (a.bumpT > 0.3) { a.faceH = Math.atan2(dx, dz); a.say('bump', { cooldown: 7000 }); }
            if (a.bumpT > 1.6 && a.tough && !a.keep && a.state === 'walk') { a.bumpT = 0; a.startFight(pl); }
          }
        } else if (a.bumpT) a.bumpT = Math.max(0, a.bumpT - dt);
        if (aw && d2 >= 0.45 && d2 < 6.25 && dx * fax + dz * faz > 0.3) {
          const d = Math.sqrt(d2), w = (1 - d / 2.5) * 1.4, rx = -faz, rz = fax, side = dx * rx + dz * rz > 0 ? -1 : 1;
          a.avx += rx * side * w; a.avz += rz * side * w;
        }
      }
      const am = Math.hypot(a.avx, a.avz);
      if (am > 1.2) { a.avx *= 1.2 / am; a.avz *= 1.2 / am; }
    }
    // near misses by the player's car
    const pv = G.player.vehicle;
    if (pv && !pv.isHeli && pv.speed > 9) {
      for (const p of L) {
        if (p.isDown || p.isCop || p.state === 'riding' || p.state === 'car') continue;
        const d = Math.hypot(p.pos.x - pv.x, p.pos.z - pv.z);
        if (d < pv.halfL + 2.2 && d > pv.halfL - 0.5) { if (p.say('nearMiss', { priority: 2, cooldown: 10000 }) && WALKERS.has(p.state)) p.flee(pv.x, pv.z, 4); }
      }
    }
    this.updateStare(dt);
    this.updateAimReactions(dt);
    this.updateConvo(dt);
    // solo chatter near the player
    this.ambT -= dt;
    if (this.ambT <= 0) {
      this.ambT = rand(7, 14);
      const near = L.filter((p) => !p.isDown && !p.isCop && !p.keep && !p.group && (WALKERS.has(p.state) || p.state === 'idle' || p.state === 'sit') && Math.hypot(p.pos.x - P.x, p.pos.z - P.z) < 15);
      if (near.length) {
        const p = pick(near);
        const hour = G.atmos ? G.atmos.hour : 12;
        const rain = G.atmos && G.atmos.w && G.atmos.w.rain > 0.3;
        const d = Math.hypot(p.pos.x - P.x, p.pos.z - P.z);
        let cat = p.phone ? 'phone' : Math.random() < 0.3 ? 'phone' : 'ambient';
        if (p.drunk) cat = 'drunk';
        else if (rain && Math.random() < 0.5) cat = 'rainLine';
        else if ((hour >= 21 || hour < 4.5) && Math.random() < 0.35) cat = 'nightLine';
        else if (d < 4.5 && !G.player.vehicle && Math.random() < 0.5) cat = 'greetPass';
        else if (pv && pv.speed < 3 && (pv.type === 'super' || pv.type === 'sports' || pv.type === 'muscle') && d < 10) cat = 'carCompliment';
        p.say(cat, { range: 22, cooldown: 25000 });
      }
    }
    // spawn
    this.spawnT -= dt;
    let alive = 0;
    // shop staff and customers don't use up the street budget (they used to, which left pavements empty
    // downtown, where nearly every block has a shop); the hard cap keeps the total in check
    for (const p of L) if (!p.isCop && !p.keep && p.state !== 'riding' && p.state !== 'clerk' && p.state !== 'patron') alive++;
    if (this.spawnT <= 0 && alive < G.q.peds && L.length < G.q.peds * 1.3) { this.spawnT = 0.1; this.spawnOne(); }
    // keep the street in view busy: when few walkers are on it, one walker round the back of the blocks (out of
    // view, off this street) is retired every half second so spawnOne can place someone where the player looks
    this.busyT = (this.busyT || 0) - dt;
    if (this.busyT <= 0 && G.cam && G.traffic) {
      this.busyT = 0.5;
      const yaw = G.cam.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      let onStreet = 0, cand = null;
      for (const p of L) {
        if (p.isCop || p.keep || p.dead || p.group || !WALKERS.has(p.state)) continue;
        const dx = p.pos.x - P.x, dz = p.pos.z - P.z, d = Math.hypot(dx, dz);
        const lateral = Math.abs(dx * fz - dz * fx), along = dx * fx + dz * fz;
        if (lateral < 16 && along > -10 && d < 90) onStreet++;
        else if (d > 40 && !cand && !G.traffic.inView(p.pos.x, 1, p.pos.z, 1.5)) cand = p;
      }
      if (onStreet < 12 && cand && alive >= G.q.peds) this.remove(cand);
    }
  }

  populate() {
    for (let i = 0; i < G.q.peds * 3 && this.list.length < G.q.peds; i++) this.spawnOne(8, 110);
  }
}
