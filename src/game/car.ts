// Car entity: arcade physics shared by player and AI racers, plus sprite drawing.
import { CarSpec } from './cars';
import { CarSpriteSet } from '../art/carSprites';
import { Controls } from '../core/input';
import { Track, Segment, SEG } from './track';
import { Renderer, Drawable } from '../gfx/renderer';
import { fogged, FOG_LEVELS, glowImg } from '../art/props';
import { clamp, lerp, approach, sign } from '../core/math';
import { RGB } from '../gfx/color';

export const RUMBLE = 0.75;
export const PLAYER_SCALE = 50; // sprite px per meter for the player car

export interface DriftState {
  active: boolean;
  dir: number;
  time: number;
  level: number;
  cool: number;
}

export class Car implements Drawable {
  spec: CarSpec;
  sprites: CarSpriteSet;
  name: string;
  dist = 0; // total distance (m)
  z = 0; // draw z (camera frame), set per frame
  x = 0;
  v = 0;
  vx = 0;
  steer = 0;
  yawVis = 0;
  drift: DriftState = { active: false, dir: 0, time: 0, level: 0, cool: 0 };
  nitro = 30;
  nitroOn = false;
  boost = 0; // mini-turbo timer
  boostPower = 0;
  spin = 0; // loss of control timer
  spinDir = 1;
  stun = 0; // reduced control after hit
  shake = 0;
  braking = false;
  throttle = 0;
  gear = 0;
  rpm = 900;
  shiftT = 0;
  surface: 'road' | 'rumble' | 'off' = 'road';
  slip = 0; // slipstream factor 0..1
  isPlayer = false;
  isGhost = false;
  isTraffic = false;
  alpha = 1;
  lap = 0;
  finished = false;
  finishTime = 0;
  place = 0;
  lapStart = 0;
  bestLap = Infinity;
  lastLap = 0;
  wallScrape = 0;
  offTime = 0;
  phaseDist = 0;
  gripMul = 1;
  ai: any = null;
  lights = false;
  justShifted = 0;
  airborne = 0;
  bob = 0;
  hitFlash = 0;
  id = 0;
  color: RGB = [255, 255, 255];

  constructor(spec: CarSpec, sprites: CarSpriteSet, name: string) {
    this.spec = spec;
    this.sprites = sprites;
    this.name = name;
  }

  get kmh() {
    return this.v * 3.6;
  }

  /** gear ratios mapped to speed */
  gearTop(g: number) {
    const n = this.spec.voice.gears;
    return this.spec.vmax * 1.08 * Math.pow((g + 1) / n, 0.78);
  }

  updateGearbox(dt: number) {
    const vc = this.spec.voice;
    const n = vc.gears;
    if (this.shiftT > 0) this.shiftT -= dt;
    const top = this.gearTop(this.gear);
    let r = this.v / top;
    if (r > 0.985 && this.gear < n - 1 && this.throttle > 0.3) {
      this.gear++;
      this.shiftT = 0.16;
      this.justShifted = 1;
    } else if (this.gear > 0 && this.v < this.gearTop(this.gear - 1) * 0.72) {
      this.gear--;
      this.justShifted = -1;
    }
    r = this.v / this.gearTop(this.gear);
    const target = vc.idle + (vc.redline - vc.idle) * clamp(r, 0, 1.03);
    let rpm = this.gear === 0 && this.v < 4 ? vc.idle + this.throttle * (vc.redline * 0.55 - vc.idle) : target;
    if (this.surface === 'off' && this.throttle > 0.5) rpm += 500; // wheelspin
    if (this.drift.active && this.throttle > 0.5) rpm += 350;
    this.rpm = lerp(this.rpm, rpm, 1 - Math.exp(-dt * (this.shiftT > 0 ? 25 : 12)));
  }

  /**
   * Arcade physics step.
   * Lateral model: vx' = steer*G - kappa*v^2 - c*vx  (you must steer through bends; centrifugal pushes outward).
   */
  step(ctl: Controls, dt: number, track: Track, gripTheme = 1) {
    const s = this.spec;
    const seg = track.seg(this.dist);
    const ax = Math.abs(this.x);
    const edge = seg.hw + RUMBLE;
    this.surface = ax > edge + 0.4 ? 'off' : ax > seg.hw - 0.3 ? 'rumble' : 'road';
    let steer = ctl.steer;
    let throttle = ctl.throttle;
    let brake = ctl.brake;
    if (this.spin > 0) {
      this.spin -= dt;
      steer *= 0.15;
      throttle *= 0.2;
    }
    if (this.stun > 0) {
      this.stun -= dt;
      steer *= 0.55;
    }
    this.throttle = throttle;
    this.braking = brake > 0.1;
    this.steer = steer;

    // grip
    let grip = s.grip * gripTheme * this.gripMul;
    if (seg.ice > 0) grip *= 1 - 0.5 * seg.ice;
    if (this.surface === 'off') grip *= 0.62;
    const vr = this.v / s.vmax;
    grip *= lerp(1, s.highSpeedGrip, clamp((vr - 0.6) / 0.5, 0, 1));
    const lowSpeed = clamp(this.v / 14, 0, 1);

    // ---- drift ----
    const d = this.drift;
    if (d.cool > 0) d.cool -= dt;
    let driftEvent = 0;
    if (!d.active) {
      if (ctl.drift && Math.abs(steer) > 0.3 && this.v > 22 && d.cool <= 0 && this.spin <= 0) {
        d.active = true;
        d.dir = sign(steer);
        d.time = 0;
        d.level = 0;
        // initial kick outward (rear steps out)
        this.vx -= d.dir * 1.2;
      }
    } else {
      d.time += dt;
      const lvl = d.time > 1.9 ? 2 : d.time > 0.8 ? 1 : 0;
      if (lvl > d.level) {
        d.level = lvl;
        driftEvent = lvl;
      }
      const end = !ctl.drift || this.v < 15 || this.spin > 0;
      if (end) {
        d.active = false;
        d.cool = 0.25;
        if (d.level > 0 && this.spin <= 0 && this.surface !== 'off') {
          this.boost = d.level === 2 ? 1.25 : 0.65;
          this.boostPower = d.level;
          this.v += d.level === 2 ? 3.2 : 1.8;
          driftEvent = 10 + d.level; // released with boost
        } else driftEvent = -1;
        d.level = 0;
      }
    }

    // ---- nitro ----
    if (ctl.nitro && !this.nitroOn && this.nitro > 8 && this.spin <= 0) this.nitroOn = true;
    if (this.nitroOn) {
      this.nitro -= dt * 26;
      if (!ctl.nitro || this.nitro <= 0) {
        this.nitroOn = false;
        if (this.nitro < 0) this.nitro = 0;
      }
    }
    if (this.boost > 0) this.boost -= dt;

    // ---- longitudinal ----
    let vmax = s.vmax * (this.nitroOn ? 1.17 : 1) * (1 + this.slip * 0.045) * (this.boost > 0 ? 1.05 : 1);
    if (this.surface === 'off') vmax *= 0.46;
    let a = 0;
    if (throttle > 0) {
      let acc = s.accel * (this.nitroOn ? 1.65 : 1) * (this.boost > 0 ? 1.45 : 1) * (1 + this.slip * 0.25);
      if (this.v < vmax) a = acc * throttle * (1 - Math.pow(this.v / vmax, s.accelCurve));
      else a = -(this.v - vmax) * (this.surface === 'off' ? 1.6 : 0.7);
      if (this.shiftT > 0) a *= 0.35;
    } else {
      a = -(1.6 + this.v * 0.028);
      if (this.v > vmax) a -= (this.v - vmax) * 1.2;
    }
    if (brake > 0) a -= s.brake * brake * (this.surface === 'off' ? 0.7 : 1);
    if (d.active) a -= s.driftScrub * (0.55 + 0.45 * Math.max(0, steer * d.dir));
    if (this.surface === 'rumble') a -= 0.8;
    this.v = Math.max(0, this.v + a * dt);

    // ---- lateral ----
    const kap = seg.kappa;
    const v2k = kap * this.v * this.v;
    const c = 3.0 * (0.8 + 0.2 * s.steer);
    let latA: number;
    if (d.active) {
      const k = steer * d.dir; // into the turn = +1
      latA = d.dir * grip * s.driftGrip * (0.62 + 0.48 * k) * lowSpeed;
    } else {
      latA = steer * grip * (0.85 + 0.15 * s.steer) * lowSpeed;
    }
    this.vx += (latA - v2k - c * this.vx) * dt;
    this.x += this.vx * dt;

    // barriers
    this.wallScrape = 0;
    if (seg.barrier > 0 && Math.abs(this.x) > seg.barrier) {
      const sd = sign(this.x);
      this.x = sd * seg.barrier;
      const hit = Math.max(0, this.vx * sd);
      this.vx = -sd * Math.max(1.2, hit * 0.45);
      this.v *= 1 - Math.min(0.25, 0.012 + hit * 0.02);
      this.wallScrape = 1 + hit;
      if (d.active) {
        d.active = false;
        d.level = 0;
        d.cool = 0.4;
      }
    }
    // hard limit far off-road
    const lim = edge + 60;
    if (Math.abs(this.x) > lim) {
      this.x = sign(this.x) * lim;
      this.vx = 0;
    }
    if (this.surface === 'off') this.offTime += dt;
    else this.offTime = 0;

    // ---- visual yaw ----
    let yawT = clamp(this.vx / Math.max(8, this.v), -0.5, 0.5) * 1.6 + steer * 0.1;
    if (d.active) yawT = d.dir * (0.34 + 0.18 * Math.max(0, steer * d.dir)) + this.vx * 0.01;
    if (this.spin > 0) yawT = this.spinDir * Math.sin(this.spin * 9) * 0.7;
    this.yawVis = approach(this.yawVis, yawT, dt * (d.active ? 2.6 : 4.5));

    this.dist += this.v * dt;
    this.phaseDist += this.v * dt;
    this.updateGearbox(dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 3);
    if (this.hitFlash > 0) this.hitFlash -= dt;
    return driftEvent;
  }

  // ---------------- drawing ----------------
  draw(r: Renderer, sx: number, sy: number, sc: number, clip: number, fog: number, seg: Segment) {
    const ctx = r.ctx;
    const set = this.sprites;
    const S = set.scale;
    const viewYaw = Math.atan((sx - r.W / 2) / r.cam.f);
    const yaw = this.yawVis - viewYaw * 0.9;
    const phase = Math.floor(this.phaseDist / 0.9) & 1;
    const fr = set.frame(yaw, this.braking || this.lights, phase);
    let k = sc / S; // sprite scale
    let img = fr.img;
    let ax = fr.ax, ay = fr.ay;
    if (this.isPlayer) k = 1;
    let w = img.width * k;
    if (w < img.width * 0.55) {
      img = w < img.width * 0.28 ? fr.quarter : fr.half;
      const m = fr.img.width / img.width;
      ax /= m;
      ay /= m;
      k *= m;
      w = img.width * k;
    }
    if (w < 1.5) return;
    let bob = 0;
    if (this.isPlayer) {
      if (this.surface === 'off') bob = (Math.random() - 0.5) * 2.2;
      else if (this.surface === 'rumble') bob = (Math.random() - 0.5) * 1.2;
      else if (this.v > 60) bob = Math.random() < 0.15 ? -1 : 0;
      bob += (Math.random() - 0.5) * this.shake * 6;
    }
    const x0 = sx - ax * k;
    const y0 = sy - ay * k + bob;
    const h = img.height * k;
    // shadow
    if (!this.isGhost && sy < clip + 2) {
      ctx.fillStyle = r.theme.night ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      const sw = this.spec ? 1.25 * sc * (this.isPlayer ? S / sc : 1) : sc;
      ctx.ellipse(sx, sy - 0.05 * sc, sw * 1.05, Math.max(1, sw * 0.22), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const fogL = Math.round(fog * FOG_LEVELS);
    if (fogL >= FOG_LEVELS) return;
    const im = fogged(fogCacheFor(this), img, fogL, r.fogColor);
    if (this.alpha < 1) ctx.globalAlpha = this.alpha;
    r.blit(im, x0, y0, w, h, clip + bob);
    if (this.hitFlash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.7, this.hitFlash * 3);
      r.blit(im, x0, y0, w, h, clip + bob);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
    const scl = this.isPlayer ? S : sc;
    // night tail lights & brake glow
    if ((r.theme.night || seg.tunnel || this.braking) && !this.isGhost) {
      const bright = this.braking ? 1 : 0.55;
      if (r.theme.night || seg.tunnel || this.braking) {
        ctx.globalCompositeOperation = 'lighter';
        const gi = glowImg([255, 40, 30], 32);
        const rr = (this.braking ? 0.75 : 0.5) * scl;
        ctx.globalAlpha = (r.theme.night || seg.tunnel ? 0.9 : 0.5) * bright * (1 - fog);
        const ly = sy - 0.62 * scl + bob;
        for (const lx of [-0.62, 0.62]) {
          const gx = sx + (lx * Math.cos(yaw)) * scl;
          if (ly < clip) ctx.drawImage(gi, gx - rr, ly - rr, rr * 2, rr * 2);
        }
        if (r.theme.wet > 0 && (r.theme.night || seg.tunnel)) {
          ctx.globalAlpha = 0.25 * r.theme.wet * (1 - fog);
          for (const lx of [-0.62, 0.62]) {
            const gx = sx + lx * scl;
            ctx.drawImage(gi, gx - rr * 0.5, sy + 1, rr, Math.min(r.H - sy, 2.2 * scl));
          }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // nitro flames
    if (this.nitroOn || this.boost > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const fl = this.nitroOn ? 1 : 0.6;
      const col: RGB = this.nitroOn ? [80, 160, 255] : this.boostPower === 2 ? [255, 140, 40] : [90, 170, 255];
      const gi = glowImg(col, 32, 0.3);
      for (const lx of [-0.45, 0.45]) {
        const fx = sx + lx * scl * Math.cos(yaw) - Math.sin(yaw) * scl * 0.9;
        const fy = sy - 0.3 * scl + bob;
        const len = (0.5 + Math.random() * 0.5) * scl * 0.9 * fl;
        ctx.globalAlpha = 0.9;
        ctx.drawImage(gi, fx - len * 0.5, fy - len * 0.35, len, len * 0.7);
        ctx.drawImage(glowImg([255, 255, 255], 16, 0.4), fx - len * 0.18, fy - len * 0.12, len * 0.36, len * 0.24);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

const caches = new WeakMap<Car, Map<HTMLCanvasElement, HTMLCanvasElement[]>>();
function fogCacheFor(c: Car) {
  let m = caches.get(c.sprites as any);
  if (!m) {
    m = new Map();
    caches.set(c.sprites as any, m);
  }
  return m;
}

export { SEG };
