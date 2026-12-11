// Track registry and asset loading (themes, tracks, car sprites) with caching.
import { Theme } from '../art/theme';
import { Track } from '../game/track';
import { buildCoast } from '../art/themes/coast';
import { buildCoastTrack } from './coast';
import { buildAutumn } from '../art/themes/autumn';
import { buildAutumnTrack } from './autumn';
import { buildCity } from '../art/themes/city';
import { buildCityTrack } from './city';
import { buildDesert } from '../art/themes/desert';
import { buildDesertTrack } from './desert';
import { buildSnow } from '../art/themes/snow';
import { buildSnowTrack } from './snow';
import { buildCarSprites, CarSpriteSet } from '../art/carSprites';
import { CARS, CarSpec, RIVAL_PAINTS, TRAFFIC_PAINTS } from '../game/cars';
import { Rng } from '../core/math';

export interface TrackInfo {
  id: string;
  name: string;
  sub: string;
  desc: string;
  laps: number;
  traffic: number;
  difficulty: number; // 1..5
  theme: () => Theme;
  build: (th: Theme) => Track;
}

export const TRACKS: TrackInfo[] = [
  { id: 'coast', name: 'SAPPHIRE COAST', sub: 'SUMMER SEASIDE', desc: 'Fast beach boulevards, a cliff tunnel and the great sea bridge.', laps: 3, traffic: 0.9, difficulty: 1, theme: buildCoast, build: buildCoastTrack },
  { id: 'autumn', name: 'MAPLE PASS', sub: 'GOLDEN HOUR MOUNTAIN PASS', desc: 'Climbing esses, two drift hairpins, a summit lake and a timber gorge bridge.', laps: 3, traffic: 0.35, difficulty: 3, theme: buildAutumn, build: buildAutumnTrack },
  { id: 'city', name: 'MIDNIGHT METRO', sub: 'RAIN-SOAKED DOWNTOWN', desc: 'Neon avenues, right-angle corners, an underpass and the elevated expressway. Heavy traffic.', laps: 3, traffic: 1.35, difficulty: 3, theme: buildCity, build: buildCityTrack },
  { id: 'desert', name: 'MIRAGE CANYON', sub: 'SUNSET DESERT HIGHWAY', desc: 'Flat-out straights and blind crests, a blinding sandstorm and a red-rock canyon. Save nitro for the salt flats.', laps: 2, traffic: 0.6, difficulty: 2, theme: buildDesert, build: buildDesertTrack },
  { id: 'snow', name: 'GLACIER RIDGE', sub: 'ALPINE SNOW AND ICE', desc: 'Packed snow, a blue glacier tunnel and a glazed frozen-lake causeway. Smooth inputs keep you on the road.', laps: 3, traffic: 0.3, difficulty: 4, theme: buildSnow, build: buildSnowTrack },
];

export function registerTrack(t: TrackInfo) {
  if (!TRACKS.find((x) => x.id === t.id)) TRACKS.push(t);
}

const themeCache = new Map<string, Theme>();
const trackCache = new Map<string, Track>();
const spriteCache = new Map<string, CarSpriteSet>();

export function getTheme(info: TrackInfo): Theme {
  let th = themeCache.get(info.id);
  if (!th) {
    th = info.theme();
    themeCache.set(info.id, th);
  }
  return th;
}
export function getTrack(info: TrackInfo): Track {
  let t = trackCache.get(info.id);
  if (!t) {
    t = info.build(getTheme(info));
    trackCache.set(info.id, t);
  }
  return t;
}

export function carSprites(model: string, paint: any, th: Theme, scale: number, phases: number, steps: number): CarSpriteSet {
  const key = [model, JSON.stringify(paint), th.id, scale, phases, steps].join('|');
  let s = spriteCache.get(key);
  if (!s) {
    s = buildCarSprites(model, paint, th.carLight, scale, { phases, steps });
    spriteCache.set(key, s);
  }
  return s;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export interface Loaded {
  theme: Theme;
  track: Track;
  sprites: { player: CarSpriteSet; rivals: CarSpriteSet[]; rivalSpecs: CarSpec[]; traffic: CarSpriteSet[] };
}

/** Build everything needed for a race, yielding so a loading bar can animate. */
export async function loadRace(trackId: string, carId: string, rivals: number, traffic: boolean, progress: (p: number, label: string) => void, trackOverride?: Track, seed = 1): Promise<Loaded> {
  const info = TRACKS.find((t) => t.id === trackId) ?? TRACKS[0];
  progress(0.02, 'PAINTING SCENERY');
  await tick();
  const theme = getTheme(info);
  progress(0.25, 'LAYING ASPHALT');
  await tick();
  const track = trackOverride ?? getTrack(info);
  progress(0.35, 'PREPARING CARS');
  await tick();
  const spec = CARS.find((c) => c.id === carId) ?? CARS[0];
  const player = carSprites(spec.model, spec.paint, theme, 50, 2, 9);
  const rng = new Rng(seed * 31 + 7);
  const rivalSpecs: CarSpec[] = [];
  const rivalSets: CarSpriteSet[] = [];
  // rivals: distribute the 4 models, alternate paints
  const models = CARS.map((c) => c.id);
  for (let i = 0; i < rivals; i++) {
    const base = CARS.find((c) => c.id === models[(i + 1) % models.length])!;
    const paints = RIVAL_PAINTS[base.id];
    const paint = paints[Math.floor(i / models.length) % paints.length];
    rivalSpecs.push({ ...base, paint });
    progress(0.35 + (0.45 * i) / Math.max(1, rivals), 'PREPARING CARS');
    await tick();
    rivalSets.push(carSprites(base.model, paint, theme, 50, 2, 6));
  }
  const trafficSets: CarSpriteSet[] = [];
  if (traffic) {
    const models2 = ['sedan', 'hatch', 'van', 'sedan', 'truck', 'hatch'];
    for (let i = 0; i < models2.length; i++) {
      progress(0.8 + (0.18 * i) / models2.length, 'SPAWNING TRAFFIC');
      await tick();
      const c = TRAFFIC_PAINTS[(i * 3 + Math.floor(rng.next() * 3)) % TRAFFIC_PAINTS.length];
      trafficSets.push(carSprites(models2[i], { body: c, lower: '#2a2a30', accent: i === 4 ? '#2a5aa0' : '#ffffff' }, theme, 50, 1, 4));
    }
  }
  progress(1, 'READY');
  return { theme, track, sprites: { player, rivals: rivalSets, rivalSpecs, traffic: trafficSets } };
}
