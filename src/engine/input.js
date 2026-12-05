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
      // typing in a text box (the street chat, the API key) is not game input - only Esc gets through
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if (typing && e.code !== 'Escape') return;
      if (G.mode === 'play' && BLOCK_KEYS.has(e.code)) e.preventDefault();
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
    // Pointer-lock movement in Chromium occasionally reports a bogus huge jump during fast mouse moves
    // (worse in fullscreen); one such event makes the camera snap. Raw input (see lock()) avoids most of them;
    // a lone event far bigger than the ones just before it is dropped (real fast flicks ramp up, they don't jump).
    this.mHist = [0, 0, 0, 0];
    window.addEventListener('mousemove', (e) => {
      if (this.locked || this.dragLook) {
        const dx = e.movementX || 0, dy = e.movementY || 0;
        const m = Math.abs(dx) + Math.abs(dy);
        const recent = Math.max(this.mHist[0], this.mHist[1], this.mHist[2], this.mHist[3]);
        this.mHist.shift(); this.mHist.push(Math.min(m, recent * 3 + 60));
        if (m > 200 && m > recent * 3) return; // spike
        this.mdx += dx;
        this.mdy += dy;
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
    // raw (unaccelerated) mouse input where supported: smoother fast turns, no OS acceleration jumps
    const plain = () => {
      try {
        const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => { this.lockFailed = true; });
      } catch (e) { this.lockFailed = true; }
    };
    try {
      const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock({ unadjustedMovement: true });
      // (older browsers return nothing and simply ignore the option: the lock is already requested)
      if (p && p.catch) p.catch((err) => { if (err && err.name === 'NotSupportedError') plain(); else this.lockFailed = true; });
    } catch (e) { plain(); }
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
