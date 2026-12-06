// Jet skis: a sit-down personal watercraft the player can ride anywhere the water is deep enough. Arcade water
// physics (it carves and slides, leans into the turns, noses up as it gets on the plane, hops with Space), a rooster
// tail of spray off the jet nozzle, bow spray, and a white wake that spreads and fades behind it on the sea.
// Shaped like the cars for the rest of the game (player.js, camera.js, hud.js): x/y/z, heading, vx/vz, speed, spec,
// seat, local(), the pitch/visPitch/visRoll/bounce that carPoint() seats the rider with, rpm/gear for the gauges.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { groundHeight, SEA_LEVEL } from '../world/layout.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp, rand, smoothstep } from '../core/math.js';

const HULL_L = 3.3, HULL_W = 1.18, DECK = 0.64, SEAT_TOP = 1.05;
const PAINTS = [['#14d6c8', '#f4f6f8'], ['#ff3d8b', '#f4f6f8'], ['#ffd21a', '#16181c'], ['#ff6a1f', '#f4f6f8'], ['#6be03a', '#16181c'], ['#2f7bff', '#f4f6f8']];

// ---------- the hull: a top-view outline extruded downward, then the bow rockered up and the bottom given a V ----------
function hullOutline() {
  const L = HULL_L, W = HULL_W, s = new THREE.Shape();
  const zs = -L * 0.47, zb = L * 0.53;            // stern, bow tip
  s.moveTo(-W * 0.4, zs);
  s.lineTo(W * 0.4, zs);
  s.quadraticCurveTo(W * 0.5, zs + 0.05, W * 0.5, zs + 0.5);
  s.quadraticCurveTo(W * 0.52, 0.45, W * 0.3, zb - 0.55);
  s.quadraticCurveTo(W * 0.12, zb - 0.08, 0, zb);
  s.quadraticCurveTo(-W * 0.12, zb - 0.08, -W * 0.3, zb - 0.55);
  s.quadraticCurveTo(-W * 0.52, 0.45, -W * 0.5, zs + 0.5);
  s.quadraticCurveTo(-W * 0.5, zs + 0.05, -W * 0.4, zs);
  return s;
}
const BEV = 0.11, BEV_S = 0.08, Z_BOW = HULL_L * 0.53;
// how far toward the bow z is: the deck sweeps down there and the bottom rockers up
const bowT = (z) => clamp((z - 0.2) / (Z_BOW - 0.2), 0, 1);
function hullGeometry() {
  const g0 = new THREE.ExtrudeGeometry(hullOutline(), { depth: DECK - 2 * BEV, bevelEnabled: true, bevelThickness: BEV, bevelSize: BEV_S, bevelSegments: 3, curveSegments: 14, steps: 1 });
  g0.rotateX(Math.PI / 2);                         // shape y -> +z (forward), extrusion -> down
  g0.translate(0, DECK - BEV, 0);                  // the deck's top face at DECK, the keel at 0
  g0.deleteAttribute('normal'); g0.deleteAttribute('uv');
  const g = mergeVertices(g0, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), tb = bowT(z);
    let y = p.getY(i);
    if (y < DECK * 0.5) y += 0.42 * tb * tb + Math.abs(x) * 0.34;   // bow rocker + deadrise (the keel lowest along the centre)
    else y -= 0.1 * tb * tb;                                          // the deck sweeps down to the bow
    p.setY(i, y);
  }
  g.computeVertexNormals();
  return g;
}
// the paint, with the trim colour below a boot stripe (in the hull's own frame, so the line stays crisp)
function hullMat(paint, trimC) {
  const m = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.15, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
  const uTrim = { value: new THREE.Color(trimC) };
  m.userData.uTrim = uTrim;
  return atmoMat(m, 'jetHull', (sh) => {
    sh.uniforms.uTrim = uTrim;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLY = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLY;\nuniform vec3 uTrim;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(uTrim, diffuseColor.rgb, smoothstep(0.296, 0.304, vLY));
        diffuseColor.rgb *= 1.0 - 0.8 * (smoothstep(0.315, 0.322, vLY) - smoothstep(0.345, 0.352, vLY));`);
  });
}
// a rub rail round the gunwale, following the outline at its widest (the foot of the top bevel)
function railGeometry() {
  const pts = hullOutline().getSpacedPoints(96), n = pts.length - 1, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], p = pts[i];
    let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const ox = p.x + ty * (BEV_S + 0.012), oz = p.y - tx * (BEV_S + 0.012), tb = bowT(oz);
    out.push(new THREE.Vector3(ox, DECK - BEV - 0.1 * tb * tb, oz));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(out, true), 160, 0.034, 6, true);
}

// the white wake's foam: bright churned edges (the V's arms), a lacy middle, flecks; u across, v along
function foamTexture() {
  const W = 128, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const w = (a, b) => hsh(((a % 16) + 16) % 16, ((b % 32) + 32) % 32);
    return lerp(lerp(w(ix, iy), w(ix + 1, iy), ux), lerp(w(ix, iy + 1), w(ix + 1, iy + 1), ux), uy);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    const edge = Math.exp(-(((u - 0.1) / 0.07) ** 2)) + Math.exp(-(((u - 0.9) / 0.07) ** 2));
    const mid = 0.55 * Math.exp(-(((u - 0.5) / 0.22) ** 2));
    const n = vn(u * 16, v * 32) * 0.6 + vn(u * 32 + 5, v * 64) * 0.4;
    const fade = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.94, u);
    const a = clamp((edge * 0.9 + mid) * smoothstep(0.28, 0.75, n) * 1.5, 0, 1) * fade;
    const o = (y * W + x) * 4;
    img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function jetskiMesh(paint, trimC) {
  const g = new THREE.Group();
  const body = hullMat(paint, trimC);
  const paintM = atmoMat(new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.15, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }));
  const trim = atmoMat(new THREE.MeshPhysicalMaterial({ color: trimC, metalness: 0.1, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15 }));
  const black = atmoMat(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.2 }));
  const seatM = atmoMat(new THREE.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.75, metalness: 0.0 }));
  const matM = atmoMat(new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.95, metalness: 0.0 }));
  const chrome = atmoMat(new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.18, metalness: 1.0 }));
  const glass = atmoMat(new THREE.MeshPhysicalMaterial({ color: 0x0c1a24, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.72, clearcoat: 1, side: THREE.DoubleSide }));
  const hull = new THREE.Mesh(hullGeometry(), body);
  const rail = new THREE.Mesh(railGeometry(), black);
  // the deck: footwell mats either side of the seat, the seat on its pedestal, the cowl and its windscreen in front
  const mats = new THREE.Mesh(new THREE.BoxGeometry(HULL_W * 0.86, 0.02, 1.45), matM);
  mats.position.set(0, DECK + 0.004, -0.4);
  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.0, 6, 14).rotateX(Math.PI / 2).scale(1.3, 1, 1), seatM);
  seat.position.set(0, SEAT_TOP - 0.17, -0.56);
  const ph = SEAT_TOP - DECK - 0.15;
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.4, ph, 1.25).translate(0, ph / 2, 0), paintM);
  pedestal.position.set(0, DECK, -0.5);
  const cowl = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.46, 0.34, 0.8), paintM);
  cowl.position.set(0, DECK - 0.08, 0.5);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.2, 0.12, 0.36), trim);
  nose.position.set(0, DECK - 0.05, 1.2);
  const screen = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 8, Math.PI / 2 - 0.85, 1.7, 0.42, 0.62), glass);
  screen.position.set(0, DECK - 0.02, 0.36);
  // the handlebars turn about a column leaning back toward the rider
  const bars = new THREE.Group();
  bars.position.set(0, DECK + 0.5, 0.2);
  bars.rotation.x = -0.33;
  const barsTilt = new THREE.Group();   // (turns about the tilted column)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 8).translate(0, -0.21, 0), black);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8).rotateZ(Math.PI / 2), chrome);
  const grips = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.13, 8).rotateZ(Math.PI / 2).translate(0.3, 0, 0), black);
  const grips2 = grips.clone(); grips2.position.x = -0.6;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.08), black);
  barsTilt.add(post, bar, grips, grips2, pad);
  bars.add(barsTilt);
  // the stern: a jet nozzle under the transom and a little grab handle
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.3, 12).rotateX(Math.PI / 2), black);
  nozzle.position.set(0, 0.22, -HULL_L * 0.47 - 0.1);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 6, 12, Math.PI).rotateY(Math.PI / 2), chrome);
  handle.position.set(0, DECK, -HULL_L * 0.47 + 0.16);
  // one mesh per material (the parts baked into the hull's frame), the small ones only drawn up close
  const bake = (parts, m) => {
    const geos = parts.map((p) => { p.updateMatrix(); const q = p.geometry.index ? p.geometry : p.geometry; return q.clone().applyMatrix4(p.matrix); });
    return new THREE.Mesh(geos.length > 1 ? mergeGeometries(geos, false) : geos[0], m);
  };
  const shell = bake([pedestal, cowl], paintM);
  const blackS = bake([rail, nozzle], black);
  const barsB = bake([post, grips, grips2, pad], black), barsC = bake([bar], chrome);
  barsTilt.clear(); barsTilt.add(barsB, barsC);
  for (const m of [hull, shell, seat, blackS]) { m.castShadow = true; m.receiveShadow = true; }
  const detail = new THREE.Group();
  detail.add(mats, nose, screen, bars, handle);
  g.add(hull, shell, seat, blackS, detail);
  g.userData.bars = barsTilt;
  g.userData.detail = detail;
  g.userData.paint = [body, paintM, trim];
  return g;
}

const _probe = { x: 0, z: 0 };

export class JetSki {
  constructor(scene, x, z, heading = 0, colors = null) {
    this.isBoat = true;
    this.scene = scene;
    const [paint, trimC] = colors || PAINTS[Math.floor(Math.random() * PAINTS.length)];
    this.mesh = jetskiMesh(paint, trimC);
    if (G.probe) for (const m of this.mesh.userData.paint) G.probe.use(m, 0.8);
    scene.add(this.mesh);
    this.x = x; this.z = z; this.y = SEA_LEVEL - 0.22;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.heading = heading; this.yawRate = 0;
    this.pitch = 0; this.visPitch = 0; this.visRoll = 0; this.bounce = 0;
    this.speed = 0; this.rpm = 900; this.gear = 1; this.slip = 0;
    this.health = 600; this.maxHealth = 600; this.destroyed = false; this.sinking = 0;
    this.airborne = false; this.airTime = 0; this.beached = false;
    this.driver = null; this.ai = null;
    this.inThrottle = 0; this.inBrake = 0; this.inSteer = 0; this.inHandbrake = false; this.inBoost = false;
    this.halfW = HULL_W / 2; this.halfL = HULL_L / 2;
    this.type = 'jetski';
    this.spec = { name: '웨이브러너 제트스키', vmax: 30, roofY: 1.75, beltF: 1.2, L: HULL_L, W: HULL_W };
    // (the seat's top, in the hull's frame: the rider's hips; the camera's cockpit view sits above it)
    this.seat = { x: 0, y: SEAT_TOP, z: -0.15 };
    // the handlebar grips as a "wheel" for the arm IK (realbody.solveWheel): its centre, its column pointing down
    // through the bars (so the palms face down onto them) and their half width
    this.rim = { c: [0, DECK + 0.5, 0.2], a: [0, -0.946, 0.324], r: 0.3 };
    this.steer = 0;
    this.wakeLast = null;
    this.hopCd = 0;
    this.sprayAcc = 0;
    this.sync();
  }

  local(lx, lz) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    return [this.x + fz * lx + fx * lz, this.z - fx * lx + fz * lz];
  }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }

  // the sea's swell under (x, z): small, but enough to rock it at rest and kick it at speed
  swell(x, z, t) {
    const st = 1 + ((G.atmos && G.atmos.w && G.atmos.w.rain) || 0) * 0.9;
    const a = 0.8 * x + 0.6 * z, b = -0.29 * x + 0.96 * z;
    return (Math.sin(a * 0.18 - t * 0.9) * 0.07 + Math.sin(b * 0.33 - t * 1.3) * 0.04 + Math.sin((x - z) * 0.61 - t * 1.9) * 0.015) * st;
  }

  damage(a) {
    if (this.destroyed) return;
    if (this.driver === 'player' && G.cheats && G.cheats.god) a *= 0.1;
    this.health -= a;
    if (this.health <= 0) this.explode();
  }
  explode() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (G.weapons) G.weapons.explosion(this.x, this.y + 0.8, this.z, 6, 0.8, null);
    for (const m of this.mesh.userData.paint) { m.color.setRGB(0.05, 0.045, 0.04); if (m.userData.uTrim) m.userData.uTrim.value.setRGB(0.04, 0.035, 0.03); }
    if (this.driver === 'player') { G.player.exitVehicle(true); G.player.damage(60); }
  }

  update(dt, wake) {
    const ridden = this.driver === 'player' && !this.destroyed;
    let thr = 0, brk = 0, steer = 0, boost = false, hop = false;
    if (ridden && !G.uiOpen) {
      thr = this.inThrottle; brk = this.inBrake; steer = -this.inSteer; boost = this.inBoost; hop = this.inHandbrake;
    }
    const t = G.time;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lx = fz, lz = -fx;                                       // the hull's left
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * lx + this.vz * lz;
    // water under the hull: how deep, and is the bow running up onto something
    const gy = groundHeight(this.x, this.z, this.y + 0.6);
    const depth = SEA_LEVEL - gy;
    const onWater = depth > 0.32;
    this.beached = !onWater;
    const surf = SEA_LEVEL + this.swell(this.x, this.z, t);
    const planing = smoothstep(7, 17, Math.abs(vf));
    const draft = lerp(0.24, 0.1, planing);
    const floatY = surf - draft;
    // thrust (the jet only pushes with the nozzle in the water), drag, and the keel's grip sideways
    // (in the shallows the pump still bites a little: enough to back off a beach, not to drive up it)
    const wet = this.airborne ? 0 : onWater ? 1 : depth > -0.08 ? 0.35 : 0;
    const acc = (boost ? 17.5 : 13) * thr;
    const rev = brk * (vf > 0.8 ? 10 : 5.5);
    vf += (acc - rev) * wet * dt;
    if (vf < -5) vf = -5;
    const drag = 0.016 * vf * Math.abs(vf) + 0.12 * vf + (thr === 0 ? 0.5 * Math.sign(vf) * Math.min(1, Math.abs(vf)) : 0);
    vf -= drag * dt * (this.airborne ? 0.15 : 1);
    vl *= Math.exp(-dt * (this.airborne ? 0.2 : lerp(3.6, 2.4, planing)));
    // on sand or rock the hull grinds to a stop
    if (!onWater && !this.airborne) {
      const k = Math.exp(-dt * (depth > 0 ? 2.5 : 6));
      vf *= k; vl *= k;
    }
    // steering: a jet needs flow through the pump to turn, so it bites harder on the throttle
    const auth = clamp(0.2 + Math.abs(vf) / 8, 0, 1) * (0.55 + 0.45 * Math.max(thr, brk)) * (this.airborne ? 0.25 : 1) * (onWater ? 1 : 0.2);
    const yawT = steer * 1.9 * auth / (1 + Math.abs(vf) / 38) * (vf < -0.5 ? -1 : 1);
    this.yawRate = damp(this.yawRate, yawT, 5.5, dt);
    this.steer = damp(this.steer, steer, 10, dt);
    // back to the world, on the old heading (what the new heading turns away from shows up as sideways slide)
    this.vx = fx * vf + lx * vl; this.vz = fz * vf + lz * vl;
    this.heading += this.yawRate * dt;
    // vertical: a stiff, well damped float on the swell; airborne off a hop or a swell at speed
    this.hopCd -= dt;
    if (hop && !this.airborne && onWater && this.hopCd <= 0 && Math.abs(vf) > 4) {
      this.vy = 4.2 + Math.abs(vf) * 0.07; this.airborne = true; this.airTime = 0; this.hopCd = 0.9;
      if (G.fx) G.fx.splash(this.x, SEA_LEVEL, this.z, 0.8);
    }
    const floor = Math.max(floatY, gy);
    if (this.airborne) {
      this.vy -= 9.8 * dt; this.y += this.vy * dt; this.airTime += dt;
      if (this.y <= floor && this.vy < 0) {
        const hit = -this.vy;
        this.airborne = false; this.y = floor; this.vy *= -0.15;
        if (hit > 3.5) {
          if (G.fx && onWater) G.fx.splash(this.x, SEA_LEVEL, this.z, clamp(hit / 6, 0.6, 1.6));
          if (G.audio && onWater) G.audio.splash(this.x, this.z);
          if (ridden && G.cam) G.cam.shake(clamp(hit / 14, 0.1, 0.45));
        }
      }
    } else {
      this.vy += ((floor - this.y) * 55 - this.vy * 10) * dt;
      this.y += this.vy * dt;
      // a crest at speed throws it clear for a moment
      if (this.vy > 2.6 && planing > 0.6) { this.airborne = true; this.airTime = 0; }
      if (this.y < gy) { this.y = gy; this.vy = Math.max(0, this.vy); }
    }
    // move, then keep it out of quays, piers, pillars and hulls
    const ox = this.x, oz = this.z, pvx = this.vx, pvz = this.vz;
    this.x += this.vx * dt; this.z += this.vz * dt;
    let impact = 0;
    // something solid rising above the hull (a quay, a pier's deck, a sea wall) at the bow or the stern
    for (const lz2 of [HULL_L * 0.48, -HULL_L * 0.4]) {
      const [px, pz] = this.local(0, lz2);
      const g2 = groundHeight(px, pz, this.y + 0.6);
      if (g2 > this.y + 0.42 && g2 > SEA_LEVEL - 0.05) {
        const into = Math.max(0, lz2 > 0 ? this.forwardSpeed : -this.forwardSpeed);
        impact = Math.max(impact, into);
        this.x = ox; this.z = oz;
        this.vx *= -0.25; this.vz *= -0.25;
        break;
      }
    }
    if (G.world && G.world.statics) {
      for (const lz2 of [0.9, -0.8]) {
        const [px, pz] = this.local(0, lz2);
        _probe.x = px; _probe.z = pz;
        if (G.world.statics.resolveCircle(_probe, this.y, 1.1, 0.62)) {
          const dx = _probe.x - px, dz = _probe.z - pz, dl = Math.hypot(dx, dz) || 1;
          const vn = (this.vx * dx + this.vz * dz) / dl;
          if (vn < 0) { impact = Math.max(impact, -vn); this.vx -= (dx / dl) * vn * 1.3; this.vz -= (dz / dl) * vn * 1.3; }
          this.x += dx; this.z += dz;
        }
      }
    }
    if (impact > 6 && !this.destroyed) {
      this.damage((impact - 6) * 22);
      if (G.cam && ridden) G.cam.shake(clamp(impact / 25, 0.2, 0.7));
      if (G.audio) G.audio.impact(clamp(impact / 20, 0.2, 1), this.x, this.y + 0.5, this.z, 'car');
      // a hard hit throws the rider over the bars (exitVehicle flings the body along the speed it had)
      if (ridden && impact > 15 && !this.destroyed) {
        const nvx = this.vx, nvz = this.vz;
        this.vx = pvx; this.vz = pvz; this.speed = Math.hypot(pvx, pvz);
        G.player.exitVehicle();
        this.vx = nvx * 0.3; this.vz = nvz * 0.3;
      }
    }
    this.speed = Math.hypot(this.vx, this.vz);
    // attitude: noses up onto the plane and down into the brake, leans into the turn, rocks on the swell
    const e = 0.9, s0 = this.swell(this.x + fx * e, this.z + fz * e, t) - this.swell(this.x - fx * e, this.z - fz * e, t);
    const s1 = this.swell(this.x + lx * e * 0.5, this.z + lz * e * 0.5, t) - this.swell(this.x - lx * e * 0.5, this.z - lz * e * 0.5, t);
    let pT = -0.07 * planing - 0.05 * thr * (1 - planing) + 0.06 * brk * smoothstep(1, 6, vf) - s0 * 0.5 / e;
    if (this.airborne) pT = clamp(-this.vy * 0.045, -0.3, 0.35);
    this.visPitch = damp(this.visPitch, pT, this.airborne ? 2.5 : 6, dt);
    const rT = clamp(this.yawRate * Math.abs(vf) * 0.028, -0.5, 0.5) + s1 * 0.4;
    this.visRoll = damp(this.visRoll, rT, 4.5, dt);
    // the engine note: revs with the throttle and the speed, races in the air
    const rpmT = 900 + thr * 3200 + Math.abs(vf) * 130 + (this.airborne && thr > 0 ? 1500 : 0) + (!onWater && thr > 0 ? 1200 : 0);
    this.rpm = damp(this.rpm, Math.min(7600, rpmT), 4, dt);
    this.gear = vf < -0.4 ? -1 : 1;
    this.sync();
    if (!onWater || this.destroyed) { this.wakeLast = null; return; }
    // spray and wake
    if (G.fx && !this.airborne) this.spray(dt, vf, thr, fx, fz, lx, lz);
    if (wake) {
      const [sx, sz] = this.local(0, -HULL_L * 0.45);
      const st = clamp(Math.abs(vf) / 16, 0.3, 1);
      if (Math.abs(vf) > 2.2 && !this.airborne) {
        const L = this.wakeLast;
        if (!L) this.wakeLast = { x: sx, z: sz, t: G.time, s: 0 };
        else if (Math.hypot(sx - L.x, sz - L.z) > 1.3) { wake.add(L.x, L.z, L.t, L.s, sx, sz, G.time, st); L.x = sx; L.z = sz; L.t = G.time; L.s = st; }
      } else this.wakeLast = null;
    }
  }

  spray(dt, vf, thr, fx, fz, lx, lz) {
    const P = G.fx.alphaP, m = G.fx.mult, sp = Math.abs(vf);
    // (the lit particles keep their own colour: at night the spray dims with the light it catches)
    const nt = G.atmos ? G.atmos.night : 0, L = lerp(1, 0.4, nt);
    // rooster tail off the jet: up and back, more on the throttle and the boost
    const n = (thr * (this.inBoost ? 120 : 80) + sp * 2) * dt * m;
    this.sprayAcc += n;
    const [nx, nz] = this.local(0, -HULL_L * 0.5);
    while (this.sprayAcc >= 1) {
      this.sprayAcc -= 1;
      const back = sp * rand(0.2, 0.45) + 1.5, up = rand(2.5, 6) * (0.5 + 0.5 * thr), side = rand(-1.1, 1.1);
      const drop = Math.random() < 0.35;
      P.emit(nx + rand(-0.15, 0.15), SEA_LEVEL + 0.15, nz + rand(-0.15, 0.15),
        this.vx - fx * back + lx * side, up, this.vz - fz * back + lz * side,
        rand(0.45, 0.85), drop ? 0.09 : 0.14, drop ? 0.06 : rand(0.55, 1.0), 0.9 * L, 0.94 * L, 0.98 * L, drop ? 0.9 : 0.55, 0, 0.7, 9.5, drop ? 2 : 0, drop ? 1.6 : 1);
    }
    // bow spray peeling off both sides at speed
    if (sp > 6 && Math.random() < dt * sp * 1.6 * m) {
      const [bx, bz] = this.local(0, HULL_L * 0.2);
      for (const s of [-1, 1]) {
        const out = rand(2, 3.5) * s;
        P.emit(bx + lx * s * 0.55, SEA_LEVEL + 0.1, bz + lz * s * 0.55, this.vx * 0.55 + lx * out, rand(1.2, 2.6), this.vz * 0.55 + lz * out,
          rand(0.35, 0.6), 0.14, rand(0.5, 0.8), 0.88 * L, 0.92 * L, 0.96 * L, 0.5, 0, 1.2, 9, 0);
      }
    }
  }

  sync() {
    const m = this.mesh;
    // (out of sight at a distance; the little parts only near the camera)
    const c = G.camera ? G.camera.position : null;
    if (c) { const d2 = (c.x - this.x) ** 2 + (c.z - this.z) ** 2; m.visible = d2 < 1100 * 1100; m.userData.detail.visible = d2 < 80 * 80; }
    m.position.set(this.x, this.y, this.z);
    m.rotation.order = 'YXZ';
    m.rotation.set(this.pitch + this.visPitch, this.heading, -this.visRoll);
    m.userData.bars.rotation.y = this.steer * 0.38;
  }

  dispose() { this.scene.remove(this.mesh); this.removed = true; }
}

// ---------- the wake: foam strips laid on the sea behind every moving jet ski, spreading and fading ----------
const WAKE_N = 360, WAKE_LIFE = 9;
class Wake {
  constructor(scene) {
    this.seg = new Float32Array(WAKE_N * 9);   // each end: x, z, birth, strength; then v at the first end
    this.i = 0; this.vAcc = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(WAKE_N * 4 * 3);
    this.col = new Float32Array(WAKE_N * 4 * 4);
    this.uv = new Float32Array(WAKE_N * 4 * 2);
    const nrm = new Float32Array(WAKE_N * 4 * 3), idx = [];
    for (let k = 0; k < WAKE_N; k++) {
      for (let j = 0; j < 4; j++) nrm[(k * 4 + j) * 3 + 1] = 1;
      const b = k * 4; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idx);
    const m = atmoMat(new THREE.MeshStandardMaterial({ map: foamTexture(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.85, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'wake');
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.geo = g;
    this.live = 0;
  }
  add(x0, z0, t0, s0, x1, z1, t1, s1) {
    const k = this.i, o = k * 9, S = this.seg, L = Math.hypot(x1 - x0, z1 - z0);
    S[o] = x0; S[o + 1] = z0; S[o + 2] = t0; S[o + 3] = s0; S[o + 4] = x1; S[o + 5] = z1; S[o + 6] = t1; S[o + 7] = s1; S[o + 8] = this.vAcc;
    this.vAcc = (this.vAcc + L / 7) % 64;
    this.i = (k + 1) % WAKE_N;
    this.live = WAKE_LIFE;
  }
  update(dt) {
    if (this.live <= 0) { this.mesh.visible = false; return; }
    this.live -= dt;
    this.mesh.visible = true;
    const S = this.seg, P = this.pos, C = this.col, U = this.uv, now = G.time, y = SEA_LEVEL + 0.035;
    for (let k = 0; k < WAKE_N; k++) {
      const o = k * 9, b = k * 4, age1 = now - S[o + 6];
      if (!(age1 >= 0 && age1 < WAKE_LIFE)) { for (let j = 0; j < 4; j++) C[(b + j) * 4 + 3] = 0; continue; }
      const x0 = S[o], z0 = S[o + 1], x1 = S[o + 4], z1 = S[o + 5];
      const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      // each end spreads and fades by its own age (so neighbouring strips meet), the V opening behind the boat
      const v0 = S[o + 8], v1 = v0 + L / 7;
      for (let e = 0; e < 2; e++) {
        const age = Math.max(0, now - S[o + 2 + e * 4]), s = S[o + 3 + e * 4];
        const w = 0.5 + age * 0.95 * Math.max(s, 0.3);
        const a = age < WAKE_LIFE ? s * Math.pow(1 - age / WAKE_LIFE, 1.6) * smoothstep(0, 0.15, age) * 0.95 : 0;
        const x = e ? x1 : x0, z = e ? z1 : z0, v = e ? v1 : v0;
        for (let side = 0; side < 2; side++) {
          const j = b + e * 2 + side, sg = side ? -1 : 1, q = j * 3, c = j * 4;
          P[q] = x + nx * w * sg; P[q + 1] = y; P[q + 2] = z + nz * w * sg;
          C[c] = 1; C[c + 1] = 1; C[c + 2] = 1; C[c + 3] = a;
          U[j * 2] = side; U[j * 2 + 1] = v;
        }
      }
    }
    const g = this.geo;
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.uv.needsUpdate = true;
  }
}

// where the jet skis wait: three in the shallows off the west beach (a short walk from where the game starts) and
// two tied up at the end of each of two marina piers on the east shore
const DOCKS = [
  { x: -781, z: 34, h: -Math.PI / 2 }, { x: -781, z: 41, h: -Math.PI / 2 - 0.15 }, { x: -782, z: 48, h: -Math.PI / 2 + 0.1 },
  { x: 838.6, z: 398.5, h: Math.PI / 2 }, { x: 838.6, z: 401.5, h: Math.PI / 2 },
  { x: 838.6, z: 468.5, h: Math.PI / 2 }, { x: 838.6, z: 471.5, h: Math.PI / 2 },
];

export class JetSkis {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.wake = new Wake(scene);
    DOCKS.forEach((d, i) => { const j = new JetSki(scene, d.x, d.z, d.h, PAINTS[i % PAINTS.length]); j.keep = true; j.home = d; this.list.push(j); });
  }
  // a fresh one on the nearest water within reach of (x, z) - the phone's delivery
  spawnNear(x, z) {
    let best = null;
    for (let r = 4; r <= 90 && !best; r += 4) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (SEA_LEVEL - groundHeight(px, pz, SEA_LEVEL + 0.5) < 0.9) continue;
        _probe.x = px; _probe.z = pz;
        if (G.world.statics.resolveCircle(_probe, SEA_LEVEL - 0.3, 1.2, 2.2)) continue;
        best = { x: px, z: pz, h: Math.atan2(px - x, pz - z) };
        break;
      }
    }
    if (!best) return null;
    // only so many: the oldest delivered one nobody is on goes
    const extra = this.list.filter((j) => !j.home && j.driver !== 'player');
    if (extra.length >= 4) { const o = extra[0]; o.dispose(); this.list.splice(this.list.indexOf(o), 1); }
    const j = new JetSki(this.scene, best.x, best.z, best.h);
    this.list.push(j);
    return j;
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const j = this.list[i];
      j.update(dt, this.wake);
      // a wreck sinks and a dock's own comes back to its mooring once nobody is looking
      if (j.destroyed) {
        j.sinking += dt;
        j.mesh.position.y -= j.sinking * 0.3;
        if (j.sinking > 6) {
          const home = j.home;
          j.dispose(); this.list.splice(i, 1);
          if (home) { const n = new JetSki(this.scene, home.x, home.z, home.h); n.keep = true; n.home = home; this.list.push(n); }
        }
      }
    }
    this.wake.update(dt);
  }
}
