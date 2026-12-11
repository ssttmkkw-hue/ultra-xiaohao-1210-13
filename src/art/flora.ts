// Procedural pixel-art vegetation.
import { PixBuf, Ramp, R, blob, foliage, line, poly, pickRamp, Rng, clamp, fbm } from './paint';
import { vnoise } from '../core/math';
import { RGB, mixRGB } from '../gfx/color';

export const PPM = 12; // sprite pixels per meter

export interface Lt {
  dir: [number, number]; // light direction in screen space (x: +right, y: +down)
}

export function palm(rng: Rng, o: { h: number; lean: number; trunk: Ramp; frond: Ramp; lt: Lt; nuts?: RGB }): PixBuf {
  const H = o.h * PPM;
  const w = Math.round(9 * PPM), h = Math.round(H + 4 * PPM);
  const pb = new PixBuf(w, h);
  const bx = w / 2, by = h - 1;
  const lean = o.lean * PPM;
  const pt = (t: number): [number, number] => [bx + lean * t * t + Math.sin(t * 3 + rng.next()) * 0.3, by - H * t];
  // trunk
  const steps = Math.ceil(H);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = pt(t);
    const rw = (0.32 - 0.12 * t) * PPM;
    const ring = Math.floor(y) % 5 === 0;
    for (let xx = Math.floor(x - rw); xx <= Math.ceil(x + rw); xx++) {
      const u = (xx + 0.5 - x) / rw;
      if (Math.abs(u) > 1) continue;
      let l = 0.55 + u * o.lt.dir[0] * 0.4 + (1 - Math.abs(u)) * 0.15;
      if (ring) l -= 0.25;
      pb.setRGB(xx, Math.round(y), pickRamp(o.trunk, l, xx, Math.round(y)));
    }
  }
  const [cx, cy] = pt(1);
  // fronds
  const n = rng.int(9, 12);
  const fr: { a: number; len: number; droop: number; back: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.25, 0.25);
    fr.push({ a, len: rng.range(3.2, 4.4) * PPM, droop: rng.range(0.5, 1.1), back: Math.sin(a) < 0 });
  }
  fr.sort((p, q) => Number(q.back) - Number(p.back));
  for (const f of fr) {
    const dx = Math.cos(f.a);
    const depth = Math.sin(f.a); // >0 toward viewer
    const reach = f.len * (0.55 + 0.45 * Math.abs(dx));
    const lift = f.len * (0.35 - 0.25 * Math.abs(depth));
    const segs = 22;
    let px = cx, py = cy;
    const shadeBase = f.back ? -0.22 : 0.05;
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const x = cx + dx * reach * t;
      const y = cy - lift * Math.sin(t * Math.PI * 0.9) * 1.0 + f.droop * f.len * 0.55 * t * t;
      // leaflets
      const ll = (1 - t * 0.85) * 0.9 * PPM * (0.6 + 0.4 * Math.abs(dx));
      const ang = Math.atan2(y - py, x - px);
      for (const side of [-1, 1]) {
        const la = ang + side * 1.1 + 0.5;
        const ex = x + Math.cos(la) * ll * 0.6, ey = y + Math.abs(Math.sin(la)) * ll + ll * 0.3;
        const lv = 0.5 + shadeBase + (side === -1 ? 0.1 : -0.05) + dx * o.lt.dir[0] * 0.2 - t * 0.1;
        line(pb, x, y, ex, ey, (k, xx, yy) => pickRamp(o.frond, lv - k * 0.25, Math.round(xx), Math.round(yy)));
      }
      line(pb, px, py, x, y, (k, xx, yy) => pickRamp(o.frond, 0.35 + shadeBase, Math.round(xx), Math.round(yy)), 1.5);
      px = x;
      py = y;
    }
  }
  if (o.nuts) {
    for (let i = 0; i < 4; i++) blob(pb, cx + rng.range(-5, 5), cy + rng.range(1, 5), 2, 2, [o.nuts, mixRGB(o.nuts, [255, 230, 180], 0.3)], o.lt.dir, { noise: 0 });
  }
  return pb;
}

export function broadleaf(rng: Rng, o: { h: number; w: number; leaf: Ramp; trunk: Ramp; lt: Lt; clusters?: number; leafSize?: number }): PixBuf {
  const W = Math.round(o.w * PPM + 8), Hh = Math.round(o.h * PPM + 6);
  const pb = new PixBuf(W, Hh);
  const bx = W / 2, by = Hh - 1;
  const trunkH = o.h * PPM * 0.42;
  // trunk + branches
  const tw = Math.max(2, o.w * PPM * 0.05);
  for (let y = 0; y < trunkH + 6; y++) {
    const yy = by - y;
    const w = tw * (1 - y / (trunkH * 2.2));
    for (let x = Math.floor(bx - w); x <= Math.ceil(bx + w); x++) {
      const u = (x + 0.5 - bx) / w;
      pb.setRGB(x, yy, pickRamp(o.trunk, 0.5 + u * o.lt.dir[0] * 0.45, x, yy));
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + rng.range(-0.9, 0.9);
    const sx = bx, sy = by - trunkH * rng.range(0.6, 1);
    line(pb, sx, sy, sx + Math.cos(a) * o.w * PPM * 0.3, sy + Math.sin(a) * o.h * PPM * 0.3, () => o.trunk[1], 2);
  }
  // canopy clusters
  const nc = o.clusters ?? 7;
  const crx = o.w * PPM * 0.5 - 2, cry = (o.h * PPM - trunkH) * 0.55;
  const ccy = by - trunkH - cry * 0.75;
  const cl: [number, number, number, number][] = [];
  for (let i = 0; i < nc; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(rng.next()) * 0.55;
    cl.push([bx + Math.cos(a) * crx * r, ccy + Math.sin(a) * cry * r * 0.8, crx * rng.range(0.42, 0.6), cry * rng.range(0.42, 0.6)]);
  }
  cl.sort((a, b) => b[1] - a[1] === 0 ? 0 : a[1] - b[1]);
  // back to front: draw lower clusters later? draw top first, then sides, so bottom overlaps: sort by y asc
  for (const [x, y, rx, ry] of cl) foliage(pb, x, y, rx, ry, o.leaf, o.lt.dir, rng, { leaf: o.leafSize ?? 2.2 });
  return pb;
}

export function pine(rng: Rng, o: { h: number; w: number; leaf: Ramp; trunk: Ramp; lt: Lt; snow?: Ramp; tiers?: number }): PixBuf {
  const W = Math.round(o.w * PPM + 6), Hh = Math.round(o.h * PPM + 4);
  const pb = new PixBuf(W, Hh);
  const bx = W / 2, by = Hh - 1;
  const trunkH = o.h * PPM * 0.12;
  for (let y = 0; y < trunkH + 4; y++)
    for (let x = Math.floor(bx - 2); x <= Math.ceil(bx + 2); x++) pb.setRGB(x, by - y, pickRamp(o.trunk, 0.5 + (x - bx) * 0.15 * o.lt.dir[0], x, by - y));
  const tiers = o.tiers ?? rng.int(6, 8);
  const top = by - o.h * PPM;
  const bottom = by - trunkH;
  for (let k = 0; k < tiers; k++) {
    const t0 = k / tiers;
    const yb = bottom - (bottom - top) * t0 * 0.92;
    const yt = yb - (bottom - top) * 0.32;
    const hw = (o.w * PPM * 0.5) * (1 - t0 * 0.82);
    // jagged drooping tier
    const pts: [number, number][] = [[bx, yt]];
    const nJ = Math.max(3, Math.round(hw / 3));
    // outline: apex -> right tip -> along the drooping bottom edge -> left tip -> apex
    for (let j = nJ; j >= 0; j--) {
      const u = j / nJ;
      pts.push([bx + hw * u, yb - (1 - u) * 2 + (j % 2 ? -2 : 1) + rng.range(-1, 1)]);
    }
    for (let j = 1; j <= nJ; j++) {
      const u = j / nJ;
      pts.push([bx - hw * u, yb - (1 - u) * 2 + (j % 2 ? -2 : 1) + rng.range(-1, 1)]);
    }
    poly(pb, pts, (x, y) => {
      const u = (x - bx) / hw;
      const v = (y - yt) / (yb - yt);
      const n = fbm(x * 0.4, y * 0.4, 2, k) - 0.5;
      let l = 0.45 + u * o.lt.dir[0] * 0.35 + (1 - v) * 0.15 + n * 0.4 - (1 - t0) * 0.08;
      if (o.snow) {
        const s = (1 - v) * 1.1 + n * 0.8 - Math.abs(u) * 0.2;
        if (s > 0.62) return pickRamp(o.snow, 0.5 + u * o.lt.dir[0] * 0.4 + n, x, y);
      }
      return pickRamp(o.leaf, l, x, y);
    });
  }
  return pb;
}

export function bush(rng: Rng, o: { w: number; h: number; leaf: Ramp; lt: Lt; flowers?: RGB[]; leafSize?: number }): PixBuf {
  const W = Math.round(o.w * PPM + 6), Hh = Math.round(o.h * PPM + 4);
  const pb = new PixBuf(W, Hh);
  const n = Math.max(2, Math.round(o.w / 0.8));
  for (let i = 0; i < n; i++) {
    const x = 3 + (W - 6) * ((i + 0.5) / n) + rng.range(-2, 2);
    const ry = (Hh - 4) * rng.range(0.5, 0.75);
    foliage(pb, x, Hh - 2 - ry, (W / n) * 0.75, ry, o.leaf, o.lt.dir, rng, { leaf: o.leafSize ?? 1.8 });
  }
  // clip bottom flat
  if (o.flowers) {
    for (let i = 0; i < (W * Hh) / 30; i++) {
      const x = rng.int(0, W - 1), y = rng.int(0, Hh - 3);
      if (pb.get(x, y) >>> 24) pb.setRGB(x, y, rng.pick(o.flowers));
    }
  }
  return pb;
}

export function grassTuft(rng: Rng, o: { w: number; h: number; leaf: Ramp; lt: Lt }): PixBuf {
  const W = Math.round(o.w * PPM + 4), Hh = Math.round(o.h * PPM + 2);
  const pb = new PixBuf(W, Hh);
  const n = Math.round(W * 1.2);
  for (let i = 0; i < n; i++) {
    const x0 = rng.range(2, W - 2);
    const len = rng.range(0.4, 1) * (Hh - 2);
    const bend = rng.range(-0.5, 0.5) * len * 0.6;
    const l = rng.range(0.2, 0.9);
    line(pb, x0, Hh - 1, x0 + bend, Hh - 1 - len, (t, x, y) => pickRamp(o.leaf, l * 0.5 + t * 0.5, Math.round(x), Math.round(y)));
  }
  return pb;
}

export function rock(rng: Rng, o: { w: number; h: number; ramp: Ramp; lt: Lt; snow?: Ramp; strata?: boolean }): PixBuf {
  const W = Math.round(o.w * PPM + 4), Hh = Math.round(o.h * PPM + 4);
  const pb = new PixBuf(W, Hh);
  const seed = rng.int(0, 9999);
  const cx = W / 2, by = Hh - 1;
  // irregular silhouette via polar noise (chunkier for big rocks)
  const pts: [number, number][] = [];
  const N = Math.max(14, Math.round(o.w * 1.4));
  for (let i = 0; i <= N; i++) {
    const a = Math.PI + (i / N) * Math.PI; // upper half
    const rr = 0.8 + 0.28 * (fbm(i * 0.45, 3.3, 3, seed) - 0.5) * 2;
    pts.push([cx + Math.cos(a) * (W / 2 - 2) * rr, by + Math.sin(a) * (Hh - 3) * rr]);
  }
  // facets: jittered grid voronoi; strata stretch cells horizontally
  const cs = Math.max(6, Math.min(26, Math.sqrt(W * Hh) / 4.5));
  const gx = o.strata ? cs * 1.9 : cs * 1.15, gy = o.strata ? cs * 0.75 : cs;
  const nx0 = Math.ceil(W / gx) + 2, ny0 = Math.ceil(Hh / gy) + 2;
  const sx: number[] = [], sy: number[] = [], nl: number[] = [], snowy: number[] = [];
  const L = [o.lt.dir[0] * 0.75, -0.55, 0.45]; // light: side + from above + toward camera
  const ll = Math.hypot(L[0], L[1], L[2]);
  for (let j = 0; j < ny0; j++)
    for (let i = 0; i < nx0; i++) {
      const px = (i - 1 + 0.15 + rng.next() * 0.7) * gx;
      const py = (j - 1 + 0.15 + rng.next() * 0.7) * gy;
      sx.push(px);
      sy.push(py);
      // facet normal: rounded body + random tilt; upper facets face up
      const u = (px - cx) / (W / 2), v = (by - py) / Hh;
      let nX = u * 0.7 + rng.range(-0.55, 0.55);
      let nY = -(v * 0.9 - 0.2) + rng.range(-0.45, 0.35);
      let nZ = 0.8 + rng.range(-0.2, 0.2);
      const nn = Math.hypot(nX, nY, nZ);
      nX /= nn; nY /= nn; nZ /= nn;
      const d = (nX * L[0] + nY * L[1] + nZ * L[2]) / ll;
      nl.push(d);
      snowy.push(-nY);
    }
  const near = (x: number, y: number) => {
    const ci = Math.floor(x / gx) + 1, cj = Math.floor(y / gy) + 1;
    let d1 = 1e9, d2 = 1e9, k1 = 0;
    for (let j = cj - 1; j <= cj + 1; j++) {
      if (j < 0 || j >= ny0) continue;
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (i < 0 || i >= nx0) continue;
        const k = j * nx0 + i;
        const dx = (x - sx[k]) / gx, dy = (y - sy[k]) / gy;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          k1 = k;
        } else if (d < d2) d2 = d;
      }
    }
    return [k1, Math.sqrt(d2) - Math.sqrt(d1)];
  };
  poly(pb, pts, (x, y) => {
    const [k, edge] = near(x + 0.5, y + 0.5);
    const v = (by - y) / Hh;
    let l = 0.42 + nl[k] * 0.55;
    const g = vnoise(x * 0.3, y * 0.3, seed) - 0.5;
    l += g * 0.1; // grain
    l -= Math.max(0, 0.2 - v) * 0.8; // ground occlusion
    if (edge < 0.05 + g * 0.06) l -= 0.16; // hairline cracks between facets
    else if (edge < 0.12 && nl[k] > 0.25) l += 0.07; // lit bevel
    // flat facets: dither only lightly (fixed threshold with sparse noise)
    const sp = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    const dx = sp % 11 === 0 ? x : 1, dy = sp % 11 === 0 ? y : 1;
    if (o.snow && snowy[k] > 0.25 && v > 0.3) return pickRamp(o.snow, 0.45 + nl[k] * 0.5, dx, dy);
    return pickRamp(o.ramp, l, dx, dy);
  });
  return pb;
}

export function cactus(rng: Rng, o: { h: number; ramp: Ramp; lt: Lt }): PixBuf {
  const H = o.h * PPM;
  const W = Math.round(3.2 * PPM), Hh = Math.round(H + 4);
  const pb = new PixBuf(W, Hh);
  const cx = W / 2, by = Hh - 1;
  const col = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.ceil(Math.max(y0, y1)); y++)
      for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.ceil(Math.max(x0, x1) + r); x++) {
        // capsule distance
        const dx = x1 - x0, dy = y1 - y0;
        const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const px = x0 + dx * t, py = y0 + dy * t;
        const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
        if (d > r || y > by) continue;
        const u = (x + 0.5 - px) / r;
        const rib = Math.cos(u * 7) * 0.12;
        pb.setRGB(x, y, pickRamp(o.ramp, 0.5 + u * o.lt.dir[0] * 0.45 + rib, x, y));
      }
  };
  const r = 0.36 * PPM;
  col(cx, by, cx, by - H + r, r);
  const arms = rng.int(1, 2);
  for (let i = 0; i < arms; i++) {
    const side = i === 0 ? (rng.chance(0.5) ? 1 : -1) : -1;
    const ay = by - H * rng.range(0.35, 0.55);
    const ax = cx + side * 0.9 * PPM;
    col(cx, ay, ax, ay, r * 0.75);
    col(ax, ay, ax, ay - H * rng.range(0.2, 0.35), r * 0.75);
  }
  return pb;
}
