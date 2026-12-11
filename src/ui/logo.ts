// APEX MIRAGE logo: chrome/sunset pixel lettering with speed stripes and a moving shine.
import { drawText, textWidth } from './text';
import { makeCanvas } from '../gfx/pixbuf';

interface LogoImg {
  c: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  w: number;
  h: number;
}
const cache = new Map<string, LogoImg>();

function build(big: boolean): LogoImg {
  const s1 = big ? 5 : 2;
  const s2 = big ? 7 : 3;
  const w1 = textWidth('APEX', s1, 1) + s1 * 3;
  const w2 = textWidth('MIRAGE', s2, 1) + s2 * 3;
  const W = Math.max(w1, w2) + (big ? 70 : 30);
  const H = 7 * s1 + 7 * s2 + (big ? 34 : 16);
  const c = makeCanvas(W, H);
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  const cx = W / 2;
  const y1 = 2;
  const y2 = y1 + 7 * s1 + (big ? 3 : 1);
  // deep shadow
  drawText(x, 'APEX', cx + s1, y1 + s1 + 1, { scale: s1, align: 'center', color: '#120a28', italic: true });
  drawText(x, 'MIRAGE', cx + s2 * 0.6, y2 + s2 + 1, { scale: s2, align: 'center', color: '#120a28', italic: true });
  // chrome APEX
  drawText(x, 'APEX', cx, y1, { scale: s1, align: 'center', color: 'grad:#ffffff,#bfe8ff,#4a8ad8', outline: '#0c1430', italic: true });
  // sunset MIRAGE
  drawText(x, 'MIRAGE', cx, y2, { scale: s2, align: 'center', color: 'grad:#fff6b0,#ff9a3c,#e8285a', outline: '#1a0820', italic: true });
  // horizontal "horizon" cuts through MIRAGE lower half (classic 80s chrome)
  const id = x.getImageData(0, 0, W, H);
  const d = id.data;
  const cutY = [y2 + Math.round(7 * s2 * 0.62), y2 + Math.round(7 * s2 * 0.78), y2 + Math.round(7 * s2 * 0.9)];
  for (let k = 0; k < cutY.length; k++) {
    const yy = cutY[k];
    for (let xx = 0; xx < W; xx++) {
      const o = (yy * W + xx) * 4;
      // only cut inside letters (not outline)
      if (d[o + 3] > 0 && d[o] > 120) {
        d[o] = 40 + k * 10;
        d[o + 1] = 10;
        d[o + 2] = 60;
      }
    }
  }
  x.putImageData(id, 0, 0);
  // speed stripes to the left of MIRAGE and right of APEX
  const stripe = (sx: number, sy: number, len: number, col: string, dir: number) => {
    x.fillStyle = col;
    for (let i = 0; i < len; i++) x.fillRect(sx + dir * i, sy, 1, big ? 2 : 1);
  };
  const lw = textWidth('MIRAGE', s2, 1);
  const left = cx - lw / 2 - 6;
  const cols = ['#ffe27a', '#ff9a3c', '#ff4a6a', '#b03ad8'];
  for (let i = 0; i < 4; i++) stripe(left - i * 3, y2 + (big ? 8 : 4) + i * (big ? 6 : 3), (big ? 36 : 14) - i * (big ? 6 : 2), cols[i], -1);
  const aw = textWidth('APEX', s1, 1);
  const right = cx + aw / 2 + 8;
  for (let i = 0; i < 3; i++) stripe(right + i * 3, y1 + (big ? 6 : 3) + i * (big ? 6 : 3), (big ? 30 : 12) - i * (big ? 7 : 3), ['#bfe8ff', '#6ab0ff', '#3a6ad8'][i], 1);
  // subtitle
  const sub = 'ARCADE  ROAD  RACER';
  const sy = y2 + 7 * s2 + (big ? 10 : 4);
  if (big) {
    const sw = textWidth(sub, 1, 2);
    x.fillStyle = '#ff4a6a';
    x.fillRect(Math.round(cx - sw / 2 - 26), sy + 3, 18, 1);
    x.fillRect(Math.round(cx + sw / 2 + 8), sy + 3, 18, 1);
    drawText(x, sub, cx, sy, { scale: 1, align: 'center', color: '#ffffff', spacing: 2, shadow: '#1a0820' });
  }
  // shine mask (letters only)
  const mask = makeCanvas(W, H);
  const mx = mask.getContext('2d')!;
  mx.drawImage(c, 0, 0);
  return { c, mask, w: W, h: H };
}

const shineC = makeCanvas(8, 8);

export function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, scale = 1) {
  const big = scale >= 0.9;
  const key = big ? 'big' : 'small';
  let L = cache.get(key);
  if (!L) {
    L = build(big);
    cache.set(key, L);
  }
  const bob = big ? Math.round(Math.sin(t * 1.6) * 2) : 0;
  const lx = Math.round(x - L.w / 2), ly = Math.round(y - L.h / 2) + bob;
  ctx.drawImage(L.c, lx, ly);
  // moving diagonal shine every ~3.5 s
  const p = (t % 3.5) / 1.1;
  if (p < 1) {
    if (shineC.width !== L.w || shineC.height !== L.h) {
      shineC.width = L.w;
      shineC.height = L.h;
    }
    const s = shineC.getContext('2d')!;
    s.clearRect(0, 0, L.w, L.h);
    s.globalCompositeOperation = 'source-over';
    s.drawImage(L.mask, 0, 0);
    s.globalCompositeOperation = 'source-in';
    const sx = -40 + p * (L.w + 80);
    s.fillStyle = 'rgba(255,255,255,0.85)';
    s.beginPath();
    s.moveTo(sx, 0);
    s.lineTo(sx + (big ? 10 : 5), 0);
    s.lineTo(sx + (big ? 10 : 5) - L.h * 0.5, L.h);
    s.lineTo(sx - L.h * 0.5, L.h);
    s.fill();
    s.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(shineC, lx, ly);
    ctx.globalCompositeOperation = 'source-over';
  }
}
