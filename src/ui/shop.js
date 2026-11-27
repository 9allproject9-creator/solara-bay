// Shop counter menus (store, diner, gun shop, boutique) and the safehouse (save / sleep / wardrobe).
import * as THREE from 'three';
import { G } from '../core/state.js';
import { WEAPON_BY_ID } from '../combat/weapons.js';
import { randomVariant } from '../actors/humanoid.js';
import { PEOPLE } from '../actors/realbody.js';

const heal = (n) => (P) => { P.health = Math.min(100, P.health + n); return `체력 +${n}`; };
const give = (id, ammo) => (P) => { P.inv.give(id, ammo); P.equip(id); return `${WEAPON_BY_ID[id].name} 구매`; };
const TOPS = ['#ece8de', '#1e2a46', '#b5312e', '#2c6a4e', '#f0c04a', '#5a4a8c', '#e07a5f', '#3c84c4', '#1f1f22', '#f4a6b8', '#80b298', '#ffffff', '#ff8c42'];
const BOTTOMS = ['#2a3956', '#1b1b1d', '#59503f', '#8b7c66', '#3b4e3b', '#a6a097', '#6a8db2', '#d8d0bf'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function outfit(over) {
  return (P) => {
    const v = { ...P.human.variant, ...over };
    if (v.top === 'dress' && v.sex === 'm') v.top = 'tee';
    if (v.top !== 'dress' && v.bottom === 'none') v.bottom = 'pants';
    const pal = P.human.pal.map((c) => c.clone());
    pal[1].set(over.topCol || pick(TOPS));
    pal[2].set(over.botCol || pick(BOTTOMS));
    pal[6].set(over.accent || pick(['#2b2b30', '#5a3a28', '#2e3d5e', '#7a1f2c', '#1a1a1a', '#c9a46a']));
    if (over.shoesCol) pal[3].set(over.shoesCol);
    P.human.rebuild(v, pal);
    P.outfitChanged = true;
    return '새 옷으로 갈아입었어요';
  };
}

const MENUS = {
  store: [
    ['에너지 드링크', 5, '체력 +20', heal(20)],
    ['샌드위치', 12, '체력 +45', heal(45)],
    ['구급 상자', 60, '체력 완전 회복', heal(100)],
    ['즉석 복권', 20, '최대 $5,000 당첨', (P) => { const r = Math.random(); const win = r < 0.02 ? 5000 : r < 0.1 ? 500 : r < 0.3 ? 50 : 0; if (win) P.addMoney(win, true); return win ? `당첨! $${win.toLocaleString('en-US')}` : '꽝... 다음 기회에'; }],
    ['선글라스', 35, '멋 +100 (체감상)', (P) => { const v = { ...P.human.variant, glasses: true }; P.human.rebuild(v, P.human.pal); return '선글라스 착용'; }],
  ],
  diner: [
    ['커피', 4, '체력 +15', heal(15)],
    ['체리 파이', 6, '체력 +25', heal(25)],
    ['밀크셰이크', 7, '체력 +30', heal(30)],
    ['더블 버거 세트', 18, '체력 +70', heal(70)],
  ],
  guns: [
    ['권총', 400, '탄약 48발 포함', give('pistol', 48)],
    ['기관단총', 1200, '탄약 120발 포함', give('smg', 120)],
    ['산탄총', 1500, '탄약 32발 포함', give('shotgun', 32)],
    ['돌격소총', 2500, '탄약 150발 포함', give('rifle', 150)],
    ['저격소총', 4000, '탄약 20발 포함', give('sniper', 20)],
    ['로켓 발사기', 8000, '로켓 6발 포함', give('rpg', 6)],
    ['수류탄 5개', 500, '던지기: 8번 키', give('grenade', 5)],
    ['자동 산탄총', 6000, '연사 · 탄약 60발 (휠로 선택)', give('autoshot', 60)],
    ['경기관총', 9000, '연사 · 탄약 200발 · 9번 키', give('lmg', 200)],
    ['미니건', 25000, '초고속 연사 · 탄약 1200발 · 0번 키', give('minigun', 1200)],
    ['탄약 보충', 300, '보유 무기 전부', (P) => { for (const id of P.inv.owned) { const w = WEAPON_BY_ID[id]; if (!w.melee) P.inv.give(id, (w.start || 20) * 2); } return '탄약 보충 완료'; }],
    ['방탄복', 600, '방어력 100', (P) => { P.armor = 100; return '방탄복 착용'; }],
  ],
  clothes: [
    ['캐주얼 티셔츠 룩', 120, '티셔츠 + 청바지', outfit({ top: 'tee', bottom: 'pants', botCol: '#2a3956' })],
    ['비즈니스 정장', 450, '정장 + 구두', outfit({ top: 'suit', bottom: 'pants', shoes: 'boot', botCol: '#1b1b1d', shoesCol: '#141414' })],
    ['스트리트 후디', 180, '후드티 + 조거', outfit({ top: 'hoodie', bottom: 'pants' })],
    ['비치 룩', 90, '민소매 + 반바지', outfit({ top: 'tank', bottom: 'shorts' })],
    ['가죽 재킷', 320, '재킷 + 부츠', outfit({ top: 'jacket', bottom: 'pants', shoes: 'boot', accent: '#2a1d16' })],
    ['야구 모자', 40, '모자 쓰기', (P) => { const v = { ...P.human.variant, hair: 'cap' }; P.human.rebuild(v, P.human.pal); return '모자 착용'; }],
    ['헤어 스타일 바꾸기', 60, '랜덤 헤어', (P) => { const h = P.human.variant.sex === 'f' ? ['long', 'pony', 'bun', 'short', 'curly'] : ['short', 'buzz', 'curly', 'bald']; const v = { ...P.human.variant, hair: pick(h) }; P.human.rebuild(v, P.human.pal); return '머리 손질 완료'; }],
    ['랜덤 스타일', 100, '아무거나 골라줘요', (P) => outfit({ ...randomVariant(), sex: P.human.variant.sex, beard: P.human.variant.beard })(P)],
  ],
  liquor: [
    ['맥주 6팩', 12, '체력 +20 · 살짝 취함', (P) => { P.health = Math.min(100, P.health + 20); P.tipsy = (P.tipsy || 0) + 25; return '꿀꺽꿀꺽'; }],
    ['위스키', 40, '체력 +35 · 많이 취함', (P) => { P.health = Math.min(100, P.health + 35); P.tipsy = (P.tipsy || 0) + 60; return '세상이 빙글빙글'; }],
    ['즉석 복권', 20, '최대 $5,000 당첨', (P) => { const r = Math.random(); const win = r < 0.02 ? 5000 : r < 0.1 ? 500 : r < 0.3 ? 50 : 0; if (win) P.addMoney(win, true); return win ? `당첨! ${win.toLocaleString('en-US')}` : '꽝... 다음 기회에'; }],
  ],
  pharmacy: [
    ['진통제', 15, '체력 +30', heal(30)],
    ['구급 상자', 55, '체력 완전 회복', heal(100)],
    ['붕대 세트', 25, '체력 +50', heal(50)],
    ['에너지 젤', 8, '체력 +15', heal(15)],
  ],
  cafe: [
    ['아메리카노', 4, '체력 +12', heal(12)],
    ['카페라테', 5, '체력 +15', heal(15)],
    ['크루아상', 4, '체력 +18', heal(18)],
    ['베이글 세트', 9, '체력 +35', heal(35)],
  ],
  restaurant: [
    ['오늘의 수프', 9, '체력 +25', heal(25)],
    ['해산물 파스타', 24, '체력 +60', heal(60)],
    ['스테이크 정식', 45, '체력 완전 회복', heal(100)],
    ['디저트', 8, '체력 +15', heal(15)],
  ],
  pizza: [
    ['피자 한 조각', 4, '체력 +20', heal(20)],
    ['라지 피자', 18, '체력 +70', heal(70)],
    ['갈릭 노트', 3, '체력 +10', heal(10)],
  ],
  bar: [
    ['생맥주', 6, '체력 +10 · 살짝 취함', (P) => { P.health = Math.min(100, P.health + 10); P.tipsy = (P.tipsy || 0) + 20; return '시원하다'; }],
    ['칵테일', 12, '체력 +15 · 취함', (P) => { P.health = Math.min(100, P.health + 15); P.tipsy = (P.tipsy || 0) + 35; return '분위기 좋네'; }],
    ['데킬라 샷 3잔', 15, '많이 취함', (P) => { P.tipsy = (P.tipsy || 0) + 70; return '으아아...'; }],
    ['물 한 잔', 0, '술이 깨요', (P) => { P.tipsy = 0; return '정신이 들었다'; }],
  ],
  electronics: [
    ['최신 스마트폰', 900, '폰 화면이 바뀌어요 (기분상)', () => '새 폰 개통 완료'],
    ['무선 이어폰', 150, '라디오가 더 좋게 들려요 (기분상)', () => '귀가 즐거워요'],
    ['액션캠', 300, '추억 저장용', () => '액션캠 구매'],
  ],
  barber: [
    ['짧은 머리', 25, '깔끔하게', (P) => { const v = { ...P.human.variant, hair: P.human.variant.sex === 'f' ? 'short' : 'short' }; P.human.rebuild(v, P.human.pal); return '시원해졌어요'; }],
    ['삭발', 15, '바리캉으로 쭉', (P) => { const v = { ...P.human.variant, hair: P.human.variant.sex === 'f' ? 'short' : 'buzz' }; P.human.rebuild(v, P.human.pal); return '두피가 시원해요'; }],
    ['곱슬 펌', 60, '볼륨 업', (P) => { const v = { ...P.human.variant, hair: 'curly' }; P.human.rebuild(v, P.human.pal); return '펌 완료'; }],
    ['수염 정리', 20, '수염 넣기 / 빼기', (P) => { const v = { ...P.human.variant, beard: !P.human.variant.beard && P.human.variant.sex !== 'f' }; P.human.rebuild(v, P.human.pal); return '말끔해졌어요'; }],
    ['랜덤 헤어', 40, '이발사 마음대로', (P) => { const h = P.human.variant.sex === 'f' ? ['long', 'pony', 'bun', 'short', 'curly'] : ['short', 'buzz', 'curly', 'bald']; const v = { ...P.human.variant, hair: pick(h) }; P.human.rebuild(v, P.human.pal); return '새 머리 완성'; }],
  ],
  gym: [
    ['1일 이용권', 20, '체력 완전 회복 · 1시간 경과', (P) => { G.hud.fade(true); setTimeout(() => { G.atmos.setHour(G.atmos.hour + 1); P.health = 100; G.hud.fade(false); }, 800); return '땀 흘렸다!'; }],
    ['프로틴 셰이크', 7, '체력 +25', heal(25)],
  ],
  bank: [
    ['ATM 잔액 확인', 0, '내 돈', (P) => `잔액 ${Math.floor(P.money).toLocaleString('en-US')}`],
    ['기부하기', 100, '착한 일', () => '감사합니다!'],
  ],
  arcade: [
    ['코인 10개', 5, '게임 한 판', () => (Math.random() < 0.3 ? '하이스코어 달성!' : '아깝다, 한 판 더?')],
    ['인형 뽑기', 2, '잘 될까?', () => (Math.random() < 0.12 ? '인형을 뽑았어요!' : '집게가 미끄러졌어요')],
  ],
  hotel: [
    ['객실 1박 (저장)', 150, '저장하고 8시간 자기', (P) => { saveGame(true); G.hud.fade(true); setTimeout(() => { G.atmos.setHour(G.atmos.hour + 8); P.health = 100; G.hud.fade(false); }, 900); return '푹 쉬었어요 · 저장 완료'; }],
    ['룸서비스', 30, '체력 +60', heal(60)],
  ],
  safehouse: [
    ['게임 저장', 0, '돈 · 무기 · 옷 · 시간 저장', () => saveGame()],
    ['8시간 잠자기', 0, '시간이 흐르고 체력이 회복돼요', (P) => { G.hud.fade(true); setTimeout(() => { G.atmos.setHour(G.atmos.hour + 8); P.health = 100; G.hud.fade(false); }, 900); saveGame(true); return '푹 잤어요'; }],
    ['옷장 (랜덤 코디)', 0, '무료로 갈아입기', (P) => outfit({ ...randomVariant(), sex: P.human.variant.sex, beard: P.human.variant.beard })(P)],
  ],
};

// with realistic people an outfit is a whole person (Rocketbox avatars come dressed), so the boutique sells looks
const LOOKS = [
  ['청재킷 룩', 'm_adult12', '청재킷 + 흰 티 + 청바지 (처음 모습)', 120],
  ['레드 헨리 셔츠', 'm_adult06', '빨간 셔츠 + 청바지', 140],
  ['네이비 티셔츠', 'm_adult09', '프린트 티 + 청바지', 130],
  ['트랙 재킷', 'm_adult10', '저지 재킷 + 트레이닝 바지', 160],
  ['블랙 재킷', 'm_adult04', '재킷 + 운동화', 220],
  ['그레이 후디', 'm_adult18', '후드티 + 검은 바지', 180],
  ['비즈니스 정장', 'biz_m01', '정장 + 넥타이', 450],
];
const wearLook = (id, name) => (P) => { P.human.setLook(id); P.outfitChanged = true; return `${name}(으)로 갈아입었어요`; };
const REAL_MENUS = {
  clothes: LOOKS.map(([n, id, d, price]) => [n, price, d + ' · 얼굴까지 다른 인물로 바뀌어요', wearLook(id, n)]),
  store: MENUS.store.filter((it) => it[0] !== '선글라스'),
  barber: [
    ['깔끔하게 다듬기', 25, '기분 전환 · 체력 +10 (겉모습은 그대로)', heal(10)],
    ['면도 + 스타일링', 40, '기분 전환 · 체력 +20 (겉모습은 그대로)', heal(20)],
  ],
  safehouse: [...MENUS.safehouse.slice(0, 2),
    ['옷장 (랜덤 코디)', 0, '무료로 갈아입기 · 얼굴까지 바뀌어요', (P) => { const l = LOOKS[Math.floor(Math.random() * LOOKS.length)]; return wearLook(l[1], l[0])(P); }]],
};
const menuFor = (key) => (PEOPLE.ready && REAL_MENUS[key]) || MENUS[key] || [];

export function saveGame(quiet = false) {
  const P = G.player;
  const data = {
    v: 1, money: P.money, armor: P.armor, health: P.health,
    owned: [...P.inv.owned], ammo: P.inv.ammo, clip: P.inv.clip,
    variant: P.human.variant, pal: P.human.pal.map((c) => '#' + c.getHexString()),
    hour: G.atmos.hour, weather: G.atmos.weatherId, pos: { x: P.pos.x, z: P.pos.z },
  };
  try { localStorage.setItem('solara.save', JSON.stringify(data)); } catch (e) { return '저장할 수 없어요 (브라우저 저장소 차단)'; }
  if (!quiet && G.hud) G.hud.toast('게임을 <b>저장</b>했어요.');
  return '저장 완료';
}

export function loadGame() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem('solara.save') || 'null'); } catch (e) { data = null; }
  if (!data || data.v !== 1) return false;
  const P = G.player;
  P.money = data.money;
  P.armor = data.armor || 0;
  P.health = data.health || 100;
  P.inv.owned = new Set(data.owned || ['fist']);
  P.inv.ammo = data.ammo || {};
  P.inv.clip = data.clip || {};
  if (data.variant && data.pal) P.human.rebuild(data.variant, data.pal.map((h) => new THREE.Color(h)));
  if (typeof data.hour === 'number') G.atmos.setHour(data.hour);
  if (data.weather) G.atmos.setWeather(data.weather, true);
  if (data.pos) { P.pos.x = data.pos.x; P.pos.z = data.pos.z; }
  P.equip('fist');
  return true;
}

export class ShopUI {
  constructor() {
    const el = document.createElement('div');
    el.id = 'shopView';
    el.hidden = true;
    document.getElementById('app').appendChild(el);
    this.el = el;
    this.shop = null;
    el.addEventListener('click', (e) => this.onClick(e));
  }
  open(shop) {
    this.shop = shop;
    G.openUI('shop');
  }
  show() { this.render(); this.el.hidden = false; }
  hide() { this.el.hidden = true; }
  render() {
    const s = this.shop, P = G.player;
    if (!s) return;
    const items = menuFor(s.menu || s.kind);
    this.el.innerHTML = `<div class="shop-card">
      <div class="shop-head"><h3>${s.name}</h3><span class="shop-money">$${Math.floor(P.money).toLocaleString('en-US')}</span></div>
      <div class="ph-list">${items.map(([n, price, desc], i) => `<button class="ph-item" data-i="${i}"><span>${n}<small>${desc}</small></span><span>${price ? '$' + price.toLocaleString('en-US') : '무료'}</span></button>`).join('')}</div>
      <div class="shop-foot"><button class="btn" data-close="1">나가기 (E)</button></div></div>`;
  }
  onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.close) { G.closeUI(); return; }
    const item = menuFor(this.shop.menu || this.shop.kind)[+b.dataset.i];
    if (!item) return;
    const [name, price, , fn] = item;
    const P = G.player;
    if (P.money < price) { G.hud.toast('돈이 부족해요.'); if (G.audio) G.audio.click(); return; }
    P.money -= price;
    const msg = fn(P);
    if (G.audio) G.audio.pickup();
    G.hud.toast(`<b>${name}</b> · ${msg}`);
    this.render();
  }
}
