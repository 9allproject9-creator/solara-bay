// Dev tool: animation "pose lab" for the dev server. In the game page console: await import('/tools/lab.js')
// then poseLab([...]) renders labelled frames of the player character into one contact sheet (shots/<name>.jpg).
window.__errs = window.__errs || [];
if (!window.__labErr) { window.__labErr = true; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); }

window.waitReady = async () => {
  const t0 = performance.now();
  while (performance.now() - t0 < 90000) {
    const G = window.__G;
    if (G && G.loader && G.loader.el && G.loader.el.classList.contains('ready')) return true;
    if (G && G.mode === 'play') return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
};
window.startFree = async () => {
  await window.waitReady();
  const G = window.__G;
  if (G.mode !== 'play') {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter' }));
    await new Promise((r) => setTimeout(r, 400));
    document.getElementById('freeBtn').click();
    await new Promise((r) => setTimeout(r, 600));
  }
  G.renderer.r.setAnimationLoop(null);
  G.__fixedDt = 1 / 60;
  for (let i = 0; i < 30; i++) window.__frame();
};
window.restoreLoop = () => { const G = window.__G; G.__fixedDt = 0; G.renderer.r.setAnimationLoop(() => window.__frame()); };

// camLab: free-camera shots of the city (architecture checks), through photo mode with its limits lifted.
// shots: [{ label, pos: [x, y, z], look: [x, y, z], hour, rain, fov, player: [x, z] (default under the camera) }]
window.camLab = async (shots, name, cols = 3, W = 480, H = 300) => {
  const G = window.__G, r = G.renderer.r, P = G.player, ph = G.photo;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const rows = Math.ceil(shots.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  const W0 = r.domElement.width, H0 = r.domElement.height;
  for (let k = 0; k < shots.length; k++) {
    const s = shots[k];
    if (ph.on) ph.exit();
    if (P.vehicle && P.exitVehicle) P.exitVehicle(true);
    G.atmos.setHour(s.hour !== undefined ? s.hour : 12); G.atmos.timeFrozen = true;
    if (G.atmos.setWeather) G.atmos.setWeather(s.rain ? 'rain' : 'clear', true);
    const pp = s.player || [s.pos[0], s.pos[2]];
    P.pos.x = pp[0]; P.pos.z = pp[1]; if (P.vel) P.vel.set(0, 0, 0);
    for (let i = 0; i < 40; i++) window.__frame();   // the world streams in round the player
    ph.enter();
    const dx = s.look[0] - s.pos[0], dy = s.look[1] - s.pos[1], dz = s.look[2] - s.pos[2];
    ph.pos.set(s.pos[0], s.pos[1], s.pos[2]); ph.anchor.set(s.pos[0], s.pos[1], s.pos[2]);
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s.fov || 60;
    for (let i = 0; i < 40; i++) { if (s.tick) s.tick(G, i); window.__frame(); }   // tick: keep a system running in the paused photo mode
    g.drawImage(r.domElement, 0, 0, W0, H0, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
  }
  if (ph.on) ph.exit();
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// interiorLab: shots inside the ground-floor units (world/units.js) through the photo-mode camera.
// shots: [{ label, kind, n (the n-th unit of that kind, default 0), cam: [a, d, y], look: [a, d, y], hour, rain, fov,
// stand: [a, d] (where the player waits, default the back corner), legacy: the old free-standing shops (world/interiors.js) }]. a runs along the storefront (the door side is
// doorA), d inward from the glass, y up from the floor. 'door' / 'back' in cam or look use the unit's own door / back.
window.interiorLab = async (shots, name, opt = {}) => {
  const G = window.__G, r = G.renderer.r, P = G.player, ph = G.photo, U = G.world.units;
  const cols = opt.cols || 3, W = opt.W || 480, H = opt.H || 300;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const rows = Math.ceil(shots.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  const W0 = r.domElement.width, H0 = r.domElement.height, log = [];
  for (let k = 0; k < shots.length; k++) {
    const s = shots[k];
    const list = U.units.filter((u) => u.kind === s.kind && !!u.legacy === !!s.legacy);
    const u = list[(s.n || 0) % Math.max(1, list.length)];
    if (!u) { log.push(s.label + ': no ' + s.kind); continue; }
    if (ph.on) ph.exit();
    if (P.vehicle && P.exitVehicle) P.exitVehicle(true);
    G.atmos.setHour(s.hour !== undefined ? s.hour : 13); G.atmos.timeFrozen = true;
    if (G.atmos.setWeather) G.atmos.setWeather(s.rain ? 'rain' : 'clear', true);
    const st = s.stand || [u.doorA > 0 ? -u.uw / 2 + 0.8 : u.uw / 2 - 0.8, u.ud - 1.0];
    const [sx, sz] = u.P(st[0], st[1]);
    P.pos.x = sx; P.pos.z = sz; if (P.vel) P.vel.set(0, 0, 0);
    for (let i = 0; i < 70; i++) window.__frame();
    const loc = (v) => { const a = v[0] === 'door' ? u.doorA : v[0], d = v[1] === 'back' ? u.ud - 0.6 : v[1]; const [x, z] = u.P(a, d); return [x, 0.12 + (v[2] ?? 1.6), z]; };
    const cp = loc(s.cam || ['door', 0.7, 1.65]), lp = loc(s.look || [0, 'back', 1.4]);
    ph.enter();
    ph.pos.set(cp[0], cp[1], cp[2]); ph.anchor.set(cp[0], cp[1], cp[2]);
    const dx = lp[0] - cp[0], dy = lp[1] - cp[1], dz = lp[2] - cp[2];
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s.fov || 62;
    if (opt.hidePlayer !== false) P.human.root.visible = false;
    for (let i = 0; i < 12; i++) window.__frame();
    const t0 = performance.now(); window.__frame(); const ms = performance.now() - t0;
    const inf = r.info.render;
    log.push(`${s.label}: ${u.kind} '${u.name}' ${u.uw.toFixed(1)}x${u.ud.toFixed(1)} calls ${inf.calls} tris ${(inf.triangles / 1e6).toFixed(2)}M frame ${ms.toFixed(1)}ms`);
    g.drawImage(r.domElement, 0, 0, W0, H0, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
    P.human.root.visible = true;
  }
  if (ph.on) ph.exit();
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', opt.q || 0.86) });
  return log;
};

// poses: [label, Pm, prep(h, P), steps, view ('side'|'front'|'back'|'diag'), dist, who (actor, default player)]
window.poseLab = async (poses, name, cols = 4, W = 400, H = 380) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera;
  G.renderer.r.setAnimationLoop(null);
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const rows = Math.ceil(poses.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  for (let k = 0; k < poses.length; k++) {
    const [label, Pm, prep, steps = 90, view = 'side', dist = 3.3, who] = poses[k];
    const A = who || G.player, h = A.human;
    if (prep) prep(h, A);
    for (let i = 0; i < steps; i++) h.animate(1 / 60, Pm);
    h.root.updateMatrixWorld(true);
    const base = h.root.position;
    const hd = A.heading, fx = Math.sin(hd), fz = Math.cos(hd);
    const dir = view === 'side' ? [fz, -fx] : view === 'front' ? [fx, fz] : view === 'back' ? [-fx, -fz] : [fz * 0.7 + fx * 0.7, -fx * 0.7 + fz * 0.7];
    cam.position.set(base.x + dir[0] * dist, base.y + 1.05, base.z + dir[1] * dist);
    cam.lookAt(base.x, base.y + 0.85, base.z);
    R.render();
    g.drawImage(r.domElement, (k % cols) * W, Math.floor(k / cols) * H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 30);
    g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText(label, (k % cols) * W + 10, Math.floor(k / cols) * H + 22);
  }
  R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// carLab([[label, type, viewAngle (0 = from the front), dist, height, prep(v, G), lookY]], name): parks one car of
// each type at an empty spot and renders it from the given angle (shots/<name>.jpg). prep runs before every
// settling frame (open doors, lights...). The fleet is synced again from the lab camera, so cars near it are drawn
// with their textured models.
window.carLab = async (shots, name, cols = 3, W = 420, H = 300, at = [-640, 110], hour = 13) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(hour); G.atmos.timeFrozen = true;
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const rows = Math.ceil(shots.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  for (let k = 0; k < shots.length; k++) {
    const [label, type, ang = 0.6, dist = 6.5, hgt = 1.6, prep = null, lookY = 0.8] = shots[k];
    const [x, z] = at;
    const v = G.fleet.spawn(type, x, z, 0);
    G.player.pos.x = x + 30; G.player.pos.z = z;
    for (let i = 0; i < 20; i++) { v.x = x; v.z = z; v.heading = 0; if (prep) prep(v, G); window.__frame(); }
    const a = ang + v.heading;
    cam.position.set(v.x + Math.sin(a) * dist, v.y + hgt, v.z + Math.cos(a) * dist);
    cam.lookAt(v.x, v.y + lookY, v.z);
    cam.updateMatrixWorld();
    G.fleet.lodSnap = true; G.fleet.sync(cam, 0);
    R.render();
    g.drawImage(r.domElement, (k % cols) * W, Math.floor(k / cols) * H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 26);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.fillText(label, (k % cols) * W + 8, Math.floor(k / cols) * H + 19);
    if (G.fleet.remove) G.fleet.remove(v); else v.removed = true;
  }
  G.atmos.timeFrozen = false;
  R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// cockpitLab([[type, camMode (2 = driver's eyes), steer, pitch, heading]], name): seats the player in a parked car
// of each type and renders the game camera's view (shots/<name>.jpg)
window.cockpitLab = async (shots, name, W = 560, H = 360, hour = 13, at = [-700, 40]) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera, P = G.player;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(hour); G.atmos.timeFrozen = true;
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const cols = 3, rows = Math.ceil(shots.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  const [x, z] = at;
  for (let k = 0; k < shots.length; k++) {
    const [type, mode, st = 0, pitch = null, heading = 0] = shots[k];
    const v = G.fleet.spawn(type, x, z, heading);
    P.pos.x = x + 3; P.pos.z = z;
    P.enterTarget = v; P.finishEnter();
    G.cam.mode = mode;
    Object.defineProperty(v, 'steer', { get: () => st, set() {}, configurable: true });
    for (let i = 0; i < 120; i++) { v.x = x; v.z = z; v.heading = heading; v.vx = 0; v.vz = 0; if (pitch !== null) G.cam.pitch = pitch; window.__frame(); }
    g.drawImage(r.domElement, (k % cols) * W, Math.floor(k / cols) * H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 26);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif';
    g.fillText(type + ' cam' + mode + ' steer ' + st + (pitch !== null ? ' pitch ' + pitch : ''), (k % cols) * W + 8, Math.floor(k / cols) * H + 19);
    P.vehicle = null; P.state = 'foot'; P.hidden = false; v.driver = null;
    delete v.steer; v.steer = 0;
    if (G.fleet.remove) G.fleet.remove(v); else v.removed = true;
    for (let i = 0; i < 3; i++) window.__frame();
  }
  G.atmos.timeFrozen = false; G.cam.mode = 0;
  R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// dashLab([types], name, { hour, rpm, speed, pitch, crop [x0, x1, y0, y1] as parts of the frame }): the driver's
// view of each type, cut down to the instrument cluster (shots/<name>.jpg); rpm / speed hold the needles
window.dashLab = async (types, name, opt = {}) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera, P = G.player;
  const W = opt.W || 1600, H = opt.H || 1030, hour = opt.hour ?? 22.5, [x, z] = opt.at || [-700, 40];
  const [cx0, cx1, cy0, cy1] = opt.crop || [0.36, 0.68, 0.44, 0.76];
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(hour); G.atmos.timeFrozen = true;
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const cw = Math.round((cx1 - cx0) * W), ch = Math.round((cy1 - cy0) * H), cols = opt.cols || 4, rows = Math.ceil(types.length / cols);
  const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * ch;
  const g = c.getContext('2d');
  for (let k = 0; k < types.length; k++) {
    const type = types[k], ox = (k % cols) * cw, oy = Math.floor(k / cols) * ch;
    const v = G.fleet.spawn(type, x, z, 0);
    if (opt.rpm !== undefined) Object.defineProperty(v, 'rpm', { get: () => opt.rpm, set() {}, configurable: true });
    if (opt.speed !== undefined) Object.defineProperty(v, 'speed', { get: () => opt.speed, set() {}, configurable: true });
    P.pos.x = x + 3; P.pos.z = z; P.enterTarget = v; P.finishEnter();
    G.cam.mode = 2;
    for (let i = 0; i < 100; i++) { v.x = x; v.z = z; v.heading = 0; v.vx = 0; v.vz = 0; G.cam.pitch = opt.pitch ?? 0.3; window.__frame(); }
    g.drawImage(r.domElement, cx0 * W, cy0 * H, cw, ch, ox, oy, cw, ch);
    g.fillStyle = '#000a'; g.fillRect(ox, oy, cw, 24);
    g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.fillText(type, ox + 8, oy + 17);
    P.vehicle = null; P.state = 'foot'; P.hidden = false; v.driver = null;
    delete v.rpm; delete v.speed;
    if (G.fleet.remove) G.fleet.remove(v); else v.removed = true;
    for (let i = 0; i < 3; i++) window.__frame();
  }
  G.atmos.timeFrozen = false; G.cam.mode = 0; R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.88) });
  return name;
};

// bumperLab([[label, type, front, viewAngle, dist, height, lookY, throwSpeed]], name): parks each type, knocks a
// bumper off (dropBumper), lets it fly and settle for `frames`, and renders the car with the piece on the ground
window.bumperLab = async (shots, name, cols = 3, W = 560, H = 380, at = [-640, 110], frames = 210) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera;
  const clear = () => { for (const id in G.fleet.types) { const tr = G.fleet.types[id].tier; if (tr) tr.bits.length = 0; } };
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(13); G.atmos.timeFrozen = true;
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const rows = Math.ceil(shots.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  for (let k = 0; k < shots.length; k++) {
    const [label, type, front, ang, dist, hgt, lookY, speed = 3.2] = shots[k];
    clear();
    const [x, z] = at;
    const v = G.fleet.spawn(type, x, z, 0);
    G.player.pos.x = x + 30; G.player.pos.z = z;
    const s = front ? 1 : -1;
    for (let i = 0; i < frames; i++) {
      v.x = x; v.z = z; v.heading = 0; v.vx = 0; v.vz = 0;
      if (i === 5) { if (front) v.bumperF = 2; else v.bumperR = 2; G.fleet.types[type].tier.dropBumper(v, front, (Math.random() - 0.5) * 1.5, 2.4, speed * s); }
      window.__frame();
    }
    cam.position.set(v.x + Math.sin(ang) * dist, v.y + hgt, v.z + Math.cos(ang) * dist);
    cam.lookAt(v.x, v.y + lookY, v.z + (front ? 1.8 : -1.8));
    cam.updateMatrixWorld();
    G.fleet.lodSnap = true; G.fleet.sync(cam, 0);
    R.render();
    g.drawImage(r.domElement, (k % cols) * W, Math.floor(k / cols) * H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 26);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.fillText(label, (k % cols) * W + 8, Math.floor(k / cols) * H + 19);
    if (G.fleet.remove) G.fleet.remove(v); else v.removed = true;
  }
  clear();
  G.atmos.timeFrozen = false; R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// lodLab(type, name, {dist, fov, hour, steps, ang}): one car seen from dist metres (default 90% of the switch distance)
// through a narrow lens at each stage of the LOD cross-fade (v.lodT held), side by side (shots/<name>.jpg)
window.lodLab = async (type, name, opt = {}) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera;
  // (default spot: the west shore road, seen from over the beach, where nothing stands in the way)
  const { fov = 6, hour = 13, steps = [0, 0.25, 0.5, 0.75, 1], W = 360, H = 240, at = [-700, 0], ang = -0.9, hgt = 2 } = opt;
  const dist = opt.dist || ((G.q && G.q.carLod) || 60) * 0.9;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(hour); G.atmos.timeFrozen = true;
  const fov0 = cam.fov;
  r.setSize(W, H, false); R.composer.setSize(W, H);
  const c = document.createElement('canvas'); c.width = steps.length * W; c.height = H;
  const g = c.getContext('2d');
  const [x, z] = at;
  const v = G.fleet.spawn(type, x, z, 0);
  G.player.pos.x = x + 30; G.player.pos.z = z;
  for (let i = 0; i < 20; i++) { v.x = x; v.z = z; v.heading = 0; window.__frame(); }
  // (the lens after the frames: the game camera sets its own)
  cam.fov = fov; cam.aspect = W / H; cam.updateProjectionMatrix();
  cam.position.set(v.x + Math.sin(ang) * dist, v.y + hgt, v.z + Math.cos(ang) * dist);
  cam.lookAt(v.x, v.y + 0.8, v.z); cam.updateMatrixWorld();
  G.fleet.sync(cam, 0);
  const out = [];
  for (let k = 0; k < steps.length; k++) {
    // (no time passes: the fade holds where it is put)
    v.lodT = steps[k]; v.lodVis = true; G.rawDt = 0;
    G.fleet.sync(cam, 0);
    out.push(v.lodT);
    R.render();
    g.drawImage(r.domElement, k * W, 0);
    g.fillStyle = '#000a'; g.fillRect(k * W, 0, W, 26);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.fillText(type + ' lodT ' + steps[k], k * W + 8, 19);
  }
  if (G.fleet.remove) G.fleet.remove(v); else v.removed = true;
  cam.fov = fov0; cam.updateProjectionMatrix();
  G.atmos.timeFrozen = false;
  R.resize();
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
  return out;
};

// fightSeq(name, { punches: {frame: 1}, caps: [[frame, label]], views: [[dx, dy, dz, lookY]], foe }): the player in
// fists stance throws punches on the given frames (60 per second); each captured frame is drawn from every view
// (offsets from the player, who faces +z), one column per capture (shots/<name>.jpg). foe: a pedestrian 1.2 m in
// front to take the blows.
window.fightSeq = async (name, opt = {}) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera, P = G.player, H = P.human;
  const TW = opt.TW || 300, TH = opt.TH || 360;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(opt.hour ?? 13); G.atmos.timeFrozen = true;
  r.setSize(TW, TH, false); cam.aspect = TW / TH; cam.updateProjectionMatrix(); R.composer.setSize(TW, TH);
  const [x, z] = opt.at || [-640, 110];
  const punches = opt.punches || { 20: 1, 36: 1, 54: 1 };
  const caps = opt.caps || [[19, 'guard'], [23, 'jab .05'], [26, 'jab hit'], [38, 'cross .03'], [44, 'cross hit'], [58, 'hook .07'], [64, 'hook hit'], [75, 'recover']];
  const views = opt.views || [[1.7, 1.35, 2.5, 1.05], [3.0, 1.25, 0.25, 1.0]];
  const c = document.createElement('canvas'); c.width = caps.length * TW; c.height = views.length * TH; const g = c.getContext('2d');
  const last = caps[caps.length - 1][0];
  // the opponent: a pedestrian squared up in front, tough enough not to go down (the punches really land on him)
  let foe = null;
  const Ped = opt.foe && G.peds.list[0] && G.peds.list[0].constructor;
  if (Ped) { foe = G.peds.add(new Ped()); foe.storyId = 'lab'; foe.health = foe.maxHealth = 5000; }
  let ci = 0;
  for (let f = 0; f <= last; f++) {
    P.pos.x = x; P.pos.z = z; P.heading = 0; if (P.vel) { P.vel.x = 0; P.vel.z = 0; }
    H.s.fightT = Math.max(H.s.fightT, 2);
    if (foe) {
      if (f === 0) { foe.pos.set(x, P.pos.y, z + (opt.foe.d || 1.15)); foe.heading = Math.PI; }
      foe.state = 'script'; foe.go = null; foe.pose = 'guard'; foe.faceH = Math.PI; foe.health = 5000;
    }
    if (punches[f]) { const t = H.punch(); if (t >= 0 && foe) P.meleeQ = { t, w: P.weapon }; if (opt.onPunch) opt.onPunch(f, t); }
    if (opt.each) opt.each(f);
    window.__frame();
    while (ci < caps.length && caps[ci][0] === f) {
      views.forEach(([ox, oy, oz, ly], vi) => {
        cam.position.set(P.pos.x + ox, P.pos.y + oy, P.pos.z + oz); cam.lookAt(P.pos.x, P.pos.y + ly, P.pos.z + (opt.lookZ ?? 0.25));
        cam.updateMatrixWorld(); R.render();
        g.drawImage(r.domElement, ci * TW, vi * TH);
      });
      g.fillStyle = '#000a'; g.fillRect(ci * TW, 0, TW, 22); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(caps[ci][1], ci * TW + 6, 16);
      ci++;
    }
  }
  G.atmos.timeFrozen = false; R.resize();
  if (foe) G.peds.remove(foe);
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};

// grabSeq(name, opt): a grapple played out frame by frame (60 per second) with keys pressed for the player on the
// given frames - keys: { frame: 'KeyQ' | 'Space' | 'click' | [...] }, held: { KeyD: [from, to] } (the camera stays
// behind the player, who starts facing +z: D is the player's right) - against a pedestrian standing in front
// (foe: { d, x, tough, state }). npcGrab: the frame that pedestrian reaches for the player instead. Each capture is
// drawn from every view (offsets from the pair's middle at that frame, or from where they started with fixed: true),
// one column per capture (shots/<name>.jpg). Returns the frames on which the grapple's state changed.
window.grabSeq = async (name, opt = {}) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera, P = G.player, I = G.input;
  const TW = opt.TW || 280, TH = opt.TH || 340;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(opt.hour ?? 13); G.atmos.timeFrozen = true;
  const noW = G.cheats.noWanted; G.cheats.noWanted = true;
  r.setSize(TW, TH, false); cam.aspect = TW / TH; cam.updateProjectionMatrix(); R.composer.setSize(TW, TH);
  const [x, z] = opt.at || [-640, 110];
  if (P.weapon.id !== 'fist') P.equip('fist');
  for (let i = 0; i < 900 && (P.isDown || P.getup); i++) window.__frame(); // (still down from the last one: let him get up)
  I.pressed.clear(); I.mPressed[0] = false; // (a press left over from the last run would throw a punch here)
  for (let i = 0; i < 120 && (P.human.s.punch >= 0 || P.meleeQ || P.dodge); i++) window.__frame();
  P.pos.x = x; P.pos.z = z; P.heading = 0; P.vel.set(0, 0, 0); P.health = P.maxHealth; P.counterT = 0;
  const fo = opt.foe || {};
  const foe = G.peds.add(new (G.peds.list[0].constructor)());
  foe.storyId = 'lab'; foe.health = foe.maxHealth = fo.hp || 5000; foe.tough = !!fo.tough;
  foe.pos.set(x + (fo.x || 0), P.pos.y, z + (fo.d ?? 1.0)); foe.heading = Math.PI; foe.vel.set(0, 0, 0);
  const caps = opt.caps, views = opt.views || [[2.7, 1.3, 0, 1.0], [1.5, 1.45, -2.4, 1.0], [-1.7, 1.45, 2.4, 1.05]];
  const keys = opt.keys || {}, held = opt.held || {};
  const c = document.createElement('canvas'); c.width = caps.length * TW; c.height = views.length * TH; const g = c.getContext('2d');
  const last = caps[caps.length - 1][0], log = [];
  const mid0 = { x: (P.pos.x + foe.pos.x) / 2, z: (P.pos.z + foe.pos.z) / 2 };
  let ci = 0, prev = '';
  try {
    for (let f = 0; f <= last; f++) {
      G.cam.yaw = Math.PI;
      if (!P.grab && !P.heldBy) P.human.s.fightT = Math.max(P.human.s.fightT, 2);
      if (!foe.grab && !foe.heldBy && !foe.isDown && !foe.getup) {
        foe.state = fo.state || 'script'; foe.go = null; foe.pose = null; foe.faceH = Math.atan2(P.pos.x - foe.pos.x, P.pos.z - foe.pos.z);
        if (fo.state === 'fight') foe.human.s.fightT = Math.max(foe.human.s.fightT, 2);
      }
      if (opt.npcGrab === f) {
        foe.grab = { v: P, ph: 'reach', t: 0, dur: 0.34, ht: 0, hits: 0, slams: 0, last: null, hit: false, sw: -1, h0: 0, dirH: 0 };
        const s = foe.human.s; s.fightT = Math.max(s.fightT, 1.5); s.punch = -1; s.pp = null;
      }
      for (const k of [].concat(keys[f] || [])) { if (k === 'click') I.mPressed[0] = true; else I.pressed.add(k); }
      for (const [k, [a, b]] of Object.entries(held)) { if (f >= a && f <= b) I.down.add(k); else I.down.delete(k); }
      if (opt.each) opt.each(f, foe);
      window.__frame();
      const pg = P.grab, fg = foe.grab;
      const sig = [pg ? 'P:' + pg.ph : '', fg ? 'F:' + fg.ph : '', foe.heldBy ? 'foeHeld' : '', P.heldBy ? 'Pheld' : '', foe.isDown ? 'foeDown' : '', P.isDown ? 'Pdown' : '',
        P.stunT > 0 ? 'Pstun' : '', foe.staggerT > 0 ? 'foeStag' : '', P.tearT !== undefined ? 'Ptear' : '', foe.tearT !== undefined ? 'foeTear' : ''].filter(Boolean).join(' ');
      const hp = G.hud ? (G.hud.actionPrompt || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : '';
      if (sig + hp !== prev) {
        prev = sig + hp;
        log.push(`${f}: ${sig || '-'} | d ${Math.hypot(foe.pos.x - P.pos.x, foe.pos.z - P.pos.z).toFixed(2)} Ph ${P.heading.toFixed(2)} foeHp ${Math.round(foe.health)} Php ${Math.round(P.health)}${P.held ? ' esc ' + P.held.esc.toFixed(1) + '/' + P.held.need : ''}${hp ? ' [' + hp + ']' : ''}`);
      }
      while (ci < caps.length && caps[ci][0] === f) {
        const m = opt.fixed ? mid0 : { x: (P.pos.x + foe.pos.x) / 2, z: (P.pos.z + foe.pos.z) / 2 };
        views.forEach(([ox, oy, oz, ly], vi) => {
          cam.position.set(m.x + ox, P.pos.y + oy, m.z + oz); cam.lookAt(m.x, P.pos.y + ly, m.z);
          cam.updateMatrixWorld(); R.render();
          g.drawImage(r.domElement, ci * TW, vi * TH);
        });
        g.fillStyle = '#000a'; g.fillRect(ci * TW, 0, TW, 22); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(caps[ci][1], ci * TW + 6, 16);
        ci++;
      }
    }
  } finally {
    for (const k of Object.keys(held)) I.down.delete(k);
    P.grab = null; P.heldBy = null; P.held = null; P.stunT = 0; P.tearT = undefined; P.grapQ = null;
    G.peds.remove(foe);
    G.atmos.timeFrozen = false; G.cheats.noWanted = noW; R.resize();
  }
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return log;
};

// fpLab([[label, { weapon, pitch, yaw, frames, keys: { f: code | 'click' | 'rclick' }, held: { code: [a, b] },
// mb: { 0: [a, b], 2: [a, b] }, foe: true, each(f, P, foe) }], ...], name, { W, H, cols, at, hour }): the player's
// own first-person view (camera mode 2) as the game draws it, one frame per entry, in a contact sheet
window.fpLab = async (shots, name, opt = {}) => {
  const G = window.__G, R = G.renderer, r = R.r, cam = G.camera, P = G.player, I = G.input;
  const W = opt.W || 480, H = opt.H || 300, cols = opt.cols || 3, rows = Math.ceil(shots.length / cols);
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  G.atmos.setHour(opt.hour ?? 13); G.atmos.timeFrozen = true;
  const noW = G.cheats.noWanted; G.cheats.noWanted = true;
  r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); R.composer.setSize(W, H);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H; const g = c.getContext('2d');
  const [x, z] = opt.at || [-640, 110];
  const mode0 = G.cam.mode, log = [];
  let foe = null;
  try {
    for (let k = 0; k < shots.length; k++) {
      const [label, o = {}] = shots[k];
      I.pressed.clear(); I.mPressed[0] = I.mPressed[2] = false; I.mb[0] = I.mb[2] = false; I.down.clear();
      for (let i = 0; i < 600 && (P.isDown || P.getup || P.grab || P.heldBy); i++) window.__frame();
      const wid = o.weapon || 'fist';
      if (!P.inv.has(wid)) P.inv.give(wid, 200);
      if (P.weapon.id !== wid) P.equip(wid);
      P.pos.x = x; P.pos.z = z; P.vel.set(0, 0, 0); P.health = P.maxHealth; P.heading = o.heading ?? 0;
      G.cam.mode = o.mode ?? 2; G.cam.yaw = (o.yaw ?? 0) + Math.PI; G.cam.pitch = o.pitch ?? 0;
      if (o.foe && !foe) {
        foe = G.peds.add(new (G.peds.list[0].constructor)());
        foe.storyId = 'lab'; foe.health = foe.maxHealth = 5000;
      }
      if (foe) {
        foe.hidden = !o.foe;
        foe.pos.set(x + (o.foeX || 0), P.pos.y, z + (o.foeD ?? 1.0)); foe.heading = Math.PI; foe.vel.set(0, 0, 0);
      }
      const n = o.frames ?? 40, keys = o.keys || {}, held = o.held || {}, mb = o.mb || {};
      for (let f = 0; f <= n; f++) {
        G.cam.yaw = (o.yaw ?? 0) + Math.PI; G.cam.pitch = o.pitch ?? 0;
        if (foe && o.foe && !foe.grab && !foe.heldBy && !foe.isDown && !foe.getup) {
          foe.state = 'script'; foe.go = null; foe.pose = null; foe.faceH = Math.atan2(P.pos.x - foe.pos.x, P.pos.z - foe.pos.z);
        }
        for (const kk of [].concat(keys[f] || [])) {
          if (kk === 'click') I.mPressed[0] = true; else if (kk === 'rclick') I.mPressed[2] = true; else I.pressed.add(kk);
        }
        for (const [kk, [a, b]] of Object.entries(held)) { if (f >= a && f <= b) I.down.add(kk); else I.down.delete(kk); }
        for (const [bi, [a, b]] of Object.entries(mb)) I.mb[bi] = f >= a && f <= b;
        if (o.each) o.each(f, P, foe);
        window.__frame();
      }
      g.drawImage(r.domElement, (k % cols) * W, Math.floor(k / cols) * H);
      g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 24);
      g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.fillText(label, (k % cols) * W + 8, Math.floor(k / cols) * H + 17);
      log.push(label + ': near ' + cam.near.toFixed(2) + ' cam ' + cam.position.toArray().map((v) => v.toFixed(2)).join(',') + ' heading ' + P.heading.toFixed(2));
      I.mb[0] = I.mb[2] = false; I.down.clear();
    }
  } finally {
    I.mb[0] = I.mb[2] = false; I.down.clear(); I.pressed.clear();
    if (foe) G.peds.remove(foe);
    G.cam.mode = mode0; G.atmos.timeFrozen = false; G.cheats.noWanted = noW; R.resize();
  }
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return log;
};
