// Track decoration helpers.
import { Track, GroundBand, Segment, SEG, RailStyle } from '../game/track';
import { PropDef } from '../art/props';
import { Rng } from '../core/math';

export type Side = -1 | 1;

/** place a prop at `off` meters outside the road edge on a side */
export function put(t: Track, i: number, side: Side, def: PropDef, off: number, o: { dz?: number; scale?: number; flip?: boolean } = {}) {
  const s = t.segs[i];
  if (!s) return;
  s.props.push({ def, x: side * (s.hw + 0.75 + off + (def.w * (o.scale ?? 1)) / 2), dz: o.dz, scale: o.scale, flip: o.flip });
}

/** absolute x placement (meters from center) */
export function putX(t: Track, i: number, x: number, def: PropDef, o: { dz?: number; scale?: number; flip?: boolean } = {}) {
  const s = t.segs[i];
  if (!s) return;
  s.props.push({ def, x, dz: o.dz, scale: o.scale, flip: o.flip });
}

export function scatter(
  t: Track,
  rng: Rng,
  from: number,
  to: number,
  side: Side | 0,
  defs: PropDef[],
  o: { every: number; jitter?: number; off: [number, number]; prob?: number; scale?: [number, number]; flip?: boolean }
) {
  for (let i = from; i < to; i += o.every) {
    const k = Math.round(i + rng.range(-1, 1) * (o.jitter ?? 0));
    if (k < from || k >= to) continue;
    if (o.prob !== undefined && !rng.chance(o.prob)) continue;
    const sides: Side[] = side === 0 ? [-1, 1] : [side];
    for (const sd of sides) {
      const def = rng.pick(defs);
      put(t, k, sd, def, rng.range(o.off[0], o.off[1]), {
        dz: rng.range(0, SEG),
        scale: o.scale ? rng.range(o.scale[0], o.scale[1]) : undefined,
        flip: o.flip !== false ? rng.chance(0.5) : false,
      });
    }
  }
}

export function ground(t: Track, from: number, to: number, left: GroundBand[], right: GroundBand[]) {
  t.range(from, to, (s) => {
    s.left = left;
    s.right = right;
  });
}

export function rails(t: Track, from: number, to: number, side: Side, style: RailStyle) {
  for (let i = from; i < to; i++) {
    const s = t.segs[i];
    if (!s) continue;
    if (side < 0) s.railL = style;
    else s.railR = style;
    s.barrier = Math.max(s.barrier, s.hw + 0.75 + style.off - 0.3);
  }
}

export const STEEL = (o: Partial<RailStyle> = {}): RailStyle => ({ off: 0.6, h: 0.85, face: [176, 180, 186], top: [232, 236, 240], post: [110, 112, 118], postEvery: 1, ...o });
export const CONCRETE = (o: Partial<RailStyle> = {}): RailStyle => ({ off: 0.3, h: 1.0, face: [190, 186, 178], top: [226, 222, 214], post: [150, 146, 140], postEvery: 4, solid: true, ...o });
export const WOOD = (o: Partial<RailStyle> = {}): RailStyle => ({ off: 0.7, h: 0.9, face: [124, 84, 52], top: [168, 122, 80], post: [92, 62, 40], postEvery: 1, ...o });

/** automatic chevron signs on the outside of sharper curves */
export function chevrons(t: Track, L: PropDef, Rr: PropDef, minK = 1 / 520, every = 7) {
  let last = -999;
  for (let i = 0; i < t.segs.length; i++) {
    const s = t.segs[i];
    if (s.tunnel || s.bridge) continue;
    if (Math.abs(s.kappa) >= minK && i - last >= every) {
      const side: Side = s.kappa > 0 ? -1 : 1; // outside of curve
      put(t, i, side, s.kappa > 0 ? Rr : L, 0.6);
      last = i;
    }
  }
}

export function tunnel(t: Track, from: number, to: number, groundL: GroundBand[], groundR: GroundBand[]) {
  t.range(from, to, (s) => {
    s.tunnel = true;
    s.left = groundL;
    s.right = groundR;
    s.props = [];
    s.barrier = s.hw + 0.75 + 1.2;
  });
}

export function lamps(t: Track, from: number, to: number, every: number, L: PropDef, Rr: PropDef, off = 0.8, both = true, light = 0.9) {
  let side: Side = 1;
  for (let i = from; i < to; i += every) {
    if (both) {
      put(t, i, -1, L, off);
      put(t, i, 1, Rr, off);
    } else {
      put(t, i, side, side < 0 ? L : Rr, off);
      side = -side as Side;
    }
    if (light > 0) {
      for (let k = -3; k <= 3; k++) {
        const s = t.segs[i + k];
        if (s) s.lamp = Math.max(s.lamp, light * (1 - Math.abs(k) / 3.5));
      }
    }
  }
}

export function clearProps(t: Track, from: number, to: number) {
  t.range(from, to, (s) => (s.props = []));
}

export function zoneFn(t: Track, from: number, to: number, fn: (s: Segment, k: number) => void) {
  t.range(from, to, fn);
}
