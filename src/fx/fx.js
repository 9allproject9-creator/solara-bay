// Effects: GPU-billboarded particle systems (additive fire/sparks, lit smoke/dust/water), decals
// (bullet holes, scorch marks), tracers, skid marks, character blob shadows and flash lights.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { ATMO, GLSL_FOG_FN, atmoMat } from '../engine/shaderlib.js';
import { makeParticleAtlas, makeDecalTexture, makeBlobTexture, makeBloodTexture, makeCrackTexture } from '../world/textures.js';
import { groundHeight } from '../world/layout.js';
import { rand } from '../core/math.js';

const PVERT = /* glsl */`
attribute vec3 iPos;
attribute vec4 iCol;
attribute vec4 iMisc; // size, rotation, frame, stretch
varying vec2 vUv;
varying vec4 vCol;
varying vec3 vWP;
void main(){
  vec2 c = position.xy;
  c.y *= iMisc.w;
  float cs = cos(iMisc.y), sn = sin(iMisc.y);
  vec2 rc = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * iMisc.x;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + right * rc.x + up * rc.y;
  float fr = iMisc.z;
  vUv = (position.xy + 0.5) * 0.5 + vec2(mod(fr, 2.0) * 0.5, (1.0 - floor(fr / 2.0)) * 0.5);
  vCol = iCol;
  vWP = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const PFRAG = (additive) => /* glsl */`
uniform sampler2D uTex;
uniform vec3 uLight;
varying vec2 vUv;
varying vec4 vCol;
varying vec3 vWP;
${GLSL_FOG_FN}
void main(){
  vec4 t = texture2D(uTex, vUv);
  float a = t.a * vCol.a;
  if (a < 0.004) discard;
  float f = fogFactorAt(vWP);
  ${additive
    ? 'gl_FragColor = vec4(vCol.rgb * (1.0 - f), a);'
    : 'gl_FragColor = vec4(mix(vCol.rgb * uLight, fogColorAt(vWP), f), a);'}
}`;

class Particles {
  constructor(scene, cap, additive, tex) {
    this.cap = cap;
    this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aMisc = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iMisc', this.aMisc);
    g.instanceCount = 0;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTex: { value: tex }, uLight: { value: new THREE.Color(1, 1, 1) } }]);
    uniforms.uTex.value = tex;
    const m = new THREE.ShaderMaterial({
      uniforms, vertexShader: PVERT, fragmentShader: PFRAG(additive), fog: true,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; };
    this.mat = m;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 11 : 10;
    scene.add(this.mesh);
    this.geo = g;
    // particle state (struct of arrays)
    const F = (k) => new Float32Array(cap * k);
    this.p = F(3); this.v = F(3); this.life = F(1); this.max = F(1); this.s0 = F(1); this.s1 = F(1);
    this.rot = F(1); this.rv = F(1); this.c = F(3); this.a0 = F(1); this.a1 = F(1); this.drag = F(1); this.grav = F(1); this.fr = F(1); this.str = F(1);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a0, a1, drag, grav, frame, stretch = 1) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = 0; this.max[i] = life; this.s0[i] = s0; this.s1[i] = s1;
    this.rot[i] = Math.random() * 6.28; this.rv[i] = (Math.random() - 0.5) * 1.5;
    this.c[i * 3] = r; this.c[i * 3 + 1] = g; this.c[i * 3 + 2] = b;
    this.a0[i] = a0; this.a1[i] = a1; this.drag[i] = drag; this.grav[i] = grav; this.fr[i] = frame; this.str[i] = stretch;
  }
  copy(d, s) {
    const C = (arr, k) => { for (let j = 0; j < k; j++) arr[d * k + j] = arr[s * k + j]; };
    C(this.p, 3); C(this.v, 3); C(this.c, 3);
    for (const arr of [this.life, this.max, this.s0, this.s1, this.rot, this.rv, this.a0, this.a1, this.drag, this.grav, this.fr, this.str]) arr[d] = arr[s];
  }
  update(dt, camera) {
    const P = this.aPos.array, Cc = this.aCol.array, M = this.aMisc.array;
    const cam = camera;
    const rX = cam.matrixWorld.elements[0], rY = cam.matrixWorld.elements[1], rZ = cam.matrixWorld.elements[2];
    const uX = cam.matrixWorld.elements[4], uY = cam.matrixWorld.elements[5], uZ = cam.matrixWorld.elements[6];
    let i = 0;
    while (i < this.n) {
      this.life[i] += dt;
      const t = this.life[i] / this.max[i];
      if (t >= 1) { this.n--; if (i !== this.n) this.copy(i, this.n); continue; }
      const dg = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dg; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dg - this.grav[i] * dt; this.v[i * 3 + 2] *= dg;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.grav[i] > 1 && this.p[i * 3 + 1] < 0.05) { this.p[i * 3 + 1] = 0.05; this.v[i * 3 + 1] *= -0.35; this.v[i * 3] *= 0.6; this.v[i * 3 + 2] *= 0.6; }
      this.rot[i] += this.rv[i] * dt;
      P[i * 3] = this.p[i * 3]; P[i * 3 + 1] = this.p[i * 3 + 1]; P[i * 3 + 2] = this.p[i * 3 + 2];
      const ease = 1 - (1 - t) * (1 - t);
      const a = this.a0[i] + (this.a1[i] - this.a0[i]) * t;
      Cc[i * 4] = this.c[i * 3]; Cc[i * 4 + 1] = this.c[i * 3 + 1]; Cc[i * 4 + 2] = this.c[i * 3 + 2]; Cc[i * 4 + 3] = a * Math.min(1, this.life[i] * 12);
      let rot = this.rot[i];
      if (this.str[i] > 1.01) {
        const vx = this.v[i * 3], vy = this.v[i * 3 + 1], vz = this.v[i * 3 + 2];
        rot = Math.atan2(vx * uX + vy * uY + vz * uZ, vx * rX + vy * rY + vz * rZ) - Math.PI / 2;
      }
      M[i * 4] = this.s0[i] + (this.s1[i] - this.s0[i]) * ease; M[i * 4 + 1] = rot; M[i * 4 + 2] = this.fr[i]; M[i * 4 + 3] = this.str[i];
      i++;
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aMisc.needsUpdate = true;
    this.aPos.updateRanges = []; this.aCol.updateRanges = []; this.aMisc.updateRanges = [];
    if (this.n) { this.aPos.addUpdateRange(0, this.n * 3); this.aCol.addUpdateRange(0, this.n * 4); this.aMisc.addUpdateRange(0, this.n * 4); }
  }
}

class Ring {
  constructor(scene, geo, mat, cap) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, z);
    this.cap = cap; this.i = 0;
    scene.add(this.mesh);
  }
  put(m) { this.mesh.setMatrixAt(this.i, m); this.mesh.instanceMatrix.needsUpdate = true; const k = this.i; this.i = (this.i + 1) % this.cap; return k; }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _n = new THREE.Vector3();

export class FX {
  constructor(scene) {
    this.scene = scene;
    const tex = makeParticleAtlas();
    this.addP = new Particles(scene, 2600, true, tex);
    this.alphaP = new Particles(scene, 2600, false, tex);
    this.mult = 1;
    // decals
    const dt = makeDecalTexture();
    const holeGeo = new THREE.PlaneGeometry(1, 1);
    const uv = holeGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5);
    const scorchGeo = new THREE.PlaneGeometry(1, 1);
    const uv2 = scorchGeo.attributes.uv;
    for (let i = 0; i < uv2.count; i++) uv2.setX(i, 0.5 + uv2.getX(i) * 0.5);
    const dm = () => atmoMat(new THREE.MeshBasicMaterial({ map: dt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, color: 0x000000 }));
    this.holes = new Ring(scene, holeGeo, dm(), 160);
    this.scorch = new Ring(scene, scorchGeo, dm(), 30);
    this.holes.mesh.renderOrder = 4; this.scorch.mesh.renderOrder = 4;
    // cracked glass where a body was slammed into a window (lit, so it only catches what light there is)
    this.cracks = new Ring(scene, new THREE.PlaneGeometry(1, 1), atmoMat(new THREE.MeshStandardMaterial({ map: makeCrackTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, color: 0xffffff, emissive: 0x9fb4c4, emissiveIntensity: 0.06, roughness: 0.25, metalness: 0 }), 'crack'), 16);
    this.cracks.mesh.renderOrder = 7;
    // tracers (crossed quads along +Z, length 1)
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1, -0.5, 0, 1,
      0, -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1,
    ], 3));
    tg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    this.tracers = new Ring(scene, tg, new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.2, 1.6), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 48);
    this.tracerLife = new Float32Array(48);
    // skid marks
    this.skids = new Ring(scene, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), atmoMat(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })), 1800);
    this.skids.mesh.renderOrder = 3;
    this.skidLast = new Map();
    // character blob shadows
    this.cblob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), atmoMat(new THREE.MeshBasicMaterial({ map: makeBlobTexture(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2 })), 200);
    this.cblob.count = 0; this.cblob.frustumCulled = false; this.cblob.renderOrder = 2;
    this.cblobN = 0;
    scene.add(this.cblob);
    // blood decals (4 atlas variants), lit + glossy
    const bt = makeBloodTexture();
    const bmat = atmoMat(new THREE.MeshStandardMaterial({ map: bt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, color: new THREE.Color(0.32, 0.005, 0.008), roughness: 0.22, metalness: 0.05 }), 'blood');
    this.bloodRings = [0, 1, 2, 3].map((k) => {
      const g = new THREE.PlaneGeometry(1, 1);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (k % 2) * 0.5 + uv.getX(i) * 0.5, (1 - Math.floor(k / 2)) * 0.5 + uv.getY(i) * 0.5);
      const r = new Ring(scene, g, bmat, k === 1 ? 40 : 90);
      r.mesh.renderOrder = 4;
      return r;
    });
    this.pools = [];
    // flash lights
    this.flashes = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffaa55, 0, 40, 1.8); scene.add(l); return { l, t: 0, dur: 1, i0: 0 }; });
    this.fi = 0;
    // spent cases (instanced unit cylinders, scaled per case): brass, or red shotgun hulls
    this.shellMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), atmoMat(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.75, roughness: 0.32 })), SHELL_CAP);
    this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shellMesh.setColorAt(0, SHELL_KIND.rifle.c);
    this.shellMesh.count = 0; this.shellMesh.frustumCulled = false;
    scene.add(this.shellMesh);
    this.shells = [];
  }

  // a spent case flicked out of an ejection port: tumbles, bounces (rings on the first hit), lies a while, goes
  shell(x, y, z, vx, vy, vz, kind = 'rifle') {
    if (this.shells.length >= SHELL_CAP) this.shells.shift();
    _e2.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3);
    this.shells.push({
      p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(vx, vy, vz), q: new THREE.Quaternion().setFromEuler(_e2),
      ax: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(14, 30), t: 0, S: SHELL_KIND[kind] || SHELL_KIND.rifle, hits: 0, rest: false,
    });
  }

  setQuality(q) { this.mult = q.particles; }

  // ---------- emitters ----------
  smoke(x, y, z, shade = 0.3, size = 1) {
    const s = shade;
    this.alphaP.emit(x, y, z, rand(-0.4, 0.4), rand(1.2, 2.4), rand(-0.4, 0.4), rand(2.2, 3.6), 0.8 * size, 3.6 * size, s, s, s * 1.05, 0.55, 0, 0.35, -0.25, 0);
  }
  fire(x, y, z, size = 1) {
    this.addP.emit(x, y, z, rand(-0.3, 0.3), rand(1.5, 3.2), rand(-0.3, 0.3), rand(0.35, 0.7), 0.9 * size, 0.2 * size, 4.2, 1.9, 0.5, 0.9, 0, 0.5, -1, 1);
  }
  sparks(x, y, z, n = 12) {
    n = Math.floor(n * this.mult);
    for (let i = 0; i < n; i++) {
      this.addP.emit(x, y, z, rand(-6, 6), rand(1, 7), rand(-6, 6), rand(0.25, 0.7), 0.09, 0.05, 6, 3.6, 1.2, 1, 0.2, 0.4, 14, 2, 4);
    }
  }
  tireSmoke(x, y, z) {
    this.alphaP.emit(x, y, z, rand(-0.5, 0.5), rand(0.4, 1.0), rand(-0.5, 0.5), rand(1.2, 2.2), 0.8, 3.2, 0.75, 0.75, 0.75, 0.35, 0, 0.8, -0.1, 0);
  }
  spray(x, y, z, vx, vz) {
    this.alphaP.emit(x, y, z, vx + rand(-0.6, 0.6), rand(0.5, 1.3), vz + rand(-0.6, 0.6), rand(0.5, 0.9), 0.5, 2.0, 0.8, 0.84, 0.88, 0.22, 0, 1.6, 0.6, 0);
  }
  dust(x, y, z) {
    this.alphaP.emit(x, y, z, rand(-1, 1), rand(0.5, 1.5), rand(-1, 1), rand(1, 1.8), 0.7, 2.6, 0.75, 0.64, 0.48, 0.45, 0, 0.9, 0.3, 0);
  }
  splash(x, y, z, size = 1) {
    const n = Math.floor(30 * size * this.mult);
    for (let i = 0; i < n; i++) this.alphaP.emit(x + rand(-1, 1) * size, y + 0.1, z + rand(-1, 1) * size, rand(-3, 3), rand(3, 8) * Math.sqrt(size), rand(-3, 3), rand(0.6, 1.2), 0.35 * size, 0.9 * size, 0.85, 0.92, 0.98, 0.8, 0, 0.4, 12, 0);
  }
  waterJet(x, y, z, dt) {
    if (Math.random() > dt * 60 * this.mult) return;
    this.alphaP.emit(x + rand(-0.1, 0.1), y, z + rand(-0.1, 0.1), rand(-0.8, 0.8), rand(8, 11), rand(-0.8, 0.8), rand(0.9, 1.4), 0.25, 0.9, 0.82, 0.9, 1.0, 0.75, 0, 0.2, 12, 0);
  }
  muzzle(x, y, z, dx, dy, dz, big = false) {
    const s = big ? 1.6 : 1;
    this.addP.emit(x, y, z, dx * 2, dy * 2, dz * 2, 0.06, 0.55 * s, 0.25 * s, 8, 5, 1.8, 1, 0, 0, 0, 1);
    this.addP.emit(x + dx * 0.15, y + dy * 0.15, z + dz * 0.15, dx * 6, dy * 6, dz * 6, 0.05, 0.3 * s, 0.1, 8, 4.5, 1.6, 1, 0, 0, 0, 1);
    this.alphaP.emit(x, y, z, dx * 1.5 + rand(-0.2, 0.2), dy * 1.5 + 0.4, dz * 1.5 + rand(-0.2, 0.2), 0.7, 0.15, 0.8 * s, 0.6, 0.6, 0.6, 0.25, 0, 1.5, -0.2, 0);
    this.flash(x, y, z, 0xffb060, 25 * s, 0.06);
  }
  impact(x, y, z, nx, ny, nz, kind) {
    if (kind === 'flesh') {
      for (let i = 0; i < 4; i++) this.alphaP.emit(x, y, z, nx * 1.5 + rand(-1, 1), ny * 1.5 + rand(0, 1.5), nz * 1.5 + rand(-1, 1), 0.35, 0.12, 0.3, 0.32, 0.03, 0.03, 0.7, 0, 1, 6, 0);
      return;
    }
    if (kind === 'metal' || kind === 'car') {
      for (let i = 0; i < 8 * this.mult; i++) this.addP.emit(x, y, z, nx * 4 + rand(-3, 3), ny * 4 + rand(0, 3), nz * 4 + rand(-3, 3), rand(0.15, 0.4), 0.07, 0.04, 6, 4, 1.4, 1, 0.3, 0.3, 12, 2, 3.5);
    } else {
      for (let i = 0; i < 3; i++) this.addP.emit(x, y, z, nx * 3 + rand(-2, 2), ny * 3 + rand(0, 2), nz * 3 + rand(-2, 2), rand(0.1, 0.25), 0.06, 0.04, 5, 3.5, 1.5, 1, 0.3, 0.3, 12, 2, 3);
    }
    for (let i = 0; i < 3; i++) this.alphaP.emit(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, nx * 1.2 + rand(-0.5, 0.5), ny * 1.2 + rand(0, 0.6), nz * 1.2 + rand(-0.5, 0.5), rand(0.5, 0.9), 0.15, 0.7, 0.55, 0.52, 0.48, 0.55, 0, 1.6, 0.4, 0);
    if (kind !== 'car') this.decal(x, y, z, nx, ny, nz, 0.14 + Math.random() * 0.06, false);
  }
  tracer(x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.5) return;
    _v.set(dx / L, dy / L, dz / L);
    _q.setFromUnitVectors(_z, _v);
    // short streak somewhere along the path
    const st = Math.random() * 0.4, len = Math.min(L * (1 - st), 6 + Math.random() * 10);
    _m.compose(_n.set(x0 + dx * st, y0 + dy * st, z0 + dz * st), _q, _s.set(0.025, 0.025, len));
    const k = this.tracers.put(_m);
    this.tracerLife[k] = 0.05;
  }
  decal(x, y, z, nx, ny, nz, size, scorch) {
    _n.set(nx, ny, nz).normalize();
    _q.setFromUnitVectors(_z, _n);
    const r = new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.28);
    _q.multiply(r);
    _m.compose(_v.set(x + _n.x * 0.02, y + _n.y * 0.02, z + _n.z * 0.02), _q, _s.set(size, size, size));
    (scorch ? this.scorch : this.holes).put(_m);
  }
  // cracks in a pane of glass at (x, y, z) facing (nx, nz)
  crack(x, y, z, nx, nz, size = 1) {
    _n.set(nx, 0, nz).normalize();
    _q.setFromUnitVectors(_z, _n);
    _q.multiply(new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.28));
    _m.compose(_v.set(x + _n.x * 0.012, y, z + _n.z * 0.012), _q, _s.set(size, size, size));
    this.cracks.put(_m);
  }
  skid(v, lx, x, z, heading, slip) {
    const key = v.id * 2 + (lx > 0 ? 1 : 0);
    const last = this.skidLast.get(key);
    if (!last) { this.skidLast.set(key, { x, z }); return; }
    const dx = x - last.x, dz = z - last.z;
    const L = Math.hypot(dx, dz);
    if (L < 0.35) return;
    if (L > 4) { last.x = x; last.z = z; return; }
    _q.setFromAxisAngle(_v.set(0, 1, 0), Math.atan2(dx, dz));
    _m.compose(_n.set((x + last.x) / 2, groundHeight(x, z) + 0.025, (z + last.z) / 2), _q, _s.set(0.24, 1, L + 0.05));
    this.skids.put(_m);
    last.x = x; last.z = z;
  }
  skidBreak(v) { this.skidLast.delete(v.id * 2); this.skidLast.delete(v.id * 2 + 1); }
  flash(x, y, z, color, intensity, dur) {
    const f = this.flashes[this.fi];
    this.fi = (this.fi + 1) % this.flashes.length;
    f.l.color.setHex(color); f.l.position.set(x, y, z); f.t = 0; f.dur = dur; f.i0 = intensity; f.l.intensity = intensity;
  }
  explosion(x, y, z, size = 1) {
    const m = this.mult;
    this.flash(x, y + 1, z, 0xff9a40, 900 * size, 0.7);
    for (let i = 0; i < 2; i++) this.addP.emit(x, y + 0.5, z, 0, 1, 0, 0.2, 3.5 * size, 10 * size, 5, 3.6, 1.8, 1, 0, 0, 0, 1);
    for (let i = 0; i < 30 * m; i++) {
      const a = Math.random() * 6.28, sp = rand(2, 9) * size;
      this.addP.emit(x + rand(-1, 1), y + rand(0, 1.5), z + rand(-1, 1), Math.cos(a) * sp, rand(2, 8) * size, Math.sin(a) * sp, rand(0.5, 1.1), rand(1.5, 2.5) * size, rand(4, 7) * size, 5, 2.2, 0.7, 1, 0, 2.2, -1.5, 1);
    }
    for (let i = 0; i < 26 * m; i++) {
      const a = Math.random() * 6.28, sp = rand(1, 5) * size;
      const s = rand(0.06, 0.14);
      this.alphaP.emit(x + rand(-1.5, 1.5), y + rand(0, 2), z + rand(-1.5, 1.5), Math.cos(a) * sp, rand(1.5, 4.5), Math.sin(a) * sp, rand(3.5, 6.5), rand(2, 3.5) * size, rand(9, 15) * size, s, s, s, 0.75, 0, 0.9, -0.35, 0);
    }
    for (let i = 0; i < 40 * m; i++) {
      this.addP.emit(x, y + 0.5, z, rand(-16, 16), rand(4, 18), rand(-16, 16), rand(0.7, 1.6), 0.14, 0.08, 7, 3.5, 1, 1, 0.4, 0.15, 16, 2, 5);
    }
    this.decal(x, groundHeight(x, z) + 0.01, z, 0, 1, 0, 6 * size, true);
  }

  bloodDecal(k, x, y, z, nx, ny, nz, size) {
    _n.set(nx, ny, nz).normalize();
    _q.setFromUnitVectors(_z, _n);
    const r = new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.28);
    _q.multiply(r);
    _m.compose(_v.set(x + _n.x * 0.025, y + _n.y * 0.025, z + _n.z * 0.025), _q, _s.set(size, size, size));
    return this.bloodRings[k].put(_m);
  }
  blood(x, y, z, dx, dy, dz, amount = 1) {
    if (!G.settings.blood) {
      for (let i = 0; i < 3; i++) this.alphaP.emit(x, y, z, dx + rand(-0.5, 0.5), rand(0, 0.8), dz + rand(-0.5, 0.5), 0.5, 0.12, 0.5, 0.55, 0.52, 0.5, 0.5, 0, 1.5, 0.2, 0);
      return;
    }
    const n = Math.round((6 + Math.random() * 4) * amount);
    for (let i = 0; i < n; i++) this.alphaP.emit(x, y, z, dx * rand(1, 4.5) + rand(-1.2, 1.2), dy * 2 + rand(-0.3, 2.2), dz * rand(1, 4.5) + rand(-1.2, 1.2), rand(0.35, 0.7), rand(0.04, 0.08), rand(0.08, 0.16), 0.42, 0.012, 0.012, 0.95, 0.7, 0.4, 9.8, 0);
    this.alphaP.emit(x, y, z, dx * 1.3, dy + 0.3, dz * 1.3, 0.4, 0.18, 0.75 * amount, 0.36, 0.01, 0.01, 0.55, 0, 2.2, 0, 0);
    const h = {};
    const L = Math.hypot(dx, dy, dz) || 1;
    if (G.world.statics.raycast(x, y, z, dx / L, dy / L, dz / L, 3.2, h)) this.bloodDecal(Math.random() < 0.5 ? 2 : 0, h.x, h.y, h.z, h.nx, h.ny, h.nz, rand(0.5, 1.0) * amount);
    const gx = x + dx * rand(0.3, 1.2), gz = z + dz * rand(0.3, 1.2);
    this.bloodDecal(Math.random() < 0.5 ? 3 : 0, gx, groundHeight(gx, gz), gz, 0, 1, 0, rand(0.35, 0.8) * amount);
  }
  bloodPool(x, z, size = 2) {
    if (!G.settings.blood) return;
    const y = groundHeight(x, z);
    const k = this.bloodDecal(1, x, y, z, 0, 1, 0, 0.01);
    this.pools.push({ k, x, y, z, s: 0, max: size, t: 0, rot: Math.random() * 6.28 });
  }

  charBlob(x, y, z, s = 0.9) {
    if (this.cblobN >= 200) return;
    _q.identity();
    _m.compose(_v.set(x, y + 0.03, z), _q, _s.set(s, 1, s));
    this.cblob.setMatrixAt(this.cblobN++, _m);
  }

  update(dt, camera) {
    // smoke lighting follows the sky
    const a = G.atmos;
    if (a) {
      const L = this.alphaP.mat.uniforms.uLight.value;
      L.copy(a.hemi.color).multiplyScalar(a.hemi.intensity * 0.9);
      L.r += a.sun.color.r * a.sun.intensity * 0.18; L.g += a.sun.color.g * a.sun.intensity * 0.18; L.b += a.sun.color.b * a.sun.intensity * 0.18;
      L.r += ATMO.uLampI.value * 0.25; L.g += ATMO.uLampI.value * 0.18; L.b += ATMO.uLampI.value * 0.1;
    }
    this.addP.update(dt, camera);
    this.alphaP.update(dt, camera);
    // tracers fade
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.tracerLife.length; i++) {
      if (this.tracerLife[i] > 0) {
        this.tracerLife[i] -= dt;
        if (this.tracerLife[i] <= 0) { this.tracers.mesh.setMatrixAt(i, zero); this.tracers.mesh.instanceMatrix.needsUpdate = true; }
      }
    }
    for (const f of this.flashes) {
      if (f.l.intensity <= 0) continue;
      f.t += dt;
      f.l.intensity = f.t >= f.dur ? 0 : f.i0 * (1 - f.t / f.dur);
    }
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.t += dt;
      const s = p.max * Math.min(1, 1 - Math.pow(1 - Math.min(1, p.t / 7), 2));
      _q.setFromAxisAngle(_v.set(0, 1, 0), p.rot).multiply(new THREE.Quaternion().setFromUnitVectors(_z, _n.set(0, 1, 0)));
      _m.compose(_v.set(p.x, p.y + 0.02, p.z), _q, _s.set(s, s, s));
      const ring = this.bloodRings[1];
      ring.mesh.setMatrixAt(p.k, _m);
      ring.mesh.instanceMatrix.needsUpdate = true;
      if (p.t > 7) this.pools.splice(i, 1);
    }
    this.cblob.count = this.cblobN;
    this.cblob.instanceMatrix.needsUpdate = true;
    this.cblobN = 0;
    this.updateShells(dt);
  }

  updateShells(dt) {
    const M = this.shellMesh, list = this.shells;
    if (!list.length) { M.count = 0; return; }
    let n = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      s.t += dt;
      if (s.t > 6) { list.splice(i, 1); continue; }
      if (!s.rest) {
        s.v.y -= 9.8 * dt;
        s.p.addScaledVector(s.v, dt);
        s.q.multiply(_q.setFromAxisAngle(s.ax, s.w * dt));
        const gy = Math.max(groundHeight(s.p.x, s.p.z, s.p.y), G.world.statics.floorAt(s.p.x, s.p.z, s.p.y + 0.25)) + s.S.r;
        if (s.p.y < gy) {
          s.p.y = gy;
          if (s.v.y < -0.9 && s.hits < 3) {
            s.v.y *= -0.32; s.v.x *= 0.55; s.v.z *= 0.55; s.w *= 0.5;
            if (s.hits++ === 0 && G.audio && G.audio.shellTink) G.audio.shellTink(s.p.x, s.p.y, s.p.z, s.S.hull);
          } else {
            // comes to rest on its side
            s.rest = true;
            s.q.setFromAxisAngle(_n.set(0, 1, 0), Math.random() * 6.28).multiply(_q2.setFromAxisAngle(_n.set(1, 0, 0), Math.PI / 2));
          }
        }
      }
      const k = s.t > 5.5 ? (6 - s.t) / 0.5 : 1;
      _m.compose(s.p, s.q, _s.set(s.S.r * k, s.S.l * k, s.S.r * k));
      M.setMatrixAt(n, _m); M.setColorAt(n, s.S.c); n++;
    }
    M.count = n;
    M.instanceMatrix.needsUpdate = true;
    if (M.instanceColor) M.instanceColor.needsUpdate = true;
  }
}
const SHELL_CAP = 96;
const SHELL_KIND = {
  pistol: { r: 0.0048, l: 0.019, c: new THREE.Color(0xc9a24c) },
  rifle: { r: 0.0056, l: 0.045, c: new THREE.Color(0xc9a24c) },
  shell: { r: 0.0105, l: 0.066, c: new THREE.Color(0xa8241c), hull: true },
};
const _e2 = new THREE.Euler(), _q2 = new THREE.Quaternion();
