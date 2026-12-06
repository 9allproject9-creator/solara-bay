// Round 26 lab: before/after photos of the sky, the light and the sea (through camLab in tools/lab.js).
// In the game page: await import('/tools/lab.js?v=N'); await startFree(); await import('/tools/g6.js?v=N');
// await g6('name') -> shots/name.jpg; g6('name', 'clouds') for another set.
window.G6SETS = {
  main: [
    { label: '한낮 스카이라인', pos: [-770, 8, 160], look: [0, 90, -100], hour: 12, player: [-740, 160] },
    { label: '오후 거리', pos: [-300, 1.7, 8], look: [-200, 4, 8], hour: 15.5, player: [-300, 12] },
    { label: '골든 아워 바다', pos: [-760, 4, 60], look: [-1600, 120, 260], hour: 17.6, player: [-740, 60] },
    { label: '해질녘 도시', pos: [-780, 10, 300], look: [0, 60, -50], hour: 18.6, player: [-740, 300] },
    { label: '밤 도심 위', pos: [220, 45, 220], look: [40, 60, -150], hour: 22, player: [220, 210] },
    { label: '비 오는 밤 거리', pos: [-300, 2, 8], look: [-150, 5, 8], hour: 21, rain: true, player: [-300, 12] },
  ],
  clouds: [
    { label: '아침 하늘', pos: [-760, 4, 0], look: [0, 400, -600], hour: 8, player: [-740, 0] },
    { label: '한낮 위', pos: [-760, 4, 0], look: [-700, 900, -400], hour: 12.5, player: [-740, 0] },
    { label: '해 쪽 오후', pos: [-760, 4, 0], look: [-1600, 300, 300], hour: 16.5, player: [-740, 0] },
    { label: '해 진 직후', pos: [-760, 4, 0], look: [-1600, 200, 200], hour: 19.0, player: [-740, 0] },
    { label: '흐림', pos: [-760, 4, 0], look: [0, 300, -300], hour: 13, weather: 'cloudy', player: [-740, 0] },
    { label: '밤 도시 위 구름', pos: [-760, 4, 0], look: [0, 250, 0], hour: 23, player: [-740, 0] },
  ],
  night: [
    { label: '다리 위에서 본 밤 도심', pos: [-300, 14, -880], look: [0, 40, -300], hour: 22, player: [-300, -880] },
    { label: '해변을 따라 본 밤바다', pos: [-760, 3, 250], look: [-700, 2, -500], hour: 22.5, player: [-740, 250] },
    { label: '해 진 직후 바다(달)', pos: [-760, 4, 0], look: [-1600, 200, 200], hour: 19.0, player: [-740, 0] },
    { label: '동쪽 바다에서 본 마리나', pos: [900, 5, 430], look: [600, 25, 300], hour: 21.5, player: [800, 430] },
    { label: '비 오는 밤 다리', pos: [-300, 14, -880], look: [0, 40, -300], hour: 22, rain: true, player: [-300, -880] },
    { label: '새벽 바다', pos: [780, 3, 0], look: [1600, 120, 100], hour: 5.9, player: [760, 0] },
  ],
};
window.g6 = async (name, set = 'main', cols = 3, W = 512, H = 384) => {
  const G = window.__G, shots = window.G6SETS[set];
  for (const s of shots) if (s.weather) { const w = s.weather; s.tick = (G2, i) => { if (i === 0) G2.atmos.setWeather(w, true); }; }
  return window.camLab(shots, name, cols, W, H);
};

// the cloud panorama itself (engine/clouds.js): top half the light it holds (tone-mapped), bottom half how much sky
// shows through (white = clear). Returns the brightest value and the mean / least see-through.
window.panoDump = async (name, hour = 13, weather = 'clear') => {
  const G = window.__G, A = G.atmos, C = A.clouds, r = G.renderer.r;
  A.setHour(hour); A.timeFrozen = true; A.setWeather(weather, true);
  for (let i = 0; i < 3; i++) window.__frame();
  const W = C.W, H = C.H, buf = new Uint16Array(W * H * 4);
  r.readRenderTargetPixels(C.rt, 0, 0, W, H, buf);
  const h2f = (h) => { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff; return e === 0 ? s * 6.103515625e-5 * (m / 1024) : e === 31 ? NaN : s * Math.pow(2, e - 15) * (1 + m / 1024); };
  const cw = 1024, ch = 512;
  const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'); const img = g.createImageData(cw, ch);
  let maxV = 0, minA = 1, sumA = 0, nan = 0;
  for (let y = 0; y < 256; y++) for (let x = 0; x < cw; x++) {
    const sx = Math.floor(x / cw * W), sy = Math.floor((255 - y) / 256 * H), k = (sy * W + sx) * 4;
    const R = h2f(buf[k]), Gg = h2f(buf[k + 1]), B = h2f(buf[k + 2]), a = h2f(buf[k + 3]);
    if (!(R === R && a === a)) nan++;
    maxV = Math.max(maxV, R, Gg, B); minA = Math.min(minA, a); sumA += a;
    const tm = (v) => Math.round(255 * Math.pow(Math.max(0, v) / (1 + Math.max(0, v)), 1 / 2.2));
    let o = (y * cw + x) * 4; img.data[o] = tm(R); img.data[o + 1] = tm(Gg); img.data[o + 2] = tm(B); img.data[o + 3] = 255;
    o = ((y + 256) * cw + x) * 4; const av = Math.round(255 * a); img.data[o] = av; img.data[o + 1] = av; img.data[o + 2] = av; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
  return { maxV: +maxV.toFixed(3), minA: +minA.toFixed(3), meanA: +(sumA / (256 * cw)).toFixed(3), nan, W, H };
};

// frame time at a set's cameras (min and median of n frames, GPU synced with a 1-pixel read), optionally with a
// change applied first: g6perf('main', 25, (G) => G.atmos.clouds.setSize(0))
window.g6perf = async (set = 'main', n = 25, prep = null) => {
  const G = window.__G, P = G.player, ph = G.photo, out = [];
  G.renderer.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  if (prep) prep(G);
  for (const s of window.G6SETS[set]) {
    if (ph.on) ph.exit();
    G.atmos.setHour(s.hour ?? 12); G.atmos.timeFrozen = true; G.atmos.setWeather(s.weather || (s.rain ? 'rain' : 'clear'), true);
    const pp = s.player || [s.pos[0], s.pos[2]];
    P.pos.x = pp[0]; P.pos.z = pp[1];
    for (let i = 0; i < 40; i++) window.__frame();
    ph.enter();
    const dx = s.look[0] - s.pos[0], dy = s.look[1] - s.pos[1], dz = s.look[2] - s.pos[2];
    ph.pos.set(...s.pos); ph.anchor.set(...s.pos);
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s.fov || 60;
    for (let i = 0; i < 20; i++) window.__frame();
    const gl = G.renderer.r.getContext(), px = new Uint8Array(4), t = [];
    for (let i = 0; i < n; i++) { const t0 = performance.now(); window.__frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); }
    t.sort((a, b) => a - b);
    out.push(`${s.label}: min ${t[0].toFixed(1)} med ${t[n >> 1].toFixed(1)}`);
    await new Promise((res) => setTimeout(res, 0));
  }
  if (ph.on) ph.exit();
  G.atmos.timeFrozen = false;
  return out;
};

// the eye adaptation's measured log2 luminance at each camera of a set (renderer.js AdaptPass), for the AE keys
window.g6lum = async (set = 'main') => {
  const G = window.__G, P = G.player, ph = G.photo, R = G.renderer, out = [];
  R.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const px = new Float32Array(4);
  for (const s of window.G6SETS[set]) {
    if (ph.on) ph.exit();
    G.atmos.setHour(s.hour ?? 12); G.atmos.timeFrozen = true; G.atmos.setWeather(s.weather || (s.rain ? 'rain' : 'clear'), true);
    const pp = s.player || [s.pos[0], s.pos[2]];
    P.pos.x = pp[0]; P.pos.z = pp[1];
    for (let i = 0; i < 40; i++) window.__frame();
    ph.enter();
    const dx = s.look[0] - s.pos[0], dy = s.look[1] - s.pos[1], dz = s.look[2] - s.pos[2];
    ph.pos.set(...s.pos); ph.anchor.set(...s.pos);
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s.fov || 60;
    R.adapt.reset = true;
    for (let i = 0; i < 10; i++) window.__frame();
    R.r.readRenderTargetPixels(R.adapt.ad[R.adapt.cur], 0, 0, 1, 1, px);
    out.push(`${s.label}: ${px[0].toFixed(2)} (night ${G.atmos.night.toFixed(2)}, exp ${G.atmos.exposure.toFixed(2)})`);
  }
  if (ph.on) ph.exit();
  G.atmos.timeFrozen = false;
  return out;
};
