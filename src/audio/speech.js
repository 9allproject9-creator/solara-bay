// Voices: English lines through the Web Speech API (per-character voice / pitch / rate), Korean
// subtitles on screen. Falls back to a synthetic mumble when no English voice is available.
import { G } from '../core/state.js';
import { LINES } from '../game/dialogue.js';
import { clamp } from '../core/math.js';

const FEMALE = /female|zira|susan|hazel|samantha|victoria|karen|moira|tessa|fiona|aria|jenny|libby|sonia|michelle|emma|ava|allison|serena|kate|catherine|linda|heather|joanna|salli|kimberly|ivy|nicole|amy|olivia/i;
const MALE = /\bmale\b|david|mark|george|daniel|alex|fred|guy|ryan|james|tom\b|oliver|richard|aaron|arthur|thomas|christopher|eric|sean|brian|joey|justin|matthew|russell/i;

export class Speech {
  constructor() {
    this.ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.male = []; this.female = []; this.any = [];
    this.last = 0;
    this.cool = new Map();
    this.bags = new Map();   // category -> remaining line indices (shuffle bag, no repeats)
    this.lastLine = new Map();
    this.curPr = 0;
    this.speakingUntil = 0;
    if (this.ok) {
      const load = () => this.loadVoices();
      load();
      try { window.speechSynthesis.addEventListener('voiceschanged', load); } catch (e) { window.speechSynthesis.onvoiceschanged = load; }
    }
  }

  loadVoices() {
    let all = [];
    try { all = window.speechSynthesis.getVoices(); } catch (e) { all = []; }
    const score = (v) => (/natural|neural/i.test(v.name) ? 3 : /online/i.test(v.name) ? 2 : /google/i.test(v.name) ? 1 : 0);
    const en = all.filter((v) => /^en([-_]|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a));
    this.score = score;
    this.any = en;
    this.female = en.filter((v) => FEMALE.test(v.name));
    this.male = en.filter((v) => !FEMALE.test(v.name) && MALE.test(v.name));
    if (!this.male.length) this.male = en.filter((v) => !FEMALE.test(v.name));
    if (!this.female.length) this.female = en;
  }

  voiceFor(spk) {
    const list = spk && spk.gender === 'f' ? this.female : this.male;
    let pool = list.length ? list : this.any;
    // only the best quality tier available (natural / online voices sound far less robotic)
    if (pool.length && this.score) { const best = this.score(pool[0]); const top = pool.filter((v) => this.score(v) === best); if (top.length) pool = top; }
    if (!pool.length) return null;
    const seed = spk ? spk.seed || 0 : 0;
    return pool[Math.floor(seed * pool.length) % pool.length];
  }

  // next line from the category's shuffle bag that fits the speaker's gender
  pickLine(cat, gender) {
    const list = LINES[cat];
    let bag = this.bags.get(cat);
    for (let pass = 0; pass < 2; pass++) {
      if (!bag || !bag.length) {
        bag = list.map((_, i) => i);
        for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
        const last = this.lastLine.get(cat);
        if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
        this.bags.set(cat, bag);
      }
      for (let k = bag.length - 1; k >= 0; k--) {
        const ln = list[bag[k]];
        if (!ln.g || ln.g === gender) { this.lastLine.set(cat, bag[k]); bag.splice(k, 1); return ln; }
      }
      bag = null;
    }
    return list[0];
  }

  // cat: dialogue category. spk: {gender, pitch, rate, seed, label, id}.
  // opts: {x, z, range, priority, cooldown, line}. Returns the line duration in seconds (0 = not spoken).
  say(cat, spk = {}, opts = {}) {
    const list = opts.line ? [opts.line] : LINES[cat];
    if (!list || !G.camera) return 0;
    const now = performance.now();
    const pr = opts.priority || 1;
    let d = 0;
    if (opts.x !== undefined) { const c = G.camera.position; d = Math.hypot(opts.x - c.x, opts.z - c.z); }
    if (d > (opts.range || 38)) return 0;
    if (now < this.speakingUntil && pr <= this.curPr) return 0;
    if (now - this.last < 700 && pr < 3) return 0;
    const key = (spk.id || '') + cat;
    if ((this.cool.get(key) || 0) > now) return 0;
    this.cool.set(key, now + (opts.cooldown || 7000));
    const line = opts.line || this.pickLine(cat, spk.gender);
    this.last = now;
    this.curPr = pr;
    const dur = Math.max(1.8, line.en.length * 0.068);
    this.speakingUntil = now + dur * 1000;
    if (G.hud && G.settings.subtitles) G.hud.subtitle(spk.label || '행인', line.ko, line.en, dur + 0.6);
    const vol = clamp(1 - d / (opts.range || 38), 0.2, 1) * G.settings.voice;
    if (this.ok && this.any.length) {
      try {
        const S = window.speechSynthesis;
        if (S.speaking || S.pending) S.cancel();
        const u = new SpeechSynthesisUtterance(line.en);
        const v = this.voiceFor(spk);
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
        u.pitch = clamp(spk.pitch ?? 1, 0.88, 1.12);
        u.rate = clamp(spk.rate ?? 1.02, 0.92, 1.12);
        u.volume = vol;
        S.speak(u);
      } catch (e) { if (G.audio) G.audio.mumble(line.en.length, spk.gender === 'f', vol); }
    } else if (G.audio) G.audio.mumble(line.en.length, spk.gender === 'f', vol);
    return dur;
  }

  stop() { try { if (this.ok) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
}

// random voice profile for a character
export function voiceProfile(gender, label = '행인') {
  const f = gender === 'f';
  return {
    gender: f ? 'f' : 'm',
    pitch: f ? 1.05 + Math.random() * 0.35 : 0.75 + Math.random() * 0.35,
    rate: 0.98 + Math.random() * 0.2,
    seed: Math.random(),
    label,
    id: Math.random().toString(36).slice(2, 8),
  };
}
