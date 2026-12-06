// HUD: rotating radar with GPS route and blips, money, clock, weapon/ammo, heat pips, vitals,
// speedometer, prompts, toasts, big messages, crosshair & hit markers, full-screen map.
import { G } from '../core/state.js';
import { clamp, fmtMoney, lerp } from '../core/math.js';
import { CELL, N, COAST, PROM, BT, districtName, groundHeight, PORT_Q, SHIP, MARINA, LIGHTHOUSE, TOWER, LAKE, GRIDS, LUNA, COVE, COVE_SQ, BRIDGE, BRIDGES, EDGE, gridAt } from '../world/layout.js';
import { roadPath } from '../ai/police.js';

const $ = (id) => document.getElementById(id);
const MAPW = 1700, MAPO = 850, MAPH = 2900, MAPOZ = 1450; // map image covers x [-850, 850], z [-1450, 1450] at 1px/m

function buildMapImage(world) {
  const c = document.createElement('canvas');
  c.width = MAPW; c.height = MAPH;
  const g = c.getContext('2d');
  const X = (x) => x + MAPO, Z = (z) => z + MAPOZ;
  g.fillStyle = '#0c2433'; g.fillRect(0, 0, MAPW, MAPH);
  // shallow water + sand
  const ring = (e, r, col) => {
    g.fillStyle = col;
    for (const R of GRIDS) {
      const x0 = R.x0 - EDGE - e, z0 = R.z0 - EDGE - e, w = R.x1 - R.x0 + 2 * (EDGE + e), h = R.z1 - R.z0 + 2 * (EDGE + e);
      if (r > 0) { roundRect(g, X(x0), Z(z0), w, h, r); g.fill(); } else g.fillRect(X(x0), Z(z0), w, h);
    }
  };
  ring(80, 120, '#12475a'); ring(42, 42, '#b8a27a'); ring(0, 0, '#7a6a58'); ring(-(EDGE - (COAST - 700)), 0, '#9aa3ad');
  // the bridges over the channel
  g.fillStyle = '#9aa3ad';
  for (const b of BRIDGES) g.fillRect(X(b.x - BRIDGE.hw), Z(b.zN), BRIDGE.hw * 2, b.len);
  g.fillStyle = 'rgba(255,226,176,0.55)';
  for (const b of BRIDGES) { g.fillRect(X(b.x - BRIDGE.hw), Z(b.zN), 1.5, b.len); g.fillRect(X(b.x + BRIDGE.hw - 1.5), Z(b.zN), 1.5, b.len); }
  // blocks
  for (const b of world.blocks) {
    g.fillStyle = b.type === BT.PARK ? '#3d6b3f' : b.type === BT.PLAZA || b.type === BT.TOWER ? '#5a5650' : b.type === BT.PARKING ? '#3f4349' : b.type === BT.PORT ? '#55524d' : b.type === BT.HOUSES ? '#34413a' : '#2b3038';
    g.fillRect(X(b.cx - 42), Z(b.cz - 42), 84, 84);
  }
  // buildings
  g.fillStyle = '#3d444f';
  for (const bl of world.bdata.list) g.fillRect(X(bl.x0), Z(bl.z0), bl.x1 - bl.x0, bl.z1 - bl.z0);
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  for (const bl of world.bdata.list) g.strokeRect(X(bl.x0) + 0.5, Z(bl.z0) + 0.5, bl.x1 - bl.x0 - 1, bl.z1 - bl.z0 - 1);
  // port quay, ship, marina docks, lake, lighthouse, Sky Tower
  g.fillStyle = '#6d6a64'; g.fillRect(X(PORT_Q.x0), Z(PORT_Q.z0), PORT_Q.x1 - PORT_Q.x0, PORT_Q.z1 - PORT_Q.z0);
  g.fillStyle = '#b5523b';
  for (let z = 713; z < 758; z += 13.3) for (let x = PORT_Q.x0 + 10; x < PORT_Q.x1 - 22; x += 12.7) if (Math.floor((x - PORT_Q.x0) / 12.7) % 5 !== 4) g.fillRect(X(x), Z(z), 12, 5);
  g.fillStyle = '#1f3a5c'; g.fillRect(X(SHIP.x0), Z(SHIP.z0), SHIP.x1 - SHIP.x0, SHIP.z1 - SHIP.z0);
  g.fillStyle = '#8a6a4a'; g.fillRect(X(MARINA.x0), Z(MARINA.z0), 6, MARINA.z1 - MARINA.z0);
  for (const pz of [330, 400, 470, 540]) { g.fillRect(X(MARINA.x0), Z(pz - 1.5), MARINA.x1 - MARINA.x0, 3); for (let fx = 768; fx < MARINA.x1 - 4; fx += 12) g.fillRect(X(fx), Z(pz - 11.5), 1.4, 23); }
  g.fillStyle = '#2f6f8a'; g.beginPath(); g.arc(X(LAKE.x), Z(LAKE.z), LAKE.r, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#5a5650'; g.beginPath(); g.arc(X(LIGHTHOUSE.x), Z(LIGHTHOUSE.z), 11, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e74c3c'; g.beginPath(); g.arc(X(LIGHTHOUSE.x), Z(LIGHTHOUSE.z), 4, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#d8d4cc'; g.beginPath(); g.arc(X(TOWER.x), Z(TOWER.z), 13, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#8fd3ff'; g.beginPath(); g.arc(X(TOWER.x), Z(TOWER.z), 6, 0, Math.PI * 2); g.fill();
  // center lines
  g.strokeStyle = 'rgba(255,214,120,0.35)'; g.lineWidth = 1;
  for (const R of GRIDS) {
    const e = COAST - 700;
    for (let i = R.i0; i <= R.i1; i++) { g.beginPath(); g.moveTo(X(i * CELL), Z(R.z0 - e)); g.lineTo(X(i * CELL), Z(R.z1 + e)); g.stroke(); }
    for (let j = R.j0; j <= R.j1; j++) { g.beginPath(); g.moveTo(X(R.x0 - e), Z(j * CELL)); g.lineTo(X(R.x1 + e), Z(j * CELL)); g.stroke(); }
  }
  for (const b of BRIDGES) { g.beginPath(); g.moveTo(X(b.x), Z(b.zS)); g.lineTo(X(b.x), Z(b.zN)); g.stroke(); }
  // district labels
  const labels = [
    ['솔라라 다운타운', 0, 40, 26], ['올드타운', -360, -260, 24], ['아트 디스트릭트', -360, 260, 24], ['하이츠', 360, -260, 24], ['마리나 디스트릭트', 360, 260, 24],
    ['솔라라 컨테이너 항만', 425, 785, 22], ['솔라라 마리나', 790, 436, 20], ['등대곶', LIGHTHOUSE.x + 10, LIGHTHOUSE.z - 22, 20], ['스카이 타워', TOWER.x, TOWER.z + 30, 20],
    ['선라이즈 호수공원', LAKE.x, LAKE.z + 34, 18], ['선셋 비치', -770, -120, 20], ['코랄 비치', 770, -200, 20], ['노스 쇼어', 0, -770, 20],
    ['웨스트 빌리지', -560, 40, 18], ['이스트 빌리지', 560, 40, 18], ['노스 게이트', 0, -560, 18], ['사우스 게이트', -120, 560, 18],
    ['루나 아일랜드', LUNA.cx, LUNA.cz, 26], ['루나 비치', LUNA.cx, LUNA.z0 - 52, 20],
    ['팜 코브', COVE.cx, COVE.cz - 62, 26], ['코브 스퀘어', COVE_SQ.x, COVE_SQ.z + 30, 16], ['팜 코브 비치', COVE.cx, COVE.z1 + 52, 20], ['코브 리조트', COVE.cx + 120, COVE.z0 + 52, 16],
    ...BRIDGES.map((b, k) => [b.name, b.x + (k % 2 ? 84 : -78), (b.zN + b.zS) / 2, 16]),
  ];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [t, x, z, size] of labels) {
    g.font = `700 ${size}px "IBM Plex Sans KR", sans-serif`;
    g.lineWidth = 5; g.strokeStyle = 'rgba(6,10,16,0.75)'; g.strokeText(t, X(x), Z(z));
    g.fillStyle = 'rgba(246,234,210,0.9)'; g.fillText(t, X(x), Z(z));
  }
  return c;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export class HUD {
  constructor() {
    this.el = {
      money: $('money'), clock: $('clockTime'), weather: $('weatherName'), wname: $('weaponName'), ammo: $('ammo'),
      heat: $('heat'), pips: [...$('heat').children], hp: $('hpFill'), hpBar: $('hpBar'), ar: $('arFill'),
      area: $('areaName'), veh: $('vehName'), speedo: $('speedo'), kmh: $('kmh'), gear: $('gear'), radio: $('radioName'),
      cross: $('cross'), scope: $('scope'), sub: $('subtitle'), hit: $('hitmark'), prompt: $('prompt'), big: $('bigmsg'), mission: $('mission'), toasts: $('toasts'), fade: $('fade'),
    };
    this.radar = $('radarCanvas');
    this.rg = this.radar.getContext('2d');
    this.sp = $('speedoCanvas');
    this.sg = this.sp.getContext('2d');
    this.moneyShown = 0;
    this.lastArea = '';
    this.areaT = 0; this.vehT = 0; this.radioT = 0;
    this.bigT = 0;
    this.damage = 0;
    this.spread = 6;
    this.waypoint = null;
    this.route = null;
    this.routeT = 0;
    this.objective = null;   // {x,z,color} for GPS from missions
    this.mapZoom = 0.55; this.mapPan = { x: 0, z: 0 };
    this.setupMap();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  init(world) { this.mapImg = buildMapImage(world); }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.radar.getBoundingClientRect();
    this.radar.width = Math.max(64, r.width * dpr); this.radar.height = Math.max(64, r.height * dpr);
    const s = this.sp.getBoundingClientRect();
    this.sp.width = Math.max(64, s.width * dpr); this.sp.height = Math.max(64, s.height * dpr);
    const m = $('mapCanvas');
    m.width = window.innerWidth * dpr; m.height = window.innerHeight * dpr;
    this.dpr = dpr;
  }

  // ---------- events ----------
  toast(html, t = 4.5) {
    const d = document.createElement('div');
    d.className = 'toast';
    d.innerHTML = html;
    this.el.toasts.appendChild(d);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 450); }, t * 1000);
  }
  big(t1, t2 = '', cls = '', dur = 3.5) {
    const b = this.el.big;
    b.className = 'show ' + cls;
    b.children[0].textContent = t1;
    b.children[1].textContent = t2;
    this.bigT = dur;
  }
  // mission complete: a beat of slow motion under a warm flash, the banner, the reward counting up, then the run's
  // numbers one by one. o: { kicker, title, sub, reward, stats: [[label, value], ...] }
  missionComplete(o) {
    const el = document.getElementById('mcomp');
    if (!el) { this.big(o.title || '임무 완료', o.sub || '', 'story', 4); return; }
    this.el.big.className = ''; this.bigT = 0;
    const q = (s) => el.querySelector(s);
    q('.mc-kicker').textContent = o.kicker || 'MISSION COMPLETE';
    q('.mc-title').textContent = o.title || '임무 완료';
    q('.mc-sub').textContent = o.sub || '';
    const rw = q('.mc-reward'); rw.classList.remove('in'); rw.textContent = '';
    const st = q('.mc-stats'); st.innerHTML = '';
    for (const [k, v] of o.stats || []) {
      const a = document.createElement('div'); a.textContent = k;
      const b = document.createElement('div'); b.className = 'v'; b.textContent = v;
      st.append(a, b);
    }
    el.className = ''; void el.offsetWidth; el.className = 'show';
    this.mc = { t: 0, reward: Math.max(0, Math.round(o.reward || 0)), shown: -1, ticks: 0, el, rw, rows: st.children };
    if (G.audio && G.audio.missionSting) G.audio.missionSting();
  }
  // incoming call: a card that rings at the top of the screen until it is answered (T) or missed
  callCard(c) {
    const el = document.getElementById('callCard');
    if (!el) return;
    if (!c) { el.classList.remove('show'); return; }
    el.innerHTML = `<span class="cc-ic">📞</span><span class="cc-txt"><b>${c.name}</b><small>${c.desc}</small></span><span class="cc-key"><span class="kc">T</span> 받기</span>`;
    el.classList.add('show');
  }
  updateMissionComplete(dt) {
    const mc = this.mc;
    if (!mc) return;
    mc.t += dt;
    const t = mc.t;
    // slow motion for a beat, easing back to full speed
    G.mcSlow = t < 1.3 ? 0.3 : t < 2.0 ? 0.3 + 0.7 * ((t - 1.3) / 0.7) : 1;
    if (mc.reward > 0 && t > 0.9) {
      if (!mc.rw.classList.contains('in')) mc.rw.classList.add('in');
      const k = Math.min(1, (t - 0.9) / 1.1), val = Math.round(mc.reward * (1 - (1 - k) ** 3));
      if (val !== mc.shown) {
        mc.shown = val; mc.rw.textContent = `+$${val.toLocaleString('en-US')}`;
        if (k < 1 && mc.ticks++ % 3 === 0 && G.audio && G.audio.tick) G.audio.tick();
      }
    }
    if (t > 1.7) { const n = (Math.floor((t - 1.7) / 0.16) + 1) * 2; for (let i = 0; i < mc.rows.length && i < n; i++) mc.rows[i].classList.add('in'); }
    if (t > 6.4 && !mc.hiding) { mc.hiding = true; mc.el.className = 'show hide'; }
    if (t > 7.2) { mc.el.className = ''; this.mc = null; G.mcSlow = 1; }
  }
  hitmark(kill) {
    const h = this.el.hit;
    h.className = 'show';
    h.style.filter = kill ? 'drop-shadow(0 0 4px #ff4040) hue-rotate(-20deg)' : '';
    clearTimeout(this.hmT);
    this.hmT = setTimeout(() => { h.className = 'fade'; }, 90);
  }
  hurt(a) { this.damage = Math.min(1, this.damage + a * 0.9); }
  recoil() { this.spread = Math.min(26, this.spread + 6); }
  moneyPulse(n, quiet) {
    if (!quiet && n !== 0) this.toast(`${n > 0 ? '+' : '−'}<b>$${Math.abs(n).toLocaleString('en-US')}</b>`, 2.5);
    this.el.money.classList.remove('pulse'); void this.el.money.offsetWidth; this.el.money.classList.add('pulse');
  }
  vehicleName(name) { this.el.veh.textContent = name; this.el.veh.classList.add('show'); this.vehT = 3; }
  radioName(name) { this.el.radio.textContent = name; this.el.radio.classList.add('show'); this.radioT = 3; }
  weaponChanged() { this.wpnFlash = 1.2; }
  heatUp(h) { this.heatFlash = 1; const el = this.el.heat; el.classList.add('pop'); clearTimeout(this.popT); this.popT = setTimeout(() => el.classList.remove('pop'), 380); }
  fade(on) { this.el.fade.classList.toggle('on', on); }
  subtitle(label, ko, en, dur) {
    const el = this.el.sub;
    el.innerHTML = `<b>${label}</b>${ko}${en ? `<span class="en">${en}</span>` : ""}`;
    el.classList.add("show");
    this.subT = dur;
  }
  setMission(html) { this.el.mission.innerHTML = html || ''; }

  setWaypoint(x, z) {
    this.waypoint = x === null ? null : { x, z };
    this.routeT = 0;
    if (x !== null) this.toast('목적지를 <b>지도에 표시</b>했습니다. GPS를 따라가세요.');
  }

  // ---------- frame ----------
  update(dt) {
    const P = G.player;
    if (!P) return;
    const el = this.el;
    // money (count-up)
    this.moneyShown = lerp(this.moneyShown, P.money, 1 - Math.exp(-dt * 8));
    if (Math.abs(this.moneyShown - P.money) < 1) this.moneyShown = P.money;
    el.money.textContent = fmtMoney(this.moneyShown);
    // clock
    const h = G.atmos.hour;
    const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    el.clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    el.weather.textContent = G.atmos.weatherName;
    // weapon
    const w = P.weapon;
    el.wname.textContent = w.name;
    if (w.melee) el.ammo.textContent = '';
    else {
      const c = P.inv.clip[w.id] || 0, r = P.inv.ammo[w.id] || 0;
      el.ammo.textContent = G.cheats.infAmmo ? `${c} / ∞` : `${c} / ${r}`;
      if (P.reloadT > 0) el.ammo.textContent = '재장전…';
    }
    // heat
    const heat = G.police ? G.police.heat : 0;
    el.pips.forEach((p, i) => p.classList.toggle('on', i < heat));
    el.heat.classList.toggle('siren', heat > 0 && !G.police.evading);
    el.heat.classList.toggle('lost', heat > 0 && G.police.evading);
    // vitals
    el.hp.style.width = `${clamp(P.health, 0, 100)}%`;
    el.hpBar.classList.toggle('low', P.health < 30);
    el.ar.style.width = `${clamp(P.armor, 0, 100)}%`;
    // area name
    const area = districtName(P.pos.x, P.pos.z);
    if (area !== this.lastArea) { this.lastArea = area; el.area.textContent = area; el.area.classList.add('show'); this.areaT = 3.5; }
    this.areaT -= dt; if (this.areaT <= 0) el.area.classList.remove('show');
    this.vehT -= dt; if (this.vehT <= 0) el.veh.classList.remove('show');
    this.radioT -= dt; if (this.radioT <= 0) el.radio.classList.remove('show');
    if (this.subT > 0) { this.subT -= G.rawDt; if (this.subT <= 0) el.sub.classList.remove("show"); }
    // big message
    if (this.bigT > 0) { this.bigT -= G.rawDt; if (this.bigT <= 0) el.big.className = ''; }
    // speedometer
    const v = P.vehicle;
    el.speedo.hidden = !v;
    if (v) this.drawSpeedo(v);
    // crosshair
    const showCross = !v ? (P.aiming || (!w.melee && G.input.mb[0])) : (w.id === 'pistol' || w.id === 'smg') && G.input.mouseMovedRecently;
    // first person, aimed down the sights: the sights are the crosshair (only a small dot stays); through a scope,
    // the scope's own picture
    const ads = !v && G.cam.fpFoot && P.aiming && P.gun && P.gun.userData.sight;
    el.cross.style.display = (showCross && G.cam.mode !== 2 || (showCross && !v)) && !(ads && w.zoom) ? '' : 'none';
    el.cross.classList.toggle('dot', !!ads);
    if (el.scope) el.scope.style.display = ads && w.zoom ? 'block' : 'none';
    this.spread = lerp(this.spread, (w.spread || 0.01) * 300 + (P.speedNow > 1 ? 6 : 3), 1 - Math.exp(-dt * 10));
    el.cross.style.setProperty('--g', `${this.spread.toFixed(1)}px`);
    // prompt
    let prompt = '';
    if (!v && P.state === 'foot' && !G.uiOpen) {
      const e = P.findEnterable();
      if (e) prompt = `<span class="kc">F</span> ${e.driver && e.driver !== 'player' ? '차량 빼앗기' : '탑승'} · ${e.spec.name}`;
    } else if (v && v.isBoat) prompt = '<span class="kc">W</span> 가속 · <span class="kc">S</span> 후진 · <span class="kc">A</span><span class="kc">D</span> 회전 · <span class="kc">Shift</span> 부스트 · <span class="kc">Space</span> 점프';
    else if (v && v.isHeli) prompt = '<span class="kc">Space</span> 상승 · <span class="kc">Shift</span> 하강 · <span class="kc">W</span><span class="kc">S</span> 전후 · <span class="kc">A</span><span class="kc">D</span> 회전';
    if (P.seatPrompt && !v && P.state === 'foot' && !G.uiOpen) prompt = prompt ? prompt + ' &nbsp; ' + P.seatPrompt : P.seatPrompt;
    if (this.missionPrompt) prompt = this.missionPrompt;
    if (this.actionPrompt && !v) prompt = this.actionPrompt;
    if (prompt !== this.lastPrompt) { el.prompt.innerHTML = prompt; el.prompt.classList.toggle('show', !!prompt); this.lastPrompt = prompt; }
    // damage vignette / low health
    this.damage = Math.max(0, this.damage - dt * 1.2);
    const gu = G.renderer.gradeU;
    gu.uDamage.value = Math.max(this.damage, P.health < 25 && !P.dead ? 0.35 + 0.1 * Math.sin(G.time * 6) : 0);
    gu.uDesat.value = lerp(gu.uDesat.value, P.dead || P.state === 'busted' ? 0.9 : P.health < 25 ? 0.4 : this.mc && this.mc.t < 1.6 ? 0.28 : 0, 1 - Math.exp(-dt * 3));
    // mission complete: a warm flash as the banner lands
    this.updateMissionComplete(dt);
    gu.uFlash.value = this.mc && this.mc.t < 0.35 ? 0.16 * (1 - this.mc.t / 0.35) : 0;
    // radar + GPS
    this.routeT -= dt;
    const target = this.objective || this.waypoint;
    if (target && this.routeT <= 0) {
      this.routeT = 1.0;
      const ox = v ? v.x : P.pos.x, oz = v ? v.z : P.pos.z;
      this.route = roadPath(ox, oz, v ? v.heading : P.heading, target.x, target.z);
      this.route.unshift({ x: ox, z: oz });
      if (this.waypoint && !this.objective && Math.hypot(this.waypoint.x - ox, this.waypoint.z - oz) < 15) { this.waypoint = null; this.route = null; this.toast('목적지에 <b>도착</b>했습니다.'); }
    }
    if (!target) this.route = null;
    this.frameN = (this.frameN || 0) + 1;
    if (this.frameN % 2 === 0) this.drawRadar();
    if (G.uiOpen === 'map') this.drawMap();
  }

  // world point -> radar pixels around the player mark (hw to each side, up above it, down below it); points past
  // the rounded-rectangle edge are pinned to it
  worldToRadar(x, z, px, pz, zoom, rot, hw, up = hw, down = up) {
    const dx = (x - px) * zoom, dz = (z - pz) * zoom;
    const c = Math.cos(rot), s = Math.sin(rot);
    let rx = dx * c - dz * s, ry = dx * s + dz * c;
    const k = Math.min((hw - 9) / Math.max(1e-6, Math.abs(rx)), ((ry < 0 ? up : down) - 9) / Math.max(1e-6, Math.abs(ry)));
    const edge = k < 1;
    if (edge) { rx *= k; ry *= k; }
    return [rx, ry, edge];
  }

  drawRadar() {
    const g = this.rg, W = this.radar.width, H = this.radar.height;
    const P = G.player, v = P.vehicle;
    const px = v ? v.x : P.pos.x, pz = v ? v.z : P.pos.z;
    // the player sits a little below the middle, so more of the road ahead shows
    const hw = W / 2, hh = H / 2, cy = H * 0.6, rr = 12 * this.dpr;
    const spd = v ? v.speed : 0;
    const zoom = (H / 224) * 1.05 * lerp(1.25, 0.6, clamp(spd / 40, 0, 1)) * (v && v.isHeli ? 0.6 : 1);
    const cam = G.camera;
    const fx = -Math.sin(G.cam.yaw), fz = -Math.cos(G.cam.yaw);
    const rot = -Math.PI / 2 - Math.atan2(fz, fx);
    g.save();
    g.clearRect(0, 0, W, H);
    g.beginPath(); g.roundRect(0, 0, W, H, rr); g.clip();
    g.fillStyle = '#0c2433'; g.fillRect(0, 0, W, H);
    g.translate(hw, cy);
    g.rotate(rot);
    g.scale(zoom, zoom);
    if (this.mapImg) g.drawImage(this.mapImg, -(px + MAPO), -(pz + MAPOZ));
    if (G.world.highway) G.world.highway.drawRadar(g, px, pz, zoom, H / 224);
    // route
    if (this.route && this.route.length > 1) {
      g.strokeStyle = '#c792ff'; g.lineWidth = 7 / zoom * (H / 224); g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(this.route[0].x - px, this.route[0].z - pz);
      for (const p of this.route) g.lineTo(p.x - px, p.z - pz);
      g.stroke();
    }
    g.restore();
    g.save();
    g.translate(hw, cy);
    const blip = (x, z, color, size, shape = 'dot', edgeOk = true) => {
      const [rx, ry, edge] = this.worldToRadar(x, z, px, pz, zoom, rot, hw, cy, H - cy);
      if (edge && !edgeOk) return;
      g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 2 * this.dpr;
      g.beginPath();
      if (shape === 'square') g.rect(rx - size, ry - size, size * 2, size * 2);
      else g.arc(rx, ry, size, 0, Math.PI * 2);
      g.fill(); g.stroke();
    };
    const s = this.dpr;
    // POIs
    for (const p of G.world.hospitals) blip(p.x, p.z, '#93f2ad', 4.5 * s, 'square', false);
    for (const p of G.world.stations) blip(p.x, p.z, '#74aaff', 4.5 * s, 'square', false);
    if (G.missions) G.missions.radarBlips(blip, s);
    if (G.story) G.story.radarBlips(blip, s);
    // police
    const flash = Math.floor(G.time * 5) % 2;
    for (const veh of G.vehicles) if (veh.ai && veh.ai.mode === 'police') blip(veh.x, veh.z, flash ? '#ff3448' : '#3d7dff', 4 * s, 'dot', true);
    if (G.police) for (const c of G.police.cops) blip(c.pos.x, c.pos.z, flash ? '#ff3448' : '#3d7dff', 3 * s, 'dot', false);
    if (G.jetskis) for (const j of G.jetskis.list) if (j.driver !== 'player' && !j.destroyed) blip(j.x, j.z, '#5ee6ff', 3.2 * s, 'dot', false);
    if (G.helis) for (const h of G.helis.list) if (h.police) blip(h.x, h.z, flash ? '#ff3448' : '#3d7dff', 5 * s, 'square', true);
    const tgt = this.objective || this.waypoint;
    if (tgt) blip(tgt.x, tgt.z, tgt.color || '#c792ff', 6 * s, 'dot', true);
    // heat search radius
    if (G.police && G.police.heat > 0 && G.police.evading) {
      const ls = G.police.lastSeen;
      const [rx, ry] = this.worldToRadar(ls.x, ls.z, px, pz, zoom, rot, 1e9);
      g.strokeStyle = 'rgba(255,60,80,0.5)'; g.lineWidth = 2 * s;
      g.beginPath(); g.arc(rx, ry, 90 * zoom, 0, Math.PI * 2); g.stroke();
    }
    // player arrow
    const hd = v ? v.heading : P.heading;
    const ang = rot + Math.atan2(Math.cos(hd), Math.sin(hd));
    g.rotate(ang);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#111'; g.lineWidth = 2 * s;
    g.beginPath(); g.moveTo(10 * s, 0); g.lineTo(-7 * s, 6.5 * s); g.lineTo(-3.5 * s, 0); g.lineTo(-7 * s, -6.5 * s); g.closePath();
    g.fill(); g.stroke();
    g.restore();
    // north marker
    const [nx, ny] = this.worldToRadar(px, pz - 10000, px, pz, zoom, rot, hw, cy, H - cy);
    g.fillStyle = 'rgba(8,11,19,.85)'; g.beginPath(); g.arc(hw + nx, cy + ny, 9 * s, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f6ead2'; g.font = `700 ${10 * s}px "IBM Plex Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', hw + nx, cy + ny + 0.5);
    // edge shade
    const grd = g.createRadialGradient(hw, hh, Math.min(hw, hh) * 0.75, hw, hh, Math.hypot(hw, hh));
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = grd; g.beginPath(); g.roundRect(0, 0, W, H, rr); g.fill();
  }

  drawSpeedo(v) {
    const kmh = Math.round(v.speed * 3.6);
    this.el.kmh.textContent = kmh;
    this.el.gear.textContent = v.isHeli ? `${Math.round(v.y)}m` : v.gear < 0 ? 'R' : v.speed < 0.5 ? 'N' : v.gear;
    const g = this.sg, W = this.sp.width, H = this.sp.height;
    g.clearRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.98, r = Math.min(W * 0.46, H * 0.9);
    const a0 = Math.PI * 1.0, a1 = Math.PI * 2.0;
    g.lineCap = 'round';
    g.lineWidth = 6 * this.dpr;
    g.strokeStyle = 'rgba(246,234,210,.16)';
    g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
    const max = v.isHeli ? 50 : v.spec.vmax * (G.cheats.fastCars ? 1.35 : 1);
    const t = clamp(v.speed / max, 0, 1);
    const grd = g.createLinearGradient(cx - r, 0, cx + r, 0);
    grd.addColorStop(0, '#3fd6c3'); grd.addColorStop(0.7, '#ffb36b'); grd.addColorStop(1, '#ff4a4a');
    g.strokeStyle = grd;
    g.beginPath(); g.arc(cx, cy, r, a0, a0 + (a1 - a0) * t); g.stroke();
    // rpm ticks
    g.lineWidth = 2 * this.dpr;
    const rpmT = v.isHeli ? v.rotorSpeed : clamp((v.rpm - 800) / 6400, 0, 1);
    for (let i = 0; i <= 20; i++) {
      const a = a0 + (a1 - a0) * (i / 20);
      const on = i / 20 <= rpmT;
      g.strokeStyle = on ? (i > 16 ? '#ff5a4f' : 'rgba(246,234,210,.85)') : 'rgba(246,234,210,.2)';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r - 12 * this.dpr), cy + Math.sin(a) * (r - 12 * this.dpr));
      g.lineTo(cx + Math.cos(a) * (r - 18 * this.dpr), cy + Math.sin(a) * (r - 18 * this.dpr));
      g.stroke();
    }
    // health bar of the vehicle
    const hp = v.isHeli ? v.health / 1200 : v.health / v.maxHealth;
    g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(W * 0.08, H * 0.06, W * 0.84, 4 * this.dpr);
    g.fillStyle = hp > 0.4 ? '#3fd6c3' : hp > 0.2 ? '#ffb36b' : '#ff4a4a';
    g.fillRect(W * 0.08, H * 0.06, W * 0.84 * clamp(hp, 0, 1), 4 * this.dpr);
  }

  // ---------- full map ----------
  setupMap() {
    const c = $('mapCanvas');
    let drag = null;
    c.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, px: this.mapPan.x, pz: this.mapPan.z, moved: false }; });
    window.addEventListener('mousemove', (e) => {
      if (!drag || G.uiOpen !== 'map') return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      this.mapPan.x = drag.px - dx / this.mapZoom; this.mapPan.z = drag.pz - dy / this.mapZoom;
    });
    window.addEventListener('mouseup', (e) => {
      if (drag && !drag.moved && G.uiOpen === 'map' && e.target === c) {
        const [wx, wz] = this.mapToWorld(e.clientX, e.clientY);
        if (gridAt(wx, wz, -60)) this.setWaypoint(wx, wz);
      }
      drag = null;
    });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.mapZoom = clamp(this.mapZoom * (e.deltaY > 0 ? 0.88 : 1.14), G.world.highway ? 0.07 : 0.25, 3); }, { passive: false });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); this.setWaypoint(null); });
  }
  mapToWorld(sx, sy) {
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    return [(sx - cx) / this.mapZoom + this.mapPan.x, (sy - cy) / this.mapZoom + this.mapPan.z];
  }
  openMap() {
    const P = G.player;
    this.mapPan.x = P.vehicle ? P.vehicle.x : P.pos.x;
    this.mapPan.z = P.vehicle ? P.vehicle.z : P.pos.z;
    this.mapZoom = Math.min(window.innerWidth, window.innerHeight) / 900;
    // out on the oversea highway: frame the whole loop with the town in the middle
    const hw = G.world.highway;
    if (hw && hw.here) { this.mapPan.x = 300; this.mapPan.z = 60; this.mapZoom = Math.min(window.innerWidth, window.innerHeight) / 5900; }
  }
  drawMap() {
    const c = $('mapCanvas'), g = c.getContext('2d');
    const d = this.dpr, W = c.width, H = c.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#071a26'; g.fillRect(0, 0, W, H);
    g.setTransform(d * this.mapZoom, 0, 0, d * this.mapZoom, W / 2 - this.mapPan.x * d * this.mapZoom, H / 2 - this.mapPan.z * d * this.mapZoom);
    if (this.mapImg) g.drawImage(this.mapImg, -MAPO, -MAPOZ);
    if (G.world.highway) G.world.highway.drawMap(g, this.mapZoom);
    if (this.route && this.route.length > 1) {
      g.strokeStyle = '#c792ff'; g.lineWidth = 6 / this.mapZoom; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); g.moveTo(this.route[0].x, this.route[0].z);
      for (const p of this.route) g.lineTo(p.x, p.z);
      g.stroke();
    }
    if (G.buses) G.buses.drawMap(g, this.mapZoom);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const toS = (x, z) => [(W / 2) + (x - this.mapPan.x) * d * this.mapZoom, (H / 2) + (z - this.mapPan.z) * d * this.mapZoom];
    const dot = (x, z, color, r, label) => {
      const [sx, sy] = toS(x, z);
      g.fillStyle = color; g.strokeStyle = '#05080d'; g.lineWidth = 2 * d;
      g.beginPath(); g.arc(sx, sy, r * d, 0, Math.PI * 2); g.fill(); g.stroke();
      if (label) { g.font = `600 ${12 * d}px "IBM Plex Sans KR", sans-serif`; g.fillStyle = '#f6ead2'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, sx + (r + 5) * d, sy); }
    };
    for (const p of G.world.hospitals) dot(p.x, p.z, '#93f2ad', 6, p.name);
    for (const p of G.world.stations) dot(p.x, p.z, '#74aaff', 6, p.name);
    if (G.missions) G.missions.mapBlips(dot);
    if (G.story) G.story.mapBlips(dot);
    if (this.waypoint) dot(this.waypoint.x, this.waypoint.z, '#c792ff', 8, '목적지');
    const P = G.player;
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    const [sx, sy] = toS(px, pz);
    const hd = P.vehicle ? P.vehicle.heading : P.heading;
    g.save(); g.translate(sx, sy); g.rotate(Math.atan2(Math.cos(hd), Math.sin(hd)));
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2 * d;
    g.beginPath(); g.moveTo(12 * d, 0); g.lineTo(-8 * d, 8 * d); g.lineTo(-4 * d, 0); g.lineTo(-8 * d, -8 * d); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}
