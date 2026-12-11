// Car roster and performance specs.
import type { Paint } from '../art/carModels';

export interface EngineVoice {
  cyl: number; // firing character
  base: number; // base timbre frequency multiplier
  rough: number; // 0..1 grit
  bright: number; // filter brightness
  redline: number;
  idle: number;
  gears: number;
  turbo?: boolean;
  whine?: number; // electric/turbine whine
}

export interface CarSpec {
  id: string;
  model: string;
  name: string;
  tagline: string;
  desc: string;
  paint: Paint;
  vmax: number; // m/s
  accel: number; // m/s^2 at launch
  accelCurve: number; // exponent (higher = keeps pulling near top)
  brake: number; // m/s^2
  grip: number; // lateral m/s^2
  steer: number; // lateral responsiveness multiplier
  highSpeedGrip: number; // multiplier applied near vmax (instability <1)
  mass: number; // collision weight
  driftGrip: number; // inward grip multiplier during drift
  driftScrub: number; // speed loss during drift (m/s^2)
  voice: EngineVoice;
  stats: { speed: number; accel: number; handling: number; grip: number; weight: number }; // UI 1..10
}

const kmh = (k: number) => k / 3.6;

export const CARS: CarSpec[] = [
  {
    id: 'vela',
    model: 'vela',
    name: 'VELA GT',
    tagline: 'BALANCED ARCADE LEGEND',
    desc: 'Mid-engine classic. Forgiving, stable, quick everywhere.',
    paint: { body: '#d81e2a', lower: '#a8141e', accent: '#f4f4f4' },
    vmax: kmh(302),
    accel: 9.4,
    accelCurve: 1.7,
    brake: 30,
    grip: 27,
    steer: 1.0,
    highSpeedGrip: 0.97,
    mass: 1.0,
    driftGrip: 1.38,
    driftScrub: 3.2,
    voice: { cyl: 12, base: 1.0, rough: 0.25, bright: 0.6, redline: 8000, idle: 950, gears: 6 },
    stats: { speed: 7, accel: 7, handling: 7, grip: 7, weight: 5 },
  },
  {
    id: 'kaze',
    model: 'kaze',
    name: 'KAZE R',
    tagline: 'LIGHTWEIGHT CORNER CARVER',
    desc: 'Turbo coupe with a razor front end. Loves twisty roads.',
    paint: { body: '#eef1f4', lower: '#c8ccd4', accent: '#1f5fe0', accent2: '#1b1d22' },
    vmax: kmh(286),
    accel: 9.0,
    accelCurve: 1.9,
    brake: 33,
    grip: 31,
    steer: 1.22,
    highSpeedGrip: 1.0,
    mass: 0.82,
    driftGrip: 1.48,
    driftScrub: 2.6,
    voice: { cyl: 6, base: 1.25, rough: 0.35, bright: 0.8, redline: 8800, idle: 1000, gears: 6, turbo: true },
    stats: { speed: 5, accel: 6, handling: 10, grip: 9, weight: 3 },
  },
  {
    id: 'bruiser',
    model: 'bruiser',
    name: 'BRUISER SS',
    tagline: 'AMERICAN V8 MUSCLE',
    desc: 'Brutal launch and heavy shoulders. Push traffic aside.',
    paint: { body: '#1d1e26', lower: '#141418', accent: '#f07a18' },
    vmax: kmh(296),
    accel: 11.2,
    accelCurve: 1.45,
    brake: 27,
    grip: 24,
    steer: 0.86,
    highSpeedGrip: 0.98,
    mass: 1.45,
    driftGrip: 1.34,
    driftScrub: 3.6,
    voice: { cyl: 8, base: 0.7, rough: 0.6, bright: 0.45, redline: 6800, idle: 750, gears: 5 },
    stats: { speed: 6, accel: 10, handling: 4, grip: 5, weight: 10 },
  },
  {
    id: 'aurora',
    model: 'aurora',
    name: 'AURORA X',
    tagline: 'EXPERIMENTAL HYPERCAR',
    desc: 'Highest top speed in the field. Nervous at the limit.',
    paint: { body: '#6a2fd8', lower: '#2a1650', accent: '#3ff0ff', accent2: '#30303a' },
    vmax: kmh(330),
    accel: 9.6,
    accelCurve: 2.1,
    brake: 31,
    grip: 26,
    steer: 1.04,
    highSpeedGrip: 0.86,
    mass: 0.95,
    driftGrip: 1.36,
    driftScrub: 3.0,
    voice: { cyl: 10, base: 1.4, rough: 0.15, bright: 0.9, redline: 9500, idle: 1100, gears: 7, whine: 0.5 },
    stats: { speed: 10, accel: 8, handling: 6, grip: 6, weight: 4 },
  },
];

export const RIVAL_PAINTS: Record<string, Paint[]> = {
  vela: [
    { body: '#f0c020', lower: '#c89818', accent: '#1a1a1a' },
    { body: '#2a8a4a', lower: '#1c6a36', accent: '#f4f4f4' },
  ],
  kaze: [
    { body: '#2a2c34', lower: '#1c1e24', accent: '#e83030', accent2: '#101014' },
    { body: '#f07818', lower: '#c85a10', accent: '#202020', accent2: '#202020' },
  ],
  bruiser: [
    { body: '#2a4ad8', lower: '#1a34a8', accent: '#f4f4f4' },
    { body: '#c81e3a', lower: '#981428', accent: '#f4f4f4' },
  ],
  aurora: [
    { body: '#e8e8ec', lower: '#a8acb8', accent: '#ff3a8a', accent2: '#30303a' },
    { body: '#18a090', lower: '#0c6a60', accent: '#ffe040', accent2: '#30303a' },
  ],
};

export const RIVAL_NAMES = ['M. ROSSA', 'K. TANAKA', 'J. BLAZE', 'A. NOVAK', 'L. CHEN', 'D. MORGAN', 'S. IVANOV', 'R. SILVA', 'E. FOX', 'T. VEGA'];

export const TRAFFIC_PAINTS = ['#3a6a9a', '#e0b030', '#e8e8e8', '#9a2a2a', '#2a6a4a', '#5a5a64', '#c86a2a', '#8a8ab0', '#e8d8b8', '#30303a'];
