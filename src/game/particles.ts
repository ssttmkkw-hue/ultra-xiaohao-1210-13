// World-space particles (smoke, sparks, flames, debris, spray) projected through the renderer.
import { Renderer } from '../gfx/renderer';
import { css, RGB } from '../gfx/color';
import { glowImg } from '../art/props';
import { makeCanvas } from '../gfx/pixbuf';

export type PKind = 'smoke' | 'spark' | 'flame' | 'dust' | 'debris' | 'spray' | 'snow' | 'glint';

interface P {
  kind: PKind;
  z: number; // absolute (camera frame)
  x: number;
  y: number;
  vz: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  color: RGB;
  alpha: number;
}

const smokeImgs = new Map<string, HTMLCanvasElement>();
function puff(c: RGB): HTMLCanvasElement {
  const key = c.join(',');
  let cv = smokeImgs.get(key);
  if (cv) return cv;
  cv = makeCanvas(16, 16);
  const x = cv.getContext('2d')!;
  // pixel blob with dithered edge
  const id = x.createImageData(16, 16);
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 16; i++) {
      const d = Math.hypot(i - 7.5, j - 7.5) / 8;
      const a = Math.max(0, 1 - d * d);
      if (a * 16 > B[(j & 3) * 4 + (i & 3)] + 2) {
        const k = (j * 16 + i) * 4;
        const sh = 0.82 + 0.18 * (1 - j / 16);
        id.data[k] = c[0] * sh;
        id.data[k + 1] = c[1] * sh;
        id.data[k + 2] = c[2] * sh;
        id.data[k + 3] = 255;
      }
    }
  x.putImageData(id, 0, 0);
  smokeImgs.set(key, cv);
  return cv;
}

export class Particles {
  list: P[] = [];
  max = 420;

  spawn(kind: PKind, z: number, x: number, y: number, vz: number, vx: number, vy: number, life: number, size: number, color: RGB, grow = 0, alpha = 1) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ kind, z, x, y, vz, vx, vy, life, max: life, size, grow, color, alpha });
  }

  update(dt: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) {
        L[i] = L[L.length - 1];
        L.pop();
        continue;
      }
      p.z += p.vz * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark' || p.kind === 'debris' || p.kind === 'spray') {
        p.vy -= 9.8 * dt;
        if (p.y < 0) {
          p.y = 0;
          p.vy *= -0.35;
          p.vx *= 0.6;
          p.vz *= 0.8;
        }
      } else if (p.kind === 'smoke' || p.kind === 'dust') {
        p.vx *= 1 - dt * 1.5;
        p.vz *= 1 - dt * 1.2;
        p.vy += dt * 0.6;
      }
      p.size += p.grow * dt;
    }
  }

  draw(r: Renderer, shiftZ = 0) {
    const ctx = r.ctx;
    for (const p of this.list) {
      const pr = r.projectWorld(p.z + shiftZ, p.x, p.y);
      if (!pr) continue;
      if (pr.sy > pr.clip + 2) continue;
      const t = p.life / p.max;
      const s = Math.max(1, p.size * pr.sc);
      if (p.kind === 'smoke' || p.kind === 'dust') {
        ctx.globalAlpha = Math.min(1, t * 1.4) * p.alpha * (1 - pr.fog);
        const im = puff(p.color);
        ctx.drawImage(im, Math.round(pr.sx - s / 2), Math.round(pr.sy - s / 2), Math.round(s), Math.round(s));
      } else if (p.kind === 'spark' || p.kind === 'glint') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, t * 2) * p.alpha;
        ctx.fillStyle = css(p.color);
        const w = Math.max(1, Math.round(s));
        ctx.fillRect(Math.round(pr.sx), Math.round(pr.sy), w, w);
        // streak
        const pr2 = r.projectWorld(p.z + shiftZ - p.vz * 0.02, p.x - p.vx * 0.02, p.y - p.vy * 0.02);
        if (pr2) {
          ctx.strokeStyle = css(p.color, 0.6);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pr.sx, pr.sy);
          ctx.lineTo(pr2.sx, pr2.sy);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'flame') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = t * p.alpha;
        const g = glowImg(p.color, 32, 0.25);
        ctx.drawImage(g, pr.sx - s, pr.sy - s, s * 2, s * 2);
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'debris' || p.kind === 'spray') {
        ctx.globalAlpha = Math.min(1, t * 2) * p.alpha;
        ctx.fillStyle = css(p.color);
        const w = Math.max(1, Math.round(s));
        ctx.fillRect(Math.round(pr.sx - w / 2), Math.round(pr.sy - w / 2), w, w);
      }
    }
    ctx.globalAlpha = 1;
  }

  clear() {
    this.list.length = 0;
  }
}
