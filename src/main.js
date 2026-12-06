import * as THREE from 'three';
import './engine/shaderlib.js';
import { G } from './core/state.js';
import { smoothstep } from './core/math.js';
import { QUALITY, CONTROLS } from './core/config.js';
import { Renderer } from './engine/renderer.js';
import { Atmosphere } from './engine/atmosphere.js';
import { World } from './world/world.js';
import { Input } from './engine/input.js';
import { CameraRig } from './engine/camera.js';
import { Fleet } from './vehicles/fleet.js';
import { loadCarModels } from './vehicles/carmodels.js';
import { Helis } from './vehicles/heli.js';
import { JetSkis } from './vehicles/jetski.js';
import { FX } from './fx/fx.js';
import { Weapons } from './combat/weapons.js';
import { Player } from './actors/player.js';
import { Traffic } from './ai/traffic.js';
import { Buses } from './ai/buses.js';
import { Peds } from './ai/peds.js';
import { Scenes } from './ai/scenes.js';
import { Police } from './ai/police.js';
import { HUD } from './ui/hud.js';
import { Phone } from './ui/phone.js';
import { AudioSys } from './audio/audio.js';
import { Missions } from './game/missions.js';
import { Calls } from './game/calls.js';
import { Story, CHAPTERS } from './game/story.js';
import { Speech } from './audio/speech.js';
import { NpcChat } from './game/npcchat.js';
import { ShopUI, loadGame } from './ui/shop.js';
import { Loader } from './ui/loader.js';
import { Theme } from './audio/theme.js';
import { loadPeople, PEOPLE, RealBody, AVATARS } from './actors/realbody.js';
import { loadPropModels, PropModels } from './world/propmodels.js';
import { Birds } from './fx/birds.js';
import { Grass } from './world/grass.js';
import { ReflectionProbe } from './engine/probe.js';
import { PhotoMode } from './ui/photo.js';
import { Feed } from './game/feed.js';
import { WeaponWheel } from './ui/wheel.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 60); });
const START = { x: -709.6, z: 37, heading: -Math.PI / 2 };

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('solara.settings') || 'null');
    if (s) Object.assign(G.settings, s);
  } catch (e) { /* storage unavailable */ }
}
G.saveSettings = () => {
  try { localStorage.setItem('solara.settings', JSON.stringify(G.settings)); } catch (e) { /* ignore */ }
};

function fillControls(el) {
  el.innerHTML = CONTROLS.map(([keys, label]) => `<dt>${keys.map((k) => (k === '–' ? '<span>–</span>' : `<span class="kc">${k}</span>`)).join('')}</dt><dd>${label}</dd>`).join('');
}
function setLoad(frac, text) {
  $('loadBar').firstElementChild.style.width = `${Math.round(frac * 100)}%`;
  $('loadText').textContent = text;
  if (G.loader) G.loader.progress(frac, text);
}

G.setQuality = (id) => {
  const q = QUALITY[id];
  if (!q) return;
  G.q = q;
  G.settings.quality = id;
  G.renderer.setQuality(q);
  G.atmos.setQuality(q);
  if (G.fx) G.fx.setQuality(q);
  for (const o of document.querySelectorAll('#qualityChips .chip')) o.setAttribute('aria-pressed', String(o.dataset.q === id));
  G.saveSettings();
};

// ---------- UI state ----------
G.openUI = (kind) => {
  if (G.uiOpen === kind) return;
  G.closeUI(true);
  G.uiOpen = kind;
  if (kind === 'phone') G.phone.show();
  if (kind === 'map') { $('mapView').hidden = false; G.hud.openMap(); G.paused = true; }
  if (kind === 'pause') { $('pause').hidden = false; G.paused = true; if (G.audio) G.audio.suspend(true); }
  if (kind === 'shop') G.shop.show();
  if (kind === 'chat') G.npcChat.show();
  G.input.unlock();
};
G.closeUI = (silent = false) => {
  const k = G.uiOpen;
  if (!k) return;
  G.uiOpen = null;
  G.phone.hide();
  if (G.shop) G.shop.hide();
  if (G.npcChat) G.npcChat.hide();
  $('mapView').hidden = true;
  $('pause').hidden = true;
  G.paused = false;
  if (k === 'pause' && G.audio) G.audio.suspend(false);
  if (!silent && G.mode === 'play') G.input.lock();
};

function handleUIKeys() {
  const I = G.input;
  if (G.mode !== 'play') return;
  if (I.hit('KeyT')) { if (G.calls && G.calls.ringing && !G.uiOpen) G.calls.answer(); else if (G.uiOpen === 'phone') G.closeUI(); else G.openUI('phone'); }
  if (I.hit('KeyM')) { if (G.uiOpen === 'map') G.closeUI(); else if (!G.uiOpen) G.openUI('map'); }
  if (I.hit('KeyE') && G.uiOpen === 'shop') { G.closeUI(); I.pressed.delete('KeyE'); }
  if (I.hit('KeyP') && !G.uiOpen && G.photo) G.photo.toggle();
  if (I.hit('Escape')) { if (G.photo && G.photo.on) G.photo.exit(); else if (G.uiOpen) G.closeUI(); else G.openUI('pause'); }
  if (I.hit('Backspace') && G.uiOpen === 'phone') { if (G.phone.page !== 'home') { G.phone.page = 'home'; G.phone.render(); } else G.closeUI(); }
}

// ---------- title camera ----------
const titleCam = { t: 0 };
function updateTitleCamera(dt) {
  titleCam.t += dt * 0.035;
  const a = titleCam.t;
  const cam = G.camera;
  cam.position.set(-860 + Math.sin(a * 0.8) * 50, 34 + Math.sin(a * 1.3) * 12, Math.sin(a) * 230);
  cam.lookAt(-300, 70, Math.sin(a * 0.6) * 80);
  cam.fov = 60;
  cam.updateProjectionMatrix();
}

// ---------- loop ----------
let fpsAcc = 0, fpsN = 0, fpsT = 0;
const clock = new THREE.Clock();
const focus = new THREE.Vector3();
let frameErrors = 0;
// cutscene camera: glide to the shot and hold it
const _cutV = new THREE.Vector3(), _sunV = new THREE.Vector3(), _probeC = new THREE.Vector3();
const _white = new THREE.Color(1, 1, 1);
// eye adaptation: how strongly it corrects (0 off .. 1 full) and the log2 luminance of a typical view by day / night
const AE = { strength: 0.4, day: -2.1, night: -5.1 };   // (measured: open views by day -1.5..-2, a street between towers -3.1, night streets -4.8..-5.5)
G.AE = AE;
const _lensHit = {};
function updateCutCam(dt) {
  const c = G.cutCam, cam = G.camera;
  _cutV.set(c.pos[0], c.pos[1], c.pos[2]);
  if (!c.inited) { cam.position.copy(_cutV); c.inited = true; } else cam.position.lerp(_cutV, Math.min(1, dt * 1.5));
  cam.lookAt(c.look[0], c.look[1], c.look[2]);
  if (cam.fov !== 48 || cam.near !== 0.3) { cam.fov = 48; cam.near = 0.3; cam.updateProjectionMatrix(); }
  showWholePlayer();
}
// a cutscene / photo-mode camera shows the player whole, whatever view they were in: first person had their head
// left out of the picture and their body turning with the view
function showWholePlayer() {
  if (G.cam && G.cam.fpFoot) G.cam.fpFoot = false;
  if (G.player && G.player.human) G.player.human.setHeadVisible(true);
}

function frame() {
  if (!G.player || !G.fleet || !G.peds) return; // (nothing to run until the world and the cast exist)
  const t0 = performance.now();
  try { frameInner(); } catch (e) {
    frameErrors++;
    if (frameErrors < 30) console.error('[frame]', e);
  }
  updateDRS(G.rawDt * 1000, performance.now() - t0);
}

// Dynamic resolution. When frames arrive slower than ~55 fps while the CPU side of the frame is clearly shorter
// than the frame interval (the GPU is the bottleneck - typically fullscreen on a large or high-dpi screen), the
// internal render resolution steps down; with headroom it steps back up. A frame rate dipping under the display
// rate is what makes fast camera turns look like jumps. At most one change per 2.5 s (each rebuilds targets).
const drs = { scale: 1, ivl: 16.7, cpu: 8, cool: 4 };
function updateDRS(ivlMs, cpuMs) {
  if (!G.renderer || G.__fixedDt || document.hidden || ivlMs > 90 || G.mode !== 'play') return;
  drs.ivl += (ivlMs - drs.ivl) * 0.04;
  drs.cpu += (cpuMs - drs.cpu) * 0.04;
  drs.cool -= ivlMs / 1000;
  if (drs.cool > 0 || G.paused || G.settings.drs === false) return;
  let next = drs.scale;
  if (drs.ivl > 18.2 && drs.cpu < drs.ivl * 0.72 && drs.scale > 0.55) next = Math.max(0.55, drs.scale * 0.85);
  else if (drs.ivl < 15.4 && drs.scale < 1) next = Math.min(1, drs.scale * 1.08);
  if (next !== drs.scale) { drs.scale = next; drs.cool = 2.5; G.renderer.setRenderScale(next); }
}
function frameInner() {
  const realDt = Math.min(clock.getDelta(), 0.1);
  const raw = G.__fixedDt || realDt;
  G.rawDt = raw;
  G.time += raw;
  const R = G.renderer;
  R.r.info.reset();
  handleUIKeys();
  if (G.wheel) G.wheel.update(raw);
  const sim = !G.paused;
  // hit-stop: a punch that connects freezes the action for a few frames
  let hs = 1;
  if (G.hitStop > 0) { G.hitStop -= raw; hs = 0.12; }
  // a punch slipped or parried (and the counter after it) slows the world for a moment, easing back (real time)
  let fs = 1;
  if (G.fightSlow > 0) { G.fightSlow -= raw; fs = 1 - (1 - (G.fightSlowK || 0.35)) * Math.min(1, Math.max(0, G.fightSlow) / 0.12); }
  const dt = sim ? Math.min(raw, 0.05) * G.timeScale * G.slowmo * hs * fs * (G.mcSlow || 1) * (G.wheelSlow || 1) : 0;
  G.dt = dt;
  G.simTime += dt;

  if (sim) {
    // (the jet skis move first: their rider is seated where the hull is drawn this frame)
    if (G.jetskis) G.jetskis.update(dt);
    if (G.mode === 'play') G.player.update(dt);
    else G.player.syncMesh();
    G.traffic.update(dt);
    if (G.buses) G.buses.update(dt);
    G.fleet.update(dt);
    G.helis.update(dt);
    G.peds.update(dt);
    if (G.scenes) G.scenes.update(dt);
    G.police.update(dt);
    G.weapons.update(dt);
    if (G.mode === 'play' && G.feed) G.feed.update(dt);
    if (G.mode === 'play') { G.missions.update(dt); if (G.story) G.story.update(dt); if (G.units) G.units.update(dt); if (G.interiors) G.interiors.update(dt); }
    G.world.update(dt);
  }
  if (G.mode === 'title') updateTitleCamera(raw);
  else if (G.cutCam) updateCutCam(raw);
  else if (G.photo && G.photo.on) { G.photo.update(raw); showWholePlayer(); }
  else {
    if (G.camera.fov === 48 && G.settings.fov) { G.camera.fov = G.settings.fov; G.camera.updateProjectionMatrix(); }
    G.cam.update(raw);
  }

  G.atmos.update(dt);
  if (G.world.ground && G.world.ground.updateSea) G.world.ground.updateSea(G.camera.position);
  const P = G.player;
  if (P.vehicle) focus.set(P.vehicle.x, P.vehicle.y, P.vehicle.z); else focus.copy(P.pos);
  if (G.mode === 'title') focus.set(G.camera.position.x - 60, 0, G.camera.position.z);
  G.atmos.follow(G.camera, focus);
  G.fleet.sync(G.camera, dt);
  G.fx.update(dt, G.camera);
  if (G.birds) G.birds.update(dt, G.camera.position);
  if (G.grass) G.grass.update(G.camera.position);
  if (G.propModels) G.propModels.update(G.camera.position);
  if (G.mode === 'play' && G.npcChat) G.npcChat.update(raw);
  if (G.mode === 'play') { G.hud.update(raw); if (G.calls) G.calls.update(raw); }
  if (G.audio) G.audio.update(raw);
  const gu = R.gradeU;
  // eye adaptation in the cockpit view: the dark cabin fills most of the frame, so the exposure opens up (more by
  // day, when the sunlit street outside sets it far above the shaded cabin)
  // With the GPU eye adaptation (renderer.js AdaptPass) the exposure follows what is in view instead: it opens up in
  // a tunnel, a shop or the cabin, closes down a little staring into the sun or over bright sand. The key (the log2
  // luminance a typical view of that hour has) keeps the time-of-day table's look for ordinary views.
  {
    const ae = R.adapt ? AE.strength : 0;
    const want = !ae && G.cam && G.cam.cockpit ? 1 + 0.6 * (1 - G.atmos.night * 0.6) : 1;
    G.adapt = (G.adapt || 1) + (want - (G.adapt || 1)) * Math.min(1, raw * 1.5);
    gu.uExposure.value = G.atmos.exposure * G.adapt;
    gu.uAE.value = ae;
    gu.uAEKey.value = AE.day + (AE.night - AE.day) * G.atmos.night;
    if (R.adapt) R.adapt.dt = raw;
  }
  // speed blur from the car's speed (none in the cockpit view or when paused)
  {
    const v = G.player && G.player.vehicle;
    const want = v && !G.paused && !G.cam.cockpit ? Math.min(0.75, Math.max(0, (v.speed - 20) / 30)) : 0;
    gu.uSpeedBlur.value += (want - gu.uSpeedBlur.value) * Math.min(1, raw * 4);
  }
  // day: teal shade / warm sun; night: blue-violet shadows, sodium-warm lights
  const nt = G.atmos.night;
  gu.uShTint.value.setRGB(0.97 - nt * 0.07, 1.0 - nt * 0.04, 1.03 + nt * 0.11);
  gu.uHiTint.value.setRGB(1.06 + nt * 0.06, 1.0 - nt * 0.02, 0.92);
  gu.uWater.value = G.cam.underwater ? 1 : 0;
  // small building details (balconies, awnings, fire escapes, window units) only near the camera: far away they'd be
  // a few shimmering pixels for many thousands of triangles
  {
    const cp = G.camera.position, nd = G.world.bdata && G.world.bdata.nearDetails;
    if (nd) for (const m of nd) { const s = m.geometry.boundingSphere; m.visible = s.center.distanceTo(cp) < s.radius + 430; }
  }
  // raindrops on the lens while it rains: most in a car's chase view (the camera rides out in the rain), a few on
  // foot, all but none in first person (your eyes blink them away), more when looking up into it, fewer at speed
  // (blown off); none in the cockpit view (the windshield has its own), indoors, underwater or under a roof / awning
  {
    const P = G.player, I = G.interiors, cam = G.cam;
    const indoor = I && I.cur && !P.vehicle && I.inside(I.cur, P.pos.x, P.pos.z);
    if (!(G.lensCoverT > 0)) {
      G.lensCoverT = 0.2;
      const cp = G.camera.position;
      G.lensCovered = !!G.world.statics.raycast(cp.x, cp.y, cp.z, 0, 1, 0, 40, _lensHit);
    } else G.lensCoverT -= raw;
    const v = P.vehicle;
    let k = v ? (cam.cockpit ? 0 : 0.85) : cam.fpFoot ? 0.06 : 0.35;
    k *= 1 + Math.max(0, -cam.pitch) * 1.6;
    if (v && v.speed > 22) k *= Math.max(0.35, 1 - (v.speed - 22) / 30);
    const want = !cam.underwater && !indoor && !G.lensCovered ? Math.min(1, (G.atmos.w.rain || 0) * 1.2 * k) : 0;
    gu.uLensRain.value += (want - gu.uLensRain.value) * Math.min(1, raw * 0.6);
  }
  // sun shafts: strongest with a low sun in front of the camera, none at night, under cloud or underwater
  if (R.shafts) {
    const sd = G.atmos.sunDir, cam = G.camera;
    _sunV.copy(sd).multiplyScalar(1000).add(cam.position).project(cam);
    const facing = -(cam.matrixWorld.elements[8] * sd.x + cam.matrixWorld.elements[9] * sd.y + cam.matrixWorld.elements[10] * sd.z);
    const low = 1 - smoothstep(0.25, 0.75, sd.y);
    const onScreen = 1 - smoothstep(1.0, 1.6, Math.max(Math.abs(_sunV.x), Math.abs(_sunV.y)));
    const clear = 1 - Math.min(1, ((G.atmos.w && G.atmos.w.dark) || 0) * 1.4);
    R.shafts.strength = sd.y > -0.02 && facing > 0 && !G.cam.underwater ? smoothstep(0.0, 0.5, facing) * onScreen * (0.35 + 0.65 * low) * smoothstep(-0.02, 0.08, sd.y) * clear * 1.4 : 0;
    R.shafts.mat.uniforms.uSun.value.set(_sunV.x * 0.5 + 0.5, _sunV.y * 0.5 + 0.5);
    gu.uRayCol.value.copy(G.atmos.sun.color).multiplyScalar(0.6);
    // lens flare: the sun in the frame (its visibility, behind buildings or clouds, is measured on the GPU)
    const fl = sd.y > -0.01 && facing > 0 && !G.cam.underwater && !G.cam.cockpit ? smoothstep(0.2, 0.7, facing) * (1 - smoothstep(0.85, 1.05, Math.max(Math.abs(_sunV.x), Math.abs(_sunV.y)))) * clear : 0;
    R.shafts.flare = fl;
    gu.uFlare.value = fl;
    gu.uSunUV.value.set(_sunV.x * 0.5 + 0.5, _sunV.y * 0.5 + 0.5);
    gu.uFlareCol.value.copy(G.atmos.sun.color).lerp(_white, 0.35);
  }
  R.render();
  if (G.photo && G.photo.wantShot) G.photo.saveShot(R.r.domElement);
  if (G.probe && G.player) {
    const P = G.player, v = P.vehicle;
    _probeC.set(v ? v.x : P.pos.x, (v ? v.y : P.pos.y) + 1.4, v ? v.z : P.pos.z);
    G.probe.update(_probeC);
  }
  G.input.endFrame();

  fpsAcc += raw; fpsN++; fpsT += raw;
  if (fpsT > 0.5) {
    G.fps = fpsN / fpsAcc;
    if (G.settings.showFps || location.hash === '#fps') $('fpsMeter').textContent = `${G.fps.toFixed(0)} fps · ${R.r.info.render.calls} draws · ${(R.r.info.render.triangles / 1e6).toFixed(2)}M tris`;
    fpsAcc = 0; fpsN = 0; fpsT = 0;
  }
}

// mode: 'free' | 'story'; chapter: index to (re)play in story mode (null = continue)
// Render every object once with culling off so that all vertex buffers and textures are uploaded and every
// shader (and shadow-depth) variant is compiled while the loading screen is up. Without this the first look
// in a new direction stalls for 50-200 ms ("화면 돌리면 뚝 끊김").
function warmUp(R, scene, camera) {
  const objs = [], hidden = [];
  scene.traverse((o) => {
    if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
      objs.push([o, o.frustumCulled, o.visible, o.isInstancedMesh ? o.count : -1]);
      o.frustumCulled = false; o.visible = true;
      if (o.isInstancedMesh && o.count === 0) o.count = 1;
    } else if (!o.visible) { hidden.push(o); o.visible = true; }
  });
  const rt = new THREE.WebGLRenderTarget(320, 180, { type: THREE.HalfFloatType });
  R.r.shadowMap.needsUpdate = true;
  R.r.setRenderTarget(rt);
  R.r.render(scene, camera);
  R.r.setRenderTarget(null);
  rt.dispose();
  for (const [o, fc, vis, cnt] of objs) { o.frustumCulled = fc; o.visible = vis; if (cnt >= 0) o.count = cnt; }
  for (const o of hidden) o.visible = false;
}

function startPlaying(mode = 'free', chapter = null) {
  $('start').hidden = true;
  $('hud').hidden = false;
  G.mode = 'play';
  G.gameMode = mode;
  if (!G.audio) G.audio = new AudioSys();
  G.audio.init();
  if (G.theme) G.theme.stop(2.2);
  if (G.loader && !G.loader.closed) { G.loader.closed = true; G.loader.destroy(); }
  G.input.lock();
  G.cam.yaw = G.player.heading + Math.PI;
  G.cam.pitch = 0.15;
  const loaded = loadGame();
  if (mode === 'story') {
    G.story = new Story(G.scene);
    const idx = chapter !== null ? chapter : Math.min(G.story.done, CHAPTERS.length - 1);
    if (chapter !== null || G.story.done === 0 || !G.story.finished) {
      const ch = CHAPTERS[idx];
      const P = G.player;
      P.pos.set(ch.start.x, G.world.groundHeight(ch.start.x, ch.start.z), ch.start.z);
      P.heading = ch.start.heading; G.cam.yaw = P.heading + Math.PI;
      setTimeout(() => {
        if (idx === 0 && chapter === null) G.hud.big('솔라라 베이', '마지막 화물', 'story', 4);
        setTimeout(() => G.story.begin(idx), idx === 0 && chapter === null ? 3600 : 400);
      }, 300);
    }
    return;
  }
  if (loaded) G.hud.toast('저장된 게임을 불러왔어요.', 5);
  G.hud.toast('<b>솔라라 베이</b>에 오신 걸 환영합니다! 근처 차에 다가가 <span class="kc">F</span>로 타 보세요.', 7);
  setTimeout(() => G.hud.toast('<span class="kc">T</span> 폰을 열면 차량 소환, 무기, 치트, 날씨를 마음대로 바꿀 수 있어요.', 7), 2500);
  setTimeout(() => G.hud.toast('노란 기둥은 레이스, 하늘색은 배달 일감, 분홍 점은 스턴트 점프대예요. <span class="kc">M</span> 지도', 7), 6000);
}

async function boot() {
  try { G.loader = new Loader(); } catch (e) { console.warn('loader', e); }
  loadSettings();
  fillControls($('startControls'));
  fillControls($('pauseControls'));
  G.q = QUALITY[G.settings.quality] || QUALITY.high;
  for (const b of document.querySelectorAll('#qualityChips .chip')) b.setAttribute('aria-pressed', String(b.dataset.q === G.q.id));

  const app = $('app');
  const R = new Renderer(app);
  R.r.info.autoReset = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(G.settings.fov, window.innerWidth / window.innerHeight, 0.3, 24000);
  G.renderer = R; G.scene = scene; G.camera = camera;
  R.setup(scene, camera, G.q);
  G.input = new Input(R.r.domElement);
  G.input.onUnlock = () => { if (G.mode === 'play' && !G.uiOpen) G.openUI('pause'); };
  window.__G = G;
  window.__PEOPLE = PEOPLE;
  window.__DRS = drs;
  // debug helpers (used for automated visual checks)
  window.__frame = () => frame();
  window.__shot = async (name = 'shot', w = 1280, h = 720) => {
    const r = R.r;
    r.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    R.composer.setSize(w, h);
    R.render();
    const url = r.domElement.toDataURL('image/jpeg', 0.86);
    R.resize();
    await fetch('/__shot?name=' + encodeURIComponent(name), { method: 'POST', body: url });
    return url.length;
  };

  // textured car models download while the city is built (attached to the fleet further down)
  const carModelsP = loadCarModels().catch((e) => { console.warn('car models', e); return null; });
  setLoad(0.04, '폰트와 하늘을 준비하는 중');
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('800 40px "Big Shoulders Display"'),
        document.fonts.load('40px "Black Han Sans"'),
        document.fonts.load('500 20px "IBM Plex Sans KR"'),
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch (e) { /* fonts optional */ }

  G.atmos = new Atmosphere(scene, R.r);
  G.atmos.setQuality(G.q);
  const world = new World(scene);
  G.world = world;
  const steps = world.steps();
  for (let i = 0; i < steps.length; i++) {
    setLoad(0.08 + (i / steps.length) * 0.6, steps[i][0]);
    await nextFrame();
    steps[i][1]();
  }
  // realistic people (Rocketbox avatars + motion capture); procedural humans if the files can't be loaded
  setLoad(0.69, '실사 인물과 모션캡처 동작을 불러오는 중');
  await loadPeople((f) => setLoad(0.69 + f * 0.03, '실사 인물과 모션캡처 동작을 불러오는 중'));
  // street props made with Rodin (procedural stand-ins stay for any that can't be loaded)
  setLoad(0.72, '거리 소품을 놓는 중');
  try {
    const pm = await loadPropModels();
    G.propModels = new PropModels(scene);
    G.propModels.place(pm, G.world.propPlan, G.world.props);
  } catch (e) { console.warn('prop models', e); }
  setLoad(0.73, '차와 사람들을 불러오는 중');
  await nextFrame();
  G.fx = new FX(scene); G.fx.setQuality(G.q);
  G.birds = new Birds(scene, world.blocks, world.statics);
  G.grass = G.q.msaa ? new Grass(scene, world.blocks, world.statics) : null; // (high / ultra)
  G.fleet = new Fleet(scene);
  // street reflections in car paint and glass (medium quality and up)
  if (G.q.ao) {
    const pr = G.probe = new ReflectionProbe(R.r, scene, 128);
    for (const m of world.bdata.meshes) pr.include(m);
    if (world.ground) for (const k of ['road', 'slabs', 'beach', 'ocean', 'swell']) pr.include(world.ground[k]);
    pr.include(G.atmos.sky);
    pr.envPass = G.atmos.skyU.uEnvPass;
    // the sea mirrors the probe too: at night the lit towers and the promenade lamps across the water shimmer on it
    // instead of only the sky (it reads the probe's blurred copy, never the cube face being drawn)
    if (world.ground && world.ground.ocean) { pr.use(world.ground.ocean.material, 0.6); pr.use(world.ground.swell.material, 0.6); }
    for (const t of Object.values(G.fleet.types)) for (const [m, k] of [[t.paintMat, 0.85], [t.doorPaintMat, 0.85], [t.glassMat, 1.0], [t.doorGlassMat, 1.0], [t.trimMatD, 0.5]]) if (m) pr.use(m, k);
  }
  // the textured cars (if they're still on the way, the procedural ones fill in until they arrive)
  setLoad(0.74, '실사 차량 모델을 불러오는 중');
  {
    const cms = await Promise.race([carModelsP, new Promise((r) => setTimeout(() => r(undefined), 15000))]);
    if (cms) G.fleet.attachModels(cms);
    else carModelsP.then((m) => { if (m) G.fleet.attachModels(m); });
  }
  G.helis = new Helis(scene);
  G.jetskis = new JetSkis(scene);
  G.weapons = new Weapons(scene);
  G.player = new Player(scene, START.x, START.z);
  G.player.heading = START.heading;
  G.chars.push(G.player);
  G.cam = new CameraRig(camera);
  G.traffic = new Traffic();
  G.peds = new Peds(scene);
  G.buses = new Buses();
  G.scenes = new Scenes(scene);
  G.police = new Police(scene);
  G.hud = new HUD();
  G.wheel = new WeaponWheel();
  G.photo = new PhotoMode();
  G.feed = new Feed();
  G.hud.init(world);
  G.phone = new Phone();
  G.speech = new Speech();
  G.npcChat = new NpcChat();
  G.shop = new ShopUI();
  G.interiors = world.interiors;
  G.units = world.units;
  G.missions = new Missions(scene);
  G.calls = new Calls();
  // a car waiting for the player
  const welcome = G.fleet.spawn('sports', -714.5, 52, Math.PI, '#ff7448');
  welcome.persistent = true; welcome.keep = true;
  G.mode = 'title';
  updateTitleCamera(0);
  G.atmos.update(0, true);
  G.traffic.populate();
  G.peds.populate();
  setLoad(0.86, '셰이더를 컴파일하는 중');
  await nextFrame();
  G.fleet.sync(camera);
  R.r.compile(scene, camera);
  setLoad(0.93, '도시 전체를 그래픽 카드에 올리는 중');
  await nextFrame();
  // things that only show up later (police / army helicopters, mission pickups) get drawn once too
  const warmExtra = [];
  try {
    const h1 = G.helis.spawn(0, -2400, true), h2 = G.helis.spawnPolice(true);
    warmExtra.push(() => { for (const h of [h1, h2]) { h.dispose(); const i = G.helis.list.indexOf(h); if (i >= 0) G.helis.list.splice(i, 1); } });
    const box = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const dummies = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ emissive: 0x333333, emissiveIntensity: 0.4 }), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false }), new THREE.MeshBasicMaterial()].map((m) => { const d = new THREE.Mesh(box, m); d.position.set(0, -50, 0); scene.add(d); return d; });
    warmExtra.push(() => { for (const d of dummies) scene.remove(d); });
    // every avatar once (police / SWAT / army only show up later): compiles their shaders, uploads textures
    if (PEOPLE.ready) {
      const bodies = Object.keys(AVATARS).map((id, i) => { const b = new RealBody(id, null); b.scene.position.set((i % 6) * 2, -60, Math.floor(i / 6) * 2); scene.add(b.scene); return b; });
      warmExtra.push(() => { for (const b of bodies) b.dispose(); });
    }
  } catch (e) { console.warn('warm extras failed', e); }
  try { warmUp(R, scene, camera); } catch (e) { console.warn('warm-up failed', e); }
  for (const f of warmExtra) { try { f(); } catch (e) { /* ignore */ } }
  setLoad(1, '준비 완료');
  // press-any-key gate: the first gesture also starts audio and the intro theme
  if (G.loader) {
    G.loader.ready(() => {
      try {
        if (!G.audio) G.audio = new AudioSys();
        G.audio.init();
        if (G.audio.ctx && !G.theme) { G.theme = new Theme(G.audio.ctx, G.audio.music, G.audio.white); G.theme.start(2.5); }
      } catch (e) { console.warn('theme', e); }
    });
  }
  $('loadWrap').hidden = true;
  // title: story / free mode + chapter select
  const stDone = (() => { try { return (JSON.parse(localStorage.getItem('solara.story') || 'null') || {}).done || 0; } catch (e) { return 0; } })();
  $('modeBtns').hidden = false;
  $('storySub').textContent = stDone <= 0 ? '새 이야기 시작 · 7개 챕터' : stDone >= CHAPTERS.length ? '엔딩까지 완료 · 챕터 선택 가능' : `이어하기 · 제${stDone + 1}장 ${CHAPTERS[stDone].title}`;
  $('storyBtn').addEventListener('click', () => startPlaying('story'));
  $('freeBtn').addEventListener('click', () => startPlaying('free'));
  const chips = $('chapterChips');
  if (stDone > 0) {
    chips.hidden = false;
    CHAPTERS.forEach((ch, i) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = `${ch.id}. ${ch.title}`;
      b.disabled = i > stDone;
      if (b.disabled) b.style.opacity = '0.35';
      b.addEventListener('click', () => { if (!b.disabled) startPlaying('story', i); });
      chips.appendChild(b);
    });
  }
  $('playBtn').addEventListener('click', () => startPlaying('free'));
  $('resumeBtn').addEventListener('click', () => G.closeUI());
  $('pausePhoneBtn').addEventListener('click', () => G.openUI('phone'));
  for (const b of document.querySelectorAll('#qualityChips .chip')) b.addEventListener('click', () => G.setQuality(b.dataset.q));
  R.r.domElement.addEventListener('click', () => { if (G.mode === 'play' && !G.uiOpen && !G.input.locked) G.input.lock(); });
  R.r.setAnimationLoop(frame);
  // GPU reset (driver / memory): tell the player and reload once the context comes back
  R.r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (G.hud) G.hud.big('그래픽 장치 재시작 중', '잠시만 기다려 주세요', '', 6); }, false);
  R.r.domElement.addEventListener('webglcontextrestored', () => { location.reload(); }, false);
}

boot().catch((e) => {
  console.error(e);
  const t = document.getElementById('loadText');
  if (t) t.textContent = '오류: ' + (e && e.message ? e.message : e);
});
