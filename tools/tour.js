// Dev tool: a fixed "photo tour" through the real game camera for before/after comparisons.
// In the game page console (dev server): await import('/tools/lab.js'); await import('/tools/tour.js');
// await tour('name') -> shots/name.jpg (contact sheet). Each stop: [label, x, z, camYaw, hour, opts]
// opts: car, rain, pitch (camera pitch, + = down), mode (camera mode 0/1/2), heading, each(frame)
window.TOUR = [
  ['downtown day', 52, -42, Math.PI * 0.75, 11.5, {}],
  ['street walk', -620, 41, Math.PI * 0.5, 15, {}],
  ['beach sunset', -712, 120, Math.PI, 18.4, {}],
  ['night neon', 48, 42, Math.PI * 1.25, 22.5, {}],
  ['night drive', -300, 4, Math.PI * 0.5, 21, { car: 'sports' }],
  ['rain night', 150, -3, Math.PI * 0.5, 20.5, { rain: true, car: 'sedan' }],
];
window.tour = async (name = 'tour', W = 480, H = 300, cols = 3) => {
  const G = window.__G, R = G.renderer, r = R.r, P = G.player;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const rows = Math.ceil(window.TOUR.length / cols);
  const c = document.createElement('canvas'); c.width = cols * W; c.height = rows * H;
  const g = c.getContext('2d');
  const W0 = r.domElement.width, H0 = r.domElement.height;
  for (let k = 0; k < window.TOUR.length; k++) {
    const [label, x, z, yaw, hour, o] = window.TOUR[k];
    if (P.vehicle && P.exitVehicle) P.exitVehicle(true);
    G.atmos.setHour(hour); G.atmos.timeFrozen = true;
    if (G.atmos.setWeather) G.atmos.setWeather(o.rain ? 'rain' : 'clear', true);
    P.pos.x = x; P.pos.z = z; if (P.vel) P.vel.set(0, 0, 0);
    if (o.car) {
      const v = G.fleet.spawn(o.car, x, z, yaw + Math.PI);
      P.enterVehicle(v);
      for (let i = 0; i < 200 && P.vehicle !== v; i++) window.__frame();
      if (P.vehicle === v) { v.x = x; v.z = z; v.heading = yaw + Math.PI; }
    }
    const pitch = o.pitch !== undefined ? o.pitch : 0.08;
    if (o.mode !== undefined) G.cam.mode = o.mode;
    if (o.heading !== undefined) P.heading = o.heading;
    G.cam.yaw = yaw; G.cam.pitch = pitch;
    for (let i = 0; i < 90; i++) { G.cam.yaw = yaw; G.cam.pitch = pitch; if (o.each) o.each(i); window.__frame(); }
    g.drawImage(r.domElement, 0, 0, W0, H0, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(label, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
  }
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};
