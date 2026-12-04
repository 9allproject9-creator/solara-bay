// Grappling in a fist fight: grab someone by the collar (Q) and from the hold hit them (click: a knee in the body, a
// short uppercut with the free hand or a headbutt - and once a knee has folded them over, the head pulled down onto
// the next one), shove them off - or, with a wall or a car right behind them, slam them into it (Space) - or put them
// down (Q again; WASD picks how: ahead - a leg reaped from under them, onto their back; to a side - swung round and
// thrown; back - pulled past and face first into the ground). A grab goes straight through a raised guard - that's
// what it's for - but it can be slipped like a punch, and a punch landing while the hands are still going out stops
// it. Held, the victim fights the grip: a pedestrian tears free after a few seconds (sooner if tough), the player by
// mashing Space, and a grip torn off leaves the holder rocked and open.
// Either side can be the player or a pedestrian: the holder's update runs stepGrab; the one held follows the hold
// point with its own physics (walls and all) and plays the held pose. On a realistic body both pairs of hands are
// put on the other body by IK (the holder's on the collar, the held one's on the holder's forearms).
import * as THREE from 'three';
import { G } from '../core/state.js';
import { clamp, damp, dampAngle, smoothstep, wrapAngle } from '../core/math.js';

export const GRAB = {
  range: 1.45,                  // furthest apart (root to root) a grab can start: the reach steps in the rest
  gap: 0.6,                     // root to root while holding
  reach: 0.24, reachNpc: 0.34,  // the hands going out (s); a pedestrian's is slower, so the player can see it coming
  miss: 0.5,                    // a grab at nothing, or one that was slipped: the arms come back empty
  shove: 0.44, shoveHit: 0.13,
  slam: 0.5, slamHit: 0.2,      // driven back into a wall / a car right behind them (the hold is kept)
  throw: 0.7, throwRel: 0.42,   // to a side: swung round and let go
  trip: 0.62, tripRel: 0.3,     // ahead: a leg reaped from under them
  yank: 0.6, yankRel: 0.3,      // back: pulled past and down
  broken: 0.42,                 // the grip torn off: the holder rocks back
  tear: 0.4,                    // the held one tearing free
};
// the blows from the hold: how long each takes and when it lands (s)
export const STRIKE = {
  knee: { dur: 0.5, hit: 0.2 },
  punch: { dur: 0.42, hit: 0.15 },    // a short uppercut with the free hand, the other keeping the grip
  headbutt: { dur: 0.5, hit: 0.17 },
  kneeHead: { dur: 0.6, hit: 0.22 },  // folded over: the head pulled down onto a knee
};
// the holder's hands are on the collar through these
const HOLDING = new Set(['reach', 'hold', 'knee', 'punch', 'headbutt', 'kneeHead', 'shove', 'slam', 'throw', 'trip', 'yank']);
// what the one held plays while the holder does these
const VIC = { throw: 'held_throw', trip: 'held_trip', yank: 'held_yank', slam: 'held_slam', kneeHead: 'held_kneeHead', headbutt: 'held_headbutt' };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _hit = {};

// who can be grabbed: standing on their own feet, not in a car, a seat, a shop or a scripted moment
export function grabbable(t) {
  return !!t && !t.dead && !t.isDown && !t.getup && !t.vehicle && !t.removed && !t.hidden && !t.heldBy && !t.swimming
    && !t.keep && !t.isCop && (!t.isPlayer || t.state === 'foot') // (armed police / soldiers can't be grappled)
    && t.state !== 'sit' && t.state !== 'car' && t.state !== 'riding' && t.state !== 'jacked' && t.state !== 'clerk' && t.state !== 'patron';
}

// the hands go out (t: who for, or nobody - a grab at the air)
export function startGrab(a, t) {
  const dur = a.isPlayer ? GRAB.reach : GRAB.reachNpc;
  a.grab = { v: t || null, ph: 'reach', t: 0, dur, ht: 0, hits: 0, slams: 0, last: null, hit: false, sw: -1, h0: 0, dirH: 0 };
  const s = a.human.s;
  s.fightT = Math.max(s.fightT, 1.5); s.punch = -1; s.pp = null;
  if (G.audio) G.audio.whoosh(a.pos.x, a.pos.y + 1.3, a.pos.z);
  // the one it's meant for may read it and slip it (a guard is no use against a grab)
  if (t && t.onIncoming) t.onIncoming(a, dur, 'grab');
}

// two grappling with each other (reaching for, holding or held): the crowd's push-apart leaves them be
export function paired(a, b) {
  return (!!a.grab && a.grab.v === b) || (!!b.grab && b.grab.v === a) || a.heldBy === b || b.heldBy === a;
}

// held -> free (the holder's side is left to the caller)
export function release(v) {
  v.heldBy = null; v.held = null;
}
// the holder lets go / the grapple is over
export function endGrab(a) {
  const g = a.grab;
  if (g && g.v && g.v.heldBy === a) release(g.v);
  a.grab = null;
}

// the holder's side, every frame: the reach closes in and takes the grip (or misses), the move under way plays out
// and lands at its moment
export function stepGrab(a, dt) {
  const g = a.grab;
  if (!g) return;
  g.t += dt;
  if (a.dead || a.isDown || a.vehicle || a.removed) { endGrab(a); return; }
  const v = g.v;
  if (v && g.ph !== 'reach' && (v.dead || v.removed || v.vehicle || v.isDown || v.heldBy !== a
    || Math.hypot(v.pos.x - a.pos.x, v.pos.z - a.pos.z) > 2.5)) { // (pulled apart - a teleport, a car)
    if (v.heldBy === a) release(v);
    g.v = null;
    if (g.ph === 'hold' || STRIKE[g.ph] || g.ph === 'slam') { endGrab(a); return; }
  }
  const S = STRIKE[g.ph];
  if (S) {
    g.ht += dt;
    if (!g.hit && g.t >= S.hit) { g.hit = true; strikeLands(a, g.v, g.ph); }
    if (a.grab === g && g.t >= S.dur) { if (g.v) { g.ph = 'hold'; g.t = 0; } else endGrab(a); }
    return;
  }
  switch (g.ph) {
    case 'reach': {
      if (v && !v.dead && !v.isDown) {
        // step in so the hands arrive as the gap closes, squaring up to them on the way
        const dx = v.pos.x - a.pos.x, dz = v.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 1e-3;
        const left = Math.max(0.03, g.dur - g.t + dt);
        if (d > GRAB.gap + 0.02) { const s = Math.min(d - GRAB.gap, ((d - GRAB.gap) * dt) / left); a.moveSafe((dx / d) * s, (dz / d) * s); }
        a.heading = dampAngle(a.heading, Math.atan2(dx, dz), 22, dt);
      }
      if (g.t >= g.dur) {
        const ok = v && grabbable(v) && Math.hypot(v.pos.x - a.pos.x, v.pos.z - a.pos.z) < GRAB.gap + 0.45
          && !(v.evading && v.evading());
        if (ok) connect(a, v);
        else { g.ph = 'miss'; g.t = 0; g.v = null; }
      }
      break;
    }
    case 'miss': if (g.t >= GRAB.miss) endGrab(a); break;
    case 'broken': if (g.t >= GRAB.broken) endGrab(a); break;
    case 'hold': g.ht += dt; break;
    case 'shove':
      if (!g.hit && g.t >= GRAB.shoveHit) { g.hit = true; shoveLands(a, g.v); }
      if (g.t >= GRAB.shove) endGrab(a);
      break;
    case 'slam': {
      g.ht += dt;
      // the holder drives in behind them and the hold carries them back into it
      if (g.v && g.t <= GRAB.slamHit) {
        const want = g.slamD * smoothstep(0.04, GRAB.slamHit, g.t), step = want - g.slamGone;
        if (step > 1e-4) { a.moveSafe(Math.sin(a.heading) * step, Math.cos(a.heading) * step); g.slamGone = want; }
      }
      if (!g.hit && g.t >= GRAB.slamHit) { g.hit = true; slamLands(a, g.v, g.car, g.glass); }
      if (a.grab === g && g.t >= GRAB.slam) { if (g.v) { g.ph = 'hold'; g.t = 0; } else endGrab(a); }
      break;
    }
    case 'throw': case 'yank': {
      // the swing: the holder pivots and carries the one held round in front of them, faster and faster, lets go,
      // and the turn runs on a little after (a yank: a shorter turn, stepping back out of the way)
      const T = g.ph === 'throw' ? GRAB.throwRel : GRAB.yankRel;
      if (g.t < T) { const x = g.t / T; a.heading = g.h0 + g.sw * x * x * (1.6 - 0.6 * x); }
      else a.heading = g.h0 + g.sw * (1 + (g.ph === 'throw' ? 0.25 : 0.12) * (1 - Math.exp(-(g.t - T) / 0.07)));
      if (g.ph === 'yank' && g.t < T) { const k = (0.22 * dt) / T; a.moveSafe(-Math.sin(g.h0) * k, -Math.cos(g.h0) * k); }
      if (!g.hit && g.t >= T) { g.hit = true; (g.ph === 'throw' ? throwLands : yankLands)(a, g.v); }
      if (g.t >= (g.ph === 'throw' ? GRAB.throw : GRAB.yank)) endGrab(a);
      break;
    }
    case 'trip':
      if (!g.hit && g.t >= GRAB.tripRel) { g.hit = true; tripLands(a, g.v); }
      if (g.t >= GRAB.trip) endGrab(a);
      break;
  }
}

// the grip is taken: whatever the other one was doing stops (a punch on its way, the guard, a slip)
function connect(a, v) {
  const g = a.grab;
  if (v.grab) endGrab(v); // (they were reaching for us too: whoever got there first)
  g.ph = 'hold'; g.t = 0; g.ht = 0;
  v.heldBy = a;
  const tough = !!(v.tough || v.isThug);
  // how long a pedestrian fights it before tearing free (a fighter sooner than someone caught off guard)
  const max = v.isPlayer ? 99 : (v.state === 'fight' ? (tough ? 1.7 : 2.5) : 3.2) * (0.85 + Math.random() * 0.3);
  // (the player tears free by mashing: harder out of a tough guy's grip)
  v.held = { t: 0, max, esc: 0, need: v.isPlayer ? ((a.tough || a.isThug) ? 6 : 4) : (tough ? 4 : 3) };
  v.hitAt = null; v.blockT = 0; v.dodgeK = null; v.blocking = false; v.dodge = null; v.meleeQ = null; v.counterT = 0; v.tearT = undefined;
  if (v.human) { const s = v.human.s; s.punch = -1; s.pp = null; s.dodgeKind = null; s.fightT = Math.max(s.fightT, 1); v.human.hitReact(0, 0.3); }
  if (G.audio) {
    G.audio.impact(0.18, v.pos.x, v.pos.y + 1.4, v.pos.z, 'body');
    if (G.audio.vocal) G.audio.vocal('effort', a.human.gender === 'f', a.pos.x, a.pos.y + 1.6, a.pos.z);
  }
  if (a.isPlayer) {
    // an assault: the one grabbed decides to fight or run (and their friends), the police take note
    if (v.onPunched && !v.isCop && !v.isThug && !v.storyId) v.onPunched(a);
    else if (v.onShot) v.onShot(a);
    if (G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
    if (a.defTips) a.defTips.grab = (a.defTips.grab || 0) + 1;
  }
}

// which blow a click throws: folded over by a knee, the head comes down onto the next one (a pedestrian doesn't
// always see it); otherwise a knee first - it's what folds them - then anything but the last one thrown
function pickStrike(a, v) {
  const g = a.grab;
  if (g.last === 'knee' && v.human && v.human.s.gutP > (a.isPlayer ? 0.15 : 0.22) && (a.isPlayer || Math.random() < 0.5)) return 'kneeHead';
  if (!g.last || g.last === 'kneeHead') return 'knee';
  const W = { knee: 0.45, punch: 0.35, headbutt: 0.2 };
  const opts = Object.keys(W).filter((k) => k !== g.last);
  let r = Math.random() * opts.reduce((s, k) => s + W[k], 0);
  for (const k of opts) { r -= W[k]; if (r <= 0) return k; }
  return opts[0];
}
// from the hold (only from a settled hold: one thing at a time)
export function grabStrike(a, kind) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  const k = STRIKE[kind] ? kind : pickStrike(a, g.v);
  g.ph = k; g.t = 0; g.hit = false; g.last = k;
  if (G.audio && G.audio.vocal && Math.random() < 0.5) G.audio.vocal('effort', a.human.gender === 'f', a.pos.x, a.pos.y + 1.6, a.pos.z);
  return true;
}
// a wall or a car right behind them (the way the holder faces) within reach of a slam: { t, car, obj } or null (obj:
// the wall's collider - a shop window's says glass)
function wallBehind(a, v) {
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading), p = v.pos, R = 1.5;
  let t = 9, car = null, obj = null;
  for (const hy of [1.2, 0.6]) if (G.world.statics.raycast(p.x, p.y + hy, p.z, fx, 0, fz, R, _hit) && _hit.t < t) { t = _hit.t; obj = _hit.obj; }
  for (const c of G.vehicles || []) {
    if (c.destroyed || c.removed || !c.halfL || Math.abs(c.x - p.x) > 7 || Math.abs(c.z - p.z) > 7) continue;
    const cx = Math.sin(c.heading), cz = Math.cos(c.heading);
    for (let s = 0.05; s < Math.min(t, R); s += 0.08) {
      const dx = p.x + fx * s - c.x, dz = p.z + fz * s - c.z;
      if (Math.abs(dx * cz - dz * cx) < c.halfW && Math.abs(dx * cx + dz * cz) < c.halfL) { t = s; car = c; obj = null; break; }
    }
  }
  return t <= R ? { t, car, obj } : null;
}
// (for the prompt: Space would slam them, not shove them)
export function canSlam(a) { return !!(a.grab && a.grab.ph === 'hold' && a.grab.v && wallBehind(a, a.grab.v)); }
export function grabShove(a) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  const w = wallBehind(a, g.v);
  g.t = 0; g.hit = false;
  if (w) { g.ph = 'slam'; g.slamD = Math.max(0, w.t - (g.v.radius || 0.3) - 0.03); g.slamGone = 0; g.car = w.car; g.glass = !!(w.obj && w.obj.glass); }
  else g.ph = 'shove';
  return true;
}
// put them down, the way dirH points (world heading; null: whatever there's room for): ahead of the holder - a leg
// reaped from under them; to a side - swung round the shorter way and let go when the swing has them going that
// way (~45 deg past the line to them: a swing of the angle asked less ~45 deg, at least ~35, at most ~110); behind -
// pulled past the holder's side and down on their face
export function grabThrow(a, dirH) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  let kind, s, ad = Math.PI / 2;
  if (dirH === null || dirH === undefined) ({ kind, s } = pickThrow(a));
  else {
    const d = wrapAngle(dirH - a.heading);
    ad = Math.abs(d); s = d > 0 ? 1 : -1;
    kind = ad < 0.9 ? 'trip' : ad > 2.3 ? 'yank' : 'throw';
  }
  g.ph = kind; g.t = 0; g.hit = false; g.h0 = a.heading;
  a.lastThrow = kind;
  if (kind === 'throw') { g.sw = s * clamp(ad - Math.PI / 4, 0.6, 1.9); g.dirH = g.h0 + g.sw + s * Math.PI / 4; }
  else if (kind === 'yank') { g.sw = s * 1.15; g.dirH = g.h0 + Math.PI - s * 0.3; }
  else { g.sw = 0; g.dirH = g.h0; }
  if (G.audio && G.audio.vocal) G.audio.vocal('effort', a.human.gender === 'f', a.pos.x, a.pos.y + 1.6, a.pos.z);
  return true;
}
// no way given: something there's room for (the pavement ahead of them, either side, behind the holder), not the
// one this holder used last time if another fits
function pickThrow(a) {
  const h = a.heading, p = a.pos, v = a.grab.v;
  const room = (ang, o) => (G.world.statics.raycast(o.x, o.y + 1, o.z, Math.sin(ang), 0, Math.cos(ang), 3, _hit) ? _hit.t : 3);
  const L = room(h + 1.9, p), R = room(h - 1.9, p), bL = room(h + Math.PI - 0.3, p), bR = room(h + Math.PI + 0.3, p);
  const opts = [];
  if (room(h, v.pos) > 2.2) opts.push({ kind: 'trip', s: 1 });
  if (Math.max(L, R) > 1.8) opts.push({ kind: 'throw', s: L >= R ? 1 : -1 });
  if (Math.max(bL, bR) > 2.4) opts.push({ kind: 'yank', s: bL >= bR ? 1 : -1 });
  if (!opts.length) return { kind: 'throw', s: L >= R ? 1 : -1 };
  const fresh = opts.filter((o) => o.kind !== a.lastThrow), pool = fresh.length ? fresh : opts;
  return pool[Math.floor(Math.random() * pool.length)];
}

// a blow from the hold lands: a knee winds them and folds them over it, the uppercut and the headbutt snap the head
// back, a knee into the face of someone folded over puts them down; so does one blow too many (the fourth, or any
// once they're hurt) for a pedestrian
function strikeLands(a, v, kind) {
  if (!v || v.heldBy !== a) return;
  const g = a.grab, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const dmg = (a.isPlayer ? { knee: 15, punch: 11, headbutt: 13, kneeHead: 22 } : { knee: 8, punch: 6, headbutt: 7, kneeHead: 12 })[kind];
  v.damage(dmg * (a.isPlayer && G.cheats.superJump ? 3 : 1), a, fx, fz);
  if (v.human) {
    if (kind === 'knee') { v.human.gutHit(1); v.human.hitReact(0, 0.12); } // (the fold is the reaction, not the head)
    else v.human.hitReact(0, kind === 'punch' ? 1.0 : 1.45);
  }
  g.hits++;
  if (v.held) v.held.max += kind === 'headbutt' ? 0.6 : 0.45; // (the fight goes out of the struggle for a moment)
  G.hitStop = kind === 'kneeHead' ? 0.09 : 0.06;
  if (G.audio) {
    G.audio.punch(v.pos.x, v.pos.z);
    if (G.audio.vocal && !v.isPlayer) G.audio.vocal('pain', v.human.gender === 'f', v.pos.x, v.pos.y + 1.4, v.pos.z);
  }
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(kind === 'kneeHead' ? 0.2 : 0.13);
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
  if (v.dead) return;
  if (kind === 'kneeHead' || (!v.isPlayer && (v.health < 30 || g.hits >= 4))) {
    release(v); g.v = null;
    if (kind === 'kneeHead') v.knock(fx * 1.8, 1.3, fz * 1.8, 0, a, { kind: 'hit' }); // (snapped up and over backwards)
    else v.knock(fx * 1.5, 0.8, fz * 1.5, 0, a, { kind: 'ko' });
    if (!v.isPlayer) {
      v.downT = Math.max(v.downT, 4 + Math.random() * 2);
      if (v.scene && v.scene.onKO) v.scene.onKO(v, a);
    }
  }
}

// both hands drive them off: a stumble back across the pavement, or flat on their back
function shoveLands(a, v) {
  if (!v || v.heldBy !== a) return;
  release(v); a.grab.v = null;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  if (G.audio) G.audio.impact(0.3, v.pos.x, v.pos.y + 1.2, v.pos.z, 'body');
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(0.1);
  const hurt = v.health / (v.maxHealth || 100);
  if (Math.random() < (v.isPlayer ? 0.25 : hurt < 0.5 ? 0.6 : 0.35)) v.knock(fx * 3.6, 1.3, fz * 3.6, 0, a, { kind: 'hit' });
  else {
    v.vel.x = fx * 6; v.vel.z = fz * 6;
    if (v.isPlayer) v.stunT = 0.55; else v.staggerT = 0.7;
    if (v.human) v.human.hitReact(0, 0.9);
  }
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
}

// slammed back into the wall / the car: the back and the head hit it, the grip stays on (another blow or a second
// slam to follow); the second slam, or one when they're hurt, and they go down at its foot. What they hit answers:
// a car rocks on its springs (a small dent; a parked one's alarm goes off), a shop window cracks round the spot
function slamLands(a, v, car, glass) {
  if (!v || v.heldBy !== a) return;
  const g = a.grab, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const back = (v.radius || 0.3) + 0.02, hx = v.pos.x + fx * back, hz = v.pos.z + fz * back;
  if (car && car.struck) car.struck(hx, hz, 1);
  else if (glass && G.fx && G.fx.crack) {
    // (the pane sits a little inside the window's collider: the crack goes on the glass, where the back met it)
    const r = G.world.statics.raycast(v.pos.x, v.pos.y + 1.15, v.pos.z, fx, 0, fz, 1.2, _hit);
    if (r) { G.fx.crack(_hit.x + fx * 0.12, _hit.y, _hit.z + fz * 0.12, -fx, -fz, 1.05 + Math.random() * 0.25); if (G.audio) G.audio.impact(0.7, _hit.x, _hit.y, _hit.z, 'glass'); }
  }
  v.damage((a.isPlayer ? 16 : 9) * (a.isPlayer && G.cheats.superJump ? 3 : 1), a, fx, fz);
  if (v.human) v.human.hitReact(0, 1.15);
  g.hits++; g.slams++;
  if (v.held) v.held.max += 0.6;
  G.hitStop = 0.08;
  if (G.audio) {
    G.audio.impact(car ? 0.4 : 0.45, v.pos.x, v.pos.y + 1.1, v.pos.z, car ? 'car' : 'body');
    if (G.audio.vocal && !v.isPlayer) G.audio.vocal('pain', v.human.gender === 'f', v.pos.x, v.pos.y + 1.4, v.pos.z);
  }
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(0.18);
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
  if (!v.dead && (g.slams >= 2 || (!v.isPlayer && (v.health < 30 || g.hits >= 4)))) {
    // (they crumple forward off it - not back into it - turning away along it, and the holder steps back)
    release(v); g.v = null;
    v.knock(-fx * 0.7, 0, -fz * 0.7, 0, a, { kind: 'ko', lie: -1, spin: (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 0.8) });
    a.vel.x = -fx * 2.4; a.vel.z = -fz * 2.4;
    if (a.isPlayer) a.stunT = Math.max(a.stunT || 0, 0.2); else a.staggerT = Math.max(a.staggerT || 0, 0.25);
    if (!v.isPlayer) {
      v.downT = Math.max(v.downT, 4 + Math.random() * 2);
      if (v.scene && v.scene.onKO) v.scene.onKO(v, a);
    }
  }
}

// let go at the end of the swing: they fly off the way it was aimed, turning, and come down hard
function throwLands(a, v) {
  if (!v || v.heldBy !== a) return;
  release(v); a.grab.v = null;
  const g = a.grab, dx = Math.sin(g.dirH), dz = Math.cos(g.dirH);
  v.knock(dx * 4.6, 2.4, dz * 4.6, a.isPlayer ? 10 : 6, a, { kind: 'air', spin: Math.sign(g.sw) * (2.5 + Math.random() * 1.5) });
  if (!v.isPlayer) v.downT = Math.max(v.downT, 3.2 + Math.random() * 1.5);
  landed(a, v, 0.12);
}
// the leg is gone: they go straight over backwards, fast, onto the pavement at the holder's feet
function tripLands(a, v) {
  if (!v || v.heldBy !== a) return;
  release(v); a.grab.v = null;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  v.knock(fx * 2.2, 1.5, fz * 2.2, a.isPlayer ? 10 : 6, a, { kind: 'hit' });
  if (v.fall) v.fall.v = Math.max(v.fall.v, 4.2 + Math.random());
  if (!v.isPlayer) v.downT = Math.max(v.downT, 3.4 + Math.random() * 1.5);
  landed(a, v, 0.1);
}
// pulled past: they stumble on the way they were yanked and go down on their face
function yankLands(a, v) {
  if (!v || v.heldBy !== a) return;
  release(v); a.grab.v = null;
  const g = a.grab, dx = Math.sin(g.dirH), dz = Math.cos(g.dirH);
  // (face down, turning on the way down to the way they're going)
  v.knock(dx * 3.4, 0.5, dz * 3.4, a.isPlayer ? 8 : 5, a, { kind: 'hit', lie: -1, spin: wrapAngle(g.dirH - v.heading) * 1.8 });
  if (v.fall) v.fall.v = Math.max(v.fall.v, 2.8);
  if (!v.isPlayer) v.downT = Math.max(v.downT, 3.2 + Math.random() * 1.5);
  landed(a, v, 0.1);
}
function landed(a, v, shake) {
  if (G.audio) G.audio.whoosh(v.pos.x, v.pos.y + 1.2, v.pos.z);
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(shake);
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
}

// the held one's side, every frame: keep to the hold point in front of the holder (returns the velocity that gets
// there this frame, for the held one's own physics), face them, and - a pedestrian - tear free in time
export function stepHeld(v, dt) {
  const a = v.heldBy, h = v.held;
  if (!a || !h || a.dead || a.isDown || a.removed || !a.grab || a.grab.v !== v) { release(v); return [0, 0]; }
  h.t += dt;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  let gap = GRAB.gap * ((a.human.scale || 1) + (v.human.scale || 1)) / 2;
  // (folded over and pulled down onto a knee: the feet stay back, so the head comes down in front of the knee)
  if (a.grab.ph === 'kneeHead') gap += 0.25 * smoothstep(0, 0.14, a.grab.t);
  const k = 1 / Math.max(dt, 1 / 240);
  let dvx = (a.pos.x + fx * gap - v.pos.x) * k, dvz = (a.pos.z + fz * gap - v.pos.z) * k;
  const sp = Math.hypot(dvx, dvz);
  if (sp > 9) { dvx *= 9 / sp; dvz *= 9 / sp; }
  v.heading = dampAngle(v.heading, Math.atan2(a.pos.x - v.pos.x, a.pos.z - v.pos.z), 25, dt);
  v.human.s.fightT = Math.max(v.human.s.fightT, 0.5);
  if (!v.isPlayer && h.t >= h.max && a.grab.ph === 'hold') tearFree(v);
  return [dvx, dvz];
}

// the held one tears the grip off: both come apart - the holder rocked back a step, open for a moment
export function tearFree(v) {
  const a = v.heldBy;
  if (!a) return;
  release(v);
  v.tearT = 0;
  const g = a.grab;
  if (g) { g.ph = 'broken'; g.t = 0; g.v = null; }
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  a.vel.x = -fx * 3; a.vel.z = -fz * 3;
  if (a.isPlayer) a.stunT = 0.35; else a.staggerT = 0.4;
  v.moveSafe(fx * 0.1, fz * 0.1);
  if (G.audio) {
    G.audio.impact(0.14, v.pos.x, v.pos.y + 1.4, v.pos.z, 'body');
    if (G.audio.vocal) G.audio.vocal('effort', v.human.gender === 'f', v.pos.x, v.pos.y + 1.6, v.pos.z);
  }
  if (v.isPlayer) { if (v.openCounter) v.openCounter(a, 'cross'); }
  else v.punchCd = Math.min(v.punchCd || 0, 0.25 + Math.random() * 0.2);
}

// a pedestrian holding the player: two or three blows (one of them a slam if there's a wall or a car right behind
// the player; a knee may be followed straight into the face), a beat, then the player is put down (or shoved off)
export function npcHoldAI(a) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return;
  if (!g.plan) { g.plan = (a.tough || a.isThug) ? [0.4, 1.0, 1.6] : [0.5, 1.2, 1.9]; g.blows = Math.random() < 0.5 ? 2 : 3; }
  const n = g.hits, P = g.plan;
  // right after a knee has folded them over, now and then the head comes straight down onto the next one
  if (g.last === 'knee' && g.kh !== n) {
    g.kh = n;
    if (Math.random() < 0.3 && g.v.human && g.v.human.s.gutP > 0.15) { grabStrike(a, 'kneeHead'); return; }
  }
  if (n < g.blows && g.ht >= P[Math.min(n, P.length - 1)]) {
    if (!g.slams && Math.random() < 0.6 && wallBehind(a, g.v)) grabShove(a); // (that's a slam: the hold stays)
    else grabStrike(a);
  } else if (n >= g.blows && g.ht >= P[P.length - 1] + 0.35) {
    if (Math.random() < 0.75) grabThrow(a, null);
    else grabShove(a);
  }
}

// what the humanoid needs to pose this frame (undefined: not grappling)
export function grabAnim(c) {
  const g = c.grab;
  if (g) return { role: 'att', ph: g.ph, t: g.ph === 'reach' ? g.t * (GRAB.reach / g.dur) : g.t, sw: g.sw };
  const a = c.heldBy;
  if (a && c.held) { const ag = a.grab; return { role: 'vic', ph: (ag && VIC[ag.ph]) || 'held', t: ag ? ag.t : 0, sw: ag ? ag.sw : -1, str: c.held.t }; }
  if (c.tearT !== undefined && c.tearT < GRAB.tear) return { role: 'vic', ph: 'tear', t: c.tearT, str: 0 };
  return undefined;
}

// where the hands go on the other body (world points for the realistic body's arm IK) and how firmly; eased in
// and out so the hands neither snap on nor drop off. wL / wR: one hand let go for a moment (the held one's left,
// which was on the forearm that throws the uppercut)
export function gripTargets(c, dt) {
  const T = c.gripT || (c.gripT = { L: new THREE.Vector3(), R: new THREE.Vector3(), w: 0, wL: 1, wR: 1 });
  let want = 0, wL = 1, wR = 1;
  const g = c.grab;
  const free = (t) => 1 - smoothstep(0, 0.05, t) * (1 - smoothstep(0.26, 0.4, t));
  if (g && g.v && HOLDING.has(g.ph)) {
    const v = g.v;
    want = g.ph === 'reach' ? smoothstep(0.05, 0.8, g.t / g.dur) : 1;
    // the other one's collar: below the neck, at the front of the chest, either side of it (facing each other,
    // my left hand takes their right lapel)
    const vh = v.heading, fx = Math.sin(vh), fz = Math.cos(vh), lx = Math.cos(vh), lz = -Math.sin(vh);
    v.human.jointWorld('neck', _a);
    const sc = v.human.scale || 1;
    T.L.set(_a.x + (fx * 0.07 - lx * 0.085) * sc, _a.y - 0.1 * sc, _a.z + (fz * 0.07 - lz * 0.085) * sc);
    T.R.set(_a.x + (fx * 0.07 + lx * 0.085) * sc, _a.y - 0.1 * sc, _a.z + (fz * 0.07 + lz * 0.085) * sc);
    // the uppercut: the free fist drops to load in front of the belly, drives up to the chin (held where the chin
    // was when it landed - the head snaps away from it) and goes back to the collar
    if (g.ph === 'punch') {
      const t = g.t, hit = STRIKE.punch.hit, h = c.heading, cs = c.human.scale || 1;
      if (t <= hit || !T.chin) {
        v.human.jointWorld('head', _b);
        (T.chin || (T.chin = new THREE.Vector3())).set(_b.x + fx * 0.085 * sc, _b.y - 0.02 * sc, _b.z + fz * 0.085 * sc);
      }
      c.human.jointWorld('chest', _c);
      _c.x += (Math.sin(h) * 0.2 - Math.cos(h) * 0.12) * cs; _c.y -= 0.16 * cs; _c.z += (Math.cos(h) * 0.2 + Math.sin(h) * 0.12) * cs;
      if (t < 0.07) T.R.lerp(_c, smoothstep(0, 0.07, t));
      else if (t < hit) { const x = (t - 0.07) / (hit - 0.07); T.R.copy(_c.lerp(T.chin, x * x)); }
      else if (t < 0.24) T.R.copy(T.chin);
      else T.R.copy(_c.copy(T.chin).lerp(T.R, smoothstep(0.24, 0.4, t)));
    }
  } else if (c.heldBy && c.held) {
    const a = c.heldBy;
    // hands clamped on the forearms holding them (a third of the way up from the wrist), let go to clutch the
    // belly when a knee folds them over
    want = smoothstep(0, 0.15, c.held.t) * (1 - clamp(c.human.s.gutP * 1.3, 0, 0.85));
    if (a.grab && a.grab.ph === 'punch') wL = free(a.grab.t);
    if (a.grab && (a.grab.ph === 'trip' || a.grab.ph === 'yank')) want *= 1 - smoothstep(0.1, 0.24, a.grab.t); // (off balance: the hands come off)
    if (a.grab && a.grab.ph === 'kneeHead') want *= 1 - smoothstep(0.02, 0.12, a.grab.t); // (pulled over: they let go)
    a.human.jointWorld('wristR', _a); a.human.jointWorld('elbowR', _b);
    T.L.copy(_a).lerp(_b, 0.32); T.L.y += 0.035 * (a.human.scale || 1);
    a.human.jointWorld('wristL', _a); a.human.jointWorld('elbowL', _b);
    T.R.copy(_a).lerp(_b, 0.32); T.R.y += 0.035 * (a.human.scale || 1);
  }
  // (the reach is quick: the hands go with it, not easing in behind it - they'd still be low as they land)
  T.w = damp(T.w, want, want > T.w ? (g && g.ph === 'reach' ? 60 : 16) : 22, dt);
  T.wL = damp(T.wL, wL, 40, dt); T.wR = damp(T.wR, wR, 40, dt);
  c.human.grip = T.w > 0.01 ? T : null;
}
