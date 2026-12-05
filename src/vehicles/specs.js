// Vehicle catalogue: body proportions (side profile keys) + handling. All original designs.
// z is forward, y is up, units are meters. Profile keys:
//  noseY/hoodY: nose & hood-front heights, zWB/beltF: windshield base, zWT/roofY: roof front,
//  zRR: roof rear, zRB/beltR: rear glass base, deckY/tailY: trunk deck & tail heights.
import CARS_JSON from '../../docs/assets/cars/cars.json';

export const VTYPES = {
  compact: {
    name: '퍼핀 해치', L: 3.95, W: 1.76, gc: 0.16, wr: 0.31, ww: 0.21, wb: 2.5, wshift: 0.05,
    noseY: 0.64, hoodY: 0.84, zWB: 0.72, beltF: 0.97, zWT: -0.05, roofY: 1.47, zRR: -1.45, zRB: -1.86, beltR: 1.0, deckY: 1.0, tailY: 0.97, taper: 0.8,
    mass: 1100, power: 6600, vmax: 47, grip: 1.02, steer: 0.62, brake: 9500, drive: 'fwd', assist: 2.6, health: 900, price: 9000,
  },
  sedan: {
    name: '메리디안 세단', L: 4.75, W: 1.86, gc: 0.17, wr: 0.33, ww: 0.23, wb: 2.82, wshift: 0.05,
    noseY: 0.64, hoodY: 0.86, zWB: 0.98, beltF: 0.99, zWT: 0.18, roofY: 1.45, zRR: -0.95, zRB: -1.55, beltR: 1.02, deckY: 1.03, tailY: 0.99, taper: 0.8,
    mass: 1450, power: 8000, vmax: 53, grip: 1.0, steer: 0.58, brake: 11000, drive: 'rwd', assist: 2.2, health: 1000, price: 14000,
  },
  taxi: {
    name: '솔라라 택시', base: 'sedan', taxi: true,
    mass: 1480, power: 8000, vmax: 52, grip: 1.0, steer: 0.58, brake: 11000, drive: 'rwd', assist: 2.3, health: 1100, price: 12000,
  },
  police: {
    name: '경찰 순찰차', base: 'sedan', police: true,
    mass: 1650, power: 12500, vmax: 64, grip: 1.12, steer: 0.58, brake: 15000, drive: 'rwd', assist: 2.2, health: 1500, price: 30000,
  },
  sports: {
    name: '벨로체 GT', L: 4.5, W: 1.98, gc: 0.13, wr: 0.34, ww: 0.27, wb: 2.66, wshift: -0.02,
    noseY: 0.5, hoodY: 0.67, zWB: 0.5, beltF: 0.86, zWT: -0.32, roofY: 1.21, zRR: -0.95, zRB: -1.95, beltR: 0.92, deckY: 0.93, tailY: 0.9, taper: 0.74,
    mass: 1350, power: 13000, vmax: 73, grip: 1.25, steer: 0.55, brake: 15500, drive: 'rwd', assist: 1.6, health: 900, price: 120000, spoiler: true,
  },
  super: {
    name: '할시온 RS', L: 4.62, W: 2.04, gc: 0.12, wr: 0.35, ww: 0.3, wb: 2.72, wshift: 0.1,
    noseY: 0.44, hoodY: 0.58, zWB: 0.95, beltF: 0.79, zWT: 0.08, roofY: 1.12, zRR: -0.62, zRB: -1.75, beltR: 0.88, deckY: 0.9, tailY: 0.88, taper: 0.7,
    mass: 1300, power: 16000, vmax: 85, grip: 1.36, steer: 0.52, brake: 17500, drive: 'awd', assist: 1.7, health: 850, price: 450000, spoiler: true,
  },
  muscle: {
    name: '브루저 V8', L: 4.95, W: 1.96, gc: 0.16, wr: 0.35, ww: 0.29, wb: 2.86, wshift: -0.05,
    noseY: 0.76, hoodY: 0.9, zWB: 0.5, beltF: 1.0, zWT: -0.18, roofY: 1.33, zRR: -0.98, zRB: -1.55, beltR: 1.01, deckY: 1.01, tailY: 0.99, taper: 0.8,
    mass: 1650, power: 13500, vmax: 67, grip: 0.98, steer: 0.56, brake: 12000, drive: 'rwd', assist: 1.0, health: 1200, price: 60000, scoop: true,
  },
  suv: {
    name: '아틀라스 SUV', L: 4.85, W: 2.0, gc: 0.25, wr: 0.4, ww: 0.27, wb: 2.9, wshift: 0.05,
    noseY: 0.88, hoodY: 1.07, zWB: 1.1, beltF: 1.2, zWT: 0.45, roofY: 1.8, zRR: -2.2, zRB: -2.34, beltR: 1.23, deckY: 1.23, tailY: 1.2, taper: 0.9,
    mass: 2100, power: 10800, vmax: 52, grip: 0.95, steer: 0.56, brake: 14000, drive: 'awd', assist: 2.6, health: 1500, price: 40000,
  },
  pickup: {
    name: '코요테 픽업', L: 5.35, W: 2.02, gc: 0.27, wr: 0.42, ww: 0.28, wb: 3.3, wshift: 0.1,
    noseY: 0.92, hoodY: 1.13, zWB: 1.35, beltF: 1.21, zWT: 0.75, roofY: 1.86, zRR: -0.28, zRB: -0.42, beltR: 1.22, deckY: 1.22, tailY: 1.2, taper: 0.92,
    mass: 2200, power: 10800, vmax: 50, grip: 0.92, steer: 0.55, brake: 14000, drive: 'rwd', assist: 2.0, health: 1600, price: 35000, bed: true,
  },
  van: {
    name: '카고 밴', L: 5.2, W: 2.02, gc: 0.22, wr: 0.37, ww: 0.25, wb: 3.2, wshift: 0.25,
    noseY: 0.78, hoodY: 1.02, zWB: 1.88, beltF: 1.13, zWT: 1.22, roofY: 2.2, zRR: -2.5, zRB: -2.57, beltR: 1.14, deckY: 1.14, tailY: 1.13, taper: 0.95,
    mass: 2400, power: 9200, vmax: 44, grip: 0.85, steer: 0.55, brake: 13000, drive: 'rwd', assist: 2.8, health: 1700, price: 25000, cargo: 0.75,
  },
  army: {
    name: '군용 지프', L: 4.75, W: 2.16, gc: 0.34, wr: 0.45, ww: 0.33, wb: 2.95, wshift: 0.05,
    noseY: 1.0, hoodY: 1.22, zWB: 0.95, beltF: 1.32, zWT: 0.72, roofY: 2.02, zRR: -1.9, zRB: -2.05, beltR: 1.34, deckY: 1.34, tailY: 1.3, taper: 0.97,
    mass: 2700, power: 12800, vmax: 46, grip: 1.0, steer: 0.55, brake: 15000, drive: 'awd', assist: 2.4, health: 2600, price: 85000, military: true,
  },
  bus: {
    name: '솔라라 시내버스', L: 12.0, W: 2.55, gc: 0.3, wr: 0.5, ww: 0.34, wb: 6.0, wshift: 0.3,
    noseY: 0.9, hoodY: 1.0, zWB: 5.8, beltF: 1.16, zWT: 5.6, roofY: 3.08, zRR: -5.9, zRB: -5.95, beltR: 1.16, deckY: 1.16, tailY: 1.1, taper: 1.0,
    mass: 11500, power: 52000, vmax: 27, grip: 0.95, steer: 0.5, brake: 62000, drive: 'rwd', assist: 3.2, health: 5000, price: 150000, bus: true,
  },
  tank: {
    name: '주력 전차', L: 7.4, W: 3.5, gc: 0.4, wr: 0.42, ww: 0.55, wb: 4.8, wshift: 0,
    noseY: 1.15, hoodY: 1.45, zWB: 2.4, beltF: 1.62, zWT: 2.0, roofY: 1.75, zRR: -3.0, zRB: -3.3, beltR: 1.62, deckY: 1.62, tailY: 1.5, taper: 1.0,
    mass: 16000, power: 90000, vmax: 18, grip: 1.7, steer: 0.62, brake: 90000, drive: 'awd', assist: 3.5, health: 9000, price: 1500000, tank: true, military: true,
  },
};

// resolve "base" inheritance
for (const k of Object.keys(VTYPES)) {
  const t = VTYPES[k];
  if (t.base) {
    const b = VTYPES[t.base];
    for (const key of Object.keys(b)) if (t[key] === undefined) t[key] = b[key];
  }
  t.id = k;
}

// Types drawn with a textured model near the camera (carmodels.js) take the model's real size and wheel layout,
// and a side profile fitted to it, so the procedural body (far away, and while the files load) matches the model.
// Handling numbers and the type flags stay.
export const CAR_META = CARS_JSON;
for (const [id, c] of Object.entries(CAR_META.cars)) {
  for (const type of c.types) {
    const t = VTYPES[type];
    if (!t) continue;
    const d = c.dims;
    Object.assign(t, { L: d.L, W: d.W, wb: d.wb, wshift: d.wshift, wr: d.wr, ww: d.ww }, c.prof);
    t.model = id;
  }
}

export const TRAFFIC_MIX = [
  ['sedan', 30], ['compact', 22], ['suv', 15], ['taxi', 10], ['pickup', 8], ['van', 7], ['sports', 4], ['muscle', 3], ['super', 1],
];

// sRGB hex paint colours
export const PAINTS = [
  '#e9e9e6', '#111214', '#8a8f96', '#4b4f55', '#b3261e', '#1f3d7a', '#203a2c', '#d8a31a', '#e2662b', '#1d7f8c',
  '#5c1a1b', '#26314d', '#c7c3b8', '#7d1f4a', '#3f6d3a', '#f3f1ea', '#2e2e30', '#9fb7c9',
];
export const SPORTS_PAINTS = ['#ff4b1f', '#ffd400', '#00b4d8', '#e63946', '#7b2cbf', '#f8f9fa', '#111111', '#2ec27e', '#ff7448'];
