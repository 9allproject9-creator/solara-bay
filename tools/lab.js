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
    G.fleet.sync(cam, 0);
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
