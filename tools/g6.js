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
  jet: [
    { label: '서쪽 해변의 제트스키', pos: [-768, 2.2, 28], look: [-781, -0.4, 41], hour: 15, player: [-740, 30] },
    { label: '마리나 부두 끝 제트스키', pos: [831, 2.4, 405], look: [839, -0.3, 400], hour: 17.2, player: [800, 400] },
    { label: '해질녘 물가의 제트스키', pos: [-792, 1.4, 55], look: [-781, -0.2, 40], hour: 18.5, player: [-740, 50] },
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

// a jet ski ride (vehicles/jetski.js) through the real chase camera: the player gets on one, then held keys drive it.
// Returns what it did (speed, height, health, state) at each picture.
window.g6ride = async (name, hour = 16.5, k = 0) => {
  const G = window.__G, r = G.renderer.r, P = G.player, I = G.input, ph = G.photo;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  if (ph.on) ph.exit();
  if (P.vehicle) P.exitVehicle(true);
  G.atmos.setHour(hour); G.atmos.timeFrozen = true; G.atmos.setWeather('clear', true);
  const J = G.jetskis.list[k];
  const run = (n) => { for (let i = 0; i < n; i++) window.__frame(); };
  const press = (codes) => { I.down.clear(); for (const c of codes) I.down.add(c); };
  const [sx, sz] = J.local(-2.2, 0);
  P.pos.set(sx, J.y + 0.6, sz); if (P.vel) P.vel.set(0, 0, 0);
  run(50);
  P.enterVehicle(J); run(50);
  const cols = 3, W = 512, H = 320, labels = [];
  const c = document.createElement('canvas'); c.width = cols * W; c.height = 3 * H;
  const g = c.getContext('2d'), W0 = r.domElement.width, H0 = r.domElement.height, out = [];
  const snap = (label) => {
    const n = labels.length; labels.push(label);
    g.drawImage(r.domElement, 0, 0, W0, H0, (n % cols) * W, Math.floor(n / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((n % cols) * W, Math.floor(n / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(label, (n % cols) * W + 8, Math.floor(n / cols) * H + 16);
    out.push(`${label}: ${(J.speed * 3.6).toFixed(0)} km/h y ${J.y.toFixed(2)} hp ${J.health.toFixed(0)} state ${P.state} veh ${!!P.vehicle} air ${J.airborne}`);
  };
  G.cam.mode = 0;
  snap('탄 직후');
  press(['KeyW']); run(150); snap('가속 2.5초');
  press(['KeyW', 'KeyA']); run(70); snap('왼쪽으로 꺾기');
  press(['KeyW', 'ShiftLeft']); run(100); snap('부스트');
  press(['KeyW', 'Space']); run(2); press(['KeyW']); run(16); snap('점프');
  run(70);
  G.cam.mode = 2; run(25); snap('1인칭(라이더 눈)'); G.cam.mode = 0;
  press(['KeyW', 'KeyD']); run(40);
  // side and three-quarter views of the rider, the sim paused in photo mode
  ph.enter();
  for (const [lx, ly, lz, lab] of [[3.6, 1.0, 0.6, '옆모습'], [2.4, 1.5, 3.6, '앞 3/4'], [-1.2, 2.2, -6, '뒤에서(항적)']]) {
    const [px, pz] = J.local(lx, lz);
    ph.pos.set(px, J.y + ly, pz); ph.anchor.set(px, J.y + ly, pz);
    const dx = J.x - px, dy = J.y + 0.9 - (J.y + ly), dz = J.z - pz;
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = 50;
    run(6); snap(lab);
  }
  ph.exit();
  press([]);
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.88) });
  return out;
};

// getting on and off a jet ski: from the pier it is moored at, off onto that pier, off in open water (swimming), and
// back on from the water. Returns where the player ended up each time.
window.g6board = async (k = 3) => {
  const G = window.__G, P = G.player, I = G.input, out = [];
  G.renderer.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const run = (n) => { for (let i = 0; i < n; i++) window.__frame(); };
  if (P.vehicle) P.exitVehicle(true);
  const J = G.jetskis.list[k];
  const [sx, sz] = J.local(0, -2.6);
  P.pos.set(sx, 0.6, sz); P.vel && P.vel.set(0, 0, 0); run(40);
  out.push(`pier stand: y ${P.pos.y.toFixed(2)} enterable ${P.findEnterable() === J}`);
  P.enterVehicle(J); run(45);
  out.push(`on: state ${P.state} veh ${P.vehicle === J}`);
  P.exitVehicle(); run(30);
  out.push(`off at pier: y ${P.pos.y.toFixed(2)} swim ${!!P.swimming} state ${P.state}`);
  P.enterVehicle(J); run(45);
  I.down.clear(); I.down.add('KeyW'); run(120); I.down.clear(); run(240);
  out.push(`drove out: ${J.x.toFixed(0)},${J.z.toFixed(0)} speed ${(J.speed * 3.6).toFixed(0)}`);
  P.exitVehicle(); run(60);
  out.push(`off at sea: y ${P.pos.y.toFixed(2)} swim ${!!P.swimming} state ${P.state} enterable ${P.findEnterable() === J}`);
  P.enterVehicle(J); run(45);
  out.push(`back on from water: state ${P.state} veh ${P.vehicle === J}`);
  P.exitVehicle(true); run(5);
  return out;
};
