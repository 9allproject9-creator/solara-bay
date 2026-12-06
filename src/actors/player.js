// The player: on-foot movement, aiming & shooting, entering / stealing / driving / bailing out of
// vehicles, health & armor regen, money, death and arrest with respawn.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { Actor } from './actor.js';
import { Humanoid, playerPalette, PLAYER_VARIANT, BLOW } from './humanoid.js';
import { Inventory, WEAPONS, WEAPON_BY_ID, makeGunMesh } from '../combat/weapons.js';
import { clamp, damp, dampAngle, wrapAngle, lerp, smoothstep } from '../core/math.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { BUS } from '../vehicles/busmodel.js';
import { FARE } from '../ai/buses.js';
import { GRAB, grabbable, startGrab, endGrab, release, stepGrab, stepHeld, tearFree, grabStrike, grabShove, grabThrow, canSlam, grabAnim, gripTargets } from '../combat/grapple.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Euler();
const _ej = new THREE.Vector3(), _ej2 = new THREE.Vector3(), _m4 = new THREE.Matrix4();
// how hard each gun kicks the arms; how its reload goes (choreography kind) and how long it takes
const KICK = { pistol: 0.22, smg: 0.07, shotgun: 0.5, rifle: 0.11, sniper: 0.55, rpg: 0.4, lmg: 0.09, minigun: 0.03, autoshot: 0.3 };
const RL_KIND = { shotgun: 'shell', rpg: 'rocket', minigun: 'none' };
const RL_TIME = { pistol: 1.45, smg: 1.7, rifle: 1.95, sniper: 2.2, shotgun: 2.3, rpg: 2.4, lmg: 3.2, minigun: 4.2, autoshot: 2.4 };
const SHELL_GEO = new THREE.CylinderGeometry(0.0105, 0.0105, 0.066, 10).rotateX(Math.PI / 2);
let SHELL_M = null;
const SHELL_MAT = () => SHELL_M || (SHELL_M = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.5, metalness: 0.1 }));
const TANK_SHELL = { ...WEAPON_BY_ID.rpg, sound: 'rpg' };
// what the C prompt says for each kind of seat (world/seats.js)
const SIT_LABEL = { bench: '벤치에 앉기', chair: '의자에 앉기', stool: '스툴에 앉기', sofa: '소파에 앉기', booth: '부스에 앉기', barber: '이발 의자에 앉기', racer: '레이싱 게임에 앉기', bed: '침대에 걸터앉기', bus: '좌석에 앉기' };
const SIT_IN = 0.5, SIT_OUT = 0.45;   // seconds to sit down / get up

export class Player extends Actor {
  constructor(scene, x, z) {
    super(new Humanoid(playerPalette(), 1.0, { ...PLAYER_VARIANT }));
    this.isPlayer = true;
    scene.add(this.human.root);
    this.pos.set(x, groundHeight(x, z), z);
    this.money = 2500;
    this.inv = new Inventory();
    this.inv.give('pistol', 96);
    this.gun = null;
    this.gunId = null;
    this.cooldown = 0;
    this.reloadT = 0;
    this.aiming = false;
    this.lastDamage = 0;
    this.state = 'foot';
    this.enterT = 0;
    this.enterTarget = null;
    this.deadT = 0;
    this.stats = { kills: 0, stunts: 0, distance: 0 };
    this.voice = { gender: 'm', pitch: 0.9, rate: 1.05, seed: 0.73, label: '나', id: 'player' };
    this.defTips = { block: 0, dodge: 0, counter: 0, grab: 0 }; // (how often each has been used: the hints stop after a few)
    this.equip('fist');
  }

  get weapon() { return this.inv.weapon; }

  headPos() {
    this.human.bones.head.getWorldPosition(_v);
    return _v.clone();
  }

  // the eyes, for the first-person camera: between the realistic body's eye bones (measured as if the head bone
  // were full size, should it be shrunk away); the simple body: ahead of and above the head joint
  eyePos(out) {
    const rb = this.human.real, L = rb && rb.byName.Bip01_LEye, R = rb && rb.byName.Bip01_REye;
    if (L && R && L.parent === R.parent) {
      const h = L.parent;
      h.updateWorldMatrix(true, false);
      const m = _m4.copy(h.matrixWorld), e = m.elements, k = 1 / (h.scale.x || 1);
      for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] *= k; // (undo the head's own shrink)
      return out.copy(L.position).add(R.position).multiplyScalar(0.5).applyMatrix4(m);
    }
    this.human.bones.head.getWorldPosition(out);
    return out.set(out.x + Math.sin(this.heading) * 0.1, out.y + 0.08, out.z + Math.cos(this.heading) * 0.1);
  }

  equip(id) {
    if (!this.inv.has(id)) return;
    this.inv.current = id;
    if (this.gun) { this.gun.parent && this.gun.parent.remove(this.gun); this.gun = null; }
    this.holdMag(false); this.slideLock = false; this.slideK = 0; this.pumpT = -1;
    const m = makeGunMesh(id);
    if (m) { this.human.bones.haR.add(m); this.gun = m; }
    if (id !== 'minigun' && this.spinUp) { this.spinUp = 0; if (G.audio && G.audio.minigunSpin) G.audio.minigunSpin(0); }
    this.gunId = id;
    this.reloadT = 0;
    if (G.hud) G.hud.weaponChanged();
  }

  cycleWeapon(dir) {
    const owned = WEAPONS.filter((w) => this.inv.has(w.id));
    let i = owned.findIndex((w) => w.id === this.inv.current);
    i = (i + dir + owned.length) % owned.length;
    this.equip(owned[i].id);
  }

  // invincible: shots, rockets and blasts no longer throw you around (at 6 stars the gunship kept you flying and
  // helpless); jumping out of a moving car still tumbles you
  knock(vx, vy, vz, dmg = 0, by = null, opt = null) {
    if (G.cheats.god && !this.bailing) return;
    this.dodge = null; this.blocking = false;
    super.knock(vx, vy, vz, dmg, by, opt);
  }

  damage(amount, by = null, dx = 0, dz = 0) {
    if (G.cheats.god) return;
    if (this.vehicle) amount *= 0.5;
    this.lastDamage = G.time;
    super.damage(amount, by, dx, dz);
    if (G.audio && G.audio.vocal && amount > 5 && (!this.voxT || G.time - this.voxT > 0.7)) { this.voxT = G.time; G.audio.vocal(this.dead ? 'death' : amount > 25 ? 'painBig' : 'pain', false, this.pos.x, this.pos.y + 1.6, this.pos.z); }
    if (G.hud) G.hud.hurt(Math.min(1, amount / 40));
  }

  die() {
    this.leaveSeat();
    this.leaveBus(true);
    super.die();
    this.state = 'dead';
    this.deadT = 0;
    if (this.vehicle) this.exitVehicle(true);
    if (G.hud) G.hud.big('쓰러졌습니다', '병원으로 이송합니다', 'dead');
    G.slowmo = 0.35;
    if (G.audio) G.audio.stinger('dead');
  }

  bust() {
    if (this.state === 'dead' || this.state === 'busted') return;
    this.leaveSeat();
    this.leaveBus(true);
    this.state = 'busted';
    endGrab(this); if (this.heldBy) release(this);
    this.deadT = 0;
    if (this.vehicle) this.exitVehicle(false);
    if (G.hud) G.hud.big('체포되었습니다', '보석금이 청구됩니다', 'busted');
    if (G.audio) G.audio.stinger('busted');
  }

  respawn(kind) {
    const list = kind === 'busted' ? G.world.stations : G.world.hospitals;
    this.leaveSeat();
    this.leaveBus(true, true);
    const p = G.world.nearest(list, this.pos.x, this.pos.z) || { x: 0, z: 40.5 };
    this.pos.set(p.x, groundHeight(p.x, p.z), p.z);
    this.vel.set(0, 0, 0);
    this.heading = 0;
    this.health = 100;
    this.dead = false;
    this.downT = 0;
    this.lie = 0; this.fall = null;
    endGrab(this); if (this.heldBy) release(this);
    this.stunT = 0; this.tearT = undefined; this.grapQ = null;
    this.state = 'foot';
    const fee = Math.min(this.money, kind === 'busted' ? 1000 : 500);
    this.money -= fee;
    if (kind === 'busted') this.armor = 0;
    if (G.police) G.police.clear();
    if (G.hud) G.hud.toast(kind === 'busted' ? `보석금 <b>$${fee}</b> 납부. 다음엔 조심하세요.` : `치료비 <b>$${fee}</b> 청구.`);
    G.slowmo = 1;
    G.cam.yaw = Math.PI;
  }

  addMoney(n, quiet = false) {
    this.money = Math.max(0, this.money + n);
    if (G.hud) G.hud.moneyPulse(n, quiet);
  }

  // ---------------- sitting (C) ----------------
  // the seat C would take (world/seats.js): near, free, rather in front of you than behind, and on your side of any
  // wall - a shop's seats only from inside that shop, a bench only with nothing solid between you and it
  findSeat() {
    const p = this.pos, W = G.world;
    return W.seats.near(p.x, p.y, p.z, 1.7, {
      h: this.heading, who: this, dy: 0.9,
      test: (s) => {
        const b = s.owner && s.owner.box;
        if (b) return p.x > b.minX - 0.25 && p.x < b.maxX + 0.25 && p.z > b.minZ - 0.25 && p.z < b.maxZ + 0.25;
        return W.statics.los(p.x, p.y + 1.25, p.z, s.x, s.y + 1.05, s.z, true);
      },
    });
  }
  // somewhere to stand by a seat: in front of it if that is clear, else beside it (the open end of a booth), else
  // behind it (the racing seats: their cabinet is in front)
  standPoint(s, h) {
    const fx = Math.sin(h), fz = Math.cos(h), sx = Math.cos(h), sz = -Math.sin(h), st = s.stand ?? 0.55;
    const C = [[st, 0], [st, 0.55], [st, -0.55], [st, 1.0], [st, -1.0], [st, 1.4], [st, -1.4], [0.2, 1.2], [0.2, -1.2], [-0.75, 0]];
    for (const [f, r] of C) {
      const x = s.x + fx * f + sx * r, z = s.z + fz * f + sz * r;
      if (!this.spotBlocked(x, s.y, z)) return { x, z };
    }
    return { x: s.x + fx * st, z: s.z + fz * st };
  }
  spotBlocked(x, y, z, r = 0.22) {
    const L = G.world.statics.query(x - r - 0.1, z - r - 0.1, x + r + 0.1, z + r + 0.1);
    for (const o of L) {
      if (y + 0.36 > o.maxY || y + 1.6 < o.minY) continue;   // (what you step over: a booth's plinth, a kerb)
      if (o.kind === 'box') {
        const cx = Math.max(o.minX, Math.min(x, o.maxX)), cz = Math.max(o.minZ, Math.min(z, o.maxZ));
        if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
      } else if ((x - o.x) ** 2 + (z - o.z) ** 2 < (r + o.r) ** 2) return true;
    }
    return false;
  }
  startSit(s) {
    // (a stool that turns: you sit facing the way the camera looks)
    const h = s.h === null || s.h === undefined ? G.cam.yaw + Math.PI : s.h;
    const sp = this.standPoint(s, h);
    s.taken = this; if (s.link) s.link.taken = this;
    this.seat = s;
    this.state = 'sit';
    this.vel.set(0, 0, 0);
    if (this.reloadT > 0) { this.reloadT = 0; this.holdMag(false); }
    const d = Math.hypot(sp.x - this.pos.x, sp.z - this.pos.z);
    this.sitQ = { ph: 'go', t: 0, h, sx: sp.x, sz: sp.z, x0: this.pos.x, z0: this.pos.z, y0: this.pos.y, T: clamp(d / 2.2, 0.12, 0.8), steer: 0 };
    if (this.gun) this.gun.visible = false;
  }
  // walk to the seat, turn, sit down; sit (C, F, Space or a step away gets you up; being hurt too); get up. Returns
  // false when the sitting is over this frame (the on-foot code runs instead)
  updateSit(dt, I, ui) {
    const s = this.seat, q = this.sitQ;
    const gone = () => { if (q) this.pos.set(q.sx, s ? s.y : this.pos.y, q.sz); this.leaveSeat(); this.state = 'foot'; return false; };
    if (!s || !q || s.dead) return gone();
    if (this.dead || this.isDown || this.heldBy || this.fall) { this.leaveSeat(); this.state = 'foot'; return false; }
    // moved from outside (a teleport, a cutscene, a respawn): the seat stays behind
    if (q.px !== undefined && Math.hypot(this.pos.x - q.px, this.pos.z - q.pz) > 1.5) { this.leaveSeat(); this.state = 'foot'; return false; }
    q.t += dt;
    const sy = s.y + s.sh - 0.45;   // the root while seated (the hips sit half a metre over it)
    const racer = s.kind === 'racer';
    let sit = false, speed = 0;
    if (q.ph === 'go') {
      const k = Math.min(1, q.t / q.T);
      this.pos.x = lerp(q.x0, q.sx, k); this.pos.z = lerp(q.z0, q.sz, k); this.pos.y = lerp(q.y0, s.y, k);
      const walkH = Math.hypot(q.sx - q.x0, q.sz - q.z0) > 0.3 ? Math.atan2(q.sx - q.x0, q.sz - q.z0) : q.h;
      this.heading = dampAngle(this.heading, k < 0.55 ? walkH : q.h, 14, dt);
      speed = q.T > 0.2 && k < 0.9 ? 2.2 : 0;
      if (k >= 1) { q.ph = 'down'; q.t = 0; }
    } else if (q.ph === 'down') {
      const k = smoothstep(0, 1, Math.min(1, q.t / SIT_IN));
      this.heading = dampAngle(this.heading, q.h, 18, dt);
      this.pos.x = lerp(q.sx, s.x, k); this.pos.z = lerp(q.sz, s.z, k); this.pos.y = lerp(s.y, sy, k);
      sit = true;
      if (q.t >= SIT_IN) { q.ph = 'idle'; q.t = 0; this.heading = q.h; }
    } else if (q.ph === 'idle') {
      this.heading = q.h; this.pos.set(s.x, sy, s.z); sit = true;
      const hurt = G.time - this.lastDamage < 0.15;
      const step = !ui && !racer && (I.isDown('KeyW') || I.isDown('KeyS') || I.isDown('KeyA') || I.isDown('KeyD'));
      if (racer) q.steer = damp(q.steer, ui ? 0 : I.axis('KeyA', 'KeyD'), 8, dt);
      if (hurt || step || (!ui && (I.hit('KeyC') || I.hit('KeyF') || I.hit('Space')))) { q.ph = 'up'; q.t = 0; }
      if (G.hud && !G.hud.missionPrompt) G.hud.actionPrompt = '<span class="kc">C</span> 일어나기' + (racer ? ' &nbsp; <span class="kc">A</span><span class="kc">D</span> 핸들 돌리기' : '');
    } else {
      const k = smoothstep(0, 1, Math.min(1, q.t / SIT_OUT));
      this.pos.x = lerp(s.x, q.sx, k); this.pos.z = lerp(s.z, q.sz, k); this.pos.y = lerp(sy, s.y, k);
      this.heading = q.h;
      sit = k < 0.4;
      q.steer = damp(q.steer, 0, 8, dt);
      if (q.t >= SIT_OUT) { this.leaveSeat(); this.state = 'foot'; this.pos.y = s.y; }
    }
    if (this.sitQ) { q.px = this.pos.x; q.pz = this.pos.z; }
    this.vel.set(0, 0, 0); this.grounded = true; this.speedNow = speed;
    // a racing seat: both hands on its wheel (its rim in the body's frame: 0.6 m ahead of the hips, chest high,
    // tilted back toward the sitter)
    let wheel = null;
    if (racer && sit) {
      wheel = this.seatWheel || (this.seatWheel = { c: new THREE.Vector3(0, 0.93, 0.6), a: new THREE.Vector3(0, -0.42, 0.906), r: 0.15, turn: 0 });
      wheel.turn = -q.steer * 1.1;
    }
    this.human.animate(dt, {
      speed, grounded: true, sit, bench: !racer, chair: !racer, seat: s.kind, steer: racer ? q.steer : 0, wheel,
      look: q.ph === 'idle' ? clamp(wrapAngle(G.cam.yaw + Math.PI - this.heading), -1.1, 1.1) * 0.8 : 0, dbg: this.sitDbg,
    });
    this.syncMesh();
    if (G.fx) G.fx.charBlob(this.pos.x, s.y, this.pos.z, 0.9);
    return true;
  }
  leaveSeat() {
    const s = this.seat;
    if (s) { if (s.taken === this) s.taken = null; if (s.link && s.link.taken === this) s.link.taken = null; }
    this.seat = null; this.sitQ = null;
    if (this.gun) this.gun.visible = true;
  }
  // the room the seat was in is gone (seats.removeOwner): stand where you'd have got up
  onSeatGone(s) {
    if (this.seat !== s) return;
    const q = this.sitQ;
    if (q) this.pos.set(q.sx, s.y, q.sz);
    this.leaveSeat();
    this.state = 'foot';
  }

  // ---------------- riding the bus (ai/buses.js) ----------------
  // E at a bus waiting at its stop: to the front door, the fare, along the aisle to a free seat; E rings the bell
  // (off at the next stop), or gets you off while it stands at one
  boardBus(b) {
    const v = b.v;
    if (!v) return;
    const si = G.buses.pickSeat(b);
    if (si < 0) { if (G.hud) G.hud.toast('버스에 <b>빈자리가 없어요.</b>'); return; }
    this.leaveSeat();
    if (this.reloadT > 0) { this.reloadT = 0; this.holdMag(false); }
    b.playerSeat = si;
    this.ride = { bus: b, v, si, stage: 'walk', t: 0, bell: false };
    this.state = 'bus';
    G.buses.holdDoor(b);
    if (this.gun) this.gun.visible = false;
  }
  // the way from just inside the front door to the spot in front of a seat, in the bus's frame: [x, floor, z]
  busPath(v, seat) {
    const hw = v.halfW, dz = v.doorPoint.z;
    const back = seat.z < -5;   // (the back row: straight down the aisle to it)
    const sz = seat.z + (back ? 0.62 : 0.52), sx = back ? seat.x : 0;
    const p = [[-hw + 0.5, BUS.floor, dz], [-0.3, BUS.floor, 3.7]];
    if (sz < BUS.deckZ) p.push([0, BUS.floor, BUS.deckZ + 0.35], [0, BUS.deck, BUS.deckZ - 0.3]);
    const fy = sz < BUS.deckZ ? BUS.deck : BUS.floor;
    p.push([0, fy, sz]);
    if (sx !== 0) p.push([sx, fy, sz]);
    return p;
  }
  // a point d metres along a path, and the heading of that stretch in the bus's frame
  pathAt(path, d) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const last = i === path.length - 1;
      if (d <= l || last) {
        const t = l > 1e-4 ? Math.min(1, d / l) : 1;
        return { p: [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], dir: Math.atan2(b[0] - a[0], b[2] - a[2]), end: last && d >= l };
      }
      d -= l;
    }
    const q = path[path.length - 1];
    return { p: q, dir: 0, end: true };
  }
  alight() {
    const R = this.ride;
    if (!R || R.stage !== 'ride') return;
    G.buses.holdDoor(R.bus);
    R.stage = 'rise'; R.t = 0; R.bell = false;
    R.sp = this.busPath(R.v, R.v.seats[R.si]).slice(-1)[0];
  }
  updateRide(dt, I, ui) {
    const R = this.ride, b = R.bus, v = R.v;
    if (!v || v.removed || v.destroyed || v.busRef !== b || this.dead || this.isDown) { this.leaveBus(true); return; }
    R.t += dt;
    const seat = v.seats[R.si], dp = v.doorPoint;
    const D = v.ai && v.ai.dwell;
    const atStop = !!(D && D.open && !(D.closing && D.t - D.closing > 0.6));
    const setLocal = (p) => { const w = this.carPoint(v, p[0], p[1], p[2]); this.pos.set(w.x, w.y, w.z); };
    let anim = { speed: 0, grounded: true };
    let prompt = '';
    switch (R.stage) {
      case 'walk': {
        // to the front door (round the front of the bus from the far side)
        const [ox, oz] = v.local(dp.x, dp.z);
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        const rx0 = this.pos.x - v.x, rz0 = this.pos.z - v.z;
        const lx = -(rx0 * fz - rz0 * fx), lz = rx0 * fx + rz0 * fz;   // (+: out on the door's side)
        let tx = ox, tz = oz;
        if (lx < v.halfW + 0.25) {
          const sgn = lz >= dp.z ? 1 : -1;
          const [cx, cz] = v.local(-(v.halfW + 0.95), sgn * (v.halfL + 0.85));
          if (lx < v.halfW - 0.2 || Math.abs(lz) < v.halfL + 0.4) { tx = cx; tz = cz; }
        }
        const ddx = tx - this.pos.x, ddz = tz - this.pos.z, d = Math.max(1e-3, Math.hypot(ddx, ddz));
        if (Math.hypot(ox - this.pos.x, oz - this.pos.z) < 0.35 || R.t > 8) {
          R.stage = 'step'; R.t = 0; R.from = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
          if (this.money >= FARE) { this.addMoney(-FARE, true); if (G.hud) G.hud.toast(`버스 요금 <b>$${FARE}</b> · ${b.svc.line.id}번 ${b.svc.line.name}`, 3); }
          else if (G.hud) G.hud.toast('돈이 모자랐지만 기사님이 그냥 태워 줬어요.', 3);
          break;
        }
        const sp = Math.min(5.2, 1.2 + d * 4);
        this.physics(dt, (ddx / d) * sp, (ddz / d) * sp, 22);
        this.heading = dampAngle(this.heading, Math.atan2(ddx, ddz), 12, dt);
        anim = { speed: this.speedNow, grounded: true };
        if (!ui && I.hit('KeyS') && R.t > 0.3) { this.leaveBus(true, true); return; }   // (changed your mind)
        break;
      }
      case 'step': {
        const k = Math.min(1, R.t / 0.55), e = smoothstep(0, 1, k);
        const w = this.carPoint(v, -v.halfW + 0.5, BUS.floor, dp.z);
        this.pos.set(lerp(R.from.x, w.x, e), lerp(R.from.y, w.y, e), lerp(R.from.z, w.z, e));
        this.heading = dampAngle(this.heading, v.heading + Math.PI / 2, 12, dt);
        anim = { speed: 1.6, grounded: true };
        if (k >= 1) { R.stage = 'aisle'; R.t = 0; R.path = this.busPath(v, seat); R.d = 0; }
        break;
      }
      case 'aisle': case 'aisleOut': {
        R.d += dt * 1.45;
        const q = this.pathAt(R.path, R.d);
        setLocal(q.p);
        this.heading = dampAngle(this.heading, v.heading + q.dir, 10, dt);
        anim = { speed: 1.45, grounded: true };
        if (q.end) { R.t = 0; if (R.stage === 'aisle') { R.stage = 'sit'; R.sp = q.p; } else R.stage = 'stepOut'; }
        break;
      }
      case 'sit': {
        const k = smoothstep(0, 1, Math.min(1, R.t / SIT_IN)), a = R.sp;
        setLocal([lerp(a[0], seat.x, k), lerp(a[1], seat.y - 0.5, k), lerp(a[2], seat.z, k)]);
        this.heading = dampAngle(this.heading, v.heading + (seat.h || 0), 14, dt);
        anim = { speed: 0, grounded: true, sit: true, bench: true };
        if (R.t >= SIT_IN) { R.stage = 'ride'; R.t = 0; }
        break;
      }
      case 'ride': {
        // moved from outside (a teleport, a cutscene): off the bus, where you were put
        if (R.px !== undefined && Math.hypot(this.pos.x - R.px, this.pos.z - R.pz) > 3) { this.leaveBus(true, true); return; }
        setLocal([seat.x, seat.y - 0.5, seat.z]);
        this.heading = v.heading + (seat.h || 0);
        anim = { speed: 0, grounded: true, sit: true, bench: true, look: clamp(wrapAngle(G.cam.yaw + Math.PI - this.heading), -1.1, 1.1) * 0.8 };
        if (atStop && R.bell) { this.alight(); break; }
        if (!ui && (I.hit('KeyE') || I.hit('KeyF'))) {
          if (atStop) this.alight();
          else if (!R.bell) { R.bell = true; G.buses.bell(); if (G.hud) G.hud.toast('🔔 <b>하차 벨</b> · 다음 정류장에서 내립니다', 3); }
        }
        prompt = atStop ? '<span class="kc">E</span> 내리기' : R.bell ? '다음 정류장에서 내립니다' : '<span class="kc">E</span> 하차 벨';
        break;
      }
      case 'rise': {
        const k = smoothstep(0, 1, Math.min(1, R.t / SIT_OUT)), s = R.sp;
        setLocal([lerp(seat.x, s[0], k), lerp(seat.y - 0.5, s[1], k), lerp(seat.z, s[2], k)]);
        this.heading = v.heading + (seat.h || 0);
        anim = { speed: 0, grounded: true, sit: k < 0.4, bench: true };
        if (R.t >= SIT_OUT) { R.stage = 'aisleOut'; R.t = 0; R.path = this.busPath(v, seat).reverse(); R.d = 0; }
        break;
      }
      case 'stepOut': {
        const k = Math.min(1, R.t / 0.55), e = smoothstep(0, 1, k);
        const a = this.carPoint(v, -v.halfW + 0.5, BUS.floor, dp.z).clone();
        const [ox, oz] = v.local(dp.x - 0.35, dp.z);
        const gy = groundHeight(ox, oz);
        this.pos.set(lerp(a.x, ox, e), lerp(a.y, gy, e), lerp(a.z, oz, e));
        this.heading = dampAngle(this.heading, v.heading - Math.PI / 2, 12, dt);
        anim = { speed: 1.6, grounded: true };
        // (off: turned along the pavement, the camera behind you along the bus, not inside it)
        if (k >= 1) { this.leaveBus(false); this.heading = v.heading - 0.5; G.cam.yaw = v.heading + Math.PI; this.syncMesh(); return; }
        break;
      }
    }
    if (R.stage !== 'walk') { this.vel.set(0, 0, 0); this.grounded = true; this.speedNow = anim.speed; }
    R.px = this.pos.x; R.pz = this.pos.z;
    this.human.animate(dt, anim);
    this.syncMesh();
    if (R.stage !== 'walk' && R.stage !== 'stepOut') { const r = this.human.root; r.rotation.x = v.pitch + v.visPitch; r.rotation.z = -v.visRoll; }
    this.human.setHeadVisible(!(G.cam.mode === 2 && (R.stage === 'ride' || R.stage === 'sit' || R.stage === 'rise')));
    if (G.hud && !G.hud.missionPrompt) G.hud.actionPrompt = prompt;
  }
  // off the bus: force = it is gone / you were hurt (out at its door); keepPos = you were moved (stay there)
  leaveBus(force = false, keepPos = false) {
    const R = this.ride;
    if (!R) return;
    this.ride = null;
    if (R.bus && R.bus.playerSeat === R.si) R.bus.playerSeat = -1;
    if (force && !keepPos && R.stage !== 'walk') {
      const v = R.v;
      if (v && !v.removed) { const [ox, oz] = v.local(v.doorPoint.x - 0.35, v.doorPoint.z); this.pos.set(ox, groundHeight(ox, oz), oz); }
      else this.pos.y = groundHeight(this.pos.x, this.pos.z);
    }
    if (this.state === 'bus') this.state = 'foot';
    this.vel.set(0, 0, 0);
    if (this.gun) this.gun.visible = true;
    this.human.setHeadVisible(true);
    if (G.hud) G.hud.actionPrompt = '';
    if (!force) G.cam.yaw = this.heading + Math.PI;
  }

  // ---------------- vehicles ----------------
  findEnterable() {
    let best = null, bd = 4.2 * 4.2;
    for (const v of G.vehicles) {
      if (v.destroyed || v.sinking > 0.5 || v.speed > 11) continue; // too fast to grab
      const [dx, dz] = v.local(v.halfW + 0.5, 0.3);
      const [ox, oz] = v.local(-v.halfW - 0.5, 0.3);
      const d1 = (dx - this.pos.x) ** 2 + (dz - this.pos.z) ** 2;
      const d2 = (ox - this.pos.x) ** 2 + (oz - this.pos.z) ** 2;
      const d3 = (v.x - this.pos.x) ** 2 + (v.z - this.pos.z) ** 2;
      const d = Math.min(d1, d2, d3 * 0.7);
      if (d < bd) { bd = d; best = v; }
    }
    if (G.jetskis) for (const j of G.jetskis.list) {
      if (j.destroyed || j.driver || j.speed > 6) continue;
      const d = (j.x - this.pos.x) ** 2 + (j.z - this.pos.z) ** 2;
      if (d < 4.2 * 4.2 && Math.abs(j.y - this.pos.y) < 2.6 && d < bd + 4) { bd = d; best = j; }
    }
    if (G.helis) for (const h of G.helis.list) {
      if (h.destroyed || h.police) continue;
      const d = (h.x - this.pos.x) ** 2 + (h.z - this.pos.z) ** 2;
      if (d < 4.5 * 4.5 && Math.abs(h.y - this.pos.y) < 2.5 && d < bd + 4) { bd = d; best = h; }
    }
    return best;
  }

  enterVehicle(v) {
    this.holdMag(false); // (a reload in progress waits; the spare magazine goes away with the gun)
    this.state = 'enter';
    this.enterT = 0;
    this.enterTarget = v;
    if (v.isHeli) { this.seq = null; this.enterFrom = this.pos.clone(); v.driver = 'player'; return; }
    if (v.isBoat) { this.seq = null; this.enterFrom = this.pos.clone(); this.enterT = 0; v.driver = 'player'; this.swimming = false; return; }
    this.seq = { v, stage: 'walk', t: 0, jack: !!(v.driver && v.driver !== 'player') };
    if (v.ai) v.ai.hold = true;
    if (this.seq.jack && G.speech) G.speech.say('playerJack', this.voice, { priority: 3, cooldown: 2500 });
  }

  abortSeq() {
    const q = this.seq;
    if (q && q.v) { if (q.v.ai) q.v.ai.hold = false; q.v.parkBrake = false; if (q.v.driver !== 'player') q.v.doorTarget = 0; }
    this.seq = null;
    this.state = 'foot';
    this.hidden = false;
  }

  // world position of a seat-relative point (follows car yaw / pitch / roll)
  carPoint(v, lx, ly, lz) {
    _e.set(v.pitch + v.visPitch, v.heading, -v.visRoll, 'YXZ');
    _v.set(lx, ly, lz).applyEuler(_e);
    return _v.set(_v.x + v.x, _v.y + v.y - v.bounce, _v.z + v.z);
  }

  updateEnterSeq(dt) {
    const q = this.seq, v = q.v;
    if (!v || v.removed || v.destroyed || v.sinking > 0.3) { this.abortSeq(); return; }
    q.t += dt;
    const dp = v.doorPoint, st = v.seat;
    const [dx, dz] = v.local(dp.x, dp.z);
    const sd = dp.x < 0 ? -1 : 1;   // the door's side (+1 left: cars; -1 right: the bus's front door)
    const faceCar = sd > 0 ? Math.atan2(-Math.cos(v.heading), Math.sin(v.heading)) : Math.atan2(Math.cos(v.heading), -Math.sin(v.heading));
    switch (q.stage) {
      case 'walk': {
        // the held car needs a moment to brake; only give up if it is still running away
        if (v.speed > 6 && q.t > 1.6) { this.abortSeq(); if (G.hud) G.hud.toast('차가 출발해 버렸어요.'); return; }
        // walk around the car if we are on the wrong side
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        const rx0 = this.pos.x - v.x, rz0 = this.pos.z - v.z;
        const lx = (rx0 * fz - rz0 * fx) * sd, lz = rx0 * fx + rz0 * fz;
        let tx = dx, tz = dz;
        if (lx < v.halfW + 0.25) {
          const sgn = lz >= dp.z ? 1 : -1;
          const [cx, cz] = v.local(sd * (v.halfW + 0.95), sgn * (v.halfL + 0.85));
          if (lx < v.halfW - 0.2 || Math.abs(lz) < v.halfL + 0.4) { tx = cx; tz = cz; }
        }
        const ddx = tx - this.pos.x, ddz = tz - this.pos.z, d = Math.max(1e-3, Math.hypot(ddx, ddz));
        const dDoor = Math.hypot(dx - this.pos.x, dz - this.pos.z);
        if (dDoor < 0.3 || q.t > 4) {
          q.stage = 'open'; q.t = 0;
          this.human.action('reach', 0.5);
          v.doorTarget = 1;
          if (G.audio) G.audio.door(v.x, v.z);
          break;
        }
        const sp = Math.min(5.2, 1.2 + d * 4);
        this.physics(dt, (ddx / d) * sp, (ddz / d) * sp, 22);
        this.heading = dampAngle(this.heading, Math.atan2(ddx, ddz), 12, dt);
        this.human.animate(dt, { speed: this.speedNow, grounded: true });
        break;
      }
      case 'open':
        this.pos.set(dx, groundHeight(dx, dz), dz);
        this.heading = dampAngle(this.heading, faceCar, 14, dt);
        this.human.animate(dt, { speed: 0, grounded: true });
        if (q.t > 0.42) {
          q.t = 0;
          if (q.jack && v.driver && v.driver !== 'player' && G.peds) {
            q.stage = 'jack';
            q.victim = G.peds.jackStart(v);
            this.human.action('yank', 1.0);
            if (G.police) G.police.crime(v.type === 'police' ? 'stealcop' : 'carjack', v.x, v.z);
          } else q.stage = 'getin';
          if (q.stage === 'getin') this.human.action('enter', 0.75);
        }
        break;
      case 'jack': {
        // shuffle forward of the door opening (room for the driver to come out), step back on the haul, back in
        // for the fling; the body leans and swings in the yank itself
        const t = q.t, pull = smoothstep(0.3, 0.68, t) - smoothstep(0.72, 0.95, t) * 0.6;
        const [jx, jz] = v.local(dp.x + sd * (0.22 * pull - 0.05), dp.z + 0.4 * smoothstep(0, 0.25, t));
        this.pos.set(jx, groundHeight(jx, jz), jz);
        this.heading = dampAngle(this.heading, faceCar, 14, dt);
        this.human.animate(dt, { speed: 0, grounded: true });
        if (q.t > 1.0) { q.stage = 'getin'; q.t = 0; q.from = { x: this.pos.x, z: this.pos.z }; this.human.action('enter', 0.75); }
        break;
      }
      case 'getin': {
        const k = Math.min(1, q.t / 0.75), e = k * k * (3 - 2 * k);
        const seat = this.carPoint(v, st.x, st.y - 0.5, st.z);
        const ax = q.from ? q.from.x : dx, az = q.from ? q.from.z : dz;
        this.pos.x = lerp(ax, seat.x, e); this.pos.z = lerp(az, seat.z, e);
        this.pos.y = lerp(groundHeight(ax, az), seat.y, e);
        this.heading = dampAngle(this.heading, k < 0.35 ? faceCar : v.heading, 9, dt);
        this.human.animate(dt, { speed: 0, grounded: true, sit: k > 0.4 });
        if (k >= 1) {
          v.doorTarget = 0;
          setTimeout(() => { if (G.audio) G.audio.door(v.x, v.z); }, 250);
          this.seq = null;
          this.finishEnter();
        }
        break;
      }
    }
    this.syncMesh();
  }

  finishEnter() {
    const v = this.enterTarget;
    this.vehicle = v;
    this.state = 'drive';
    this.hidden = !!v.isHeli;
    v.driver = 'player';
    v.ai = null;
    v.parkBrake = false;
    v.siren = false;
    v.persistent = true;
    v.sleeping = false;
    if (G.hud) G.hud.vehicleName(v.spec.name);
    if (G.audio) { if (!v.isBoat) G.audio.door(v.x, v.z); G.audio.radioOn(); }
    G.cam.yaw = v.heading + Math.PI;
  }

  exitVehicle(force = false) {
    const v = this.vehicle;
    if (!v) return;
    const sp = v.speed;
    if (!force && !v.isHeli && sp < 4 && v.doorPoint) {
      const [dx, dz] = v.local(v.doorPoint.x, v.doorPoint.z);
      const probe = { x: dx, z: dz };
      if (!G.world.statics.resolveCircle(probe, v.y, 1.6, 0.35)) {
        this.state = 'exit';
        this.seq = { v, stage: 'open', t: 0 };
        v.doorTarget = 1;
        v.inThrottle = 0; v.inBrake = 1; v.inSteer = 0; v.inHandbrake = true; v.inBoost = false;
        if (G.audio) { G.audio.radioOff(); G.audio.door(v.x, v.z); }
        return;
      }
    }
    let [ex, ez] = v.local(v.halfW + 0.85, 0.2);
    const probe = { x: ex, z: ez };
    if (G.world.statics.resolveCircle(probe, v.y, 1.6, 0.4)) { [ex, ez] = v.local(-v.halfW - 0.85, 0.2); }
    if (v.isBoat) {
      let bestD = Infinity;
      for (const [lx, lz] of [[1.5, 0.2], [-1.5, 0.2], [0, 2.4], [0, -2.4], [1.7, 1.4], [-1.7, 1.4], [1.7, -1.2], [-1.7, -1.2], [2.6, 0.2], [-2.6, 0.2], [0, 3.2], [0, -3.2], [0.9, -3.1], [-0.9, -3.1], [0.9, 3.1], [-0.9, 3.1], [0, -4]]) {
        const [px, pz] = v.local(lx, lz), gy = groundHeight(px, pz, v.y + 2.5);
        if (gy < SEA_LEVEL - 0.25 || gy > v.y + 2.4) continue;
        const pr = { x: px, z: pz };
        if (G.world.statics.resolveCircle(pr, gy, 1.6, 0.35)) continue;
        const d = lx * lx + lz * lz;
        if (d < bestD) { bestD = d; ex = px; ez = pz; }
      }
    }
    this.pos.set(ex, Math.max(groundHeight(ex, ez, v.y + 2.5), v.y), ez);
    this.heading = v.heading;
    this.vehicle = null;
    this.hidden = false;
    v.driver = null;
    v.inThrottle = 0; v.inBrake = 0; v.inSteer = 0; v.inHandbrake = sp < 4; v.inBoost = false;
    v.siren = false;
    if (G.audio) { G.audio.radioOff(); if (!v.isBoat) G.audio.door(v.x, v.z); }
    if (sp > 6 && !force) {
      this.state = 'foot';
      this.bailing = true;
      this.knock(v.vx * 0.7, 3, v.vz * 0.7, Math.max(0, sp - 12) * (v.isBoat ? 1.2 : 2.5), null);
      this.bailing = false;
      if (G.hud) G.hud.toast(v.isBoat ? '제트스키에서 <b>튕겨 나갔습니다!</b>' : '달리는 차에서 <b>뛰어내렸습니다!</b>');
    } else {
      this.state = this.dead ? 'dead' : 'foot';
      this.vel.set(v.vx * 0.5, 0, v.vz * 0.5);
    }
    G.cam.yaw = this.heading + Math.PI;
  }

  // ---------------- update ----------------
  update(dt) {
    const I = G.input;
    const ui = !!G.uiOpen || !!G.cutscene;
    this.cooldown = Math.max(0, this.cooldown - dt);

    if (this.state === 'dead' || this.state === 'busted') {
      this.deadT += G.rawDt;
      if (this.state === 'busted') { this.vel.set(0, this.vel.y, 0); }
      this.physics(dt, 0, 0, 10);
      this.human.animate(dt, { speed: 0, grounded: true, down: this.state === 'dead', cower: this.state === 'busted' });
      if (this.deadT > 4.2 && !this.fading) {
        this.fading = true;
        G.hud && G.hud.fade(true);
        setTimeout(() => { this.respawn(this.state); G.hud && G.hud.fade(false); this.fading = false; }, 900);
      }
      this.syncMesh();
      return;
    }

    // the minigun motor stops when you are no longer on foot holding it
    if (this.spinUp && (this.vehicle || this.state !== 'foot' || this.dead)) { this.spinUp = 0; if (G.audio && G.audio.minigunSpin) G.audio.minigunSpin(0); }
    // regen
    if (G.time - this.lastDamage > 6 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + dt * 5);
    if (this.tipsy > 0) this.tipsy = Math.max(0, this.tipsy - dt * 2.2);

    if (this.state === 'exit' && this.seq) { this.updateExitSeq(dt); return; }
    if (this.state === 'enter' && this.seq) { this.updateEnterSeq(dt); return; }
    if (this.state === 'enter') {
      this.enterT += dt / 0.55;
      const v = this.enterTarget;
      if (!v || v.removed || v.destroyed) { this.state = 'foot'; }
      else if (v.isBoat) {
        // a step and a hop across onto the seat, swinging a leg over
        const k = Math.min(1, this.enterT), e = k * k * (3 - 2 * k);
        const seat = this.carPoint(v, v.seat.x, v.seat.y - 0.5, v.seat.z), f = this.enterFrom;
        this.pos.set(lerp(f.x, seat.x, e), lerp(f.y, seat.y, e) + Math.sin(k * Math.PI) * 0.45, lerp(f.z, seat.z, e));
        this.heading = dampAngle(this.heading, k < 0.3 ? Math.atan2(v.x - f.x, v.z - f.z) : v.heading, 10, dt);
        this.human.animate(dt, { speed: 0, grounded: k > 0.85, sit: k > 0.5, straddle: true });
        if (this.enterT >= 1) this.finishEnter();
      } else {
        const [dx, dz] = v.local(v.halfW + 0.55, 0.3);
        this.pos.x = THREE.MathUtils.lerp(this.enterFrom.x, dx, Math.min(1, this.enterT));
        this.pos.z = THREE.MathUtils.lerp(this.enterFrom.z, dz, Math.min(1, this.enterT));
        this.pos.y = groundHeight(this.pos.x, this.pos.z);
        this.heading = dampAngle(this.heading, Math.atan2(v.x - this.pos.x, v.z - this.pos.z), 10, dt);
        this.human.animate(dt, { speed: 2.5, grounded: true });
        if (this.enterT >= 1) this.finishEnter();
      }
      this.syncMesh();
      return;
    }

    if (this.vehicle) { this.updateDriving(dt, ui); return; }
    if (this.ride) { this.seatPrompt = ''; this.updateRide(dt, I, ui); return; }
    if (G.hud) G.hud.actionPrompt = '';
    this.seatPrompt = '';
    if (this.state === 'loot' && this.lootSeq) { this.updateLoot(dt); return; }
    if (this.state === 'sit' && this.updateSit(dt, I, ui)) return;

    // ---------- on foot ----------
    const cam = G.cam;
    let mx = ui ? 0 : I.axis('KeyA', 'KeyD');
    let mz = ui ? 0 : I.axis('KeyS', 'KeyW');
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    let dx = fx * mz + rx * mx, dz = fz * mz + rz * mx;
    const dl = Math.hypot(dx, dz);
    if (dl > 0) { dx /= dl; dz /= dl; }
    const sprint = I.isDown('ShiftLeft') || I.isDown('ShiftRight');
    const w = this.weapon;
    const hs = this.human.s;
    // grappling - holding someone by the collar, held by someone, or rocked back out of one - has its own controls
    // and moves the body itself: the rest of the on-foot controls wait
    const grap = this.updateGrapple(dt, I, ui, dx, dz, dl);
    // first person: the body faces where the view looks (and strafes); while something else turns the body (a
    // grapple, a punch going in) the view is drawn round with it
    const fp = !!cam.fpFoot && !this.swimming;
    if (fp && grap) cam.yaw = dampAngle(cam.yaw, this.heading + Math.PI, 8, dt);
    // (with fists the right button is the block, not an aim)
    this.aiming = !grap && !ui && I.mb[2] && !this.swimming && !this.isDown && !w.melee;
    // fists: no sprinting through a punch; with the guard up you move in a shuffle (sprinting drops the guard)
    if (sprint && dl > 0 && !grap) hs.fightT = 0;
    if (!grap) this.updateDefence(dt, I, ui, w);
    else { this.blocking = false; this.dodge = null; }
    const guardUp = w.melee && hs.fightT > 0 && !this.swimming;
    if (!grap) {
      let speed = this.swimming ? 2.3 : this.aiming ? 2.6 : sprint ? 7.4 : 4.6;
      if (hs.punch >= 0 && !this.swimming) speed = Math.min(speed, 1.5);
      else if (this.blocking) speed = Math.min(speed, 1.7);
      else if (guardUp) speed = Math.min(speed, 2.6);
      if (this.dodge) speed = 0; // (the dodge carries the body itself)
      if (G.cheats.superJump && sprint) speed *= 1.25;
      this.physics(dt, dx * speed * (dl > 0 ? 1 : 0), dz * speed * (dl > 0 ? 1 : 0), this.isDown ? 0 : 14);
      const lock = this.updateMeleeLock(dt, guardUp);

      if (!this.isDown && !this.getup) {
        if (this.aiming || (I.mb[0] && !w.melee && !ui)) {
          this.heading = dampAngle(this.heading, cam.yaw + Math.PI, 18, dt);
        } else if (lock && (!fp || this.lungeT > 0)) {
          this.heading = dampAngle(this.heading, Math.atan2(lock.pos.x - this.pos.x, lock.pos.z - this.pos.z), this.lungeT > 0 ? 22 : 12, dt);
          if (fp) cam.yaw = dampAngle(cam.yaw, this.heading + Math.PI, 9, dt);
        } else if (this.blocking || (fp && !this.dodge)) {
          this.heading = dampAngle(this.heading, cam.yaw + Math.PI, fp ? 16 : 12, dt);
        } else if (dl > 0 && !this.dodge) {
          this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 11, dt);
        }
        // (squared up with fists, Space is the dodge)
        if (!ui && I.hit('Space') && this.grounded && !this.swimming) {
          if (w.melee && hs.fightW > 0.5) this.startDodge(dx, dz, dl);
          else {
            this.vel.y = G.cheats.superJump ? 17 : 6.6;
            this.grounded = false;
            if (G.audio) G.audio.jump();
          }
        }
        if (!ui && I.hit('KeyF')) {
          const v = this.findEnterable();
          if (v) this.enterVehicle(v);
        }
        // search a body
        const body = G.peds && !this.aiming && this.grounded && !this.swimming ? G.peds.lootable(this.pos.x, this.pos.z) : null;
        if (body && G.hud && !G.hud.missionPrompt) {
          G.hud.actionPrompt = '<span class="kc">E</span> 주머니 뒤지기';
          if (!ui && I.hit('KeyE')) this.startLoot(body);
        }
        // a bus waiting at its stop, its front door in reach: E gets on
        const bb = !body && G.buses && !this.aiming && this.grounded && !this.swimming ? G.buses.boardable(this.pos) : null;
        if (bb && G.hud && !G.hud.missionPrompt) {
          G.hud.actionPrompt = `<span class="kc">E</span> 버스 타기 · <b>${bb.svc.line.id}번</b> ${bb.svc.line.name} · $${FARE} &nbsp; <span class="kc">F</span> 빼앗기`;
          if (!ui && I.hit('KeyE')) this.boardBus(bb);
        }
        // a chair, bench, stool or sofa in reach: C sits down on it
        if (!body && !this.aiming && this.grounded && !this.swimming && hs.punch < 0 && !this.dodge && !this.blocking && G.world.seats) {
          const st = this.findSeat();
          if (st) {
            this.seatPrompt = '<span class="kc">C</span> ' + (SIT_LABEL[st.kind] || '앉기');
            if (!ui && !(G.photo && G.photo.on) && I.hit('KeyC')) this.startSit(st);
          }
        }
        // weapons
        if (!ui && !G.wheelOpen) {
          for (const ww of WEAPONS) if (I.hit('Digit' + ww.key) && this.inv.has(ww.id)) this.equip(ww.id);
          if (I.wheel) this.cycleWeapon(I.wheel > 0 ? 1 : -1);
          if (I.hit('KeyR')) this.reload();
          if (this.meleeQ) { this.meleeQ.t -= dt; if (this.meleeQ.t <= 0) { const q = this.meleeQ; this.meleeQ = null; this.meleeHit(q.w, q.counter); } }
          this.handleFire(dt, I);
        }
        // fists: what the right button and Space do now (until they've been used a few times), and the counter
        if (G.hud && w.melee && !G.hud.actionPrompt) {
          const tips = this.defTips;
          if (this.counterT > 0 && tips.counter < 4) G.hud.actionPrompt = '<span class="kc">클릭</span> 반격!';
          else if (guardUp && (tips.block < 2 || tips.dodge < 2 || tips.grab < 2)) G.hud.actionPrompt = '<span class="kc">우클릭</span> 막기 &nbsp; <span class="kc">Space</span> 피하기 (A·D로 방향) &nbsp; <span class="kc">Q</span> 잡기';
        }
      }
    }
    this.stats.distance += this.speedNow * dt;
    const pitch = clamp(-cam.pitch, -1.1, 1.1);
    gripTargets(this, dt);
    this.human.animate(dt, {
      speed: this.speedNow, grounded: this.grounded, aim: (this.aiming || this.cooldown > 0.05 || I.mb[0]) && !w.melee && !this.swimming,
      aimPitch: pitch, twoHand: w.twoHand, sprint: sprint && this.speedNow > 5.5, down: this.isDown, swim: this.swimming, lie: this.lie,
      // aiming or squared up, the body keeps facing forward and the legs strafe / back-pedal
      moveYaw: (this.aiming || guardUp || fp) && !this.swimming ? wrapAngle(Math.atan2(this.vel.x, this.vel.z) - this.heading) : undefined,
      // first person: the gun is held where the eyes can see it, and brought up to them to aim
      fp, fpAds: fp && this.aiming,
      // the gun in hand (its shape tells the left hand where to go) and the reload under way
      gun: this.gun && this.gun.visible !== false && !this.swimming ? this.gun : null, block: this.blocking,
      reload: this.reloadT > 0 ? this.reloadP || 0 : undefined, reloadKind: this.reloadKind, grab: grabAnim(this),
    });
    this.updateGunParts(dt);
    if (this.gun) this.gun.visible = !this.swimming && !this.isDown && !(fp && this.aiming && w.zoom); // (through a scope the gun is out of the picture)
    this.syncMesh();
    if (G.fx && !this.swimming) G.fx.charBlob(this.pos.x, this.pos.y, this.pos.z, 0.9 + this.lie * 0.8);
  }

  // ---------------- fists: defence ----------------
  // Hold the right button to block: the arms come up into a shell, a blow on it does next to nothing, and one
  // taken just as the guard came up (a parry) knocks the attacker back and opens a counter. Space in the fight
  // stance slips the way you push (or sways back with no push), and a punch slipped that way opens a counter too.
  // The counter is the next click: a heavy shot they can't read, thrown with the world slowed for a beat.
  updateDefence(dt, I, ui, w) {
    const hs = this.human.s;
    this.dodgeCd = Math.max(0, (this.dodgeCd || 0) - dt);
    this.counterT = Math.max(0, (this.counterT || 0) - dt);
    const want = !!w.melee && !ui && I.mb[2] && !this.swimming && !this.isDown && !this.getup && this.grounded && !this.dodge && hs.punch < 0;
    // (a guard flicked up again straight after dropping it doesn't count as freshly raised: no parry by spamming)
    if (want && !this.blocking) { this.blockStart = G.time - (G.time - (this.blockEnd ?? -9) < 0.3 ? 1 : 0); this.defTips.block++; }
    if (!want && this.blocking) this.blockEnd = G.time;
    this.blocking = want;
    if (want) { hs.fightT = Math.max(hs.fightT, 0.8); if (!this.meleeLock) this.meleeLock = this.findMeleeTarget(); }
    const q = this.dodge;
    if (q) {
      q.t += dt;
      // a short step goes with it: back, out of reach, for a sway; a little to the side for a slip
      const k = smoothstep(0.03, 0.2, q.t), step = (k - q.k) * (q.kind === 'sway' ? 0.16 : 0.1);
      q.k = k;
      const h = this.heading, s = q.kind === 'slipL' ? 1 : -1;
      if (step > 0) {
        if (q.kind === 'sway') this.moveSafe(-Math.sin(h) * step, -Math.cos(h) * step);
        else this.moveSafe(Math.cos(h) * step * s, -Math.sin(h) * step * s);
      }
      if (q.t >= q.dur || this.isDown) this.dodge = null;
    }
  }
  startDodge(dx, dz, dl) {
    const hs = this.human.s;
    if (this.dodge || this.dodgeCd > 0 || hs.punch >= 0) return;
    // which way: the push on the keys, against the way the body faces (no push, or straight back: a sway)
    const h = this.heading, side = dl > 0 ? dx * Math.cos(h) - dz * Math.sin(h) : 0;
    const kind = side > 0.45 ? 'slipL' : side < -0.45 ? 'slipR' : 'sway';
    const dur = this.human.dodge(kind);
    this.dodge = { kind, t: 0, k: 0, dur };
    this.dodgeCd = dur + 0.12;
    this.blocking = false;
    this.defTips.dodge++;
  }
  // ---------------- fists: grappling ----------------
  // Q with fists reaches for whoever is in front and takes them by the collar (or grabs at the air). From the hold:
  // click hits them (a knee, an uppercut, a headbutt; a knee in the face once a knee has folded them), Space shoves
  // them off - or slams them into a wall / a car right behind them - and Q puts them down: W reaps a leg, A / D
  // swing them round and throw them, S pulls them past onto their face (no keys: whatever there's room for). Held by
  // someone, mash Space (or click) to tear the grip off. A press made while the last move is still playing is kept
  // for a moment. Returns true while a grapple - or being rocked back out of one - has the body.
  updateGrapple(dt, I, ui, dx, dz, dl) {
    this.grabCd = Math.max(0, (this.grabCd || 0) - dt);
    if (this.tearT !== undefined) { this.tearT += dt; if (this.tearT >= GRAB.tear) this.tearT = undefined; }
    const hud = G.hud;
    const prompt = (html) => { if (hud && !hud.missionPrompt) hud.actionPrompt = html; };
    // held by the collar: no walking (the hold carries the body), and the grip to fight
    if (this.heldBy) {
      const h = this.held;
      const [vx, vz] = stepHeld(this, dt);
      if (this.heldBy && h) {
        h.esc = Math.max(0, h.esc - dt * 1.1);
        if (!ui && (I.hit('Space') || I.mPressed[0])) h.esc += 1;
        if (h.esc >= h.need) tearFree(this);
        // (the last dot is never shown lit: the press that would light it is the one that breaks free)
        else { const n = Math.min(h.need - 1, Math.round(h.esc)); prompt('<span class="kc">Space</span> 연타로 뿌리치기 &nbsp;' + '●'.repeat(n) + '○'.repeat(h.need - n)); }
      }
      this.physics(dt, vx, vz, 1 / Math.max(dt, 1e-3));
      return true;
    }
    // holding someone (or the hands on their way): the move under way plays out, the next one waits for the hold
    if (this.grab) {
      if (!ui) {
        if (I.mPressed[0]) this.grapQ = { k: 'strike', t: 0.35 };
        else if (I.hit('Space')) this.grapQ = { k: 'shove', t: 0.35 };
        else if (I.hit('KeyQ')) this.grapQ = { k: 'throw', t: 0.35, dir: dl > 0 ? Math.atan2(dx, dz) : null };
      }
      stepGrab(this, dt);
      const g = this.grab, q = this.grapQ;
      if (q && (q.t -= dt) <= 0) this.grapQ = null;
      if (q && g && g.ph === 'hold' && g.v) {
        this.grapQ = null;
        if (q.k === 'strike') grabStrike(this);
        else if (q.k === 'shove') grabShove(this);
        else grabThrow(this, q.dir);
      }
      // (a wall or a car right behind them: Space slams them into it)
      if (this.grab && this.grab.ph === 'hold' && this.grab.v) prompt('<span class="kc">클릭</span> 치기 &nbsp; <span class="kc">Space</span> ' + (canSlam(this) ? '처박기' : '밀치기') + ' &nbsp; <span class="kc">Q</span> 넘어뜨리기 (W 다리 걸기 · A·D 돌려 던지기 · S 엎어뜨리기)');
      if (!this.grab) { this.grabCd = 0.35; this.grapQ = null; }
      this.physics(dt, 0, 0, 14); // (the reach steps in by itself, a throw turns the body)
      return true;
    }
    // rocked back out of one (shoved off, the grip torn away): the momentum dies away before you have the legs back
    if (this.stunT > 0) {
      this.stunT -= dt;
      const f = Math.exp(-6.5 * dt);
      this.physics(dt, this.vel.x * f, this.vel.z * f, 1 / Math.max(dt, 1e-3));
      return true;
    }
    // Q with fists: reach for them
    if (!ui && I.hit('KeyQ') && this.weapon.melee && !this.isDown && !this.getup && this.grounded && !this.swimming
      && this.grabCd <= 0 && this.human.s.punch < 0 && !this.dodge && !this.meleeQ) {
      this.blocking = false; this.meleeLock = null; this.grapQ = null;
      startGrab(this, this.findGrabTarget());
      this.defTips.grab++;
      this.physics(dt, 0, 0, 14);
      return true;
    }
    return false;
  }
  // who a grab is for: in reach (the hands step in the last bit), in front of the player or the camera, in sight
  findGrabTarget() {
    const camH = G.cam.yaw + Math.PI;
    let best = null, bs = 1e9;
    for (const a of G.chars) {
      if (a === this || !grabbable(a) || Math.abs(a.pos.y - this.pos.y) > 0.8) continue;
      const dx = a.pos.x - this.pos.x, dz = a.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > GRAB.range || d < 0.05) continue;
      const h = Math.atan2(dx, dz);
      const off = Math.min(Math.abs(wrapAngle(h - this.heading)), Math.abs(wrapAngle(h - camH)) + 0.15);
      if (off > 1.1) continue;
      if (!G.world.statics.los(this.pos.x, this.pos.y + 1.3, this.pos.z, a.pos.x, a.pos.y + 1.3, a.pos.z, true)) continue;
      const sc = d + off * 1.2 - (a === this.meleeLock ? 0.5 : 0);
      if (sc < bs) { bs = sc; best = a; }
    }
    return best;
  }
  // the moment a punch can go past: the head is already moving, not yet back
  evading() { return !!this.dodge && this.dodge.t > 0.02 && this.dodge.t < 0.34; }
  blockingFrom(p) { return !!this.blocking && Math.abs(wrapAngle(Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.heading)) < 1.25; }
  // an attacker's punch went past
  onEvade(by) {
    if (G.audio) G.audio.whoosh(this.pos.x, this.pos.y + 1.55, this.pos.z);
    this.openCounter(by, this.dodge && this.dodge.kind === 'slipR' ? 'hook' : 'cross');
  }
  // a punch taken on the guard: the arms knock back into the face, a step back; a parry rocks the attacker
  onBlock(by, B) {
    const perfect = G.time - (this.blockStart ?? -9) < 0.25;
    if (!G.cheats.god && !perfect) { this.health = Math.max(1, this.health - 1.5); this.lastDamage = G.time; }
    this.human.blockHit(B.pow * (perfect ? 0.7 : 1));
    const fx = Math.sin(by.heading), fz = Math.cos(by.heading);
    this.vel.x += fx * 0.9; this.vel.z += fz * 0.9;
    if (G.audio) G.audio.impact(perfect ? 0.32 : 0.22, this.pos.x, this.pos.y + 1.4, this.pos.z, 'body');
    if (G.cam) G.cam.shake(0.05);
    if (perfect) { if (by.stagger) by.stagger('jab', -fx, -fz); this.openCounter(by, 'upper'); }
  }
  openCounter(by, kind) {
    this.counterT = 0.8; this.counterOn = by; this.counterKind = kind;
    G.fightSlow = 0.3; G.fightSlowK = 0.35;
    if (by && !by.dead) this.meleeLock = by;
  }
  // how a knockout punch puts them down: a hook turns them round on the way, an uppercut (or any big one, now and
  // then) switches the lights off - a limp drop - otherwise they topple over backwards
  koFall(kind) {
    const r = Math.random();
    if (kind === 'hook') return { kind: r < 0.3 ? 'ko' : 'spin', spin: BLOW.hook.side * (2.2 + Math.random() * 1.6) };
    if (kind === 'upper') return { kind: r < 0.55 ? 'ko' : 'hit' };
    return { kind: r < 0.25 ? 'ko' : 'hit', spin: (Math.random() - 0.5) * 1.2 };
  }

  // ---------------- looting bodies ----------------
  startLoot(body) {
    this.state = 'loot';
    const s = -body.lieDir, fx = Math.sin(body.heading), fz = Math.cos(body.heading);
    const tx = body.pos.x + fx * 0.6 * s, tz = body.pos.z + fz * 0.6 * s;
    this.lootSeq = { body, t: 0, face: Math.atan2(tx - this.pos.x, tz - this.pos.z), done: false };
    this.vel.set(0, this.vel.y, 0);
    if (G.audio && G.audio.click) G.audio.click();
  }
  updateLoot(dt) {
    const q = this.lootSeq;
    q.t += dt;
    this.physics(dt, 0, 0, 14);
    this.heading = dampAngle(this.heading, q.face, 10, dt);
    this.human.animate(dt, { speed: 0, grounded: true, pose: q.t < 1.7 ? 'kneel' : null });
    if (this.gun) this.gun.visible = false;
    if (G.hud) G.hud.actionPrompt = q.t < 1.6 ? '주머니 뒤지는 중…' : '';
    if (q.t > 1.55 && !q.done) { q.done = true; this.takeLoot(q.body); }
    if (q.t > 2.05 || this.isDown) { this.state = 'foot'; this.lootSeq = null; if (this.gun) this.gun.visible = true; }
    this.syncMesh();
  }
  takeLoot(body) {
    const L = body.loot;
    if (!L || L.looted) return;
    L.looted = true;
    const parts = [];
    if (L.cash > 0) { this.addMoney(L.cash, true); parts.push(`현금 <b>${L.cash.toLocaleString('en-US')}</b>`); }
    for (const it of L.items) {
      if (it.ammo) {
        const had = this.inv.has(it.ammo);
        this.inv.give(it.ammo, it.n);
        parts.push(had ? `${WEAPON_BY_ID[it.ammo].name} 탄약 <b>${it.n}발</b>` : `<b>${WEAPON_BY_ID[it.ammo].name}</b> + 탄약 ${it.n}발`);
        if (!had && G.hud) G.hud.weaponChanged();
      } else if (it.heal) { this.health = Math.min(this.maxHealth, this.health + it.heal); parts.push(`진통제 (체력 +${it.heal})`); }
      else if (it.ticket) {
        const win = Math.random() < 0.25 ? [20, 50, 100, 500][Math.floor(Math.random() * 4)] : 0;
        if (win) { this.addMoney(win, true); parts.push(`즉석 복권 당첨 <b>${win}</b>`); } else parts.push('즉석 복권 (꽝)');
      }
    }
    if (!parts.length) parts.push('빈 지갑뿐이에요');
    if (G.hud) G.hud.toast('🔎 ' + parts.join(' · '), 4);
    if (G.audio && G.audio.pickup && (L.cash > 0 || L.items.length)) G.audio.pickup();
    if (G.peds) G.peds.witnessLoot(this.pos.x, this.pos.z);
  }

  reload() {
    const w = this.weapon;
    if (w.melee || w.projectile && w.id === 'grenade') return;
    const inClip = this.inv.clip[w.id] || 0;
    if (inClip >= w.clip || ((this.inv.ammo[w.id] || 0) <= 0 && !G.cheats.infAmmo)) return;
    if (this.reloadT > 0) return;
    this.reloadT = this.reloadDur = RL_TIME[w.id] || w.reload || 1.6;
    this.reloadKind = RL_KIND[w.id] || 'mag';
    this.reloadP = 0;
  }
  // progress through the reload: the hands' choreography runs on it (humanoid RL), the gun's parts and sounds
  // happen at its moments
  reloadEvents(p0, p1) {
    const g = this.gun, kind = this.reloadKind, A = G.audio;
    const at = (t) => p0 < t && p1 >= t;
    const snd = (k) => { if (A && A.reloadPart) A.reloadPart(k, this.pos.x, this.pos.y + 1.2, this.pos.z); };
    if (!g) return;
    const ud = g.userData;
    if (kind === 'mag') {
      if (at(0.2)) { if (ud.mag) { ud.mag.visible = false; if (G.weapons.dropMag) G.weapons.dropMag(ud.mag, this.vel); } snd('magout'); }
      if (at(0.44)) this.holdMag(true);
      if (at(0.7)) { if (ud.mag) ud.mag.visible = true; this.holdMag(false); snd('magin'); }
      if (at(0.82)) { this.slideK = 1; this.slideLock = false; snd('rack'); }
    } else if (kind === 'shell') {
      for (const t of [0.2, 0.43, 0.66]) if (at(t)) this.holdMag(true, 'shell');
      for (const t of [0.32, 0.55, 0.78]) if (at(t)) { this.holdMag(false); snd('shell'); }
      if (at(0.86)) { snd('pump'); }
    } else if (kind === 'rocket') {
      if (at(0.3)) this.holdMag(true);
      if (at(0.72)) { if (ud.mag) ud.mag.visible = true; this.holdMag(false); snd('magin'); }
    }
  }
  // a fresh magazine (or a shell) in the left hand during a reload
  holdMag(on, what = 'mag') {
    const g = this.gun;
    if (!on) { if (this.heldMag) this.heldMag.visible = false; return; }
    if (!g) return;
    const src = what === 'shell' ? null : g.userData.mag;
    if (!this.heldMag || this.heldMag.userData.src !== (src || 'shell')) {
      if (this.heldMag && this.heldMag.parent) this.heldMag.parent.remove(this.heldMag);
      this.heldMag = src ? new THREE.Mesh(src.geometry, src.material) : new THREE.Mesh(SHELL_GEO, SHELL_MAT());
      this.heldMag.userData.src = src || 'shell';
    }
    const hand = this.human.bones.haL;
    if (this.heldMag.parent !== hand) hand.add(this.heldMag);
    // (gun-space parts: bring the magazine's own middle into the palm, upright along the fingers)
    if (src) { this.heldMag.rotation.set(Math.PI / 2, 0, 0); this.heldMag.position.copy(g.userData.pts.magwell).multiplyScalar(-1).applyEuler(this.heldMag.rotation); this.heldMag.position.y -= 0.06; }
    else { this.heldMag.rotation.set(0, 0, Math.PI / 2); this.heldMag.position.set(0, -0.07, 0.02); }
    this.heldMag.visible = true;
  }
  // per frame: slide / pump positions, recoil on the gun, the pump's place for the left hand
  updateGunParts(dt) {
    const g = this.gun;
    if (!g) return;
    const ud = g.userData;
    this.slideK = this.slideLock ? 1 : Math.max(0, (this.slideK || 0) - dt / 0.07);
    if (ud.slide) ud.slide.position.z = -0.028 * this.slideK;
    if (ud.pump) {
      // after each shot (and at the end of a reload) the pump goes back and forward again
      let k = 0;
      if (this.pumpT !== undefined && this.pumpT >= 0) {
        this.pumpT += dt;
        const t = this.pumpT - 0.16;
        k = t < 0 ? 0 : t < 0.1 ? t / 0.1 : t < 0.22 ? 1 - (t - 0.1) / 0.12 : 0;
        if (t >= 0 && !this.pumpEjected) { this.pumpEjected = true; this.ejectCase('shell'); if (G.audio && G.audio.reloadPart) G.audio.reloadPart('pump', this.pos.x, this.pos.y + 1.2, this.pos.z); }
        if (t > 0.22) this.pumpT = -1;
      }
      if (this.reloadT > 0) { const p = this.reloadP; k = p > 0.84 && p < 0.89 ? (p - 0.84) / 0.05 : p >= 0.89 && p < 0.94 ? 1 - (p - 0.89) / 0.05 : 0; }
      ud.pump.position.z = -0.075 * k;
      ud.pts.fore.z = ud.pts.foreBase.z - 0.075 * k;
    }
  }
  ejectCase(kind) {
    const g = this.gun;
    if (!g || !G.fx || !G.fx.shell) return;
    const pts = g.userData.pts;
    if (!pts.eject) return;
    g.updateMatrixWorld(true);
    const p = _ej.copy(pts.eject); g.localToWorld(p);
    // out of the port to the right, a little up and back
    const d = _ej2.set(-1, 0.55 + Math.random() * 0.3, -0.2 + Math.random() * 0.2).transformDirection(g.matrixWorld);
    const sp = 2 + Math.random() * 1.2;
    G.fx.shell(p.x, p.y, p.z, d.x * sp + this.vel.x, d.y * sp, d.z * sp + this.vel.z, kind);
  }

  handleFire(dt, I) {
    const w = this.weapon;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      const p0 = this.reloadP || 0, p1 = Math.min(1, 1 - this.reloadT / (this.reloadDur || 1));
      this.reloadP = p1;
      this.reloadEvents(p0, p1);
      if (this.reloadT <= 0) {
        const need = w.clip - (this.inv.clip[w.id] || 0);
        const take = G.cheats.infAmmo ? need : Math.min(need, this.inv.ammo[w.id] || 0);
        this.inv.clip[w.id] = (this.inv.clip[w.id] || 0) + take;
        if (!G.cheats.infAmmo) this.inv.ammo[w.id] -= take;
        this.holdMag(false);
        if (this.gun && this.gun.userData.mag) this.gun.userData.mag.visible = true;
        this.slideLock = false;
      }
      return;
    }
    // fists: a click during the previous punch is kept for a moment and thrown as soon as it can be, so a quick
    // one-two never swallows the second click
    if (w.melee) { this.punchBuf = Math.max(0, (this.punchBuf || 0) - dt); if (I.mPressed[0]) this.punchBuf = 0.3; }
    const trigger = w.melee ? this.punchBuf > 0 : w.auto ? I.mb[0] : I.mPressed[0];
    // sustained fire opens up the spread; it settles when you let go
    this.bloomS = Math.max(0, (this.bloomS || 0) - dt * (trigger ? 0.6 : 2.4));
    if (w.spin) {
      this.spinUp = Math.max(0, Math.min(1, (this.spinUp || 0) + (trigger && !this.swimming ? dt / w.spin : -dt / (w.spin * 1.6))));
      if (G.audio && G.audio.minigunSpin) G.audio.minigunSpin(this.spinUp);
      if (this.gun && this.gun.userData.spin) this.gun.userData.spin.rotation.z += this.spinUp * dt * 55;
      if (this.spinUp < 1) return;
    } else if (this.spinUp) { this.spinUp = 0; if (G.audio && G.audio.minigunSpin) G.audio.minigunSpin(0); }
    if (!trigger || this.cooldown > 0 || this.swimming) return;
    this.cooldown = 1 / w.rate;
    if (w.melee) {
      // the hit lands when the fist reaches full extension (game time, so slow motion / pause stay in sync); in the
      // counter window after a slip or a parry the click is the counter (the punch the opening calls for)
      const co = this.counterOn, counter = this.counterT > 0 && co && !co.dead && !co.isDown && !co.removed;
      const hitIn = this.human.punch(counter ? this.counterKind : undefined);
      if (hitIn < 0) { this.cooldown = 0.04; return; }
      this.punchBuf = 0;
      if (G.audio) G.audio.whoosh(this.pos.x, this.pos.y + 1.4, this.pos.z);
      this.meleeQ = { t: hitIn, w, counter };
      if (counter) { this.counterT = 0; this.defTips.counter++; G.fightSlow = hitIn / 0.55 + 0.08; G.fightSlowK = 0.55; }
      // square up to whoever is in front and, if they are just out of reach, step in so the fist arrives as the
      // gap closes (not after: the blow then rocks them back on their own)
      const t = this.meleeLock = counter ? co : this.findMeleeTarget();
      const d = t ? Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) : 0;
      const reach = this.lungeR = (BLOW[this.human.s.punchKind] || BLOW.jab).reach;
      this.lungeT = hitIn;
      this.lungeV = t && d < 1.85 ? clamp((d - reach) / Math.max(0.06, hitIn), 0, 7) : 0;
      // a fighter squared up to you may read it coming: get the guard up, or slip it (never a counter)
      if (t && !counter && d < 2.2 && t.onIncoming) t.onIncoming(this, hitIn, this.human.s.punchKind);
      return;
    }
    const inClip = this.inv.clip[w.id] || 0;
    if (inClip <= 0) {
      if ((this.inv.ammo[w.id] || 0) > 0 || G.cheats.infAmmo) this.reload();
      else if (G.audio) G.audio.click();
      return;
    }
    if (!G.cheats.infAmmo) this.inv.clip[w.id] = inClip - 1;
    else this.inv.clip[w.id] = Math.max(1, inClip - 1);
    // muzzle
    const muzzle = new THREE.Vector3();
    if (this.gun) { this.gun.updateMatrixWorld(true); muzzle.copy(this.gun.userData.muzzle); this.gun.localToWorld(muzzle); }
    else muzzle.copy(this.headPos());
    G.cam.aimDir(_d);
    const camPos = G.camera.position;
    if (w.auto) this.bloomS = Math.min(1, (this.bloomS || 0) + (w.id === 'minigun' ? 0.03 : 0.07));
    const spreadMul = (this.aiming ? (this.speedNow > 1 ? 1.4 : 0.8) : 2.2) * (1 + (this.bloomS || 0) * 1.3);
    G.weapons.fire(this, w, muzzle.x, muzzle.y, muzzle.z, _d.x, _d.y, _d.z, camPos, spreadMul);
    G.cam.shake(w.kick || (w.id === 'sniper' ? 0.35 : w.id === 'rpg' ? 0.5 : 0.08));
    if (G.hud) G.hud.recoil();
    // the gun works: recoil through the arms, the slide cycles (locks back on the last round), a case flies out
    // (a pump gun / bolt gun ejects when it is worked)
    this.human.kick(KICK[w.id] || 0.1);
    const ud = this.gun ? this.gun.userData : null;
    if (ud) {
      if (ud.slide) { this.slideK = 1; this.slideLock = (this.inv.clip[w.id] || 0) <= 0; }
      if (ud.pump) { this.pumpT = 0; this.pumpEjected = false; }
      else if (w.id === 'sniper') setTimeout(() => this.ejectCase('rifle'), 380);
      else if (w.id !== 'rpg') this.ejectCase(w.id === 'pistol' || w.id === 'smg' ? 'pistol' : 'rifle');
      if (w.id === 'rpg' && ud.mag) ud.mag.visible = false;
    }
    if ((this.inv.clip[w.id] || 0) <= 0 && ((this.inv.ammo[w.id] || 0) > 0 || G.cheats.infAmmo)) this.reload();
  }

  // who a punch is meant for: close, in front of the player (or of the camera), in plain sight - and the same
  // person again through a combination
  findMeleeTarget() {
    const ok = (a) => a && a !== this && !a.dead && !a.isDown && !a.vehicle && !a.hidden && !a.removed && Math.abs(a.pos.y - this.pos.y) < 1.2;
    const cur = this.meleeLock;
    if (ok(cur) && Math.hypot(cur.pos.x - this.pos.x, cur.pos.z - this.pos.z) < 2.8) return cur;
    const camH = G.cam.yaw + Math.PI;
    let best = null, bs = 1e9;
    for (const a of G.chars) {
      if (!ok(a)) continue;
      const dx = a.pos.x - this.pos.x, dz = a.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.6 || d < 0.05) continue;
      const h = Math.atan2(dx, dz);
      const off = Math.min(Math.abs(wrapAngle(h - this.heading)), Math.abs(wrapAngle(h - camH)) + 0.15);
      if (off > 1.3) continue;
      if (!G.world.statics.los(this.pos.x, this.pos.y + 1.3, this.pos.z, a.pos.x, a.pos.y + 1.3, a.pos.z, true)) continue;
      const sc = d + off * 1.2;
      if (sc < bs) { bs = sc; best = a; }
    }
    return best;
  }
  // a punch on its way turns the player to its target and steps in (the last metre at most); with the guard up
  // the player stays turned to them. Returns who to face, if anyone.
  updateMeleeLock(dt, guardUp) {
    const t = this.meleeLock;
    this.lungeT = Math.max(0, (this.lungeT || 0) - dt);
    if (!t) return null;
    const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    if (t.dead || t.vehicle || t.removed || this.isDown || d > 4 || (this.lungeT <= 0 && (!guardUp || t.isDown))) { this.meleeLock = null; return null; }
    const reach = this.lungeR || 1.0;
    if (this.lungeT > 0 && this.lungeV > 0 && d > reach) {
      const v = Math.min(this.lungeV * dt, d - reach);
      this.moveSafe((dx / d) * v, (dz / d) * v);
    }
    return t;
  }

  meleeHit(w, counter = false) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let best = null, bd = 99;
    for (const a of G.chars) {
      if (a === this || a.vehicle || a.dead) continue;
      const dx = a.pos.x - this.pos.x, dz = a.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > w.range || Math.abs(a.pos.y - this.pos.y) > 1.2) continue;
      if ((dx * fx + dz * fz) / (d || 1) < 0.45) continue;
      // no punching through walls
      if (!G.world.statics.los(this.pos.x, this.pos.y + 1.3, this.pos.z, a.pos.x, a.pos.y + 1.3, a.pos.z, true)) continue;
      if (d < bd) { bd = d; best = a; }
    }
    if (best) {
      // how the blow lands: a hook turns the head away, straights snap it back, an uppercut lifts it; heavier ones
      // rock harder
      const kind = this.human.s.punchKind, B = BLOW[kind] || BLOW.jab;
      // read in time (not a counter): slipped - a miss, and they come straight back at you - or taken on the guard,
      // which does next to nothing
      if (!counter && best.evading && best.evading()) {
        if (G.audio) G.audio.whoosh(best.pos.x, best.pos.y + 1.5, best.pos.z);
        if (best.onEvaded) best.onEvaded(this);
        return;
      }
      if (!counter && best.blockingFrom && best.blockingFrom(this.pos)) {
        best.health = Math.max(1, best.health - w.dmg * B.dmg * 0.12);
        if (best.human) best.human.blockHit(B.pow);
        G.hitStop = 0.03;
        if (G.audio) G.audio.impact(0.25, best.pos.x, best.pos.y + 1.4, best.pos.z, 'body');
        G.cam.shake(0.05);
        if (best.onBlocked) best.onBlocked(this, kind);
        if (G.police) G.police.crime(best.isCop ? 'hitcop' : 'assault', best.pos.x, best.pos.z);
        return;
      }
      best.damage(w.dmg * B.dmg * (counter ? 2.3 : 1) * (G.cheats.superJump ? 3 : 1), this, fx, fz);
      if (best.human) best.human.hitReact(B.side, B.pow * (counter ? 1.35 : 1));
      // down when worn out: a fresh opponent soaks a couple of blows, a hurt one goes over on a heavy punch (a
      // clean counter drops most people); each knockout goes down its own way
      const hurt = best.health / (best.maxHealth || 100);
      const down = best.health < 35 || (hurt < 0.6 && Math.random() < B.ko) || G.cheats.superJump || (counter && (hurt < 0.8 || Math.random() < 0.45));
      const kb = counter ? 4.4 : 3.6;
      if (down) best.knock(fx * kb, kind === 'upper' ? 2.5 : 1.8, fz * kb, 0, this, this.koFall(kind));
      else if (!best.isPlayer) best.stagger(kind, fx, fz);
      // a few frames of hit-stop sell the impact
      G.hitStop = B.stop * (counter ? 1.9 : 1);
      if (G.audio) G.audio.punch(best.pos.x, best.pos.z);
      if (best.onPunched && !best.isCop && !best.isThug && !best.storyId) best.onPunched(this);
      else if (best.onShot) best.onShot(this);
      if (best.say && (best.isCop || best.state !== 'fight')) best.say(best.isCop ? 'copFreeze' : 'punched', { priority: 2, cooldown: 5000 });
      if (G.police) G.police.crime(best.isCop ? 'hitcop' : 'assault', best.pos.x, best.pos.z);
      G.cam.shake(B.shake * (counter ? 1.6 : 1));
      return;
    }
    // punch cars
    for (const v of G.vehicles) {
      const [px, pz] = [this.pos.x + fx * 1.2, this.pos.z + fz * 1.2];
      const dx = px - v.x, dz = pz - v.z;
      if (dx * dx + dz * dz < v.halfL * v.halfL) { v.damage(6); if (G.audio) G.audio.impact(0.2, px, this.pos.y + 1, pz, 'metal'); break; }
    }
  }

  updateDriving(dt, ui) {
    const I = G.input;
    const v = this.vehicle;
    if (v.removed) { this.vehicle = null; this.state = 'foot'; this.hidden = false; return; }
    const up = ui ? 0 : (I.isDown('KeyW') ? 1 : 0);
    const down = ui ? 0 : (I.isDown('KeyS') ? 1 : 0);
    v.inThrottle = up;
    v.inBrake = down;
    v.inSteer = ui ? 0 : I.axis('KeyA', 'KeyD');
    v.inHandbrake = !ui && I.isDown('Space');
    v.inBoost = !ui && (I.isDown('ShiftLeft') || I.isDown('ShiftRight'));
    if (!ui && I.hit('KeyH') && G.audio) G.audio.horn(v.x, v.z, true);
    if (!ui && I.hit('KeyR') && G.audio) G.audio.nextStation();
    if (!ui && I.hit('KeyF')) { this.exitVehicle(); return; }
    // tank: the turret follows the camera, left click fires the main gun
    if (v.spec.tank) {
      v.turretYaw = dampAngle(v.turretYaw ?? v.heading, G.cam.yaw + Math.PI, 2.2, dt);
      this.tankCd = Math.max(0, (this.tankCd || 0) - dt);
      if (!ui && I.mPressed[0] && this.tankCd <= 0) {
        this.tankCd = 2.2;
        const sy = Math.sin(v.turretYaw), cy = Math.cos(v.turretYaw);
        const my = v.y + 2.0, mx = v.x + sy * 6.3, mz = v.z + cy * 6.3;
        const el = clamp(-G.cam.pitch * 0.6 + 0.05, -0.15, 0.35);
        G.weapons.launch(this, TANK_SHELL, mx, my, mz, sy * Math.cos(el), Math.sin(el), cy * Math.cos(el));
        v.vx -= sy * 1.5; v.vz -= cy * 1.5;
        if (G.cam) G.cam.shake(0.45);
        if (G.fx) G.fx.smoke(mx, my, mz, 0.4, 2.2);
      }
    }
    // drive-by: shoot sideways with one-handed guns
    const w = this.weapon;
    if (!ui && !v.spec.tank && (w.id === 'pistol' || w.id === 'smg') && (w.auto ? I.mb[0] : I.mPressed[0]) && this.cooldown <= 0) {
      this.cooldown = 1 / w.rate;
      const inClip = this.inv.clip[w.id] || 0;
      if (inClip > 0) {
        if (!G.cheats.infAmmo) this.inv.clip[w.id] = inClip - 1;
        G.cam.aimDir(_d);
        const side = (_d.x * Math.cos(v.heading) - _d.z * Math.sin(v.heading)) > 0 ? 1 : -1;
        const [mxx, mzz] = v.local(side * (v.halfW + 0.3), 0.2);
        G.weapons.fire(this, w, mxx, v.y + v.spec.beltF + 0.2, mzz, _d.x, _d.y, _d.z, G.camera.position, 1.6);
      } else if ((this.inv.ammo[w.id] || 0) > 0 || G.cheats.infAmmo) {
        const take = G.cheats.infAmmo ? w.clip : Math.min(w.clip, this.inv.ammo[w.id]);
        this.inv.clip[w.id] = take; if (!G.cheats.infAmmo) this.inv.ammo[w.id] -= take;
      }
    }
    if (!ui) for (const ww of WEAPONS) if (I.hit('Digit' + ww.key) && this.inv.has(ww.id)) this.equip(ww.id);
    this.stats.distance += v.speed * dt;
    // auto-eject from sinking / burning cars
    if (v.sinking > 2.5) { this.exitVehicle(true); this.pos.y = -0.6 - 1.3; this.syncMesh(); return; }
    if (v.isHeli || !v.seat) { this.pos.set(v.x, v.y, v.z); this.heading = v.heading; this.syncMesh(); return; }
    const seat = this.carPoint(v, v.seat.x, v.seat.y - 0.5, v.seat.z);
    this.pos.copy(seat);
    this.heading = v.heading;
    this.hidden = false;
    // both hands on the wheel (realbody.solveWheel): its rim in the body's own frame (the body sits half a metre
    // under the seat point, turned with the car) and how far it's turned
    let wheel = null;
    if (v.rim) {
      wheel = this.wheelGrip || (this.wheelGrip = { c: new THREE.Vector3(), a: new THREE.Vector3(), r: 0, turn: 0 });
      const rc = v.rim.c, st = v.seat;
      wheel.c.set(rc[0] - st.x, rc[1] - (st.y - 0.5), rc[2] - st.z);
      wheel.a.fromArray(v.rim.a); wheel.r = v.rim.r; wheel.turn = v.isBoat ? -(v.steer || 0) * 0.38 : -(v.steer || 0) * 6.5;
    }
    this.human.animate(dt, { speed: 0, grounded: true, sit: true, steer: v.inSteer, wheel, straddle: !!v.isBoat });
    if (this.gun) this.gun.visible = false;
    this.syncMesh();
    const r = this.human.root;
    r.rotation.x = v.pitch + v.visPitch;
    r.rotation.z = -v.visRoll;
    this.human.setHeadVisible(G.cam.mode !== 2);
  }

  updateExitSeq(dt) {
    const q = this.seq, v = q.v;
    if (!v || v.removed) { this.seq = null; this.vehicle = null; this.state = 'foot'; this.hidden = false; return; }
    q.t += dt;
    v.inThrottle = 0; v.inBrake = 1; v.inHandbrake = true; v.inSteer = 0; v.parkBrake = true;
    const st = v.seat;
    const [dx, dz] = v.local(v.doorPoint.x, v.doorPoint.z);
    const seat = this.carPoint(v, st.x, st.y - 0.5, st.z);
    if (q.stage === 'open') {
      this.pos.copy(seat); this.heading = v.heading;
      this.human.animate(dt, { speed: 0, grounded: true, sit: true });
      if (q.t > 0.38) { q.stage = 'out'; q.t = 0; this.human.action('enter', 0.65); }
    } else {
      const k = Math.min(1, q.t / 0.65), e = k * k * (3 - 2 * k);
      this.pos.x = lerp(seat.x, dx, e); this.pos.z = lerp(seat.z, dz, e);
      this.pos.y = lerp(seat.y, groundHeight(dx, dz), e);
      const faceOut = v.doorPoint.x < 0 ? Math.atan2(-Math.cos(v.heading), Math.sin(v.heading)) : Math.atan2(Math.cos(v.heading), -Math.sin(v.heading));
      this.heading = dampAngle(this.heading, k < 0.5 ? v.heading : faceOut, 8, dt);
      this.human.animate(dt, { speed: 0, grounded: true, sit: k < 0.45 });
      if (k >= 1) {
        this.seq = null;
        this.vehicle = null;
        this.state = 'foot';
        this.hidden = false;
        v.driver = null;
        v.inBrake = 0; v.inHandbrake = true;
        setTimeout(() => { v.doorTarget = 0; if (G.audio) G.audio.door(v.x, v.z); }, 380);
        this.vel.set(0, 0, 0);
        this.human.setHeadVisible(true);
        if (this.gun) this.gun.visible = true;
      }
    }
    this.syncMesh();
    if (q.stage === 'open' || (this.seq && q.t < 0.3)) { const r = this.human.root; r.rotation.x = v.pitch + v.visPitch; r.rotation.z = -v.visRoll; }
  }
}
