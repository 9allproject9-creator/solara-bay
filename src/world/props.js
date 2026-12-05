// Street furniture and vegetation, instanced per spatial chunk: street lamps, traffic signals (GPU
// driven phases), palms and trees with wind sway, benches, hydrants, bins, neon signs, billboards,
// aviation lights. Lamps, hydrants and bins are breakable.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atmoMat, ATMO, GLSL_SIGNAL, GLSL_FOG_FN, GLSL_NOISE } from '../engine/shaderlib.js';
import { CELL, N, CURB_H, LAMP_POLE, PROM, COAST, BT, sigOffset, BLOCK_HALF, groundHeight, PORT_Q, MARINA, LAKE, GRIDS, LUNA, COVE, ISLANDS, BRIDGE, BRIDGES, bridgesOn, inProm } from './layout.js';
import { mulberry32, clamp } from '../core/math.js';
import { G } from '../core/state.js';
import { makeSignAtlas, makeAdAtlas, makeFrondTexture, makeLeafTexture, SIGN_COLS, SIGN_ROWS, AD_COLS, AD_ROWS, SIGN_SPECIAL, SIGN_NEON, GLOW, signMaterial } from './textures.js';

const CHUNK = 350;
const chunkKey = (x, z) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

function mat4(x, y, z, ry = 0, s = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _s.set(s, s, s);
  _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

function colorize(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
function merge(list) {
  const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)), false);
  return g;
}

class InstGroup {
  constructor(geo, mat, opts = {}) { this.geo = geo; this.mat = mat; this.opts = opts; this.chunks = new Map(); this.meshes = []; }
  add(m4, rec = null, attr = null) {
    const k = chunkKey(m4.elements[12], m4.elements[14]);
    let arr = this.chunks.get(k);
    if (!arr) { arr = []; this.chunks.set(k, arr); }
    arr.push({ m: m4, rec, attr });
  }
  build(scene) {
    for (const arr of this.chunks.values()) {
      const geo = this.opts.attr ? this.geo.clone() : this.geo;
      if (this.opts.attr) {
        const { name, size } = this.opts.attr;
        const data = new Float32Array(arr.length * size);
        arr.forEach((it, i) => { for (let k = 0; k < size; k++) data[i * size + k] = it.attr[k]; });
        geo.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
      }
      const mesh = new THREE.InstancedMesh(geo, this.mat, arr.length);
      arr.forEach((it, i) => {
        mesh.setMatrixAt(i, it.m);
        if (it.rec) { (it.rec.inst || (it.rec.inst = [])).push({ mesh, index: i, matrix: it.m }); }
      });
      mesh.castShadow = !!this.opts.cast;
      mesh.receiveShadow = !!this.opts.receive;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      this.meshes.push(mesh);
    }
  }
}

// ---------- geometries ----------
function lampGeo() {
  const parts = [
    colorize(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 8).translate(0, 0.25, 0), '#2a2d31'),
    colorize(new THREE.CylinderGeometry(0.07, 0.11, 7.4, 8).translate(0, 3.7, 0), '#3a3e44'),
    colorize(new THREE.BoxGeometry(1.95, 0.08, 0.08).translate(0.97, 7.38, 0), '#3a3e44'),
    colorize(new THREE.BoxGeometry(0.78, 0.17, 0.36).translate(1.85, 7.32, 0), '#2b2e33'),
  ];
  return merge(parts);
}
function bulbGeo() { return new THREE.BoxGeometry(0.62, 0.05, 0.26).translate(1.85, 7.215, 0); }
// the lamp's light seen in the night air: a soft cone from the lamp head to the ground (brighter in rain or fog)
function lampConeGeo() { return new THREE.ConeGeometry(2.4, 7.0, 18, 1, true).translate(1.85, 7.2 - 3.5, 0); }
function lampConeMaterial() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uLampI: ATMO.uLampI, uWet: ATMO.uWet, uLampColor: ATMO.uLampColor },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying float vT; varying vec3 vN; varying vec3 vWP;
      void main(){
        vT = clamp((7.2 - position.y) / 7.0, 0.0, 1.0);
        mat4 mm = modelMatrix * instanceMatrix;
        vec4 wp = mm * vec4(position, 1.0);
        vWP = wp.xyz; vN = normalize(mat3(mm) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uLampI, uWet; uniform vec3 uLampColor;
      varying float vT; varying vec3 vN; varying vec3 vWP;
      void main(){
        vec3 V = normalize(cameraPosition - vWP);
        float edge = abs(dot(normalize(vN), V));
        float d = length(cameraPosition - vWP);
        // (clamped before pow: a hair below zero gave infinity on some GPUs and whited out the screen)
        float a = pow(edge, 1.5) * pow(clamp(1.0 - vT, 0.0, 1.0), 1.2) * (1.0 - smoothstep(55.0, 110.0, d)) * smoothstep(0.5, 2.5, d);
        float haze = 0.075 + 0.3 * uWet;
        gl_FragColor = vec4(uLampColor * (a * haze * uLampI), 1.0);
      }`,
  });
  return m;
}

function signalGeo() {
  const parts = [
    colorize(new THREE.CylinderGeometry(0.12, 0.15, 6.1, 8).translate(0, 3.05, 0), '#3b3f36'),
    colorize(new THREE.BoxGeometry(5.3, 0.12, 0.12).translate(2.65, 5.75, 0), '#3b3f36'),
    colorize(new THREE.BoxGeometry(0.38, 1.1, 0.3).translate(5.2, 4.95, 0), '#1e211c'),
    colorize(new THREE.BoxGeometry(0.6, 1.3, 0.04).translate(5.2, 4.95, 0.16), '#141612'),
    colorize(new THREE.BoxGeometry(0.34, 0.86, 0.32).translate(0.0, 2.6, -0.2), '#1e211c'),
  ];
  return merge(parts);
}

function trunkGeo() {
  // broadleaf trunk + two branches
  return merge([
    colorize(new THREE.CylinderGeometry(0.13, 0.22, 3.6, 7).translate(0, 1.8, 0), '#4a3a2a'),
    colorize(new THREE.CylinderGeometry(0.05, 0.09, 1.6, 5).rotateZ(0.7).translate(0.45, 3.4, 0), '#4a3a2a'),
    colorize(new THREE.CylinderGeometry(0.05, 0.09, 1.5, 5).rotateZ(-0.6).rotateY(1.9).translate(-0.3, 3.3, 0.25), '#4a3a2a'),
  ]);
}
function crownGeo(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  const blobs = [[0, 4.6, 0, 2.0], [1.1, 4.1, 0.3, 1.4], [-0.9, 4.3, -0.5, 1.5], [0.2, 5.6, -0.3, 1.4], [-0.3, 4.0, 1.0, 1.3]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = (0.82 + 0.3 * rnd()) * 0.82;
      p.setXYZ(i, vx * n, vy * n * 0.85, vz * n);
    }
    g.translate(x, y, z);
    const shade = 0.5 + rnd() * 0.2;
    const c = new THREE.Color().setRGB(0.16 * shade, 0.32 * shade, 0.08 * shade, THREE.SRGBColorSpace);
    colorize(g, '#ffffff');
    const col = g.attributes.color;
    for (let i = 0; i < col.count; i++) {
      const v = 0.85 + rnd() * 0.3;
      col.setXYZ(i, c.r * v, c.g * v, c.b * v);
    }
    parts.push(g);
  }
  const g = merge(parts);
  g.computeVertexNormals();
  return g;
}

// leaf cards over the crown blobs: small quads of leaf texture facing roughly outward, with normals bent to the
// crown's sphere so the whole crown shades softly instead of as flat facets
const CROWN_BLOBS = [[0, 4.6, 0, 2.0], [1.1, 4.1, 0.3, 1.4], [-0.9, 4.3, -0.5, 1.5], [0.2, 5.6, -0.3, 1.4], [-0.3, 4.0, 1.0, 1.3]];
function leafCardsGeo(seed) {
  const rnd = mulberry32(seed);
  const pos = [], nor = [], uv = [], col = [];
  const C = new THREE.Vector3(0, 4.7, 0);
  const n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3(), sn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const [x, y, z, r] of CROWN_BLOBS) {
    const count = Math.round(r * r * 9);
    for (let i = 0; i < count; i++) {
      // a point on the blob, favouring the outside of the crown
      n.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
      const cpos = new THREE.Vector3(x, y, z).addScaledVector(n, r * (0.72 + rnd() * 0.3));
      sn.copy(cpos).sub(C).normalize();
      if (sn.dot(n) < -0.2) n.negate();
      const face = n.clone().lerp(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), 0.6).normalize();
      t.crossVectors(Math.abs(face.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up, face).normalize();
      b.crossVectors(face, t);
      const a = rnd() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const tt = t.clone().multiplyScalar(ca).addScaledVector(b, sa), bb = b.clone().multiplyScalar(ca).addScaledVector(t, -sa);
      const h = 0.62 + rnd() * 0.3;
      const shade = 0.78 + rnd() * 0.32, lift = Math.max(0, sn.y) * 0.18;
      const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      for (const [u, v, s0, t0] of corners) {
        q.copy(cpos).addScaledVector(tt, u * h).addScaledVector(bb, v * h);
        pos.push(q.x, q.y, q.z);
        const vn = q.clone().sub(C).normalize().lerp(face, 0.25).normalize();
        nor.push(vn.x, vn.y, vn.z);
        uv.push(s0, t0);
        col.push(shade + lift, shade + lift, shade);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function palmTrunkGeo() {
  const rings = 12, seg = 8, H = 9.5;
  const pos = [], col = [], idx = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const cx = Math.pow(t, 1.8) * 1.3, cy = t * H;
    const rad = 0.27 - t * 0.1 + (r % 2 === 0 ? 0.015 : 0);
    const shade = r % 2 === 0 ? 0.42 : 0.5;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * rad, cy, Math.sin(a) * rad);
      const c = new THREE.Color().setRGB(shade * 1.0, shade * 0.86, shade * 0.66, THREE.SRGBColorSpace);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * (seg + 1) + s, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export const PALM_TOP = new THREE.Vector3(1.3, 9.5, 0);

function palmCrownGeo() {
  const fronds = [];
  const n = 10;
  const rnd = mulberry32(11);
  for (let f = 0; f < n; f++) {
    const L = 3.8 + rnd() * 1.0, segs = 8;
    const pos = [], uv = [], idx = [];
    const droop = 1.6 + rnd() * 1.4;
    const lift = 0.5 + rnd() * 0.6;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const x = t * L;
      const y = lift * t * 2.0 - droop * t * t * 1.4;
      const w = Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.75 + 0.05;
      pos.push(x, y, -w, x, y, w);
      uv.push(t, 0, t, 1);
    }
    for (let s = 0; s < segs; s++) { const a = s * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.rotateX((rnd() - 0.5) * 0.5);
    g.rotateY((f / n) * Math.PI * 2 + rnd() * 0.3);
    fronds.push(g.toNonIndexed());
  }
  const g = mergeGeometries(fronds, false);
  g.computeVertexNormals();
  g.translate(PALM_TOP.x, PALM_TOP.y, PALM_TOP.z);
  return g;
}

function benchGeo() {
  return merge([
    colorize(new THREE.BoxGeometry(1.8, 0.06, 0.45).translate(0, 0.45, 0), '#7a5638'),
    colorize(new THREE.BoxGeometry(1.8, 0.4, 0.05).translate(0, 0.72, -0.22).rotateX(0), '#7a5638'),
    colorize(new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(-0.8, 0.22, 0), '#2a2c30'),
    colorize(new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(0.8, 0.22, 0), '#2a2c30'),
  ]);
}
function hydrantGeo() {
  return merge([
    colorize(new THREE.CylinderGeometry(0.14, 0.17, 0.62, 8).translate(0, 0.31, 0), '#c8261e'),
    colorize(new THREE.SphereGeometry(0.15, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0), '#c8261e'),
    colorize(new THREE.CylinderGeometry(0.06, 0.06, 0.42, 6).rotateZ(Math.PI / 2).translate(0, 0.42, 0), '#a51e18'),
  ]);
}
function binGeo() {
  return merge([
    colorize(new THREE.CylinderGeometry(0.28, 0.24, 0.9, 10).translate(0, 0.45, 0), '#2f5c3a'),
    colorize(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 10).translate(0, 0.92, 0), '#22442b'),
  ]);
}

// ---------- shaders ----------
function swayMat(base, key, strength, minY) {
  return atmoMat(base, key, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          #else
            vec3 ip = vec3(0.0);
          #endif
          float k = max(0.0, position.y - ${minY.toFixed(2)}) * ${strength.toFixed(3)} * uWind;
          float ph = uTime * 1.4 + ip.x * 0.11 + ip.z * 0.07;
          transformed.x += sin(ph) * k + sin(ph * 2.7 + position.x) * k * 0.25;
          transformed.z += cos(ph * 0.8) * k * 0.6;
        }`);
  });
}

function signalLampMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSigTime: { value: 0 } }]);
  const m = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */`
      attribute vec3 aSig;
      varying vec3 vCol;
      varying vec3 vWP;
      ${GLSL_SIGNAL}
      void main(){
        float st = sigState(aSig.x, aSig.y);
        float li = aSig.z;
        float on = (li < 0.5) ? step(1.5, st) : ((li < 1.5) ? step(0.5, st) * step(st, 1.5) : step(st, 0.5));
        vec3 base = li < 0.5 ? vec3(1.0, 0.07, 0.04) : (li < 1.5 ? vec3(1.0, 0.55, 0.04) : vec3(0.08, 1.0, 0.45));
        vCol = base * mix(0.06, 7.0, on);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      varying vec3 vWP;
      ${GLSL_FOG_FN}
      void main(){
        float f = fogFactorAt(vWP);
        gl_FragColor = vec4(vCol * (1.0 - f) + fogColorAt(vWP) * f * 0.0, 1.0);
      }`,
  });
  m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; };
  return m;
}

function blinkMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]);
  const m = new THREE.ShaderMaterial({
    uniforms, fog: true,
    vertexShader: /* glsl */`
      uniform float uTime;
      varying float vB;
      varying vec3 vWP;
      void main(){
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float ph = fract(uTime * 0.55 + instanceMatrix[3][0] * 0.013);
        vB = 0.25 + 9.0 * step(0.82, ph);
        vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      varying float vB;
      varying vec3 vWP;
      ${GLSL_FOG_FN}
      void main(){ float f = fogFactorAt(vWP); gl_FragColor = vec4(vec3(1.0, 0.05, 0.03) * vB * (1.0 - f * 0.8), 1.0); }`,
  });
  m.onBeforeCompile = (sh) => { for (const k in ATMO) sh.uniforms[k] = ATMO[k]; };
  return m;
}

// ---------- build ----------
export class Props {
  constructor(scene, blocks, world, bdata) {
    this.scene = scene;
    this.world = world;
    this.benchSpots = []; // {x, z, h (facing heading), taken}
    this.breakables = [];
    this.debris = [];
    this.hydrantJets = [];
    const rnd = mulberry32(99);

    const metal = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.6 }));
    const painted = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }));
    this.bulbMat = atmoMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    // bark: furrows running up the trunk and blotches, from the world position (vertex colours carry the hue)
    const bark = atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 'bark', (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBkP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBkP = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBkP;\n' + GLSL_NOISE)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            float ang = atan(vBkP.z, vBkP.x);
            float fur = vnoise(vec2(ang * 5.0, vBkP.y * 1.3)) * 0.6 + vnoise(vec2(ang * 13.0, vBkP.y * 4.0)) * 0.4;
            float blot = vnoise(vec2(ang * 2.0, vBkP.y * 0.5) + 7.0);
            diffuseColor.rgb *= (0.55 + 0.6 * fur) * (0.85 + 0.25 * blot);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(1.0, 0.97, 0.92), 0.35);
          }`);
    });
    const leaves = swayMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 'leaves', 0.035, 2.5);
    const leafCards = swayMat(new THREE.MeshStandardMaterial({ map: makeLeafTexture(), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), 'leafCards', 0.035, 2.5);
    const frondTex = makeFrondTexture();
    const fronds = swayMat(new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: 0xd8e8b8 }), 'fronds', 0.05, 8.0);

    const lamps = new InstGroup(lampGeo(), metal, { cast: true });
    const bulbs = new InstGroup(bulbGeo(), this.bulbMat);
    const cones = this.cones = new InstGroup(lampConeGeo(), lampConeMaterial());
    const signals = new InstGroup(signalGeo(), painted, { cast: true });
    const sigLamps = new InstGroup(new THREE.CircleGeometry(0.12, 12).rotateY(Math.PI), signalLampMaterial(), { attr: { name: 'aSig', size: 3 } });
    const trunks = new InstGroup(trunkGeo(), bark, { cast: true });
    const crowns = new InstGroup(crownGeo(5), leaves, { cast: false });
    const cards = new InstGroup(leafCardsGeo(8), leafCards, { cast: true });
    const palmT = new InstGroup(palmTrunkGeo(), bark, { cast: true });
    const palmC = new InstGroup(palmCrownGeo(), fronds, { cast: true });
    const benches = new InstGroup(benchGeo(), painted, { cast: true });
    const hydrants = new InstGroup(hydrantGeo(), painted, { cast: true });
    const bins = new InstGroup(binGeo(), painted, { cast: true });
    this.groups = { lamps, bulbs };
    this.treeKit = [trunks, crowns, cards];
    this.benchGroup = benches; this.hydrantGroup = hydrants; // (Rodin models take their place once loaded: propmodels.js)

    const addBreakable = (kind, x, z, r, h, ry, groups) => {
      const rec = { kind, x, z, ry, broken: false, timer: 0, inst: null };
      const gy = groundHeight(x, z);   // on a bridge deck the post stands 8 m up
      const col = this.world.add({ kind: 'cyl', x, z, r, minY: gy - 1, maxY: gy + h, prop: rec });
      rec.collider = col;
      const m = mat4(x, gy, z, ry);
      for (const g of groups) g.add(m, rec);
      this.breakables.push(rec);
      return rec;
    };

    // --- street lamps along every road segment, both sides ---
    for (let i = -N; i <= N; i++) {
      for (let j = -N; j < N; j++) {
        const mid = j * CELL + CELL / 2;
        for (const k of [-1, 0, 1]) {
          const along = mid + k * 30;
          // N-S road at x = i*CELL
          addBreakable('lamp', i * CELL + LAMP_POLE, along, 0.18, 7.6, Math.PI, [lamps, bulbs, cones]);
          addBreakable('lamp', i * CELL - LAMP_POLE, along, 0.18, 7.6, 0, [lamps, bulbs, cones]);
          // E-W road at z = i*CELL
          addBreakable('lamp', along, i * CELL + LAMP_POLE, 0.18, 7.6, Math.PI / 2, [lamps, bulbs, cones]);
          addBreakable('lamp', along, i * CELL - LAMP_POLE, 0.18, 7.6, -Math.PI / 2, [lamps, bulbs, cones]);
        }
      }
    }
    // the islands' streets, and the bridges over the channels (lamps along their decks only)
    for (const k of [-1, 0, 1]) {
      for (const L of ISLANDS) {
        for (let i = L.i0; i <= L.i1; i++) for (let j = L.j0; j < L.j1; j++) {
          const along = j * CELL + CELL / 2 + k * 30;
          addBreakable('lamp', i * CELL + LAMP_POLE, along, 0.18, 7.6, Math.PI, [lamps, bulbs, cones]);
          addBreakable('lamp', i * CELL - LAMP_POLE, along, 0.18, 7.6, 0, [lamps, bulbs, cones]);
        }
        for (let j = L.j0; j <= L.j1; j++) for (let i = L.i0; i < L.i1; i++) {
          const along = i * CELL + CELL / 2 + k * 30;
          addBreakable('lamp', along, j * CELL + LAMP_POLE, 0.18, 7.6, Math.PI / 2, [lamps, bulbs, cones]);
          addBreakable('lamp', along, j * CELL - LAMP_POLE, 0.18, 7.6, -Math.PI / 2, [lamps, bulbs, cones]);
        }
      }
      for (const b of BRIDGES) for (let j = Math.round(b.zN / CELL); j < Math.round(b.zS / CELL); j++) {
        const along = j * CELL + CELL / 2 + k * 30;
        addBreakable('lamp', b.x + LAMP_POLE, along, 0.18, 7.6, Math.PI, [lamps, bulbs, cones]);
        addBreakable('lamp', b.x - LAMP_POLE, along, 0.18, 7.6, 0, [lamps, bulbs, cones]);
      }
    }

    // --- traffic signals at every intersection ---
    const corners = [
      // [sx, sz, rotY, axis]  arm points over the approaching lanes, lamps face the approach
      [1, 1, Math.PI, 1], [1, -1, -Math.PI / 2, 0], [-1, -1, 0, 1], [-1, 1, Math.PI / 2, 0],
    ];
    const lampLocal = [new THREE.Vector3(5.2, 5.28, -0.17), new THREE.Vector3(5.2, 4.95, -0.17), new THREE.Vector3(5.2, 4.62, -0.17)];
    const sigAt = [];
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) if (!(Math.abs(i) === N && Math.abs(j) === N)) sigAt.push([i, j, GRIDS[0]]);
    for (const L of ISLANDS) for (let i = L.i0; i <= L.i1; i++) for (let j = L.j0; j <= L.j1; j++) {
      if ((i === L.i0 || i === L.i1) && (j === L.j0 || j === L.j1)) continue;
      sigAt.push([i, j, L]);
    }
    for (const [i, j, R] of sigAt) {
      const cx = i * CELL, cz = j * CELL;
      const offs = sigOffset(i, j);
      for (const [sx, sz, ry, axis] of corners) {
        const x = cx + sx * 9.2, z = cz + sz * 9.2;
        if (!inProm(R, x, z, 1)) continue;
        const m = mat4(x, CURB_H, z, ry);
        signals.add(m);
        this.world.add({ kind: 'cyl', x, z, r: 0.2, minY: -1, maxY: 6.1 });
        for (let l = 0; l < 3; l++) {
          const lm = new THREE.Matrix4().makeTranslation(lampLocal[l].x, lampLocal[l].y, lampLocal[l].z);
          sigLamps.add(m.clone().multiply(lm), null, [offs, axis, l]);
        }
      }
    }

    // --- vegetation & furniture ---
    const treeAt = (x, z, kind, s = 1, rg = rnd) => {
      const y = groundHeight(x, z);
      const ry = rg() * Math.PI * 2;
      const m = mat4(x, y, z, ry, s * (0.85 + rg() * 0.3));
      if (kind === 'palm') { palmT.add(m); palmC.add(m); this.world.add({ kind: 'cyl', x, z, r: 0.28, minY: -1, maxY: 9 }); }
      else { trunks.add(m); crowns.add(m); cards.add(m); this.world.add({ kind: 'cyl', x, z, r: 0.3, minY: -1, maxY: 4 }); }
    };
    // promenade palms + benches
    for (let side = 0; side < 4; side++) {
      for (let u = -COAST + 10; u < COAST - 10; u += 14) {
        const pts = [[u, 712], [u, -712], [712, u], [-712, u]];
        const [x, z] = pts[side];
        if (side === 0 && x > PORT_Q.x0 - 8 && x < PORT_Q.x1 + 8) continue; // container quay
        if (side < 2 && bridgesOn(GRIDS[0], side ? -1 : 1).some((b) => Math.abs(x - b.x) < BRIDGE.hw + 2)) { rnd(); rnd(); continue; } // a bridge leaves here
        treeAt(x, z, 'palm');
        if ((Math.round(u) % 42) === 0) {
          const ry = side === 0 ? 0 : side === 1 ? Math.PI : side === 2 ? Math.PI / 2 : -Math.PI / 2;
          const [bx, bz] = side < 2 ? [x + 7, z] : [x, z + 7];
          benches.add(mat4(bx, CURB_H, bz, ry + Math.PI));
          this.benchSpots.push({ x: bx, z: bz, h: ry + Math.PI, taken: null });
          this.world.add({ kind: 'cyl', x: bx, z: bz, r: 0.6, minY: -1, maxY: 1 });
        }
      }
    }
    // a few palms out on the sand
    for (let k = 0; k < 140; k++) {
      const side = k % 4, u = -680 + rnd() * 1360, d = 728 + rnd() * 14;
      const pts = [[u, d], [u, -d], [d, u], [-d, u]];
      if (side === 0 && u > PORT_Q.x0 - 10 && u < PORT_Q.x1 + 10) continue;
      if (side === 2 && u > MARINA.z0 - 12 && u < MARINA.z1 + 12) continue;
      if (side < 2 && bridgesOn(GRIDS[0], side ? -1 : 1).some((b) => Math.abs(u - b.x) < BRIDGE.hw + 4)) { rnd(); rnd(); rnd(); continue; }
      treeAt(pts[side][0], pts[side][1], 'palm', 0.9 + rnd() * 0.25);
    }
    // the islands: palms along the promenade (a bench now and then) and out on the sand (each its own random stream)
    for (const [L, seed] of [[LUNA, 5150], [COVE, 6161]]) {
      const rl = mulberry32(seed), e = 12, sd = 728 - 700;
      const onS = bridgesOn(L, 1), onN = bridgesOn(L, -1);
      const nearB = (x, w) => onS.some((b) => Math.abs(x - b.x) < BRIDGE.hw + w);
      const nearN = (x, w) => onN.some((b) => Math.abs(x - b.x) < BRIDGE.hw + w);
      const palm = (x, z, ry, bench) => {
        treeAt(x, z, 'palm', 1, rl);
        if (!bench) return;
        const [bx, bz] = Math.abs(ry) < 0.1 || Math.abs(ry - Math.PI) < 0.1 ? [x + 7, z] : [x, z + 7];
        benches.add(mat4(bx, CURB_H, bz, ry + Math.PI));
        this.benchSpots.push({ x: bx, z: bz, h: ry + Math.PI, taken: null });
        this.world.add({ kind: 'cyl', x: bx, z: bz, r: 0.6, minY: -1, maxY: 1 });
      };
      let n = 0;
      for (let x = L.x0 - 6; x <= L.x1 + 6; x += 14) {
        if (!nearB(x, 2)) palm(x, L.z1 + e, 0, n % 3 === 1);
        if (!nearN(x, 2)) palm(x, L.z0 - e, Math.PI, n % 3 === 2);
        n++;
      }
      for (let z = L.z0 - 6; z <= L.z1 + 6; z += 14) { palm(L.x1 + e, z, Math.PI / 2, n % 3 === 1); palm(L.x0 - e, z, -Math.PI / 2, n % 3 === 2); n++; }
      for (let k = 0; k < 36; k++) {
        const side = k % 4, d = sd + rl() * 14;
        const u = side < 2 ? L.x0 + 10 + rl() * (L.x1 - L.x0 - 20) : L.z0 + 10 + rl() * (L.z1 - L.z0 - 20);
        const pts = [[u, L.z1 + d], [u, L.z0 - d], [L.x1 + d, u], [L.x0 - d, u]];
        if ((side === 0 && nearB(u, 4)) || (side === 1 && nearN(u, 4))) continue;
        treeAt(pts[side][0], pts[side][1], 'palm', 0.9 + rl() * 0.25, rl);
      }
    }
    for (const b of blocks) {
      const r2 = mulberry32(b.seed + 7);
      const coast = b.district === 'coast' || b.district === 'luna' || b.district === 'cove';
      const downtown = b.district === 'downtown';
      // sidewalk trees
      const sideP = b.type === BT.PORT ? 0 : coast ? 0.75 : downtown ? 0.25 : 0.5;
      for (let s = 0; s < 4; s++) {
        if (r2() > sideP) continue;
        for (const a of [-22.5, -7.5, 7.5, 22.5]) {
          if (r2() < 0.25) continue;
          const off = 40.5;
          const pts = [[a, off], [a, -off], [off, a], [-off, a]];
          const [lx, lz] = pts[s];
          treeAt(b.cx + lx, b.cz + lz, coast || r2() < 0.15 ? 'palm' : 'tree');
        }
      }
      // corner hydrant + bin
      const cxs = r2() < 0.5 ? 1 : -1, czs = r2() < 0.5 ? 1 : -1;
      addBreakable('hydrant', b.cx + cxs * 39.4, b.cz + czs * 41.0, 0.22, 0.8, 0, [hydrants]);
      addBreakable('bin', b.cx - cxs * 41.0, b.cz + czs * 38.6, 0.32, 1.0, 0, [bins]);
      // sidewalk benches between the street trees, facing the shop fronts
      if (b.type === BT.BUILD && !b.special) {
        for (let sd = 0; sd < 4; sd++) {
          if (r2() > 0.45) continue;
          const a = r2() < 0.5 ? -15 : 15, off = 41.4;
          const pts = [[a, off, Math.PI], [a, -off, 0], [off, a, -Math.PI / 2], [-off, a, Math.PI / 2]];
          const [lx, lz, h] = pts[sd];
          const x = b.cx + lx, z = b.cz + lz;
          benches.add(mat4(x, CURB_H, z, h));
          this.world.add({ kind: 'cyl', x, z, r: 0.55, minY: -1, maxY: 1 });
          this.benchSpots.push({ x, z, h, taken: null });
        }
      }
      if (b.type === BT.PARK) {
        for (let t = 0; t < 46; t++) {
          const lx = (r2() - 0.5) * 72, lz = (r2() - 0.5) * 72;
          const path = Math.min(Math.abs(lx - lz) / 1.41, Math.abs(lx + lz) / 1.41, Math.abs(Math.hypot(lx, lz) - 21));
          if (path < 3) continue;
          if (b.bx === LAKE.bx && b.bz === LAKE.bz && Math.hypot(lx, lz) < LAKE.r + 5) continue;
          treeAt(b.cx + lx, b.cz + lz, r2() < 0.2 ? 'palm' : 'tree', 0.9 + r2() * 0.4);
        }
        for (let t = 0; t < 8; t++) {
          const a = (t / 8) * Math.PI * 2 + 0.2;
          const x = b.cx + Math.cos(a) * 23.6, z = b.cz + Math.sin(a) * 23.6;
          benches.add(mat4(x, CURB_H, z, -a - Math.PI / 2));
          this.benchSpots.push({ x, z, h: -a - Math.PI / 2, taken: null });
          this.world.add({ kind: 'cyl', x, z, r: 0.6, minY: -1, maxY: 1 });
        }
      } else if (b.type === BT.PLAZA) {
        for (let t = 0; t < 10; t++) {
          const a = (t / 10) * Math.PI * 2;
          treeAt(b.cx + Math.cos(a) * 19, b.cz + Math.sin(a) * 19, 'palm');
        }
        // Luna's plaza: benches round the Moon Fountain (world/fountain.js), facing it
        if (b.district === 'luna' || b.district === 'cove') for (let t = 0; t < 8; t++) {
          const a = (t / 8) * Math.PI * 2 + Math.PI / 8;
          const x = b.cx + Math.cos(a) * 15.4, z = b.cz + Math.sin(a) * 15.4;
          benches.add(mat4(x, CURB_H, z, -a - Math.PI / 2));
          this.benchSpots.push({ x, z, h: -a - Math.PI / 2, taken: null });
          this.world.add({ kind: 'cyl', x, z, r: 0.6, minY: -1, maxY: 1 });
        }
      }
    }

    for (const g of [lamps, bulbs, cones, signals, sigLamps, trunks, crowns, cards, palmT, palmC, benches, hydrants, bins]) g.build(scene);

    this.buildSigns(scene, bdata.signs, blocks);
    this.buildBillboards(scene, bdata.billboards);
    // aviation lights
    if (bdata.antennas.length) {
      const al = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 8, 6), blinkMaterial(), bdata.antennas.length);
      bdata.antennas.forEach((a, i) => al.setMatrixAt(i, mat4(a.x, a.y, a.z)));
      al.computeBoundingSphere();
      scene.add(al);
    }
    this.lampGeoCache = lampGeo();
    this.binGeoCache = binGeo();
    this.hydrantGeoCache = hydrantGeo();
    this.painted = painted; this.metal = metal;
  }

  buildSigns(scene, signs, blocks) {
    // hospital / police signs on special buildings
    for (const b of blocks) {
      if (!b.special) continue;
      const idx = b.special.kind === 'hospital' ? SIGN_SPECIAL.hospital : SIGN_SPECIAL.police;
      const faces = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [nx, nz] of faces) {
        const off = 37.5 - 1 + 0.15;
        signs.push({ x: b.cx + nx * off, y: 18, z: b.cz + nz * off, nx, nz, w: 12, h: 3, idx });
      }
    }
    const atlas = makeSignAtlas();
    const pos = [], uv = [], idx = [], glow = [];
    for (const s of signs) {
      const col = s.idx % SIGN_COLS, row = Math.floor(s.idx / SIGN_COLS);
      const u0 = col / SIGN_COLS, u1 = (col + 1) / SIGN_COLS;
      const v1 = 1 - row / SIGN_ROWS, v0 = 1 - (row + 1) / SIGN_ROWS;
      const hw = s.w / 2, hh = s.h / 2;
      const gl = s.blade || SIGN_NEON.has(s.idx) ? GLOW.neon : GLOW.box;
      if (s.blade) {
        // blade sign sticks out perpendicular to the facade; readable from both street directions
        const bnx = s.nz, bnz = -s.nx;          // blade plane normal = facade tangent
        const rx = -s.nx, rz = -s.nz;           // blade width runs along the facade normal
        for (const side of [1, -1]) {
          const nx = bnx * side, nz = bnz * side, sx = rx * side, sz = rz * side;
          const P = (a, b) => [s.x + sx * a + nx * 0.03, s.y + b, s.z + sz * a + nz * 0.03];
          const base = pos.length / 3;
          pos.push(...P(-hw, -hh), ...P(hw, -hh), ...P(hw, hh), ...P(-hw, hh));
          uv.push(u1, v0, u1, v1, u0, v1, u0, v0);
          for (let q = 0; q < 4; q++) glow.push(gl[0], gl[1]);
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
        continue;
      }
      // right vector for a face with outward normal n: r = (n.z, -n.x)
      const rx = s.nz, rz = -s.nx;
      const base = pos.length / 3;
      const P = (a, b) => [s.x + rx * a, s.y + b, s.z + rz * a];
      pos.push(...P(-hw, -hh), ...P(hw, -hh), ...P(hw, hh), ...P(-hw, hh));
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      for (let q = 0; q < 4; q++) glow.push(gl[0], gl[1]);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    this.signMat = signMaterial(atlas, 'propSign');
    const mesh = new THREE.Mesh(g, this.signMat);
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }

  buildBillboards(scene, list) {
    if (!list.length) return;
    const atlas = makeAdAtlas();
    const pos = [], nrm = [], uv = [], idx = [];
    const frames = [];
    for (const s of list) {
      const col = s.idx % AD_COLS, row = Math.floor(s.idx / AD_COLS);
      const u0 = col / AD_COLS, u1 = (col + 1) / AD_COLS, v1 = 1 - row / AD_ROWS, v0 = 1 - (row + 1) / AD_ROWS;
      const rx = s.nz, rz = -s.nx;
      const hw = s.w / 2, hh = s.h / 2;
      const base = pos.length / 3;
      const P = (a, b) => [s.x + rx * a + s.nx * 0.12, s.y + b, s.z + rz * a + s.nz * 0.12];
      pos.push(...P(-hw, -hh), ...P(hw, -hh), ...P(hw, hh), ...P(-hw, hh));
      for (let k = 0; k < 4; k++) nrm.push(s.nx, 0, s.nz);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      // frame + legs
      const fw = Math.abs(rx) * s.w + Math.abs(s.nx) * 0.25 + 0.3, fd = Math.abs(rz) * s.w + Math.abs(s.nz) * 0.25 + 0.3;
      frames.push(colorize(new THREE.BoxGeometry(fw, s.h + 0.3, fd).translate(s.x, s.y, s.z), '#1c1e22'));
      for (const a of [-hw * 0.6, hw * 0.6]) {
        frames.push(colorize(new THREE.BoxGeometry(0.2, s.y - s.h / 2 - (s.y - s.h / 2 - 2.5 - 1), 0.2).translate(s.x + rx * a - s.nx * 0.3, (s.y - s.h / 2) - 1.75, s.z + rz * a - s.nz * 0.3), '#2a2c30'));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.adMat = atmoMat(new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5 }));
    const m = new THREE.Mesh(g, this.adMat);
    m.matrixAutoUpdate = false;
    scene.add(m);
    const fm = new THREE.Mesh(merge(frames), atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 })));
    fm.castShadow = true;
    fm.matrixAutoUpdate = false;
    scene.add(fm);
  }

  // break a prop (lamp / hydrant / bin) hit with velocity (vx, vz)
  breakProp(rec, vx, vz) {
    if (rec.broken) return;
    rec.broken = true;
    rec.timer = 90;
    this.world.remove(rec.collider);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const it of rec.inst) { it.mesh.setMatrixAt(it.index, zero); it.mesh.instanceMatrix.needsUpdate = true; }
    const sp = Math.hypot(vx, vz) || 1;
    const geo = rec.kind === 'lamp' ? this.lampGeoCache : rec.kind === 'bin' ? this.binGeoCache : this.hydrantGeoCache;
    let mesh;
    if (rec.kind === 'hydrant' && this.hydrantModel) {
      // the knocked-off hydrant is the realistic model too
      mesh = new THREE.Group();
      for (const p of this.hydrantModel.parts) { const pm = new THREE.Mesh(p.geo, p.mat); pm.castShadow = true; mesh.add(pm); }
    } else { mesh = new THREE.Mesh(geo, rec.kind === 'lamp' ? this.metal : this.painted); mesh.castShadow = true; }
    const y = groundHeight(rec.x, rec.z);
    mesh.position.set(rec.x, y, rec.z);
    mesh.rotation.y = rec.ry;
    this.scene.add(mesh);
    const d = {
      mesh, kind: rec.kind, t: 0, q0: mesh.quaternion.clone(),
      vx: vx * 0.5, vz: vz * 0.5, vy: rec.kind === 'lamp' ? 0 : 3 + sp * 0.2,
      axis: new THREE.Vector3(vz / sp, 0, -vx / sp), angle: 0, av: rec.kind === 'lamp' ? 0.6 : 6 + Math.random() * 6, y,
    };
    this.debris.push(d);
    if (rec.kind === 'hydrant' && G.fx) this.hydrantJets.push({ x: rec.x, z: rec.z, y, t: 12 });
    if (G.audio) G.audio.impact(rec.kind === 'lamp' ? 0.8 : 0.5, rec.x, y + 1, rec.z, 'metal');
  }

  nearBench(x, z, r = 15) {
    let best = null, bd = r * r;
    for (const b of this.benchSpots) {
      if (b.taken) continue;
      const d = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // more broadleaf trees after the props are built (house front yards): same geometry and materials as the
  // street trees, with a trunk collider each
  addTrees(list) {
    if (!list || !list.length || !this.treeKit) return;
    const rnd = mulberry32(777);
    const groups = this.treeKit.map((g) => new InstGroup(g.geo, g.mat, g.opts));
    for (const [x, z, y] of list) {
      const m = mat4(x, y, z, rnd() * Math.PI * 2, 0.8 + rnd() * 0.25);
      for (const g of groups) g.add(m);
      this.world.add({ kind: 'cyl', x, z, r: 0.28, minY: -1, maxY: 4 });
    }
    for (const g of groups) g.build(this.scene);
  }

  update(dt) {
    // lamp bulbs and neon
    const night = ATMO.uLampI.value / 0.72;
    const on = night > 0.1;
    this.bulbMat.color.setRGB(on ? 7 * night + 0.6 : 0.55, on ? 4.6 * night + 0.55 : 0.55, on ? 2.4 * night + 0.5 : 0.52);
    if (this.cones) for (const m of this.cones.meshes) m.visible = on;
    const ni = ATMO.uNight.value;
    if (this.adMat) this.adMat.emissiveIntensity = ni * 1.4;
    // debris physics
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      if (d.kind === 'lamp') {
        if (d.angle < 1.5) { d.av += 2.2 * Math.sin(d.angle + 0.15) * dt * 3; d.angle = Math.min(1.52, d.angle + d.av * dt); }
        d.mesh.quaternion.setFromAxisAngle(d.axis, d.angle).multiply(d.q0);
        d.mesh.position.x += d.vx * dt * Math.max(0, 1 - d.t * 2);
        d.mesh.position.z += d.vz * dt * Math.max(0, 1 - d.t * 2);
      } else {
        d.vy -= 18 * dt;
        d.mesh.position.x += d.vx * dt; d.mesh.position.z += d.vz * dt; d.mesh.position.y += d.vy * dt;
        const gy = groundHeight(d.mesh.position.x, d.mesh.position.z);
        if (d.mesh.position.y < gy) { d.mesh.position.y = gy; d.vy = -d.vy * 0.3; d.vx *= 0.6; d.vz *= 0.6; d.av *= 0.6; }
        d.angle += d.av * dt;
        d.mesh.quaternion.setFromAxisAngle(d.axis, d.angle).multiply(d.q0);
      }
      if (d.t > 25) { this.scene.remove(d.mesh); this.debris.splice(i, 1); }
    }
    // hydrant water jets
    for (let i = this.hydrantJets.length - 1; i >= 0; i--) {
      const j = this.hydrantJets[i];
      j.t -= dt;
      if (G.fx) G.fx.waterJet(j.x, j.y + 0.6, j.z, dt);
      if (j.t <= 0) this.hydrantJets.splice(i, 1);
    }
    // restore broken props when far from the player
    if (G.player) {
      const p = G.player.pos;
      for (const rec of this.breakables) {
        if (!rec.broken) continue;
        rec.timer -= dt;
        if (rec.timer > 0) continue;
        const dx = rec.x - p.x, dz = rec.z - p.z;
        if (dx * dx + dz * dz < 160 * 160) { rec.timer = 10; continue; }
        rec.broken = false;
        rec.collider.dead = false;
        for (const it of rec.inst) { it.mesh.setMatrixAt(it.index, it.matrix); it.mesh.instanceMatrix.needsUpdate = true; }
      }
    }
  }
}
