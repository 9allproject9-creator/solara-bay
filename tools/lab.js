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
// frameMs(n): n frames, each waited out on the GPU too (a one-pixel read), median and longest in ms
window.frameMs = (n = 7) => {
  const gl = window.__G.renderer.r.getContext(), px = new Uint8Array(4), t = [];
  for (let i = 0; i < n; i++) { const t0 = performance.now(); window.__frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  return { med: t[Math.floor(n / 2)], max: t[n - 1] };
};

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
    const fv = (v) => (typeof v === 'function' ? v(u) : v);   // cam / look may be worked out from the unit: (u) => [a, d, y]
    const cp = loc(fv(s.cam) || ['door', 0.7, 1.65]), lp = loc(fv(s.look) || [0, 'back', 1.4]);
    ph.enter();
    ph.pos.set(cp[0], cp[1], cp[2]); ph.anchor.set(cp[0], cp[1], cp[2]);
    const dx = lp[0] - cp[0], dy = lp[1] - cp[1], dz = lp[2] - cp[2];
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s.fov || 62;
    if (opt.hidePlayer !== false) P.human.root.visible = false;
    for (let i = 0; i < 12; i++) window.__frame();
    const fm = window.frameMs(opt.frames || 7);
    const inf = r.info.render;
    let line = `${s.label}: ${u.kind} '${u.name}' ${u.uw.toFixed(1)}x${u.ud.toFixed(1)} calls ${inf.calls} tris ${(inf.triangles / 1e6).toFixed(2)}M frame ${fm.med.toFixed(1)}ms (max ${fm.max.toFixed(1)})`;
    g.drawImage(r.domElement, 0, 0, W0, H0, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    if (opt.lum) {
      // mean brightness (sRGB luma, 0-255) of the picture and of its top third (the ceiling)
      const px = g.getImageData((k % cols) * W, Math.floor(k / cols) * H, W, H).data;
      let sum = 0, top = 0, nt = 0;
      for (let i = 0; i < px.length; i += 4) { const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; sum += l; if (i / 4 < W * Math.floor(H / 3)) { top += l; nt++; } }
      line += ` lum ${(sum / (px.length / 4)).toFixed(1)} top ${(top / nt).toFixed(1)}`;
    }
    log.push(line);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
    P.human.root.visible = true;
    await new Promise((res) => setTimeout(res, 0));
  }
  if (ph.on) ph.exit();
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', opt.q || 0.86) });
  return log;
};

// ---------- room layout checks (world/units.js and the fit modules) ----------
// roomScan(u): what stands in a built unit's room, in its own frame (a along the storefront, d inward): the furniture
// and the building as shapes, a floor grid (10 cm) of where a person (radius r) can stand, what can be walked to
// from the street outside the door, and whether the room can be got into any other way than the door
window.roomScan = (u, opt = {}) => {
  const G = window.__G, S = G.world.statics, F = u.F, R = opt.r ?? 0.33, cs = 0.1, yF = 0.15;
  const W2 = u.uw / 2, D = u.ud, back = D - 0.12;
  const loc = (x, z) => { const dx = x - F.ox, dz = z - F.oz; return [dx * F.rx + dz * F.rz, dx * F.ix + dz * F.iz]; };
  const P = (a, d) => [F.ox + F.rx * a + F.ix * d, F.oz + F.rz * a + F.iz * d];
  const toL = (o) => {
    if (o.kind === 'cyl') { const p = loc(o.x, o.z); return { c: true, a: p[0], d: p[1], r: o.r, o, why: o.why || (o.glass ? 'glass' : 'building') }; }
    const p = loc(o.minX, o.minZ), q = loc(o.maxX, o.maxZ);
    return { c: false, a0: Math.min(p[0], q[0]), a1: Math.max(p[0], q[0]), d0: Math.min(p[1], q[1]), d1: Math.max(p[1], q[1]), o, why: o.why || (o.glass ? 'glass' : 'building') };
  };
  const mine = new Set(u.cols || []);
  const furn = (u.cols || []).filter((o) => !o.dead).map(toL);
  const c0 = P(-W2 - 1.5, -3), c1 = P(W2 + 1.5, D + 1.5);
  const bld = S.query(Math.min(c0[0], c1[0]), Math.min(c0[1], c1[1]), Math.max(c0[0], c1[0]), Math.max(c0[1], c1[1]), [])
    .filter((o) => !mine.has(o) && o.maxY > yF + 0.1 && o.minY < yF + 1.7).map(toL);
  const dist = (s, a, d) => (s.c ? Math.hypot(a - s.a, d - s.d) - s.r : Math.hypot(Math.max(s.a0 - a, 0, a - s.a1), Math.max(s.d0 - d, 0, d - s.d1)));
  // the floor grid: margins outside the side / back walls and the sidewalk in front
  const a0g = -W2 - 1.0, d0g = -2.6, nx = Math.ceil((u.uw + 2.0) / cs), nz = Math.ceil((D + 3.6) / cs);
  const A = (i) => a0g + (i + 0.5) * cs, Dd = (j) => d0g + (j + 0.5) * cs;
  const blocked = new Uint8Array(nx * nz);
  for (const s of furn.concat(bld)) {
    const ea0 = (s.c ? s.a - s.r : s.a0) - R, ea1 = (s.c ? s.a + s.r : s.a1) + R, ed0 = (s.c ? s.d - s.r : s.d0) - R, ed1 = (s.c ? s.d + s.r : s.d1) + R;
    const i0 = Math.max(0, Math.floor((ea0 - a0g) / cs)), i1 = Math.min(nx - 1, Math.floor((ea1 - a0g) / cs));
    const j0 = Math.max(0, Math.floor((ed0 - d0g) / cs)), j1 = Math.min(nz - 1, Math.floor((ed1 - d0g) / cs));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!blocked[i * nz + j] && dist(s, A(i), Dd(j)) < R) blocked[i * nz + j] = 1;
  }
  const inRoom = (a, d) => a > -W2 + 0.12 && a < W2 - 0.12 && d > 0.3 && d < back;
  // flood from the street in front of the door (8-way, no cutting corners); shut: the door gap closed off
  const flood = (shut) => {
    const seen = new Uint8Array(nx * nz), q = [];
    const ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && !blocked[i * nz + j] && !(shut && Math.abs(A(i) - u.doorA) < 1.0 && Dd(j) > -0.2 && Dd(j) < 0.45);
    let si = Math.floor((u.doorA - a0g) / cs), sj = Math.floor((-1.3 - d0g) / cs);
    if (!ok(si, sj)) { let best = null, bd = 1e9; for (let i = 0; i < nx; i++) for (let j = 0; j < Math.floor((-0.4 - d0g) / cs); j++) if (ok(i, j)) { const e = Math.hypot(A(i) - u.doorA, Dd(j) + 1.3); if (e < bd) { bd = e; best = [i, j]; } } if (!best || bd > 2.5) return { seen, start: null }; [si, sj] = best; }
    seen[si * nz + sj] = 1; q.push(si * nz + sj);
    for (let h = 0; h < q.length; h++) {
      const i = Math.floor(q[h] / nz), j = q[h] % nz;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ii = i + di, jj = j + dj;
        if (!ok(ii, jj) || seen[ii * nz + jj]) continue;
        if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue;
        seen[ii * nz + jj] = 1; q.push(ii * nz + jj);
      }
    }
    return { seen, start: [si, sj] };
  };
  const open = flood(false), shut = flood(true);
  return { u, R, cs, W2, D, back, furn, bld, dist, nx, nz, a0g, d0g, A, Dd, blocked, inRoom, reach: open.seen, start: open.start, shutReach: shut.seen };
};

// layoutCheck({ kinds, legacy, per, ids, alt, r, tol, pocket }): builds rooms away from the player - every unit, or
// only these kinds / the old shops (legacy) / the first `per` of each kind / ids (indexes into units) - and checks
// the layout. alt: n other seeds per unit as well (layout bugs that the map's own seeds happen not to show). Kinds of
// finding:
//  overlap  two pieces of furniture whose collision boxes overlap more than tol (2 cm)
//  wall     furniture poking into the building (walls, the storefront glass)
//  door     the way in from the street is blocked outside the door
//  counter  no walking from the door to the counter's prompt spot (counter.a, counter.d - 1)
//  spot     a standing customer inside furniture or a wall, a seated one outside the room
//  staff    the clerk's spot inside furniture
//  leak     the room can be got into other than through the door (a gap in the building's collision)
//  pocket   free floor of pocket m² (1.0) or more that cannot be walked to from the door (not staff-only floor the
//           room shuts off on purpose: u.closed)
// Returns { checked, ms, counts, issues: [{ id, kind, seed, size, type, msg, at }] }.
window.layoutCheck = async (opt = {}) => {
  const G = window.__G, U = G.world.units;
  const tol = opt.tol ?? 0.02, pocketMin = opt.pocket ?? 1.0;
  let list = U.units.filter((u) => (!opt.kinds || opt.kinds.includes(u.kind)) && (opt.legacy === undefined || !!u.legacy === !!opt.legacy));
  if (opt.ids) list = list.filter((u) => opt.ids.includes(U.units.indexOf(u)));
  if (opt.per) { const n = {}; list = list.filter((u) => { const key = u.kind + (u.legacy ? 'L' : ''); n[key] = (n[key] || 0) + 1; return n[key] <= opt.per; }); }
  const issues = [], counts = {}, t0 = performance.now();
  let checked = 0, built = 0;
  const f2 = (v) => v.toFixed(2);
  U.dbg.tag = true;
  try {
    for (const u of list) {
      const seeds = [u.seed];
      if (!u.built) for (let i = 0; i < (opt.alt || 0); i++) seeds.push((u.seed * 7919 + 104729 * (i + 1)) % 1000000007);
      for (const seed of seeds) {
        const was = u.built, snap = was ? null : Object.assign({}, u);
        const add = (type, msg, at) => { counts[type] = (counts[type] || 0) + 1; issues.push({ id: U.units.indexOf(u), kind: u.kind + (u.legacy ? '(old)' : ''), seed, size: u.uw.toFixed(1) + 'x' + u.ud.toFixed(1), type, msg, at }); };
        try {
          if (!was) { u.seed = seed; U.build(u); built++; }
          while (u.later) U.stock(1e9);
          const s = window.roomScan(u, opt), { furn, bld, dist, inRoom, nz, A, Dd, reach, shutReach, blocked, nx, W2, back } = s;
          checked++;
          // furniture against furniture / the building
          const over = (p, q) => {
            if (!p.c && !q.c) { const oa = Math.min(p.a1, q.a1) - Math.max(p.a0, q.a0), od = Math.min(p.d1, q.d1) - Math.max(p.d0, q.d0); return oa > 0 && od > 0 ? Math.min(oa, od) : 0; }
            if (p.c && q.c) return p.r + q.r - Math.hypot(p.a - q.a, p.d - q.d);
            const c = p.c ? p : q, b = p.c ? q : p;
            if (c.a > b.a0 && c.a < b.a1 && c.d > b.d0 && c.d < b.d1) return c.r + Math.min(c.a - b.a0, b.a1 - c.a, c.d - b.d0, b.d1 - c.d);
            return c.r - Math.hypot(c.a - Math.max(b.a0, Math.min(c.a, b.a1)), c.d - Math.max(b.d0, Math.min(c.d, b.d1)));
          };
          const mid = (p) => (p.c ? [p.a, p.d] : [(p.a0 + p.a1) / 2, (p.d0 + p.d1) / 2]);
          for (let i = 0; i < furn.length; i++) {
            for (let j = i + 1; j < furn.length; j++) {
              const o = over(furn[i], furn[j]);
              if (o > tol) add('overlap', `${furn[i].why} [${mid(furn[i]).map(f2)}] x ${furn[j].why} [${mid(furn[j]).map(f2)}] by ${f2(o)}`, mid(furn[i]));
            }
            for (const b of bld) { const o = over(furn[i], b); if (o > tol) add('wall', `${furn[i].why} [${mid(furn[i]).map(f2)}] into ${b.why} by ${f2(o)}`, mid(furn[i])); }
          }
          if (!s.start) add('door', 'nowhere to stand in front of the door');
          // the counter's prompt spot
          if (u.counter && s.start) {
            const ta = u.counter.a, td = u.counter.d - 1.0;
            let bd = 1e9;
            for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (reach[i * nz + j]) bd = Math.min(bd, Math.hypot(A(i) - ta, Dd(j) - td));
            if (bd > 0.6) add('counter', `counter prompt spot [${f2(ta)}, ${f2(td)}] ${bd > 100 ? 'unreachable' : f2(bd) + ' m from where one can walk'}`, [ta, td]);
          }
          // customers and the clerk
          const clear = (a, d) => { let m = 1e9, w = ''; for (const sh of furn.concat(bld)) { const e = dist(sh, a, d); if (e < m) { m = e; w = sh.why; } } return [m, w]; };
          for (const sp of u.spots || []) {
            const inside = sp.a > -W2 + 0.27 && sp.a < W2 - 0.27 && sp.d > 0.45 && sp.d < back - 0.15;
            if (!inside) { add('spot', `${sp.sit ? 'seated' : 'standing'} customer (${sp.pose || '-'}) outside the room [${f2(sp.a)}, ${f2(sp.d)}]`, [sp.a, sp.d]); continue; }
            if (sp.sit || sp.run) continue;   // (a runner is held on the treadmill's belt like a seated one on the seat)
            const [m, w] = clear(sp.a, sp.d);
            if (m < s.R - 0.06) add('spot', `standing customer (${sp.pose || '-'}${sp.run ? ', run' : ''}) [${f2(sp.a)}, ${f2(sp.d)}] ${f2(m)} m from ${w}`, [sp.a, sp.d]);
          }
          if (u.staff) { const [m, w] = clear(u.staff.a, u.staff.d); if (m < s.R - 0.08) add('staff', `clerk spot [${f2(u.staff.a)}, ${f2(u.staff.d)}] ${f2(m)} m from ${w}`, [u.staff.a, u.staff.d]); }
          // other ways in; floor nobody can walk to
          let leak = null;
          for (let i = 0; i < nx && !leak; i++) for (let j = 0; j < nz; j++) if (shutReach[i * nz + j] && inRoom(A(i), Dd(j))) { leak = [A(i), Dd(j)]; break; }
          if (leak) add('leak', `the room can be walked into at [${leak.map(f2)}] with the door shut`, leak);
          const seen = new Uint8Array(nx * nz);
          for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
            const k0 = i * nz + j;
            if (seen[k0] || blocked[k0] || reach[k0] || !inRoom(A(i), Dd(j))) continue;
            const q = [k0]; seen[k0] = 1; let sa = 0, sd = 0;
            for (let h = 0; h < q.length; h++) {
              const ii = Math.floor(q[h] / nz), jj = q[h] % nz; sa += A(ii); sd += Dd(jj);
              for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const a = ii + di, b = jj + dj, kk = a * nz + b;
                if (a < 0 || b < 0 || a >= nx || b >= nz || seen[kk] || blocked[kk] || reach[kk] || !inRoom(A(a), Dd(b))) continue;
                seen[kk] = 1; q.push(kk);
              }
            }
            const area = q.length * s.cs * s.cs;
            // (staff-only floor the room closes off on purpose - u.closed rects - doesn't count)
            let shut = 0;
            for (const kk of q) { const a = A(Math.floor(kk / nz)), d = Dd(kk % nz); if ((u.closed || []).some((c) => a >= c[0] && a <= c[1] && d >= c[2] && d <= c[3])) shut++; }
            if (area >= pocketMin && shut < q.length * 0.8) add('pocket', `${area.toFixed(1)} m² of floor round [${f2(sa / q.length)}, ${f2(sd / q.length)}] cannot be walked to`, [sa / q.length, sd / q.length]);
          }
        } catch (e) { add('error', String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
        if (!was && u.built) U.drop(u);
        if (snap) { for (const key of Object.keys(u)) if (!(key in snap)) delete u[key]; Object.assign(u, snap); }
      }
      if (checked % 12 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  } finally { U.dbg.tag = false; }
  return { checked, built, ms: Math.round(performance.now() - t0), counts, issues };
};

// layoutMap(ids, name, { cols, px, alt }): top-down maps of built rooms (units[id]) from roomScan - floor that can be
// walked to (green), free but cut off (orange), furniture (grey, labelled overlaps red), the building (dark), customers
// (blue, hollow = seated), the clerk (purple), the counter prompt spot (red cross), the door (yellow)
window.layoutMap = async (ids, name, opt = {}) => {
  const G = window.__G, U = G.world.units, px = opt.px || 28, cols = opt.cols || 3;
  const items = ids.map((x) => (Array.isArray(x) ? x : [x, null]));
  const cw = 22 * px + 20, ch = 17 * px + 34, rows = Math.ceil(items.length / cols);
  const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * ch;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  U.dbg.tag = true;
  try {
    for (let n = 0; n < items.length; n++) {
      const [id, seed] = items[n], u = U.units[id];
      const was = u.built, snap = was ? null : Object.assign({}, u);
      try {
        if (!was) { if (seed !== null) u.seed = seed; U.build(u); }
        while (u.later) U.stock(1e9);
        const s = window.roomScan(u, opt), ox = (n % cols) * cw + 10, oy = Math.floor(n / cols) * ch + 26;
        // a to the right, d downward (the street at the top); nothing drawn outside this map's own cell
        const X = (a) => ox + (a - s.a0g) * px, Y = (d) => oy + (d - s.d0g) * px;
        g.save(); g.beginPath(); g.rect((n % cols) * cw, Math.floor(n / cols) * ch, cw, ch); g.clip();
        for (let i = 0; i < s.nx; i++) for (let j = 0; j < s.nz; j++) {
          const k = i * s.nz + j, a = s.A(i), d = s.Dd(j);
          g.fillStyle = s.blocked[k] ? (s.inRoom(a, d) ? '#e4e4e4' : '#f4f4f4') : s.reach[k] ? '#bfe8b0' : s.inRoom(a, d) ? '#ffb347' : '#fafafa';
          g.fillRect(X(a - s.cs / 2), Y(d - s.cs / 2), s.cs * px + 0.5, s.cs * px + 0.5);
        }
        const shape = (sh, fill, stroke) => {
          g.beginPath();
          if (sh.c) g.arc(X(sh.a), Y(sh.d), sh.r * px, 0, Math.PI * 2); else g.rect(X(sh.a0), Y(sh.d0), (sh.a1 - sh.a0) * px, (sh.d1 - sh.d0) * px);
          if (fill) { g.fillStyle = fill; g.fill(); }
          if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
        };
        for (const b of s.bld) shape(b, b.why === 'glass' ? '#9ac7dbaa' : '#555', null);
        for (const f of s.furn) shape(f, '#8a8a8acc', '#333');
        g.strokeStyle = '#000'; g.lineWidth = 1; g.strokeRect(X(-s.W2 + 0.12), Y(0.3), (s.W2 * 2 - 0.24) * px, (s.back - 0.3) * px);
        g.fillStyle = '#f5c400'; g.fillRect(X(u.doorA - 0.95), Y(0.0), 1.9 * px, 0.3 * px);
        for (const sp of u.spots || []) { g.beginPath(); g.arc(X(sp.a), Y(sp.d), 0.25 * px, 0, Math.PI * 2); if (sp.sit) { g.strokeStyle = '#1f5fd1'; g.lineWidth = 2; g.stroke(); } else { g.fillStyle = '#1f5fd1'; g.fill(); } }
        if (u.staff) { g.beginPath(); g.arc(X(u.staff.a), Y(u.staff.d), 0.25 * px, 0, Math.PI * 2); g.fillStyle = '#9b30d9'; g.fill(); }
        if (u.counter) { const ta = u.counter.a, td = u.counter.d - 1; g.strokeStyle = '#e00'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(ta) - 6, Y(td) - 6); g.lineTo(X(ta) + 6, Y(td) + 6); g.moveTo(X(ta) + 6, Y(td) - 6); g.lineTo(X(ta) - 6, Y(td) + 6); g.stroke(); }
        if (opt.mark) for (const m of opt.mark.filter((m) => m.id === id && (seed === null || m.seed === seed))) if (m.at) { g.strokeStyle = '#e00'; g.lineWidth = 2; g.beginPath(); g.arc(X(m.at[0]), Y(m.at[1]), 0.5 * px, 0, Math.PI * 2); g.stroke(); }
        g.fillStyle = '#000'; g.font = 'bold 13px sans-serif';
        g.fillText(`#${id} ${u.kind}${u.legacy ? '(old)' : ''} ${u.uw.toFixed(1)}x${u.ud.toFixed(1)} seed ${u.seed}`, ox, oy - 8);
        g.restore();
      } catch (e) { console.warn('layoutMap', id, e); }
      if (!was && u.built) U.drop(u);
      if (snap) { for (const key of Object.keys(u)) if (!(key in snap)) delete u[key]; Object.assign(u, snap); }
    }
  } finally { U.dbg.tag = false; }
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.9) });
  return name;
};

// ---------- room build timing ----------
const bigShops = (U, kinds, per) => {
  const n = {}, out = [];
  for (const u of U.units) { if (!kinds.includes(u.kind) || u.built) continue; const k = u.kind + (u.legacy ? 'L' : ''); n[k] = (n[k] || 0) + 1; if (n[k] <= per) out.push(u); }
  return out;
};
const stats = (a) => { const s = a.slice().sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0; return { n: s.length, med: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1), over33: s.filter((v) => v > 33).length, over16: s.filter((v) => v > 16.7).length }; };

// buildStress({ kinds, per, rounds }): the unit system alone (no drawing), the way the game drives it - a frame runs
// the stock (4 ms), every 18th frame (0.3 s) one room is built or dropped - over big shops again and again: the time
// of each frame's unit work, garbage collection pauses included
window.buildStress = async (opt = {}) => {
  const U = window.__G.world.units, kinds = opt.kinds || ['liquor', 'store', 'arcade', 'guns', 'pharmacy'];
  const list = bigShops(U, kinds, opt.per || 3), frames = [], builds = [], drops = [], slow = [];
  const heap0 = performance.memory ? performance.memory.usedJSHeapSize : 0, t00 = performance.now(), b0 = U.dbg && U.dbg.bytes;
  let f = 0;
  const frame = (what, fn) => { const t0 = performance.now(); fn(); U.stock(4); const ms = performance.now() - t0; frames.push(ms); if (ms > 33) slow.push(`${what} ${ms.toFixed(0)}`); f++; return ms; };
  for (let r = 0; r < (opt.rounds || 3); r++) {
    for (const u of list) {
      builds.push(frame('build ' + u.kind + (u.legacy ? '(old)' : ''), () => U.build(u)));
      for (let i = 0; i < 17; i++) frame('stock', () => {});
      while (u.later) frame('stock', () => {});
      const drop = U.active.find((v) => v !== u && list.includes(v));
      if (drop) drops.push(frame('drop', () => U.drop(drop)));
      for (let i = 0; i < 17; i++) frame('idle', () => {});
      if (f % 60 < 36) await new Promise((res) => setTimeout(res, 0));
    }
  }
  for (const u of list) if (u.built) U.drop(u);
  // typed arrays allocated for the interiors per build (room + stock), MB (units.js DBG.bytes; not in older builds)
  const allocMB = b0 !== undefined ? +((U.dbg.bytes - b0) / 1e6 / Math.max(1, builds.length)).toFixed(1) : null;
  return { shops: list.length, frames: stats(frames), builds: stats(builds), drops: stats(drops), slow: slow.slice(0, 30), heapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize - heap0) / 1e6) : null, allocMBperBuild: allocMB, s: Math.round((performance.now() - t00) / 1000) };
};

// hopStress({ kinds, per, hops, frames }): the whole game, frame by frame (fixed dt), the player put down outside one
// big shop after another (each far from the last): every frame's time and the unit system's own part of it
window.hopStress = async (opt = {}) => {
  const G = window.__G, U = G.world.units, P = G.player;
  G.renderer.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const list = bigShops(U, opt.kinds || ['liquor', 'store', 'arcade', 'guns', 'pharmacy'], opt.per || 4);
  // order: each next one far from the last
  const order = [list.shift()];
  while (list.length) { const l = order[order.length - 1]; list.sort((a, b) => Math.hypot(b.center.x - l.center.x, b.center.z - l.center.z) - Math.hypot(a.center.x - l.center.x, a.center.z - l.center.z)); order.push(list.shift()); }
  const orig = U.update; let uMs = 0;
  U.update = function (dt) { const t0 = performance.now(); orig.call(this, dt); uMs += performance.now() - t0; };
  const all = [], unit = [], settled = [], slow = [], gcs = [];
  const heap = () => (performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0), h00 = heap();
  let hMax = h00;
  try {
    for (let h = 0; h < Math.min(opt.hops || 16, order.length); h++) {
      const u = order[h], [x, z] = u.P(u.doorA, -2.2);
      P.pos.set(x, 0.3, z); P.vel.set(0, 0, 0);
      for (let i = 0; i < (opt.frames || 90); i++) {
        const h0 = heap();
        uMs = 0; const t0 = performance.now(); window.__frame(); const ms = performance.now() - t0;
        const h1 = heap(); hMax = Math.max(hMax, h1);
        // the heap shrinking by more than 8 MB within a frame: a garbage collection ran in it
        if (h1 < h0 - 8) gcs.push(`${(h0 - h1).toFixed(0)} MB in ${ms.toFixed(0)} ms`);
        all.push(ms); unit.push(uMs); if (i >= 20) settled.push(ms);
        if (uMs > 33 || ms > 33) slow.push(`${u.kind}${u.legacy ? '(old)' : ''} f${i} unit ${uMs.toFixed(0)} / frame ${ms.toFixed(0)}`);
        if (i % 30 === 29) await new Promise((res) => setTimeout(res, 0));   // (long runs: let the page breathe)
      }
    }
  } finally { U.update = orig; }
  return { hops: Math.min(opt.hops || 16, order.length), frame: stats(all), frameAfter20: stats(settled), unit: stats(unit), slow: slow.slice(0, 30), gcInFrames: gcs.slice(0, 30), heapMB: [Math.round(h00), Math.round(hMax), Math.round(heap())] };
};

// arriveLab(cases): the player turns up at a shop at once - a save loaded inside it, a teleport, a car pulling up at
// the door: frames until its room is built and until all its stock is on the shelves, the longest frame meanwhile.
// cases: [{ label, kind, legacy, n, at: 'inside' | 'door' }]
window.arriveLab = async (cases) => {
  const G = window.__G, U = G.world.units, P = G.player;
  G.renderer.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const out = [];
  for (const c of cases) {
    const list = U.units.filter((u) => u.kind === c.kind && !!u.legacy === !!c.legacy), u = list[(c.n || 0) % list.length];
    P.pos.set(u.center.x + 300, 0.3, u.center.z + 300); P.vel.set(0, 0, 0);
    for (let i = 0; i < 200 && u.built; i++) window.__frame();
    for (let i = 0; i < 30; i++) window.__frame();
    const [x, z] = c.at === 'door' ? u.P(u.doorA, -1.6) : u.P(u.doorA * 0.5, u.ud * 0.45);
    P.pos.set(x, 0.3, z); P.vel.set(0, 0, 0);
    let fRoom = -1, fStock = -1, maxMs = 0, maxEmpty = 0;
    for (let f = 0; f < 400 && fStock < 0; f++) {
      const t0 = performance.now(); window.__frame(); const ms = performance.now() - t0;
      maxMs = Math.max(maxMs, ms);
      if (fRoom < 0 && u.built) fRoom = f;
      else if (fRoom >= 0) maxEmpty = Math.max(maxEmpty, ms);
      if (fRoom >= 0 && !u.later) fStock = f;
    }
    await new Promise((res) => setTimeout(res, 0));
    out.push(`${c.label}: room at frame ${fRoom}, stock done at ${fStock} (${fStock - fRoom} frames of empty shelves), longest frame ${maxMs.toFixed(0)} ms`);
  }
  return out;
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

// ---------- Round 24 before / after shot sets (interiorLab shots; same cameras every time) ----------
{
  const wallSide = (u) => Math.sign(u.doorA) * (u.uw / 2 - 0.12);
  const guns = [], bottles = [];
  for (const n of [0, 1]) guns.push(
    { label: `총포상 ${n + 1} 문에서`, kind: 'guns', legacy: true, n, cam: ['door', 0.8, 1.65], look: [0, 'back', 1.4] },
    { label: `총포상 ${n + 1} 천장`, kind: 'guns', legacy: true, n, cam: [0, 2.0, 1.5], look: [0, 7.0, 4.0] },
    { label: `총포상 ${n + 1} 장총 벽`, kind: 'guns', legacy: true, n, cam: [0, 6.0, 1.6], look: [0, 'back', 2.2] },
    { label: `총포상 ${n + 1} 유리 진열장`, kind: 'guns', legacy: true, n, cam: [0, 7.2, 1.55], look: [0, 8.7, 0.95] });
  for (const n of [0, 1]) bottles.push(
    { label: `주류점 ${n + 1} 와인 벽`, kind: 'liquor', n, cam: (u) => [wallSide(u) - Math.sign(u.doorA) * 1.25, 3.0, 1.45], look: (u) => [wallSide(u), 3.5, 1.15] },
    { label: `주류점 ${n + 1} 위스키 벽`, kind: 'liquor', n, cam: (u) => [-Math.sign(u.doorA) * (u.uw * 0.25), u.ud - 2.0, 1.55], look: (u) => [-Math.sign(u.doorA) * (u.uw * 0.25), u.ud - 0.1, 1.35] },
    { label: `편의점 ${n + 1} 냉장고`, kind: 'store', n, cam: (u) => [0.3, u.ud - 2.1, 1.5], look: (u) => [0.0, u.ud - 0.1, 1.15] });
  const overview = [
    { label: '편의점', kind: 'store', n: 0 }, { label: '주류점', kind: 'liquor', n: 0 }, { label: '약국', kind: 'pharmacy', n: 0 },
    { label: '옷가게', kind: 'clothes', n: 0 }, { label: '오락실', kind: 'arcade', n: 0, hour: 21 }, { label: '카페', kind: 'cafe', n: 0 },
    { label: '총포상(예전)', kind: 'guns', legacy: true, n: 0 }, { label: '안전가옥(예전)', kind: 'safehouse', legacy: true, n: 0 }, { label: '편의점(예전)', kind: 'store', legacy: true, n: 0 },
  ];
  // every kind with an open (exposed) ceiling, from the door looking up the room
  const ceilings = [['cafe', '카페'], ['gym', '헬스장'], ['tattoo', '타투샵'], ['surf', '서핑숍'], ['arcade', '오락실'], ['bar', '바']]
    .map(([kind, ko]) => ({ label: `${ko} 천장`, kind, n: 0, cam: ['door', 0.9, 1.6], look: [0, 'back', 3.1], hour: kind === 'arcade' || kind === 'bar' ? 21 : 13 }));
  // R24.perf('bottles'): the same cameras as a set, frame time only (min and median of n frames: min is the one
  // least disturbed by other tabs sharing the GPU), for A/B runs against dist/before.html
  const perf = async (set, n = 25) => {
    const G = window.__G, P = G.player, ph = G.photo, U = G.world.units, out = [];
    G.renderer.r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
    for (const s of window.R24[set]) {
      const list = U.units.filter((u) => u.kind === s.kind && !!u.legacy === !!s.legacy), u = list[(s.n || 0) % Math.max(1, list.length)];
      if (!u) continue;
      if (ph.on) ph.exit();
      G.atmos.setHour(s.hour !== undefined ? s.hour : 13); G.atmos.timeFrozen = true;
      const st = s.stand || [u.doorA > 0 ? -u.uw / 2 + 0.8 : u.uw / 2 - 0.8, u.ud - 1.0];
      [P.pos.x, P.pos.z] = u.P(st[0], st[1]);
      for (let i = 0; i < 70; i++) window.__frame();
      const fv = (v) => (typeof v === 'function' ? v(u) : v);
      const loc = (v) => { const a = v[0] === 'door' ? u.doorA : v[0], d = v[1] === 'back' ? u.ud - 0.6 : v[1]; const [x, z] = u.P(a, d); return [x, 0.12 + (v[2] ?? 1.6), z]; };
      const cp = loc(fv(s.cam) || ['door', 0.7, 1.65]), lp = loc(fv(s.look) || [0, 'back', 1.4]);
      ph.enter(); ph.pos.set(...cp); ph.anchor.set(...cp);
      ph.yaw = Math.atan2(-(lp[0] - cp[0]), -(lp[2] - cp[2])); ph.pitch = Math.atan2(lp[1] - cp[1], Math.hypot(lp[0] - cp[0], lp[2] - cp[2])); ph.roll = 0; ph.fov = s.fov || 62;
      P.human.root.visible = false;
      for (let i = 0; i < 12; i++) window.__frame();
      const gl = G.renderer.r.getContext(), px = new Uint8Array(4), t = [];
      for (let i = 0; i < n; i++) { const t0 = performance.now(); window.__frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b);
      out.push(`${s.label}: min ${t[0].toFixed(1)} med ${t[n >> 1].toFixed(1)}`);
      P.human.root.visible = true;
      await new Promise((res) => setTimeout(res, 0));
    }
    if (ph.on) ph.exit();
    G.atmos.timeFrozen = false;
    return out;
  };
  window.R24 = {
    guns, bottles, overview, ceilings, perf,
    // r24shots('guns', 'after'): shoots a set (with brightness) as shots/r24_<set>_<tag>.jpg
    shoot: (set, tag) => window.interiorLab(window.R24[set], `r24_${set}_${tag}`, set === 'guns' ? { cols: 4, W: 400, H: 300, lum: true } : set === 'bottles' ? { cols: 3, W: 480, H: 320, lum: true } : { cols: 3, W: 480, H: 300, lum: true }),
  };
}

// sitLab: the player sits down on seats (world/seats.js): placed beside one, C pressed, the sit played out, a photo
// from in front. cases: [{ label, kind (seat kind), unit (a shop kind: its seats), legacy, n (n-th unit / seat),
// where: 'shelter' | 'deck' | 'street' (outdoor seats), hour, cam: [ahead, up, side] (from the seat), frames }]
// Returns per case: the state reached, how far the hips ended from the seat point, the seat.
window.sitLab = async (cases, name, opt = {}) => {
  const G = window.__G, r = G.renderer.r, P = G.player, ph = G.photo, I = G.input;
  const cols = opt.cols || 3, W = opt.W || 480, H = opt.H || 360;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const c = document.createElement('canvas'); c.width = cols * W; c.height = Math.ceil(cases.length / cols) * H;
  const g = c.getContext('2d'), W0 = r.domElement.width, H0 = r.domElement.height, out = [];
  const allSeats = () => { const l = []; for (const cell of G.world.seats.grid.values()) for (const q of cell) l.push(q); return l; };
  for (let k = 0; k < cases.length; k++) {
    const s0 = cases[k];
    if (ph.on) ph.exit();
    if (P.vehicle && P.exitVehicle) P.exitVehicle(true);
    if (P.state === 'sit') { P.leaveSeat(); P.state = 'foot'; }
    G.atmos.setHour(s0.hour ?? 13); G.atmos.timeFrozen = true;
    let seat = null;
    if (s0.unit) {
      const us = G.world.units.units.filter((u) => u.kind === s0.unit && !!u.legacy === !!s0.legacy);
      const u = us[s0.n || 0];
      if (!u) { out.push({ label: s0.label, err: 'no unit' }); continue; }
      P.pos.set(u.center.x, 0.15, u.center.z); P.vel.set(0, 0, 0);
      for (let i = 0; i < 25; i++) window.__frame();
      const list = (G.world.seats.owned.get(u) || []).filter((q) => (!s0.kind || q.kind === s0.kind) && G.world.seats.free(q, P));
      seat = list[s0.i || 0];
    } else {
      const list = allSeats().filter((q) => (!s0.kind || q.kind === s0.kind) && (s0.where === 'shelter' ? !!q.shelter : s0.where === 'deck' ? q.y > 50 : s0.where === 'street' ? !q.shelter && !q.owner && q.y < 5 : true));
      list.sort((a, b) => (a.x - (s0.near ? s0.near[0] : 0)) ** 2 + (a.z - (s0.near ? s0.near[1] : 0)) ** 2 - (b.x - (s0.near ? s0.near[0] : 0)) ** 2 - (b.z - (s0.near ? s0.near[1] : 0)) ** 2);
      seat = list[s0.n || 0];
      if (seat) { P.pos.set(seat.x, seat.y, seat.z); P.vel.set(0, 0, 0); for (let i = 0; i < 30; i++) window.__frame(); }
    }
    if (!seat) { out.push({ label: s0.label, err: 'no seat' }); continue; }
    const h = seat.h ?? 0, sp = P.standPoint(seat, h);
    const ax = sp.x - seat.x, az = sp.z - seat.z, al = Math.hypot(ax, az) || 1;
    const back = s0.back ?? 0.15;
    P.pos.set(sp.x + (ax / al) * back, seat.y + 0.02, sp.z + (az / al) * back); P.vel.set(0, 0, 0);
    P.heading = Math.atan2(-ax, -az);
    for (let i = 0; i < 8; i++) window.__frame();
    const found = P.findSeat();
    I.pressed.add('KeyC'); window.__frame();
    for (let i = 0; i < (s0.frames || 80); i++) { if (s0.each) s0.each(i, P, seat); window.__frame(); }
    const want = seat; if (P.seat) seat = P.seat;
    const hb = P.human.bones && P.human.bones.hips ? P.human.bones.hips.getWorldPosition(new (P.pos.constructor)()) : null;
    out.push({ label: s0.label, kind: seat.kind, state: P.state, found: found === want ? 'same' : found ? 'other' : 'none', dxz: +Math.hypot(P.pos.x - seat.x, P.pos.z - seat.z).toFixed(3), rootY: +(P.pos.y - seat.y).toFixed(3), hipY: hb ? +(hb.y - seat.y).toFixed(3) : null, sh: seat.sh });
    const hh = seat.h ?? P.heading, cm = s0.cam || [1.9, 0.75, 0.9], fx = Math.sin(hh), fz = Math.cos(hh), rx = Math.cos(hh), rz = -Math.sin(hh);
    ph.enter();
    const cx = seat.x + fx * cm[0] + rx * cm[2], cz = seat.z + fz * cm[0] + rz * cm[2], cy = seat.y + cm[1] + 0.3;
    const lx = seat.x, ly = seat.y + 0.65, lz = seat.z, dx = lx - cx, dy = ly - cy, dz = lz - cz;
    ph.pos.set(cx, cy, cz); ph.anchor.set(cx, cy, cz);
    ph.yaw = Math.atan2(-dx, -dz); ph.pitch = Math.atan2(dy, Math.hypot(dx, dz)); ph.roll = 0; ph.fov = s0.fov || 62;
    for (let i = 0; i < 6; i++) window.__frame();
    g.drawImage(r.domElement, 0, 0, W0, H0, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s0.label + ' · ' + P.state, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
    if (ph.on) ph.exit();
  }
  G.atmos.timeFrozen = false;
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return out;
};

// hwLab: shots driving the oversea highway (world/highway.js) with the player's car carried along a lane.
// shots: [hwShot(label, hour, s, u, speed m/s, frames)]: u > 0 drives with increasing s, u < 0 against it.
window.hwDrive = (s0, u, spd) => {
  let s = s0;
  return (G) => {
    const R = G.world.highway.route, v = G.player.vehicle; if (!v) return;
    const c = R.at(R.wrap(s)), dir = u >= 0 ? 1 : -1;
    v.x = c.x - c.tz * u; v.z = c.z + c.tx * u; v.heading = Math.atan2(c.tx * dir, c.tz * dir);
    v.vx = c.tx * dir * spd; v.vz = c.tz * dir * spd; v.av = 0; v.y = c.y; v.vy = 0;
    v.inThrottle = 0; v.inBrake = 0; v.inSteer = 0;
    G.player.pos.set(v.x, v.y, v.z);
    s += dir * spd / 60;
  };
};
window.hwShot = (label, hour, s, u, spd = 30, frames = 50) => {
  const tick = window.hwDrive(s, u, spd);
  return { label, frames, setup: (G) => { G.atmos.setHour(hour); G.atmos.timeFrozen = true; }, tick };
};
window.hwLab = async (shots, name, cols = 2, W = 640, H = 360) => {
  const G = window.__G, r = G.renderer.r;
  r.setAnimationLoop(null); G.__fixedDt = 1 / 60;
  const c = document.createElement('canvas'); c.width = cols * W; c.height = Math.ceil(shots.length / cols) * H;
  const g = c.getContext('2d');
  for (let k = 0; k < shots.length; k++) {
    const s = shots[k];
    if (s.setup) s.setup(G);
    for (let i = 0; i < (s.frames || 40); i++) { if (s.tick) s.tick(G, i); window.__frame(); }
    g.drawImage(r.domElement, 0, 0, r.domElement.width, r.domElement.height, (k % cols) * W, Math.floor(k / cols) * H, W, H);
    g.fillStyle = '#000a'; g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
    g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (k % cols) * W + 8, Math.floor(k / cols) * H + 16);
  }
  await fetch('/__shot?name=' + name, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) });
  return name;
};
// hwGo(i): onto the highway at teleport spot i in a car, without the fade (resolves once seated)
window.hwGo = async (i = 0, car = 'super') => {
  const G = window.__G; G.world.highway.teleport(i, car);
  for (let k = 0; k < 80 && !(G.player.state === 'drive' && G.world.highway.here); k++) await new Promise((r) => setTimeout(r, 50));
  return G.player.state;
};
