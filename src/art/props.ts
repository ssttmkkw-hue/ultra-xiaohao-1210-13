// Roadside prop sprite definitions + fog-tinted variant cache.
import { halfSize, makeCanvas } from '../gfx/pixbuf';
import { RGB, css } from '../gfx/color';

export interface Glow {
  x: number; // offset from sprite center in meters
  y: number; // height in meters
  r: number; // radius in meters
  color: RGB;
  img?: HTMLCanvasElement;
  flare?: boolean; // horizontal streak
  reflect?: boolean; // wet road reflection
}

export interface PropDef {
  id: string;
  img: HTMLCanvasElement;
  mips: HTMLCanvasElement[];
  w: number; // world width meters
  h: number; // world height meters
  collide: number; // collision half-width (meters); 0 = none
  soft?: boolean; // bushes etc: slow down, no crash
  glows?: Glow[];
  /** fraction of sprite height that hangs below ground anchor (for bridges etc) */
  sink?: number;
  fogCache: Map<HTMLCanvasElement, HTMLCanvasElement[]>;
  /** draw as overhead structure spanning the road (gantries, banners) */
  span?: boolean;
  shadow?: number; // ground shadow width (meters), 0 none
}

export function makeProp(id: string, img: HTMLCanvasElement, w: number, opts: Partial<PropDef> = {}): PropDef {
  const mips = [img];
  let m = img;
  while (m.width > 8 && mips.length < 5) {
    m = halfSize(m);
    mips.push(m);
  }
  const h = (w * img.height) / img.width;
  return { id, img, mips, w, h, collide: 0, fogCache: new Map(), ...opts };
}

/** pick mip for target pixel width */
export function pickMip(mips: HTMLCanvasElement[], dstW: number) {
  let k = 0;
  while (k < mips.length - 1 && mips[k + 1].width >= dstW * 1.1) k++;
  return mips[k];
}

/** Return fog-tinted copy of img at level (0..FOG_LEVELS) */
export const FOG_LEVELS = 10;
export function fogged(cache: Map<HTMLCanvasElement, HTMLCanvasElement[]>, img: HTMLCanvasElement, level: number, fogColor: RGB, tint?: { c: RGB; a: number }) {
  if (level <= 0 && !tint) return img;
  let arr = cache.get(img);
  if (!arr) {
    arr = [];
    cache.set(img, arr);
  }
  let c = arr[level];
  if (!c) {
    c = makeCanvas(img.width, img.height);
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    if (tint) {
      x.fillStyle = css(tint.c, tint.a);
      x.fillRect(0, 0, c.width, c.height);
    }
    if (level > 0) {
      x.fillStyle = css(fogColor, level / FOG_LEVELS);
      x.fillRect(0, 0, c.width, c.height);
    }
    arr[level] = c;
  }
  return c;
}

/** radial glow sprite */
const glowCache = new Map<string, HTMLCanvasElement>();
export function glowImg(color: RGB, size = 32, hard = 0.15): HTMLCanvasElement {
  const key = color.join(',') + ':' + size + ':' + hard;
  let c = glowCache.get(key);
  if (c) return c;
  c = makeCanvas(size, size);
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, css([255, 255, 255], 1));
  g.addColorStop(hard, css(color, 0.9));
  g.addColorStop(0.45, css(color, 0.28));
  g.addColorStop(1, css(color, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}
