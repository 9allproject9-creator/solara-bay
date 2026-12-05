// City buses: the lines of world/busroutes.js, each run by a few buses that go round their loop, pull in to the curb
// at the shelters on their right, open the front door, let people off and on, and pull out again.
// Far from the player a bus is only a place on its loop (moving at an average pace, waiting at its stops); within
// ~230 m it becomes a real vehicle driven by a BusDriver, and turns back into a place once it is out of sight past
// ~320 m. Waiting pedestrians sit in the shelters near the player and board; riders (seated puppets: fleet.js) get
// off. The player boards a bus waiting at a stop with E, rides in a seat, rings the bell with E to get off at the
// next stop (actors/player.js: boardBus / updateRide). The panel at the right shows the line and the stops coming
// up, or, standing at a stop, when each line that stops there is due.
import { G } from '../core/state.js';
import { CELL, DIRS, STOP_D, LANE_OFF, bridgeNode, blockAt, groundHeight } from '../world/layout.js';
import { Driver } from './traffic.js';
import { busServices, edgeKey, shelterEdge, lanePt, alongEdge } from '../world/busroutes.js';
import { streetNameAt } from '../world/streetdetail.js';
import { buildBusModel, BUS } from '../vehicles/busmodel.js';
import { Ped } from './peds.js';
import { rand, randInt, clamp } from '../core/math.js';

const L0 = LANE_OFF[0], L1 = LANE_OFF[1];
const U0 = STOP_D, U1 = CELL - STOP_D;   // a lane runs from stop line to stop line
const CURB = 6.3;        // at a stop: the bus's centre this far right of the road's centre line (~0.4 m off the curb)
const RIGHT_IN = 3.4;    // out of a right turn the long bus swings wide to here, then back into the curb lane
export const DOOR_Z = (BUS.door1[0] + BUS.door1[1]) / 2;   // the front door, ahead of the bus's centre
const V_AVG = 8;         // m/s round the loop while not drawn (lights and corners included)
const NEAR = 230, FAR = 320;
export const FARE = 2;
const turnOf = (d0, d1) => (d1 === d0 ? 0 : d1 === (d0 + 1) % 4 ? 1 : d1 === (d0 + 3) % 4 ? -1 : 2);

// "Oak St · 3rd Ave 앞 / 지나서": the street the stop is on and the nearer cross street, before or past it
function stopName(e, us) {
  const [x, z] = lanePt(e, us, L1);
  const street = streetNameAt(x, z) || '';
  const [dx, dz] = DIRS[e.d];
  const past = us < CELL / 2;
  const ni = past ? e.i : e.i + dx, nj = past ? e.j : e.j + dz;
  const cross = e.d % 2 === 0 ? streetNameAt(ni * CELL, nj * CELL + 30) : streetNameAt(ni * CELL + 30, nj * CELL);
  return cross && cross !== street ? `${street} · ${cross} ${past ? '지나서' : '앞'}` : street || '정류장';
}

// one line in one direction: its edges with the lane each one enters / leaves in, and its stops
class Service {
  constructor(def, shelters) {
    this.line = def.line; this.dir = def.dir;
    const E = this.edges = def.edges.map((e, k) => ({ ...e, k }));
    const n = this.n = E.length;
    this.len = n * CELL;
    for (const e of E) {
      const prev = E[(e.k - 1 + n) % n], next = E[(e.k + 1) % n];
      e.tin = turnOf(prev.d, e.d); e.tout = turnOf(e.d, next.d);
      // (a left turn goes from and into the inner lane; the stops are at the curb)
      e.offIn = e.tin === -1 ? L0 : e.tin === 1 ? RIGHT_IN : L1;
      e.offOut = e.tout === -1 ? L0 : L1;
      e.stop = null;
    }
    const at = new Map(E.map((e) => [edgeKey(e), e]));
    this.stops = [];
    for (const s of shelters) {
      const e = at.get(edgeKey(shelterEdge(s)));
      if (!e || e.stop) continue;
      const us = alongEdge(e, s.x, s.z);
      // the door by the shelter; room to pull in after the corner, and to get over to the left lane after the stop
      const uo = clamp(us - DOOR_Z, U0 + 16, e.tout === -1 ? U1 - 30 : U1 - 9);
      if (Math.abs(uo + DOOR_Z - us) > 6.5) continue;
      const st = { svc: this, e, k: e.k, uo, us, shelter: s, s: e.k * CELL + uo, name: stopName(e, us) };
      e.stop = st;
      this.stops.push(st);
      (s.stops || (s.stops = [])).push(st);
    }
    this.stops.sort((a, b) => a.s - b.s);
    this.stops.forEach((st, i) => { st.idx = i; });
  }
  ahead(a, b) { return (((b - a) % this.len) + this.len) % this.len; }
  // the first stop after loop position s
  nextStop(s) { for (const st of this.stops) if (st.s > s + 0.5) return st; return this.stops[0] || null; }
  // the stops after `st`, in order
  after(st, n) { const out = []; if (!this.stops.length) return out; for (let i = 1; i <= n; i++) out.push(this.stops[(st.idx + i) % this.stops.length]); return out; }
}

// a bus of a service: a place on the loop, a vehicle once it is near the player
class Bus {
  constructor(svc, s, id) {
    this.svc = svc; this.s = s; this.id = id;
    this.wait = 0; this.v = null; this.cool = 0;
    this.nextSt = svc.nextStop(s);
    this.riders = [];
    this.playerSeat = -1;
  }
  advance(dt) {
    if (this.wait > 0) { this.wait -= dt; return; }
    const svc = this.svc, step = V_AVG * dt, st = this.nextSt;
    if (st && svc.ahead(this.s, st.s) <= step) {
      this.s = st.s; this.wait = rand(4, 9); this.nextSt = svc.nextStop(st.s);
      // a few off, a few on, out of sight
      if (this.riders.length && Math.random() < 0.5) this.riders.splice(randInt(0, this.riders.length - 1), 1);
      if (Math.random() < 0.45) G.buses.addRider(this, null);
      return;
    }
    this.s = (this.s + step) % svc.len;
  }
}

export class BusDriver extends Driver {
  constructor(v, bus, k, u, atStop = false) {
    super(v, null, 'bus');
    this.bus = bus; this.svc = bus.svc;
    this.cruise = 11.5; this.aggr = 0.6; this.turnV = 5.0;
    this.stopBack = v.halfL - 1.2;   // (at a red light the long bus stops with its nose at the line, not on the crosswalk)
    this.stops = [];
    this.dodgeK = -1;
    this.dwell = null;
    this.outT = 0;
    this.limit = (veh) => this.stopLimit(veh);
    this.startAt(k, u);
    if (atStop && this.stops[0]) { this.stops[0].go = true; this.beginDwell(this.stops[0]); }
  }

  startAt(k, u) {
    this.wps.length = 0; this.stops.length = 0;
    const e = this.svc.edges[k];
    this.edge = { i: e.i, j: e.j, d: e.d, l: 1, k };
    const [ax, az] = lanePt(e, Math.max(0, u - 3), L1);
    this.lastWp = { x: ax, z: az };
    // (already past this edge's stop line, in the intersection: straight on into the next edge)
    if (u > U1 - 1) { this.lastWp = { x: this.v.x, z: this.v.z }; this.nk = (k + 1) % this.svc.n; }
    else this.appendEdge(k, u);
    this.extend();
  }
  extend() { let n = 0; while (this.wps.length < 12 && n++ < 4) this.appendEdge(this.nk, -1); }

  // the waypoints of route edge k: the way through the intersection into it (from < 0), then along it from `from`,
  // over to the curb for its stop and back, over to the inner lane before a left turn
  appendEdge(k, from) {
    const svc = this.svc, e = svc.edges[k], [dx, dz] = DIRS[e.d];
    const dodge = this.dodgeK === k;
    const st = e.stop && !dodge ? e.stop : null;
    const offIn = dodge ? L0 : e.offIn, offOut = e.offOut;
    if (from < 0) {
      const last = this.wps[this.wps.length - 1] || this.lastWp;
      const p0x = last.x, p0z = last.z;
      const [p2x, p2z] = lanePt(e, U0, offIn);
      const pe = svc.edges[(k - 1 + svc.n) % svc.n];
      let c1x, c1z;
      if (pe.d === e.d) { c1x = (p0x + p2x) / 2; c1z = (p0z + p2z) / 2; }
      else if (pe.d % 2 === 0) { c1x = p2x; c1z = p0z; }
      else { c1x = p0x; c1z = p2z; }
      const turn = pe.d !== e.d;
      const od = DIRS[pe.d], nv = DIRS[e.d];
      const side = turn ? Math.sign(nv[0] * od[1] - nv[1] * od[0]) || 0 : 0;
      const steps = turn ? 6 : 2;
      for (let q = 1; q <= steps; q++) {
        const t = q / steps, w = 1 - t;
        this.wps.push({ x: w * w * p0x + 2 * w * t * c1x + t * t * p2x, z: w * w * p0z + 2 * w * t * c1z + t * t * p2z, turn, side, inter: true, k });
      }
      from = U0;
    }
    // the lateral profile along the edge: [u, offset, stop, lane end]
    const prof = [];
    if (dodge) {
      // round the car that is in the way, then back over for the turn
      prof.push([Math.max(from + 6, U0 + 10), L0]);
      if (offOut !== L0) prof.push([U1 - 10, offOut]);
    } else if (st) {
      prof.push([st.uo - 24, L1, null], [st.uo - 8, CURB - 0.3, null, false, st], [st.uo, CURB, st]);
      prof.push(offOut === L1 ? [st.uo + 11, L1 + 0.2, null, false, st] : [st.uo + 14, (L0 + L1) / 2, null, false, st]);
    } else {
      const keepLeft = offIn === L0 && offOut === L0;
      if (offIn !== L1 && !keepLeft) prof.push([U0 + 18, L1]);
      if (offOut !== L1 && !keepLeft) prof.push([U1 - 18, offOut]);
    }
    prof.push([U1, offOut, null, true]);
    let lastU = from;
    for (const [u, off, stop, end, pull] of prof) {
      if (!end) {
        if (stop ? u < from - 0.5 : u < from + 2) continue;   // behind where the bus starts
        if (u > U1 - 3 || (!stop && u < lastU + 3)) continue;
      }
      const [x, z] = lanePt(e, u, off);
      const w = { x, z, k, u };
      if (pull) w.pull = pull;
      if (end) {
        const ni = e.i + dx, nj = e.j + dz;
        Object.assign(w, { stop: !bridgeNode(ni, nj), ni, nj, axis: e.d % 2 === 0 ? 0 : 1, edge: { i: e.i, j: e.j, d: e.d, l: 1, k } });
      }
      if (stop) { w.pull = stop; this.stops.push({ x, z, fx: dx, fz: dz, st: stop }); }
      this.wps.push(w);
      lastU = u;
    }
    this.nk = (k + 1) % svc.n;
  }

  // not stopping after all: the pull-in points go back to the curb lane
  cancelPull(st) {
    const e = st.e;
    for (const w of this.wps) if (w.pull === st) { const [x, z] = lanePt(e, w.u, L1); w.x = x; w.z = z; }
  }

  // where on its loop the bus is (route edge, metres along it)
  progress() {
    const w = this.wps[0], k = w ? w.k : this.edge.k, e = this.svc.edges[k];
    const u = clamp(alongEdge(e, this.v.x, this.v.z), 0, CELL - 1);
    return k * CELL + u;
  }

  // (after a crash / reversing: back onto the nearest stretch of the route)
  resnap() {
    const v = this.v, svc = this.svc;
    let best = -1, bd = Infinity, bu = 0;
    for (const e of svc.edges) {
      const u = alongEdge(e, v.x, v.z);
      if (u < -10 || u > CELL + 10) continue;
      const [lx, lz] = lanePt(e, clamp(u, 0, CELL), L1);
      const d = Math.hypot(lx - v.x, lz - v.z);
      if (d < bd) { bd = d; best = e.k; bu = u; }
    }
    if (best < 0 || bd > 30) { this.lost = true; return; }
    this.startAt(best, clamp(bu, U0, U1 - 6));
  }
  // blocked behind a stopped car for a while: round it in the inner lane (this stretch's stop is skipped)
  planEdge() {
    const pr = this.progress(), k = Math.floor(pr / CELL);
    this.dodgeK = this.dodgeK === k ? -1 : k;
    this.startAt(k, pr % CELL);
  }

  stopLimit(v) {
    this.pullIn = false;
    while (this.stops.length) {
      const s = this.stops[0], along = (s.x - v.x) * s.fx + (s.z - v.z) * s.fz;
      if (along < -3 || (s.go === false && along < 0)) { this.stops.shift(); continue; }
      break;
    }
    const s = this.stops[0];
    if (!s) return Infinity;
    const along = (s.x - v.x) * s.fx + (s.z - v.z) * s.fz;
    if (along > 90) return Infinity;
    if (s.go === undefined) { s.go = G.buses.wantStop(this.bus, s.st); if (!s.go) this.cancelPull(s.st); }
    if (!s.go) return Infinity;
    if (along < 50) this.pullIn = true;
    return Math.sqrt(2 * 1.3 * Math.max(0, along - 0.3));
  }

  beginDwell(s) {
    this.dwell = { s, st: s.st, t: 0, len: rand(6, 8), busy: 0, open: false, closing: 0 };
    G.buses.onArrive(this.bus, s.st, this.dwell);
  }

  update(dt, ctx) {
    const v = this.v, D = this.dwell;
    if (D) {
      D.t += dt;
      this.hold = true;
      super.update(dt, ctx);
      if (!D.open && D.t > 0.6) { D.open = true; v.doorTarget = 1; if (G.audio) G.audio.door(v.x, v.z); G.buses.onDoorsOpen(this.bus, D); }
      // the people walking over from the shelter (anyone knocked off course, or gone, no longer counts)
      if (D.boarders) D.busy = D.boarders.filter((p) => !p.removed && !p.vanish && p.state === 'goto' && p.go && p.go.bus === this.bus).length;
      if (D.busyT !== undefined && D.t > D.busyT) D.busy = 0;   // (someone who never made it to the door)
      // the player on the way to the door, or getting on / off: wait (and for someone running for it)
      const P = G.player, R = P.ride;
      const pBusy = R && R.bus === this.bus && R.stage !== 'ride';
      let pNear = false;
      if (!R && !P.vehicle && D.t < 25) {
        const [ox, oz] = v.local(v.doorPoint.x, v.doorPoint.z);
        pNear = Math.hypot(P.pos.x - ox, P.pos.z - oz) < 14;
      }
      if (D.open && !D.closing && D.t > D.len && D.busy <= 0 && !pBusy && !pNear) {
        D.closing = D.t; v.doorTarget = 0;
        setTimeout(() => { if (G.audio && !v.removed) G.audio.door(v.x, v.z); }, 300);
      }
      if (D.closing && D.t - D.closing > 1.2) { this.dwell = null; this.hold = false; this.outT = 3; this.stops.shift(); }
      this.signal = D.closing || D.t > D.len - 1 ? 1 : 0;
      return;
    }
    super.update(dt, ctx);
    if (this.outT > 0) { this.outT -= dt; this.signal = 1; }
    else if (this.pullIn) this.signal = -1;
    const s = this.stops[0];
    if (s && s.go && !this.hold) {
      const along = (s.x - v.x) * s.fx + (s.z - v.z) * s.fz;
      if (along < 1.2 && v.speed < 0.8) this.beginDwell(s);
    }
  }
}

export class Buses {
  constructor() {
    const shelters = G.world.street ? G.world.street.shelters : [];
    this.services = busServices().map((d) => new Service(d, shelters));
    this.seats = buildBusModel().busSeats;
    this.stopShelters = shelters.filter((s) => s.stops && s.stops.length);
    this.buses = [];
    let id = 0;
    for (const svc of this.services) {
      if (!svc.stops.length) continue;
      const n = svc.line.per || 2;
      for (let i = 0; i < n; i++) {
        const b = new Bus(svc, ((i + rand(0, 0.3)) / n) * svc.len, id++);
        for (let r = randInt(2, 7); r > 0; r--) this.addRider(b, null);
        this.buses.push(b);
      }
    }
    this.waitT = 0;
    this.panelT = 0;
    this.panelKey = '';
    const hud = document.getElementById('hud');
    this.el = document.createElement('div');
    this.el.id = 'busPanel';
    if (hud) hud.appendChild(this.el);
  }

  // a seated rider in a free seat (pal: the clothes of the pedestrian who got on, or random)
  addRider(b, pal) {
    const used = new Set(b.riders.map((r) => r.si));
    if (b.playerSeat >= 0) used.add(b.playerSeat);
    const free = [];
    for (let i = 0; i < this.seats.length; i++) if (!used.has(i)) free.push(i);
    if (free.length <= 1) return null;   // (one is always left for the player)
    const r = { si: free[Math.floor(Math.random() * free.length)], pal };
    b.riders.push(r);
    return r;
  }
  // a seat for the player: a free one, forward-facing rows by the windows first
  pickSeat(b) {
    const used = new Set(b.riders.map((r) => r.si));
    let best = -1, bs = -Infinity;
    for (let i = 0; i < this.seats.length; i++) {
      if (used.has(i)) continue;
      const s = this.seats[i];
      const score = (Math.abs(s.x) > 0.8 ? 2 : 0) + (s.z > -1 ? 1.5 : 0) + (s.z < -5 ? -2 : 0) + Math.random();
      if (score > bs) { bs = score; best = i; }
    }
    return best;
  }

  posOf(b) {
    const svc = b.svc, k = Math.floor(b.s / CELL) % svc.n, e = svc.edges[k];
    return lanePt(e, b.s - k * CELL, L1);
  }

  spawnBus(b) {
    const svc = b.svc, k = Math.floor(b.s / CELL) % svc.n;
    let u = b.s - k * CELL;
    if (u < U0 + 4 || u > U1 - 10) return false;   // in a corner: a moment later
    const e = svc.edges[k];
    const atStop = !!(e.stop && b.wait > 0.5 && Math.abs(u - e.stop.uo) < 3);
    if (atStop) u = e.stop.uo;
    const off = atStop ? CURB : e.offIn === L0 && e.offOut === L0 && !e.stop ? L0 : L1;
    const [x, z] = lanePt(e, u, off);
    // never pops into view nearby, or into another car
    const P = G.player.pos, dist = Math.hypot(x - P.x, z - P.z);
    if (dist < 140 && G.traffic && G.traffic.inView(x, 2, z, 7)) return false;
    for (const o of G.vehicles) if ((o.x - x) ** 2 + (o.z - z) ** 2 < 16 * 16) return false;
    const [dx, dz] = DIRS[e.d];
    const v = G.fleet.spawn('bus', x, z, Math.atan2(dx, dz), svc.line.color);
    if (!v) return false;
    v.keep = true;
    v.busRef = b;
    v.driver = { npc: true, bus: true };
    v.seats = this.seats;
    v.riders = b.riders;
    v.sign = [svc.line.id + ' ' + svc.line.sign, 'LINE ' + svc.line.id];
    if (!atStop) { v.vx = dx * 7; v.vz = dz * 7; }
    b.v = v;
    v.ai = new BusDriver(v, b, k, u, atStop);
    return true;
  }

  despawnBus(b) {
    const v = b.v, ai = v.ai;
    if (ai instanceof BusDriver) {
      b.s = ai.progress();
      b.wait = ai.dwell ? Math.max(1, ai.dwell.len - ai.dwell.t) : 0;
      b.nextSt = b.svc.nextStop(b.s + (ai.dwell ? 1 : -1));
    }
    if (G.police) G.police.forget(v);
    G.fleet.remove(v);
    b.v = null;
  }

  // the vehicle is no longer this line's bus (taken, wrecked, sunk): the riders flee, the line puts on another one
  // across town a while later
  lose(b) {
    const v = b.v;
    if (v && !v.removed) {
      if (!v.destroyed && G.peds) {
        const n = Math.min(4, b.riders.length);
        for (let i = 0; i < n; i++) {
          const [x, z] = v.local(v.doorPoint.x - i * 0.4, v.doorPoint.z - i * 0.7);
          const p = G.peds.add(new Ped());
          p.pos.set(x, groundHeight(x, z), z);
          const blk = blockAt(G.world.blocks, x, z);
          if (blk) p.setBlock(blk);
          p.state = 'flee'; p.timer = rand(7, 12); p.threat = { x: v.x, z: v.z };
        }
      }
      v.keep = false; v.busRef = null; v.riders = null; v.sign = null;
    }
    b.v = null; b.riders = []; b.playerSeat = -1;
    b.s = (b.s + b.svc.len / 2) % b.svc.len; b.wait = 0; b.cool = 90;
    b.nextSt = b.svc.nextStop(b.s);
  }

  // should a bus coming up to `st` pull in? (decided ~90 m out)
  wantStop(b, st) {
    const P = G.player, R = P.ride;
    if (R && R.bus === b && R.bell) return true;
    const sh = st.shelter;
    if (sh.waiting && sh.waiting.some((p) => !p.removed && p.busWait === sh)) return true;
    if (!R && !P.vehicle && Math.hypot(P.pos.x - sh.x, P.pos.z - sh.z) < 45) return true;
    return b.riders.length > 0 && Math.random() < 0.5;
  }

  onArrive(b, st, D) {
    D.off = b.riders.length ? Math.min(b.riders.length, randInt(0, 2)) : 0;
  }

  // the door is open: riders step off onto the pavement, the people waiting in the shelter walk over and get on
  onDoorsOpen(b, D) {
    const v = b.v, st = D.st, sh = st.shelter;
    if (!v || !G.peds) return;
    const [ox, oz] = v.local(v.doorPoint.x, v.doorPoint.z);
    const blk = blockAt(G.world.blocks, sh.x, sh.z);
    for (let i = 0; i < D.off; i++) {
      const r = b.riders.splice(randInt(0, b.riders.length - 1), 1)[0];
      if (!r) break;
      setTimeout(() => {
        if (v.removed || !G.peds) return;
        const [x, z] = v.local(v.doorPoint.x, v.doorPoint.z - i * 0.2);
        const p = G.peds.add(new Ped());
        p.pos.set(x, groundHeight(x, z), z);
        p.heading = Math.atan2(sh.x - x, sh.z - z);
        if (blk) p.setBlock(blk);
        // onto the pavement past the shelter, then on their way
        const a = (Math.random() < 0.5 ? -1 : 1) * rand(3, 6);
        p.goTo(sh.x + sh.nz * a - sh.nx * 0.8, sh.z - sh.nx * a - sh.nz * 0.8);
      }, 500 + i * 1100);
    }
    if (sh.waiting) {
      let n = 0;
      for (const p of sh.waiting) {
        if (p.removed || p.busWait !== sh || p.state !== 'sit') continue;
        if (p.seat) { p.seat.spot.taken = null; p.seat = null; }
        p.busWait = null;
        D.busy++;
        const pal = Array.isArray(p.human.pal) ? p.human.pal.map((c) => c.clone()) : null;
        const bx = ox - Math.sin(v.heading) * n * 0.6, bz = oz - Math.cos(v.heading) * n * 0.6;
        // (keep: the street's population trim never retires someone on their way to the door)
        p.keep = true;
        p.goTo(bx, bz, { speed: 1.5, bus: b, cb: (pp) => { pp.vanish = true; if (b.v === v && !v.removed) this.addRider(b, pal); } });
        (D.boarders || (D.boarders = [])).push(p);
        n++;
      }
      sh.waiting = [];
      D.busyT = D.t + 30;
    }
    sh.hold = 30;   // no one new sits down to wait while this bus is still here
  }

  // the bus the player can get on here: waiting at its stop with the door open (or just closing), door in reach
  boardable(pos) {
    for (const b of this.buses) {
      const v = b.v;
      if (!v || !v.ai || !v.ai.dwell) continue;
      const D = v.ai.dwell;
      if (!D.open || (D.closing && D.t - D.closing > 0.6)) continue;
      const [ox, oz] = v.local(v.doorPoint.x, v.doorPoint.z);
      if (Math.hypot(pos.x - ox, pos.z - oz) < 4.5 && Math.abs(pos.y - v.y) < 1.5) return b;
    }
    return null;
  }
  // (re)open the door for someone getting on / off
  holdDoor(b) {
    const D = b.v && b.v.ai && b.v.ai.dwell;
    if (!D) return;
    if (D.closing) { D.closing = 0; b.v.doorTarget = 1; if (G.audio) G.audio.door(b.v.x, b.v.z); }
    D.len = Math.max(D.len, D.t + 2);
  }

  bell() {
    const A = G.audio;
    if (!A || !A.ready) return;
    const t = A.ctx.currentTime, o = A.out();
    A.tone(o, t, 0.45, 'sine', 1175, 1175, 0.16);
    A.tone(o, t + 0.2, 0.7, 'sine', 932, 932, 0.15);
  }

  // pedestrians waiting in the shelters around the player (sitting on the shelter bench until their bus comes)
  updateWaiting(dt) {
    this.waitT -= dt;
    if (this.waitT > 0 || !G.peds) return;
    this.waitT = 1.3;
    const P = G.player.pos, hour = G.atmos ? G.atmos.hour : 12;
    const night = hour >= 22 || hour < 5.5;
    for (const sh of this.stopShelters) {
      const d = Math.hypot(sh.x - P.x, sh.z - P.z);
      if (sh.hold > 0) { sh.hold -= 1.3; continue; }
      if (d > 95) { if (sh.waiting && !sh.waiting.length) sh.want = undefined; continue; }
      sh.waiting = (sh.waiting || []).filter((p) => !p.removed && p.busWait === sh && p.state === 'sit');
      if (sh.want === undefined) sh.want = night ? (Math.random() < 0.35 ? 1 : 0) : randInt(0, 3);
      if (sh.waiting.length >= sh.want || d < 22 || Math.random() > 0.35) continue;
      if (d < 75 && G.traffic && G.traffic.inView(sh.x, 1, sh.z, 2)) continue;
      const seats = sh.seats.filter((s) => G.world.seats.free(s));
      if (!seats.length) continue;
      const s = seats[Math.floor(Math.random() * seats.length)];
      const p = G.peds.add(new Ped());
      p.pos.set(s.x, s.y, s.z);
      p.heading = s.h;
      const blk = blockAt(G.world.blocks, s.x, s.z);
      if (blk) p.setBlock(blk);
      p.state = 'sit'; p.seat = { x: s.x, z: s.z, h: s.h, spot: s }; p.faceH = s.h; p.timer = 1e9;
      s.taken = p;
      p.busWait = sh;
      p.human.s.sitW = 1;
      sh.waiting.push(p);
    }
  }

  update(dt) {
    const P = G.player.pos;
    let spawned = false;
    for (const b of this.buses) {
      if (b.v) {
        const v = b.v;
        if (v.removed || v.destroyed || v.sinking > 0 || v.driver === 'player' || !(v.ai instanceof BusDriver) || v.ai.lost) { this.lose(b); continue; }
        const mine = G.player.ride && G.player.ride.bus === b;
        const d = Math.hypot(v.x - P.x, v.z - P.z);
        if (!mine && (d > 450 || (d > FAR && !(G.traffic && G.traffic.inView(v.x, 2, v.z, 8))))) this.despawnBus(b);
      } else {
        if (b.cool > 0) b.cool -= dt;
        b.advance(dt);
        if (!spawned && b.cool <= 0) {
          const [x, z] = this.posOf(b);
          if (Math.hypot(x - P.x, z - P.z) < NEAR) spawned = this.spawnBus(b);
        }
      }
    }
    this.updateWaiting(dt);
    this.updatePanel(dt);
  }

  // the full map (hud.drawMap, in world units): each line's loop in its colour, the stops, and where the buses are
  drawMap(g, zoom) {
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    const shift = (L) => (L.id - 2.5) * 5;   // (side by side where two lines share a street)
    for (const svc of this.services) {
      if (svc.dir) continue;
      const L = svc.line, o = shift(L), c = L.corners;
      g.globalAlpha = 0.9; g.strokeStyle = L.color; g.lineWidth = 4.2 / zoom;
      g.beginPath();
      c.forEach(([i, j], n) => (n ? g.lineTo(i * CELL + o, j * CELL + o) : g.moveTo(i * CELL + o, j * CELL + o)));
      g.closePath(); g.stroke();
    }
    g.globalAlpha = 1;
    for (const sh of this.stopShelters) {
      g.fillStyle = '#f6ead2'; g.strokeStyle = sh.stops[0].svc.line.color; g.lineWidth = 2.2 / zoom;
      g.beginPath(); g.arc(sh.x, sh.z, 4.2 / zoom, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    for (const b of this.buses) {
      const [x, z] = b.v ? [b.v.x, b.v.z] : this.posOf(b), r = 5.6 / zoom;
      g.fillStyle = b.svc.line.color; g.strokeStyle = '#fff'; g.lineWidth = 1.4 / zoom;
      g.beginPath(); g.rect(x - r, z - r, 2 * r, 2 * r); g.fill(); g.stroke();
    }
    g.restore();
  }

  // ---------------- the panel ----------------
  // seconds until bus b reaches stop st (rough: the average pace and a short wait at each stop on the way)
  eta(b, st) {
    const svc = b.svc;
    let s = b.s, wait = b.wait;
    const ai = b.v && b.v.ai instanceof BusDriver ? b.v.ai : null;
    if (ai) { s = ai.progress(); wait = ai.dwell ? Math.max(0, ai.dwell.len - ai.dwell.t) : 0; if (ai.dwell && ai.dwell.st === st) return -1; }
    const dist = svc.ahead(s, st.s);
    let n = 0;
    for (const o of svc.stops) if (o !== st && svc.ahead(s, o.s) < dist) n++;
    return dist / V_AVG + n * 5 + wait;
  }
  static fmt(t) {
    if (t < 0) return '정차 중';
    if (t < 25) return '곧 도착';
    const m = Math.floor(t / 60), s = Math.round((t % 60) / 10) * 10;
    return m ? `${m}분${s ? ` ${s}초` : ''}` : `${s}초`;
  }
  static badge(line) { return `<span class="bp-no" style="background:${line.color}">${line.id}</span>`; }

  updatePanel(dt) {
    this.panelT -= dt;
    if (this.panelT > 0) return;
    this.panelT = 0.25;
    const P = G.player, R = P.ride;
    let html = '';
    if (R && R.bus && R.stage !== 'walk') {
      const b = R.bus, svc = b.svc, v = b.v;
      const ai = v && v.ai instanceof BusDriver ? v.ai : null;
      const s = ai ? ai.progress() : b.s;
      const D = ai && ai.dwell;
      const cur = D ? D.st : null;
      const next = cur || svc.nextStop(s);
      const list = next ? [next, ...svc.after(next, 2)] : [];
      html = `<div class="bp-head">${Buses.badge(svc.line)}${svc.line.name}</div>`;
      html += '<ol>' + list.map((st, i) => `<li class="${i ? '' : 'bp-next'}">${i === 0 ? (cur ? '지금 정류장 ▸ ' : '다음 ▸ ') : ''}${st.name}</li>`).join('') + '</ol>';
      const hint = R.stage !== 'ride' ? '' : D && D.open ? '<span class="kc">E</span> 내리기' : R.bell ? '🔔 벨을 눌렀어요 · 다음 정류장에서 내립니다' : '<span class="kc">E</span> 하차 벨 · <span class="kc">V</span> 시점';
      if (hint) html += `<div class="bp-hint">${hint}</div>`;
    } else if (!P.vehicle && !G.uiOpen) {
      let sh = null, bd = 7;
      for (const q of this.stopShelters) { const d = Math.hypot(q.x - P.pos.x, q.z - P.pos.z); if (d < bd) { bd = d; sh = q; } }
      if (sh) {
        html = `<div class="bp-head">🚏 ${sh.stops[0].name}</div>`;
        for (const st of sh.stops) {
          let t = Infinity;
          for (const b of this.buses) if (b.svc === st.svc) t = Math.min(t, this.eta(b, st));
          const nx = st.svc.after(st, 1)[0];
          html += `<div class="bp-row">${Buses.badge(st.svc.line)}<span>${st.svc.line.name}<br><span class="bp-stop">다음 ▸ ${nx ? nx.name : ''}</span></span><span class="bp-eta">${t === Infinity ? '—' : Buses.fmt(t)}</span></div>`;
        }
        html += '<div class="bp-hint">버스가 서면 문 앞에서 <span class="kc">E</span> 로 타요 · 요금 $' + FARE + '</div>';
      }
    }
    if (html !== this.panelKey) {
      this.panelKey = html;
      if (html) this.el.innerHTML = html;
      this.el.classList.toggle('show', !!html);
    }
  }
}
