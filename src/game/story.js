// Story mode: "솔라라 베이: 마지막 화물" — seven chapters. Ray, a getaway driver framed three years ago,
// comes back to Solara Bay to take down Victor Crane (the port boss) and Detective Han (the cop on his payroll).
// Chapters are lists of steps (dialogue / cutscene, drive, chase-and-ram, shoot-out, race, photograph, defend,
// boss, lose the cops). Progress is saved in localStorage; failed chapters can be retried with R.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { Ped } from '../ai/peds.js';
import { Driver, snapToLane } from '../ai/traffic.js';
import { randomPalette } from '../actors/humanoid.js';
import { WEAPON_BY_ID, makeGunMesh } from '../combat/weapons.js';
import { groundHeight, TOWER, LIGHTHOUSE, MARINA, SHIP } from '../world/layout.js';
import { Marker } from './missions.js';
import { clamp, rand, dampAngle } from '../core/math.js';

const STORAGE = 'solara.story';
const GOLD = '#ffb000';

// ---------------------------------------------------------------- cast ----------------------------------------------------------------
const VOICES = {
  ray: { gender: 'm', pitch: 0.88, rate: 1.0, seed: 0.13, label: '레이', id: 'st_ray' },
  maya: { gender: 'f', pitch: 1.14, rate: 1.06, seed: 0.27, label: '마야', id: 'st_maya' },
  diego: { gender: 'm', pitch: 1.05, rate: 1.16, seed: 0.55, label: '디에고', id: 'st_diego' },
  eli: { gender: 'm', pitch: 0.62, rate: 0.9, seed: 0.71, label: '엘리 (등대지기)', id: 'st_eli' },
  crane: { gender: 'm', pitch: 0.6, rate: 0.94, seed: 0.83, label: '빅토르 크레인', id: 'st_crane' },
  han: { gender: 'm', pitch: 0.78, rate: 1.02, seed: 0.44, label: '한 형사', id: 'st_han' },
  marco: { gender: 'm', pitch: 0.74, rate: 1.04, seed: 0.36, label: '마르코 (크레인의 부하)', id: 'st_marco' },
  thug: { gender: 'm', pitch: 0.7, rate: 1.08, seed: 0.91, label: '조직원', id: 'st_thug' },
};
// v.look = realistic avatar for the cast (realbody.js); the rest of v / c styles the procedural fallback
const LOOKS = {
  maya: { v: { sex: 'f', hair: 'pony', top: 'jacket', bottom: 'pants', shoes: 'boot', beard: false, glasses: false, bag: false, heavy: false, look: 'f_adult04' }, c: ['#c98f68', '#5a2e1f', '#1f2733', '#191919', '#1b1210', null, '#ff7448'] },
  diego: { v: { sex: 'm', hair: 'curly', top: 'hoodie', bottom: 'pants', shoes: 'sneaker', beard: true, glasses: false, bag: false, heavy: false, look: 'm_adult10' }, c: ['#b07a52', '#1f8a70', '#2b2b2b', '#f2f2f2', '#120c08', null, '#ffd23f'] },
  eli: { v: { sex: 'm', hair: 'bald', top: 'long', bottom: 'pants', shoes: 'boot', beard: true, glasses: true, bag: false, heavy: true, look: 'biz_m04' }, c: ['#e0b48f', '#3c4f6e', '#4a4038', '#2a2018', '#d8d8d8', null, '#c0392b'] },
  crane: { v: { sex: 'm', hair: 'short', top: 'suit', bottom: 'pants', shoes: 'boot', beard: false, glasses: false, bag: false, heavy: true, look: 'biz_m01' }, c: ['#e2b897', '#efefea', '#e8e6df', '#3a2a1e', '#bdbdbd', null, '#b8860b'] },
  han: { v: { sex: 'm', hair: 'short', top: 'jacket', bottom: 'pants', shoes: 'boot', beard: false, glasses: true, bag: false, heavy: false, look: 'm_adult09' }, c: ['#d9a27c', '#6b5a43', '#2a2d33', '#141414', '#101010', null, '#c0c0c0'] },
  marco: { v: { sex: 'm', hair: 'buzz', top: 'suit', bottom: 'pants', shoes: 'boot', beard: true, glasses: true, bag: false, heavy: false, look: 'm_adult04' }, c: ['#c4936c', '#1c1c20', '#16161a', '#0e0e0e', '#0e0b09', null, '#8b0000'] },
  suit: { v: { sex: 'm', hair: 'short', top: 'suit', bottom: 'pants', shoes: 'boot', beard: false, glasses: true, bag: false, heavy: false, look: 'thug_suit' }, c: [null, '#1d1f24', '#18191d', '#0d0d0d', null, null, '#7a0f0f'] },
  street: { v: { sex: 'm', hair: 'cap', top: 'hoodie', bottom: 'pants', shoes: 'sneaker', beard: true, glasses: false, bag: false, heavy: false, look: 'thug_street' }, c: [null, '#2d2d33', '#23252b', '#e8e8e8', null, null, '#c0392b'] },
  dock: { v: { sex: 'm', hair: 'buzz', top: 'jacket', bottom: 'pants', shoes: 'boot', beard: true, glasses: false, bag: false, heavy: true, look: 'thug_dock' }, c: [null, '#3e4a2f', '#2a2f35', '#1a1410', null, null, '#ff9f1c'] },
};
function lookPalette(name) {
  const L = LOOKS[name], pal = randomPalette();
  L.c.forEach((hex, i) => { if (hex && pal[i]) pal[i].set(hex); });
  return pal;
}

// ---------------------------------------------------------------- characters ----------------------------------------------------------------
// friendly story character: stands at its mark, faces the player, never flees
class StoryNPC extends Ped {
  constructor(id, x, z, heading, y = null) {
    super(lookPalette(id), 1.0, LOOKS[id].v);
    this.storyId = id;
    this.voice = VOICES[id];
    this.keep = true; this.noCrime = true;
    this.health = this.maxHealth = id === 'eli' ? 420 : 99999;
    this.state = 'story';
    this.mark = { x, z, heading };
    this.pos.set(x, y !== null ? y : groundHeight(x, z), z);
    this.heading = heading;
  }
  onShot() {}
  flee() {}
  updateAI() {
    const P = G.player, m = this.mark;
    const dx = m.x - this.pos.x, dz = m.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.4) { const s = Math.min(3.2, d * 2); this.faceH = undefined; return [(dx / d) * s, (dz / d) * s, s]; }
    const px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    this.faceH = Math.hypot(px - this.pos.x, pz - this.pos.z) < 14 ? Math.atan2(px - this.pos.x, pz - this.pos.z) : m.heading;
    return [0, 0, 0];
  }
}

// armed enemy: guards its post until provoked, then fights like a cop (cover-less, keeps distance, strafes)
export class Thug extends Ped {
  constructor(o = {}) {
    const look = o.look || 'suit';
    super(lookPalette(look), rand(0.99, 1.07), LOOKS[look].v);
    this.isThug = true; this.noCrime = true; this.keep = true;
    this.health = this.maxHealth = o.hp || 100;
    this.armor = o.armor || 0;
    this.gunId = o.gun || 'pistol';
    this.gun = makeGunMesh(this.gunId, false);
    if (this.gun) this.human.bones.haR.add(this.gun);
    const base = WEAPON_BY_ID[this.gunId] || WEAPON_BY_ID.pistol;
    this.gunSpec = { ...base, dmg: o.dmg || (this.gunId === 'rifle' ? 6 : this.gunId === 'smg' ? 4 : this.gunId === 'shotgun' ? 9 : 7), sound: this.gunId };
    this.state = 'thug';
    this.hostile = !!o.hostile;
    this.aggro = o.aggro || 24;
    this.group = null; this.storyGroup = o.group || 'g';
    this.mark = { x: o.x, z: o.z, heading: o.heading || 0 };
    this.voice = { ...VOICES.thug, label: o.label || '조직원', id: 'st_thug' + Math.floor(Math.random() * 999), pitch: rand(0.6, 0.85) };
    this.shootCd = rand(0.4, 1.2);
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = rand(1, 3);
    this.keepDist = o.keepDist || rand(9, 17);
    this.aim = false;
    this.rush = !!o.rush;
    this.victim = o.victim || null; // NPC this enemy goes after (defend missions)
    this.calm = !!o.calm;           // does not notice being aimed at (photo mission)
  }
  provoke() {
    if (this.hostile || this.dead) return;
    this.hostile = true;
    this.say('stareFight', { priority: 2, range: 50, cooldown: 4000 });
    const st = G.story;
    if (st) for (const t of st.thugs) if (!t.dead && t.storyGroup === this.storyGroup && Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) < 45) t.hostile = true;
  }
  onShot(by) { if (by === G.player || by === 'player') this.provoke(); }
  flee() {}
  updateAI(dt) {
    const P = G.player;
    if (P.dead) { this.aim = false; return [0, 0, 0]; }
    const tv = P.vehicle;
    let tx = tv ? tv.x : P.pos.x, tz = tv ? tv.z : P.pos.z, ty = tv ? tv.y + 1 : P.pos.y + 1.2;
    const vic = this.victim && !this.victim.dead ? this.victim : null;
    const dxp = tx - this.pos.x, dzp = tz - this.pos.z, dp = Math.hypot(dxp, dzp);
    if (vic && dp > 14) { tx = vic.pos.x; tz = vic.pos.z; ty = vic.pos.y + 1.2; }
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    if (!this.hostile) {
      this.aim = false;
      const los = dp < this.aggro && G.world.statics.los(this.pos.x, this.pos.y + 1.6, this.pos.z, P.pos.x, P.pos.y + 1.4, P.pos.z, true);
      if ((los && Math.abs(P.pos.y - this.pos.y) < 6) || (P.aiming && dp < 40 && !this.calm) || (P.firedT !== undefined && G.time - P.firedT < 0.4 && dp < 60)) this.provoke();
      const m = this.mark, md = Math.hypot(m.x - this.pos.x, m.z - this.pos.z);
      if (md > 0.6) { const s = 1.6; this.faceH = undefined; return [((m.x - this.pos.x) / md) * s, ((m.z - this.pos.z) / md) * s, s]; }
      this.faceH = dp < 20 ? Math.atan2(dxp, dzp) : m.heading;
      return [0, 0, 0];
    }
    this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 9, dt);
    const range = this.gunId === 'rifle' ? 70 : this.gunId === 'shotgun' ? 22 : 48;
    const los = d < range + 20 && G.world.statics.los(this.pos.x, this.pos.y + 1.6, this.pos.z, tx, ty, tz, true);
    this.aim = los && d < range;
    let vx = 0, vz = 0, speed = 0;
    const want = this.rush ? 4 : this.keepDist;
    if (!los || d > want + 4) { speed = 5.0; vx = (dx / d) * speed; vz = (dz / d) * speed; }
    else if (d < want - 4 && !this.rush) { speed = 2.6; vx = -(dx / d) * speed; vz = -(dz / d) * speed; }
    else {
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = rand(1.2, 3.2); this.strafeDir = -this.strafeDir; }
      speed = 2.2; vx = (-dz / d) * speed * this.strafeDir; vz = (dx / d) * speed * this.strafeDir;
    }
    this.shootCd -= dt;
    if (this.aim && this.shootCd <= 0 && this.gun) {
      const auto = this.gunId === 'smg' || this.gunId === 'rifle';
      this.shootCd = auto ? rand(0.12, 0.3) : rand(0.5, 1.1);
      if (auto && Math.random() < 0.18) this.shootCd = rand(0.8, 1.4); // burst pauses
      const muzzle = new THREE.Vector3();
      this.gun.updateMatrixWorld(true);
      muzzle.copy(this.gun.userData.muzzle || new THREE.Vector3());
      this.gun.localToWorld(muzzle);
      if (vic && dp > 14) {
        if (G.audio && G.audio.gunshot) G.audio.gunshot(this.gunSpec.sound, muzzle.x, muzzle.y, muzzle.z, false);
        if (G.fx) G.fx.muzzle(muzzle.x, muzzle.y, muzzle.z, dx / d, 0, dz / d);
        if (G.story) G.story.hitNPC(vic, this.gunSpec.dmg * 0.8);
      } else {
        const sp = tv ? tv.speed : P.speedNow;
        const acc = clamp(0.92 - d / 75 - sp / 38, 0.12, 0.85);
        G.weapons.npcFire(this, this.gunSpec, muzzle.x, muzzle.y, muzzle.z, tx, ty, tz, acc);
      }
      if (Math.random() < 0.08) this.say('copShoot', { priority: 1, range: 45, cooldown: 9000 });
    }
    return [vx, vz, speed];
  }
  animExtra() { return { aim: this.aim && this.hostile && !this.isDown, aimPitch: 0, twoHand: this.gunId !== 'pistol', gun: this.gun && !this.isDown ? this.gun : null }; }
  update(dt) {
    super.update(dt);
    if (this.gun) this.gun.visible = !this.isDown;
  }
}

// ---------------------------------------------------------------- chapters ----------------------------------------------------------------
// Positions are in world metres. Lines are [who, english, korean].
const GARAGE = { x: -303.2, z: -150, npc: [-308.6, -150, Math.PI / 2] };
const ART = { x: -200, z: 150 };
// one clockwise lap around the Art District block (~655 m, was a 12-checkpoint ~1.25 km loop that felt far too long).
// Keep it clockwise (right turns only): the racer AI runs wide on fast left turns and hits the far-corner buildings.
const RACE_PTS = [[-200, 300], [-300, 300], [-300, 200], [-300, 100], [-200, 100], [-200, 205]];
const DECK = 280;

export const CHAPTERS = [
  {
    id: 1, title: '귀환', sub: '3년 만에 돌아온 도시', hour: 10.5,
    start: { x: -689, z: 22, heading: Math.PI / 2 },
    steps: [
      { t: 'cut', cam: { pos: [-676, 2.6, 14], look: [-689, 1.4, 22] }, lines: [
        ['ray', 'Three years. The air still smells like salt and gasoline.', '3년 만이군. 공기에서 아직도 소금이랑 휘발유 냄새가 나.'],
      ] },
      { t: 'talk', lines: [
        ['maya', 'Ray? Is that really you? Three years, and you just show up at a bus stop?', '레이? 진짜 너야? 3년 만에 버스 정류장에 불쑥 나타나다니.'],
        ['ray', 'Prison food gets old, Maya. I need a ride and a place to sleep.', '감옥 밥도 질리더라, 마야. 차랑 잘 곳이 필요해.'],
        ['maya', 'Then borrow yourself a ride. You remember how. Bring it to my garage in Old Town.', '그럼 차부터 하나 \'빌려\' 와. 방법은 기억하지? 올드타운 내 정비소로 가져와.'],
      ] },
      { t: 'getcar', label: '차를 한 대 구하세요 — 차 옆에서 <span class="kc">F</span>' },
      { t: 'goto', x: GARAGE.x, z: GARAGE.z, r: 7, label: '올드타운의 마야 정비소로 가세요', car: true },
      { t: 'npc', id: 'maya', x: GARAGE.npc[0], z: GARAGE.npc[1], h: GARAGE.npc[2] },
      { t: 'stop', label: '차를 세우세요' },
      { t: 'cut', cam: { pos: [-296.5, 2.2, -156], look: [-307, 1.3, -150] }, lines: [
        ['maya', 'Nice wheels. Not bad for a guy who has been out for an hour.', '차 괜찮네. 출소 한 시간 된 사람치곤 나쁘지 않아.'],
        ['ray', 'Who has been running this town while I was gone?', '내가 없는 동안 이 도시는 누가 굴렸어?'],
        ['maya', 'Victor Crane. He owns the port, the cops, and half of downtown. And he owns my debt.', '빅토르 크레인. 항구도, 경찰도, 다운타운 절반도 그 사람 거야. 그리고… 내 빚도.'],
        ['ray', 'Crane. The man who set me up.', '크레인… 날 함정에 빠뜨린 놈이지.'],
        ['maya', 'Get some rest. Tomorrow, we figure out how to hurt him.', '좀 쉬어. 내일부터 그 인간을 어떻게 무너뜨릴지 생각해 보자.'],
      ] },
      { t: 'reward', money: 500 },
    ],
  },
  {
    id: 2, title: '빚쟁이들', sub: '들이받아서 되찾아라', hour: 13,
    start: { x: GARAGE.x - 1, z: GARAGE.z + 6, heading: Math.PI / 2 },
    steps: [
      { t: 'npc', id: 'maya', x: GARAGE.npc[0], z: GARAGE.npc[1], h: GARAGE.npc[2] },
      { t: 'cut', cam: { pos: [-297, 2.0, -144], look: [-307.5, 1.3, -150] }, lines: [
        ['maya', 'Crane\'s collectors just took the whole week\'s cash. A black SUV, heading east.', '크레인 수금원들이 이번 주 돈을 몽땅 털어갔어. 검은 SUV, 동쪽으로 가고 있어.'],
        ['ray', 'Then let\'s go get it back.', '그럼 되찾으러 가야지.'],
        ['maya', 'Ray, they are armed. Hit the car until it stops. Do not let them reach the Heights.', '레이, 걔들 총 있어. 차가 멈출 때까지 들이받아. 하이츠까지 못 가게 해.'],
      ] },
      { t: 'spawncar', id: 'suv', type: 'suv', color: '#141518', x: -201.95, z: -238, h: 0, flee: true, goal: [380, -280], cruise: 21 },
      { t: 'getcar', label: '차를 타세요' },
      { t: 'chase', id: 'suv', label: '검은 SUV를 들이받아 멈추세요', stopAt: 0.5, lose: 520, bail: [['street', 'pistol'], ['street', 'smg']] },
      { t: 'kill', group: 'bail', label: '수금원들을 처리하세요' },
      { t: 'pickup', at: 'suv', label: '돈가방을 챙기세요', kind: 'bag' },
      { t: 'talk', lines: [
        ['ray', 'Got the money. They will not be collecting for a while.', '돈 찾았어. 한동안은 수금 못 다닐 거야.'],
        ['maya', 'You\'re insane. Bring it home before Crane\'s people notice.', '너 진짜 미쳤구나. 크레인 쪽이 눈치채기 전에 가져와.'],
      ] },
      { t: 'goto', x: GARAGE.x, z: GARAGE.z, r: 7, label: '마야의 정비소로 돌아가세요' },
      { t: 'cut', cam: { pos: [-296.5, 2.2, -156], look: [-307, 1.3, -150] }, lines: [
        ['maya', 'All of it. Thank you, Ray. Really.', '한 푼도 안 빠졌네. 고마워, 레이. 진심이야.'],
        ['ray', 'Crane will notice. I need to know who is working for him.', '크레인이 알아챌 거야. 누가 그 밑에서 일하는지 알아야겠어.'],
        ['maya', 'Diego knows everybody. He races in the Art District every night.', '디에고는 모르는 사람이 없어. 매일 밤 아트 디스트릭트에서 레이스를 해.'],
      ] },
      { t: 'reward', money: 2000 },
    ],
  },
  {
    id: 3, title: '네온 레이스', sub: '아트 디스트릭트의 밤', hour: 21.3,
    start: { x: ART.x - 9, z: ART.z - 6, heading: Math.PI / 2 },
    steps: [
      { t: 'npc', id: 'diego', x: -208.6, z: 150, h: Math.PI / 2 },
      { t: 'spawncar', id: 'mine', type: 'sports', color: '#ff7448', x: -201.95, z: 150, h: 0 },
      { t: 'spawncar', id: 'rival', type: 'super', color: '#ffd23f', x: -205.45, z: 150, h: 0, racer: true, cruise: 0 },
      { t: 'cut', cam: { pos: [-213, 2.4, 162], look: [-203, 1.0, 150] }, lines: [
        ['diego', 'Ray Moreno! The legend himself! You want information? Beat me through the Art District first.', '레이 모레노! 전설이 돌아왔네! 정보가 필요해? 그럼 먼저 아트 디스트릭트에서 날 이겨봐.'],
        ['ray', 'Still racing for pocket money, Diego?', '아직도 용돈 벌이로 레이스 하냐, 디에고?'],
        ['diego', 'Pocket money and pride, amigo. One lap around the block, six checkpoints. Loser buys tacos.', '용돈이랑 자존심이지. 블록 한 바퀴, 체크포인트 여섯 개. 지는 사람이 타코 쏘기.'],
      ] },
      { t: 'npcleave', id: 'diego', car: 'rival' },
      { t: 'enter', id: 'mine', label: '주황색 스포츠카에 타세요' },
      { t: 'race', pts: RACE_PTS, rival: 'rival', label: '디에고를 이기세요' },
      { t: 'stop', label: '차를 세우세요' },
      { t: 'talk', lines: [
        ['diego', 'Okay, okay! You still have it. Here is the deal, Ray.', '알았어 알았어! 아직 안 죽었네. 들어봐, 레이.'],
        ['diego', 'Crane\'s right hand, Marco, meets someone on the Sky Tower deck tonight. Two hundred eighty metres up.', '크레인의 오른팔 마르코가 오늘 밤 스카이 타워 전망대에서 누굴 만난대. 280미터 꼭대기에서.'],
        ['ray', 'Then I am going sightseeing.', '그럼 관광이나 하러 가야겠군.'],
      ] },
      { t: 'reward', money: 3000 },
    ],
  },
  {
    id: 4, title: '280미터의 비밀', sub: '스카이 타워 전망대', hour: 19.6,
    start: { x: TOWER.x + 30, z: TOWER.z + 4, heading: -Math.PI / 2 },
    steps: [
      { t: 'talk', lines: [
        ['maya', 'I put a camera app on your phone. Aim at their faces, hold it steady, and the photos save themselves.', '폰에 카메라 앱 깔아 놨어. 얼굴에 조준하고 잠깐만 버티면 사진이 저장돼.'],
        ['ray', 'And if they see me?', '들키면?'],
        ['maya', 'Then you are on the tallest building in the city with nowhere to run. So do not get seen.', '그럼 도시에서 제일 높은 건물 꼭대기에 갇히는 거지. 그러니까 들키지 마.'],
      ] },
      { t: 'goto', x: TOWER.x + 15.6, z: TOWER.z, r: 3, label: '스카이 타워 엘리베이터로 가세요 (<span class="kc">E</span>로 탑승)', foot: true },
      { t: 'thugs', group: 'deck', list: [
        { look: 'marco', id: 'marco', x: TOWER.x - 11.5, z: TOWER.z - 1.5, y: DECK, h: -Math.PI / 2, gun: 'pistol', hp: 160, label: '마르코' },
        { look: 'han', id: 'han', x: TOWER.x - 11.5, z: TOWER.z + 1.8, y: DECK, h: -Math.PI / 2, gun: 'pistol', hp: 99999, label: '한 형사' },
        { look: 'suit', x: TOWER.x - 6, z: TOWER.z + 9.5, y: DECK, h: 0, gun: 'smg' },
        { look: 'suit', x: TOWER.x - 6, z: TOWER.z - 9.5, y: DECK, h: Math.PI, gun: 'smg' },
      ], hostile: false, aggro: 7, calm: true },
      { t: 'goto', x: TOWER.x + 9.5, z: TOWER.z, y: DECK, r: 4, label: '전망대(280m)로 올라가세요' },
      { t: 'photo', targets: ['marco', 'han'], label: '마르코와 상대를 촬영하세요 — <span class="kc">우클릭</span>으로 조준 유지' },
      { t: 'alarm', group: 'deck', lines: [['marco', 'Hey! Camera! Get him!', '야! 카메라다! 저놈 잡아!'], ['han', 'Nobody leaves this tower. Understood?', '아무도 이 타워에서 못 나가. 알겠나?']] },
      { t: 'vanish', id: 'han' },
      { t: 'kill', group: 'deck', label: '경호원들과 마르코를 처리하세요' },
      { t: 'goto', x: TOWER.x + 9.5, z: TOWER.z, y: DECK, r: 2.4, label: '엘리베이터로 내려가세요 (<span class="kc">E</span>)', downTo: true },
      { t: 'heat', stars: 2 },
      { t: 'talk', lines: [
        ['maya', 'Ray, the man next to Marco... that is Detective Han. The cop who arrested you.', '레이, 마르코 옆에 있던 남자… 한 형사야. 널 체포했던 그 형사.'],
        ['ray', 'So Han and Crane were partners all along.', '한이랑 크레인이 처음부터 한패였군.'],
        ['maya', 'And now every cop in the city is looking for you. Lose them!', '그리고 지금 온 도시 경찰이 널 찾고 있어. 따돌려!'],
      ] },
      { t: 'lose', label: '경찰을 따돌리세요' },
      { t: 'reward', money: 4000 },
    ],
  },
  {
    id: 5, title: '마리나의 장부', sub: '크레인의 요트', hour: 16.5,
    start: { x: MARINA.x0 - 5, z: MARINA.z0 + 4, heading: Math.PI / 2 },
    steps: [
      { t: 'talk', lines: [
        ['maya', 'Crane keeps a ledger on his yacht. Every bribe, every shipment, every name.', '크레인은 요트에 장부를 둬. 뇌물, 밀수, 이름까지 전부.'],
        ['maya', 'Third pier from the boardwalk. His people guard it day and night.', '보드워크에서 세 번째 부두야. 밤낮으로 부하들이 지키고 있어.'],
        ['ray', 'Then they are about to have a very bad afternoon.', '그럼 아주 끔찍한 오후가 되겠군.'],
      ] },
      { t: 'thugs', group: 'pier', list: [
        { look: 'dock', x: MARINA.x0 + 3, z: 466, y: 0.55, h: Math.PI / 2, gun: 'pistol' },
        { look: 'dock', x: 760, z: 470.6, y: 0.55, h: -Math.PI / 2, gun: 'smg' },
        { look: 'suit', x: 790, z: 469.2, y: 0.55, h: -Math.PI / 2, gun: 'pistol' },
        { look: 'suit', x: 812, z: 470.8, y: 0.55, h: -Math.PI / 2, gun: 'shotgun' },
        { look: 'dock', x: 826, z: 469.5, y: 0.55, h: -Math.PI / 2, gun: 'rifle', hp: 140 },
      ], hostile: false, aggro: 26 },
      { t: 'goto', x: MARINA.x0 + 3, z: 455, y: 0.55, r: 9, label: '세 번째 부두로 가세요', foot: true },
      { t: 'kill', group: 'pier', label: '요트 경비들을 처리하세요' },
      { t: 'pickup', x: 829, z: 470, y: 0.55, label: '요트에서 장부를 챙기세요', kind: 'case' },
      { t: 'talk', lines: [
        ['ray', 'I have it. It is all numbers and symbols. Some kind of code.', '찾았어. 숫자랑 기호뿐이야. 무슨 암호 같아.'],
        ['maya', 'Of course it is. There is one man who can read Crane\'s code. Eli, the old lighthouse keeper.', '역시. 크레인 암호를 읽을 수 있는 사람은 한 명뿐이야. 등대지기 엘리 할아버지.'],
        ['maya', 'He used to be Crane\'s accountant, before he ran away to the end of the island.', '섬 끝으로 도망치기 전엔 크레인의 회계사였대.'],
      ] },
      { t: 'goto', x: LIGHTHOUSE.x + 24, z: LIGHTHOUSE.z + 2, r: 9, label: '등대곶의 엘리에게 장부를 가져가세요' },
      { t: 'reward', money: 4500 },
    ],
  },
  {
    id: 6, title: '등대의 밤', sub: '버텨라, 엘리를 지켜라', hour: 19.8,
    start: { x: LIGHTHOUSE.x + 22, z: LIGHTHOUSE.z + 1, heading: -Math.PI / 2 },
    steps: [
      { t: 'npc', id: 'eli', x: LIGHTHOUSE.x - 3.2, z: LIGHTHOUSE.z + 3, y: 1.25, h: Math.PI / 2 },
      { t: 'goto', x: LIGHTHOUSE.x + 4, z: LIGHTHOUSE.z, y: 1.25, r: 4, label: '등대 위의 엘리를 만나세요', foot: true },
      { t: 'cut', cam: { pos: [LIGHTHOUSE.x + 7, 3.4, LIGHTHOUSE.z - 5], look: [LIGHTHOUSE.x - 3, 2.4, LIGHTHOUSE.z + 3] }, lines: [
        ['eli', 'So you are the driver Crane framed. I kept copies, you know. Of everything.', '자네가 크레인이 누명 씌운 그 운전수로군. 난 사본을 다 가지고 있었다네. 전부.'],
        ['ray', 'Then help me end this.', '그럼 이걸 끝내게 도와주세요.'],
        ['eli', 'This ledger proves Han has been on Crane\'s payroll for ten years.', '이 장부면 한이 10년 동안 크레인한테 돈을 받아 왔다는 게 증명되네.'],
        ['eli', 'Han\'s men will come for me first. They always do... and there they are.', '한의 부하들이 먼저 날 찾아올 걸세. 늘 그랬지… 저기, 왔군.'],
      ] },
      { t: 'defend', npc: 'eli', label: '엘리를 지키세요', waves: [
        [{ look: 'street', x: LIGHTHOUSE.x + 48, z: LIGHTHOUSE.z + 10, gun: 'pistol' }, { look: 'street', x: LIGHTHOUSE.x + 52, z: LIGHTHOUSE.z - 6, gun: 'smg' }, { look: 'street', x: LIGHTHOUSE.x + 44, z: LIGHTHOUSE.z + 28, gun: 'pistol', victim: true }],
        [{ look: 'suit', x: LIGHTHOUSE.x + 30, z: LIGHTHOUSE.z + 46, gun: 'smg', victim: true }, { look: 'suit', x: LIGHTHOUSE.x + 12, z: LIGHTHOUSE.z + 52, gun: 'pistol' }, { look: 'street', x: LIGHTHOUSE.x + 50, z: LIGHTHOUSE.z + 30, gun: 'shotgun', rush: true }, { look: 'suit', x: LIGHTHOUSE.x + 56, z: LIGHTHOUSE.z + 2, gun: 'rifle' }],
        [{ look: 'dock', x: LIGHTHOUSE.x + 46, z: LIGHTHOUSE.z - 14, gun: 'rifle', hp: 140 }, { look: 'dock', x: LIGHTHOUSE.x + 40, z: LIGHTHOUSE.z + 40, gun: 'smg', victim: true }, { look: 'suit', x: LIGHTHOUSE.x + 22, z: LIGHTHOUSE.z + 54, gun: 'shotgun', rush: true }, { look: 'suit', x: LIGHTHOUSE.x + 58, z: LIGHTHOUSE.z + 18, gun: 'smg' }, { look: 'street', x: LIGHTHOUSE.x + 60, z: LIGHTHOUSE.z - 4, gun: 'pistol', victim: true }],
      ] },
      { t: 'cut', cam: { pos: [LIGHTHOUSE.x + 7, 3.4, LIGHTHOUSE.z - 5], look: [LIGHTHOUSE.x - 3, 2.4, LIGHTHOUSE.z + 3] }, lines: [
        ['eli', 'Still breathing. Both of us. That is a good night on this island.', '아직 숨은 붙어 있군. 우리 둘 다. 이 섬에선 그 정도면 좋은 밤이지.'],
        ['eli', 'Crane boards his ship, the Solara Star, at the container port tonight. If he sails, he is gone forever.', '크레인이 오늘 밤 컨테이너 항구에서 자기 배 솔라라 스타에 오르네. 출항하면 영영 놓치는 걸세.'],
        ['ray', 'Then he is not sailing.', '그럼 출항은 없습니다.'],
      ] },
      { t: 'reward', money: 6000 },
    ],
  },
  {
    id: 7, title: '솔라라 스타', sub: '마지막 화물', hour: 20.0,
    start: { x: 264, z: 600, heading: 0 },
    steps: [
      { t: 'talk', lines: [
        ['maya', 'I am inside the port cameras. Crane brought an army, Ray. Containers, cranes, guns everywhere.', '항구 카메라 해킹했어. 크레인이 부하를 잔뜩 데려왔어, 레이. 컨테이너 사이마다 총이야.'],
        ['maya', 'The ship is at the end of the quay. Get on board, find Crane, and come back alive. Promise me.', '배는 부두 끝에 있어. 올라타서 크레인을 찾고, 살아서 돌아와. 약속해.'],
        ['ray', 'I promise.', '약속할게.'],
      ] },
      { t: 'thugs', group: 'quay', list: [
        { look: 'dock', x: 300, z: 724.5, gun: 'smg' }, { look: 'dock', x: 336, z: 737.8, gun: 'pistol' }, { look: 'suit', x: 372, z: 751.1, gun: 'rifle' },
        { look: 'dock', x: 410, z: 724.5, gun: 'shotgun' }, { look: 'suit', x: 446, z: 764, gun: 'smg' }, { look: 'dock', x: 386, z: 778, gun: 'pistol' }, { look: 'suit', x: 420, z: 790, gun: 'rifle' },
      ], hostile: false, aggro: 34 },
      { t: 'goto', x: 300, z: 712, r: 10, label: '컨테이너 부두로 들어가세요' },
      { t: 'kill', group: 'quay', label: '부두의 조직원들을 처리하세요' },
      { t: 'thugs', group: 'deck', list: [
        { look: 'suit', x: 399, z: 826, y: 9.62, gun: 'smg' }, { look: 'suit', x: 453, z: 826, y: 9.62, gun: 'rifle' },
        { look: 'dock', x: 372, z: 811.6, y: 9.02, gun: 'shotgun' }, { look: 'suit', x: 470, z: 840.6, y: 9.02, gun: 'smg' },
      ], hostile: false, aggro: 30 },
      { t: 'goto', x: 398, z: 786, r: 4, label: '트랩(경사로)으로 솔라라 스타에 오르세요', foot: true },
      { t: 'goto', x: 398, z: 811, y: SHIP.deck, r: 4, label: '갑판으로 올라가세요' },
      { t: 'kill', group: 'deck', label: '갑판의 경비들을 처리하세요' },
      { t: 'goto', x: 351.2, z: 816, y: SHIP.deck, r: 2.4, label: '선교로 올라가세요 (<span class="kc">E</span>)', bridge: true },
      { t: 'thugs', group: 'boss', list: [
        { look: 'crane', id: 'crane', x: 337.5, z: 811.6, y: 24.05, h: Math.PI / 2, gun: 'smg', hp: 420, armor: 60, label: '빅토르 크레인', keepDist: 6 },
        { look: 'han', id: 'han', x: 345.5, z: 812.6, y: 24.05, h: -Math.PI / 2, gun: 'pistol', hp: 99999, label: '한 형사' },
        { look: 'suit', x: 349.2, z: 811.2, y: 24.05, h: -Math.PI / 2, gun: 'pistol', hp: 90 },
      ], hostile: false, aggro: 1 },
      { t: 'cut', cam: { pos: [349, 26.2, 808.5], look: [339, 24.8, 812] }, lines: [
        ['crane', 'Ray Moreno. You should have stayed in prison. It was safer there.', '레이 모레노. 감옥에 있었어야지. 거기가 더 안전했을 텐데.'],
        ['ray', 'You stole three years of my life, Crane.', '넌 내 인생 3년을 훔쳤어, 크레인.'],
        ['han', 'It is over, Ray. Drop the gun and I will make it quick.', '끝났어, 레이. 총 내려놔. 빨리 끝내 주지.'],
        ['ray', 'Your name is in his ledger, Han. Every page.', '그 장부에 네 이름이 있어, 한. 페이지마다.'],
        ['han', '...Then I am not dying for him.', '…그럼 이 인간 때문에 죽을 생각은 없지.'],
      ] },
      { t: 'vanish', id: 'han', splash: [355, 845] },
      { t: 'alarm', group: 'boss', lines: [['crane', 'Coward! Fine. I will do it myself!', '겁쟁이 같으니! 좋아, 내가 직접 처리하지!']] },
      { t: 'kill', group: 'boss', label: '빅토르 크레인을 쓰러뜨리세요', boss: 'crane' },
      { t: 'heat', stars: 3 },
      { t: 'talk', lines: [
        ['maya', 'Ray! The whole police force is coming to the port. Han called it in as he swam away. Get out of there!', '레이! 경찰이 전부 항구로 오고 있어. 한이 헤엄쳐 도망치면서 신고했나 봐. 빨리 빠져나와!'],
      ] },
      { t: 'lose', label: '경찰을 따돌리세요' },
      { t: 'ending' },
    ],
  },
];

// ---------------------------------------------------------------- story runtime ----------------------------------------------------------------
const _v = new THREE.Vector3(), _aim = new THREE.Vector3();

export class Story {
  constructor(scene) {
    this.scene = scene;
    this.done = 0;
    try { const s = JSON.parse(localStorage.getItem(STORAGE) || 'null'); if (s && s.done) this.done = s.done; } catch (e) { /* ignore */ }
    this.ch = null;       // running chapter
    this.si = 0;          // step index
    this.step = null;     // live step state
    this.thugs = [];
    this.npcs = {};
    this.cars = {};
    this.items = [];
    this.startMarker = null;   // next chapter start marker
    this.fail = null;     // { t, reason }
    this.t = 0;
    this.cutT = 0;
    this.makeLetterbox();
  }

  save() { try { localStorage.setItem(STORAGE, JSON.stringify({ done: this.done })); } catch (e) { /* ignore */ } }
  get next() { return CHAPTERS[Math.min(this.done, CHAPTERS.length - 1)]; }
  get finished() { return this.done >= CHAPTERS.length; }

  makeLetterbox() {
    const mk = (top) => {
      const d = document.createElement('div');
      Object.assign(d.style, { position: 'absolute', left: 0, right: 0, height: '11vh', background: '#000', zIndex: 25, transition: 'transform .5s ease', pointerEvents: 'none', [top ? 'top' : 'bottom']: 0, transform: `translateY(${top ? '-100%' : '100%'})` });
      document.getElementById('app').appendChild(d);
      return d;
    };
    this.lbT = mk(true); this.lbB = mk(false);
    const s = document.createElement('div');
    Object.assign(s.style, { position: 'absolute', right: '28px', bottom: '3.5vh', zIndex: 26, font: '600 13px/1 "IBM Plex Sans KR", sans-serif', color: 'rgba(246,234,210,.7)', display: 'none', pointerEvents: 'none' });
    s.innerHTML = '<span class="kc">Space</span> 다음 대사';
    document.getElementById('app').appendChild(s);
    this.skipHint = s;
  }
  letterbox(on) {
    const hud = document.getElementById('hud'); if (hud) hud.classList.toggle('cine', on);
    this.lbT.style.transform = on ? 'translateY(0)' : 'translateY(-100%)';
    this.lbB.style.transform = on ? 'translateY(0)' : 'translateY(100%)';
    this.skipHint.style.display = on ? 'block' : 'none';
  }

  // ---------- chapter control ----------
  begin(index) {
    this.cleanup();
    const ch = CHAPTERS[index];
    if (!ch) return;
    this.ch = ch; this.chIndex = index; this.si = -1; this.step = null; this.fail = null; this.chT0 = performance.now();
    const P = G.player;
    if (G.police) G.police.clear();
    if (this.startMarker) { this.startMarker.dispose(); this.startMarker = null; }
    if (G.missions && G.missions.active) G.missions.end(false);
    if (G.atmos && ch.hour !== undefined) G.atmos.setHour(ch.hour);
    if (P.health < P.maxHealth * 0.7) P.health = P.maxHealth * 0.7;
    // story weapons: always have something to fight with
    if (P.inv && P.inv.give) { P.inv.give('pistol', 48); if (index >= 3) P.inv.give('smg', 120); if (index >= 5) P.inv.give('rifle', 90); if (index >= 6) P.inv.give('shotgun', 24); }
    G.hud.big(`제${ch.id}장`, ch.title, 'story', 3.2);
    if (G.audio && G.audio.stinger) G.audio.stinger('wanted');
    this.nextStep();
  }

  restart() {
    const i = this.chIndex;
    const ch = CHAPTERS[i];
    G.hud.fade(true);
    setTimeout(() => {
      const P = G.player;
      if (P.vehicle) P.exitVehicle(true);
      P.state = 'foot'; P.dead = false; P.health = P.maxHealth; P.hidden = false;
      P.pos.set(ch.start.x, groundHeight(ch.start.x, ch.start.z), ch.start.z);
      P.vel.set(0, 0, 0); P.heading = ch.start.heading; if (G.cam) G.cam.yaw = P.heading + Math.PI;
      this.begin(i);
      G.hud.fade(false);
    }, 650);
  }

  cleanup() {
    for (const t of this.thugs) if (G.peds.list.includes(t)) G.peds.remove(t);
    this.thugs = [];
    for (const id in this.npcs) { const n = this.npcs[id]; if (G.peds.list.includes(n)) G.peds.remove(n); }
    this.npcs = {};
    for (const id in this.cars) { const v = this.cars[id]; if (v && !v.removed && v.driver !== 'player') { v.keep = false; v.persistent = false; if (v.ai) v.ai = null; if (v.driver && v.driver.storyDriver) v.driver = null; } }
    this.cars = {};
    for (const it of this.items) this.scene.remove(it.g);
    this.items = [];
    if (this.stepMarker) { this.stepMarker.dispose(); this.stepMarker = null; }
    if (this.cpMarker) { this.cpMarker.dispose(); this.cpMarker = null; }
    G.hud.objective = null;
    G.hud.setMission('');
    this.endCut();
  }

  complete() {
    const ch = this.ch;
    const idx = this.chIndex;
    // the run's numbers, before the chapter's people are cleared away
    const kills = this.thugs.filter((t) => t.dead).length;
    const secs = (performance.now() - (this.chT0 || performance.now())) / 1000;
    const reward = ch.steps.reduce((a, s) => a + (s.t === 'reward' ? s.money || 0 : 0), 0);
    this.cleanupLater();
    this.ch = null; this.step = null;
    if (idx + 1 > this.done) { this.done = idx + 1; this.save(); }
    G.hud.setMission('');
    G.hud.objective = null;
    const stats = [['걸린 시간', `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`]];
    if (kills) stats.push(['처치', `${kills}명`]);
    stats.push(['진행', `${Math.min(this.done, CHAPTERS.length)} / ${CHAPTERS.length}장`]);
    G.hud.missionComplete({ kicker: 'MISSION COMPLETE', title: '임무 완료', sub: `제${ch.id}장 · ${ch.title}`, reward, stats });
    if (!this.finished) setTimeout(() => { if (!this.ch) G.hud.toast(`다음 이야기: <b>제${this.next.id}장 · ${this.next.title}</b> — 지도의 <b style="color:${GOLD}">금색 표시</b>로 가세요.`, 7); }, 7400);
  }
  // keep bodies / cars around for a while after a chapter, then clear them
  cleanupLater() {
    const thugs = this.thugs, npcs = this.npcs, cars = this.cars, items = this.items;
    this.thugs = []; this.npcs = {}; this.cars = {}; this.items = [];
    for (const it of items) this.scene.remove(it.g);
    if (this.stepMarker) { this.stepMarker.dispose(); this.stepMarker = null; }
    if (this.cpMarker) { this.cpMarker.dispose(); this.cpMarker = null; }
    for (const id in cars) { const v = cars[id]; if (v && !v.removed && v.driver !== 'player') { v.keep = false; v.persistent = false; v.ai = null; if (v.driver && v.driver.storyDriver) v.driver = null; } }
    for (const id in npcs) { const n = npcs[id]; n.mark = { x: n.pos.x, z: n.pos.z, heading: n.heading }; }
    setTimeout(() => {
      for (const t of thugs) if (G.peds.list.includes(t)) G.peds.remove(t);
      for (const id in npcs) { const n = npcs[id]; if (G.peds.list.includes(n)) G.peds.remove(n); }
    }, 25000);
  }

  failChapter(reason) {
    if (!this.ch || this.fail) return;
    this.fail = { t: 0, reason };
    this.endCut();
    G.hud.big('임무 실패', reason, 'dead', 3.5);
    G.hud.setMission(`<b>임무 실패</b> · ${reason} — <span class="kc">R</span> 다시 시도`);
    G.hud.objective = null;
    if (this.stepMarker) { this.stepMarker.dispose(); this.stepMarker = null; }
    if (this.cpMarker) { this.cpMarker.dispose(); this.cpMarker = null; }
  }

  nextStep() {
    this.si++;
    if (this.stepMarker) { this.stepMarker.dispose(); this.stepMarker = null; }
    const def = this.ch.steps[this.si];
    if (!def) { this.complete(); return; }
    this.step = { def, t: 0 };
    this.startStep(this.step);
  }

  // ---------- helpers ----------
  playerXZ() { const P = G.player; return P.vehicle ? [P.vehicle.x, P.vehicle.z, P.vehicle.y] : [P.pos.x, P.pos.z, P.pos.y]; }
  mission(text) { G.hud.setMission(`<b>제${this.ch.id}장 · ${this.ch.title}</b> · ${text}`); }
  setMarker(x, z, r = 4, color = GOLD) { if (this.stepMarker) this.stepMarker.dispose(); this.stepMarker = new Marker(this.scene, x, z, color, r, 6); G.hud.objective = { x, z, color }; }
  say(who, en, ko) {
    const voice = VOICES[who] || VOICES.thug;
    const dur = Math.max(2.2, en.length * 0.066);
    if (G.speech) G.speech.say('story', voice, { line: { en, ko }, priority: 3, cooldown: 1 });
    G.hud.subtitle(voice.label, ko, en, dur + 0.5);
    const npc = this.npcs[who] || this.thugs.find((t) => t.storyId === who);
    if (npc && npc.human && npc.human.talk) npc.human.talk(Math.min(dur, 5));
    return dur;
  }
  startCut(cam) {
    G.cutscene = true;
    G.cutCam = { pos: cam.pos, look: cam.look, inited: false };
    this.letterbox(true);
    const P = G.player;
    if (P.vehicle) { const v = P.vehicle; v.inThrottle = 0; v.inBrake = 1; }
  }
  endCut() {
    if (!G.cutscene) return;
    G.cutscene = false; G.cutCam = null;
    this.letterbox(false);
    if (G.cam && G.player) G.cam.yaw = (G.player.vehicle ? G.player.vehicle.heading : G.player.heading) + Math.PI;
  }
  spawnThug(o, group, hostile, aggro) {
    const t = new Thug({ ...o, group, hostile, aggro: o.aggro || aggro, heading: o.h || 0, calm: o.calm || this.calmGroup });
    const y = o.y !== undefined ? o.y : groundHeight(o.x, o.z);
    t.pos.set(o.x, y, o.z);
    t.heading = o.h || 0;
    if (o.id) t.storyId = o.id;
    G.peds.add(t);
    this.thugs.push(t);
    return t;
  }
  hitNPC(npc, dmg) {
    if (!npc || npc.dead) return;
    npc.health -= dmg;
    npc.hurtT = 0.35;
    if (G.fx && Math.random() < 0.5) G.fx.blood(npc.pos.x, npc.pos.y + 1.2, npc.pos.z, 0, 0.2, 0, 0.4);
    if (npc.health <= 0) npc.die(null);
  }
  makeItem(x, z, y, kind) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: kind === 'bag' ? 0x2b2f26 : 0x5a3a22, emissive: kind === 'bag' ? 0x3cff7a : 0xffb000, emissiveIntensity: 0.35, roughness: 0.6 });
    if (kind === 'bag') { const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.34), mat); g.add(b); const h = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 12, Math.PI), mat); h.position.y = 0.18; g.add(h); }
    else { const b = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.14), mat); g.add(b); const h = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.05), mat); h.position.y = 0.24; g.add(h); }
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ color: kind === 'bag' ? 0x3cff7a : 0xffb000, transparent: true, opacity: 0.16, depthWrite: false }));
    g.add(glow);
    g.position.set(x, y + 0.75, z);
    this.scene.add(g);
    const it = { g, x, z, y, kind };
    this.items.push(it);
    return it;
  }
  storyCar(o) {
    const v = G.fleet.spawn(o.type, o.x, o.z, o.h || 0, o.color);
    if (!v) return null;
    v.keep = true; v.persistent = true;
    if (o.flee || o.racer) {
      v.driver = { storyDriver: true, cop: false };
      const e = snapToLane(v.x, v.z, v.heading);
      if (e) {
        const d = new Driver(v, e, 'traffic');
        d.cruise = o.cruise ?? 24; d.aggr = 1; d.siren = true; d.anyTurn = true;
        if (o.flee) { d.panic = 1e9; d.goal = o.goal ? { x: o.goal[0], z: o.goal[1] } : null; }
        v.ai = d;
      }
    }
    return v;
  }

  // ---------- steps ----------
  startStep(S) {
    const d = S.def;
    const P = G.player;
    switch (d.t) {
      case 'talk': S.li = -1; S.wait = 0.4; break;
      case 'cut': this.startCut(d.cam); S.li = -1; S.wait = 0.6; break;
      case 'npc': {
        if (this.npcs[d.id] && G.peds.list.includes(this.npcs[d.id])) G.peds.remove(this.npcs[d.id]);
        const n = new StoryNPC(d.id, d.x, d.z, d.h || 0, d.y !== undefined ? d.y : null);
        G.peds.add(n);
        this.npcs[d.id] = n;
        this.nextStep(); return;
      }
      case 'npcleave': {
        const n = this.npcs[d.id], v = this.cars[d.car];
        if (n && G.peds.list.includes(n)) G.peds.remove(n);
        delete this.npcs[d.id];
        if (v) { v.driver = { storyDriver: true, cop: false }; v.doorTarget = 0; }
        this.nextStep(); return;
      }
      case 'spawncar': {
        this.cars[d.id] = this.storyCar(d);
        this.nextStep(); return;
      }
      case 'getcar': if (P.vehicle && !P.vehicle.isHeli && !P.vehicle.isBoat) { this.nextStep(); return; } this.mission(d.label); break;
      case 'enter': {
        const v = this.cars[d.id];
        if (!v || v.removed) { this.nextStep(); return; }
        this.mission(d.label);
        G.hud.objective = { x: v.x, z: v.z, color: GOLD };
        break;
      }
      case 'stop': this.mission(d.label); break;
      case 'goto': this.mission(d.label); this.setMarker(d.x, d.z, Math.min(d.r, 6)); break;
      case 'thugs': this.calmGroup = !!d.calm; for (const o of d.list) this.spawnThug(o, d.group, d.hostile, d.aggro); this.calmGroup = false; this.nextStep(); return;
      case 'kill': this.mission(d.label); G.hud.objective = null; break;
      case 'alarm': {
        for (const t of this.thugs) if (t.storyGroup === d.group && !t.dead) t.hostile = true;
        S.li = -1; S.wait = 0.2; break;
      }
      case 'vanish': {
        const t = this.thugs.find((x) => x.storyId === d.id) || this.npcs[d.id];
        if (t) {
          if (d.splash && G.fx) { G.fx.splash(d.splash[0], -0.6, d.splash[1], 2); if (G.audio && G.audio.splash) G.audio.splash(d.splash[0], d.splash[1]); }
          if (G.peds.list.includes(t)) G.peds.remove(t);
          const i = this.thugs.indexOf(t); if (i >= 0) this.thugs.splice(i, 1);
        }
        this.nextStep(); return;
      }
      case 'pickup': {
        let x = d.x, z = d.z, y = d.y;
        if (d.at) { const v = this.cars[d.at]; if (v) { const [lx, lz] = v.local(v.halfW + 1.4, 0); x = lx; z = lz; } }
        if (y === undefined) y = groundHeight(x, z);
        S.item = this.makeItem(x, z, y, d.kind);
        this.mission(d.label);
        G.hud.objective = { x, z, color: GOLD };
        break;
      }
      case 'chase': {
        this.mission(d.label);
        S.v = this.cars[d.id];
        break;
      }
      case 'race': {
        S.cp = 0; S.rcp = 0; S.t = -3.2; S.count = 4;
        const v = this.cars[d.rival];
        if (v && v.ai) { v.ai.goal = { x: d.pts[0][0], z: d.pts[0][1] }; v.ai.cruise = 0; v.ai.resnap(); }
        this.setRaceCP(S);
        break;
      }
      case 'photo': S.got = new Set(); S.aimT = 0; this.mission(d.label); G.hud.objective = null; break;
      case 'heat': if (G.police) G.police.setHeat(d.stars); this.nextStep(); return;
      case 'lose': this.mission(d.label); G.hud.objective = null; break;
      case 'defend': S.wave = -1; S.gap = 2; this.mission(d.label); break;
      case 'reward': P.addMoney(d.money, true); this.nextStep(); return; // (shown counting up on the mission-complete screen)
      case 'ending': this.ending(S); break;
      default: this.nextStep(); return;
    }
  }

  setRaceCP(S) {
    const pts = S.def.pts;
    const [x, z] = pts[S.cp];
    if (this.cpMarker) this.cpMarker.dispose();
    this.cpMarker = new Marker(this.scene, x, z, S.cp === pts.length - 1 ? '#ff8fab' : GOLD, 7, 9);
    G.hud.objective = { x, z, color: GOLD };
  }

  updateStep(S, dt) {
    const d = S.def;
    const P = G.player;
    const [px, pz, py] = this.playerXZ();
    S.t += dt;
    switch (d.t) {
      case 'talk': case 'cut': case 'alarm': {
        const lines = d.lines || [];
        S.wait -= dt;
        const skip = d.t === 'cut' && S.li >= 0 && (G.input.hit('Space') || G.input.hit('Enter'));
        if (S.wait <= 0 || skip) {
          S.li++;
          if (S.li >= lines.length) { if (d.t === 'cut') this.endCut(); this.nextStep(); return; }
          const [who, en, ko] = lines[S.li];
          S.wait = this.say(who, en, ko) + 0.35;
        }
        break;
      }
      case 'getcar': if (P.vehicle && !P.vehicle.isHeli && !P.vehicle.isBoat) this.nextStep(); break;
      case 'enter': {
        const v = this.cars[d.id];
        if (!v || v.removed || v.destroyed) { this.failChapter('차가 부서졌습니다'); return; }
        G.hud.objective = { x: v.x, z: v.z, color: GOLD };
        if (P.vehicle === v) this.nextStep();
        break;
      }
      case 'stop': if (!P.vehicle || P.vehicle.speed < 1.5) this.nextStep(); break;
      case 'goto': {
        if (d.car && !P.vehicle) { this.mission('차를 타세요'); }
        else this.mission(d.label);
        const dy = d.y !== undefined ? Math.abs(py - d.y) : 0;
        const ok = Math.hypot(px - d.x, pz - d.z) < d.r && dy < 3 && (!d.foot || !P.vehicle) && (!d.car || P.vehicle);
        if (d.foot && P.vehicle && Math.hypot(px - d.x, pz - d.z) < d.r + 8) this.mission('차에서 내리세요 (<span class="kc">F</span>)');
        if (d.downTo && Math.abs(py - DECK) > 20) { this.nextStep(); return; }
        if (d.bridge && py > SHIP.deck + 10) { this.nextStep(); return; }
        if (ok && !d.downTo && !d.bridge) this.nextStep();
        break;
      }
      case 'kill': {
        const left = this.thugs.filter((t) => t.storyGroup === d.group && !t.dead && t.health < 9999);
        for (const t of left) if (!t.hostile && S.t > 1) t.hostile = true;
        const boss = d.boss ? this.thugs.find((t) => t.storyId === d.boss) : null;
        if (boss && !boss.dead) this.mission(`${d.label} · 체력 ${Math.max(0, Math.round((boss.health / boss.maxHealth) * 100))}%`);
        else this.mission(`${d.label} · 남은 적 ${left.length}`);
        if (!left.length) this.nextStep();
        break;
      }
      case 'pickup': {
        const it = S.item;
        if (it) {
          it.g.rotation.y += dt * 2.2;
          it.g.position.y = it.y + 0.75 + Math.sin(this.t * 3) * 0.1;
          if (Math.hypot(px - it.x, pz - it.z) < (P.vehicle ? 3.2 : 1.6) && Math.abs(py - it.y) < 2.5) {
            this.scene.remove(it.g);
            this.items.splice(this.items.indexOf(it), 1);
            if (G.audio && G.audio.pickup) G.audio.pickup();
            this.nextStep();
          }
        }
        break;
      }
      case 'chase': {
        const v = S.v;
        if (!v || v.removed) { this.failChapter('차를 놓쳤습니다'); return; }
        const hp = v.health / v.maxHealth;
        const dist = Math.hypot(v.x - px, v.z - pz);
        G.hud.objective = { x: v.x, z: v.z, color: '#ff4a4a' };
        this.mission(`${d.label} · 차량 내구도 ${Math.max(0, Math.round(hp * 100))}% · 거리 ${Math.round(dist)}m`);
        // keep it running away from the player
        if (v.ai && v.ai.goal && S.t % 2 < dt) {
          const ax = v.x - px, az = v.z - pz, al = Math.hypot(ax, az) || 1;
          v.ai.goal = { x: clamp(v.x + (ax / al) * 400, -650, 650), z: clamp(v.z + (az / al) * 400, -650, 650) };
        }
        if (dist > d.lose) { this.failChapter('차를 놓쳤습니다'); return; }
        const stopped = hp <= d.stopAt || v.destroyed || !v.driver || (v.driver && v.driver === 'player');
        if (stopped) {
          // the crew bails out and fights
          if (v.ai) v.ai = null;
          if (v.driver && v.driver.storyDriver) v.driver = null;
          v.inThrottle = 0; v.inBrake = 1; v.parkBrake = true;
          (d.bail || []).forEach(([look, gun], k) => {
            const [bx, bz] = v.local(k ? -v.halfW - 1.2 : v.halfW + 1.2, 0.4 - k * 0.8);
            const t = this.spawnThug({ look, gun, x: bx, z: bz, h: v.heading }, 'bail', true, 40);
            t.say('stareFight', { priority: 3, range: 60, cooldown: 1 });
          });
          G.hud.big('차가 멈췄다!', '놈들이 내린다', '', 2.2);
          this.nextStep();
        }
        break;
      }
      case 'race': this.updateRace(S, dt, px, pz); break;
      case 'photo': {
        if (S.flash > 0) S.flash -= dt;
        const targets = d.targets.map((id) => this.thugs.find((t) => t.storyId === id)).filter((t) => t && !t.dead);
        let aimed = null;
        if (P.aiming && G.cam && G.cam.aimDir) {
          G.cam.aimDir(_aim);
          const cp = G.camera.position;
          for (const t of targets) {
            if (S.got.has(t.storyId)) continue;
            _v.set(t.pos.x - cp.x, t.pos.y + 1.55 - cp.y, t.pos.z - cp.z);
            const dist = _v.length();
            if (dist > 42) continue;
            if (_v.normalize().dot(_aim) > 0.986) { aimed = t; break; }
          }
        }
        if (aimed) S.aimT += dt; else S.aimT = Math.max(0, S.aimT - dt * 2);
        const need = 1.6;
        this.mission(`${d.label} · ${S.got.size}/${d.targets.length}${aimed ? ` · 초점 맞추는 중 ${Math.round(Math.min(1, S.aimT / need) * 100)}%` : ''}`);
        if (aimed && S.aimT >= need) {
          S.got.add(aimed.storyId); S.aimT = 0;
          if (G.audio && G.audio.click) G.audio.click();
          if (G.hud.flashWhite) G.hud.flashWhite(); else { G.hud.fade(true); setTimeout(() => G.hud.fade(false), 60); }
          G.hud.toast(`사진 저장됨 <b>${S.got.size}/${d.targets.length}</b>`, 2.5);
        }
        if (S.got.size >= d.targets.length) this.nextStep();
        // getting too close or shooting blows the cover
        for (const t of this.thugs) if (t.hostile && t.storyGroup === 'deck' && S.got.size < d.targets.length) { this.nextStep(); return; }
        break;
      }
      case 'lose': {
        const h = G.police ? G.police.heat : 0;
        this.mission(`${d.label} · 현재 별 ${h}개`);
        if (h <= 0 && S.t > 1) this.nextStep();
        break;
      }
      case 'defend': {
        const npc = this.npcs[d.npc];
        if (!npc || npc.dead) { this.failChapter('엘리가 쓰러졌습니다'); return; }
        const alive = this.thugs.filter((t) => t.storyGroup === 'wave' && !t.dead);
        // enemies close to the old man hurt him even without a clean shot
        for (const t of alive) if (Math.hypot(t.pos.x - npc.pos.x, t.pos.z - npc.pos.z) < 7 && t.hostile) this.hitNPC(npc, 6 * dt);
        const hp = Math.max(0, Math.round((npc.health / npc.maxHealth) * 100));
        this.mission(`${d.label} · 엘리 체력 ${hp}% · 공격 ${Math.max(1, S.wave + 1)}/${d.waves.length} · 남은 적 ${alive.length}`);
        if (!alive.length) {
          S.gap -= dt;
          if (S.gap <= 0) {
            S.wave++;
            if (S.wave >= d.waves.length) { this.nextStep(); return; }
            for (const o of d.waves[S.wave]) {
              const t = this.spawnThug({ ...o, h: Math.atan2(npc.pos.x - o.x, npc.pos.z - o.z) }, 'wave', true, 60);
              if (o.victim) t.victim = npc;
            }
            G.hud.big(`공격 ${S.wave + 1}/${d.waves.length}`, '놈들이 온다', '', 2);
            S.gap = 4;
          }
        }
        break;
      }
      case 'ending': this.updateEnding(S, dt); break;
    }
  }

  updateRace(S, dt, px, pz) {
    const d = S.def, P = G.player;
    const v = P.vehicle, rv = this.cars[d.rival];
    if (!rv || rv.removed) { this.failChapter('디에고가 사라졌습니다'); return; }
    if (S.t < 0) {
      const n = Math.ceil(-S.t);
      if (n !== S.count) { S.count = n; G.hud.big('레이스', String(n), '', 0.9); if (G.audio && G.audio.click) G.audio.click(); }
      if (v) { v.inThrottle = Math.min(v.inThrottle, 0); v.vx *= 0.9; v.vz *= 0.9; }
      if (rv.ai) rv.ai.cruise = 0;
      this.mission(`${d.label} · 출발 대기`);
      return;
    }
    if (S.count !== 0) { S.count = 0; G.hud.big('출발!', '', '', 0.8); }
    if (!v) { this.failChapter('차에서 내렸습니다'); return; }
    // rival AI: rubber band around the player. Once it is on the street leading into its next checkpoint it already
    // aims at the one after, so the turn at that junction is planned (and braked for) ~70 m ahead. Re-planning only
    // 38 m before the corner at ~25 m/s made it overshoot into the far-corner buildings and wreck itself.
    const pts = d.pts;
    if (rv.ai) {
      const [gx, gz] = pts[Math.min(S.rcp, pts.length - 1)];
      const dT = Math.hypot(gx - rv.x, gz - rv.z);
      const aim = dT < 85 && S.rcp + 1 < pts.length ? pts[S.rcp + 1] : [gx, gz];
      if (!rv.ai.goal || rv.ai.goal.x !== aim[0] || rv.ai.goal.z !== aim[1]) { rv.ai.goal = { x: aim[0], z: aim[1] }; rv.ai.resnap(); }
      const lead = (S.rcp - S.cp) * 100 + (Math.hypot(pts[S.cp][0] - px, pts[S.cp][1] - pz) - dT);
      rv.ai.cruise = clamp(27 - lead * 0.035, 17, 34);
      rv.ai.panic = 0; rv.ai.siren = true;
      const last = S.rcp === pts.length - 1;
      if (dT < (last ? 12 : 20)) {
        S.rcp++;
        if (S.rcp >= pts.length) { this.failChapter('디에고가 먼저 들어왔습니다'); return; }
      }
    }
    const [cx, cz] = pts[S.cp];
    if (Math.hypot(cx - px, cz - pz) < 9) {
      if (G.audio && G.audio.pickup) G.audio.pickup();
      S.cp++;
      if (S.cp >= pts.length) {
        if (this.cpMarker) { this.cpMarker.dispose(); this.cpMarker = null; }
        if (rv.ai) { rv.ai.cruise = 8; rv.ai.panic = 0; }
        G.hud.big('승리!', '디에고를 이겼다', 'story', 3);
        this.nextStep();
        return;
      }
      this.setRaceCP(S);
    }
    const pos = S.cp > S.rcp || (S.cp === S.rcp && Math.hypot(cx - px, cz - pz) < Math.hypot(pts[S.rcp][0] - rv.x, pts[S.rcp][1] - rv.z)) ? 1 : 2;
    this.mission(`${d.label} · 체크포인트 ${S.cp}/${pts.length} · <b>${pos}위</b>`);
  }

  ending(S) {
    S.phase = 0; S.wait = 1.2;
    G.hud.fade(true);
    setTimeout(() => {
      const P = G.player;
      if (P.vehicle) P.exitVehicle(true);
      P.pos.set(-736, groundHeight(-736, -60), -60); P.vel.set(0, 0, 0); P.heading = -Math.PI / 2;
      if (G.police) G.police.clear();
      if (G.atmos) G.atmos.setHour(6.2);
      const n = new StoryNPC('maya', -737.5, -58.2, -Math.PI / 2);
      G.peds.add(n); this.npcs.maya = n;
      this.startCut({ pos: [-728, 2.2, -64], look: [-745, 1.6, -58] });
      G.hud.fade(false);
      S.lines = [
        ['maya', 'Han was pulled out of the water by the coast guard. The ledger is on every news channel.', '한 형사는 해안경비대가 바다에서 건져냈어. 장부는 모든 뉴스에 나오고 있고.'],
        ['maya', 'Crane\'s empire is finished. The port belongs to the city again.', '크레인 제국은 끝났어. 항구는 다시 도시 거야.'],
        ['ray', 'And me?', '그럼 난?'],
        ['maya', 'You? Your name is clear. You are just a guy with a fast car and a whole island to drive around.', '너? 누명은 벗었어. 이제 넌 그냥 빠른 차 한 대랑 달릴 섬 하나를 가진 남자야.'],
        ['ray', 'Sounds like a good life.', '나쁘지 않은 인생이네.'],
      ];
      S.li = -1; S.phase = 1; S.wait = 0.8;
    }, 700);
  }
  updateEnding(S, dt) {
    if (S.phase !== 1) return;
    S.wait -= dt;
    if (S.wait <= 0 || (S.li >= 0 && (G.input.hit('Space') || G.input.hit('Enter')))) {
      S.li++;
      if (S.li >= S.lines.length) {
        S.phase = 2;
        this.endCut();
        G.hud.big('THE END', '솔라라 베이: 마지막 화물 — 이제 섬 전체가 당신의 것', 'story', 7);
        if (G.audio && G.audio.stinger) G.audio.stinger('pass');
        this.nextStep();
        setTimeout(() => G.hud.toast('스토리를 모두 마쳤어요! 타이틀 화면의 <b>챕터 선택</b>으로 언제든 다시 플레이할 수 있어요.', 8), 5000);
        return;
      }
      const [who, en, ko] = S.lines[S.li];
      S.wait = this.say(who, en, ko) + 0.4;
    }
  }

  // ---------- frame ----------
  update(dt) {
    this.t += G.rawDt;
    const P = G.player;
    if (G.mode !== 'play') return;
    if (this.fail) {
      this.fail.t += G.rawDt;
      if (G.input.hit('KeyR') && !G.uiOpen && !P.dead && P.state !== 'dead' && P.state !== 'busted') { this.fail = null; this.restart(); return; }
      if (this.fail.t > 14) { this.fail = null; this.cleanup(); this.ch = null; G.hud.toast('지도의 <b style="color:#ffb000">금색 표시</b>에서 다시 시작할 수 있어요.', 6); }
      return;
    }
    if (!this.ch) {
      if (this.finished) return;
      const nx = this.next;
      if (!this.startMarker) this.startMarker = new Marker(this.scene, nx.start.x, nx.start.z, GOLD, 4, 8);
      this.startMarker.update(this.t);
      const [px, pz] = this.playerXZ();
      if (Math.hypot(px - nx.start.x, pz - nx.start.z) < 4.2 && !P.dead) {
        if (G.police && G.police.heat > 0) { if (!this.heatWarn || this.t - this.heatWarn > 4) { this.heatWarn = this.t; G.hud.toast('수배 중에는 이야기를 시작할 수 없어요. 경찰을 먼저 따돌리세요.', 3.5); } }
        else this.begin(this.done);
      }
      return;
    }
    if (P.dead || P.state === 'busted') { this.failChapter(P.state === 'busted' ? '체포됐습니다' : '쓰러졌습니다'); return; }
    if (this.startMarker) { this.startMarker.dispose(); this.startMarker = null; }
    if (this.stepMarker) this.stepMarker.update(this.t);
    if (this.cpMarker) this.cpMarker.update(this.t);
    if (this.step) this.updateStep(this.step, dt > 0 ? dt : G.rawDt);
  }

  // ---------- map / radar ----------
  radarBlips(blip, s) {
    if (!this.ch && !this.finished && !this.fail) { const n = this.next; blip(n.start.x, n.start.z, GOLD, 7 * s, 'dot', true); }
    for (const t of this.thugs) if (!t.dead && t.health < 9999) blip(t.pos.x, t.pos.z, t.hostile ? '#ff3b3b' : '#ff9a6b', 3.2 * s, 'dot', false);
    for (const id in this.npcs) { const n = this.npcs[id]; blip(n.pos.x, n.pos.z, '#4fc3ff', 3.6 * s, 'dot', false); }
    if (this.step && this.step.def.t === 'race') { const rv = this.cars[this.step.def.rival]; if (rv) blip(rv.x, rv.z, '#ffd23f', 4 * s, 'dot', false); }
  }
  mapBlips(dot) {
    if (!this.ch && !this.finished) { const n = this.next; dot(n.start.x, n.start.z, GOLD, 9, `스토리 · 제${n.id}장 ${n.title}`); }
  }
}
