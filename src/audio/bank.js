// Offline-synthesised sound bank: gunshots (muzzle blast, supersonic crack, chamber thump, mechanism, urban
// tail, mic-style saturation), punches, shell casings, human vocalisations (formant synthesis with glottal pulses,
// jitter, roughness and breath) and an urban convolution reverb. Built once when audio starts; several
// variants per sound so repeats never sound identical.

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// RBJ biquad, in place
function biquad(d, type, f, Q, sr) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), sn = Math.sin(w), a = sn / (2 * Q);
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; }
  else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; }
  else { b0 = a; b1 = 0; b2 = -a; } // band-pass (0 dB peak)
  const a0 = 1 + a, a1 = -2 * cs, a2 = 1 - a;
  const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = a1 / a0, A2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i], y = B0 * x + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y;
  }
  return d;
}
function normalize(d, peak = 0.92) {
  let m = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
  if (m > 0) { const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; }
  return d;
}
function saturate(d, drive) { const n = Math.tanh(drive); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * drive) / n; return d; }
function toBuffer(ctx, d) { const b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.getChannelData(0).set(d); return b; }

// ---------------------------------------------------------------- guns ----------------------------------------------------------------
const GUNS = {
  //          blast τ, blast LP, body Hz, body τ, body amp, crack, tail τ, tail LP, tail amp, mech t, len, drive
  pistol:   [0.011, 7600, 160, 0.016, 0.55, 0.40, 0.24, 2000, 0.30, 0.055, 0.95, 1.5],
  smg:      [0.008, 8600, 185, 0.012, 0.45, 0.35, 0.16, 2400, 0.22, 0.0, 0.62, 1.6],
  rifle:    [0.013, 9800, 115, 0.020, 0.6, 0.95, 0.32, 1700, 0.34, 0.0, 1.15, 1.7],
  shotgun:  [0.024, 6000, 80, 0.028, 0.75, 0.30, 0.42, 1350, 0.40, 0.33, 1.35, 1.6],
  sniper:   [0.018, 9800, 90, 0.026, 0.8, 1.1, 0.6, 1400, 0.42, 0.0, 1.7, 1.8],
  lmg:      [0.014, 9400, 105, 0.022, 0.65, 0.9, 0.3, 1700, 0.32, 0.0, 1.0, 1.7],
  minigun:  [0.007, 9000, 135, 0.010, 0.4, 0.6, 0.10, 2100, 0.14, 0.0, 0.34, 1.6],
  autoshot: [0.021, 6200, 84, 0.024, 0.7, 0.28, 0.34, 1400, 0.36, 0.0, 1.1, 1.6],
};
function gunshot(sr, P, seed) {
  const [bt, blp, bf, btau, bamp, crack, tt, tlp, tamp, mech, len, drive] = P;
  const r = rng(seed);
  const N = Math.floor(len * sr);
  const blast = new Float32Array(N), tail = new Float32Array(N), out = new Float32Array(N);
  const vb = 0.85 + r() * 0.3;
  // muzzle blast: broadband noise, ~0.5 ms attack, exponential decay
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const e = Math.exp(-t / (bt * vb)) * (t < 0.0005 ? t / 0.0005 : 1);
    blast[i] = (r() * 2 - 1) * e;
  }
  biquad(blast, 'lp', blp * (0.9 + r() * 0.2), 0.75, sr);
  biquad(blast, 'hp', 85, 0.7, sr);
  // urban tail: dense noise that swells in after the blast and dies slowly, dark
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    tail[i] = (r() * 2 - 1) * Math.exp(-t / tt) * (1 - Math.exp(-t / 0.012));
  }
  biquad(tail, 'lp', tlp, 0.6, sr);
  biquad(tail, 'lp', tlp * 1.3, 0.6, sr);
  for (let i = 0; i < N; i++) out[i] = blast[i] + tail[i] * tamp * 2.2;
  // low boom of the pressure wave: low-passed noise (broadband, not a tone)
  const boom = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = i / sr; boom[i] = (r() * 2 - 1) * Math.exp(-t / (btau * 2.6)) * (1 - Math.exp(-t / 0.002)); }
  biquad(boom, 'lp', bf * 1.6, 0.7, sr); biquad(boom, 'lp', bf * 1.6, 0.7, sr);
  normalize(boom, 1);
  for (let i = 0; i < N; i++) out[i] += boom[i] * bamp * 1.3;
  // chamber kick: a very short pitch-dropping sine
  let ph = 0;
  const bfv = bf * (0.92 + r() * 0.16);
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const f = bfv * (1 + 0.9 * Math.exp(-t / 0.007));
    ph += (2 * Math.PI * f) / sr;
    out[i] += bamp * Math.sin(ph) * Math.exp(-t / btau) * (1 - Math.exp(-t / 0.0012));
  }
  // supersonic crack: sharp N-wave at the very start
  if (crack > 0) {
    const n = Math.floor(0.0007 * sr), h = n >> 1;
    for (let i = 0; i < n; i++) out[i] += crack * 1.6 * (i < h ? 1 - i / h : -(1 - (i - h) / h));
  }
  // mechanism (slide / pump): two short metallic clacks
  if (mech > 0) {
    for (const [dt, f1, f2, a] of [[mech, 2900, 4300, 0.10], [mech + 0.045 + r() * 0.02, 2300, 3700, 0.08]]) {
      const s0 = Math.floor(dt * sr);
      for (let i = 0; i < Math.floor(0.03 * sr) && s0 + i < N; i++) {
        const t = i / sr;
        out[s0 + i] += a * Math.exp(-t / 0.005) * (Math.sin(2 * Math.PI * f1 * t) + 0.6 * Math.sin(2 * Math.PI * f2 * t) + (r() * 2 - 1) * 0.5);
      }
    }
  }
  normalize(out, 0.8);
  saturate(out, drive);
  // short fade-out
  const fo = Math.floor(0.04 * sr);
  for (let i = 0; i < fo; i++) out[N - 1 - i] *= i / fo;
  return normalize(out, 0.95);
}
function rocket(sr, seed) {
  const r = rng(seed), N = Math.floor(1.6 * sr), out = new Float32Array(N), hiss = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    out[i] = (r() * 2 - 1) * Math.exp(-t / 0.05) * (t < 0.002 ? t / 0.002 : 1);
    hiss[i] = (r() * 2 - 1) * Math.min(1, t / 0.08) * Math.exp(-t / 0.7);
  }
  biquad(out, 'lp', 2600, 0.7, sr);
  biquad(hiss, 'bp', 2200, 0.9, sr);
  let ph = 0;
  for (let i = 0; i < N; i++) { const t = i / sr; ph += (2 * Math.PI * 58 * (1 + Math.exp(-t / 0.02))) / sr; out[i] += 1.1 * Math.sin(ph) * Math.exp(-t / 0.18) + hiss[i] * 0.55; }
  saturate(out, 2);
  return normalize(out, 0.95);
}

// ---------------------------------------------------------------- punches / casings ----------------------------------------------------------------
function punch(sr, seed) {
  const r = rng(seed), N = Math.floor(0.38 * sr), out = new Float32Array(N), slap = new Float32Array(N), cloth = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = i / sr; slap[i] = (r() * 2 - 1) * Math.exp(-t / 0.0045); cloth[i] = (r() * 2 - 1) * Math.exp(-t / 0.03); }
  biquad(slap, 'hp', 1400 + r() * 600, 0.8, sr);
  biquad(cloth, 'bp', 500 + r() * 300, 0.8, sr);
  let ph = 0;
  const f0 = 72 + r() * 30;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * f0 * (1 + 0.6 * Math.exp(-t / 0.012))) / sr;
    out[i] = Math.sin(ph) * Math.exp(-t / 0.016) * (1 - Math.exp(-t / 0.0015)) * 0.7 + slap[i] * 0.6 + cloth[i] * 0.9;
  }
  { const th = new Float32Array(N); for (let i = 0; i < N; i++) th[i] = (r() * 2 - 1) * Math.exp(-i / sr / 0.045); biquad(th, 'lp', 260, 0.7, sr); biquad(th, 'lp', 260, 0.7, sr); normalize(th, 1); for (let i = 0; i < N; i++) out[i] += th[i] * 1.1; }
  normalize(out, 0.8);
  saturate(out, 1.5);
  return normalize(out, 0.9);
}
function shell(sr, seed) {
  // brass casing bouncing on asphalt: 3-4 pings with shrinking gaps
  const r = rng(seed), N = Math.floor(0.7 * sr), out = new Float32Array(N);
  let t0 = 0, gap = 0.11 + r() * 0.05, amp = 0.5;
  for (let k = 0; k < 4; k++) {
    const s0 = Math.floor(t0 * sr), f1 = 3800 + r() * 1800, f2 = f1 * (1.47 + r() * 0.2);
    for (let i = 0; i < Math.floor(0.06 * sr) && s0 + i < N; i++) {
      const t = i / sr;
      out[s0 + i] += amp * Math.exp(-t / (0.012 + r() * 0.004)) * (Math.sin(2 * Math.PI * f1 * t) + 0.5 * Math.sin(2 * Math.PI * f2 * t));
    }
    t0 += gap; gap *= 0.62; amp *= 0.55;
  }
  return normalize(out, 0.6);
}

// ---------------------------------------------------------------- voices ----------------------------------------------------------------
// Short, gritty grunts instead of sung vowels. The old pain / death / scream sounds were 0.6-1.3 s vowels gliding
// smoothly ("aah-ooh", with vibrato and reverb) - which reads as a ghost moan, not a person getting hurt.
// Now: a hard onset, a 0.1-0.3 s voiced grunt with jitter, shimmer and vocal fry, then an unvoiced exhale.
const VOWELS = { a: [730, 1090, 2440, 3300, 3750], uh: [640, 1190, 2390, 3300, 3750], ae: [660, 1720, 2410, 3300, 3750], e: [530, 1840, 2480, 3300, 3750] };
// o: { dur (voiced part), exhale (s), f0: [start, peak, end] (Hz), peakAt (0..1), v0, v1 (vowels), breath, rough, fry, attack, decayPow, female }
function vocal(sr, o, seed) {
  const r = rng(seed);
  const vN = Math.floor(o.dur * sr), xN = Math.floor((o.exhale || 0) * sr), N = vN + xN;
  const src = new Float32Array(N);
  let ph = 0, per = 0, jit = 1, shim = 1, prev = 0;
  const [fs, fp, fe] = o.f0;
  for (let i = 0; i < vN; i++) {
    const t = i / vN;
    const f = t < o.peakAt ? fs + (fp - fs) * Math.sin((t / o.peakAt) * Math.PI / 2) : fp + (fe - fp) * Math.pow((t - o.peakAt) / (1 - o.peakAt), 0.7);
    ph += (f * jit) / sr;
    if (ph >= 1) { ph -= 1; per++; jit = 1 + (r() - 0.5) * 0.1; shim = 1 + (r() - 0.5) * 0.55; }
    // glottal pulse with a sharp closure (buzzy, not flute-like); vocal fry = every other period weaker
    const p = ph;
    const g = p < 0.5 ? 0.5 * (1 - Math.cos((Math.PI * p) / 0.5)) : p < 0.62 ? Math.cos((Math.PI * (p - 0.5)) / 0.24) : 0;
    const dg = g - prev; prev = g;
    const fry = 1 - (o.fry || 0) * (per & 1);
    src[i] = dg * 16 * shim * fry * (1 + o.rough * (r() - 0.5)) + (r() * 2 - 1) * o.breath * (0.4 + g * 0.6);
  }
  // formant filter bank: five resonances with natural bandwidths (the old three narrow ones rang like a whistle)
  const out = new Float32Array(N);
  const fm = o.female ? 1.16 : 1;
  const bws = [80, 110, 160, 250, 320], gains = [1.0, 0.6, 0.35, 0.18, 0.1];
  const A = VOWELS[o.v0 || 'uh'], B = VOWELS[o.v1 || o.v0 || 'uh'];
  const st = bws.map(() => [0, 0]);
  let c = null;
  for (let i = 0; i < N; i++) {
    if ((i & 63) === 0) {
      const t = Math.min(1, i / vN);
      c = bws.map((bw, k) => {
        const F = (A[k] + (B[k] - A[k]) * t) * (k < 3 ? fm : 1 + (fm - 1) * 0.5);
        const R = Math.exp((-Math.PI * bw * (o.female ? 1.15 : 1)) / sr), th = (2 * Math.PI * F) / sr;
        return [2 * R * Math.cos(th), -R * R, (1 - R * R) * gains[k]];
      });
    }
    const x = src[i];
    let y = 0;
    for (let k = 0; k < 5; k++) { const s = st[k], [b1, b2, g0] = c[k]; const v = g0 * x + b1 * s[0] + b2 * s[1]; s[1] = s[0]; s[0] = v; y += v; }
    out[i] = y;
  }
  biquad(out, 'hp', o.female ? 170 : 100, 0.7, sr);
  // voiced part: hard onset, fast decay
  const at = Math.floor((o.attack || 0.006) * sr);
  let rv = 0, rx = 0;
  for (let i = 0; i < vN; i++) { const t = i / vN; out[i] *= (i < at ? i / at : 1) * Math.pow(1 - t, o.decayPow || 1.8); rv += out[i] * out[i]; }
  // unvoiced exhale after the grunt ("uh-hhh"): plain broadband breath, NOT run through the vowel resonances
  // (a vowel-coloured whisper is exactly the eerie part); sits well under the grunt
  if (xN) {
    const ex = new Float32Array(N);
    for (let i = 0; i < xN; i++) { const t = i / xN; ex[vN + i] = (r() * 2 - 1) * Math.pow(1 - t, 1.6) * Math.min(1, i / (0.012 * sr)); }
    biquad(ex, 'bp', o.female ? 1500 : 1150, 0.55, sr);
    biquad(ex, 'lp', 3200, 0.7, sr);
    for (let i = vN; i < N; i++) rx += ex[i] * ex[i];
    const k = rx > 0 ? (o.exhaleLevel || 0.3) * Math.sqrt(rv / vN) / Math.sqrt(rx / xN) : 0;
    for (let i = vN; i < N; i++) out[i] += ex[i] * k;
  }
  normalize(out, 0.7);
  saturate(out, 1.1);
  return normalize(out, 0.85);
}
const VOCALS = {
  pain:   (f, r) => ({ dur: 0.13 + r() * 0.08, exhale: 0.12, f0: f ? [280, 310, 225] : [150, 168, 118], peakAt: 0.12, v0: 'uh', breath: 0.45, rough: 0.7, fry: f ? 0.15 : 0.35, attack: 0.004, decayPow: 2.2 }),
  painBig:(f, r) => ({ dur: 0.22 + r() * 0.1, exhale: 0.18, f0: f ? [340, 430, 285] : [185, 235, 145], peakAt: 0.2, v0: 'a', v1: 'uh', breath: 0.5, rough: 0.8, fry: f ? 0.15 : 0.3, attack: 0.006, decayPow: 1.8 }),
  // a startled yelp from someone in the crowd (the shouted panic lines carry the rest)
  scream: (f, r) => ({ dur: 0.2 + r() * 0.1, exhale: 0.08, f0: f ? [470, 610, 540] : [255, 335, 295], peakAt: 0.22, v0: 'ae', v1: 'a', breath: 0.55, rough: 0.6, fry: 0, attack: 0.01, decayPow: 1.4 }),
  effort: (f, r) => ({ dur: 0.1 + r() * 0.06, exhale: 0.06, f0: f ? [240, 252, 215] : [130, 140, 115], peakAt: 0.2, v0: 'uh', breath: 0.6, rough: 0.5, fry: 0.2, attack: 0.004, decayPow: 2.4 }),
  // choked grunt, then the breath goes out - no falling moan
  death:  (f, r) => ({ dur: 0.12 + r() * 0.06, exhale: 0.38, exhaleLevel: 0.42, f0: f ? [225, 232, 170] : [122, 126, 86], peakAt: 0.1, v0: 'uh', breath: 0.6, rough: 0.9, fry: f ? 0.3 : 0.5, attack: 0.005, decayPow: 2.0 }),
};

// ---------------------------------------------------------------- urban reverb ----------------------------------------------------------------
function urbanIR(ctx) {
  const sr = ctx.sampleRate, len = Math.floor(2.4 * sr);
  const b = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), r = rng(91 + ch * 7);
    // early reflections off facades
    for (let k = 0; k < 14; k++) {
      const t = 0.012 + r() * 0.16, i = Math.floor(t * sr);
      const a = (0.6 - t * 2.2) * (0.5 + r() * 0.5) * (r() < 0.5 ? 1 : -1);
      for (let j = 0; j < 60 && i + j < len; j++) d[i + j] += a * Math.exp(-j / 12) * (r() * 2 - 1);
    }
    // diffuse tail with high-frequency damping that increases over time
    let lp = 0;
    for (let i = Math.floor(0.05 * sr); i < len; i++) {
      const t = i / sr;
      const cut = 0.55 * Math.exp(-t / 0.7) + 0.05;     // one-pole coefficient (falls -> darker)
      lp += cut * ((r() * 2 - 1) - lp);
      d[i] += lp * Math.exp(-t / 0.55) * 0.9 * Math.min(1, (t - 0.05) / 0.04);
    }
  }
  return b;
}

export function buildBank(ctx) {
  const sr = ctx.sampleRate;
  const bank = { gun: {}, punch: [], shell: [], vocal: {}, ir: urbanIR(ctx) };
  let seed = 1000;
  for (const [k, P] of Object.entries(GUNS)) bank.gun[k] = [0, 1, 2].map(() => toBuffer(ctx, gunshot(sr, P, seed++)));
  bank.gun.rpg = [toBuffer(ctx, rocket(sr, seed++)), toBuffer(ctx, rocket(sr, seed++))];
  for (let i = 0; i < 4; i++) bank.punch.push(toBuffer(ctx, punch(sr, seed++)));
  for (let i = 0; i < 4; i++) bank.shell.push(toBuffer(ctx, shell(sr, seed++)));
  return bank;
}
// voices take a little longer: built right after, off the critical path
export function buildVoices(ctx, bank) {
  const sr = ctx.sampleRate;
  let seed = 5000;
  for (const [k, fn] of Object.entries(VOCALS)) {
    for (const female of [false, true]) {
      const list = [];
      for (let i = 0; i < 3; i++) { const r = rng(seed++); list.push(toBuffer(ctx, vocal(sr, { ...fn(female, r), female }, seed++))); }
      bank.vocal[k + (female ? '_f' : '_m')] = list;
    }
  }
}
