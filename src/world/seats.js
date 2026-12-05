// Places to sit. Every street bench, bus-shelter bench, the benches on the Sky Tower deck, and inside the shops every
// cafe chair, bar stool, booth, sofa, waiting seat, barber chair, racing seat, office chair and bed edge registers its
// seats here (shop seats come and go with their room: units.js). The player sits on the nearest free one with C
// (actors/player.js); pedestrians pick the outdoor ones that are marked for them.
//
// A seat: { x, z: where the hips go, y: the floor the feet rest on, sh: seat height above that floor, h: the heading
// the sitter faces, kind: 'bench' | 'chair' | 'stool' | 'sofa' | 'booth' | 'barber' | 'racer' | 'bed' | 'bus',
// owner, link (an object whose .taken is shared, e.g. a pedestrian bench spot), ped (pedestrians may use it), taken }
import { G } from '../core/state.js';

const CELL = 8;
const key = (cx, cz) => cx * 65536 + cz;

export class Seats {
  constructor() {
    this.grid = new Map();
    this.owned = new Map();
    this.count = 0;
  }

  add(s, owner = null) {
    s.taken = s.taken || null;
    s.owner = owner;
    if (s.sh === undefined) s.sh = 0.45;
    const k = key(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
    let c = this.grid.get(k);
    if (!c) { c = []; this.grid.set(k, c); }
    c.push(s);
    s.cell = c;
    if (owner) { let l = this.owned.get(owner); if (!l) { l = []; this.owned.set(owner, l); } l.push(s); }
    this.count++;
    return s;
  }

  // seats along a straight bench: n of them, `gap` apart, centred on (x, z), facing h
  row(x, z, y, h, n, gap, opt = {}, owner = null) {
    const rx = Math.cos(h), rz = -Math.sin(h), out = [];
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * gap;
      out.push(this.add({ x: x + rx * o, z: z + rz * o, y, h, ...opt }, owner));
    }
    return out;
  }

  remove(s) {
    const c = s.cell;
    if (c) { const i = c.indexOf(s); if (i >= 0) c.splice(i, 1); }
    s.cell = null; s.dead = true;
    this.count--;
  }

  // every seat a room (or anything else) registered: gone with it; whoever sits there gets up
  removeOwner(owner) {
    const l = this.owned.get(owner);
    if (!l) return;
    for (const s of l) {
      if (s.taken && s.taken.onSeatGone) s.taken.onSeatGone(s);
      this.remove(s);
    }
    this.owned.delete(owner);
  }

  // is anyone on it (a pedestrian sitting there without a claim counts too: shop patrons)
  free(s, who = null) {
    if (s.dead) return false;
    if (s.taken && s.taken !== who) return false;
    if (s.link && s.link.taken && s.link.taken !== who) return false;
    if (G.peds) {
      for (const p of G.peds.list) {
        if (p.dead || p === who) continue;
        const dx = p.pos.x - s.x, dz = p.pos.z - s.z;
        if (dx * dx + dz * dz < 0.42 * 0.42 && Math.abs(p.pos.y - s.y) < 1.2) return false;
      }
    }
    return true;
  }

  // the best free seat for someone at (x, y, z) facing h: near, and preferably in front of them
  near(x, y, z, r, opt = {}) {
    let best = null, bs = Infinity;
    const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
      const c = this.grid.get(key(cx, cz));
      if (!c) continue;
      for (const s of c) {
        if (opt.ped && !s.ped) continue;
        if (Math.abs(s.y - y) > (opt.dy ?? 1.0)) continue;
        const dx = s.x - x, dz = s.z - z, d = Math.hypot(dx, dz);
        if (d > r) continue;
        let score = d;
        if (opt.h !== undefined && d > 0.2) {
          const a = Math.atan2(dx, dz) - opt.h, cs = Math.cos(a);
          score -= cs * 0.35 * Math.min(1, d);   // in front of you a little preferred
        }
        if (score >= bs) continue;
        if (!this.free(s, opt.who || null)) continue;
        if (opt.test && !opt.test(s)) continue;
        best = s; bs = score;
      }
    }
    return best;
  }
}
