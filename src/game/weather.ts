// Camera-space weather particles: falling leaves, snow, rain, blowing dust.
import type { Camera } from '../gfx/renderer';
import { Rng } from '../core/math';

interface WP {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  rot: number;
  c: number;
  s: number;
}

const LEAF = ['#d8502a', '#e8862a', '#f0b83a', '#b8382a', '#c86a20'];
const SNOW = ['#ffffff', '#e8f0ff', '#d0dcf0'];
const DUST = ['#d8a070', '#c89060', '#e8b888'];

export class Weather {
  kind: string;
  list: WP[] = [];
  rng = new Rng(5);
  intensity = 1;
  wind = 0;
  t = 0;
  constructor(kind: string) {
    this.kind = kind;
    const n = kind === 'snow' ? 170 : kind === 'rain' ? 160 : kind === 'leaves' ? 46 : kind === 'dust' ? 90 : 0;
    for (let i = 0; i < n; i++) this.list.push(this.make(true));
  }
  make(init: boolean): WP {
    const r = this.rng;
    return {
      x: r.range(-30, 30),
      y: r.range(-2, this.kind === 'dust' ? 5 : 16),
      z: init ? r.range(2, 60) : r.range(40, 70),
      vx: r.range(-1, 1),
      vy: this.kind === 'rain' ? -r.range(14, 18) : this.kind === 'snow' ? -r.range(1.2, 2.5) : this.kind === 'leaves' ? -r.range(1, 2) : r.range(-0.3, 0.3),
      rot: r.range(0, 6.28),
      c: r.int(0, 4),
      s: r.range(0.6, 1.4),
    };
  }
  update(dt: number, speed: number, cam: Camera) {
    if (!this.list.length) return;
    this.t += dt;
    this.wind = Math.sin(this.t * 0.3) * 1.5 + (this.kind === 'dust' ? 8 : 0);
    for (const p of this.list) {
      p.z -= speed * dt;
      p.y += p.vy * dt;
      p.x += (p.vx + this.wind) * dt;
      p.rot += dt * 4;
      if (p.z < 0.8 || p.y < -3) Object.assign(p, this.make(false));
      if (p.x > 40) p.x -= 80;
      if (p.x < -40) p.x += 80;
    }
    void cam;
  }
  draw(ctx: CanvasRenderingContext2D, cam: Camera, W: number, speed: number, amount = 1) {
    if (!this.list.length || amount <= 0) return;
    const f = cam.f;
    const hor = cam.horizon;
    const camH = 2.85;
    for (const p of this.list) {
      const sc = f / p.z;
      const sx = W / 2 + p.x * sc;
      const sy = hor - (p.y - camH) * sc;
      if (sx < -10 || sx > W + 10 || sy < -10 || sy > 400) continue;
      if (this.kind === 'snow') {
        const s = Math.max(1, Math.round(0.06 * sc * p.s));
        ctx.fillStyle = SNOW[p.c % 3];
        ctx.globalAlpha = Math.min(1, amount * (1.2 - p.z / 70));
        const st = Math.min(6, (speed / p.z) * 0.12);
        ctx.fillRect(Math.round(sx), Math.round(sy), s, s + Math.round(st * 0.3));
      } else if (this.kind === 'rain') {
        const len = Math.max(2, (0.5 + speed * 0.01) * sc * 0.3);
        ctx.strokeStyle = 'rgba(170,190,220,' + (0.45 * amount).toFixed(2) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        const dx = (sx - W / 2) * 0.04 * (speed / 60);
        ctx.lineTo(sx + dx, sy - len);
        ctx.stroke();
      } else if (this.kind === 'leaves') {
        const s = Math.max(1, 0.18 * sc * p.s);
        ctx.fillStyle = LEAF[p.c % LEAF.length];
        ctx.globalAlpha = amount;
        const w = Math.max(1, Math.round(s * Math.abs(Math.cos(p.rot)))), h = Math.max(1, Math.round(s * 0.6));
        ctx.fillRect(Math.round(sx - w / 2), Math.round(sy), w, h);
      } else if (this.kind === 'dust') {
        const s = Math.max(1, Math.round(0.05 * sc * p.s));
        ctx.fillStyle = DUST[p.c % 3];
        ctx.globalAlpha = Math.min(0.85, 0.6 * amount);
        // heavier dust = longer wind-blown streaks
        ctx.fillRect(Math.round(sx), Math.round(sy), Math.round(s * 3 * (1 + Math.min(4, Math.max(0, amount - 1)) * 0.7)), s);
      }
    }
    ctx.globalAlpha = 1;
  }
}
