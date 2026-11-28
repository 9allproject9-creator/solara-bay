// Radio talk: a DJ per station (station IDs, chatter, time of day, weather, reactions to what the player is doing
// in the city) and made-up ads between songs. Spoken in English through the speech system, Korean subtitles.
// All names, brands and products here are invented.

const L = (en, ko) => ({ en, ko });

export const DJS = [
  {
    name: '니나 네온', voice: { gender: 'f', pitch: 1.06, rate: 1.0, seed: 0.31, id: 'dj_nina' },
    id: [
      L("You're riding the Sunwave, ninety-eight point five. Neon nights, chrome hearts, all synth, all the time.", '선웨이브 98.5와 함께하고 있어요. 네온빛 밤, 크롬빛 마음, 언제나 신스.'),
      L("Nina Neon here. Roll the windows down, Solara Bay. This one's driving straight into the sunset.", '니나 네온이에요. 솔라라 베이 여러분, 창문 내리세요. 이번 곡은 노을 속으로 곧장 달려갑니다.'),
      L('Ninety-eight point five, Sunwave. Where the eighties never ended and the palm trees never sleep.', '98.5 선웨이브. 80년대가 끝나지 않고 야자수가 잠들지 않는 곳.'),
    ],
    chat: [
      L("Somebody just called in to say they love you. It wasn't about you. But still. Here's another track.", '방금 어떤 분이 사랑한다고 전화하셨어요. 당신 얘긴 아니었지만요. 아무튼, 다음 곡 갑니다.'),
      L("If you're stuck in traffic on the coast road, close your eyes. No, wait. Don't do that.", '해안도로에서 막히고 계신 분, 눈을 감아 보세요. 아, 아니요. 그러지 마세요.'),
      L('That synth line? Pure liquid moonlight. I need a minute.', '방금 그 신스 라인 들으셨어요? 녹아내린 달빛 그 자체. 잠깐 숨 좀 고를게요.'),
      L('Fun fact: every song on this station was written in a convertible. Probably.', '재미있는 사실: 이 방송국의 모든 곡은 오픈카 안에서 만들어졌대요. 아마도요.'),
    ],
    morning: [L("Good morning, Solara Bay. The sun's up, the coffee's hot, and the synths are warming up.", '좋은 아침이에요, 솔라라 베이. 해는 떴고 커피는 뜨겁고 신스도 예열 중이에요.')],
    day: [L('Afternoon sun, hot asphalt, cold drinks. Perfect weather for doing absolutely nothing.', '오후 햇살, 뜨거운 아스팔트, 시원한 음료. 아무것도 안 하기 딱 좋은 날씨네요.')],
    evening: [L("Golden hour on the Sunwave. If you're not watching the sunset right now, what are you even doing?", '선웨이브의 골든아워예요. 지금 노을 안 보고 계시면 대체 뭐 하시는 거예요?')],
    night: [L("It's late, the city's glowing, and you're still driving. I respect that. Here's a slow one.", '늦은 밤, 도시는 빛나고 당신은 아직 달리는 중. 존중해요. 느린 곡 하나 틀어 드릴게요.')],
    rain: [L('Rain on the windshield, neon on the road. Drive safe, dreamers.', '앞유리엔 빗방울, 도로엔 네온. 몽상가 여러분, 안전 운전하세요.')],
    fog: [L('Fog rolling in off the bay. Very mysterious. Very eighties. Very hard to see. Slow down.', '만에서 안개가 밀려와요. 아주 신비롭고, 아주 80년대 같고, 아주 안 보이네요. 천천히 가세요.')],
    chase: [L('Breaking news, apparently: a police chase is tearing through the city. Whoever you are, I hope your getaway song is good.', '속보래요. 지금 도심에서 경찰 추격전이 벌어지고 있대요. 누군지 몰라도 도주 음악은 좋은 걸로 고르셨길.')],
  },
  {
    name: '맥스 볼트', voice: { gender: 'm', pitch: 1.0, rate: 1.1, seed: 0.62, id: 'dj_max' },
    id: [
      L('Pulse, one oh four point two! Max Volt on the decks. Your bass, your city, your bad decisions!', '펄스 104.2! 맥스 볼트가 디제잉 중! 여러분의 베이스, 여러분의 도시, 여러분의 나쁜 선택!'),
      L("If your speakers aren't rattling, you're doing it wrong. Pulse, one oh four point two!", '스피커가 안 떨리면 잘못 듣고 계신 거예요. 펄스 104.2!'),
      L('Max Volt. No sleep, no brakes. Turn it up, Solara Bay!', '맥스 볼트, 잠도 없고 브레이크도 없다. 볼륨 올려, 솔라라 베이!'),
    ],
    chat: [
      L('Shout out to the guy dancing at the red light on the beach road. Green means go, buddy.', '해변도로 빨간불에서 춤추던 형님께 인사드립니다. 초록불은 출발이에요, 형님.'),
      L("My doctor says my heart beats at one hundred twenty four BPM. I said, doc, that's a house tempo.", '의사가 제 심장이 분당 124번 뛴대요. 그래서 말했죠. 선생님, 그건 하우스 템포예요.'),
      L('This next drop is so big it needs its own zip code.', '다음 드롭은 너무 커서 우편번호가 따로 필요해요.'),
      L('Caller on line two wants a slow song. Line two has been disconnected.', '2번 회선 청취자분이 느린 노래를 원하시네요. 2번 회선 연결 끊겼습니다.'),
    ],
    morning: [L('Morning, party people! Or should I say, people who never went to bed. Respect.', '좋은 아침, 파티 피플! 아니, 아직 안 주무신 분들이라고 해야 하나? 리스펙.')],
    day: [L("Broad daylight and we're still raving. Sunglasses on, volume up.", '대낮인데도 우린 아직 달린다. 선글라스 쓰고 볼륨 업.')],
    evening: [L("Sun's going down, the clubs are opening up. Let's get this night started!", '해가 지고 클럽 문이 열린다. 오늘 밤 시작해 봅시다!')],
    night: [L("Peak time, Solara Bay! If you're driving home, keep it under the speed limit. Mostly.", '피크 타임이에요, 솔라라 베이! 집에 가시는 분들은 제한속도 지키세요. 웬만하면요.')],
    rain: [L("It's raining outside. In here? It's raining bass.", '밖엔 비가 와요. 여기 안엔? 베이스가 쏟아져요.')],
    fog: [L("Can't see the road? Me neither. I thought it was the fog machine. It's real fog. Drive slow!", '도로가 안 보이세요? 저도요. 포그 머신인 줄 알았는데 진짜 안개네요. 천천히 가세요!')],
    chase: [L("Yo, my phone is blowing up! Sirens all over town right now! Somebody's having a wild night!", '와, 제 폰 난리 났어요! 지금 시내 곳곳에 사이렌이! 누군가 아주 화끈한 밤을 보내는 중!')],
  },
  {
    name: '솔', voice: { gender: 'm', pitch: 0.92, rate: 0.94, seed: 0.13, id: 'dj_sol' },
    id: [
      L('Lo-fi Coast, eighty eight point one. Beats to drive to, study to, or stare at the ocean to.', '로파이 코스트 88.1. 운전할 때, 공부할 때, 바다 멍 때릴 때 듣는 비트.'),
      L("Hey. It's Sol. Breathe in. Breathe out. Okay, you can keep driving now.", '안녕하세요, 솔이에요. 숨 들이쉬고… 내쉬고. 네, 이제 계속 운전하셔도 돼요.'),
      L('Eighty eight point one. Low beats, low stress, low tide.', '88.1. 낮은 비트, 낮은 스트레스, 썰물.'),
    ],
    chat: [
      L("I made tea for this segment. It got cold. That's okay. Everything's okay.", '이 코너 하려고 차를 끓였는데 다 식었어요. 괜찮아요. 다 괜찮아요.'),
      L('A listener asked how to relax. Step one: stop honking.', '어떤 청취자분이 어떻게 하면 마음이 편해지냐고 물으셨어요. 첫 번째, 경적을 그만 누르세요.'),
      L("That beat was recorded in a laundromat at three in the morning. You can hear the dryer. It's beautiful.", '방금 비트는 새벽 세 시 빨래방에서 녹음했대요. 건조기 소리 들리시죠? 아름다워요.'),
      L('No news today. Just waves. Waves are the news.', '오늘은 뉴스 없어요. 파도만 있어요. 파도가 곧 뉴스예요.'),
    ],
    morning: [L('Early light on the water. Take it slow this morning.', '물 위로 이른 햇살. 오늘 아침은 천천히 가요.')],
    day: [L('Midday. Somewhere a cat is napping in the sun. Be more like that cat.', '한낮이에요. 어딘가에서 고양이가 햇볕 쬐며 낮잠 자고 있겠죠. 그 고양이처럼 살아요.')],
    evening: [L("The sky's turning orange. Good time to call someone you miss.", '하늘이 주황빛으로 물들어요. 보고 싶은 사람한테 전화하기 좋은 시간이에요.')],
    night: [L('Late night on the coast. Streetlights, slow beats, quiet thoughts.', '해안의 깊은 밤. 가로등, 느린 비트, 조용한 생각들.')],
    rain: [L("Rain is the best lo-fi track there is. I'm just adding drums.", '빗소리가 세상에서 제일 좋은 로파이예요. 저는 드럼만 얹을 뿐.')],
    fog: [L('Fog on the coast. Everything soft around the edges. Like this beat.', '해안에 안개가 꼈어요. 모든 게 가장자리부터 부드러워요. 이 비트처럼요.')],
    chase: [L("I'm hearing a lot of sirens out there. If that's you, maybe take a deep breath. And a left turn.", '밖에서 사이렌이 많이 들리네요. 혹시 그게 당신이라면… 숨 한 번 크게 쉬고, 좌회전하세요.')],
  },
];

// heard on every station when the city is at war with the player
export const ARMY = L('This just in: the army has been called into Solara Bay. The army. On a Tuesday.', '방금 들어온 소식입니다. 솔라라 베이에 군대가 투입됐습니다. 군대가요. 평범한 화요일에.');

export const ADS = [
  L("Moonbite Burgers. Our patties are ninety percent beef and ten percent mystery. Moonbite. Don't ask, just bite.", '문바이트 버거. 패티는 소고기 90%, 미스터리 10%. 문바이트: 묻지 말고 깨무세요.'),
  L('Feeling tired? Try Zapp energy drink. Twice the caffeine, half the legal approval. Zapp! Sleep is for quitters.', '피곤하세요? 잽 에너지 드링크! 카페인은 두 배, 허가는 절반. 잽! 잠은 포기한 사람들이나 자는 거예요.'),
  L('Crashed your car again? Bent Fender Insurance covers everything except accidents. Bent Fender. We are technically a company.', '또 차 박으셨어요? 벤트 펜더 보험은 사고만 빼고 다 보장해 드립니다. 벤트 펜더. 저희는 엄연히 회사입니다.'),
  L('The Sky Tower observation deck. See the whole city from the top. Then take the stairs down. The elevator is for staff.', '스카이 타워 전망대. 꼭대기에서 도시 전체를 내려다보세요. 내려올 땐 계단으로, 엘리베이터는 직원 전용입니다.'),
  L("Need a lawyer? Call Barry Sharp. I've never lost a case, because I've never gone to court.", '변호사가 필요하세요? 배리 샤프에게 전화하세요. 저는 재판에서 진 적이 없습니다. 법정에 간 적이 없거든요.'),
  L("Glow Fitness. Get the beach body you deserve, or at least a membership card you'll never use. Open twenty four hours.", '글로우 피트니스. 당신에게 어울리는 해변 몸매를, 아니면 적어도 평생 안 쓸 회원카드를. 24시간 영업.'),
  L("Pacific Pete's used cars. Every car comes with four wheels, guaranteed. Most of them round.", '퍼시픽 피트 중고차. 모든 차에 바퀴 네 개 보장. 대부분 동그랗습니다.'),
  L("CloudNap mattresses. So soft you'll miss your alarm, your job, and possibly a whole decade. CloudNap.", '클라우드냅 매트리스. 너무 푹신해서 알람도, 출근도, 어쩌면 10년도 놓치실 거예요. 클라우드냅.'),
];
export const AD_VOICES = [
  { gender: 'm', pitch: 0.95, rate: 1.06, seed: 0.84, id: 'ad_m', label: '📻 광고' },
  { gender: 'f', pitch: 1.08, rate: 1.04, seed: 0.47, id: 'ad_f', label: '📻 광고' },
];

// shuffle bags so nothing repeats until everything has been heard
const bags = new Map();
export function draw(key, list) {
  let b = bags.get(key);
  if (!b || !b.length) {
    b = list.map((_, i) => i);
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
    bags.set(key, b);
  }
  return list[b.pop()];
}

// what the DJ talks about this break: something happening in the city comes first, then the time of day / the
// weather now and then, otherwise chatter
export function djLine(si, ctx) {
  const d = DJS[si];
  if (ctx.heat >= 5 && !ctx.saidArmy) { ctx.saidArmy = true; return ARMY; }
  if (ctx.heat >= 3 && ctx.now - (ctx.chaseT || -1e9) > 120) { ctx.chaseT = ctx.now; return draw('chase' + si, d.chase); }
  const r = Math.random();
  if ((ctx.weather === 'rain' || ctx.weather === 'storm') && r < 0.4) return draw('rain' + si, d.rain);
  if (ctx.weather === 'fog' && r < 0.4) return draw('fog' + si, d.fog);
  if (r < 0.65) {
    const h = ctx.hour, part = h >= 5 && h < 11 ? 'morning' : h < 17 ? 'day' : h < 20 ? 'evening' : 'night';
    if (Math.random() < 0.55) return draw(part + si, d[part]);
  }
  return draw('chat' + si, d.chat);
}
