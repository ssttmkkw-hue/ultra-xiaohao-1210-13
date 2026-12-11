// Unified input: keyboard, gamepad and touch.
export interface Controls {
  steer: number; // -1..1
  throttle: number; // 0..1
  brake: number; // 0..1
  drift: boolean;
  nitro: boolean;
}

type Btn = 'up' | 'down' | 'left' | 'right' | 'accel' | 'brake' | 'drift' | 'nitro' | 'ok' | 'back' | 'pause';

const KEYMAP: Record<string, Btn[]> = {
  ArrowUp: ['up', 'accel'],
  KeyW: ['up', 'accel'],
  ArrowDown: ['down', 'brake'],
  KeyS: ['down', 'brake'],
  ArrowLeft: ['left'],
  KeyA: ['left'],
  ArrowRight: ['right'],
  KeyD: ['right'],
  Space: ['drift'],
  KeyZ: ['drift', 'ok'],
  ShiftLeft: ['nitro'],
  ShiftRight: ['nitro'],
  KeyX: ['nitro', 'back'],
  KeyN: ['nitro'],
  Enter: ['ok'],
  NumpadEnter: ['ok'],
  Escape: ['back', 'pause'],
  Backspace: ['back'],
  KeyP: ['pause'],
};

export interface TouchZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  round?: boolean;
}

export class Input {
  held = new Set<Btn>();
  pressed = new Set<Btn>();
  private padPrev = new Set<Btn>();
  padAxis = 0;
  padThrottle = 0;
  padBrake = 0;
  usingPad = false;
  usingTouch = false;
  touches = new Map<number, { x: number; y: number }>();
  zones: TouchZone[] = [];
  touchHeld = new Set<string>();
  touchPressed = new Set<string>();
  /** taps in game-space coordinates for UI */
  taps: { x: number; y: number }[] = [];
  pointer: { x: number; y: number } | null = null;
  toGame: (cx: number, cy: number) => { x: number; y: number } = (x, y) => ({ x, y });
  anyKey = false;
  steerSmooth = 0;
  autoAccel = false;
  tiltSteer = 0;

  constructor(el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const b = KEYMAP[e.code];
      this.anyKey = true;
      this.usingPad = false;
      if (b) {
        e.preventDefault();
        for (const k of b) {
          if (!this.held.has(k)) this.pressed.add(k);
          this.held.add(k);
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      const b = KEYMAP[e.code];
      if (b) for (const k of b) this.held.delete(k);
    });
    window.addEventListener('blur', () => this.held.clear());
    const tp = (e: TouchEvent) => {
      e.preventDefault();
      this.usingTouch = true;
      this.anyKey = true;
      const prev = new Set(this.touchHeld);
      this.touches.clear();
      for (const t of Array.from(e.touches)) this.touches.set(t.identifier, this.toGame(t.clientX, t.clientY));
      this.touchHeld.clear();
      for (const p of this.touches.values()) {
        for (const z of this.zones) {
          if (z.round) {
            const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
            if ((p.x - cx) ** 2 + (p.y - cy) ** 2 <= (z.w / 2 + 6) ** 2) this.touchHeld.add(z.id);
          } else if (p.x >= z.x && p.x < z.x + z.w && p.y >= z.y && p.y < z.y + z.h) this.touchHeld.add(z.id);
        }
      }
      for (const id of this.touchHeld) if (!prev.has(id)) this.touchPressed.add(id);
    };
    el.addEventListener('touchstart', (e) => {
      for (const t of Array.from(e.changedTouches)) this.taps.push(this.toGame(t.clientX, t.clientY));
      tp(e);
    }, { passive: false });
    el.addEventListener('touchmove', tp, { passive: false });
    el.addEventListener('touchend', tp, { passive: false });
    el.addEventListener('touchcancel', tp, { passive: false });
    el.addEventListener('mousedown', (e) => {
      this.anyKey = true;
      this.taps.push(this.toGame(e.clientX, e.clientY));
    });
    el.addEventListener('mousemove', (e) => {
      this.pointer = this.toGame(e.clientX, e.clientY);
    });
  }

  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) {
      pad = p;
      break;
    }
    const now = new Set<Btn>();
    if (pad) {
      const b = (i: number) => (pad!.buttons[i] ? pad!.buttons[i].value : 0);
      const ax = pad.axes[0] ?? 0;
      this.padAxis = Math.abs(ax) > 0.12 ? ax : 0;
      if (b(14) > 0.5) this.padAxis = -1;
      if (b(15) > 0.5) this.padAxis = 1;
      this.padThrottle = Math.max(b(7), b(0));
      this.padBrake = Math.max(b(6), b(1) > 0.5 ? 1 : 0);
      if (b(12) > 0.5 || (pad.axes[1] ?? 0) < -0.6) now.add('up');
      if (b(13) > 0.5 || (pad.axes[1] ?? 0) > 0.6) now.add('down');
      if (this.padAxis < -0.6) now.add('left');
      if (this.padAxis > 0.6) now.add('right');
      if (b(0) > 0.5) now.add('ok');
      if (b(1) > 0.5) now.add('back');
      if (b(2) > 0.5 || b(5) > 0.5) now.add('drift');
      if (b(3) > 0.5 || b(4) > 0.5) now.add('nitro');
      if (b(9) > 0.5) now.add('pause');
      if (now.size || this.padThrottle > 0.1 || this.padAxis) {
        this.usingPad = true;
        this.anyKey = true;
      }
    } else {
      this.padAxis = 0;
      this.padThrottle = 0;
      this.padBrake = 0;
    }
    for (const k of now) if (!this.padPrev.has(k)) this.pressed.add(k);
    this.padPrev = now;
  }

  isHeld(b: Btn) {
    return this.held.has(b) || this.padPrev.has(b);
  }
  wasPressed(b: Btn) {
    return this.pressed.has(b);
  }
  tapped(id: string) {
    return this.touchPressed.has(id);
  }
  touch(id: string) {
    return this.touchHeld.has(id);
  }

  controls(dt: number): Controls {
    let target = 0;
    const l = this.isHeld('left') || this.touch('left');
    const r = this.isHeld('right') || this.touch('right');
    if (l) target -= 1;
    if (r) target += 1;
    if (this.padAxis) target = this.padAxis;
    // keyboard steering ramps for analog-like feel
    if (this.padAxis) this.steerSmooth = target;
    else {
      const rate = target === 0 ? 7 : Math.sign(target) !== Math.sign(this.steerSmooth) && this.steerSmooth !== 0 ? 9 : 4.2;
      const d = target - this.steerSmooth;
      this.steerSmooth += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    }
    const throttle = Math.max(this.isHeld('accel') || this.touch('accel') || (this.autoAccel && this.usingTouch) ? 1 : 0, this.padThrottle);
    const brake = Math.max(this.isHeld('brake') || this.touch('brake') ? 1 : 0, this.padBrake);
    return {
      steer: this.steerSmooth,
      throttle: brake > 0.5 && this.autoAccel && this.usingTouch ? 0 : throttle,
      brake,
      drift: this.isHeld('drift') || this.touch('drift'),
      nitro: this.isHeld('nitro') || this.touch('nitro'),
    };
  }

  endFrame() {
    this.pressed.clear();
    this.touchPressed.clear();
    this.taps.length = 0;
  }
}
