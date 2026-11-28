// Shared character physics: walking with collisions (buildings, props, cars, other people), gravity,
// swimming, knock-downs with a simple tumble, hit spheres for bullets.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { GRAVITY } from '../core/config.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';

const _mh = {}; // scratch raycast hit for moveSafe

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

  knock(vx, vy, vz, dmg = 0, by = null) {
    if (this.vehicle) return;
    this.vel.set(vx, vy, vz);
    this.grounded = false;
    this.downT = Math.max(this.downT, 2.2 + Math.random());
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    this.lieDir = (vx * fx + vz * fz) > 0 ? -1 : 1;
    if (dmg > 0) this.damage(dmg, by, vx, vz);
  }

  // rocked by a punch thrown along (fx, fz): carried back a step - a hook knocks the body round to the side -
  // and the momentum dies away over the stagger (the legs walk it out backwards)
  stagger(kind, fx, fz) {
    if (this.vehicle || this.isDown) return;
    let v = 0.75, t = 0.22, ax = fx, az = fz;
    if (kind === 'cross') { v = 2.1; t = 0.42; }
    else if (kind === 'hook') { v = 1.7; t = 0.42; ax = fx * 0.5 - fz * 0.85; az = fz * 0.5 + fx * 0.85; const l = Math.hypot(ax, az); ax /= l; az /= l; }
    this.staggerT = t; this.vel.x = ax * v; this.vel.z = az * v;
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
    this.lie = 0; this.fitT = 0;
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
      if (this.getup) { this.getup = null; if (this.human && this.human.s.act === 'getup') this.human.s.act = null; this.lie = Math.max(this.lie, 0.35); }
      // tumbling body
      const gy = Math.max(groundHeight(p.x, p.z), G.world.statics.floorAt(p.x, p.z, p.y));
      this.vel.y -= GRAVITY * dt * lowG;
      if (this.grounded) { const f = Math.max(0, 1 - 6 * dt); this.vel.x *= f; this.vel.z *= f; }
      p.y += this.vel.y * dt;
      const ox = p.x, oz = p.z;
      this.moveSafe(this.vel.x * dt, this.vel.z * dt);
      // knocked into a wall: stop sliding along into it
      if (Math.abs(p.x - ox - this.vel.x * dt) + Math.abs(p.z - oz - this.vel.z * dt) > 1e-4) { this.vel.x *= 0.3; this.vel.z *= 0.3; }
      if (p.y <= gy) { p.y = gy; if (this.vel.y < -3) this.vel.y *= -0.25; else this.vel.y = 0; this.grounded = true; }
      this.lie = Math.min(1, this.lie + dt * 3.2);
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
      if (this.lie <= 0) this.fitT = 0;
      const a = this.grounded ? accel : accel * 0.18;
      const k = Math.min(1, a * dt);
      this.vel.x += (dvx - this.vel.x) * k;
      this.vel.z += (dvz - this.vel.z) * k;
      const gy = Math.max(groundHeight(p.x, p.z), G.world.statics.floorAt(p.x, p.z, p.y));
      const water = gy < SEA_LEVEL - 1.25;
      if (water && p.y < SEA_LEVEL - 1.2) {
        this.swimming = true;
        p.y = damp(p.y, SEA_LEVEL - 1.32, 6, dt);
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
      const gy2 = Math.max(groundHeight(p.x + this.vel.x * dt, p.z + this.vel.z * dt), G.world.statics.floorAt(p.x + this.vel.x * dt, p.z + this.vel.z * dt, p.y));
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
        this.knock(v.vx * 0.9 + nx * 2, 2.5 + sp * 0.15, v.vz * 0.9 + nz * 2, sp * 5.5, v.driver === 'player' ? 'player' : v);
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
