// Low-poly car models (lofted cross-sections) rendered into pixel-art sprites.
import { Face, Mat, V3, quad, box, wheel, Model } from '../gfx/raster3d';
import { RGB, hex } from '../gfx/color';

export interface Sec {
  z: number;
  bw: number; by: number; // bottom edge
  sw: number; sy: number; // widest side line
  tw: number; ty: number; // beltline
  rw: number; ry: number; // roof edge
  cy: number; // roof/hood crown
}
export interface Span {
  topGlass?: boolean; // band p4-p5 glass (windshield / rear window)
  sideGlass?: boolean; // band p3-p4 glass (side windows)
  topMat?: Mat;
}
export interface Paint {
  body: string;
  lower: string;
  accent: string;
  accent2?: string;
  glass?: string;
}

const M = (c: string | RGB, o: Partial<Mat> = {}): Mat => ({ color: typeof c === 'string' ? hex(c) : c, ...o });

function prof(s: Sec, side: number): V3[] {
  return [
    [s.bw * side, s.by, s.z],
    [s.sw * side, s.sy, s.z],
    [s.tw * side, s.ty, s.z],
    [s.rw * side, s.ry, s.z],
    [0, s.cy, s.z],
  ];
}

export function loft(secs: Sec[], spans: Span[], mats: { lower: Mat; body: Mat; glass: Mat; top?: Mat; pillar?: Mat }): Face[] {
  const faces: Face[] = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const sp = spans[i] || {};
    for (const side of [1, -1]) {
      const a = prof(secs[i], side), b = prof(secs[i + 1], side);
      const bandMat = [
        mats.lower,
        mats.body,
        sp.sideGlass ? mats.glass : sp.topGlass ? mats.pillar ?? mats.body : mats.body,
        sp.topGlass ? mats.glass : sp.topMat ?? mats.top ?? mats.body,
      ];
      for (let k = 0; k < 4; k++) faces.push(quad(a[k], b[k], b[k + 1], a[k + 1], bandMat[k]));
    }
  }
  // caps
  const cap = (s: Sec, m: Mat) => {
    const r = prof(s, 1), l = prof(s, -1).reverse();
    // fan polygon: right side bottom->top->left top->bottom
    faces.push({ v: [...r, ...l.slice(1)], m });
  };
  cap(secs[0], mats.body);
  cap(secs[secs.length - 1], mats.body);
  return faces;
}

/** quad on the rear plane (z fixed) */
function rq(x0: number, y0: number, x1: number, y1: number, z: number, m: Mat): Face {
  return quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], m, true);
}
function rpoly(cx: number, cy: number, r: number, z: number, m: Mat, n = 8, ry = r): Face {
  const v: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / n;
    v.push([cx + Math.cos(a) * r, cy + Math.sin(a) * ry, z]);
  }
  return { v, m, twoSided: true };
}
/** decal stripe along top surface following sections */
function topStripe(secs: Sec[], x0: number, x1: number, m: Mat, from = 0, to = secs.length - 1, lift = 0.012): Face[] {
  const out: Face[] = [];
  const yAt = (s: Sec, x: number) => {
    const ax = Math.abs(x);
    if (ax <= s.rw) return s.cy + (s.ry - s.cy) * (ax / s.rw) + lift;
    return s.ry + lift;
  };
  for (let i = from; i < to; i++) {
    const a = secs[i], b = secs[i + 1];
    out.push(quad([x0, yAt(a, x0), a.z], [x1, yAt(a, x1), a.z], [x1, yAt(b, x1), b.z], [x0, yAt(b, x0), b.z], m, true));
  }
  return out;
}
/** decal on the side band between sy and ty */
function sideStripe(secs: Sec[], t0: number, t1: number, m: Mat, from: number, to: number): Face[] {
  const out: Face[] = [];
  for (const side of [1, -1]) {
    for (let i = from; i < to; i++) {
      const a = secs[i], b = secs[i + 1];
      const p = (s: Sec, t: number): V3 => [(s.sw + (s.tw - s.sw) * t + 0.012) * side, s.sy + (s.ty - s.sy) * t, s.z];
      out.push(quad(p(a, t0), p(b, t0), p(b, t1), p(a, t1), m, true));
    }
  }
  return out;
}

export interface CarDef {
  id: string;
  build(paint: Paint, st: CarRenderState): Model;
  width: number; // meters (collision)
  length: number;
}
export interface CarRenderState {
  brake: boolean;
  lights: boolean; // night running lights
  phase: number; // wheel phase 0/1
}

const TIRE = M('#1d1d22', { spec: 0.1, shin: 8 });
const glassMat = (c = '#141c2c') => M(c, { spec: 1.1, shin: 40, refl: 0.55 });
const paintMat = (c: string) => M(c, { spec: 0.75, shin: 26, refl: 0.38 });
const satin = (c: string) => M(c, { spec: 0.25, shin: 10, refl: 0.1 });
const chrome = M('#c8ccd4', { spec: 1.2, shin: 30, refl: 0.8 });
const tailLight = (on: boolean, lit: boolean) =>
  on ? M('#ff3030', { emissive: 1 }) : lit ? M('#e02828', { emissive: 0.85 }) : M('#a01c22', { emissive: 0.45, spec: 0.8, shin: 30 });

function wheels(xw: number, zr: number, zf: number, r: number, w: number, rim: Mat, phase: number, rr = r, rwid = w): Face[] {
  const ph = phase * (Math.PI / 6);
  return [
    ...wheel(xw, rr, zr, rr, rwid, TIRE, rim, ph),
    ...wheel(-xw, rr, zr, rr, rwid, TIRE, rim, ph),
    ...wheel(xw, r, zf, r, w, TIRE, rim, ph),
    ...wheel(-xw, r, zf, r, w, TIRE, rim, ph),
  ];
}

// ---------------- Player cars ----------------
const S = (z: number, bw: number, by: number, sw: number, sy: number, tw: number, ty: number, rw: number, ry: number, cy: number): Sec => ({ z, bw, by, sw, sy, tw, ty, rw, ry, cy });

export const VELA: CarDef = {
  id: 'vela',
  width: 1.96,
  length: 4.4,
  build(p, st) {
    const secs = [
      S(-2.2, 0.84, 0.28, 0.93, 0.55, 0.9, 0.8, 0.86, 0.82, 0.84),
      S(-2.0, 0.9, 0.22, 0.98, 0.55, 0.94, 0.84, 0.88, 0.86, 0.88),
      S(-1.15, 0.9, 0.2, 0.99, 0.53, 0.93, 0.86, 0.84, 0.88, 0.9),
      S(-0.72, 0.9, 0.2, 0.97, 0.52, 0.88, 0.86, 0.62, 1.12, 1.15),
      S(0.2, 0.9, 0.2, 0.96, 0.5, 0.87, 0.84, 0.6, 1.12, 1.16),
      S(0.95, 0.88, 0.2, 0.95, 0.48, 0.86, 0.76, 0.82, 0.77, 0.8),
      S(2.0, 0.8, 0.22, 0.88, 0.42, 0.8, 0.6, 0.74, 0.6, 0.63),
      S(2.2, 0.7, 0.25, 0.78, 0.38, 0.7, 0.5, 0.62, 0.5, 0.52),
    ];
    const body = paintMat(p.body), lower = paintMat(p.lower), glass = glassMat(p.glass);
    const f = loft(secs, [{}, {}, { topGlass: true }, { sideGlass: true }, { topGlass: true }, {}, {}], { lower, body, glass, pillar: M('#15151a') });
    const zr = -2.205, z2 = -2.21;
    f.push(rq(-0.9, 0.34, 0.9, 0.64, zr, satin('#16161b')));
    // louvers
    for (let i = 0; i < 4; i++) f.push(rq(-0.86, 0.38 + i * 0.065, 0.86, 0.4 + i * 0.065, z2, satin('#2a2a31')));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.86, 0.46, -0.22, 0.58, z2 - 0.005, tl));
    f.push(rq(0.22, 0.46, 0.86, 0.58, z2 - 0.005, tl));
    f.push(rq(-0.86, 0.43, -0.7, 0.46, z2 - 0.005, M('#ff9a2a', { emissive: 0.5 })));
    f.push(rq(0.7, 0.43, 0.86, 0.46, z2 - 0.005, M('#ff9a2a', { emissive: 0.5 })));
    f.push(rq(-0.2, 0.36, 0.2, 0.45, z2 - 0.006, M('#e8e8e0', { spec: 0.3 })));
    f.push(rq(-0.92, 0.24, 0.92, 0.34, zr, satin('#121216')));
    f.push(rpoly(-0.5, 0.29, 0.06, z2 - 0.01, chrome, 8), rpoly(-0.36, 0.29, 0.06, z2 - 0.01, chrome, 8));
    f.push(rpoly(-0.5, 0.29, 0.035, z2 - 0.015, M('#0b0b0d'), 8), rpoly(-0.36, 0.29, 0.035, z2 - 0.015, M('#0b0b0d'), 8));
    // side intakes
    f.push(...sideStripe(secs, 0.05, 0.55, satin('#121216'), 2, 3));
    f.push(...topStripe(secs, -0.12, 0.12, paintMat(p.accent), 0, 3));
    f.push(...topStripe(secs, -0.12, 0.12, paintMat(p.accent), 5, 7));
    // small lip spoiler
    f.push(...box(-0.86, 0.86, -2.18, 0.86, 0.9, -1.95, body));
    f.push(...wheels(0.82, -1.35, 1.35, 0.33, 0.3, chrome, st.phase, 0.34, 0.34));
    return { faces: f };
  },
};

export const KAZE: CarDef = {
  id: 'kaze',
  width: 1.84,
  length: 4.2,
  build(p, st) {
    const secs = [
      S(-2.1, 0.8, 0.3, 0.86, 0.58, 0.84, 0.86, 0.8, 0.88, 0.9),
      S(-1.92, 0.84, 0.25, 0.9, 0.58, 0.86, 0.9, 0.82, 0.92, 0.94),
      S(-1.3, 0.85, 0.22, 0.9, 0.56, 0.86, 0.92, 0.8, 0.94, 0.96),
      S(-0.85, 0.85, 0.22, 0.9, 0.55, 0.84, 0.9, 0.64, 1.24, 1.27),
      S(0.35, 0.85, 0.22, 0.9, 0.55, 0.82, 0.88, 0.62, 1.26, 1.29),
      S(1.0, 0.84, 0.22, 0.88, 0.52, 0.8, 0.8, 0.76, 0.81, 0.85),
      S(1.9, 0.78, 0.24, 0.84, 0.48, 0.74, 0.68, 0.7, 0.68, 0.71),
      S(2.1, 0.68, 0.27, 0.72, 0.42, 0.64, 0.58, 0.58, 0.58, 0.6),
    ];
    const body = paintMat(p.body), lower = paintMat(p.lower), glass = glassMat(p.glass);
    const carbon = M('#24272e', { spec: 0.6, shin: 30, refl: 0.3 });
    const f = loft(secs, [{}, {}, { topGlass: true }, { sideGlass: true, topMat: carbon }, { topGlass: true }, { topMat: carbon }, {}], { lower, body, glass, pillar: carbon });
    const z2 = -2.115;
    f.push(rq(-0.82, 0.62, 0.82, 0.8, -2.105, M(p.body, { spec: 0.4 })));
    const tl = tailLight(st.brake, st.lights);
    for (const x of [-0.62, -0.36, 0.36, 0.62]) {
      f.push(rpoly(x, 0.71, 0.1, z2, M('#2a2a30'), 10));
      f.push(rpoly(x, 0.71, 0.08, z2 - 0.005, Math.abs(x) < 0.5 ? M('#ff8c2a', { emissive: st.lights || st.brake ? 0.9 : 0.5 }) : tl, 10));
    }
    f.push(rq(-0.22, 0.42, 0.22, 0.54, z2, M('#e8e8e0')));
    f.push(rq(-0.88, 0.26, 0.88, 0.4, -2.1, satin('#16171c')));
    f.push(rpoly(0.55, 0.31, 0.075, z2 - 0.01, chrome, 10), rpoly(0.55, 0.31, 0.045, z2 - 0.015, M('#0b0b0d'), 10));
    // big wing
    const wing = paintMat(p.accent2 ?? '#1b1d22');
    f.push(...box(-0.6, 0.92, -1.98, -0.52, 1.2, -1.86, carbon), ...box(0.52, 0.92, -1.98, 0.6, 1.2, -1.86, carbon));
    f.push(...box(-0.9, 1.18, -2.18, 0.9, 1.24, -1.84, wing));
    f.push(...box(-0.93, 1.08, -2.2, -0.88, 1.3, -1.82, wing), ...box(0.88, 1.08, -2.2, 0.93, 1.3, -1.82, wing));
    f.push(...sideStripe(secs, 0.15, 0.4, paintMat(p.accent), 1, 6));
    for (const [a, b] of [[0, 2], [5, 7]]) {
      f.push(...topStripe(secs, -0.3, -0.18, paintMat(p.accent), a, b));
      f.push(...topStripe(secs, 0.18, 0.3, paintMat(p.accent), a, b));
    }
    f.push(...wheels(0.79, -1.3, 1.3, 0.31, 0.27, M('#d8b040', { spec: 0.8, refl: 0.4 }), st.phase, 0.32, 0.3));
    return { faces: f };
  },
};

export const BRUISER: CarDef = {
  id: 'bruiser',
  width: 2.0,
  length: 4.7,
  build(p, st) {
    const secs = [
      S(-2.35, 0.9, 0.3, 0.97, 0.62, 0.97, 0.92, 0.93, 0.95, 0.96),
      S(-2.2, 0.92, 0.25, 1.0, 0.62, 1.0, 0.95, 0.96, 0.97, 0.98),
      S(-1.3, 0.92, 0.22, 1.0, 0.6, 0.98, 0.95, 0.94, 0.97, 0.98),
      S(-0.75, 0.92, 0.22, 1.0, 0.6, 0.95, 0.94, 0.66, 1.24, 1.27),
      S(0.2, 0.92, 0.22, 1.0, 0.6, 0.95, 0.94, 0.66, 1.25, 1.28),
      S(0.8, 0.92, 0.22, 1.0, 0.6, 0.95, 0.92, 0.9, 0.95, 1.0),
      S(2.15, 0.9, 0.24, 0.98, 0.58, 0.94, 0.86, 0.9, 0.86, 0.9),
      S(2.35, 0.86, 0.3, 0.92, 0.5, 0.9, 0.78, 0.84, 0.78, 0.8),
    ];
    const body = paintMat(p.body), lower = paintMat(p.lower), glass = glassMat(p.glass);
    const f = loft(secs, [{}, {}, { topGlass: true }, { sideGlass: true }, { topGlass: true }, {}, {}], { lower, body, glass, pillar: body });
    const z2 = -2.36;
    f.push(rq(-0.92, 0.62, 0.92, 0.86, z2, chrome));
    f.push(rq(-0.88, 0.65, 0.88, 0.83, z2 - 0.004, M('#141418')));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.85, 0.68, -0.25, 0.8, z2 - 0.008, tl), rq(0.25, 0.68, 0.85, 0.8, z2 - 0.008, tl));
    f.push(rq(-0.18, 0.68, 0.18, 0.8, z2 - 0.008, M('#d8d8d0')));
    f.push(rq(-0.95, 0.34, 0.95, 0.44, z2, chrome));
    f.push(rq(-0.2, 0.45, 0.2, 0.58, z2, M('#e8d860')));
    // ducktail
    f.push(quad([-0.95, 0.96, -2.36], [0.95, 0.96, -2.36], [0.95, 1.04, -2.45], [-0.95, 1.04, -2.45], body, true));
    // twin stripes
    for (const [a, b] of [[0, 2], [3, 4], [5, 7]]) {
      f.push(...topStripe(secs, -0.36, -0.14, paintMat(p.accent), a, b));
      f.push(...topStripe(secs, 0.14, 0.36, paintMat(p.accent), a, b));
    }
    // hood scoop
    f.push(...box(-0.25, 0.95, 1.0, 0.25, 1.06, 1.6, body));
    f.push(rq(-0.2, 0.96, 0.2, 1.04, 1.6, M('#0c0c0e')));
    // exhausts
    for (const x of [-0.7, -0.55, 0.55, 0.7]) f.push(rpoly(x, 0.3, 0.055, z2 - 0.02, chrome, 8), rpoly(x, 0.3, 0.032, z2 - 0.025, M('#0b0b0d'), 8));
    f.push(...wheels(0.85, -1.45, 1.45, 0.33, 0.3, chrome, st.phase, 0.39, 0.42));
    return { faces: f };
  },
};

export const AURORA: CarDef = {
  id: 'aurora',
  width: 2.0,
  length: 4.6,
  build(p, st) {
    const secs = [
      S(-2.3, 0.86, 0.3, 0.96, 0.5, 0.94, 0.74, 0.9, 0.76, 0.78),
      S(-2.05, 0.9, 0.22, 1.0, 0.52, 0.98, 0.78, 0.92, 0.8, 0.82),
      S(-1.0, 0.9, 0.2, 1.0, 0.5, 0.96, 0.82, 0.88, 0.84, 0.86),
      S(-0.55, 0.9, 0.2, 0.98, 0.5, 0.9, 0.8, 0.5, 1.05, 1.08),
      S(0.5, 0.88, 0.2, 0.96, 0.46, 0.84, 0.74, 0.44, 0.98, 1.0),
      S(1.1, 0.86, 0.2, 0.92, 0.42, 0.8, 0.6, 0.76, 0.61, 0.62),
      S(2.1, 0.74, 0.2, 0.8, 0.32, 0.68, 0.42, 0.62, 0.43, 0.44),
      S(2.3, 0.62, 0.22, 0.66, 0.28, 0.55, 0.36, 0.5, 0.36, 0.37),
    ];
    const body = paintMat(p.body), lower = paintMat(p.lower), glass = glassMat(p.glass ?? '#101a2a');
    const f = loft(secs, [{}, {}, { topGlass: true }, { sideGlass: true, topGlass: true }, { topGlass: true }, {}, {}], { lower, body, glass, pillar: glass });
    const z2 = -2.31;
    f.push(rq(-0.94, 0.3, 0.94, 0.72, z2, satin('#101018')));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.9, 0.58, 0.9, 0.64, z2 - 0.006, st.brake ? tl : M('#ff2a4a', { emissive: st.lights ? 1 : 0.8 })));
    f.push(rq(-0.9, 0.5, -0.6, 0.53, z2 - 0.006, M(p.accent, { emissive: 1 })), rq(0.6, 0.5, 0.9, 0.53, z2 - 0.006, M(p.accent, { emissive: 1 })));
    // diffuser fins
    for (let i = -3; i <= 3; i++) f.push(quad([i * 0.18, 0.22, -2.32], [i * 0.18, 0.4, -2.32], [i * 0.18, 0.4, -2.0], [i * 0.18, 0.22, -2.0], satin('#202030'), true));
    f.push(...sideStripe(secs, 0.0, 0.12, M(p.accent, { emissive: 0.8 }), 1, 6));
    f.push(...topStripe(secs, -0.05, 0.05, M(p.accent, { emissive: 0.6 }), 0, 3));
    // rear fins
    f.push(quad([-0.8, 0.82, -1.0], [-0.8, 0.82, -2.25], [-0.8, 1.05, -2.3], [-0.8, 0.95, -1.6], body, true));
    f.push(quad([0.8, 0.82, -1.0], [0.8, 0.82, -2.25], [0.8, 1.05, -2.3], [0.8, 0.95, -1.6], body, true));
    f.push(...box(-0.84, 1.0, -2.32, 0.84, 1.05, -2.12, satin('#15151d')));
    f.push(...wheels(0.84, -1.4, 1.4, 0.32, 0.3, M(p.accent2 ?? '#30303a', { spec: 0.9, refl: 0.5 }), st.phase, 0.34, 0.36));
    return { faces: f };
  },
};

// ---------------- Traffic ----------------
export const SEDAN: CarDef = {
  id: 'sedan',
  width: 1.85,
  length: 4.6,
  build(p, st) {
    const secs = [
      S(-2.3, 0.82, 0.3, 0.88, 0.6, 0.86, 0.92, 0.82, 0.94, 0.96),
      S(-2.15, 0.86, 0.26, 0.92, 0.6, 0.9, 0.96, 0.84, 0.98, 1.0),
      S(-1.45, 0.87, 0.24, 0.92, 0.58, 0.88, 0.98, 0.84, 1.0, 1.02),
      S(-0.95, 0.87, 0.24, 0.92, 0.58, 0.86, 0.98, 0.7, 1.4, 1.43),
      S(0.45, 0.87, 0.24, 0.92, 0.58, 0.84, 0.96, 0.68, 1.42, 1.45),
      S(1.1, 0.86, 0.24, 0.91, 0.56, 0.84, 0.9, 0.8, 0.92, 0.95),
      S(2.3, 0.8, 0.28, 0.86, 0.52, 0.8, 0.8, 0.74, 0.8, 0.82),
    ];
    const body = paintMat(p.body), lower = satin(p.lower), glass = glassMat('#243040');
    const f = loft(secs, [{}, {}, { topGlass: true }, { sideGlass: true }, { topGlass: true }, {}], { lower, body, glass, pillar: body });
    const z2 = -2.31;
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.84, 0.66, -0.5, 0.82, z2, tl), rq(0.5, 0.66, 0.84, 0.82, z2, tl));
    f.push(rq(-0.2, 0.5, 0.2, 0.62, z2, M('#e0e0d8')));
    f.push(rq(-0.9, 0.3, 0.9, 0.44, z2, satin('#2a2a30')));
    f.push(...wheels(0.8, -1.4, 1.4, 0.32, 0.26, M('#9aa0a8', { spec: 0.5 }), st.phase));
    return { faces: f };
  },
};
export const HATCH: CarDef = {
  id: 'hatch',
  width: 1.75,
  length: 3.9,
  build(p, st) {
    const secs = [
      S(-1.95, 0.78, 0.3, 0.84, 0.6, 0.8, 0.95, 0.66, 1.36, 1.38),
      S(-1.75, 0.82, 0.26, 0.87, 0.6, 0.82, 0.98, 0.68, 1.44, 1.47),
      S(0.3, 0.82, 0.26, 0.87, 0.58, 0.8, 0.96, 0.66, 1.45, 1.48),
      S(0.95, 0.82, 0.26, 0.86, 0.56, 0.8, 0.9, 0.76, 0.92, 0.95),
      S(1.95, 0.76, 0.28, 0.82, 0.5, 0.74, 0.78, 0.7, 0.78, 0.8),
    ];
    const body = paintMat(p.body), lower = satin(p.lower), glass = glassMat('#243040');
    const f = loft(secs, [{}, { sideGlass: true }, { topGlass: true }, {}], { lower, body, glass, pillar: body });
    const z2 = -1.96;
    f.push(rq(-0.6, 0.98, 0.6, 1.3, z2, glass));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.8, 0.72, -0.58, 0.95, z2, tl), rq(0.58, 0.72, 0.8, 0.95, z2, tl));
    f.push(rq(-0.2, 0.55, 0.2, 0.66, z2, M('#e0e0d8')));
    f.push(rq(-0.86, 0.3, 0.86, 0.45, z2, satin('#2a2a30')));
    f.push(...wheels(0.76, -1.2, 1.25, 0.3, 0.24, M('#9aa0a8', { spec: 0.5 }), st.phase));
    return { faces: f };
  },
};
export const VAN: CarDef = {
  id: 'van',
  width: 1.95,
  length: 4.8,
  build(p, st) {
    const secs = [
      S(-2.4, 0.9, 0.3, 0.96, 0.7, 0.95, 1.2, 0.9, 1.9, 1.92),
      S(-2.25, 0.93, 0.28, 0.98, 0.7, 0.97, 1.2, 0.92, 1.96, 1.98),
      S(1.3, 0.93, 0.28, 0.98, 0.7, 0.96, 1.2, 0.9, 1.96, 1.98),
      S(1.9, 0.92, 0.28, 0.96, 0.66, 0.92, 1.1, 0.86, 1.2, 1.24),
      S(2.4, 0.86, 0.3, 0.9, 0.6, 0.86, 0.95, 0.8, 0.98, 1.0),
    ];
    const body = paintMat(p.body), lower = satin(p.lower), glass = glassMat('#243040');
    const f = loft(secs, [{}, {}, { topGlass: true }, {}], { lower, body, glass, pillar: body });
    const z2 = -2.41;
    f.push(rq(-0.02, 0.35, 0.02, 1.85, z2, satin('#30303a')));
    f.push(rq(-0.8, 1.35, -0.1, 1.75, z2, glass), rq(0.1, 1.35, 0.8, 1.75, z2, glass));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-0.92, 0.7, -0.8, 1.1, z2, tl), rq(0.8, 0.7, 0.92, 1.1, z2, tl));
    f.push(rq(-0.95, 0.3, 0.95, 0.44, z2, satin('#2a2a30')));
    f.push(rq(-0.2, 0.48, 0.2, 0.6, z2, M('#e0e0d8')));
    f.push(...wheels(0.82, -1.5, 1.6, 0.33, 0.26, M('#9aa0a8', { spec: 0.5 }), st.phase));
    return { faces: f };
  },
};
export const TRUCK: CarDef = {
  id: 'truck',
  width: 2.4,
  length: 7.6,
  build(p, st) {
    const f: Face[] = [];
    const box1 = M(p.body, { spec: 0.2, shin: 8 });
    // cargo box
    f.push(...box(-1.2, 0.75, -3.8, 1.2, 3.3, 1.6, box1, M(p.lower, { spec: 0.1 })));
    // ribs
    for (let z = -3.4; z < 1.6; z += 0.8) f.push(...box(-1.22, 0.75, z, 1.22, 3.3, z + 0.08, M(p.lower)));
    // cab
    const cab = paintMat(p.accent);
    f.push(...box(-1.15, 0.6, 1.7, 1.15, 2.9, 3.8, cab));
    f.push(quad([-1.05, 2.0, 3.81], [1.05, 2.0, 3.81], [1.05, 2.7, 3.81], [-1.05, 2.7, 3.81], glassMat(), true));
    // rear doors detail
    const z2 = -3.81;
    f.push(rq(-0.02, 0.8, 0.02, 3.25, z2, satin('#4a4a50')));
    f.push(rq(-1.15, 0.8, 1.15, 0.86, z2, satin('#4a4a50')));
    for (const x of [-0.6, 0.6]) f.push(rq(x - 0.03, 0.85, x + 0.03, 3.2, z2, satin('#8a8a90')));
    f.push(rq(-1.2, 0.45, 1.2, 0.75, z2, satin('#202024')));
    const tl = tailLight(st.brake, st.lights);
    f.push(rq(-1.15, 0.5, -0.85, 0.68, z2 - 0.01, tl), rq(0.85, 0.5, 1.15, 0.68, z2 - 0.01, tl));
    f.push(rq(-1.18, 3.2, -1.05, 3.28, z2 - 0.01, M('#ff9a2a', { emissive: 0.8 })), rq(1.05, 3.2, 1.18, 3.28, z2 - 0.01, M('#ff9a2a', { emissive: 0.8 })));
    const rim = M('#a0a4aa', { spec: 0.5 });
    for (const z of [-2.8, -1.9, 2.8]) {
      f.push(...wheel(1.0, 0.48, z, 0.48, 0.36, TIRE, rim, st.phase * 0.5));
      f.push(...wheel(-1.0, 0.48, z, 0.48, 0.36, TIRE, rim, st.phase * 0.5));
    }
    return { faces: f };
  },
};

export const MODELS: Record<string, CarDef> = { vela: VELA, kaze: KAZE, bruiser: BRUISER, aurora: AURORA, sedan: SEDAN, hatch: HATCH, van: VAN, truck: TRUCK };
