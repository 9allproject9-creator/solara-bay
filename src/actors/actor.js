// Shared character physics: walking with collisions (buildings, props, cars, other people), gravity,
// swimming, knock-downs with a simple tumble, hit spheres for bullets.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { GRAVITY } from '../core/config.js';
import { clamp, damp, dampAngle, wrapAngle } from '../core/math.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';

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

  damage(amount, by = null, dx = 0, dz = 0) {
    if (this.dead || amount <= 0) return;
    if (this.armor > 0) {
      const ab = Math.min(this.armor, amount * 0.7);
      this.armor -= ab;
      amount -= ab;
    }
    this.health -= amount;
    this.lastHitBy = by;
    this.human.hitReact();
    if (this.health <= 0) { this.health = 0; this.die(by); }
  }

  die() {
    this.dead = true;
    this.downT = 999;
  }

  // movement with collisions. desired horizontal velocity (dvx, dvz) and acceleration
  physics(dt, dvx, dvz, accel) {
    const p = this.pos;
    const lowG = G.cheats.lowGrav && this.isPlayer ? 0.3 : 1;
    if (this.downT > 0 || this.dead) {
      // tumbling body
      const gy = Math.max(groundHeight(p.x, p.z), G.world.statics.floorAt(p.x, p.z, p.y));
      this.vel.y -= GRAVITY * dt * lowG;
      if (this.grounded) { const f = Math.max(0, 1 - 6 * dt); this.vel.x *= f; this.vel.z *= f; }
      p.addScaledVector(this.vel, dt);
      if (p.y <= gy) { p.y = gy; if (this.vel.y < -3) this.vel.y *= -0.25; else this.vel.y = 0; this.grounded = true; }
      this.lie = Math.min(1, this.lie + dt * 3.2);
      if (this.dead && !this.pooled && this.lie > 0.95 && this.grounded && G.fx) {
        this.pooled = true;
        const s = -this.lieDir, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        G.fx.bloodPool(p.x + fx * 0.85 * s, p.z + fz * 0.85 * s, 1.6 + Math.random() * 1.0);
      }
      if (!this.dead) this.downT -= dt;
      if (this.downT <= 0) this.downT = 0;
    } else {
      this.lie = Math.max(0, this.lie - dt * 2.5);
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
      p.x += this.vel.x * dt;
      p.z += this.vel.z * dt;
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
    r.position.copy(this.pos);
    r.position.y += this.lie * 0.14;
    r.rotation.order = 'YXZ';
    r.rotation.y = this.heading;
    r.rotation.x = -this.lie * this.lieDir * Math.PI / 2;
    r.visible = !this.hidden;
  }
}
