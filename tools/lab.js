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
