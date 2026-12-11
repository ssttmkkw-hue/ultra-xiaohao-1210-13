import { PixBuf } from '../../gfx/pixbuf';
import { RGB, mixRGB } from '../../gfx/color';
import { tfbm, tnoise } from '../../core/math';
import { pickRamp } from '../paint';

/** Tileable rock face texture for tunnel portals (8 px per meter) */
export function rockPortal(dark: RGB, light: RGB, seed: number, snow?: RGB): HTMLCanvasElement {
  const S = 64;
  const pb = new PixBuf(S, S);
  const r: RGB[] = [];
  for (let i = 0; i < 6; i++) r.push(mixRGB(mixRGB(dark, [0, 0, 0], 0.4), light, i / 5));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = tfbm(x / 16, y / 16, 4, 4, 4, seed);
      const c = tnoise(x / 4, y / 6, 16, 11, seed + 3);
      const facet = Math.floor(n * 5) / 5;
      let l = 0.3 + facet * 0.6 + (c - 0.5) * 0.3;
      if (snow && n > 0.62 && (y % 16) < 6) {
        pb.setRGB(x, y, snow);
        continue;
      }
      pb.setRGB(x, y, pickRamp(r, l, x, y));
    }
  return pb.toCanvas();
}

/** Concrete/brick portal texture */
export function concretePortal(base: RGB, line: RGB, seed: number): HTMLCanvasElement {
  const S = 64;
  const pb = new PixBuf(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = tfbm(x / 16, y / 16, 4, 4, 3, seed);
      let c = mixRGB(mixRGB(base, [0, 0, 0], 0.25), base, n);
      if (y % 16 === 0 || (x + (Math.floor(y / 16) % 2) * 16) % 32 === 0) c = line;
      pb.setRGB(x, y, c);
    }
  return pb.toCanvas();
}
