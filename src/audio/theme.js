// Intro / title theme: a procedural synthwave piece (A minor, 96 BPM) — warm detuned pads, a plucked
// arpeggio bass, a soft drum machine and a lead motif, scheduled ahead on the Web Audio clock.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// chord progression (MIDI roots + triad), one chord per bar: Am - F - C - G | Am - F - G - E
const CHORDS = [[57, [0, 3, 7]], [53, [0, 4, 7]], [48, [0, 4, 7]], [55, [0, 4, 7]], [57, [0, 3, 7]], [53, [0, 4, 7]], [55, [0, 4, 7]], [52, [0, 4, 7]]];
const LEAD = [[0, 76], [1.5, 74], [2, 72], [3, 69], [4, 72], [5.5, 71], [6, 67], [7, 69]]; // [beat, note] within 2 bars

export class Theme {
  constructor(ctx, dest, white) {
    this.ctx = ctx; this.dest = dest; this.white = white;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    // space: feedback delay + gentle low-pass on the whole mix
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 9000;
    this.delay = ctx.createDelay(1.5); this.delay.delayTime.value = (60 / 96) * 0.75;
    this.fb = ctx.createGain(); this.fb.gain.value = 0.32;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.28;
    this.bus = ctx.createGain();
    this.bus.connect(this.lp); this.lp.connect(this.out);
    this.bus.connect(this.delay); this.delay.connect(this.fb); this.fb.connect(this.delay); this.delay.connect(this.wet); this.wet.connect(this.out);
    this.out.connect(dest);
    this.beat = 60 / 96;
    this.step = 0; this.next = 0; this.timer = null; this.playing = false;
  }
  start(fade = 2.5) {
    if (this.playing) return;
    this.playing = true;
    const t = this.ctx.currentTime;
    this.next = t + 0.12; this.step = 0;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(0.0001, t);
    this.out.gain.exponentialRampToValueAtTime(0.55, t + fade);
    this.timer = setInterval(() => this.schedule(), 40);
  }
  stop(fade = 2) {
    if (!this.playing) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(Math.max(0.0001, this.out.gain.value), t);
    this.out.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    setTimeout(() => { clearInterval(this.timer); this.playing = false; }, fade * 1000 + 200);
  }
  // schedule every 16th note that falls inside the look-ahead window
  schedule() {
    const s16 = this.beat / 4;
    while (this.next < this.ctx.currentTime + 0.25) {
      this.play16(this.step, this.next, s16);
      this.step++; this.next += s16;
    }
  }
  play16(step, t, s16) {
    const bar = Math.floor(step / 16) % CHORDS.length, pos = step % 16;
    const [root, tri] = CHORDS[bar];
    if (pos === 0) this.pad(t, root, tri, s16 * 16);
    // bass: root / octave pluck on 8ths with a little push
    if (pos % 2 === 0) this.bass(t, NOTE(root - 12 + (pos % 8 === 6 ? 12 : 0) + (pos === 14 ? tri[2] : 0)), s16 * 1.8);
    // arpeggio on 16ths after the intro
    if (step >= 32) this.arp(t, NOTE(root + 12 + tri[(pos * 2 + bar) % 3] + (pos % 8 >= 4 ? 12 : 0)), s16 * 0.9);
    // drums (enter after 2 bars): kick 1 & 3, snare 2 & 4, hats on 8ths
    if (step >= 32) {
      if (pos === 0 || pos === 8 || (pos === 10 && bar % 2)) this.kick(t);
      if (pos === 4 || pos === 12) this.snare(t);
      if (pos % 2 === 0) this.hat(t, pos % 4 === 2 ? 0.07 : 0.035);
    }
    // lead motif every other 2-bar phrase once the groove is going
    if (step >= 64 && Math.floor(step / 32) % 2 === 0) {
      const beat = (step % 32) / 4;
      for (const [b, n] of LEAD) if (Math.abs(b - beat) < 1e-6) this.lead(t, NOTE(n), this.beat * 1.4);
    }
  }
  env(g, t, a, peak, d, sustain, rel, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + d);
    g.gain.setValueAtTime(Math.max(0.0001, sustain), end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + rel);
  }
  pad(t, root, tri, dur) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(2200, t + dur * 0.5); f.frequency.linearRampToValueAtTime(1100, t + dur);
    const g = ctx.createGain(); this.env(g, t, 0.9, 0.06, 0.6, 0.05, 1.2, t + dur - 0.2);
    f.connect(g); g.connect(this.bus);
    for (const iv of tri) for (const det of [-9, 0, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = NOTE(root + iv); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 1.5);
    }
  }
  bass(t, f0, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f0 / 2;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = ctx.createGain(); this.env(g, t, 0.005, 0.22, dur * 0.6, 0.08, 0.08, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.bus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.2); o2.stop(t + dur + 0.2);
  }
  arp(t, f0, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f0;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    const g = ctx.createGain(); this.env(g, t, 0.004, 0.035, dur * 0.5, 0.012, 0.06, t + dur);
    o.connect(f); f.connect(g); g.connect(this.bus); o.start(t); o.stop(t + dur + 0.1);
  }
  lead(t, f0, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f0;
    const v = ctx.createOscillator(); v.frequency.value = 5.2; const vg = ctx.createGain(); vg.gain.value = f0 * 0.006;
    v.connect(vg); vg.connect(o.frequency);
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = f0 * 1.002;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200;
    const g = ctx.createGain(); this.env(g, t, 0.03, 0.09, 0.2, 0.06, 0.5, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.bus);
    for (const x of [o, o2, v]) { x.start(t); x.stop(t + dur + 0.7); }
  }
  kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.4);
  }
  snare(t) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    n.connect(f); f.connect(g); g.connect(this.bus);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.12, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(og); og.connect(this.bus);
    n.start(t, Math.random()); n.stop(t + 0.3); o.start(t); o.stop(t + 0.15);
  }
  hat(t, v) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    n.connect(f); f.connect(g); g.connect(this.out);
    n.start(t, Math.random()); n.stop(t + 0.07);
  }
}
