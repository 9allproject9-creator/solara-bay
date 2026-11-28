// Cinematic loading screen: four painted key-art scenes (Ken Burns slideshow with cross-fades), animated logo,
// film grain, light leaks, letterbox, rotating tips, progress bar, spinner and a "press any key" gate that
// starts the intro theme. The art is painted procedurally on canvases while the city loads.

const TIPS = [
  '차를 세게 들이받으면 차체가 찌그러지고, 범퍼가 떨어져 나가고, 유리가 깨져요.',
  '스카이 타워 엘리베이터를 타면 280m 전망대까지 올라갈 수 있어요.',
  '미니건은 총열이 다 돌아간 뒤에 불을 뿜어요. 0번 키를 눌러 보세요.',
  '사람을 때리면 맞서 싸우거나 도망가요. 친구가 끼어들 수도 있어요.',
  '경찰 별이 다섯 개를 넘기고 버티면 군대와 탱크가 출동해요.',
  '폰(T)으로 날씨, 시간, 차량 소환, 치트를 마음대로 바꿀 수 있어요.',
  '가게에서 점원에게 총을 겨누면 손을 들고 금고를 털어 줘요.',
  '화물선 솔라라 스타는 부두의 경사로를 걸어서 올라탈 수 있어요.',
  '밤에 등대곶에 가면 바다를 쓸고 지나가는 등대 불빛을 볼 수 있어요.',
  '스토리 모드: 누명을 쓴 운전수 레이의 일곱 장짜리 복수극.',
  '아트 디스트릭트의 밤거리는 줄 전구와 네온으로 가득해요.',
  '쓰러진 사람의 주머니는 E로 뒤질 수 있어요. 목격자가 있으면 조심!',
];
// the four scene pictures (local copy first, then the published one for pages opened elsewhere)
const ART = ['assets/loader/scene1.jpg', 'assets/loader/scene2.jpg', 'assets/loader/scene3.jpg', 'assets/loader/scene4.jpg'];
const ART_REMOTE = 'https://9allproject9-creator.github.io/solara-bay/';
const SCENES = [
  { title: '코랄 비치', sub: '해질녘 · 오후 6시 40분', paint: paintBeach },
  { title: '아트 디스트릭트', sub: '밤 11시 · 네온 거리', paint: paintNeon },
  { title: '솔라라 컨테이너 항만', sub: '마지막 화물 · 솔라라 스타', paint: paintPort },
  { title: '솔라라 다운타운', sub: '스카이 타워 280m · 추격 중', paint: paintTower },
];

// ---------------------------------------------------------------- painting helpers ----------------------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function vgrad(g, x0, y0, y1, stops) { const gr = g.createLinearGradient(0, y0, 0, y1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; }
function glow(g, x, y, r, color, a = 1) {
  r = Math.max(1, Math.abs(r));
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.globalAlpha = a; g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
}
function stars(g, W, H, n, r, maxY) { for (let i = 0; i < n; i++) { const a = 0.2 + r() * 0.8; g.fillStyle = `rgba(255,255,255,${a * 0.8})`; const s = r() < 0.08 ? 2 : 1; g.fillRect(r() * W, r() * maxY, s, s); } }
function palm(g, x, y, h, lean, col, r) {
  // trunk: tapered curve with growth rings
  const tx = x + lean * h, ty = y - h;
  g.save();
  g.fillStyle = col; g.strokeStyle = col;
  const steps = 26;
  for (let i = 0; i < steps; i++) {
    const t = i / steps, t2 = (i + 1) / steps;
    const px = x + lean * h * t * t, py = y - h * t, qx = x + lean * h * t2 * t2, qy = y - h * t2;
    const w = h * 0.045 * (1 - t * 0.55);
    g.beginPath(); g.moveTo(px - w, py); g.lineTo(qx - w * 0.97, qy); g.lineTo(qx + w * 0.97, qy); g.lineTo(px + w, py); g.closePath(); g.fill();
  }
  // fronds
  const n = 9;
  for (let k = 0; k < n; k++) {
    const a = -Math.PI * 0.95 + (k / (n - 1)) * Math.PI * 0.9 + (r() - 0.5) * 0.25;
    const L = h * (0.42 + r() * 0.18);
    const droop = 0.55 + r() * 0.3;
    const ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L * 0.55 + L * droop * 0.55;
    const cx = tx + Math.cos(a) * L * 0.5, cy = ty + Math.sin(a) * L * 0.5 - L * 0.12;
    // leaflets
    for (let j = 0; j <= 22; j++) {
      const t = j / 22, u = 1 - t;
      const px = u * u * tx + 2 * u * t * cx + t * t * ex, py = u * u * ty + 2 * u * t * cy + t * t * ey;
      const dx = 2 * u * (cx - tx) + 2 * t * (ex - cx), dy = 2 * u * (cy - ty) + 2 * t * (ey - cy);
      const dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl;
      const lw = h * 0.07 * Math.sin(t * Math.PI) * (0.8 + r() * 0.4);
      g.lineWidth = Math.max(1, h * 0.006);
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + nx * lw + dx / dl * lw * 0.6, py + ny * lw + dy / dl * lw * 0.6 + lw * 0.5); g.stroke();
      g.beginPath(); g.moveTo(px, py); g.lineTo(px - nx * lw + dx / dl * lw * 0.6, py - ny * lw + dy / dl * lw * 0.6 + lw * 0.5); g.stroke();
    }
    g.lineWidth = Math.max(1.5, h * 0.01);
    g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
  }
  g.beginPath(); g.arc(tx, ty, h * 0.035, 0, Math.PI * 2); g.fill();
  g.restore();
}
function skyline(g, W, baseY, r, col, opts = {}) {
  let x = opts.x0 || -20;
  const x1 = opts.x1 || W + 20;
  const windows = [];
  while (x < x1) {
    const w = (opts.wMin || 30) + r() * (opts.wVar || 70);
    const hgt = (opts.hMin || 60) + Math.pow(r(), 1.6) * (opts.hVar || 260);
    g.fillStyle = col;
    g.fillRect(x, baseY - hgt, w + 1, hgt + 2);
    if (r() < 0.25) { g.beginPath(); g.moveTo(x + w * 0.2, baseY - hgt); g.lineTo(x + w * 0.5, baseY - hgt - hgt * 0.18); g.lineTo(x + w * 0.8, baseY - hgt); g.fill(); }
    if (r() < 0.2) g.fillRect(x + w * 0.48, baseY - hgt - hgt * 0.25, 2, hgt * 0.25);
    if (opts.lit) windows.push([x, baseY - hgt, w, hgt]);
    x += w + (r() < 0.3 ? r() * 12 : 0);
  }
  if (opts.lit) {
    for (const [bx, by, bw, bh] of windows) {
      for (let wy = by + 6; wy < by + bh - 6; wy += 7) for (let wx = bx + 4; wx < bx + bw - 4; wx += 6) {
        if (r() < opts.lit) { g.fillStyle = r() < 0.75 ? `rgba(255,${190 + Math.floor(r() * 50)},${110 + Math.floor(r() * 60)},${0.5 + r() * 0.5})` : 'rgba(160,210,255,0.8)'; g.fillRect(wx, wy, 3, 3); }
      }
    }
  }
}
function car(g, x, y, s, body, dir = 1) {
  g.save(); g.translate(x, y); g.scale(dir * s, s);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(-100, 0); g.lineTo(-104, -18); g.quadraticCurveTo(-98, -26, -70, -28); g.lineTo(-40, -30);
  g.quadraticCurveTo(-18, -52, 20, -50); g.quadraticCurveTo(46, -48, 62, -30); g.lineTo(96, -24); g.quadraticCurveTo(108, -20, 106, -6); g.lineTo(104, 0); g.closePath(); g.fill();
  g.fillStyle = 'rgba(20,24,40,0.9)';
  g.beginPath(); g.moveTo(-30, -31); g.quadraticCurveTo(-12, -47, 18, -46); g.quadraticCurveTo(40, -44, 52, -31); g.closePath(); g.fill();
  g.fillStyle = '#0a0a0e';
  for (const wx of [-62, 66]) { g.beginPath(); g.arc(wx, -2, 15, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#5b6170';
  for (const wx of [-62, 66]) { g.beginPath(); g.arc(wx, -2, 7, 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function person(g, x, y, s, base, rim, rimSide = 1) {
  // standing figure in a jacket, hands in pockets, rim-lit from one side
  const P = (pts) => { g.beginPath(); g.moveTo(x + pts[0][0] * s, y + pts[0][1] * s); for (let i = 1; i < pts.length; i++) g.lineTo(x + pts[i][0] * s, y + pts[i][1] * s); g.closePath(); };
  const body = [[-8, -112], [8, -112], [22, -104], [28, -78], [26, -50], [20, -48], [16, -62], [14, -44], [12, 0], [3, 0], [0, -40], [-3, 0], [-12, 0], [-14, -44], [-16, -62], [-20, -48], [-26, -50], [-28, -78], [-22, -104]];
  g.save();
  g.fillStyle = base; P(body); g.fill();
  g.beginPath(); g.ellipse(x, y - 124 * s, 9 * s, 11 * s, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = rim; g.lineWidth = 2.2 * s; g.globalCompositeOperation = 'lighter';
  g.shadowColor = rim; g.shadowBlur = 12 * s;
  g.beginPath();
  if (rimSide > 0) { g.moveTo(x + 9 * s, y - 132 * s); g.quadraticCurveTo(x + 11 * s, y - 120 * s, x + 8 * s, y - 112 * s); g.lineTo(x + 22 * s, y - 104 * s); g.lineTo(x + 28 * s, y - 78 * s); g.lineTo(x + 26 * s, y - 50 * s); g.moveTo(x + 14 * s, y - 44 * s); g.lineTo(x + 12 * s, y); }
  else { g.moveTo(x - 9 * s, y - 132 * s); g.quadraticCurveTo(x - 11 * s, y - 120 * s, x - 8 * s, y - 112 * s); g.lineTo(x - 22 * s, y - 104 * s); g.lineTo(x - 28 * s, y - 78 * s); g.lineTo(x - 26 * s, y - 50 * s); g.moveTo(x - 14 * s, y - 44 * s); g.lineTo(x - 12 * s, y); }
  g.stroke();
  g.restore();
}
function haze(g, W, y, h, col, a) { const gr = g.createLinearGradient(0, y - h, 0, y + h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(0, y - h, W, h * 2); g.restore(); }

// ---------------------------------------------------------------- scenes ----------------------------------------------------------------
function paintBeach(g, W, H) {
  const r = rng(11);
  const hz = H * 0.6;
  g.fillStyle = vgrad(g, 0, 0, hz, [[0, '#140f3a'], [0.32, '#4a1f63'], [0.58, '#b8346e'], [0.8, '#ff6a52'], [1, '#ffc46b']]); g.fillRect(0, 0, W, hz);
  stars(g, W, H, 120, r, H * 0.25);
  // sun
  const sx = W * 0.58, sy = hz - H * 0.02, sr = H * 0.15;
  glow(g, sx, sy, sr * 4.2, 'rgba(255,140,90,0.55)');
  glow(g, sx, sy, sr * 2, 'rgba(255,200,120,0.6)');
  g.save(); g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.clip();
  g.fillStyle = vgrad(g, 0, sy - sr, sy + sr, [[0, '#fff3c4'], [0.5, '#ffb36b'], [1, '#ff5f6d']]); g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  g.fillStyle = 'rgba(255,90,110,0.85)';
  for (let k = 0; k < 7; k++) { const yy = sy + sr * (0.05 + k * 0.14), hh = sr * (0.02 + k * 0.012); g.fillRect(sx - sr, yy, sr * 2, hh); }
  g.restore();
  // clouds streaks
  for (let k = 0; k < 9; k++) { const y = H * (0.18 + r() * 0.3), x = r() * W, w = W * (0.2 + r() * 0.3); g.fillStyle = `rgba(255,${120 + Math.floor(r() * 60)},${140 + Math.floor(r() * 50)},${0.12 + r() * 0.15})`; g.beginPath(); g.ellipse(x, y, w, H * 0.008 + r() * H * 0.01, 0, 0, Math.PI * 2); g.fill(); }
  // distant skyline + Sky Tower
  skyline(g, W * 0.48, hz, r, 'rgba(70,30,90,0.9)', { x0: -10, x1: W * 0.45, hMin: 20, hVar: H * 0.22, wMin: 18, wVar: 40, lit: 0.12 });
  const tx = W * 0.2;
  g.fillStyle = 'rgba(60,24,80,0.95)';
  g.fillRect(tx - 4, hz - H * 0.42, 8, H * 0.42);
  g.beginPath(); g.ellipse(tx, hz - H * 0.36, H * 0.03, H * 0.014, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(tx - 1.5, hz - H * 0.52, 3, H * 0.1);
  glow(g, tx, hz - H * 0.36, H * 0.04, 'rgba(255,220,160,0.5)');
  glow(g, tx, hz - H * 0.52, H * 0.012, 'rgba(255,40,40,0.9)');
  // Ferris wheel on the pier
  const fx = W * 0.83, fy = hz - H * 0.17, fr = H * 0.13;
  g.strokeStyle = 'rgba(55,20,70,0.95)'; g.lineWidth = 3;
  g.beginPath(); g.arc(fx, fy, fr, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx + Math.cos(a) * fr, fy + Math.sin(a) * fr); g.stroke(); }
  g.beginPath(); g.moveTo(fx - fr * 0.4, hz); g.lineTo(fx, fy); g.lineTo(fx + fr * 0.4, hz); g.stroke();
  for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; glow(g, fx + Math.cos(a) * fr, fy + Math.sin(a) * fr, 7, k % 3 ? 'rgba(255,120,220,0.9)' : 'rgba(120,230,255,0.9)'); }
  g.fillStyle = 'rgba(45,16,60,0.95)'; g.fillRect(fx - W * 0.12, hz - 6, W * 0.24, 6);
  // ocean
  g.fillStyle = vgrad(g, 0, hz, H, [[0, '#e5646a'], [0.12, '#8a3a72'], [0.45, '#3a1d55'], [1, '#120c2a']]); g.fillRect(0, hz, W, H - hz);
  for (let k = 0; k < 140; k++) {
    const yy = hz + Math.pow(r(), 1.7) * (H - hz) * 0.75, spread = (yy - hz) * 0.9 + 10;
    const xx = sx + (r() - 0.5) * spread, w = (8 + r() * 40) * (1 + (yy - hz) / H * 3);
    g.fillStyle = `rgba(255,${190 + Math.floor(r() * 50)},${120 + Math.floor(r() * 50)},${0.25 + r() * 0.45})`;
    g.fillRect(xx - w / 2, yy, w, 1.5 + r() * 1.5);
  }
  glow(g, sx, hz + H * 0.08, H * 0.25, 'rgba(255,120,90,0.25)');
  // coastal road + car with light trails
  const ry = H * 0.86;
  g.fillStyle = '#0b0718'; g.fillRect(0, ry - H * 0.035, W, H);
  g.fillStyle = 'rgba(255,190,120,0.25)'; g.fillRect(0, ry - H * 0.036, W, 2);
  for (let k = 0; k < 3; k++) { const yy = ry - H * 0.012 + k * 3; const gr = g.createLinearGradient(W * 0.05, 0, W * 0.5, 0); gr.addColorStop(0, 'rgba(255,40,60,0)'); gr.addColorStop(1, 'rgba(255,60,70,0.9)'); g.fillStyle = gr; g.fillRect(W * 0.05, yy, W * 0.45, 2); }
  car(g, W * 0.56, ry + H * 0.004, H * 0.0011, '#1a0f25', 1);
  glow(g, W * 0.56 - H * 0.115, ry - H * 0.02, H * 0.03, 'rgba(255,40,60,0.9)');
  glow(g, W * 0.56 + H * 0.118, ry - H * 0.022, H * 0.06, 'rgba(255,230,190,0.55)');
  // palms framing the shot
  palm(g, W * 0.06, H * 1.02, H * 0.78, 0.18, '#08040f', r);
  palm(g, W * 0.15, H * 1.04, H * 0.58, 0.32, '#0c0616', r);
  palm(g, W * 0.95, H * 1.03, H * 0.82, -0.2, '#08040f', r);
  // gulls
  g.strokeStyle = 'rgba(30,10,40,0.8)'; g.lineWidth = 2;
  for (let k = 0; k < 6; k++) { const x = W * (0.35 + r() * 0.3), y = H * (0.2 + r() * 0.15), s = 6 + r() * 8; g.beginPath(); g.moveTo(x - s, y); g.quadraticCurveTo(x - s * 0.4, y - s * 0.6, x, y); g.quadraticCurveTo(x + s * 0.4, y - s * 0.6, x + s, y); g.stroke(); }
}

function paintNeon(g, W, H) {
  const r = rng(23);
  g.fillStyle = vgrad(g, 0, 0, H * 0.55, [[0, '#04051a'], [0.6, '#160a3a'], [1, '#3a1458']]); g.fillRect(0, 0, W, H);
  stars(g, W, H, 160, r, H * 0.35);
  const vx = W * 0.52, vy = H * 0.5;
  // building walls in one-point perspective with lit windows and neon signs
  const side = (left) => {
    const xEdge = left ? 0 : W, xIn = left ? vx - W * 0.09 : vx + W * 0.09;
    for (let b = 0; b < 7; b++) {
      const t0 = b / 7, t1 = (b + 1) / 7;
      const x0 = xEdge + (xIn - xEdge) * Math.pow(t0, 0.72), x1 = xEdge + (xIn - xEdge) * Math.pow(t1, 0.72);
      const topOff = (r() * 0.25 + 0.05) * H;
      const yT0 = H * 0.02 + topOff * (1 - t0) + (vy - H * 0.35) * t0, yT1 = H * 0.02 + topOff * (1 - t1) + (vy - H * 0.35) * t1;
      const yB0 = H + (vy + H * 0.02 - H) * Math.pow(t0, 0.72), yB1 = H + (vy + H * 0.02 - H) * Math.pow(t1, 0.72);
      const shade = 18 + b * 4;
      g.fillStyle = `rgb(${shade},${shade - 6},${shade + 22})`;
      g.beginPath(); g.moveTo(x0, yT0); g.lineTo(x1, yT1); g.lineTo(x1, yB1); g.lineTo(x0, yB0); g.closePath(); g.fill();
      // windows
      for (let wy = 0.08; wy < 0.82; wy += 0.075) for (let wx = 0.1; wx < 0.9; wx += 0.22) {
        if (r() < 0.45) continue;
        const xa = x0 + (x1 - x0) * wx, xb = x0 + (x1 - x0) * (wx + 0.12);
        const ya = yT0 + (yB0 - yT0) * wy, yb = yT0 + (yB0 - yT0) * (wy + 0.04), ya2 = yT1 + (yB1 - yT1) * wy;
        const k = (ya2 - ya) * ((wx + 0.06));
        g.fillStyle = r() < 0.8 ? `rgba(255,${170 + Math.floor(r() * 60)},${100 + Math.floor(r() * 60)},${0.4 + r() * 0.5})` : 'rgba(140,200,255,0.7)';
        g.fillRect(xa, ya + k, xb - xa, yb - ya);
      }
      // neon sign on some bays
      if (r() < 0.6) {
        const cols = ['#ff3fd0', '#3ff0ff', '#ffd23f', '#7dff6b', '#ff6b3f', '#b48cff'];
        const c = cols[Math.floor(r() * cols.length)];
        const xa = Math.min(x0, x1), xw = Math.abs(x1 - x0);
        const xs = xa + xw * 0.25, ys = yT0 + (yB0 - yT0) * (0.45 + r() * 0.2), w = xw * 0.5, h = Math.max(10, (yB0 - yT0) * 0.08);
        g.save(); g.shadowColor = c; g.shadowBlur = 24; g.strokeStyle = c; g.lineWidth = Math.max(2, h * 0.12);
        g.strokeRect(xs, ys, w, h);
        g.fillStyle = c; g.font = `800 ${Math.floor(h * 0.62)}px "Big Shoulders Display", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(['BAR', 'TACO', 'NEON', '24H', 'VINYL', 'CLUB', 'MOTEL', 'TATTOO'][Math.floor(r() * 8)], xs + w / 2, ys + h / 2 + 1);
        g.restore();
        glow(g, xs + w / 2, ys + h / 2, w * 0.9, hexA(c, 0.35));
      }
    }
  };
  side(true); side(false);
  // street
  g.fillStyle = vgrad(g, 0, vy, H, [[0, '#120b24'], [1, '#05040c']]);
  g.beginPath(); g.moveTo(vx - W * 0.09, vy + H * 0.02); g.lineTo(vx + W * 0.09, vy + H * 0.02); g.lineTo(W * 1.2, H); g.lineTo(-W * 0.2, H); g.closePath(); g.fill();
  // wet reflections of the neon
  for (let k = 0; k < 70; k++) {
    const x = vx + (r() - 0.5) * W * 1.1 * (0.3 + r()), y0 = vy + H * 0.05 + r() * H * 0.4;
    const c = ['255,63,208', '63,240,255', '255,210,63', '125,255,107', '255,170,90'][Math.floor(r() * 5)];
    const gr = g.createLinearGradient(0, y0, 0, y0 + H * 0.12); gr.addColorStop(0, `rgba(${c},0.35)`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.fillRect(x, y0, 2 + r() * 5, H * 0.12);
  }
  // lane dashes
  g.fillStyle = 'rgba(255,220,150,0.5)';
  for (let k = 0; k < 9; k++) { const t = k / 9, t2 = (k + 0.5) / 9; const ya = vy + H * 0.03 + (H - vy) * t * t, yb = vy + H * 0.03 + (H - vy) * t2 * t2; const w0 = 1 + t * 10, w1 = 1 + t2 * 10; g.beginPath(); g.moveTo(vx - w0, ya); g.lineTo(vx + w0, ya); g.lineTo(vx + w1, yb); g.lineTo(vx - w1, yb); g.fill(); }
  // string lights zig-zagging across the street
  for (let k = 0; k < 7; k++) {
    const t = k / 7, depth = Math.pow(1 - t, 1.8);
    const y = vy - H * 0.3 * (0.25 + depth * 0.75) + H * 0.05;
    const xa = vx - W * (0.1 + depth * 0.62), xb = vx + W * (0.1 + depth * 0.62);
    const sag = H * 0.06 * (0.3 + depth);
    g.strokeStyle = 'rgba(20,16,30,0.9)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(xa, y); g.quadraticCurveTo(vx, y + sag * 2, xb, y + (k % 2 ? 12 : -12) * depth); g.stroke();
    const n = Math.floor(10 + depth * 26);
    for (let j = 1; j < n; j++) {
      const u = j / n, iu = 1 - u;
      const px = iu * iu * xa + 2 * iu * u * vx + u * u * xb, py = iu * iu * y + 2 * iu * u * (y + sag * 2) + u * u * (y + (k % 2 ? 12 : -12) * depth);
      const c = ['rgba(255,214,140,1)', 'rgba(255,170,110,1)', 'rgba(255,240,200,1)', 'rgba(255,150,150,1)'][j % 4];
      glow(g, px, py + 3, 3 + depth * 9, c, 0.9);
    }
  }
  haze(g, W, vy + H * 0.02, H * 0.12, 'rgba(255,90,180,0.4)', 0.5);
  // the protagonist
  person(g, vx + W * 0.16, H * 0.97, H * 0.0034, '#07060d', '#3ff0ff', 1);
  g.save(); g.globalAlpha = 0.35; g.fillStyle = '#000'; g.beginPath(); g.ellipse(vx + W * 0.16, H * 0.972, H * 0.05, H * 0.01, 0, 0, Math.PI * 2); g.fill(); g.restore();
  glow(g, vx + W * 0.07 - H * 0.12, H * 0.5, H * 0.18, 'rgba(255,63,208,0.25)');
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

function paintPort(g, W, H) {
  const r = rng(37);
  const hz = H * 0.66;
  g.fillStyle = vgrad(g, 0, 0, hz, [[0, '#0c1c33'], [0.45, '#1f4a6b'], [0.75, '#e0805a'], [1, '#ffcc80']]); g.fillRect(0, 0, W, hz);
  glow(g, W * 0.18, hz - H * 0.04, H * 0.5, 'rgba(255,170,100,0.45)');
  // sea
  g.fillStyle = vgrad(g, 0, hz, H, [[0, '#7a5a5a'], [0.3, '#203a55'], [1, '#081320']]); g.fillRect(0, hz, W, H - hz);
  // the ship
  const sy = hz + H * 0.015;
  g.fillStyle = '#0e1d33';
  g.beginPath(); g.moveTo(W * 0.3, sy); g.lineTo(W * 0.92, sy); g.lineTo(W * 0.98, sy - H * 0.06); g.lineTo(W * 0.3, sy - H * 0.06); g.closePath(); g.fill();
  g.fillStyle = '#6b1f1a'; g.fillRect(W * 0.3, sy - H * 0.004, W * 0.62, H * 0.008);
  const cols = ['#b8312f', '#2a6db0', '#e0a526', '#2f8f4e', '#d6d6d0', '#7a3f8c', '#d9622b'];
  for (let x = W * 0.42; x < W * 0.9; x += W * 0.022) {
    const n = 2 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) { g.fillStyle = cols[Math.floor(r() * cols.length)]; g.fillRect(x, sy - H * 0.06 - (k + 1) * H * 0.022, W * 0.021, H * 0.021); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, sy - H * 0.06 - (k + 1) * H * 0.022, W * 0.004, H * 0.021); }
  }
  g.fillStyle = '#e8e6df'; g.fillRect(W * 0.32, sy - H * 0.19, W * 0.06, H * 0.13);
  for (let k = 0; k < 5; k++) for (let j = 0; j < 4; j++) if (r() < 0.7) { g.fillStyle = 'rgba(255,214,150,0.95)'; g.fillRect(W * 0.325 + j * W * 0.013, sy - H * 0.18 + k * H * 0.024, W * 0.007, H * 0.01); }
  g.fillStyle = '#c0392b'; g.fillRect(W * 0.305, sy - H * 0.23, W * 0.02, H * 0.07);
  g.fillStyle = '#f4f4f0'; g.font = `800 ${Math.floor(H * 0.022)}px "Big Shoulders Display", Impact, sans-serif`; g.fillText('SOLARA STAR', W * 0.8, sy - H * 0.018);
  // gantry cranes
  const crane = (x, s, c) => {
    g.strokeStyle = c; g.fillStyle = c; g.lineWidth = Math.max(2, 5 * s);
    const base = hz + H * 0.05;
    g.beginPath(); g.moveTo(x - 60 * s, base); g.lineTo(x - 50 * s, base - 260 * s); g.moveTo(x + 60 * s, base); g.lineTo(x + 50 * s, base - 260 * s); g.stroke();
    g.fillRect(x - 70 * s, base - 270 * s, 140 * s, 12 * s);
    g.fillRect(x - 180 * s, base - 300 * s, 520 * s, 10 * s);
    g.beginPath(); g.moveTo(x - 40 * s, base - 300 * s); g.lineTo(x, base - 400 * s); g.lineTo(x + 40 * s, base - 300 * s); g.stroke();
    g.lineWidth = Math.max(1, 1.5 * s);
    g.beginPath(); g.moveTo(x, base - 400 * s); g.lineTo(x + 330 * s, base - 300 * s); g.moveTo(x, base - 400 * s); g.lineTo(x - 170 * s, base - 300 * s); g.stroke();
    g.fillRect(x + 150 * s, base - 292 * s, 30 * s, 16 * s);
    g.fillRect(x + 164 * s, base - 276 * s, 2 * s, 90 * s);
    glow(g, x, base - 400 * s, 14 * s + 6, 'rgba(255,40,40,0.95)');
    glow(g, x + 330 * s, base - 300 * s, 10 * s + 4, 'rgba(255,40,40,0.9)');
  };
  crane(W * 0.45, H * 0.0012, '#0a1424');
  crane(W * 0.66, H * 0.0011, '#0b1628');
  crane(W * 0.86, H * 0.00095, '#0d182b');
  // quay + container stacks in front, lit by the sunset
  const qy = H * 0.8;
  g.fillStyle = '#10141c'; g.fillRect(0, qy, W, H - qy);
  let x = -W * 0.02;
  while (x < W * 0.62) {
    const w = W * (0.08 + r() * 0.05), n = 1 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const c = cols[Math.floor(r() * cols.length)], ch = H * 0.07;
      const yy = qy + H * 0.08 - (k + 1) * ch;
      g.fillStyle = c; g.fillRect(x, yy, w, ch - 2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; for (let rx = x + 4; rx < x + w; rx += 7) g.fillRect(rx, yy, 2, ch - 2);
      g.fillStyle = 'rgba(255,170,100,0.25)'; g.fillRect(x, yy, w * 0.12, ch - 2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + w * 0.88, yy, w * 0.12, ch - 2);
    }
    x += w + W * (0.004 + r() * 0.02);
  }
  // flood light beams
  for (const lx of [W * 0.7, W * 0.9]) {
    g.save(); g.globalCompositeOperation = 'lighter';
    const gr = g.createLinearGradient(lx, qy - H * 0.32, lx, qy + H * 0.1); gr.addColorStop(0, 'rgba(255,240,200,0.35)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(lx - 4, qy - H * 0.32); g.lineTo(lx + 4, qy - H * 0.32); g.lineTo(lx + W * 0.08, qy + H * 0.12); g.lineTo(lx - W * 0.08, qy + H * 0.12); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = '#0a0d14'; g.fillRect(lx - 2, qy - H * 0.32, 4, H * 0.32);
    glow(g, lx, qy - H * 0.32, H * 0.03, 'rgba(255,240,200,0.9)');
  }
  // a figure on the quay looking at the ship
  person(g, W * 0.74, H * 0.9, H * 0.0028, '#05070c', '#ffb36b', -1);
  haze(g, W, hz + H * 0.02, H * 0.05, 'rgba(255,190,140,0.5)', 0.6);
}

function paintTower(g, W, H) {
  const r = rng(51);
  g.fillStyle = vgrad(g, 0, 0, H, [[0, '#070b1f'], [0.45, '#13254a'], [0.8, '#2f4f7a'], [1, '#d07a5a']]); g.fillRect(0, 0, W, H);
  stars(g, W, H, 90, r, H * 0.3);
  // far skyline layer, near skyline layer with lit windows
  skyline(g, W, H * 0.86, r, '#16223f', { hMin: H * 0.1, hVar: H * 0.35, wMin: 30, wVar: 60, lit: 0.18 });
  // Sky Tower
  const tx = W * 0.5, base = H * 0.95;
  g.fillStyle = vgrad(g, 0, H * 0.2, base, [[0, '#9aa4b8'], [1, '#2a3550']]);
  g.beginPath(); g.moveTo(tx - W * 0.012, base); g.lineTo(tx - W * 0.008, H * 0.32); g.lineTo(tx + W * 0.008, H * 0.32); g.lineTo(tx + W * 0.012, base); g.closePath(); g.fill();
  g.fillStyle = '#cfd6e2'; g.beginPath(); g.ellipse(tx, H * 0.3, W * 0.034, H * 0.03, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,220,150,0.95)'; g.fillRect(tx - W * 0.034, H * 0.297, W * 0.068, H * 0.009);
  glow(g, tx, H * 0.3, W * 0.09, 'rgba(255,210,140,0.45)');
  g.fillStyle = '#c4ccd8'; g.fillRect(tx - 2, H * 0.08, 4, H * 0.2);
  glow(g, tx, H * 0.08, 16, 'rgba(255,40,40,1)');
  skyline(g, W, H * 1.02, r, '#0b1124', { hMin: H * 0.12, hVar: H * 0.48, wMin: 50, wVar: 110, lit: 0.22 });
  // police helicopter with a search light
  const hx = W * 0.74, hy = H * 0.2, s = H * 0.0013;
  g.save(); g.globalCompositeOperation = 'lighter';
  const gr = g.createLinearGradient(hx, hy, hx + W * 0.1, H); gr.addColorStop(0, 'rgba(200,225,255,0.45)'); gr.addColorStop(1, 'rgba(200,225,255,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(hx - 3, hy + 10 * s); g.lineTo(hx + 3, hy + 10 * s); g.lineTo(hx - W * 0.06, H); g.lineTo(hx - W * 0.24, H); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = '#05070f';
  g.beginPath(); g.ellipse(hx, hy, 46 * s, 18 * s, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(hx - 120 * s, hy - 6 * s, 80 * s, 8 * s);
  g.fillRect(hx - 126 * s, hy - 26 * s, 10 * s, 26 * s);
  g.fillRect(hx - 150 * s, hy - 34 * s, 300 * s, 3 * s);
  g.fillRect(hx - 30 * s, hy + 18 * s, 70 * s, 3 * s);
  glow(g, hx + 34 * s, hy - 4 * s, 18 * s, 'rgba(255,40,60,0.9)');
  glow(g, hx - 120 * s, hy - 26 * s, 14 * s, 'rgba(60,120,255,0.9)');
  // police lights on the street below
  for (let k = 0; k < 4; k++) { const x = W * (0.52 + k * 0.05), y = H * 0.97; glow(g, x, y, H * 0.05, k % 2 ? 'rgba(255,40,60,0.8)' : 'rgba(40,90,255,0.8)'); }
  haze(g, W, H * 0.9, H * 0.08, 'rgba(255,140,120,0.35)', 0.6);
}

// ---------------------------------------------------------------- loader ----------------------------------------------------------------
export class Loader {
  constructor() {
    this.el = document.getElementById('loader');
    if (!this.el) return;
    this.frac = 0; this.shown = 0; this.slide = -1; this.painted = 0;
    this.art = this.el.querySelector('.ld-art');
    this.canvases = [];
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    // the window can report 0 x 0 this early (hidden tab / embedded view): fall back to the screen size
    const vw = window.innerWidth || document.documentElement.clientWidth || (window.screen && screen.width) || 1600;
    const vh = window.innerHeight || document.documentElement.clientHeight || (window.screen && screen.height) || 900;
    const W = Math.round(Math.max(1100, Math.min(2200, vw * dpr * 1.12))), H = Math.round(Math.max(620, Math.min(1300, vh * dpr * 1.12)));
    this.W = W; this.H = H;
    for (let i = 0; i < SCENES.length; i++) {
      const c = document.createElement('canvas'); c.width = W; c.height = H; c.className = 'ld-slide';
      this.art.appendChild(c); this.canvases.push(c);
    }
    this.caption = this.el.querySelector('.ld-caption');
    this.tipEl = this.el.querySelector('.ld-tip span');
    this.barEl = this.el.querySelector('.ld-bar i');
    this.stepEl = this.el.querySelector('.ld-step');
    this.pctEl = this.el.querySelector('.ld-pct');
    this.tipI = Math.floor(Math.random() * TIPS.length);
    // the scenes are pictures (made with an image model); one that can't be loaded is painted procedurally instead
    this.loadArt();
    // nothing on screen after a moment (slow network): paint the first scene so the loader isn't empty
    this.firstTimer = setTimeout(() => { if (this.slide < 0) { this.paintScene(0); this.showSlide(0); } }, 1500);
    this.nextTip();
    this.tipTimer = setInterval(() => this.nextTip(), 4200);
    this.slideTimer = setInterval(() => this.showSlide((this.slide + 1) % SCENES.length), 6500);
    this.raf = requestAnimationFrame(() => this.tick());
    // fonts arrive a moment later: repaint the scenes that draw text
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.repaintText = true; });
  }
  loadArt() {
    SCENES.forEach((s, i) => {
      const c = this.canvases[i], urls = [ART[i], ART_REMOTE + ART[i]];
      const attempt = (k) => {
        if (k >= urls.length) { this.paintScene(i); if (this.slide < 0 && i === 0) this.showSlide(0); return; }
        const im = new Image();
        im.decoding = 'async';
        im.onload = () => {
          if (c.dataset.photo) return; // (a stand-in painting, if any, is simply painted over)
          const g = c.getContext('2d'), W = c.width, H = c.height;
          const sc = Math.max(W / im.width, H / im.height), w = im.width * sc, h = im.height * sc;
          g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
          g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
          c.dataset.ready = '1'; c.dataset.photo = '1';
          if (this.slide < 0 && i === 0) this.showSlide(0);
        };
        im.onerror = () => attempt(k + 1);
        im.src = urls[k];
      };
      attempt(0);
    });
  }
  paintScene(i) {
    const c = this.canvases[i];
    if (!c || c.dataset.ready) return;
    try { SCENES[i].paint(c.getContext('2d'), this.W, this.H); } catch (e) { console.warn('loader art', e); }
    c.dataset.ready = '1';
  }
  showSlide(i) {
    // a scene whose picture hasn't arrived yet is skipped this time round
    if (this.canvases[i] && !this.canvases[i].dataset.ready) return;
    this.slide = i;
    this.canvases.forEach((c, k) => {
      if (k === i) {
        c.classList.remove('on'); void c.offsetWidth; // restart the Ken Burns animation
        c.style.setProperty('--kx', `${(Math.random() - 0.5) * 6}%`); c.style.setProperty('--ky', `${(Math.random() - 0.5) * 4}%`);
        c.classList.add('on');
      } else c.classList.remove('on');
    });
    const s = SCENES[i];
    if (this.caption) {
      this.caption.classList.remove('in'); void this.caption.offsetWidth;
      this.caption.innerHTML = `<b>${s.title}</b><span>${s.sub}</span>`;
      this.caption.classList.add('in');
    }
  }
  nextTip() {
    if (!this.tipEl) return;
    this.tipI = (this.tipI + 1) % TIPS.length;
    const el = this.tipEl;
    el.classList.remove('in'); void el.offsetWidth;
    el.textContent = TIPS[this.tipI];
    el.classList.add('in');
  }
  progress(frac, text) {
    this.frac = Math.max(this.frac, frac);
    if (text && this.stepEl) this.stepEl.textContent = text;
  }
  tick() {
    if (!this.el || this.closed) return;
    // paint the remaining scenes one per frame while the city is being built
    if (this.repaintText) {
      this.repaintText = false;
      // (only the painted stand-ins draw text; pictures don't need it)
      for (const i of [1, 2]) { const c = this.canvases[i]; if (c && c.dataset.ready && !c.dataset.photo) { try { SCENES[i].paint(c.getContext('2d'), this.W, this.H); } catch (e) { /* ignore */ } } }
    }
    this.shown += (this.frac - this.shown) * 0.08;
    if (this.barEl) this.barEl.style.transform = `scaleX(${this.shown.toFixed(4)})`;
    if (this.pctEl) this.pctEl.textContent = `${Math.round(this.shown * 100)}%`;
    this.raf = requestAnimationFrame(() => this.tick());
  }
  // loading finished: "press any key" gate; onStart runs on the first key / click
  ready(onStart) {
    if (!this.el) { onStart && onStart(); return; }
    this.frac = 1;
    this.el.classList.add('ready');
    if (this.stepEl) this.stepEl.textContent = '준비 완료';
    const go = (e) => {
      if (this.closed) return;
      if (e && e.type === 'keydown' && (e.key === 'F5' || e.key === 'F12' || e.ctrlKey || e.metaKey)) return;
      this.closed = true;
      window.removeEventListener('keydown', go, true); this.el.removeEventListener('pointerdown', go, true);
      this.el.classList.add('leaving');
      try { onStart && onStart(); } catch (err) { console.warn(err); }
      setTimeout(() => this.destroy(), 1600);
    };
    window.addEventListener('keydown', go, true);
    this.el.addEventListener('pointerdown', go, true);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.tipTimer); clearInterval(this.slideTimer);
    if (this.el) this.el.remove();
    this.el = null;
  }
}
