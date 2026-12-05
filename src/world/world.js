// World orchestration: block plan, collision, ground, buildings, props, stunt ramps, points of interest.
import * as THREE from 'three';
import { StaticWorld } from './collision.js';
import { buildGround } from './ground.js';
import { Bridges } from './bridges.js';
import { buildBuildings } from './buildings.js';
import { buildShopStrip } from './shopstrip.js';
import { Props } from './props.js';
import { planNewProps } from './propmodels.js';
import { Interiors } from './interiors.js';
import { Units } from './units.js';
import { Landmarks } from './landmarks.js';
import { Harbor } from './harbor.js';
import { MoonFountain } from './fountain.js';
import { CoveSquare } from './cove.js';
import { Highway } from './highway.js';
import { StreetDetail } from './streetdetail.js';
import { Seats } from './seats.js';
import { atmoMat } from '../engine/shaderlib.js';
import {
  planBlocks, ramps, baseGround, groundHeight, CELL, N, BT, PROM, beachHeight, LOT_HALF, CURB_H,
} from './layout.js';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.blocks = planBlocks();
    this.statics = new StaticWorld();
    this.seats = new Seats();
  }

  // Build in steps so the loading bar can advance between them.
  steps() {
    return [
      ['도로와 해변을 까는 중', () => { this.ground = buildGround(this.scene, this.blocks); }],
      ['루나 아일랜드로 가는 다리를 놓는 중', () => { this.bridges = new Bridges(this.scene, this.statics); }],
      ['빌딩을 올리는 중', () => { this.bdata = buildBuildings(this.scene, this.blocks, this.statics); }],
      ['가로등과 야자수를 심는 중', () => { this.props = new Props(this.scene, this.blocks, this.statics, this.bdata); this.propPlan = planNewProps(this.blocks, this.statics, this.bdata.units); this.benchSeats(); }],
      ['상점 인테리어를 꾸미는 중', () => { this.units = new Units(this.scene, this.bdata.units, this.statics); buildShopStrip(this.bdata.shopFacades, this.bdata.units, this.bdata.signs); this.interiors = new Interiors(this.scene, this.blocks, this.statics, this.units); }],
      ['주택가와 랜드마크를 짓는 중', () => { this.landmarks = new Landmarks(this.scene, this.blocks, this.statics, this.bdata); this.props.addTrees(this.landmarks.yardTrees); }],
      ['항구와 마리나, 스카이 타워를 짓는 중', () => { this.harbor = new Harbor(this.scene, this.blocks, this.statics, this.bdata); for (const q of this.harbor.seatList || []) this.seats.add(q); }],
      ['루나 광장에 달 분수를 만드는 중', () => {
        const lp = this.blocks.find((b) => b.district === 'luna' && b.type === BT.PLAZA);
        if (lp) this.fountain = new MoonFountain(this.scene, this.statics, lp.cx, lp.cz);
      }],
      ['팜 코브 광장에 종탑을 세우는 중', () => {
        const cp = this.blocks.find((b) => b.district === 'cove' && b.type === BT.PLAZA);
        if (cp) this.coveSquare = new CoveSquare(this.scene, this.statics, cp.cx, cp.cz);
      }],
      ['버스 정류장과 거리 소품을 놓는 중', () => { this.street = new StreetDetail(this.scene, this.blocks, this.statics, this.bdata); for (const q of this.street.seatList) this.seats.add(q); }],
      ['점프대를 설치하는 중', () => { this.buildRamps(); this.buildPOI(); }],
      ['바다 위 고속도로를 놓는 중', () => { this.highway = new Highway(this.scene, this.statics, this.seats); }],
    ];
  }

  // the street benches (props.js): three seats each; the middle one is the pedestrians' spot (props.benchSpots: they
  // sit at it a hand's width forward), so a pedestrian and the player never end up on the same place
  benchSeats() {
    for (const b of this.props.benchSpots) {
      const fx = Math.sin(b.h), fz = Math.cos(b.h), rx = Math.cos(b.h), rz = -Math.sin(b.h), y = groundHeight(b.x, b.z);
      for (const o of [-0.6, 0, 0.6]) {
        this.seats.add({ x: b.x + fx * 0.06 + rx * o, z: b.z + fz * 0.06 + rz * o, y, sh: 0.45, h: b.h, kind: 'bench', link: o === 0 ? b : null, stand: 0.78 });
      }
    }
  }

  buildRamps() {
    const defs = [];
    // beach ramps (parallel to the shore)
    const bd = 18, bx = PROM + bd;
    defs.push({ x: bx, z: -260, dx: 0, dz: 1, len: 10, wid: 5.5, h: 2.6 });
    defs.push({ x: bx, z: 240, dx: 0, dz: -1, len: 10, wid: 5.5, h: 2.6 });
    defs.push({ x: -bx, z: 120, dx: 0, dz: 1, len: 12, wid: 6, h: 3.2 });
    defs.push({ x: 300, z: -bx, dx: -1, dz: 0, len: 18, wid: 7, h: 5.5 }); // mega ramp
    defs.push({ x: -320, z: bx, dx: 1, dz: 0, len: 10, wid: 5.5, h: 2.6 });
    // parking lots and plazas
    let pk = 0, pz = 0;
    for (const b of this.blocks) {
      if (b.type === BT.PARKING && pk < 4) { pk++; defs.push({ x: b.cx - 14, z: b.cz + 21 - 9, dx: 1, dz: 0, len: 9, wid: 5, h: 2.2 }); }
      if (b.type === BT.PLAZA && pz < 2) { pz++; defs.push({ x: b.cx - 30, z: b.cz - 3, dx: 1, dz: 0, len: 9, wid: 5, h: 2.0 }); }
    }
    const pos = [], col = [], idx = [];
    const Y = new THREE.Color('#e5b42a'), Dk = new THREE.Color('#2b2e33'), Mt = new THREE.Color('#5d636b');
    const quad = (a, b, c, d, color) => {
      const base = pos.length / 3;
      pos.push(...a, ...b, ...c, ...d);
      for (let i = 0; i < 4; i++) col.push(color.r, color.g, color.b);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (const d of defs) {
      d.base = baseGround(d.x, d.z) - 0.02;
      ramps.push(d);
      const rx = -d.dz, rz = d.dx; // left/right
      const hw = d.wid / 2;
      const P = (along, across, y) => [d.x + d.dx * along + rx * across, y, d.z + d.dz * along + rz * across];
      const strips = 8;
      for (let s = 0; s < strips; s++) {
        const a0 = (s / strips) * d.len, a1 = ((s + 1) / strips) * d.len;
        const y0 = d.base + d.h * (s / strips), y1 = d.base + d.h * ((s + 1) / strips);
        const c = s === strips - 1 ? Y : (s % 2 ? Mt : Dk.clone().lerp(Mt, 0.5));
        quad(P(a0, hw, y0), P(a0, -hw, y0), P(a1, -hw, y1), P(a1, hw, y1), c);
      }
      // sides
      const top = d.base + d.h;
      const s1 = [P(0, hw, d.base), P(d.len, hw, d.base), P(d.len, hw, top), P(d.len, hw, top)];
      const s2 = [P(d.len, -hw, d.base), P(0, -hw, d.base), P(d.len, -hw, top), P(d.len, -hw, top)];
      quad(s1[0], s1[1], s1[2], s1[3], Y);
      quad(s2[0], s2[1], s2[2], s2[3], Y);
      // back face
      quad(P(d.len, hw, d.base), P(d.len, -hw, d.base), P(d.len, -hw, top), P(d.len, hw, top), Dk);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, atmoMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide })));
    m.castShadow = true; m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    this.scene.add(m);
    this.rampDefs = defs;
  }

  buildPOI() {
    this.hospitals = [];
    this.stations = [];
    for (const b of this.blocks) {
      if (!b.special) continue;
      const p = { x: b.cx, z: b.cz + 40.5, heading: 0, name: b.special.name, block: b };
      if (b.special.kind === 'hospital') this.hospitals.push(p); else this.stations.push(p);
    }
    this.parkingSpots = [];
    for (const b of this.blocks) {
      if (b.type !== BT.PARKING) continue;
      for (let row = 0; row < 4; row++) {
        const z = b.cz - 37.5 + row * 18 + (row % 2 === 0 ? 3.2 : 8.6);
        for (let s = 0; s < 22; s++) {
          const x = b.cx - 34 + 1.35 + s * 2.7;
          if (Math.abs(x - b.cx + 14) < 4 && row === 1) continue;
          this.parkingSpots.push({ x, z, heading: row % 2 === 0 ? 0 : Math.PI, block: b });
        }
      }
    }
    if (this.landmarks) for (const s of this.landmarks.spots) this.parkingSpots.push(s);
    if (this.harbor) for (const s of this.harbor.spots) this.parkingSpots.push(s);
  }

  nearest(list, x, z) {
    let best = null, bd = Infinity;
    for (const p of list) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  }

  groundHeight(x, z, y) { return groundHeight(x, z, y); }

  update(dt) {
    if (this.props) this.props.update(dt);
    if (this.landmarks) this.landmarks.update(dt);
    if (this.harbor) this.harbor.update(dt);
    if (this.fountain) this.fountain.update(dt);
    if (this.coveSquare) this.coveSquare.update(dt);
    if (this.highway) this.highway.update(dt);
    if (this.street) this.street.update(dt);
  }
}

export { groundHeight, CELL, N };
