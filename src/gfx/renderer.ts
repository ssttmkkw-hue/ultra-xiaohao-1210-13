// Pseudo-3D road renderer: per-scanline textured road + far-to-near sprite pass.
import { Track, Segment, SEG, Proj, RailStyle } from '../game/track';
import { Theme } from '../art/theme';
import { PF_ROAD, PF_GROUND, PF_SPARKLE, PF_EMISSIVE, Tex } from './texture';
import { makeCanvas } from './pixbuf';
import { PropDef, pickMip, fogged, FOG_LEVELS, glowImg } from '../art/props';
import { css, RGB } from './color';
import { clamp } from '../core/math';

export interface Camera {
  x: number; // lateral meters
  y: number; // absolute height
  z: number; // absolute distance (may exceed track length)
  f: number; // focal length px
  horizon: number; // screen y of horizon
  heading: number; // accumulated heading for background
  lateral: number; // lateral offset for near background layers
  drawDist: number; // segments
  headlights: number; // 0..1
}

export interface Drawable {
  z: number; // absolute (unwrapped as track z within lap)
  x: number;
  draw(r: Renderer, sx: number, sy: number, sc: number, clip: number, fog: number, seg: Segment): void;
}

const NEAR = 0.8;
const RUMBLE_W = 0.75;

export class Renderer {
  W: number;
  H: number;
  ctx: CanvasRenderingContext2D;
  roadCv: HTMLCanvasElement;
  roadCtx: CanvasRenderingContext2D;
  img: ImageData;
  buf: Uint32Array;
  rowPal = new Uint32Array(256);
  rowPal2 = new Uint32Array(256);
  vis: Segment[] = [];
  visN = 0;
  baseZ = 0;
  cam!: Camera;
  theme!: Theme;
  track!: Track;
  time = 0;
  fogColor: RGB = [0, 0, 0];
  stats = { rows: 0, sprites: 0 };
  // flash/exposure
  exposure = 0;

  constructor(ctx: CanvasRenderingContext2D, W: number, H: number) {
    this.ctx = ctx;
    this.W = W;
    this.H = H;
    this.roadCv = makeCanvas(W, H);
    this.roadCtx = this.roadCv.getContext('2d')!;
    this.img = this.roadCtx.createImageData(W, H);
    this.buf = new Uint32Array(this.img.data.buffer);
  }

  resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.roadCv.width = W;
    this.roadCv.height = H;
    this.img = this.roadCtx.createImageData(W, H);
    this.buf = new Uint32Array(this.img.data.buffer);
  }

  // ---------------- projection -----------------
  private project(p: Proj, wx: number, wy: number, wz: number) {
    const cam = this.cam;
    p.wx = wx;
    p.wy = wy;
    p.wz = wz;
    const sc = cam.f / wz;
    p.sc = sc;
    p.sx = this.W / 2 + wx * sc;
    p.sy = cam.horizon - wy * sc;
  }

  /** Project an absolute world point relative to the road (z absolute, x meters from road center, y meters above road). */
  projectWorld(zAbs: number, x: number, y: number): { sx: number; sy: number; sc: number; clip: number; fog: number; seg: Segment } | null {
    const rel = zAbs - this.baseZ;
    const n = Math.floor(rel / SEG);
    if (n < 0 || n >= this.visN) return null;
    const s = this.vis[n];
    const t = rel / SEG - n;
    const z = s.p1.wz + (s.p2.wz - s.p1.wz) * t;
    if (z < NEAR) return null;
    const wx = s.p1.wx + (s.p2.wx - s.p1.wx) * t + x;
    const wy = s.p1.wy + (s.p2.wy - s.p1.wy) * t + y;
    const sc = this.cam.f / z;
    return { sx: this.W / 2 + wx * sc, sy: this.cam.horizon - wy * sc, sc, clip: s.clip, fog: s.fogF, seg: s };
  }

  // ---------------- main -----------------
  render(track: Track, theme: Theme, cam: Camera, time: number) {
    this.track = track;
    this.theme = theme;
    this.cam = cam;
    this.time = time;
    this.fogColor = theme.fogColor;
    const ctx = this.ctx;
    const W = this.W, H = this.H;

    this.drawBackground();
    // inside a low-visibility zone (sandstorm / blizzard: seg.fog > 1) the sky and backdrop disappear into the haze
    const lf = (track.seg(cam.z + 20).fog + track.seg(cam.z + 120).fog) / 2;
    this.stormK = Math.min(1, Math.max(0, (lf - 1.2) / 4.5));
    if (this.stormK > 0) {
      ctx.fillStyle = css(this.fogColor, 0.88 * this.stormK);
      ctx.fillRect(0, 0, W, H);
    }

    const segs = track.segs;
    const nSegs = segs.length;
    const camZ = cam.z;
    const base = track.seg(camZ);
    const baseLocal = track.wrap(camZ);
    const basePct = (baseLocal - base.z) / SEG;
    this.baseZ = camZ - basePct * SEG; // absolute z of base segment start
    let dx = -base.curve * basePct;
    let x = 0;
    let maxy = H;
    this.buf.fill(0);
    const drawDist = Math.min(cam.drawDist, track.endless ? nSegs - base.i - 1 : nSegs - 1);
    this.visN = 0;
    for (let n = 0; n < drawDist; n++) {
      const seg = segs[(base.i + n) % nSegs];
      const z1 = n * SEG - basePct * SEG;
      const z2 = z1 + SEG;
      const wx1 = x - cam.x, wx2 = x + dx - cam.x;
      this.project(seg.p1, wx1, seg.y1 - cam.y, z1);
      this.project(seg.p2, wx2, seg.y2 - cam.y, z2);
      x += dx;
      dx += seg.curve;
      seg.clip = maxy;
      seg.fogF = 1 - Math.exp(-Math.max(0, z1) * this.theme.fogDensity * seg.fog);
      if (cam.drawDist < 300) {
        // reduced draw distance: fade the far end into fog so the cut is not visible
        const e = Math.min(1, Math.max(0, (n - drawDist * 0.55) / (drawDist * 0.45)));
        if (e * e > seg.fogF) seg.fogF = e * e;
      }
      this.vis[this.visN++] = seg;
      if (z2 <= NEAR) continue;
      // near-plane clip
      let p1 = seg.p1;
      if (z1 < NEAR) {
        const t = (NEAR - z1) / (z2 - z1);
        p1 = this.tmpP;
        this.project(p1, wx1 + (wx2 - wx1) * t, seg.y1 + (seg.y2 - seg.y1) * t - cam.y, NEAR);
        // keep segment-relative z for interpolation
      }
      const p2 = seg.p2;
      if (p2.sy >= maxy || p2.sy >= p1.sy - 0.0001) {
        continue;
      }
      const yTop = Math.max(0, Math.ceil(p2.sy - 0.5));
      const yBot = Math.min(maxy, Math.ceil(p1.sy - 0.5));
      if (yBot > yTop) {
        const next = segs[(seg.i + 1) % nSegs];
        this.fillRows(seg, next, p1, p2, yTop, yBot, this.baseZ + n * SEG, z1 < NEAR ? NEAR - z1 : 0);
      }
      maxy = Math.min(maxy, yTop);
    }
    this.roadCtx.putImageData(this.img, 0, 0);
    ctx.drawImage(this.roadCv, 0, 0);
  }

  stormK = 0;
  /** airborne dust over everything (call after sprites) */
  drawStormVeil() {
    if (this.stormK <= 0) return;
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, css(this.fogColor, 0.5 * this.stormK));
    g.addColorStop(0.55, css(this.fogColor, 0.34 * this.stormK));
    g.addColorStop(1, css(this.fogColor, 0.12 * this.stormK));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
  }

  private tmpP: Proj = { wx: 0, wy: 0, wz: 0, sx: 0, sy: 0, sw: 0, sc: 0 };

  // ---------------- scanline fill -----------------
  private fillRows(seg: Segment, next: Segment, p1: Proj, p2: Proj, yTop: number, yBot: number, segZAbs: number, zOff: number) {
    const th = this.theme;
    const pal = th.pal;
    const nPal = pal.n;
    const W = this.W;
    const buf = this.buf;
    const f = this.cam.f;
    const iz1 = 1 / p1.wz, iz2 = 1 / p2.wz;
    const dzs = p2.wz - p1.wz;
    const fogC = th.fogColor;
    const dens = th.fogDensity * seg.fog;
    const amb = th.ambient;
    const lampC = th.lampColor;
    const wet = th.wet;
    const wetC = th.wetColor;
    const rowPal = this.rowPal;
    const tunnel = seg.tunnel;
    const tl = th.tunnelLight;
    const time = this.time;
    const hl = this.cam.headlights;
    const camX = this.cam.x;
    const tex = th.tex;
    const road = tunnel && tex.tunnelRoad ? tex.tunnelRoad : seg.bridge && tex.bridgeRoad ? tex.bridgeRoad : tex.road;
    const iceTex = tex.ice;
    const segLen = p1.sy - p2.sy;
    // segment-local z for p1 in [0..SEG]
    for (let r = yTop; r < yBot; r++) {
      const t = (p1.sy - (r + 0.5)) / segLen;
      const iz = iz1 + (iz2 - iz1) * t;
      const z = 1 / iz;
      let s = (z - p1.wz) / dzs;
      if (s < 0) s = 0;
      else if (s > 1) s = 1;
      const sc = f * iz;
      const segFrac = (zOff + s * (SEG - zOff)) / SEG;
      const cxw = p1.wx + (p2.wx - p1.wx) * s; // road center rel camera
      const cx = W / 2 + cxw * sc;
      const hw = seg.hw + (next.hw - seg.hw) * segFrac;
      const wz = segZAbs + segFrac * SEG;
      // ---- row lighting ----
      const fogF = 1 - Math.exp(-z * dens);
      let lr = amb[0], lg = amb[1], lb = amb[2];
      const lamp = seg.lamp + (next.lamp - seg.lamp) * segFrac;
      if (lamp > 0) {
        lr += lamp * lampC[0];
        lg += lamp * lampC[1];
        lb += lamp * lampC[2];
      }
      if (tunnel) {
        const ph = (wz / (SEG * 3)) % 1;
        const pool = Math.max(0, 1 - Math.abs(ph - 0.5) * 3.2);
        lr = tl[0] * (0.35 + 0.65 * pool);
        lg = tl[1] * (0.35 + 0.65 * pool);
        lb = tl[2] * (0.35 + 0.65 * pool);
      }
      const alt = (Math.floor(wz / (SEG * 2)) & 1) === 1;
      const reflF = wet > 0 ? wet * Math.min(1, Math.pow(Math.max(0, z - 4) / 140, 0.6)) : 0;
      const spk = 0.5 + 0.5 * Math.sin(time * 4 + wz * 0.37);
      for (let i = 0; i < nPal; i++) {
        const fl = pal.f[i];
        let cr = pal.r[i], cg = pal.g[i], cb = pal.b[i];
        if (!(fl & PF_EMISSIVE)) {
          cr *= lr;
          cg *= lg;
          cb *= lb;
        }
        if (alt) {
          if (fl & PF_ROAD) {
            cr *= 0.955;
            cg *= 0.955;
            cb *= 0.955;
          } else if (fl & PF_GROUND) {
            cr *= 0.9;
            cg *= 0.9;
            cb *= 0.9;
          }
        }
        if (fl & PF_ROAD && reflF > 0) {
          cr += (wetC[0] - cr) * reflF;
          cg += (wetC[1] - cg) * reflF;
          cb += (wetC[2] - cb) * reflF;
        }
        if (fl & PF_SPARKLE) {
          const k = spk * 0.6;
          cr += (255 - cr) * k;
          cg += (255 - cg) * k;
          cb += (255 - cb) * k;
        }
        cr += (fogC[0] - cr) * fogF;
        cg += (fogC[1] - cg) * fogF;
        cb += (fogC[2] - cb) * fogF;
        rowPal[i] = (255 << 24) | ((cb > 255 ? 255 : cb) << 16) | ((cg > 255 ? 255 : cg) << 8) | (cr > 255 ? 255 : cr);
      }
      const rowOff = r * W;
      const ipx = 1 / sc;
      // --- ground bands ---
      let edge = cx - (hw + RUMBLE_W) * sc;
      for (let k = 0; k < seg.left.length; k++) {
        const b = seg.left[k];
        const x0 = b.w === Infinity ? -1 : edge - b.w * sc;
        this.span(rowOff, x0, edge, tex[b.tex], wz, cx, sc, ipx, rowPal);
        edge = x0;
        if (edge < 0) break;
      }
      edge = cx + (hw + RUMBLE_W) * sc;
      for (let k = 0; k < seg.right.length; k++) {
        const b = seg.right[k];
        const x1 = b.w === Infinity ? W + 1 : edge + b.w * sc;
        this.span(rowOff, edge, x1, tex[b.tex], wz, cx, sc, ipx, rowPal);
        edge = x1;
        if (edge > W) break;
      }
      // --- rumble ---
      const rTex = (Math.floor(wz / 3) & 1) === 0 ? tex.rumbleA : tex.rumbleB;
      this.span(rowOff, cx - (hw + RUMBLE_W) * sc, cx - hw * sc, rTex, wz, cx, sc, ipx, rowPal);
      this.span(rowOff, cx + hw * sc, cx + (hw + RUMBLE_W) * sc, rTex, wz, cx, sc, ipx, rowPal);
      // --- road ---
      this.span(rowOff, cx - hw * sc, cx + hw * sc, seg.ice > 0 && iceTex ? iceTex : road, wz, cx, sc, ipx, rowPal);
      // --- headlight pool (night / tunnel) ---
      if (hl > 0 && z < 46 && z > 2.5) {
        const fall = 1 - z / 46;
        const k = hl * Math.min(1, (z - 2.5) / 5) * fall * Math.sqrt(fall);
        if (k > 0.02) {
          const p2 = this.rowPal2;
          const boost = 1 + 1.4 * k;
          for (let i = 0; i < nPal; i++) {
            const c = rowPal[i];
            const cr = Math.min(255, (c & 255) * boost + 18 * k), cg = Math.min(255, ((c >>> 8) & 255) * boost + 16 * k), cb = Math.min(255, ((c >>> 16) & 255) * boost + 10 * k);
            p2[i] = (255 << 24) | (cb << 16) | (cg << 8) | cr;
          }
          const spread = 1.3 + z * 0.07;
          const hx = cx + this.headX * sc;
          const a = hx - spread * sc, b = hx + spread * sc;
          // remap existing pixels in span via lookup on index -> we re-run span with lit palette
          this.span(rowOff, Math.max(a, cx - hw * sc), Math.min(b, cx + hw * sc), seg.ice > 0 && iceTex ? iceTex : road, wz, cx, sc, ipx, p2);
        }
      }
      // --- lane lines ---
      const lineW = 0.16 * sc;
      if (lineW > 0.18) {
        const lt = lineW >= 0.8 ? tex.line : lineW >= 0.45 ? tex.line2 : tex.line3;
        const lw = Math.max(1, lineW);
        const eo = hw - 0.35;
        this.span(rowOff, cx - eo * sc - lw / 2, cx - eo * sc + lw / 2, lt, wz, cx, sc, ipx, rowPal);
        this.span(rowOff, cx + eo * sc - lw / 2, cx + eo * sc + lw / 2, lt, wz, cx, sc, ipx, rowPal);
        if (seg.lanes > 1 && wz % 12 < 5) {
          const lane = (2 * hw) / seg.lanes;
          for (let k = 1; k < seg.lanes; k++) {
            const lx = cx + (-hw + k * lane) * sc;
            this.span(rowOff, lx - lw / 2, lx + lw / 2, lt, wz, cx, sc, ipx, rowPal);
          }
        }
      }
    }
  }
  headX = 0;

  private span(rowOff: number, xa: number, xb: number, tex: Tex | undefined, wz: number, cx: number, sc: number, ipx: number, pal: Uint32Array) {
    if (!tex) return;
    let x0 = Math.round(xa), x1 = Math.round(xb);
    if (x0 < 0) x0 = 0;
    if (x1 > this.W) x1 = this.W;
    if (x1 <= x0) return;
    // mip select
    const tpp = tex.dens * ipx;
    let lvl = 0;
    if (tpp > 1.2) {
      lvl = Math.min(tex.mips.length - 1, Math.floor(Math.log2(tpp / 1.2)) + 1);
    }
    const m = tex.mips[lvl];
    const k = 1 / (1 << lvl);
    const du = tex.dens * k;
    const mw = m.w, mask = mw - 1;
    const vrow = (Math.floor(wz * tex.densZ * k) & (m.h - 1)) * mw;
    const d = m.d;
    const buf = this.buf;
    let u = ((x0 + 0.5 - cx) * ipx + 4096) * du;
    const step = ipx * du;
    for (let px = x0; px < x1; px++) {
      buf[rowOff + px] = pal[d[vrow + ((u | 0) & mask)]];
      u += step;
    }
  }

  // ---------------- background -----------------
  drawBackground() {
    const ctx = this.ctx;
    const th = this.theme;
    const W = this.W, H = this.H;
    const hor = this.cam.horizon;
    // sky strip: maps strip so that horizonFrac lands at horizon
    const sky = th.sky;
    const sh = sky.height;
    const top = Math.round(hor - th.skyHorizonFrac * sh);
    if (top > 0) ctx.drawImage(sky, 0, 0, 1, 1, 0, 0, W, top + 1);
    for (let x = 0; x < W; x += sky.width) ctx.drawImage(sky, x, top);
    if (top + sh < H) ctx.drawImage(sky, 0, sh - 1, 1, 1, 0, top + sh - 1, W, H - top - sh + 2);
    const heading = this.cam.heading;
    const f = this.cam.f;
    if (th.sun) {
      const s = th.sun;
      const sx = W / 2 + s.x - heading * f * s.parallax;
      const wrapW = 2 * Math.PI * f * s.parallax;
      let px = ((sx % wrapW) + wrapW) % wrapW;
      if (px > wrapW / 2) px -= wrapW;
      ctx.drawImage(s.img, Math.round(px - s.img.width / 2), Math.round(hor + s.y - s.img.height / 2));
    }
    for (const L of th.layers) {
      const img = L.img;
      const iw = img.width;
      let ox = heading * f * L.parallax + (L.drift ?? 0) * this.time;
      ox = ((ox % iw) + iw) % iw;
      const y = Math.round(hor + L.y - img.height);
      if (L.additive) ctx.globalCompositeOperation = 'lighter';
      for (let x = -ox; x < W; x += iw) ctx.drawImage(img, Math.round(x), y);
      if (L.additive) ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ---------------- sprites pass -----------------
  /** Draw props, tunnel walls and drawables (in seg.cars) far to near. */
  drawSprites() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    for (let n = this.visN - 1; n >= 0; n--) {
      const seg = this.vis[n];
      if (seg.p2.wz <= NEAR) continue;
      if (seg.tunnel) this.drawTunnelSeg(seg, n, this.vis[0].tunnel);
      else if (n + 1 < this.visN && this.vis[n + 1].tunnel && seg.p2.wz > NEAR) this.drawPortal(this.vis[n + 1]);
      if (seg.railL) this.drawRail(seg, -1, seg.railL, n);
      if (seg.railR) this.drawRail(seg, 1, seg.railR, n);
      if (seg.p1.wz > NEAR) {
        for (let k = 0; k < seg.props.length; k++) this.drawProp(seg, seg.props[k]);
      }
      if (seg.cars.length) {
        seg.cars.sort((a: Drawable, b: Drawable) => b.z - a.z);
        for (const c of seg.cars as Drawable[]) {
          const rel = c.z - this.baseZ - n * SEG;
          const t = clamp(rel / SEG, 0, 1);
          const z = seg.p1.wz + (seg.p2.wz - seg.p1.wz) * t;
          if (z < NEAR) continue;
          const sc = this.cam.f / z;
          const wx = seg.p1.wx + (seg.p2.wx - seg.p1.wx) * t + c.x;
          const wy = seg.p1.wy + (seg.p2.wy - seg.p1.wy) * t;
          c.draw(this, this.W / 2 + wx * sc, this.cam.horizon - wy * sc, sc, seg.clip, seg.fogF, seg);
        }
      }
    }
  }

  drawProp(seg: Segment, p: { def: PropDef; x: number; flip?: boolean; dz?: number; scale?: number }) {
    const d = p.def;
    let z = seg.p1.wz, wx = seg.p1.wx, wy = seg.p1.wy;
    if (p.dz) {
      const t = p.dz / SEG;
      z += (seg.p2.wz - seg.p1.wz) * t;
      wx += (seg.p2.wx - seg.p1.wx) * t;
      wy += (seg.p2.wy - seg.p1.wy) * t;
    }
    if (z < NEAR) return;
    const sc = this.cam.f / z;
    const ps = p.scale ?? 1;
    const w = d.w * sc * ps;
    if (w < 0.6) return;
    const h = d.h * sc * ps;
    const sx = this.W / 2 + (wx + p.x) * sc;
    let sy = this.cam.horizon - wy * sc;
    if (d.sink) sy += h * d.sink;
    if (sx + w / 2 < 0 || sx - w / 2 > this.W) return;
    const fogL = Math.round(seg.fogF * FOG_LEVELS);
    if (fogL >= FOG_LEVELS) return;
    this.stats.sprites++;
    if (d.shadow && !this.theme.night && !seg.tunnel) {
      const shw = d.shadow * sc * ps;
      ctx2Shadow(this.ctx, sx, sy, shw, Math.max(1, shw * 0.18), seg.clip);
    }
    const img = fogged(d.fogCache, pickMip(d.mips, w), fogL, this.fogColor);
    this.blit(img, sx - w / 2, sy - h, w, h, seg.clip, p.flip);
    if (d.glows && (this.theme.night || seg.tunnel)) {
      const ctx = this.ctx;
      ctx.globalCompositeOperation = 'lighter';
      for (const g of d.glows) {
        const gx = sx + (p.flip ? -g.x : g.x) * sc * ps;
        const gy = sy - g.y * sc * ps;
        const r = Math.max(2, g.r * sc * ps);
        if (gy > seg.clip) continue;
        const gi = g.img ?? (g.img = glowImg(g.color, 64));
        ctx.globalAlpha = 1 - seg.fogF * 0.7;
        ctx.drawImage(gi, gx - r, gy - r, r * 2, r * 2);
        if (g.reflect && this.theme.wet > 0) {
          const ry = sy + (sy - gy) * 0.15;
          const rh = Math.min(this.H - ry, (sy - gy) * 1.6 + r);
          ctx.globalAlpha = 0.35 * this.theme.wet * (1 - seg.fogF);
          ctx.drawImage(gi, gx - r * 0.6, ry, r * 1.2, rh);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /** draw image with bottom clipping at clipY */
  blit(img: HTMLCanvasElement, x: number, y: number, w: number, h: number, clipY: number, flip = false) {
    const ctx = this.ctx;
    if (y >= clipY) return;
    let sh = img.height;
    let dh = h;
    if (y + h > clipY) {
      dh = clipY - y;
      sh = Math.max(1, Math.round((img.height * dh) / h));
    }
    const rx = Math.round(x), ry = Math.round(y), rw = Math.max(1, Math.round(x + w) - rx), rh = Math.max(1, Math.round(y + dh) - ry);
    if (flip) {
      ctx.save();
      ctx.translate(rx + rw, ry);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, img.width, sh, 0, 0, rw, rh);
      ctx.restore();
    } else ctx.drawImage(img, 0, 0, img.width, sh, rx, ry, rw, rh);
  }

  private drawRail(seg: Segment, side: number, st: RailStyle, n: number) {
    let p1 = seg.p1;
    const p2 = seg.p2;
    if (p2.sy >= seg.clip + 40) return;
    if (p1.wz < NEAR) {
      const t = (NEAR - p1.wz) / (p2.wz - p1.wz);
      p1 = this.tmpP;
      this.project(p1, seg.p1.wx + (p2.wx - seg.p1.wx) * t, seg.p1.wy + (p2.wy - seg.p1.wy) * t, NEAR);
    }
    const ctx = this.ctx;
    const off = seg.hw + RUMBLE_W + st.off;
    const x1 = p1.sx + side * off * p1.sc, x2 = p2.sx + side * off * p2.sc;
    if ((x1 < -50 && x2 < -50) || (x1 > this.W + 50 && x2 > this.W + 50)) return;
    const fog = seg.fogF;
    const lk = seg.tunnel ? 0.5 : this.theme.night ? 0.55 + seg.lamp * 0.6 : 1;
    const h1 = st.h * p1.sc, h2 = st.h * p2.sc;
    const clip = seg.clip;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1, -1, this.W + 2, Math.min(this.H, clip) + 1);
    ctx.clip();
    const lo = st.solid ? 0 : 0.35;
    // face
    this.wallPoly([x1, x2, x2, x1], [p1.sy - h1 * lo, p2.sy - h2 * lo, p2.sy - h2 * 0.82, p1.sy - h1 * 0.82], this.shade(st.face, lk * (side < 0 ? 0.92 : 0.8), fog));
    this.wallPoly([x1, x2, x2, x1], [p1.sy - h1 * 0.82, p2.sy - h2 * 0.82, p2.sy - h2, p1.sy - h1], this.shade(st.top, lk, fog));
    if (st.postEvery > 0 && (seg.i % st.postEvery) === 0 && p1 === seg.p1) {
      const pw = Math.max(1, 0.14 * p1.sc);
      ctx.fillStyle = this.shade(st.post, lk, fog);
      ctx.fillRect(x1 - pw / 2, p1.sy - h1, pw, h1);
    }
    ctx.restore();
  }

  // ---------------- tunnel -----------------
  private wallPoly(xs: number[], ys: number[], color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.closePath();
    ctx.fill();
  }

  private shade(c: RGB, light: number, fog: number): string {
    const fc = this.fogColor;
    return css([
      c[0] * light + (fc[0] - c[0] * light) * fog,
      c[1] * light + (fc[1] - c[1] * light) * fog,
      c[2] * light + (fc[2] - c[2] * light) * fog,
    ]);
  }

  private drawTunnelSeg(seg: Segment, n: number, inside: boolean) {
    if (seg.p2.sy >= seg.clip && !inside) return;
    const th = this.theme.tunnel;
    let p1 = seg.p1;
    const p2 = seg.p2;
    if (p1.wz < NEAR) {
      // clip to near plane
      const t = (NEAR - p1.wz) / (p2.wz - p1.wz);
      p1 = this.tmpP;
      this.project(p1, seg.p1.wx + (p2.wx - seg.p1.wx) * t, seg.p1.wy + (p2.wy - seg.p1.wy) * t, NEAR);
    }
    const WALL = seg.hw + RUMBLE_W + 1.6;
    const HT = 6.5;
    const xl1 = p1.sx - WALL * p1.sc, xl2 = p2.sx - WALL * p2.sc;
    const xr1 = p1.sx + WALL * p1.sc, xr2 = p2.sx + WALL * p2.sc;
    const b1 = p1.sy, b2 = p2.sy;
    const t1 = p1.sy - HT * p1.sc, t2 = p2.sy - HT * p2.sc;
    const fog = seg.fogF;
    const zAbs = this.baseZ + n * SEG;
    const ph = Math.floor(zAbs / SEG) % 3;
    const si = Math.floor(zAbs / SEG);
    const hsh = ((si * 2654435761) >>> 0) / 4294967296;
    const lightK = (ph === 1 ? 1.0 : 0.74) * (1 + ((th.mottle ?? 0.05) * (hsh - 0.5) * 2));
    const wallC = this.shade(ph === 1 ? th.wall : th.wall2, lightK, fog);
    const ctx0 = this.ctx;
    ctx0.save();
    ctx0.beginPath();
    ctx0.rect(-1, -1, this.W + 2, Math.min(this.H, seg.clip) + 1);
    ctx0.clip();
    if (inside) {
      // walls extend outward to screen edges (only valid while the camera is inside)
      this.wallPoly([xl1, xl2, xl2, xl1, -4000, -4000], [b1, b2, t2, t1, t1 - 4000, b1], wallC);
      this.wallPoly([xr1, xr2, xr2, xr1, 4000 + this.W, 4000 + this.W], [b1, b2, t2, t1, t1 - 4000, b1], wallC);
      this.wallPoly([xl1 - 4000, xr1 + 4000, xr2, xl2], [t1 - 4000, t1 - 4000, t2, t2], this.shade(th.ceil, lightK * 0.8, fog));
    } else {
      this.wallPoly([xl1, xl2, xl2, xl1], [b1, b2, t2, t1], wallC);
      this.wallPoly([xr1, xr2, xr2, xr1], [b1, b2, t2, t1], wallC);
    }
    this.wallPoly([xl1, xl2, xr2, xr1], [t1, t2, t2, t1], this.shade(th.ceil, lightK * 0.9, fog));
    // lower wall band + accent stripe (gives the walls structure and a speed cue)
    const w1 = p1.sy - 1.7 * p1.sc, w2 = p2.sy - 1.7 * p2.sc;
    const bandC = this.shade(th.wall2, lightK * 0.62, fog);
    this.wallPoly([xl1, xl2, xl2, xl1], [b1, b2, w2, w1], bandC);
    this.wallPoly([xr1, xr2, xr2, xr1], [b1, b2, w2, w1], bandC);
    if (th.stripe && p2.sc > 0.8) {
      const s1 = p1.sy - 2.0 * p1.sc, s2 = p2.sy - 2.0 * p2.sc;
      const stC = this.shade(th.stripe, ph === 1 ? 1 : 0.8, fog);
      this.wallPoly([xl1, xl2, xl2, xl1], [w1, w2, s2, s1], stC);
      this.wallPoly([xr1, xr2, xr2, xr1], [w1, w2, s2, s1], stC);
    }
    // structural rib between wall panels
    if (ph === 0 && p2.sc > 0.5) {
      const rw = Math.max(1, 0.35 * p1.sc);
      const ribC = this.shade(th.ceil, 0.7, fog);
      ctx0.fillStyle = ribC;
      ctx0.fillRect(xl1 - rw, t1, rw, b1 - t1);
      ctx0.fillRect(xr1, t1, rw, b1 - t1);
      ctx0.fillRect(xl1, t1, xr1 - xl1, Math.max(1, 0.3 * p1.sc));
    }
    // lane-side kerb strip
    const k1 = p1.sy - 0.5 * p1.sc, k2 = p2.sy - 0.5 * p2.sc;
    this.wallPoly([xl1, xl2, xl2, xl1], [b1, b2, k2, k1], this.shade(th.wall2, 0.55, fog));
    this.wallPoly([xr1, xr2, xr2, xr1], [b1, b2, k2, k1], this.shade(th.wall2, 0.55, fog));
    // light fixtures every 3 segments
    if (ph === 1) {
      const ctx = this.ctx;
      const lc = th.lamp;
      const a = 1 - fog * 0.8;
      ctx.fillStyle = css(lc, a);
      const lw1 = 0.5 * p1.sc, lw2 = 0.5 * p2.sc;
      // ceiling strip lights on both sides
      for (const off of [-0.55, 0.55]) {
        const ax = p1.sx + off * WALL * p1.sc, bx = p2.sx + off * WALL * p2.sc;
        const ya = t1 + 0.0 * p1.sc, yb = t2;
        ctx.beginPath();
        ctx.moveTo(ax - lw1, ya);
        ctx.lineTo(ax + lw1, ya);
        ctx.lineTo(bx + lw2, yb);
        ctx.lineTo(bx - lw2, yb);
        ctx.closePath();
        ctx.fill();
      }
      // glow on walls
      ctx.globalCompositeOperation = 'lighter';
      const gi = glowImg(lc, 64);
      ctx.globalAlpha = 0.45 * a;
      for (const off of [-0.55, 0.55]) {
        const gx = (p1.sx + p2.sx) / 2 + off * WALL * (p1.sc + p2.sc) / 2;
        const gy = (t1 + t2) / 2;
        const r = 2.4 * (p1.sc + p2.sc) / 2;
        ctx.drawImage(gi, gx - r, gy - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx0.restore();
  }

  private drawPortal(seg: Segment) {
    // seg is the first tunnel segment; draw facade at its p1
    const p = seg.p1;
    if (p.wz < NEAR) return;
    const th = this.theme.tunnel;
    const WALL = seg.hw + RUMBLE_W + 1.6;
    const HT = 6.5;
    const ctx = this.ctx;
    const xl = p.sx - WALL * p.sc, xr = p.sx + WALL * p.sc;
    const top = p.sy - HT * p.sc;
    const mt = p.sy - 26 * p.sc;
    if (p.sy < 0 || mt > seg.clip) return;
    const pat = ctx.createPattern(th.portal, 'repeat')!;
    const s = p.sc / 8; // portal texture: 8 px per meter
    pat.setTransform(new DOMMatrix([s, 0, 0, s, p.sx, p.sy]));
    ctx.save();
    ctx.beginPath();
    ctx.rect(-10, 0, this.W + 20, Math.min(seg.clip, this.H) + 0);
    ctx.clip();
    ctx.beginPath();
    // jagged mountain top
    const span = 120;
    ctx.moveTo(p.sx - span * p.sc, p.sy);
    for (let i = -12; i <= 12; i++) {
      const xx = (i / 12) * span;
      const hh = 22 + 10 * Math.sin(i * 1.7 + seg.i) + 6 * Math.cos(i * 3.1) - Math.abs(i) * 1.1;
      ctx.lineTo(p.sx + xx * p.sc, p.sy - Math.max(8, hh) * p.sc);
    }
    ctx.lineTo(p.sx + span * p.sc, p.sy);
    ctx.closePath();
    // arch hole
    ctx.moveTo(xl, p.sy);
    ctx.lineTo(xl, top + 1.2 * p.sc);
    ctx.quadraticCurveTo(xl, top - 0.6 * p.sc, xl + 1.8 * p.sc, top - 0.6 * p.sc);
    ctx.lineTo(xr - 1.8 * p.sc, top - 0.6 * p.sc);
    ctx.quadraticCurveTo(xr, top - 0.6 * p.sc, xr, top + 1.2 * p.sc);
    ctx.lineTo(xr, p.sy);
    ctx.closePath();
    ctx.fillStyle = pat;
    ctx.fill('evenodd');
    // fog over facade
    if (seg.fogF > 0.01) {
      ctx.fillStyle = css(this.fogColor, seg.fogF);
      ctx.fill('evenodd');
    }
    // dark inner rim
    ctx.strokeStyle = css(th.portalTint, 1 - seg.fogF);
    ctx.lineWidth = Math.max(1, 0.5 * p.sc);
    ctx.beginPath();
    ctx.moveTo(xl, p.sy);
    ctx.lineTo(xl, top + 1.2 * p.sc);
    ctx.quadraticCurveTo(xl, top - 0.6 * p.sc, xl + 1.8 * p.sc, top - 0.6 * p.sc);
    ctx.lineTo(xr - 1.8 * p.sc, top - 0.6 * p.sc);
    ctx.quadraticCurveTo(xr, top - 0.6 * p.sc, xr, top + 1.2 * p.sc);
    ctx.lineTo(xr, p.sy);
    ctx.stroke();
    ctx.restore();
  }
}

function ctx2Shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, clip: number) {
  if (y > clip) return;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.fill();
}
