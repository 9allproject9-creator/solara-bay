// Traffic: cars follow lane waypoints on the road grid with pure-pursuit steering, obey traffic
// signals, keep distance from cars and people, turn at intersections, recover after crashes,
// and spawn / despawn in a ring around the player. Parked cars fill parking lots.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { CELL, N, DIRS, LANE_OFF, STOP_D, nodeValid, bridgeNode, signalState, groundHeight } from '../world/layout.js';
import { TRAFFIC_MIX } from '../vehicles/specs.js';
import { clamp, rand, randInt, pickWeighted, wrapAngle, lerp } from '../core/math.js';
import { voiceProfile } from '../audio/speech.js';

export function laneStart(i, j, d, l) {
  const [dx, dz] = DIRS[d]; const rx = -dz, rz = dx; const o = l < 0 ? -LANE_OFF[0] : LANE_OFF[l];
  return [i * CELL + dx * STOP_D + rx * o, j * CELL + dz * STOP_D + rz * o];
}
export function laneEnd(i, j, d, l) {
  const [dx, dz] = DIRS[d]; const rx = -dz, rz = dx; const o = l < 0 ? -LANE_OFF[0] : LANE_OFF[l];
  return [(i + dx) * CELL - dx * STOP_D + rx * o, (j + dz) * CELL - dz * STOP_D + rz * o];
}
export const edgeValid = (i, j, d) => nodeValid(i, j) && nodeValid(i + DIRS[d][0], j + DIRS[d][1]);

// nearest lane edge for a position + heading
export function snapToLane(x, z, heading) {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const i = Math.round(x / CELL), j = Math.round(z / CELL);
  const offX = x - i * CELL, offZ = z - j * CELL;
  let d, ei, ej, lat;
  const onNS = Math.abs(offX) < 8, onEW = Math.abs(offZ) < 8;
  let useNS;
  if (onNS && onEW) useNS = Math.abs(fz) >= Math.abs(fx);
  else if (onNS) useNS = true;
  else if (onEW) useNS = false;
  else useNS = Math.abs(offX) < Math.abs(offZ);
  if (useNS) {
    d = fz >= 0 ? 1 : 3;
    ei = i; ej = d === 1 ? Math.floor(z / CELL) : Math.ceil(z / CELL);
    lat = d === 1 ? -offX : offX;
  } else {
    d = fx >= 0 ? 0 : 2;
    ej = j; ei = d === 0 ? Math.floor(x / CELL) : Math.ceil(x / CELL);
    lat = d === 0 ? offZ : -offZ;
  }
  if (!edgeValid(ei, ej, d)) {
    d = (d + 2) % 4;
    if (d === 1 || d === 3) ej = d === 1 ? Math.floor(z / CELL) : Math.ceil(z / CELL);
    else ei = d === 0 ? Math.floor(x / CELL) : Math.ceil(x / CELL);
    lat = -lat;
    if (!edgeValid(ei, ej, d)) return null;
  }
  return { i: ei, j: ej, d, l: lat > 3.7 ? 1 : 0 };
}

export class Driver {
  constructor(v, edge, mode = 'traffic') {
    this.v = v;
    this.mode = mode;
    this.wps = [];
    this.edge = edge;
    this.cruise = rand(11.5, 15.5);
    this.aggr = rand(0.55, 1.0);
    this.stun = 0;
    this.blockedT = 0;
    this.honkT = 0;
    this.panic = 0;
    this.stuckT = 0;
    this.reverseT = 0;
    if (edge) this.planEdge(edge, true);
  }

  planEdge(e, fromMid = false) {
    this.wps.length = 0;
    const [sx, sz] = laneStart(e.i, e.j, e.d, e.l);
    this.lastWp = { x: sx, z: sz }; // the path segment the car is on starts here (used for pure pursuit)
    const [ex, ez] = laneEnd(e.i, e.j, e.d, e.l);
    const [dx, dz] = DIRS[e.d];
    this.wps.push({ x: ex, z: ez, stop: !bridgeNode(e.i + dx, e.j + dz), ni: e.i + dx, nj: e.j + dz, axis: e.d % 2 === 0 ? 0 : 1, edge: e });
    this.extend();
  }

  // add the turn through the next intersection and the following lane
  extend() {
    while (this.wps.length < 8) {
      const last = this.wps[this.wps.length - 1];
      const e = last.edge;
      if (!e) return;
      const ni = e.i + DIRS[e.d][0], nj = e.j + DIRS[e.d][1];
      const opts = [];
      const straight = e.d, right = (e.d + 1) % 4, left = (e.d + 3) % 4;
      const el = e.l < 0 ? 0 : e.l;
      if (edgeValid(ni, nj, straight)) opts.push([straight, el, 3]);
      // story racers / fleeing cars may turn from either lane
      if ((el === 1 || this.anyTurn) && edgeValid(ni, nj, right)) opts.push([right, 1, 1.4]);
      if ((el === 0 || this.anyTurn) && edgeValid(ni, nj, left)) opts.push([left, 0, 1.2]);
      if (!opts.length) {
        for (const nd of [right, left]) if (edgeValid(ni, nj, nd)) opts.push([nd, nd === right ? 1 : 0, 1]);
      }
      if (!opts.length) opts.push([(e.d + 2) % 4, 1, 1]);
      let pickO = opts[0];
      if (this.goal) {
        // goal-directed (police / army): take the turn that gets closest to the goal
        let bd = Infinity;
        for (const o of opts) {
          const gx = (ni + DIRS[o[0]][0]) * CELL, gz = (nj + DIRS[o[0]][1]) * CELL;
          const dd = Math.hypot(gx - this.goal.x, gz - this.goal.z) + Math.random() * 6;
          if (dd < bd) { bd = dd; pickO = o; }
        }
        // a U-turn is allowed when everything else leads away
        const back = (e.d + 2) % 4;
        if (edgeValid(ni, nj, back)) {
          const gx = (ni + DIRS[back][0]) * CELL, gz = (nj + DIRS[back][1]) * CELL;
          if (Math.hypot(gx - this.goal.x, gz - this.goal.z) + 40 < bd) pickO = [back, 1, 1];
        }
      } else {
        let total = 0; for (const o of opts) total += o[2];
        let r = Math.random() * total;
        for (const o of opts) { r -= o[2]; if (r <= 0) { pickO = o; break; } }
      }
      const [nd, nl] = pickO;
      const ne = { i: ni, j: nj, d: nd, l: nl };
      const [p0x, p0z] = [last.x, last.z];
      const [p2x, p2z] = laneStart(ni, nj, nd, nl);
      let c1x, c1z;
      if (nd === e.d) { c1x = (p0x + p2x) / 2; c1z = (p0z + p2z) / 2; }
      else if (e.d % 2 === 0) { c1x = p2x; c1z = p0z; }
      else { c1x = p0x; c1z = p2z; }
      const turn = nd !== e.d;
      // which way: +1 left, -1 right (local +x is the car's left)
      const od = DIRS[e.d], nv = DIRS[nd];
      const side = turn ? Math.sign(nv[0] * od[1] - nv[1] * od[0]) || 0 : 0;
      const steps = turn ? 5 : 2;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        this.wps.push({ x: u * u * p0x + 2 * u * t * c1x + t * t * p2x, z: u * u * p0z + 2 * u * t * c1z + t * t * p2z, turn, side, inter: true });
      }
      const [ex, ez] = laneEnd(ni, nj, nd, nl);
      this.wps.push({ x: ex, z: ez, stop: !bridgeNode(ni + DIRS[nd][0], nj + DIRS[nd][1]), ni: ni + DIRS[nd][0], nj: nj + DIRS[nd][1], axis: nd % 2 === 0 ? 0 : 1, edge: ne });
    }
  }

  resnap() {
    const v = this.v;
    const e = snapToLane(v.x, v.z, v.heading);
    if (!e) { this.lost = true; return; }
    this.edge = e;
    this.planEdge(e);
  }

  onCrash(dv, other) {
    if (dv > 5) {
      this.stun = Math.max(this.stun, rand(1.2, 2.4));
      this.needResnap = true;
      if (other && other.driver === 'player') {
        this.angry = (this.angry || 0) + 1;
        const v = this.v;
        if (G.speech) setTimeout(() => { if (!v.removed && v.driver && v.driver !== 'player') G.speech.say('crashed', this.voice || (this.voice = voiceProfile(Math.random() < 0.4 ? 'f' : 'm', '운전자')), { x: v.x, z: v.z, priority: 2, cooldown: 8000 }); }, 650);
      }
      if (dv > 12 && Math.random() < 0.22 && this.v.driver && this.v.driver !== 'player' && !this.siren && G.peds) G.peds.ejectDriver(this.v, this.v.driver, true);
    }
  }
  onShot(by) {
    if (this.v.driver && this.v.driver !== 'player' && Math.random() < 0.45 && G.peds && this.v.speed < 8) {
      G.peds.ejectDriver(this.v, this.v.driver, true);
      return;
    }
    this.panic = 12;
  }

  update(dt, ctx) {
    const v = this.v;
    if (v.destroyed || v.sinking) { v.inThrottle = 0; v.inBrake = 0; v.inSteer = 0; return; }
    v.parkBrake = !!this.hold;
    if (this.hold) { v.inThrottle = 0; v.inBrake = v.speed > 4 ? 0.8 : 1; v.inSteer *= 0.9; v.inHandbrake = v.speed < 1; return; }
    if (this.stun > 0) {
      this.stun -= dt;
      this.signal = 2;
      v.inThrottle = 0; v.inBrake = 0.6; v.inSteer = 0; v.inHandbrake = false;
      if (this.stun <= 0 && this.needResnap) { this.needResnap = false; this.resnap(); }
      return;
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.inThrottle = 0; v.inBrake = 1; v.inSteer = this.revSteer;
      if (this.reverseT <= 0) this.resnap();
      return;
    }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    // pop passed waypoints
    while (this.wps.length) {
      const w = this.wps[0];
      const dx = w.x - v.x, dz = w.z - v.z;
      const along = dx * fx + dz * fz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 9 || (along < 0 && d2 < 64)) { this.lastWp = this.wps.shift(); if (w.stop) this.edge = w.edge; continue; }
      break;
    }
    this.extend();
    if (!this.wps.length) { this.resnap(); return; }
    // indicate a turn coming up within ~35 m; hazards while stuck after a crash
    this.signal = 0;
    for (const w of this.wps) {
      if ((w.x - v.x) ** 2 + (w.z - v.z) ** 2 > 35 * 35) break;
      if (w.turn && w.side) { this.signal = w.side; break; }
    }
    // lookahead target
    const spd = v.speed;
    const look = 4.5 + spd * 0.45;
    // pure pursuit on the planned polyline: the point where a circle of radius `look` around the car leaves the path.
    // (Steering straight at the next waypoint - often the lane's far end, 70+ m away - gave a lazy arc that never
    // got a car pointing off-line after a fast corner back into its lane.)
    let tx = this.wps[this.wps.length - 1].x, tz = this.wps[this.wps.length - 1].z;
    let ax = this.lastWp ? this.lastWp.x : v.x, az = this.lastWp ? this.lastWp.z : v.z;
    for (const w of this.wps) {
      if ((w.x - v.x) ** 2 + (w.z - v.z) ** 2 >= look * look) {
        tx = w.x; tz = w.z;
        const sx = w.x - ax, sz = w.z - az, qx = ax - v.x, qz = az - v.z;
        const A = sx * sx + sz * sz, B = 2 * (qx * sx + qz * sz), C = qx * qx + qz * qz - look * look;
        const disc = B * B - 4 * A * C;
        if (A > 1e-6 && disc >= 0) {
          const t = (-B + Math.sqrt(disc)) / (2 * A);
          if (t >= 0 && t <= 1) { tx = ax + sx * t; tz = az + sz * t; }
        }
        break;
      }
      ax = w.x; az = w.z;
    }
    const tdx = tx - v.x, tdz = tz - v.z;
    const ang = Math.atan2(fz * tdx - fx * tdz, tdx * fx + tdz * fz); // left-positive angle to target
    const ld = Math.max(1, Math.hypot(tdx, tdz));
    const delta = Math.atan(2 * v.spec.wb * Math.sin(ang) / ld);
    v.inSteer = clamp(-delta / v.spec.steer, -1, 1);

    // speed planning
    const panic = this.panic > 0;
    if (panic) this.panic -= dt;
    let vAllow = this.cruise * (panic ? 1.6 : 1);
    // don't floor it while still pointing away from the lane: cap speed by the pure-pursuit arc radius. Fast AIs
    // (story racers, chases) otherwise lose front grip under full throttle out of a corner and slide into the far side.
    const sinA = Math.abs(Math.sin(ang));
    if (sinA > 0.05) vAllow = Math.min(vAllow, Math.max(6, Math.sqrt(6 * ld / (2 * sinA))));
    // upcoming turns
    let distAcc = Math.hypot(this.wps[0].x - v.x, this.wps[0].z - v.z);
    for (let k = 0; k < this.wps.length; k++) {
      const w = this.wps[k];
      if (k > 0) distAcc += Math.hypot(w.x - this.wps[k - 1].x, w.z - this.wps[k - 1].z);
      if (distAcc > 60) break;
      if (w.turn) { const tv = this.turnV || 7.5; vAllow = Math.min(vAllow, Math.sqrt(tv * tv + 2 * 4 * Math.max(0, distAcc - 4))); break; }
    }
    // signals (sirens run the lights)
    if (!panic && !this.siren) {
      let dacc = 0;
      for (let k = 0; k < this.wps.length; k++) {
        const w = this.wps[k];
        dacc = k === 0 ? Math.hypot(w.x - v.x, w.z - v.z) : dacc + Math.hypot(w.x - this.wps[k - 1].x, w.z - this.wps[k - 1].z);
        if (dacc > 70) break;
        // (the first stop line before the intersection: a bus's lane has extra points on the way to it)
        if (w.stop) {
          const st = signalState(w.ni, w.nj, w.axis, G.simTime);
          if (st === 2 || (st === 1 && dacc > (spd * spd) / (2 * 5) + 2)) {
            vAllow = Math.min(vAllow, Math.sqrt(2 * 5 * Math.max(0, dacc - (this.stopBack || 1.5))));
          }
          break;
        }
        if (w.inter) break; // already inside the intersection
      }
    }
    // a subclass's own limit (a bus pulling in to its stop)
    if (this.limit) vAllow = Math.min(vAllow, this.limit(v, spd));
    // obstacles ahead
    const rx = -fz, rz = fx;
    let blockedBy = null;
    for (const o of ctx.vehicles) {
      if (o === v) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (dx * dx + dz * dz > 40 * 40) continue;
      const df = dx * fx + dz * fz;
      if (df <= 0) continue;
      const dl = dx * rx + dz * rz;
      const lim = o.halfW + v.halfW * 0.6 + 0.4 + (df < 12 ? 0 : Math.abs(v.inSteer) * 2);
      if (Math.abs(dl) > lim) continue;
      const gap = df - v.halfL - o.halfL;
      const ofs = o.vx * fx + o.vz * fz;
      const allow = Math.max(0, Math.sqrt(2 * 6 * Math.max(0, gap - 2.5)) + Math.max(0, ofs) * 0.8);
      if (allow < vAllow) { vAllow = allow; blockedBy = o; }
    }
    for (const a of ctx.chars) {
      if (a.vehicle || a.hidden || a.ride) continue;   // (a bus passenger rides inside it)
      const dx = a.pos.x - v.x, dz = a.pos.z - v.z;
      if (dx * dx + dz * dz > 22 * 22) continue;
      const df = dx * fx + dz * fz;
      if (df <= 0) continue;
      const dl = dx * rx + dz * rz;
      if (Math.abs(dl) > v.halfW + 0.9) continue;
      const gap = df - v.halfL - 0.4;
      const allow = Math.sqrt(2 * 7 * Math.max(0, gap - 2));
      if (allow < vAllow) { vAllow = allow; blockedBy = a; }
    }
    if (panic) vAllow = Math.max(vAllow, blockedBy && blockedBy.isPlayer ? vAllow : vAllow);
    const vF = v.forwardSpeed;
    const err = vAllow - vF;
    if (err > 0) { v.inThrottle = clamp(err * 0.35, 0, 1) * (panic ? 1 : this.aggr); v.inBrake = 0; }
    else { v.inThrottle = 0; v.inBrake = clamp(-err * 0.3, 0, 1); if (vF < 0.3 && vAllow < 0.3) v.inBrake = 0.25; }
    v.inHandbrake = false;
    // blocked handling: honk, change lane, reverse
    if (vAllow < 1 && blockedBy && spd < 1) {
      this.blockedT += dt;
      if ((blockedBy.isPlayer || blockedBy.driver === 'player') && !this.siren) {
        this.honkT -= dt;
        if (this.honkT <= 0 && G.audio) {
          G.audio.horn(v.x, v.z, false); this.honkT = rand(1.5, 4);
          if (G.speech && Math.random() < 0.55) G.speech.say('honk', this.voice || (this.voice = voiceProfile(Math.random() < 0.4 ? 'f' : 'm', '운전자')), { x: v.x, z: v.z, cooldown: 9000 });
        }
      }
      if (this.blockedT > (this.siren ? 1.2 : 5) && blockedBy.speed !== undefined && blockedBy.speed < 0.5) {
        this.blockedT = 0;
        const e = this.edge;
        if (e && this.siren && this.wps[0] && this.wps[0].stop) { e.l = e.l < 0 ? 0 : -1; this.planEdge(e); }
        else if (e && this.wps[0] && this.wps[0].stop) { e.l = 1 - e.l; this.planEdge(e); }
        else { this.reverseT = 1.6; this.revSteer = Math.random() < 0.5 ? -1 : 1; }
      }
    } else this.blockedT = Math.max(0, this.blockedT - dt);
    // stuck against geometry (wanted to move but didn't)
    if (vAllow > 3 && spd < 0.6 && v.inThrottle > 0.2) {
      this.stuckT += dt;
      if (this.stuckT > 2.5) { this.stuckT = 0; this.reverseT = 1.4; this.revSteer = Math.random() < 0.5 ? -1 : 1; }
    } else this.stuckT = 0;
  }
}

export class Traffic {
  constructor() {
    this.spawnT = 0;
    this.frustum = new THREE.Frustum();
    this.pm = new THREE.Matrix4();
    this.parkT = 0;
    this.occupied = new Set();
  }

  inView(x, y, z, r = 3) {
    return this.frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(x, y, z), r));
  }

  // traffic lives within ~200 m of the player (it used to be spread over 260-330 m, which thinned the streets
  // you can actually see)
  spawnCar(minD = 35, maxD = 190, typeOverride = null) {
    const p = G.player.pos;
    const pi = Math.round(p.x / CELL), pj = Math.round(p.z / CELL);
    for (let tries = 0; tries < 14; tries++) {
      const i = pi + randInt(-3, 3), j = pj + randInt(-3, 3);
      const d = randInt(0, 3);
      if (!edgeValid(i, j, d)) continue;
      const l = randInt(0, 1);
      const [sx, sz] = laneStart(i, j, d, l), [ex, ez] = laneEnd(i, j, d, l);
      const t = rand(0.1, 0.85);
      const x = lerp(sx, ex, t), z = lerp(sz, ez, t);
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist < minD || dist > maxD) continue;
      if (dist < 110 && this.inView(x, 1, z, 4)) continue;
      let clear = true;
      for (const o of G.vehicles) if ((o.x - x) ** 2 + (o.z - z) ** 2 < 14 * 14) { clear = false; break; }
      if (!clear) continue;
      const type = typeOverride || pickWeighted(TRAFFIC_MIX);
      const [dx, dz] = DIRS[d];
      const v = G.fleet.spawn(type, x, z, Math.atan2(dx, dz));
      if (!v) return null;
      v.vx = dx * 9; v.vz = dz * 9;
      v.driver = { npc: true };
      v.ai = new Driver(v, { i, j, d, l });
      return v;
    }
    return null;
  }

  spawnParked() {
    const p = G.player.pos;
    const spots = G.world.parkingSpots;
    for (let tries = 0; tries < 6; tries++) {
      const s = spots[Math.floor(Math.random() * spots.length)];
      if (!s || this.occupied.has(s)) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < 50 || d > 220) continue;
      if (d < 120 && this.inView(s.x, 1, s.z, 3)) continue;
      const type = pickWeighted([['sedan', 4], ['compact', 3], ['suv', 3], ['sports', 1.5], ['muscle', 1], ['pickup', 1.5], ['super', 0.4], ['van', 1]]);
      const v = G.fleet.spawn(type, s.x, s.z, s.heading + (Math.random() < 0.5 ? 0 : Math.PI));
      if (!v) return;
      v.parkedSpot = s;
      this.occupied.add(s);
      return;
    }
  }

  update(dt) {
    const cam = G.camera;
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pm);
    const ctx = { vehicles: G.vehicles, chars: G.chars };
    for (const v of G.vehicles) if (v.ai && v.ai.update) v.ai.update(dt, ctx);
    const p = G.player.pos;
    // despawn
    for (let i = G.vehicles.length - 1; i >= 0; i--) {
      const v = G.vehicles[i];
      if (v.driver === 'player' || v.keep) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      const abandoned = !v.ai && !v.driver && !v.parkedSpot && !v.persistent && !v.crewWait && !(v.crew && v.crew.length);
      if (abandoned) {
        v.abT = (v.abT || 0) + dt;
        if ((v.abT > 8 && d > 55 && !this.inView(v.x, 1, v.z, 4)) || (v.abT > 4 && d > 160)) {
          if (G.police) G.police.forget(v);
          G.fleet.remove(v);
          continue;
        }
      } else v.abT = 0;
      const far = v.persistent ? 420 : v.ai && v.ai.mode === 'police' ? 450 : v.ai && v.ai.mode === 'traffic' ? 250 : 330;
      // traffic that has wandered out of sight past 180 m is recycled so the budget stays around the player
      const recycle = v.ai && v.ai.mode === 'traffic' && d > 180 && !v.persistent && !this.inView(v.x, 1, v.z, 4);
      if (d > far || recycle || (v.ai && v.ai.lost && d > 120 && !this.inView(v.x, 1, v.z, 4)) || (v.sinking > 6 && d > 60)) {
        if (v.parkedSpot) this.occupied.delete(v.parkedSpot);
        if (G.police) G.police.forget(v);
        G.fleet.remove(v);
      }
    }
    // spawn
    this.spawnT -= dt;
    const want = G.q.traffic;
    let traffic = 0, parked = 0;
    for (const v of G.vehicles) { if (v.ai && v.ai.mode === 'traffic') traffic++; else if (v.parkedSpot) parked++; }
    if (this.spawnT <= 0) {
      this.spawnT = 0.15;
      if (traffic < want) this.spawnCar();
      if (parked < G.q.parked && G.world.parkingSpots.length) this.spawnParked();
    }
  }

  // initial fill
  populate() {
    for (let k = 0; k < G.q.traffic * 2 && this.count() < G.q.traffic; k++) this.spawnCar(25, 190);
    for (let k = 0; k < G.q.parked * 3; k++) this.spawnParked();
  }
  count() { let n = 0; for (const v of G.vehicles) if (v.ai && v.ai.mode === 'traffic') n++; return n; }
}
