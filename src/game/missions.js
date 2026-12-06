// Activities: pickups (cash, health, armor, weapons), stunt jumps with slow motion, checkpoint races,
// delivery jobs and taxi fares. Markers are glowing additive cylinders; GPS points at the objective.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat, GLSL_FOG_FN, ATMO } from '../engine/shaderlib.js';
import { groundHeight, districtName, CELL, PROM, ramps } from '../world/layout.js';
import { makeGunMesh, WEAPON_BY_ID } from '../combat/weapons.js';
import { Ped } from '../ai/peds.js';
import { mulberry32, clamp, rand, pick } from '../core/math.js';
import { VTYPES } from '../vehicles/specs.js';

function markerMaterial(color) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(color) }, uT: { value: 0 } }]);
  const m = new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    // a see-through column of light: bright where you look along its wall (the rim), faint through the middle so
    // it reads as a cylinder rather than a glowing block, fading upward, with a ring of light where it meets the
    // ground and a few slow bands rising up it; brighter at night, gentle in daylight (it used to bloom into a box)
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vWP; varying vec3 vN;
      void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uT; uniform float uNight; varying vec2 vUv; varying vec3 vWP; varying vec3 vN;
      ${GLSL_FOG_FN}
      void main(){
        vec3 V = normalize(cameraPosition - vWP);
        float rim = 1.0 - abs(dot(normalize(vec3(vN.x, 0.0, vN.z)), normalize(vec3(V.x, 0.0, V.z))));
        float h = vUv.y;
        float fade = pow(clamp(1.0 - h, 0.0, 1.0), 2.2);
        float bands = 0.75 + 0.25 * sin(uT * 2.0 - h * 14.0);
        float a = fade * mix(0.12, 0.7, rim * rim) * bands;
        a += (1.0 - smoothstep(0.0, 0.06, h)) * 0.55;
        float f = fogFactorAt(vWP);
        gl_FragColor = vec4(uColor * mix(0.75, 1.7, uNight) * (1.0 - f * 0.85), a);
      }`,
  });
  m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; };
  return m;
}

export class Marker {
  constructor(scene, x, z, color, r = 3, h = 6) {
    const y = groundHeight(x, z);
    this.mat = markerMaterial(color);
    this.cyl = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 36, 1, true).translate(0, 0.5, 0), this.mat);
    this.cyl.position.set(x, y, z);
    this.cyl.scale.set(r, h, r);
    this.cyl.renderOrder = 12;
    scene.add(this.cyl);
    this.x = x; this.z = z; this.r = r; this.color = color;
    this.scene = scene;
  }
  set visible(v) { this.cyl.visible = v; }
  update(t) { this.mat.uniforms.uT.value = t; }
  dispose() { this.scene.remove(this.cyl); this.mat.dispose(); }
}

const RACES = [
  { name: '다운타운 서킷', pts: [[0, 60], [0, 200], [200, 200], [200, -200], [-200, -200], [-200, 100], [0, 100], [0, 60]], reward: 4000 },
  { name: '코스탈 일주', pts: [[700, -60], [700, 700], [-700, 700], [-700, -700], [700, -700], [700, -80]], reward: 9000 },
  { name: '코랄 비치 스프린트', pts: [[750, -640], [748, -420], [734, -262], [742, -60], [752, 160], [752, 420], [748, 640]], reward: 3000 },
];
// car orders: what clients ask for, and what a perfect one pays
const ORDER_CARS = ['sports', 'super', 'muscle', 'suv', 'pickup'];
const ORDER_PAY = { sports: 3500, super: 6000, muscle: 3000, suv: 2500, pickup: 2000 };
const JOB_SPOTS = [
  [140, 58], [-262, 340], [460, -540], [-560, -142], [300, 438], [-90, -458], [612, 242], [-640, 520], [40, -660], [-380, -340],
];

export class Missions {
  constructor(scene) {
    this.scene = scene;
    this.t = 0;
    this.active = null;
    this.stunt = null;
    this.stuntsDone = new Set();
    this.raceMarkers = RACES.map((r, i) => {
      const m = new Marker(scene, r.pts[0][0], r.pts[0][1], '#ffd166', 4.5, 7);
      m.race = i;
      return m;
    });
    this.jobMarkers = [JOB_SPOTS[0], JOB_SPOTS[3], JOB_SPOTS[6]].map(([x, z]) => new Marker(scene, x, z, '#7be3ff', 3.5, 6));
    this.cpMarker = null;
    this.buildPickups();
    this.bestTimes = {};
    try { this.bestTimes = JSON.parse(localStorage.getItem('solara.best') || '{}'); } catch (e) { /* ignore */ }
  }

  // ---------- pickups ----------
  buildPickups() {
    this.pickups = [];
    const rnd = mulberry32(4242);
    const cashMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0x2f7d46, emissive: 0x3cff7a, emissiveIntensity: 1.6, roughness: 0.5 }));
    const hpMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff3040, emissiveIntensity: 2.2 }));
    const arMat = atmoMat(new THREE.MeshStandardMaterial({ color: 0x2050ff, emissive: 0x3a7dff, emissiveIntensity: 2.0, metalness: 0.4, roughness: 0.3 }));
    const cashGeo = new THREE.BoxGeometry(0.55, 0.22, 0.3);
    const hpGeo = new THREE.BoxGeometry(0.5, 0.16, 0.16);
    const arGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.1, 20).rotateX(Math.PI / 2);
    const blocks = G.world.blocks;
    const add = (kind, x, z, extra = {}) => {
      const g = new THREE.Group();
      if (kind === 'cash') { const m = new THREE.Mesh(cashGeo, cashMat); g.add(m); const m2 = m.clone(); m2.position.y = 0.24; m2.rotation.y = 0.3; g.add(m2); }
      else if (kind === 'health') { g.add(new THREE.Mesh(hpGeo, hpMat)); const v = new THREE.Mesh(hpGeo, hpMat); v.rotation.z = Math.PI / 2; g.add(v); }
      else if (kind === 'armor') g.add(new THREE.Mesh(arGeo, arMat));
      else { const gun = makeGunMesh(extra.weapon, false); if (gun) { gun.rotation.set(0, 0, Math.PI / 2); gun.position.set(0, 0, 0); g.add(gun); } }
      const y = groundHeight(x, z) + 0.9;
      g.position.set(x, y, z);
      this.scene.add(g);
      this.pickups.push({ kind, x, z, y, g, t: 0, respawn: 0, ...extra });
    };
    for (let i = 0; i < 34; i++) {
      const b = blocks[Math.floor(rnd() * blocks.length)];
      const side = Math.floor(rnd() * 4), a = (rnd() - 0.5) * 60;
      const off = 38.6;
      const pts = [[a, off], [a, -off], [off, a], [-off, a]];
      add('cash', b.cx + pts[side][0], b.cz + pts[side][1], { amount: Math.round((200 + rnd() * 1300) / 50) * 50 });
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 4, u = -600 + rnd() * 1200, d = PROM + 12 + rnd() * 14;
      const pts = [[u, d], [u, -d], [d, u], [-d, u]];
      add('cash', pts[side][0], pts[side][1], { amount: 500 });
    }
    for (const h of G.world.hospitals) { add('health', h.x + 6, h.z - 1); add('health', h.x - 6, h.z - 1); }
    for (const s of G.world.stations) add('armor', s.x + 5, s.z - 1);
    const W = [['shotgun', 150, 125], ['smg', -238, -61], ['rifle', 461, 238], ['sniper', -700 - 20, 300], ['rpg', 734, 20], ['grenade', -150, 450], ['rifle', -480, -600], ['rpg', -12, -12 + 60],
      ['minigun', 300, 710.6], ['lmg', 25, -150], ['autoshot', -210.6, 120], ['lmg', -560, 610]];
    for (const [w, x, z] of W) add('weapon', x, z, { weapon: w });
  }

  // ---------- activities ----------
  startRace(i) {
    const r = RACES[i];
    this.end(false);
    this.active = { type: 'race', i, cp: 1, t: -3, pts: r.pts };
    G.hud.big(r.name, '3', '', 1);
    if (G.audio) G.audio.stinger('wanted');
    this.setCheckpoint();
  }
  setCheckpoint() {
    const a = this.active;
    if (this.cpMarker) this.cpMarker.dispose();
    const [x, z] = a.pts[a.cp];
    this.cpMarker = new Marker(this.scene, x, z, a.cp === a.pts.length - 1 ? '#ff8fab' : '#ffd166', 7, 9);
    G.hud.objective = { x, z, color: '#ffd166' };
  }
  startDelivery(fromSpot = null) {
    this.end(false);
    const P = G.player;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    const cands = JOB_SPOTS.filter(([x, z]) => Math.hypot(x - px, z - pz) > 450);
    const [x, z] = pick(cands.length ? cands : JOB_SPOTS);
    const dist = Math.hypot(x - px, z - pz);
    const limit = Math.round(dist / 15 + 25);
    this.active = { type: 'delivery', x, z, limit, t: 0, reward: Math.round((800 + dist * 2.2) / 50) * 50 };
    this.cpMarker = new Marker(this.scene, x, z, '#7be3ff', 5, 8);
    G.hud.objective = { x, z, color: '#7be3ff' };
    G.hud.big('배달 의뢰', `${districtName(x, z)}까지 ${limit}초`, '', 2.5);
  }
  // car order (from Maya): bring a particular kind of car to the drop - the better its shape, the better the pay
  startCarOrder(want = pick(ORDER_CARS)) {
    this.end(false);
    const P = G.player;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    const cands = JOB_SPOTS.filter(([x, z]) => Math.hypot(x - px, z - pz) > 300);
    const [x, z] = pick(cands.length ? cands : JOB_SPOTS);
    this.active = { type: 'carorder', want, x, z, base: ORDER_PAY[want] || 2500, t: 0 };
    this.cpMarker = new Marker(this.scene, x, z, '#ff9f43', 5, 8);
    G.hud.objective = { x, z, color: '#ff9f43' };
    G.hud.big('차량 수배', `${VTYPES[want].name} 한 대 · 차고까지`, '', 3);
  }
  updateCarOrder(dt, a, px, pz, v) {
    a.t += dt;
    const name = VTYPES[a.want].name, ok = v && v.type === a.want;
    G.hud.setMission(`<b>차량 수배</b> · ${name} · ${ok ? '확보! 차고로' : '찾아서 타세요'}`);
    if (ok && (a.x - px) ** 2 + (a.z - pz) ** 2 < 6.5 * 6.5 && Math.abs(v.speed) < 4) {
      const hp = clamp(v.health / (v.maxHealth || 1), 0, 1);
      const reward = Math.round((a.base * (0.35 + 0.65 * hp)) / 50) * 50;
      G.player.addMoney(reward, true);
      G.hud.missionComplete({ kicker: 'JOB COMPLETE', title: '차량 납품', sub: name, reward, stats: [['차 상태', `${Math.round(hp * 100)}%`], ['걸린 시간', fmtT(a.t)]] });
      this.end(false);
    }
  }
  // a hit (from Han): a man who owes money, hanging about with two friends who will step in. Knock him down;
  // killing him pays less (a dead man pays no debts) and the police take it far more seriously
  startHit() {
    this.end(false);
    const P = G.player;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    let b = null;
    for (let k = 0; k < 40 && !b; k++) { const c = pick(G.world.blocks); const d = Math.hypot(c.cx - px, c.cz - pz); if (d > 220 && d < 560) b = c; }
    b = b || pick(G.world.blocks);
    const x = b.cx + 37, z = b.cz + rand(-12, 12);
    const grp = { members: [] };
    const mk = (dx, dz, hp) => {
      const p = G.peds.add(new Ped());
      p.pos.set(x + dx, groundHeight(x + dx, z + dz), z + dz);
      p.keep = true; p.block = null; p.state = 'idle'; p.timer = 1e6; p.tough = true;
      p.health = p.maxHealth = hp; p.heading = rand(0, Math.PI * 2);
      p.group = grp; grp.members.push(p);
      return p;
    };
    const target = mk(0, 0, 150);
    const guards = [mk(1.3, 0.7, 110), mk(-1.1, 1.2, 110)];
    for (const gd of guards) gd.heading = Math.atan2(x - gd.pos.x, z - gd.pos.z);
    this.active = { type: 'hit', target, guards, x, z, t: 0 };
    G.hud.objective = { x, z, color: '#ff4d6d' };
    G.hud.big('표적 처리', `${districtName(x, z)} · 빚진 남자를 손봐 주세요`, '', 3);
  }
  updateHit(dt, a, px, pz) {
    a.t += dt;
    const T = a.target;
    if (!T || !G.peds.list.includes(T)) { this.end(true, '표적을 놓쳤습니다'); return; }
    G.hud.objective = { x: T.pos.x, z: T.pos.z, color: '#ff4d6d' };
    const d = Math.hypot(T.pos.x - px, T.pos.z - pz);
    G.hud.setMission(`<b>표적 처리</b> · ${districtName(T.pos.x, T.pos.z)} · ${Math.round(d)}m`);
    if (T.isDown || T.dead) {
      const killed = T.dead, reward = killed ? 1800 : 3000;
      G.player.addMoney(reward, true);
      if (killed && G.police) G.police.crime('kill', T.pos.x, T.pos.z);
      const downed = a.guards.filter((g) => g.isDown || g.dead).length;
      G.hud.missionComplete({ kicker: 'JOB COMPLETE', title: '표적 처리', sub: killed ? '…좀 과했네요 (보수 감액)' : '본때를 보여 줬습니다', reward, stats: [['걸린 시간', fmtT(a.t)], ['경호원 제압', `${downed} / ${a.guards.length}`]] });
      this.end(false);
    } else if (d > 900) this.end(true, '표적이 너무 멀어졌습니다');
  }
  startTaxi() {
    const P = G.player;
    if (!P.vehicle || P.vehicle.type !== 'taxi') { G.hud.toast('택시 영업은 <b>택시</b>를 타고 있어야 시작할 수 있어요.'); return; }
    this.end(false);
    this.active = { type: 'taxi', stage: 'pickup', fares: 0 };
    this.nextFare();
    G.hud.big('택시 영업 시작', '손님을 태우러 가세요', '', 2.5);
  }
  nextFare() {
    const a = this.active;
    const P = G.player;
    const v = P.vehicle;
    const blocks = G.world.blocks;
    let best = null;
    for (let k = 0; k < 30; k++) {
      const b = pick(blocks);
      const d = Math.hypot(b.cx - v.x, b.cz - v.z);
      if (d > 120 && d < 320) { best = b; break; }
    }
    best = best || pick(blocks);
    const x = best.cx + 39, z = best.cz;
    a.stage = 'pickup'; a.x = x; a.z = z;
    if (this.cpMarker) this.cpMarker.dispose();
    this.cpMarker = new Marker(this.scene, x, z, '#ffd23f', 3, 4);
    G.hud.objective = { x, z, color: '#ffd23f' };
    if (G.peds) {
      if (a.ped) G.peds.remove(a.ped);
      const ped = G.peds.add(new Ped());
      const cx = x + 1.8;
      ped.pos.set(cx, groundHeight(cx, z), z);
      ped.state = 'hail';
      ped.keep = true;
      ped.block = null;
      a.ped = ped;
    }
  }
  end(failed, msg) {
    const a = this.active;
    if (!a) return;
    if (this.cpMarker) { this.cpMarker.dispose(); this.cpMarker = null; }
    if (a.ped && G.peds && G.peds.list.includes(a.ped)) {
      a.ped.hidden = false; a.ped.keep = false;
      if (a.ped.state === 'riding' && a.ped.ride && a.ped.ride.v && !a.ped.ride.v.removed) a.ped.startCar(a.ped.ride.v, a.ped.ride.side, 'exit');
      else if (a.ped.state !== 'car') a.ped.resume();
    }
    // the hit's people go back to being ordinary pedestrians (cleared away by distance as usual)
    if (a.type === 'hit') for (const p of [a.target, ...a.guards]) if (p) { p.keep = false; if (p.state === 'idle') p.timer = 8; }
    this.active = null;
    G.hud.objective = null;
    G.hud.setMission('');
    if (failed) G.hud.big('실패', msg || '', 'dead', 2.5);
  }

  // ---------- update ----------
  update(dt) {
    this.t += G.rawDt;
    const P = G.player;
    const v = P.vehicle;
    const px = v ? v.x : P.pos.x, pz = v ? v.z : P.pos.z, py = v ? v.y : P.pos.y;
    const storyBusy = !!(G.story && G.story.ch);
    for (const m of this.raceMarkers) { m.update(this.t); m.visible = !this.active && !storyBusy; }
    for (const m of this.jobMarkers) { m.update(this.t); m.visible = !this.active && !storyBusy; }
    if (this.cpMarker) this.cpMarker.update(this.t);

    // pickups
    for (const p of this.pickups) {
      if (p.respawn > 0) { p.respawn -= dt; if (p.respawn <= 0) p.g.visible = true; continue; }
      p.g.rotation.y += dt * 2;
      p.g.position.y = p.y + Math.sin(this.t * 2 + p.x) * 0.12;
      const d2 = (p.x - px) ** 2 + (p.z - pz) ** 2;
      const r = v ? 3.2 : 1.5;
      if (d2 < r * r && Math.abs(py + 0.9 - p.y) < 2.5 && !P.dead) this.collect(p);
    }

    // activity start markers
    if (!this.active && v && !v.isHeli && !v.isBoat && !storyBusy) {
      for (const m of this.raceMarkers) if ((m.x - px) ** 2 + (m.z - pz) ** 2 < m.r * m.r) this.startRace(m.race);
      for (const m of this.jobMarkers) if (!this.active && (m.x - px) ** 2 + (m.z - pz) ** 2 < m.r * m.r) this.startDelivery();
    }
    const a = this.active;
    if (a) {
      if (P.dead || P.state === 'busted') this.end(true, '임무 중단');
      else if (a.type === 'race') this.updateRace(dt, a, px, pz, v);
      else if (a.type === 'delivery') this.updateDelivery(dt, a, px, pz, v);
      else if (a.type === 'taxi') this.updateTaxi(dt, a, px, pz, v);
      else if (a.type === 'carorder') this.updateCarOrder(dt, a, px, pz, v);
      else if (a.type === 'hit') this.updateHit(dt, a, px, pz);
    }
    this.updateStunt(dt, v);
  }

  updateRace(dt, a, px, pz, v) {
    a.t += dt;
    if (a.t < 0) {
      const n = Math.ceil(-a.t);
      if (n !== a.lastCount) { a.lastCount = n; G.hud.big(RACES[a.i].name, String(n), '', 0.9); if (G.audio) G.audio.click(); }
      if (v) { v.inThrottle = Math.min(v.inThrottle, 0); v.vx *= 0.9; v.vz *= 0.9; }
    } else if (a.lastCount !== 0) { a.lastCount = 0; G.hud.big('출발!', '', '', 0.8); }
    const [x, z] = a.pts[a.cp];
    const tt = Math.max(0, a.t);
    const best = this.bestTimes[a.i];
    G.hud.setMission(`<b>${RACES[a.i].name}</b> · 체크포인트 ${a.cp}/${a.pts.length - 1}<span class="timer">${fmtT(tt)}</span>${best ? `최고 기록 ${fmtT(best)}` : ''}`);
    if (!v) { this.end(true, '차량에서 내렸습니다'); return; }
    if ((x - px) ** 2 + (z - pz) ** 2 < 8 * 8 && a.t >= 0) {
      if (G.audio) G.audio.pickup();
      a.cp++;
      if (a.cp >= a.pts.length) {
        const r = RACES[a.i];
        const isBest = !best || tt < best;
        if (isBest) { this.bestTimes[a.i] = tt; try { localStorage.setItem('solara.best', JSON.stringify(this.bestTimes)); } catch (e) { /* ignore */ } }
        const reward = r.reward + (isBest ? 1000 : 0);
        G.player.addMoney(reward, true);
        const stats = [['기록', fmtT(tt)]];
        if (isBest) stats.push(['', best ? '신기록!' : '첫 기록']); else stats.push(['최고 기록', fmtT(best)]);
        G.hud.missionComplete({ kicker: 'RACE COMPLETE', title: '레이스 완주', sub: r.name, reward, stats });
        this.end(false);
        return;
      }
      this.setCheckpoint();
    }
  }

  updateDelivery(dt, a, px, pz, v) {
    a.t += dt;
    const left = a.limit - a.t;
    G.hud.setMission(`<b>배달</b> · ${districtName(a.x, a.z)}<span class="timer">${fmtT(Math.max(0, left))}</span>`);
    if (left <= 0) { this.end(true, '시간 초과'); return; }
    if ((a.x - px) ** 2 + (a.z - pz) ** 2 < 6 * 6) {
      const bonus = Math.round(left * 20 / 50) * 50;
      G.player.addMoney(a.reward + bonus, true);
      G.hud.missionComplete({ kicker: 'DELIVERY COMPLETE', title: '배달 완료', sub: districtName(a.x, a.z), reward: a.reward + bonus, stats: [['남은 시간', fmtT(left)], ['시간 보너스', `+$${bonus.toLocaleString('en-US')}`]] });
      this.end(false);
    }
  }

  updateTaxi(dt, a, px, pz, v) {
    if (!v || v.type !== 'taxi') { this.end(true, '택시에서 내렸습니다'); return; }
    const d = Math.hypot(a.x - px, a.z - pz);
    if (a.stage === 'pickup') {
      G.hud.setMission(`<b>택시</b> · 손님을 태우세요 (${Math.round(d)}m) · 오늘 ${a.fares}명`);
      if (a.ped && a.ped.state === 'hail') { a.ped.faceH = Math.atan2(px - a.ped.pos.x, pz - a.ped.pos.z); a.ped.pose = d < 45 ? 'wave' : null; }
      if (a.ped && a.ped.state === 'hail' && d < 12 && v.speed < 1.2) {
        a.ped.pose = null;
        a.stage = 'board';
        a.ped.startCar(v, 'R', 'enter', () => { a.boarded = true; });
        G.hud.toast('손님이 타는 중이에요. 잠깐 기다려 주세요.', 2.5);
      }
    } else if (a.stage === 'board') {
      G.hud.setMission('<b>택시</b> · 손님이 타는 중…');
      if (!a.ped || a.ped.dead) { this.end(true, '손님이 다쳤어요'); return; }
      if (v.speed > 4 && !a.boarded && a.ped.cs && a.ped.cs.stage === 'walk') { a.ped.cs = null; a.ped.state = 'hail'; a.stage = 'pickup'; G.hud.toast('손님이 타기 전에 출발했어요.'); return; }
      if (a.boarded) {
        a.boarded = false;
        const blocks = G.world.blocks;
        let dest = null;
        for (let k = 0; k < 40; k++) { const b = pick(blocks); const dd = Math.hypot(b.cx - px, b.cz - pz); if (dd > 350 && dd < 900) { dest = b; break; } }
        dest = dest || pick(blocks);
        a.stage = 'drop'; a.x = dest.cx - 39; a.z = dest.cz; a.t = 0; a.dist = Math.hypot(a.x - px, a.z - pz);
        a.limit = Math.round(a.dist / 13 + 20);
        if (this.cpMarker) this.cpMarker.dispose();
        this.cpMarker = new Marker(this.scene, a.x, a.z, '#ffd23f', 4, 6);
        G.hud.objective = { x: a.x, z: a.z, color: '#ffd23f' };
        G.hud.toast(`목적지: <b>${districtName(a.x, a.z)}</b>`);
        if (a.ped && a.ped.say) { a.ped.voice.label = '승객'; a.ped.say('taxiHello', { priority: 3, range: 80, cooldown: 1000 }); }
        a.imp = v.lastImpact;
      }
    } else {
      a.t += dt;
      if (v.lastImpact !== a.imp) { a.imp = v.lastImpact; if (a.ped && a.ped.say) a.ped.say('taxiScared', { priority: 2, range: 80, cooldown: 6000 }); }
      const left = a.limit - a.t;
      G.hud.setMission(`<b>택시</b> · ${districtName(a.x, a.z)}까지<span class="timer">${fmtT(Math.max(0, left))}</span>`);
      if (d < 9 && v.speed < 2.5) {
        const fare = Math.round((a.dist * 1.6 + Math.max(0, left) * 15) / 10) * 10;
        G.player.addMoney(fare, true);
        a.fares++;
        G.hud.big('요금 수령', `+$${fare.toLocaleString('en-US')}`, '', 2.5);
        if (a.ped && a.ped.say) a.ped.say('taxiBye', { priority: 3, range: 80, cooldown: 1000 });
        if (G.audio) G.audio.pickup();
        if (a.ped && G.peds.list.includes(a.ped)) {
          const p = a.ped;
          p.keep = false;
          if (p.state === 'riding') p.startCar(v, 'R', 'exit');
          a.ped = null;
        }
        this.nextFare();
      } else if (left < -20) { this.end(true, '손님이 화가 나서 내렸어요'); }
    }
  }

  collect(p) {
    const P = G.player;
    if (p.kind === 'health' && P.health >= 100) return;
    if (p.kind === 'armor' && P.armor >= 100) return;
    p.g.visible = false;
    p.respawn = 150;
    if (G.audio) G.audio.pickup();
    if (p.kind === 'cash') P.addMoney(p.amount);
    else if (p.kind === 'health') { P.health = Math.min(100, P.health + 60); G.hud.toast('체력 <b>회복</b>'); }
    else if (p.kind === 'armor') { P.armor = 100; G.hud.toast('<b>방탄복</b> 착용'); }
    else { P.inv.give(p.weapon); G.hud.toast(`<b>${(WEAPON_BY_ID[p.weapon] || { name: p.weapon }).name}</b> 획득`); }
  }

  // ---------- stunt jumps ----------
  updateStunt(dt, v) {
    const s = this.stunt;
    if (!v || v.isHeli || v.isBoat) { if (s) this.stunt = null; G.slowmo = G.player.dead ? G.slowmo : (G.cheats.slowmo ? 0.5 : 1); return; }
    if (!s && v.airborne && v.airTime < 0.05 && v.vy > 3.5) {
      // took off: near a ramp?
      let rampI = -1;
      ramps.forEach((r, i) => { if (r.walk) return; const hx = r.x + r.dx * r.len, hz = r.z + r.dz * r.len; if (Math.hypot(hx - v.x, hz - v.z) < 9) rampI = i; });
      this.stunt = { x: v.x, z: v.z, t: 0, ramp: rampI, cine: false };
    }
    if (this.stunt) {
      const st = this.stunt;
      st.t += G.rawDt;
      if (v.airborne) {
        if (st.ramp >= 0 && st.t > 0.25 && !st.cine && v.vy > 0) {
          st.cine = true;
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
          G.cam.cine = { pos: new THREE.Vector3(v.x + fz * 14 + fx * 18, v.y + 3, v.z - fx * 14 + fz * 18), until: G.time + 2.2 };
        }
        G.slowmo = st.ramp >= 0 && st.t > 0.2 && st.t < 2.4 ? 0.42 : (G.cheats.slowmo ? 0.5 : 1);
      } else if (v.landed || !v.airborne) {
        v.landed = false;
        const dist = Math.hypot(v.x - st.x, v.z - st.z);
        G.slowmo = G.cheats.slowmo ? 0.5 : 1;
        G.cam.cine = null;
        if (st.t > 0.7 && dist > 12) {
          let reward = Math.round(dist * 15 / 10) * 10;
          let title = '스턴트 점프!';
          if (st.ramp >= 0 && !this.stuntsDone.has(st.ramp)) { this.stuntsDone.add(st.ramp); reward += 1500; title = '유니크 스턴트 점프!'; }
          G.player.addMoney(reward, true);
          G.player.stats.stunts++;
          G.hud.big(title, `${dist.toFixed(1)}m · 체공 ${st.t.toFixed(1)}초 · +$${reward.toLocaleString('en-US')}`, '', 3);
          if (G.audio) G.audio.stinger('stunt');
        }
        this.stunt = null;
      }
    }
  }

  // ---------- map / radar ----------
  radarBlips(blip, s) {
    if (!this.active) {
      for (const m of this.raceMarkers) blip(m.x, m.z, '#ffd166', 5 * s, 'dot', false);
      for (const m of this.jobMarkers) blip(m.x, m.z, '#7be3ff', 4.5 * s, 'dot', false);
    }
    for (const p of this.pickups) if (p.respawn <= 0 && p.kind !== 'cash') blip(p.x, p.z, p.kind === 'health' ? '#ff5a6e' : p.kind === 'armor' ? '#74aaff' : '#f6ead2', 2.5 * s, 'dot', false);
  }
  mapBlips(dot) {
    RACES.forEach((r, i) => dot(r.pts[0][0], r.pts[0][1], '#ffd166', 7, r.name));
    for (const m of this.jobMarkers) dot(m.x, m.z, '#7be3ff', 6, '배달 일감');
    for (const r of ramps) if (!r.walk) dot(r.x, r.z, '#ff8fab', 4, null);
    for (const p of this.pickups) if (p.respawn <= 0 && p.kind === 'weapon') dot(p.x, p.z, '#f6ead2', 3.5, null);
  }
}

function fmtT(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
export { RACES };
