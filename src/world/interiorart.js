// Interior art: everything printed, painted or lit that hangs in the shops - posters, framed pictures, TV and arcade
// screens, menu boards, signs (exit, toilets, staff only, opening hours), product labels, bottle labels, magazine
// covers, price strips, a clock, leaves for the pot plants - drawn once on one canvas atlas. All names are original.
// cells: art.uv(name, i) -> [u0, v0, u1, v1] (i wraps round the variants), art.count(name).
import * as THREE from 'three';
import { mulberry32 } from '../core/math.js';

const AW = 2048, AH = 3328, PAD = 4;
const KO = '"Black Han Sans", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
const KO_TXT = '"IBM Plex Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
const DISP = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';

function rr(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function grad(g, x0, y0, x1, y1, stops) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => gr.addColorStop(i / Math.max(1, stops.length - 1), c));
  return gr;
}
// text shrunk to fit maxW
function fit(g, text, x, y, size, maxW, font, weight = '') {
  let s = size;
  g.font = `${weight}${s}px ${font}`;
  while (g.measureText(text).width > maxW && s > 7) { s -= 1; g.font = `${weight}${s}px ${font}`; }
  g.fillText(text, x, y);
  return s;
}
// rows of tiny grey "small print" lines
function smallPrint(g, x, y, w, rows, col, rnd, gap = 5) {
  g.fillStyle = col;
  for (let i = 0; i < rows; i++) {
    let cx = x;
    while (cx < x + w - 6) { const lw = 6 + rnd() * 22; if (cx + lw > x + w) break; g.fillRect(cx, y + i * gap, lw, 2); cx += lw + 3 + rnd() * 3; }
  }
}
function grain(g, x, y, w, h, k, rnd) {
  const n = Math.floor(w * h * 0.02);
  for (let i = 0; i < n; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${k})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1, 1); }
}
function vignette(g, x, y, w, h, k = 0.35) {
  const gr = g.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.25, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${k})`);
  g.fillStyle = gr; g.fillRect(x, y, w, h);
}
function palm(g, x, y, h, col) {
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = Math.max(2, h * 0.045); g.lineCap = 'round';
  g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + h * 0.12, y - h * 0.5, x + h * 0.05, y - h); g.stroke();
  const tx = x + h * 0.05, ty = y - h;
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * 0.95 + (i / 6) * Math.PI * 0.9 + (i % 2) * 0.1, L = h * (0.42 + (i % 3) * 0.06);
    g.lineWidth = Math.max(1.5, h * 0.03);
    g.beginPath(); g.moveTo(tx, ty);
    g.quadraticCurveTo(tx + Math.cos(a) * L * 0.6, ty + Math.sin(a) * L * 0.6 - L * 0.12, tx + Math.cos(a) * L, ty + Math.sin(a) * L + L * 0.25);
    g.stroke();
  }
}
function skyline(g, x, y, w, h, col, rnd, lit = null) {
  let cx = x;
  while (cx < x + w) {
    const bw = w * (0.05 + rnd() * 0.08), bh = h * (0.3 + rnd() * 0.7);
    g.fillStyle = col; g.fillRect(cx, y - bh, bw + 1, bh);
    if (lit) for (let wy = y - bh + 4; wy < y - 3; wy += 5) for (let wx = cx + 2; wx < cx + bw - 2; wx += 4) if (rnd() < 0.35) { g.fillStyle = lit; g.fillRect(wx, wy, 2, 2); }
    cx += bw;
  }
}

// ---------- posters (portrait 2:3) ----------
const POSTERS = [
  { bg: ['#ff7e5f', '#feb47b', '#3a1c71'], art: 'palms', title: '마지막 여름', sub: 'THE LAST SUMMER', fg: '#fff6e8', credit: true },
  { bg: ['#0f2027', '#203a43', '#2c5364'], art: 'moon', title: '밤의 도시', sub: '12월 대개봉', fg: '#e8f6ff', credit: true },
  { bg: ['#ff0080', '#7928ca'], art: 'shapes', title: 'SUNWAVE', sub: '12.20 루나 아레나 라이브', fg: '#ffffff' },
  { bg: ['#d31027', '#5c0a1a'], art: 'bottle', title: '솔라라 콜라', sub: '태양을 한 모금', fg: '#fff3e0' },
  { bg: ['#43cea2', '#185a9d'], art: 'island', title: '루나 아일랜드', sub: '다리 건너 10분, 밤이 시작되는 곳', fg: '#ffffff' },
  { bg: ['#f5f0e8', '#e6dccb'], art: 'abstract', title: '색과 형태', sub: '솔라라 시립미술관 기획전', fg: '#1d1d1f' },
  { bg: ['#141414', '#2b0a0a'], art: 'slash', title: '한 세트 더', sub: 'NO PAIN NO GAIN', fg: '#ff3d3d' },
  { bg: ['#0b1f3a', '#163d6b'], art: 'graph', title: '정기예금 연 3.8%', sub: '베이 트러스트 · 12개월', fg: '#ffd36b' },
  { bg: ['#ffffff', '#e3f4ea'], art: 'cross', title: '독감 예방접종', sub: '약사에게 문의하세요', fg: '#14935a' },
  { bg: ['#00c6ff', '#0052d4'], art: 'wave', title: '서핑 레슨', sub: '초보 환영 · 코랄 비치 매일 오전', fg: '#ffffff' },
  { bg: ['#6b4423', '#2b1a10'], art: 'cup', title: '시나몬 라떼', sub: '겨울 시즌 한정 메뉴', fg: '#ffe2b3' },
  { bg: ['#f7b733', '#fc4a1a'], art: 'notes', title: '재즈 나이트', sub: '매주 금요일 밤 9시', fg: '#1a0a00' },
];
function drawPoster(g, x, y, w, h, i) {
  const P = POSTERS[i], rnd = mulberry32(900 + i * 17);
  g.fillStyle = grad(g, x, y, x, y + h, P.bg); g.fillRect(x, y, w, h);
  const cx = x + w / 2, ay = y + h * 0.42;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  switch (P.art) {
    case 'palms': {
      g.fillStyle = 'rgba(255,240,200,0.9)'; g.beginPath(); g.arc(cx, ay + 10, w * 0.22, 0, 7); g.fill();
      g.fillStyle = '#2a0f3a'; g.fillRect(x, ay + h * 0.12, w, h);
      palm(g, x + w * 0.22, ay + h * 0.14, h * 0.36, '#1a0626'); palm(g, x + w * 0.78, ay + h * 0.14, h * 0.28, '#1a0626');
      for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(255,200,150,${0.5 - k * 0.07})`; g.fillRect(cx - 30 + k * 4, ay + h * 0.15 + k * 6, 60 - k * 8, 2); }
      break;
    }
    case 'moon': {
      g.fillStyle = '#f2f4e8'; g.beginPath(); g.arc(cx + w * 0.12, ay - h * 0.08, w * 0.2, 0, 7); g.fill();
      g.fillStyle = '#203a43'; g.beginPath(); g.arc(cx + w * 0.2, ay - h * 0.11, w * 0.17, 0, 7); g.fill();
      skyline(g, x, ay + h * 0.2, w, h * 0.28, '#06121a', rnd, '#ffcf6b');
      g.fillStyle = 'rgba(255,207,107,0.15)'; g.fillRect(x, ay + h * 0.2, w, 3);
      break;
    }
    case 'shapes': {
      g.globalAlpha = 0.85;
      g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(cx - w * 0.12, ay - 10, w * 0.24, 0, 7); g.fill();
      g.fillStyle = '#3dd6ff'; g.beginPath(); g.moveTo(cx + w * 0.3, ay - h * 0.2); g.lineTo(cx + w * 0.42, ay + h * 0.12); g.lineTo(cx - w * 0.02, ay + h * 0.1); g.closePath(); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(cx + 6, ay + 8, w * 0.31, 0, 7); g.stroke();
      g.globalAlpha = 1;
      break;
    }
    case 'bottle': {
      g.fillStyle = 'rgba(255,255,255,0.12)'; for (let k = 0; k < 9; k++) { g.save(); g.translate(cx, ay); g.rotate(k * 0.7); g.fillRect(-2, 0, 4, h * 0.6); g.restore(); }
      g.fillStyle = '#3a0a10'; rr(g, cx - w * 0.11, ay - h * 0.16, w * 0.22, h * 0.36, 16); g.fill(); rr(g, cx - w * 0.045, ay - h * 0.27, w * 0.09, h * 0.14, 6); g.fill();
      g.fillStyle = '#fff'; g.fillRect(cx - w * 0.11, ay - h * 0.04, w * 0.22, h * 0.07);
      g.fillStyle = '#d31027'; g.font = `bold ${Math.round(h * 0.035)}px ${DISP}`; g.textAlign = 'center'; g.fillText('COLA', cx, ay + h * 0.006);
      break;
    }
    case 'island': {
      g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(x + w * 0.75, y + h * 0.18, w * 0.09, 0, 7); g.fill();
      g.fillStyle = '#e8d29a'; g.beginPath(); g.ellipse(cx, ay + h * 0.12, w * 0.36, h * 0.045, 0, 0, 7); g.fill();
      g.fillStyle = '#2f8a5a'; g.beginPath(); g.ellipse(cx - 8, ay + h * 0.09, w * 0.24, h * 0.06, 0, Math.PI, 0); g.fill();
      palm(g, cx + w * 0.1, ay + h * 0.1, h * 0.2, '#14402a');
      g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2;
      for (let k = 0; k < 5; k++) { g.beginPath(); for (let px = 0; px <= w; px += 8) g.lineTo(x + px, ay + h * (0.2 + k * 0.035) + Math.sin(px * 0.08 + k) * 3); g.stroke(); }
      break;
    }
    case 'abstract': {
      g.fillStyle = '#e4572e'; g.beginPath(); g.arc(cx - w * 0.1, ay - h * 0.04, w * 0.22, 0, 7); g.fill();
      g.fillStyle = '#17bebb'; g.fillRect(cx - w * 0.02, ay - h * 0.02, w * 0.32, h * 0.2);
      g.fillStyle = '#ffc914'; g.beginPath(); g.arc(cx + w * 0.22, ay - h * 0.14, w * 0.08, 0, 7); g.fill();
      g.strokeStyle = '#1d1d1f'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + w * 0.1, ay + h * 0.22); g.lineTo(x + w * 0.9, ay - h * 0.2); g.stroke();
      break;
    }
    case 'slash': {
      g.fillStyle = '#ff3d3d'; g.save(); g.translate(cx, ay); g.rotate(-0.5);
      g.fillRect(-w, -h * 0.05, w * 2, h * 0.1); g.fillStyle = 'rgba(255,61,61,0.35)'; g.fillRect(-w, h * 0.08, w * 2, h * 0.03); g.restore();
      g.fillStyle = '#e8e8e8'; rr(g, cx - w * 0.3, ay - 8, w * 0.6, 16, 8); g.fill();
      g.fillStyle = '#2b2b2b'; for (const s of [-1, 1]) { rr(g, cx + s * w * 0.26 - 9, ay - 26, 18, 52, 5); g.fill(); rr(g, cx + s * w * 0.34 - 7, ay - 20, 14, 40, 4); g.fill(); }
      break;
    }
    case 'graph': {
      const gx = x + w * 0.15, gy = ay + h * 0.15;
      for (let k = 0; k < 6; k++) { const bh = h * (0.05 + k * 0.045); g.fillStyle = k === 5 ? '#ffd36b' : 'rgba(255,211,107,0.45)'; g.fillRect(gx + k * w * 0.12, gy - bh, w * 0.08, bh); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.moveTo(gx, gy - h * 0.06);
      for (let k = 1; k < 6; k++) g.lineTo(gx + k * w * 0.12 + w * 0.04, gy - h * (0.07 + k * 0.05)); g.stroke();
      break;
    }
    case 'cross': {
      g.fillStyle = '#14935a'; const s = w * 0.12;
      g.fillRect(cx - s / 2, ay - s * 1.5, s, s * 3); g.fillRect(cx - s * 1.5, ay - s / 2, s * 3, s);
      g.strokeStyle = 'rgba(20,147,90,0.25)'; g.lineWidth = 6; g.beginPath(); g.arc(cx, ay, s * 2.3, 0, 7); g.stroke();
      break;
    }
    case 'wave': {
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath(); g.moveTo(x, ay + h * 0.2);
      g.bezierCurveTo(x + w * 0.3, ay + h * 0.2, x + w * 0.35, ay - h * 0.25, x + w * 0.75, ay - h * 0.18);
      g.bezierCurveTo(x + w * 0.55, ay - h * 0.1, x + w * 0.6, ay + h * 0.05, x + w, ay + h * 0.08);
      g.lineTo(x + w, ay + h * 0.3); g.lineTo(x, ay + h * 0.3); g.closePath(); g.fill();
      g.fillStyle = '#ff7a3d'; g.save(); g.translate(cx - w * 0.05, ay - h * 0.02); g.rotate(-0.6); g.beginPath(); g.ellipse(0, 0, w * 0.04, h * 0.11, 0, 0, 7); g.fill(); g.restore();
      break;
    }
    case 'cup': {
      g.strokeStyle = 'rgba(255,226,179,0.6)'; g.lineWidth = 3;
      for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(cx + k * 14, ay - h * 0.1); g.bezierCurveTo(cx + k * 14 - 10, ay - h * 0.16, cx + k * 14 + 10, ay - h * 0.2, cx + k * 14, ay - h * 0.26); g.stroke(); }
      g.fillStyle = '#f5ead8'; g.beginPath(); g.moveTo(cx - w * 0.2, ay - h * 0.08); g.lineTo(cx + w * 0.2, ay - h * 0.08); g.lineTo(cx + w * 0.15, ay + h * 0.13); g.lineTo(cx - w * 0.15, ay + h * 0.13); g.closePath(); g.fill();
      g.strokeStyle = '#f5ead8'; g.lineWidth = 7; g.beginPath(); g.arc(cx + w * 0.22, ay, w * 0.07, -1.2, 1.2); g.stroke();
      g.fillStyle = '#c98a4b'; g.beginPath(); g.ellipse(cx, ay - h * 0.08, w * 0.2, h * 0.02, 0, 0, 7); g.fill();
      break;
    }
    case 'notes': {
      g.fillStyle = '#1a0a00';
      for (let k = 0; k < 5; k++) {
        const nx = x + w * (0.18 + k * 0.16), ny = ay + Math.sin(k * 1.7) * h * 0.08;
        g.beginPath(); g.ellipse(nx, ny, 9, 6.5, -0.4, 0, 7); g.fill(); g.fillRect(nx + 6, ny - 40, 3, 40);
        if (k % 2) g.fillRect(nx + 6, ny - 40, 18, 5);
      }
      g.strokeStyle = 'rgba(26,10,0,0.4)'; g.lineWidth = 1.5;
      for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(x, ay - 30 + k * 12); g.lineTo(x + w, ay - 30 + k * 12); g.stroke(); }
      break;
    }
  }
  g.restore();
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = P.fg;
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 6;
  fit(g, P.title, cx, y + h * 0.8, Math.round(h * 0.085), w * 0.88, /[가-힣]/.test(P.title) ? KO : DISP, /[가-힣]/.test(P.title) ? '' : '900 ');
  g.shadowBlur = 0;
  g.globalAlpha = 0.85; fit(g, P.sub, cx, y + h * 0.865, Math.round(h * 0.034), w * 0.86, KO_TXT, '500 '); g.globalAlpha = 1;
  if (P.credit) smallPrint(g, x + w * 0.12, y + h * 0.91, w * 0.76, 3, 'rgba(255,255,255,0.45)', rnd, 6);
  else smallPrint(g, x + w * 0.25, y + h * 0.93, w * 0.5, 1, 'rgba(0,0,0,0.25)', rnd);
  vignette(g, x, y, w, h, 0.18);
}

// ---------- framed pictures (landscape 4:3) ----------
function drawPicture(g, x, y, w, h, i) {
  const rnd = mulberry32(1300 + i * 31);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  switch (i % 8) {
    case 0: { // sunset over the sea
      g.fillStyle = grad(g, x, y, x, y + h * 0.6, ['#2b1d4a', '#c4587a', '#f2a96b', '#ffd9a0']); g.fillRect(x, y, w, h * 0.6);
      g.fillStyle = '#fff1c9'; g.beginPath(); g.arc(x + w * 0.62, y + h * 0.56, h * 0.13, 0, 7); g.fill();
      g.fillStyle = grad(g, x, y + h * 0.6, x, y + h, ['#3a2f5a', '#1d1834']); g.fillRect(x, y + h * 0.6, w, h * 0.4);
      for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(255,217,160,${0.55 - k * 0.035})`; const lw = h * 0.25 * (1 - k * 0.05); g.fillRect(x + w * 0.62 - lw / 2 + (rnd() - 0.5) * 6, y + h * 0.62 + k * h * 0.026, lw, 2); }
      break;
    }
    case 1: { // beach and palms
      g.fillStyle = grad(g, x, y, x, y + h * 0.5, ['#7fc4e8', '#cfeaf6']); g.fillRect(x, y, w, h * 0.5);
      g.fillStyle = '#2a8fa0'; g.fillRect(x, y + h * 0.5, w, h * 0.18); g.fillStyle = '#58c2c9'; g.fillRect(x, y + h * 0.64, w, h * 0.05);
      g.fillStyle = '#ead6a6'; g.fillRect(x, y + h * 0.68, w, h * 0.32);
      palm(g, x + w * 0.2, y + h * 0.85, h * 0.62, '#1f3b2a'); palm(g, x + w * 0.32, y + h * 0.82, h * 0.45, '#2a4a34');
      g.fillStyle = 'rgba(255,255,255,0.8)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(x + w * (0.55 + k * 0.14), y + h * (0.14 + (k % 2) * 0.06), w * 0.07, h * 0.03, 0, 0, 7); g.fill(); }
      break;
    }
    case 2: { // overlapping circles
      g.fillStyle = '#efe6d2'; g.fillRect(x, y, w, h);
      g.globalAlpha = 0.85;
      for (const [cx, cy, r, c] of [[0.38, 0.5, 0.3, '#e4572e'], [0.58, 0.45, 0.26, '#1f3a5f'], [0.5, 0.62, 0.18, '#f2c14e']]) { g.fillStyle = c; g.beginPath(); g.arc(x + w * cx, y + h * cy, h * r, 0, 7); g.fill(); }
      g.globalAlpha = 1; break;
    }
    case 3: { // city at night
      g.fillStyle = grad(g, x, y, x, y + h, ['#0b1026', '#1f2a5a', '#3a2f5a']); g.fillRect(x, y, w, h);
      for (let k = 0; k < 40; k++) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(x + rnd() * w, y + rnd() * h * 0.4, 1, 1); }
      skyline(g, x, y + h * 0.82, w, h * 0.6, '#070a18', rnd, '#ffd27a');
      g.fillStyle = '#0a0f22'; g.fillRect(x, y + h * 0.82, w, h * 0.18);
      for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(255,210,122,${rnd() * 0.4})`; g.fillRect(x + rnd() * w, y + h * (0.84 + rnd() * 0.14), 2 + rnd() * 6, 1); }
      break;
    }
    case 4: { // black and white harbour photo
      g.fillStyle = grad(g, x, y, x, y + h, ['#d8d8d4', '#a8a8a4', '#6a6a68']); g.fillRect(x, y, w, h);
      g.fillStyle = '#3a3a3a'; g.fillRect(x, y + h * 0.66, w, h * 0.34);
      g.fillStyle = '#1e1e1e'; g.beginPath(); g.moveTo(x + w * 0.25, y + h * 0.66); g.lineTo(x + w * 0.7, y + h * 0.66); g.lineTo(x + w * 0.64, y + h * 0.74); g.lineTo(x + w * 0.3, y + h * 0.74); g.closePath(); g.fill();
      g.fillRect(x + w * 0.45, y + h * 0.3, 3, h * 0.36); g.fillRect(x + w * 0.38, y + h * 0.42, 2, h * 0.24);
      g.strokeStyle = '#1e1e1e'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + w * 0.46, y + h * 0.3); g.lineTo(x + w * 0.68, y + h * 0.65); g.moveTo(x + w * 0.46, y + h * 0.3); g.lineTo(x + w * 0.27, y + h * 0.65); g.stroke();
      grain(g, x, y, w, h, 0.18, rnd); break;
    }
    case 5: { // flowers in a vase
      g.fillStyle = grad(g, x, y, x + w, y + h, ['#e8dccb', '#c9b9a0']); g.fillRect(x, y, w, h);
      g.fillStyle = '#4a6a8a'; g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.78, w * 0.1, h * 0.17, 0, 0, 7); g.fill();
      for (let k = 0; k < 13; k++) { const a = -Math.PI / 2 + (rnd() - 0.5) * 2.2, L = h * (0.3 + rnd() * 0.18); const fx = x + w * 0.5 + Math.cos(a) * L, fy = y + h * 0.66 + Math.sin(a) * L; g.strokeStyle = '#4a6a3a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + w * 0.5, y + h * 0.66); g.lineTo(fx, fy); g.stroke(); g.fillStyle = ['#d23b5c', '#f4a6b8', '#ffffff', '#ffd36b'][k % 4]; g.beginPath(); g.arc(fx, fy, 5 + rnd() * 5, 0, 7); g.fill(); }
      break;
    }
    case 6: { // mountains over a lake
      g.fillStyle = grad(g, x, y, x, y + h * 0.55, ['#9cc9e6', '#e6f1f6']); g.fillRect(x, y, w, h * 0.55);
      for (const [c, k, s] of [['#7a8fa6', 0.3, 0.55], ['#4f6a7a', 0.42, 0.42]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x, y + h * 0.55); for (let px = 0; px <= w; px += 10) g.lineTo(x + px, y + h * (k + 0.55 - s) + Math.abs(Math.sin(px * 0.025 + k * 9)) * h * 0.18); g.lineTo(x + w, y + h * 0.55); g.closePath(); g.fill(); }
      g.fillStyle = grad(g, x, y + h * 0.55, x, y + h, ['#5d7f94', '#2f4a5a']); g.fillRect(x, y + h * 0.55, w, h * 0.45);
      g.fillStyle = '#2e4a2e'; g.fillRect(x, y + h * 0.53, w, h * 0.03); break;
    }
    default: { // geometric
      g.fillStyle = '#f4efe4'; g.fillRect(x, y, w, h);
      g.fillStyle = '#c8281e'; g.fillRect(x + w * 0.1, y + h * 0.15, w * 0.32, h * 0.5);
      g.fillStyle = '#1f4e8c'; g.beginPath(); g.arc(x + w * 0.65, y + h * 0.4, h * 0.22, 0, 7); g.fill();
      g.fillStyle = '#f2c14e'; g.beginPath(); g.moveTo(x + w * 0.45, y + h * 0.85); g.lineTo(x + w * 0.85, y + h * 0.85); g.lineTo(x + w * 0.65, y + h * 0.55); g.closePath(); g.fill();
      g.fillStyle = '#1d1d1f'; g.fillRect(x + w * 0.1, y + h * 0.7, w * 0.3, 4);
    }
  }
  g.restore();
}

// ---------- TV / monitor pictures (16:9) ----------
function drawTV(g, x, y, w, h, i) {
  const rnd = mulberry32(1700 + i * 13);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  switch (i % 10) {
    case 0: { // news
      g.fillStyle = grad(g, x, y, x + w, y + h, ['#0d2b5e', '#1d4f9a']); g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.08)'; for (let k = 0; k < 8; k++) g.fillRect(x + k * w / 8, y, 1, h * 0.7);
      g.fillStyle = '#d8c2a8'; g.beginPath(); g.arc(x + w * 0.35, y + h * 0.36, h * 0.12, 0, 7); g.fill();
      g.fillStyle = '#1a1a22'; g.beginPath(); g.ellipse(x + w * 0.35, y + h * 0.72, h * 0.25, h * 0.2, 0, Math.PI, 0); g.fill();
      g.fillStyle = '#c8281e'; g.fillRect(x, y + h * 0.72, w * 0.22, h * 0.12); g.fillStyle = '#f2f2f2'; g.fillRect(x + w * 0.22, y + h * 0.72, w * 0.78, h * 0.12);
      g.fillStyle = '#0d1a33'; g.fillRect(x, y + h * 0.84, w, h * 0.16);
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left';
      g.font = `${Math.round(h * 0.085)}px ${KO}`; g.fillText('속보', x + w * 0.04, y + h * 0.78);
      g.fillStyle = '#111'; fit(g, '솔라라 베이 해안도로 추격전… 경찰 헬기 출동', x + w * 0.25, y + h * 0.78, Math.round(h * 0.075), w * 0.72, KO_TXT, '700 ');
      g.fillStyle = '#cfd8e6'; fit(g, '날씨 맑음 27°  ·  루나 대교 정체  ·  주식 +1.2%', x + w * 0.04, y + h * 0.92, Math.round(h * 0.06), w * 0.92, KO_TXT, '500 ');
      g.fillStyle = '#fff'; g.font = `bold ${Math.round(h * 0.07)}px ${DISP}`; g.fillText('SBN 24', x + w * 0.8, y + h * 0.1);
      break;
    }
    case 1: { // football
      for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#2f8a3a' : '#38a046'; g.fillRect(x + k * w / 8, y, w / 8 + 1, h); }
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2; g.strokeRect(x + w * 0.05, y + h * 0.12, w * 0.9, h * 0.8);
      g.beginPath(); g.moveTo(x + w / 2, y + h * 0.12); g.lineTo(x + w / 2, y + h * 0.92); g.stroke(); g.beginPath(); g.arc(x + w / 2, y + h * 0.52, h * 0.15, 0, 7); g.stroke();
      for (let k = 0; k < 14; k++) { g.fillStyle = k < 7 ? '#e8302f' : '#2a5fd8'; g.beginPath(); g.arc(x + w * (0.12 + rnd() * 0.76), y + h * (0.2 + rnd() * 0.65), 3, 0, 7); g.fill(); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w * 0.56, y + h * 0.48, 2, 0, 7); g.fill();
      g.fillStyle = 'rgba(10,10,20,0.85)'; g.fillRect(x + w * 0.04, y + h * 0.03, w * 0.34, h * 0.11);
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(h * 0.075)}px ${DISP}`; g.fillText('SOL 2 - 1 LUN   67:12', x + w * 0.06, y + h * 0.085);
      break;
    }
    case 2: { // basketball
      g.fillStyle = '#c98d4f'; g.fillRect(x, y, w, h);
      for (let k = 0; k < 20; k++) { g.fillStyle = `rgba(90,50,20,${0.08 + rnd() * 0.08})`; g.fillRect(x, y + k * h / 20, w, 1); }
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.5, h * 0.18, 0, 7); g.stroke();
      g.strokeRect(x + w * 0.04, y + h * 0.3, w * 0.16, h * 0.4); g.strokeRect(x + w * 0.8, y + h * 0.3, w * 0.16, h * 0.4);
      g.fillStyle = '#7a1f2c'; g.fillRect(x + w * 0.04, y + h * 0.3, w * 0.16, h * 0.4); g.fillRect(x + w * 0.8, y + h * 0.3, w * 0.16, h * 0.4);
      for (let k = 0; k < 10; k++) { g.fillStyle = k < 5 ? '#ffffff' : '#163d6b'; g.beginPath(); g.arc(x + w * (0.25 + rnd() * 0.5), y + h * (0.2 + rnd() * 0.6), 3.5, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(x + w * 0.6, y + h * 0.85, w * 0.36, h * 0.11);
      g.fillStyle = '#ffd23f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(h * 0.075)}px ${DISP}`; g.fillText('88 - 84  Q4', x + w * 0.78, y + h * 0.905);
      break;
    }
    case 3: { // weather
      g.fillStyle = '#1b5f9e'; g.fillRect(x, y, w, h);
      g.fillStyle = '#3f8f4f'; g.beginPath(); g.ellipse(x + w * 0.42, y + h * 0.55, w * 0.22, h * 0.3, 0.3, 0, 7); g.fill();
      g.beginPath(); g.ellipse(x + w * 0.6, y + h * 0.3, w * 0.1, h * 0.12, 0, 0, 7); g.fill();
      g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(x + w * 0.42, y + h * 0.45, h * 0.08, 0, 7); g.fill();
      g.fillStyle = '#f2f2f2'; for (const [cx, cy] of [[0.62, 0.3], [0.3, 0.68]]) { g.beginPath(); g.arc(x + w * cx, y + h * cy, h * 0.06, 0, 7); g.arc(x + w * cx + 10, y + h * cy - 4, h * 0.07, 0, 7); g.arc(x + w * cx + 20, y + h * cy, h * 0.05, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x + w * 0.72, y + h * 0.1, w * 0.24, h * 0.8);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round(h * 0.2)}px ${DISP}`; g.fillText('27°', x + w * 0.84, y + h * 0.36);
      g.font = `${Math.round(h * 0.075)}px ${KO_TXT}`; g.fillText('맑음', x + w * 0.84, y + h * 0.56); g.fillText('습도 62%', x + w * 0.84, y + h * 0.7);
      break;
    }
    case 4: { // nature documentary
      g.fillStyle = grad(g, x, y, x, y + h * 0.6, ['#f7c98b', '#f9e3c0']); g.fillRect(x, y, w, h * 0.6);
      g.fillStyle = '#c9a25a'; g.fillRect(x, y + h * 0.6, w, h * 0.4);
      g.fillStyle = '#6a5a3a'; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(x + w * (0.3 + k * 0.2), y + h * 0.66, w * 0.05, h * 0.06, 0, 0, 7); g.fill(); g.fillRect(x + w * (0.3 + k * 0.2) + w * 0.03, y + h * 0.5, 4, h * 0.14); }
      g.fillStyle = '#3a4a2a'; g.beginPath(); g.ellipse(x + w * 0.8, y + h * 0.42, w * 0.12, h * 0.07, 0, 0, 7); g.fill(); g.fillRect(x + w * 0.795, y + h * 0.42, 4, h * 0.2);
      break;
    }
    case 5: { // cooking show
      g.fillStyle = '#e8e2d6'; g.fillRect(x, y, w, h);
      g.fillStyle = '#cfd8dc'; for (let k = 0; k < 10; k++) for (let j = 0; j < 4; j++) g.fillRect(x + k * w / 10 + 1, y + j * h * 0.12 + 1, w / 10 - 2, h * 0.12 - 2);
      g.fillStyle = '#3a3d42'; g.fillRect(x, y + h * 0.62, w, h * 0.38);
      g.fillStyle = '#9aa0a6'; g.beginPath(); g.ellipse(x + w * 0.45, y + h * 0.62, w * 0.14, h * 0.05, 0, 0, 7); g.fill(); g.fillRect(x + w * 0.31, y + h * 0.5, w * 0.28, h * 0.12);
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + w * 0.75, y + h * 0.32, h * 0.1, 0, 7); g.fill(); g.fillRect(x + w * 0.7, y + h * 0.4, w * 0.1, h * 0.22);
      g.fillStyle = '#c8281e'; g.fillRect(x, y + h * 0.88, w * 0.4, h * 0.12); g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; fit(g, '셰프의 한 끼', x + w * 0.02, y + h * 0.94, Math.round(h * 0.08), w * 0.36, KO);
      break;
    }
    case 6: { // ad
      g.fillStyle = grad(g, x, y, x + w, y + h, ['#ff9966', '#ff5e62']); g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.arc(x + w * 0.3, y + h * 0.5, h * 0.42, 0, 7); g.fill();
      g.fillStyle = '#2b0d00'; rr(g, x + w * 0.22, y + h * 0.22, w * 0.16, h * 0.56, 8); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = `900 ${Math.round(h * 0.2)}px ${DISP}`; g.fillText('SALE 50%', x + w * 0.46, y + h * 0.42);
      fit(g, '연말 특가 · 이번 주말까지', x + w * 0.47, y + h * 0.62, Math.round(h * 0.08), w * 0.5, KO_TXT, '700 ');
      break;
    }
    case 7: { // music video
      g.fillStyle = grad(g, x, y, x + w, y + h, ['#2b0a3d', '#7a1fa2', '#ff2fd0']); g.fillRect(x, y, w, h);
      for (let k = 0; k < 12; k++) { g.strokeStyle = `rgba(61,214,255,${0.2 + rnd() * 0.4})`; g.lineWidth = 2; g.beginPath(); g.moveTo(x + w / 2, y + h); g.lineTo(x + rnd() * w, y); g.stroke(); }
      g.fillStyle = '#12051a'; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.38, h * 0.1, 0, 7); g.fill(); g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.82, h * 0.2, h * 0.32, 0, Math.PI, 0); g.fill();
      break;
    }
    case 8: { // racing
      g.fillStyle = '#87b9d8'; g.fillRect(x, y, w, h * 0.45);
      g.fillStyle = '#4a7a3a'; g.fillRect(x, y + h * 0.45, w, h * 0.55);
      g.fillStyle = '#3a3a3e'; g.beginPath(); g.moveTo(x + w * 0.46, y + h * 0.45); g.lineTo(x + w * 0.54, y + h * 0.45); g.lineTo(x + w * 0.95, y + h); g.lineTo(x + w * 0.05, y + h); g.closePath(); g.fill();
      g.fillStyle = '#fff'; for (let k = 0; k < 5; k++) { const t = k / 5, yy = y + h * (0.47 + t * t * 0.53); g.fillRect(x + w * 0.5 - 1 - t * 3, yy, 2 + t * 6, 3 + t * 8); }
      g.fillStyle = '#e8302f'; rr(g, x + w * 0.4, y + h * 0.66, w * 0.2, h * 0.14, 6); g.fill(); g.fillStyle = '#111'; g.fillRect(x + w * 0.42, y + h * 0.78, w * 0.04, h * 0.05); g.fillRect(x + w * 0.54, y + h * 0.78, w * 0.04, h * 0.05);
      break;
    }
    default: { // under the sea
      g.fillStyle = grad(g, x, y, x, y + h, ['#1aa3c9', '#0b4f7a', '#062a45']); g.fillRect(x, y, w, h);
      for (let k = 0; k < 7; k++) { g.fillStyle = `rgba(255,255,255,${0.06 + rnd() * 0.08})`; g.save(); g.translate(x + rnd() * w, y); g.rotate(0.2); g.fillRect(0, 0, 6 + rnd() * 14, h); g.restore(); }
      for (let k = 0; k < 9; k++) { const fx = x + rnd() * w, fy = y + h * (0.3 + rnd() * 0.5); g.fillStyle = ['#ffb03b', '#ffe066', '#ff6b6b'][k % 3]; g.beginPath(); g.ellipse(fx, fy, 7, 4, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(fx - 6, fy); g.lineTo(fx - 12, fy - 4); g.lineTo(fx - 12, fy + 4); g.closePath(); g.fill(); }
    }
  }
  g.restore();
}

// ---------- arcade screens (3:4) and marquees ----------
const GAMES = ['STAR RAIDER', 'TURBO RUSH', 'FIST LEGEND', 'GEM CASCADE', 'NEON MAZE', 'BRICK BLASTER'];
function drawArcade(g, x, y, w, h, i) {
  const rnd = mulberry32(2100 + i * 7);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#05050c'; g.fillRect(x, y, w, h);
  switch (i % 6) {
    case 0: { // space shooter
      for (let k = 0; k < 50; k++) { g.fillStyle = `rgba(255,255,255,${rnd()})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1, 1); }
      for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) { g.fillStyle = ['#ff3d7a', '#ffd23f', '#3dd6ff', '#57ff8a'][r]; const ex = x + w * (0.12 + c * 0.12), ey = y + h * (0.14 + r * 0.07); g.fillRect(ex, ey, 12, 7); g.fillRect(ex - 2, ey + 5, 3, 4); g.fillRect(ex + 11, ey + 5, 3, 4); }
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x + w * 0.5, y + h * 0.84); g.lineTo(x + w * 0.44, y + h * 0.92); g.lineTo(x + w * 0.56, y + h * 0.92); g.closePath(); g.fill();
      g.fillStyle = '#ff3d3d'; g.fillRect(x + w * 0.5 - 1, y + h * 0.6, 2, 10);
      break;
    }
    case 1: { // racing
      g.fillStyle = '#1a1030'; g.fillRect(x, y, w, h * 0.4);
      g.fillStyle = '#ff7a3d'; g.beginPath(); g.arc(x + w / 2, y + h * 0.4, w * 0.18, Math.PI, 0); g.fill();
      for (let k = 0; k < 10; k++) { g.fillStyle = k % 2 ? '#d02f6b' : '#5a1f8a'; const t0 = k / 10, t1 = (k + 1) / 10; g.beginPath(); g.moveTo(x, y + h * (0.4 + t0 * t0 * 0.6)); g.lineTo(x + w, y + h * (0.4 + t0 * t0 * 0.6)); g.lineTo(x + w, y + h * (0.4 + t1 * t1 * 0.6)); g.lineTo(x, y + h * (0.4 + t1 * t1 * 0.6)); g.fill(); }
      g.fillStyle = '#222'; g.beginPath(); g.moveTo(x + w * 0.47, y + h * 0.4); g.lineTo(x + w * 0.53, y + h * 0.4); g.lineTo(x + w * 0.9, y + h); g.lineTo(x + w * 0.1, y + h); g.fill();
      g.fillStyle = '#3dd6ff'; rr(g, x + w * 0.36, y + h * 0.76, w * 0.28, h * 0.12, 5); g.fill();
      break;
    }
    case 2: { // fighting
      g.fillStyle = grad(g, x, y, x, y + h, ['#ff9a3d', '#7a1f2c']); g.fillRect(x, y, w, h * 0.75);
      g.fillStyle = '#3a1a10'; g.fillRect(x, y + h * 0.75, w, h * 0.25);
      for (const [cx, col] of [[0.3, '#3dd6ff'], [0.7, '#ff3d3d']]) { g.fillStyle = col; g.beginPath(); g.arc(x + w * cx, y + h * 0.45, 9, 0, 7); g.fill(); g.fillRect(x + w * cx - 8, y + h * 0.48, 16, 30); g.fillRect(x + w * cx - 9, y + h * 0.6, 7, 24); g.fillRect(x + w * cx + 2, y + h * 0.6, 7, 24); }
      g.fillStyle = '#ffd23f'; g.fillRect(x + w * 0.05, y + h * 0.06, w * 0.38, 7); g.fillRect(x + w * 0.57, y + h * 0.06, w * 0.24, 7);
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(x + w * 0.05, y + h * 0.06, w * 0.38, 7); g.strokeRect(x + w * 0.57, y + h * 0.06, w * 0.38, 7);
      break;
    }
    case 3: { // falling gems
      const cs = w / 8;
      for (let r = 0; r < 10; r++) for (let c = 0; c < 8; c++) { if (r < 4 && rnd() < 0.7) continue; g.fillStyle = ['#ff3d7a', '#ffd23f', '#3dd6ff', '#57ff8a', '#b26bff'][Math.floor(rnd() * 5)]; g.beginPath(); const gx = x + c * cs + cs / 2, gy = y + h * 0.1 + r * cs + cs / 2; g.moveTo(gx, gy - cs * 0.4); g.lineTo(gx + cs * 0.4, gy); g.lineTo(gx, gy + cs * 0.4); g.lineTo(gx - cs * 0.4, gy); g.fill(); }
      break;
    }
    case 4: { // maze
      g.strokeStyle = '#3d6bff'; g.lineWidth = 3;
      for (let k = 0; k < 18; k++) { g.beginPath(); const mx = x + 8 + Math.floor(rnd() * 8) * (w - 16) / 8, my = y + 12 + Math.floor(rnd() * 10) * (h - 24) / 10; g.moveTo(mx, my); if (rnd() < 0.5) g.lineTo(mx + (w - 16) / 8 * (1 + Math.floor(rnd() * 3)), my); else g.lineTo(mx, my + (h - 24) / 10 * (1 + Math.floor(rnd() * 3))); g.stroke(); }
      g.strokeRect(x + 6, y + 10, w - 12, h - 20);
      g.fillStyle = '#ffd9a0'; for (let k = 0; k < 40; k++) g.fillRect(x + 12 + rnd() * (w - 24), y + 14 + rnd() * (h - 28), 2, 2);
      g.fillStyle = '#57ff8a'; g.save(); g.translate(x + w * 0.5, y + h * 0.6); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore();
      g.fillStyle = '#ff3d7a'; g.fillRect(x + w * 0.24, y + h * 0.3, 11, 11); g.fillStyle = '#3dd6ff'; g.fillRect(x + w * 0.7, y + h * 0.42, 11, 11);
      break;
    }
    default: { // brick breaker
      for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) { if (rnd() < 0.12) continue; g.fillStyle = ['#ff3d3d', '#ff7a3d', '#ffd23f', '#57ff8a', '#3dd6ff', '#b26bff'][r]; g.fillRect(x + 4 + c * (w - 8) / 8, y + h * 0.1 + r * 10, (w - 8) / 8 - 2, 8); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w * 0.62, y + h * 0.62, 4, 0, 7); g.fill(); g.fillRect(x + w * 0.4, y + h * 0.9, w * 0.22, 5);
    }
  }
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = `bold ${Math.round(h * 0.045)}px ${DISP}`;
  g.fillText('SCORE ' + String(Math.floor(rnd() * 90000) + 1000).padStart(6, '0'), x + 6, y + 4);
  g.fillStyle = 'rgba(0,0,0,0.22)'; for (let yy = 0; yy < h; yy += 3) g.fillRect(x, y + yy, w, 1);   // scanlines
  g.restore();
}
function drawMarquee(g, x, y, w, h, i) {
  const cols = [['#ff2fd0', '#3dd6ff'], ['#ff7a3d', '#ffd23f'], ['#e8302f', '#ffd23f'], ['#57ff8a', '#3dd6ff'], ['#3d6bff', '#ff2fd0'], ['#ffd23f', '#ff3d3d']][i % 6];
  g.fillStyle = grad(g, x, y, x + w, y, ['#14101e', '#2a1f3a', '#14101e']); g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = cols[0]; g.shadowBlur = 10; g.fillStyle = cols[0];
  fit(g, GAMES[i % 6], x + w / 2, y + h / 2 + 2, Math.round(h * 0.62), w * 0.9, DISP, 'italic 900 ');
  g.shadowBlur = 0; g.strokeStyle = cols[1]; g.lineWidth = 2; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

// ---------- menu boards ----------
function menuColumns(g, x, y, w, items, cols, rowH, nameCol, priceCol, size, font = KO_TXT) {
  const per = Math.ceil(items.length / cols), cw = w / cols;
  items.forEach(([n, p], k) => {
    const c = Math.floor(k / per), r = k % per, cx = x + c * cw;
    g.textBaseline = 'middle';
    g.textAlign = 'left'; g.fillStyle = nameCol; fit(g, n, cx + 6, y + r * rowH, size, cw * 0.62, font, '700 ');
    g.textAlign = 'right'; g.fillStyle = priceCol; g.font = `700 ${size}px ${font}`; g.fillText(p, cx + cw - 8, y + r * rowH);
    g.fillStyle = 'rgba(128,128,128,0.25)'; g.fillRect(cx + 6, y + r * rowH + size * 0.62, cw - 14, 1);
  });
}
const MENUS = {
  cafe: { bg: '#141210', fg: '#f3e3c3', price: '#ffffff', title: 'COFFEE & TEA', items: [['에스프레소', '3,800'], ['아메리카노', '4,500'], ['카페라떼', '5,000'], ['바닐라라떼', '5,500'], ['카푸치노', '5,000'], ['콜드브루', '5,200'], ['녹차라떼', '5,500'], ['자몽에이드', '6,000'], ['캐모마일', '4,800'], ['크루아상', '3,900'], ['치즈케이크', '6,500'], ['베이글', '3,500']] },
  pizza: { bg: '#fff6e0', fg: '#2b1a10', price: '#c8281e', title: 'PIZZA', items: [['페퍼로니', '18,900'], ['마르게리타', '16,900'], ['하와이안', '19,900'], ['콤비네이션', '21,900'], ['고르곤졸라', '20,900'], ['조각 피자', '4,500'], ['갈릭 브레드', '5,900'], ['콜라', '2,500'], ['샐러드', '7,900']] },
  diner: { bg: '#fffaf0', fg: '#1a1a1a', price: '#d23b2c', title: 'BURGERS · SHAKES', items: [['클래식 버거', '9,900'], ['치즈버거', '10,900'], ['베이컨 버거', '12,500'], ['감자튀김', '4,500'], ['어니언링', '5,500'], ['밀크셰이크', '6,500'], ['팬케이크', '8,900'], ['애플파이', '5,500'], ['아침 세트', '11,900']] },
};
function drawMenuBoard(g, x, y, w, h, kind) {
  const M = MENUS[kind];
  g.fillStyle = M.bg; g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = M.price;
  g.font = `900 ${Math.round(h * 0.13)}px ${DISP}`; g.fillText(M.title, x + w / 2, y + h * 0.11);
  g.fillStyle = M.price; g.fillRect(x + w * 0.1, y + h * 0.2, w * 0.8, 2);
  menuColumns(g, x + 6, y + h * 0.3, w - 12, M.items, 3, h * 0.16, M.fg, M.price, Math.round(h * 0.075));
}
function drawChalk(g, x, y, w, h, kind) {
  const rnd = mulberry32(kind === 'bar' ? 51 : 77);
  g.fillStyle = '#5a3a22'; g.fillRect(x, y, w, h);
  g.fillStyle = '#1f2622'; g.fillRect(x + 8, y + 8, w - 16, h - 16);
  for (let k = 0; k < 200; k++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(x + 8 + rnd() * (w - 16), y + 8 + rnd() * (h - 16), 3 + rnd() * 20, 1 + rnd() * 3); }
  const lines = kind === 'bar'
    ? ['오늘의 칵테일', '', '모히토  12,000', '마가리타  13,000', '올드 패션드  14,000', '진토닉  11,000', '생맥주  7,000', '', '해피아워 5시~7시']
    : ['오늘의 추천', '', '문어 구이  24,000', '해산물 파스타  22,000', '그릴 농어  29,000', '감바스  19,000', '티라미수  9,000', '', '와인 한 잔  12,000'];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, k) => {
    if (!t) return;
    g.fillStyle = k === 0 ? '#ffe08a' : k === lines.length - 1 ? '#ff9ec0' : 'rgba(255,255,255,0.88)';
    fit(g, t, x + w / 2, y + h * (0.12 + k * 0.095), Math.round(h * (k === 0 ? 0.075 : 0.05)), w * 0.84, k === 0 ? KO : KO_TXT, k === 0 ? '' : '500 ');
  });
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + w * 0.25, y + h * 0.19); g.lineTo(x + w * 0.75, y + h * 0.19); g.stroke();
}
function drawPriceList(g, x, y, w, h, title, items, bg, fg, ac) {
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.strokeStyle = ac; g.lineWidth = 3; g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ac;
  fit(g, title, x + w / 2, y + h * 0.13, Math.round(h * 0.1), w * 0.8, KO);
  items.forEach(([n, p], k) => {
    const yy = y + h * (0.3 + k * 0.12);
    g.textAlign = 'left'; g.fillStyle = fg; fit(g, n, x + w * 0.12, yy, Math.round(h * 0.06), w * 0.5, KO_TXT, '700 ');
    g.textAlign = 'right'; g.fillStyle = ac; g.font = `700 ${Math.round(h * 0.06)}px ${KO_TXT}`; g.fillText(p, x + w * 0.88, yy);
  });
}
function drawFlash(g, x, y, w, h) { // tattoo flash sheet
  const rnd = mulberry32(333);
  g.fillStyle = '#f2e8d2'; g.fillRect(x, y, w, h);
  const cw = w / 4, ch = h / 3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const cx = x + c * cw + cw / 2, cy = y + r * ch + ch / 2, s = Math.min(cw, ch) * 0.32, k = r * 4 + c;
    g.lineWidth = 3; g.strokeStyle = '#1a1a1a';
    const col = ['#c8281e', '#1f5fae', '#2f8a3a', '#f2b705'][k % 4];
    g.fillStyle = col;
    switch (k % 6) {
      case 0: g.beginPath(); g.moveTo(cx, cy + s); g.bezierCurveTo(cx - s * 1.4, cy - s * 0.2, cx - s * 0.5, cy - s * 1.2, cx, cy - s * 0.4); g.bezierCurveTo(cx + s * 0.5, cy - s * 1.2, cx + s * 1.4, cy - s * 0.2, cx, cy + s); g.fill(); g.stroke(); break; // heart
      case 1: g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx, cy + s * 0.8); g.moveTo(cx - s * 0.6, cy - s * 0.5); g.lineTo(cx + s * 0.6, cy - s * 0.5); g.stroke(); g.beginPath(); g.arc(cx, cy + s * 0.2, s * 0.7, 0.2, Math.PI - 0.2); g.stroke(); break; // anchor
      case 2: for (let p = 0; p < 5; p++) { const a = -Math.PI / 2 + p * (Math.PI * 2 / 5); g.lineTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s); const b = a + Math.PI / 5; g.lineTo(cx + Math.cos(b) * s * 0.42, cy + Math.sin(b) * s * 0.42); } g.closePath(); g.fill(); g.stroke(); g.beginPath(); break; // star
      case 3: g.beginPath(); g.arc(cx, cy, s * 0.55, 0, 7); g.fill(); g.stroke(); for (let p = 0; p < 6; p++) { const a = p * 1.047; g.beginPath(); g.ellipse(cx + Math.cos(a) * s * 0.75, cy + Math.sin(a) * s * 0.75, s * 0.32, s * 0.18, a, 0, 7); g.fill(); g.stroke(); } break; // flower
      case 4: g.beginPath(); g.moveTo(cx - s, cy); g.quadraticCurveTo(cx - s * 0.2, cy - s * 0.9, cx + s, cy - s * 0.3); g.quadraticCurveTo(cx + s * 0.2, cy - s * 0.1, cx + s * 0.2, cy + s * 0.6); g.quadraticCurveTo(cx - s * 0.3, cy + s * 0.1, cx - s, cy); g.fill(); g.stroke(); break; // swallow-ish wing
      default: g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx + s * 0.18, cy + s * 0.5); g.lineTo(cx, cy + s * 0.65); g.lineTo(cx - s * 0.18, cy + s * 0.5); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(cx - s * 0.45, cy + s * 0.5); g.lineTo(cx + s * 0.45, cy + s * 0.5); g.stroke(); break; // dagger
    }
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.font = `11px ${DISP}`; g.textAlign = 'center'; g.fillText('$' + (60 + Math.floor(rnd() * 12) * 10), cx, y + r * ch + ch - 10);
  }
}

// ---------- signs ----------
function runner(g, cx, cy, s, col) { // the running figure of an exit sign
  g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineWidth = s * 0.18;
  g.beginPath(); g.arc(cx + s * 0.18, cy - s * 0.62, s * 0.16, 0, 7); g.fill();
  g.beginPath(); g.moveTo(cx + s * 0.08, cy - s * 0.38); g.lineTo(cx - s * 0.08, cy + s * 0.08); g.stroke();
  g.beginPath(); g.moveTo(cx - s * 0.08, cy + s * 0.08); g.lineTo(cx + s * 0.25, cy + s * 0.32); g.lineTo(cx + s * 0.2, cy + s * 0.62); g.stroke();
  g.beginPath(); g.moveTo(cx - s * 0.08, cy + s * 0.08); g.lineTo(cx - s * 0.32, cy + s * 0.34); g.lineTo(cx - s * 0.55, cy + s * 0.3); g.stroke();
  g.beginPath(); g.moveTo(cx - s * 0.36, cy - s * 0.3); g.lineTo(cx + s * 0.04, cy - s * 0.32); g.lineTo(cx + s * 0.3, cy - s * 0.12); g.stroke();
}
function drawExit(g, x, y, w, h) {
  g.fillStyle = '#0f9d58'; g.fillRect(x, y, w, h);
  g.fillStyle = '#ffffff'; g.fillRect(x + w * 0.06, y + h * 0.14, h * 0.6, h * 0.72);
  g.fillStyle = '#0f9d58'; g.fillRect(x + w * 0.06 + 6, y + h * 0.14 + 6, h * 0.6 - 12, h * 0.72 - 6);
  runner(g, x + w * 0.38, y + h * 0.56, h * 0.62, '#ffffff');
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x + w * 0.9, y + h * 0.5); g.lineTo(x + w * 0.8, y + h * 0.3); g.lineTo(x + w * 0.8, y + h * 0.7); g.closePath(); g.fill(); g.fillRect(x + w * 0.66, y + h * 0.44, w * 0.15, h * 0.12);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${Math.round(h * 0.22)}px ${KO}`; g.fillText('비상구', x + w * 0.62, y + h * 0.2);
}
function drawWC(g, x, y, w, h) {
  g.fillStyle = '#1f4e8c'; rr(g, x + 2, y + 2, w - 4, h - 4, 10); g.fill();
  g.fillStyle = '#fff';
  for (const [cx, dress] of [[0.3, false], [0.7, true]]) {
    const px = x + w * cx;
    g.beginPath(); g.arc(px, y + h * 0.26, h * 0.08, 0, 7); g.fill();
    if (dress) { g.beginPath(); g.moveTo(px, y + h * 0.36); g.lineTo(px + h * 0.13, y + h * 0.66); g.lineTo(px - h * 0.13, y + h * 0.66); g.closePath(); g.fill(); g.fillRect(px - h * 0.07, y + h * 0.64, h * 0.05, h * 0.18); g.fillRect(px + h * 0.02, y + h * 0.64, h * 0.05, h * 0.18); }
    else { g.fillRect(px - h * 0.08, y + h * 0.36, h * 0.16, h * 0.26); g.fillRect(px - h * 0.08, y + h * 0.6, h * 0.06, h * 0.22); g.fillRect(px + h * 0.02, y + h * 0.6, h * 0.06, h * 0.22); }
  }
  g.fillRect(x + w / 2 - 1.5, y + h * 0.18, 3, h * 0.64);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${Math.round(h * 0.11)}px ${KO}`; g.fillText('화장실', x + w / 2, y + h * 0.9);
}
// a ceiling light panel's diffuser: brightest in the middle, its aluminium frame round the edge
function drawPanel(g, x, y, w, h) {
  g.fillStyle = '#c9ccd0'; g.fillRect(x, y, w, h);
  const f = 4;
  g.fillStyle = grad(g, x, y + f, x, y + h - f, ['#d9dcdf', '#ffffff', '#ffffff', '#d9dcdf']); g.fillRect(x + f, y + f, w - 2 * f, h - 2 * f);
  g.fillStyle = grad(g, x + f, y, x + w - f, y, ['rgba(210,214,218,0.9)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(210,214,218,0.9)']); g.fillRect(x + f, y + f, w - 2 * f, h - 2 * f);
  g.globalAlpha = 0.07; g.fillStyle = '#000';
  for (let k = 1; k < 8; k++) g.fillRect(x + f + (w - 2 * f) * k / 8, y + f, 1, h - 2 * f);
  g.globalAlpha = 1;
}
function drawFireSign(g, x, y, w, h) {
  g.fillStyle = '#d7261e'; rr(g, x + 2, y + 2, w - 4, h - 4, 8); g.fill();
  g.fillStyle = '#ffffff';
  const cx = x + w / 2, by = y + h * 0.66;
  rr(g, cx - w * 0.13, y + h * 0.3, w * 0.26, h * 0.38, 10); g.fill();                     // the cylinder
  g.fillRect(cx - w * 0.04, y + h * 0.22, w * 0.08, h * 0.1);                               // valve
  g.fillRect(cx - w * 0.04, y + h * 0.2, w * 0.24, h * 0.035);                              // handle
  g.lineWidth = 4; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(cx - w * 0.04, y + h * 0.26); g.quadraticCurveTo(cx - w * 0.32, y + h * 0.3, cx - w * 0.26, by); g.stroke();
  g.fillStyle = '#d7261e'; g.fillRect(cx - w * 0.09, y + h * 0.42, w * 0.18, h * 0.05);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, '소화기', cx, y + h * 0.84, Math.round(h * 0.17), w * 0.86, KO);
}
function drawHydrant(g, x, y, w, h) {
  g.fillStyle = '#e8e4dc'; g.fillRect(x, y, w, h);
  g.fillStyle = '#c8221c'; g.fillRect(x + 6, y + 6, w - 12, h * 0.26);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, '소화전', x + w / 2, y + h * 0.13, Math.round(h * 0.15), w * 0.8, KO);
  g.strokeStyle = '#9a968e'; g.lineWidth = 2; g.strokeRect(x + 10, y + h * 0.36, w - 20, h * 0.56);
  g.fillStyle = '#c8221c'; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.5, w * 0.11, 0, 7); g.fill();               // the alarm bell
  g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.5, w * 0.05, 0, 7); g.fill();
  g.fillStyle = '#ff3d2e'; g.beginPath(); g.arc(x + w * 0.5, y + h * 0.7, w * 0.06, 0, 7); g.fill();               // the lamp
  g.fillStyle = '#555'; g.font = `700 ${Math.round(h * 0.055)}px ${KO_TXT}`; g.fillText('발신기 · 표시등', x + w / 2, y + h * 0.84);
  g.fillStyle = '#7a776f'; g.fillRect(x + w - 22, y + h * 0.6, 6, h * 0.12);                                      // the handle
}
function drawDisc(g, x, y, w, h) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w / 2 - 1, 0, 7); g.fill(); }
const NOTICES = [['영업시간 안내', '설 연휴 기간\n12/31 - 1/2 휴무'], ['직원 모집', '주말 아르바이트\n문의는 카운터로'], ['안내', '매장 내 금연\n협조 부탁드립니다'], ['공지', '카드 단말기 교체\n이용에 참고하세요'], ['분실물 안내', '보관 중인 물건은\n직원에게 문의'], ['이벤트', '스탬프 10개 모으면\n한 잔 무료!']];
function drawNotice(g, x, y, w, h, i) { // an A4 sheet taped up
  const [t, b] = NOTICES[i % NOTICES.length];
  g.fillStyle = '#fbfaf6'; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(x + w - 6, y, 6, h);
  g.fillStyle = ['#1f4e8c', '#c8281e', '#2f8a3a'][i % 3]; g.fillRect(x + w * 0.1, y + h * 0.08, w * 0.8, h * 0.13);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, t, x + w / 2, y + h * 0.145, Math.round(h * 0.075), w * 0.74, KO);
  g.fillStyle = '#222'; g.font = `700 ${Math.round(h * 0.06)}px ${KO_TXT}`;
  b.split('\n').forEach((s, k) => g.fillText(s, x + w / 2, y + h * (0.34 + k * 0.1)));
  smallPrint(g, x + w * 0.12, y + h * 0.58, w * 0.76, 6, '#9a9a9a', mulberry32(700 + i), 7);
  g.fillStyle = 'rgba(230,220,170,0.75)'; g.fillRect(x + w * 0.38, y - 2, w * 0.24, 12);                         // tape
}
function drawPlate(g, x, y, w, h, text, bg, fg, sub) {
  g.fillStyle = bg; rr(g, x + 2, y + 2, w - 4, h - 4, 6); g.fill();
  g.strokeStyle = fg; g.globalAlpha = 0.35; g.lineWidth = 2; rr(g, x + 7, y + 7, w - 14, h - 14, 4); g.stroke(); g.globalAlpha = 1;
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, text, x + w / 2, y + h * (sub ? 0.42 : 0.52), Math.round(h * (sub ? 0.34 : 0.42)), w * 0.86, KO);
  if (sub) { g.globalAlpha = 0.75; fit(g, sub, x + w / 2, y + h * 0.74, Math.round(h * 0.16), w * 0.8, DISP, '800 '); g.globalAlpha = 1; }
}
function drawHours(g, x, y, w, h, i) {
  g.fillStyle = 'rgba(255,255,255,0.0)'; g.clearRect(x, y, w, h);
  g.fillStyle = '#ffffff'; rr(g, x + 2, y + 2, w - 4, h - 4, 8); g.fill();
  g.fillStyle = '#1d1d1f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(h * 0.11)}px ${DISP}`; g.fillText('OPEN', x + w / 2, y + h * 0.12);
  g.font = `${Math.round(h * 0.07)}px ${KO}`; g.fillText('영업시간', x + w / 2, y + h * 0.25);
  const rows = i % 2 ? [['월-금', '07:00 - 22:00'], ['토', '08:00 - 23:00'], ['일', '09:00 - 21:00']] : [['매일', '24시간'], ['', '연중무휴'], ['', '']];
  rows.forEach(([a, b], k) => { if (!a && !b) return; g.textAlign = 'left'; g.font = `700 ${Math.round(h * 0.06)}px ${KO_TXT}`; g.fillText(a, x + w * 0.12, y + h * (0.42 + k * 0.13)); g.textAlign = 'right'; g.fillText(b, x + w * 0.88, y + h * (0.42 + k * 0.13)); });
  g.fillStyle = '#d23b2c'; g.fillRect(x + w * 0.1, y + h * 0.84, w * 0.8, 2);
  g.fillStyle = '#555'; g.textAlign = 'center'; g.font = `500 ${Math.round(h * 0.05)}px ${KO_TXT}`; g.fillText('카드 · 모바일 결제 가능', x + w / 2, y + h * 0.91);
}
function drawNoSmoke(g, x, y, w, h) {
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.46, 0, 7); g.fill();
  g.fillStyle = '#333'; g.fillRect(x + w * 0.22, y + h * 0.47, w * 0.48, h * 0.09); g.fillStyle = '#e8732c'; g.fillRect(x + w * 0.66, y + h * 0.47, w * 0.1, h * 0.09);
  g.strokeStyle = '#d23b2c'; g.lineWidth = w * 0.08; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.38, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(x + w * 0.24, y + h * 0.24); g.lineTo(x + w * 0.76, y + h * 0.76); g.stroke();
}
function drawWifi(g, x, y, w, h) {
  g.fillStyle = '#1d1d1f'; rr(g, x + 2, y + 2, w - 4, h - 4, 10); g.fill();
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (let k = 0; k < 3; k++) { g.lineWidth = w * 0.06; g.beginPath(); g.arc(x + w / 2, y + h * 0.62, w * (0.12 + k * 0.12), -Math.PI * 0.78, -Math.PI * 0.22); g.stroke(); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w / 2, y + h * 0.62, w * 0.04, 0, 7); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(h * 0.1)}px ${KO_TXT}`; g.fillText('무료 와이파이', x + w / 2, y + h * 0.84);
}
function drawClock(g, x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2, R = w * 0.47;
  g.fillStyle = '#1d1d1f'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  g.fillStyle = '#f7f5f0'; g.beginPath(); g.arc(cx, cy, R * 0.9, 0, 7); g.fill();
  g.fillStyle = '#1d1d1f';
  for (let k = 0; k < 60; k++) { const a = k / 60 * Math.PI * 2, L = k % 5 ? 0.04 : 0.11; g.save(); g.translate(cx, cy); g.rotate(a); g.fillRect(-(k % 5 ? 0.6 : 1.6), -R * 0.86, k % 5 ? 1.2 : 3.2, R * L); g.restore(); }
  const hand = (a, L, wd, col) => { g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = col; g.fillRect(-wd / 2, -R * L, wd, R * L + 6); g.restore(); };
  hand(Math.PI * 2 * (10.2 / 12), 0.5, 5, '#1d1d1f'); hand(Math.PI * 2 * (8.5 / 60), 0.75, 3.4, '#1d1d1f'); hand(Math.PI * 2 * (38 / 60), 0.8, 1.4, '#c8281e');
  g.fillStyle = '#c8281e'; g.beginPath(); g.arc(cx, cy, 3, 0, 7); g.fill();
}
function drawCalendar(g, x, y, w, h) {
  g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h);
  g.fillStyle = '#c8281e'; g.fillRect(x, y, w, h * 0.22);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${Math.round(h * 0.12)}px ${KO}`; g.fillText('12월', x + w / 2, y + h * 0.11);
  g.font = `700 ${Math.round(h * 0.055)}px ${KO_TXT}`;
  for (let k = 0; k < 35; k++) { const c = k % 7, r = Math.floor(k / 7), d = k - 1; if (d < 1 || d > 31) continue; g.fillStyle = c === 0 ? '#c8281e' : '#333'; g.fillText(String(d), x + w * (0.1 + c * 0.133), y + h * (0.32 + r * 0.14)); }
}
function drawPriceStrip(g, x, y, w, h) {
  const rnd = mulberry32(4242);
  g.fillStyle = '#f4f4f0'; g.fillRect(x, y, w, h);
  g.fillStyle = '#c9cbcd'; g.fillRect(x, y, w, 2); g.fillRect(x, y + h - 2, w, 2);
  for (let px = 6; px < w - 40; px += 34 + rnd() * 30) {
    const tag = rnd() < 0.2;
    g.fillStyle = tag ? '#ffd23f' : '#ffffff'; g.fillRect(x + px, y + 4, 30, h - 8);
    g.fillStyle = tag ? '#c8281e' : '#1d1d1f'; g.font = `bold ${Math.round(h * 0.42)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(1 + Math.floor(rnd() * 9)) + ',' + ['000', '500', '900', '200'][Math.floor(rnd() * 4)], x + px + 15, y + h / 2 + 1);
  }
}

// ---------- products (one front face per cell) ----------
// each product cell's pack colour, for the box behind its printed face (filled when the atlas is drawn)
export const PRODUCT_BG = [];
const P_NAMES = ['바삭칩', '꿀호떡', '해물라면', '콘플레이크', '초코바', '버터쿠키', '감자스틱', '오렌지', '새우깡깡', '고소한콩', '딸기잼', '참치캔', '즉석밥', '컵라면', '김스낵', '팝콘',
  '세탁세제', '섬유유연제', '두루마리', '물티슈', '주방세제', '샴푸', '치약', '바디워시',
  '두통약', '감기약', '비타C', '소화제', '밴드', '파스', '종합비타민', '눈영양제',
  '솔라라콜라', '레몬사이다', '오렌지쥬스', '에너지', '아이스티', '탄산수', '식혜', '우유',
  '원두커피', '녹차', '메모리', '충전기', '이어폰', '배터리', '전구', '건전지'];
function drawProduct(g, x, y, w, h, i) {
  const rnd = mulberry32(3000 + i * 11);
  const cat = Math.floor(i / 8);
  const vivid = ['#e8302f', '#ffb000', '#1f5fae', '#2f8a3a', '#ff6fae', '#7a3dbf', '#ff7a1a', '#00a3a3', '#c8281e', '#ffd23f'];
  const soft = ['#e9f4ff', '#f0f7ee', '#fff4e6', '#f6eefc', '#eef6f7'];
  let bg, fg, ac;
  if (cat <= 1) { bg = vivid[Math.floor(rnd() * vivid.length)]; fg = '#ffffff'; ac = vivid[Math.floor(rnd() * vivid.length)]; }
  else if (cat === 2) { bg = soft[Math.floor(rnd() * soft.length)]; fg = '#1f4e8c'; ac = ['#1f8ad6', '#2fbf71', '#ff7a1a', '#7a3dbf'][Math.floor(rnd() * 4)]; }
  else if (cat === 3) { const m = i % 8; bg = ['#ffffff', '#1f5fae', '#ffffff', '#ff7a1a', '#e9f4ff', '#14935a', '#fff4e6', '#d23b2c'][m]; fg = m === 1 || m === 3 || m === 5 || m === 7 ? '#ffffff' : '#1d1d1f'; ac = ['#14935a', '#ffffff', '#d23b2c', '#ffd23f', '#1f5fae', '#ffffff', '#ff7a1a', '#ffffff'][m]; }
  else if (cat === 4) { bg = ['#d31027', '#2f9e44', '#ff8c00', '#111111', '#f2c14e', '#7fd3ff', '#f4e1c1', '#ffffff'][i % 8]; fg = i % 8 === 3 ? '#b8ff3d' : (i % 8 >= 6 ? '#1f4e8c' : '#ffffff'); ac = '#ffffff'; }
  else { bg = ['#3a2a20', '#2f6b3f', '#1d1d1f', '#f2f2f2', '#2a2c30', '#1f5fae', '#f4f0e6', '#c8281e'][i % 8]; fg = i % 8 === 3 || i % 8 === 6 ? '#1d1d1f' : '#ffffff'; ac = '#ffd23f'; }
  PRODUCT_BG[i] = bg;
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = grad(g, x, y, x + w, y, ['rgba(0,0,0,0.18)', 'rgba(255,255,255,0.14)', 'rgba(0,0,0,0.22)']); g.fillRect(x, y, w, h);   // the pack's curve
  const style = Math.floor(rnd() * 4);
  g.fillStyle = ac;
  if (cat === 3) { g.fillRect(x, y + h * 0.62, w, h * 0.14); const s = w * 0.14; g.fillRect(x + w * 0.78 - s / 2, y + h * 0.16 - s * 1.2 / 2, s, s * 1.2); g.fillRect(x + w * 0.78 - s * 0.6, y + h * 0.16 - s * 0.2, s * 1.2, s * 0.4); }
  else if (style === 0) { g.beginPath(); g.arc(x + w / 2, y + h * 0.58, w * 0.3, 0, 7); g.fill(); }
  else if (style === 1) { g.beginPath(); g.moveTo(x, y + h * 0.7); for (let px = 0; px <= w; px += 4) g.lineTo(x + px, y + h * 0.62 + Math.sin(px * 0.2 + i) * 4); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill(); }
  else if (style === 2) { g.fillRect(x, y + h * 0.4, w, h * 0.2); }
  else { g.save(); g.translate(x + w / 2, y + h * 0.6); g.rotate(-0.4); g.fillRect(-w, -h * 0.07, w * 2, h * 0.14); g.restore(); }
  if (cat <= 1 && rnd() < 0.6) { g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.62, w * 0.18, h * 0.1, 0.3, 0, 7); g.fill(); g.fillStyle = ['#e8b04a', '#8a5a2a', '#e86a4a'][i % 3]; g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.62, w * 0.13, h * 0.07, 0.3, 0, 7); g.fill(); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowBlur = cat <= 1 ? 3 : 0;
  fit(g, P_NAMES[i % P_NAMES.length], x + w / 2, y + h * 0.25, Math.round(h * 0.17), w * 0.9, KO);
  g.shadowBlur = 0;
  g.globalAlpha = 0.7; g.fillStyle = fg; g.fillRect(x + w * 0.2, y + h * 0.88, w * 0.6, 2); g.globalAlpha = 1;
}
function drawBottleLabel(g, x, y, w, h, i) {
  const k = i % 8;
  const bg = ['#f4ecd8', '#1d1d1f', '#2f6b3f', '#ffffff', '#1f4e8c', '#7a1f2c', '#e8d7b0', '#111111'][k];
  const fg = ['#7a1f2c', '#d9b25f', '#ffd23f', '#2f6b3f', '#ffffff', '#f2e6d0', '#3a2a20', '#e8e8e8'][k];
  const name = ['샤토 솔라라', '블랙 하버', '코랄 라거', '바다 소주', '블루 진', '레드 와인', '오크 위스키', '럼 앤 문'][k];
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.strokeStyle = fg; g.lineWidth = 2; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, name, x + w / 2, y + h * 0.42, Math.round(h * 0.26), w * 0.8, KO);
  g.font = `700 ${Math.round(h * 0.14)}px ${DISP}`; g.fillText(['1998', 'AGED 12', 'PREMIUM', '16.9%', 'LONDON DRY', '2019', 'SINGLE CASK', 'DARK'][k], x + w / 2, y + h * 0.75);
}
// a row of cigarette packs in the lit case behind a convenience-store counter: brand colour, white band, a stripe
function drawCigRow(g, x, y, w, h, i) {
  const rnd = mulberry32(7700 + i * 13);
  const brands = [['#1d1d1f', '#d9b25f'], ['#ffffff', '#c8281e'], ['#1f4e8c', '#ffffff'], ['#ffffff', '#1f5fae'], ['#c8281e', '#ffffff'], ['#2f6b3f', '#ffffff'], ['#e8e2d6', '#3a2a20'], ['#5a6b7a', '#ffffff'], ['#ffffff', '#2fa8e0'], ['#7a1f2c', '#d9b25f']];
  g.fillStyle = '#121214'; g.fillRect(x, y, w, h);
  const n = 14, pw = w / n;
  for (let k = 0; k < n; k++) {
    const b = brands[Math.floor(rnd() * brands.length)], px = x + k * pw + 2, ww = pw - 4, top = y + 3, hh = h - 6;
    g.fillStyle = b[0]; g.fillRect(px, top, ww, hh);
    g.fillStyle = b[1]; g.fillRect(px, top + hh * 0.62, ww, hh * 0.14);
    if (rnd() < 0.5) { g.beginPath(); g.arc(px + ww / 2, top + hh * 0.34, ww * 0.18, 0, 7); g.fill(); }
    else g.fillRect(px + ww * 0.2, top + hh * 0.28, ww * 0.6, hh * 0.1);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(px, top, ww * 0.18, hh);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + ww * 0.85, top, ww * 0.15, hh);
  }
}
function drawMagazine(g, x, y, w, h, i) {
  const rnd = mulberry32(5000 + i * 3);
  const bg = ['#f2c14e', '#e8302f', '#1f5fae', '#ffffff', '#2f8a3a', '#ff6fae'][i % 6];
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = grad(g, x, y + h * 0.25, x, y + h, ['#c9a28a', '#8a6a5a']); g.beginPath(); g.ellipse(x + w * 0.5, y + h * 0.52, w * 0.2, h * 0.17, 0, 0, 7); g.fill();
  g.fillStyle = ['#1d1d1f', '#3a2a20', '#2a2c30'][i % 3]; g.beginPath(); g.ellipse(x + w * 0.5, y + h * 1.05, w * 0.42, h * 0.38, 0, Math.PI, 0); g.fill();
  g.fillStyle = i % 6 === 3 ? '#c8281e' : '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'top';
  fit(g, ['VOGA', 'SPEED', 'TECH+', 'CASA', 'GREEN', 'POP'][i % 6], x + w / 2, y + 4, Math.round(h * 0.2), w * 0.9, DISP, '900 ');
  smallPrint(g, x + 4, y + h * 0.3, w * 0.35, 4, 'rgba(255,255,255,0.85)', rnd, 6);
}
function drawMailboxes(g, x, y, w, h) {
  g.fillStyle = '#8a6a3a'; g.fillRect(x, y, w, h);
  const cw = w / 6, ch = h / 5;
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
    const bx = x + c * cw + 3, by = y + r * ch + 3;
    g.fillStyle = grad(g, bx, by, bx + cw, by + ch, ['#d9b46a', '#b08a4a']); g.fillRect(bx, by, cw - 6, ch - 6);
    g.fillStyle = '#3a2a1a'; g.fillRect(bx + 6, by + ch * 0.2, cw - 18, 3);
    g.fillStyle = '#f2ead8'; g.fillRect(bx + cw * 0.18, by + ch * 0.48, cw * 0.4, ch * 0.22);
    g.fillStyle = '#333'; g.font = `bold ${Math.round(ch * 0.18)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String((5 - r) * 100 + c + 1), bx + cw * 0.38, by + ch * 0.6);
    g.fillStyle = '#5a4a2a'; g.beginPath(); g.arc(bx + cw * 0.75, by + ch * 0.6, 3, 0, 7); g.fill();
  }
}
function drawLift(g, x, y, w, h) { // lift call panel
  g.fillStyle = '#b8bcc2'; rr(g, x + 2, y + 2, w - 4, h - 4, 6); g.fill();
  g.fillStyle = '#111'; g.fillRect(x + w * 0.2, y + h * 0.08, w * 0.6, h * 0.16);
  g.fillStyle = '#ff9a3d'; g.font = `bold ${Math.round(h * 0.12)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('12 ▲', x + w / 2, y + h * 0.165);
  for (const [cy, up] of [[0.48, true], [0.72, false]]) {
    g.fillStyle = '#e8e8e8'; g.beginPath(); g.arc(x + w / 2, y + h * cy, w * 0.2, 0, 7); g.fill();
    g.fillStyle = up ? '#ffb35c' : '#555'; g.beginPath(); const s = w * 0.1; if (up) { g.moveTo(x + w / 2, y + h * cy - s); g.lineTo(x + w / 2 + s, y + h * cy + s * 0.6); g.lineTo(x + w / 2 - s, y + h * cy + s * 0.6); } else { g.moveTo(x + w / 2, y + h * cy + s); g.lineTo(x + w / 2 + s, y + h * cy - s * 0.6); g.lineTo(x + w / 2 - s, y + h * cy - s * 0.6); } g.fill();
  }
}
function drawATM(g, x, y, w, h) {
  g.fillStyle = grad(g, x, y, x, y + h, ['#1f5fae', '#0d2b5e']); g.fillRect(x, y, w, h);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, '카드를 넣어 주세요', x + w / 2, y + h * 0.4, Math.round(h * 0.14), w * 0.86, KO_TXT, '700 ');
  g.globalAlpha = 0.7; fit(g, 'INSERT CARD', x + w / 2, y + h * 0.6, Math.round(h * 0.1), w * 0.8, DISP, '800 '); g.globalAlpha = 1;
  g.fillStyle = '#ffd23f'; g.fillRect(x + w * 0.1, y + h * 0.82, w * 0.8, 3);
}
function drawPOS(g, x, y, w, h) {
  g.fillStyle = '#0b1a2a'; g.fillRect(x, y, w, h);
  g.fillStyle = '#2fbf71'; g.fillRect(x, y, w, h * 0.16);
  g.fillStyle = '#e8f4ff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(h * 0.09)}px ${KO_TXT}`;
  ['상품 3', '할인 0', '합계'].forEach((t, k) => g.fillText(t, x + w * 0.08, y + h * (0.32 + k * 0.17)));
  g.textAlign = 'right'; ['12,400', '0', '12,400'].forEach((t, k) => g.fillText(t, x + w * 0.92, y + h * (0.32 + k * 0.17)));
  g.fillStyle = '#ffd23f'; g.fillRect(x + w * 0.08, y + h * 0.8, w * 0.84, h * 0.12);
}
function drawFlyer(g, x, y, w, h, i) {
  const rnd = mulberry32(6100 + i * 5);
  const T = [['방 구함', '#ffffff'], ['고양이를 찾아요', '#fff6c9'], ['기타 레슨', '#e9f4ff'], ['요가 클래스', '#f0ffe9'], ['자전거 팝니다', '#ffffff'], ['밴드 멤버 모집', '#ffe9f2']][i % 6];
  g.fillStyle = T[1]; g.fillRect(x, y, w, h);
  g.fillStyle = '#1d1d1f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, T[0], x + w / 2, y + h * 0.14, Math.round(h * 0.11), w * 0.88, KO);
  if (i % 6 === 1) { g.fillStyle = '#8a7a6a'; g.beginPath(); g.ellipse(x + w / 2, y + h * 0.38, w * 0.22, h * 0.12, 0, 0, 7); g.fill(); }
  smallPrint(g, x + 8, y + h * (i % 6 === 1 ? 0.56 : 0.3), w - 16, 7, 'rgba(0,0,0,0.5)', rnd, 7);
  for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + k * w / 6, y + h * 0.82, 1, h * 0.18); g.save(); g.translate(x + k * w / 6 + w / 12, y + h * 0.91); g.rotate(-Math.PI / 2); g.fillStyle = '#333'; g.font = `9px ${DISP}`; g.fillText('010-' + String(1000 + Math.floor(rnd() * 8999)), 0, 0); g.restore(); }
}
function drawLeaves(g, x, y, w, h, i) {
  const rnd = mulberry32(7000 + i);
  g.clearRect(x, y, w, h);
  const cx = x + w / 2, by = y + h * 0.98;
  if (i % 2 === 0) { // broad leaves (fiddle-leaf / rubber plant)
    for (let k = 0; k < 16; k++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * 2.4, L = h * (0.35 + rnd() * 0.55);
      const lx = cx + Math.cos(a) * L * 0.55, ly = by + Math.sin(a) * L;
      g.strokeStyle = '#3d5a2a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, by); g.quadraticCurveTo(cx + (lx - cx) * 0.3, ly + (by - ly) * 0.4, lx, ly); g.stroke();
      const s = w * (0.07 + rnd() * 0.05), ang = a + Math.PI / 2 + (rnd() - 0.5) * 0.6;
      g.fillStyle = `hsl(${105 + rnd() * 25}, ${45 + rnd() * 20}%, ${22 + rnd() * 14}%)`;
      g.save(); g.translate(lx, ly); g.rotate(ang); g.beginPath(); g.ellipse(0, -s * 0.9, s * 0.62, s * 1.15, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(200,230,170,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 2); g.stroke(); g.restore();
    }
  } else { // arching fronds (palm / fern)
    for (let k = 0; k < 11; k++) {
      const a = -Math.PI / 2 + (k / 10 - 0.5) * 2.6, L = h * (0.6 + rnd() * 0.35);
      const ex = cx + Math.cos(a) * L * 0.7, ey = by + Math.sin(a) * L * 0.75 + L * 0.2 * Math.abs(Math.cos(a));
      const mx = cx + Math.cos(a) * L * 0.4, my = by + Math.sin(a) * L * 0.85;
      g.strokeStyle = '#3d6a2a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, by); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
      for (let t = 0.15; t < 1; t += 0.06) {
        const px = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * mx + t * t * ex, py = (1 - t) * (1 - t) * by + 2 * (1 - t) * t * my + t * t * ey;
        const dx = 2 * (1 - t) * (mx - cx) + 2 * t * (ex - mx), dy = 2 * (1 - t) * (my - by) + 2 * t * (ey - my), dl = Math.hypot(dx, dy) || 1;
        const nx = -dy / dl, ny = dx / dl, Lf = w * 0.11 * (1 - t * 0.6);
        g.strokeStyle = `hsl(${100 + rnd() * 20}, 50%, ${24 + rnd() * 12}%)`; g.lineWidth = 3;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(px, py); g.lineTo(px + nx * Lf * s + dx / dl * Lf * 0.5, py + ny * Lf * s + dy / dl * Lf * 0.5); g.stroke(); }
      }
    }
  }
}
function drawClubVisual(g, x, y, w, h, i) {
  const rnd = mulberry32(8100 + i);
  g.fillStyle = '#05020a'; g.fillRect(x, y, w, h);
  if (i % 3 === 0) { for (let k = 0; k < 14; k++) { g.strokeStyle = `hsla(${280 + k * 8}, 100%, 60%, 0.8)`; g.lineWidth = 3; g.beginPath(); g.arc(x + w / 2, y + h / 2, 6 + k * 9, 0, 7); g.stroke(); } }
  else if (i % 3 === 1) { for (let k = 0; k < 24; k++) { const bh = h * (0.1 + rnd() * 0.8); g.fillStyle = `hsl(${180 + k * 6}, 100%, 55%)`; g.fillRect(x + k * w / 24 + 1, y + h - bh, w / 24 - 2, bh); } }
  else { for (let k = 0; k < 9; k++) { g.strokeStyle = `hsla(${320 - k * 15}, 100%, 60%, 0.9)`; g.lineWidth = 4; g.beginPath(); for (let px = 0; px <= w; px += 4) g.lineTo(x + px, y + h / 2 + Math.sin(px * 0.05 + k * 0.7) * h * 0.35 * (1 - k * 0.08)); g.stroke(); } }
}
function drawBankSign(g, x, y, w, h, i) {
  g.fillStyle = '#123a6b'; g.fillRect(x, y, w, h);
  g.fillStyle = '#d9b25f'; g.fillRect(x, y + h - 4, w, 4);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `${Math.round(h * 0.5)}px ${KO}`; g.fillText(['1번 창구', '2번 창구', '3번 창구', '4번 창구', '상담', 'VIP'][i % 6], x + w / 2, y + h * 0.5);
}
function drawShelfHeader(g, x, y, w, h, i) {
  const SH = [['과자 · 스낵', '#e8302f'], ['음료', '#1f5fae'], ['생활용품', '#2f8a3a'], ['라면 · 즉석식품', '#ff7a1a'], ['건강 · 의약품', '#14935a'], ['와인 · 위스키', '#7a1f2c'], ['맥주 · 소주', '#c98a1a'], ['스킨케어', '#ff6fae'], ['아이스크림', '#2fa8e0'], ['도시락 · 간편식', '#e8a01a'], ['처방 조제', '#14935a'], ['일반 의약품', '#1f5fae'], ['탄약', '#6e1d1a'], ['사격 용품', '#3a3d30']];
  const L = SH[i % SH.length];
  g.fillStyle = L[1]; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x, y, w, h * 0.45);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, L[0], x + w / 2, y + h * 0.54, Math.round(h * 0.6), w * 0.9, KO);
}
function drawTowel(g, x, y, w, h, i) { // barber / gym towel stack front, fabric weave
  g.fillStyle = ['#f2f2f2', '#1d1d1f', '#2e3d4f', '#c8281e'][i % 4]; g.fillRect(x, y, w, h);
  for (let k = 0; k < h; k += 3) { g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x, y + k, w, 1); }
}
function drawRecord(g, x, y, w, h, i) { // album covers (bar / cafe walls)
  const rnd = mulberry32(9100 + i);
  const bg = ['#1d1d1f', '#f2c14e', '#e4572e', '#17bebb', '#f4efe4', '#7a3dbf'][i % 6];
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.globalAlpha = 0.9;
  for (let k = 0; k < 4; k++) { g.fillStyle = ['#ffffff', '#1d1d1f', '#ff3d7a', '#3dd6ff', '#ffd23f'][Math.floor(rnd() * 5)]; if (rnd() < 0.5) { g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, w * (0.1 + rnd() * 0.25), 0, 7); g.fill(); } else g.fillRect(x + rnd() * w * 0.7, y + rnd() * h * 0.7, w * (0.1 + rnd() * 0.4), h * (0.05 + rnd() * 0.2)); }
  g.globalAlpha = 1;
  g.fillStyle = bg === '#f4efe4' || bg === '#f2c14e' ? '#1d1d1f' : '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.font = `900 ${Math.round(h * 0.13)}px ${DISP}`; g.fillText(['NIGHT DRIVE', 'SUNSET', 'CORAL', 'WAVES', 'BLUE NOTE', 'NEON'][i % 6], x + 6, y + 6);
}

// ---------- boards (the surf shop builds each board's plate from the same outline, so the art fits it) ----------
// surfboards: shape 0 shortboard, 1 longboard, 2 fish, 3 funboard; base = the deck colour, a / b = the art's colours
export const SURF = [
  { shape: 1, base: '#fbf3e0', a: '#d9534f', b: '#2d7ac9' },
  { shape: 0, base: '#f6f3ec', a: '#0e7c86', b: '#ffb347' },
  { shape: 2, base: '#3dd6c4', a: '#ffffff', b: '#ff7a3d' },
  { shape: 0, base: '#ffffff', a: '#ff57a8', b: '#1f2a44' },
  { shape: 3, base: '#ffd23f', a: '#1f2a44', b: '#ffffff' },
  { shape: 1, base: '#2d7ac9', a: '#ffffff', b: '#ffd23f' },
  { shape: 0, base: '#ff7a3d', a: '#ffffff', b: '#1f2a44' },
  { shape: 2, base: '#f2ead8', a: '#3a6a2a', b: '#c98a1a' },
];
// a board's outline as [x, y]: x -1..1 across, y -1 (tail) .. 1 (nose); denser near the ends
export function boardOutline(shape, n = 22) {
  const S = (x) => Math.max(0, Math.sin(x)), C = (x) => Math.max(0, Math.cos(x)), H = Math.PI / 2;   // clamped: a cos a hair past 90 degrees would make a NaN
  const hw = (t) => {
    if (shape === 1) return (t < 0.5 ? 0.5 + 0.5 * S((t / 0.5) * H) ** 0.6 : C(((t - 0.5) / 0.5) * H) ** 0.42) * (t < 0.05 ? Math.sqrt(1 - ((0.05 - t) / 0.05) ** 2) : 1);
    if (shape === 2) return t < 0.42 ? 0.6 + 0.4 * S((t / 0.42) * H) ** 0.7 : C(((t - 0.42) / 0.58) * H) ** 0.85;
    if (shape === 3) return (t < 0.48 ? 0.42 + 0.58 * S((t / 0.48) * H) ** 0.65 : C(((t - 0.48) / 0.52) * H) ** 0.7) * (t < 0.04 ? Math.sqrt(1 - ((0.04 - t) / 0.04) ** 2) : 1);
    return t < 0.45 ? 0.34 + 0.66 * S((t / 0.45) * H) ** 0.7 : C(((t - 0.45) / 0.55) * H) ** 1.1;
  };
  const T = (i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / n), out = [];
  for (let i = 0; i <= n; i++) { const t = T(i); out.push([Math.max(0, hw(t)), 2 * t - 1]); }
  for (let i = n - 1; i >= 1; i--) { const t = T(i); out.push([-Math.max(0, hw(t)), 2 * t - 1]); }
  const w0 = hw(0);
  if (w0 > 0.001) { out.push([-w0, -1]); if (shape === 2) out.push([0, -0.84]); }
  return out;
}
// a skateboard deck: straight sides and round ends; e = the width over the length (the ends' share of y)
export function deckOutline(e = 0.26, n = 8) {
  const out = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI; out.push([Math.cos(t), 1 - e + e * Math.sin(t)]); }
  for (let i = 0; i <= n; i++) { const t = Math.PI + (i / n) * Math.PI; out.push([Math.cos(t), -1 + e + e * Math.sin(t)]); }
  return out;
}
function outlinePath(g, pts, cx, cy, sx, sy) {
  g.beginPath(); pts.forEach((p, k) => { const px = cx + p[0] * sx, py = cy - p[1] * sy; if (k) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath();
}
function drawSurf(g, x, y, w, h, i) {
  const B = SURF[i % SURF.length], cx = x + w / 2, cy = y + h / 2, sx = w / 2 - 0.5, sy = h / 2 - 0.5;
  g.save();
  outlinePath(g, boardOutline(B.shape, 48), cx, cy, sx, sy);
  g.fillStyle = B.base; g.fill(); g.clip();
  const Y = (v) => cy - v * sy;   // board y (-1 tail .. 1 nose) -> canvas
  switch (i % 8) {
    case 0: // racing stripes down the middle and a round badge near the nose
      for (const s of [-1, 1]) { g.fillStyle = B.a; g.fillRect(cx + s * 7 - 3, y, 6, h); g.fillStyle = B.b; g.fillRect(cx + s * 11 - 1, y, 2, h); }
      g.fillStyle = B.b; g.beginPath(); g.arc(cx, Y(0.55), 9, 0, 7); g.fill(); g.fillStyle = B.base; g.beginPath(); g.arc(cx, Y(0.55), 5, 0, 7); g.fill();
      break;
    case 1: // a colour fade over the tail, a slim pinline
      g.fillStyle = grad(g, 0, Y(-1), 0, Y(-0.2), [B.b, 'rgba(255,179,71,0)']); g.fillRect(x, Y(-0.2), w, Y(-1) - Y(-0.2));
      g.strokeStyle = B.a; g.lineWidth = 1.5; outlinePath(g, boardOutline(B.shape, 48), cx, cy, sx - 5, sy - 6); g.stroke();
      g.fillStyle = B.a; g.beginPath(); g.moveTo(cx, Y(0.32)); g.lineTo(cx + 9, Y(0.18)); g.lineTo(cx, Y(0.04)); g.lineTo(cx - 9, Y(0.18)); g.fill();
      break;
    case 2: // white rails, an orange flower near the nose
      g.strokeStyle = B.a; g.lineWidth = 9; outlinePath(g, boardOutline(B.shape, 48), cx, cy, sx, sy); g.stroke();
      g.fillStyle = B.b; for (let k = 0; k < 6; k++) { const t = (k / 6) * Math.PI * 2; g.beginPath(); g.ellipse(cx + Math.cos(t) * 6, Y(0.45) + Math.sin(t) * 6, 6, 3.5, t, 0, 7); g.fill(); }
      g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(cx, Y(0.45), 3.5, 0, 7); g.fill();
      break;
    case 3: { // sprayed nose and tail
      for (const [v, r] of [[1, 0.5], [-1, 0.35]]) { const rg = g.createRadialGradient(cx, Y(v), 2, cx, Y(v), h * r); rg.addColorStop(0, B.a); rg.addColorStop(1, 'rgba(255,87,168,0)'); g.fillStyle = rg; g.fillRect(x, y, w, h); }
      g.fillStyle = B.b; g.font = `900 ${Math.round(w * 0.3)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(cx, Y(0.05)); g.rotate(-Math.PI / 2); g.fillText('SOLARA', 0, 0); g.restore();
      break;
    }
    case 4: // bands across the nose
      for (let k = 0; k < 3; k++) { g.fillStyle = k % 2 ? B.b : B.a; g.fillRect(x, Y(0.62 - k * 0.07), w, Y(0.55) - Y(0.62)); }
      g.fillStyle = B.a; g.fillRect(x, Y(-0.7), w, 3);
      break;
    case 5: { // a sun over a wave line
      g.fillStyle = B.b; g.beginPath(); g.arc(cx, Y(0.2), w * 0.28, 0, 7); g.fill();
      g.strokeStyle = B.a; g.lineWidth = 3; g.beginPath();
      for (let k = 0; k <= 20; k++) { const px = x + (k / 20) * w, py = Y(0.02) + Math.sin(k * 0.9) * 3; if (k) g.lineTo(px, py); else g.moveTo(px, py); }
      g.stroke();
      g.strokeStyle = B.a; g.lineWidth = 2; outlinePath(g, boardOutline(B.shape, 48), cx, cy, sx - 4, sy - 4); g.stroke();
      break;
    }
    case 6: // a centre stripe with an outline
      g.fillStyle = B.b; g.fillRect(cx - 9, y, 18, h); g.fillStyle = B.a; g.fillRect(cx - 6, y, 12, h);
      break;
    default: { // palm leaves and a gold dot
      g.fillStyle = B.a;
      for (let k = 0; k < 5; k++) { const t = -Math.PI / 2 + (k - 2) * 0.55; g.beginPath(); g.ellipse(cx + Math.cos(t) * 11, Y(0.4) + Math.sin(t) * 11, 12, 3.2, t, 0, 7); g.fill(); }
      g.fillRect(cx - 1.2, Y(0.4), 2.4, Y(0.05) - Y(0.4));
      g.fillStyle = B.b; g.beginPath(); g.arc(cx, Y(-0.55), 5, 0, 7); g.fill();
    }
  }
  g.fillStyle = 'rgba(70,45,25,0.55)'; g.fillRect(cx - 0.6, y, 1.2, h);                      // stringer
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(cx - w * 0.3, y, w * 0.08, h);           // gloss
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.16)'; outlinePath(g, boardOutline(B.shape, 48), cx, cy, sx, sy); g.stroke();
  g.restore();
}
function drawDeck(g, x, y, w, h, i) {
  const cx = x + w / 2, cy = y + h / 2, sx = w / 2 - 0.5, sy = h / 2 - 0.5, pts = deckOutline(w / h, 16);
  g.save(); outlinePath(g, pts, cx, cy, sx, sy); g.clip();
  switch (i % 6) {
    case 0: g.fillStyle = '#1d1d1f'; g.fillRect(x, y, w, h); g.fillStyle = '#e8302f'; g.beginPath(); g.arc(cx, cy - h * 0.18, w * 0.36, 0, 7); g.fill();
      g.fillStyle = '#ffffff'; g.font = `900 ${Math.round(w * 0.42)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(cx, cy + h * 0.12); g.rotate(-Math.PI / 2); g.fillText('SOLARA', 0, 0); g.restore(); break;
    case 1: g.fillStyle = grad(g, 0, y, 0, y + h, ['#ffb347', '#ff5e7e', '#6b3fa0']); g.fillRect(x, y, w, h);
      g.fillStyle = '#1a1020'; g.fillRect(cx - 1.5, cy - h * 0.05, 3, h * 0.4);
      for (let k = 0; k < 5; k++) { const t = -Math.PI / 2 + (k - 2) * 0.6; g.beginPath(); g.ellipse(cx + Math.cos(t) * 12, cy - h * 0.05 + Math.sin(t) * 12, 13, 3.5, t, 0, 7); g.fill(); } break;
    case 2: { const q = w / 5; for (let r = 0; r < 12; r++) for (let c = 0; c < 5; c++) { g.fillStyle = (r + c) % 2 ? '#111' : '#f2f2f2'; g.fillRect(x + c * q, y + r * q, q, q); }
      g.fillStyle = '#d02f2f'; g.fillRect(x, cy + h * 0.05, w, h); break; }
    case 3: g.fillStyle = '#d9b98a'; g.fillRect(x, y, w, h); g.strokeStyle = 'rgba(120,80,40,0.25)'; g.lineWidth = 1;
      for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(x + 3 + k * 6, y); g.bezierCurveTo(x + 6 + k * 6, y + h * 0.4, x + k * 6, y + h * 0.6, x + 4 + k * 6, y + h); g.stroke(); }
      g.fillStyle = '#0e7c86'; g.beginPath(); g.moveTo(x, cy + 20); for (let k = 0; k <= 10; k++) g.lineTo(x + (k / 10) * w, cy + 8 + Math.sin(k * 1.3) * 6); g.lineTo(x + w, cy + 30); g.lineTo(x, cy + 30); g.fill(); break;
    case 4: g.fillStyle = '#1f5fae'; g.fillRect(x, y, w, h); for (let k = 4; k > 0; k--) { g.fillStyle = k % 2 ? '#ffd23f' : '#ffffff'; g.beginPath(); g.arc(cx, cy, k * 6, 0, 7); g.fill(); } break;
    default: g.fillStyle = '#ff7eb6'; g.fillRect(x, y, w, h); g.fillStyle = '#ffe02f';
      g.beginPath(); g.moveTo(cx + 8, cy - 40); g.lineTo(cx - 10, cy + 4); g.lineTo(cx + 1, cy + 4); g.lineTo(cx - 8, cy + 42); g.lineTo(cx + 11, cy - 6); g.lineTo(cx, cy - 6); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.55)';   // truck bolts
  for (const s of [-1, 1]) for (const [bx, by] of [[-5, 0], [5, 0], [-5, 9], [5, 9]]) g.fillRect(cx + bx - 1, cy + s * (h * 0.31 + by) - 1, 2, 2);
  g.restore();
}
// blacklight carpet: neon squiggles, planets and stars on navy, wrapping round so tiles join
function drawCarpet(g, x, y, w, h) {
  const rnd = mulberry32(4242);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#0d0a24'; g.fillRect(x, y, w, h);
  const cols = ['#ff3dd8', '#3dd6ff', '#ffe02f', '#57ff8a', '#ff7a3d', '#9a6bff'];
  const items = [];
  for (let k = 0; k < 34; k++) items.push({ t: Math.floor(rnd() * 4), px: rnd() * w, py: rnd() * h, c: cols[Math.floor(rnd() * cols.length)], r: 5 + rnd() * 9, a: rnd() * 6.3 });
  for (const it of items) for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
    const px = x + it.px + ox, py = y + it.py + oy;
    if (px < x - 30 || px > x + w + 30 || py < y - 30 || py > y + h + 30) continue;
    g.strokeStyle = it.c; g.fillStyle = it.c; g.lineWidth = 2.5;
    if (it.t === 0) { g.beginPath(); for (let q = 0; q <= 12; q++) { const sx = px + Math.cos(it.a) * (q - 6) * 2.6 - Math.sin(it.a) * Math.sin(q * 1.1) * 4, sy = py + Math.sin(it.a) * (q - 6) * 2.6 + Math.cos(it.a) * Math.sin(q * 1.1) * 4; if (q) g.lineTo(sx, sy); else g.moveTo(sx, sy); } g.stroke(); }
    else if (it.t === 1) { g.beginPath(); g.arc(px, py, it.r * 0.6, 0, 7); g.fill(); g.beginPath(); g.ellipse(px, py, it.r * 1.1, it.r * 0.32, it.a, 0, 7); g.stroke(); }
    else if (it.t === 2) { g.beginPath(); for (let q = 0; q < 8; q++) { const rr2 = q % 2 ? it.r * 0.3 : it.r * 0.8, t = it.a + (q / 8) * Math.PI * 2; if (q) g.lineTo(px + Math.cos(t) * rr2, py + Math.sin(t) * rr2); else g.moveTo(px + Math.cos(t) * rr2, py + Math.sin(t) * rr2); } g.closePath(); g.fill(); }
    else { g.beginPath(); for (let q = 0; q < 3; q++) { const t = it.a + (q / 3) * Math.PI * 2; if (q) g.lineTo(px + Math.cos(t) * it.r * 0.7, py + Math.sin(t) * it.r * 0.7); else g.moveTo(px + Math.cos(t) * it.r * 0.7, py + Math.sin(t) * it.r * 0.7); } g.closePath(); g.stroke(); }
  }
  g.restore();
}
function drawScore(g, x, y, w, h, i) {
  g.fillStyle = '#050505'; g.fillRect(x, y, w, h);
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#ffb02e'; g.font = `700 ${Math.round(h * 0.26)}px ${DISP}`;
  g.fillText(i % 2 ? 'TIME' : 'SCORE', x + 6, y + h * 0.24);
  g.textAlign = 'right'; g.fillStyle = '#ff3d2e'; g.shadowColor = '#ff3d2e'; g.shadowBlur = 8;
  g.font = `900 ${Math.round(h * 0.78)}px ${DISP}`; g.fillText(i % 2 ? '45' : '128', x + w - 6, y + h * 0.58); g.shadowBlur = 0;
}
function drawArrow(g, x, y, w, h) {
  g.fillStyle = '#16102a'; g.fillRect(x, y, w, h);
  g.fillStyle = grad(g, x, y, x, y + h, ['#ff57e6', '#3dd6ff']);
  g.beginPath(); g.moveTo(x + w / 2, y + h * 0.12); g.lineTo(x + w * 0.86, y + h * 0.5); g.lineTo(x + w * 0.64, y + h * 0.5); g.lineTo(x + w * 0.64, y + h * 0.88);
  g.lineTo(x + w * 0.36, y + h * 0.88); g.lineTo(x + w * 0.36, y + h * 0.5); g.lineTo(x + w * 0.14, y + h * 0.5); g.closePath(); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.stroke();
}
function drawDirectory(g, x, y, w, h) {
  g.fillStyle = grad(g, x, y, x, y + h, ['#16181c', '#0b0c0e']); g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#d9b25f';
  g.font = `${Math.round(h * 0.075)}px ${KO}`; g.fillText('층별 안내', x + w / 2, y + h * 0.075);
  g.font = `600 ${Math.round(h * 0.03)}px ${KO_TXT}`; g.fillText('FLOOR GUIDE', x + w / 2, y + h * 0.13);
  g.fillRect(x + w * 0.1, y + h * 0.16, w * 0.8, 1.5);
  const rows = [['12F', '베이 트러스트 본사'], ['10F', '솔라라 미디어'], ['9F', '코스탈 법률사무소'], ['7F', '하버 디자인 랩'], ['5F', '선라이즈 치과'], ['3F', '블루웨이브 아카데미'], ['2F', '공유 오피스 라운지'], ['1F', '로비 · 안내']];
  rows.forEach(([f, n], k) => {
    const ry = y + h * (0.22 + k * 0.095);
    g.textAlign = 'left'; g.fillStyle = '#d9b25f'; g.font = `700 ${Math.round(h * 0.045)}px ${DISP}`; g.fillText(f, x + w * 0.09, ry);
    g.fillStyle = '#f2f2f2'; fit(g, n, x + w * 0.28, ry, Math.round(h * 0.042), w * 0.66, KO_TXT, '600 ');
    g.fillStyle = 'rgba(217,178,95,0.25)'; g.fillRect(x + w * 0.09, ry + h * 0.045, w * 0.82, 1);
  });
}
function drawParcel(g, x, y, w, h) {
  g.fillStyle = '#0f4c8a'; g.fillRect(x, y, w, h);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `${Math.round(h * 0.17)}px ${KO}`; g.fillText('무인 택배함', x + w / 2, y + h * 0.2);
  for (const [k, t] of [[0, '택배 찾기'], [1, '택배 보내기']]) {
    g.fillStyle = k ? '#2d7ac9' : '#ffd23f'; rr(g, x + w * 0.1, y + h * (0.38 + k * 0.3), w * 0.8, h * 0.22, 4); g.fill();
    g.fillStyle = k ? '#ffffff' : '#1d1d1f'; g.font = `700 ${Math.round(h * 0.12)}px ${KO_TXT}`; g.fillText(t, x + w / 2, y + h * (0.49 + k * 0.3));
  }
}
function drawPrize(g, x, y, w, h) {
  g.fillStyle = '#120a1e'; g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#ff3dd8'; g.shadowBlur = 12; g.fillStyle = '#ff7ae6'; g.font = `${Math.round(h * 0.5)}px ${KO}`; g.fillText('경품 교환소', x + w * 0.5, y + h * 0.42);
  g.shadowColor = '#3dd6ff'; g.fillStyle = '#9aeaff'; g.font = `900 ${Math.round(h * 0.2)}px ${DISP}`; g.fillText('★ PRIZES ★', x + w * 0.5, y + h * 0.82);
  g.shadowBlur = 0;
}
function drawClawTop(g, x, y, w, h) {
  g.fillStyle = grad(g, x, y, x + w, y, ['#ff3d8a', '#ffb02e']); g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.shadowColor = '#7a0f3a'; g.shadowBlur = 4;
  g.font = `${Math.round(h * 0.62)}px ${KO}`; g.fillText('인형뽑기', x + w / 2, y + h / 2 + 1); g.shadowBlur = 0;
  g.fillStyle = '#fff6a0'; for (let k = 0; k < 10; k++) { g.beginPath(); g.arc(x + 6 + k * (w - 12) / 9, y + 4, 2, 0, 7); g.fill(); g.beginPath(); g.arc(x + 6 + k * (w - 12) / 9, y + h - 4, 2, 0, 7); g.fill(); }
}

// ---------- the gun shop and the safehouse ----------
// category boards over the long-gun wall
const GUN_HEADS = [['라이플', 'RIFLES', '#6e1d1a'], ['전술 소총', 'TACTICAL', '#1d1e20'], ['산탄총', 'SHOTGUNS', '#2c4428'], ['레버 액션', 'LEVER ACTION', '#4f3522']];
function drawGunHead(g, x, y, w, h, i) {
  const [ko, en, bg] = GUN_HEADS[i % GUN_HEADS.length];
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = grad(g, x, y, x, y + h, ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.25)']); g.fillRect(x, y, w, h);
  g.fillStyle = '#c9a24a'; g.fillRect(x, y + 3, w, 2); g.fillRect(x, y + h - 5, w, 2);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 2;
  for (const cx of [x + h * 0.62, x + w - h * 0.62]) {
    const cy = y + h / 2, r = h * 0.24;
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.moveTo(cx - r * 1.45, cy); g.lineTo(cx + r * 1.45, cy); g.moveTo(cx, cy - r * 1.45); g.lineTo(cx, cy + r * 1.45); g.stroke();
  }
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, ko, x + w / 2, y + h * 0.41, Math.round(h * 0.46), w * 0.62, KO);
  g.globalAlpha = 0.8; fit(g, en, x + w / 2, y + h * 0.79, Math.round(h * 0.22), w * 0.6, DISP, '800 '); g.globalAlpha = 1;
}
// ammunition box ends: calibre, load, round count (AMMO_BG: the boxes' own colour, for their sides)
export const AMMO = [['9MM', 'FMJ 115GR', '#2f6b3f'], ['.45 ACP', 'FMJ 230GR', '#7a1f1c'], ['.380 AUTO', 'JHP 90GR', '#1f4e8c'], ['.22 LR', 'HV 40GR', '#c9951a'], ['5.56', 'M193 55GR', '#3a3a3c'], ['.308 WIN', 'SP 150GR', '#5a3c26'], ['12 GA', '00 BUCK', '#b82222'], ['20 GA', '#6 SHOT', '#1f6b6b']];
export const AMMO_BG = AMMO.map((a) => a[2]);
function drawAmmo(g, x, y, w, h, i) {
  const [cal, load, bg] = AMMO[i % AMMO.length];
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y, 3, h); g.fillRect(x + w - 3, y, 3, h);
  g.fillStyle = '#f4f0e4'; g.fillRect(x, y + h * 0.6, w, h * 0.22);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, cal, x + w / 2, y + h * 0.32, Math.round(h * 0.44), w * 0.9, DISP, '900 ');
  g.fillStyle = bg; fit(g, load, x + w / 2, y + h * 0.71, Math.round(h * 0.17), w * 0.88, DISP, '800 ');
  g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = `700 ${Math.round(h * 0.13)}px ${DISP}`; g.fillText(i % AMMO.length >= 6 ? '25 SHELLS' : '50 ROUNDS', x + w / 2, y + h * 0.92);
}
// carded accessories hanging on the slatwall: a coloured header with the name, the thing in its blister, a price
const GEAR = [['홀스터', '#1d1d1f', 49], ['조준경', '#2a2c30', 189], ['손질 세트', '#c8281e', 29], ['슬링', '#4a5236', 24], ['전술 랜턴', '#1f4e8c', 79], ['귀마개', '#e8701a', 35]];
function drawGear(g, x, y, w, h, i) {
  const [name, ac, price] = GEAR[i % GEAR.length], cx = x + w / 2, cy = y + h * 0.56, t = i % GEAR.length;
  g.fillStyle = '#f2f0ea'; g.fillRect(x, y, w, h);
  g.fillStyle = ac; g.fillRect(x, y, w, h * 0.21);
  g.fillStyle = '#cfcbc2'; rr(g, x + w * 0.38, y + h * 0.035, w * 0.24, h * 0.045, 3); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fit(g, name, cx, y + h * 0.145, Math.round(h * 0.1), w * 0.9, KO);
  g.fillStyle = 'rgba(170,190,200,0.35)'; rr(g, x + w * 0.1, y + h * 0.26, w * 0.8, h * 0.58, 6); g.fill();
  g.fillStyle = '#1d1d1f'; g.strokeStyle = '#1d1d1f';
  if (t === 0) { g.beginPath(); g.moveTo(cx - w * 0.2, cy - h * 0.2); g.lineTo(cx + w * 0.2, cy - h * 0.2); g.lineTo(cx + w * 0.14, cy + h * 0.22); g.lineTo(cx - w * 0.05, cy + h * 0.22); g.lineTo(cx - w * 0.12, cy - h * 0.02); g.closePath(); g.fill(); g.fillStyle = '#5a5e66'; g.fillRect(cx - w * 0.2, cy - h * 0.2, w * 0.4, h * 0.03); }
  else if (t === 1) { g.fillRect(cx - w * 0.32, cy - h * 0.03, w * 0.64, h * 0.06); g.fillRect(cx - w * 0.38, cy - h * 0.05, w * 0.12, h * 0.1); g.fillRect(cx + w * 0.2, cy - h * 0.07, w * 0.18, h * 0.14); g.fillRect(cx - w * 0.05, cy - h * 0.1, w * 0.1, h * 0.05); }
  else if (t === 2) { g.fillStyle = '#c9a24a'; for (let k = 0; k < 3; k++) g.fillRect(cx - w * 0.26 + k * w * 0.2, cy - h * 0.22, w * 0.05, h * 0.36); g.fillStyle = '#1d1d1f'; g.fillRect(cx - w * 0.32, cy + h * 0.13, w * 0.64, h * 0.08); }
  else if (t === 3) { g.lineWidth = w * 0.08; g.beginPath(); g.ellipse(cx, cy, w * 0.25, h * 0.19, 0, 0, 7); g.stroke(); g.fillStyle = '#8a8a8a'; g.fillRect(cx - w * 0.08, cy + h * 0.15, w * 0.16, h * 0.06); }
  else if (t === 4) { g.fillRect(cx - w * 0.08, cy - h * 0.18, w * 0.16, h * 0.36); g.fillRect(cx - w * 0.12, cy - h * 0.25, w * 0.24, h * 0.08); g.fillStyle = '#ffe9a8'; g.fillRect(cx - w * 0.09, cy - h * 0.25, w * 0.18, h * 0.025); }
  else { g.fillStyle = ac; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * w * 0.2, cy + h * 0.05, w * 0.12, h * 0.1, 0, 0, 7); g.fill(); } g.strokeStyle = '#1d1d1f'; g.lineWidth = w * 0.05; g.beginPath(); g.arc(cx, cy + h * 0.03, w * 0.21, Math.PI * 1.05, Math.PI * 1.95); g.stroke(); }
  g.fillStyle = '#c8281e'; g.font = `900 ${Math.round(h * 0.1)}px ${DISP}`; g.fillText('$' + price, cx, y + h * 0.925);
}
// paper targets: a silhouette with scoring rings, a bullseye; a few holes in each
function drawTarget(g, x, y, w, h, i) {
  const rnd = mulberry32(8800 + i), cx = x + w / 2;
  g.fillStyle = i % 2 ? '#f4f1e8' : '#e6d9bc'; g.fillRect(x, y, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let hx = cx, hy;
  if (i % 2 === 0) {
    g.fillStyle = '#1d1d1f';
    g.beginPath(); g.arc(cx, y + h * 0.19, w * 0.13, 0, 7); g.fill();
    g.beginPath(); g.moveTo(cx - w * 0.1, y + h * 0.29); g.lineTo(cx + w * 0.1, y + h * 0.29); g.lineTo(cx + w * 0.4, y + h * 0.43); g.lineTo(cx + w * 0.43, y + h * 0.95); g.lineTo(cx - w * 0.43, y + h * 0.95); g.lineTo(cx - w * 0.4, y + h * 0.43); g.closePath(); g.fill();
    hy = y + h * 0.56;
    g.strokeStyle = '#f4f1e8'; g.lineWidth = 1.5;
    for (const r of [0.07, 0.15, 0.23, 0.31]) { g.beginPath(); g.ellipse(cx, hy, w * r, w * r * 1.3, 0, 0, 7); g.stroke(); }
    g.fillStyle = '#f4f1e8'; g.font = `700 ${Math.round(h * 0.035)}px ${DISP}`;
    ['10', '9', '8', '7'].forEach((s, k) => g.fillText(s, cx, hy - w * (0.03 + k * 0.08) * 1.3));
  } else {
    hy = y + h * 0.47;
    const R = w * 0.44;
    for (let k = 10; k >= 1; k--) {
      const r = (R * k) / 10;
      g.fillStyle = k > 6 ? '#f4f1e8' : '#1d1d1f'; g.beginPath(); g.arc(cx, hy, r, 0, 7); g.fill();
      g.strokeStyle = k > 6 ? '#1d1d1f' : '#f4f1e8'; g.lineWidth = 1; g.beginPath(); g.arc(cx, hy, r, 0, 7); g.stroke();
    }
    g.fillStyle = '#c8281e'; g.beginPath(); g.arc(cx, hy, R * 0.05, 0, 7); g.fill();
    g.fillStyle = '#1d1d1f'; g.font = `${Math.round(h * 0.06)}px ${KO}`; g.fillText('25M 정밀 사격', cx, y + h * 0.08);
    g.font = `800 ${Math.round(h * 0.045)}px ${DISP}`; g.fillText('IRONSIGHT RANGE', cx, y + h * 0.93);
  }
  for (let k = 0; k < 6; k++) {
    const px = hx + (rnd() - 0.5) * w * 0.32, py = hy + (rnd() - 0.5) * w * 0.4;
    g.fillStyle = '#e8e2d2'; g.beginPath(); g.arc(px, py, 3.4, 0, 7); g.fill();
    g.fillStyle = '#0c0c0c'; g.beginPath(); g.arc(px, py, 2.2, 0, 7); g.fill();
  }
}
// the shop's own logo board: a red crosshair, IRONSIGHT, the Korean name
function drawGunLogo(g, x, y, w, h) {
  g.fillStyle = '#18191b'; g.fillRect(x, y, w, h);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 3; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
  const cx = x + h * 0.6, cy = y + h / 2, r = h * 0.27;
  g.strokeStyle = '#d02a22'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
  g.lineWidth = 3; g.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + dx * r * 0.35, cy + dy * r * 0.35); g.lineTo(cx + dx * r * 1.4, cy + dy * r * 1.4); }
  g.stroke();
  g.fillStyle = '#d02a22'; g.beginPath(); g.arc(cx, cy, 3, 0, 7); g.fill();
  g.fillStyle = '#f2efe6'; g.textAlign = 'left'; g.textBaseline = 'middle';
  fit(g, 'IRONSIGHT', x + h * 1.12, y + h * 0.42, Math.round(h * 0.46), w - h * 1.3, DISP, '900 ');
  g.fillStyle = '#c9a24a'; fit(g, '아이언사이트 총포상 · SINCE 1987', x + h * 1.12, y + h * 0.77, Math.round(h * 0.15), w - h * 1.3, KO_TXT, '700 ');
}
// the planning board in the safehouse: cork, a street map with the route on it, photos, notes, red string
function drawHeist(g, x, y, w, h) {
  const rnd = mulberry32(4242);
  g.fillStyle = '#b98a5a'; g.fillRect(x, y, w, h);
  for (let k = 0; k < w * h * 0.05; k++) { g.fillStyle = rnd() < 0.5 ? 'rgba(90,50,20,0.25)' : 'rgba(255,230,190,0.2)'; g.fillRect(x + rnd() * w, y + rnd() * h, 1.5, 1.5); }
  const mx = x + w * 0.3, my = y + h * 0.17, mw = w * 0.42, mh = h * 0.52;
  g.fillStyle = '#eef0e6'; g.fillRect(mx, my, mw, mh);
  g.fillStyle = '#9cc7e0'; g.beginPath(); g.moveTo(mx, my + mh * 0.75); g.quadraticCurveTo(mx + mw * 0.4, my + mh * 0.6, mx + mw, my + mh * 0.85); g.lineTo(mx + mw, my + mh); g.lineTo(mx, my + mh); g.closePath(); g.fill();
  g.strokeStyle = '#c9c4b4'; g.lineWidth = 1;
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(mx + (k * mw) / 6, my); g.lineTo(mx + (k * mw) / 6, my + mh * 0.78); g.stroke(); }
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(mx, my + (k * mh) / 7); g.lineTo(mx + mw, my + (k * mh) / 7); g.stroke(); }
  g.strokeStyle = '#c8281e'; g.lineWidth = 2.5; g.setLineDash([5, 3]);
  g.beginPath(); g.moveTo(mx + mw * 0.1, my + mh * 0.15); g.lineTo(mx + mw * 0.5, my + mh * 0.3); g.lineTo(mx + mw * 0.66, my + mh * 0.58); g.stroke();
  g.setLineDash([]); g.beginPath(); g.arc(mx + mw * 0.66, my + mh * 0.58, 6, 0, 7); g.stroke();
  const tones = ['#56606a', '#6a5a4a', '#4a5a6a', '#5a4a52'];
  [[0.04, 0.08], [0.06, 0.56], [0.78, 0.1], [0.8, 0.53]].forEach(([px, py], k) => {
    const PW = w * 0.16, PH = h * 0.27;
    g.save(); g.translate(x + w * px + PW / 2, y + h * py + PH / 2); g.rotate((rnd() - 0.5) * 0.22);
    g.fillStyle = '#f6f4ee'; g.fillRect(-PW / 2, -PH / 2, PW, PH);
    g.fillStyle = tones[k]; g.fillRect(-PW / 2 + 3, -PH / 2 + 3, PW - 6, PH * 0.72);
    g.fillStyle = '#d9c4a8'; g.beginPath(); g.arc(0, -PH * 0.14, PW * 0.15, 0, 7); g.fill();
    g.fillRect(-PW * 0.24, PH * 0.0, PW * 0.48, PH * 0.15);
    g.restore();
  });
  [[0.3, 0.74, '#ffe14d'], [0.47, 0.77, '#ff9ec8'], [0.64, 0.73, '#9ee6ff']].forEach(([px, py, c], k) => {
    g.fillStyle = c; g.fillRect(x + w * px, y + h * py, w * 0.13, h * 0.17);
    smallPrint(g, x + w * px + 3, y + h * py + 6, w * 0.13 - 6, 4, 'rgba(30,30,30,0.6)', mulberry32(31 + k), 5);
  });
  const pins = [[0.12, 0.1], [0.14, 0.58], [0.86, 0.12], [0.88, 0.55], [0.42, 0.3], [0.6, 0.52]];
  g.strokeStyle = '#d0202a'; g.lineWidth = 1.5; g.beginPath();
  for (const [p, q] of [[0, 4], [1, 4], [2, 5], [3, 5], [4, 5]]) { g.moveTo(x + w * pins[p][0], y + h * pins[p][1]); g.lineTo(x + w * pins[q][0], y + h * pins[q][1]); }
  g.stroke();
  for (const [px, py] of pins) { g.fillStyle = '#e8302f'; g.beginPath(); g.arc(x + w * px, y + h * py, 3, 0, 7); g.fill(); }
  g.fillStyle = '#1d1d1f'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = `${Math.round(h * 0.085)}px ${KO}`; g.fillText('작전 계획', x + w * 0.31, y + h * 0.04);
}
// book spines seen end-on along a shelf: runs of colours, gold titles
function drawBooks(g, x, y, w, h, i) {
  const rnd = mulberry32(6100 + i * 7);
  const cols = ['#7a1f2c', '#1f4e8c', '#2f6b3f', '#e8e2d6', '#1d1d1f', '#c98a1a', '#5a3c26', '#3a5a7a', '#a83a2a', '#f2c14e', '#4a4a52', '#d9cfc0'];
  g.fillStyle = '#2a201a'; g.fillRect(x, y, w, h);
  let px = x;
  while (px < x + w - 2) {
    const bw = 5 + rnd() * 9, bh = h * (0.72 + rnd() * 0.28), c = cols[Math.floor(rnd() * cols.length)];
    g.fillStyle = c; g.fillRect(px, y + h - bh, bw - 1, bh);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + bw - 2, y + h - bh, 1, bh);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(px, y + h - bh, 1, bh);
    if (rnd() < 0.7) { g.fillStyle = c === '#e8e2d6' || c === '#f2c14e' || c === '#d9cfc0' ? '#3a2a20' : '#d9b25f'; g.fillRect(px + 1, y + h - bh + bh * 0.12, bw - 3, 2); g.fillRect(px + 1, y + h - bh * 0.25, bw - 3, 2); }
    px += bw;
  }
}

// ---------- the atlas ----------
export class InteriorArt {
  constructor() {
    const c = document.createElement('canvas');
    c.width = AW; c.height = AH;
    this.canvas = c;
    this.cells = new Map();
    this.layout();
    this.draw();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    this.tex = t;
    // the web fonts may come in after the first drawing: draw again once they are there
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.draw(); t.needsUpdate = true; });
  }

  // shelf packing: [name, w, h, count, draw(g, x, y, w, h, i)]
  layout() {
    const S = [
      ['poster', 192, 288, POSTERS.length, drawPoster],
      ['picture', 256, 192, 8, drawPicture],
      ['tv', 256, 144, 10, drawTV],
      ['arcade', 160, 213, 6, drawArcade],
      ['marquee', 256, 64, 6, drawMarquee],
      ['menuCafe', 512, 200, 1, (g, x, y, w, h) => drawMenuBoard(g, x, y, w, h, 'cafe')],
      ['menuPizza', 512, 200, 1, (g, x, y, w, h) => drawMenuBoard(g, x, y, w, h, 'pizza')],
      ['menuDiner', 512, 200, 1, (g, x, y, w, h) => drawMenuBoard(g, x, y, w, h, 'diner')],
      ['chalkBar', 256, 384, 1, (g, x, y, w, h) => drawChalk(g, x, y, w, h, 'bar')],
      ['chalkFood', 256, 384, 1, (g, x, y, w, h) => drawChalk(g, x, y, w, h, 'food')],
      ['priceBarber', 256, 256, 1, (g, x, y, w, h) => drawPriceList(g, x, y, w, h, '가격표', [['커트', '25,000'], ['페이드', '30,000'], ['면도', '15,000'], ['커트 + 면도', '35,000'], ['염색', '50,000']], '#14213d', '#ffffff', '#d9b25f')],
      ['priceLaundry', 256, 256, 1, (g, x, y, w, h) => drawPriceList(g, x, y, w, h, '이용 요금', [['세탁 (소)', '4,000'], ['세탁 (대)', '6,000'], ['건조 30분', '3,000'], ['세제', '1,000'], ['운동화 세탁', '5,000']], '#e9f7ff', '#1d1d1f', '#1673b8')],
      ['priceGym', 256, 256, 1, (g, x, y, w, h) => drawPriceList(g, x, y, w, h, '회원권', [['1일권', '15,000'], ['1개월', '79,000'], ['3개월', '199,000'], ['PT 10회', '550,000'], ['사물함', '10,000']], '#1a1a1a', '#ffffff', '#ff4d4d')],
      ['flash', 512, 384, 1, drawFlash],
      ['exit', 256, 128, 1, drawExit],
      ['wc', 128, 128, 1, drawWC],
      ['staff', 256, 80, 1, (g, x, y, w, h) => drawPlate(g, x, y, w, h, '관계자 외 출입금지', '#2a2c30', '#f2f2f2', 'STAFF ONLY')],
      ['cctv', 192, 80, 1, (g, x, y, w, h) => drawPlate(g, x, y, w, h, 'CCTV 녹화 중', '#ffd23f', '#1a1a1a', '24H')],
      ['card', 192, 80, 1, (g, x, y, w, h) => drawPlate(g, x, y, w, h, '카드 결제 환영', '#1f5fae', '#ffffff', 'CARD OK')],
      ['open', 256, 112, 1, (g, x, y, w, h) => { g.fillStyle = '#100608'; rr(g, x + 2, y + 2, w - 4, h - 4, 18); g.fill(); g.strokeStyle = '#ff3d5a'; g.lineWidth = 6; g.shadowColor = '#ff3d5a'; g.shadowBlur = 14; rr(g, x + 10, y + 10, w - 20, h - 20, 14); g.stroke(); g.fillStyle = '#ff6a7a'; g.font = `900 ${Math.round(h * 0.55)}px ${DISP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OPEN', x + w / 2, y + h / 2 + 3); g.shadowBlur = 0; }],
      ['hours', 160, 224, 2, drawHours],
      ['nosmoke', 112, 112, 1, drawNoSmoke],
      ['wifi', 112, 112, 1, drawWifi],
      ['clock', 128, 128, 1, drawClock],
      ['calendar', 112, 140, 1, drawCalendar],
      ['priceStrip', 512, 32, 1, drawPriceStrip],
      ['product', 64, 88, 48, drawProduct],
      ['bottle', 128, 64, 8, drawBottleLabel],
      ['magazine', 96, 128, 6, drawMagazine],
      ['mailbox', 288, 240, 1, drawMailboxes],
      ['lift', 64, 128, 1, drawLift],
      ['atm', 128, 96, 1, drawATM],
      ['pos', 128, 96, 1, drawPOS],
      ['flyer', 112, 160, 6, drawFlyer],
      ['leaves', 256, 256, 2, drawLeaves],
      ['clubvis', 256, 144, 3, drawClubVisual],
      ['bankSign', 192, 64, 6, drawBankSign],
      ['shelfHead', 256, 48, 14, drawShelfHeader],
      ['cigRow', 512, 40, 3, drawCigRow],
      ['towel', 64, 64, 4, drawTowel],
      ['record', 96, 96, 6, drawRecord],
      ['sale', 160, 224, 1, (g, x, y, w, h) => { g.fillStyle = '#ffd23f'; g.fillRect(x, y, w, h); g.fillStyle = '#c8281e'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${Math.round(h * 0.26)}px ${DISP}`; g.fillText('SALE', x + w / 2, y + h * 0.3); g.font = `${Math.round(h * 0.15)}px ${KO}`; g.fillText('1+1', x + w / 2, y + h * 0.56); g.font = `700 ${Math.round(h * 0.07)}px ${KO_TXT}`; g.fillStyle = '#1d1d1f'; g.fillText('행사 상품 확인하세요', x + w / 2, y + h * 0.78); }],
      ['white', 32, 32, 1, (g, x, y, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD); }],
      ['panel', 128, 64, 1, drawPanel],
      ['fire', 112, 140, 1, drawFireSign],
      ['hydrant', 160, 224, 1, drawHydrant],
      ['disc', 64, 64, 1, drawDisc],
      ['notice', 112, 158, 6, drawNotice],
      ['surfArt', 64, 256, SURF.length, drawSurf],
      ['deck', 58, 224, 6, drawDeck],
      ['carpet', 256, 256, 1, drawCarpet],
      ['score', 128, 48, 2, drawScore],
      ['arrow', 64, 64, 1, drawArrow],
      ['directory', 192, 288, 1, drawDirectory],
      ['parcel', 112, 80, 1, drawParcel],
      ['prize', 256, 80, 1, drawPrize],
      ['clawTop', 160, 48, 1, drawClawTop],
      ['gunHead', 256, 56, GUN_HEADS.length, drawGunHead],
      ['ammo', 64, 40, AMMO.length, drawAmmo],
      ['gear', 64, 96, GEAR.length, drawGear],
      ['target', 128, 192, 2, drawTarget],
      ['range', 256, 80, 1, (g, x, y, w, h) => drawPlate(g, x, y, w, h, '사격장 입구', '#c8281e', '#ffffff', 'SHOOTING RANGE')],
      ['noloaded', 256, 80, 1, (g, x, y, w, h) => drawPlate(g, x, y, w, h, '장전된 총기 반입 금지', '#1d1d1f', '#ffd23f', 'NO LOADED FIREARMS')],
      ['gunLogo', 320, 96, 1, drawGunLogo],
      ['heist', 256, 192, 1, drawHeist],
      ['books', 256, 64, 3, drawBooks],
    ];
    const items = [];
    for (const [name, w, h, n, fn] of S) { this.cells.set(name, []); for (let i = 0; i < n; i++) items.push({ name, w, h, i, fn }); }
    items.sort((p, q) => q.h - p.h || q.w - p.w);
    let x = PAD, y = PAD, rowH = 0;
    this.plan = [];
    for (const it of items) {
      if (x + it.w + PAD > AW) { x = PAD; y += rowH + 2 * PAD; rowH = 0; }
      if (y + it.h + PAD > AH) { console.warn('interior art atlas full at', it.name); continue; }
      this.plan.push([x, y, it.w, it.h, it.i, it.fn]);
      this.cells.get(it.name)[it.i] = [(x + 0.5) / AW, 1 - (y + it.h - 0.5) / AH, (x + it.w - 0.5) / AW, 1 - (y + 0.5) / AH];
      x += it.w + 2 * PAD; rowH = Math.max(rowH, it.h);
    }
    for (const [name, l] of this.cells) this.cells.set(name, l.filter(Boolean));
    this.used = (y + rowH + PAD) / AH;
  }

  draw() {
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, AW, AH);   // transparent: rounded signs and the leaves are cut out by their alpha
    for (const [x, y, w, h, i, fn] of this.plan) {
      g.save();
      g.beginPath(); g.rect(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD); g.clip();
      try { fn(g, x, y, w, h, i); } catch (e) { console.warn('interior art', e); }
      g.restore();
      // bleed the edge pixels into the padding (no seams in the mip levels)
      if (fn !== drawLeaves) {
        g.drawImage(this.canvas, x, y, w, 1, x, y - PAD, w, PAD);
        g.drawImage(this.canvas, x, y + h - 1, w, 1, x, y + h, w, PAD);
        g.drawImage(this.canvas, x, y - PAD, 1, h + 2 * PAD, x - PAD, y - PAD, PAD, h + 2 * PAD);
        g.drawImage(this.canvas, x + w - 1, y - PAD, 1, h + 2 * PAD, x + w, y - PAD, PAD, h + 2 * PAD);
      }
    }
  }

  uv(name, i = 0) {
    const l = this.cells.get(name);
    if (!l || !l.length) return this.cells.get('white')[0];
    return l[((i % l.length) + l.length) % l.length];
  }
  count(name) { const l = this.cells.get(name); return l ? l.length : 0; }
}
