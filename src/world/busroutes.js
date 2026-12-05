// Bus lines: loops on the road grid. Each runs both ways (two services) unless it lists `dirs`; a bus keeps to the
// right like all traffic, so a service stops at the shelters on its right-hand curb. The street detail makes sure
// every service passes a shelter at least every ~300 m (world/streetdetail.js: ensureBusStops); the buses
// themselves live in ai/buses.js.
import { CELL, DIRS } from './layout.js';

// corners: road nodes (i, j) at x = 100 i, z = 100 j, visited in order and back to the first
export const BUS_LINES = [
  { id: 1, name: '다운타운 순환', sign: 'DOWNTOWN', color: '#d8432f', corners: [[-2, -2], [2, -2], [2, 2], [-2, 2]], per: 2 },
  // the coast road round the whole city, interior on the right (the promenade side has no blocks for shelters)
  { id: 2, name: '해안 일주', sign: 'COASTLINE', color: '#1f7fc4', corners: [[-7, -7], [7, -7], [7, 7], [-7, 7]], per: 4, dirs: [0] },
  { id: 3, name: '루나 아일랜드', sign: 'LUNA ISLE', color: '#8a55e0', corners: [[-3, -4], [-3, -11], [2, -11], [2, -4]], per: 2 },
  { id: 4, name: '크로스타운', sign: 'CROSSTOWN', color: '#2b9a52', corners: [[-6, 0], [6, 0], [6, 3], [-6, 3]], per: 2 },
  // over the Cove Bridge to Palm Cove's square and back by the Sunset Causeway
  { id: 5, name: '팜 코브', sign: 'PALM COVE', color: '#ef8a17', corners: [[-5, 4], [-5, 11], [-2, 11], [-2, 4]], per: 2 },
];

// the directed edges of a loop: { i, j, d } from node (i, j) one block along DIRS[d]
export function lineEdges(corners) {
  const out = [];
  for (let c = 0; c < corners.length; c++) {
    const a = corners[c], b = corners[(c + 1) % corners.length];
    let i = a[0], j = a[1];
    while (i !== b[0] || j !== b[1]) {
      const dx = Math.sign(b[0] - i), dz = Math.sign(b[1] - j);
      out.push({ i, j, d: DIRS.findIndex((q) => q[0] === dx && q[1] === dz) });
      i += dx; j += dz;
    }
  }
  return out;
}

// every line in each of its directions
export function busServices() {
  const out = [];
  for (const L of BUS_LINES) for (const dir of L.dirs || [0, 1]) {
    out.push({ line: L, dir, edges: lineEdges(dir ? L.corners.slice().reverse() : L.corners) });
  }
  return out;
}

export const edgeKey = (e) => `${e.i},${e.j},${e.d}`;

// the block on the right of a directed edge and the side of it that faces the road (streetdetail's frame:
// 0 = +z, 1 = -z, 2 = +x, 3 = -x)
export function rightBlock(e) {
  const [dx, dz] = DIRS[e.d];
  const mx = (e.i + dx / 2) * CELL - dz * 50, mz = (e.j + dz / 2) * CELL + dx * 50;
  const nx = dz, nz = -dx;   // from the block out to the road
  return { bx: Math.floor(mx / CELL), bz: Math.floor(mz / CELL), side: nz > 0 ? 0 : nz < 0 ? 1 : nx > 0 ? 2 : 3 };
}

// the edge a shelter serves: the curb lane in front of it runs with the block on its right
export function shelterEdge(s) {
  const tx = -s.nz, tz = s.nx;
  const lx = s.x + s.nx * 5.35, lz = s.z + s.nz * 5.35;
  const d = tx > 0.5 ? 0 : tz > 0.5 ? 1 : tx < -0.5 ? 2 : 3;
  if (d === 0) return { i: Math.floor(lx / CELL), j: Math.round(lz / CELL), d };
  if (d === 2) return { i: Math.ceil(lx / CELL), j: Math.round(lz / CELL), d };
  if (d === 1) return { i: Math.round(lx / CELL), j: Math.floor(lz / CELL), d };
  return { i: Math.round(lx / CELL), j: Math.ceil(lz / CELL), d };
}

// a point u metres along edge e from its start node, `off` to the right of the road's centre line
export function lanePt(e, u, off) {
  const [dx, dz] = DIRS[e.d];
  return [e.i * CELL + dx * u - dz * off, e.j * CELL + dz * u + dx * off];
}
// how far along edge e (from its start node) the point (x, z) lies
export function alongEdge(e, x, z) {
  const [dx, dz] = DIRS[e.d];
  return (x - e.i * CELL) * dx + (z - e.j * CELL) * dz;
}
