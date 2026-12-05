// Street props made with Rodin (AI 3D) from GPT reference pictures: benches and hydrants take the place of the
// procedural ones, vending machines, payphones and newspaper boxes are set along the pavements, and the street-food
// vendors (ai/scenes.js) push the Rodin hot dog cart. Each model is loaded once and drawn as instances in 100 m chunks; chunks far from the camera are
// skipped (the props are small) and only nearby ones cast shadows. Until a model arrives (or if it can't be loaded)
// the procedural stand-ins stay and the new kinds are simply absent.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { atmoMat } from '../engine/shaderlib.js';
import { BT, groundHeight } from './layout.js';
import { mulberry32 } from '../core/math.js';
import { fetchBinary } from '../core/fetchasset.js';

// (next to the page first - the artifact carries them too, its frame can't fetch from elsewhere; as base64 text
// there, see core/fetchasset.js - then GitHub Pages)
const BASES = ['assets/props/', 'https://9allproject9-creator.github.io/solara-bay/assets/props/'];
// real height of each model (metres), the turn that makes its front face +z, collision radius. Rodin exports face
// +z already. The bench height puts its seat at the 0.45 m the sitting pedestrians use.
export const PROP_SPEC = {
  bench: { file: 'park_bench.glb', h: 0.9, yaw: 0, r: 0.6 },
  hydrant: { file: 'fire_hydrant.glb', h: 0.82, yaw: 0, r: 0.22 },
  vending: { file: 'vending_machine.glb', h: 1.86, yaw: 0, r: 0.62 },
  payphone: { file: 'payphone.glb', h: 1.95, yaw: 0, r: 0.4 },
  newsbox: { file: 'newspaper_box.glb', h: 0.98, yaw: 0, r: 0.38 },
  hotdog: { file: 'hotdog_cart.glb', h: 2.35, yaw: 0, r: 0.9 },
};
// 100 m chunks, drawn to ~110 m (the props are small; past that they were a million triangles of specks)
const CHUNK = 100, DRAW_D = 110, SHADOW_D = 45;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();

// one model -> [{geo, mat}] in prop space: base on y = 0, centred, real size, front toward +z
function prepare(root, spec) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(_v), c = box.getCenter(_v2);
  const k = spec.h / Math.max(1e-6, size.y);
  const xf = new THREE.Matrix4().makeRotationY(spec.yaw)
    .multiply(_m.makeScale(k, k, k))
    .multiply(_m2.makeTranslation(-c.x, -box.min.y, -c.z));
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(xf, o.matrixWorld));
    geo.computeBoundingSphere();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) { if (m.map) m.map.anisotropy = 8; atmoMat(m, 'prop_' + m.uuid); }
    parts.push({ geo, mat: Array.isArray(o.material) ? mats : mats[0] });
  });
  let tris = 0;
  for (const p of parts) tris += (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3;
  return { parts, tris, width: size.x * k, depth: size.z * k };
}

export async function loadPropModels(onProgress) {
  const loader = new GLTFLoader();
  const out = {};
  const keys = Object.keys(PROP_SPEC);
  let done = 0;
  await Promise.all(keys.map(async (key) => {
    const spec = PROP_SPEC[key];
    for (const base of BASES) {
      try {
        const gltf = await loader.parseAsync(await fetchBinary(base + spec.file), base);
        out[key] = prepare(gltf.scene, spec);
        break;
      } catch (e) { /* try the next copy */ }
    }
    done++;
    if (onProgress) onProgress(done / keys.length);
  }));
  return out;
}

const mat4 = (x, y, z, ry) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(_v2.set(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));

// where the new kinds stand (computed at world build so their colliders exist from the start)
export function planNewProps(blocks, statics, units = []) {
  const out = { vending: [], payphone: [], newsbox: [] };
  // shop doors (where they meet the storefront): nothing may stand in front of one
  const doors = units.filter((u) => u.F && u.doorA !== undefined).map((u) => [u.F.ox + u.doorA * u.F.rx, u.F.oz + u.doorA * u.F.rz]);
  const clearOfDoors = (x, z, r) => !doors.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < r + 1.7);
  // a spot is free when no lamp, tree, bin, bench, shelter or earlier prop stands there (shop walls don't count: the
  // vending machines lean on them)
  const free = (kind, x, z) => {
    const r = PROP_SPEC[kind].r + 0.2;
    for (const o of statics.query(x - r - 1, z - r - 1, x + r + 1, z + r + 1)) {
      if (o.building) continue;
      const hit = o.kind === 'cyl' ? Math.hypot(o.x - x, o.z - z) < o.r + r
        : x + r > o.minX && x - r < o.maxX && z + r > o.minZ && z - r < o.maxZ;
      if (hit) return false;
    }
    return true;
  };
  const add = (kind, x, z, ry) => {
    out[kind].push(mat4(x, groundHeight(x, z), z, ry));
    statics.add({ kind: 'cyl', x, z, r: PROP_SPEC[kind].r, minY: -1, maxY: PROP_SPEC[kind].h });
  };
  const put = (kind, x, z, ry) => { if (free(kind, x, z)) add(kind, x, z, ry); };
  // block sides: [runs along x?, which side, heading that faces the street]
  const SIDES = [[true, 1, 0], [true, -1, Math.PI], [false, 1, Math.PI / 2], [false, -1, -Math.PI / 2]];
  for (const b of blocks) {
    if (b.type !== BT.BUILD && b.type !== BT.PLAZA) continue;
    const r = mulberry32(b.seed + 4242);
    for (const [alongX, sgn, face] of SIDES) {
      // a vending machine against the shop fronts (one side in three)
      if (b.type === BT.BUILD && r() < 0.34) {
        const a = (r() - 0.5) * 50, off = 37.9 * sgn;
        // (slid along the front when it would block a shop door)
        for (const s of [0, 2.6, -2.6, 5.2, -5.2]) {
          const x = b.cx + (alongX ? a + s : off), z = b.cz + (alongX ? off : a + s);
          if (clearOfDoors(x, z, PROP_SPEC.vending.r) && free('vending', x, z)) { add('vending', x, z, face); break; }
        }
      }
      // a payphone near the corner, out by the kerb, facing the pavement (between the street tree at 22.5 and the
      // lamp at 30)
      if (r() < 0.2) {
        const a = (r() < 0.5 ? -1 : 1) * 26.3, off = 40.6 * sgn;
        put('payphone', b.cx + (alongX ? a : off), b.cz + (alongX ? off : a), face + Math.PI);
      }
      // a pair of newspaper boxes by the kerb (the model is 0.72 m wide)
      if (r() < 0.22) {
        const a = (r() < 0.5 ? -1 : 1) * (24 + r() * 6), off = 40.9 * sgn;
        const spots = [0, 0.82].map((d) => [b.cx + (alongX ? a + d : off), b.cz + (alongX ? off : a + d)]);
        // both or neither (checked before either is added, since the pair stands closer than their colliders)
        if (spots.every(([x, z]) => free('newsbox', x, z))) for (const [x, z] of spots) add('newsbox', x, z, face + Math.PI);
      }
    }
  }
  // (hot dog carts are the street-food vendors' carts in ai/scenes.js, which use the Rodin model through cartModel())
  return out;
}

export class PropModels {
  constructor(scene) { this.scene = scene; this.chunks = []; this.ready = false; }
  // instanced meshes for one model at a list of {m, rec} items, grouped into chunks
  add(model, items) {
    const byChunk = new Map();
    items.forEach((it) => {
      const k = `${Math.floor(it.m.elements[12] / CHUNK)},${Math.floor(it.m.elements[14] / CHUNK)}`;
      let arr = byChunk.get(k);
      if (!arr) { arr = []; byChunk.set(k, arr); }
      arr.push(it);
    });
    for (const arr of byChunk.values()) {
      const meshes = [];
      let cx = 0, cz = 0;
      for (const it of arr) { cx += it.m.elements[12]; cz += it.m.elements[14]; }
      cx /= arr.length; cz /= arr.length;
      for (const p of model.parts) {
        const mesh = new THREE.InstancedMesh(p.geo, p.mat, arr.length);
        arr.forEach((it, i) => {
          mesh.setMatrixAt(i, it.m);
          if (it.rec && it.rec.inst) it.rec.inst.push({ mesh, index: i, matrix: it.m });
        });
        mesh.receiveShadow = true; mesh.castShadow = false;
        mesh.computeBoundingSphere();
        mesh.matrixAutoUpdate = false;
        this.scene.add(mesh);
        meshes.push(mesh);
      }
      this.chunks.push({ meshes, cx, cz });
    }
  }
  // build everything: the new kinds at their planned spots, and the Rodin bench / hydrant in place of the procedural
  // ones (hidden; breaking a hydrant still hides its model too)
  place(models, plan, props) {
    this.models = models;
    for (const kind of ['vending', 'payphone', 'newsbox']) if (models[kind] && plan[kind].length) this.add(models[kind], plan[kind].map((m) => ({ m, rec: null })));
    const swap = (group, model) => {
      if (!group || !model) return;
      const items = [];
      for (const arr of group.chunks.values()) for (const it of arr) items.push(it);
      this.add(model, items);
      for (const m of group.meshes) m.visible = false;
    };
    swap(props.benchGroup, models.bench);
    swap(props.hydrantGroup, models.hydrant);
    if (models.hydrant) props.hydrantModel = models.hydrant;
    this.ready = true;
  }
  // one standalone copy of a model (shares its geometry and materials), or null if it wasn't loaded
  cartModel(kind = 'hotdog') {
    const model = this.models && this.models[kind];
    if (!model) return null;
    const g = new THREE.Group();
    for (const p of model.parts) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; m.receiveShadow = true; g.add(m); }
    return g;
  }
  // per frame: skip chunks out of range, shadows only close by
  update(cam) {
    if (!this.ready) return;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z) - CHUNK * 0.7;
      const vis = d < DRAW_D, sh = d < SHADOW_D;
      for (const m of c.meshes) { m.visible = vis; m.castShadow = sh; }
    }
  }
}
