// Procedural canvas textures: neon sign atlas, rooftop billboard ads, particle atlas, blob shadow, palm frond.
import * as THREE from 'three';
import { mulberry32 } from '../core/math.js';
import { atmoMat, GLSL_LAMPS } from '../engine/shaderlib.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 12;
  t.needsUpdate = true;
  return t;
}
function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

const FONT_KO = '"Black Han Sans", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
const FONT_DISP = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';

// The words on the shop signs that aren't units' own (world/units.js draws those). 32 / 33 are the hospital and
// police signs, 36 / 37 the vertical blade signs of hotels / motels.
export const SIGN_TEXTS = [
  '호텔', '모텔', '바', '피자', '타코', '스시', '카페', '24시',
  '주류', '전당포', '다이너', '클럽', '헬스장', '빨래방', '버거', '국수',
  '치킨', '편의점', '노래방', 'PC방', '약국', '분식', '영업중', '서핑숍',
  '오락실', '타투', '도넛', '레코드', '볼링', '영화관', '젤라토', '미용실',
  '✚ 응급실', '경찰서', '정비소', '부두', '호텔', '모텔',
];
const NEON = ['#ff4fa3', '#3ef3ff', '#ffd23f', '#59ff8d', '#ff7a3d', '#b26bff', '#ff4545', '#fff2d6'];
export const SIGN_COLS = 4, SIGN_ROWS = 10;
export const SIGN_SPECIAL = { hospital: 32, police: 33 };
// Only the night trade (hotels, motels, bars, clubs, karaoke, PC rooms, arcades, tattoo, bowling, cinema, OPEN) wears
// neon tubes on a dark plate; everything else is a backlit light box: a pale or coloured panel with printed letters.
// (Every sign used to be neon, and with the neon round the buildings the streets looked like a neon showroom.)
export const SIGN_NEON = new Set([0, 1, 2, 10, 11, 18, 19, 22, 24, 25, 28, 29, 36, 37]);
const BOX = [['#f6f4ee', '#d7372b'], ['#f6f4ee', '#1f5fae'], ['#f6f4ee', '#1d8a4e'], ['#fff3d6', '#9c3f17'],
  ['#1e2a38', '#ffffff'], ['#c8281e', '#fff6e0'], ['#163d6b', '#ffe08a'], ['#f2f6f8', '#222831'], ['#ffd23f', '#1a1a1a']];

// One sign in a canvas cell (x, y, cw, ch). style: 'neon' (fg = tube colour), 'box' (backlit panel bg, letters fg) or
// 'letters' (a painted board bg with raised letters fg, not lit from inside).
export function drawSign(g, x, y, cw, ch, text, style, fg, bg) {
  const ko = /[가-힣]/.test(text);
  const fam = ko ? FONT_KO : FONT_DISP, wt = ko ? '' : '800 ';
  const fit = (size, maxW) => { g.font = `${wt}${size}px ${fam}`; while (g.measureText(text).width > maxW && size > 12) { size -= 2; g.font = `${wt}${size}px ${fam}`; } };
  const pad = Math.round(ch * 0.07), r = Math.round(ch * 0.12);
  const tx = x + cw / 2, ty = y + ch / 2 + ch * 0.03;
  g.save();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (style === 'neon') {
    rrect(g, x + pad, y + pad, cw - 2 * pad, ch - 2 * pad, r);
    g.fillStyle = '#0d0810'; g.fill();
    g.lineWidth = Math.max(2, ch * 0.035); g.strokeStyle = fg; g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1;
    fit(Math.round(ch * (ko ? 0.58 : 0.67)), cw - ch * 0.55);
    g.shadowColor = fg; g.shadowBlur = ch * 0.2; g.fillStyle = fg;
    g.fillText(text, tx, ty);
    g.shadowBlur = ch * 0.06; g.fillStyle = '#ffffff'; g.globalAlpha = 0.8;
    g.fillText(text, tx, ty);
  } else if (style === 'box') {
    rrect(g, x + pad, y + pad, cw - 2 * pad, ch - 2 * pad, r * 0.6);
    g.fillStyle = '#2a2b2e'; g.fill();                                   // the box's frame
    const ip = pad + Math.max(3, ch * 0.06);
    rrect(g, x + ip, y + ip, cw - 2 * ip, ch - 2 * ip, r * 0.4);
    g.fillStyle = bg; g.fill();
    const gr = g.createLinearGradient(0, y + ip, 0, y + ch - ip);       // a touch brighter in the middle, by the tubes
    gr.addColorStop(0, 'rgba(0,0,0,0.12)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0.16)');
    g.fillStyle = gr; g.fill();
    fit(Math.round(ch * (ko ? 0.52 : 0.6)), cw - ch * 0.6);
    g.fillStyle = fg; g.fillText(text, tx, ty);
  } else {
    // painted signboard: letters standing proud of the board, each with a hard little shadow
    g.fillStyle = bg; g.fillRect(x + pad * 0.5, y + pad, cw - pad, ch - 2 * pad);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(2, ch * 0.03); g.strokeRect(x + pad * 0.5, y + pad, cw - pad, ch - 2 * pad);
    fit(Math.round(ch * (ko ? 0.5 : 0.58)), cw - ch * 0.7);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillText(text, tx + ch * 0.025, ty + ch * 0.035);
    g.fillStyle = fg; g.fillText(text, tx, ty);
  }
  g.restore();
}
// a vertical blade sign: the syllables stacked top to bottom. The blade maps its cell sideways (up the blade = to the
// left in the cell), so each syllable is drawn turned a quarter, and they run right to left.
function drawBlade(g, x, y, cw, ch, text, fg) {
  const sy = [...text];
  g.save();
  rrect(g, x + 6, y + 6, cw - 12, ch - 12, 16); g.fillStyle = '#0d0810'; g.fill();
  g.lineWidth = 4; g.strokeStyle = fg; g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1;
  const step = (cw - 40) / sy.length, size = Math.round(Math.min(ch * 0.66, step * 0.86));
  g.font = `${size}px ${FONT_KO}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  sy.forEach((s, k) => {
    g.save();
    g.translate(x + cw - 20 - step * (k + 0.5), y + ch / 2);
    g.rotate(-Math.PI / 2);
    g.shadowColor = fg; g.shadowBlur = 22; g.fillStyle = fg; g.fillText(s, 0, 0);
    g.shadowBlur = 6; g.fillStyle = '#ffffff'; g.globalAlpha = 0.8; g.fillText(s, 0, 0);
    g.restore();
  });
  g.restore();
}

export function makeSignAtlas() {
  const W = 2048, H = 128 * SIGN_ROWS, cw = W / SIGN_COLS, ch = H / SIGN_ROWS;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  SIGN_TEXTS.forEach((text, i) => {
    const x = (i % SIGN_COLS) * cw, y = Math.floor(i / SIGN_COLS) * ch;
    if (i >= 36) { drawBlade(g, x, y, cw, ch, text, NEON[(i * 3) % NEON.length]); return; }
    if (SIGN_NEON.has(i)) { drawSign(g, x, y, cw, ch, text, 'neon', NEON[i % NEON.length]); return; }
    const [bg, fg] = i === 32 ? ['#f6f4ee', '#d7262b'] : i === 33 ? ['#1d4f9c', '#ffffff'] : BOX[(i * 5 + 3) % BOX.length];
    drawSign(g, x, y, cw, ch, text, 'box', fg, bg);
  });
  return tex(c);
}

// Sign faces: lit by the sun like any board, and glowing by their kind (aGlow.x at night, aGlow.y of that by day):
// neon the brightest, light boxes evenly and less, painted boards only a little (a small lamp over them) - plus the
// street lamps' light on the lower facades
// a sign's style and its main colour (the tube colour, or a light box's panel): for the shop map
export function signTint(i) {
  if (i >= 36) return ['neon', NEON[(i * 3) % NEON.length]];
  if (SIGN_NEON.has(i)) return ['neon', NEON[i % NEON.length]];
  return ['box', i === 32 ? '#f6f4ee' : i === 33 ? '#1d4f9c' : BOX[(i * 5 + 3) % BOX.length][0]];
}

export const GLOW = { neon: [1.8, 0.33], box: [0.85, 0.35], letters: [0.16, 0.0] };
export function signMaterial(map, key = 'sign') {
  return atmoMat(new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0 }), key, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aGlow;\nvarying vec2 vGlow;\nvarying vec3 vSgWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;\nvSgWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec2 vGlow;\nvarying vec3 vSgWP;\n' + GLSL_LAMPS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (vGlow.x * mix(vGlow.y, 1.0, smoothstep(0.05, 0.5, uNight)) + min(streetLight(vSgWP), vec3(1.2)) * 0.25);`);
  });
}

const ADS = [
  { bg: ['#ff5f6d', '#ffc371'], title: 'SOLARA COLA', sub: 'Taste the Sun', fg: '#2a0a12' },
  { bg: ['#0f2027', '#2c5364'], title: 'SUNWAVE 98.5', sub: 'Synths all night long', fg: '#7ff7ff' },
  { bg: ['#f7f1e3', '#d1ccc0'], title: 'PALMETTO INSURANCE', sub: 'We cover crashes. Mostly.', fg: '#22313f' },
  { bg: ['#141e30', '#243b55'], title: 'VELOCÉ GT', sub: '0 → 100 in 3.1s', fg: '#ffb36b' },
  { bg: ['#00b09b', '#96c93d'], title: 'CORAL BEACH RESORT', sub: 'Your tan is waiting', fg: '#05302a' },
  { bg: ['#8e2de2', '#4a00e0'], title: 'ORBIT PHONE 12', sub: 'Now with fewer buttons', fg: '#ffffff' },
  { bg: ['#ff9966', '#ff5e62'], title: 'BIG WAVE BURGERS', sub: 'Stack it higher', fg: '#2b0d00' },
  { bg: ['#232526', '#414345'], title: '솔라라 은행', sub: '당신의 돈, 안전하게(대체로)', fg: '#ffd23f' },
];
export const AD_COLS = 2, AD_ROWS = 4;
export function makeAdAtlas() {
  const W = 1024, H = 1024, cw = W / AD_COLS, ch = H / AD_ROWS;
  const [c, g] = canvas(W, H);
  ADS.forEach((ad, i) => {
    const x = (i % AD_COLS) * cw, y = Math.floor(i / AD_COLS) * ch;
    const gr = g.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, ad.bg[0]); gr.addColorStop(1, ad.bg[1]);
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    // decorative sun / stripes
    g.globalAlpha = 0.18; g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(x + cw * 0.82, y + ch * 0.32, ch * 0.45, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    const ko = /[가-힣]/.test(ad.title);
    g.fillStyle = ad.fg; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    let size = 62;
    g.font = `${ko ? '' : '900 '}${size}px ${ko ? FONT_KO : FONT_DISP}`;
    while (g.measureText(ad.title).width > cw - 50 && size > 26) { size -= 3; g.font = `${ko ? '' : '900 '}${size}px ${ko ? FONT_KO : FONT_DISP}`; }
    g.fillText(ad.title, x + 26, y + ch * 0.55);
    g.font = `500 26px "IBM Plex Sans KR", "Malgun Gothic", sans-serif`;
    g.globalAlpha = 0.85;
    g.fillText(ad.sub, x + 28, y + ch * 0.8);
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
  });
  return tex(c);
}

// 2x2 particle atlas: 0 smoke, 1 fire, 2 spark, 3 ring
export function makeParticleAtlas() {
  const S = 512, h = S / 2;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(5);
  // smoke puff
  {
    const cx = h / 2, cy = h / 2;
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * h * 0.22;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, rad = h * (0.16 + rnd() * 0.16);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, h, h);
    }
  }
  // fire blob
  {
    const cx = h + h / 2, cy = h / 2;
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * h * 0.16;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, rad = h * (0.14 + rnd() * 0.18);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(h, 0, h, h);
    }
  }
  // spark (vertical streak)
  {
    const cx = h / 2, y0 = h;
    const gr = g.createLinearGradient(0, y0, 0, y0 + h);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(cx, y0 + h / 2, h * 0.07, h * 0.46, 0, 0, Math.PI * 2); g.fill();
    const rg = g.createRadialGradient(cx, y0 + h / 2, 0, cx, y0 + h / 2, h * 0.2);
    rg.addColorStop(0, 'rgba(255,255,255,0.8)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, y0, h, h);
  }
  // ring
  {
    const cx = h + h / 2, cy = h + h / 2;
    const gr = g.createRadialGradient(cx, cy, h * 0.3, cx, cy, h * 0.48);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(h, h, h, h);
  }
  const t = tex(c, false);
  t.generateMipmaps = true;
  return t;
}

export function makeBlobTexture() {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return tex(c, false);
}

export function makeGlowTexture() {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return tex(c, false);
}

export function makeDecalTexture() {
  const [c, g] = canvas(128, 128);
  const rnd = mulberry32(9);
  // bullet hole (left half) + scorch (right half)
  let gr = g.createRadialGradient(32, 64, 0, 32, 64, 26);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.35, 'rgba(10,10,10,0.9)'); gr.addColorStop(0.5, 'rgba(60,60,60,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 14; i++) {
    const x = 96 + (rnd() - 0.5) * 30, y = 64 + (rnd() - 0.5) * 30, r = 10 + rnd() * 18;
    gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(64, 0, 64, 128);
  }
  return tex(c, false);
}

// cracked glass (a body slammed into a shop window): a crushed white spot, jagged cracks running out of it that fork
// now and then, and broken rings joining them; pale on transparent, laid over the glass
export function makeCrackTexture() {
  const S = 256, [c, g] = canvas(S, S), rnd = mulberry32(17), cx = S / 2, cy = S / 2;
  g.clearRect(0, 0, S, S);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (pts, w, al) => {
    g.strokeStyle = `rgba(236,244,252,${al})`; g.lineWidth = w;
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
  };
  const n = 14, rays = [];
  for (let i = 0; i < n; i++) {
    let a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.3, r = 5 + rnd() * 5;
    const pts = [[cx + Math.cos(a) * r, cy + Math.sin(a) * r]], len = S * (0.26 + rnd() * 0.22);
    while (r < len) { r += 6 + rnd() * 10; a += (rnd() - 0.5) * 0.26; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    rays.push(pts);
    line(pts, 2.4, 0.8); line(pts, 1, 1);
    // a fork off part of the way out
    if (rnd() < 0.6) {
      const k = 2 + Math.floor(rnd() * (pts.length - 3)), f = [pts[k]];
      let fa = a + (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.3), fr = 0;
      const fl = 12 + rnd() * 30;
      while (fr < fl) { fr += 6 + rnd() * 6; fa += (rnd() - 0.5) * 0.3; const p = f[f.length - 1]; f.push([p[0] + Math.cos(fa) * 8, p[1] + Math.sin(fa) * 8]); }
      line(f, 1.4, 0.7);
    }
  }
  // the rings: a jagged bit of line from one crack to the next at a few distances out
  const at = (pts, r) => { let best = pts[0], bd = 1e9; for (const p of pts) { const d = Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r); if (d < bd) { bd = d; best = p; } } return best; };
  for (const fr of [0.07, 0.13, 0.21, 0.3]) for (let i = 0; i < n; i++) {
    if (rnd() < 0.3) continue;
    const r = S * fr * (0.9 + rnd() * 0.2), A = at(rays[i], r), B = at(rays[(i + 1) % n], r);
    const mx = (A[0] + B[0]) / 2 + (rnd() - 0.5) * 6, my = (A[1] + B[1]) / 2 + (rnd() - 0.5) * 6;
    line([A, [mx, my], B], 1.3, 0.75);
  }
  // the crushed spot in the middle
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 18);
  gr.addColorStop(0, 'rgba(242,248,255,0.95)'); gr.addColorStop(0.5, 'rgba(232,242,252,0.55)'); gr.addColorStop(1, 'rgba(232,242,252,0)');
  g.fillStyle = gr; g.fillRect(cx - 18, cy - 18, 36, 36);
  return tex(c, false);
}

export function makeFrondTexture() {
  const W = 512, H = 128;
  const [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);
  const rnd = mulberry32(3);
  // rachis
  g.strokeStyle = '#6f7a2a'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  // leaflets
  for (let i = 6; i < W - 6; i += 9) {
    const t = i / W;
    const len = (H / 2 - 4) * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.75 + rnd() * 0.25);
    for (const s of [-1, 1]) {
      const shade = 70 + Math.floor(rnd() * 40);
      g.strokeStyle = `rgb(${shade - 30},${shade + 60},${shade - 40})`;
      g.lineWidth = 5;
      g.beginPath(); g.moveTo(i, H / 2);
      g.quadraticCurveTo(i + 10, H / 2 + s * len * 0.6, i + 20, H / 2 + s * len);
      g.stroke();
    }
  }
  const t = tex(c);
  return t;
}

// a clump of broadleaf leaves on transparent ground, for the tree crowns' leaf cards
export function makeLeafTexture() {
  const W = 256;
  const [c, g] = canvas(W, W);
  g.clearRect(0, 0, W, W);
  const rnd = mulberry32(17);
  for (let i = 0; i < 230; i++) {
    // denser toward the middle, so the card edges break up into single leaves
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.75) * W * 0.44;
    const x = W / 2 + Math.cos(a) * r, y = W / 2 + Math.sin(a) * r;
    const L = 13 + rnd() * 9, w = L * (0.42 + rnd() * 0.12);
    const k = 0.72 + rnd() * 0.45, warm = rnd();
    g.save(); g.translate(x, y); g.rotate(a + (rnd() - 0.5) * 1.6);
    g.fillStyle = `rgb(${Math.round((52 + warm * 30) * k)},${Math.round((92 + warm * 22) * k)},${Math.round((30 + warm * 6) * k)})`;
    g.beginPath(); g.ellipse(0, 0, L / 2, w / 2, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(20,35,10,0.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
    g.restore();
  }
  const t = tex(c);
  t.generateMipmaps = true;
  return t;
}

// 2x2 blood atlas: 0 splat, 1 pool, 2 spray streak, 3 drops
export function makeBloodTexture() {
  const S = 256, h = S / 2;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(13);
  const blob = (x, y, r, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.75, `rgba(255,255,255,${a * 0.9})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };
  g.save(); g.beginPath(); g.rect(0, 0, h, h); g.clip();
  blob(h / 2, h / 2, h * 0.22, 1);
  for (let i = 0; i < 26; i++) { const a = rnd() * 6.28, d = h * (0.12 + rnd() * 0.3); blob(h / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, h * (0.015 + rnd() * 0.05), 1); }
  g.restore();
  g.save(); g.beginPath(); g.rect(h, 0, h, h); g.clip();
  for (let i = 0; i < 9; i++) blob(h * 1.5 + (rnd() - 0.5) * h * 0.35, h / 2 + (rnd() - 0.5) * h * 0.35, h * (0.16 + rnd() * 0.14), 1);
  g.restore();
  g.save(); g.beginPath(); g.rect(0, h, h, h); g.clip();
  for (let i = 0; i < 40; i++) { const t = rnd(); blob(h * 0.2 + t * h * 0.6 + (rnd() - 0.5) * 8, h * 1.5 + (rnd() - 0.5) * h * 0.25 * (1 - t), h * (0.01 + (1 - t) * 0.05), 1); }
  g.restore();
  g.save(); g.beginPath(); g.rect(h, h, h, h); g.clip();
  for (let i = 0; i < 18; i++) blob(h * 1.5 + (rnd() - 0.5) * h * 0.8, h * 1.5 + (rnd() - 0.5) * h * 0.8, h * (0.01 + rnd() * 0.035), 1);
  g.restore();
  return tex(c, false);
}
