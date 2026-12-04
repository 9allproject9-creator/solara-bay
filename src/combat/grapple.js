// Grappling in a fist fight: grab someone by the collar (Q) and from the hold drive knees into the body (click),
// shove them off (Space) or swing them round and throw them down (Q again; WASD picks the way). A grab goes
// straight through a raised guard - that's what it's for - but it can be slipped like a punch, and a punch landing
// while the hands are still going out stops it. Held, the victim fights the grip: a pedestrian tears free after a
// few seconds (sooner if tough), the player by mashing Space, and a grip torn off leaves the holder rocked and open.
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
  knee: 0.5, kneeHit: 0.2,
  shove: 0.44, shoveHit: 0.13,
  throw: 0.7, throwRel: 0.42,
  broken: 0.42,                 // the grip torn off: the holder rocks back
  tear: 0.4,                    // the held one tearing free
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

// who can be grabbed: standing on their own feet, not in a car, a seat, a shop or a scripted moment
export function grabbable(t) {
  return !!t && !t.dead && !t.isDown && !t.getup && !t.vehicle && !t.removed && !t.hidden && !t.heldBy && !t.swimming
    && !t.keep && !t.isCop && (!t.isPlayer || t.state === 'foot') // (armed police / soldiers can't be grappled)
    && t.state !== 'sit' && t.state !== 'car' && t.state !== 'riding' && t.state !== 'jacked' && t.state !== 'clerk' && t.state !== 'patron';
}

// the hands go out (t: who for, or nobody - a grab at the air)
export function startGrab(a, t) {
  const dur = a.isPlayer ? GRAB.reach : GRAB.reachNpc;
  a.grab = { v: t || null, ph: 'reach', t: 0, dur, ht: 0, knees: 0, hit: false, sw: -1, h0: 0, dirH: 0 };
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

// the holder's side, every frame: the reach closes in and takes the grip (or misses), the knee / shove / throw
// under way plays out and lands at its moment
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
    if (g.ph === 'hold' || g.ph === 'knee') { endGrab(a); return; }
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
    case 'knee':
      g.ht += dt;
      if (!g.hit && g.t >= GRAB.kneeHit) { g.hit = true; kneeLands(a, g.v); }
      if (a.grab === g && g.t >= GRAB.knee) { if (g.v) { g.ph = 'hold'; g.t = 0; } else endGrab(a); }
      break;
    case 'shove':
      if (!g.hit && g.t >= GRAB.shoveHit) { g.hit = true; shoveLands(a, g.v); }
      if (g.t >= GRAB.shove) endGrab(a);
      break;
    case 'throw': {
      // the swing: the holder pivots and carries the one held round in front of them, faster and faster, lets go,
      // and the turn runs on a little after
      const T = GRAB.throwRel;
      if (g.t < T) { const x = g.t / T; a.heading = g.h0 + g.sw * x * x * (1.6 - 0.6 * x); }
      else a.heading = g.h0 + g.sw * (1 + 0.25 * (1 - Math.exp(-(g.t - T) / 0.07)));
      if (!g.hit && g.t >= T) { g.hit = true; throwLands(a, g.v); }
      if (g.t >= GRAB.throw) endGrab(a);
      break;
    }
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

// from the hold (only from a settled hold: one thing at a time)
export function grabKnee(a) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  g.ph = 'knee'; g.t = 0; g.hit = false;
  if (G.audio && G.audio.vocal && Math.random() < 0.5) G.audio.vocal('effort', a.human.gender === 'f', a.pos.x, a.pos.y + 1.6, a.pos.z);
  return true;
}
export function grabShove(a) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  g.ph = 'shove'; g.t = 0; g.hit = false;
  return true;
}
// dirH: the way to throw them (world heading). They're swung round the shorter way towards it and let go when the
// swing has them going that way - out of the turn and along it at once, so ~45 deg past the line to them: a swing
// of the angle asked less ~45 deg (at least ~35, at most ~110). Straight ahead can't be thrown by swinging: that
// goes out to the right
export function grabThrow(a, dirH) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return false;
  const d = wrapAngle(dirH - a.heading), s = d > 0.25 ? 1 : -1;
  g.ph = 'throw'; g.t = 0; g.hit = false;
  g.h0 = a.heading;
  g.sw = s * clamp(Math.abs(d) - Math.PI / 4, 0.6, 1.9);
  g.dirH = g.h0 + g.sw + s * Math.PI / 4;
  if (G.audio && G.audio.vocal) G.audio.vocal('effort', a.human.gender === 'f', a.pos.x, a.pos.y + 1.6, a.pos.z);
  return true;
}

// a knee driven into the body: winded, they fold over it; a third (or one too many when hurt) and the legs go
function kneeLands(a, v) {
  if (!v || v.heldBy !== a) return;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  v.damage(a.isPlayer ? 15 * (G.cheats.superJump ? 3 : 1) : 8, a, fx, fz);
  if (v.human) {
    v.human.gutHit(1);
    v.human.hitReact(0, 0.12); // (the fold is the reaction, not the head snapping back)
  }
  a.grab.knees++;
  if (v.held) v.held.max += 0.45; // (the fight goes out of the struggle for a moment)
  G.hitStop = 0.06;
  if (G.audio) {
    G.audio.punch(v.pos.x, v.pos.z);
    if (G.audio.vocal && !v.isPlayer) G.audio.vocal('pain', v.human.gender === 'f', v.pos.x, v.pos.y + 1.4, v.pos.z);
  }
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(0.13);
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
  if (!v.dead && !v.isPlayer && (v.health < 30 || a.grab.knees >= 3)) {
    release(v); a.grab.v = null;
    v.knock(fx * 1.5, 0.8, fz * 1.5, 0, a, { kind: 'ko' });
    v.downT = Math.max(v.downT, 4 + Math.random() * 2);
    if (v.scene && v.scene.onKO) v.scene.onKO(v, a);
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

// let go at the end of the swing: they fly off the way it was aimed, turning, and come down hard
function throwLands(a, v) {
  if (!v || v.heldBy !== a) return;
  release(v); a.grab.v = null;
  const g = a.grab, dx = Math.sin(g.dirH), dz = Math.cos(g.dirH);
  v.knock(dx * 4.6, 2.4, dz * 4.6, a.isPlayer ? 10 : 6, a, { kind: 'air', spin: Math.sign(g.sw) * (2.5 + Math.random() * 1.5) });
  if (!v.isPlayer) v.downT = Math.max(v.downT, 3.2 + Math.random() * 1.5);
  if (G.audio) G.audio.whoosh(v.pos.x, v.pos.y + 1.2, v.pos.z);
  if (G.cam && (a.isPlayer || v.isPlayer)) G.cam.shake(0.12);
  if (a.isPlayer && G.police) G.police.crime(v.isCop ? 'hitcop' : 'assault', v.pos.x, v.pos.z);
}

// the held one's side, every frame: keep to the hold point in front of the holder (returns the velocity that gets
// there this frame, for the held one's own physics), face them, and - a pedestrian - tear free in time
export function stepHeld(v, dt) {
  const a = v.heldBy, h = v.held;
  if (!a || !h || a.dead || a.isDown || a.removed || !a.grab || a.grab.v !== v) { release(v); return [0, 0]; }
  h.t += dt;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const gap = GRAB.gap * ((a.human.scale || 1) + (v.human.scale || 1)) / 2;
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

// a pedestrian holding the player: a knee, another, then they throw (or shove) the player off
export function npcHoldAI(a) {
  const g = a.grab;
  if (!g || g.ph !== 'hold' || !g.v) return;
  const plan = g.plan || (g.plan = (a.tough || a.isThug) ? [0.42, 1.05, 1.75] : [0.5, 1.3, 2.15]);
  if (g.knees < 2 && g.ht >= plan[g.knees]) grabKnee(a);
  else if (g.knees >= 2 && g.ht >= plan[2]) {
    if (Math.random() < 0.6) grabThrow(a, a.heading + (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2);
    else grabShove(a);
  }
}

// what the humanoid needs to pose this frame (undefined: not grappling)
export function grabAnim(c) {
  const g = c.grab;
  if (g) return { role: 'att', ph: g.ph, t: g.ph === 'reach' ? g.t * (GRAB.reach / g.dur) : g.t, sw: g.sw };
  const a = c.heldBy;
  if (a && c.held) { const ag = a.grab; return { role: 'vic', ph: ag && ag.ph === 'throw' ? 'held_throw' : 'held', t: ag ? ag.t : 0, sw: ag ? ag.sw : -1, str: c.held.t }; }
  if (c.tearT !== undefined && c.tearT < GRAB.tear) return { role: 'vic', ph: 'tear', t: c.tearT, str: 0 };
  return undefined;
}

// where the hands go on the other body (world points for the realistic body's arm IK) and how firmly; eased in
// and out so the hands neither snap on nor drop off
export function gripTargets(c, dt) {
  const T = c.gripT || (c.gripT = { L: new THREE.Vector3(), R: new THREE.Vector3(), w: 0 });
  let want = 0;
  const g = c.grab;
  if (g && g.v && (g.ph === 'reach' || g.ph === 'hold' || g.ph === 'knee' || g.ph === 'throw' || g.ph === 'shove')) {
    const v = g.v;
    want = g.ph === 'reach' ? smoothstep(0.05, 0.8, g.t / g.dur) : 1;
    // the other one's collar: below the neck, at the front of the chest, either side of it (facing each other,
    // my left hand takes their right lapel)
    const vh = v.heading, fx = Math.sin(vh), fz = Math.cos(vh), lx = Math.cos(vh), lz = -Math.sin(vh);
    v.human.jointWorld('neck', _a);
    const sc = v.human.scale || 1;
    T.L.set(_a.x + (fx * 0.07 - lx * 0.085) * sc, _a.y - 0.1 * sc, _a.z + (fz * 0.07 - lz * 0.085) * sc);
    T.R.set(_a.x + (fx * 0.07 + lx * 0.085) * sc, _a.y - 0.1 * sc, _a.z + (fz * 0.07 + lz * 0.085) * sc);
  } else if (c.heldBy && c.held) {
    const a = c.heldBy;
    // hands clamped on the forearms holding them (a third of the way up from the wrist), let go to clutch the
    // belly when a knee folds them over
    want = smoothstep(0, 0.15, c.held.t) * (1 - clamp(c.human.s.gutP * 1.3, 0, 0.85));
    a.human.jointWorld('wristR', _a); a.human.jointWorld('elbowR', _b);
    T.L.copy(_a).lerp(_b, 0.32); T.L.y += 0.035 * (a.human.scale || 1);
    a.human.jointWorld('wristL', _a); a.human.jointWorld('elbowL', _b);
    T.R.copy(_a).lerp(_b, 0.32); T.R.y += 0.035 * (a.human.scale || 1);
  }
  // (the reach is quick: the hands go with it, not easing in behind it - they'd still be low as they land)
  T.w = damp(T.w, want, want > T.w ? (g && g.ph === 'reach' ? 60 : 16) : 22, dt);
  c.human.grip = T.w > 0.01 ? T : null;
}
