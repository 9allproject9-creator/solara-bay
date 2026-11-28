// Phone calls: now and then, when you're free, a contact rings with a job (T answers; let it ring and it's a
// missed call). The jobs app on the phone can also call any of them directly.
import { G } from '../core/state.js';
import { RACES } from './missions.js';

const L = (en, ko) => ({ en, ko });
export const CONTACTS = [
  {
    id: 'maya', name: '마야', job: 'carorder', desc: '차량 수배 · 원하는 차를 차고로',
    voice: { gender: 'f', pitch: 1.05, rate: 1.0, seed: 0.22, id: 'c_maya' },
    offer: [
      L("Hey, it's Maya. A buyer wants a car, no questions asked. I'm sending you what and where.", '나야, 마야. 차 한 대 구하는 손님이 있어. 묻지도 따지지도 않는대. 차종이랑 장소 보낼게.'),
      L('Got a client with expensive taste. Find the car, bring it in clean, and the money is good.', '눈 높은 손님이 하나 있어. 차 구해서 깨끗하게만 가져오면 돈은 넉넉해.'),
    ],
  },
  {
    id: 'han', name: '한', job: 'hit', desc: '표적 처리 · 빚진 놈 손봐 주기',
    voice: { gender: 'm', pitch: 0.86, rate: 0.95, seed: 0.71, id: 'c_han' },
    offer: [
      L('A man owes my friend money and stopped answering his phone. Go remind him. Gently. Mostly.', '내 친구한테 돈 빌리고 연락 끊은 놈이 있어. 가서 상기시켜 줘. 살살. 웬만하면.'),
      L("There's a guy downtown who thinks his debts expire. Show him they don't. He has friends, so be careful.", '시내에 빚이 시효가 있는 줄 아는 놈이 있어. 아니라는 걸 보여 줘. 친구들이 붙어 있으니 조심하고.'),
    ],
  },
  {
    id: 'eli', name: '엘리', job: 'delivery', desc: '급한 배달 · 시간 안에 도착',
    voice: { gender: 'm', pitch: 1.0, rate: 1.06, seed: 0.4, id: 'c_eli' },
    offer: [
      L('Eli here. I have a package that needed to be there five minutes ago. Can you drive?', '엘리야. 5분 전에 도착했어야 할 물건이 있어. 운전할 수 있지?'),
      L("Quick job, good money. Don't open the box. Seriously, don't open the box.", '빨리 끝나고 돈 되는 일이야. 상자는 열지 마. 진짜로, 열지 마.'),
    ],
  },
  {
    id: 'diego', name: '디에고', job: 'race', desc: '레이스 초대 · 출발선으로',
    voice: { gender: 'm', pitch: 1.04, rate: 1.08, seed: 0.55, id: 'c_diego' },
    offer: [
      L("Amigo! Street race tonight. Show up at the start line if you've got the nerve.", '아미고! 오늘 길거리 레이스 있어. 배짱 있으면 출발선으로 와.'),
      L("The boys are saying you got slow. I told them that's crazy. Prove me right.", '애들이 너 느려졌다던데. 내가 말도 안 된다고 했지. 내 말이 맞다는 거 보여 줘.'),
    ],
  },
];

export class Calls {
  constructor() {
    this.next = 120 + Math.random() * 80; // seconds of free time until the first call
    this.ringing = null; this.ringT = 0; this.ringSnd = 0; this.lastId = null;
  }
  // only when nothing else is going on
  free() {
    const P = G.player;
    return G.mode === 'play' && !G.cutscene && !G.uiOpen && !(G.story && G.story.ch) && !(G.missions && G.missions.active) && !(G.hud && G.hud.mc) &&
      P && !P.dead && P.state !== 'busted' && !(G.police && G.police.heat >= 2);
  }
  update(dt) {
    if (this.ringing) {
      this.ringT += dt;
      this.ringSnd -= dt;
      if (this.ringSnd <= 0) { this.ringSnd = 2.4; if (G.audio && G.audio.ring) G.audio.ring(); }
      if (this.ringT > 13 || (!this.free() && G.uiOpen !== 'phone')) this.miss();
      return;
    }
    if (!this.free()) return;
    this.next -= dt;
    if (this.next <= 0) this.ring();
  }
  ring(c = null) {
    if (!c) { const pool = CONTACTS.filter((k) => k.id !== this.lastId); c = pool[Math.floor(Math.random() * pool.length)]; }
    this.ringing = c; this.lastId = c.id; this.ringT = 0; this.ringSnd = 0;
    if (G.hud && G.hud.callCard) G.hud.callCard(c);
  }
  answer() {
    const c = this.ringing;
    if (!c) return false;
    this.ringing = null;
    if (G.hud && G.hud.callCard) G.hud.callCard(null);
    this.talk(c);
    return true;
  }
  miss() {
    const c = this.ringing;
    this.ringing = null;
    if (G.hud && G.hud.callCard) G.hud.callCard(null);
    if (c && G.hud) G.hud.toast(`📞 부재중 전화 · <b>${c.name}</b> — 폰(T) › 일자리에서 다시 걸 수 있어요.`, 5);
    this.next = 100 + Math.random() * 80;
  }
  // the contact explains the job (voice + subtitle), then it starts
  talk(c) {
    const line = c.offer[Math.floor(Math.random() * c.offer.length)];
    let dur = 0;
    if (G.speech) dur = G.speech.say('call', { ...c.voice, label: '📞 ' + c.name }, { line, priority: 3, cooldown: 1 });
    if (!dur && G.hud) G.hud.subtitle('📞 ' + c.name, line.ko, line.en, 4);
    clearTimeout(this.jobTimer);
    this.jobTimer = setTimeout(() => this.startJob(c.job), Math.max(1500, (dur || 3) * 850));
    this.next = 200 + Math.random() * 120;
  }
  startJob(job) {
    const M = G.missions;
    if (!M || M.active || (G.story && G.story.ch) || G.player.dead) return;
    if (job === 'carorder') M.startCarOrder();
    else if (job === 'hit') M.startHit();
    else if (job === 'delivery') M.startDelivery();
    else if (job === 'race') {
      const r = RACES[Math.floor(Math.random() * RACES.length)];
      G.hud.setWaypoint(r.pts[0][0], r.pts[0][1]);
      G.hud.big('레이스 초대', `${r.name} · 지도에 표시한 출발선으로`, '', 3);
    }
  }
  // the jobs app: ring a contact yourself
  call(id) {
    const c = CONTACTS.find((k) => k.id === id);
    if (!c) return;
    if (this.ringing) { this.ringing = null; if (G.hud.callCard) G.hud.callCard(null); }
    if (G.missions && G.missions.active) { G.hud.toast('지금 하는 일부터 끝내세요. (일자리 › 현재 임무 포기)'); return; }
    this.talk(c);
  }
}
