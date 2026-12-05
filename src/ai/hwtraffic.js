// Traffic on the Oversea Highway (world/highway.js). About 630 cars run the whole 16 km loop all the time as light
// "slots" (a lane, a place along it, a speed) that follow each other in one dimension. Within ~620 m of the player
// a slot becomes a real car (vehicles/fleet: full physics, crashes, carjacking) driven by HwDriver: pure pursuit
// along its lane, keeping a time gap to whatever is ahead, changing lanes round slower traffic. Past ~800 m it goes
// back to being a slot. Slots far away are drawn as simple cars, and at night every car on the loop shows its
// headlights and tail lights as glow points, so the far side of the bay carries streams of white and red.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { TRAFFIC_MIX, PAINTS } from '../vehicles/specs.js';
import { clamp, rand, pickWeighted } from '../core/math.js';
import { atmoMat } from '../engine/shaderlib.js';
import { LANE_U } from '../world/highway.js';
import { GlowPoints } from '../world/hwbuild.js';

const SPACING = [235, 165, 150];                     // mean gap per lane (inner/fast .. outer/slow), m
const VDES = [[35, 42], [29, 34], [24, 28.5]];        // cruise speeds per lane, m/s
const R_IN = 620, R_OUT = 800;                        // become a real car within / go back past (m along the road)
const HEAD = [1.0, 0.95, 0.84], TAIL = [1.0, 0.07, 0.04];
const MIX = TRAFFIC_MIX.filter(([t]) => t !== 'taxi').concat([['taxi', 4]]);
const _t = {}, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

export class HwDriver {
  constructor(tr, sl, v) {
    this.tr = tr; this.sl = sl; this.v = v;
    this.mode = 'highway';
    this.uCur = sl.dir * LANE_U[sl.lane];
    this.lcT = rand(2, 6);
    this.badT = 0;
    this.wrecked = false;
    this.aggr = rand(0.7, 1.0);
  }
  onCrash(dv) { if (dv > 5) this.wrecked = true; }

  // is lane `lane` clear from 25 m behind to 45 m ahead?
  laneFree(lane) {
    const sl = this.sl, R = this.tr.route, uC = sl.dir * LANE_U[lane];
    for (const o of this.tr.near) {
      if (o.ref === this.v) continue;
      const d = R.delta(sl.s, o.s) * sl.dir;
      if (d < -28 || d > 50) continue;
      if (Math.abs(o.u - uC) < 2.7) return false;
    }
    return true;
  }

  update(dt) {
    const v = this.v, sl = this.sl, R = this.tr.route;
    if (v.destroyed || v.sinking > 0.2) { v.inThrottle = 0; v.inBrake = 1; return; }
    const q = R.project(v.x, v.z);
    if (!q || Math.abs(q.u) > 20) this.wrecked = true;
    if (this.wrecked) { v.inThrottle = 0; v.inBrake = 0.8; v.inSteer = 0; v.inHandbrake = v.speed < 1; return; }
    sl.s = q.s;
    const dir = sl.dir, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const tdx = q.tx * dir, tdz = q.tz * dir;
    if (fx * tdx + fz * tdz < 0.6) { this.badT += dt; if (this.badT > 2.5) { this.wrecked = true; return; } } else this.badT = 0;
    const uT = dir * LANE_U[sl.lane];
    this.uCur += clamp(uT - this.uCur, -1.15 * dt, 1.15 * dt);
    const spd = v.speed;
    // pure pursuit on the lane line (the lane-change offset slides across)
    const look = clamp(spd * 0.85, 9, 40);
    R.at(q.s + dir * look, _t);
    const px = _t.x - _t.tz * this.uCur, pz = _t.z + _t.tx * this.uCur;
    const dx = px - v.x, dz = pz - v.z;
    const ang = Math.atan2(fz * dx - fx * dz, dx * fx + dz * fz);
    const ld = Math.max(1, Math.hypot(dx, dz));
    const delta = Math.atan(2 * v.spec.wb * Math.sin(ang) / ld);
    v.inSteer = clamp(-delta / v.spec.steer, -1, 1);
    // speed: cruise, keep a ~1.1 s gap to what's ahead in the lane (or the lane it's moving into)
    let vAllow = sl.vd, blocked = null;
    const half = v.halfW * 0.6 + 0.5;
    for (const o of this.tr.near) {
      if (o.ref === v) continue;
      const d = R.delta(sl.s, o.s) * dir;
      if (d <= 0 || d > 160) continue;
      if (Math.abs(o.u - this.uCur) > o.hw + half && Math.abs(o.u - uT) > o.hw + half) continue;
      const gap = d - v.halfL - o.hl;
      const ofs = Math.max(0, o.vs * dir);
      const allow = Math.min(Math.sqrt(2 * 7 * Math.max(0, gap - 4)) + ofs, ofs + (gap - 6 - ofs * 1.1) * 0.4);
      if (allow < vAllow) { vAllow = Math.max(0, allow); blocked = o; }
    }
    // stuck behind something slower: change lanes (toward the fast lane first)
    this.lcT -= dt;
    if (blocked && vAllow < sl.vd - 4 && this.lcT <= 0 && Math.abs(this.uCur - uT) < 0.3) {
      for (const cand of [sl.lane - 1, sl.lane + 1]) {
        if (cand < 0 || cand > 2 || !this.laneFree(cand)) continue;
        this.tr.moveLane(sl, cand);
        this.lcT = rand(5, 9);
        break;
      }
      if (this.lcT <= 0) this.lcT = 1.2;
    }
    // (don't floor it while the pursuit arc is tight)
    const sinA = Math.abs(Math.sin(ang));
    if (sinA > 0.05) vAllow = Math.min(vAllow, Math.max(6, Math.sqrt(7 * ld / (2 * sinA))));
    const vF = v.forwardSpeed;
    const err = vAllow - vF;
    if (err > 0) { v.inThrottle = clamp(err * 0.3, 0, 1) * this.aggr; v.inBrake = 0; }
    else { v.inThrottle = 0; v.inBrake = clamp(-err * 0.25, 0, 1); }
    v.inHandbrake = false;
    v.lightsOn = true;
  }
}

export class HwTraffic {
  constructor(hw, scene) {
    this.hw = hw; this.route = hw.route;
    const L = this.route.L;
    this.slots = [];
    this.lists = [[[], [], []], [[], [], []]];
    let id = 0;
    for (const dir of [1, -1]) for (let lane = 0; lane < 3; lane++) {
      const n = Math.floor(L / SPACING[lane]);
      for (let i = 0; i < n; i++) {
        const type = pickWeighted(MIX);
        const sl = {
          id: id++, dir, lane, s: ((i + Math.random() * 0.55) * L) / n, vd: rand(...VDES[lane]), type,
          color: type === 'taxi' ? '#f2b705' : PAINTS[Math.floor(Math.random() * PAINTS.length)], car: null,
        };
        sl.v = sl.vd;
        this.slots.push(sl);
        this.lists[dir > 0 ? 0 : 1][lane].push(sl);
      }
    }
    this.near = [];       // route coordinates of every car near the player this frame
    this.budget = 0;
    this.burst = 0;
    // far cars: a simple body and cabin
    const body = new THREE.BoxGeometry(1.86, 0.78, 4.5).translate(0, 0.72, 0);
    const cab = new THREE.BoxGeometry(1.6, 0.6, 2.3).translate(0, 1.38, -0.2);
    const geo = new THREE.BufferGeometry();
    const merged = [body, cab].map((g) => g.toNonIndexed());
    const pos = [], nrm = [];
    for (const g of merged) { pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    this.ghost = new THREE.InstancedMesh(geo, atmoMat(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.35 }), 'hwghost'), this.slots.length);
    this.ghost.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ghost.frustumCulled = false; this.ghost.matrixAutoUpdate = false;
    this.slots.forEach((sl, i) => this.ghost.setColorAt(i, _c.set(sl.color)));
    scene.add(this.ghost);
    this.lights = new GlowPoints(scene, this.slots.length * 2 + 8);
  }

  laneList(sl) { return this.lists[sl.dir > 0 ? 0 : 1][sl.lane]; }
  moveLane(sl, lane) {
    const a = this.laneList(sl), i = a.indexOf(sl);
    if (i >= 0) a.splice(i, 1);
    sl.lane = lane;
    this.laneList(sl).push(sl);
  }

  // put a slot somewhere far round the loop from (around) s
  respawnFar(sl, s) {
    const L = this.route.L;
    sl.s = this.route.wrap(s + L / 2 + (Math.random() - 0.5) * L * 0.5);
    sl.v = sl.vd;
  }

  // clear the road around (x, z) (a teleport arriving)
  clearAround(x, z, r) {
    const q = this.route.project(x, z);
    const s0 = q ? q.s : 0;
    for (const sl of this.slots) {
      let px, pz;
      if (sl.car) { px = sl.car.x; pz = sl.car.z; } else { this.route.at(sl.s, _t); px = _t.x; pz = _t.z; }
      if ((px - x) ** 2 + (pz - z) ** 2 > r * r) continue;
      if (sl.car) this.dropCar(sl);
      this.respawnFar(sl, s0);
    }
    this.burst = 2;
  }

  dropCar(sl) {
    const v = sl.car;
    sl.car = null;
    if (!v) return;
    v.hwSlot = null;
    if (!v.removed && v.driver !== 'player') { if (G.police) G.police.forget(v); G.fleet.remove(v); }
  }

  materialize(sl) {
    const R = this.route, c = R.at(sl.s, _t);
    const u = sl.dir * LANE_U[sl.lane];
    const x = c.x - c.tz * u, z = c.z + c.tx * u;
    for (const o of G.vehicles) if ((o.x - x) ** 2 + (o.z - z) ** 2 < 100) return false;
    const P = G.player;
    if ((P.pos.x - x) ** 2 + (P.pos.z - z) ** 2 < 400) return false;
    const fx = c.tx * sl.dir, fz = c.tz * sl.dir;
    const v = G.fleet.spawn(sl.type, x, z, Math.atan2(fx, fz), sl.color);
    if (!v) return false;
    v.vx = fx * sl.v; v.vz = fz * sl.v;
    v.driver = { npc: true };
    v.keep = true;
    v.hwSlot = sl;
    v.ai = new HwDriver(this, sl, v);
    v.lightsOn = true;
    sl.car = v;
    return true;
  }

  dematerialize(sl) {
    const v = sl.car, R = this.route;
    const q = R.project(v.x, v.z);
    const ok = q && v.ai && !v.ai.wrecked && !v.destroyed && v.health > v.maxHealth * 0.3;
    if (ok) {
      sl.s = q.s;
      const au = Math.abs(q.u);
      const lane = au < 5 ? 0 : au < 8.6 ? 1 : 2;
      if (lane !== sl.lane) this.moveLane(sl, lane);
      sl.v = Math.max(8, v.forwardSpeed);
    }
    const ps = q ? q.s : sl.s;
    this.dropCar(sl);
    if (!ok) this.respawnFar(sl, ps);
  }

  update(dt) {
    const R = this.route, L = R.L, P = G.player;
    const pv = P.vehicle;
    const px = pv ? pv.x : P.pos.x, pz = pv ? pv.z : P.pos.z;
    const pq = Math.max(Math.abs(px), Math.abs(pz)) > 1500 ? R.project(px, pz) : null;
    const ps = pq && Math.abs(pq.u) < 60 ? pq.s : null;
    // ---- the cars near the player in road coordinates (for the drivers) ----
    const near = this.near; near.length = 0;
    if (ps !== null) {
      for (const o of G.vehicles) {
        if (Math.abs(o.x) < 1400 && Math.abs(o.z) < 1400) continue;
        const q = R.project(o.x, o.z);
        if (!q || Math.abs(q.u) > 20) continue;
        near.push({ ref: o, s: q.s, u: q.u, vs: o.vx * q.tx + o.vz * q.tz, hw: o.halfW, hl: o.halfL });
      }
      if (!pv) { near.push({ ref: P, s: pq.s, u: pq.u, vs: 0, hw: 0.5, hl: 0.5 }); }
    }
    // ---- slots: follow in one dimension ----
    const moves = [];
    for (const lists of this.lists) for (const list of lists) {
      const dir = list.length ? list[0].dir : 1;
      for (const sl of list) { sl.p = dir > 0 ? sl.s : L - sl.s; if (sl.car) sl.v = Math.max(0, sl.car.forwardSpeed); }
      list.sort((a, b) => a.p - b.p);
      const n = list.length;
      for (let i = 0; i < n; i++) {
        const sl = list[i];
        if (sl.car) continue;
        const ld = n > 1 ? list[(i + 1) % n] : null;
        const gap = ld ? ((ld.p - sl.p + L) % L) - 5 : 1e9;
        const target = Math.min(sl.vd, Math.max(0, ld ? ld.v + (gap - 8 - ld.v * 1.1) * 0.35 : sl.vd));
        sl.v = Math.max(0, sl.v + clamp((target - sl.v) * 0.8, -7, 2.5) * dt);
        sl.s = R.wrap(sl.s + sl.dir * sl.v * dt);
        // (an occasional lane change round a slow car, out of sight)
        if (ld && gap < 70 && ld.v < sl.vd - 4 && Math.random() < dt * 0.4) {
          const cand = sl.lane > 0 && Math.random() < 0.7 ? sl.lane - 1 : sl.lane < 2 ? sl.lane + 1 : -1;
          if (cand >= 0) {
            const other = this.lists[dir > 0 ? 0 : 1][cand];
            if (!other.some((o) => { const d = (o.p - sl.p + L) % L; return d < 60 || d > L - 40; })) moves.push([sl, cand]);
          }
        }
      }
    }
    for (const [sl, cand] of moves) this.moveLane(sl, cand);
    // ---- become real cars near the player, go back to slots far away ----
    this.budget = this.burst > 0 ? 400 : 3;
    if (this.burst > 0) this.burst--;
    for (const sl of this.slots) {
      if (sl.car) {
        const v = sl.car;
        if (v.removed || v.hwSlot !== sl || v.driver === 'player' || !(v.ai instanceof HwDriver)) {
          // gone, or taken (the player carjacked it): the slot starts over far away
          if (!v.removed && v.hwSlot === sl) v.hwSlot = null;
          sl.car = null;
          this.respawnFar(sl, ps === null ? sl.s : ps);
          continue;
        }
        if (ps === null || Math.abs(R.delta(ps, sl.s)) > R_OUT) this.dematerialize(sl);
      } else if (ps !== null && this.budget > 0 && Math.abs(R.delta(ps, sl.s)) < R_IN) {
        if (this.materialize(sl)) this.budget--;
      }
    }
    // ---- draw: far cars, and everyone's lights ----
    const gm = this.ghost, lt = this.lights;
    let li = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const sl = this.slots[i];
      let x, y, z, h;
      if (sl.car) {
        const v = sl.car; x = v.x; y = v.y; z = v.z; h = v.heading;
        gm.setMatrixAt(i, _m.makeScale(0, 0, 0));
      } else if (ps !== null && Math.abs(R.delta(ps, sl.s)) < 340) {
        // (a stand-in box is for far off: close by, a car not yet made real stays unseen for its frame or two)
        gm.setMatrixAt(i, _m.makeScale(0, 0, 0));
        continue;
      } else {
        R.at(sl.s, _t);
        const u = sl.dir * LANE_U[sl.lane];
        x = _t.x - _t.tz * u; z = _t.z + _t.tx * u; y = _t.y;
        h = Math.atan2(_t.tx * sl.dir, _t.tz * sl.dir);
        _q.setFromEuler(_e.set(0, h, 0));
        gm.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q, _s));
      }
      const fx = Math.sin(h), fz = Math.cos(h);
      lt.set(li++, x + fx * 2.35, y + 0.72, z + fz * 2.35, HEAD, 1.15, 3);
      lt.set(li++, x - fx * 2.3, y + 0.8, z - fz * 2.3, TAIL, 0.85, 3);
    }
    gm.count = this.slots.length;
    gm.instanceMatrix.needsUpdate = true;
    lt.commit(li);
  }
}
