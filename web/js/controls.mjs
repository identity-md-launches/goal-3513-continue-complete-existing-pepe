// PEPE RUN practice controls: keyboard + touch/pointer -> engine button mask.
// Mask bit 1 = jump, bit 2 = duck (the contract of ../game/engine.mjs stepRun).
//
// Presses are latched: a tap that starts and ends between two 60 Hz ticks still
// reaches the engine for exactly one tick, so quick taps on fast phones are never lost.

export const BTN_JUMP = 1;
export const BTN_DUCK = 2;

export const KEY_MAP = Object.freeze({
  Space: BTN_JUMP,
  ArrowUp: BTN_JUMP,
  KeyW: BTN_JUMP,
  ArrowDown: BTN_DUCK,
  KeyS: BTN_DUCK,
});

export function maskForKey(code) {
  return KEY_MAP[code] || 0;
}

export class ControlState {
  constructor() {
    this.held = new Map(); // source id -> mask bit
    this.latched = 0; // bits pressed since the last tick
  }

  press(source, bit) {
    if (!bit) return;
    if (this.held.has(source)) return; // key repeat / already down (0 = suppressed until release)
    this.held.set(source, bit);
    this.latched |= bit;
  }

  release(source) {
    this.held.delete(source);
  }

  releaseAll() {
    this.held.clear();
    this.latched = 0;
  }

  heldMask() {
    let m = 0;
    for (const bit of this.held.values()) m |= bit;
    return m;
  }

  // Mask to feed into one stepRun tick. Clears latched presses.
  consume() {
    const m = this.heldMask() | this.latched;
    this.latched = 0;
    return m & (BTN_JUMP | BTN_DUCK);
  }

  peek() {
    return (this.heldMask() | this.latched) & (BTN_JUMP | BTN_DUCK);
  }
}

const INTERACTIVE = [
  'button', 'a[href]', 'area[href]', 'input', 'select', 'textarea', 'summary',
  'audio[controls]', 'video[controls]', '[tabindex]:not([tabindex="-1"])',
  '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]',
  '[role="switch"]', '[role="slider"]', '[role="combobox"]', '[role="menuitem"]',
  '[role="spinbutton"]', '[role="tab"]', '[role="textbox"]',
].join(',');

// Wire DOM events. `onAction(name)` receives 'start' / 'pause' / 'mute' meta actions.
// Returns a function that removes every listener.
export function bindControls({ target = globalThis, controls, jumpEl, duckEl, onAction, isTyping, onGesture } = {}) {
  const offs = [];
  const on = (el, type, fn, opts) => {
    if (!el) return;
    el.addEventListener(type, fn, opts);
    offs.push(() => el.removeEventListener(type, fn, opts));
  };

  // any first key/pointer gesture may unlock audio (browser autoplay policy); never alters inputs
  for (const t of ['pointerdown', 'keydown']) on(target, t, () => { if (onGesture) onGesture(); }, true);
  on(target, 'keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || (isTyping && isTyping(e))) return;
    const source = e.composedPath?.()[0] || e.target;
    const interactive = source?.closest?.(INTERACTIVE);
    const activation = e.code === 'Space' || e.code === 'Enter';
    const padBit = activation && interactive
      ? (interactive === jumpEl ? BTN_JUMP : interactive === duckEl ? BTN_DUCK : 0)
      : 0;
    if (!padBit && (interactive || source?.isContentEditable)) return;
    const bit = padBit || maskForKey(e.code);
    if (bit) {
      e.preventDefault();
      // a press that starts or replays the run is consumed by that action, not sent as a jump
      if (e.repeat) return;
      if (onAction && onAction('input', bit) === true) { controls.held.set('key:' + e.code, 0); return; }
      controls.press('key:' + e.code, bit);
      return;
    }
    if (e.repeat) return;
    if (e.code === 'Enter') { e.preventDefault(); onAction && onAction('start'); }
    else if (e.code === 'KeyP' || e.code === 'Escape') onAction && onAction('pause');
    else if (e.code === 'KeyM') onAction && onAction('mute');
  });
  on(target, 'keyup', (e) => {
    controls.release('key:' + e.code);
  });
  on(target, 'blur', () => controls.releaseAll());

  const pad = (el, bit) => {
    on(el, 'pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* not supported */ }
      el.setAttribute('aria-pressed', 'true');
      if (onAction && onAction('input', bit) === true) return;
      controls.press('ptr:' + bit + ':' + e.pointerId, bit);
    });
    const up = (e) => {
      el.setAttribute('aria-pressed', 'false');
      controls.release('ptr:' + bit + ':' + e.pointerId);
    };
    on(el, 'pointerup', up);
    on(el, 'pointercancel', up);
    on(el, 'lostpointercapture', up);
    on(el, 'contextmenu', (e) => e.preventDefault());
  };
  pad(jumpEl, BTN_JUMP);
  pad(duckEl, BTN_DUCK);

  return () => offs.forEach((f) => f());
}
