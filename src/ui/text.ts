// Pixel font text rendering on canvas with color/gradient atlases.
import { GLYPHS, FW, FH } from './fontpix';
import { makeCanvas } from '../gfx/pixbuf';

const CHARS = Object.keys(GLYPHS);
const IDX = new Map(CHARS.map((c, i) => [c, i]));
const atlasCache = new Map<string, HTMLCanvasElement>();
const CW = FW + 1;

/** fill: css color or gradient spec "grad:#top,#mid,#bot" */
function atlas(fill: string): HTMLCanvasElement {
  let a = atlasCache.get(fill);
  if (a) return a;
  a = makeCanvas(CHARS.length * CW, FH);
  const x = a.getContext('2d')!;
  const id = x.createImageData(a.width, FH);
  let cols: number[][] = [];
  const parse = (h: string) => {
    const v = parseInt(h.replace('#', ''), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  };
  if (fill.startsWith('grad:')) {
    const stops = fill.slice(5).split(',').map(parse);
    for (let j = 0; j < FH; j++) {
      const t = (j / (FH - 1)) * (stops.length - 1);
      const k = Math.min(stops.length - 2, Math.floor(t));
      const f = t - k;
      cols.push(stops[k].map((c, i) => Math.round(c + (stops[k + 1][i] - c) * f)));
    }
  } else {
    const c = parse(fill);
    cols = new Array(FH).fill(c);
  }
  CHARS.forEach((ch, ci) => {
    const g = GLYPHS[ch];
    for (let j = 0; j < FH; j++)
      for (let i = 0; i < FW; i++)
        if (g[j * FW + i] === '#') {
          const k = (j * a!.width + ci * CW + i) * 4;
          id.data[k] = cols[j][0];
          id.data[k + 1] = cols[j][1];
          id.data[k + 2] = cols[j][2];
          id.data[k + 3] = 255;
        }
  });
  x.putImageData(id, 0, 0);
  atlasCache.set(fill, a);
  return a;
}

export interface TextOpts {
  color?: string;
  scale?: number;
  align?: 'left' | 'center' | 'right';
  shadow?: string | null;
  outline?: string | null;
  spacing?: number;
  italic?: boolean;
}

export function textWidth(s: string, scale = 1, spacing = 1) {
  return s.length * (FW + spacing) * scale - spacing * scale;
}

export function drawText(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: TextOpts = {}) {
  s = s.toUpperCase();
  const scale = o.scale ?? 1;
  const sp = o.spacing ?? 1;
  const w = textWidth(s, scale, sp);
  let x0 = x;
  if (o.align === 'center') x0 = x - w / 2;
  else if (o.align === 'right') x0 = x - w;
  x0 = Math.round(x0);
  y = Math.round(y);
  if (scale !== Math.round(scale)) {
    // animated (fractional) scales: draw directly, don't pollute the glyph cache
    if (o.outline) {
      const a = atlas(o.outline);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) blitStr(ctx, a, s, x0 + dx * Math.max(1, scale / 2 | 0), y + dy * Math.max(1, scale / 2 | 0), scale, sp, o.italic);
    }
    if (o.shadow) blitStr(ctx, atlas(o.shadow), s, x0 + Math.max(1, scale >> 1), y + Math.max(1, scale >> 1), scale, sp, o.italic);
    blitStr(ctx, atlas(o.color ?? '#ffffff'), s, x0, y, scale, sp, o.italic);
    return w;
  }
  // one cached composite (outline + shadow + fill, italic shear baked in) per glyph and style:
  // 1 drawImage per character instead of up to 9 passes x 7 sheared rows
  const key = `${scale}|${o.italic ? 1 : 0}|${o.color ?? '#ffffff'}|${o.outline ?? ''}|${o.shadow ?? ''}`;
  let st = styleCache.get(key);
  if (!st) {
    if (styleCache.size > 160) styleCache.clear();
    st = new Map();
    styleCache.set(key, st);
  }
  let cx = x0;
  for (const ch of s) {
    if (ch !== ' ') {
      let g = st.get(ch);
      if (!g) {
        g = glyphSprite(ch, scale, o);
        st.set(ch, g);
      }
      ctx.drawImage(g, cx - GPAD, y - GPAD);
    }
    cx += (FW + sp) * scale;
  }
  return w;
}

const GPAD = 4;
const styleCache = new Map<string, Map<string, HTMLCanvasElement>>();
function glyphSprite(ch: string, scale: number, o: TextOpts): HTMLCanvasElement {
  const shear = o.italic ? Math.round(((FH - 1) * scale) / 3) : 0;
  const c = makeCanvas(FW * scale + shear + GPAD * 2, FH * scale + GPAD * 2);
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  const ox = GPAD, oy = GPAD;
  if (o.outline) {
    const a = atlas(o.outline);
    const d = Math.max(1, (scale / 2) | 0);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) blitStr(x, a, ch, ox + dx * d, oy + dy * d, scale, 1, o.italic);
  }
  if (o.shadow) blitStr(x, atlas(o.shadow), ch, ox + Math.max(1, scale >> 1), oy + Math.max(1, scale >> 1), scale, 1, o.italic);
  blitStr(x, atlas(o.color ?? '#ffffff'), ch, ox, oy, scale, 1, o.italic);
  return c;
}

function blitStr(ctx: CanvasRenderingContext2D, a: HTMLCanvasElement, s: string, x: number, y: number, scale: number, sp: number, italic?: boolean) {
  let cx = x;
  for (const ch of s) {
    const i = IDX.get(ch) ?? IDX.get('?')!;
    if (ch !== ' ') {
      if (italic) {
        // shear by drawing rows with offsets
        for (let j = 0; j < FH; j++) {
          const off = Math.round(((FH - 1 - j) * scale) / 3);
          ctx.drawImage(a, i * CW, j, FW, 1, cx + off, y + j * scale, FW * scale, scale);
        }
      } else ctx.drawImage(a, i * CW, 0, FW, FH, cx, y, FW * scale, FH * scale);
    }
    cx += (FW + sp) * scale;
  }
}

/** Format seconds as M:SS.mmm */
export function fmtTime(t: number, ms = 3) {
  if (!isFinite(t)) return '-:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const ss = Math.floor(s);
  const frac = Math.floor((s - ss) * Math.pow(10, ms));
  return `${m}:${ss.toString().padStart(2, '0')}.${frac.toString().padStart(ms, '0')}`;
}
export function ordinal(n: number) {
  return n + (n % 10 === 1 && n % 100 !== 11 ? 'ST' : n % 10 === 2 && n % 100 !== 12 ? 'ND' : n % 10 === 3 && n % 100 !== 13 ? 'RD' : 'TH');
}
