// Keyboard / mouse input with pointer lock (and a drag-to-look fallback when lock is unavailable).
import { G } from '../core/state.js';

const BLOCK_KEYS = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyR', 'KeyT', 'KeyM', 'KeyH', 'KeyV', 'ShiftLeft', 'ShiftRight', 'AltLeft']);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.mb = [false, false, false];
    this.mPressed = [false, false, false];
    this.mReleased = [false, false, false];
    this.locked = false;
    this.lockFailed = false;
    this.dragLook = false;
    this.onUnlock = null;
    this.lastMouse = 0;

    window.addEventListener('keydown', (e) => {
      if (G.mode === 'play' && BLOCK_KEYS.has(e.code) && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    window.addEventListener('blur', () => { this.down.clear(); this.mb = [false, false, false]; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (G.mode !== 'play') return;
      if (!this.locked && !G.uiOpen && !this.lockFailed) this.lock();
      if (e.button < 3) { this.mb[e.button] = true; this.mPressed[e.button] = true; }
      if (this.lockFailed) this.dragLook = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button < 3) { this.mb[e.button] = false; this.mReleased[e.button] = true; }
      if (!this.mb[0] && !this.mb[1] && !this.mb[2]) this.dragLook = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (this.locked || this.dragLook) {
        this.mdx += e.movementX || 0;
        this.mdy += e.movementY || 0;
        this.lastMouse = performance.now();
      }
    });
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (was && !this.locked && this.onUnlock) this.onUnlock();
    });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
  }

  lock() {
    try {
      const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
    } catch (e) { this.lockFailed = true; }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  isDown(code) { return this.down.has(code); }
  hit(code) { return this.pressed.has(code); }
  axis(neg, pos) { return (this.down.has(pos) ? 1 : 0) - (this.down.has(neg) ? 1 : 0); }
  get mouseMovedRecently() { return performance.now() - this.lastMouse < 1300; }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.mPressed[0] = this.mPressed[1] = this.mPressed[2] = false;
    this.mReleased[0] = this.mReleased[1] = this.mReleased[2] = false;
  }
}
