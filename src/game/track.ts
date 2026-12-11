// Track data: a list of short road segments with curvature, elevation and decoration.
import { easeIn, easeInOut, Rng } from '../core/math';
import type { PropDef } from '../art/props';

export const SEG = 5; // meters per segment

export type GroundKind = string; // texture id in the theme

export interface GroundBand {
  tex: GroundKind;
  w: number; // meters (Infinity for the last band)
}

export interface PropInst {
  def: PropDef;
  x: number; // meters from road center (negative = left), sprite center
  flip?: boolean;
  /** world z offset inside segment (0..SEG) */
  dz?: number;
  scale?: number;
}

export interface Segment {
  i: number;
  z: number; // world z of segment start
  curve: number; // lateral offset increment per segment (meters) = kappa * SEG^2
  kappa: number; // curvature 1/m (positive = right turn)
  y1: number;
  y2: number;
  hw: number; // half width of road (meters)
  lanes: number;
  tunnel: boolean;
  bridge: boolean;
  ice: number; // 0..1 low grip
  fog: number; // fog density multiplier
  lamp: number; // lamp light level on road 0..1 (night)
  left: GroundBand[];
  right: GroundBand[];
  props: PropInst[];
  railL?: RailStyle;
  railR?: RailStyle;
  barrier: number; // 0 none, otherwise lateral meters where a guard rail stops cars (abs)
  sign?: string; // overhead/arrow hint
  checkpoint?: boolean;
  zone: number; // index in track zones (for theme variations)
  // render cache
  p1: Proj;
  p2: Proj;
  clip: number;
  looped: boolean;
  fogF: number;
  cars: any[];
}

export interface RailStyle {
  off: number; // meters outside rumble edge
  h: number; // height meters
  face: [number, number, number];
  top: [number, number, number];
  post: [number, number, number];
  postEvery: number; // segments between posts (0 none)
  solid?: boolean; // concrete wall (no gap below)
}

export interface Proj {
  wx: number; // world x (road center relative to camera)
  wy: number;
  wz: number; // camera-relative depth
  sx: number;
  sy: number;
  sw: number; // half width px
  sc: number; // scale px per meter
}

const newProj = (): Proj => ({ wx: 0, wy: 0, wz: 0, sx: 0, sy: 0, sw: 0, sc: 0 });

export interface TrackZone {
  from: number;
  to: number;
  left: GroundBand[];
  right: GroundBand[];
}

export class Track {
  segs: Segment[] = [];
  length = 0;
  name = '';
  laps = 3;
  endless = false;
  private cur = { hw: 7, lanes: 4, left: [] as GroundBand[], right: [] as GroundBand[], fog: 1, ice: 0 };
  rng: Rng;
  /** heading per segment (radians), for minimap */
  map: { x: number; y: number }[] = [];

  constructor(seed = 1) {
    this.rng = new Rng(seed);
  }

  lastY() {
    return this.segs.length ? this.segs[this.segs.length - 1].y2 : 0;
  }

  setWidth(hw: number, lanes: number) {
    this.cur.hw = hw;
    this.cur.lanes = lanes;
  }
  setGround(left: GroundBand[], right: GroundBand[]) {
    this.cur.left = left;
    this.cur.right = right;
  }

  addSeg(kappa: number, y: number) {
    const i = this.segs.length;
    const s: Segment = {
      i,
      z: i * SEG,
      kappa,
      curve: kappa * SEG * SEG,
      y1: this.lastY(),
      y2: y,
      hw: this.cur.hw,
      lanes: this.cur.lanes,
      tunnel: false,
      bridge: false,
      ice: this.cur.ice,
      fog: this.cur.fog,
      lamp: 0,
      left: this.cur.left,
      right: this.cur.right,
      props: [],
      barrier: 0,
      zone: 0,
      p1: newProj(),
      p2: newProj(),
      clip: 0,
      looped: false,
      fogF: 0,
      cars: [],
    };
    this.segs.push(s);
    return s;
  }

  /** Add a road section: enter/hold/leave in segments, curvature kappa (1/m), height delta in meters */
  road(enter: number, hold: number, leave: number, kappa = 0, dy = 0) {
    const sy = this.lastY();
    const ey = sy + dy;
    const total = enter + hold + leave;
    let n = 0;
    for (let k = 0; k < enter; k++, n++) this.addSeg(easeIn(0, kappa, k / enter), easeInOut(sy, ey, n / total));
    for (let k = 0; k < hold; k++, n++) this.addSeg(kappa, easeInOut(sy, ey, n / total));
    for (let k = 0; k < leave; k++, n++) this.addSeg(easeInOut(kappa, 0, k / leave), easeInOut(sy, ey, n / total));
  }
  straight(n: number, dy = 0) {
    this.road(Math.min(10, n >> 2), n - 2 * Math.min(10, n >> 2), Math.min(10, n >> 2), 0, dy);
  }
  /** curve by radius in meters (positive = right) */
  curve(n: number, radius: number, dy = 0) {
    const e = Math.max(4, Math.floor(n * 0.25));
    this.road(e, n - 2 * e, e, 1 / radius, dy);
  }
  /** S bend */
  sbend(n: number, radius: number, dy = 0) {
    const half = n >> 1;
    this.curve(half, radius, dy / 2);
    this.curve(n - half, -radius, dy / 2);
  }

  /** Close the loop: ease elevation back to 0 */
  finish() {
    const last = this.lastY();
    if (Math.abs(last) > 0.5) this.road(20, 40, 20, 0, -last);
    this.length = this.segs.length * SEG;
    this.buildMap();
  }

  range(from: number, to: number, fn: (s: Segment, k: number) => void) {
    for (let i = Math.max(0, from); i < Math.min(this.segs.length, to); i++) fn(this.segs[i], i - from);
  }

  seg(z: number): Segment {
    const n = this.segs.length;
    let i = Math.floor(z / SEG) % n;
    if (i < 0) i += n;
    return this.segs[i];
  }
  wrap(z: number) {
    if (this.endless) return z;
    const L = this.length;
    return ((z % L) + L) % L;
  }

  /** elevation at z (meters) */
  heightAt(z: number) {
    const s = this.seg(z);
    const t = (this.wrap(z) - s.z) / SEG;
    return s.y1 + (s.y2 - s.y1) * t;
  }

  buildMap() {
    let h = 0, x = 0, y = 0;
    const pts: { x: number; y: number }[] = [];
    // tracks are not laid out as exact geometric loops: bend the heading so it closes one full turn
    let total = 0;
    for (const s of this.segs) total += s.kappa * SEG;
    const turn = (total >= 0 ? 1 : -1) * Math.PI * 2;
    const fix = (turn - total) / Math.max(1, this.segs.length);
    for (const s of this.segs) {
      pts.push({ x, y });
      h += s.kappa * SEG + fix;
      x += Math.sin(h) * SEG;
      y -= Math.cos(h) * SEG;
    }
    // distribute closing error
    const n = pts.length;
    const ex = x, ey = y;
    for (let i = 0; i < n; i++) {
      pts[i].x -= (ex * i) / n;
      pts[i].y -= (ey * i) / n;
    }
    this.map = pts;
  }
}
