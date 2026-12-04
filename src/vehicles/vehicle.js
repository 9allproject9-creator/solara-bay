// Vehicle rigid body on the XZ plane with a bicycle tire model (saturating slip curves, friction
// circle, weight transfer), handbrake drifts, ramps/air time, and impulse-based collisions.
import { G } from '../core/state.js';
import { CAR_GRAVITY } from '../core/config.js';
import { clamp, lerp, damp, sign, smoothstep } from '../core/math.js';
import { groundHeight, SEA_LEVEL, islandDist } from '../world/layout.js';
import { VTYPES } from './specs.js';

let NEXT_ID = 1;

function tireForce(alpha, cap, peak = 0.13) {
  const a = Math.abs(alpha);
  let f;
  if (a < peak) f = a / peak;
  else f = 1 - 0.22 * Math.min(1, (a - peak) / 0.5);
  return -Math.sign(alpha) * f * cap;
}

export class Vehicle {
  constructor(typeId, x, z, heading, color) {
    const s = VTYPES[typeId];
    this.id = NEXT_ID++;
    this.type = typeId;
    this.spec = s;
    this.color = color;
    this.x = x; this.z = z;
    this.y = groundHeight(x, z);
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.heading = heading;
    this.av = 0;
    this.steer = 0;          // actual wheel angle (left positive)
    this.inThrottle = 0; this.inBrake = 0; this.inSteer = 0; this.inHandbrake = false; this.inBoost = false;
    this.mass = s.mass;
    this.inertia = s.mass * (s.L * s.L + s.W * s.W) / 12;
    this.halfL = s.L / 2; this.halfW = s.W / 2;
    this.a = s.wb / 2 + s.wshift; this.b = s.wb / 2 - s.wshift;
    this.health = s.health;
    this.maxHealth = s.health;
    this.destroyed = false;
    this.burning = 0;          // seconds of fire before explosion
    this.driver = null;        // 'player' | ped/cop object | null
    this.ai = null;            // traffic / police controller
    this.airborne = false;
    this.airTime = 0;
    this.pitch = 0; this.roll = 0; this.visPitch = 0; this.visRoll = 0; this.bounce = 0;
    this.rockR = 0; this.rockRV = 0; this.rockP = 0; this.rockPV = 0; // (rocking on the springs after a knock from outside)
    this.alarmT = 0; this.alarmStop = null;
    this.wheelSpin = 0;
    this.rpm = 900; this.gear = 1;
    this.slip = 0;             // rear slip (for skid sound / marks)
    this.lastImpact = 0;
    this.sinking = 0;
    this.siren = false;
    this.lightsOn = false;
    this.braking = false;
    this.horn = 0;
    this.persistent = false;   // spawned by player: don't despawn when close
    this.age = 0;
    this.ax = 0; this.aLat = 0;
    this.parkBrake = false;    // set by controllers that want the car to stand still (never turns into reverse)
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdX() { return Math.sin(this.heading); }
  get fwdZ() { return Math.cos(this.heading); }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }

  // world-space point from local (lx lateral(left +), lz forward)
  local(lx, lz) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // left = -right = (fz, -fx)
    return [this.x + fz * lx + fx * lz, this.z - fx * lx + fz * lz];
  }

  damage(amount, cause = null) {
    if (this.destroyed || amount <= 0) return;
    if (this.driver === 'player' && G.cheats.god) amount *= 0.1;
    this.health -= amount;
    if (this.health <= 0 && !this.burning) {
      this.burning = 4 + Math.random() * 2.5;
      this.health = 0;
    }
  }

  explode() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.burning = 0;
    this.health = 0;
    this.vy = 7 + Math.random() * 4;
    this.y += 0.3;
    this.airborne = true;
    this.av += (Math.random() - 0.5) * 3;
    if (G.weapons) G.weapons.explosion(this.x, this.y + 0.8, this.z, 9, 1.0, this);
    if (G.fleet) G.fleet.setColor(this, 0.05);
  }

  step(h) {
    const s = this.spec;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz;
    let vR = this.vx * rx + this.vz * rz;
    const spd = Math.hypot(this.vx, this.vz);
    const dead = this.destroyed || this.sinking > 0.5;

    // ---- inputs ----
    let throttle = dead ? 0 : this.inThrottle;
    let brake = dead ? 0 : this.inBrake;
    const hb = dead ? true : this.inHandbrake;
    const maxSteer = s.steer * lerp(1, 0.32, clamp(Math.abs(vF) / 42, 0, 1));
    const target = -this.inSteer * maxSteer;
    this.steer += clamp(target - this.steer, -3.2 * h, 3.2 * h);
    const delta = this.steer;

    // held (carjack, pick-ups, exiting) or driverless cars stand still instead of reversing
    const parked = !dead && (this.parkBrake || (!this.driver && !this.ai));
    if (parked) { throttle = 0; brake = Math.max(brake, this.parkBrake || spd < 3 ? 1 : 0.3); }
    // reverse logic: brake while (almost) stopped or rolling backward => reverse throttle
    let reverse = 0;
    if (!parked && brake > 0 && vF < 1.2 && throttle < 0.05) { reverse = brake; brake = 0; }
    // (brake lights need someone at the wheel: parked cars used to glow red all day)
    this.braking = !!(this.driver || this.ai) && (brake > 0.05 || (throttle > 0.05 && vF < -0.5));
    // (reverse lamps: in reverse gear, or rolling backward with someone at the wheel)
    this.reversing = !!(this.driver || this.ai) && !dead && (reverse > 0.05 || vF < -0.8);
    if (throttle > 0 && vF < -0.5) { brake = Math.max(brake, throttle); throttle = 0; }

    // ---- forces ----
    const g = CAR_GRAVITY;
    const m = this.mass;
    const L = s.wb;
    const hcg = 0.5;
    const transfer = clamp(m * this.ax * hcg / L, -m * g * 0.35, m * g * 0.35);
    const Nf = Math.max(0, m * g * (this.b / L) - transfer);
    const Nr = Math.max(0, m * g * (this.a / L) + transfer);
    const wet = 1 - 0.18 * (G.atmos ? G.atmos.w.wet : 0);
    const surf = this.onSand ? 0.75 : 1;
    const muF = s.grip * wet * surf;
    const muR = s.grip * wet * surf * (hb ? 0.42 : 1.15);

    // engine
    let power = s.power * (G.cheats.fastCars ? 1.8 : 1) * (this.inBoost && G.cheats.fastCars ? 1.6 : 1);
    const vmax = s.vmax * (G.cheats.fastCars ? 1.35 : 1);
    let drive = 0;
    if (throttle > 0) drive = throttle * power * Math.max(0, 1 - Math.pow(Math.max(0, vF) / vmax, 2));
    if (reverse > 0) drive = -reverse * power * 0.5 * Math.max(0, 1 - Math.pow(Math.max(0, -vF) / 11, 2));
    if (this.sinking > 0) drive *= 0.2;
    const fd = s.drive === 'fwd' ? 1 : s.drive === 'awd' ? 0.4 : 0;
    let FxF = drive * fd, FxR = drive * (1 - fd);
    // brakes
    if (brake > 0 && Math.abs(vF) > 0.05) {
      const bf = brake * s.brake * -Math.sign(vF);
      FxF += bf * 0.62; FxR += bf * 0.38;
    }
    if (hb && Math.abs(vF) > 0.3) FxR += -Math.sign(vF) * muR * Nr * 0.75;
    // slip angles
    const cs = Math.cos(delta), sn = Math.sin(delta);
    const vRf = vR - this.av * this.a;
    const vRr = vR + this.av * this.b;
    const vwF = vF * cs - vRf * sn;
    const vwR = vF * sn + vRf * cs;
    const den = Math.max(Math.abs(vwF), 1.8);
    const alphaF = Math.atan2(vwR, den);
    const alphaR = Math.atan2(vRr, Math.max(Math.abs(vF), 1.8));
    let FyF = tireForce(alphaF, muF * Nf);
    let FyR = tireForce(alphaR, muR * Nr, hb ? 0.08 : 0.13);
    // friction circles
    let capF = muF * Nf, magF = Math.hypot(FxF, FyF);
    if (magF > capF && magF > 0) { const k = capF / magF; FxF *= k; FyF *= k; }
    let capR = muR * Nr, magR = Math.hypot(FxR, FyR);
    if (magR > capR && magR > 0) { const k = capR / magR; FxR *= k; FyR *= k; }
    this.slip = clamp(Math.abs(alphaR) * Math.abs(vF) / 6 + (hb ? Math.abs(vF) / 25 : 0), 0, 1.5);

    // front wheel frame: forward (cos d, -sin d), right (sin d, cos d) in car (F,R) coords
    let fF = FxF * cs + FyF * sn + FxR;
    let fR = -FxF * sn + FyF * cs + FyR;
    let torque = -this.a * (-FxF * sn + FyF * cs) + this.b * FyR;
    // drag & rolling
    fF += -vF * Math.abs(vF) * (power / (vmax * vmax)) * 0.35 - vF * m * 0.05;
    if (this.onSand) fF -= vF * m * 0.35;

    if (this.airborne) { fF = 0; fR = 0; torque = 0; }
    const aF = fF / m, aR = fR / m;
    this.ax = lerp(this.ax, aF, 0.2);
    this.aLat = lerp(this.aLat, aR, 0.2);
    this.vx += (aF * fx + aR * rx) * h;
    this.vz += (aF * fz + aR * rz) * h;
    this.av += (torque / this.inertia) * h;

    // stability assist toward kinematic yaw rate
    if (!this.airborne) {
      const wKin = (vF / L) * Math.tan(delta);
      // (aim no higher than the yaw rate the tyres can hold: at speed full lock asks for ~4x that, and
      // chasing it is what spun cars round on plain A/D; the handbrake keeps the free target for drifts)
      const wGrip = (muF * g * 0.75) / Math.max(Math.abs(vF), 1);
      const wT = hb ? wKin : clamp(wKin, -wGrip, wGrip);
      const assist = s.assist * (hb ? 0.15 : 1) * clamp(Math.abs(vF) / 4, 0, 1);
      this.av += (wT - this.av) * Math.min(1, assist * h);
      // low speed: kill lateral creep and spin
      if (spd < 2.5 && throttle < 0.05 && reverse < 0.05) {
        const k = Math.min(1, 7 * h);
        this.vx *= 1 - k * (brake > 0 || spd < 0.6 ? 1 : 0.3);
        this.vz *= 1 - k * (brake > 0 || spd < 0.6 ? 1 : 0.3);
        this.av *= 1 - k;
      }
      // lateral damping at low speed
      if (Math.abs(vF) < 4) {
        const vr2 = (this.vx * rx + this.vz * rz) * (1 - Math.min(1, 5 * h));
        const vf2 = this.vx * fx + this.vz * fz;
        this.vx = vf2 * fx + vr2 * rx; this.vz = vf2 * fz + vr2 * rz;
      }
    } else {
      this.av *= 1 - Math.min(1, 0.4 * h);
    }

    // ---- integrate ----
    const ox = this.x, oz = this.z;
    this.heading += this.av * h;
    this.x += this.vx * h;
    this.z += this.vz * h;

    // ---- vertical / terrain ----
    const fx2 = Math.sin(this.heading), fz2 = Math.cos(this.heading);
    // (the car's own height picks the deck or what lies under a bridge)
    const cy = this.y;
    let hF = groundHeight(this.x + fx2 * this.a, this.z + fz2 * this.a, cy);
    let hR = groundHeight(this.x - fx2 * this.b, this.z - fz2 * this.b, cy);
    let gh = Math.max((hF + hR) / 2, Math.max(hF, hR, groundHeight(this.x, this.z, cy)) - 0.15);
    // wall-like step (back of a ramp / high edge): block and bounce
    if (!this.airborne && gh - this.y > 0.55) {
      this.x = ox; this.z = oz;
      const sp0 = Math.hypot(this.vx, this.vz);
      this.vx *= -0.3; this.vz *= -0.3; this.av *= 0.5;
      this.onImpact(sp0 * 1.3, ox + fx * this.halfL, oz + fz * this.halfL, null);
      hF = groundHeight(this.x + fx2 * this.a, this.z + fz2 * this.a, cy);
      hR = groundHeight(this.x - fx2 * this.b, this.z - fz2 * this.b, cy);
      gh = Math.max((hF + hR) / 2, Math.max(hF, hR, groundHeight(this.x, this.z, cy)) - 0.15);
    }
    this.vy -= g * h;
    let y = this.y + this.vy * h;
    if (y <= gh) {
      if (this.airborne && this.vy < -5) {
        this.bounce = Math.min(0.25, -this.vy * 0.02);
        if (this.vy < -11) this.damage((-this.vy - 11) * 25);
        if (G.audio && this.driver === 'player') G.audio.impact(Math.min(1, -this.vy / 18), this.x, this.y, this.z, 'car');
        if (this.driver === 'player' && G.cam) G.cam.shake(Math.min(0.6, -this.vy * 0.03));
      }
      y = gh;
      const vF2 = this.vx * fx2 + this.vz * fz2;
      const slope = (hF - hR) / s.wb;
      this.vy = Math.max(0, vF2 * slope);
      if (this.airborne) this.landed = true;
      this.airborne = false;
      this.airTime = 0;
      this.pitch = damp(this.pitch, -Math.atan(slope), 18, h);
    } else {
      if (y - gh > 0.25) this.airborne = true;
      if (this.airborne) {
        this.airTime += h;
        const sp = Math.hypot(this.vx, this.vz);
        this.pitch = damp(this.pitch, -Math.atan2(this.vy, Math.max(sp, 3)) * 0.6, 1.5, h);
      }
    }
    this.y = y;

    // water
    const water = SEA_LEVEL - this.y;
    if (water > 0.5) {
      this.sinking += h;
      this.vx *= 1 - Math.min(1, 1.6 * h); this.vz *= 1 - Math.min(1, 1.6 * h); this.av *= 1 - Math.min(1, 2 * h);
      if (this.sinking > 0.1 && !this.splashed) { this.splashed = true; if (G.fx) G.fx.splash(this.x, SEA_LEVEL, this.z, 2); if (G.audio) G.audio.splash(this.x, this.z); }
    }

    // ---- visual body motion ----
    this.visPitch = damp(this.visPitch, clamp(-this.ax * 0.011, -0.07, 0.07), 7, h);
    this.visRoll = damp(this.visRoll, clamp(this.aLat * 0.016, -0.09, 0.09), 7, h);
    this.bounce = damp(this.bounce, 0, 6, h);
    this.wheelSpin += (vF / s.wr) * h;
    this.onSand = this.y < 0.14 && islandDist(this.x, this.z) > 0.5;

    // engine rpm (for audio)
    const gearTop = [0, 9, 16, 24, 33, 44, 60];
    let gr = 1;
    const av = Math.abs(vF);
    while (gr < 6 && av > gearTop[gr] * (vmax / 60)) gr++;
    this.gear = vF < -0.5 ? -1 : gr;
    const lo = gr === 1 ? 0 : gearTop[gr - 1] * (vmax / 60), hi = gearTop[gr] * (vmax / 60);
    const t = clamp((av - lo) / Math.max(1, hi - lo), 0, 1);
    const targetRpm = 900 + (throttle > 0.05 || reverse > 0.05 ? 1500 : 0) * (av < 2 ? 1 : 0) + t * 5200 * (gr === 1 ? 1 : 0.75) + (gr > 1 ? 1300 : 0);
    this.rpm = damp(this.rpm, this.airborne && throttle > 0 ? 7000 : targetRpm, 8, h);
  }

  // collision response against an immovable contact (normal points away from obstacle, toward car)
  impact(nx, nz, depth, cx, cz, obj) {
    this.x += nx * depth; this.z += nz * depth;
    const rx = cx - this.x, rz = cz - this.z;
    const vcx = this.vx + this.av * rz, vcz = this.vz - this.av * rx;
    const vn = vcx * nx + vcz * nz;
    if (vn >= 0) return 0;
    const rn = rz * nx - rx * nz;
    const invM = 1 / this.mass, invI = 1 / this.inertia;
    const e = 0.25;
    const j = -(1 + e) * vn / (invM + rn * rn * invI);
    this.vx += j * nx * invM; this.vz += j * nz * invM;
    this.av += rn * j * invI;
    // friction
    const tx = -nz, tz = nx;
    const vt = vcx * tx + vcz * tz;
    const rt = rz * tx - rx * tz;
    let jt = -vt / (invM + rt * rt * invI);
    jt = clamp(jt, -0.35 * j, 0.35 * j);
    this.vx += jt * tx * invM; this.vz += jt * tz * invM;
    this.av += rt * jt * invI;
    const dv = j * invM;
    this.onImpact(dv, cx, cz, obj, -vn * (1 + e));   // body damage follows the closing speed
    return dv;
  }

  // body damage from a hit at world point (cx, cz) with velocity change dv
  addDamage(dv, cx, cz, obj) {
    if (dv < 3.5 || this.isHeli || this.spec.tank) return;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const dx = cx - this.x, dz = cz - this.z;
    let lx = dx * fz - dz * fx, lz = dx * fx + dz * fz;           // model space: +x = left, +z = forward
    const L = this.halfL, W = this.halfW;
    const end = Math.abs(lz) / L >= Math.abs(lx) / W;
    if (end) { lz = Math.sign(lz || 1) * L; lx = clamp(lx, -W, W); } else { lx = Math.sign(lx || 1) * W; lz = clamp(lz, -L, L); }
    const ly = (this.spec.gc || 0.15) + 0.32 + Math.random() * 0.3;
    const s = Math.min(0.42, (dv - 3.5) * 0.03);
    if (!this.dents) this.dents = [];
    let merged = false;
    for (const d of this.dents) {
      if (Math.hypot(d.x - lx, d.z - lz) < 0.9) { d.s = Math.min(0.5, d.s + s * 0.75); d.x = (d.x * 2 + lx) / 3; d.z = (d.z * 2 + lz) / 3; merged = true; break; }
    }
    if (!merged) {
      const nd = { x: lx, y: ly, z: lz, s };
      if (this.dents.length < 3) this.dents.push(nd);
      else { let wi = 0; for (let i = 1; i < 3; i++) if (this.dents[i].s < this.dents[wi].s) wi = i; if (this.dents[wi].s < s * 1.2) this.dents[wi] = nd; }
    }
    // front / rear crush: lights break, the bumper sags and finally falls off
    let glass = dv > 11 && Math.random() < 0.6;
    if (end && dv > 6) {
      const k = (dv - 6) * 0.07, fr = lz > 0;
      const key = fr ? 'crushF' : 'crushR';
      this[key] = Math.min(1.3, (this[key] || 0) + k);
      const cr = this[key];
      if (cr > 0.3) { if (fr) { if (!this.lightsBrokenF) glass = true; this.lightsBrokenF = true; } else { if (!this.lightsBrokenR) glass = true; this.lightsBrokenR = true; } }
      const bk = fr ? 'bumperF' : 'bumperR';
      if ((this[bk] || 0) < 1.5) {
        if (cr >= 0.85) {
          this[bk] = 2;
          if (G.fleet && G.fleet.debris) {
            const out = fr ? 1 : -1, bvx = this.vx * 0.6 + fx * out * 2.2, bvz = this.vz * 0.6 + fz * out * 2.2;
            // a textured model throws its own bumper; the procedural bodies a black bar
            const t = G.fleet.types[this.type];
            if (!(t && t.tier && t.tier.dropBumper(this, fr, bvx, 2.4, bvz))) {
              const [bx, bz] = this.local(0, fr ? L + 0.1 : -L - 0.1);
              G.fleet.debris.spawn(bx, this.y + (this.spec.gc || 0.15) + 0.2, bz, bvx, 2.4, bvz, this.spec.W * 0.93, 0.22, 0.26, '#0b0b0d', 40, this.heading + Math.PI / 2);
            }
          }
        } else this[bk] = Math.max(this[bk] || 0, Math.min(1, Math.max(0, (cr - 0.25) * 1.7)));
      }
    }
    // flying bits: paint chips, black plastic, glass shards
    if (G.fleet && G.fleet.debris && dv > 5) {
      const n = Math.min(12, Math.floor((dv - 4) * 0.75));
      const nx = end ? fx * Math.sign(lz) : fz * Math.sign(lx), nz = end ? fz * Math.sign(lz) : -fx * Math.sign(lx);
      for (let k = 0; k < n; k++) {
        const kind = k % 3;
        const sp = 1.5 + Math.random() * 3.5;
        const vx = this.vx * 0.5 + nx * sp + (Math.random() - 0.5) * 3, vz = this.vz * 0.5 + nz * sp + (Math.random() - 0.5) * 3;
        if (kind === 2 && !glass && k > 2) continue;
        const col = kind === 0 ? this.color : kind === 1 ? '#121214' : '#d4e8ee';
        const a = kind === 2 ? 0.05 + Math.random() * 0.09 : 0.07 + Math.random() * 0.18;
        G.fleet.debris.spawn(cx, this.y + 0.35 + Math.random() * 0.5, cz, vx, 1 + Math.random() * 3.5, vz, a, kind === 2 ? 0.012 : 0.025 + Math.random() * 0.03, a * (0.6 + Math.random() * 0.8), col, kind === 2 ? 22 : 30);
      }
      if (glass) {
        for (let k = 0; k < 10; k++) {
          const sp = 1 + Math.random() * 3;
          G.fleet.debris.spawn(cx, this.y + 0.7 + Math.random() * 0.4, cz, this.vx * 0.4 + nx * sp + (Math.random() - 0.5) * 2.5, 1.5 + Math.random() * 2.5, this.vz * 0.4 + nz * sp + (Math.random() - 0.5) * 2.5, 0.04 + Math.random() * 0.07, 0.01, 0.04 + Math.random() * 0.07, '#dcefff', 20);
        }
        if (G.audio && G.audio.impact) G.audio.impact(Math.min(1, dv / 16), cx, this.y + 0.8, cz, 'glass');
      }
    }
  }

  // knocked from outside at (x, z) - a body slammed into it (s ~1): the body rocks on its springs away from the hit,
  // a small dent where it landed, and a parked car's alarm goes off (hazards flashing)
  struck(x, z, s = 1) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), dx = x - this.x, dz = z - this.z;
    const lx = dx * fz - dz * fx, lz = dx * fx + dz * fz; // (model space: +x left, +z forward)
    if (Math.abs(lx) / this.halfW >= Math.abs(lz) / this.halfL) this.rockRV -= Math.sign(lx) * 0.45 * s;
    else this.rockPV -= Math.sign(lz) * 0.3 * s;
    this.addDamage(3.5 + 1.2 * s, x, z, null);
    if (!this.driver && !this.ai && !this.destroyed && !this.isHeli && !(this.alarmT > 0)) {
      this.alarmT = 7 + Math.random() * 3;
      if (G.audio && G.audio.carAlarm) this.alarmStop = G.audio.carAlarm(this.x, this.z, this.alarmT);
    }
  }
  // (every frame, parked ones too: the rocking dies away; the alarm stops when it runs out or someone drives off)
  stepRock(dt) {
    if (this.rockR || this.rockRV || this.rockP || this.rockPV) {
      const h = Math.min(dt, 1 / 30);
      this.rockRV += (-81 * this.rockR - 4.5 * this.rockRV) * h; this.rockR += this.rockRV * h;
      this.rockPV += (-110 * this.rockP - 6 * this.rockPV) * h; this.rockP += this.rockPV * h;
      if (Math.abs(this.rockR) + Math.abs(this.rockRV) + Math.abs(this.rockP) + Math.abs(this.rockPV) < 2e-4) this.rockR = this.rockRV = this.rockP = this.rockPV = 0;
    }
    if (this.alarmT > 0) {
      this.alarmT -= dt;
      if (this.driver || this.destroyed) { this.alarmT = 0; if (this.alarmStop) this.alarmStop(); }
      if (this.alarmT <= 0) this.alarmStop = null;
    }
  }

  repairBody() {
    this.dents = []; this.crushF = 0; this.crushR = 0; this.bumperF = 0; this.bumperR = 0;
    this.lightsBrokenF = false; this.lightsBrokenR = false;
  }

  onImpact(dv, cx, cz, obj, sev = dv) {
    if (sev > 3.5) this.addDamage(sev, cx, cz, obj);
    if (dv > 2.5) {
      this.damage((dv - 2.5) * 22);
      const now = G.time;
      if (now - this.lastImpact > 0.12) {
        this.lastImpact = now;
        if (G.audio) G.audio.impact(clamp(dv / 14, 0.1, 1), cx, this.y + 0.6, cz, 'car');
        if (G.fx && dv > 4) G.fx.sparks(cx, this.y + 0.5, cz, Math.min(30, dv * 2));
        if (this.driver === 'player' && G.cam) G.cam.shake(clamp(dv * 0.04, 0, 0.7));
      }
      if (this.ai && this.ai.onCrash) this.ai.onCrash(dv, obj);
    }
  }

  // corners of the oriented box (for SAT)
  corners(out) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    const L = this.halfL, W = this.halfW;
    out[0] = this.x + fx * L + rx * W; out[1] = this.z + fz * L + rz * W;
    out[2] = this.x + fx * L - rx * W; out[3] = this.z + fz * L - rz * W;
    out[4] = this.x - fx * L - rx * W; out[5] = this.z - fz * L - rz * W;
    out[6] = this.x - fx * L + rx * W; out[7] = this.z - fz * L + rz * W;
    return out;
  }
}

// ---------- collision helpers ----------
const _c = new Float32Array(8), _c2 = new Float32Array(8);

function projectOBB(c, ax, az) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < 8; i += 2) { const p = c[i] * ax + c[i + 1] * az; if (p < mn) mn = p; if (p > mx) mx = p; }
  return [mn, mx];
}

// vehicle vs static AABB (xz). returns true if contact resolved
export function collideBox(v, o) {
  if (v.y > o.maxY - 0.2 || v.y + 1.4 < o.minY) return false;
  const c = v.corners(_c);
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const axes = [[1, 0], [0, 1], [fx, fz], [-fz, fx]];
  let best = Infinity, bnx = 0, bnz = 0;
  const bcx = (o.minX + o.maxX) / 2, bcz = (o.minZ + o.maxZ) / 2;
  for (const [ax, az] of axes) {
    const [a0, a1] = projectOBB(c, ax, az);
    const bh = Math.abs(ax) * (o.maxX - o.minX) / 2 + Math.abs(az) * (o.maxZ - o.minZ) / 2;
    const bc = bcx * ax + bcz * az;
    const b0 = bc - bh, b1 = bc + bh;
    const ov = Math.min(a1, b1) - Math.max(a0, b0);
    if (ov <= 0) return false;
    if (ov < best) {
      best = ov;
      const dir = (v.x - bcx) * ax + (v.z - bcz) * az;
      bnx = dir >= 0 ? ax : -ax; bnz = dir >= 0 ? az : -az;
    }
  }
  // contact point: deepest car corner along -n, or box corner inside car
  let cx = 0, cz = 0, mn = Infinity;
  for (let i = 0; i < 8; i += 2) { const p = c[i] * bnx + c[i + 1] * bnz; if (p < mn) { mn = p; cx = c[i]; cz = c[i + 1]; } }
  cx = clamp(cx, o.minX, o.maxX); cz = clamp(cz, o.minZ, o.maxZ);
  v.impact(bnx, bnz, best + 0.001, cx, cz, o);
  return true;
}

// vehicle vs vertical cylinder (props)
export function collideCyl(v, o) {
  if (v.y > o.maxY || v.y + 1.4 < o.minY) return false;
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const rx = -fz, rz = fx;
  const dx = o.x - v.x, dz = o.z - v.z;
  const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
  const cf = clamp(lf, -v.halfL, v.halfL), cr = clamp(lr, -v.halfW, v.halfW);
  const px = v.x + fx * cf + rx * cr, pz = v.z + fz * cf + rz * cr;
  let nx = px - o.x, nz = pz - o.z;
  const d = Math.hypot(nx, nz);
  if (d >= o.r) return false;
  if (d < 1e-4) { nx = -dx; nz = -dz; } // center inside
  const n = Math.hypot(nx, nz) || 1;
  nx /= n; nz /= n;
  // breakable props
  if (o.prop && G.world && G.world.props) {
    const vn = -(v.vx * nx + v.vz * nz);
    if (vn > 4.5) {
      G.world.props.breakProp(o.prop, v.vx, v.vz);
      v.vx *= 0.9; v.vz *= 0.9;
      if (o.prop.kind === 'lamp' && G.police && v.driver === 'player') G.police.crime('vandal', v.x, v.z);
      return true;
    }
  }
  v.impact(nx, nz, o.r - d + 0.001, px, pz, o);
  return true;
}

// vehicle vs vehicle (OBB SAT + impulse)
export function collideVehicles(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const rr = a.halfL + b.halfL;
  if (dx * dx + dz * dz > rr * rr) return false;
  if (Math.abs(a.y - b.y) > 1.6) return false;
  const ca = a.corners(_c), cb = b.corners(_c2);
  const axes = [[Math.sin(a.heading), Math.cos(a.heading)], [-Math.cos(a.heading), Math.sin(a.heading)], [Math.sin(b.heading), Math.cos(b.heading)], [-Math.cos(b.heading), Math.sin(b.heading)]];
  let best = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of axes) {
    const [a0, a1] = projectOBB(ca, ax, az);
    const [b0, b1] = projectOBB(cb, ax, az);
    const ov = Math.min(a1, b1) - Math.max(a0, b0);
    if (ov <= 0) return false;
    if (ov < best) { best = ov; const d = dx * ax + dz * az; nx = d >= 0 ? ax : -ax; nz = d >= 0 ? az : -az; }
  }
  // n points from a to b. contact point: deepest corner of b along -n (or of a along +n)
  let px = 0, pz = 0, mn = Infinity;
  for (let i = 0; i < 8; i += 2) { const p = cb[i] * nx + cb[i + 1] * nz; if (p < mn) { mn = p; px = cb[i]; pz = cb[i + 1]; } }
  let px2 = 0, pz2 = 0, mx = -Infinity;
  for (let i = 0; i < 8; i += 2) { const p = ca[i] * nx + ca[i + 1] * nz; if (p > mx) { mx = p; px2 = ca[i]; pz2 = ca[i + 1]; } }
  px = (px + px2) / 2; pz = (pz + pz2) / 2;
  const ima = 1 / a.mass, imb = 1 / b.mass;
  const tot = ima + imb;
  a.x -= nx * best * (ima / tot); a.z -= nz * best * (ima / tot);
  b.x += nx * best * (imb / tot); b.z += nz * best * (imb / tot);
  const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z;
  const vax = a.vx + a.av * raz, vaz = a.vz - a.av * rax;
  const vbx = b.vx + b.av * rbz, vbz = b.vz - b.av * rbx;
  const vrel = (vbx - vax) * nx + (vbz - vaz) * nz;
  if (vrel >= 0) return true;
  const rna = raz * nx - rax * nz, rnb = rbz * nx - rbx * nz;
  const e = 0.2;
  const j = -(1 + e) * vrel / (ima + imb + rna * rna / a.inertia + rnb * rnb / b.inertia);
  a.vx -= j * nx * ima; a.vz -= j * nz * ima; a.av -= rna * j / a.inertia;
  b.vx += j * nx * imb; b.vz += j * nz * imb; b.av += rnb * j / b.inertia;
  const dva = j * ima, dvb = j * imb;
  // crush severity: closing speed shared by mass (heavier car takes less)
  const closing = -vrel * (1 + e);
  a.onImpact(dva, px, pz, b, closing * b.mass / (a.mass + b.mass));
  b.onImpact(dvb, px, pz, a, closing * a.mass / (a.mass + b.mass));
  if (G.police && (a.driver === 'player' || b.driver === 'player') && Math.max(dva, dvb) > 4) {
    const other = a.driver === 'player' ? b : a;
    if (other.type === 'police') G.police.crime('hitcop', other.x, other.z);
    else if (other.driver) G.police.crime('crash', other.x, other.z);
  }
  return true;
}
