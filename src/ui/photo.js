// Photo mode (P): the world freezes, the HUD goes away and a free camera can be flown around the player (within
// 30 m) to frame a shot: mouse to look, WASD / Q E to move (Shift faster), wheel to zoom, Z / C to tilt (X levels),
// 1-5 for a look (filters on the grade pass), [ / ] to move the time of day, Enter to save the picture as a PNG.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { clamp } from '../core/math.js';

const FILTERS = [
  { name: '기본' },
  { name: '따뜻한 필름', sat: 1.24, contrast: 1.12, tint: [1.06, 1.0, 0.9], vig: 0.48, grain: 0.035 },
  { name: '누아르', desat: 1, contrast: 1.34, vig: 0.62, grain: 0.05 },
  { name: '선명하게', sat: 1.45, contrast: 1.2, vig: 0.3 },
  { name: '빈티지', sat: 0.78, contrast: 0.94, tint: [1.1, 0.98, 0.8], vig: 0.58, grain: 0.07 },
];
const KEYS = ['uSat', 'uContrast', 'uVignette', 'uDesat', 'uGrain'];

export class PhotoMode {
  constructor() {
    this.on = false;
    this.wantShot = false;
    const el = this.el = document.createElement('div');
    el.id = 'photoUI';
    el.hidden = true;
    el.innerHTML = `<div class="pm-title">포토 모드</div><div class="pm-filter"></div>
      <div class="pm-help">마우스 시점 · <b>WASD</b> 이동 · <b>Q / E</b> 높이 · <b>Shift</b> 빠르게 · 휠 화각 · <b>Z / C</b> 기울기 (<b>X</b> 수평)<br>
      <b>1–5</b> 필터 · <b>[ / ]</b> 시간 · <b>Enter</b> 사진 저장 · <b>P</b> 또는 <b>Esc</b> 나가기</div>`;
    (document.getElementById('app') || document.body).appendChild(el);
    this.flash = document.createElement('div');
    this.flash.id = 'photoFlash';
    (document.getElementById('app') || document.body).appendChild(this.flash);
    // inside the claude.ai viewer a page may not start downloads itself: the downloads capability saves the
    // picture there (null elsewhere, e.g. on GitHub Pages, where a plain download link works)
    this.dl = null;
    try { if (window.claude && window.claude.use) window.claude.use('downloads').then((d) => { this.dl = d; }, () => {}); } catch (e) { /* not in a viewer */ }
  }

  toggle() { if (this.on) this.exit(); else this.enter(); }

  enter() {
    if (G.uiOpen || G.mode !== 'play' || G.cutCam) return;
    const cam = G.camera, gu = G.renderer.gradeU;
    this.on = true; G.photoMode = true;
    this.wasPaused = G.paused; G.paused = true;
    this.frozen = G.atmos.timeFrozen; G.atmos.timeFrozen = true;
    this.saved = { fov: cam.fov, grade: KEYS.map((k) => gu[k].value), tint: gu.uTint.value.clone() };
    this.pos = cam.position.clone();
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    this.yaw = e.y; this.pitch = e.x; this.roll = 0; this.fov = cam.fov;
    const P = G.player, v = P.vehicle;
    this.anchor = new THREE.Vector3(v ? v.x : P.pos.x, v ? v.y : P.pos.y, v ? v.z : P.pos.z);
    this.setFilter(0);
    document.getElementById('hud').classList.add('photo');
    this.el.hidden = false;
  }

  exit() {
    if (!this.on) return;
    const gu = G.renderer.gradeU;
    KEYS.forEach((k, i) => { gu[k].value = this.saved.grade[i]; });
    gu.uTint.value.copy(this.saved.tint);
    G.camera.fov = this.saved.fov; G.camera.rotation.z = 0; G.camera.updateProjectionMatrix();
    G.paused = this.wasPaused; G.atmos.timeFrozen = this.frozen;
    this.on = false; G.photoMode = false;
    document.getElementById('hud').classList.remove('photo');
    this.el.hidden = true;
  }

  setFilter(i) {
    this.filter = i;
    const f = FILTERS[i], gu = G.renderer.gradeU, s = this.saved;
    gu.uSat.value = f.sat !== undefined ? f.sat : s.grade[0];
    gu.uContrast.value = f.contrast !== undefined ? f.contrast : s.grade[1];
    gu.uVignette.value = f.vig !== undefined ? f.vig : s.grade[2];
    gu.uDesat.value = f.desat !== undefined ? f.desat : s.grade[3];
    gu.uGrain.value = f.grain !== undefined ? f.grain : s.grade[4];
    if (f.tint) gu.uTint.value.setRGB(f.tint[0], f.tint[1], f.tint[2]); else gu.uTint.value.copy(s.tint);
    this.el.querySelector('.pm-filter').textContent = `필터 ${i + 1} · ${f.name}`;
  }

  update(raw) {
    const I = G.input, cam = G.camera;
    const k = 0.0022 * (this.fov / 60);
    this.yaw -= I.mdx * k;
    this.pitch = clamp(this.pitch - I.mdy * k, -1.5, 1.5);
    if (I.wheel) this.fov = clamp(this.fov + I.wheel * 3, 12, 100);
    const sp = (I.down.has('ShiftLeft') || I.down.has('ShiftRight') ? 9 : 2.6) * raw;
    const fx = -Math.sin(this.yaw) * Math.cos(this.pitch), fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * Math.cos(this.pitch);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const d = (c) => (I.down.has(c) ? 1 : 0);
    const f = d('KeyW') - d('KeyS'), r = d('KeyD') - d('KeyA'), u = d('KeyE') - d('KeyQ');
    this.pos.x += (fx * f + rx * r) * sp; this.pos.y += (fy * f + u) * sp; this.pos.z += (fz * f + rz * r) * sp;
    // stay near the player, above the ground
    const ox = this.pos.x - this.anchor.x, oz = this.pos.z - this.anchor.z, od = Math.hypot(ox, oz);
    if (od > 30) { this.pos.x = this.anchor.x + (ox / od) * 30; this.pos.z = this.anchor.z + (oz / od) * 30; }
    const gy = G.world.groundHeight(this.pos.x, this.pos.z);
    this.pos.y = clamp(this.pos.y, gy + 0.25, this.anchor.y + 30);
    if (I.down.has('KeyZ')) this.roll += raw * 0.7;
    if (I.down.has('KeyC')) this.roll -= raw * 0.7;
    if (I.hit('KeyX')) this.roll = 0;
    for (let i = 0; i < FILTERS.length; i++) if (I.hit('Digit' + (i + 1))) this.setFilter(i);
    if (I.hit('BracketLeft') || I.hit('BracketRight')) {
      const h = (G.atmos.hour + (I.hit('BracketRight') ? 0.5 : -0.5) + 24) % 24;
      G.atmos.setHour(h);
      G.atmos.update(0, true);
    }
    if (I.hit('Enter') || I.hit('NumpadEnter')) this.wantShot = true;
    cam.position.copy(this.pos);
    cam.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    if (cam.fov !== this.fov) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  // called right after the frame is drawn (the canvas still holds it)
  saveShot(canvas) {
    this.wantShot = false;
    const t = new Date();
    const name = `solara-bay-${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}${String(t.getSeconds()).padStart(2, '0')}.png`;
    const say = (m) => { if (G.hud) G.hud.toast(m); };
    this.flash.classList.remove('on'); void this.flash.offsetWidth; this.flash.classList.add('on');
    try {
      if (this.dl) {
        // (the bitmap is copied now, while the frame is still in the canvas)
        canvas.toBlob((blob) => {
          if (!blob) { say('사진을 저장하지 못했어요.'); return; }
          this.dl.save({ filename: name, data: blob }).then(
            () => say('사진을 <b>저장</b>했어요.'),
            (err) => say(err && err.code === 'declined' ? '사진 저장을 취소했어요.' : '이 화면에서는 사진을 저장할 수 없어요.'));
        }, 'image/png');
        return;
      }
      const a = document.createElement('a');
      a.download = name;
      a.href = canvas.toDataURL('image/png');
      a.click();
      say('사진을 <b>저장</b>했어요.');
    } catch (e) { say('사진을 저장하지 못했어요.'); }
  }
}
