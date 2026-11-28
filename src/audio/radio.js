// In-car radio: three procedurally generated stations (synthwave, house, lo-fi) sequenced with the
// Web Audio clock. Patterns vary every few bars so the music never loops exactly. Between songs it runs like a
// station: the song fades, the station jingle plays, then the DJ (or an ad) talks over the start of the next song
// with the music ducked under the voice. The DJ says the station's name when you tune in.
import { G } from '../core/state.js';
import { DJS, ADS, AD_VOICES, djLine, draw } from './radiodj.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const LEVEL = 0.55, UNDER_VOICE = 0.13;

const STATIONS = [
  {
    name: 'SUNWAVE 98.5 — 신스웨이브', bpm: 100, swing: 0,
    prog: [[57, [0, 3, 7, 10]], [53, [0, 4, 7, 11]], [48, [0, 4, 7, 9]], [55, [0, 4, 7, 10]]],
    style: 'synth',
  },
  {
    name: 'PULSE 104.2 — 하우스', bpm: 124, swing: 0,
    prog: [[53, [0, 3, 7, 10]], [49, [0, 4, 7, 11]], [51, [0, 4, 7, 10]], [48, [0, 4, 7, 10]]],
    style: 'house',
  },
  {
    name: 'LO-FI COAST 88.1 — 로파이', bpm: 80, swing: 0.16,
    prog: [[50, [0, 3, 7, 10, 14]], [55, [0, 4, 10, 14, 21]], [48, [0, 4, 7, 11, 14]], [57, [0, 4, 7, 10, 13]]],
    style: 'lofi',
  },
];

export class Radio {
  constructor(ctx, out, noise) {
    this.ctx = ctx;
    this.noise = noise;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 9000;
    this.bus.connect(this.lp); this.lp.connect(out);
    this.station = 0;
    this.on = false;
    this.step = 0;
    this.bar = 0;
    this.nextT = 0;
    this.seed = Math.random() * 1000;
    this.variation();
    // programme: 'song' -> 'outro' (fade) -> 'jingle' -> 'song' with the DJ / an ad over its start
    this.phase = 'song'; this.phaseT0 = 0; this.songT0 = 0; this.songLen = 90; this.trans = 0;
    this.talking = false; this.talkUntil = 0; this.idDue = 0; this.idT = {}; this.lastAd = false;
    this.info = { now: 0, heat: 0, hour: 12, weather: 'clear', saidArmy: false };
  }

  name() { return this.station < 0 ? '라디오 끔' : STATIONS[this.station].name; }
  setOn(on) {
    this.on = on;
    const t = this.ctx.currentTime;
    this.duck(on && this.station >= 0 ? LEVEL : 0, 0.75);
    if (on) {
      this.nextT = t + 0.1; this.step = 0;
      // tuning in lands somewhere in a song; the DJ says the station's name in a moment
      this.phase = 'song'; this.songT0 = t - Math.random() * 40; this.songLen = 70 + Math.random() * 40;
      this.idDue = t + 2.5;
    } else this.hush();
  }
  next() {
    this.hush();
    this.station = this.station >= STATIONS.length - 1 ? -1 : this.station + 1;
    this.step = 0; this.bar = 0; this.variation();
    this.setOn(this.on);
  }
  // music level, eased over about `time` seconds
  duck(level, time) {
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(level, t, Math.max(0.02, time / 3));
  }
  // the radio goes quiet (off / another station): cut the voice off too
  hush() {
    if (this.talking && G.speech) G.speech.stop();
    this.talking = false; this.talkUntil = 0; this.idDue = 0;
    if (this.phase !== 'song') { this.phase = 'song'; this.songT0 = this.ctx.currentTime; }
  }
  // the DJ or an ad on air: the music drops under the voice until it's done
  talk(line, voice, label) {
    if (!G.speech || !line) return false;
    const dur = G.speech.say('radio', { ...voice, label }, { line, priority: 1, cooldown: 1 });
    if (!dur) return false; // someone in the street is talking: the radio waits
    this.talking = true; this.talkUntil = this.ctx.currentTime + dur + 0.4;
    this.duck(UNDER_VOICE, 0.4);
    return true;
  }
  program(now) {
    const si = this.station, dj = DJS[si];
    if (!dj) return;
    if (this.talking && now > this.talkUntil) { this.talking = false; this.duck(LEVEL, 1.0); }
    if (this.phase === 'song') {
      if (this.idDue && now >= this.idDue) {
        this.idDue = 0;
        if (now - (this.idT[si] ?? -1e9) > 75) { this.idT[si] = now; this.talk(draw('id' + si, dj.id), dj.voice, '📻 ' + dj.name); }
      }
      if (now - this.songT0 > this.songLen && !this.talking) { this.phase = 'outro'; this.phaseT0 = now; this.duck(0, 1.4); }
    } else if (this.phase === 'outro') {
      if (now - this.phaseT0 > 1.6) { this.phase = 'jingle'; this.phaseT0 = now; this.newSong(); this.duck(LEVEL, 0.05); this.jingle(si, now + 0.06); }
    } else if (this.phase === 'jingle') {
      if (now - this.phaseT0 > 1.75) {
        this.phase = 'song'; this.songT0 = now; this.songLen = 75 + Math.random() * 35;
        this.nextT = now + 0.05; this.step = 0; this.bar = 0;
        const I = this.info;
        I.now = now; I.heat = G.police ? G.police.heat : 0; I.hour = G.atmos ? G.atmos.hour : 12; I.weather = G.atmos ? G.atmos.weatherId : 'clear';
        if (I.heat < 5) I.saidArmy = false;
        // an ad now and then (never two in a row), otherwise the DJ - who talks about the city first if it's on fire
        const ad = !this.lastAd && I.heat < 3 && Math.random() < 0.35;
        this.lastAd = ad;
        if (ad) this.talk(draw('ads', ADS), AD_VOICES[Math.random() < 0.5 ? 0 : 1], '📻 광고');
        else this.talk(djLine(si, I), dj.voice, '📻 ' + dj.name);
      }
    }
  }
  // each song after a break: new patterns and a new key
  newSong() { this.variation(); this.trans = [0, -2, 2, -3, 3, 5][Math.floor(Math.random() * 6)]; }
  // station jingles: synthwave - rising saw arpeggio and a shimmer; house - three chord stabs into a kick;
  // lo-fi - a soft chime over vinyl crackle
  jingle(si, t) {
    if (si === 0) {
      [57, 64, 69, 76].forEach((m, k) => this.synth(t + k * 0.11, m, 0.5, 'sawtooth', 3000, 0.07, 10, 1, 0.005, 0.3));
      this.synth(t + 0.44, 81, 0.9, 'square', 4000, 0.045, 6, 1, 0.01, 0.5);
      this.noiseHit(t, 'highpass', 6000, 1.0, 0.05); this.kick(t + 0.44, 0.6);
    } else if (si === 1) {
      for (const k of [0, 0.18, 0.36]) for (const iv of [0, 3, 7, 10]) this.synth(t + k, 65 + iv, 0.12, 'sawtooth', 2600, 0.04, 8, 2);
      this.noiseHit(t, 'bandpass', 2500, 0.55, 0.08, 2);
      this.kick(t + 0.54, 1); this.clap(t + 0.54, 0.35); this.hat(t + 0.54, true, 0.1);
    } else {
      [74, 79, 83].forEach((m, k) => this.epiano(t + k * 0.16, m, 0.9, 0.08));
      for (let k = 0; k < 10; k++) this.noiseHit(t + Math.random() * 1.2, 'highpass', 3000, 0.01, 0.07);
    }
  }
  variation() {
    this.arpPat = [0, 1, 2, 3, 2, 1, 0, 2].sort(() => Math.random() - 0.5);
    this.melody = Array.from({ length: 16 }, () => (Math.random() < 0.3 ? Math.floor(Math.random() * 5) : -1));
    this.fill = false;
  }

  update(paused) {
    if (!this.on || this.station < 0 || paused) return;
    const ctx = this.ctx;
    const st = STATIONS[this.station];
    this.program(ctx.currentTime);
    if (this.phase === 'jingle') return; // (the music holds while the jingle plays)
    const spb = 60 / st.bpm / 4; // seconds per 16th
    if (this.nextT < ctx.currentTime - 0.5) this.nextT = ctx.currentTime + 0.05;
    while (this.nextT < ctx.currentTime + 0.15) {
      const swing = this.step % 2 === 1 ? st.swing * spb : 0;
      this.play(st, this.step, this.nextT + swing, spb);
      this.nextT += spb;
      this.step++;
      if (this.step >= 16) {
        this.step = 0; this.bar++;
        if (this.bar % 4 === 0) this.variation();
        this.fill = this.bar % 8 === 7;
      }
    }
  }

  // ---------- instruments ----------
  env(g, t, a, d, peak, sustain = 0, rel = 0.05, dur = 0) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (dur > 0) { g.gain.setTargetAtTime(sustain * peak, t + a, d); g.gain.setTargetAtTime(0.0001, t + dur, rel); }
    else g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  synth(t, midi, dur, type, cutoff, vol, detune = 0, q = 1, a = 0.005, rel = 0.08) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = q;
    const g = ctx.createGain();
    const oscs = detune ? [-detune, detune] : [0];
    for (const dt of oscs) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = mtof(midi); o.detune.value = dt;
      o.connect(f); o.start(t); o.stop(t + dur + rel * 6 + 0.1);
    }
    this.env(g, t, a, dur * 0.4, vol, 0.7, rel, dur);
    f.connect(g); g.connect(this.bus);
  }
  kick(t, vol = 1) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); g.connect(this.bus); o.start(t); o.stop(t + 0.4);
  }
  noiseHit(t, type, freq, dur, vol, q = 1) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.bus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  snare(t, vol = 0.5, dur = 0.18) { this.noiseHit(t, 'bandpass', 1900, dur, vol, 0.8); const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.08); const g = this.ctx.createGain(); g.gain.setValueAtTime(vol * 0.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1); o.connect(g); g.connect(this.bus); o.start(t); o.stop(t + 0.12); }
  hat(t, open = false, vol = 0.12) { this.noiseHit(t, 'highpass', 7500, open ? 0.22 : 0.035, vol, 0.7); }
  clap(t, vol = 0.4) { for (let k = 0; k < 3; k++) this.noiseHit(t + k * 0.011, 'bandpass', 1300, 0.12, vol, 1.2); }
  epiano(t, midi, dur, vol) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    for (const [m, v] of [[1, 1], [2, 0.18], [4, 0.04]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(midi) * m;
      const og = ctx.createGain(); og.gain.value = v;
      o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 0.6);
    }
    const trem = ctx.createOscillator(); trem.frequency.value = 4.5;
    const tg = ctx.createGain(); tg.gain.value = 0.15;
    trem.connect(tg); tg.connect(g.gain); trem.start(t); trem.stop(t + dur + 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setTargetAtTime(0.0001, t + 0.02, dur * 0.45);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    g.connect(f); f.connect(this.bus);
  }

  play(st, s, t, spb) {
    const bar = this.bar % st.prog.length;
    const [root0, chord] = st.prog[bar];
    const root = root0 + (this.trans || 0);
    if (st.style === 'synth') {
      if (s === 0 || s === 8 || (this.fill && s === 14)) this.kick(t, 0.9);
      if (s === 4 || s === 12) this.snare(t, 0.4, 0.28);
      if (s % 2 === 0) this.hat(t, false, 0.07);
      if (this.fill && s >= 12) this.snare(t, 0.22, 0.1);
      // bass: octave 8ths
      if (s % 2 === 0) this.synth(t, root - 12 + (s % 4 === 2 ? 12 : 0), spb * 1.6, 'sawtooth', 500, 0.16, 6, 4);
      // pad
      if (s === 0) for (const iv of chord.slice(0, 3)) this.synth(t, root + 12 + iv, spb * 15, 'sawtooth', 1300, 0.035, 12, 0.7, 0.25, 0.5);
      // arp
      const n = chord[this.arpPat[s % 8] % chord.length];
      this.synth(t, root + 24 + n, spb * 0.8, 'square', 2400, 0.04, 0, 2);
      // lead motif every other bar
      if (this.bar % 2 === 1 && this.melody[s] >= 0) this.synth(t, root + 24 + chord[this.melody[s] % chord.length] + 12, spb * 2.5, 'sawtooth', 3200, 0.035, 8, 1, 0.01, 0.2);
    } else if (st.style === 'house') {
      if (s % 4 === 0) this.kick(t, 1.0);
      if (s === 4 || s === 12) this.clap(t, 0.32);
      if (s % 4 === 2) this.hat(t, true, 0.08);
      this.hat(t, false, s % 2 ? 0.04 : 0.06);
      if (s % 4 === 2) this.synth(t, root - 12, spb * 1.4, 'square', 700, 0.14, 0, 6);
      if (s === 3 || s === 11 || (this.bar % 2 && s === 6)) for (const iv of chord.slice(0, 4)) this.synth(t, root + 12 + iv, spb * 0.9, 'sawtooth', 2200, 0.035, 10, 2);
      if (this.melody[s] >= 0 && this.bar % 4 >= 2) this.synth(t, root + 24 + chord[this.melody[s] % chord.length], spb * 0.7, 'triangle', 4000, 0.05);
    } else {
      // lo-fi
      if (s === 0 || s === 7 || s === 10) this.kick(t, 0.65);
      if (s === 4 || s === 12) this.snare(t, 0.25, 0.22);
      if (s % 2 === 0) this.hat(t, false, 0.05);
      if (s === 0) chord.forEach((iv, k) => this.epiano(t + k * 0.018, root + iv, spb * 7, 0.07));
      if (s === 8 && this.bar % 2) chord.slice(1).forEach((iv, k) => this.epiano(t + k * 0.02, root + iv, spb * 6, 0.05));
      if (s === 0 || s === 10) this.synth(t, root - 12, spb * 5, 'sine', 400, 0.2, 0, 1, 0.01, 0.2);
      if (this.melody[s] >= 0 && this.bar % 2 === 0) {
        const pent = [0, 3, 5, 7, 10];
        this.epiano(t, root + 24 + pent[this.melody[s]], spb * 3, 0.045);
      }
      if (Math.random() < 0.25) this.noiseHit(t + Math.random() * spb, 'highpass', 3000, 0.01, 0.06);
    }
  }
}
