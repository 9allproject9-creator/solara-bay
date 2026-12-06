// Procedural Web Audio: engine synth, tire squeal, wind, city / ocean / rain ambience, positional
// one-shots (guns, explosions, impacts, horns), police sirens, helicopter rotors, plus the radio.
import { G } from '../core/state.js';
import { clamp, lerp, rand } from '../core/math.js';
import { Radio } from './radio.js';
import { buildBank, buildVoices } from './bank.js';
import { SEA_LEVEL, islandDist } from '../world/layout.js';

export class AudioSys {
  constructor() { this.ctx = null; this.ready = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.25;
    this.master.connect(this.comp); this.comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.amb = ctx.createGain(); this.amb.connect(this.sfx);
    this.setVolumes();
    // noise buffers
    const mk = (sec, fn) => { const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate); const d = b.getChannelData(0); fn(d); return b; };
    this.white = mk(2, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk(4, (d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } });
    // reverb
    this.verb = ctx.createConvolver();
    this.verb.buffer = (() => { const len = ctx.sampleRate * 2.6; const b = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); } return b; })();
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.5;
    this.verbIn.connect(this.verb); this.verb.connect(this.sfx);
    // synthesised sample bank (guns, punches, casings) + urban reverb; voices right after
    try {
      this.bank = buildBank(ctx);
      this.verb.buffer = this.bank.ir;
      setTimeout(() => { try { buildVoices(ctx, this.bank); } catch (e) { console.warn('voice bank failed', e); } }, 60);
    } catch (e) { console.warn('sound bank failed', e); this.bank = null; }
    // loops
    this.engine = this.makeEngine();
    this.skid = this.loopNoise(this.white, 'bandpass', 1300, 2.2);
    this.wind = this.loopNoise(this.white, 'lowpass', 600, 0.7);
    this.city = this.loopNoise(this.brown, 'lowpass', 380, 0.8, this.amb);
    this.ocean = this.loopNoise(this.brown, 'lowpass', 700, 0.6, this.amb);
    this.rainN = this.loopNoise(this.white, 'highpass', 1800, 0.5, this.amb);
    this.rotor = this.makeRotor();
    this.sirens = [this.makeSiren(), this.makeSiren()];
    this.radio = new Radio(ctx, this.music, this.white);
    this.ready = true;
  }

  setVolumes() {
    if (!this.ctx) return;
    this.sfx.gain.value = G.settings.sfx;
    this.music.gain.value = G.settings.music * 0.7;
  }
  suspend(s) { if (!this.ctx) return; if (s) this.ctx.suspend(); else this.ctx.resume(); }

  loopNoise(buf, type, freq, q, out = this.sfx) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    src.playbackRate.value = rand(0.9, 1.1);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(out);
    src.start(ctx.currentTime + Math.random() * 0.5);
    return { src, f, g };
  }

  makeEngine() {
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const o3 = ctx.createOscillator(); o3.type = 'sawtooth';
    const sh = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.2); }
    sh.curve = curve;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 800; f.Q.value = 2.5;
    const g = ctx.createGain(); g.gain.value = 0;
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    const g3 = ctx.createGain(); g3.gain.value = 0.25;
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    g1.connect(sh); g2.connect(sh); g3.connect(sh);
    sh.connect(f); f.connect(g); g.connect(this.sfx);
    const t = ctx.currentTime;
    o1.start(t); o2.start(t); o3.start(t);
    return { o1, o2, o3, f, g };
  }

  makeSiren() {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'square';
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.42;
    const lg = ctx.createGain(); lg.gain.value = 380;
    lfo.connect(lg); lg.connect(o.frequency);
    o.frequency.value = 900;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    const g = ctx.createGain(); g.gain.value = 0;
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 12; p.rolloff = 1.1; p.maxDistance = 600;
    o.connect(f); f.connect(g); g.connect(p); p.connect(this.sfx);
    o.start(); lfo.start();
    return { o, lfo, g, p, phase: Math.random() };
  }

  makeRotor() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const am = ctx.createGain(); am.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 18; const lg = ctx.createGain(); lg.gain.value = 0.5;
    lfo.connect(lg); lg.connect(am.gain);
    const g = ctx.createGain(); g.gain.value = 0;
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 15; p.rolloff = 1; p.maxDistance = 800;
    src.connect(f); f.connect(am); am.connect(g); g.connect(p); p.connect(this.sfx);
    src.start(); lfo.start();
    return { g, p, lfo };
  }

  // positional one-shot chain
  out(x, y, z, near = false) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    if (near || x === undefined) { g.connect(this.sfx); return g; }
    const p = ctx.createPanner();
    p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloff = 1.15; p.maxDistance = 900;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    g.connect(p); p.connect(this.sfx);
    return g;
  }
  noiseBurst(dest, t, dur, type, f0, f1, q, vol, rate = 1) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.white; s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.2); s.stop(t + dur + 0.05);
  }
  tone(dest, t, dur, type, f0, f1, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  dist(x, z) { const c = G.camera.position; return Math.hypot(x - c.x, z - c.z); }

  // sampled gunshot: speed-of-sound delay, distance darkening, urban reverb send, building echo, brass casings
  gunshot(kind, x, y, z, isPlayer) {
    if (!this.ready) return;
    const list = this.bank && (this.bank.gun[kind] || this.bank.gun.pistol);
    if (!list) return this.gunshotSynth(kind, x, y, z, isPlayer);
    const ctx = this.ctx;
    const d = isPlayer ? 0 : this.dist(x, z);
    const t = ctx.currentTime + (isPlayer ? 0 : Math.min(1.6, d / 343));
    const buf = list[Math.floor(Math.random() * list.length)];
    const rate = rand(0.95, 1.05);
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.value = isPlayer ? 19000 : lerp(15000, 1000, clamp(d / 420, 0, 1));
    const vol = (isPlayer ? 0.9 : 1.2) * (kind === 'minigun' ? 0.5 : kind === 'smg' ? 0.8 : 1);
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(lp); lp.connect(g); g.connect(this.out(x, y, z, isPlayer));
    const send = ctx.createGain(); send.gain.value = (isPlayer ? 0.2 : 0.32) + clamp(d / 220, 0, 0.6);
    g.connect(send); send.connect(this.verbIn);
    src.start(t);
    if (d > 70 && Math.random() < 0.85) {
      const e = ctx.createBufferSource(); e.buffer = buf; e.playbackRate.value = rate * 0.97;
      const el = ctx.createBiquadFilter(); el.type = 'lowpass'; el.frequency.value = 850;
      const eg = ctx.createGain(); eg.gain.value = 0.24 * vol;
      e.connect(el); el.connect(eg); eg.connect(this.out(x, y, z, false));
      e.start(t + rand(0.15, 0.45));
    }
    // (the player's spent cases ring when they actually hit the ground: shellTink, from the case physics)
  }
  // a spent case landing: brass rings, a plastic shotgun hull just taps
  shellTink(x, y, z, hull) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, o = this.out(x, y, z, false);
    if (hull) { this.noiseBurst(o, t, 0.05, 'bandpass', 900, 500, 1.2, 0.14); return; }
    if (this.bank && this.bank.shell.length) {
      const s = ctx.createBufferSource(); s.buffer = this.bank.shell[Math.floor(Math.random() * this.bank.shell.length)];
      s.playbackRate.value = rand(0.9, 1.15);
      const sg = ctx.createGain(); sg.gain.value = 0.2;
      s.connect(sg); sg.connect(o); s.start(t);
    } else { this.tone(o, t, 0.09, 'sine', rand(3800, 5200), rand(3000, 4200), 0.035); this.tone(o, t + 0.06, 0.06, 'sine', rand(4200, 5600), 3500, 0.02); }
  }
  // reload mechanics close up: magazine out / in, slide or charging handle racked, a shell thumbed in, the pump
  reloadPart(kind, x, y, z) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, o = this.out(x, y, z, true);
    if (kind === 'magout') { this.noiseBurst(o, t, 0.035, 'highpass', 2600, 1800, 0.8, 0.35); this.tone(o, t, 0.04, 'square', 520, 380, 0.05); this.noiseBurst(o, t + 0.05, 0.08, 'bandpass', 1400, 700, 1.2, 0.18); }
    else if (kind === 'magin') { this.noiseBurst(o, t, 0.05, 'lowpass', 2200, 600, 0.9, 0.6); this.tone(o, t, 0.05, 'square', 320, 180, 0.08); this.noiseBurst(o, t + 0.012, 0.03, 'highpass', 3500, 2500, 1, 0.32); }
    else if (kind === 'rack') {
      this.noiseBurst(o, t, 0.05, 'bandpass', 2000, 900, 1.4, 0.42); this.tone(o, t, 0.04, 'square', 700, 400, 0.05);
      this.noiseBurst(o, t + 0.11, 0.06, 'highpass', 2600, 1400, 0.9, 0.55); this.tone(o, t + 0.11, 0.05, 'square', 480, 260, 0.07);
    } else if (kind === 'shell') { this.noiseBurst(o, t, 0.04, 'bandpass', 1700, 900, 1.3, 0.38); this.tone(o, t + 0.01, 0.03, 'triangle', 900, 600, 0.05); }
    else if (kind === 'pump') {
      this.noiseBurst(o, t, 0.07, 'bandpass', 1300, 600, 1.1, 0.6); this.tone(o, t, 0.05, 'square', 260, 160, 0.07);
      this.noiseBurst(o, t + 0.12, 0.06, 'bandpass', 1800, 900, 1.2, 0.65); this.tone(o, t + 0.12, 0.05, 'square', 380, 200, 0.07);
    }
  }
  // electric motor + barrel whine while the minigun spins (level 0..1)
  minigunSpin(level) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.spinV) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const o2 = ctx.createOscillator(); o2.type = 'square';
      const n = ctx.createBufferSource(); n.buffer = this.white; n.loop = true;
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2400; nf.Q.value = 2;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o.connect(f); o2.connect(g2); g2.connect(f); n.connect(nf); nf.connect(g); f.connect(g); g.connect(this.sfx);
      o.start(); o2.start(); n.start();
      this.spinV = { o, o2, f, g, nf };
    }
    const s = this.spinV;
    s.o.frequency.setTargetAtTime(30 + level * 210, t, 0.05);
    s.o2.frequency.setTargetAtTime(15 + level * 105, t, 0.05);
    s.f.frequency.setTargetAtTime(500 + level * 1400, t, 0.05);
    s.g.gain.setTargetAtTime(level > 0.01 && !G.paused ? 0.035 + level * 0.07 : 0, t, 0.06);
  }
  // human sounds: pain grunts, screams, effort, death (sampled formant voices)
  vocal(kind, female, x, y, z) {
    if (!this.ready || !this.bank || !this.bank.vocal) return;
    const list = this.bank.vocal[kind + (female ? '_f' : '_m')];
    if (!list || !list.length) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.vocT = (this.vocT || []).filter((v) => now - v < 0.6);
    if (this.vocT.length >= 4) return;
    const d = x === undefined ? 0 : this.dist(x, z);
    if (d > 75) return;
    this.vocT.push(now);
    const src = ctx.createBufferSource(); src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rand(0.93, 1.07);
    const g = ctx.createGain(); g.gain.value = clamp(1.15 - d / 75, 0.2, 1) * (kind === 'scream' ? 0.6 : 0.85);
    src.connect(g); g.connect(this.out(x, y, z, x === undefined));
    // only a touch of street reverb: long tails on a voice are what made it sound like a ghost
    const send = ctx.createGain(); send.gain.value = 0.05; g.connect(send); send.connect(this.verbIn);
    src.start(now + (d / 343));
  }
  gunshotSynth(kind, x, y, z, isPlayer) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out(x, y, z, isPlayer);
    const d = isPlayer ? 0 : this.dist(x, z);
    const cut = lerp(6000, 900, clamp(d / 300, 0, 1));
    const P = {
      pistol: [0.14, 3200, 150, 0.9], smg: [0.08, 3800, 140, 0.7], rifle: [0.16, 4800, 110, 1.0],
      shotgun: [0.34, 2400, 85, 1.3], sniper: [0.55, 3600, 70, 1.4], rpg: [0.8, 1800, 60, 1.0],
    }[kind] || [0.12, 3000, 140, 0.8];
    const [dec, lp, th, vol] = P;
    this.noiseBurst(o, t, dec, 'lowpass', Math.min(cut, lp * 1.6), Math.min(cut, lp) * 0.3, 0.7, vol * 0.9);
    this.noiseBurst(o, t, 0.03, 'highpass', 4000, 2500, 0.5, vol * 0.5);
    this.tone(o, t, 0.16, 'sine', th * 1.8, th * 0.5, vol * 0.8);
    const send = this.ctx.createGain(); send.gain.value = 0.35 + clamp(d / 200, 0, 0.5);
    o.connect(send); send.connect(this.verbIn);
    if (kind === 'rpg') this.noiseBurst(o, t, 0.9, 'bandpass', 500, 2400, 1.2, 0.6);
  }
  explosion(x, y, z, power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out(x, y, z, false);
    this.noiseBurst(o, t, 2.4, 'lowpass', 2800, 90, 0.6, 1.6 * power);
    this.tone(o, t, 1.1, 'sine', 90, 24, 1.4 * power);
    this.noiseBurst(o, t + 0.02, 0.4, 'bandpass', 900, 300, 0.8, 0.9 * power);
    const send = this.ctx.createGain(); send.gain.value = 0.9; o.connect(send); send.connect(this.verbIn);
  }
  impact(s, x, y, z, kind = 'car') {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out(x, y, z, false);
    if (kind === 'body') { this.noiseBurst(o, t, 0.18, 'lowpass', 600, 120, 0.8, 0.9 * s); this.tone(o, t, 0.12, 'sine', 120, 50, 0.6 * s); return; }
    if (kind === 'metal') { this.noiseBurst(o, t, 0.06, 'highpass', 3000, 1500, 0.6, 0.5 * s); this.tone(o, t, 0.15, 'triangle', rand(700, 1400), 500, 0.12 * s); return; }
    if (kind === 'glass') {
      this.noiseBurst(o, t, 0.28, 'highpass', 5200, 3200, 0.4, 0.6 * s);
      for (let k = 0; k < 7; k++) this.tone(o, t + k * 0.022 + Math.random() * 0.03, 0.08, 'sine', rand(2600, 5600), rand(2300, 5000), 0.05 * s);
      return;
    }
    if (s > 0.45) { this.noiseBurst(o, t + 0.015, 0.26, 'bandpass', 2400, 800, 1.6, 0.55 * s); this.tone(o, t + 0.01, 0.3, 'sawtooth', rand(160, 230), rand(70, 110), 0.07 * s); }
    this.noiseBurst(o, t, 0.35 * (0.5 + s), 'lowpass', 1500, 150, 0.7, 1.1 * s);
    this.tone(o, t, 0.4, 'triangle', rand(250, 420), rand(140, 200), 0.25 * s);
    this.tone(o, t, 0.25, 'square', rand(520, 700), 300, 0.06 * s);
  }
  // a parked car's alarm: runs of rising whoops and a two-tone, for dur seconds (returns a function that cuts it off)
  carAlarm(x, z, dur = 8) {
    if (!this.ready) return null;
    const ctx = this.ctx, t = ctx.currentTime, end = t + dur;
    const osc = ctx.createOscillator(); osc.type = 'square';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    const g = ctx.createGain();
    osc.connect(lp); lp.connect(g); g.connect(this.out(x, 1, z, false));
    let tt = t;
    while (tt < end) {
      for (let k = 0; k < 8 && tt < end; k++) { osc.frequency.setValueAtTime(620, tt); osc.frequency.exponentialRampToValueAtTime(1550, tt + 0.23); tt += 0.25; }
      for (let k = 0; k < 6 && tt < end; k++) { osc.frequency.setValueAtTime(k % 2 ? 990 : 760, tt); tt += 0.3; }
    }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.085, t + 0.03);
    g.gain.setValueAtTime(0.085, end - 0.06); g.gain.linearRampToValueAtTime(0.0001, end);
    osc.start(t); osc.stop(end + 0.05);
    return () => { try { const n = ctx.currentTime; g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0.0001, n, 0.03); osc.stop(n + 0.2); } catch (e) { /* (already over) */ } };
  }
  horn(x, z, isPlayer) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out(x, 1, z, isPlayer);
    const f = rand(330, 440);
    for (const m of [1, 1.26]) {
      const osc = this.ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = f * m;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02); g.gain.setValueAtTime(0.18, t + 0.42); g.gain.linearRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(lp); lp.connect(g); g.connect(o); osc.start(t); osc.stop(t + 0.55);
    }
  }
  punch(x, z) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, o = this.out(x, 1.2, z, false);
    if (this.bank && this.bank.punch.length) {
      const s = this.ctx.createBufferSource(); s.buffer = this.bank.punch[Math.floor(Math.random() * this.bank.punch.length)];
      s.playbackRate.value = rand(0.9, 1.1);
      const g = this.ctx.createGain(); g.gain.value = 1.0;
      s.connect(g); g.connect(o); s.start(t);
      return;
    }
    this.noiseBurst(o, t, 0.1, 'lowpass', 900, 150, 1, 1); this.tone(o, t, 0.1, 'sine', 140, 60, 0.7);
  }
  whoosh(x, y, z) { if (!this.ready) return; const t = this.ctx.currentTime; this.noiseBurst(this.out(x, y, z, true), t, 0.22, 'bandpass', 600, 1800, 1.5, 0.25); }
  jump() { if (!this.ready) return; const t = this.ctx.currentTime; this.noiseBurst(this.out(), t, 0.08, 'lowpass', 500, 200, 1, 0.25); }
  click() { if (!this.ready) return; const t = this.ctx.currentTime; this.tone(this.out(), t, 0.04, 'square', 1800, 1200, 0.08); }
  reload() { if (!this.ready) return; const t = this.ctx.currentTime; const o = this.out(); this.tone(o, t, 0.05, 'square', 900, 600, 0.06); this.tone(o, t + 0.5, 0.06, 'square', 700, 500, 0.08); this.noiseBurst(o, t + 0.9, 0.05, 'highpass', 3000, 2000, 1, 0.3); }
  door(x, z) { if (!this.ready) return; const t = this.ctx.currentTime; const o = this.out(x, 1, z, false); this.noiseBurst(o, t, 0.12, 'lowpass', 700, 200, 1, 0.6); this.tone(o, t, 0.1, 'sine', 180, 90, 0.4); }
  splash(x, z) { if (!this.ready) return; const t = this.ctx.currentTime; this.noiseBurst(this.out(x, 0, z, false), t, 1.2, 'lowpass', 2500, 300, 0.5, 1.2); }
  shout(x, z) { if (!this.ready) return; const t = this.ctx.currentTime; const o = this.out(x, 1.6, z, false); this.tone(o, t, 0.35, 'sawtooth', rand(220, 320), rand(160, 200), 0.08); }
  thunder() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out();
    this.noiseBurst(o, t, 3.5, 'lowpass', 900, 40, 0.6, 1.2);
    this.noiseBurst(o, t + 0.25, 2.2, 'lowpass', 400, 30, 0.6, 1.0);
    const send = this.ctx.createGain(); send.gain.value = 1; o.connect(send); send.connect(this.verbIn);
  }
  pickup() { if (!this.ready) return; const t = this.ctx.currentTime; const o = this.out(); [660, 880, 1320].forEach((f, i) => this.tone(o, t + i * 0.06, 0.18, 'triangle', f, f, 0.15)); }
  stinger(kind) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.out();
    const seq = { dead: [220, 185, 147, 110], busted: [330, 262, 196], wanted: [523, 466], pass: [523, 659, 784, 1047], stunt: [392, 523, 659, 784] }[kind] || [440];
    seq.forEach((f, i) => this.tone(o, t + i * 0.14, 0.5, kind === 'dead' ? 'sawtooth' : 'triangle', f, f * 0.995, 0.16));
  }

  // mission complete: kick and crash, a brass-like I - IV - V - I rising into a held chord, a sparkle on top
  // (the radio steps back under it for a moment)
  missionSting() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.03, o = this.out();
    const R = this.radio;
    if (R && R.on && !R.talking && R.duck) { R.duck(0.08, 0.25); setTimeout(() => { if (R.on && !R.talking) R.duck(0.55, 1.4); }, 3400); }
    const mf = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const chord = (tt, notes, dur, vol, cut) => {
      for (const m of notes) for (const det of [-7, 7]) {
        const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = mf(m); osc.detune.value = det;
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
        f.frequency.setValueAtTime(cut * 0.45, tt); f.frequency.linearRampToValueAtTime(cut, tt + 0.09);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(vol, tt + 0.03);
        g.gain.setTargetAtTime(vol * 0.62, tt + 0.05, 0.22); g.gain.setTargetAtTime(0.0001, tt + dur, 0.2);
        osc.connect(f); f.connect(g); g.connect(o); osc.start(tt); osc.stop(tt + dur + 1.2);
      }
    };
    const hit = (tt, big) => { this.tone(o, tt, 0.35, 'sine', 125, 44, big ? 0.7 : 0.5); this.noiseBurst(o, tt, big ? 1.8 : 0.5, 'highpass', 6500, 3500, 0.6, big ? 0.32 : 0.12); };
    hit(t, true);
    chord(t, [60, 64, 67, 72], 0.34, 0.03, 2300);           // C
    chord(t + 0.4, [60, 65, 69, 72], 0.34, 0.03, 2500);     // F
    chord(t + 0.8, [62, 67, 71, 74], 0.34, 0.03, 2700);     // G
    hit(t + 1.2, true);
    chord(t + 1.2, [60, 64, 67, 72, 76], 1.7, 0.034, 3400); // C, held
    [84, 88, 91, 96].forEach((m, i) => this.tone(o, t + 1.2 + i * 0.07, 0.5, 'triangle', mf(m), mf(m) * 0.998, 0.05));
  }
  // phone ringing: two trills of a warbling tone
  ring() {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime, o = this.out();
    for (const st of [0, 0.5]) {
      const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = 1350;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 18;
      const lg = ctx.createGain(); lg.gain.value = 170; lfo.connect(lg); lg.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + st); g.gain.linearRampToValueAtTime(0.09, t0 + st + 0.02); g.gain.setValueAtTime(0.09, t0 + st + 0.36); g.gain.linearRampToValueAtTime(0.0001, t0 + st + 0.4);
      osc.connect(g); g.connect(o); osc.start(t0 + st); lfo.start(t0 + st); osc.stop(t0 + st + 0.45); lfo.stop(t0 + st + 0.45);
    }
  }
  // a small counter tick (money counting up)
  tick() { if (!this.ready) return; this.tone(this.out(), this.ctx.currentTime, 0.03, 'square', 2600, 2200, 0.025); }

  mumble(len, female, vol = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const n = Math.max(2, Math.min(14, Math.round(len / 4)));
    const o = this.out();
    let t = t0;
    for (let i = 0; i < n; i++) {
      const d = 0.07 + Math.random() * 0.08;
      const osc = ctx.createOscillator(); osc.type = "sawtooth";
      const f0 = (female ? 205 : 118) * (0.9 + Math.random() * 0.25);
      osc.frequency.setValueAtTime(f0, t); osc.frequency.linearRampToValueAtTime(f0 * (0.9 + Math.random() * 0.2), t + d);
      const v = [[730, 1090], [270, 2290], [530, 1840], [570, 840], [440, 1020], [300, 870]][Math.floor(Math.random() * 6)];
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16 * vol, t + 0.015); g.gain.linearRampToValueAtTime(0.0001, t + d);
      for (const f of v) { const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = 6; osc.connect(bp); bp.connect(g); }
      g.connect(o);
      osc.start(t); osc.stop(t + d + 0.02);
      t += d + 0.025 + (Math.random() < 0.2 ? 0.08 : 0);
    }
  }

  radioOn() { if (this.radio) { this.radio.setOn(true); if (G.hud && this.radio.station >= 0) G.hud.radioName(this.radio.name()); } }
  radioOff() { if (this.radio) this.radio.setOn(false); }
  nextStation() { if (!this.radio) return; this.radio.next(); if (G.hud) G.hud.radioName(this.radio.name()); }

  update(dt) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const cam = G.camera;
    const L = ctx.listener;
    const fwd = cam.getWorldDirection(this._f || (this._f = cam.position.clone()));
    if (L.positionX) {
      L.positionX.setTargetAtTime(cam.position.x, t, 0.02); L.positionY.setTargetAtTime(cam.position.y, t, 0.02); L.positionZ.setTargetAtTime(cam.position.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else if (L.setPosition) { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
    const P = G.player;
    const v = P && P.vehicle && !P.vehicle.isHeli ? P.vehicle : null;
    const paused = G.paused;
    // engine
    const e = this.engine;
    if (v && !paused) {
      const rpm = v.rpm;
      const base = v.type === 'jetski' ? 0.8 : v.type === 'muscle' ? 0.42 : v.type === 'super' || v.type === 'sports' ? 0.62 : v.type === 'van' || v.type === 'pickup' ? 0.38 : 0.5;
      const f0 = (rpm / 60) * 2 * base;
      e.o1.frequency.setTargetAtTime(f0, t, 0.03);
      e.o2.frequency.setTargetAtTime(f0 * 0.5, t, 0.03);
      e.o3.frequency.setTargetAtTime(f0 * 1.007, t, 0.03);
      e.f.frequency.setTargetAtTime(300 + v.inThrottle * 1800 + rpm * 0.25, t, 0.05);
      e.g.gain.setTargetAtTime(v.destroyed ? 0 : 0.07 + v.inThrottle * 0.09, t, 0.06);
    } else e.g.gain.setTargetAtTime(0, t, 0.1);
    // skid & wind
    const slip = v && !v.airborne ? clamp((v.slip - 0.45) * 1.5, 0, 1) * clamp(v.speed / 10, 0, 1) : 0;
    this.skid.g.gain.setTargetAtTime(paused ? 0 : slip * 0.35, t, 0.05);
    const veh = P && P.vehicle;
    const sp = veh ? veh.speed : 0;
    this.wind.g.gain.setTargetAtTime(paused ? 0 : clamp((sp - 8) / 60, 0, 0.4), t, 0.2);
    this.wind.f.frequency.setTargetAtTime(400 + sp * 25, t, 0.2);
    // ambience
    const cp = cam.position;
    const beach = clamp(1 - (Math.abs(islandDist(cp.x, cp.z)) - 10) / 120, 0, 1);
    const altitude = clamp(1 - cp.y / 150, 0, 1);
    this.city.g.gain.setTargetAtTime(paused ? 0 : 0.11 * (1 - beach * 0.6) * altitude, t, 0.5);
    this.ocean.g.gain.setTargetAtTime(paused ? 0 : beach * (0.12 + 0.06 * Math.sin(G.time * 0.6)), t, 0.4);
    const rain = G.atmos ? G.atmos.w.rain : 0;
    this.rainN.g.gain.setTargetAtTime(paused ? 0 : rain * 0.12, t, 0.5);
    // sirens: two nearest
    const cops = G.vehicles.filter((c) => c.siren).sort((a, b) => this.dist(a.x, a.z) - this.dist(b.x, b.z));
    for (let k = 0; k < 2; k++) {
      const s = this.sirens[k];
      const c = cops[k];
      if (c && !paused) {
        s.p.positionX.setTargetAtTime(c.x, t, 0.05); s.p.positionY.setTargetAtTime(c.y + 1.5, t, 0.05); s.p.positionZ.setTargetAtTime(c.z, t, 0.05);
        s.g.gain.setTargetAtTime(0.11, t, 0.1);
        s.lfo.frequency.setTargetAtTime(G.police && G.police.heat > 2 ? 2.6 : 0.42, t, 0.3);
      } else s.g.gain.setTargetAtTime(0, t, 0.2);
    }
    // rotors
    let heli = null, hd = 1e9;
    if (G.helis) for (const h of G.helis.list) { const d = this.dist(h.x, h.z); if (h.rotorSpeed > 0.05 && d < hd) { hd = d; heli = h; } }
    if (heli && !paused) {
      this.rotor.p.positionX.setTargetAtTime(heli.x, t, 0.05); this.rotor.p.positionY.setTargetAtTime(heli.y + 2, t, 0.05); this.rotor.p.positionZ.setTargetAtTime(heli.z, t, 0.05);
      this.rotor.g.gain.setTargetAtTime(0.5 * heli.rotorSpeed, t, 0.1);
      this.rotor.lfo.frequency.setTargetAtTime(6 + heli.rotorSpeed * 12, t, 0.1);
    } else this.rotor.g.gain.setTargetAtTime(0, t, 0.2);
    this.radio.update(paused);
  }
}
