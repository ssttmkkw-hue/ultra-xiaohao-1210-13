// GLACIER RIDGE: bright alpine snow, glittering ice, a blue glacier tunnel and a frozen lake causeway.
import { Theme } from '../theme';
import { Palette, asphalt, lineTex, rumbleTex, gravelTex, snowTex } from '../common';
import { makeTex, PF_ROAD, PF_GROUND, PF_SPARKLE } from '../../gfx/texture';
import { skyStrip, sunImg, cloudLayer, mountainLayer, hillsLayer } from '../sky';
import { pine, bush, rock, Lt, PPM } from '../flora';
import { building, chevronSign, billboard, streetLamp, startGantry, signPost } from '../structures';
import { makeProp, PropDef } from '../props';
import { R, Rng, rectf, line } from '../paint';
import { RGB, hex, ramp } from '../../gfx/color';
import { PixBuf } from '../../gfx/pixbuf';
import { Lighting } from '../carSprites';
import { rockPortal } from './shared';
import { drawTextPix } from '../../ui/fontpix';
import { tfbm, tnoise } from '../../core/math';

const shadeRGB = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export const SNOW_LIGHT: Lighting = {
  light: [-0.4, 0.85, -0.35],
  ambient: hex('#6a7a9a'),
  sun: hex('#ffffff'),
  skyTop: hex('#3a6ac8'),
  skyHorizon: hex('#e8f4ff'),
  ground: hex('#c8d8e8'),
  outline: hex('#0e1220'),
  night: false,
};

/** lattice tower of the ski gondola with a cable to the next tower */
function gondolaTower(): PixBuf {
  const W = Math.round(6 * PPM * 0.5), H = Math.round(22 * PPM * 0.5);
  const pb = new PixBuf(W, H);
  const cx = W / 2;
  const steel = hex('#5a6270');
  for (let y = 4; y < H; y++) {
    const hw = 1 + (y / H) * (W * 0.32);
    pb.setRGB(Math.round(cx - hw), y, steel);
    pb.setRGB(Math.round(cx + hw), y, shadeRGB(steel, 0.7));
    if (y % 6 === 0) for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) pb.setRGB(x, y, shadeRGB(steel, 0.85));
  }
  rectf(pb, 1, 2, W - 2, 2, () => hex('#e8c030'));
  rectf(pb, 2, 0, 2, 2, () => hex('#2a2a30'));
  rectf(pb, W - 4, 0, 2, 2, () => hex('#2a2a30'));
  return pb;
}

export function buildSnow(): Theme {
  const pal = new Palette();
  const rng = new Rng(5005);
  const lt: Lt = { dir: [-0.6, -0.8] };
  const roadC = '#4e5662';
  const [line1, line2, line3] = lineTex(pal, '#f8f8ff', roadC);
  // clear black ice: glassy blue with streaks + glints
  const ice = makeTex(
    pal,
    64,
    64,
    ramp(['#4a6a8a', '#6a90b0', '#9ac0d8', '#c8e4f0'], 6),
    PF_ROAD,
    7,
    (x, y) => {
      const n = tfbm(x / 32, y / 16, 2, 4, 3, 71);
      const streak = tnoise(x * 0.15, y * 1.2, 9.6, 76.8, 72);
      if (tnoise(x * 1.4, y * 1.4, 89.6, 89.6, 73) > 0.95) return -1;
      return 0.45 + (n - 0.5) * 0.6 + (streak - 0.5) * 0.45;
    },
    [{ c: hex('#ffffff'), f: PF_ROAD | PF_SPARKLE }],
    3
  );
  const lakeIce = makeTex(
    pal,
    64,
    64,
    ramp(['#7a9ab8', '#9abcd4', '#c0dcec', '#e4f2fa'], 6),
    PF_GROUND,
    0.6,
    (x, y) => {
      const n = tfbm(x / 16, y / 16, 4, 4, 3, 81);
      const c = tnoise(x / 8, y / 8, 8, 8, 82);
      if (Math.abs(c - 0.5) < 0.025) return 0.05; // cracks
      if (tnoise(x * 1.2, y * 1.2, 76.8, 76.8, 83) > 0.965) return -1;
      return 0.55 + (n - 0.5) * 0.6;
    },
    [{ c: hex('#ffffff'), f: PF_GROUND | PF_SPARKLE }]
  );
  const snow = makeTex(
    pal,
    64,
    64,
    ramp(['#a8b8d0', '#c8d6e8', '#e4ecf6', '#f8fbff'], 7),
    PF_GROUND,
    1.1,
    (x, y) => {
      const n = tfbm(x / 16, y / 16, 4, 4, 4, 91);
      if (tnoise(x * 1.3, y * 1.3, 83.2, 83.2, 92) > 0.955) return -1;
      return 0.6 + (n - 0.5) * 0.7;
    },
    [{ c: hex('#ffffff'), f: PF_GROUND | PF_SPARKLE }]
  );
  const tex = {
    road: asphalt(pal, '#3e444e', '#68707c', { patches: 0.5, seed: 41 }),
    ice,
    rumbleA: rumbleTex(pal, '#2a5ab8'),
    rumbleB: rumbleTex(pal, '#f4f8ff'),
    line: line1,
    line2,
    line3,
    snow,
    drift: snowTex(pal, ['#b8c8dc', '#d8e4f0', '#f0f6fc'], 75, 0.8),
    slush: gravelTex(pal, ['#7a8290', '#a0a8b4', '#c8d0da'], 77, 2),
    lakeIce,
    tunnelWall: makeTex(pal, 32, 32, ramp(['#3a5a8a', '#5a86b8', '#8ab8e0'], 5), PF_GROUND, 0.8, (x, y) => 0.5 + (tfbm(x / 8, y / 8, 4, 4, 3, 93) - 0.5) * 0.8),
  };

  const sky = skyStrip(
    [
      [0, '#1e4aa8'],
      [0.45, '#3a78d0'],
      [0.8, '#8ac0ec'],
      [0.95, '#d8ecfa'],
      [1, '#f0f8ff'],
    ],
    240,
    28
  );
  const W = 1024;
  const layers = [
    { img: cloudLayer({ w: W, h: 80, seed: 51, cover: 0.5, lit: hex('#ffffff'), mid: hex('#e6eef8'), shade: hex('#a8b8d4'), scaleX: 1.3 }), parallax: 0.5, y: -84, drift: 4 },
    {
      img: mountainLayer({ w: W * 2, h: 120, seed: 52, base: 0.3, amp: 0.55, freq: 4, ramp: R(['#3a4a6a', '#5a6a8a', '#8a9ab8'], 6), haze: hex('#c8dcf0'), hazeAmt: 0.45, light: -1, sharp: 0.7, snow: R(['#a8b8d4', '#d8e4f2', '#ffffff'], 4), snowLine: 0.42 }),
      parallax: 0.85,
      y: 2,
    },
    {
      img: hillsLayer({ w: W * 2, h: 56, seed: 53, base: 0.42, amp: 0.32, freq: 7, ramp: R(['#b8c8dc', '#d8e4f0', '#f4f8fc'], 5), treeRamp: R(['#0e2218', '#1c3a2a', '#2e5038', '#e8f0f8'], 6), treeDensity: 2.6, haze: hex('#d0e2f2'), hazeAmt: 0.45, treeShape: 'pine' }),
      parallax: 1.2,
      y: 3,
    },
  ];

  // ---- props ----
  const P = (id: string, img: HTMLCanvasElement, w: number, o: Partial<PropDef> = {}) => makeProp(id, img, w, o);
  const props: Record<string, PropDef> = {};
  const trunk = R(['#2a1a14', '#4a3020', '#6a4a30'], 4);
  const leaf = R(['#0a1a14', '#16302a', '#244a38', '#386a48'], 6);
  const snowR = R(['#a8bcd8', '#d0deee', '#f0f6fc', '#ffffff'], 5);
  for (let i = 0; i < 5; i++) {
    const h = rng.range(8, 15);
    props['pine' + i] = P('pine' + i, pine(rng, { h, w: h * rng.range(0.38, 0.48), leaf, trunk, lt, snow: snowR, tiers: rng.int(6, 9) }).toCanvas(), h * 0.44, { collide: 0.45, shadow: 3 });
  }
  props.bank = P('bank', bush(rng, { w: 3.6, h: 1.3, leaf: R(['#a8b8d0', '#d4e0ee', '#f4f8ff'], 5), lt, leafSize: 1.6 }).toCanvas(), 3.8, { collide: 0.9, soft: true });
  props.bank2 = P('bank2', bush(rng, { w: 2.4, h: 0.9, leaf: R(['#b0c0d6', '#dae4f0', '#ffffff'], 5), lt, leafSize: 1.4 }).toCanvas(), 2.6, { collide: 0.6, soft: true });
  const rockR = R(['#2a2e3a', '#464c5a', '#6a7080', '#9098a8'], 6);
  props.rock = P('rock', rock(rng, { w: 3.4, h: 2.4, ramp: rockR, lt, snow: snowR }).toCanvas(), 3.6, { collide: 1.5 });
  props.rockBig = P('rockBig', rock(rng, { w: 12, h: 10, ramp: rockR, lt, snow: snowR, strata: true }).toCanvas(), 13, { collide: 6 });
  props.cliff = P('cliff', rock(rng, { w: 26, h: 28, ramp: R(['#1e222e', '#3a404e', '#5e6676', '#868ea0'], 7), lt, snow: snowR, strata: true }).toCanvas(), 28, { collide: 13 });
  props.serac = P('serac', rock(rng, { w: 14, h: 18, ramp: R(['#3a6a9a', '#5a90c0', '#8ab8e0', '#c0e0f8'], 7), lt, strata: true }).toCanvas(), 15, { collide: 7 });
  props.chevL = P('chevL', chevronSign(-1, hex('#1a2a5a'), hex('#f8fbff')).toCanvas(), 2.4, { collide: 0.3 });
  props.chevR = P('chevR', chevronSign(1, hex('#1a2a5a'), hex('#f8fbff')).toCanvas(), 2.4, { collide: 0.3 });
  for (let i = 0; i < 3; i++) {
    props['chalet' + i] = P(
      'chalet' + i,
      building(rng, { w: rng.range(10, 14), h: rng.range(6, 9), wall: hex(['#7a4a2a', '#8a5a3a', '#6a3a24'][i]), trim: hex('#f4f0e8'), roof: hex('#eef4fc'), win: hex('#3a5a7a'), style: 'cabin', lt, side: -3 }).toCanvas(),
      13,
      { collide: 6 }
    );
  }
  props.lodge = P(
    'lodge',
    building(rng, { w: 24, h: 12, wall: hex('#6a4028'), trim: hex('#f4f0e8'), roof: hex('#f4f8ff'), win: hex('#ffd890'), style: 'cabin', lt, side: -5, sign: { text: 'GLACIER LODGE', bg: hex('#1a3a6a'), fg: hex('#ffffff') } }).toCanvas(),
    24,
    { collide: 11 }
  );
  props.gondola = P('gondola', gondolaTower().toCanvas(), 6, { collide: 1 });
  props.fence = P(
    'fence',
    signPost({
      w: 5,
      h: 1.2,
      post: 0.3,
      postColor: hex('#5a3a24'),
      legs: 2,
      draw: (pb, x, y, w, h) => {
        for (let i = 0; i < w; i += 3) rectf(pb, x + i, y, 2, h, (px, py) => (py < y + 2 ? hex('#f4f8ff') : hex('#c83a2a')));
        rectf(pb, x, y + 3, w, 1, () => hex('#5a3a24'));
      },
    }).toCanvas(),
    5,
    { collide: 0.4, soft: true }
  );
  props.iceSign = P(
    'iceSign',
    signPost({
      w: 2.8,
      h: 2.8,
      post: 1.6,
      postColor: hex('#6a6a74'),
      draw: (pb, x, y, w, h) => {
        const cx = x + w / 2;
        for (let j = 0; j < h; j++) {
          const hw = (j / h) * (w / 2);
          for (let i = -hw; i <= hw; i++) pb.setRGB(Math.round(cx + i), y + j, Math.abs(Math.abs(i) - hw) < 1.2 || j === h - 1 ? hex('#c82a2a') : hex('#ffffff'));
        }
        drawTextPix(pb, 'ICE', Math.round(cx - 8), Math.round(y + h * 0.55), hex('#1a1a2a'), 1);
      },
    }).toCanvas(),
    2.8,
    { collide: 0.3 }
  );
  props.bb1 = P('bb1', billboard(rng, { w: 9, h: 4.2, text: 'SKI APEX', text2: 'LIFTS OPEN', bg: hex('#2a5ab8'), bg2: hex('#1a3a88'), fg: hex('#ffffff'), post: 3, lt }).toCanvas(), 9, { collide: 0.5 });
  props.bb2 = P('bb2', billboard(rng, { w: 9, h: 4.2, text: 'HOT COCOA', text2: 'NEXT EXIT', bg: hex('#8a3a24'), bg2: hex('#6a2a18'), fg: hex('#fff0d8'), post: 3, lt }).toCanvas(), 9, { collide: 0.5 });
  props.lampL = P('lampL', streetLamp({ h: 6.5, dir: 1, pole: hex('#3a3a44'), head: hex('#5a5a66'), lit: false, lightC: hex('#ffe0a0'), style: 'classic' }).toCanvas(), 2.4, { collide: 0.2 });
  props.lampR = P('lampR', streetLamp({ h: 6.5, dir: -1, pole: hex('#3a3a44'), head: hex('#5a5a66'), lit: false, lightC: hex('#ffe0a0'), style: 'classic' }).toCanvas(), 2.4, { collide: 0.2 });
  props.gantry = P('gantry', startGantry({ w: 20, color: hex('#e0e6f0'), text: 'GLACIER RIDGE', banner: hex('#1a3a7a'), fg: hex('#ffffff') }).toCanvas(), 20);
  void line;

  return {
    id: 'snow',
    name: 'GLACIER RIDGE',
    pal,
    tex,
    layers,
    sky,
    skyHorizonFrac: 1,
    sun: { img: sunImg({ r: 8, core: '#ffffff', edge: '#fffaf0', glow: '#ffffff', glowR: 46 }), x: -200, y: -170, parallax: 1 },
    fogColor: hex('#dceaf6'),
    fogDensity: 0.0015,
    ambient: [1.0, 1.02, 1.08],
    lampColor: [0, 0, 0],
    tunnelLight: [0.42, 0.55, 0.72],
    wet: 0,
    wetColor: [0, 0, 0],
    night: false,
    carLight: SNOW_LIGHT,
    props,
    tunnel: { wall: hex('#6a9ac8'), wall2: hex('#5a86b4'), ceil: hex('#3a5a86'), lamp: hex('#d8f0ff'), portal: rockPortal(hex('#3a404e'), hex('#868ea0'), 15, hex('#f4f8ff')), portalTint: hex('#1a2a40'), stripe: hex('#a8e0ff'), mottle: 0.14 },
    weather: 'snow',
    grade: { tint: [180, 210, 255], a: 0.08, mode: 'soft-light' },
    vignette: 0.28,
    music: 'snow',
    ui: { a: '#6ab8f0', b: '#f4f8ff' },
  };
}

void PF_ROAD;
