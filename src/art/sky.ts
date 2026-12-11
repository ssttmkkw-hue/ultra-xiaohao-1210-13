// Sky gradients, sun, clouds and tileable parallax background layers.
import { PixBuf } from '../gfx/pixbuf';
import { RGB, hex, mixRGB, bayer, clampRGB } from '../gfx/color';
import { clamp, tfbm, tnoise, Rng, fbm, smooth } from '../core/math';
import { pickRamp, Ramp } from './paint';

export type Stops = [number, string | RGB][];
const toRGB = (c: string | RGB): RGB => (typeof c === 'string' ? hex(c) : c);

function sampleStops(stops: Stops, t: number): RGB {
  if (t <= stops[0][0]) return toRGB(stops[0][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1];
    if (t <= t1) return mixRGB(toRGB(c0), toRGB(c1), (t - t0) / (t1 - t0));
  }
  return toRGB(stops[stops.length - 1][1]);
}

/** Vertical sky gradient with ordered-dither banding (retro look). levels = color quantization steps */
export function skyStrip(stops: Stops, height: number, levels = 40, width = 64): HTMLCanvasElement {
  const pb = new PixBuf(width, height);
  // build quantized ramp along height
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    const q = t * levels;
    const k = Math.floor(q);
    for (let x = 0; x < width; x++) {
      const kk = q - k > bayer(x, y) ? k + 1 : k;
      pb.setRGB(x, y, sampleStops(stops, Math.min(1, kk / levels)));
    }
  }
  return pb.toCanvas();
}

/** Sun disc with layered glow rings. stripes: synthwave cuts near bottom. */
export function sunImg(o: { r: number; core: string; edge: string; glow: string; glowR: number; stripes?: number; haze?: number }): HTMLCanvasElement {
  const S = Math.ceil(o.glowR * 2 + 4);
  const pb = new PixBuf(S, S);
  const c = S / 2;
  const core = hex(o.core), edge = hex(o.edge), glow = hex(o.glow);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d <= o.r) {
        const t = (y - (c - o.r)) / (2 * o.r);
        if (o.stripes) {
          const yy = (y - c) / o.r;
          if (yy > 0.05) {
            const band = Math.floor((yy - 0.05) * o.stripes * 2.2);
            const gap = 0.12 + (yy - 0.05) * 0.5;
            const fr = ((yy - 0.05) * o.stripes * 2.2) % 1;
            if (fr < gap && band >= 0) continue;
          }
        }
        const col = mixRGB(core, edge, clamp(t * 1.1 + (d / o.r) * 0.2 - 0.1, 0, 1));
        pb.setRGB(x, y, col);
      } else if (d < o.glowR) {
        const t = (d - o.r) / (o.glowR - o.r);
        const a = Math.pow(1 - t, 2.2) * 0.85;
        // dithered alpha steps
        const q = Math.floor(a * 6 + bayer(x, y)) / 6;
        if (q > 0) pb.setRGB(x, y, glow, Math.round(q * 255));
      }
    }
  return pb.toCanvas();
}

/** Cumulus/stratus cloud band layer (tileable). */
export function cloudLayer(o: { w: number; h: number; seed: number; cover: number; lit: RGB; mid: RGB; shade: RGB; rim?: RGB; scaleX?: number; scaleY?: number; stratus?: boolean; alpha?: number }): HTMLCanvasElement {
  const pb = new PixBuf(o.w, o.h);
  const sx = o.scaleX ?? 1, sy = o.scaleY ?? 1;
  const px = Math.max(2, Math.round((o.w / 64) * sx));
  const ramp: RGB[] = [o.shade, mixRGB(o.shade, o.mid, 0.5), o.mid, mixRGB(o.mid, o.lit, 0.5), o.lit];
  for (let y = 0; y < o.h; y++)
    for (let x = 0; x < o.w; x++) {
      const u = (x / o.w) * px, v = (y / o.h) * (o.stratus ? 1.2 : 3) * sy;
      const vertical = o.stratus ? 1 - Math.abs((y / o.h) - 0.5) * 2 : smooth(clamp(1 - Math.abs(y / o.h - 0.6) * 1.8, 0, 1));
      let d = tfbm(u, v * (o.stratus ? 0.6 : 1), px, 1000, 5, o.seed);
      if (o.stratus) d = d * 0.7 + tnoise(u * 0.5, v * 4, Math.max(1, px >> 1), 1000, o.seed + 9) * 0.3;
      const den = d * vertical - (1 - o.cover) * 0.55;
      if (den <= 0.02) continue;
      // lighting: sample density above (light from top)
      const up = tfbm(u, (v - 0.12 * sy) * (o.stratus ? 0.6 : 1), px, 1000, 5, o.seed) * vertical;
      let l = clamp(0.75 - (den - (up - (1 - o.cover) * 0.55)) * 4 + (1 - y / o.h) * 0.35, 0, 1);
      if (den < 0.06 && o.rim) {
        pb.setRGB(x, y, o.rim, Math.round(255 * (o.alpha ?? 1)));
        continue;
      }
      pb.setRGB(x, y, pickRamp(ramp, l, x, y), Math.round(255 * (o.alpha ?? 1) * clamp(den * 8, 0.5, 1)));
    }
  return pb.toCanvas();
}

/** Tileable mountain range. ridge heights fraction of layer height. */
export function mountainLayer(o: {
  w: number;
  h: number;
  seed: number;
  base: number; // base ridge height 0..1
  amp: number;
  freq: number;
  ramp: Ramp; // dark->light
  haze: RGB;
  hazeAmt: number; // haze at base
  snow?: Ramp;
  snowLine?: number;
  light?: number; // +1 light from right
  sharp?: number;
  strata?: boolean;
  mesa?: boolean;
  trees?: RGB;
}): HTMLCanvasElement {
  const pb = new PixBuf(o.w, o.h);
  const P = o.freq;
  const heights = new Float32Array(o.w + 1);
  for (let x = 0; x <= o.w; x++) {
    const u = (x / o.w) * P;
    let n = tfbm(u, 0.5, P, 1000, 6, o.seed);
    if (o.sharp) n = (1 - Math.abs(n - 0.5) * 2) * o.sharp + n * (1 - o.sharp);
    if (o.mesa) {
      // discrete flat-topped buttes with steep talus sides
      const m = tfbm(u, 3.5, P, 1000, 3, o.seed + 5);
      const k = clamp((m - 0.52) / 0.05, 0, 1);
      const kk = k * k * (3 - 2 * k);
      n = n * 0.42 * (1 - kk) + (0.8 + (n - 0.5) * 0.05) * kk;
    }
    heights[x] = clamp(o.base + (n - 0.5) * 2 * o.amp, 0.02, 0.98) * o.h;
  }
  const L = o.light ?? 1;
  for (let x = 0; x < o.w; x++) {
    const top = o.h - heights[x];
    const slope = (heights[(x + 1) % o.w] - heights[(x - 1 + o.w) % o.w]) * 0.5;
    for (let y = Math.max(0, Math.floor(top)); y < o.h; y++) {
      const depth = (y - top) / Math.max(1, heights[x]);
      const n = tfbm((x / o.w) * P * 6, y * 0.05, P * 6, 1000, 3, o.seed + 3);
      let l = 0.5 + slope * L * 0.35 + (n - 0.5) * 0.5 - depth * 0.25;
      // ridges: directional light on facets
      const rid = tfbm((x / o.w) * P * 3 + y * 0.004, y * 0.02, P * 3, 1000, 2, o.seed + 7);
      l += (rid - 0.5) * 0.4 * L;
      if (o.strata) l += (Math.floor(y / 4 + n * 1.5) % 3 === 0 ? 0.06 : 0) - 0.02;
      if (o.mesa) l += (tnoise(x * 0.45, y * 0.015, o.w * 0.45, 1000, o.seed + 9) - 0.5) * 0.3; // erosion streaks
      let col: RGB;
      if (o.snow && (1 - y / o.h) > (o.snowLine ?? 0.6) + (n - 0.5) * 0.15) col = pickRamp(o.snow, l + 0.2, x, y);
      else col = pickRamp(o.ramp, l, x, y);
      if (o.trees && depth > 0.35 && n > 0.45) col = mixRGB(col, o.trees, 0.5);
      // haze toward bottom
      const hz = clamp(o.hazeAmt * Math.pow(y / o.h, 1.3) + (y - top < 1 ? 0 : 0), 0, 1);
      const hq = Math.floor((hz * 5 + bayer(x, y)) ) / 5;
      col = mixRGB(col, o.haze, clamp(hq, 0, 1));
      pb.setRGB(x, y, col);
    }
  }
  return pb.toCanvas();
}

/** Rolling hills with tree-bump silhouettes */
export function hillsLayer(o: { w: number; h: number; seed: number; base: number; amp: number; freq: number; ramp: Ramp; treeRamp?: Ramp; treeDensity?: number; haze: RGB; hazeAmt: number; treeShape?: 'round' | 'pine' | 'palm' }): HTMLCanvasElement {
  const pb = new PixBuf(o.w, o.h);
  const rng = new Rng(o.seed);
  const H = new Float32Array(o.w);
  for (let x = 0; x < o.w; x++) H[x] = (o.base + (tfbm((x / o.w) * o.freq, 0.3, o.freq, 1000, 4, o.seed) - 0.5) * 2 * o.amp) * o.h;
  for (let x = 0; x < o.w; x++) {
    const top = o.h - H[x];
    for (let y = Math.max(0, Math.floor(top)); y < o.h; y++) {
      const n = tfbm((x / o.w) * o.freq * 8, y * 0.08, o.freq * 8, 1000, 3, o.seed + 1);
      const l = 0.55 - ((y - top) / o.h) * 0.6 + (n - 0.5) * 0.4;
      let col = pickRamp(o.ramp, l, x, y);
      col = mixRGB(col, o.haze, clamp(o.hazeAmt * (1 - (y - top) / (o.h * 0.6)) * 0.6, 0, 1) * 0);
      pb.setRGB(x, y, col);
    }
  }
  if (o.treeRamp) {
    const n = Math.round((o.w / 6) * (o.treeDensity ?? 1));
    for (let i = 0; i < n; i++) {
      const x = rng.int(0, o.w - 1);
      const top = o.h - H[x];
      const r = rng.range(2, 5);
      const shape = o.treeShape ?? 'round';
      const ty = top + rng.range(0, o.h * 0.25);
      if (shape === 'pine') {
        const th = r * 3.2;
        for (let j = 0; j < th; j++) {
          const hw = (j / th) * r;
          for (let k = -Math.ceil(hw); k <= Math.ceil(hw); k++) {
            const xx = (x + k + o.w) % o.w;
            pb.setRGB(xx, Math.round(ty - th + j + 2), pickRamp(o.treeRamp, 0.45 + (k / (hw + 1)) * 0.3 + (j % 3 === 0 ? -0.15 : 0), xx, j));
          }
        }
      } else {
        for (let yy = -r; yy <= r; yy++)
          for (let k = -r; k <= r; k++) {
            if (k * k + yy * yy > r * r) continue;
            const xx = (x + k + o.w) % o.w;
            pb.setRGB(xx, Math.round(ty + yy - r * 0.6), pickRamp(o.treeRamp, 0.5 + (k / r) * 0.3 - (yy / r) * 0.3, xx, Math.round(ty + yy)));
          }
      }
    }
  }
  // haze overlay near top band
  for (let y = 0; y < o.h; y++)
    for (let x = 0; x < o.w; x++) {
      const i = y * o.w + x;
      if (!(pb.d[i] >>> 24)) continue;
      const hz = o.hazeAmt * (1 - y / o.h);
      if (hz <= 0) continue;
      const q = Math.floor(hz * 4 + bayer(x, y)) / 4;
      const c = pb.d[i];
      const cc = mixRGB([c & 255, (c >>> 8) & 255, (c >>> 16) & 255], o.haze, clamp(q, 0, 1));
      pb.setRGB(x, y, cc);
    }
  return pb.toCanvas();
}

/** City skyline (tileable). */
export function skylineLayer(o: { w: number; h: number; seed: number; wall: Ramp; win: RGB; winLit: RGB; litChance: number; minH: number; maxH: number; haze: RGB; hazeAmt: number; night: boolean; antenna?: RGB; spacing?: number; edgeLight?: RGB }): HTMLCanvasElement {
  const pb = new PixBuf(o.w, o.h);
  const rng = new Rng(o.seed);
  let x = 0;
  const blds: { x: number; w: number; h: number; tone: number }[] = [];
  while (x < o.w) {
    const w = rng.int(10, 26);
    const h = rng.range(o.minH, o.maxH) * o.h * (rng.chance(0.15) ? 1.35 : 1);
    blds.push({ x, w, h: Math.min(o.h - 2, h), tone: rng.range(0.25, 0.7) });
    x += w - rng.int(0, 4) + (o.spacing ?? 0);
  }
  // back layer smaller darker first
  for (const b of blds) {
    const top = Math.round(o.h - b.h);
    for (let yy = top; yy < o.h; yy++)
      for (let xx = b.x; xx < b.x + b.w; xx++) {
        const X = ((xx % o.w) + o.w) % o.w;
        const edge = xx === b.x ? 0.12 : xx === b.x + b.w - 1 ? -0.1 : 0;
        let col = pickRamp(o.wall, b.tone + edge, X, yy);
        const wxp = (xx - b.x - 2) % 4, wyp = (yy - top - 3) % 5;
        if (xx > b.x + 1 && xx < b.x + b.w - 2 && yy > top + 2 && wxp < 2 && wyp < 2) {
          const lit = o.night && hash(xx >> 2, yy, o.seed) < o.litChance;
          col = lit ? (hash(xx >> 2, yy + 7, o.seed) < 0.7 ? o.winLit : mixRGB(o.winLit, [160, 210, 255], 0.7)) : mixRGB(col, o.win, 0.6);
        }
        if (o.edgeLight && xx === b.x + b.w - 1 && yy < top + 30) col = mixRGB(col, o.edgeLight, 0.5);
        pb.setRGB(X, yy, col);
      }
    if (o.antenna && rng.chance(0.3)) {
      const ax = b.x + Math.floor(b.w / 2);
      for (let k = 1; k < 8; k++) pb.setRGB(ax % o.w, top - k, o.wall[1]);
      pb.setRGB(ax % o.w, top - 8, o.antenna);
    }
  }
  // haze
  for (let y = 0; y < o.h; y++)
    for (let xx = 0; xx < o.w; xx++) {
      const i = y * o.w + xx;
      if (!(pb.d[i] >>> 24)) continue;
      const hz = o.hazeAmt * Math.pow(y / o.h, 1.5);
      const q = Math.floor(hz * 5 + bayer(xx, y)) / 5;
      const c = pb.d[i];
      pb.setRGB(xx, y, mixRGB([c & 255, (c >>> 8) & 255, (c >>> 16) & 255], o.haze, clamp(q, 0, 1)));
    }
  return pb.toCanvas();
}

function hash(x: number, y: number, s: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + s * 1013;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Sea band below horizon with sparkles; drawn as background layer whose top aligns with horizon. */
export function seaLayer(o: { w: number; h: number; seed: number; ramp: Ramp; sparkle: RGB; horizonGlow?: RGB }): HTMLCanvasElement {
  const pb = new PixBuf(o.w, o.h);
  for (let y = 0; y < o.h; y++)
    for (let x = 0; x < o.w; x++) {
      const t = y / o.h;
      const n = tnoise((x / o.w) * 40, y * 0.6, 40, 1000, o.seed);
      let l = 0.75 - t * 0.6 + (n - 0.5) * 0.25;
      let col = pickRamp(o.ramp, l, x, y);
      if (o.horizonGlow && y < 3) col = mixRGB(col, o.horizonGlow, 0.5 - y * 0.15);
      if (n > 0.78 && (x + y * 3) % 7 === 0) col = o.sparkle;
      pb.setRGB(x, y, col);
    }
  return pb.toCanvas();
}

export { Rng, fbm };
