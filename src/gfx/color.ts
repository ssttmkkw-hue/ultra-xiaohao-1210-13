// Packed colors are ABGR uint32 (little-endian ImageData layout).
export type RGB = [number, number, number];

export const pack = (r: number, g: number, b: number, a = 255) =>
  ((a << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
export const R = (c: number) => c & 255;
export const G = (c: number) => (c >>> 8) & 255;
export const B = (c: number) => (c >>> 16) & 255;
export const A = (c: number) => c >>> 24;

export function hex(h: string): RGB {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export const hexp = (h: string, a = 255) => {
  const [r, g, b] = hex(h);
  return pack(r, g, b, a);
};
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const scaleRGB = (a: RGB, f: number): RGB => [a[0] * f, a[1] * f, a[2] * f];
export const clampRGB = (a: RGB): RGB => [
  Math.max(0, Math.min(255, Math.round(a[0]))),
  Math.max(0, Math.min(255, Math.round(a[1]))),
  Math.max(0, Math.min(255, Math.round(a[2]))),
];
export const packRGB = (c: RGB, a = 255) => {
  const k = clampRGB(c);
  return pack(k[0], k[1], k[2], a);
};
export const unpack = (c: number): RGB => [R(c), G(c), B(c)];
export const css = (c: RGB, a = 1) => {
  const k = clampRGB(c);
  return a >= 1 ? `rgb(${k[0]},${k[1]},${k[2]})` : `rgba(${k[0]},${k[1]},${k[2]},${a})`;
};
export const cssHex = (h: string, a = 1) => css(hex(h), a);
export function mixPacked(a: number, b: number, t: number) {
  const it = 1 - t;
  return pack(R(a) * it + R(b) * t, G(a) * it + G(b) * t, B(a) * it + B(b) * t, A(a));
}

/** Build a ramp of n colors through the given stops. */
export function ramp(stops: string[] | RGB[], n: number): RGB[] {
  const s: RGB[] = (stops as any[]).map((x) => (typeof x === 'string' ? hex(x) : x));
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (s.length - 1);
    const k = Math.min(s.length - 2, Math.floor(t));
    out.push(mixRGB(s[k], s[k + 1], t - k));
  }
  return out;
}

export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x: number, y: number) => BAYER4[(y & 3) * 4 + (x & 3)];
