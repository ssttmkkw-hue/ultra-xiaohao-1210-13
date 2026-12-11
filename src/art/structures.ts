// Procedural pixel-art man-made props: buildings, signs, lamps, rails, bridge parts.
import { PixBuf, Ramp, R, line, poly, rectf, pickRamp, Rng, clamp, fbm, blob } from './paint';
import { RGB, hex, mixRGB, bayer } from '../gfx/color';
import { PPM, Lt } from './flora';
import { glyphWidth, drawTextPix } from '../ui/fontpix';

const shadeRGB = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export interface BuildingOpts {
  w: number; // meters
  h: number;
  wall: RGB;
  trim: RGB;
  roof?: RGB;
  win: RGB; // window glass
  winLit?: RGB; // night lit window
  litChance?: number;
  floors?: number;
  style: 'resort' | 'tower' | 'shop' | 'house' | 'motel' | 'cabin' | 'office';
  sign?: { text: string; bg: RGB; fg: RGB; glow?: boolean };
  awning?: RGB;
  lt: Lt;
  night?: boolean;
  side?: number; // visible side face width meters (perspective hint), sign = which side
}

/** Facade with a thin side face for depth; rendered at PPM/2 for big buildings to save memory */
export function building(rng: Rng, o: BuildingOpts, ppm = PPM * 0.5): PixBuf {
  const fw = Math.round(o.w * ppm);
  const sideW = Math.round(Math.abs(o.side ?? o.w * 0.25) * ppm);
  const fh = Math.round(o.h * ppm);
  const roofH = o.style === 'house' || o.style === 'cabin' ? Math.round(o.w * ppm * 0.35) : 0;
  const W = fw + sideW + 2, H = fh + roofH + 2;
  const pb = new PixBuf(W, H);
  const sideLeft = (o.side ?? 1) < 0;
  const fx = sideLeft ? sideW : 0;
  const sx = sideLeft ? 0 : fw;
  const light = o.lt.dir[0];
  const faceK = 0.85 + (sideLeft ? -light : light) * -0.1;
  const sideK = 0.62;
  const base = H - 1;
  const top = base - fh;
  const seed = rng.int(0, 9999);
  // walls with subtle noise
  rectf(pb, fx, top, fw, fh, (x, y) => {
    const n = fbm(x * 0.3, y * 0.3, 2, seed) - 0.5;
    return shadeRGB(o.wall, faceK + n * 0.08);
  });
  rectf(pb, sx, top, sideW, fh, (x, y) => shadeRGB(o.wall, sideK + (fbm(x * 0.3, y * 0.3, 2, seed) - 0.5) * 0.06));
  // floors & windows
  const floors = o.floors ?? Math.max(1, Math.round(o.h / 3.2));
  const fhpx = fh / floors;
  const cols = Math.max(1, Math.round(o.w / (o.style === 'tower' || o.style === 'office' ? 2.2 : 3)));
  const cw = fw / cols;
  for (let f = 0; f < floors; f++) {
    const y0 = top + f * fhpx;
    // trim line
    if (o.style !== 'tower') rectf(pb, fx, Math.round(y0 + fhpx - 1), fw, 1, () => shadeRGB(o.trim, faceK));
    for (let c = 0; c < cols; c++) {
      const isDoor = f === floors - 1 && o.style !== 'tower' && c === Math.floor(cols / 2);
      const wx = fx + c * cw + cw * (o.style === 'office' ? 0.08 : 0.2);
      const ww = cw * (o.style === 'office' ? 0.84 : 0.6);
      const wy = y0 + fhpx * (isDoor ? 0.25 : 0.22);
      const wh = fhpx * (isDoor ? 0.75 : o.style === 'office' ? 0.62 : 0.5);
      const lit = o.night && rng.chance(o.litChance ?? 0.45);
      const warm = rng.chance(0.7);
      rectf(pb, wx, wy, Math.max(1, ww), Math.max(1, wh), (x, y) => {
        if (lit && o.winLit) {
          const k = 0.85 + 0.15 * ((y - wy) / wh);
          return shadeRGB(warm ? o.winLit : mixRGB(o.winLit, [180, 220, 255], 0.6), k);
        }
        // reflective glass: lighter at top-left diagonal
        const d = ((x - wx) / ww + (y - wy) / wh) * 0.5;
        const g = d < 0.35 && (x + y) % 5 < 2 ? 1.35 : 1.0;
        return shadeRGB(o.win, (0.75 + 0.4 * (1 - (y - wy) / wh)) * g * faceK);
      });
      // sill
      if (o.style !== 'office' && o.style !== 'tower') rectf(pb, wx - 1, wy + wh, ww + 2, 1, () => shadeRGB(o.trim, faceK * 1.05));
      // balcony for resort
      if (o.style === 'resort' && f < floors - 1) {
        rectf(pb, wx - 1, wy + wh, ww + 2, Math.max(2, fhpx * 0.18), (x, y) => ((x + y) % 2 ? shadeRGB(o.trim, faceK * 1.1) : shadeRGB(o.trim, faceK * 0.8)));
      }
    }
    // side windows
    if (sideW > 3)
      for (let c = 0; c < Math.max(1, Math.round(sideW / (cw * 1.2))); c++) {
        const lit = o.night && rng.chance((o.litChance ?? 0.45) * 0.7);
        const wx = sx + 1 + c * cw * 1.2, wy = y0 + fhpx * 0.25;
        rectf(pb, wx, wy, Math.max(1, cw * 0.4), Math.max(1, fhpx * 0.45), () => (lit && o.winLit ? shadeRGB(o.winLit, 0.8) : shadeRGB(o.win, 0.55)));
      }
  }
  // roof / parapet
  if (roofH > 0) {
    const roof = o.roof ?? [140, 60, 50];
    poly(pb, [[fx - 2, top + 1], [fx + fw / 2, top - roofH], [fx + fw + 2, top + 1]], (x, y) => pickRamp([shadeRGB(roof, 0.6), shadeRGB(roof, 0.85), roof, shadeRGB(roof, 1.15)], 0.5 + ((x - fx - fw / 2) / fw) * light * 0.8 + ((y % 3) === 0 ? -0.2 : 0), x, y));
    poly(pb, [[fx + fw / 2, top - roofH], [sx + (sideLeft ? 0 : sideW), top + 1 - roofH * 0.3], [sx + (sideLeft ? 0 : sideW), top + 1], [fx + fw + 2, top + 1]], () => shadeRGB(o.roof ?? [140, 60, 50], 0.55));
  } else {
    rectf(pb, fx, top - 1, fw, 2, () => shadeRGB(o.trim, faceK * 1.1));
    rectf(pb, sx, top - 1, sideW, 2, () => shadeRGB(o.trim, sideK));
    if (o.style === 'tower' || o.style === 'office') {
      // rooftop details
      const n = rng.int(1, 3);
      for (let i = 0; i < n; i++) {
        const rw = rng.int(3, Math.max(4, fw / 4)), rh = rng.int(2, 6);
        const rx = fx + rng.int(1, Math.max(2, fw - rw - 1));
        rectf(pb, rx, top - 1 - rh, rw, rh, () => shadeRGB(o.trim, 0.7));
      }
    }
  }
  if (o.awning) {
    const ay = base - fhpx * 0.78;
    rectf(pb, fx, ay, fw, Math.max(2, fhpx * 0.14), (x) => (Math.floor((x - fx) / 3) % 2 ? o.awning! : [235, 235, 225]));
  }
  if (o.sign) {
    const s = o.sign;
    const tw = glyphWidth(s.text) + 4;
    const th = 9;
    const sxp = Math.round(fx + fw / 2 - tw / 2), syp = Math.round(top + Math.min(fh * 0.35, fhpx * 0.8) - th);
    rectf(pb, sxp, Math.max(0, syp), tw, th, () => s.bg);
    drawTextPix(pb, s.text, sxp + 2, Math.max(0, syp) + 1, s.fg);
  }
  return pb;
}

export function signPost(o: { w: number; h: number; post: number; draw: (pb: PixBuf, x: number, y: number, w: number, h: number) => void; postColor: RGB; legs?: number }): PixBuf {
  const W = Math.round(o.w * PPM) + 2, H = Math.round((o.h + o.post) * PPM) + 2;
  const pb = new PixBuf(W, H);
  const ph = Math.round(o.post * PPM);
  const legs = o.legs ?? 1;
  for (let i = 0; i < legs; i++) {
    const lx = legs === 1 ? W / 2 - 1 : 3 + ((W - 8) * i) / (legs - 1);
    rectf(pb, lx, H - ph - 2, 2, ph + 2, (x) => shadeRGB(o.postColor, x === Math.floor(lx) ? 1.1 : 0.75));
  }
  o.draw(pb, 1, 1, W - 2, H - ph - 2);
  return pb;
}

/** chevron curve warning board: dir = +1 points right */
export function chevronSign(dir: number, bg: RGB = [20, 20, 28], fg: RGB = [255, 210, 40]): PixBuf {
  return signPost({
    w: 2.4,
    h: 1.3,
    post: 1.1,
    postColor: [150, 150, 158],
    legs: 2,
    draw: (pb, x, y, w, h) => {
      rectf(pb, x, y, w, h, (px, py) => (px === x || py === y || px === x + w - 1 || py === y + h - 1 ? fg : bg));
      for (let k = 0; k < 3; k++) {
        const cx = x + w * (0.25 + k * 0.25);
        for (let j = 2; j < h - 2; j++) {
          const t = Math.abs(j - h / 2) / (h / 2);
          const off = (1 - t) * 4 * dir;
          for (let q = -1; q <= 1; q++) pb.setRGB(Math.round(cx + off + q - dir * 2), y + j, fg);
        }
      }
    },
  });
}

export function billboard(rng: Rng, o: { w: number; h: number; text: string; text2?: string; bg: RGB; bg2: RGB; fg: RGB; post: number; lt: Lt; frame?: RGB }): PixBuf {
  return signPost({
    w: o.w,
    h: o.h,
    post: o.post,
    postColor: [90, 90, 98],
    legs: 2,
    draw: (pb, x, y, w, h) => {
      const fr = o.frame ?? [40, 40, 48];
      rectf(pb, x, y, w, h, (px, py) => {
        if (px <= x + 1 || py <= y + 1 || px >= x + w - 2 || py >= y + h - 2) return fr;
        const t = (py - y) / h;
        const d = bayer(px, py);
        return t + (d - 0.5) * 0.25 < 0.55 ? o.bg : o.bg2;
      });
      // diagonal stripe
      for (let i = 0; i < h; i++) for (let k = 0; k < 3; k++) pb.setRGB(x + w * 0.72 + i * 0.5 + k, y + h - 3 - i, mixRGB(o.bg2, [255, 255, 255], 0.25));
      const scale = Math.max(1, Math.min(Math.floor((h - 6) / 9), Math.floor((w - 6) / glyphWidth(o.text))));
      const tw = glyphWidth(o.text) * scale;
      drawTextPix(pb, o.text, Math.round(x + (w - tw) / 2), Math.round(y + 3), o.fg, scale);
      if (o.text2) {
        const t2 = glyphWidth(o.text2);
        drawTextPix(pb, o.text2, Math.round(x + (w - t2) / 2), Math.round(y + h - 10), mixRGB(o.fg, o.bg2, 0.2), 1);
      }
    },
  });
}

/** street lamp: arm toward road. dir=+1 arm to the right. */
export function streetLamp(o: { h: number; dir: number; pole: RGB; head: RGB; lit: boolean; lightC: RGB; style?: 'modern' | 'classic' }): PixBuf {
  const W = Math.round(3.2 * PPM), H = Math.round((o.h + 0.6) * PPM);
  const pb = new PixBuf(W, H);
  const px = o.dir > 0 ? Math.round(W * 0.2) : Math.round(W * 0.8);
  const by = H - 1;
  rectf(pb, px - 1, by - o.h * PPM, 3, o.h * PPM, (x) => shadeRGB(o.pole, x === px - 1 ? 1.2 : x === px ? 0.95 : 0.7));
  rectf(pb, px - 2, by - 6, 5, 6, () => shadeRGB(o.pole, 0.8));
  const ay = Math.round(by - o.h * PPM);
  const ex = px + o.dir * 2.2 * PPM;
  line(pb, px, ay, ex, ay - 3, () => shadeRGB(o.pole, 1.0), 2);
  rectf(pb, Math.min(ex, ex + o.dir * 10) - 0, ay - 4, 12, 4, () => o.head);
  rectf(pb, Math.min(ex, ex + o.dir * 10) + 1, ay, 10, 2, () => (o.lit ? [255, 250, 230] : mixRGB(o.head, [200, 200, 200], 0.5)));
  return pb;
}

/** guard rail section (side view in perspective-ish: front face) */
export function guardRail(o: { len: number; post: RGB; rail: RGB; style?: 'steel' | 'wood' | 'concrete' | 'snowwood' }): PixBuf {
  const W = Math.round(o.len * PPM), H = Math.round(1.1 * PPM);
  const pb = new PixBuf(W, H);
  const st = o.style ?? 'steel';
  if (st === 'concrete') {
    rectf(pb, 0, 2, W, H - 2, (x, y) => shadeRGB(o.rail, y < 4 ? 1.15 : 0.85 + (fbm(x * 0.3, y * 0.3, 2, 3) - 0.5) * 0.15 + (x % 24 === 0 ? -0.3 : 0)));
    rectf(pb, 0, H - 3, W, 3, () => shadeRGB(o.rail, 0.6));
    return pb;
  }
  const nPost = Math.max(2, Math.round(o.len / 2));
  for (let i = 0; i < nPost; i++) {
    const x = Math.round(((i + 0.5) / nPost) * W);
    rectf(pb, x - 1, 3, 3, H - 3, (xx) => shadeRGB(o.post, xx === x - 1 ? 1.1 : 0.7));
  }
  if (st === 'wood' || st === 'snowwood') {
    for (const yy of [3, 7]) rectf(pb, 0, yy, W, 3, (x, y) => shadeRGB(o.rail, (y === yy ? 1.15 : 0.85) + (fbm(x * 0.2, y, 2, 5) - 0.5) * 0.25));
    if (st === 'snowwood') rectf(pb, 0, 1, W, 2, () => [235, 242, 255]);
  } else {
    rectf(pb, 0, 3, W, 5, (x, y) => shadeRGB(o.rail, y === 3 ? 1.35 : y === 4 ? 1.1 : y === 7 ? 0.6 : 0.9));
  }
  return pb;
}

/** Tall bridge tower with cables (placed both sides) */
export function bridgeTower(o: { h: number; color: RGB; cable: RGB; dir: number; lit?: boolean }): PixBuf {
  const W = Math.round(14 * PPM * 0.5), H = Math.round(o.h * PPM * 0.5);
  const pb = new PixBuf(W, H);
  const tx = o.dir > 0 ? Math.round(W * 0.15) : Math.round(W * 0.85);
  const tw = 5;
  rectf(pb, tx - tw, 0, tw * 2, H, (x, y) => shadeRGB(o.color, (x - tx) * -o.dir > 0 ? 1.1 : 0.75) as RGB);
  for (let y = 10; y < H; y += 18) rectf(pb, tx - tw - 1, y, tw * 2 + 2, 2, () => shadeRGB(o.color, 0.6));
  // cables fanning toward road
  for (let k = 0; k < 7; k++) {
    const y0 = 6 + k * 4;
    const x1 = tx + o.dir * (W * 0.85 - k * 6);
    line(pb, tx, y0, x1, H - 2, () => o.cable);
  }
  if (o.lit) rectf(pb, tx - 1, 0, 3, 3, () => [255, 60, 60]);
  return pb;
}

export function lifeguard(o: { color: RGB; roof: RGB; lt: Lt }): PixBuf {
  const W = Math.round(3.4 * PPM), H = Math.round(4.6 * PPM);
  const pb = new PixBuf(W, H);
  const by = H - 1;
  for (const lx of [6, W - 8]) line(pb, lx, by, lx + (lx < W / 2 ? 5 : -5), by - 2.4 * PPM, () => [230, 230, 220], 2);
  rectf(pb, 6, by - 3.6 * PPM, W - 12, 1.3 * PPM, (x, y) => shadeRGB(o.color, x < W / 2 ? 1.05 : 0.85));
  rectf(pb, 9, by - 3.4 * PPM, W - 18, 0.6 * PPM, () => [40, 60, 80]);
  poly(pb, [[2, by - 3.6 * PPM], [W / 2, by - 4.5 * PPM], [W - 2, by - 3.6 * PPM]], (x) => shadeRGB(o.roof, x < W / 2 ? 1.1 : 0.8));
  rectf(pb, 4, by - 2.4 * PPM, W - 8, 3, () => [200, 190, 170]);
  return pb;
}

export function umbrella(rng: Rng, o: { c1: RGB; c2: RGB }): PixBuf {
  const W = Math.round(2.6 * PPM), H = Math.round(2.4 * PPM);
  const pb = new PixBuf(W, H);
  const cx = W / 2;
  rectf(pb, cx, 8, 1, H - 8, () => [230, 230, 230]);
  for (let y = 2; y < 12; y++) {
    const hw = ((y - 2) / 10) * (W / 2 - 1);
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) {
      const seg = Math.floor(((x - cx) / (hw + 0.01)) * 3 + 3);
      pb.setRGB(x, y, shadeRGB(seg % 2 ? o.c1 : o.c2, y < 6 ? 1.1 : 0.9));
    }
  }
  return pb;
}

export function lighthouse(o: { lt: Lt; night?: boolean }): PixBuf {
  const W = Math.round(8 * PPM * 0.5), H = Math.round(26 * PPM * 0.5);
  const pb = new PixBuf(W, H);
  const cx = W / 2, by = H - 1;
  const top = 24;
  for (let y = top; y <= by; y++) {
    const t = (y - top) / (by - top);
    const hw = 5 + t * 7;
    const band = Math.floor((y - top) / 14) % 2;
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) {
      const u = (x - cx) / hw;
      const base: RGB = band ? [210, 40, 40] : [240, 240, 235];
      pb.setRGB(x, y, shadeRGB(base, 0.85 + u * 0.2 * -1));
    }
  }
  rectf(pb, cx - 7, top - 3, 14, 3, () => [60, 60, 66]);
  rectf(pb, cx - 4, top - 12, 8, 9, (x, y) => (o.night ? [255, 240, 180] : (x + y) % 3 ? [180, 220, 240] : [240, 250, 255]));
  poly(pb, [[cx - 6, top - 12], [cx, top - 20], [cx + 6, top - 12]], () => [60, 60, 66]);
  return pb;
}

export function sailboat(o: { hull: RGB; sail: RGB }): PixBuf {
  const W = Math.round(6 * PPM * 0.5), H = Math.round(8 * PPM * 0.5);
  const pb = new PixBuf(W, H);
  poly(pb, [[2, H - 8], [W - 2, H - 8], [W - 6, H - 2], [6, H - 2]], () => o.hull);
  rectf(pb, W / 2, 2, 1, H - 10, () => [80, 70, 60]);
  poly(pb, [[W / 2 + 1, 3], [W / 2 + 1, H - 10], [W - 4, H - 10]], (x) => shadeRGB(o.sail, 0.9 + (x - W / 2) * 0.01));
  poly(pb, [[W / 2 - 1, 6], [W / 2 - 1, H - 10], [5, H - 10]], () => shadeRGB(o.sail, 0.75));
  return pb;
}

export function startGantry(o: { w: number; color: RGB; text: string; banner: RGB; fg: RGB; night?: boolean }): PixBuf {
  const W = Math.round(o.w * PPM * 0.5), H = Math.round(8 * PPM * 0.5);
  const pb = new PixBuf(W, H);
  for (const lx of [0, W - 4]) rectf(pb, lx, 0, 4, H, (x) => shadeRGB(o.color, x % 4 < 2 ? 1.1 : 0.75));
  rectf(pb, 0, 4, W, 14, (x, y) => (y === 4 || y === 17 ? shadeRGB(o.color, 0.6) : o.banner));
  const tw = glyphWidth(o.text) * 1;
  drawTextPix(pb, o.text, Math.round(W / 2 - tw / 2), 7, o.fg, 1);
  // checker
  for (let x = 6; x < W - 6; x += 2) {
    pb.setRGB(x + ((x / 2) % 2), 19, [20, 20, 20]);
    pb.setRGB(x + 1 - ((x / 2) % 2), 19, [240, 240, 240]);
    pb.setRGB(x + 1 - ((x / 2) % 2), 20, [20, 20, 20]);
    pb.setRGB(x + ((x / 2) % 2), 20, [240, 240, 240]);
  }
  return pb;
}

export function fence(o: { len: number; color: RGB; h: number }): PixBuf {
  const W = Math.round(o.len * PPM), H = Math.round(o.h * PPM);
  const pb = new PixBuf(W, H);
  for (let x = 0; x < W; x += 4) rectf(pb, x, 0, 1, H, () => shadeRGB(o.color, 0.8));
  for (let y = 1; y < H; y += Math.max(2, Math.round(H / 3))) rectf(pb, 0, y, W, 1, () => o.color);
  return pb;
}

export { blob };
