import { Track } from '../game/track';
import { Theme } from '../art/theme';
import { Rng } from '../core/math';
import { put, putX, scatter, ground, rails, chevrons, tunnel, lamps, STEEL, CONCRETE } from './deco';
import { registerEndless } from './endless';

export function buildCoastTrack(th: Theme): Track {
  const t = new Track(7);
  t.name = 'SAPPHIRE COAST';
  const P = th.props;
  const rng = new Rng(42);
  const beachL = [{ tex: 'walk', w: 3 }, { tex: 'sand', w: 22 }, { tex: 'wetsand', w: 5 }, { tex: 'foam', w: 3 }, { tex: 'water', w: Infinity }];
  const landR = [{ tex: 'shoulder', w: 2 }, { tex: 'grass', w: Infinity }];
  const walkR = [{ tex: 'walk', w: 6 }, { tex: 'grass', w: Infinity }];
  const cliffL = [{ tex: 'shoulder', w: 2.5 }, { tex: 'grass', w: 5 }, { tex: 'sand', w: 6 }, { tex: 'foam', w: 2 }, { tex: 'water', w: Infinity }];
  const sea = [{ tex: 'water', w: Infinity }];
  t.setWidth(7.5, 4);
  t.setGround(beachL, walkR);

  // ---- layout ----
  const mark: Record<string, number> = {};
  const m = (k: string) => (mark[k] = t.segs.length);
  m('start');
  t.straight(70);
  m('sweep1');
  t.curve(80, 650);
  t.straight(40, 6);
  m('hillL');
  t.curve(60, -380, 18);
  m('cliff');
  t.setWidth(6.6, 3);
  t.setGround(cliffL, landR);
  t.curve(44, 300, 6);
  t.curve(50, -260, 4);
  t.curve(40, 330);
  t.straight(20);
  m('tunnel');
  t.straight(16);
  t.curve(40, -900);
  t.straight(10);
  m('tunnelEnd');
  m('descent');
  t.setGround(cliffL, landR);
  t.setWidth(7.5, 4);
  t.straight(70, -28);
  m('bridge');
  t.setGround(sea, sea);
  t.straight(90);
  m('bridgeEnd');
  t.setGround(beachL, landR);
  t.curve(60, 480);
  m('boulevard');
  t.setGround(beachL, walkR);
  t.straight(80, 4);
  m('sweep2');
  t.setGround(beachL, landR);
  t.curve(70, -700, -4);
  m('chicane');
  t.sbend(46, 240);
  t.straight(16);
  m('final');
  t.setGround(beachL, walkR);
  t.curve(40, 900);
  t.straight(40);
  t.finish();
  const N = t.segs.length;

  // ---- features ----
  const tunnelGround = [{ tex: 'walk', w: 1.6 }, { tex: 'tunnelWall', w: Infinity }];
  tunnel(t, mark.tunnel, mark.tunnelEnd, tunnelGround, tunnelGround);
  t.range(mark.bridge, mark.bridgeEnd, (s) => (s.bridge = true));

  // ---- decoration ----
  const palms = [P.palm0, P.palm1, P.palm2, P.palm3];
  // start/finish
  putX(t, 6, 0, P.gantry);
  // beach side (left) along start + boulevard + final
  for (const [a, b] of [
    [0, mark.sweep1 + 80],
    [mark.boulevard, mark.chicane],
    [mark.final, N],
  ]) {
    scatter(t, rng, a, b, -1, palms, { every: 4, jitter: 1, off: [1, 7], scale: [0.85, 1.2] });
    scatter(t, rng, a, b, -1, [P.umb1, P.umb2, P.umb1], { every: 6, jitter: 2, off: [9, 22] });
    scatter(t, rng, a, b, -1, [P.guard], { every: 60, off: [14, 18] });
    scatter(t, rng, a, b, -1, [P.boat, P.boat2], { every: 23, jitter: 6, off: [60, 160], flip: false });
    scatter(t, rng, a, b, -1, [P.dune], { every: 3, off: [3, 20], prob: 0.6 });
  }
  // town side (right)
  scatter(t, rng, 12, mark.sweep1 + 30, 1, [P.bld0, P.bld1, P.bld2, P.bld3, P.bld4], { every: 7, jitter: 1, off: [8, 12], flip: false });
  scatter(t, rng, 0, mark.sweep1 + 60, 1, palms, { every: 5, off: [0.8, 3], scale: [0.9, 1.15] });
  put(t, 40, 1, P.hotel, 16);
  put(t, mark.boulevard + 40, 1, P.hotel, 18);
  scatter(t, rng, mark.boulevard, mark.sweep2, 1, [P.bld0, P.bld2, P.bld4, P.bld1], { every: 8, jitter: 1, off: [9, 14], flip: false });
  scatter(t, rng, mark.boulevard, mark.sweep2, 1, palms, { every: 4, off: [0.8, 2.5] });
  lamps(t, mark.boulevard, mark.sweep2, 8, P.lampL, P.lampR, 0.6, true, 0);
  lamps(t, 0, mark.sweep1, 10, P.lampL, P.lampR, 0.4, false, 0);
  // countryside right
  scatter(t, rng, mark.sweep1 + 30, mark.cliff, 1, [P.tree, P.bush, P.bush2, P.tree, P.palm1], { every: 3, jitter: 1, off: [2, 30] });
  scatter(t, rng, mark.sweep1 + 60, mark.cliff, -1, palms, { every: 5, off: [2, 10] });
  scatter(t, rng, mark.sweep2, mark.final, 1, [P.tree, P.bush, P.bush2, P.palm2, P.tuft], { every: 2, jitter: 1, off: [2, 26] });
  scatter(t, rng, mark.sweep2, mark.final, -1, palms, { every: 5, off: [1, 8] });
  // billboards
  put(t, mark.sweep1 + 20, 1, P.bb1, 4);
  put(t, mark.hillL + 10, 1, P.bb2, 5);
  put(t, mark.boulevard + 10, -1, P.bb3, 3);
  put(t, mark.sweep2 + 40, 1, P.bb1, 4);
  put(t, mark.chicane - 12, -1, P.bb2, 3);
  // cliffs: rocky wall on the right, rail + sea on the left
  rails(t, mark.cliff, mark.tunnel, -1, STEEL());
  scatter(t, rng, mark.hillL + 20, mark.tunnel, 1, [P.cliff, P.rockBig], { every: 3, jitter: 1, off: [1.5, 6] });
  scatter(t, rng, mark.cliff, mark.tunnel, -1, [P.rock, P.tuft], { every: 4, off: [5, 12] });
  put(t, mark.cliff + 30, -1, P.light, 34);
  // tunnel exit descent
  rails(t, mark.descent, mark.bridge, -1, STEEL());
  scatter(t, rng, mark.descent, mark.bridge - 10, 1, [P.rockBig, P.cliff, P.tree], { every: 3, off: [2, 8] });
  // bridge
  rails(t, mark.bridge - 2, mark.bridgeEnd + 2, -1, CONCRETE({ face: [214, 208, 198], top: [240, 236, 228] }));
  rails(t, mark.bridge - 2, mark.bridgeEnd + 2, 1, CONCRETE({ face: [214, 208, 198], top: [240, 236, 228] }));
  for (const k of [18, 58]) {
    put(t, mark.bridge + k, -1, P.towerL, -1.0);
    put(t, mark.bridge + k, 1, P.towerR, -1.0);
  }
  for (let k = 4; k < 90; k += 4) {
    put(t, mark.bridge + k, -1, P.lampL, 0.4);
    put(t, mark.bridge + k, 1, P.lampR, 0.4);
  }
  scatter(t, rng, mark.bridge, mark.bridgeEnd, 0, [P.boat, P.boat2], { every: 12, jitter: 5, off: [40, 140], flip: false });
  // chicane rails
  rails(t, mark.chicane - 4, mark.final, 1, STEEL());
  chevrons(t, P.chevL, P.chevR, 1 / 420, 6);
  return t;
}

// ---- endless highway scenery for the coast theme ----
registerEndless('coast', {
  chevL: 'chevL',
  chevR: 'chevR',
  billboards: ['bb1', 'bb2', 'bb3'],
  zones: [
    {
      left: [{ tex: 'walk', w: 3 }, { tex: 'sand', w: 22 }, { tex: 'wetsand', w: 5 }, { tex: 'foam', w: 3 }, { tex: 'water', w: Infinity }],
      right: [{ tex: 'walk', w: 6 }, { tex: 'grass', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        const palms = [P.palm0, P.palm1, P.palm2, P.palm3];
        scatter(t, rng, a, b, -1, palms, { every: 4, jitter: 1, off: [1, 7], scale: [0.85, 1.2] });
        scatter(t, rng, a, b, -1, [P.umb1, P.umb2], { every: 6, jitter: 2, off: [9, 22] });
        scatter(t, rng, a, b, -1, [P.boat, P.boat2], { every: 25, jitter: 6, off: [60, 160], flip: false });
        scatter(t, rng, a, b, 1, [P.bld0, P.bld1, P.bld2, P.bld3, P.bld4], { every: 8, jitter: 1, off: [9, 14], flip: false });
        scatter(t, rng, a, b, 1, palms, { every: 4, off: [0.8, 2.5] });
        lamps(t, a, b, 10, P.lampL, P.lampR, 0.5, false, 0);
      },
    },
    {
      left: [{ tex: 'shoulder', w: 2 }, { tex: 'grass', w: 14 }, { tex: 'sand', w: 10 }, { tex: 'water', w: Infinity }],
      right: [{ tex: 'shoulder', w: 2 }, { tex: 'grass', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        scatter(t, rng, a, b, 1, [P.tree, P.bush, P.bush2, P.tree, P.palm1, P.tuft], { every: 2, jitter: 1, off: [2, 28] });
        scatter(t, rng, a, b, -1, [P.palm0, P.palm2, P.bush, P.tuft], { every: 4, off: [2, 10] });
      },
    },
    {
      left: [{ tex: 'shoulder', w: 2.5 }, { tex: 'grass', w: 5 }, { tex: 'sand', w: 6 }, { tex: 'foam', w: 2 }, { tex: 'water', w: Infinity }],
      right: [{ tex: 'shoulder', w: 2 }, { tex: 'grass', w: Infinity }],
      decorate: (t, th, rng, a, b) => {
        const P = th.props;
        rails(t, a, b, -1, STEEL());
        scatter(t, rng, a, b, 1, [P.cliff, P.rockBig, P.rockBig], { every: 3, jitter: 1, off: [1.5, 6] });
        scatter(t, rng, a, b, -1, [P.rock, P.tuft], { every: 5, off: [5, 12] });
      },
    },
  ],
});
