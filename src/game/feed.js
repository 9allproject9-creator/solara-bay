// "솔라라 라이브": the city's social feed on the phone. Citizens post about what happens around them - gunfire,
// explosions, police chases, crashes, videos of the player - and about ordinary life (weather, sunsets, traffic,
// food) every so often. Posts about the player's doings also pop up as a small notification.
import { G } from '../core/state.js';
import { districtName } from '../world/layout.js';
import { pick, randInt } from '../core/math.js';

const HANDLES = ['바다덕후', '솔라라토박이', '야간근무중', '커피중독', '라군러너', '팜트리아래', '네온키드', '택시기사김씨', '서핑하는고양이', '다운타운직장인',
  '노을사냥꾼', '항구사람', '버거러버', '새벽조깅', '마리나요트맨', '코랄비치', '스카이타워뷰', '알바생', '음악하는사람', '드론찍는형'];
const COLORS = ['#ff7448', '#3fd6c3', '#b26bff', '#ffd23f', '#74aaff', '#59c27e', '#ff5f8f', '#8a8f96'];

const T = {
  gunfire: ['{loc}에서 총소리 들렸어요… 다들 조심하세요 😨', '방금 {loc} 쪽 총격전? 경찰 언제 와요', '{loc} 지나가는데 갑자기 탕탕. 심장 떨어지는 줄', '{loc} 근처 계신 분들 실내로 들어가세요!!'],
  explosion: ['{loc}에서 차가 폭발함. 영화 촬영인 줄 알았는데 진짜임', '{loc} 하늘에 검은 연기… 무슨 일이죠?', '방금 {loc}에서 쾅 소리 났는데 창문 흔들림'],
  wanted: ['경찰차 엄청 많이 {loc} 쪽으로 질주 중 🚓🚓🚓', '{loc} 위에 경찰 헬기 떴다. 누가 큰일 낸 듯', '오늘 솔라라 베이 경찰 바쁘네. 속보 대기', '{loc} 도로 통제 중이래요. 돌아가세요'],
  crash: ['{loc}에서 큰 사고. 운전 진짜 험하게 하는 사람 있음', '{loc} 교차로 사고 났어요. 다친 사람 없길', '방금 {loc}에서 차가 날아다님 ㄷㄷ'],
  video: ['방금 {loc}에서 찍은 영상 올림. 이게 실화냐 #솔라라베이', '직관함 ㄷㄷ {loc} #실시간', '{loc} 지금 난리남. 영상 보세요 📹', '폰 들고 찍는 사람 나 말고도 많네 {loc}'],
  clear: ['오늘 하늘 미쳤다 ☀️ 바다 가실 분', '선셋 비치 노을 맛집 인정 🌅', '이런 날은 오픈카 끌고 해안도로지', '{loc} 산책 중. 바람 좋다'],
  rain: ['비 와서 우산 챙겼는데 바람 때문에 소용없음 ☔', '{loc} 길이 반짝반짝. 비 오는 밤 감성', '와이퍼 최대로 해도 앞이 안 보여요', '비 오는 날엔 역시 라면'],
  night: ['{loc} 네온사인 감성 최고', '야간 근무 끝. 솔라라는 밤이 더 예쁨', '새벽 {loc}, 조용해서 좋다', '스카이 타워 야경 보러 갈 사람'],
  day: ['솔라라 대로 또 막혀요. 출근길 지옥', '선셋 다이너 버거 먹고 행복해짐 🍔', '{loc} 카페 신메뉴 맛있음', '마리나에 새 요트 들어왔대', '헬스장 끝나고 단백질 쉐이크 🥤', '오늘도 택시 잡기 전쟁'],
};

export class Feed {
  constructor() {
    this.posts = [];
    this.ambientT = 40;
    this.cool = {};
    this.notifyT = 0;
    this.unread = 0;
  }
  // kind: one of T's keys; x, z: where; about: true when the player caused it (notification)
  post(kind, x, z, about = false) {
    const now = G.time || 0;
    if (this.cool[kind] && now - this.cool[kind] < (about ? 12 : 30)) return;
    this.cool[kind] = now;
    const loc = x !== undefined ? districtName(x, z) : '솔라라 베이';
    const text = pick(T[kind]).replace('{loc}', loc);
    const h = G.atmos ? G.atmos.hour : 12;
    const p = {
      handle: pick(HANDLES) + (Math.random() < 0.5 ? randInt(1, 99) : ''),
      color: pick(COLORS),
      text,
      time: `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`,
      likes: randInt(3, about ? 2400 : 300),
      hot: about,
    };
    this.posts.unshift(p);
    if (this.posts.length > 40) this.posts.length = 40;
    this.unread++;
    if (about && G.hud && now > this.notifyT && G.mode === 'play' && !G.photoMode) {
      this.notifyT = now + 25;
      G.hud.toast(`📱 <b>@${p.handle}</b> ${p.text}`, 4.5);
    }
  }
  update(dt) {
    this.ambientT -= dt;
    if (this.ambientT > 0) return;
    this.ambientT = 70 + Math.random() * 60;
    const w = G.atmos && G.atmos.w, night = G.atmos ? G.atmos.night > 0.5 : false;
    const P = G.player;
    const kind = w && w.rain > 0.2 ? 'rain' : night ? 'night' : Math.random() < 0.4 ? 'clear' : 'day';
    this.post(kind, P ? P.pos.x + (Math.random() - 0.5) * 400 : undefined, P ? P.pos.z + (Math.random() - 0.5) * 400 : undefined, false);
  }
}
