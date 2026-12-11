// MAPLE PASS: golden-hour mountain pass through a maple forest.
import { Theme } from '../theme';
import { Palette, asphalt, lineTex, grassTex, sandTex, waterTex, rumbleTex, gravelTex, tileTex } from '../common';
import { skyStrip, sunImg, cloudLayer, mountainLayer, hillsLayer } from '../sky';
import { broadleaf, pine, bush, grassTuft, rock, Lt } from '../flora';
import { building, chevronSign, billboard, streetLamp, startGantry, signPost } from '../structures';
import { makeProp, PropDef } from '../props';
import { R, Rng, rectf } from '../paint';
import { hex, ramp } from '../../gfx/color';
import { Lighting } from '../carSprites';
import { rockPortal } from './shared';
import { drawTextPix } from '../../ui/fontpix';

export const AUTUMN_LIGHT: Lighting = {
  light: [0.7, 0.55, -0.45],
  ambient: hex('#5a4a52'),
  sun: hex('#ffd8a0'),
  skyTop: hex('#5a78b8'),
  skyHorizon: hex('#f8c890'),
  ground: hex('#6a4a2a'),
  outline: hex('#140c10'),
  night: false,
};

export function buildAutumn(): Theme {
  const pal = new Palette();
  const rng = new Rng(2002);
  const lt: Lt = { dir: [0.7, -0.7] }; // low sun from the right
  const roadC = '#4e4c52';
  const [line, line2, line3] = lineTex(pal, '#f2c43a', roadC);
  const tex = {
    road: asphalt(pal, '#3e3c44', '#67646c', { patches: 0.9, cracks: 0.6, seed: 9 }),
    rumbleA: rumbleTex(pal, '#e8e4da'),
    rumbleB: rumbleTex(pal, '#2a2a30'),
    line,
    line2,
    line3,
    grass: grassTex(pal, ['#5a5a1e', '#8a7a2a', '#b8a040'], 12, 1.3, ['#d84a20', '#f0a020', '#b02818']),
    leaves: grassTex(pal, ['#7a2a14', '#b8481c', '#e88a2a'], 14, 1.6, ['#f8c040', '#6a1a10']),
    dirt: sandTex(pal, ['#5a4028', '#7a5838', '#9a7a50'], 26, 1.8, 0.05),
    shoulder: gravelTex(pal, ['#5a5450', '#7e7670', '#a8a098']),
    water: waterTex(pal, ['#1a3a5a', '#2a5a7a', '#4a86a0', '#9ac0c8'], '#fff0d0', 33, 0.9),
    chasm: gravelTex(pal, ['#141a20', '#1e2830', '#2a3a44'], 81, 0.6),
    stone: tileTex(pal, '#7a7068', '#958a80', '#4a443e', 63, 1.5),
    tunnelWall: gravelTex(pal, ['#1e1c1c', '#2c2826', '#3a3430'], 7, 1),
  };

  const sky = skyStrip(
    [
      [0, '#3a5aa8'],
      [0.4, '#6a88c8'],
      [0.72, '#d8a8a0'],
      [0.9, '#f8c890'],
      [1, '#ffe0a8'],
    ],
    240,
    30
  );
  const W = 1024;
  const layers = [
    { img: cloudLayer({ w: W, h: 50, seed: 21, cover: 0.36, lit: hex('#ffe8d0'), mid: hex('#f0c0b0'), shade: hex('#b898b0'), scaleX: 2.6, stratus: true, alpha: 0.9 }), parallax: 0.45, y: -84, drift: 2 },
    { img: cloudLayer({ w: W, h: 70, seed: 22, cover: 0.48, lit: hex('#ffe8c8'), mid: hex('#e8b0a0'), shade: hex('#9a7a98'), scaleX: 1.3 }), parallax: 0.55, y: -40, drift: 3 },
    {
      img: mountainLayer({ w: W * 2, h: 96, seed: 23, base: 0.45, amp: 0.5, freq: 4, ramp: R(['#4a4a78', '#6a6a98', '#9a90b8'], 6), haze: hex('#f0c8a8'), hazeAmt: 0.7, light: 1, sharp: 0.55, snow: R(['#c8c0d8', '#f8f0f0'], 3), snowLine: 0.72 }),
      parallax: 0.9,
      y: 2,
    },
    {
      img: hillsLayer({ w: W * 2, h: 58, seed: 24, base: 0.42, amp: 0.38, freq: 6, ramp: R(['#5a2a20', '#8a3a24', '#b8602a'], 6), treeRamp: R(['#7a1a14', '#c03a1c', '#e8782a', '#f8b040'], 6), treeDensity: 2.4, haze: hex('#e8b090'), hazeAmt: 0.55, treeShape: 'round' }),
      parallax: 1.15,
      y: 3,
    },
    {
      img: hillsLayer({ w: W * 2, h: 40, seed: 25, base: 0.3, amp: 0.3, freq: 9, ramp: R(['#2a2a1a', '#4a3a20', '#6a4a24'], 5), treeRamp: R(['#1a2a1a', '#2a4026', '#3e5a30'], 5), treeDensity: 2.2, haze: hex('#d8a080'), hazeAmt: 0.25, treeShape: 'pine' }),
      parallax: 1.35,
      y: 4,
    },
  ];

  // ---- props ----
  const P = (id: string, img: HTMLCanvasElement, w: number, o: Partial<PropDef> = {}) => makeProp(id, img, w, o);
  const trunk = R(['#2a1a14', '#4a3020', '#7a5236'], 5);
  const props: Record<string, PropDef> = {};
  const maples = [
    R(['#5a0e0c', '#9a1a14', '#d8381c', '#f87a3a'], 7),
    R(['#7a2a0a', '#c0501a', '#f0902a', '#ffc860'], 7),
    R(['#8a5a0a', '#c89018', '#f0c838', '#fff090'], 7),
    R(['#6a1018', '#a82030', '#e04a3a', '#ff9a6a'], 7),
  ];
  for (let i = 0; i < 6; i++) {
    const leaf = maples[i % maples.length];
    const h = rng.range(7, 11);
    props['maple' + i] = P('maple' + i, broadleaf(rng, { h, w: h * rng.range(0.75, 0.95), leaf, trunk, lt, clusters: 9, leafSize: 1.15 }).toCanvas(), h * 0.9, { collide: 0.5, shadow: 5 });
  }
  const pineLeaf = R(['#0e1e16', '#1c3626', '#2e5236', '#4a7046'], 6);
  for (let i = 0; i < 3; i++) {
    const h = rng.range(10, 15);
    props['pine' + i] = P('pine' + i, pine(rng, { h, w: h * 0.42, leaf: pineLeaf, trunk, lt }).toCanvas(), h * 0.42, { collide: 0.45, shadow: 3 });
  }
  props.bush = P('bush', bush(rng, { w: 3, h: 1.5, leaf: R(['#6a1a10', '#b8401c', '#f08a30'], 6), lt }).toCanvas(), 3.2, { collide: 0.7, soft: true });
  props.bush2 = P('bush2', bush(rng, { w: 2.6, h: 1.3, leaf: R(['#5a4a14', '#9a8a24', '#d8c040'], 6), lt }).toCanvas(), 2.8, { collide: 0.6, soft: true });
  props.tuft = P('tuft', grassTuft(rng, { w: 1.6, h: 1.1, leaf: R(['#6a5a24', '#b09a48', '#e8d890'], 5), lt }).toCanvas(), 1.8);
  const rockR = R(['#3a3434', '#5a524e', '#7e746c', '#a89a8a'], 7);
  props.rock = P('rock', rock(rng, { w: 3.2, h: 2.2, ramp: rockR, lt }).toCanvas(), 3.4, { collide: 1.4 });
  props.rockBig = P('rockBig', rock(rng, { w: 11, h: 8, ramp: rockR, lt, strata: true }).toCanvas(), 12, { collide: 5 });
  props.cliff = P('cliff', rock(rng, { w: 24, h: 26, ramp: R(['#2e2a2c', '#4a4442', '#6e6460', '#968a7e'], 7), lt, strata: true }).toCanvas(), 26, { collide: 12 });
  props.chevL = P('chevL', chevronSign(-1, hex('#141418'), hex('#f8a020')).toCanvas(), 2.4, { collide: 0.3 });
  props.chevR = P('chevR', chevronSign(1, hex('#141418'), hex('#f8a020')).toCanvas(), 2.4, { collide: 0.3 });
  for (let i = 0; i < 3; i++) {
    props['cabin' + i] = P(
      'cabin' + i,
      building(rng, { w: rng.range(9, 12), h: rng.range(6, 8), wall: hex(['#7a4a2a', '#8a5a34', '#6a3e24'][i]), trim: hex('#e8dcc0'), roof: hex(['#3a2a2a', '#5a2018', '#2a3a2a'][i]), win: hex('#f8d890'), style: 'cabin', lt, side: 3 }).toCanvas(),
      11,
      { collide: 5 }
    );
  }
  props.lodge = P(
    'lodge',
    building(rng, { w: 22, h: 12, wall: hex('#6a4028'), trim: hex('#f0e4c8'), roof: hex('#4a1c14'), win: hex('#ffd890'), style: 'cabin', lt, side: 5, sign: { text: 'MAPLE LODGE', bg: hex('#2a1810'), fg: hex('#ffc860') } }).toCanvas(),
    22,
    { collide: 10 }
  );
  props.bb1 = P('bb1', billboard(rng, { w: 8, h: 4, text: 'HOT SPRING', text2: '2 KM', bg: hex('#a82a1a'), bg2: hex('#7a1a10'), fg: hex('#fff0c8'), post: 2.6, lt, frame: hex('#3a2418') }).toCanvas(), 8, { collide: 0.5 });
  props.bb2 = P('bb2', billboard(rng, { w: 8, h: 4, text: 'APEX OIL', text2: 'RACING', bg: hex('#1a2a4a'), bg2: hex('#101a30'), fg: hex('#f8c040'), post: 2.6, lt }).toCanvas(), 8, { collide: 0.5 });
  // altitude sign
  props.alt = P(
    'alt',
    signPost({
      w: 3.4,
      h: 1.6,
      post: 2,
      postColor: hex('#5a5a60'),
      draw: (pb, x, y, w, h) => {
        rectf(pb, x, y, w, h, () => hex('#1e5a32'));
        rectf(pb, x + 1, y + 1, w - 2, 1, () => hex('#e8f0e8'));
        rectf(pb, x + 1, y + h - 2, w - 2, 1, () => hex('#e8f0e8'));
        drawTextPix(pb, 'PASS 1280M', x + 3, y + Math.floor(h / 2) - 3, hex('#ffffff'), 1);
      },
    }).toCanvas(),
    3.6,
    { collide: 0.3 }
  );
  props.lampL = P('lampL', streetLamp({ h: 6.5, dir: 1, pole: hex('#3a3430'), head: hex('#5a524a'), lit: false, lightC: hex('#ffd890'), style: 'classic' }).toCanvas(), 2.4, { collide: 0.2 });
  props.lampR = P('lampR', streetLamp({ h: 6.5, dir: -1, pole: hex('#3a3430'), head: hex('#5a524a'), lit: false, lightC: hex('#ffd890'), style: 'classic' }).toCanvas(), 2.4, { collide: 0.2 });
  props.gantry = P('gantry', startGantry({ w: 16, color: hex('#5a3a24'), text: 'MAPLE PASS', banner: hex('#8a1a14'), fg: hex('#ffe0a0') }).toCanvas(), 16);

  return {
    id: 'autumn',
    name: 'MAPLE PASS',
    pal,
    tex,
    layers,
    sky,
    skyHorizonFrac: 1,
    sun: { img: sunImg({ r: 13, core: '#fff8e0', edge: '#ffd890', glow: '#ffc880', glowR: 58 }), x: 220, y: -46, parallax: 1 },
    fogColor: hex('#f0c8a0'),
    fogDensity: 0.0012,
    ambient: [1.04, 0.96, 0.88],
    lampColor: [0, 0, 0],
    tunnelLight: [0.46, 0.38, 0.28],
    wet: 0,
    wetColor: [0, 0, 0],
    night: false,
    carLight: AUTUMN_LIGHT,
    props,
    tunnel: { wall: hex('#6a6058'), wall2: hex('#585048'), ceil: hex('#3e3834'), lamp: hex('#ffc070'), portal: rockPortal(hex('#4a4442'), hex('#7e746c'), 8), portalTint: hex('#2a1e18'), stripe: hex('#a8783c'), mottle: 0.06 },
    weather: 'leaves',
    grade: { tint: [255, 170, 90], a: 0.08, mode: 'soft-light' },
    vignette: 0.32,
    music: 'autumn',
    ui: { a: '#e8682a', b: '#f8d890' },
  };
}

void ramp;
