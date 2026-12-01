// Weapon wheel: hold Tab, point with the mouse, let go to equip. Time slows while it is open and the camera
// stays put (the mouse drives the selection instead). Only weapons the player owns are on it.
import { G } from '../core/state.js';
import { WEAPONS } from '../combat/weapons.js';

const R_OUT = 190, R_IN = 78;

export class WeaponWheel {
  constructor() {
    this.open = false;
    this.sel = -1;
    this.vx = 0; this.vy = 0;
    this.items = [];
    const el = document.createElement('div');
    el.id = 'wheel';
    el.hidden = true;
    el.innerHTML = '<svg viewBox="-220 -220 440 440" aria-hidden="true"></svg><div class="wh-center"><b></b><span></span></div>';
    document.getElementById('hud').appendChild(el);
    this.el = el;
    this.svg = el.querySelector('svg');
    this.cName = el.querySelector('.wh-center b');
    this.cAmmo = el.querySelector('.wh-center span');
  }

  show() {
    const P = G.player;
    this.items = WEAPONS.filter((w) => P.inv.has(w.id));
    const n = this.items.length;
    if (n < 2) return;
    this.open = true; G.wheelOpen = true;
    this.vx = 0; this.vy = 0;
    this.sel = this.items.findIndex((w) => w.id === P.inv.current);
    const seg = (Math.PI * 2) / n;
    let html = '';
    this.items.forEach((w, i) => {
      // segment i is centred straight up for i = 0 and goes clockwise
      const a0 = i * seg - seg / 2 - Math.PI / 2 + 0.012, a1 = a0 + seg - 0.024;
      const p = (r, a) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
      const large = seg > Math.PI ? 1 : 0;
      html += `<path data-i="${i}" d="M ${p(R_IN, a0)} L ${p(R_OUT, a0)} A ${R_OUT} ${R_OUT} 0 ${large} 1 ${p(R_OUT, a1)} L ${p(R_IN, a1)} A ${R_IN} ${R_IN} 0 ${large} 0 ${p(R_IN, a0)} Z"/>`;
      const am = (a0 + a1) / 2, tr = (R_IN + R_OUT) / 2;
      const key = w.key === null ? '' : `<tspan class="k" x="${(Math.cos(am) * tr).toFixed(1)}" dy="-0.9em">${w.key}</tspan>`;
      html += `<text x="${(Math.cos(am) * tr).toFixed(1)}" y="${(Math.sin(am) * tr + 5).toFixed(1)}">${key}<tspan x="${(Math.cos(am) * tr).toFixed(1)}" dy="${w.key === null ? 0 : '1.25em'}">${w.name}</tspan></text>`;
    });
    this.svg.innerHTML = html;
    this.paths = [...this.svg.querySelectorAll('path')];
    this.el.hidden = false;
    this.mark();
  }

  hide(equip) {
    if (!this.open) return;
    this.open = false; G.wheelOpen = false; G.wheelSlow = 1;
    this.el.hidden = true;
    const w = this.items[this.sel];
    if (equip && w && w.id !== G.player.inv.current) G.player.equip(w.id);
  }

  mark() {
    this.paths.forEach((p, i) => p.classList.toggle('on', i === this.sel));
    const w = this.items[this.sel];
    const inv = G.player.inv;
    this.cName.textContent = w ? w.name : '';
    this.cAmmo.textContent = w && !w.melee ? `${inv.clip[w.id] || 0} / ${inv.ammo[w.id] || 0}` : '';
  }

  // per frame, before the camera reads the mouse
  update(dt) {
    const I = G.input, P = G.player;
    const can = G.mode === 'play' && !G.uiOpen && P && !P.dead && !P.vehicle;
    if (!this.open && can && I.pressed.has('Tab')) this.show();
    if (!this.open) return;
    if (!can || !I.down.has('Tab')) { this.hide(can); return; }
    G.wheelSlow = 0.25;
    this.vx = (this.vx + I.mdx) * 0.92; this.vy = (this.vy + I.mdy) * 0.92;
    I.mdx = 0; I.mdy = 0;
    if (Math.hypot(this.vx, this.vy) > 18) {
      const n = this.items.length, seg = (Math.PI * 2) / n;
      const a = Math.atan2(this.vy, this.vx) + Math.PI / 2; // 0 = up, clockwise
      const s = ((Math.round(a / seg) % n) + n) % n;
      if (s !== this.sel) { this.sel = s; this.mark(); if (G.audio && G.audio.tick) G.audio.tick(); }
    }
    // number keys still work while it is open
    for (let i = 0; i < this.items.length; i++) if (this.items[i].key !== null && I.pressed.has('Digit' + this.items[i].key)) { this.sel = i; this.mark(); }
  }
}
