// In-game phone: spawn any vehicle, weapons, weather, time of day, cheats, jobs, map, radio, settings.
import { G } from '../core/state.js';
import { QUALITY } from '../core/config.js';
import { VTYPES } from '../vehicles/specs.js';
import { WEAPONS } from '../combat/weapons.js';
import { WEATHERS } from '../engine/atmosphere.js';
import { RACES } from '../game/missions.js';
import { CONTACTS } from '../game/calls.js';
import { groundHeight } from '../world/layout.js';
import { carCredits } from '../vehicles/carmodels.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const link = (url, text) => (/^https:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

// the settings page's credits: outside work in the game, with the licence each one asks for (CC BY: title, author,
// source, licence, and that it was changed)
function creditsHtml() {
  const cars = carCredits();
  const by = cars[0];
  return `<div class="ph-section">사용한 외부 자료</div>
    <div class="ph-credit"><b>자동차 3D 모델 ${cars.length}종</b>
      ${by ? link(by.authorUrl, by.author) : ''}의 “Low poly model” 시리즈 ·
      ${link('https://creativecommons.org/licenses/by/4.0/deed.ko', 'CC BY 4.0')}.
      게임에 맞게 바꿨어요 (형식·텍스처 크기 변환, 문·램프 영역 나누기, 그림자 굽기).
      <ul>${cars.map((c) => `<li>${link(c.url, c.title)}</li>`).join('')}</ul></div>
    <div class="ph-credit"><b>실사 인물·모션캡처 동작</b>
      ${link('https://github.com/microsoft/Microsoft-Rocketbox', 'Microsoft Rocketbox Avatar Library')} ·
      MIT 라이선스, Copyright (c) 2020 Microsoft. 게임용으로 변환했어요.</div>`;
}

const ICONS = {
  car: '<path d="M5 17h14M6 17v2M18 17v2M4 13l2-5h12l2 5v4H4z M7 13h10" />',
  gun: '<path d="M3 9h15l2 2v2h-6l-1 5H9l1-5H3z" />',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14"/>',
  radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><circle cx="15" cy="14" r="3"/><path d="M6 12h4M6 16h4M7 8l10-5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  road: '<path d="M8 3L4.5 21M16 3l3.5 18M12 4v3M12 10.5v3.5M12 17.5v3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

const APPS = [
  ['vehicles', '차량', 'car', 'linear-gradient(135deg,#ff7448,#c2365e)'],
  ['weapons', '무기', 'gun', 'linear-gradient(135deg,#4b5563,#1f2937)'],
  ['weather', '날씨', 'sun', 'linear-gradient(135deg,#3fd6c3,#1d7f8c)'],
  ['time', '시간', 'clock', 'linear-gradient(135deg,#5b4b8a,#26314d)'],
  ['cheats', '치트', 'star', 'linear-gradient(135deg,#ffd23f,#e2662b)'],
  ['jobs', '일자리', 'flag', 'linear-gradient(135deg,#59c27e,#2f6b4f)'],
  ['map', '지도', 'map', 'linear-gradient(135deg,#74aaff,#2b4c9a)'],
  ['highway', '하이웨이', 'road', 'linear-gradient(135deg,#ffb347,#2b3a67)'],
  ['radio', '라디오', 'radio', 'linear-gradient(135deg,#b26bff,#5b2a9a)'],
  ['feed', '라이브', 'chat', 'linear-gradient(135deg,#ff5f8f,#7a2ad6)'],
  ['settings', '설정', 'gear', 'linear-gradient(135deg,#8a8f96,#4b4f55)'],
];

const CHEATS = [
  ['god', '무적', '총알, 폭발, 추락에도 끄떡없음'],
  ['infAmmo', '무한 탄약', '재장전 없이 계속 발사'],
  ['noWanted', '수배 안 됨', '경찰이 신경 쓰지 않음'],
  ['superJump', '슈퍼 점프 · 괴력', '높이 뛰고 한 방에 날려버림'],
  ['explosiveAmmo', '폭발 탄환', '맞은 곳이 터짐'],
  ['lowGrav', '저중력', '달처럼 둥실둥실'],
  ['fastCars', '터보 차량', '모든 차 출력 강화, Shift 부스트'],
  ['slowmo', '슬로모션', '세상이 느리게 흐름'],
];

export class Phone {
  constructor() {
    this.root = document.getElementById('phone');
    this.screen = document.getElementById('phoneScreen');
    this.page = 'home';
    this.screen.addEventListener('click', (e) => this.onClick(e));
    this.screen.addEventListener('input', (e) => this.onInput(e));
  }

  get open() { return !this.root.hidden; }
  show() { this.page = 'home'; this.render(); this.root.hidden = false; }
  hide() { this.root.hidden = true; }

  header(title) {
    const h = G.atmos ? G.atmos.hour : 12;
    const hh = String(Math.floor(h)).padStart(2, '0'), mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
    return `<div class="ph-status"><span>${hh}:${mm}</span><span>SOLARA 5G</span></div>` +
      (title ? `<div class="ph-head"><button class="ph-back" data-act="back" aria-label="뒤로">‹</button><h3>${title}</h3></div>` : `<div class="ph-head"><h3>솔라라폰</h3></div>`);
  }

  render() {
    let html = '';
    const p = this.page;
    if (p === 'home') {
      html = this.header(null) + `<div class="ph-body"><div class="ph-grid">${APPS.map(([id, name, ic, bg]) => `<button class="ph-app" data-page="${id}"><span class="ic" style="background:${bg}">${svg(ic)}</span>${name}</button>`).join('')}</div></div><div class="ph-hint">T 또는 Esc로 닫기</div>`;
    } else if (p === 'vehicles') {
      const items = Object.values(VTYPES).map((t) => `<button class="ph-item" data-act="spawn" data-v="${t.id}"><span>${t.name}<small>최고 ${Math.round(t.vmax * 3.6)} km/h · ${t.drive.toUpperCase()}</small></span><span>소환</span></button>`).join('');
      html = this.header('차량 소환') + `<div class="ph-body"><div class="ph-list">${items}<button class="ph-item" data-act="spawn" data-v="heli"><span>스카이호퍼 헬기<small>Space 상승 · Shift 하강</small></span><span>소환</span></button><button class="ph-item" data-act="spawn" data-v="jetski"><span>웨이브러너 제트스키<small>가까운 바다로 배달 · Space 점프</small></span><span>소환</span></button></div></div>`;
    } else if (p === 'weapons') {
      html = this.header('무기 상점(무료)') + `<div class="ph-body"><div class="ph-list">
        <button class="ph-item" data-act="allweapons"><span>모든 무기 받기<small>권총부터 로켓 발사기까지</small></span><span>받기</span></button>
        <button class="ph-item" data-act="ammo"><span>탄약 보충<small>보유한 모든 무기</small></span><span>받기</span></button>
        <button class="ph-item" data-act="armor"><span>방탄복 + 체력 회복</span><span>받기</span></button>
        <div class="ph-section">개별 무기</div>
        ${WEAPONS.filter((w) => !w.melee).map((w) => `<button class="ph-item" data-act="weapon" data-w="${w.id}"><span>${w.name}<small>${w.key}번 키</small></span><span>받기</span></button>`).join('')}
      </div></div>`;
    } else if (p === 'weather') {
      html = this.header('날씨') + `<div class="ph-body"><div class="ph-list">${Object.entries(WEATHERS).map(([id, w]) => `<button class="ph-item ${G.atmos.weatherId === id ? 'sel' : ''}" data-act="weather" data-w="${id}"><span>${w.name}</span><span>${G.atmos.weatherId === id ? '현재' : ''}</span></button>`).join('')}</div></div>`;
    } else if (p === 'time') {
      const presets = [[5.8, '새벽 · 일출 직전'], [7, '아침'], [12, '정오'], [17.6, '골든 아워'], [18.5, '노을'], [20, '해 질 녘'], [23, '한밤'], [3, '새벽 3시']];
      const speeds = [[0, '시간 정지'], [1 / 60, '보통 (하루 24분)'], [1 / 6, '빠르게 (하루 2.4분)']];
      html = this.header('시간') + `<div class="ph-body"><div class="ph-list">${presets.map(([h, n]) => `<button class="ph-item" data-act="hour" data-h="${h}"><span>${n}</span><span>${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}</span></button>`).join('')}
        <div class="ph-section">시간 흐름</div>
        ${speeds.map(([s, n]) => `<button class="ph-item ${Math.abs((G.atmos.timeFrozen ? 0 : G.atmos.timeSpeed) - s) < 1e-6 ? 'sel' : ''}" data-act="tspeed" data-s="${s}"><span>${n}</span></button>`).join('')}
      </div></div>`;
    } else if (p === 'cheats') {
      html = this.header('치트') + `<div class="ph-body"><div class="ph-list">${CHEATS.map(([k, n, d]) => `<button class="ph-item" data-act="cheat" data-k="${k}"><span>${n}<small>${d}</small></span><span class="tog ${G.cheats[k] ? 'on' : ''}"></span></button>`).join('')}
        <div class="ph-section">즉시 실행</div>
        <button class="ph-item" data-act="money"><span>돈 +$100,000</span><span>받기</span></button>
        <button class="ph-item" data-act="wanted5"><span>수배 5단계<small>경찰 총출동</small></span><span>발동</span></button>
        <button class="ph-item" data-act="wanted0"><span>수배 해제</span><span>실행</span></button>
        <button class="ph-item" data-act="repair"><span>차량 수리</span><span>실행</span></button>
        <button class="ph-item" data-act="boom"><span>주변 차량 폭파</span><span>실행</span></button>
      </div></div>`;
    } else if (p === 'jobs') {
      html = this.header('일자리') + `<div class="ph-body"><div class="ph-list">
        ${G.missions.active ? '<button class="ph-item" data-act="quit"><span>현재 임무 포기</span><span>포기</span></button>' : ''}
        <div class="ph-section">연락처 · 전화해서 일 받기</div>
        ${CONTACTS.map((c) => `<button class="ph-item" data-act="call" data-c="${c.id}"><span>📞 ${c.name}<small>${c.desc}</small></span><span>전화</span></button>`).join('')}
        <div class="ph-section">바로 시작</div>
        <button class="ph-item" data-act="delivery"><span>배달 의뢰<small>시간 안에 차로 배달 · 바로 시작</small></span><span>시작</span></button>
        <button class="ph-item" data-act="taxi"><span>택시 영업<small>택시를 탄 상태에서 시작</small></span><span>시작</span></button>
        <div class="ph-section">레이스 (출발점으로 이동)</div>
        ${RACES.map((r, i) => `<button class="ph-item" data-act="race" data-i="${i}"><span>${r.name}<small>상금 $${r.reward.toLocaleString('en-US')}</small></span><span>GPS</span></button>`).join('')}
      </div></div>`;
    } else if (p === 'highway') {
      const hw = G.world.highway;
      const P = G.player, v = P.vehicle;
      const on = hw && hw.here;
      const car = this.hwCar || 'super';
      const cars = ['super', 'sports', 'muscle', 'sedan'].filter((id) => VTYPES[id]);
      const moods = [[5.9, '일출', '해가 시내 뒤에서 떠오를 때'], [7.3, '아침', '맑은 아침 햇살'], [17.7, '골든 아워', '노을빛 바다'], [21.5, '야경', '바다 위 불빛 띠']];
      html = this.header('오버시 하이웨이') + `<div class="ph-body"><div class="ph-list">
        <div class="ph-hint" style="text-align:left;padding:4px 2px 8px">바다 위를 한 바퀴 도는 ${hw ? (hw.route.L / 1000).toFixed(1) : '16'} km 고속도로예요. 멀리 마을이 보이고, 속도 제한이 없어요.</div>
        ${on ? '<button class="ph-item sel" data-act="hwhome"><span>마을로 돌아가기<small>떠나온 곳으로 · 지금 타고 있는 차와 함께</small></span><span>이동</span></button>' : ''}
        <div class="ph-section">${on ? '다른 구간으로' : '순간이동'}</div>
        ${hw ? hw.spots.map((s, i) => `<button class="ph-item" data-act="hw" data-i="${i}"><span>${s.name}<small>${s.sub}</small></span><span>이동</span></button>`).join('') : ''}
        <div class="ph-section">${v && !v.isHeli ? '타고 갈 차 · 지금 차 (' + v.spec.name + ')로 가요' : '걸어서 출발하면 탈 차'}</div>
        ${v && !v.isHeli ? '' : cars.map((id) => `<button class="ph-item ${car === id ? 'sel' : ''}" data-act="hwcar" data-v="${id}"><span>${VTYPES[id].name}<small>최고 ${Math.round(VTYPES[id].vmax * 3.6)} km/h</small></span><span>${car === id ? '선택됨' : ''}</span></button>`).join('')}
        <div class="ph-section">분위기 (시간)</div>
        ${moods.map(([h, n, d]) => `<button class="ph-item" data-act="hour" data-h="${h}"><span>${n}<small>${d}</small></span><span>${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}</span></button>`).join('')}
        <button class="ph-item" data-act="tfreeze"><span>시간 멈추기<small>지금 분위기 그대로 계속 달리기</small></span><span class="tog ${G.atmos.timeFrozen ? 'on' : ''}"></span></button>
      </div></div>`;
    } else if (p === 'radio') {
      const R = G.audio && G.audio.radio;
      html = this.header('라디오') + `<div class="ph-body"><div class="ph-list">
        <div class="ph-section">차 안에서 R 키로도 변경</div>
        ${['SUNWAVE 98.5 — 신스웨이브', 'PULSE 104.2 — 하우스', 'LO-FI COAST 88.1 — 로파이', '라디오 끔'].map((n, i) => `<button class="ph-item ${R && (R.station === (i === 3 ? -1 : i)) ? 'sel' : ''}" data-act="station" data-i="${i === 3 ? -1 : i}"><span>${n}</span></button>`).join('')}
        <div class="ph-section">음악 볼륨</div>
        <input class="ph-range" type="range" min="0" max="1" step="0.05" id="volMusic" value="${G.settings.music}">
      </div></div>`;
    } else if (p === 'feed') {
      const F = G.feed;
      if (F) F.unread = 0;
      const posts = F && F.posts.length ? F.posts.map((q) => `<div class="ph-post${q.hot ? ' hot' : ''}"><span class="av" style="background:${q.color}">${q.handle[0]}</span><div class="pb"><div class="ph-ph"><b>@${q.handle}</b><small>${q.time}</small></div><div class="ph-pt">${q.text}</div><small class="ph-pl">♥ ${q.likes.toLocaleString('en-US')}</small></div></div>`).join('') : '<div class="ph-hint">아직 올라온 글이 없어요. 도시를 돌아다녀 보세요.</div>';
      html = this.header('솔라라 라이브') + `<div class="ph-body"><div class="ph-feed">${posts}</div></div>`;
    } else if (p === 'settings') {
      html = this.header('설정') + `<div class="ph-body"><div class="ph-list">
        <div class="ph-section">그래픽 품질</div>
        ${Object.values(QUALITY).map((q) => `<button class="ph-item ${G.q.id === q.id ? 'sel' : ''}" data-act="quality" data-q="${q.id}"><span>${q.label}</span><span>${G.q.id === q.id ? '사용 중' : ''}</span></button>`).join('')}
        <div class="ph-section">마우스 감도</div>
        <input class="ph-range" type="range" min="0.2" max="3" step="0.05" id="sens" value="${G.settings.sens}">
        <div class="ph-section">시야각 (FOV)</div>
        <input class="ph-range" type="range" min="55" max="95" step="1" id="fov" value="${G.settings.fov}">
        <div class="ph-section">효과음 볼륨</div>
        <input class="ph-range" type="range" min="0" max="1" step="0.05" id="volSfx" value="${G.settings.sfx}">
        <div class="ph-section">음성 대사 볼륨</div>
        <input class="ph-range" type="range" min="0" max="1" step="0.05" id="volVoice" value="${G.settings.voice}">
        <button class="ph-item" data-act="subs"><span>한국어 자막</span><span class="tog ${G.settings.subtitles ? 'on' : ''}"></span></button>
        <button class="ph-item" data-act="blood"><span>혈흔 표시</span><span class="tog ${G.settings.blood ? 'on' : ''}"></span></button>
        <button class="ph-item" data-act="invert"><span>마우스 Y축 반전</span><span class="tog ${G.settings.invertY ? 'on' : ''}"></span></button>
        <button class="ph-item" data-act="fps"><span>FPS 표시</span><span class="tog ${G.settings.showFps ? 'on' : ''}"></span></button>
        ${creditsHtml()}
      </div></div>`;
    }
    this.screen.innerHTML = html;
  }

  onInput(e) {
    const t = e.target;
    const v = parseFloat(t.value);
    if (t.id === 'sens') G.settings.sens = v;
    else if (t.id === 'fov') G.settings.fov = v;
    else if (t.id === 'volSfx') { G.settings.sfx = v; G.audio && G.audio.setVolumes(); }
    else if (t.id === 'volMusic') { G.settings.music = v; G.audio && G.audio.setVolumes(); }
    else if (t.id === 'volVoice') G.settings.voice = v;
    G.saveSettings && G.saveSettings();
  }

  onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (G.audio) G.audio.click();
    if (b.dataset.page) {
      if (b.dataset.page === 'map') { G.openUI('map'); return; }
      this.page = b.dataset.page; this.render(); return;
    }
    const act = b.dataset.act;
    const P = G.player;
    const hud = G.hud;
    switch (act) {
      case 'back': this.page = 'home'; break;
      case 'spawn': this.spawnVehicle(b.dataset.v); G.closeUI(); return;
      case 'allweapons': P.inv.giveAll(); hud.toast('<b>모든 무기</b>를 받았습니다. 숫자키 1–8로 선택하세요.'); break;
      case 'ammo': for (const w of WEAPONS) if (P.inv.has(w.id) && !w.melee) P.inv.give(w.id, w.start * 3); hud.toast('탄약을 <b>보충</b>했습니다.'); break;
      case 'armor': P.armor = 100; P.health = 100; hud.toast('<b>방탄복</b> 착용 · 체력 회복'); break;
      case 'weapon': P.inv.give(b.dataset.w); P.equip(b.dataset.w); hud.toast(`<b>${WEAPONS.find((w) => w.id === b.dataset.w).name}</b> 획득`); break;
      case 'weather': G.atmos.setWeather(b.dataset.w); hud.toast(`날씨가 <b>${WEATHERS[b.dataset.w].name}</b>(으)로 바뀝니다.`); break;
      case 'hour': G.atmos.setHour(parseFloat(b.dataset.h)); break;
      case 'hw': { const hw = G.world.highway; if (hw && hw.teleport(+b.dataset.i, this.hwCar || 'super')) { G.closeUI(); return; } break; }
      case 'hwhome': { const hw = G.world.highway; if (hw) hw.goHome(); G.closeUI(); return; }
      case 'hwcar': this.hwCar = b.dataset.v; break;
      case 'tfreeze': G.atmos.timeFrozen = !G.atmos.timeFrozen; break;
      case 'tspeed': { const s = parseFloat(b.dataset.s); G.atmos.timeFrozen = s === 0; if (s > 0) G.atmos.timeSpeed = s; break; }
      case 'cheat': {
        const k = b.dataset.k;
        G.cheats[k] = !G.cheats[k];
        if (k === 'noWanted' && G.cheats[k] && G.police) G.police.clear();
        if (k === 'slowmo') G.slowmo = G.cheats.slowmo ? 0.5 : 1;
        hud.toast(`치트 <b>${CHEATS.find((c) => c[0] === k)[1]}</b> ${G.cheats[k] ? '켜짐' : '꺼짐'}`);
        break;
      }
      case 'money': P.addMoney(100000); break;
      case 'wanted5': G.cheats.noWanted = false; G.police.setHeat(5); break;
      case 'wanted0': G.police.clear(true); break;
      case 'repair': if (P.vehicle && !P.vehicle.isHeli && !P.vehicle.isBoat) { const v = P.vehicle; v.health = v.maxHealth; v.burning = 0; if (v.repairBody) v.repairBody(); hud.toast('차량을 <b>수리</b>했습니다.'); } else hud.toast('차에 탄 상태에서 사용하세요.'); break;
      case 'boom': {
        const px = P.pos.x, pz = P.pos.z;
        for (const v of G.vehicles) if (v !== P.vehicle && Math.hypot(v.x - px, v.z - pz) < 60 && !v.destroyed) v.explode();
        G.closeUI(); return;
      }
      case 'call': G.closeUI(); if (G.calls) G.calls.call(b.dataset.c); return;
      case 'delivery': G.missions.startDelivery(); G.closeUI(); return;
      case 'taxi': G.missions.startTaxi(); G.closeUI(); return;
      case 'quit': G.missions.end(false); hud.toast('임무를 포기했습니다.'); break;
      case 'race': { const r = RACES[+b.dataset.i]; hud.setWaypoint(r.pts[0][0], r.pts[0][1]); G.closeUI(); return; }
      case 'station': { const R = G.audio && G.audio.radio; if (R) { R.station = +b.dataset.i; R.step = 0; R.setOn(R.on || !!P.vehicle); hud.radioName(R.name()); } break; }
      case 'quality': G.setQuality(b.dataset.q); break;
      case 'invert': G.settings.invertY = !G.settings.invertY; break;
      case 'subs': G.settings.subtitles = !G.settings.subtitles; break;
      case 'blood': G.settings.blood = !G.settings.blood; break;
      case 'fps': G.settings.showFps = !G.settings.showFps; if (!G.settings.showFps) document.getElementById('fpsMeter').textContent = ''; break;
    }
    G.saveSettings && G.saveSettings();
    this.render();
  }

  spawnVehicle(id) {
    const P = G.player;
    if (id === 'jetski') {
      const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
      const j = G.jetskis && G.jetskis.spawnNear(px, pz);
      G.hud.toast(j ? '<b>제트스키</b>를 가까운 물가에 띄웠어요. 미니맵의 하늘색 점 · <span class="kc">F</span>로 탑승' : '근처에 제트스키를 띄울 만한 바다가 없어요. 해변이나 부두로 가서 다시 불러 보세요.');
      return;
    }
    const fx = -Math.sin(G.cam.yaw), fz = -Math.cos(G.cam.yaw);
    let x = P.pos.x + fx * 7, z = P.pos.z + fz * 7;
    if (P.vehicle) { const v = P.vehicle; x = v.x + fx * 10; z = v.z + fz * 10; }
    // find a free spot
    const probe = { x, z };
    for (let k = 0; k < 8 && G.world.statics.resolveCircle(probe, groundHeight(x, z), 2, 2.6); k++) { /* pushed out */ }
    x = probe.x; z = probe.z;
    if (id === 'heli') {
      const h = G.helis.spawn(x, z, false);
      h.keep = true;
      G.hud.toast('<b>헬기</b> 도착. 가까이 가서 <span class="kc">F</span>');
      return;
    }
    const heading = Math.atan2(fx, fz);
    const v = G.fleet.spawn(id, x, z, heading);
    if (!v) { G.hud.toast('지금은 이 차량을 더 소환할 수 없어요.'); return; }
    v.persistent = true;
    v.keep = true;
    G.hud.toast(`<b>${v.spec.name}</b> 소환 완료. <span class="kc">F</span>로 탑승`);
  }
}
