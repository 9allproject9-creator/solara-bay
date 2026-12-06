// Third-person camera rig: orbit on foot with over-the-shoulder aim, chase cam in vehicles with
// auto-recentering and speed FOV, first-person / hood modes, wall collision, shake, cinematic stunt cam.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { clamp, damp, dampAngle, lerp, wrapAngle } from '../core/math.js';
import { SEA_LEVEL } from '../world/layout.js';

const _hit = {}, _eye = new THREE.Vector3(), _rel = new THREE.Vector3();
export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.yaw = Math.PI;      // camera looks along -forward(yaw)
    this.pitch = 0.18;
    this.dist = 4.4;
    this.curDist = 4.4;
    this.mode = 0;           // 0 normal, 1 far, 2 first person / hood
    this.trauma = 0;
    this.fov = 70;
    this.target = new THREE.Vector3();
    this.smoothTarget = new THREE.Vector3();
    this.shoulder = 0;
    this.cine = null;        // { pos:Vector3, until:number }
    this.lookYaw = 0;
  }

  shake(a) { this.trauma = Math.min(1, this.trauma + a); }
  forward() { return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); }

  // aim direction (camera forward)
  aimDir(out) {
    out.set(0, 0, -1).applyQuaternion(this.cam.quaternion);
    return out;
  }

  update(dt) {
    const I = G.input;
    const p = G.player;
    if (!p) return;
    const sens = 0.0022 * G.settings.sens;
    const invert = G.settings.invertY ? -1 : 1;
    const aiming = p.aiming;
    const zoomSens = aiming ? 0.55 : 1;
    if (!G.uiOpen) {
      this.yaw -= I.mdx * sens * zoomSens;
      this.pitch += I.mdy * sens * zoomSens * invert;
      // keyboard look fallback
      const kl = I.axis('ArrowLeft', 'ArrowRight');
      this.yaw -= kl * dt * 2.2;
      this.pitch += I.axis('ArrowUp', 'ArrowDown') * dt * 1.4;
    }
    if (I.hit('KeyV')) this.mode = (this.mode + 1) % 3;
    // (riding a bus: the chase camera follows the bus once you are aboard; V is your own view from the seat)
    const R = p.ride, rideOn = R && R.stage !== 'walk' && R.v && !R.v.removed;
    const veh = p.vehicle || (rideOn ? R.v : null);
    const fromSeat = rideOn && (R.stage === 'ride' || R.stage === 'sit' || R.stage === 'rise');
    this.cockpit = false;
    this.fpFoot = false;
    let fovTarget = G.settings.fov;
    let pos = new THREE.Vector3();
    let look = new THREE.Vector3();

    if (veh) {
      const s = veh.spec;
      const spd = veh.speed;
      this.pitch = clamp(this.pitch, -0.6, 1.1);
      // auto-follow behind the car
      if (!I.mouseMovedRecently && spd > 2.5) {
        const vel = Math.atan2(veh.vx, veh.vz);
        const fwd = veh.forwardSpeed >= -0.5 ? veh.heading : veh.heading + Math.PI;
        const desired = (spd > 6 ? lerp(fwd, fwd + wrapAngle(vel - fwd), 0.35) : fwd);
        this.yaw = dampAngle(this.yaw, desired + Math.PI, 2.6, dt);
        this.pitch = damp(this.pitch, 0.2, 1.5, dt);
      }
      // (and past ~170 km/h it keeps widening: the highway's lamps and lane dashes stream past)
      fovTarget = G.settings.fov + clamp((spd - 12) * 0.32, 0, 18) + clamp((spd - 48) * 0.22, 0, 7);
      const h = s.roofY;
      this.target.set(veh.x, veh.y + h * 0.75 + 0.35, veh.z);
      this.smoothTarget.lerp(this.target, 1 - Math.exp(-dt * 18));
      if (this.smoothTarget.distanceToSquared(this.target) > 100) this.smoothTarget.copy(this.target);
      if (this.mode === 2 && rideOn && !fromSeat) {
        // walking the aisle: from your own eyes
        pos.copy(p.eyePos(_eye));
        const yaw = p.heading;
        look.set(pos.x + Math.sin(yaw) * 10, pos.y - 0.4, pos.z + Math.cos(yaw) * 10);
        this.cockpit = true;
      } else if (this.mode === 2 && veh.seat && !veh.isHeli && !s.tank) {
        // cockpit view from the driver's eyes: dashboard, gauges and the steering wheel in front (the eyes sit
        // above and a little behind the hips: the back of the seat leans back)
        const st = fromSeat ? veh.seats[R.si] : veh.seat;
        // (astride a jet ski the rider leans in over the bars: the eyes are ahead of the hips)
        pos.copy(veh.isBoat ? p.carPoint(veh, st.x, st.y + 0.66, st.z + 0.24) : p.carPoint(veh, st.x, st.y + 0.64, st.z - 0.1));
        // getting out, the view goes with the eyes (left at the seat it would watch the back of your own jacket
        // climb out of the door)
        this.exitK = p.state === 'exit' ? Math.min(1, (this.exitK || 0) + dt * 4) : 0;
        if (this.exitK > 0) pos.lerp(p.eyePos(_eye), this.exitK * this.exitK * (3 - 2 * this.exitK));
        this.lookYaw = I.mouseMovedRecently ? clamp(wrapAngle(this.yaw + Math.PI - veh.heading), -2.3, 2.3) : damp(this.lookYaw, 0, 3, dt);
        const yaw = veh.heading + this.lookYaw;
        const pit = clamp(this.pitch - 0.2, -0.7, 0.7) - (veh.pitch + veh.visPitch) * 0.8;
        look.set(pos.x + Math.sin(yaw) * Math.cos(pit) * 10, pos.y - Math.sin(pit) * 10, pos.z + Math.cos(yaw) * Math.cos(pit) * 10);
        fovTarget = G.settings.fov + 2 + clamp((spd - 14) * 0.18, 0, 9);
        this.cockpit = true;
      } else if (this.mode === 2) {
        const [hx, hz] = veh.local(0.0, s.L * 0.08);
        pos.set(hx, veh.y + s.roofY * 0.86, hz);
        const yaw = veh.heading + this.lookYaw;
        this.lookYaw = I.mouseMovedRecently ? clamp(wrapAngle(this.yaw + Math.PI - veh.heading), -2.4, 2.4) : damp(this.lookYaw, 0, 3, dt);
        look.set(pos.x + Math.sin(yaw) * 10, pos.y - 0.6 - this.pitch * 4 + 0.8, pos.z + Math.cos(yaw) * 10);
        fovTarget += 6;
      } else {
        const base = s.L * 1.05 + 3.4;
        this.dist = this.mode === 1 ? base * 1.55 : base;
        const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
        const want = this.dist;
        const d = this.collide(this.smoothTarget, dir, want);
        this.curDist = d < this.curDist ? d : damp(this.curDist, d, 3, dt);
        pos.copy(this.smoothTarget).addScaledVector(dir, this.curDist);
        look.copy(this.smoothTarget);
      }
    } else {
      this.pitch = clamp(this.pitch, -1.25, 1.2);
      const head = p.headPos();
      this.shoulder = damp(this.shoulder, aiming ? 1 : 0, 12, dt);
      // first person: the camera is the player's own eyes - the head is left out of the picture, the rest of the body is there
      // to see (arms, hands, the gun, the legs when looking down). The mouse turns the view and the body turns with
      // it. Knocked down or getting up it stays third person (a ragdoll seen from its own eyes is no good).
      const fp = this.mode === 2 && !p.isDown && !p.getup && !p.dead;
      this.fpFoot = fp;
      if (fp) {
        // only the animated part of the eyes' movement (relative to the feet) is smoothed a touch - a punch or a
        // hit jerks the head - never the walking itself
        _rel.copy(p.eyePos(_eye)).sub(p.pos);
        if (!this.fpRel || this.fpRel.distanceToSquared(_rel) > 0.09) this.fpRel = _rel.clone();
        else this.fpRel.lerp(_rel, 1 - Math.exp(-dt * 30));
        pos.copy(p.pos).add(this.fpRel);
        look.copy(pos).add(_eye.set(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)));
        const w = p.weapon;
        fovTarget = aiming ? (w && w.zoom ? G.settings.fov * 0.42 : G.settings.fov - 12) : G.settings.fov + 4;
      } else {
        const want = lerp(this.mode === 1 ? 6.6 : 4.3, 1.9, this.shoulder);
        fovTarget = lerp(G.settings.fov, G.settings.fov - 16, this.shoulder) * (p.weapon && p.weapon.zoom && aiming ? 0.45 : 1);
        this.target.copy(head);
        this.target.y -= 0.12 + (1 - this.shoulder) * 0.05;
        // shoulder offset to the right of the view direction
        const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
        const so = lerp(0.35, 0.62, this.shoulder);
        this.target.x -= rx * so; this.target.z -= rz * so;
        this.smoothTarget.lerp(this.target, 1 - Math.exp(-dt * 22));
        if (this.smoothTarget.distanceToSquared(this.target) > 25) this.smoothTarget.copy(this.target);
        const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
        const d = this.collide(this.smoothTarget, dir, want);
        this.curDist = d < this.curDist ? d : damp(this.curDist, d, 4, dt);
        pos.copy(this.smoothTarget).addScaledVector(dir, this.curDist);
        look.copy(this.smoothTarget).addScaledVector(dir, -10);
      }
      p.human.setHeadVisible(!fp);
    }

    // cinematic stunt camera
    if (this.cine && G.time < this.cine.until && veh) {
      pos.copy(this.cine.pos);
      look.set(veh.x, veh.y + 1, veh.z);
      fovTarget = 50;
    } else this.cine = null;

    // keep above water / ground
    // (under a bridge only when the player is: the camera never drops through the deck)
    const gy = G.world.groundHeight(pos.x, pos.z, Math.max(pos.y, (veh ? veh.y : p.pos.y) + 0.2));
    pos.y = Math.max(pos.y, gy + 0.3);

    this.fov = damp(this.fov, fovTarget, 6, dt);
    this.cam.fov = this.fov;
    // pushed in against a wall the camera sits right at the shoulder: a closer near plane keeps it from slicing
    // open the jacket
    this.cam.near = this.cockpit ? 0.06 : this.fpFoot ? 0.05 : !veh && this.curDist < 1.6 ? 0.08 : 0.3;
    this.cam.updateProjectionMatrix();
    const tip = Math.min(1, (p.tipsy || 0) / 80);
    if (tip > 0.01) { const t = G.time; look.x += Math.sin(t * 0.9) * 1.6 * tip; look.y += Math.sin(t * 1.3) * 0.8 * tip; look.z += Math.cos(t * 0.7) * 1.6 * tip; }
    this.cam.position.copy(pos);
    this.cam.lookAt(look);
    if (tip > 0.01) this.cam.rotateZ(Math.sin(G.time * 0.8) * 0.09 * tip);
    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const sh = this.trauma * this.trauma;
    if (sh > 0) {
      const t = G.time * 40;
      this.cam.rotateX((Math.sin(t * 1.3) * 0.5 + Math.sin(t * 2.9) * 0.5) * 0.06 * sh);
      this.cam.rotateY((Math.sin(t * 1.7 + 2) * 0.5 + Math.sin(t * 3.1) * 0.5) * 0.06 * sh);
      this.cam.rotateZ(Math.sin(t * 2.1 + 5) * 0.05 * sh);
    }
    // a fine buzz through the chassis at high speed (not riding the bus)
    const vs = veh && !veh.isHeli && !rideOn && !veh.airborne ? clamp((veh.speed - 42) / 40, 0, 1) : 0;
    if (vs > 0) {
      const t = G.time * 60;
      this.cam.rotateX((Math.sin(t * 1.7) * 0.0016 + Math.sin(t * 0.41) * 0.0011) * vs);
      this.cam.rotateZ(Math.sin(t * 1.3 + 1) * 0.0014 * vs);
    }
    this.cam.updateMatrixWorld();
    this.underwater = this.cam.position.y < SEA_LEVEL - 0.05 && G.world.groundHeight(this.cam.position.x, this.cam.position.z, this.cam.position.y) < SEA_LEVEL;
  }

  collide(from, dir, want) {
    const st = G.world.statics;
    const o = st.raycast(from.x, from.y, from.z, dir.x, dir.y, dir.z, want + 0.4, _hit);
    if (o) return Math.max(0.5, _hit.t - 0.35);
    return want;
  }
}
