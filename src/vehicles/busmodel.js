// The city bus (Solara Bay Transit): a 12 m low-floor bus built strip by strip round its rounded plan outline, so
// the windows, doors and wheel arches are real openings and the inside shows through the glass: a black-out window
// band with thin pillars over the livery, a white upper band and roof with the air-conditioning pod, a raked wrap
// windshield under an amber LED destination sign, two plug doors on the kerb side (the front pair opens), arched
// wheel wells, dual rear wheels; inside a low floor at the front and a stepped-up rear, blue fabric seats in pairs
// and a rear bench, yellow poles, ceiling rails, light strips, the driver's cab with its wheel and dash.
// Local frame as the other vehicles: x to the left, y up, z forward; metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const BUS = {
  L: 12.0, W: 2.55, Y0: 0.3, YB: 1.16, YW0: 1.22, YW1: 2.56, YT: 2.95, YR: 3.08,
  zf: 3.3, zr: -2.7, R: 0.62, rcF: 0.38, rcB: 0.28,
  door1: [4.2, 5.45], door2: [-0.75, 0.55], floor: 0.38, deck: 0.62, deckZ: -1.6,
};
const B = BUS, hl = B.L / 2, hw = B.W / 2;

// colours (linear-ish, as the other models' vertex colours)
const WHITE = [0.86, 0.87, 0.86], BLACK = [0.02, 0.021, 0.024], SKIRT = [0.06, 0.063, 0.068], RUB = [0.012, 0.012, 0.014];
const PANEL = [0.62, 0.63, 0.61], CEIL = [0.44, 0.44, 0.41], FLOOR = [0.1, 0.105, 0.11], FABRIC = [0.06, 0.16, 0.42];
const SHELL = [0.32, 0.33, 0.34], YEL = [0.95, 0.66, 0.04], CHR = [0.55, 0.56, 0.58], RED = [0.7, 0.04, 0.03];
const PAINT = [1, 1, 1];

// the windshield leans back 10 cm from its foot to the sign
const rake = (y, z) => {
  const w = Math.min(1, Math.max(0, (z - (hl - B.rcF)) / B.rcF));
  return z - 0.1 * w * Math.min(1, Math.max(0, (y - 0.98) / 1.96));
};

class Soup {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, na, nb, nc, col) {
    this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc);
    for (let k = 0; k < 3; k++) this.c.push(col[0], col[1], col[2]);
  }
  quad(a, b, c, d, na, nb, nc, nd, col) { this.tri(a, b, c, na, nb, nc, col); this.tri(a, c, d, na, nc, nd, col); }
  geo(rk = true) {
    const g = new THREE.BufferGeometry();
    const p = this.p.slice();
    if (rk) for (let i = 0; i < p.length; i += 3) p[i + 2] = rake(p[i + 1], p[i + 2]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

function vcol(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w, h, d, x, y, z, c) => vcol(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const rbox = (w, h, d, x, y, z, c, r = 0.03) => vcol(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3))).translate(x, y, z), c);
// a tube between two points
function tube(a, b, r, c, seg = 8) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((A.x + Bv.x) / 2, (A.y + Bv.y) / 2, (A.z + Bv.z) / 2);
  return vcol(g, c);
}
// turn a geometry inside out (seen from within: the wheel wells)
function flip(g) {
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; const u = n[i + 3 + k]; n[i + 3 + k] = n[i + 6 + k]; n[i + 6 + k] = u; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}

// ---- the plan outline: points round the body with their outward normals, each tagged with the part it is on ----
function outline() {
  const pts = [];
  const sideZ = (right) => {
    const zs = new Set([-hl + B.rcB, hl - B.rcF]);
    for (let z = -hl + B.rcB; z < hl - B.rcF; z += 0.45) zs.add(+z.toFixed(3));
    for (const zp of PILLARS) { zs.add(zp - 0.045); zs.add(zp + 0.045); }
    for (const zc of [B.zf, B.zr]) for (let k = -10; k <= 10; k++) zs.add(+(zc + (k / 10) * B.R).toFixed(4));
    for (const z of [1.0, 1.06]) zs.add(z);
    if (right) for (const d of [B.door1, B.door2]) { zs.add(d[0]); zs.add(d[1]); }
    return [...zs].filter((z) => z >= -hl + B.rcB - 1e-6 && z <= hl - B.rcF + 1e-6).sort((a, b) => a - b);
  };
  // left side, rear to front
  for (const z of sideZ(false)) pts.push({ x: hw, z, nx: 1, nz: 0, part: 'L' });
  // front-left corner, the front, front-right corner
  const corner = (cx, cz, r, a0, a1, part, n = 8) => { for (let k = 1; k < n; k++) { const a = a0 + (a1 - a0) * (k / n); pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a), part }); } };
  corner(hw - B.rcF, hl - B.rcF, B.rcF, 0, Math.PI / 2, 'F');
  for (let x = hw - B.rcF; x >= -hw + B.rcF - 1e-6; x -= (hw - B.rcF) / 4) pts.push({ x, z: hl, nx: 0, nz: 1, part: 'F' });
  corner(-hw + B.rcF, hl - B.rcF, B.rcF, Math.PI / 2, Math.PI, 'F');
  // right side, front to rear
  for (const z of sideZ(true).reverse()) pts.push({ x: -hw, z, nx: -1, nz: 0, part: 'R' });
  corner(-hw + B.rcB, -hl + B.rcB, B.rcB, Math.PI, Math.PI * 1.5, 'B');
  for (let x = -hw + B.rcB; x <= hw - B.rcB + 1e-6; x += (hw - B.rcB) / 4) pts.push({ x, z: -hl, nx: 0, nz: -1, part: 'B' });
  corner(hw - B.rcB, -hl + B.rcB, B.rcB, Math.PI * 1.5, Math.PI * 2, 'B');
  return pts;
}
// window pillars along both sides (the black glass band between them)
const PILLARS = [-5.5, -4.15, -2.8, -1.45, -0.1, 1.25, 2.6, 3.95, 5.4];
const inPillar = (z) => PILLARS.some((p) => Math.abs(z - p) < 0.045 + 1e-4);
const inDoor = (z) => (z > B.door1[0] - 1e-4 && z < B.door1[1] + 1e-4) || (z > B.door2[0] - 1e-4 && z < B.door2[1] + 1e-4);
// the bottom of the body side over a wheel arch
const archBottom = (z) => {
  for (const zc of [B.zf, B.zr]) { const dz = z - zc; if (Math.abs(dz) < B.R) return 0.5 + Math.sqrt(B.R * B.R - dz * dz) * 0.98; }
  return B.Y0;
};

// the bands of a strip of wall between two outline points: [y0, y1, 'paint' | 'trim' | 'glass', colour]
function bands(part, mid, xm) {
  if (part === 'L' || part === 'R') {
    if (part === 'R' && inDoor(mid)) return [[2.62, B.YT, 'trim', WHITE]];
    return [
      [B.Y0, 0.42, 'trim', SKIRT], [0.42, 1.0, 'paint', PAINT], [1.0, 1.06, 'trim', WHITE], [1.06, B.YB, 'paint', PAINT],
      [B.YB, B.YW0, 'trim', RUB], [B.YW0, B.YW1, inPillar(mid) || mid < -hl + 0.5 ? 'trim' : 'glass', BLACK], [B.YW1, B.YT, 'trim', WHITE],
    ];
  }
  if (part === 'F') return [[B.Y0, 0.62, 'trim', SKIRT], [0.62, 0.98, 'paint', PAINT], [0.98, 2.66, 'glass', BLACK], [2.66, 2.94, 'trim', BLACK], [2.94, B.YT, 'trim', WHITE]];
  const straight = Math.abs(xm) < hw - B.rcB;
  return [[B.Y0, 0.55, 'trim', SKIRT], [0.55, 1.95, 'paint', PAINT], [1.95, 2.6, straight ? 'glass' : 'paint', straight ? BLACK : PAINT], [2.6, B.YT, 'trim', WHITE]];
}

function shell(S) {
  const pts = outline(), n = pts.length;
  for (let k = 0; k < n; k++) {
    const a = pts[k], b = pts[(k + 1) % n];
    const part = a.part === b.part ? a.part : (a.part === 'L' || a.part === 'R') ? b.part : a.part;
    const mid = (a.z + b.z) / 2, xm = (a.x + b.x) / 2;
    const side = part === 'L' || part === 'R';
    const ya = side ? archBottom(a.z) : B.Y0, yb = side ? archBottom(b.z) : B.Y0;
    const na = [a.nx, 0, a.nz], nb = [b.nx, 0, b.nz];
    for (const [y0, y1, mat, col] of bands(part, mid, xm)) {
      const a0 = Math.max(y0, ya), b0 = Math.max(y0, yb);
      if (y1 <= a0 && y1 <= b0) continue;
      const A0 = Math.min(a0, y1), B0 = Math.min(b0, y1);
      const inset = mat === 'glass' ? 0.008 : 0;
      const P = (p, y) => [p.x - p.nx * inset, y, p.z - p.nz * inset];
      // (winding: outward faces are counter-clockwise seen from outside: a -> b runs clockwise round the body seen
      // from above with x to the left, so a, b at the bottom then b, a at the top)
      S[mat].quad(P(a, A0), P(a, y1), P(b, y1), P(b, B0), na, na, nb, nb, col);
    }
    // the inside: panels below and above the windows, facing in
    if (!(part === 'R' && inDoor(mid))) {
      const off = 0.05, Pi = (p, y) => [p.x - p.nx * off, y, p.z - p.nz * off], ni = [-a.nx, 0, -a.nz], nj = [-b.nx, 0, -b.nz];
      const runs = part === 'F' ? [[0.55, 0.98], [2.66, 2.9]] : part === 'B' ? [[B.deck, 1.95], [2.6, 2.9]] : [[B.floor, B.YW0], [B.YW1, 2.9]];
      for (const [y0, y1] of runs) S.trim.quad(Pi(b, y0), Pi(b, y1), Pi(a, y1), Pi(a, y0), nj, nj, ni, ni, PANEL);
    }
  }
  // the roof: a rounded edge in two steps up to the flat top, which is filled from the middle
  const rings = [[B.YT, 0], [B.YT + 0.07, 0.035], [B.YR, 0.12]];
  for (let r = 0; r < rings.length - 1; r++) {
    const [y0, i0] = rings[r], [y1, i1] = rings[r + 1];
    const ny = r === 0 ? 0.5 : 0.92;
    for (let k = 0; k < n; k++) {
      const a = pts[k], b = pts[(k + 1) % n];
      const na = [a.nx * (1 - ny), ny, a.nz * (1 - ny)], nb = [b.nx * (1 - ny), ny, b.nz * (1 - ny)];
      S.trim.quad([a.x - a.nx * i0, y0, a.z - a.nz * i0], [a.x - a.nx * i1, y1, a.z - a.nz * i1], [b.x - b.nx * i1, y1, b.z - b.nz * i1], [b.x - b.nx * i0, y0, b.z - b.nz * i0], na, na, nb, nb, WHITE);
    }
  }
  const fan = (y, inset, up, col, mesh) => {
    const c = [0, y, 0], nn = [0, up ? 1 : -1, 0];
    for (let k = 0; k < n; k++) {
      const a = pts[k], b = pts[(k + 1) % n];
      const pa = [a.x - a.nx * inset, y, a.z - a.nz * inset], pb = [b.x - b.nx * inset, y, b.z - b.nz * inset];
      if (up) mesh.tri(c, pb, pa, nn, nn, nn, col); else mesh.tri(c, pa, pb, nn, nn, nn, col);
    }
  };
  fan(B.YR, 0.12, true, WHITE, S.trim);
  fan(B.Y0, 0.0, false, RUB, S.trim);
  fan(2.9, 0.05, false, CEIL, S.glow);   // (lit: the ceiling glows, the inside shows at night)
  fan(B.floor, 0.05, true, FLOOR, S.trim);
}

// a 5 x 7 LED font for the destination signs
const FONT = {
  S: ['.###.', '#...#', '#....', '.###.', '....#', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
// LED dots of a line of text centred on (x, y) in the plane facing n (+1: forward / left, -1: back / right) at depth
// d along the facing axis; axis 'z' (front / back signs) or 'x' (side signs)
function ledText(out, text, x, y, d, pitch, axis, n, col) {
  const cols = text.length * 6 - 1, w = cols * pitch;
  let ci = 0;
  for (const ch of text) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (g[r][c] !== '#') continue;
      const u = -w / 2 + (ci * 6 + c + 0.5) * pitch, v = y + (3 - r) * pitch;
      const s = pitch * 0.78;
      // (reading left to right as seen from outside)
      if (axis === 'z') out.push(box(s, s, 0.008, x + u * n, v, d, col));
      else out.push(box(0.008, s, s, d, v, x - u * n, col));
    }
    ci++;
  }
}

// a passenger seat: grey plastic shell, blue fabric cushion and back, a grab handle on top; facing +z
function seat(out, x, y, z, w = 0.43) {
  out.push(rbox(w, 0.08, 0.42, x, y - 0.04, z, FABRIC, 0.025));
  out.push(box(w - 0.02, 0.03, 0.4, x, y - 0.095, z, SHELL));
  const back = new RoundedBoxGeometry(w, 0.56, 0.07, 2, 0.025).rotateX(-0.17).translate(x, y + 0.27, z - 0.22);
  out.push(vcol(back, FABRIC));
  out.push(vcol(new THREE.BoxGeometry(w, 0.58, 0.02).rotateX(-0.17).translate(x, y + 0.27, z - 0.265), SHELL));
  out.push(tube([x - w / 2 + 0.06, y + 0.57, z - 0.3], [x + w / 2 - 0.06, y + 0.57, z - 0.3], 0.014, YEL, 6));
}

// the amber dots of one destination: over the windshield and by the front door the line and where it goes, on the
// back the line number (the panels behind them are part of the body). Drawn with the glow material, one instanced
// mesh per destination (vehicles/fleet.js)
const _signs = new Map();
export function buildBusSign(front, back) {
  const key = front + '|' + back;
  if (_signs.has(key)) return _signs.get(key);
  const AMB = [1.0, 0.6, 0.06], out = [];
  const cols = (t) => t.length * 6 - 1;
  ledText(out, front, 0, 2.795, rake(2.795, hl) + 0.016, Math.min(0.031, 1.96 / cols(front)), 'z', 1, AMB);
  ledText(out, front, 3.3, 2.4, -hw - 0.016, Math.min(0.019, 1.12 / cols(front)), 'x', -1, AMB);
  ledText(out, back, 0, 2.75, -hl - 0.018, Math.min(0.022, 0.92 / cols(back)), 'z', -1, AMB);
  const g = mergeGeometries(out, false);
  _signs.set(key, g);
  return g;
}

let _bus = null;
export function buildBusModel() { return _bus || (_bus = makeBus()); }
function makeBus() {
  const S = { paint: new Soup(), trim: new Soup(), glass: new Soup(), glow: new Soup() };
  shell(S);
  const trim = [S.trim.geo()], glass = [S.glass.geo()], glow = [S.glow.geo()], lights = [];
  // the front: a black grille band over the bumper, a chrome strip and badge under the windshield
  trim.push(box(B.W - 0.55, 0.09, 0.02, 0, 0.67, hl + 0.006, RUB), box(B.W - 0.9, 0.025, 0.02, 0, 0.955, hl + 0.006, CHR), rbox(0.24, 0.07, 0.02, 0, 0.86, hl + 0.008, CHR, 0.02));
  // ---- outside ----
  // bumpers, plates, the rear engine grille, wipers, mirrors on their arms, the roof pod, wheel wells and arch lips
  trim.push(rbox(B.W + 0.04, 0.3, 0.16, 0, 0.44, hl - 0.02, SKIRT, 0.05));
  trim.push(rbox(B.W + 0.02, 0.28, 0.14, 0, 0.42, -hl + 0.02, SKIRT, 0.05));
  trim.push(box(0.52, 0.11, 0.02, 0, 0.47, hl + 0.065, [0.78, 0.78, 0.74]));
  trim.push(box(0.52, 0.11, 0.02, 0, 0.75, -hl - 0.012, [0.78, 0.78, 0.74]));
  for (let k = 0; k < 7; k++) trim.push(box(1.5, 0.035, 0.03, 0, 1.0 + k * 0.11, -hl - 0.012, RUB));
  for (const sx of [-1, 1]) {
    trim.push(box(0.75, 0.02, 0.03, sx * 0.45, 1.02, rake(1.02, hl) + 0.012, RUB));   // wiper
    // a mirror arm curving out and down from the top corner of the windshield, the head hanging in front
    const x0 = sx * (hw - 0.05), mx = sx * (hw + 0.2);
    trim.push(tube([x0, 2.62, hl - 0.18], [mx, 2.7, hl + 0.22], 0.025, RUB, 6));
    trim.push(tube([mx, 2.7, hl + 0.22], [mx, 2.32, hl + 0.3], 0.022, RUB, 6));
    trim.push(rbox(0.1, 0.42, 0.2, mx, 2.1, hl + 0.3, RUB, 0.04));
    trim.push(box(0.012, 0.36, 0.16, mx - sx * 0.052, 2.1, hl + 0.3, [0.35, 0.42, 0.48]));
    // engine vent low on the left at the back, amber side markers along the skirt
    if (sx > 0) for (let k = 0; k < 6; k++) trim.push(box(0.02, 0.04, 0.7, hw + 0.004, 0.55 + k * 0.08, -4.85, RUB));
    for (const z of [-4.2, -0.2, 2.0]) trim.push(box(0.012, 0.05, 0.12, sx * (hw + 0.004), 0.36, z, [0.9, 0.45, 0.02]));
  }
  trim.push(rbox(1.75, 0.26, 2.7, 0, B.YR + 0.12, -2.1, [0.8, 0.81, 0.8], 0.08));
  for (const z of [-3.0, -2.1, -1.2]) trim.push(box(1.2, 0.02, 0.55, 0, B.YR + 0.255, z, [0.25, 0.26, 0.27]));
  trim.push(rbox(0.8, 0.08, 0.8, 0, B.YR + 0.04, 1.6, [0.7, 0.71, 0.7], 0.03));
  trim.push(rbox(0.8, 0.08, 0.8, 0, B.YR + 0.04, -4.6, [0.7, 0.71, 0.7], 0.03));
  for (const zc of [B.zf, B.zr]) for (const sx of [-1, 1]) {
    const depth = 0.66, xc = sx * (hw - depth / 2);
    // (the top half of a cylinder lying across the bus: seen from outside its inside, dark; the housing over it
    // in the cabin its outside, grey; both closed at the inner end)
    const half = (r, len, x) => new THREE.CylinderGeometry(r, r, len, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, 0.5, zc);
    trim.push(flip(vcol(half(B.R, depth, xc), RUB)));
    trim.push(vcol(half(B.R + 0.035, 0.05, sx * (hw + 0.005)), BLACK));
    trim.push(vcol(half(B.R + 0.04, depth - 0.06, sx * (hw - depth / 2 - 0.03)), SHELL));
    const xe = sx * (hw - depth);
    trim.push(vcol(new THREE.CircleGeometry(B.R, 20, 0, Math.PI).rotateY(sx * Math.PI / 2).translate(xe + sx * 0.002, 0.5, zc), RUB));
    trim.push(vcol(new THREE.CircleGeometry(B.R + 0.04, 20, 0, Math.PI).rotateY(-sx * Math.PI / 2).translate(xe - sx * 0.002, 0.5, zc), SHELL));
  }
  // door frames (the middle doors stay shut: their glass leaves and rubber seals are drawn here)
  for (const d of [B.door1, B.door2]) {
    trim.push(box(0.05, 2.3, 0.05, -hw - 0.005, 1.48, d[0], RUB), box(0.05, 2.3, 0.05, -hw - 0.005, 1.48, d[1], RUB), box(0.05, 0.06, d[1] - d[0], -hw - 0.005, 2.62, (d[0] + d[1]) / 2, RUB));
  }
  {
    const [z0, z1] = B.door2, zm = (z0 + z1) / 2;
    for (const [a, b] of [[z0, zm], [zm, z1]]) {
      glass.push(box(0.012, 2.1, b - a - 0.08, -hw + 0.01, 1.5, (a + b) / 2, BLACK));
      for (const y of [0.42, 2.57]) trim.push(box(0.03, 0.06, b - a - 0.04, -hw + 0.01, y, (a + b) / 2, RUB));
      trim.push(box(0.03, 2.2, 0.05, -hw + 0.01, 1.5, a + 0.03, RUB), box(0.03, 2.2, 0.05, -hw + 0.01, 1.5, b - 0.03, RUB));
      trim.push(box(0.02, 0.03, b - a - 0.2, -hw - 0.005, 1.1, (a + b) / 2, CHR));
    }
  }
  // ---- inside ----
  // the raised rear deck with a yellow step edge, wheel housings, the driver's platform and cab
  trim.push(box(B.W - 0.1, B.deck - B.floor, B.deckZ + hl - 0.06, 0, (B.deck + B.floor) / 2, (B.deckZ + (-hl + 0.06)) / 2, FLOOR));
  trim.push(box(B.W - 0.1, 0.01, hl - 0.06 + B.deckZ, 0, B.deck + 0.003, (B.deckZ + (-hl + 0.06)) / 2, FLOOR));
  trim.push(box(B.W - 0.1, 0.03, 0.05, 0, B.deck - 0.012, B.deckZ - 0.02, YEL));
  trim.push(box(hw - 0.15, 0.16, 1.9, (hw + 0.15) / 2 + 0.02, B.floor + 0.08, 4.9, FLOOR));
  trim.push(box(B.W - 0.16, 0.56, 0.32, 0, 0.84, hl - 0.24, [0.08, 0.085, 0.09]));
  trim.push(rbox(0.8, 0.12, 0.45, 0.62, 1.15, hl - 0.33, RUB, 0.03));
  glow.push(box(0.36, 0.06, 0.01, 0.62, 1.2, hl - 0.4, [0.2, 0.55, 0.9]));
  // driver's seat, the partition behind it, the ticket validator by the door
  trim.push(rbox(0.5, 0.12, 0.5, 0.62, 0.9, 4.55, RUB, 0.04), rbox(0.5, 0.75, 0.12, 0.62, 1.33, 4.25, RUB, 0.04), box(0.12, 0.36, 0.12, 0.62, 0.66, 4.55, CHR));
  trim.push(box(0.03, 1.4, 0.03, 0.2, 1.25, 4.02, CHR), box(hw - 0.25, 0.03, 0.03, (hw + 0.2) / 2, 1.95, 4.02, CHR));
  glass.push(box(hw - 0.25, 1.35, 0.01, (hw + 0.2) / 2, 1.27, 4.02, BLACK));
  trim.push(box(0.2, 0.28, 0.14, -0.35, 1.25, 3.95, YEL), box(0.06, 0.9, 0.06, -0.35, 0.8, 3.95, CHR));
  glow.push(box(0.12, 0.08, 0.005, -0.35, 1.3, 4.025, [0.1, 0.7, 0.35]));
  // seats: pairs down the low floor and the deck, the rear bench
  const seats = [];
  const pair = (side, z, top) => { for (const x of [0.96, 0.5]) { seat(trim, side * x, top, z); seats.push({ x: side * x, y: top, z, h: 0 }); } };
  for (const z of [2.0, 1.2]) pair(1, z, B.floor + 0.45);
  pair(-1, 1.75, B.floor + 0.45);
  // (the row over the rear wheels sits up on their housings)
  for (const z of [-2.0, -2.8, -3.6, -4.4]) { const top = z === -2.8 ? 1.25 : B.deck + 0.45; pair(1, z, top); pair(-1, z, top); }
  for (const x of [1.0, 0.5, 0, -0.5, -1.0]) { seat(trim, x, B.deck + 0.48, -5.3, 0.46); seats.push({ x, y: B.deck + 0.48, z: -5.3, h: 0 }); }
  // poles, ceiling rails, stop buttons, light strips
  const pole = (x, z, y0) => { trim.push(tube([x, y0, z], [x, 2.9, z], 0.02, YEL, 8)); trim.push(box(0.05, 0.06, 0.05, x, 1.45, z, RED)); };
  for (const z of [2.55, 0.85, -1.55, -3.2, -4.8]) for (const sx of [-1, 1]) pole(sx * 0.24, z, z < B.deckZ ? B.deck : B.floor);
  for (const d of [B.door1, B.door2]) { pole(-hw + 0.28, d[0] - 0.06, B.floor); pole(-hw + 0.28, d[1] + 0.06, B.floor); }
  for (const sx of [-1, 1]) {
    trim.push(tube([sx * 0.32, 2.66, -5.0], [sx * 0.32, 2.66, 3.6], 0.018, CHR, 8));
    glow.push(box(0.08, 0.012, 9.0, sx * 0.52, 2.893, -0.8, [0.95, 0.92, 0.8]));
  }
  // ---- LED destination signs: over the windshield, by the front door, on the back ----
  const AMB = [1.0, 0.6, 0.06];
  trim.push(box(2.1, 0.25, 0.02, 0, 2.795, rake(2.795, hl) + 0.004, [0.01, 0.01, 0.012]));
  trim.push(box(0.02, 0.2, 1.2, -hw - 0.003, 2.4, 3.3, [0.01, 0.01, 0.012]));
  trim.push(box(1.0, 0.2, 0.02, 0, 2.75, -hl - 0.006, [0.01, 0.01, 0.012]));
  // (the lit dots themselves are each bus's own: buildBusSign, drawn by the fleet per line)
  // ---- lamps (aCol white: the front channel, red: the rear; the outer ends blink as indicators) ----
  const LW = [1.0, 0.97, 0.9], LR = [1.0, 0.04, 0.03];
  for (const sx of [-1, 1]) {
    lights.push(rbox(0.3, 0.13, 0.05, sx * (hw - 0.33), 0.8, hl + 0.01, LW, 0.03));
    lights.push(rbox(0.22, 0.1, 0.05, sx * (hw - 0.68), 0.8, hl + 0.01, LW, 0.03));
    lights.push(box(0.5, 0.022, 0.03, sx * (hw - 0.5), 0.92, hl + 0.01, LW));
    lights.push(rbox(0.14, 0.7, 0.05, sx * (hw - 0.2), 1.3, -hl - 0.0, LR, 0.03));
  }
  lights.push(box(0.6, 0.05, 0.03, 0, 2.62, -hl - 0.01, LR));
  const lightGeo = mergeGeometries(lights, false);
  lightGeo.setAttribute('aCol', lightGeo.attributes.color);
  lightGeo.deleteAttribute('color');
  // paint: white vertex colour takes the instance's livery colour
  const wheels = [];
  for (const sx of [1, -1]) {
    wheels.push({ x: sx * (hw - 0.24), y: 0.5, z: B.zf, front: true, right: sx < 0 });
    wheels.push({ x: sx * (hw - 0.22), y: 0.5, z: B.zr, front: false, right: sx < 0 });
    wheels.push({ x: sx * (hw - 0.57), y: 0.5, z: B.zr, front: false, right: sx < 0 });
  }
  return {
    paint: S.paint.geo(), glass: mergeGeometries(glass, false), trim: mergeGeometries(trim.filter(Boolean), false), lights: lightGeo, bar: null, wheels,
    dims: { L: B.L, W: B.W, H: B.YR + 0.25 }, seat: { x: 0.62, y: 1.0, z: 4.55 },
    glowGeo: mergeGeometries(glow, false), busSeats: seats,
  };
}

// the doors the fleet animates: both leaves of the front door (the left channel is the rear leaf, hinged at its back
// edge; the right channel the front leaf, hinged at its front edge, both swinging out), the steering wheel, the
// lit signs and strips; the driver's seat and where to stand to get in
export function buildBusDoorParts(glowGeo) {
  const t = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -5, 0, 0, -5, 0.001, 0.001, -5, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); return g; })();
  const [z0, z1] = B.door1, zm = (z0 + z1) / 2, F = [0.04, 0.04, 0.04];
  const leaf = (a, b) => {
    const fr = [box(0.035, 0.07, b - a, -hw + 0.012, 0.42, (a + b) / 2, F), box(0.035, 0.07, b - a, -hw + 0.012, 2.57, (a + b) / 2, F),
      box(0.035, 2.22, 0.06, -hw + 0.012, 1.5, a + 0.03, F), box(0.035, 2.22, 0.06, -hw + 0.012, 1.5, b - 0.03, F)];
    const gl = box(0.012, 2.08, b - a - 0.1, -hw + 0.012, 1.5, (a + b) / 2, [0, 0, 0]);
    return { frame: mergeGeometries(fr, false), glass: gl };
  };
  const rear = leaf(z0, zm), front = leaf(zm, z1);
  const wheel = vcol(new THREE.TorusGeometry(0.23, 0.022, 8, 24), [0.03, 0.03, 0.035]);
  const hub = vcol(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12).rotateX(Math.PI / 2), [0.05, 0.05, 0.055]);
  const spoke = vcol(new THREE.BoxGeometry(0.44, 0.03, 0.02), [0.04, 0.04, 0.045]);
  return {
    door: rear.frame, glass: rear.glass, opening: t, interior: t, doorIn: t, cabin: t, glow: glowGeo, wheel: mergeGeometries([wheel, hub, spoke], false),
    wheelPos: { x: 0.62, y: 1.42, z: 5.12, tilt: 1.0 }, wheelR: 0.23,
    doorR: front.frame, glassR: front.glass, openingR: t, doorInR: t,
    hinge: { x: -hw + 0.012, z: z0 }, hingeR: { x: -hw + 0.012, z: z1 },
    ap: { z0: 0, z1: 0, y0: 0, y1: 0, zw0: 0, zw1: 0, yw0: 0, yw1: 0, x: 99 },
    seat: { x: 0.62, y: 1.0, z: 4.55 }, doorPoint: { x: -hw - 0.55, z: zm },
  };
}
