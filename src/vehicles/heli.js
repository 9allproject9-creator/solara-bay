// Helicopters: arcade flight model for the player (Space up, Shift down, W/S pitch, A/D yaw),
// rooftop landings, crashes, and the police helicopter that circles the suspect with a searchlight.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G } from '../core/state.js';
import { atmoMat, ATMO } from '../engine/shaderlib.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { clamp, damp, dampAngle, rand, wrapAngle } from '../core/math.js';
import { HELI_GUN, TANK_GUN } from '../ai/police.js';

function heliMesh(police, army = false) {
  const g = new THREE.Group();
  const paint = atmoMat(new THREE.MeshPhysicalMaterial({ color: army ? 0x3d4529 : police ? 0x1b2a4a : new THREE.Color().setHSL(Math.random(), 0.6, 0.45), metalness: army ? 0.2 : 0.4, roughness: army ? 0.7 : 0.35, clearcoat: army ? 0 : 1, clearcoatRoughness: 0.1 }));
  const white = atmoMat(new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.2 }));
  const dark = atmoMat(new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.5 }));
  const glass = atmoMat(new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.05, metalness: 0.6 }));
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14).scale(1.25, 1.1, 2.3), paint);
  body.position.set(0, 1.55, 0.2);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1.15, 0.95, 1.5), glass);
  canopy.position.set(0, 1.75, 1.05);
  canopy.rotation.x = 0.35;
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.38, 5.2, 10).rotateX(Math.PI / 2), police ? white : paint);
  boom.position.set(0, 1.85, -3.6);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.3, 0.8), paint);
  fin.position.set(0, 2.4, -6.0);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.5), paint);
  stab.position.set(0, 1.9, -5.4);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.5, 8), dark);
  mast.position.set(0, 2.75, 0);
  const skidGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6).rotateX(Math.PI / 2).translate(0.95, 0.06, 0.2),
    new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6).rotateX(Math.PI / 2).translate(-0.95, 0.06, 0.2),
    new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(0.35).translate(0.8, 0.45, 1.0),
    new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(-0.35).translate(-0.8, 0.45, 1.0),
    new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(0.35).translate(0.8, 0.45, -0.7),
    new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(-0.35).translate(-0.8, 0.45, -0.7),
  ].map((x) => x.toNonIndexed()), false);
  const skids = new THREE.Mesh(skidGeo, dark);
  const rotor = new THREE.Group();
  rotor.position.set(0, 3.0, 0);
  for (let k = 0; k < 4; k++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 5.4).translate(0, 0, 2.7), dark);
    blade.rotation.y = (k / 4) * Math.PI * 2;
    rotor.add(blade);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0, depthWrite: false }));
  rotor.add(disc);
  const tail = new THREE.Group();
  tail.position.set(0.18, 2.4, -6.0);
  for (let k = 0; k < 2; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.1, 0.12), dark);
    b.rotation.x = k * Math.PI / 2;
    tail.add(b);
  }
  for (const m of [body, canopy, boom, fin, stab, mast, skids]) { m.castShadow = true; g.add(m); }
  g.add(rotor); g.add(tail);
  if (army) {
    // stub wings with rocket pods
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.6), paint);
    wing.position.set(0, 1.35, 0.1);
    g.add(wing);
    for (const sx of [-1.45, 1.45]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.3, 10).rotateX(Math.PI / 2), dark);
      pod.position.set(sx, 1.2, 0.2);
      pod.castShadow = true;
      g.add(pod);
    }
  }
  if (police && !army) {
    const lightbar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.2), new THREE.MeshBasicMaterial({ color: 0xff2030 }));
    lightbar.position.set(0, 0.5, 1.6);
    g.add(lightbar);
    g.userData.bar = lightbar;
  }
  g.userData.rotor = rotor; g.userData.tail = tail; g.userData.disc = disc;
  return g;
}

// two spot lights live in the scene for the whole game (light count must never change at runtime)
const SPOT_POOL = [];
function takeSpot() { const l = SPOT_POOL.find((s) => !s.userData.busy); if (l) l.userData.busy = true; return l || null; }

export class Heli {
  constructor(scene, x, z, police = false, army = false) {
    this.isHeli = true;
    this.police = police;
    this.army = army;
    this.rocketCd = 4;
    this.mesh = heliMesh(police, army);
    scene.add(this.mesh);
    this.scene = scene;
    this.x = x; this.z = z; this.y = groundHeight(x, z);
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.heading = rand(0, Math.PI * 2);
    this.yawRate = 0;
    this.pitch = 0; this.roll = 0;
    this.rotor = 0; this.rotorSpeed = 0;
    this.engine = false;
    this.driver = null;
    this.health = 1200;
    this.destroyed = false;
    this.halfW = 1.3; this.halfL = 3.4;
    this.spec = { name: army ? '공격 헬기' : police ? '경찰 헬기' : '스카이호퍼 헬기', roofY: 3, beltF: 1.4, L: 7, W: 2.6 };
    this.speed = 0;
    this.shootCd = 2;
    this.leave = false;
    if (police) {
      this.light = takeSpot();
      const coneGeo = new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0);
      this.cone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xbcd0ff, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }));
      scene.add(this.cone);
    }
  }

  local(lx, lz) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    return [this.x + fz * lx + fx * lz, this.z - fx * lx + fz * lz];
  }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }

  damage(a) {
    if (this.destroyed) return;
    if (this.driver === 'player' && G.cheats.god) a *= 0.1;
    this.health -= a;
    if (this.health <= 0) this.explode();
  }
  explode() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.engine = false;
    if (G.weapons) G.weapons.explosion(this.x, this.y + 1.5, this.z, 10, 1.2, null);
    this.mesh.traverse((o) => { if (o.material && o.material.color) { o.material = o.material.clone(); o.material.color.setRGB(0.04, 0.035, 0.03); } });
    if (this.driver === 'player') { G.player.exitVehicle(true); G.player.damage(999); }
  }

  update(dt) {
    const I = G.input;
    const ui = !!G.uiOpen;
    const piloted = this.driver === 'player' && !this.destroyed;
    let up = 0, fwd = 0, yaw = 0, strafe = 0;
    if (piloted && !ui) {
      this.engine = true;
      up = (I.isDown('Space') ? 1 : 0) - (I.isDown('ShiftLeft') || I.isDown('ShiftRight') ? 1 : 0);
      fwd = (I.isDown('KeyW') ? 1 : 0) - (I.isDown('KeyS') ? 1 : 0);
      yaw = (I.isDown('KeyA') ? 1 : 0) - (I.isDown('KeyD') ? 1 : 0);
      strafe = (I.isDown('KeyE') ? 1 : 0) - (I.isDown('KeyQ') ? 1 : 0);
    } else if (this.police && !this.destroyed) {
      this.engine = true;
      [up, fwd, yaw] = this.policeAI(dt);
    } else if (!piloted) {
      this.engine = this.driver === 'player';
    }
    this.rotorSpeed = damp(this.rotorSpeed, this.engine ? 1 : 0, this.engine ? 0.8 : 0.25, dt);
    const lift = this.rotorSpeed;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    // horizontal
    const acc = 15 * lift;
    this.vx += (fx * fwd + rx * strafe * -0.6) * acc * dt;
    this.vz += (fz * fwd + rz * strafe * -0.6) * acc * dt;
    const drag = 0.55 * lift + 0.1;
    this.vx *= 1 - Math.min(1, drag * dt); this.vz *= 1 - Math.min(1, drag * dt);
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 46) { this.vx *= 46 / sp; this.vz *= 46 / sp; }
    // vertical: hover when engine runs
    const vyT = up * 9;
    if (lift > 0.6) this.vy = damp(this.vy, vyT, 2.5, dt);
    else this.vy -= 14 * dt * (1 - lift * 0.8);
    this.yawRate = damp(this.yawRate, yaw * 1.5 * lift, 4, dt);
    this.heading += this.yawRate * dt;
    const ox = this.x, oy = this.y, oz = this.z;
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    // ground
    const gy = Math.max(groundHeight(this.x, this.z, oy), SEA_LEVEL - 0.2);
    if (this.y < gy) {
      if (this.vy < -9) this.damage((-this.vy - 9) * 120);
      this.y = gy; this.vy = Math.max(0, this.vy);
      this.vx *= 0.85; this.vz *= 0.85;
    }
    // buildings
    const list = G.world.statics.query(this.x - 6, this.z - 6, this.x + 6, this.z + 6);
    for (const o of list) {
      if (o.kind !== 'box') {
        if (this.y < o.maxY && Math.hypot(this.x - o.x, this.z - o.z) < o.r + 1) { this.x = ox; this.z = oz; }
        continue;
      }
      // rotor footprint check for horizontal crashes, body for landing
      const r = 1.2;
      if (this.x + r < o.minX || this.x - r > o.maxX || this.z + r < o.minZ || this.z - r > o.maxZ) {
        const R = 5.2;
        if (this.y + 3 > o.minY && this.y + 3 < o.maxY && this.x + R > o.minX && this.x - R < o.maxX && this.z + R > o.minZ && this.z - R < o.maxZ && sp > 2 && !this.destroyed) {
          // rotor strike
          this.damage(sp * 25 + 60);
          this.x = ox; this.z = oz; this.vx *= -0.4; this.vz *= -0.4;
          if (G.fx) G.fx.sparks(this.x, this.y + 3, this.z, 25);
        }
        continue;
      }
      if (this.y >= o.maxY - 0.4 || oy >= o.maxY - 0.2) {
        if (this.y < o.maxY) { if (this.vy < -9) this.damage((-this.vy - 9) * 120); this.y = o.maxY; this.vy = Math.max(0, this.vy); this.vx *= 0.8; this.vz *= 0.8; }
      } else if (this.y + 2.5 > o.minY && this.y < o.maxY) {
        const v = Math.hypot(this.vx, this.vz);
        if (v > 9) this.damage(v * 40);
        this.x = ox; this.z = oz; this.vx *= -0.3; this.vz *= -0.3;
      }
    }
    this.speed = Math.hypot(this.vx, this.vz);
    // visuals
    const lf = this.vx * fx + this.vz * fz, ll = this.vx * rx + this.vz * rz;
    this.pitch = damp(this.pitch, clamp(fwd * 0.22 * lift + lf * 0.004, -0.35, 0.35), 4, dt);
    this.roll = damp(this.roll, clamp(-this.yawRate * 0.12 * (0.3 + this.speed / 30) - ll * 0.01, -0.4, 0.4), 4, dt);
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.set(this.pitch, this.heading, this.roll);
    this.rotor += this.rotorSpeed * dt * 38;
    this.mesh.userData.rotor.rotation.y = this.rotor;
    this.mesh.userData.tail.rotation.x = this.rotor * 1.6;
    this.mesh.userData.disc.material.opacity = this.rotorSpeed * 0.18;
    if (this.mesh.userData.bar) this.mesh.userData.bar.material.color.setHex(Math.floor(G.time * 4) % 2 ? 0xff2030 : 0x2050ff);
    if (this.destroyed && G.fx && Math.random() < dt * 14) G.fx.smoke(this.x, this.y + 2, this.z, 0.06, 1.8);
    // dust under rotor
    if (this.rotorSpeed > 0.7 && G.fx && this.y - gy < 12 && Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2;
      G.fx.dust(this.x + Math.cos(a) * 4, gy + 0.3, this.z + Math.sin(a) * 4);
    }
  }

  policeAI(dt) {
    const P = G.player;
    const t = P.vehicle || P;
    const tx = P.vehicle ? P.vehicle.x : P.pos.x, tz = P.vehicle ? P.vehicle.z : P.pos.z, ty = P.vehicle ? P.vehicle.y : P.pos.y;
    let gx, gz, alt;
    if (this.leave) { gx = this.x + Math.sin(this.heading) * 200; gz = this.z + Math.cos(this.heading) * 200; alt = 120; }
    else {
      const a = G.time * 0.18;
      gx = tx + Math.cos(a) * 34; gz = tz + Math.sin(a) * 34; alt = Math.max(ty, groundHeight(tx, tz)) + 42;
    }
    // avoid flying into tall buildings: raise target altitude over them
    const list = G.world.statics.query(this.x - 20, this.z - 20, this.x + 20, this.z + 20);
    for (const o of list) if (o.kind === 'box' && o.maxY + 12 > alt) alt = o.maxY + 12;
    const dx = gx - this.x, dz = gz - this.z;
    const d = Math.hypot(dx, dz);
    // face the player while circling
    const face = this.leave ? Math.atan2(dx, dz) : Math.atan2(tx - this.x, tz - this.z);
    const dh = wrapAngle(face - this.heading);
    const yaw = clamp(dh * 1.5, -1, 1);
    // move toward goal in world space (police heli strafes)
    const want = clamp(d * 0.6, 0, 30);
    const vxT = d > 0.1 ? (dx / d) * want : 0, vzT = d > 0.1 ? (dz / d) * want : 0;
    this.vx = damp(this.vx, vxT, 1.2, dt); this.vz = damp(this.vz, vzT, 1.2, dt);
    const up = clamp((alt - this.y) * 0.25, -1, 1);
    // searchlight
    const night = ATMO.uNight.value;
    if (this.light) {
      // (was 2500 with a slow falloff: the lit spot blew out to white and the bloom blinded the screen)
      this.light.intensity = this.leave ? 0 : 520 * night;
      this.light.position.set(this.x, this.y + 0.2, this.z);
      this.light.target.position.set(tx, ty, tz);
      this.light.target.updateMatrixWorld();
      const L = Math.hypot(tx - this.x, ty - this.y, tz - this.z);
      this.cone.visible = night > 0.2 && !this.leave;
      this.cone.position.set(this.x, this.y + 0.2, this.z);
      this.cone.scale.set(L * 0.18, L, L * 0.18);
      this.cone.lookAt(tx, ty, tz);
      this.cone.rotateX(-Math.PI / 2);
    }
    // see & shoot
    if (!this.leave && G.police) {
      const los = G.world.statics.los(this.x, this.y - 0.5, this.z, tx, ty + 1, tz, true);
      if (los) G.police.spotted();
      this.shootCd -= dt;
      if (los && (G.police.heat >= 4 || this.army) && this.shootCd <= 0 && !P.dead) {
        this.shootCd = this.army ? rand(0.35, 0.8) : rand(1.2, 2.2);
        G.weapons.npcFire(this, HELI_GUN, this.x, this.y + 0.6, this.z, tx, ty + 1, tz, this.army ? 0.45 : 0.35);
      }
      this.rocketCd -= dt;
      if (this.army && los && this.rocketCd <= 0 && !P.dead) {
        this.rocketCd = rand(4.5, 7);
        const [mx, mz] = this.local(Math.random() < 0.5 ? 1.45 : -1.45, 1.0);
        const my = this.y + 1.1, err = 2.5;
        const ax = tx + rand(-err, err) - mx, ay = ty + 0.5 - my, az = tz + rand(-err, err) - mz, L = Math.hypot(ax, ay, az) || 1;
        G.weapons.launch(this, TANK_GUN, mx, my, mz, ax / L, ay / L, az / L);
      }
    }
    if (this.leave && Math.hypot(this.x - tx, this.z - tz) > 450) this.removeMe = true;
    return [up, 0, yaw];
  }

  dispose() {
    this.scene.remove(this.mesh);
    if (this.light) { this.light.intensity = 0; this.light.userData.busy = false; this.light = null; }
    if (this.cone) this.scene.remove(this.cone);
    this.removed = true;
  }
}

export class Helis {
  constructor(scene) {
    this.scene = scene; this.list = [];
    for (let i = 0; i < 2; i++) {
      // softer edge and a more natural falloff than before (decay 1.2 kept the spot glaring at any range)
      const l = new THREE.SpotLight(0xdfe8ff, 0, 160, 0.2, 0.7, 1.6);
      l.userData.busy = false;
      scene.add(l); scene.add(l.target);
      SPOT_POOL.push(l);
    }
  }
  spawn(x, z, police = false) {
    const h = new Heli(this.scene, x, z, police);
    this.list.push(h);
    return h;
  }
  spawnPolice(army = false) {
    const P = G.player;
    const a = Math.random() * Math.PI * 2;
    const h = new Heli(this.scene, P.pos.x + Math.cos(a) * 250, P.pos.z + Math.sin(a) * 250, true, army);
    this.list.push(h);
    h.y = 90;
    h.rotorSpeed = 1;
    return h;
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const h = this.list[i];
      h.update(dt);
      const P = G.player.pos;
      const far = Math.hypot(h.x - P.x, h.z - P.z) > 600 && h.driver !== 'player';
      if (h.removeMe || (far && !h.keep)) { h.dispose(); this.list.splice(i, 1); }
    }
  }
}
