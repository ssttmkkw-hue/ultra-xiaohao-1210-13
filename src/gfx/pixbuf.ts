import { pack, RGB, clampRGB, bayer, R, G, B, A } from './color';
import { clamp } from '../core/math';

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** Simple software pixel buffer used to author procedural pixel art. */
export class PixBuf {
  w: number;
  h: number;
  img: ImageData;
  d: Uint32Array;
  constructor(w: number, h: number) {
    this.w = w | 0;
    this.h = h | 0;
    this.img = new ImageData(this.w, this.h);
    this.d = new Uint32Array(this.img.data.buffer);
  }
  inb(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  set(x: number, y: number, c: number) {
    x |= 0;
    y |= 0;
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
  }
  get(x: number, y: number) {
    x |= 0;
    y |= 0;
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) return this.d[y * this.w + x];
    return 0;
  }
  setRGB(x: number, y: number, c: RGB, a = 255) {
    const k = clampRGB(c);
    this.set(x, y, pack(k[0], k[1], k[2], a));
  }
  /** alpha blend rgb over existing pixel */
  blend(x: number, y: number, c: RGB, a: number) {
    x |= 0;
    y |= 0;
    if (!this.inb(x, y)) return;
    const i = y * this.w + x;
    const o = this.d[i];
    const oa = A(o) / 255;
    if (oa === 0) {
      this.d[i] = pack(c[0], c[1], c[2], Math.round(a * 255));
      return;
    }
    const na = a + oa * (1 - a);
    const r = (c[0] * a + R(o) * oa * (1 - a)) / na;
    const g = (c[1] * a + G(o) * oa * (1 - a)) / na;
    const b = (c[2] * a + B(o) * oa * (1 - a)) / na;
    this.d[i] = pack(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255), Math.round(na * 255));
  }
  /** additive light */
  add(x: number, y: number, c: RGB, a: number) {
    x |= 0;
    y |= 0;
    if (!this.inb(x, y)) return;
    const i = y * this.w + x;
    const o = this.d[i];
    this.d[i] = pack(
      Math.min(255, R(o) + c[0] * a),
      Math.min(255, G(o) + c[1] * a),
      Math.min(255, B(o) + c[2] * a),
      A(o)
    );
  }
  fill(c: number) {
    this.d.fill(c);
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.w, (x + w) | 0), y1 = Math.min(this.h, (y + h) | 0);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.d[j * this.w + i] = c;
  }
  /** pick color from palette ramp by value v in [0,1] with ordered dither */
  dither(x: number, y: number, pal: RGB[], v: number, a = 255) {
    const n = pal.length;
    const f = clamp(v, 0, 0.9999) * (n - 1);
    let k = Math.floor(f);
    if (f - k > bayer(x, y)) k++;
    this.setRGB(x, y, pal[clamp(k, 0, n - 1)], a);
  }
  /** add 1px outline around opaque pixels */
  outline(c: number, alphaThresh = 1) {
    const src = this.d.slice();
    const w = this.w, h = this.h;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (A(src[i]) >= alphaThresh) continue;
        const n =
          (x > 0 && A(src[i - 1]) >= alphaThresh) ||
          (x < w - 1 && A(src[i + 1]) >= alphaThresh) ||
          (y > 0 && A(src[i - w]) >= alphaThresh) ||
          (y < h - 1 && A(src[i + w]) >= alphaThresh);
        if (n) this.d[i] = c;
      }
  }
  /** Threshold alpha to hard pixel edges */
  hardAlpha(t = 128) {
    for (let i = 0; i < this.d.length; i++) {
      const c = this.d[i];
      if (A(c) < t) this.d[i] = 0;
      else this.d[i] = (c | 0xff000000) >>> 0;
    }
  }
  toCanvas(): HTMLCanvasElement {
    const c = makeCanvas(this.w, this.h);
    c.getContext('2d')!.putImageData(this.img, 0, 0);
    return c;
  }
  static fromCanvas(cv: HTMLCanvasElement): PixBuf {
    const p = new PixBuf(cv.width, cv.height);
    const id = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height);
    p.d.set(new Uint32Array(id.data.buffer));
    return p;
  }
}

/** Downscale a sprite by 2 with alpha-aware box filter (for distant mip). */
export function halfSize(src: HTMLCanvasElement): HTMLCanvasElement {
  const s = PixBuf.fromCanvas(src);
  const w = Math.max(1, s.w >> 1), h = Math.max(1, s.h >> 1);
  const d = new PixBuf(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const c = s.get(x * 2 + i, y * 2 + j);
          const ca = A(c);
          if (ca > 0) {
            r += R(c) * ca;
            g += G(c) * ca;
            b += B(c) * ca;
            a += ca;
            n++;
          }
        }
      if (n >= 2) d.set(x, y, pack(r / a, g / a, b / a, 255));
    }
  return d.toCanvas();
}
