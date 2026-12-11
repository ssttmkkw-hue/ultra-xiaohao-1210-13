// MIRAGE CANYON: the fastest track. Long straights with blind crests, a sandstorm where visibility
// collapses, a narrow red-rock canyon with a natural arch, and a salt-flat straight made for nitro.
import { Track } from '../game/track';
import { Theme } from '../art/theme';
import { Rng, smooth, clamp } from '../core/math';
import { put, putX, scatter, rails, chevrons, STEEL } from './deco';
import { registerEndless } from './endless';

export function buildDesertTrack(th: Theme): Track {
  const t = new Track(23);
  t.name = 'MIRAGE CANYON';
  const P = th.props;
  const rng = new Rng(55);
  const desert = [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 30 }, { tex: 'dune', w: Infinity }];
  const flats = [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 6 }, { tex: 'hardpan', w: Infinity }];
  const canyon = [{ tex: 'redrock', w: 3 }, { tex: 'sand', w: Infinity }];
  t.setWidth(7.5, 4);
  t.setGround(desert, desert);

  const mark: Record<string, number> = {};
  const m = (k: string) => (mark[k] = t.segs.length);
  m('start');
  t.straight(60);
  m('crests');
  t.straight(80, 22);
  t.straight(80, -22);
  m('sweep');
  t.curve(120, 1400);
  m('poles');
  t.straight(100, 6);
  m('storm');
  t.straight(60);
  t.curve(80, -900, -4);
  t.straight(60);
  m('stormEnd');
  m('canyon');
  t.setWidth(6.5, 3);
  t.setGround(canyon, canyon);
  t.curve(50, 320, 6);
  t.curve(50, -300);
  m('arch');
  t.straight(20);
  m('archEnd');
  t.curve(40, 360, -4);
  m('flats');
  t.setWidth(7.5, 4);
  t.setGround(flats, flats);
  t.straight(130, -8);
  m('rollers');
  t.setGround(desert, desert);
  t.road(10, 20, 10, 0, 14);
  t.road(10, 20, 10, 0, -14);
  t.road(10, 20, 10, 1 / 1600, 12);
  t.road(10, 20, 10, 0, -12);
  m('final');
  t.curve(90, -1100);
  t.straight(60);
  t.finish();
  const N = t.segs.length;

  // sandstorm: visibility ramps down then back up
  const sa = mark.storm - 20, sb = mark.stormEnd + 20;
  t.range(sa, sb, (s, k) => {
    const u = k / (sb - sa);
    s.fog = 1 + 6.5 * smooth(clamp(u / 0.25, 0, 1)) * (1 - smooth(clamp((u - 0.75) / 0.25, 0, 1)));
  });
  putX(t, mark.arch + 8, 0, P.arch);

  const cacti = [P.cactus0, P.cactus1, P.cactus2, P.cactus3];
  putX(t, 6, 0, P.gantry);
  put(t, 16, 1, P.gas, 6);
  put(t, 40, -1, P.motel, 8);
  put(t, 54, 1, P.town, 2);
  // open desert
  for (const [a, b] of [
    [0, mark.canyon],
    [mark.rollers, N],
  ]) {
    scatter(t, rng, a, b, 0, cacti, { every: 4, jitter: 2, off: [2, 30], prob: 0.7 });
    scatter(t, rng, a, b, 0, [P.weed, P.scrub, P.tuft, P.rock], { every: 3, off: [1, 20] });
    scatter(t, rng, a, b, 0, [P.rockBig, P.spire], { every: 16, jitter: 5, off: [30, 70], prob: 0.6 });
    scatter(t, rng, a, b, 0, [P.mesa], { every: 40, jitter: 10, off: [90, 160], flip: false });
  }
  // telephone line along the right side
  for (let i = mark.crests; i < mark.canyon; i += 9) put(t, i, 1, P.pole, 5);
  for (let i = mark.rollers; i < N; i += 9) put(t, i, 1, P.pole, 5);
  put(t, mark.crests + 30, -1, P.bb1, 4);
  put(t, mark.sweep + 50, 1, P.bb2, 6);
  put(t, mark.poles + 50, -1, P.bb3, 4);
  put(t, mark.storm - 24, 1, P.warn, 1);
  put(t, mark.storm - 24, -1, P.warn, 1);
  // canyon walls
  scatter(t, rng, mark.canyon - 10, mark.flats + 6, 0, [P.wall, P.wall, P.rockBig], { every: 3, jitter: 1, off: [1.2, 4] });
  scatter(t, rng, mark.canyon - 10, mark.flats + 6, 0, [P.spire, P.wall], { every: 5, jitter: 2, off: [14, 30] });
  rails(t, mark.canyon, mark.flats, -1, STEEL({ face: [168, 150, 136], top: [220, 200, 180] }));
  rails(t, mark.canyon, mark.flats, 1, STEEL({ face: [168, 150, 136], top: [220, 200, 180] }));
  // salt flats: almost nothing, a few distant spires = pure speed
  scatter(t, rng, mark.flats, mark.rollers, 0, [P.spire, P.rockBig], { every: 14, jitter: 5, off: [60, 140] });
  scatter(t, rng, mark.flats, mark.rollers, 0, [P.tuft], { every: 6, off: [2, 8] });
  chevrons(t, P.chevL, P.chevR, 1 / 700, 7);
  return t;
}

registerEndless('desert', {
  chevL: 'chevL',
  chevR: 'chevR',
  billboards: ['bb1', 'bb2', 'bb3'],
  zones: [
    {
      left: [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 30 }, { tex: 'dune', w: Infinity }],
      right: [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 30 }, { tex: 'dune', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        scatter(t, rng, a, b, 0, [P.cactus0, P.cactus1, P.cactus2, P.cactus3], { every: 4, jitter: 2, off: [2, 30], prob: 0.7 });
        scatter(t, rng, a, b, 0, [P.weed, P.scrub, P.tuft, P.rock], { every: 3, off: [1, 20] });
        scatter(t, rng, a, b, 0, [P.mesa], { every: 40, jitter: 10, off: [90, 160], flip: false });
        for (let i = a; i < b; i += 9) put(t, i, 1, P.pole, 5);
      },
    },
    {
      left: [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 6 }, { tex: 'hardpan', w: Infinity }],
      right: [{ tex: 'shoulder', w: 2 }, { tex: 'sand', w: 6 }, { tex: 'hardpan', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        scatter(t, rng, a, b, 0, [P.spire, P.rockBig], { every: 14, jitter: 5, off: [60, 140] });
      },
    },
  ],
});
