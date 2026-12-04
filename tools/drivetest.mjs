// Handling test bench: runs the real Vehicle physics (src/vehicles/vehicle.js) on flat ground with
// scripted inputs and prints how far each car slides. Usage: node tools/drivetest.mjs [type ...] [wet] [-v]
//   beta  = body slip angle (angle between where the car points and where it is going), degrees
//   aR    = rear tyre slip angle, degrees
// A grippy car keeps beta to a few degrees when steering with A/D; the handbrake is what makes it drift.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'node_modules', '.cache', 'drivetest.bundle.mjs');
mkdirSync(path.dirname(out), { recursive: true });

// flat, dry world: no terrain, no sea, no sand
const flat = {
  name: 'flat',
  setup(b) {
    b.onResolve({ filter: /world\/layout\.js$/ }, () => ({ path: 'layout', namespace: 'flat' }));
    b.onLoad({ filter: /.*/, namespace: 'flat' }, () => ({
      contents: 'export const SEA_LEVEL = -0.6; export const groundHeight = () => 0; export const islandDist = () => 0;',
      loader: 'js',
    }));
  },
};
await build({
  stdin: { contents: "export { Vehicle } from './src/vehicles/vehicle.js'; export { G } from './src/core/state.js'; export { VTYPES } from './src/vehicles/specs.js';", resolveDir: root, loader: 'js' },
  bundle: true, platform: 'node', format: 'esm', outfile: out, plugins: [flat], logLevel: 'error',
});
const { Vehicle, G, VTYPES } = await import(pathToFileURL(out).href + '?t=' + Date.now());
G.cheats = {}; G.atmos = process.argv.includes('wet') ? { w: { wet: 1 } } : null;

const H = 1 / 120;                     // the fleet's substep at 60 fps
const deg = (r) => (r * 180) / Math.PI;

// script(t) -> { thr, brk, steer (-1 = A/left), hb }
function run(type, v0, T, script) {
  const v = new Vehicle(type, 0, 0, 0, 0xffffff);
  v.driver = 'player';
  v.vz = v0;
  const r = { maxBeta: 0, maxAR: 0, betaEnd: 0, spun: false, minV: v0, yawEnd: 0, turn: 0, trace: [] };
  for (let i = 0, n = Math.round(T / H); i < n; i++) {
    const t = i * H;
    const c = script(t);
    v.inThrottle = c.thr || 0; v.inBrake = c.brk || 0; v.inSteer = c.steer || 0; v.inHandbrake = !!c.hb;
    v.step(H);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const vF = v.vx * fx + v.vz * fz, vR = -v.vx * fz + v.vz * fx;
    const beta = Math.abs(Math.atan2(vR, Math.max(Math.abs(vF), 0.5)));
    const aR = Math.abs(Math.atan2(vR + v.av * v.b, Math.max(Math.abs(vF), 1.8)));
    if (c.measure !== false) { r.maxBeta = Math.max(r.maxBeta, beta); r.maxAR = Math.max(r.maxAR, aR); }
    if (Math.abs(vF) < 0.3 * Math.hypot(v.vx, v.vz) && Math.hypot(v.vx, v.vz) > 3) r.spun = true;
    r.minV = Math.min(r.minV, Math.hypot(v.vx, v.vz));
    r.betaEnd = beta;
    if (Math.abs(t - 1.0) < H / 2) r.turn = Math.atan2(v.vx, v.vz);   // where the car is heading after 1 s
    if (i % 12 === 0) r.trace.push([t.toFixed(1), deg(beta).toFixed(1), (Math.hypot(v.vx, v.vz) * 3.6).toFixed(0)]);
  }
  r.yawEnd = deg(v.heading);
  return r;
}

const SC = {
  // A/D at speed: hold full lock with throttle on for 1.6 s, then let go for 1.2 s
  turn72: [20, 2.8, (t) => ({ thr: 1, steer: t < 1.6 ? -1 : 0 })],
  turn108: [30, 2.8, (t) => ({ thr: 1, steer: t < 1.6 ? -1 : 0 })],
  // lift off mid-corner (no throttle)
  coast90: [25, 2.8, (t) => ({ thr: 0, steer: t < 1.6 ? -1 : 0 })],
  // slow corner with full throttle (power oversteer on rear drive)
  tight40: [11, 2.6, (t) => ({ thr: 1, steer: t < 2.0 ? -1 : 0 })],
  // left-right flick (lane change / slalom)
  flick: [24, 2.6, (t) => ({ thr: 1, steer: t < 0.5 ? -1 : t < 1.0 ? 1 : t < 1.5 ? -1 : 0 })],
  // handbrake drift must still work: steer + Space for 0.7 s
  handbrake: [20, 1.6, (t) => ({ thr: 0.5, steer: t < 1.2 ? -1 : 0, hb: t > 0.15 && t < 0.85 })],
};

const types = process.argv.slice(2).filter((a) => VTYPES[a]);
const list = types.length ? types : ['compact', 'sedan', 'police', 'sports', 'super', 'muscle', 'suv', 'pickup', 'van'];
const verbose = process.argv.includes('-v');
console.log('type     ' + Object.keys(SC).map((k) => k.padEnd(19)).join('') + 'turned in 1 s (72 / 108 km/h)');
console.log('         ' + Object.keys(SC).map(() => 'beta/aR°  end° km/h'.padEnd(19)).join(''));
for (const type of list) {
  let line = type.padEnd(9);
  for (const k of Object.keys(SC)) {
    const [v0, T, f] = SC[k];
    const r = run(type, v0, T, f);
    line += `${deg(r.maxBeta).toFixed(0).padStart(3)}/${deg(r.maxAR).toFixed(0).padEnd(3)} ${deg(r.betaEnd).toFixed(0).padStart(3)}${r.spun ? '!' : ' '}${(r.minV * 3.6).toFixed(0).padStart(4)}    `;
    if (verbose) console.log(type, k, JSON.stringify(r.trace));
  }
  const t72 = run(type, ...SC.turn72).turn, t108 = run(type, ...SC.turn108).turn;
  console.log(line + `${deg(Math.abs(t72)).toFixed(0).padStart(4)}° ${deg(Math.abs(t108)).toFixed(0).padStart(4)}°`);
}
