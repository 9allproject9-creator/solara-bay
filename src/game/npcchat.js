// Talking to people on the street with Claude (the player's own Anthropic API key).
// Walk up to a pedestrian and press G: a chat box opens, the person stops and turns to you, and every answer is
// spoken in English (the game's street voices) with a Korean subtitle, like the rest of the game's speech.
// Each person gets a fixed little life (name, age, job, temper, how they talk) from their id, and they believe
// they are real people living in Solara Bay - tell them they're an AI and they deny it, and get uneasy if you
// keep at it, but never break character.
// The key is typed in by the player and kept only in this browser (localStorage); the browser calls the API
// directly. Inside the Claude artifact the page may not reach other hosts, so the feature stays off there.
import { G } from '../core/state.js';
import { districtName } from '../world/layout.js';

// the official Anthropic SDK, fetched only when someone first talks (kept out of the game file: it is ~1 MB)
const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.17.0/+esm';
let SDK = null;
const loadSdk = async () => { if (!SDK) { const u = SDK_URL; SDK = (await import(u)).default; } return SDK; };
const KEY_STORE = 'solara.anthropicKey', MODEL_STORE = 'solara.npcModel';
// $ per million tokens, input / output
const MODELS = [
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5 (빠르고 저렴)', price: [0.1, 0.5] },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', price: [2, 10] },
  { id: 'claude-opus-5-5', name: 'Opus 5.5 (가장 똑똑함, 비쌈)', price: [4, 20] },
];
const TALK_R = 3.0;          // how close you must be to start a chat
const KEEP_TURNS = 16;       // messages of history kept per person (8 exchanges)
const OK_STATES = new Set(['walk', 'idle', 'wait', 'follow', 'stare', 'sit', 'goto', 'crowd']);
const inArtifact = () => /claudeusercontent\.com$|claude\.ai$/.test(location.hostname);
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* private mode */ } },
};

// ---------------------------------------------------------------- who they are
const NAMES = {
  m: ['Marcus', 'Danny', 'Luis', 'Tyrell', 'Kevin', 'Andre', 'Jake', 'Omar', 'Ray Jr.', 'Hector', 'Phil', 'Dmitri', 'Tommy', 'Samuel', 'Cole', 'Victor', 'Eddie', 'Jun', 'Malik', 'Frank'],
  f: ['Maria', 'Jasmine', 'Tina', 'Rosa', 'Kayla', 'Denise', 'Linda', 'Aaliyah', 'Sofia', 'Brenda', 'Mei', 'Nicole', 'Gloria', 'Ashley', 'Vanessa', 'Carmen', 'Hannah', 'Yuna', 'Paula', 'Dee'],
};
const SURN = ['Alvarez', 'Brooks', 'Chen', 'Diaz', 'Evans', 'Fischer', 'Garcia', 'Hughes', 'Ito', 'Johnson', 'Kim', 'Lopez', 'Moreno', 'Nguyen', 'Ortiz', 'Park', 'Reyes', 'Santos', 'Turner', 'Webb'];
const JOBS = [
  ['barista at a beach cafe', '해변 카페 바리스타'], ['night-shift nurse', '야간 간호사'], ['taxi driver', '택시 기사'],
  ['dock worker at the port', '항구 하역 노동자'], ['real estate agent', '부동산 중개인'], ['line cook at a diner', '식당 주방 요리사'],
  ['college student', '대학생'], ['retired fisherman', '은퇴한 어부'], ['personal trainer', '헬스 트레이너'],
  ['street musician', '거리 음악가'], ['hotel receptionist', '호텔 프런트 직원'], ['bank teller', '은행 창구 직원'],
  ['surf instructor', '서핑 강사'], ['tattoo artist', '타투이스트'], ['food truck owner', '푸드트럭 사장'],
  ['security guard', '경비원'], ['hair stylist', '미용사'], ['delivery rider', '배달 기사'],
  ['small-time hustler who sells fake watches', '짝퉁 시계 파는 건달'], ['office worker in finance', '금융회사 직장인'],
];
const TEMPER = [
  'friendly and chatty', 'grumpy and short-tempered', 'nervous and easily scared', 'sarcastic and witty',
  'cheerful and a little naive', 'suspicious of strangers', 'laid-back and slow-talking', 'proud and a bit of a show-off',
  'tired after a long day', 'gossipy and nosy',
];
const STYLE = [
  'speaks casually with a bit of slang', 'speaks politely and carefully', 'swears mildly when annoyed',
  'talks fast and jumps between topics', 'answers in few words', 'cracks jokes', 'speaks with a thick local accent',
];
// small seeded random so a person stays the same person
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];

export function personaOf(p) {
  if (p.persona) return p.persona;
  const r = rng(p.uid * 7919 + 13);
  const g = p.human.gender === 'f' ? 'f' : 'm';
  const job = pick(r, JOBS);
  p.persona = {
    name: `${pick(r, NAMES[g])} ${pick(r, SURN)}`, gender: g, age: 19 + Math.floor(r() * 50),
    job: job[0], jobKo: job[1], temper: p.tough ? 'tough, not afraid of anyone' : p.timid ? 'nervous and easily scared' : pick(r, TEMPER),
    style: pick(r, STYLE), years: 1 + Math.floor(r() * 30),
  };
  return p.persona;
}

const hourText = (h) => {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
  const part = hh < 5 ? 'late night' : hh < 11 ? 'morning' : hh < 14 ? 'midday' : hh < 18 ? 'afternoon' : hh < 21 ? 'evening' : 'night';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} (${part})`;
};

function systemPrompt(p, per) {
  return `You are ${per.name}, a ${per.age}-year-old ${per.job} in Solara Bay, a sunny coastal city with palm trees, beaches, a busy port and neon nights. You have lived here for ${per.years} years. You are a real human being and this is your real life: you have a home, a past, people you know, bills to pay. Personality: ${per.temper}; you ${per.style}.

A stranger has just walked up to you on the street and started talking. Talk like a real person would in that moment.

How to answer:
- One or two short spoken sentences. No narration, no actions in asterisks, no lists.
- Stay ${per.name} at all times. You know nothing about video games, simulations, AI or chatbots as something you could be; you are a person.
- If the stranger says you are an AI, a game character, an NPC, code or not real: you know you are a real person, so react the way ${per.name} would - confused, amused, annoyed or offended. If they keep insisting over several messages, you may start to feel a little uneasy (a strange gap in your memory, deja vu, the street feeling too familiar), but you shake it off; you never agree, never mention language models or assistants, never step out of the role.
- Do not do tasks a stranger would not get from a person on the street (writing code, essays, homework): brush them off in character.
- If the stranger is threatening, waving a gun or wanted by the police, react to that (fear, anger, wanting to leave). If you want to end the conversation, set "leave" to true.
- Nothing graphic or hateful; keep it like a street scene in a crime-comedy game.

Reply as JSON with:
- "en": exactly what you say out loud, in natural spoken English (this is your voice).
- "ko": the same line as a natural Korean subtitle in casual spoken Korean that fits your personality.
- "mood": one of calm, happy, annoyed, angry, scared, uneasy.
- "leave": true if you walk away now, otherwise false.`;
}

function situation(p) {
  const P = G.player, A = G.atmos, w = P.weapon;
  const heat = (G.police && G.police.heat) || 0;
  const bits = [
    `Time: ${hourText(A ? A.hour : 12)}.`,
    `Weather: ${A ? A.weatherId : 'clear'}.`,
    `Where: ${districtName(p.pos.x, p.pos.z)}.`,
    w && !w.melee ? `The stranger is holding a ${w.id} in plain sight.` : 'The stranger looks unarmed.',
    heat >= 3 ? 'Police sirens everywhere: the stranger looks like the person the police are hunting.' : heat > 0 ? 'You can hear a police siren somewhere nearby.' : '',
    P.health < 35 ? 'The stranger is bleeding and looks hurt.' : '',
  ];
  return bits.filter(Boolean).join(' ');
}

const SCHEMA = {
  type: 'object',
  properties: {
    en: { type: 'string' },
    ko: { type: 'string' },
    mood: { type: 'string', enum: ['calm', 'happy', 'annoyed', 'angry', 'scared', 'uneasy'] },
    leave: { type: 'boolean' },
  },
  required: ['en', 'ko', 'mood', 'leave'],
  additionalProperties: false,
};

// ---------------------------------------------------------------- the chat box
const CSS = `
#npcChat{position:fixed;left:50%;bottom:4.5vh;transform:translateX(-50%);width:min(560px,92vw);z-index:40;
  background:rgba(10,12,18,.86);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.14);border-radius:14px;
  color:#f2f2f2;font:15px/1.5 'IBM Plex Sans KR',system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.5);overflow:hidden}
#npcChat[hidden]{display:none}
body.npc-chatting #subtitle{opacity:0!important}
#npcChat .hd{display:flex;align-items:baseline;gap:10px;padding:12px 16px 8px;border-bottom:1px solid rgba(255,255,255,.08)}
#npcChat .nm{font-weight:700;font-size:17px}#npcChat .jb{opacity:.65;font-size:13px}
#npcChat .x{margin-left:auto;background:none;border:0;color:#aaa;font-size:13px;cursor:pointer}
#npcChat .log{max-height:34vh;overflow-y:auto;padding:10px 16px;display:flex;flex-direction:column;gap:8px}
#npcChat .m{max-width:86%;padding:7px 11px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}
#npcChat .me{align-self:flex-end;background:#2f6fed}
#npcChat .them{align-self:flex-start;background:rgba(255,255,255,.1)}
#npcChat .them small{display:block;opacity:.55;font-size:12px;margin-top:2px}
#npcChat .sys{align-self:center;opacity:.7;font-size:13px;text-align:center}
#npcChat form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08)}
#npcChat input,#npcChat select{flex:1;min-width:0;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);
  border-radius:9px;color:#fff;font:16px 'IBM Plex Sans KR',system-ui,sans-serif;padding:9px 11px}
#npcChat select{flex:none;font-size:13px;padding:6px}
#npcChat option{color:#000}
#npcChat button.go{background:#ffb02e;color:#1a1200;border:0;border-radius:9px;font-weight:700;padding:0 16px;cursor:pointer}
#npcChat button:disabled{opacity:.45;cursor:default}
#npcChat .ft{display:flex;align-items:center;gap:10px;padding:0 14px 10px;font-size:12px;opacity:.7}
#npcChat .ft button{background:none;border:0;color:#ffd07a;cursor:pointer;font-size:12px;padding:0}
#npcChat .help{padding:12px 16px;font-size:13px;opacity:.85}
#npcChat .help a{color:#ffd07a}
`;

export class NpcChat {
  constructor() {
    this.ped = null; this.busy = false; this.abort = null; this.hist = new Map(); this.spent = 0; this.leaveT = 0;
    this.model = store.get(MODEL_STORE) || MODELS[0].id;
    if (!MODELS.some((m) => m.id === this.model)) this.model = MODELS[0].id;
    this.off = inArtifact();
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = document.createElement('div');
    el.id = 'npcChat'; el.hidden = true;
    el.innerHTML = `
      <div class="hd"><span class="nm"></span><span class="jb"></span><button class="x" type="button">닫기 (Esc)</button></div>
      <div class="log" aria-live="polite"></div>
      <form class="say"><input class="txt" maxlength="300" autocomplete="off" placeholder="하고 싶은 말을 입력하세요"><button class="go" type="submit">보내기</button></form>
      <div class="keybox" hidden>
        <div class="help">NPC와 대화하려면 Anthropic API 키가 필요해요. 키는 <b>이 브라우저에만</b> 저장되고, 게임 파일이나 다른 곳으로는 보내지 않아요. 대화할 때마다 키 계정의 API 크레딧이 조금씩 쓰여요.</div>
        <form class="keyf"><input class="key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-..."><button class="go" type="submit">저장</button></form>
      </div>
      <div class="ft"><select class="mdl" aria-label="모델"></select><span class="cost"></span><button class="chg" type="button">API 키 바꾸기</button></div>`;
    document.body.appendChild(el);
    this.el = el;
    this.q = (s) => el.querySelector(s);
    const mdl = this.q('.mdl');
    for (const m of MODELS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; mdl.appendChild(o); }
    mdl.value = this.model;
    mdl.addEventListener('change', () => { this.model = mdl.value; store.set(MODEL_STORE, this.model); });
    this.q('.x').addEventListener('click', () => G.closeUI());
    this.q('.chg').addEventListener('click', () => this.showKeyBox(true));
    this.q('.say').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.q('.keyf').addEventListener('submit', (e) => {
      e.preventDefault();
      const k = this.q('.key').value.trim();
      this.q('.key').value = '';
      store.set(KEY_STORE, k);
      this.client = null;
      this.showKeyBox(false);
      this.note(k ? '키를 저장했어요. 이제 말을 걸어 보세요.' : '키를 지웠어요.');
    });
  }

  get key() { return store.get(KEY_STORE); }

  // the person you could talk to right now (close, in front of you, free)
  target() {
    const P = G.player;
    if (this.off || G.mode !== 'play' || G.uiOpen || G.cutscene || P.state !== 'foot' || P.vehicle || P.isDown || P.dead || !G.peds) return null;
    if (G.story && G.story.ch && G.story.ch.busy) return null;
    // where the camera looks, flattened: the person must be roughly ahead of you on screen
    const fx = G.cam ? -Math.sin(G.cam.yaw) : 0, fz = G.cam ? -Math.cos(G.cam.yaw) : 1;
    let best = null, bd = TALK_R;
    for (const p of G.peds.list) {
      if (p.dead || p.isDown || p.isCop || p.keep || !p.visible || !OK_STATES.has(p.state)) continue;
      const dx = p.pos.x - P.pos.x, dz = p.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d >= bd || d < 0.2) continue;
      if (d > 1.2 && (dx * fx + dz * fz) / d < 0.45) continue;
      best = p; bd = d;
    }
    return best;
  }

  update(dt) {
    if (this.off) return;
    const P = G.player, hud = G.hud;
    if (G.uiOpen === 'chat') {
      const p = this.ped;
      if (!p || p.dead || p.isDown || !G.peds.list.includes(p) || Math.hypot(p.pos.x - P.pos.x, p.pos.z - P.pos.z) > 9) { G.closeUI(); return; }
      if (this.leaveT > 0 && (this.leaveT -= dt) <= 0) G.closeUI();
      return;
    }
    const t = this.target();
    if (t && hud && !hud.missionPrompt && !hud.actionPrompt) hud.actionPrompt = `<span class="kc">G</span> 말 걸기 · ${personaOf(t).name}`;
    if (t && G.input.hit('KeyG')) { this.ped = t; G.openUI('chat'); }
  }

  show() {
    const p = this.ped;
    if (!p) return;
    const per = personaOf(p);
    this.q('.nm').textContent = per.name;
    this.q('.jb').textContent = `${per.age}세 · ${per.jobKo}`;
    this.leaveT = 0;
    p.chatPrev = p.state === 'sit' ? 'sit' : null;
    if (p.state !== 'sit') { p.state = 'chat'; p.pose = null; p.idleStyle = undefined; }
    p.chatting = true;
    const log = this.q('.log');
    log.textContent = '';
    const h = this.hist.get(p.uid) || [];
    for (const m of h) {
      if (m.role === 'user') this.line('me', m.content);
      else { try { const o = JSON.parse(m.content); this.line('them', o.ko, o.en); } catch (e) { /* skip */ } }
    }
    if (!h.length) this.note(`${per.name}에게 말을 걸어 보세요. (한국어로 써도 돼요)`);
    this.el.hidden = false;
    document.body.classList.add('npc-chatting');   // the box shows the lines; the subtitle under it would only peek out
    this.updateCost();
    this.showKeyBox(!this.key);
  }

  hide() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    document.body.classList.remove('npc-chatting');
    if (this.abort) { this.abort.abort(); this.abort = null; }
    this.busy = false;
    const p = this.ped;
    if (p) {
      p.chatting = false;
      if (p.state === 'chat') p.resume();
      if (p.chatScared) { p.chatScared = false; p.flee(G.player.pos.x, G.player.pos.z, 8); }
    }
    this.ped = null;
    if (document.activeElement && this.el.contains(document.activeElement)) document.activeElement.blur();
  }

  showKeyBox(on) {
    this.q('.keybox').hidden = !on;
    this.q('.say').hidden = on;
    setTimeout(() => (on ? this.q('.key') : this.q('.txt')).focus(), 30);
  }

  line(who, text, sub) {
    const d = document.createElement('div');
    d.className = 'm ' + who;
    d.textContent = text;
    if (sub) { const s = document.createElement('small'); s.textContent = sub; d.appendChild(s); }
    const log = this.q('.log');
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }
  note(text) { return this.line('sys', text); }

  updateCost() {
    this.q('.cost').textContent = this.spent > 0 ? `이번 세션 사용액 약 $${this.spent < 0.01 ? this.spent.toFixed(4) : this.spent.toFixed(3)}` : '';
  }

  async send() {
    const p = this.ped, input = this.q('.txt');
    const text = input.value.trim();
    if (!p || !text || this.busy) return;
    if (!this.key) { this.showKeyBox(true); return; }
    input.value = '';
    this.line('me', text);
    const per = personaOf(p);
    const hist = this.hist.get(p.uid) || [];
    const messages = [...hist, { role: 'user', content: `[${situation(p)}]\n${text}` }];
    this.busy = true;
    this.q('.go').disabled = true;
    const wait = this.note('…');
    p.human.talk(0.4, false);
    const ac = new AbortController();
    this.abort = ac;
    let Anthropic = SDK;
    try {
      Anthropic = await loadSdk();
      if (!this.client) this.client = new Anthropic({ apiKey: this.key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 30000 });
      const res = await this.client.messages.create({
        model: this.model,
        max_tokens: 2000,
        system: systemPrompt(p, per),
        messages,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      }, { signal: ac.signal });
      if (this.abort !== ac) return;   // closed meanwhile
      const m = MODELS.find((x) => x.id === this.model) || MODELS[0];
      if (res.usage) this.spent += (res.usage.input_tokens * m.price[0] + res.usage.output_tokens * m.price[1]) / 1e6;
      this.updateCost();
      wait.remove();
      if (res.stop_reason === 'refusal') { this.reply(p, per, { en: "Uh... I'd rather not talk about that.", ko: '어… 그 얘긴 하고 싶지 않은데.', mood: 'uneasy', leave: false }, null, text); return; }
      const block = res.content.find((b) => b.type === 'text');
      let o = null;
      try { o = block ? JSON.parse(block.text) : null; } catch (e) { o = null; }
      if (!o || !o.ko) { this.note('대답을 알아듣지 못했어요. 다시 말해 보세요.'); return; }
      // the game's subtitle box takes HTML: no tags from the model's text
      o.en = String(o.en || '').replace(/[<>]/g, ''); o.ko = String(o.ko).replace(/[<>]/g, '');
      this.reply(p, per, o, block.text, text);
    } catch (err) {
      wait.remove();
      if (ac.signal.aborted) return;
      if (!Anthropic) { this.note('AI 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'); console.warn('[npcChat]', err); return; }
      if (err instanceof Anthropic.AuthenticationError) { this.client = null; this.note('API 키가 맞지 않아요. 키를 다시 확인해 주세요.'); this.showKeyBox(true); }
      else if (err instanceof Anthropic.PermissionDeniedError) this.note('이 키로는 이 모델을 쓸 수 없어요. 아래에서 다른 모델을 골라 보세요.');
      else if (err instanceof Anthropic.NotFoundError) this.note('이 모델을 찾을 수 없어요. 아래에서 다른 모델을 골라 보세요.');
      else if (err instanceof Anthropic.RateLimitError) this.note('요청이 너무 많아요. 잠깐 뒤에 다시 말해 보세요.');
      else if (err instanceof Anthropic.BadRequestError) this.note(`요청이 거절됐어요: ${String(err.message).slice(0, 160)}`);
      else if (err instanceof Anthropic.APIConnectionError) this.note('AI 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
      else if (err instanceof Anthropic.APIError) this.note(`AI 서버 오류(${err.status}). 잠깐 뒤에 다시 해 보세요.`);
      else this.note('대화 중 문제가 생겼어요.');
      console.warn('[npcChat]', err);
    } finally {
      if (this.abort === ac) { this.abort = null; this.busy = false; this.q('.go').disabled = false; if (!this.el.hidden) this.q('.txt').focus(); }
    }
  }

  reply(p, per, o, raw, text) {
    const hist = this.hist.get(p.uid) || [];
    hist.push({ role: 'user', content: text }, { role: 'assistant', content: raw || JSON.stringify(o) });
    while (hist.length > KEEP_TURNS) hist.splice(0, 2);
    this.hist.set(p.uid, hist);
    this.line('them', o.ko, o.en);
    const angry = o.mood === 'angry' || o.mood === 'annoyed';
    const dur = G.speech ? G.speech.say('convo', { ...p.voice, label: per.name }, { x: p.pos.x, z: p.pos.z, line: { en: o.en, ko: o.ko }, cooldown: 0, priority: 3, range: 40 }) : 0;
    p.human.talk(Math.min(dur || 2, 5), angry);
    if (o.leave) {
      p.chatScared = o.mood === 'scared';
      this.note(`${per.name}이(가) 대화를 끝냈어요.`);
      this.leaveT = Math.max(2.2, Math.min(dur || 2.2, 4));
    }
  }
}
