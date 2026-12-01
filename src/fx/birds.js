// Birds: gulls wheeling over the beaches and the promenade, and pigeons on the plazas and in the parks that peck
// about until someone walks up, a car comes close or a shot goes off, then burst up and away together. Daytime only.
// One instanced mesh per kind (a body and two wings); the wings flap in the vertex shader from a per-bird phase /
// flap amount, so the CPU only moves the birds.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { BT, groundHeight, PROM } from '../world/layout.js';
import { clamp, lerp, rand } from '../core/math.js';

// body along +z (head forward), wings out along x; aWing = 0 body, +-1 wing (tip at |x| = span)
function birdGeo(span, len, body) {
  const pos = [], wing = [], col = [];
  const tri = (a, b, c, w, k) => { for (const v of [a, b, c]) { pos.push(...v); wing.push(w); col.push(k, k, k); } };
  const L = len, B = body;
  // body: a thin diamond in two planes
  tri([0, 0, L * 0.6], [B, 0, 0], [0, 0, -L * 0.5], 0, 0.9); tri([0, 0, L * 0.6], [0, 0, -L * 0.5], [-B, 0, 0], 0, 0.9);
  tri([0, 0, L * 0.6], [0, B * 0.8, 0], [0, 0, -L * 0.5], 0, 1.0); tri([0, 0, L * 0.6], [0, 0, -L * 0.5], [0, -B * 0.8, 0], 0, 0.8);
  // tail
  tri([0, 0, -L * 0.35], [L * 0.12, 0, -L * 0.62], [-L * 0.12, 0, -L * 0.62], 0, 0.85);
  // wings (inner + outer panel, the tip swept back)
  for (const s of [1, -1]) {
    tri([0, 0, L * 0.18], [s * span * 0.5, 0, L * 0.1], [0, 0, -L * 0.12], s * 0.5, 1.0);
    tri([s * span * 0.5, 0, L * 0.1], [s * span, 0, -L * 0.12], [s * span * 0.45, 0, -L * 0.1], s, 0.92);
    tri([0, 0, -L * 0.12], [s * span * 0.5, 0, L * 0.1], [s * span * 0.45, 0, -L * 0.1], s * 0.5, 0.95);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function birdMat(color, key) {
  const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  return atmoMat(m, key, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute vec2 aFlap;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          // aFlap.x phase, aFlap.y flap amount (0 = wings folded against the body)
          float w = abs(aWing);
          float beat = sin(uTime * 15.0 + aFlap.x) * aFlap.y;
          float fold = 1.0 - smoothstep(0.0, 0.25, aFlap.y);
          transformed.y += beat * abs(position.x) * 0.9 * step(0.01, w);
          transformed.x *= mix(1.0, 0.18, fold * step(0.01, w));
          transformed.y += fold * w * 0.04;
        }`);
  });
}

class Flock {
  constructor(n, geo, mat, scene) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.flap = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    this.flap.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFlap', this.flap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.count = 0;
    scene.add(this.mesh);
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

export class Birds {
  constructor(scene, blocks, statics) {
    this.gullF = new Flock(36, birdGeo(1.25, 0.6, 0.08), birdMat(0xf2f0ea, 'gull'), scene);
    this.pigF = new Flock(96, birdGeo(0.3, 0.3, 0.06), birdMat(0x7d828c, 'pigeon'), scene);
    // gulls: circling groups anchored along the beaches
    this.gulls = [];
    for (let i = 0; i < 36; i++) {
      const side = i % 4, t = rand(-650, 650), off = PROM + rand(10, 70);
      const ax = side === 0 ? off : side === 1 ? -off : t, az = side === 2 ? off : side === 3 ? -off : t;
      this.gulls.push({ ax, az, r: rand(8, 26), w: rand(0.25, 0.5) * (Math.random() < 0.5 ? -1 : 1), a: rand(0, 6.28), h: rand(7, 24), ph: rand(0, 6.28), glide: rand(0, 6.28) });
    }
    // pigeon spots: open ground in the parks and on the pavements (a spot must be clear of every collider)
    this.spots = [];
    const free = (x, z, r) => {
      for (const o of statics.query(x - r - 1, z - r - 1, x + r + 1, z + r + 1)) {
        const hit = o.kind === 'cyl' ? Math.hypot(o.x - x, o.z - z) < o.r + r
          : x + r > o.minX && x - r < o.maxX && z + r > o.minZ && z - r < o.maxZ;
        if (hit) return false;
      }
      return true;
    };
    let rr = 1;
    const rnd = () => { rr = (rr * 16807) % 2147483647; return rr / 2147483647; };
    for (const b of blocks) {
      if (b.type === BT.PARK || b.type === BT.PLAZA) {
        for (let k = 0; k < 4; k++) for (let tries = 0; tries < 14; tries++) {
          const x = b.cx + (rnd() - 0.5) * 60, z = b.cz + (rnd() - 0.5) * 60;
          if (free(x, z, 2.2)) { this.spots.push({ x, z, birds: null, away: 0 }); break; }
        }
      } else if (b.type === BT.BUILD && rnd() < 0.45) {
        // one spot on the pavement on a random side of the block
        for (let tries = 0; tries < 6; tries++) {
          const side = Math.floor(rnd() * 4), a = (rnd() - 0.5) * 50, off = 39.6 * (side & 1 ? -1 : 1);
          const x = b.cx + (side < 2 ? a : off), z = b.cz + (side < 2 ? off : a);
          if (free(x, z, 1.2)) { this.spots.push({ x, z, birds: null, away: 0, small: true }); break; }
        }
      }
    }
    this.pigs = [];
  }

  // something loud / close at x, z: pigeons within r take off
  scare(x, z, r = 30) {
    for (const s of this.spots) if (s.birds && !s.fled && Math.hypot(s.x - x, s.z - z) < r) this.flee(s, x, z);
  }
  flee(s, x, z) {
    s.fled = true;
    for (const b of s.birds) {
      const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz) || 1;
      const a = Math.atan2(dx / d + rand(-0.6, 0.6), dz / d + rand(-0.6, 0.6));
      b.vx = Math.sin(a) * rand(4, 7); b.vz = Math.cos(a) * rand(4, 7); b.vy = rand(3.5, 6);
      b.fly = true; b.delay = rand(0, 0.25);
    }
  }

  update(dt, cam) {
    const day = G.atmos ? 1 - G.atmos.night : 1;
    const on = day > 0.4;
    const t = G.time;
    // ---- gulls ----
    let n = 0;
    const gf = this.gullF;
    if (on) for (const g of this.gulls) {
      if (Math.abs(g.ax - cam.x) > 330 || Math.abs(g.az - cam.z) > 330) {
        // out of sight: if we're near a shore, the gull moves to a stretch of it near us (over the sand or water)
        const ex = PROM - Math.abs(cam.x), ez = PROM - Math.abs(cam.z);
        if (Math.min(ex, ez) > 260) continue;
        const off = PROM + rand(0, 45), along = rand(-160, 160);
        if (ex < ez) { g.ax = Math.sign(cam.x) * off; g.az = clamp(cam.z + along, -780, 780); } else { g.az = Math.sign(cam.z) * off; g.ax = clamp(cam.x + along, -780, 780); }
        continue;
      }
      g.a += g.w * dt;
      g.glide += dt * 0.4;
      const x = g.ax + Math.cos(g.a) * g.r, z = g.az + Math.sin(g.a) * g.r;
      const y = g.h + Math.sin(t * 0.5 + g.ph) * 1.5;
      const head = Math.atan2(-Math.sin(g.a) * Math.sign(g.w), Math.cos(g.a) * Math.sign(g.w));
      _e.set(0, head, -Math.sign(g.w) * 0.35);
      _q.setFromEuler(_e);
      _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
      gf.mesh.setMatrixAt(n, _m);
      // mostly gliding, a few lazy beats now and then
      const beats = Math.sin(g.glide * 1.7 + g.ph) > 0.55 ? 0.6 : 0.06;
      gf.flap.setXY(n, g.ph, beats);
      n++;
    }
    gf.mesh.count = n; gf.mesh.instanceMatrix.needsUpdate = true; gf.flap.needsUpdate = true;

    // ---- pigeons ----
    const P = G.player, px = P.vehicle ? P.vehicle.x : P.pos.x, pz = P.vehicle ? P.vehicle.z : P.pos.z;
    const pf = this.pigF;
    let m = 0;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - px, s.z - pz);
      // a flock lands on a free spot near the player (out of view if close) and leaves once you're gone
      if (!s.birds) {
        if (!on || d > 90 || d < 25 || (s.away -= dt) > 0) continue;
        if (m + 10 > pf.mesh.instanceMatrix.count) continue;
        const k = s.small ? 3 + Math.floor(Math.random() * 4) : 5 + Math.floor(Math.random() * 6);
        s.birds = []; s.fled = false;
        for (let i = 0; i < k; i++) {
          const sp = s.small ? 1.0 : 2.5, x = s.x + rand(-sp, sp), z = s.z + rand(-sp, sp);
          s.birds.push({ x, z, y: groundHeight(x, z), h: rand(0, 6.28), peck: rand(0, 6.28), hop: 0, vx: 0, vy: 0, vz: 0, fly: false, delay: 0, ph: rand(0, 6.28) });
        }
      }
      if (d > 120 || !on) { s.birds = null; continue; }
      if (!s.fled) {
        // the player walking up, running near, or a car coming close
        const speed = P.vehicle ? Math.abs(P.vehicle.speed) : Math.hypot(P.vel ? P.vel.x : 0, P.vel ? P.vel.z : 0);
        const reach = P.vehicle ? 10 + speed * 0.3 : speed > 4 ? 9 : 4.5;
        if (d < reach) this.flee(s, px, pz);
        else for (const v of G.vehicles) { if (Math.abs(v.speed) > 4 && Math.hypot(v.x - s.x, v.z - s.z) < 7) { this.flee(s, v.x, v.z); break; } }
      }
      let alive = 0;
      for (const b of s.birds) {
        if (b.fly) {
          if ((b.delay -= dt) <= 0) {
            b.vy = Math.max(b.vy - 1.2 * dt, 1.2);
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            b.vx *= 1 + dt * 0.25; b.vz *= 1 + dt * 0.25;
            b.h = Math.atan2(b.vx, b.vz);
          }
          if (b.y > 45) continue;
        } else {
          // walk a step, peck, turn
          b.hop -= dt;
          if (b.hop < 0) { b.hop = rand(0.6, 2.4); b.h += rand(-1.2, 1.2); }
          if (b.hop > 0.3 && b.hop < 0.55) { b.x += Math.sin(b.h) * 0.35 * dt; b.z += Math.cos(b.h) * 0.35 * dt; }
          b.peck += dt * 5;
        }
        if (m >= pf.mesh.instanceMatrix.count) break;
        const pitch = b.fly ? -0.25 : Math.max(0, Math.sin(b.peck)) * 0.5;
        _e.set(pitch, b.h, 0); _q.setFromEuler(_e);
        _m.compose(_p.set(b.x, b.y + (b.fly ? 0 : 0.09), b.z), _q, _s.set(1, 1, 1));
        pf.mesh.setMatrixAt(m, _m);
        pf.flap.setXY(m, b.ph, b.fly && b.delay <= 0 ? 1.0 : 0);
        m++; alive++;
      }
      // all gone over the rooftops: the spot rests a while before another flock lands
      if (s.fled && alive === 0) { s.birds = null; s.away = rand(40, 90); }
    }
    pf.mesh.count = m; pf.mesh.instanceMatrix.needsUpdate = true; pf.flap.needsUpdate = true;
  }
}
