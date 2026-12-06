// Shared character physics: walking with collisions (buildings, props, cars, other people), gravity,
// swimming, knock-downs with a simple tumble, hit spheres for bullets.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { GRAVITY } from '../core/config.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { swellHeight } from '../world/swell.js';
import { BLOW } from './humanoid.js';
import { endGrab, release } from '../combat/grapple.js';

const _mh = {}; // scratch raycast hit for moveSafe
const HALF_PI = Math.PI / 2;

export class Actor {
  constructor(human) {
    this.human = human;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.health = 100;
    this.maxHealth = 100;
    this.armor = 0;
    this.radius = 0.33;
    this.height = 1.8;
    this.grounded = true;
    this.swimming = false;
    this.downT = 0;          // seconds remaining lying down
    this.lie = 0;            // 0 upright .. 1 lying
    this.lieDir = 1;         // +1 on back, -1 on face
    this.dead = false;
    this.speedNow = 0;
    this.lastHitBy = null;
    this.vehicle = null;
    this.hidden = false;
    this.isPlayer = false;
  }

  get isDown() { return this.downT > 0 || this.dead; }

  // opt: { kind: 'hit' | 'ko' | 'air' | 'spin', spin: turn rate in the air (rad/s), lie: -1 face down / 1 on the back
  // (left out: whichever way the blow pushes them) }
  knock(vx, vy, vz, dmg = 0, by = null, opt = null) {
    if (this.vehicle) return;
    // (off their feet: no holding on and no being held)
    if (this.grab) endGrab(this);
    if (this.heldBy) release(this);
    const going = this.fall && this.lie > 0.05; // (already on the way down or lying: it carries on as it is)
    this.vel.set(vx, vy, vz);
    this.grounded = false;
    this.downT = Math.max(this.downT, 2.2 + Math.random());
    if (!going) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      this.lieDir = opt && opt.lie ? opt.lie : (vx * fx + vz * fz) > 0 ? -1 : 1;
      this.startFall(vx, vy, vz, opt && opt.kind);
    }
    if (opt && opt.spin) this.fall.spin = opt.spin;
    else if (!going && vy > 3.2) this.fall.spin = (Math.random() - 0.5) * 5; // thrown: some turn in the air
    if (dmg > 0) this.damage(dmg, by, vx, vz);
  }

  // a fall: the body topples over its feet - slowly at first, faster the further it leans (gravity) - hits the
  // ground, bounces a little and settles; in the air it turns at the rate the blow gave it. a = angle over (0
  // upright .. pi/2 flat), v = its rate, e = how much it bounces back
  startFall(vx = 0, vy = 0, vz = 0, kind) {
    const hs = Math.hypot(vx, vz);
    if (!kind) kind = vy > 3.2 ? 'air' : 'hit';
    // (out cold the legs give at once: it goes over with less of a push behind it, but it doesn't stand there)
    const limp = kind === 'ko' || kind === 'limp';
    this.fall = {
      a: this.lie * HALF_PI, v: limp ? 1.0 + Math.random() * 0.5 + Math.min(1.5, hs * 0.25) : 0.6 + Math.min(4.5, hs * 0.6),
      spin: 0, e: 0.2 + Math.random() * 0.15, n: 0, cd: 0,
    };
    if (this.human && this.human.beginFall) this.human.beginFall(kind, this.lieDir);
  }

  // the body hits the ground (k 0..1): a thud, and the limbs and head carry on into it and bounce
  landHit(k) {
    const F = this.fall;
    if (!F || F.cd > 0) return; // (one thud per landing)
    F.cd = 0.12;
    if (this.human && this.human.landImpact) this.human.landImpact(k);
    if (G.audio && k > 0.15) G.audio.impact(Math.min(1, k * 0.9), this.pos.x, this.pos.y + 0.3, this.pos.z, 'body');
    if (this.isPlayer && G.cam && k > 0.3) G.cam.shake(0.1 + k * 0.2);
  }

  // rocked by a punch thrown along (fx, fz): carried back a step - a hook knocks the body round to the side -
  // and the momentum dies away over the stagger (the legs walk it out backwards)
  stagger(kind, fx, fz) {
    if (this.vehicle || this.isDown) return;
    const B = BLOW[kind] || BLOW.jab;
    let ax = fx, az = fz;
    if (kind === 'hook') { ax = fx * 0.5 - fz * 0.85; az = fz * 0.5 + fx * 0.85; const l = Math.hypot(ax, az); ax /= l; az /= l; }
    this.staggerT = B.pushT; this.vel.x = ax * B.push; this.vel.z = az * B.push;
  }

  damage(amount, by = null, dx = 0, dz = 0) {
    if (this.dead || amount <= 0) return;
    if (this.armor > 0) {
      const ab = Math.min(this.armor, amount * 0.7);
      this.armor -= ab;
      amount -= ab;
    }
    this.health -= amount;
    this.lastHitBy = by;
    if (this.grab && this.grab.ph === 'reach') endGrab(this); // (hit while the hands were going out)
    if (dx || dz) { this.hitDx = dx; this.hitDz = dz; } // (which way a fatal hit sends the body over)
    this.human.hitReact(0, 0.6);
    if (this.health <= 0) { this.health = 0; this.die(by); }
  }

  die() {
    this.dead = true;
    this.downT = 999;
  }

  // A body falls by pivoting on the feet, so it lies ~1.8 m out in the fall direction. Knocked down facing a wall
  // (cornered and punched), that length went straight through the wall. Make room: slide the feet back from the
  // wall, or in a tight spot turn the body towards the most open direction.
  fitLyingBody() {
    if (this.lie < 0.02 || this.fitT > 0.6) return;
    this.fitT = (this.fitT || 0) + 1 / 60;
    const L = 1.8 * (this.human ? this.human.scale : 1);
    const p = this.pos;
    const free = (h) => {
      const s = -this.lieDir, bx = Math.sin(h) * s, bz = Math.cos(h) * s;
      let t = L;
      for (const hy of [0.25, 0.6]) if (G.world.statics.raycast(p.x, p.y + hy, p.z, bx, 0, bz, L, _mh)) t = Math.min(t, _mh.t);
      return [t, bx, bz];
    };
    let [t, bx, bz] = free(this.heading);
    if (t >= L - 0.05) return;
    const behind = free(this.heading + Math.PI)[0];
    if (t + behind < L) {
      // not enough room this way at all: lie along whichever direction is most open
      let best = this.heading, bt = t;
      for (const k of [1, 2, 3]) { const h = this.heading + (k * Math.PI) / 2, [tt] = free(h); if (tt > bt) { bt = tt; best = h; } }
      this.heading = best;
      [t, bx, bz] = free(best);
    }
    this.moveSafe(-bx * (L - t + 0.05), -bz * (L - t + 0.05));
  }

  // getting up off the ground like a person, not a plank swinging up on its heels: from the back - sit up, draw the
  // knees in, stand; face down - push up to hands and knees, one foot forward, stand. The body gets up where its
  // hips lay; syncMesh places it by the hips while the humanoid poses the limbs ('getup' action).
  beginGetUp() {
    if (this.lie < 0.6 || !this.human || this.vehicle) return; // barely went down: the quick recovery is fine
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const hip = (this.human.baseHipY || 0.95) * (this.human.scale || 1);
    const hx = this.pos.x - this.lieDir * fx * hip, hz = this.pos.z - this.lieDir * fz * hip;
    this.getup = { t: 0, dir: this.lieDir, hx, hz, gy: this.pos.y };
    this.pos.x = hx; this.pos.z = hz;
    this.lie = 0; this.fitT = 0; this.fall = null;
    this.vel.set(0, 0, 0);
    this.human.s.downW = 0;
    this.human.s.getDir = this.lieDir;
    this.human.action('getup', GETUP_T);
    this.human.s.actW = 1; // (takes over from the lying pose at once)
  }

  // horizontal move that stops at walls instead of tunnelling into them. A push or knock-back that carries the
  // body past a thin wall's midline would otherwise be resolved out the FAR side (through the wall).
  moveSafe(dx, dz) {
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const p = this.pos, r = this.radius || 0.3;
    const ux = dx / len, uz = dz / len;
    let t = len;
    for (const hy of [0.35, 1.1]) {
      if (G.world.statics.raycast(p.x, p.y + hy, p.z, ux, 0, uz, len + r, _mh)) t = Math.min(t, Math.max(0, _mh.t - r - 0.02));
    }
    p.x += ux * t; p.z += uz * t;
  }

  // movement with collisions. desired horizontal velocity (dvx, dvz) and acceleration
  physics(dt, dvx, dvz, accel) {
    const p = this.pos;
    const lowG = G.cheats.lowGrav && this.isPlayer ? 0.3 : 1;
    if (this.downT > 0 || this.dead) {
      // knocked down again (or killed) while getting up: the get-up is over, the body goes down from here
      if (this.getup) {
        this.getup = null; if (this.human && this.human.s.act === 'getup') this.human.s.act = null;
        this.lie = Math.max(this.lie, 0.35); if (this.fall) this.fall.a = this.lie * HALF_PI;
      }
      // killed where they stood: they go over the way the shot pushed them, limp
      if (!this.fall) {
        const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        if (this.hitDx || this.hitDz) this.lieDir = (this.hitDx * fx + this.hitDz * fz) > 0 ? -1 : 1;
        this.startFall(0, 0, 0, this.dead && Math.random() < 0.6 ? 'limp' : 'hit');
      }
      const F = this.fall;
      F.cd = Math.max(0, F.cd - dt);
      // tumbling body
      const gy = Math.max(groundHeight(p.x, p.z, p.y), G.world.statics.floorAt(p.x, p.z, p.y));
      this.vel.y -= GRAVITY * dt * lowG;
      if (this.grounded) { const f = Math.max(0, 1 - 6 * dt); this.vel.x *= f; this.vel.z *= f; }
      p.y += this.vel.y * dt;
      const ox = p.x, oz = p.z;
      this.moveSafe(this.vel.x * dt, this.vel.z * dt);
      // knocked into a wall: stop sliding along into it
      if (Math.abs(p.x - ox - this.vel.x * dt) + Math.abs(p.z - oz - this.vel.z * dt) > 1e-4) { this.vel.x *= 0.3; this.vel.z *= 0.3; }
      if (p.y <= gy) {
        // coming down out of the air already over: that's the body hitting the ground
        if (!this.grounded && this.vel.y < -2 && F.a > 1.0) this.landHit(Math.min(1, -this.vel.y / 10));
        p.y = gy; if (this.vel.y < -3) this.vel.y *= -0.25; else this.vel.y = 0; this.grounded = true;
      }
      // going over: gravity turns it about the feet while they're on the ground (harder the further over it is);
      // flat, it bounces back up a little if it came down hard, a second smaller bounce, then lies still
      if (F.a < HALF_PI || F.v < 0) {
        if (this.grounded) F.v += 11 * Math.sin(Math.max(0.12, F.a)) * dt;
        F.a += F.v * dt;
        if (F.a >= HALF_PI) {
          F.a = HALF_PI;
          if (this.grounded && F.v > 1.3 && F.n < 3) { this.landHit(Math.min(1, F.v / 6)); F.v = -F.v * F.e; F.n++; }
          else F.v = 0;
        }
      }
      // turning round on the way (a hook, a car): the ground stops it quickly
      if (F.spin) {
        this.heading += F.spin * dt;
        F.spin *= Math.exp(-(this.grounded && F.a > 1.4 ? 7 : 0.5) * dt);
        if (Math.abs(F.spin) < 0.05) F.spin = 0;
      }
      this.lie = F.a / HALF_PI;
      this.fitLyingBody();
      if (this.dead && !this.pooled && this.lie > 0.95 && this.grounded && G.fx) {
        this.pooled = true;
        const s = -this.lieDir, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        G.fx.bloodPool(p.x + fx * 0.85 * s, p.z + fz * 0.85 * s, 1.6 + Math.random() * 1.0);
      }
      if (!this.dead) this.downT -= dt;
      if (this.downT <= 0) { this.downT = 0; if (!this.dead) this.beginGetUp(); }
    } else {
      if (this.getup) { this.getup.t += dt; if (this.getup.t >= GETUP_T) this.getup = null; dvx = 0; dvz = 0; }
      this.lie = Math.max(0, this.lie - dt * 2.5);
      if (this.lie <= 0) { this.fitT = 0; this.fall = null; }
      const a = this.grounded ? accel : accel * 0.18;
      const k = Math.min(1, a * dt);
      this.vel.x += (dvx - this.vel.x) * k;
      this.vel.z += (dvz - this.vel.z) * k;
      const gy = Math.max(groundHeight(p.x, p.z, p.y), G.world.statics.floorAt(p.x, p.z, p.y));
      const water = gy < SEA_LEVEL - 1.25;
      const sw = water ? swellHeight(p.x, p.z, G.time, (G.atmos && G.atmos.w && G.atmos.w.wet) || 0) : 0;   // bobbing on the swell
      if (water && p.y < SEA_LEVEL - 1.2 + sw) {
        this.swimming = true;
        p.y = damp(p.y, SEA_LEVEL - 1.32 + sw, 6, dt);
        this.vel.y = 0;
        this.grounded = true;
      } else {
        this.swimming = false;
        this.vel.y -= GRAVITY * dt * lowG;
        const ny = p.y + this.vel.y * dt;
        if (ny <= gy + 0.02 && this.vel.y <= 0) {
          if (!this.grounded && this.vel.y < -15) this.damage((-this.vel.y - 15) * 9, null);
          p.y = gy; this.vel.y = 0; this.grounded = true;
        } else if (this.grounded && ny > gy && gy > p.y - 0.5 && this.vel.y <= 0) {
          // walking down small steps / slopes: stick to ground
          p.y = gy; this.vel.y = 0;
        } else {
          p.y = ny;
          this.grounded = false;
        }
      }
      // step up curbs
      const gy2 = Math.max(groundHeight(p.x + this.vel.x * dt, p.z + this.vel.z * dt, p.y), G.world.statics.floorAt(p.x + this.vel.x * dt, p.z + this.vel.z * dt, p.y));
      if (this.grounded && gy2 > p.y && gy2 - p.y < 0.5) p.y = gy2;
      else if (gy2 - p.y >= 0.5) { this.vel.x = 0; this.vel.z = 0; }
      this.moveSafe(this.vel.x * dt, this.vel.z * dt);
    }
    this.speedNow = Math.hypot(this.vel.x, this.vel.z);
    // static collisions
    G.world.statics.resolveCircle(p, p.y, this.height, this.radius);
    // vehicles
    for (const v of G.vehicles) {
      const dx = p.x - v.x, dz = p.z - v.z;
      if (dx * dx + dz * dz > (v.halfL + 1.2) ** 2) continue;
      if (p.y > v.y + v.spec.roofY + 0.1 || p.y + this.height < v.y) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const rx = -fz, rz = fx;
      const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
      const R = this.radius;
      if (Math.abs(lf) > v.halfL + R || Math.abs(lr) > v.halfW + R) continue;
      // standing on roof?
      if (p.y > v.y + v.spec.roofY - 0.35 && this.vel.y <= 0) { p.y = v.y + v.spec.roofY; this.vel.y = 0; this.grounded = true; continue; }
      const penF = v.halfL + R - Math.abs(lf), penR = v.halfW + R - Math.abs(lr);
      let nx, nz, pen;
      if (penF < penR) { nx = fx * Math.sign(lf); nz = fz * Math.sign(lf); pen = penF; }
      else { nx = rx * Math.sign(lr); nz = rz * Math.sign(lr); pen = penR; }
      // relative speed of the car toward the person
      const pcx = v.x + fx * Math.max(-v.halfL, Math.min(v.halfL, lf)), pcz = v.z + fz * Math.max(-v.halfL, Math.min(v.halfL, lf));
      const vcx = v.vx + v.av * (pcz - v.z), vcz = v.vz - v.av * (pcx - v.x);
      const closing = vcx * nx + vcz * nz;
      if (closing > 4.5 && !this.isDown) {
        const sp = Math.hypot(v.vx, v.vz);
        // (clipped off-centre, the body is spun round as it goes)
        const tang = vcx * -nz + vcz * nx;
        this.knock(v.vx * 0.9 + nx * 2, 2.5 + sp * 0.15, v.vz * 0.9 + nz * 2, sp * 5.5, v.driver === 'player' ? 'player' : v,
          { kind: sp > 4.7 ? 'air' : 'hit', spin: clamp(tang * 0.35, -7, 7) + (Math.random() - 0.5) * 2 });
        v.vx *= 0.93; v.vz *= 0.93;
        if (G.audio) G.audio.impact(Math.min(1, sp / 20), p.x, p.y + 1, p.z, 'body');
        if (G.fx && sp > 7) G.fx.blood(p.x, p.y + 1, p.z, nx, 0.3, nz, Math.min(2, sp / 12));
        if (v.driver === 'player' && G.police && !this.isPlayer) G.police.crime(this.isCop ? 'hitcop' : 'runover', p.x, p.z);
        if (this.onHitByCar) this.onHitByCar(v);
        if (v.driver === 'player') this.pendingLine = 'hitByCar';
      }
      p.x += nx * pen; p.z += nz * pen;
    }
  }

  // ray vs character spheres; returns t or -1
  rayHit(ox, oy, oz, dx, dy, dz, maxT) {
    const p = this.pos;
    let best = -1, part = null;
    const test = (cx, cy, cz, r, name) => {
      const lx = ox - cx, ly = oy - cy, lz = oz - cz;
      const b = lx * dx + ly * dy + lz * dz;
      const c = lx * lx + ly * ly + lz * lz - r * r;
      const disc = b * b - c;
      if (disc < 0) return;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxT) return;
      if (best < 0 || t < best) { best = t; part = name; }
    };
    if (this.lie > 0.5) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const s = -this.lieDir;
      test(p.x + fx * 0.8 * s, p.y + 0.2, p.z + fz * 0.8 * s, 0.4, 'body');
      test(p.x + fx * 0.25 * s, p.y + 0.2, p.z + fz * 0.25 * s, 0.35, 'legs');
    } else {
      const sc = this.human.scale;
      test(p.x, p.y + 1.66 * sc, p.z, 0.14, 'head');
      test(p.x, p.y + 1.25 * sc, p.z, 0.28, 'body');
      test(p.x, p.y + 0.75 * sc, p.z, 0.25, 'body');
      test(p.x, p.y + 0.35 * sc, p.z, 0.22, 'legs');
    }
    this.lastPart = part;
    return best;
  }

  syncMesh() {
    const r = this.human.root;
    r.rotation.order = 'YXZ';
    r.rotation.y = this.heading;
    r.visible = !this.hidden;
    if (this.getup && this.human.s.act === 'getup') {
      // placed by the hips: they rise along the get-up's own height curve while the body pitches up around them
      const g = this.getup, sc = this.human.scale || 1, base = (this.human.baseHipY || 0.95) * sc;
      const a = getupPitch(g.t, g.dir);
      r.rotation.x = a;
      const hipH = getupHipHeight(g.t, g.dir, base);
      const hy = this.human.pb.hips.position.y * sc; // the pose's own hip height above the root
      // root = hips - R * (0, hy, 0); R = yaw(heading) * pitch(a)
      const cy = Math.cos(a) * hy, cz = Math.sin(a) * hy, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      r.position.set(g.hx - fx * cz, g.gy + hipH - cy, g.hz - fz * cz);
      return;
    }
    r.position.copy(this.pos);
    r.position.y += this.lie * 0.14;
    r.rotation.x = -this.lie * this.lieDir * Math.PI / 2;
  }
}
// the get-up's timing (shared by the root placement here and the limbs in the humanoid)
export const GETUP_T = 1.25;
const easeIO = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// body pitch: from lying (on the back -pi/2, face down +pi/2) to upright - sitting up (0.42 s) / pushing up (0.48 s)
export function getupPitch(t, dir) {
  return dir > 0 ? -(Math.PI / 2) * (1 - easeIO(t / 0.42)) : (Math.PI / 2) * (1 - easeIO(t / 0.48));
}
// hips above the ground: on it while sitting up, then up through a crouch to standing
export function getupHipHeight(t, dir, base) {
  const K = dir > 0 ? [[0, 0.14], [0.42, 0.15], [0.8, 0.46 * base / 0.95], [GETUP_T, base]] : [[0, 0.14], [0.48, 0.56 * base / 0.95], [0.84, 0.48 * base / 0.95], [GETUP_T, base]];
  if (t <= 0) return K[0][1];
  for (let i = 1; i < K.length; i++) if (t <= K[i][0]) { const k = easeIO((t - K[i - 1][0]) / (K[i][0] - K[i - 1][0])); return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * k; }
  return base;
}
