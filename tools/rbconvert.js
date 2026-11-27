// Rocketbox -> game asset converter (runs in the browser on tools/convert.html, dev server only).
//  avatar:  FBX (hipoly, 81 bones, cm) -> assets/people/<id>.glb  (indexed, one group per material, uint8 skin data)
//           + assets/people/<id>_<role>.webp colour maps (role = body / head / opacity / equipment / ...)
//  clips:   FBX animation takes -> assets/people/clips.bin + clips.json (body bones only, int16 quaternions)
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const TEX_SIZE = { body: 1024, head: 512, opacity: 512, equipment: 512, helmet: 512, pistol: 256, combat_knife: 256 };

// body bones kept in clips (facial bones stay at their bind pose)
export const BODY_BONES = ['Bip01', 'Bip01_Pelvis', 'Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head',
  ...['L', 'R'].flatMap((s) => [`Bip01_${s}_Clavicle`, `Bip01_${s}_UpperArm`, `Bip01_${s}_Forearm`, `Bip01_${s}_Hand`,
    ...[0, 1, 2, 3, 4].flatMap((f) => [`Bip01_${s}_Finger${f}`, `Bip01_${s}_Finger${f}1`, `Bip01_${s}_Finger${f}2`]),
    `Bip01_${s}_Thigh`, `Bip01_${s}_Calf`, `Bip01_${s}_Foot`, `Bip01_${s}_Toe0`])];

// (one police model spells its material "equpiment"; its texture file is spelled correctly)
function roleOf(matName) { return matName.replace(/^[a-z]+\d+_/i, '').toLowerCase().replace('equpiment', 'equipment'); }

async function tgaToWebp(RB, url, size) {
  const tex = await RB.loadTGA(url);
  const { data, width, height } = tex.image;
  const src = document.createElement('canvas'); src.width = width; src.height = height;
  const sctx = src.getContext('2d');
  const img = sctx.createImageData(width, height);
  // TGALoader already resolves the file's origin flag into top-down RGBA rows (it uploads with flipY)
  img.data.set(data);
  sctx.putImageData(img, 0, 0);
  const dst = document.createElement('canvas'); dst.width = size; dst.height = size;
  const dctx = dst.getContext('2d');
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(src, 0, 0, size, size);
  let alpha = false;
  { const d = dctx.getImageData(0, 0, size, size).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) { alpha = true; break; } }
  const blob = await new Promise((res) => dst.toBlob(res, 'image/webp', 0.86));
  tex.dispose();
  return { blob, alpha };
}

export async function convertAvatar(RB, id, folder) {
  const name = folder.split('/').pop();
  const obj = await RB.loadFBX(`/_rocketbox_raw/Assets/Avatars/${folder}/Export/${name}.fbx`);
  for (const c of obj.children.slice()) if (c.isLight) obj.remove(c);
  let mesh = null;
  obj.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const roles = mats.map((m) => roleOf(m.name));

  // 1) reorder triangles by material (FBX gives 10-15 interleaved groups -> one draw call per material)
  const g0 = mesh.geometry;
  const attrs = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'];
  const order = [];
  for (let mi = 0; mi < mats.length; mi++) for (const gr of g0.groups) if (gr.materialIndex === mi) order.push([gr.start, gr.count]);
  const sorted = new THREE.BufferGeometry();
  for (const a of attrs) {
    const src = g0.attributes[a], n = src.itemSize, out = new Float32Array(src.count * n);
    let o = 0;
    for (const [st, cnt] of order) { out.set(src.array.subarray(st * n, (st + cnt) * n), o); o += cnt * n; }
    sorted.setAttribute(a, new THREE.BufferAttribute(out, n));
  }
  const triCount = mats.map((_, mi) => g0.groups.filter((gr) => gr.materialIndex === mi).reduce((s, gr) => s + gr.count, 0));
  // 2) weld vertices (FBX geometry arrives un-indexed: 3 verts per triangle)
  const geo = mergeVertices(sorted, 1e-4);
  geo.clearGroups();
  { let st = 0; for (let mi = 0; mi < mats.length; mi++) { if (triCount[mi]) geo.addGroup(st, triCount[mi], mi); st += triCount[mi]; } }
  // 3) compact skin data: joint indices fit in a byte (81 bones), weights as normalised bytes
  {
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = si.count;
    const ji = new Uint8Array(n * 4), wi = new Uint8Array(n * 4);
    for (let v = 0; v < n; v++) {
      let sum = 0; for (let k = 0; k < 4; k++) sum += sw.array[v * 4 + k];
      let acc = 0;
      for (let k = 0; k < 4; k++) {
        ji[v * 4 + k] = si.array[v * 4 + k];
        const w = k < 3 ? Math.round((sw.array[v * 4 + k] / (sum || 1)) * 255) : 255 - acc;
        wi[v * 4 + k] = Math.max(0, w); acc += k < 3 ? w : 0;
      }
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(ji, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(wi, 4, true));
  }
  mesh.geometry = geo;
  // 4) plain named materials (textures are separate .webp files the game assigns by role)
  mesh.material = roles.map((r) => new THREE.MeshStandardMaterial({ name: r }));
  obj.scale.setScalar(0.01); // centimetres -> metres
  obj.name = id;

  const glb = await new Promise((res, rej) => new RB.GLTFExporter().parse(obj, res, rej, { binary: true, onlyVisible: false }));
  const glbSize = await RB.save(`docs/assets/people/${id}.glb`, glb);
  // 5) colour maps
  const texInfo = {};
  const base = `/_rocketbox_raw/Assets/Avatars/${folder}/Textures/`;
  const fbxText = new TextDecoder('latin1').decode(await (await fetch(`/_rocketbox_raw/Assets/Avatars/${folder}/Export/${name}.fbx`)).arrayBuffer());
  for (const [mi, role] of roles.entries()) {
    if (!triCount[mi]) continue;
    const prefix = mats[mi].name.replace('equpiment', 'equipment'); // e.g. m220_equipment
    const m = fbxText.match(new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_color(_acu)?\\.tga', 'i'));
    if (!m) { texInfo[role] = null; continue; }
    const { blob, alpha } = await tgaToWebp(RB, base + m[0], TEX_SIZE[role] || 512);
    const sz = await RB.save(`docs/assets/people/${id}_${role}.webp`, blob);
    texInfo[role] = { size: sz, alpha };
  }
  const bones = [];
  obj.traverse((o) => { if (o.isBone) bones.push(o.name); });
  return { id, name, tris: triCount.reduce((a, b) => a + b, 0) / 3, verts: geo.attributes.position.count, glbSize, roles, texInfo, bones: bones.length };
}

// ---- clips ----
const q = new THREE.Quaternion();
export async function convertClips(RB, list) {
  const header = { bones: BODY_BONES, clips: [] };
  const parts = [];
  let offset = 0;
  for (const c of list) {
    const obj = await RB.loadFBX(`/_rocketbox_raw/Assets/Animations/${c.file}`);
    const clip = obj.animations[0];
    const fps = c.fps || 30;
    const t0 = c.from || 0, t1 = Math.min(clip.duration, c.to || clip.duration);
    const frames = Math.max(2, Math.round((t1 - t0) * fps) + 1);
    const byName = new Map(clip.tracks.map((t) => [t.name, t]));
    const sample = (track, t, out) => {
      const it = track.createInterpolant(); const r = it.evaluate(t); for (let k = 0; k < r.length; k++) out[k] = r[k]; return out;
    };
    const rot = new Int16Array(frames * BODY_BONES.length * 4);
    const tmp = [0, 0, 0, 0];
    BODY_BONES.forEach((bn, bi) => {
      const tr = byName.get(bn + '.quaternion');
      for (let f = 0; f < frames; f++) {
        const t = t0 + (f / (frames - 1)) * (t1 - t0);
        if (tr) { sample(tr, t, tmp); q.set(tmp[0], tmp[1], tmp[2], tmp[3]).normalize(); } else q.set(0, 0, 0, 1);
        const o = (f * BODY_BONES.length + bi) * 4;
        rot[o] = Math.round(q.x * 32767); rot[o + 1] = Math.round(q.y * 32767); rot[o + 2] = Math.round(q.z * 32767); rot[o + 3] = Math.round(q.w * 32767);
      }
    });
    // root height (mm). Horizontal travel is dropped: the game moves the character itself
    const rp = byName.get('Bip01.position');
    const rootY = new Int16Array(frames);
    let z0 = 0, z1 = 0;
    for (let f = 0; f < frames; f++) {
      const t = t0 + (f / (frames - 1)) * (t1 - t0);
      const v = rp ? sample(rp, t, [0, 0, 0]) : [0, 90, 0];
      rootY[f] = Math.round(v[1] * 10);
      if (f === 0) z0 = v[2]; if (f === frames - 1) z1 = v[2];
    }
    // the mocap actor's leg (thigh + shin), to scale speed / height to each avatar
    const lp = (n) => { const t = byName.get(n + '.position'); return t ? new THREE.Vector3(t.values[0], t.values[1], t.values[2]).length() : 0; };
    const leg = lp('Bip01_L_Calf') + lp('Bip01_L_Foot');
    const speed = c.loco ? Math.abs(z1 - z0) / 100 / (t1 - t0) : 0;
    header.clips.push({ name: c.name, fps, frames, offset, speed: +speed.toFixed(3), leg: +leg.toFixed(2), loop: c.loop !== false });
    parts.push(rot.buffer, rootY.buffer);
    offset += rot.byteLength + rootY.byteLength;
  }
  const bin = new Blob(parts);
  await RB.save('docs/assets/people/clips.bin', bin);
  await RB.save('docs/assets/people/clips.json', JSON.stringify(header));
  return { clips: header.clips.length, bytes: bin.size, list: header.clips.map((c) => `${c.name} ${c.frames}f ${c.speed}m/s leg${c.leg}`) };
}
