// Endless highway: a procedurally generated road that keeps growing ahead of the player.
// Layout gets tighter and narrower with distance; scenery comes from a per-theme recipe.
import { Track, GroundBand, SEG } from '../game/track';
import { Theme } from '../art/theme';
import { Rng } from '../core/math';
import { put, scatter, rails, lamps, STEEL, Side } from './deco';
import type { PropDef } from '../art/props';

export interface EndlessRecipe {
  /** ground presets (left, right) used for scenery zones */
  zones: { left: GroundBand[]; right: GroundBand[]; decorate: (t: Track, th: Theme, rng: Rng, from: number, to: number) => void }[];
  chevL?: string;
  chevR?: string;
  /** decorate a tunnel/feature-less straight between zones */
  billboards?: string[];
}

const recipes = new Map<string, EndlessRecipe>();
export function registerEndless(themeId: string, r: EndlessRecipe) {
  recipes.set(themeId, r);
}

interface GenState {
  rng: Rng;
  zone: number;
  zoneLeft: number; // segments remaining in zone
  zoneStart: number;
  lastDecorated: number;
  sections: number;
}
const state = new WeakMap<Track, GenState>();

function recipeFor(th: Theme): EndlessRecipe {
  return recipes.get(th.id) ?? genericRecipe(th);
}

/** fallback: use whichever vegetation props the theme has */
function genericRecipe(th: Theme): EndlessRecipe {
  const keys = Object.keys(th.props);
  const veg = keys.filter((k) => /tree|palm|pine|bush|maple|cactus|rock/.test(k));
  const tex = Object.keys(th.tex);
  const g = tex.includes('grass') ? 'grass' : tex.includes('sand') ? 'sand' : tex.includes('snow') ? 'snow' : 'shoulder';
  const ground = [{ tex: tex.includes('shoulder') ? 'shoulder' : g, w: 2 }, { tex: g, w: Infinity }];
  return {
    zones: [
      {
        left: ground,
        right: ground,
        decorate: (t, th2, rng, a, b) => {
          const defs = veg.map((k) => th2.props[k]);
          if (defs.length) scatter(t, rng, a, b, 0, defs, { every: 3, jitter: 1, off: [2, 25] });
        },
      },
    ],
    chevL: keys.includes('chevL') ? 'chevL' : undefined,
    chevR: keys.includes('chevR') ? 'chevR' : undefined,
    billboards: keys.filter((k) => /^bb\d/.test(k)),
  };
}

export function makeEndlessTrack(th: Theme, _id: string, seed = (Math.random() * 1e9) | 0): Track {
  const t = new Track(seed);
  t.name = 'ENDLESS HIGHWAY';
  t.endless = true;
  t.laps = 1;
  const rec = recipeFor(th);
  const z0 = rec.zones[0];
  t.setWidth(7.5, 4);
  t.setGround(z0.left, z0.right);
  t.straight(80);
  const st: GenState = { rng: new Rng(seed), zone: 0, zoneLeft: 140, zoneStart: 0, lastDecorated: 0, sections: 0 };
  state.set(t, st);
  // start gantry if theme has one
  if (th.props.gantry) {
    t.segs[6].props.push({ def: th.props.gantry, x: 0 });
  }
  extendEndless(t, th, 2500);
  return t;
}

/** generate road until `upto` meters exist */
export function extendEndless(t: Track, th: Theme, upto: number) {
  const st = state.get(t);
  if (!st) return;
  const rec = recipeFor(th);
  const rng = st.rng;
  while (t.segs.length * SEG < upto + 400) {
    const progress = t.segs.length * SEG; // meters so far
    const diff = Math.min(1, progress / 30000); // 0..1 over 30 km
    // zone switching
    if (st.zoneLeft <= 0) {
      decorateZone(t, th, rec, st, st.zoneStart, t.segs.length);
      st.zone = (st.zone + 1 + rng.int(0, rec.zones.length - 1)) % rec.zones.length;
      st.zoneLeft = rng.int(140, 260);
      st.zoneStart = t.segs.length;
      const z = rec.zones[st.zone];
      t.setGround(z.left, z.right);
    }
    // width: narrows with difficulty, with occasional wide stretches
    const narrow = rng.chance(0.15 + diff * 0.35);
    t.setWidth(narrow ? 6.2 : 7.5, narrow ? 3 : 4);
    const before = t.segs.length;
    const r = rng.next();
    const dy = rng.chance(0.45) ? rng.range(-16, 16) * (0.5 + diff) : 0;
    if (r < 0.22 - diff * 0.1) {
      t.straight(rng.int(30, 70), dy);
    } else if (r < 0.62) {
      const rad = rng.range(900, 420) - diff * rng.range(0, 220);
      t.curve(rng.int(36, 80), rng.chance(0.5) ? rad : -rad, dy);
    } else if (r < 0.84) {
      const rad = rng.range(520, 300) - diff * 90;
      t.sbend(rng.int(50, 90), rng.chance(0.5) ? rad : -rad, dy);
    } else {
      // crest / dip with a gentle bend
      t.road(10, rng.int(16, 30), 10, (rng.chance(0.5) ? 1 : -1) / rng.range(1400, 700), rng.chance(0.5) ? 22 : -18);
    }
    // keep elevation within a sane band
    const y = t.lastY();
    if (Math.abs(y) > 60) t.straight(30, -y * 0.6);
    st.zoneLeft -= t.segs.length - before;
    st.sections++;
    t.length = t.segs.length * SEG;
    // decorate finished parts of the current zone as we go (keeps work per call small)
    if (t.segs.length - st.lastDecorated > 120) {
      decorateZone(t, th, rec, st, Math.max(st.zoneStart, st.lastDecorated), t.segs.length - 20);
    }
  }
  t.length = t.segs.length * SEG;
}

function decorateZone(t: Track, th: Theme, rec: EndlessRecipe, st: GenState, from: number, to: number) {
  from = Math.max(from, st.lastDecorated);
  if (to <= from) return;
  const z = rec.zones[st.zone];
  z.decorate(t, th, st.rng, from, to);
  // chevrons on the outside of sharper curves, guard rails on very sharp ones
  const P = th.props;
  let last = -99;
  for (let i = from; i < to; i++) {
    const s = t.segs[i];
    if (!s || s.tunnel || s.bridge) continue;
    if (Math.abs(s.kappa) > 1 / 520 && i - last > 7 && rec.chevL && rec.chevR) {
      const side: Side = s.kappa > 0 ? -1 : 1;
      put(t, i, side, s.kappa > 0 ? P[rec.chevR] : P[rec.chevL], 0.6);
      last = i;
    }
    if (Math.abs(s.kappa) > 1 / 360 && !s.railL && !s.railR) rails(t, i, i + 1, s.kappa > 0 ? -1 : 1, STEEL());
  }
  if (rec.billboards?.length && st.rng.chance(0.6)) {
    const i = st.rng.int(from, to - 1);
    const bb: PropDef | undefined = P[st.rng.pick(rec.billboards)];
    if (bb) put(t, i, st.rng.chance(0.5) ? 1 : -1, bb, 4);
  }
  st.lastDecorated = to;
}

export { lamps };
