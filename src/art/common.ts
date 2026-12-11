// Shared helpers for building theme textures.
import { Palette, makeTex, Tex, PF_ROAD, PF_GROUND, PF_SPARKLE } from '../gfx/texture';
import { RGB, hex, mixRGB, ramp } from '../gfx/color';
import { tfbm, tnoise, clamp } from '../core/math';

export const C = (h: string) => hex(h);

export function asphalt(pal: Palette, dark: string, light: string, o: { seed?: number; cracks?: number; patches?: number; dens?: number } = {}): Tex {
  const r = ramp([dark, light], 6);
  const seed = o.seed ?? 3;
  return makeTex(pal, 128, 128, r, PF_ROAD, o.dens ?? 8, (x, y) => {
    const n = tfbm(x / 32, y / 32, 4, 4, 3, seed);
    const g = tnoise(x * 0.7, y * 0.7, 90, 90, seed + 9);
    let v = 0.45 + (n - 0.5) * 0.35 + (g - 0.5) * 0.5;
    if (o.patches) {
      const p = tfbm(x / 64, y / 64, 2, 2, 2, seed + 4);
      if (p > 0.6) v -= 0.2 * o.patches;
    }
    return v;
  }, [], o.dens ?? 8);
}

export function concrete(pal: Palette, dark: string, light: string, joint: string, seed = 5, dens = 2): Tex {
  const r = ramp([dark, light], 5);
  return makeTex(pal, 64, 64, r, PF_ROAD, dens, (x, y) => {
    if (y % 64 < 1) return -1;
    const n = tfbm(x / 16, y / 16, 4, 4, 3, seed);
    return 0.5 + (n - 0.5) * 0.6 + (tnoise(x, y, 64, 64, seed + 1) - 0.5) * 0.2;
  }, [{ c: hex(joint), f: PF_ROAD }], 1);
}

export function solidTex(pal: Palette, c: string, flags = PF_ROAD, noise = 0.06, seed = 2): Tex {
  const base = hex(c);
  const r = [mixRGB(base, [0, 0, 0], noise), base, mixRGB(base, [255, 255, 255], noise)];
  return makeTex(pal, 8, 8, r, flags, 2, (x, y) => 0.5 + (tnoise(x * 1.3, y * 1.3, 10, 10, seed) - 0.5) * 0.8);
}

export function lineTex(pal: Palette, line: string, road: string): Tex[] {
  const out: Tex[] = [];
  for (const k of [1, 0.6, 0.35]) {
    const c = mixRGB(hex(road), hex(line), k);
    out.push(makeTex(pal, 8, 8, [mixRGB(c, [0, 0, 0], 0.05), c], PF_ROAD, 2, (x, y) => (tnoise(x, y, 8, 8, 4) > 0.3 ? 0.99 : 0)));
  }
  return out;
}

export function grassTex(pal: Palette, stops: string[], seed = 11, dens = 1.2, flowers?: string[]): Tex {
  const r = ramp(stops, 7);
  const extra = (flowers ?? []).map((f) => ({ c: hex(f), f: PF_GROUND }));
  return makeTex(pal, 64, 64, r, PF_GROUND, dens, (x, y) => {
    const big = tfbm(x / 32, y / 32, 2, 2, 3, seed);
    const mid = tfbm(x / 8, y / 8, 8, 8, 3, seed + 1);
    const fine = tnoise(x * 1.0, y * 1.0, 64, 64, seed + 2);
    if (flowers && fine > 0.92 && mid > 0.55) return -1 - (((x * 7 + y * 13) >>> 0) % flowers.length);
    return 0.5 + (big - 0.5) * 0.9 + (mid - 0.5) * 0.5 + (fine - 0.5) * 0.35;
  }, extra);
}

export function sandTex(pal: Palette, stops: string[], seed = 21, dens = 1.6, ripple = 0.25): Tex {
  const r = ramp(stops, 6);
  return makeTex(pal, 64, 64, r, PF_GROUND, dens, (x, y) => {
    const n = tfbm(x / 16, y / 16, 4, 4, 3, seed);
    const rp = Math.sin((y + n * 12) * 0.8) * ripple;
    return 0.55 + (n - 0.5) * 0.6 + rp * 0.4 + (tnoise(x, y, 64, 64, seed + 3) - 0.5) * 0.25;
  });
}

export function waterTex(pal: Palette, stops: string[], sparkle: string, seed = 31, dens = 0.8): Tex {
  const r = ramp(stops, 6);
  return makeTex(pal, 64, 64, r, 0, dens, (x, y) => {
    const w = tfbm(x / 16, y / 4, 4, 16, 3, seed);
    const n = tnoise(x * 0.5, y * 1.5, 32, 96, seed + 1);
    if (w > 0.66 && n > 0.6) return -1;
    return 0.45 + (w - 0.5) * 1.1 + Math.sin(y * 0.9 + w * 6) * 0.12;
  }, [{ c: hex(sparkle), f: PF_SPARKLE }], dens * 1.5);
}

export function foamTex(pal: Palette, water: string, foam: string, seed = 41): Tex {
  const r = ramp([water, foam], 5);
  return makeTex(pal, 32, 32, r, 0, 1.5, (x, y) => {
    const n = tfbm(x / 8, y / 4, 4, 8, 3, seed);
    return n * 1.4 - 0.1 + (x / 32) * 0.3;
  });
}

export function rumbleTex(pal: Palette, c: string, flags = PF_ROAD): Tex {
  const base = hex(c);
  return makeTex(pal, 8, 8, [mixRGB(base, [0, 0, 0], 0.25), mixRGB(base, [0, 0, 0], 0.08), base], flags, 4, (x, y) => (y < 1 ? 0 : x === 0 || x === 7 ? 0.4 : 0.9));
}

export function gravelTex(pal: Palette, stops: string[], seed = 51, dens = 3): Tex {
  const r = ramp(stops, 6);
  return makeTex(pal, 32, 32, r, PF_GROUND, dens, (x, y) => tnoise(x * 1.7, y * 1.7, 54, 54, seed) * 0.7 + tfbm(x / 8, y / 8, 4, 4, 2, seed + 1) * 0.5 - 0.1);
}

export function tileTex(pal: Palette, a: string, b: string, grout: string, seed = 61, dens = 2): Tex {
  const r = ramp([a, b], 4);
  return makeTex(pal, 32, 32, r, PF_GROUND, dens, (x, y) => {
    if (x % 16 === 0 || y % 16 === 0) return -1;
    return 0.5 + (tnoise(x * 0.5, y * 0.5, 16, 16, seed) - 0.5) * 0.7;
  }, [{ c: hex(grout), f: PF_GROUND }]);
}

export function snowTex(pal: Palette, stops: string[], seed = 71, dens = 1.2): Tex {
  const r = ramp(stops, 6);
  return makeTex(pal, 64, 64, r, PF_GROUND, dens, (x, y) => {
    const n = tfbm(x / 16, y / 16, 4, 4, 4, seed);
    const s = tnoise(x * 1.3, y * 1.3, 83, 83, seed + 2);
    if (s > 0.94) return 0.99;
    return 0.55 + (n - 0.5) * 0.7;
  });
}

export { Palette, makeTex, PF_ROAD, PF_GROUND, PF_SPARKLE, clamp, ramp, hex, mixRGB };
export type { Tex, RGB };
