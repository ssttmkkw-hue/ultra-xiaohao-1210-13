// MAPLE PASS: a technical mountain pass. Climbing S-bends, two hairpins built for drifting,
// a summit with a lake view, a rock tunnel, a long downhill sweeper and a wooden gorge bridge.
import { Track } from '../game/track';
import { Theme } from '../art/theme';
import { Rng } from '../core/math';
import { put, putX, scatter, rails, chevrons, tunnel, lamps, WOOD, STEEL, Side } from './deco';
import { registerEndless } from './endless';

export function buildAutumnTrack(th: Theme): Track {
  const t = new Track(11);
  t.name = 'MAPLE PASS';
  const P = th.props;
  const rng = new Rng(77);
  const forest = [{ tex: 'shoulder', w: 1.5 }, { tex: 'leaves', w: 6 }, { tex: 'grass', w: Infinity }];
  const forestL = [{ tex: 'dirt', w: 1.2 }, { tex: 'leaves', w: 8 }, { tex: 'grass', w: Infinity }];
  const lake = [{ tex: 'shoulder', w: 1.5 }, { tex: 'grass', w: 8 }, { tex: 'dirt', w: 3 }, { tex: 'water', w: Infinity }];
  const gorge = [{ tex: 'chasm', w: 34 }, { tex: 'leaves', w: Infinity }];
  const town = [{ tex: 'stone', w: 4 }, { tex: 'leaves', w: Infinity }];
  t.setWidth(6, 2);
  t.setGround(town, town);

  const mark: Record<string, number> = {};
  const m = (k: string) => (mark[k] = t.segs.length);
  m('start');
  t.straight(50);
  m('climb');
  t.setGround(forestL, forest);
  t.curve(56, 420, 10);
  m('s1');
  t.sbend(64, 150, 16);
  t.straight(16, 4);
  m('hp1');
  t.curve(38, -68, 7);
  t.straight(26, 8);
  m('hp2');
  t.curve(38, 72, 7);
  t.straight(18, 5);
  m('summit');
  t.setGround(forestL, lake);
  t.straight(44, 2);
  m('lake');
  t.curve(70, -320, -16);
  t.straight(20, -4);
  m('tunnel');
  t.setWidth(6, 2);
  t.straight(12);
  t.curve(40, 480, -3);
  t.straight(10);
  m('tunnelEnd');
  t.setGround(forestL, forest);
  m('sweep');
  t.curve(84, -250, -22);
  m('double');
  t.curve(46, 118, -5);
  t.straight(10);
  t.curve(40, 105, -4);
  m('bridge');
  t.setGround(gorge, gorge);
  t.straight(44, -2);
  m('bridgeEnd');
  t.setGround(forestL, forest);
  m('esses');
  t.sbend(56, 200);
  m('last');
  t.curve(34, -92);
  t.setGround(town, town);
  m('final');
  t.straight(40);
  t.finish();
  const N = t.segs.length;

  const tunnelGround = [{ tex: 'shoulder', w: 1.2 }, { tex: 'tunnelWall', w: Infinity }];
  tunnel(t, mark.tunnel, mark.tunnelEnd, tunnelGround, tunnelGround);
  t.range(mark.bridge, mark.bridgeEnd, (s) => (s.bridge = true));

  const maples = [P.maple0, P.maple1, P.maple2, P.maple3, P.maple4, P.maple5];
  const pines = [P.pine0, P.pine1, P.pine2];
  // start village
  putX(t, 6, 0, P.gantry);
  put(t, 18, 1, P.lodge, 6);
  put(t, 34, -1, P.cabin0, 7);
  scatter(t, rng, 0, mark.climb, 0, maples, { every: 4, off: [1, 4] });
  lamps(t, 0, mark.climb, 9, P.lampL, P.lampR, 0.4, false, 0);
  put(t, mark.climb - 8, 1, P.bb1, 3);
  // forest
  for (const [a, b] of [
    [mark.climb, mark.summit],
    [mark.sweep, mark.bridge],
    [mark.bridgeEnd, mark.final],
  ]) {
    scatter(t, rng, a, b, 0, maples, { every: 2, jitter: 1, off: [1, 9], scale: [0.85, 1.25] });
    scatter(t, rng, a, b, 0, [...maples, ...pines], { every: 1, jitter: 1, off: [10, 30], scale: [0.9, 1.3] });
    scatter(t, rng, a, b, 0, [...maples, ...pines, ...pines], { every: 2, jitter: 1, off: [30, 70], scale: [1.1, 1.6] });
    scatter(t, rng, a, b, 0, [P.bush, P.bush2, P.tuft], { every: 3, off: [0.5, 4] });
  }
  // cliffs on the uphill side of the hairpins, wooden rails on the drop side
  const hp = (from: number, to: number, inside: Side) => {
    scatter(t, rng, from - 6, to + 4, inside, [P.cliff, P.rockBig], { every: 3, jitter: 1, off: [1.5, 5] });
    rails(t, from - 4, to + 4, -inside as Side, WOOD());
  };
  hp(mark.hp1, mark.hp1 + 40, -1);
  hp(mark.hp2, mark.hp2 + 40, 1);
  put(t, mark.hp1 - 14, 1, P.bb2, 2);
  // summit + lake
  put(t, mark.summit + 4, 1, P.alt, 1);
  scatter(t, rng, mark.summit, mark.tunnel, -1, pines, { every: 3, off: [1, 12] });
  scatter(t, rng, mark.summit, mark.tunnel, -1, [P.rockBig, P.cliff], { every: 7, off: [6, 14] });
  scatter(t, rng, mark.summit, mark.tunnel, 1, [P.maple1, P.maple2, P.tuft], { every: 5, off: [1, 5] });
  rails(t, mark.lake, mark.tunnel, 1, WOOD());
  put(t, mark.lake + 20, 1, P.cabin1, 16);
  put(t, mark.lake + 50, 1, P.cabin2, 18);
  // sweep: cliffs inside, rails outside
  scatter(t, rng, mark.sweep, mark.double, -1, [P.rockBig, P.cliff], { every: 4, off: [2, 7] });
  rails(t, mark.sweep, mark.double, 1, WOOD());
  rails(t, mark.double, mark.bridge, -1, STEEL({ face: [150, 140, 128], top: [200, 190, 176] }));
  // bridge: timber truss rails
  rails(t, mark.bridge - 2, mark.bridgeEnd + 2, -1, WOOD({ h: 1.1, off: 0.3, postEvery: 1 }));
  rails(t, mark.bridge - 2, mark.bridgeEnd + 2, 1, WOOD({ h: 1.1, off: 0.3, postEvery: 1 }));
  // gorge walls: cliffs and treetops rising from far below beyond the chasm
  scatter(t, rng, mark.bridge - 6, mark.bridgeEnd + 6, 0, [P.cliff, P.rockBig], { every: 3, jitter: 1, off: [30, 38], scale: [1.1, 1.5] });
  scatter(t, rng, mark.bridge, mark.bridgeEnd, 0, [...pines, ...maples], { every: 2, off: [40, 70], scale: [1.2, 1.6] });
  // final village
  put(t, mark.final + 10, -1, P.cabin1, 6);
  scatter(t, rng, mark.final, N, 0, maples, { every: 4, off: [1, 5] });
  chevrons(t, P.chevL, P.chevR, 1 / 260, 5);
  return t;
}

registerEndless('autumn', {
  chevL: 'chevL',
  chevR: 'chevR',
  billboards: ['bb1', 'bb2'],
  zones: [
    {
      left: [{ tex: 'dirt', w: 1.2 }, { tex: 'leaves', w: 8 }, { tex: 'grass', w: Infinity }],
      right: [{ tex: 'shoulder', w: 1.5 }, { tex: 'leaves', w: 6 }, { tex: 'grass', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        const maples = [P.maple0, P.maple1, P.maple2, P.maple3, P.maple4, P.maple5];
        scatter(t, rng, a, b, 0, maples, { every: 2, jitter: 1, off: [1, 9], scale: [0.85, 1.25] });
        scatter(t, rng, a, b, 0, [...maples, P.pine0, P.pine1], { every: 3, off: [10, 30] });
      },
    },
    {
      left: [{ tex: 'dirt', w: 1.2 }, { tex: 'leaves', w: 8 }, { tex: 'grass', w: Infinity }],
      right: [{ tex: 'shoulder', w: 1.5 }, { tex: 'grass', w: 8 }, { tex: 'dirt', w: 3 }, { tex: 'water', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        scatter(t, rng, a, b, -1, [P.pine0, P.pine1, P.pine2], { every: 3, off: [1, 12] });
        scatter(t, rng, a, b, -1, [P.rockBig, P.cliff], { every: 8, off: [6, 14] });
        rails(t, a, b, 1, WOOD());
      },
    },
  ],
});
