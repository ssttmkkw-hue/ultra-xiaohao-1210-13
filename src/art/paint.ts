// Pixel-art painting primitives on PixBuf.
import { PixBuf } from '../gfx/pixbuf';
import { RGB, bayer, clampRGB, pack, mixRGB, hex, ramp } from '../gfx/color';
import { clamp, fbm, Rng, vnoise } from '../core/math';

export { PixBuf };

export type Ramp = RGB[];
export const R = (stops: string[], n: number) => ramp(stops, n);

export function pickRamp(r: Ramp, v: number, x: number, y: number): RGB {
  const f = clamp(v, 0, 0.9999) * (r.length - 1);
  let k = Math.floor(f);
  if (f - k > bayer(x, y)) k++;
  return r[clamp(k, 0, r.length - 1)];
}

export function plot(pb: PixBuf, x: number, y: number, c: RGB) {
  pb.setRGB(Math.round(x), Math.round(y), c);
}

export function line(pb: PixBuf, x0: number, y0: number, x1: number, y1: number, col: (t: number, x: number, y: number) => RGB | null, width = 1) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    const c = col(t, x, y);
    if (!c) continue;
    if (width <= 1) pb.setRGB(Math.round(x), Math.round(y), c);
    else {
      const r = width / 2;
      for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++)
        for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++) {
          if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) pb.setRGB(xx, yy, c);
        }
    }
  }
}

/** Fill polygon (even-odd) with per-pixel color function */
export function poly(pb: PixBuf, pts: [number, number][], col: (x: number, y: number) => RGB | null) {
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(pb.h - 1, Math.ceil(maxY)); y++) {
    const py = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= py && b[1] > py) || (b[1] <= py && a[1] > py)) {
        xs.push(a[0] + ((py - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(pb.w, Math.round(xs[k + 1])); x++) {
        const c = col(x, y);
        if (c) pb.setRGB(x, y, c);
      }
    }
  }
}

export function rectf(pb: PixBuf, x: number, y: number, w: number, h: number, col: (x: number, y: number) => RGB | null) {
  for (let j = Math.max(0, Math.floor(y)); j < Math.min(pb.h, Math.floor(y + h)); j++)
    for (let i = Math.max(0, Math.floor(x)); i < Math.min(pb.w, Math.floor(x + w)); i++) {
      const c = col(i, j);
      if (c) pb.setRGB(i, j, c);
    }
}
export const solid = (c: RGB) => () => c;

/**
 * Shaded blob (sphere-like) with noisy edge. light: [lx, ly] direction toward light in screen (y down).
 */
export function blob(
  pb: PixBuf,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rmp: Ramp,
  light: [number, number],
  opts: { noise?: number; seed?: number; edge?: number; bias?: number; flatTop?: boolean; clipBottom?: number } = {}
) {
  const noise = opts.noise ?? 0.25;
  const seed = opts.seed ?? 1;
  const bias = opts.bias ?? 0;
  for (let y = Math.floor(cy - ry - 2); y <= Math.ceil(cy + ry + 2); y++) {
    if (opts.clipBottom !== undefined && y > opts.clipBottom) continue;
    for (let x = Math.floor(cx - rx - 2); x <= Math.ceil(cx + rx + 2); x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      const n = (fbm(x * 0.25, y * 0.25, 3, seed) - 0.5) * 2;
      if (d > 1 + n * noise) continue;
      // fake normal
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d * d)));
      let l = (nx * light[0] + ny * light[1]) * 0.8 + nz * 0.45;
      l = l * 0.5 + 0.5 + bias + n * 0.18;
      pb.setRGB(x, y, pickRamp(rmp, l, x, y));
    }
  }
}

/** Leafy cluster: many small blobs for foliage texture */
export function foliage(
  pb: PixBuf,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rmp: Ramp,
  light: [number, number],
  rng: Rng,
  opts: { count?: number; leaf?: number; bias?: number } = {}
) {
  const count = opts.count ?? Math.round((rx * ry) / 6);
  const leaf = opts.leaf ?? 2.2;
  // base mass (darker)
  blob(pb, cx, cy, rx * 0.92, ry * 0.92, rmp, light, { noise: 0.3, seed: rng.int(0, 999), bias: -0.18 + (opts.bias ?? 0) });
  const pts: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(rng.next());
    const x = cx + Math.cos(a) * r * rx;
    const y = cy + Math.sin(a) * r * ry;
    pts.push([x, y, r]);
  }
  // draw from back (away from light) to front
  pts.sort((a, b) => (a[0] - cx) * light[0] + (a[1] - cy) * light[1] - ((b[0] - cx) * light[0] + (b[1] - cy) * light[1]));
  for (const [x, y] of pts) {
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const base = (nx * light[0] + ny * light[1]) * 0.45 + 0.5 + (opts.bias ?? 0);
    const lr = leaf * (0.7 + rng.next() * 0.6);
    for (let j = Math.floor(y - lr); j <= Math.ceil(y + lr); j++)
      for (let i = Math.floor(x - lr); i <= Math.ceil(x + lr); i++) {
        const dx = (i + 0.5 - x) / lr, dy = (j + 0.5 - y) / lr;
        const d = dx * dx + dy * dy;
        if (d > 1) continue;
        const l = base + (-dx * light[0] * -1 + dy * -light[1] * -1) * 0 + (dx * light[0] + dy * light[1]) * 0.25 + 0.1;
        pb.setRGB(i, j, pickRamp(rmp, l, i, j));
      }
  }
}

/** Apply a global tint/lighting multiplier to a sprite (for theme lighting) */
export function grade(pb: PixBuf, mul: RGB, add: RGB = [0, 0, 0]) {
  for (let i = 0; i < pb.d.length; i++) {
    const c = pb.d[i];
    const a = c >>> 24;
    if (!a) continue;
    const r = (c & 255) * mul[0] + add[0], g = ((c >>> 8) & 255) * mul[1] + add[1], b = ((c >>> 16) & 255) * mul[2] + add[2];
    pb.d[i] = pack(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255), a);
  }
}

/** Rim light on edge pixels facing light (x direction) */
export function rimLight(pb: PixBuf, dir: number, c: RGB, amt = 0.5) {
  const src = pb.d.slice();
  const w = pb.w;
  for (let y = 0; y < pb.h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!(src[i] >>> 24)) continue;
      const nx = x + dir;
      const out = nx < 0 || nx >= w || !(src[y * w + nx] >>> 24);
      if (out) {
        const o = src[i];
        const r = (o & 255) + (c[0] - (o & 255)) * amt, g = ((o >>> 8) & 255) + (c[1] - ((o >>> 8) & 255)) * amt, b = ((o >>> 16) & 255) + (c[2] - ((o >>> 16) & 255)) * amt;
        pb.d[i] = pack(r, g, b, 255);
      }
    }
}

export { hex, mixRGB, clampRGB, vnoise, fbm, Rng, clamp };
