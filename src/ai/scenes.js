// Street scenes that make the city feel alive: fist fights with a ring of onlookers (cheering,
// filming on their phones), muggings the player can stop, street-food vendors with carts, and cars
// that stop at the curb to drop off or pick up passengers (who use the doors).
import * as THREE from 'three';
import { G } from '../core/state.js';
import { Ped, ringPoint, LANE_C, variantOf } from './peds.js';
import { CELL, N, BT, COAST, CURB_H, groundHeight, blockAt } from '../world/layout.js';
import { rand, randInt, pick, clamp } from '../core/math.js';
import { atmoMat } from '../engine/shaderlib.js';
import { makeGunMesh } from '../combat/weapons.js';

const alive = (p) => p && !p.dead && G.chars.includes(p);
const camFwd = new THREE.Vector3();

// a sidewalk point on a block ring near the player, preferably in front of the camera
function findSpot(minD, maxD, tries = 14) {
  const P = G.player.vehicle || G.player.pos;
  const px = P.x, pz = P.z;
  G.camera.getWorldDirection(camFwd);
  let best = null, bs = -9;
  for (let t = 0; t < tries; t++) {
    const bx = Math.floor(px / CELL) + randInt(-1, 1), bz = Math.floor(pz / CELL) + randInt(-1, 1);
    if (bx < -N || bx >= N || bz < -N || bz >= N) continue;
    const b = G.world.blocks[(bx + N) * 2 * N + (bz + N)];
    const s = rand(0, 8 * LANE_C), P2 = 2 * LANE_C, seg = s % P2;
    if (seg < 8 || seg > P2 - 8) continue; // not at corners
    const [x, z] = ringPoint(b.cx, b.cz, LANE_C, s);
    const d = Math.hypot(x - px, z - pz);
    if (d < minD || d > maxD) continue;
    const score = ((x - px) * camFwd.x + (z - pz) * camFwd.z) / d + Math.random() * 0.3;
    if (score > bs) { bs = score; best = { x, z, b, s }; }
  }
  return best;
}

// ---------------- brawl ----------------
class Brawl {
  constructor(spot) {
    this.kind = 'brawl';
    this.x = spot.x; this.z = spot.z;
    this.t = 0; this.stage = 'argue'; this.next = 0.8; this.turn = 0; this.crowdT = 2;
    this.argueFor = rand(7, 11);
    const [ax, az] = ringPoint(spot.b.cx, spot.b.cz, LANE_C, spot.s + 1.6);
    const mk = (x, z, v) => {
      const p = G.peds.add(new Ped(null, rand(1.0, 1.08), v));
      p.pos.set(x, groundHeight(x, z), z);
      p.tough = true; p.scene = this; p.state = 'argue';
      return p;
    };
    this.a = mk(spot.x, spot.z, variantOf('m'));
    this.b = mk(ax, az, variantOf(Math.random() < 0.82 ? 'm' : 'f'));
    this.a.foe = this.b; this.b.foe = this.a;
    this.crowd = [];
    for (const p of G.peds.list) {
      if (this.crowd.length >= 3) break;
      if (p === this.a || p === this.b || p.scene || p.keep || p.isCop || p.leader || p.isDown) continue;
      if (p.state !== 'walk' && p.state !== 'idle') continue;
      if (Math.hypot(p.pos.x - this.x, p.pos.z - this.z) < 26) this.addCrowd(p);
    }
    const extra = randInt(2, 3);
    for (let k = 0; k < extra; k++) {
      const a = Math.random() * Math.PI * 2, r = rand(7, 12);
      const x = this.x + Math.cos(a) * r, z = this.z + Math.sin(a) * r;
      if (G.world.statics.query(x - 0.4, z - 0.4, x + 0.4, z + 0.4).length) continue;
      const p = G.peds.add(new Ped());
      p.pos.set(x, groundHeight(x, z), z);
      this.addCrowd(p);
    }
  }
  addCrowd(p) {
    const n = this.crowd.length;
    const a = (n / 6) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(3.2, 4.6);
    const cx = (this.a.pos.x + this.b.pos.x) / 2, cz = (this.a.pos.z + this.b.pos.z) / 2;
    p.scene = this; p.state = 'crowd';
    p.spot = { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, cx, cz };
    p.pose = pick(['film', 'cheer', 'film', null, 'cheer']);
    p.idleStyle = p.pose ? undefined : 2;
    this.crowd.push(p);
  }
  update(dt) {
    this.t += dt;
    const a = this.a, b = this.b;
    if (!alive(a) || !alive(b)) { this.finish(); return; }
    if (this.stage === 'argue') {
      if (this.t > this.next) {
        const spk = this.turn++ % 2 ? b : a;
        const dur = spk.say('argue', { priority: 1, range: 32, cooldown: 0 });
        this.next = this.t + (dur ? dur + 0.25 : 1.3);
        if (Math.random() < 0.3) spk.human.action('reach', 0.4); // a shove
      }
      if (this.t > this.argueFor) {
        if (Math.random() < 0.85) { this.stage = 'fight'; a.state = 'brawl'; b.state = 'brawl'; a.say('fightTaunt', { priority: 2, range: 32, cooldown: 0 }); }
        else this.finish();
      }
    } else if (this.stage === 'fight') {
      this.crowdT -= dt;
      if (this.crowdT <= 0) {
        this.crowdT = rand(2.5, 4.5);
        const c = this.crowd.filter(alive);
        if (c.length) { const p = pick(c); p.say(p.pose === 'film' ? 'crowdFilm' : 'crowdCheer', { priority: 1, range: 30, cooldown: 0 }); }
      }
      if (this.t > 50) this.finish();
    } else if (this.stage === 'over' && this.t > this.overAt + 7) this.finish();
  }
  onKO(loser, winner) {
    if (this.stage !== 'fight') return;
    this.stage = 'over'; this.overAt = this.t;
    this.loser = loser; this.winner = winner;
    winner.state = 'script'; winner.pose = null; winner.go = null;
    winner.faceH = Math.atan2(loser.pos.x - winner.pos.x, loser.pos.z - winner.pos.z);
    setTimeout(() => { if (alive(winner)) winner.say('fightTaunt', { priority: 2, range: 32, cooldown: 0 }); }, 700);
    const c = this.crowd.filter(alive);
    if (c.length) setTimeout(() => { const p = pick(c); if (alive(p)) p.say('crowdCheer', { priority: 1, range: 30, cooldown: 0 }); }, 2600);
  }
  onGetUp(p) {
    if (p === this.loser) { p.scene = null; p.flee(this.winner.pos.x, this.winner.pos.z, rand(5, 8)); }
  }
  onLeave(p) {
    if (this.done) return;
    if (p === this.a || p === this.b) this.finish();
    else { const i = this.crowd.indexOf(p); if (i >= 0) this.crowd.splice(i, 1); }
  }
  finish() {
    if (this.done) return;
    this.done = true;
    for (const p of [this.a, this.b, ...this.crowd]) {
      if (!p || p.scene !== this) continue;
      p.scene = null;
      if (!p.dead && !p.isDown && ['argue', 'brawl', 'crowd', 'script'].includes(p.state)) p.resume();
    }
  }
}

// ---------------- mugging ----------------
class Mugging {
  constructor(spot) {
    this.kind = 'mug';
    this.t = 0; this.stage = 'approach';
    const b = spot.b;
    const [fx, fz] = ringPoint(b.cx, b.cz, LANE_C, spot.s + 30);
    const [bx2, bz2] = ringPoint(b.cx, b.cz, LANE_C, spot.s - 7);
    this.victim = G.peds.add(new Ped());
    this.victim.pos.set(spot.x, groundHeight(spot.x, spot.z), spot.z);
    this.victim.state = 'script'; this.victim.scene = this;
    this.victim.go = { x: fx, z: fz, speed: 1.1 };
    this.mugger = G.peds.add(new Ped(null, rand(1.0, 1.06), variantOf('m', { top: 'hoodie', bottom: 'pants', shoes: 'sneaker' })));
    this.mugger.pos.set(bx2, groundHeight(bx2, bz2), bz2);
    this.mugger.state = 'script'; this.mugger.scene = this; this.mugger.tough = true;
    this.gun = makeGunMesh('pistol', false);
    this.mugger.human.bones.haR.add(this.gun);
  }
  update(dt) {
    this.t += dt;
    const v = this.victim, m = this.mugger;
    if (!alive(m)) { this.checkHero(); return; }
    if (this.stage === 'approach') {
      if (!alive(v)) { this.finish(); return; }
      m.go = { x: v.pos.x, z: v.pos.z, speed: 2.3 };
      if (Math.hypot(m.pos.x - v.pos.x, m.pos.z - v.pos.z) < 1.5 || this.t > 25) {
        this.stage = 'demand'; this.t = 0;
        v.go = null; m.go = null;
        v.faceH = Math.atan2(m.pos.x - v.pos.x, m.pos.z - v.pos.z);
        m.faceH = Math.atan2(v.pos.x - m.pos.x, v.pos.z - m.pos.z);
        m.pose = 'point';
        m.say('muggerDemand', { priority: 2, range: 34, cooldown: 0 });
      }
    } else if (this.stage === 'demand') {
      if (!alive(v)) { this.release(); return; }
      if (this.t > 1.5 && !this.hands) { this.hands = true; v.human.action('handsup', 2.4); v.sayLine({ en: 'Okay! Okay! Take it! Please!', ko: '알았어! 알았어! 가져가! 제발!' }, { priority: 2, range: 34 }); }
      if (this.t > 3.3 && !this.took) { this.took = true; m.pose = null; m.human.action('reach', 0.8); }
      if (this.t > 4.2) {
        this.stage = 'run'; this.t = 0;
        m.stolen = randInt(150, 600);
        m.isMugger = true;
        m.scene = this;
        m.state = 'flee'; m.timer = 16; m.threat = { x: v.pos.x, z: v.pos.z };
        v.state = 'script'; v.go = null;
        setTimeout(() => { if (alive(v)) v.sayLine({ en: 'Help! He took my wallet!', ko: '도와주세요! 저놈이 지갑 가져갔어요!' }, { priority: 2, range: 40, angry: true }); }, 500);
      }
    } else if (this.stage === 'run') {
      if (m.isDown) { this.checkHero(); return; }
      if (this.t > 4 && v.state === 'script' && alive(v)) { v.scene = null; v.resume(); }
      if (this.t > 30) this.release();
    }
  }
  checkHero() {
    if (this.done) return;
    const v = this.victim, m = this.mugger, P = G.player;
    if (m && m.isDown && (m.lastHitBy === P || m.lastHitBy === 'player') && alive(v) && Math.hypot(P.pos.x - v.pos.x, P.pos.z - v.pos.z) < 45) {
      const reward = 50 + Math.round((m.stolen || 200) * 0.25 / 10) * 10;
      setTimeout(() => {
        if (alive(v)) v.say('thanksHero', { priority: 3, range: 60, cooldown: 0 });
        P.addMoney(reward, true);
        if (G.hud) G.hud.toast(`강도를 막아 냈어요 · 사례금 <b>$${reward}</b> (강도의 지갑도 뒤져 보세요)`, 5);
      }, 800);
    }
    this.release();
  }
  onLeave(p) { if (p === this.mugger && this.stage !== 'run') this.release(); }
  release() {
    if (this.done) return;
    this.done = true;
    for (const p of [this.victim, this.mugger]) {
      if (!p || p.scene !== this) continue;
      p.scene = null;
      if (!p.dead && !p.isDown && p.state === 'script') p.resume();
    }
  }
  finish() { this.release(); }
}

// ---------------- curbside drop-off / pick-up ----------------
function curbCar(minD, maxD) {
  const P = G.player.vehicle || G.player.pos;
  const cands = [];
  for (const v of G.vehicles) {
    const ai = v.ai;
    if (!ai || ai.mode !== 'traffic' || ai.hold || ai.stun > 0 || v.speed < 4 || !v.doorPoint || v.isHeli) continue;
    if (v.type === 'police' || v.type === 'bus' || v.type === 'truck' || v.rider) continue;
    if (!ai.edge || ai.edge.l !== 1) continue;
    const w = ai.wps && ai.wps[0];
    if (!w || w.inter || Math.hypot(w.x - v.x, w.z - v.z) < 22) continue;
    const d = Math.hypot(v.x - P.x, v.z - P.z);
    if (d > minD && d < maxD) cands.push(v);
  }
  return cands.length ? pick(cands) : null;
}

class DropOff {
  constructor(v) {
    this.kind = 'drop'; this.v = v; this.t = 0; this.stage = 'stop';
    v.ai.hold = true; v.rider = true;
  }
  update(dt) {
    this.t += dt;
    const v = this.v;
    if (!v || v.removed || v.destroyed || !v.ai) { this.finish(); return; }
    if (this.stage === 'stop') {
      if (v.speed < 0.4) {
        this.stage = 'exit'; this.t = 0;
        const p = G.peds.add(new Ped());
        this.ped = p;
        p.startCar(v, 'R', 'exit', (pp) => {
          // step onto the sidewalk and carry on
          const out = v.local(-v.halfW - 3.2, 0);
          const b = blockAt(G.world.blocks, out[0], out[1]);
          if (b) { pp.pos.y = groundHeight(pp.pos.x, pp.pos.z); pp.state = 'walk'; pp.setBlock(b); }
          this.stage = 'leave'; this.t = 0;
        });
      } else if (this.t > 7) this.finish();
    } else if (this.stage === 'exit') {
      if (this.t > 8) this.finish();
    } else if (this.stage === 'leave' && this.t > 0.9) this.finish();
  }
  finish() {
    if (this.done) return;
    this.done = true;
    const v = this.v;
    if (v && !v.removed) { if (v.ai) v.ai.hold = false; v.rider = false; v.doorRTarget = 0; }
  }
}

class PickUp {
  constructor(spot) {
    this.kind = 'pick'; this.t = 0; this.stage = 'wait';
    const b = spot.b, lx = spot.x - b.cx, lz = spot.z - b.cz;
    // outward normal of this block side and the curb position
    const n = Math.abs(lx) > Math.abs(lz) ? [Math.sign(lx), 0] : [0, Math.sign(lz)];
    this.n = n;
    const cx = n[0] ? b.cx + n[0] * 41.2 : spot.x, cz = n[1] ? b.cz + n[1] * 41.2 : spot.z;
    this.ped = G.peds.add(new Ped());
    this.ped.pos.set(cx, groundHeight(cx, cz), cz);
    this.ped.state = 'hail'; this.ped.scene = this;
    this.ped.faceH = Math.atan2(n[0], n[1]);
    this.dir = [-n[1], n[0]]; // travel direction of cars whose passenger side faces the curb
    this.h = Math.atan2(this.dir[0], this.dir[1]);
  }
  update(dt) {
    this.t += dt;
    const p = this.ped;
    if (!alive(p) || p.isDown) { this.finish(); return; }
    if (this.stage === 'wait') {
      if (p.state !== 'hail') { this.finish(); return; }
      let best = null, bd = 60;
      for (const v of G.vehicles) {
        const ai = v.ai;
        if (!ai || ai.mode !== 'traffic' || ai.hold || v.rider || !v.doorPoint || v.type === 'police' || v.type === 'bus' || v.type === 'truck') continue;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        if (fx * this.dir[0] + fz * this.dir[1] < 0.9) continue;
        const rx = p.pos.x - v.x, rz = p.pos.z - v.z;
        const along = rx * this.dir[0] + rz * this.dir[1];
        const lat = -(rx * this.n[0] + rz * this.n[1]);
        if (lat < 1.5 || lat > 5) continue;
        if (along > 3 && along < bd) { bd = along; best = v; }
      }
      p.pose = best && bd < 45 ? 'wave' : null;
      if (best && bd < 9 && best.speed < 15) {
        this.v = best; best.ai.hold = true; best.rider = true;
        this.stage = 'stopping'; this.t = 0;
      }
      if (this.t > 45) this.finish();
    } else if (this.stage === 'stopping') {
      const v = this.v;
      if (!v || v.removed || !v.ai) { this.finish(); return; }
      if (v.speed < 0.4) {
        this.stage = 'board'; this.t = 0;
        p.scene = null; p.pose = null;
        p.startCar(v, 'R', 'enter', () => { this.stage = 'go'; this.t = 0; });
      } else if (this.t > 6) this.finish();
    } else if (this.stage === 'board') {
      if (this.t > 14 || p.state !== 'car') this.finish();
    } else if (this.stage === 'go' && this.t > 0.6) this.finish();
  }
  onLeave() { this.finish(); }
  finish() {
    if (this.done) return;
    this.done = true;
    const v = this.v;
    if (v && !v.removed && v.ai) v.ai.hold = false;
    if (v && this.stage !== 'go') v.rider = false;
    const p = this.ped;
    if (p && p.scene === this) { p.scene = null; if (!p.dead && p.state === 'hail') p.resume(); }
  }
}

// ---------------- street-food vendors ----------------
function cartGeometry() {
  const parts = [];
  const add = (geo, color) => {
    const g = geo.toNonIndexed();
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    parts.push(g);
  };
  add(new THREE.BoxGeometry(1.7, 0.85, 0.85).translate(0, 0.62, 0), '#d8dde2');
  add(new THREE.BoxGeometry(1.72, 0.12, 0.87).translate(0, 1.1, 0), '#9aa3ab');
  add(new THREE.BoxGeometry(1.5, 0.3, 0.05).translate(0, 0.72, 0.44), '#c8261e');
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 14).rotateZ(Math.PI / 2).translate(0.62, 0.22, 0.38), '#222');
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 14).rotateZ(Math.PI / 2).translate(0.62, 0.22, -0.38), '#222');
  add(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6).translate(-0.6, 1.8, 0), '#666');
  add(new THREE.BoxGeometry(0.5, 0.25, 0.4).translate(0.3, 1.28, 0), '#f2b705');
  // striped umbrella
  const seg = 12;
  for (let i = 0; i < seg; i++) {
    const g = new THREE.ConeGeometry(1.25, 0.5, seg, 1, true, (i / seg) * Math.PI * 2, (Math.PI * 2) / seg).translate(-0.6, 2.62, 0);
    add(g, i % 2 ? '#ffffff' : '#e8452c');
  }
  return parts;
}

class Vendors {
  constructor(scene) {
    this.scene = scene;
    this.spots = [];
    const blocks = G.world.blocks;
    for (const b of blocks) {
      if (b.type === BT.PARK || b.type === BT.PLAZA) {
        for (const s of [LANE_C * 1, LANE_C * 5]) {
          const [x, z] = ringPoint(b.cx, b.cz, LANE_C + 1.35, s);
          const lx = x - b.cx, lz = z - b.cz;
          const h = Math.abs(lx) > Math.abs(lz) ? Math.atan2(-Math.sign(lx), 0) : Math.atan2(0, -Math.sign(lz));
          this.spots.push({ x, z, h: h + Math.PI });
        }
      }
    }
    for (let u = -600; u <= 600; u += 300) {
      this.spots.push({ x: u + 20, z: 713.5, h: Math.PI }, { x: u - 20, z: -713.5, h: 0 }, { x: 713.5, z: u, h: -Math.PI / 2 }, { x: -713.5, z: u + 15, h: Math.PI / 2 });
    }
    this.parts = cartGeometry();
    this.mat = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide }));
    this.geo = null;
    for (const s of this.spots) s.mesh = null;
    this.callT = 5;
  }
  mesh() {
    // the Rodin hot dog cart (world/propmodels.js); the box-and-cone cart below only if it couldn't be loaded
    const model = G.propModels && G.propModels.cartModel('hotdog');
    if (model) return model;
    if (!this.geo) {
      const pos = [], col = [], nrm = [];
      for (const g of this.parts) { pos.push(...g.attributes.position.array); col.push(...g.attributes.color.array); nrm.push(...g.attributes.normal.array); }
      this.geo = new THREE.BufferGeometry();
      this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      this.geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    const m = new THREE.Mesh(this.geo, this.mat);
    m.castShadow = true;
    return m;
  }
  update(dt) {
    const P = G.player.vehicle || G.player.pos;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - P.x, s.z - P.z);
      if (d < 120 && !s.mesh) {
        s.mesh = this.mesh();
        const fx = Math.sin(s.h), fz = Math.cos(s.h);
        s.cart = { x: s.x + fx * 0.9, z: s.z + fz * 0.9 };
        s.mesh.position.set(s.cart.x, CURB_H, s.cart.z);
        s.mesh.rotation.y = s.h;
        this.scene.add(s.mesh);
        s.col = G.world.statics.add({ kind: 'cyl', x: s.cart.x, z: s.cart.z, r: 0.9, minY: -1, maxY: 1.2 });
      } else if (d > 170 && s.mesh) {
        this.scene.remove(s.mesh); s.mesh = null;
        if (s.col) { G.world.statics.remove(s.col); s.col = null; }
      }
      if (d < 100 && (!s.ped || !alive(s.ped))) {
        if (!s.ped || s.respawn === undefined) s.respawn = 0;
        if ((s.respawn -= dt) <= 0) {
          const p = G.peds.add(new Ped());
          p.pos.set(s.x, groundHeight(s.x, s.z), s.z);
          p.state = 'vendor'; p.keep = true; p.home = null; p.faceH = s.h + Math.PI; p.heading = s.h + Math.PI;
          p.voice.label = '노점상';
          p.go = { x: s.x, z: s.z, speed: 1 };
          s.ped = p; s.respawn = 60;
        }
      } else if (d > 150 && s.ped) { if (G.chars.includes(s.ped)) G.peds.remove(s.ped); s.ped = null; }
    }
    // the nearest vendor calls out to the player
    this.callT -= dt;
    if (this.callT <= 0) {
      this.callT = rand(9, 15);
      let best = null, bd = 16;
      for (const s of this.spots) if (s.ped && alive(s.ped) && s.ped.state === 'vendor') { const d = Math.hypot(s.x - P.x, s.z - P.z); if (d < bd) { bd = d; best = s; } }
      if (best) best.ped.say('vendorCall', { priority: 1, range: 24, cooldown: 0 });
      // a passer-by stops at a cart for a moment
      for (const s of this.spots) {
        if (!s.ped || !s.cart || Math.random() > 0.5) continue;
        const fx = Math.sin(s.h), fz = Math.cos(s.h);
        for (const p of G.peds.list) {
          if (p.state !== 'walk' || p.group || p.jogger || Math.hypot(p.pos.x - s.x, p.pos.z - s.z) > 14) continue;
          const tx = s.cart.x + fx * 1.0 + rand(-0.6, 0.6), tz = s.cart.z + fz * 1.0 + rand(-0.6, 0.6);
          p.goTo(tx, tz, { cb: (pp) => { pp.state = 'idle'; pp.timer = rand(5, 9); pp.faceH = s.h + Math.PI; pp.pose = Math.random() < 0.5 ? 'drink' : null; } });
          break;
        }
      }
    }
  }
}

export class Scenes {
  constructor(scene) {
    this.list = [];
    this.t = 12;
    this.carT = 8;
    this.vendors = new Vendors(scene);
  }
  update(dt) {
    if (!G.player || !G.peds) return;
    this.vendors.update(dt);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (!s.done) s.update(dt);
      if (s.done) this.list.splice(i, 1);
    }
    const heat = G.police ? G.police.heat : 0;
    // brawls / muggings / curbside hails
    this.t -= dt;
    if (this.t <= 0) {
      this.t = rand(30, 60);
      const n = this.list.filter((s) => s.kind === 'brawl' || s.kind === 'mug').length;
      if (n < 1 && heat === 0 && !G.player.vehicle) {
        const spot = findSpot(30, 75);
        if (spot) this.list.push(Math.random() < 0.6 ? new Brawl(spot) : new Mugging(spot));
      } else if (n < 1 && heat === 0) {
        const spot = findSpot(40, 90);
        if (spot && Math.random() < 0.5) this.list.push(new Brawl(spot));
      }
    }
    this.carT -= dt;
    if (this.carT <= 0) {
      this.carT = rand(12, 24);
      const n = this.list.filter((s) => s.kind === 'drop' || s.kind === 'pick').length;
      if (n < 2) {
        if (Math.random() < 0.55) { const v = curbCar(25, 85); if (v) this.list.push(new DropOff(v)); }
        else { const spot = findSpot(35, 80); if (spot) this.list.push(new PickUp(spot)); }
      }
    }
  }
}
