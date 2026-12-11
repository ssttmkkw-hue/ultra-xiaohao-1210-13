// GLACIER RIDGE: grip management. Packed-snow forest climbs, a blue glacier tunnel, a long icy
// causeway across a frozen lake, iced esses on the descent and a snow-walled hairpin.
import { Track } from '../game/track';
import { Theme } from '../art/theme';
import { Rng } from '../core/math';
import { put, putX, scatter, rails, chevrons, tunnel, lamps, WOOD, STEEL, Side } from './deco';
import { registerEndless } from './endless';

export function buildSnowTrack(th: Theme): Track {
  const t = new Track(29);
  t.name = 'GLACIER RIDGE';
  const P = th.props;
  const rng = new Rng(63);
  const forest = [{ tex: 'slush', w: 1.6 }, { tex: 'drift', w: 5 }, { tex: 'snow', w: Infinity }];
  const lake = [{ tex: 'slush', w: 1.2 }, { tex: 'drift', w: 3 }, { tex: 'lakeIce', w: Infinity }];
  const village = [{ tex: 'slush', w: 3 }, { tex: 'snow', w: Infinity }];
  t.setWidth(6.5, 2);
  t.setGround(village, village);

  const mark: Record<string, number> = {};
  const m = (k: string) => (mark[k] = t.segs.length);
  m('start');
  t.straight(50);
  m('climb');
  t.setGround(forest, forest);
  t.curve(70, 500, 14);
  m('esses');
  t.sbend(70, 220, 10);
  t.straight(16, 4);
  m('glacier');
  t.straight(10);
  t.curve(34, -600, 2);
  t.straight(8);
  m('glacierEnd');
  m('lake');
  t.setGround(lake, lake);
  t.straight(20, -4);
  t.curve(84, 900, -2);
  t.straight(24);
  m('lakeEnd');
  t.setGround(forest, forest);
  m('descent');
  t.curve(40, -180, -10);
  t.straight(6, -2);
  t.curve(40, 200, -8);
  m('hairpin');
  t.straight(12, -2);
  t.curve(34, -82, -5);
  m('ridge');
  t.straight(64, 6);
  m('final');
  t.curve(60, 460, -4);
  t.setGround(village, village);
  t.straight(40);
  t.finish();
  const N = t.segs.length;

  // ridge whiteout: spindrift blows across the exposed crest, visibility drops then clears for the final run
  const wa = mark.ridge - 8, wb = mark.final + 14;
  t.range(wa, wb, (s, k) => {
    const u = k / (wb - wa);
    const a = Math.min(1, u / 0.3), b = Math.min(1, (1 - u) / 0.3);
    s.fog = 1 + 3.6 * a * a * (3 - 2 * a) * b * b * (3 - 2 * b);
  });

  // ice: the lake causeway is glazed; the descent esses have icy apexes
  t.range(mark.lake + 6, mark.lakeEnd - 4, (s) => (s.ice = 1));
  t.range(mark.descent + 14, mark.descent + 30, (s) => (s.ice = 0.7));
  t.range(mark.descent + 60, mark.descent + 76, (s) => (s.ice = 0.7));
  const tg = [{ tex: 'slush', w: 1 }, { tex: 'tunnelWall', w: Infinity }];
  tunnel(t, mark.glacier, mark.glacierEnd, tg, tg);

  const pines = [P.pine0, P.pine1, P.pine2, P.pine3, P.pine4];
  putX(t, 6, 0, P.gantry);
  put(t, 16, -1, P.lodge, 6);
  put(t, 30, 1, P.chalet0, 6);
  put(t, 44, -1, P.chalet1, 8);
  lamps(t, 0, mark.climb, 8, P.lampL, P.lampR, 0.4, false, 0);
  scatter(t, rng, 0, mark.climb, 0, [P.bank, P.bank2], { every: 3, off: [0.5, 3] });
  for (const [a, b] of [
    [mark.climb, mark.glacier],
    [mark.lakeEnd, mark.final + 40],
  ]) {
    scatter(t, rng, a, b, 0, pines, { every: 2, jitter: 1, off: [1.5, 10], scale: [0.8, 1.25] });
    scatter(t, rng, a, b, 0, pines, { every: 1, jitter: 1, off: [10, 34], scale: [0.9, 1.35] });
    scatter(t, rng, a, b, 0, pines, { every: 2, off: [34, 70], scale: [1.1, 1.6] });
    scatter(t, rng, a, b, 0, [P.bank, P.bank2, P.rock], { every: 3, off: [0.3, 3] });
  }
  put(t, mark.climb + 20, 1, P.bb1, 3);
  put(t, mark.ridge + 10, -1, P.bb2, 3);
  // glacier approach: seracs and cliffs
  scatter(t, rng, mark.glacier - 14, mark.glacier, 0, [P.serac, P.cliff], { every: 2, off: [1, 5] });
  scatter(t, rng, mark.glacierEnd, mark.glacierEnd + 8, 0, [P.serac, P.cliff], { every: 2, off: [1, 5] });
  // frozen lake: open, glittering, snow-fence edged, distant seracs
  put(t, mark.lake + 2, 1, P.iceSign, 1);
  put(t, mark.lake + 2, -1, P.iceSign, 1);
  for (let i = mark.lake; i < mark.lakeEnd; i += 2) {
    put(t, i, -1, P.fence, 0.8);
    put(t, i, 1, P.fence, 0.8);
  }
  scatter(t, rng, mark.lake, mark.lakeEnd, 0, [P.serac, P.rockBig], { every: 10, jitter: 4, off: [50, 120] });
  scatter(t, rng, mark.lake, mark.lakeEnd, 0, pines, { every: 6, off: [120, 160], scale: [1.4, 1.8] });
  // descent: wooden rails on the drop side, cliffs inside
  rails(t, mark.descent, mark.hairpin, 1, WOOD({ face: [110, 76, 50] }));
  scatter(t, rng, mark.descent, mark.hairpin, -1, [P.cliff, P.rockBig], { every: 4, off: [2, 6] });
  put(t, mark.descent + 10, 1, P.iceSign, 1);
  put(t, mark.descent + 56, -1, P.iceSign, 1);
  // hairpin: snow walls
  const side: Side = -1;
  scatter(t, rng, mark.hairpin, mark.ridge, side, [P.cliff, P.rockBig], { every: 2, off: [1, 4] });
  rails(t, mark.hairpin, mark.ridge, -side as Side, STEEL());
  // ridge: gondola line marching across the slope
  for (let i = mark.ridge; i < mark.final; i += 14) put(t, i, 1, P.gondola, 18);
  chevrons(t, P.chevL, P.chevR, 1 / 300, 6);
  void N;
  return t;
}

registerEndless('snow', {
  chevL: 'chevL',
  chevR: 'chevR',
  billboards: ['bb1', 'bb2'],
  zones: [
    {
      left: [{ tex: 'slush', w: 1.6 }, { tex: 'drift', w: 5 }, { tex: 'snow', w: Infinity }],
      right: [{ tex: 'slush', w: 1.6 }, { tex: 'drift', w: 5 }, { tex: 'snow', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        const pines = [P.pine0, P.pine1, P.pine2, P.pine3, P.pine4];
        scatter(t, rng, a, b, 0, pines, { every: 2, jitter: 1, off: [1.5, 10], scale: [0.8, 1.25] });
        scatter(t, rng, a, b, 0, pines, { every: 1, jitter: 1, off: [10, 40], scale: [0.9, 1.35] });
        scatter(t, rng, a, b, 0, [P.bank, P.bank2], { every: 3, off: [0.3, 3] });
      },
    },
    {
      left: [{ tex: 'slush', w: 1.2 }, { tex: 'drift', w: 3 }, { tex: 'lakeIce', w: Infinity }],
      right: [{ tex: 'slush', w: 1.2 }, { tex: 'drift', w: 3 }, { tex: 'lakeIce', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        t.range(a + 8, b - 8, (s) => (s.ice = 0.8));
        for (let i = a; i < b; i += 3) {
          put(t, i, -1, P.fence, 0.8);
          put(t, i, 1, P.fence, 0.8);
        }
        scatter(t, rng, a, b, 0, [P.serac, P.rockBig], { every: 10, jitter: 4, off: [50, 120] });
      },
    },
  ],
});
