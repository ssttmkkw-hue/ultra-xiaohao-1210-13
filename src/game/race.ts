// Race controller: owns cars, rules, camera, effects and feeds audio + HUD.
import { Track, SEG } from './track';
import { Theme } from '../art/theme';
import { Car, RUMBLE, PLAYER_SCALE } from './car';
import { CarSpec, CARS, RIVAL_PAINTS, RIVAL_NAMES, TRAFFIC_PAINTS } from './cars';
import { buildCarSprites, CarSpriteSet } from '../art/carSprites';
import { Renderer, Camera } from '../gfx/renderer';
import { Particles } from './particles';
import { Controls, Input } from '../core/input';
import { aiDrive, makeAI, Persona, AIState } from './ai';
import { clamp, lerp, damp, Rng, sign } from '../core/math';
import { audio, EngineSynth } from '../audio/audio';
import { RGB, hex, mixRGB } from '../gfx/color';
import { Weather } from './weather';

export type Mode = 'gp' | 'single' | 'tt' | 'endless';

export interface RaceConfig {
  mode: Mode;
  trackId: string;
  carId: string;
  laps: number;
  difficulty: number;
  rivals: number;
  traffic: number; // density multiplier
  ghost?: GhostData | null;
  gpRound?: number;
}

export interface GhostData {
  track: string;
  car: string;
  lap: number;
  samples: number[]; // [t, dist, x, yaw] flattened
}

export interface Msg {
  text: string;
  sub?: string;
  t: number;
  color: string;
  big?: boolean;
}

export interface Result {
  place: number;
  time: number;
  bestLap: number;
  laps: number[];
  standings: { name: string; car: string; time: number; place: number; isPlayer: boolean; finished: boolean }[];
  overtakes: number;
  nearMiss: number;
  drifts: number;
  maxSpeed: number;
  topCombo: number;
  score: number;
  distance: number;
  newBestLap: boolean;
  newBestRace: boolean;
}

const START_Z = 45;
const CAM_H = 2.85;

const TRAFFIC_SPEC = (model: string): CarSpec => ({
  ...CARS[0],
  id: model,
  model,
  name: model.toUpperCase(),
  vmax: 30,
  mass: model === 'truck' ? 3.5 : model === 'van' ? 1.6 : 1.1,
});

const TT_RUNUP = 320;

export class Race {
  cfg: RaceConfig;
  track: Track;
  theme: Theme;
  cars: Car[] = []; // racers incl. player
  traffic: Car[] = [];
  all: Car[] = [];
  player: Car;
  ghost: Car | null = null;
  particles = new Particles();
  weather: Weather;
  phase: 'intro' | 'countdown' | 'race' | 'finish' | 'over' = 'intro';
  phaseT = 0;
  time = 0; // race clock
  clock = 0; // wall clock
  count = 3;
  msgs: Msg[] = [];
  cam: Camera;
  camX = 0;
  fov = 96;
  shake = 0;
  heading = 0;
  pitch = 0;
  flash = 0;
  exposure = 0;
  wasTunnel = false;
  laps: number[] = [];
  bestLap = Infinity;
  result: Result | null = null;
  engine: EngineSynth | null = null;
  rivalEngine: EngineSynth | null = null;
  rivalVoice: Car | null = null;
  stats = { overtakes: 0, nearMiss: 0, drifts: 0, maxSpeed: 0, combo: 0, comboT: 0, topCombo: 0, score: 0 };
  passTime = new Map<Car, number>();
  passState = new Map<Car, number>();
  hitCool = 0;
  propCool = 0;
  rng = new Rng(77);
  gripTheme = 1;
  ghostRec: number[] = [];
  ghostLapStart = 0;
  recLapStart = 0;
  /** time-trial: race time when the player first crossed the line (-1 = not yet) */
  ttStart = -1;
  /** segments drawn ahead; lowered by the adaptive quality governor on slow devices */
  drawDistMax = 300;
  slipT = 0;
  fuel = 100;
  nextCheckpoint = 0;
  endlessGen: ((t: Track, upto: number) => void) | null = null;
  pickups: { dist: number; x: number; taken: boolean; kind: 'fuel' }[] = [];
  paused = false;
  lastPlace = 0;
  finalLapShown = false;
  started = false;
  sectorFlash = 0;
  boostFlash = 0;

  constructor(cfg: RaceConfig, theme: Theme, track: Track, sprites: { player: CarSpriteSet; rivals: CarSpriteSet[]; rivalSpecs: CarSpec[]; traffic: CarSpriteSet[] }, endlessGen?: (t: Track, upto: number) => void) {
    this.cfg = cfg;
    this.theme = theme;
    this.track = track;
    this.endlessGen = endlessGen ?? null;
    this.gripTheme = theme.id === 'snow' ? 0.9 : 1;
    const pspec = CARS.find((c) => c.id === cfg.carId)!;
    this.player = new Car(pspec, sprites.player, 'YOU');
    this.player.isPlayer = true;
    this.player.lights = theme.night;
    this.weather = new Weather(theme.weather);
    // grid
    const nR = cfg.mode === 'tt' || cfg.mode === 'endless' ? 0 : cfg.rivals;
    const personas: Persona[] = ['steady', 'aggressive', 'speedster', 'cornerer', 'overtaker', 'steady', 'aggressive', 'cornerer', 'speedster'];
    const names = [...RIVAL_NAMES];
    for (let i = 0; i < nR; i++) {
      // field balance: rivals keep 30% of their car's top-speed character relative to the player's
      // car, so the race is decided by driving, not by which car the player picked (no rubber-banding)
      const base = sprites.rivalSpecs[i];
      const spec = { ...base, vmax: lerp(pspec.vmax, base.vmax, 0.3) };
      const c = new Car(spec, sprites.rivals[i], names[i % names.length]);
      c.ai = makeAI(personas[i % personas.length], cfg.difficulty * (1 - (nR - 1 - i) * 0.004), 100 + i * 13);
      c.id = i + 1;
      c.lights = theme.night;
      this.cars.push(c);
    }
    // grid: rivals ahead, player last
    const slots = nR + 1;
    const ordered = [...this.cars, this.player];
    ordered.forEach((c, i) => {
      const row = Math.floor(i / 2);
      const col = i % 2;
      c.dist = START_Z - 4 - row * 9 - col * 4.5;
      c.x = col === 0 ? -2.4 : 2.4;
      if (cfg.mode === 'tt' || cfg.mode === 'endless') {
        c.x = 0;
        c.dist = START_Z - 8;
      }
      // time trial: rolling start, the clock starts at the line (flying laps, ghost in sync)
      if (cfg.mode === 'tt') c.dist = START_Z - TT_RUNUP;
    });
    if (slots % 2 === 0 && nR > 0) this.player.x = 2.4;
    this.cars.push(this.player);
    this.player.nitro = cfg.mode === 'endless' ? 50 : 35;
    for (const c of this.cars) {
      c.lapStart = 0;
      c.lap = cfg.mode === 'tt' ? -1 : 0;
    }
    // traffic
    const density = cfg.traffic;
    if (density > 0) {
      const n = cfg.mode === 'endless' ? 0 : Math.round((track.length / 190) * density);
      for (let i = 0; i < n; i++) this.addTraffic(sprites.traffic, START_Z + 260 + (i / n) * (track.length - 520) + this.rng.range(-40, 40));
    }
    this.trafficSets = sprites.traffic;
    if (cfg.ghost && cfg.mode === 'tt') {
      const g = new Car(pspec, sprites.player, 'GHOST');
      g.isGhost = true;
      g.alpha = 0.45;
      this.ghost = g;
      this.ghost.dist = -1e9;
    }
    this.all = [...this.cars, ...this.traffic];
    this.cam = { x: 0, y: 0, z: 0, f: 300, horizon: 140, heading: 0, lateral: 0, drawDist: 300, headlights: theme.night ? 1 : 0 };
    this.camX = this.player.x;
    this.lastPlace = this.cars.length;
    for (const c of this.all) if (c !== this.player) this.passState.set(c, sign(this.player.dist - c.dist) || -1);
    if (cfg.mode === 'endless') {
      this.nextCheckpoint = 3000;
      this.spawnPickups(0, 2500);
    }
  }
  trafficSets: CarSpriteSet[] = [];

  addTraffic(sets: CarSpriteSet[], dist: number, lane?: number) {
    if (!sets.length) return;
    const set = this.rng.pick(sets);
    const spec = TRAFFIC_SPEC(set.def.id);
    const c = new Car(spec, set, 'TRAFFIC');
    c.isTraffic = true;
    c.dist = dist;
    const seg = this.track.seg(dist);
    const lanes = seg.lanes;
    const lw = (seg.hw * 2) / lanes;
    const ln = lane ?? this.rng.int(0, lanes - 1);
    c.x = -seg.hw + lw * (ln + 0.5);
    c.v = (set.def.id === 'truck' ? 22 : 26) + this.rng.range(0, 7) + (this.cfg.mode === 'endless' ? Math.min(14, this.player ? this.player.dist / 1500 : 0) : 0);
    c.lights = this.theme.night;
    c.ai = { lane: ln, laneT: this.rng.range(4, 14), blink: 0, targetX: c.x, base: c.v };
    this.traffic.push(c);
    this.all.push(c);
    this.passState.set(c, -1);
    return c;
  }

  spawnPickups(from: number, to: number) {
    for (let d = Math.max(from, 400); d < to; d += this.rng.range(500, 800)) {
      const seg = this.track.seg(d);
      const lanes = seg.lanes;
      const lw = (seg.hw * 2) / lanes;
      this.pickups.push({ dist: d, x: -seg.hw + lw * (this.rng.int(0, lanes - 1) + 0.5), taken: false, kind: 'fuel' });
    }
  }

  msg(text: string, color = '#ffffff', sub?: string, big = false) {
    // replace same-text msg
    this.msgs = this.msgs.filter((m) => m.text !== text);
    this.msgs.push({ text, sub, t: 0, color, big });
    if (this.msgs.length > 3) this.msgs.shift();
  }

  startAudio() {
    if (!audio.ready) return;
    this.stopAudio();
    this.engine = new EngineSynth(audio, this.player.spec.voice, audio.engineBus, 1);
    if (this.cars.length > 1) this.rivalEngine = new EngineSynth(audio, this.cars[0].spec.voice, audio.engineBus, 0.0);
  }
  stopAudio() {
    this.engine?.stop();
    this.rivalEngine?.stop();
    this.engine = null;
    this.rivalEngine = null;
    audio.silenceEnv();
  }

  get raceOn() {
    return this.phase === 'race' || this.phase === 'finish';
  }

  lapOf(c: Car) {
    return Math.floor((c.dist - START_Z) / this.track.length);
  }

  // ---------------- update -----------------
  update(dt: number, input: Input) {
    this.clock += dt;
    this.phaseT += dt;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.boostFlash > 0) this.boostFlash = Math.max(0, this.boostFlash - dt * 3);
    for (const m of this.msgs) m.t += dt;
    this.msgs = this.msgs.filter((m) => m.t < 2.2);
    const P = this.player;
    // phases
    if (this.phase === 'intro') {
      if (this.phaseT > 1.6) {
        this.phase = 'countdown';
        this.phaseT = 0;
        this.count = 3;
        audio.beep(false);
      }
    } else if (this.phase === 'countdown') {
      const c = 3 - Math.floor(this.phaseT);
      if (c !== this.count) {
        this.count = c;
        if (c > 0) audio.beep(false);
        else {
          audio.beep(true);
          this.phase = 'race';
          this.phaseT = 0;
          this.started = true;
          this.msg('GO!', '#7dff6a', undefined, true);
          // launch boost for good start timing
          if (this.launchHeld > 0.3 && this.launchHeld < 1.25) {
            P.boost = 0.8;
            P.boostPower = 1;
            this.msg('PERFECT START', '#ffd23c');
            audio.boost(1);
          }
        }
      }
    }

    // ---- player controls ----
    let ctl: Controls = input.controls(dt);
    if (this.phase === 'intro' || this.phase === 'countdown') {
      // rev at the line
      if (ctl.throttle > 0) this.launchHeld += dt;
      else this.launchHeld = 0;
      P.throttle = ctl.throttle;
      P.rpm = lerp(P.rpm, P.spec.voice.idle + ctl.throttle * (P.spec.voice.redline * 0.82 - P.spec.voice.idle) + Math.random() * 120, 1 - Math.exp(-dt * 7));
      ctl = { steer: 0, throttle: 0, brake: 1, drift: false, nitro: false };
    }
    if (this.phase === 'finish' || this.phase === 'over') {
      // autopilot after finish
      if (!P.ai) P.ai = makeAI('steady', 0.85, 999);
      ctl = aiDrive(P, P.ai as AIState, this.track, this.all, dt, this.gripTheme, true);
      ctl.throttle *= 0.8;
      if (this.cfg.mode === 'endless') ctl = { steer: 0, throttle: 0, brake: 0.4, drift: false, nitro: false };
    }
    if (this.cfg.mode === 'endless' && this.fuel <= 0) ctl.throttle = 0;

    // fixed substeps
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    for (let k = 0; k < sub; k++) {
      const ev = P.step(ctl, h, this.track, this.gripTheme);
      if (ev) this.onDriftEvent(ev);
      for (const c of this.cars) {
        if (c === P) continue;
        const actl = aiDrive(c, c.ai, this.track, this.all, h, this.gripTheme, this.raceOn);
        c.step(actl, h, this.track, this.gripTheme);
        if (!this.raceOn) c.rpm = c.spec.voice.idle + Math.random() * 300;
      }
      this.updateTraffic(h);
      this.collide(h);
    }
    if (this.raceOn && this.phase !== 'over') this.time += dt;
    if (P.justShifted) {
      if (P.justShifted > 0) this.engine?.shift();
      P.justShifted = 0;
    }
    if (ctl.nitro && P.nitroOn && !this.nitroWas) {
      audio.nitroStart();
      this.boostFlash = 1;
    }
    this.nitroWas = P.nitroOn;

    this.slipstream(dt);
    this.passes(dt);
    this.props(dt);
    this.laps_(dt);
    if (this.cfg.mode === 'endless') this.endless(dt);
    this.ghostUpdate(dt);
    this.effects(dt);
    this.camera(dt);
    this.particles.update(dt);
    this.weather.update(dt, P.v, this.cam);
    this.audioUpdate(dt);
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, P.kmh);
    if (this.stats.comboT > 0) {
      this.stats.comboT -= dt;
      if (this.stats.comboT <= 0) this.stats.combo = 0;
    }
  }
  launchHeld = 0;
  nitroWas = false;

  onDriftEvent(ev: number) {
    const P = this.player;
    if (ev === 1 || ev === 2) {
      audio.driftLevel(ev);
    } else if (ev >= 10) {
      const lvl = ev - 10;
      this.stats.drifts++;
      const gain = lvl === 2 ? 14 : 7;
      P.nitro = Math.min(100, P.nitro + gain);
      audio.boost(lvl);
      this.boostFlash = 0.6;
      if (lvl === 2) {
        this.msg('PERFECT DRIFT', '#ffb43c', `+${gain} NITRO`);
        this.addScore(300);
      } else {
        this.msg('DRIFT BOOST', '#6ac8ff', `+${gain} NITRO`);
        this.addScore(120);
      }
    }
  }

  addScore(n: number) {
    this.stats.combo++;
    this.stats.comboT = 4;
    this.stats.topCombo = Math.max(this.stats.topCombo, this.stats.combo);
    this.stats.score += Math.round(n * (1 + Math.min(9, this.stats.combo - 1) * 0.25));
  }

  updateTraffic(dt: number) {
    for (const c of this.traffic) {
      const t = c.ai;
      if (c.spin > 0) {
        c.spin -= dt;
        c.v = Math.max(0, c.v - 12 * dt);
        c.yawVis = Math.sin(c.spin * 7) * 0.5 * c.spinDir;
        c.x += c.vx * dt;
        c.vx *= 1 - dt * 2;
      } else {
        // recover speed
        c.v = lerp(c.v, t.base, 1 - Math.exp(-dt * 0.5));
        t.laneT -= dt;
        const seg = this.track.seg(c.dist);
        const lw = (seg.hw * 2) / seg.lanes;
        if (t.laneT <= 0) {
          t.laneT = this.rng.range(6, 16);
          const nl = clamp(t.lane + (this.rng.chance(0.5) ? 1 : -1), 0, seg.lanes - 1);
          if (nl !== t.lane) {
            t.blink = 1.6;
            t.pending = nl;
          }
        }
        if (t.blink > 0) {
          t.blink -= dt;
          if (t.blink <= 0 && t.pending !== undefined) {
            t.lane = t.pending;
            t.pending = undefined;
          }
        }
        // keep distance from car ahead
        for (const o of this.traffic) {
          if (o === c) continue;
          const dz = o.dist - c.dist;
          if (dz > 0 && dz < 22 && Math.abs(o.x - c.x) < 2.2) c.v = Math.min(c.v, o.v);
        }
        t.lane = Math.min(t.lane, seg.lanes - 1);
        t.targetX = -seg.hw + lw * (t.lane + 0.5);
        const dx = t.targetX - c.x;
        c.vx = clamp(dx * 0.9, -1.6, 1.6);
        c.x += c.vx * dt;
        c.yawVis = c.vx * 0.05;
      }
      c.braking = c.spin > 0;
      c.dist += c.v * dt;
      c.phaseDist += c.v * dt;
    }
  }

  // ---------------- collisions -----------------
  wrapDz(d: number) {
    if (this.track.endless) return d;
    const L = this.track.length;
    return ((d % L) + L * 1.5) % L - L / 2;
  }

  collide(dt: number) {
    const all = this.all;
    if (this.hitCool > 0) this.hitCool -= dt;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (a.isTraffic && b.isTraffic) continue;
        const dz = this.wrapDz(b.dist - a.dist);
        const lz = (a.spec.model === 'truck' || b.spec.model === 'truck' ? 6.1 : 4.4);
        if (Math.abs(dz) > lz) continue;
        const dx = b.x - a.x;
        const wx = ((a.isTraffic ? (a.spec.model === 'truck' ? 2.4 : 1.85) : a.spec.mass > 1.3 ? 2.0 : 1.9) + (b.isTraffic ? (b.spec.model === 'truck' ? 2.4 : 1.85) : 1.9)) / 2;
        if (Math.abs(dx) > wx) continue;
        const ox = wx - Math.abs(dx);
        const oz = lz - Math.abs(dz);
        const ma = a.spec.mass, mb = b.spec.mass;
        let severity = 0;
        let rear: Car, front: Car;
        if (oz / lz < ox / wx) {
          // longitudinal
          if (dz > 0) {
            rear = a;
            front = b;
          } else {
            rear = b;
            front = a;
          }
          const vrel = rear.v - front.v;
          if (vrel > 0) {
            const e = 0.25;
            const mr = rear.spec.mass, mf = front.spec.mass;
            rear.v -= ((1 + e) * mf * vrel) / (mr + mf);
            front.v += ((1 + e) * mr * vrel) / (mr + mf);
            severity = vrel;
          }
          rear.dist -= oz * 0.6;
          front.dist += oz * 0.4;
          // deflect sideways
          const sd = sign(dx) || 1;
          rear.vx -= sd * Math.min(3, severity * 0.25 + 0.5);
          front.vx += sd * Math.min(2, severity * 0.15);
        } else {
          // side swipe
          const sd = sign(dx) || 1;
          const vrel = (a.vx - b.vx) * sd;
          const imp = Math.max(1.5, vrel * 1.2);
          a.vx -= sd * imp * (mb / (ma + mb)) * 1.6;
          b.vx += sd * imp * (ma / (ma + mb)) * 1.6;
          a.x -= sd * ox * (mb / (ma + mb));
          b.x += sd * ox * (ma / (ma + mb));
          a.v *= 0.985;
          b.v *= 0.985;
          severity = Math.max(0, vrel) * 0.8 + 1.5;
          rear = a;
          front = b;
        }
        if (a.isPlayer || b.isPlayer) {
          const pl = a.isPlayer ? a : b;
          // being shunted from behind is not the player's fault: it pushes, it doesn't spin
          if (front === pl && oz / lz < ox / wx) severity *= 0.35;
          this.playerHit(pl, a.isPlayer ? b : a, severity);
        }
        else {
          // AI incident
          for (const c of [a, b]) {
            if (c.isTraffic && severity > 6) {
              c.spin = 1.2;
              c.spinDir = this.rng.chance(0.5) ? 1 : -1;
            }
          }
        }
      }
    }
  }

  playerHit(p: Car, o: Car, sev: number) {
    if (this.hitCool > 0 && sev < 8) return;
    this.hitCool = 0.25;
    const pr = this.renderer?.projectWorld(p.z, (p.x + o.x) / 2, 0.6);
    const pan = clamp((o.x - p.x) / 3, -1, 1);
    this.stats.combo = 0;
    if (sev > 14) {
      p.spin = 1.1;
      p.spinDir = sign(o.x - p.x) || 1;
      p.v *= 0.7;
      this.shake = 1;
      this.flash = 0.5;
      audio.crash(1, pan);
      this.msg('CRASH!', '#ff5a4a');
      if (p.drift.active) p.drift.active = false;
      if (o.isTraffic) {
        o.spin = 1.6;
        o.spinDir = -p.spinDir;
      }
    } else if (sev > 5) {
      p.stun = 0.5;
      this.shake = 0.55;
      audio.crash(0.45, pan);
      if (o.isTraffic) {
        o.spin = 1.0;
        o.spinDir = sign(o.x - p.x) || 1;
      }
    } else {
      this.shake = Math.max(this.shake, 0.2);
      audio.bump(0.4);
    }
    p.hitFlash = 0.15;
    if (this.cfg.mode === 'endless') this.fuel = Math.max(0, this.fuel - (sev > 14 ? 8 : sev > 5 ? 4 : 1));
    // sparks
    const n = 6 + Math.min(30, sev * 2);
    for (let i = 0; i < n; i++) {
      this.particles.spawn('spark', p.z + this.rng.range(-0.5, 2.2), (p.x + o.x) / 2, this.rng.range(0.2, 0.9), p.v * 0.8 + this.rng.range(-4, 4), this.rng.range(-5, 5), this.rng.range(1, 5), this.rng.range(0.2, 0.6), 0.06, [255, this.rng.int(160, 230), 80]);
    }
    if (sev > 10) for (let i = 0; i < 8; i++) this.particles.spawn('debris', p.z + 1, (p.x + o.x) / 2, 0.6, p.v * 0.7, this.rng.range(-4, 4), this.rng.range(2, 6), 1.2, 0.12, [40, 40, 46]);
    void pr;
  }
  renderer: Renderer | null = null;

  props(dt: number) {
    const P = this.player;
    if (this.propCool > 0) {
      this.propCool -= dt;
      return;
    }
    if (Math.abs(P.x) < 4) return;
    for (let k = 0; k <= 1; k++) {
      const seg = this.track.seg(P.dist + k * SEG);
      for (const pr of seg.props) {
        const d = pr.def;
        if (!d.collide) continue;
        const zz = seg.z + (pr.dz ?? 0);
        const myz = this.track.wrap(P.dist);
        let dzz = zz - myz;
        if (!this.track.endless) dzz = this.wrapDz(dzz);
        if (Math.abs(dzz) > 2.2) continue;
        const lim = d.collide * (pr.scale ?? 1) + 0.9;
        if (Math.abs(P.x - pr.x) > lim) continue;
        if (d.soft) {
          P.v *= 1 - Math.min(0.5, dt * 6);
          if (Math.random() < 0.3) this.particles.spawn('debris', P.z + 1, P.x, 0.8, P.v * 0.5, this.rng.range(-3, 3), 3, 0.8, 0.1, [60, 120, 50]);
          continue;
        }
        // hard crash
        const sev = P.v;
        P.v *= sev > 30 ? 0.22 : 0.4;
        P.vx = -sign(pr.x - P.x) * 5;
        P.x -= sign(pr.x - P.x) * 0.5;
        if (sev > 18) {
          P.spin = 1.0;
          P.spinDir = sign(P.x) || 1;
        }
        this.shake = Math.min(1, 0.4 + sev / 60);
        this.flash = 0.35;
        audio.crash(Math.min(1, sev / 50));
        this.msg('CRASH!', '#ff5a4a');
        this.stats.combo = 0;
        this.propCool = 0.8;
        if (this.cfg.mode === 'endless') this.fuel = Math.max(0, this.fuel - 6);
        for (let i = 0; i < 16; i++) this.particles.spawn('debris', P.z + 2, P.x, 0.8, P.v * 0.5 + this.rng.range(-2, 6), this.rng.range(-5, 5), this.rng.range(2, 7), 1.0, 0.14, i % 2 ? [90, 80, 70] : [50, 50, 56]);
        return;
      }
    }
  }

  slipstream(dt: number) {
    for (const c of this.cars) {
      if (c.isGhost) continue;
      let best = 0;
      for (const o of this.all) {
        if (o === c) continue;
        const dz = this.wrapDz(o.dist - c.dist);
        if (dz < 5 || dz > 32) continue;
        if (Math.abs(o.x - c.x) > 1.5) continue;
        if (c.v < 30) continue;
        best = Math.max(best, 1 - (dz - 5) / 27);
      }
      c.slip = lerp(c.slip, best > 0 ? 1 : 0, 1 - Math.exp(-dt * (best > 0 ? 1.5 : 4)));
      if (c.slip > 0.5 && !c.nitroOn) c.nitro = Math.min(100, c.nitro + dt * 5 * c.slip);
      if (!c.isPlayer && this.raceOn) c.nitro = Math.min(100, c.nitro + dt * 1.6);
    }
    const P = this.player;
    if (P.slip > 0.8 && this.slipT <= 0) {
      this.msg('SLIPSTREAM', '#9adfff');
      this.slipT = 6;
    }
    if (this.slipT > 0) this.slipT -= dt;
  }

  passes(dt: number) {
    const P = this.player;
    if (!this.raceOn || this.phase === 'over') return;
    for (const o of this.all) {
      if (o === P || o.isGhost) continue;
      const dz = this.wrapDz(P.dist - o.dist);
      const s = sign(dz) || -1;
      const prev = this.passState.get(o) ?? s;
      if (prev < 0 && s > 0 && Math.abs(dz) < 10 && this.time - (this.passTime.get(o) ?? -99) < 10) {
        // re-pass of a car swapped with moments ago: no reward (prevents farming)
      } else if (prev < 0 && s > 0 && Math.abs(dz) < 10) {
        // overtake
        this.passTime.set(o, this.time);
        const dx = Math.abs(P.x - o.x);
        const rel = P.v - o.v;
        this.stats.overtakes++;
        let gain = o.isTraffic ? 3 : 6;
        let near = false;
        if (dx < 2.5 && rel > 6) {
          near = true;
          this.stats.nearMiss++;
          gain += 8;
          audio.whoosh(clamp((o.x - P.x) / 2, -1, 1), 0.5);
          audio.chime('near');
          this.msg('NEAR MISS', '#ffe066', `+${gain} NITRO`);
          this.addScore(o.isTraffic ? 250 : 350);
        } else {
          audio.whoosh(clamp((o.x - P.x) / 3, -1, 1), 0.28);
          this.addScore(o.isTraffic ? 80 : 200);
          if (!o.isTraffic) audio.chime('pass');
        }
        P.nitro = Math.min(100, P.nitro + gain);
        void near;
      } else if (prev > 0 && s < 0 && Math.abs(dz) < 10 && !o.isTraffic) {
        // got passed
      }
      this.passState.set(o, s);
    }
  }

  laps_(dt: number) {
    const P = this.player;
    const L = this.track.length;
    if (this.cfg.mode === 'endless') return;
    for (const c of this.cars) {
      const lap = this.lapOf(c);
      if (lap > c.lap && this.raceOn) {
        // crossed line
        if (lap >= 1 && c.lap >= 0) {
          const lt = this.time - c.lapStart;
          c.lastLap = lt;
          if (lt < c.bestLap) c.bestLap = lt;
          c.lapStart = this.time;
          if (c === P) this.onPlayerLap(lt, lap);
        }
        if (lap === 0 && c.lap === -1) {
          // time trial rolling start: clock starts now
          c.lapStart = this.time;
          if (c === P) {
            this.ttStart = this.time;
            this.recLapStart = this.time;
            this.ghostRec = [];
            this.startGhostLap();
            this.msg('GO FOR TIME', '#7dff6a');
            audio.chime('lap');
          }
        }
        c.lap = lap;
        if (lap >= this.cfg.laps && !c.finished) {
          c.finished = true;
          c.finishTime = this.time - (this.cfg.mode === 'tt' && c === P ? Math.max(0, this.ttStart) : 0);
          if (c === P) this.onPlayerFinish();
        }
      } else if (lap < c.lap) c.lap = lap;
    }
    // positions
    const order = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.dist - a.dist;
    });
    order.forEach((c, i) => (c.place = i + 1));
    if (this.raceOn && P.place < this.lastPlace && this.cars.length > 1 && this.phase === 'race') {
      this.msg(`P${P.place}`, '#7dff6a', 'POSITION UP');
    }
    this.lastPlace = P.place;
    // time trial: endless laps until player quits; mark finish after laps
    void dt;
    void L;
  }

  onPlayerLap(lt: number, lap: number) {
    const P = this.player;
    this.laps.push(lt);
    const isBest = lt < this.bestLap;
    if (isBest) this.bestLap = lt;
    // ghost save
    if (this.cfg.mode === 'tt') {
      const ref = Math.min(this.bestGhost ? this.bestGhost.lap : Infinity, this.cfg.ghost ? this.cfg.ghost.lap : Infinity);
      if (lt < ref) this.bestGhost = { track: this.cfg.trackId, car: this.cfg.carId, lap: lt, samples: this.ghostRec.slice() };
      this.ghostRec = [];
      this.recLapStart = this.time;
      if (this.bestGhost) this.startGhostLap();
    }
    if (lap < this.cfg.laps) {
      if (lap === this.cfg.laps - 1) {
        this.msg('FINAL LAP', '#ff6a3c', isBest && this.laps.length > 1 ? 'BEST LAP ' + fmt(lt) : 'LAP ' + fmt(lt), true);
        audio.chime('final');
      } else {
        this.msg(`LAP ${lap + 1}/${this.cfg.laps}`, '#ffffff', (isBest && this.laps.length > 1 ? 'BEST ' : '') + fmt(lt));
        audio.chime(isBest && this.laps.length > 1 ? 'best' : 'lap');
      }
    }
    void P;
  }
  bestGhost: GhostData | null = null;

  startGhostLap() {
    if (!this.ghost) return;
    this.ghostLapStart = this.time;
  }

  ghostUpdate(dt: number) {
    const P = this.player;
    if (this.cfg.mode !== 'tt' || !this.raceOn) return;
    // record
    if (this.lapOf(P) >= 0) this.ghostRec.push(+(this.time - this.recLapStart).toFixed(3), +(P.dist - START_Z - this.lapOf(P) * this.track.length).toFixed(2), +P.x.toFixed(2), +P.yawVis.toFixed(2));
    const g = this.ghost;
    const data = this.bestGhost ?? this.cfg.ghost;
    if (!g || !data) return;
    if (this.lapOf(P) < 0) {
      g.dist = -1e9;
      return;
    }
    const t = this.time - this.ghostLapStart;
    const s = data.samples;
    // binary search on time
    let lo = 0, hi = s.length / 4 - 1;
    if (hi < 1 || t > s[hi * 4]) {
      g.dist = -1e9;
      return;
    }
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (s[m * 4] <= t) lo = m;
      else hi = m;
    }
    const t0 = s[lo * 4], t1 = s[hi * 4];
    const f = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    const lap = this.lapOf(P);
    const base = START_Z + Math.max(0, lap) * this.track.length;
    let d = lerp(s[lo * 4 + 1], s[hi * 4 + 1], f);
    g.dist = base + d;
    // if ghost belongs to the next lap region keep it near the player
    if (g.dist - P.dist < -this.track.length / 2) g.dist += this.track.length;
    g.x = lerp(s[lo * 4 + 2], s[hi * 4 + 2], f);
    g.yawVis = lerp(s[lo * 4 + 3], s[hi * 4 + 3], f);
    g.v = P.v;
    g.phaseDist += P.v * dt;
  }

  /** time-trial split vs. the reference ghost lap at the player's current lap distance (s, <0 = ahead) */
  ghostDelta(): number | null {
    const data = this.bestGhost ?? this.cfg.ghost;
    const P = this.player;
    const lap = this.lapOf(P);
    if (!data || lap < 0 || P.finished) return null;
    const d = P.dist - START_Z - lap * this.track.length;
    const s = data.samples;
    const n = s.length / 4;
    if (n < 2 || d < 30) return null;
    let lo = 0, hi = n - 1;
    if (d > s[hi * 4 + 1]) return null;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (s[m * 4 + 1] <= d) lo = m;
      else hi = m;
    }
    const d0 = s[lo * 4 + 1], d1 = s[hi * 4 + 1];
    const f = d1 > d0 ? clamp((d - d0) / (d1 - d0), 0, 1) : 0;
    const gt = lerp(s[lo * 4], s[hi * 4], f);
    return this.time - P.lapStart - gt;
  }

  onPlayerFinish() {
    const P = this.player;
    this.phase = 'finish';
    this.phaseT = 0;
    P.nitroOn = false;
    const win = P.place === 1;
    audio.fanfare(win || this.cfg.mode === 'tt');
    this.msg(this.cfg.mode === 'tt' ? 'FINISH' : win ? 'VICTORY!' : `FINISH ${P.place}${['ST', 'ND', 'RD'][P.place - 1] ?? 'TH'}`, win ? '#ffd23c' : '#ffffff', undefined, true);
  }

  endless(dt: number) {
    const P = this.player;
    if (this.endlessGen) this.endlessGen(this.track, P.dist + 2500);
    // fuel
    if (this.phase === 'race') {
      this.fuel -= dt * (1.55 + Math.min(1.2, P.dist / 40000));
      if (this.fuel <= 0) {
        this.fuel = 0;
        if (P.v < 1) {
          this.phase = 'over';
          this.phaseT = 0;
          audio.fanfare(false);
          this.msg('OUT OF FUEL', '#ff6a3c', undefined, true);
        }
      }
      this.stats.score += Math.round(P.v * dt * (P.v > 55 ? 1.5 : 1));
    }
    if (P.dist > this.nextCheckpoint) {
      this.nextCheckpoint += 3000 + Math.min(2000, P.dist / 20);
      this.fuel = Math.min(100, this.fuel + 30);
      audio.chime('checkpoint');
      this.msg('CHECKPOINT', '#7dff6a', 'FUEL +30', true);
      this.addScore(1000);
    }
    // pickups
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      const dz = pk.dist - P.dist;
      if (dz < -5) {
        pk.taken = true;
        continue;
      }
      if (Math.abs(dz) < 2.5 && Math.abs(pk.x - P.x) < 1.8) {
        pk.taken = true;
        this.fuel = Math.min(100, this.fuel + 16);
        audio.chime('fuel');
        this.msg('FUEL +16', '#7dff6a');
        this.addScore(150);
      }
    }
    if (this.pickups.length && this.pickups[this.pickups.length - 1].dist < P.dist + 2000) {
      const last = this.pickups[this.pickups.length - 1].dist;
      this.spawnPickups(last + 400, last + 3000);
      this.pickups = this.pickups.filter((p) => p.dist > P.dist - 50);
    }
    // traffic stream: keep density ahead, harder with distance
    const want = Math.round(10 + Math.min(26, P.dist / 900));
    this.traffic = this.traffic.filter((c) => c.dist > P.dist - 120);
    this.all = [...this.cars, ...this.traffic];
    while (this.traffic.length < want) {
      const ahead = P.dist + this.rng.range(350, 1400);
      const ok = this.traffic.every((c) => Math.abs(c.dist - ahead) > 25);
      if (!ok) continue;
      this.addTraffic(this.trafficSets, ahead);
    }
  }

  effects(dt: number) {
    const P = this.player;
    const seg = this.track.seg(P.dist);
    const pz = P.z;
    const rr = this.rng;
    // tire smoke while drifting / spinning / hard braking
    const skidding = P.drift.active || P.spin > 0 || (P.braking && P.v > 25) || Math.abs(P.vx) > 7;
    if (skidding && P.surface !== 'off' && rr.chance(dt * 40)) {
      const smoke: RGB = this.theme.night ? [120, 120, 130] : this.theme.id === 'snow' ? [240, 244, 250] : [220, 220, 216];
      for (const side of [-0.75, 0.75]) this.particles.spawn('smoke', pz - 1.6, P.x + side + rr.range(-0.2, 0.2), 0.2, P.v * 0.55, rr.range(-1.5, 1.5), 0.3, 0.9, 0.5, smoke, 1.6, 0.6);
    }
    // drift sparks by level
    if (P.drift.active && P.drift.level > 0 && rr.chance(dt * 30)) {
      const col: RGB = P.drift.level === 2 ? [255, 170, 60] : [90, 180, 255];
      for (const side of [-0.8, 0.8]) this.particles.spawn('spark', pz - 1.9, P.x + side, 0.08, P.v * 0.7, -P.drift.dir * rr.range(1, 4), rr.range(0.5, 2), 0.3, 0.05, col);
    }
    // off-road dust / snow / sand
    if (P.surface === 'off' && P.v > 8 && rr.chance(dt * 45)) {
      const t = seg.right[0]?.tex ?? 'grass';
      const col: RGB = this.theme.id === 'snow' ? [236, 242, 250] : this.theme.id === 'desert' ? [210, 150, 100] : t === 'sand' ? [220, 200, 150] : [150, 130, 100];
      for (const side of [-0.8, 0.8]) this.particles.spawn('dust', pz - 1.5, P.x + side, 0.2, P.v * 0.5, rr.range(-2, 2), 1, 1.1, 0.7, col, 2.2, 0.7);
    }
    // wall sparks
    if (P.wallScrape > 0) {
      for (let i = 0; i < 3; i++) this.particles.spawn('spark', pz - 0.5 + rr.range(-1, 1), P.x + sign(P.x) * 0.95, rr.range(0.2, 0.7), P.v * 0.85, -sign(P.x) * rr.range(0, 3), rr.range(1, 4), 0.35, 0.05, [255, 210, 120]);
      this.shake = Math.max(this.shake, 0.15);
    }
    // exhaust flames during nitro
    if ((P.nitroOn || P.boost > 0) && rr.chance(dt * 40)) {
      for (const side of [-0.45, 0.45]) this.particles.spawn('flame', pz - 2.3, P.x + side, 0.35, P.v * 0.75, 0, 0, 0.12, 0.35, P.nitroOn ? [90, 160, 255] : [255, 140, 50]);
    }
    // rain spray behind cars on wet roads
    if (this.theme.wet > 0.4 && P.v > 20 && rr.chance(dt * 30)) {
      this.particles.spawn('smoke', pz - 2, P.x + rr.range(-0.9, 0.9), 0.1, P.v * 0.65, rr.range(-1, 1), 0.6, 0.5, 0.45, [140, 150, 170], 1.4, 0.35);
    }
    // tunnel exposure
    const inTunnel = seg.tunnel;
    if (this.wasTunnel && !inTunnel) this.exposure = 1;
    this.wasTunnel = inTunnel;
    if (this.exposure > 0) this.exposure = Math.max(0, this.exposure - dt * 1.1);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  camera(dt: number) {
    const P = this.player;
    const r = this.renderer;
    const W = r ? r.W : 640, H = r ? r.H : 360;
    const vr = clamp(P.v / P.spec.vmax, 0, 1.25);
    let fovT = 92 + 16 * vr * vr + (P.nitroOn ? 11 : 0) + (P.boost > 0 ? 4 : 0);
    if (this.phase === 'intro') fovT = 80;
    this.fov = damp(this.fov, fovT, P.nitroOn ? 4 : 2.2, dt);
    const f = W / 2 / Math.tan(((this.fov / 2) * Math.PI) / 180);
    const D = f / PLAYER_SCALE;
    // lateral follow with lag + drift offset
    const driftOff = P.drift.active ? -P.drift.dir * 0.6 : 0;
    this.camX = damp(this.camX, P.x * 0.92 + driftOff, P.drift.active ? 3.5 : 6.5, dt);
    const seg = this.track.seg(P.dist);
    const hy = this.track.heightAt(P.dist);
    const slope = (this.track.heightAt(P.dist + 12) - hy) / 12;
    this.pitch = damp(this.pitch, slope, 3, dt);
    let introK = 0;
    if (this.phase === 'intro') introK = Math.pow(1 - clamp(this.phaseT / 1.6, 0, 1), 2);
    const shk = this.shake * this.shake;
    const sx = (Math.random() - 0.5) * shk * 1.2;
    const sy = (Math.random() - 0.5) * shk * 1.0;
    const rough = P.surface === 'off' ? 0.12 : P.surface === 'rumble' ? 0.05 : 0;
    this.heading += seg.kappa * P.v * dt;
    this.cam.f = f;
    this.cam.z = P.dist - D - introK * 26;
    this.cam.x = this.camX + sx;
    this.cam.y = hy + CAM_H + introK * 9 + sy + (Math.random() - 0.5) * rough;
    this.cam.horizon = H * 0.4 + this.pitch * f * 0.55 + introK * 60;
    this.cam.heading = this.heading + this.camX * 0.004;
    this.cam.lateral = this.camX;
    this.cam.drawDist = this.drawDistMax;
    // set draw z for cars
    for (const c of this.all) c.z = this.cam.z + this.wrapRel(c.dist - this.cam.z);
    if (this.ghost) this.ghost.z = this.cam.z + this.wrapRel(this.ghost.dist - this.cam.z);
  }

  wrapRel(d: number) {
    if (this.track.endless) return d;
    const L = this.track.length;
    return ((d % L) + L) % L;
  }

  /** attract-mode races make no engine/environment sound */
  silent = false;
  audioUpdate(dt: number) {
    if (!audio.ready || this.silent) return;
    const P = this.player;
    if (!this.engine) this.startAudio();
    const paused = this.paused;
    this.engine?.set({ rpm: P.rpm, throttle: paused ? 0 : P.throttle, load: P.throttle, speed: P.v, nitro: P.nitroOn, gear: P.gear }, paused ? 0 : 1, dt);
    // nearest rival engine for pass-by audio
    if (this.rivalEngine) {
      let best: Car | null = null, bd = 1e9;
      for (const c of this.cars) {
        if (c === P) continue;
        const dz = this.wrapDz(c.dist - P.dist);
        if (Math.abs(dz) < bd) {
          bd = Math.abs(dz);
          best = c;
        }
      }
      if (best) {
        const dz = this.wrapDz(best.dist - P.dist);
        const vol = paused ? 0 : clamp(1 - Math.abs(dz) / 60, 0, 1) ** 2 * 0.55;
        // doppler-ish pitch
        const rel = P.v - best.v;
        const dop = 1 + clamp((dz > 0 ? 1 : -1) * rel * 0.004, -0.15, 0.15);
        this.rivalEngine.set({ rpm: best.rpm * dop, throttle: best.throttle, load: 1, speed: best.v, nitro: best.nitroOn, gear: best.gear }, vol, dt);
        this.rivalEngine.pan.pan.setTargetAtTime(clamp((best.x - P.x) / 6, -0.9, 0.9), audio.ctx.currentTime, 0.05);
      }
    }
    const seg = this.track.seg(P.dist);
    const skid = P.drift.active ? 0.7 + 0.3 * Math.abs(P.steer) : P.spin > 0 ? 1 : P.braking && P.v > 25 ? 0.5 : Math.abs(P.vx) > 6 && P.surface === 'road' ? 0.4 : 0;
    audio.env({
      speed: P.v,
      vmax: P.spec.vmax,
      skid: P.surface === 'off' ? 0 : skid,
      rumble: P.surface === 'rumble' ? 1 : 0,
      offroad: P.surface === 'off' ? 1 : 0,
      scrape: P.wallScrape,
      nitro: P.nitroOn,
      tunnel: seg.tunnel,
      paused,
    });
  }

  // ---------------- render -----------------
  render(r: Renderer) {
    this.renderer = r;
    const tr = this.track;
    // bucket cars into segments
    const segs = tr.segs;
    for (const s of r.vis) if (s) s.cars.length = 0;
    // render road first (computes vis)
    this.cam.headlights = this.theme.night ? 1 : 0;
    r.headX = this.player.x;
    r.render(tr, this.theme, this.cam, this.clock);
    for (let i = 0; i < r.visN; i++) r.vis[i].cars.length = 0;
    const camZ = this.cam.z;
    const maxD = r.visN * SEG;
    const list = this.ghost && this.ghost.dist > -1e8 ? [...this.all, this.ghost] : this.all;
    for (const c of list) {
      const rel = c.z - camZ;
      if (rel < 0 || rel > maxD) continue;
      const n = Math.floor((c.z - r.baseZ) / SEG);
      if (n < 0 || n >= r.visN) continue;
      r.vis[n].cars.push(c);
    }
    // pickups as drawables
    if (this.cfg.mode === 'endless') {
      for (const pk of this.pickups) {
        if (pk.taken) continue;
        const z = camZ + this.wrapRel(pk.dist - camZ);
        const n = Math.floor((z - r.baseZ) / SEG);
        if (n < 0 || n >= r.visN) continue;
        r.vis[n].cars.push(new PickupDraw(z, pk.x, this.clock));
      }
    }
    r.drawSprites();
    this.particles.draw(r);
    r.drawStormVeil();
    void segs;
  }
}

class PickupDraw {
  z: number;
  x: number;
  t: number;
  constructor(z: number, x: number, t: number) {
    this.z = z;
    this.x = x;
    this.t = t;
  }
  draw(r: Renderer, sx: number, sy: number, sc: number, clip: number) {
    const ctx = r.ctx;
    const h = 1.1 * sc, w = 0.8 * sc;
    const bob = Math.sin(this.t * 5) * 0.15 * sc;
    const y = sy - h - 0.4 * sc + bob;
    if (y > clip) return;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, w * 0.7, Math.max(1, w * 0.18), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(this.t * 8);
    const g = ctx.createRadialGradient(sx, y + h / 2, 0, sx, y + h / 2, w * 1.6);
    g.addColorStop(0, 'rgba(120,255,140,0.9)');
    g.addColorStop(1, 'rgba(120,255,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - w * 1.6, y + h / 2 - w * 1.6, w * 3.2, w * 3.2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#d82a2a';
    ctx.fillRect(Math.round(sx - w / 2), Math.round(y), Math.round(w), Math.round(h));
    ctx.fillStyle = '#ff6a5a';
    ctx.fillRect(Math.round(sx - w / 2), Math.round(y), Math.max(1, Math.round(w * 0.25)), Math.round(h));
    ctx.fillStyle = '#2a2a30';
    ctx.fillRect(Math.round(sx - w * 0.2), Math.round(y - h * 0.18), Math.max(1, Math.round(w * 0.4)), Math.max(1, Math.round(h * 0.18)));
    ctx.fillStyle = '#ffe070';
    const fs = Math.max(1, Math.round(w * 0.12));
    ctx.fillRect(Math.round(sx - w * 0.25), Math.round(y + h * 0.4), Math.round(w * 0.5), fs);
  }
}

function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export { START_Z, CAM_H };
