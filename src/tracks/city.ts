// MIDNIGHT METRO: downtown avenues with right-angle corners, an underpass, an elevated expressway
// over the glowing street grid, an off-ramp to the harbor and a tight chicane back to the finish.
import { Track } from '../game/track';
import { Theme } from '../art/theme';
import { Rng } from '../core/math';
import { put, putX, scatter, rails, chevrons, tunnel, lamps, CONCRETE, STEEL } from './deco';
import { registerEndless } from './endless';

export function buildCityTrack(th: Theme): Track {
  const t = new Track(19);
  t.name = 'MIDNIGHT METRO';
  const P = th.props;
  const rng = new Rng(91);
  const street = [{ tex: 'walk', w: 5 }, { tex: 'plaza', w: Infinity }];
  const below = [{ tex: 'cityBelow', w: Infinity }];
  const harborL = [{ tex: 'walk', w: 4 }, { tex: 'plaza', w: 3 }, { tex: 'water', w: Infinity }];
  t.setWidth(8, 4);
  t.setGround(street, street);

  const mark: Record<string, number> = {};
  const m = (k: string) => (mark[k] = t.segs.length);
  m('start');
  t.straight(64);
  m('t1');
  t.curve(34, 100);
  m('shops');
  t.straight(44);
  m('t2');
  t.curve(32, -92);
  t.straight(10);
  m('under');
  t.straight(8, -5);
  t.curve(34, 320, -1);
  t.straight(10, 6);
  m('underEnd');
  m('ramp');
  t.curve(30, 420, 12);
  m('express');
  t.setGround(below, below);
  t.straight(30, 4);
  t.curve(90, -620, 2);
  t.straight(36);
  t.curve(64, 420);
  t.straight(20, -2);
  m('offramp');
  t.curve(40, -260, -15);
  m('harbor');
  t.setGround(harborL, street);
  t.straight(50);
  t.sbend(52, 190);
  t.straight(20);
  m('t3');
  t.setGround(street, street);
  t.curve(32, 95);
  m('downtown2');
  t.straight(34);
  m('chicane');
  t.sbend(40, 130);
  t.straight(10);
  m('t4');
  t.curve(30, -110);
  m('final');
  t.straight(50);
  t.finish();
  const N = t.segs.length;

  const tg = [{ tex: 'walk', w: 1.2 }, { tex: 'tunnelWall', w: Infinity }];
  tunnel(t, mark.under, mark.underEnd, tg, tg);
  t.range(mark.express, mark.offramp + 10, (s) => (s.bridge = true));

  const towers = [P.tower0, P.tower1, P.tower2, P.tower3, P.tower4, P.tower5];
  const shops = [P.shop0, P.shop1, P.shop2, P.shop3];
  const blades = [P.blade0, P.blade1, P.blade2, P.blade3, P.blade4];
  putX(t, 6, 0, P.gantry);
  // downtown blocks: shops at street level, towers behind, neon blades on the sidewalk
  const downtown = (a: number, b: number) => {
    scatter(t, rng, a, b, 0, shops, { every: 4, jitter: 1, off: [5.5, 7], flip: false });
    scatter(t, rng, a, b, 0, towers, { every: 5, jitter: 2, off: [16, 26], flip: false });
    scatter(t, rng, a, b, 0, towers, { every: 6, jitter: 2, off: [34, 60], flip: false, scale: [1.1, 1.4] });
    scatter(t, rng, a, b, 0, blades, { every: 7, jitter: 2, off: [3.6, 4.4], prob: 0.7, flip: false });
    scatter(t, rng, a, b, 0, [P.tree0, P.tree1], { every: 6, off: [1.4, 2.2], prob: 0.5 });
    lamps(t, a, b, 6, P.lampL, P.lampR, 0.6, true, 0.85);
  };
  downtown(0, mark.under - 4);
  downtown(mark.t3, N);
  put(t, mark.t1 - 10, -1, P.bb1, 4);
  put(t, mark.shops + 20, 1, P.bb2, 4);
  put(t, mark.downtown2 + 10, -1, P.bb3, 4);
  // underpass approach walls
  rails(t, mark.under - 12, mark.under, -1, CONCRETE({ h: 1.4, face: [70, 70, 80], top: [96, 96, 106] }));
  rails(t, mark.under - 12, mark.under, 1, CONCRETE({ h: 1.4, face: [70, 70, 80], top: [96, 96, 106] }));
  rails(t, mark.underEnd, mark.express, -1, CONCRETE({ h: 1.2, face: [64, 64, 74], top: [90, 90, 100] }));
  rails(t, mark.underEnd, mark.express, 1, CONCRETE({ h: 1.2, face: [64, 64, 74], top: [90, 90, 100] }));
  // expressway: concrete parapets, lamps, distant towers rising out of the grid
  rails(t, mark.express - 2, mark.offramp + 12, -1, CONCRETE({ h: 1.1, face: [72, 72, 84], top: [104, 104, 116] }));
  rails(t, mark.express - 2, mark.offramp + 12, 1, CONCRETE({ h: 1.1, face: [72, 72, 84], top: [104, 104, 116] }));
  lamps(t, mark.ramp, mark.offramp + 10, 8, P.lampL, P.lampR, 0.2, true, 0.8);
  scatter(t, rng, mark.express, mark.offramp, 0, towers, { every: 5, jitter: 2, off: [28, 90], flip: false, scale: [1.0, 1.5] });
  put(t, mark.offramp - 16, 1, P.exit, 1);
  // harbor: warehouses on the right, water + buoys on the left
  scatter(t, rng, mark.harbor, mark.t3, 1, [P.ware0, P.ware1], { every: 9, jitter: 1, off: [6, 9], flip: false });
  scatter(t, rng, mark.harbor, mark.t3, -1, [P.buoy], { every: 9, jitter: 3, off: [18, 60] });
  lamps(t, mark.harbor, mark.t3, 7, P.lampL, P.lampR, 0.4, false, 0.85);
  rails(t, mark.harbor, mark.t3, -1, STEEL({ face: [90, 94, 104], top: [130, 134, 144] }));
  rails(t, mark.chicane - 4, mark.t4 + 20, 1, CONCRETE({ face: [70, 70, 80], top: [96, 96, 106] }));
  return t;
}

registerEndless('city', {
  billboards: ['bb1', 'bb2', 'bb3'],
  zones: [
    {
      left: [{ tex: 'walk', w: 5 }, { tex: 'plaza', w: Infinity }],
      right: [{ tex: 'walk', w: 5 }, { tex: 'plaza', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        scatter(t, rng, a, b, 0, [P.shop0, P.shop1, P.shop2, P.shop3], { every: 4, jitter: 1, off: [5.5, 7], flip: false });
        scatter(t, rng, a, b, 0, [P.tower0, P.tower1, P.tower2, P.tower3, P.tower4, P.tower5], { every: 5, jitter: 2, off: [16, 30], flip: false });
        scatter(t, rng, a, b, 0, [P.blade0, P.blade1, P.blade2, P.blade3, P.blade4], { every: 8, jitter: 2, off: [3.6, 4.4], prob: 0.7, flip: false });
        lamps(t, a, b, 6, P.lampL, P.lampR, 0.6, true, 0.85);
      },
    },
    {
      left: [{ tex: 'cityBelow', w: Infinity }],
      right: [{ tex: 'cityBelow', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        t.range(a, b, (s) => (s.bridge = true));
        rails(t, a, b, -1, CONCRETE({ h: 1.1, face: [72, 72, 84], top: [104, 104, 116] }));
        rails(t, a, b, 1, CONCRETE({ h: 1.1, face: [72, 72, 84], top: [104, 104, 116] }));
        lamps(t, a, b, 8, P.lampL, P.lampR, 0.2, true, 0.8);
        scatter(t, rng, a, b, 0, [P.tower0, P.tower2, P.tower4], { every: 6, jitter: 2, off: [28, 90], flip: false, scale: [1.0, 1.5] });
      },
    },
  ],
});
