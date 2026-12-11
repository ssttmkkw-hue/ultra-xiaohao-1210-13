// In-race HUD: position, lap, timers, speedometer/tach, nitro, minimap, messages, countdown.
import { Race } from '../game/race';
import { drawText, fmtTime, textWidth, ordinal } from './text';
import { clamp } from '../core/math';
import { Input } from '../core/input';

export function slantPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, slant = 8, fill = 'rgba(8,10,24,0.55)', edge: string | null = 'rgba(255,255,255,0.18)') {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x + slant, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - slant, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + slant + 0.5, y + 0.5);
    ctx.lineTo(x + w - 0.5, y + 0.5);
    ctx.stroke();
  }
}

const OUT = '#0a0c18';

export function drawHUD(ctx: CanvasRenderingContext2D, race: Race, W: number, H: number, input: Input, showTouch: boolean) {
  const P = race.player;
  const mode = race.cfg.mode;
  const pad = 8;
  // ---------- top-left: position / lap ----------
  if (mode !== 'tt' && mode !== 'endless') {
    slantPanel(ctx, pad - 8, pad, 112, 40, 10);
    drawText(ctx, 'POS', pad + 6, pad + 5, { color: '#9fb4ff', shadow: OUT });
    const pos = String(P.place);
    drawText(ctx, pos, pad + 6, pad + 14, { color: 'grad:#ffffff,#ffe27a,#ff9a3c', scale: 3, shadow: OUT, italic: true });
    drawText(ctx, '/' + race.cars.length, pad + 10 + textWidth(pos, 3), pad + 22, { color: '#d8e0ff', scale: 2, shadow: OUT });
    const lap = clamp(race.lapOf(P) + 1, 1, race.cfg.laps);
    drawText(ctx, 'LAP', pad + 62, pad + 5, { color: '#9fb4ff', shadow: OUT });
    drawText(ctx, `${lap}/${race.cfg.laps}`, pad + 62, pad + 16, { color: '#ffffff', scale: 2, shadow: OUT });
  } else if (mode === 'tt') {
    slantPanel(ctx, pad - 8, pad, 100, 40, 10);
    drawText(ctx, 'TIME TRIAL', pad + 6, pad + 5, { color: '#9fb4ff', shadow: OUT });
    const lap = Math.max(1, race.lapOf(P) + 1);
    drawText(ctx, `LAP ${Math.min(lap, race.cfg.laps)}/${race.cfg.laps}`, pad + 6, pad + 18, { color: '#ffffff', scale: 2, shadow: OUT });
  } else {
    slantPanel(ctx, pad - 8, pad, 132, 40, 10);
    drawText(ctx, 'SCORE', pad + 6, pad + 5, { color: '#9fb4ff', shadow: OUT });
    drawText(ctx, String(race.stats.score).padStart(7, '0'), pad + 6, pad + 16, { color: 'grad:#ffffff,#ffe27a,#ff9a3c', scale: 2, shadow: OUT });
    if (race.stats.combo > 1) drawText(ctx, 'X' + (1 + Math.min(9, race.stats.combo - 1) * 0.25).toFixed(2), pad + 96, pad + 5, { color: '#ffb43c', shadow: OUT });
  }
  // ---------- top-right: times ----------
  {
    const x = W - pad;
    slantPanel(ctx, W - 128, pad, 136, mode === 'endless' ? 30 : 46, 10);
    if (mode === 'endless') {
      drawText(ctx, 'DIST', x - 120, pad + 5, { color: '#9fb4ff', shadow: OUT });
      drawText(ctx, (Math.max(0, P.dist - 45) / 1000).toFixed(2) + ' KM', x, pad + 14, { color: '#ffffff', scale: 2, align: 'right', shadow: OUT });
    } else {
      drawText(ctx, 'TIME', x - 120, pad + 5, { color: '#9fb4ff', shadow: OUT });
      const tt = mode === 'tt';
      const tNow = tt ? (race.ttStart >= 0 ? (P.finished ? P.finishTime : race.time - race.ttStart) : 0) : race.time;
      drawText(ctx, fmtTime(tNow, 2), x, pad + 5, { color: '#ffffff', scale: 2, align: 'right', shadow: OUT });
      const lapT = race.started && !(tt && race.ttStart < 0) ? race.time - P.lapStart : 0;
      drawText(ctx, 'LAP ' + fmtTime(lapT, 2), x, pad + 23, { color: '#d8e0ff', align: 'right', shadow: OUT });
      const best = Math.min(race.bestLap, tt && race.cfg.ghost ? race.cfg.ghost.lap : Infinity);
      drawText(ctx, 'BEST ' + fmtTime(best, 2), x, pad + 33, { color: '#ffd76a', align: 'right', shadow: OUT });
      if (tt) {
        const dl = race.ghostDelta();
        if (dl !== null) {
          slantPanel(ctx, W - 118, pad + 50, 126, 20, 8, 'rgba(8,10,24,0.62)');
          drawText(ctx, (dl < 0 ? '-' : '+') + Math.abs(dl).toFixed(2), x, pad + 54, { color: dl < 0 ? '#7dff6a' : '#ff6a5a', scale: 2, align: 'right', shadow: OUT });
          drawText(ctx, 'GHOST', W - 108, pad + 58, { color: '#9fb4ff', shadow: OUT });
        } else if (race.ttStart < 0) {
          drawText(ctx, 'ROLLING START', x, pad + 54, { color: '#9fb4ff', align: 'right', shadow: OUT });
        }
      }
    }
  }
  // ---------- messages ----------
  let my = 58;
  for (const m of race.msgs) {
    const a = m.t < 0.15 ? m.t / 0.15 : m.t > 1.7 ? 1 - (m.t - 1.7) / 0.5 : 1;
    if (a <= 0) continue;
    ctx.globalAlpha = clamp(a, 0, 1);
    const sc = m.big ? 3 : 2;
    const pop = m.t < 0.15 ? 1 + (1 - m.t / 0.15) * 0.4 : 1;
    const s = Math.max(1, Math.round(sc * pop));
    drawText(ctx, m.text, W / 2, my, { color: m.color, scale: s, align: 'center', outline: OUT, italic: true });
    my += 7 * s + 3;
    if (m.sub) {
      drawText(ctx, m.sub, W / 2, my, { color: '#e8ecff', align: 'center', outline: OUT });
      my += 11;
    }
    ctx.globalAlpha = 1;
  }
  // ---------- countdown ----------
  if (race.phase === 'countdown') {
    const t = race.phaseT % 1;
    const n = race.count;
    if (n > 0) {
      const s = Math.round(6 + (1 - t) * 3);
      ctx.globalAlpha = clamp(1.4 - t, 0, 1);
      drawText(ctx, String(n), W / 2, H * 0.3 - 3.5 * s, { color: 'grad:#ffffff,#ffe27a,#ff7a2c', scale: s, align: 'center', outline: OUT, italic: true });
      ctx.globalAlpha = 1;
    }
    // start lights
    drawLights(ctx, W / 2, 22, 3 - n);
    if (race.launchHeld > 0) drawText(ctx, 'HOLD GAS FOR A PERFECT START', W / 2, H * 0.3 + 40, { color: '#d8e0ff', align: 'center', outline: OUT });
  } else if (race.phase === 'intro') {
    drawLights(ctx, W / 2, 22, 0);
  }
  // ---------- speedometer ----------
  drawSpeedo(ctx, race, W - 10, H - 10 - (showTouch ? 0 : 0), showTouch);
  // ---------- minimap / fuel ----------
  if (mode === 'endless') drawFuel(ctx, race, 10, H - 54);
  else if (!showTouch) drawMinimap(ctx, race, 12, H - 92, 80, 80);
  else drawMinimap(ctx, race, W / 2 - 30, 8, 60, 44);
  // drift charge indicator
  if (P.drift.active) {
    const lvl = P.drift.level;
    const t = P.drift.time;
    const k = lvl === 2 ? 1 : lvl === 1 ? (t - 0.8) / 1.1 : t / 0.8;
    const cx = W / 2 + (P.x - race.cam.x) * 50, cy = H * 0.4 + 2.85 * 50 + 12;
    const col = lvl === 2 ? '#ffaa3c' : lvl === 1 ? '#6ac8ff' : '#ffffff';
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(Math.round(cx - 25), Math.round(cy), 50, 4);
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(cx - 24), Math.round(cy + 1), Math.round(48 * clamp(k, 0, 1)), 2);
  }
  // touch controls
  if (showTouch) drawTouch(ctx, input, W, H);
}

function drawLights(ctx: CanvasRenderingContext2D, cx: number, y: number, lit: number) {
  const n = 3;
  slantPanel(ctx, cx - 40, y - 6, 80, 22, 6, 'rgba(10,10,16,0.75)');
  for (let i = 0; i < n; i++) {
    const x = cx - 22 + i * 22;
    const on = i < lit;
    ctx.fillStyle = on ? (lit >= 3 ? '#4aff6a' : '#ff3a2a') : '#3a1a1a';
    ctx.beginPath();
    ctx.arc(x, y + 5, 6, 0, Math.PI * 2);
    ctx.fill();
    if (on) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(x - 3, y + 1, 2, 2);
    }
  }
}

function drawSpeedo(ctx: CanvasRenderingContext2D, race: Race, right: number, bottom: number, touch: boolean) {
  const P = race.player;
  const w = 156, h = 66;
  const x0 = right - w, y0 = touch ? (race.cfg.mode === 'tt' ? 80 : 54) : bottom - h;
  slantPanel(ctx, x0, y0, w + 12, h, 12, 'rgba(8,10,24,0.62)');
  // tach: rising bars
  const bars = 22;
  const rn = clamp((P.rpm - P.spec.voice.idle) / (P.spec.voice.redline - P.spec.voice.idle), 0, 1);
  const lit = Math.round(rn * bars);
  const tx = x0 + 16, tb = y0 + 17;
  for (let i = 0; i < bars; i++) {
    const t = i / (bars - 1);
    const bh = Math.round(3 + t * 9);
    const on = i < lit;
    ctx.fillStyle = on ? (t > 0.86 ? (Math.floor(race.clock * 16) % 2 && rn > 0.95 ? '#ffffff' : '#ff3a3a') : t > 0.66 ? '#ffd23c' : '#5aff8a') : 'rgba(255,255,255,0.1)';
    ctx.fillRect(tx + i * 6, tb - bh, 5, bh);
  }
  // gear
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x0 + 14, y0 + 22, 22, 26);
  drawText(ctx, 'GEAR', x0 + 15, y0 + 23, { color: '#7a86b0' });
  drawText(ctx, String(P.gear + 1), x0 + 20, y0 + 31, { color: rn > 0.92 ? '#ff5a4a' : '#ffffff', scale: 2, shadow: OUT });
  // speed
  const kmh = Math.round(P.kmh);
  drawText(ctx, String(kmh), right - 8, y0 + 21, { color: P.nitroOn ? 'grad:#ffffff,#9adfff,#3a8aff' : 'grad:#ffffff,#ffffff,#b8c4e8', scale: 4, align: 'right', shadow: OUT, italic: true });
  drawText(ctx, 'KM/H', x0 + 42, y0 + 41, { color: '#9fb4ff', shadow: OUT });
  // nitro bar
  const bx = x0 + 46, by = y0 + 54, bw = right - 8 - bx;
  drawText(ctx, 'NITRO', x0 + 14, by - 1, { color: P.nitro >= 8 ? '#6ad8ff' : '#55607a', shadow: OUT });
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
  const blocks = 10;
  const val = P.nitro / 100;
  const bwi = bw / blocks;
  for (let i = 0; i < blocks; i++) {
    const f = clamp(val * blocks - i, 0, 1);
    const x = Math.round(bx + i * bwi);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, by, Math.round(bwi) - 1, 6);
    if (f > 0) {
      ctx.fillStyle = P.nitroOn ? (Math.floor(race.clock * 20) % 2 ? '#ffffff' : '#6ad8ff') : val >= 0.99 && Math.floor(race.clock * 4) % 2 ? '#ffffff' : '#3ab4ff';
      ctx.fillRect(x, by, Math.max(1, Math.round((bwi - 1) * f)), 6);
    }
  }
  if (P.slip > 0.4) drawText(ctx, 'DRAFT', right - 8, y0 - 10, { color: '#c8f0ff', align: 'right', outline: OUT });
}

function drawFuel(ctx: CanvasRenderingContext2D, race: Race, x: number, y: number) {
  slantPanel(ctx, x - 8, y - 4, 130, 46, 8);
  drawText(ctx, 'FUEL', x + 4, y + 2, { color: race.fuel < 25 && Math.floor(race.clock * 4) % 2 ? '#ff4a3a' : '#9fb4ff', shadow: OUT });
  const w = 100;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x + 4, y + 12, w + 2, 8);
  const f = race.fuel / 100;
  ctx.fillStyle = f < 0.25 ? '#ff4a3a' : f < 0.5 ? '#ffd23c' : '#5aff8a';
  ctx.fillRect(x + 5, y + 13, Math.round(w * f), 6);
  const next = Math.max(0, race.nextCheckpoint - race.player.dist);
  drawText(ctx, 'CHECKPOINT ' + (next / 1000).toFixed(1) + 'KM', x + 4, y + 26, { color: '#d8e0ff', shadow: OUT });
}

function drawMinimap(ctx: CanvasRenderingContext2D, race: Race, x: number, y: number, w: number, h: number) {
  const tr = race.track;
  const pts = tr.map;
  if (!pts.length) return;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  ctx.fillStyle = 'rgba(8,10,24,0.45)';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  const s = Math.min(w / (maxX - minX || 1), h / (maxY - minY || 1));
  const ox = x + (w - (maxX - minX) * s) / 2, oy = y + (h - (maxY - minY) * s) / 2;
  const tx = (p: { x: number; y: number }) => [ox + (p.x - minX) * s, oy + (p.y - minY) * s];
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 3) {
    const [px, py] = tx(pts[i]);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(230,236,255,0.85)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const n = pts.length;
  const dot = (c: { dist: number }, col: string, r: number) => {
    const i = ((Math.floor(tr.wrap(c.dist) / 5) % n) + n) % n;
    const [px, py] = tx(pts[i]);
    ctx.fillStyle = OUT;
    ctx.fillRect(Math.round(px - r - 1), Math.round(py - r - 1), r * 2 + 2, r * 2 + 2);
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(px - r), Math.round(py - r), r * 2, r * 2);
  };
  // start line
  const [sx, sy] = tx(pts[9]);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 4, 4);
  for (const c of race.cars) if (!c.isPlayer) dot(c, '#ff5a5a', 1);
  if (race.ghost && race.ghost.dist > -1e8) dot(race.ghost, '#9adfff', 1);
  dot(race.player, '#ffe03a', 2);
}

export const TOUCH_LAYOUT = (W: number, H: number) => [
  { id: 'left', x: 8, y: H - 92, w: 78, h: 84 },
  { id: 'right', x: 90, y: H - 92, w: 78, h: 84 },
  { id: 'brake', x: W - 176, y: H - 74, w: 56, h: 56, round: true },
  { id: 'accel', x: W - 112, y: H - 100, w: 76, h: 76, round: true },
  { id: 'drift', x: W - 196, y: H - 140, w: 48, h: 48, round: true },
  { id: 'nitro', x: W - 120, y: H - 164, w: 54, h: 54, round: true },
  { id: 'pause', x: W / 2 - 16, y: H - 30, w: 32, h: 24 },
];

function drawTouch(ctx: CanvasRenderingContext2D, input: Input, W: number, H: number) {
  for (const z of TOUCH_LAYOUT(W, H)) {
    const on = input.touch(z.id);
    ctx.globalAlpha = on ? 0.55 : 0.3;
    ctx.fillStyle = on ? '#ffffff' : '#0a0c18';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (z.round) ctx.arc(z.x + z.w / 2, z.y + z.h / 2, z.w / 2, 0, Math.PI * 2);
    else ctx.rect(z.x, z.y, z.w, z.h);
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.globalAlpha = 1;
    const label: Record<string, string> = { left: '◄', right: '►', brake: 'BRK', accel: 'GAS', drift: 'DRIFT', nitro: 'N2O', pause: 'II' };
    drawText(ctx, label[z.id], z.x + z.w / 2, z.y + z.h / 2 - (z.id === 'left' || z.id === 'right' ? 7 : 3), { color: '#ffffff', align: 'center', scale: z.id === 'left' || z.id === 'right' ? 2 : 1, shadow: OUT });
  }
}

export { ordinal };
