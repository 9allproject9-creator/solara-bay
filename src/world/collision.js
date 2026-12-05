// Static collision world: axis-aligned boxes (buildings, tiers) and vertical cylinders (props)
// stored in a uniform grid. Supports area queries, ray casts and circle resolution.

export class StaticWorld {
  constructor(min = -1400, size = 2400, cs = 20) {
    this.min = min;
    this.cs = cs;
    this.n = Math.ceil(size / cs);
    this.cells = new Array(this.n * this.n);
    this.stamp = 1;
    this.objs = [];
    this._q = [];
  }

  _cell(v) { return Math.max(0, Math.min(this.n - 1, Math.floor((v - this.min) / this.cs))); }

  // o: { kind:'box', minX,maxX,minZ,maxZ,minY,maxY } | { kind:'cyl', x,z,r,minY,maxY }
  add(o) {
    o.id = this.objs.length;
    o._s = 0;
    o.dead = false;
    this.objs.push(o);
    let x0, x1, z0, z1;
    if (o.kind === 'box') { x0 = o.minX; x1 = o.maxX; z0 = o.minZ; z1 = o.maxZ; }
    else { x0 = o.x - o.r; x1 = o.x + o.r; z0 = o.z - o.r; z1 = o.z + o.r; }
    const cx0 = this._cell(x0), cx1 = this._cell(x1), cz0 = this._cell(z0), cz1 = this._cell(z1);
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) {
      const k = i * this.n + j;
      (this.cells[k] || (this.cells[k] = [])).push(o);
    }
    return o;
  }

  remove(o) { o.dead = true; }

  // remove an object from the grid for good (streamed interiors add / remove furniture)
  removeNow(o) {
    if (!o || o._gone) return;
    o.dead = true; o._gone = true;
    let x0, x1, z0, z1;
    if (o.kind === 'box') { x0 = o.minX; x1 = o.maxX; z0 = o.minZ; z1 = o.maxZ; }
    else { x0 = o.x - o.r; x1 = o.x + o.r; z0 = o.z - o.r; z1 = o.z + o.r; }
    const cx0 = this._cell(x0), cx1 = this._cell(x1), cz0 = this._cell(z0), cz1 = this._cell(z1);
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) {
      const c = this.cells[i * this.n + j];
      if (!c) continue;
      const k = c.indexOf(o);
      if (k >= 0) c.splice(k, 1);
    }
  }

  // walkable horizontal surfaces (roofs, setbacks): {minX,maxX,minZ,maxZ,y}
  addFloor(f) {
    if (!this.floorCells) this.floorCells = new Map();
    const cs = this.cs;
    const cx0 = this._cell(f.minX), cx1 = this._cell(f.maxX), cz0 = this._cell(f.minZ), cz1 = this._cell(f.maxZ);
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) {
      const k = i * this.n + j;
      let c = this.floorCells.get(k);
      if (!c) { c = []; this.floorCells.set(k, c); }
      c.push(f);
    }
    void cs;
    return f;
  }
  // highest floor at (x, z) not above y + step
  floorAt(x, z, y, step = 0.6) {
    if (!this.floorCells) return -Infinity;
    const c = this.floorCells.get(this._cell(x) * this.n + this._cell(z));
    if (!c) return -Infinity;
    let best = -Infinity;
    for (let i = 0; i < c.length; i++) {
      const f = c[i];
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      if (f.y <= y + step && f.y > best) best = f.y;
    }
    return best;
  }

  query(minX, minZ, maxX, maxZ, out = this._q) {
    out.length = 0;
    const s = ++this.stamp;
    const cx0 = this._cell(minX), cx1 = this._cell(maxX), cz0 = this._cell(minZ), cz1 = this._cell(maxZ);
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) {
      const c = this.cells[i * this.n + j];
      if (!c) continue;
      for (let k = 0; k < c.length; k++) {
        const o = c[k];
        if (o._s === s || o.dead) continue;
        o._s = s;
        out.push(o);
      }
    }
    return out;
  }

  // Ray cast. Returns hit object or null; fills hit {t, x,y,z, nx,ny,nz, obj}.
  raycast(ox, oy, oz, dx, dy, dz, maxT, hit, ignore = null, boxesOnly = false) {
    let best = maxT;
    let bestObj = null;
    let bnx = 0, bny = 0, bnz = 0;
    const s = ++this.stamp;
    const cs = this.cs;
    // DDA over grid cells in XZ
    let cx = Math.floor((ox - this.min) / cs), cz = Math.floor((oz - this.min) / cs);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? Math.abs(cs / dx) : Infinity;
    const tdz = Math.abs(dz) > 1e-9 ? Math.abs(cs / dz) : Infinity;
    const nextBx = this.min + (cx + (dx > 0 ? 1 : 0)) * cs;
    const nextBz = this.min + (cz + (dz > 0 ? 1 : 0)) * cs;
    let tmx = Math.abs(dx) > 1e-9 ? (nextBx - ox) / dx : Infinity;
    let tmz = Math.abs(dz) > 1e-9 ? (nextBz - oz) / dz : Infinity;
    let tCell = 0;
    for (let iter = 0; iter < 400; iter++) {
      if (cx >= 0 && cz >= 0 && cx < this.n && cz < this.n) {
        const c = this.cells[cx * this.n + cz];
        if (c) {
          for (let k = 0; k < c.length; k++) {
            const o = c[k];
            if (o._s === s || o.dead || o === ignore || o.noRay || (boxesOnly && o.kind !== 'box' && !o.building)) continue;
            o._s = s;
            if (o.kind === 'box') {
              // slab test
              let t0 = 0, t1 = best, nx = 0, ny = 0, nz = 0;
              let ok = true;
              // X
              if (Math.abs(dx) < 1e-9) { if (ox < o.minX || ox > o.maxX) ok = false; }
              else {
                let a = (o.minX - ox) / dx, b = (o.maxX - ox) / dx, na = -1;
                if (a > b) { const tmp = a; a = b; b = tmp; na = 1; }
                if (a > t0) { t0 = a; nx = na; ny = 0; nz = 0; }
                if (b < t1) t1 = b;
                if (t0 > t1) ok = false;
              }
              if (ok) {
                if (Math.abs(dy) < 1e-9) { if (oy < o.minY || oy > o.maxY) ok = false; }
                else {
                  let a = (o.minY - oy) / dy, b = (o.maxY - oy) / dy, na = -1;
                  if (a > b) { const tmp = a; a = b; b = tmp; na = 1; }
                  if (a > t0) { t0 = a; nx = 0; ny = na; nz = 0; }
                  if (b < t1) t1 = b;
                  if (t0 > t1) ok = false;
                }
              }
              if (ok) {
                if (Math.abs(dz) < 1e-9) { if (oz < o.minZ || oz > o.maxZ) ok = false; }
                else {
                  let a = (o.minZ - oz) / dz, b = (o.maxZ - oz) / dz, na = -1;
                  if (a > b) { const tmp = a; a = b; b = tmp; na = 1; }
                  if (a > t0) { t0 = a; nx = 0; ny = 0; nz = na; }
                  if (b < t1) t1 = b;
                  if (t0 > t1) ok = false;
                }
              }
              if (ok && t0 < best && t0 >= 0) {
                best = t0; bestObj = o; bnx = nx; bny = ny; bnz = nz;
                if (t0 === 0) { bnx = -dx; bny = -dy; bnz = -dz; }
              }
            } else {
              // vertical cylinder
              const fx = ox - o.x, fz = oz - o.z;
              const a = dx * dx + dz * dz;
              if (a < 1e-9) continue;
              const b = 2 * (fx * dx + fz * dz);
              const cc = fx * fx + fz * fz - o.r * o.r;
              const disc = b * b - 4 * a * cc;
              if (disc < 0) continue;
              const t = (-b - Math.sqrt(disc)) / (2 * a);
              if (t < 0 || t >= best) continue;
              const y = oy + dy * t;
              if (y < o.minY || y > o.maxY) continue;
              best = t; bestObj = o;
              const hx = fx + dx * t, hz = fz + dz * t, hl = Math.hypot(hx, hz) || 1;
              bnx = hx / hl; bny = 0; bnz = hz / hl;
            }
          }
        }
      }
      // advance
      if (tmx < tmz) { tCell = tmx; tmx += tdx; cx += stepX; }
      else { tCell = tmz; tmz += tdz; cz += stepZ; }
      if (tCell > best || tCell > maxT) break;
      if (tdx === Infinity && tdz === Infinity) break;
    }
    if (bestObj && hit) {
      hit.t = best; hit.obj = bestObj;
      hit.x = ox + dx * best; hit.y = oy + dy * best; hit.z = oz + dz * best;
      hit.nx = bnx; hit.ny = bny; hit.nz = bnz;
    }
    return bestObj;
  }

  // Push a vertical circle (feet at y, height h) out of static geometry. Mutates pos {x,z}.
  // Returns true if a collision happened. Optional onHit(o, nx, nz, depth).
  resolveCircle(pos, y, h, r, onHit) {
    const list = this.query(pos.x - r - 1, pos.z - r - 1, pos.x + r + 1, pos.z + r + 1);
    let hitAny = false;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (y > o.maxY - 0.05 || y + h < o.minY) continue;
      if (o.kind === 'box') {
        const cx = Math.max(o.minX, Math.min(pos.x, o.maxX));
        const cz = Math.max(o.minZ, Math.min(pos.z, o.maxZ));
        let dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        let nx, nz, depth;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; depth = r - d;
        } else {
          // center inside: push along smallest penetration
          const l = pos.x - o.minX, rr = o.maxX - pos.x, t = pos.z - o.minZ, b = o.maxZ - pos.z;
          const m = Math.min(l, rr, t, b);
          if (m === l) { nx = -1; nz = 0; depth = l + r; }
          else if (m === rr) { nx = 1; nz = 0; depth = rr + r; }
          else if (m === t) { nx = 0; nz = -1; depth = t + r; }
          else { nx = 0; nz = 1; depth = b + r; }
        }
        pos.x += nx * depth; pos.z += nz * depth;
        hitAny = true;
        if (onHit) onHit(o, nx, nz, depth);
      } else {
        const dx = pos.x - o.x, dz = pos.z - o.z;
        const rr = r + o.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4;
        const nx = dx / d, nz = dz / d, depth = rr - d;
        pos.x += nx * depth; pos.z += nz * depth;
        hitAny = true;
        if (onHit) onHit(o, nx, nz, depth);
      }
    }
    // walls outside the grid (the oversea highway's parapets and median: world/highway.js)
    if (this.extra && this.extra(pos, y, h, r)) hitAny = true;
    return hitAny;
  }

  // Line of sight test between two points (true if clear).
  // line of sight; boxesOnly ignores thin props (trees, posts) so they don't hide people from each other
  los(ax, ay, az, bx, by, bz, boxesOnly = false) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-3) return true;
    return !this.raycast(ax, ay, az, dx / d, dy / d, dz / d, d, null, null, boxesOnly);
  }
}
