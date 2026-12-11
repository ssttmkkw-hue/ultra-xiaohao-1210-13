// Racing AI: produces Controls for a Car using the same physics as the player.
import { Car } from './car';
import { Controls } from '../core/input';
import { Track, SEG } from './track';
import { clamp, Rng, sign } from '../core/math';

export type Persona = 'steady' | 'aggressive' | 'speedster' | 'cornerer' | 'overtaker';

export interface AIState {
  persona: Persona;
  skill: number; // corner speed factor
  top: number; // top speed factor
  aggression: number;
  laneBias: number;
  targetX: number;
  passSide: number;
  passTimer: number;
  mistake: number;
  mistakeKind: number;
  nitroWant: number;
  ctl: Controls;
  rng: Rng;
  think: number;
  blockTimer: number;
}

export function makeAI(persona: Persona, difficulty: number, seed: number): AIState {
  const rng = new Rng(seed);
  const base: Record<Persona, [number, number, number]> = {
    steady: [0.95, 0.985, 0.2],
    aggressive: [0.93, 0.99, 0.85],
    speedster: [0.9, 1.0, 0.5],
    cornerer: [0.99, 0.965, 0.4],
    overtaker: [0.94, 0.985, 0.65],
  };
  const [sk, top, ag] = base[persona];
  return {
    persona,
    skill: sk * difficulty,
    top: top * (0.88 + 0.12 * difficulty),
    aggression: ag,
    laneBias: rng.range(-0.5, 0.5),
    targetX: 0,
    passSide: 0,
    passTimer: 0,
    mistake: 0,
    mistakeKind: 0,
    nitroWant: rng.range(40, 80),
    ctl: { steer: 0, throttle: 0, brake: 0, drift: false, nitro: false },
    rng,
    think: 0,
    blockTimer: 0,
  };
}

/** Compute controls for an AI car. others = all cars incl. player & traffic (with their dist). */
export function aiDrive(car: Car, ai: AIState, track: Track, others: Car[], dt: number, gripTheme: number, raceOn: boolean): Controls {
  const ctl = ai.ctl;
  const s = car.spec;
  if (!raceOn) {
    ctl.throttle = 0;
    ctl.brake = 1;
    ctl.steer = 0;
    ctl.nitro = false;
    return ctl;
  }
  const G = s.grip * gripTheme * car.gripMul * ai.skill * 0.97;
  const brk = s.brake * 0.8;
  // ---- target speed from curvature lookahead ----
  let targetV = s.vmax * ai.top;
  let kAhead = 0, wsum = 0;
  let straightAhead = true;
  const N = 46;
  for (let k = 1; k < N; k++) {
    const sg = track.seg(car.dist + k * SEG);
    const kap = Math.abs(sg.kappa);
    let gEff = G * (1 - 0.5 * sg.ice);
    if (kap > 0.0004) {
      const vc = Math.sqrt(gEff / kap);
      const d = Math.max(0, k * SEG - 6);
      const allow = Math.sqrt(vc * vc + 2 * brk * d);
      if (allow < targetV) targetV = allow;
    }
    if (k < 30) {
      const w = 1 - k / 30;
      kAhead += sg.kappa * w;
      wsum += w;
      if (kap > 0.0012) straightAhead = false;
    }
  }
  kAhead /= wsum || 1;
  if (ai.mistake > 0) {
    ai.mistake -= dt;
    if (ai.mistakeKind === 0) targetV += 9; // late braking
  } else if (raceOn && Math.abs(kAhead) > 0.002 && ai.rng.chance(dt * (1 - ai.skill) * 0.9)) {
    ai.mistake = ai.rng.range(0.6, 1.4);
    ai.mistakeKind = ai.rng.chance(0.6) ? 0 : 1;
  }

  // ---- lateral target ----
  const seg = track.seg(car.dist);
  const hw = seg.hw;
  const line = clamp(kAhead * 260, -1, 1) * hw * 0.55;
  let tx = line + ai.laneBias * hw * 0.35 * (1 - Math.min(1, Math.abs(kAhead) * 300));
  // traffic & rivals ahead
  ai.think -= dt;
  let follow = Infinity;
  let blocker: Car | null = null;
  for (const o of others) {
    if (o === car) continue;
    let dz = o.dist - car.dist;
    if (!track.endless) {
      const L = track.length;
      dz = ((dz % L) + L * 1.5) % L - L / 2;
    }
    if (dz < -8 || dz > 70) continue;
    const dx = o.x - car.x;
    const closing = car.v - o.v;
    if (dz > 0 && Math.abs(dx) < 2.6 && (closing > 0.5 || dz < 12)) {
      const tti = closing > 0 ? (dz - 5) / closing : 99;
      if (tti < 3.2 || dz < 14) {
        if (!blocker || dz < follow) {
          blocker = o;
          follow = dz;
        }
      }
    }
    // defensive block vs player close behind
    if (o.isPlayer && dz < 0 && dz > -25 && ai.aggression > 0.6 && Math.abs(dx) < 4 && ai.blockTimer <= 0 && ai.rng.chance(dt * ai.aggression * 0.6)) {
      ai.blockTimer = 1.2;
      ai.passSide = 0;
      ai.targetX = o.x;
    }
  }
  if (ai.blockTimer > 0) {
    ai.blockTimer -= dt;
    tx = ai.targetX;
  }
  if (blocker) {
    // choose pass side with more room
    if (ai.passTimer <= 0 || ai.passSide === 0) {
      const lim = hw - 1.2;
      const roomL = blocker.x - 2.6 + lim;
      const roomR = lim - (blocker.x + 2.6);
      let side = roomR > roomL ? 1 : -1;
      // check other cars blocking that side
      for (const o of others) {
        if (o === car || o === blocker) continue;
        const dz = o.dist - car.dist;
        if (dz > -6 && dz < 30 && sign(o.x - blocker.x) === side && Math.abs(o.x - (blocker.x + side * 3)) < 2.2) side = -side;
      }
      ai.passSide = side;
      ai.passTimer = 1.2;
    }
    ai.passTimer -= dt;
    const px = blocker.x + ai.passSide * 3.1;
    if (Math.abs(px) < hw - 0.6) tx = px;
    else {
      // no room: follow
      targetV = Math.min(targetV, blocker.v - 0.5 + Math.max(0, follow - 10) * 0.3);
    }
  } else ai.passSide = 0;
  tx = clamp(tx, -hw + 1.0, hw - 1.0);

  // ---- steering controller ----
  const ff = (seg.kappa * car.v * car.v) / Math.max(1, G);
  const desVx = clamp((tx - car.x) * 1.3, -6, 6);
  let steer = ff + (desVx - car.vx) * 0.32;
  if (ai.mistake > 0 && ai.mistakeKind === 1) steer *= 0.6;
  ctl.steer = clamp(steer, -1, 1);
  // ---- throttle / brake ----
  if (car.v < targetV - 0.5) {
    ctl.throttle = 1;
    ctl.brake = 0;
  } else if (car.v > targetV + 1.5) {
    ctl.throttle = 0;
    ctl.brake = clamp((car.v - targetV) / 10, 0.15, 1);
  } else {
    ctl.throttle = 0.4;
    ctl.brake = 0;
  }
  // ---- nitro ----
  const wantN = straightAhead && car.v > s.vmax * 0.6 && car.nitro > (ai.persona === 'aggressive' ? 30 : ai.nitroWant) && !blocker;
  ctl.nitro = car.nitroOn ? car.nitro > 2 && straightAhead : wantN;
  ctl.drift = false;
  return ctl;
}
