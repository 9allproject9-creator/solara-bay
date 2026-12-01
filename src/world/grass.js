// Grass: tufts of real blades on the park lawns around the camera. The lawn is cut into 6 m cells; every cell within
// ~46 m gets its tufts (placed from the cell's own seed, so a cell always grows the same way), skipping the gravel
// paths, the lake and anything with a collider. The instance list is rebuilt only when the camera crosses into a new
// cell. Tufts sway in the wind and shrink into the ground toward the edge of the patch, so it never ends in a line.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { atmoMat } from '../engine/shaderlib.js';
import { BT, N, CELL, LAKE, groundHeight } from './layout.js';
import { mulberry32 } from '../core/math.js';

const C = 6, R = 46, CAP = 20000, PER = 40;

function bladeTexture() {
  const W = 128, H = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const rnd = mulberry32(31);
  for (let i = 0; i < 46; i++) {
    const x = 6 + rnd() * (W - 12), h = H * (0.45 + rnd() * 0.55), lean = (rnd() - 0.5) * 26, w = 2.2 + rnd() * 2.2;
    const k = 0.75 + rnd() * 0.4;
    const grd = g.createLinearGradient(0, H, 0, H - h);
    grd.addColorStop(0, `rgb(${Math.round(72 * k)},${Math.round(108 * k)},${Math.round(40 * k)})`);
    grd.addColorStop(1, `rgb(${Math.round(132 * k)},${Math.round(165 * k)},${Math.round(72 * k)})`);
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(x - w, H); g.quadraticCurveTo(x + lean * 0.3, H - h * 0.6, x + lean, H - h); g.quadraticCurveTo(x + lean * 0.3 + w * 0.3, H - h * 0.6, x + w, H); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// three crossed quads, 0.7 m across, 0.42 m tall
function tuftGeo() {
  const pos = [], uv = [], nor = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI, cx = Math.cos(a) * 0.35, cz = Math.sin(a) * 0.35;
    const q = [[-cx, 0, -cz, 0, 0], [cx, 0, cz, 1, 0], [cx, 0.42, cz, 1, 1], [-cx, 0, -cz, 0, 0], [cx, 0.42, cz, 1, 1], [-cx, 0.42, -cz, 0, 1]];
    for (const [x, y, z, u, v] of q) { pos.push(x, y, z); uv.push(u, v); nor.push(0, 1, 0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export class Grass {
  constructor(scene, blocks, statics) {
    this.blocks = blocks; this.statics = statics;
    // (normals point up: the tufts light like the lawn they stand on)
    const m = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff });
    this.mat = atmoMat(m, 'grass', (sh) => {
      sh.uniforms.uGrassC = this.uC;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nuniform vec3 uGrassC;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
            float d = length(ip.xz - uGrassC.xz);
            float grow = 1.0 - smoothstep(${(R - 14).toFixed(1)}, ${(R - 4).toFixed(1)}, d);
            transformed.y *= grow;
            float k = position.y * position.y * 0.9 * uWind;
            float ph = uTime * 1.9 + ip.x * 0.35 + ip.z * 0.27;
            transformed.x += sin(ph) * k * 0.35;
            transformed.z += cos(ph * 0.8) * k * 0.22;
          }`);
    });
    this.uC = { value: new THREE.Vector3() };
    this.mesh = new THREE.InstancedMesh(tuftGeo(), this.mat, CAP);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.cell = null;
  }
  blockAt(x, z) {
    const bx = Math.floor(x / CELL), bz = Math.floor(z / CELL);
    if (bx < -N || bx >= N || bz < -N || bz >= N) return null;
    return this.blocks[(bx + N) * 2 * N + (bz + N)];
  }
  // the lawn of a park block (the ground shader's path pattern, the lake, the pavement ring)
  lawn(x, z) {
    const b = this.blockAt(x, z);
    if (!b || b.type !== BT.PARK) return false;
    const lx = x - b.cx, lz = z - b.cz;
    if (Math.max(Math.abs(lx), Math.abs(lz)) > 36.6) return false;
    const L = Math.hypot(lx, lz);
    let path = Math.min(Math.min(Math.abs(lx - lz), Math.abs(lx + lz)) / 1.41, Math.abs(L - 21));
    path = Math.min(path, Math.min(Math.abs(lx), Math.abs(lz)) + (L >= 14 ? 100 : 0));
    if (path < 1.9) return false;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2.5) return false;
    return true;
  }
  clear(x, z) {
    for (const o of this.statics.query(x - 1.5, z - 1.5, x + 1.5, z + 1.5)) {
      const hit = o.kind === 'cyl' ? Math.hypot(o.x - x, o.z - z) < o.r + 0.35 : x + 0.35 > o.minX && x - 0.35 < o.maxX && z + 0.35 > o.minZ && z - 0.35 < o.maxZ;
      if (hit) return false;
    }
    return true;
  }
  rebuild(cx, cz) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    const r = Math.ceil(R / C);
    for (let i = -r; i <= r && n < CAP; i++) for (let j = -r; j <= r && n < CAP; j++) {
      const gx = cx + i, gz = cz + j;
      const x0 = gx * C, z0 = gz * C;
      if (Math.hypot(x0 + C / 2 - this.uC.value.x, z0 + C / 2 - this.uC.value.z) > R + C) continue;
      // quick reject: no park anywhere in the cell
      if (!this.lawn(x0 + C / 2, z0 + C / 2) && !this.lawn(x0, z0) && !this.lawn(x0 + C, z0 + C) && !this.lawn(x0 + C, z0) && !this.lawn(x0, z0 + C)) continue;
      const rnd = mulberry32((gx * 73856093) ^ (gz * 19349663));
      for (let k = 0; k < PER && n < CAP; k++) {
        const x = x0 + rnd() * C, z = z0 + rnd() * C;
        const yaw = rnd() * 6.28, sc = 0.7 + rnd() * 0.7, sy = 0.7 + rnd() * 0.8;
        if (!this.lawn(x, z) || !this.clear(x, z)) continue;
        q.setFromAxisAngle(up, yaw);
        m.compose(p.set(x, groundHeight(x, z) - 0.02, z), q, s.set(sc, sc * sy, sc));
        this.mesh.setMatrixAt(n++, m);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(cam) {
    this.uC.value.set(cam.x, 0, cam.z);
    const cx = Math.floor(cam.x / C), cz = Math.floor(cam.z / C);
    const key = cx + ',' + cz;
    if (key !== this.cell) { this.cell = key; this.rebuild(cx, cz); }
  }
}
