// Tiny software rasterizer used to pre-render low-poly 3D models into crisp pixel-art sprites.
import { RGB, pack, clampRGB, mixRGB } from './color';
import { PixBuf } from './pixbuf';

export type V3 = [number, number, number];
export interface Mat {
  color: RGB;
  spec?: number; // specular strength
  shin?: number;
  emissive?: number; // 0..1 self lit
  refl?: number; // environment reflection strength
  glass?: boolean;
}
export interface Face {
  v: V3[]; // convex polygon, any winding
  m: Mat;
  twoSided?: boolean;
}
export interface Model {
  faces: Face[];
}

export interface RenderOpts {
  w: number;
  h: number;
  scale: number; // pixels per world unit
  yaw: number; // radians, rotation around vertical
  pitch: number; // camera pitch down (radians)
  roll?: number;
  cx?: number; // screen anchor x
  cy?: number; // screen anchor (ground) y
  light: V3; // direction TO light (world)
  ambient: RGB;
  sun: RGB;
  skyTop: RGB;
  skyHorizon: RGB;
  ground: RGB;
  outline?: RGB | null;
  posterize?: number;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** world: x right, y up, z forward (car nose at +z). Camera looks toward +z from behind. */
export function renderModel(model: Model, o: RenderOpts): PixBuf {
  const buf = new PixBuf(o.w, o.h);
  const zb = new Float32Array(o.w * o.h).fill(1e9);
  const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
  const cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
  const roll = o.roll || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const ax = o.cx ?? o.w / 2, ay = o.cy ?? o.h * 0.8;
  const light = norm(o.light);
  // view vector (from surface to camera) in model space for specular: camera behind (-z) and above
  const xf = (p: V3): V3 => {
    // yaw around y
    let x = p[0] * cy + p[2] * sy;
    let z = -p[0] * sy + p[2] * cy;
    let y = p[1];
    // roll around z (view axis)
    const x2 = x * cr - y * sr;
    const y2 = x * sr + y * cr;
    x = x2;
    y = y2;
    // pitch: rotate around x so camera looks down
    const y3 = y * cp + z * sp;
    const z3 = -y * sp + z * cp;
    return [x, y3, z3];
  };
  const viewDirModel = (): V3 => {
    // camera looks along +z in view space; direction to camera = -z. transform back to model space
    // inverse pitch
    const v: V3 = [0, 0, -1];
    let y = v[1] * cp - v[2] * sp;
    let z = v[1] * sp + v[2] * cp;
    let x = v[0];
    // inverse yaw
    const xm = x * cy - z * sy;
    const zm = x * sy + z * cy;
    return norm([xm, y, zm]);
  };
  const toCam = viewDirModel();

  const outCol = (f: Face, n: V3): RGB => {
    const m = f.m;
    if (m.emissive && m.emissive >= 1) return m.color;
    const ndl = Math.max(0, dot(n, light));
    // hemispheric ambient
    const up = n[1] * 0.5 + 0.5;
    const amb = mixRGB(o.ground, o.skyTop, up);
    let c: RGB = [
      m.color[0] * (o.ambient[0] / 255 + (amb[0] / 255) * 0.35 + (o.sun[0] / 255) * ndl * 0.9),
      m.color[1] * (o.ambient[1] / 255 + (amb[1] / 255) * 0.35 + (o.sun[1] / 255) * ndl * 0.9),
      m.color[2] * (o.ambient[2] / 255 + (amb[2] / 255) * 0.35 + (o.sun[2] / 255) * ndl * 0.9),
    ];
    // reflection of environment (fresnel-ish)
    const refl = m.refl ?? 0;
    if (refl > 0) {
      const r: V3 = norm(sub([0, 0, 0], sub(toCam, [n[0] * 2 * dot(toCam, n), n[1] * 2 * dot(toCam, n), n[2] * 2 * dot(toCam, n)])));
      const envT = Math.max(0, Math.min(1, r[1] * 1.6 + 0.3));
      const env = r[1] < -0.05 ? o.ground : mixRGB(o.skyHorizon, o.skyTop, envT);
      const fres = refl * (0.35 + 0.65 * Math.pow(1 - Math.abs(dot(n, toCam)), 2));
      c = mixRGB(c, env, Math.min(0.85, fres));
    }
    if (m.spec) {
      const h = norm([light[0] + toCam[0], light[1] + toCam[1], light[2] + toCam[2]]);
      const s = Math.pow(Math.max(0, dot(n, h)), m.shin ?? 24) * m.spec;
      c = [c[0] + o.sun[0] * s, c[1] + o.sun[1] * s, c[2] + o.sun[2] * s];
    }
    if (m.emissive) c = mixRGB(c, m.color, m.emissive);
    return c;
  };

  for (const f of model.faces) {
    if (f.v.length < 3) continue;
    let n = norm(cross(sub(f.v[1], f.v[0]), sub(f.v[2], f.v[0])));
    const pv = f.v.map(xf);
    // Orient normal toward the camera; z-buffer resolves visibility of closed solids.
    const pn = norm(cross(sub(pv[1], pv[0]), sub(pv[2], pv[0])));
    if (pn[2] > 0) n = [-n[0], -n[1], -n[2]];
    const col = clampRGB(outCol(f, n));
    const packed = pack(col[0], col[1], col[2], 255);
    // project
    const sp2 = pv.map((p) => [ax + p[0] * o.scale, ay - p[1] * o.scale, p[2]] as V3);
    for (let i = 1; i < sp2.length - 1; i++) tri(buf, zb, sp2[0], sp2[i], sp2[i + 1], packed);
  }
  if (o.outline) {
    buf.outline(pack(o.outline[0], o.outline[1], o.outline[2], 255));
  }
  return buf;
}

function tri(buf: PixBuf, zb: Float32Array, a: V3, b: V3, c: V3, col: number) {
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(buf.w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(buf.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-6) return;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      let w0 = (b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px);
      let w1 = (c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px);
      let w2 = (a[0] - px) * (b[1] - py) - (a[1] - py) * (b[0] - px);
      if (area < 0) {
        w0 = -w0;
        w1 = -w1;
        w2 = -w2;
      }
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const aa = Math.abs(area);
      const z = (w0 * a[2] + w1 * b[2] + w2 * c[2]) / aa;
      const i = y * buf.w + x;
      if (z < zb[i]) {
        zb[i] = z;
        buf.d[i] = col;
      }
    }
  }
}

// ---------- Modelling helpers ----------
export function quad(a: V3, b: V3, c: V3, d: V3, m: Mat, twoSided = false): Face {
  return { v: [a, b, c, d], m, twoSided };
}
export function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: Mat, mTop?: Mat): Face[] {
  const t = mTop ?? m;
  return [
    quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], m), // back (-z)
    quad([x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], m), // front
    quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], m), // left
    quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], m), // right
    quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], t), // top
    quad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], m), // bottom
  ];
}
/** Wheel: cylinder along x axis. */
export function wheel(cx: number, cy: number, cz: number, r: number, w: number, tire: Mat, rim: Mat, phase: number, n = 12): Face[] {
  const faces: Face[] = [];
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const outer = cx > 0 ? x1 : x0;
  const inner = cx > 0 ? x0 : x1;
  const tireDark: Mat = { ...tire, color: [tire.color[0] * 0.55, tire.color[1] * 0.55, tire.color[2] * 0.55] };
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + phase, a1 = ((i + 1) / n) * Math.PI * 2 + phase;
    const p = (x: number, a: number): V3 => [x, cy + Math.sin(a) * r, cz + Math.cos(a) * r];
    faces.push(quad(p(x0, a0), p(x1, a0), p(x1, a1), p(x0, a1), i % 2 ? tire : tireDark, true));
  }
  // side discs
  const ring = (x: number, rr: number): V3[] => {
    const v: V3[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + phase;
      v.push([x, cy + Math.sin(a) * rr, cz + Math.cos(a) * rr]);
    }
    return v;
  };
  faces.push({ v: ring(outer, r), m: tire, twoSided: true });
  faces.push({ v: ring(outer + (cx > 0 ? 0.005 : -0.005), r * 0.68), m: rim, twoSided: true });
  faces.push({ v: ring(inner, r), m: tire, twoSided: true });
  return faces;
}
