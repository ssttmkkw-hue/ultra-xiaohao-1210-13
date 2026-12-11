// Indexed-color textures with per-row palette transforms (fog / lighting) for the road renderer.
import { RGB, bayer } from './color';
import { clamp } from '../core/math';

export const PF_ROAD = 1; // receives road alternation + wetness
export const PF_GROUND = 2; // receives ground alternation
export const PF_SPARKLE = 4; // animated highlight
export const PF_EMISSIVE = 8; // ignores lighting
export const PF_WALL = 16;

export class Palette {
  colors: RGB[] = [];
  flags: number[] = [];
  /** precomputed float arrays */
  r = new Float32Array(256);
  g = new Float32Array(256);
  b = new Float32Array(256);
  f = new Uint8Array(256);
  add(c: RGB, flags = 0): number {
    for (let i = 0; i < this.colors.length; i++) {
      const o = this.colors[i];
      if (this.flags[i] === flags && Math.abs(o[0] - c[0]) < 1 && Math.abs(o[1] - c[1]) < 1 && Math.abs(o[2] - c[2]) < 1) return i;
    }
    if (this.colors.length >= 256) throw new Error('palette full');
    const i = this.colors.length;
    this.colors.push(c);
    this.flags.push(flags);
    this.r[i] = c[0];
    this.g[i] = c[1];
    this.b[i] = c[2];
    this.f[i] = flags;
    return i;
  }
  get n() {
    return this.colors.length;
  }
}

export interface Mip {
  w: number;
  h: number;
  d: Uint8Array;
}
export interface Tex {
  w: number;
  h: number;
  mips: Mip[];
  dens: number; // texels per meter (x)
  densZ: number; // texels per meter (z)
}

/**
 * Create a texture: fn returns a value in [0,1] which is dithered into `ramp`,
 * or a negative integer -(k+1) to pick an explicit extra color k.
 */
export function makeTex(
  pal: Palette,
  w: number,
  h: number,
  ramp: RGB[],
  flags: number,
  dens: number,
  fn: (x: number, y: number) => number,
  extra: { c: RGB; f?: number }[] = [],
  densZ = dens,
  noDither = false
): Tex {
  const idx = ramp.map((c) => pal.add(c, flags));
  const ext = extra.map((e) => pal.add(e.c, e.f ?? flags));
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = fn(x, y);
      if (v < 0) {
        d[y * w + x] = ext[-v - 1];
        continue;
      }
      const f = clamp(v, 0, 0.9999) * (ramp.length - 1);
      let k = Math.floor(f);
      if (!noDither && f - k > bayer(x, y)) k++;
      d[y * w + x] = idx[clamp(k, 0, ramp.length - 1)];
    }
  return { w, h, dens, densZ, mips: buildMips(pal, { w, h, d }) };
}

function buildMips(pal: Palette, m0: Mip): Mip[] {
  const out = [m0];
  const used = Array.from(new Set(Array.from(m0.d)));
  let m = m0;
  while (m.w > 4 && m.h > 4 && out.length < 5) {
    const w = m.w >> 1, h = m.h >> 1;
    const d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0;
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const c = m.d[(y * 2 + j) * m.w + x * 2 + i];
            r += pal.r[c];
            g += pal.g[c];
            b += pal.b[c];
          }
        r /= 4;
        g /= 4;
        b /= 4;
        let best = used[0], bd = 1e9;
        for (const c of used) {
          const dd = (pal.r[c] - r) ** 2 + (pal.g[c] - g) ** 2 + (pal.b[c] - b) ** 2;
          if (dd < bd) {
            bd = dd;
            best = c;
          }
        }
        d[y * w + x] = best;
      }
    m = { w, h, d };
    out.push(m);
  }
  return out;
}
