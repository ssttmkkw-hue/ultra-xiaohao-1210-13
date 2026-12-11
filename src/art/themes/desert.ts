// MIRAGE CANYON: desert highway at sunset. Huge striped sun, red mesas, a canyon cut and a sandstorm.
import { Theme } from '../theme';
import { Palette, asphalt, lineTex, sandTex, rumbleTex, gravelTex } from '../common';
import { makeTex, PF_GROUND } from '../../gfx/texture';
import { skyStrip, sunImg, cloudLayer, mountainLayer } from '../sky';
import { cactus, bush, grassTuft, rock, Lt, PPM } from '../flora';
import { building, chevronSign, billboard, startGantry, signPost } from '../structures';
import { makeProp, PropDef } from '../props';
import { R, Rng, rectf, line } from '../paint';
import { RGB, hex, ramp } from '../../gfx/color';
const shadeRGB = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
import { PixBuf } from '../../gfx/pixbuf';
import { Lighting } from '../carSprites';
import { rockPortal } from './shared';
import { drawTextPix } from '../../ui/fontpix';
import { tfbm, tnoise } from '../../core/math';

export const SUNSET_LIGHT: Lighting = {
  light: [0.2, 0.45, -0.85],
  ambient: hex('#4a3050'),
  sun: hex('#ffb070'),
  skyTop: hex('#4a2a7a'),
  skyHorizon: hex('#ff9a5a'),
  ground: hex('#7a4a30'),
  outline: hex('#140a12'),
  night: false,
};

function telePole(): PixBuf {
  const W = Math.round(2.4 * PPM), H = Math.round(9 * PPM);
  const pb = new PixBuf(W, H);
  const cx = Math.round(W / 2);
  const wood = hex('#4a3020');
  rectf(pb, cx - 1, 4, 3, H - 4, (x) => shadeRGB(wood, x === cx - 1 ? 1.25 : x === cx ? 1 : 0.7));
  rectf(pb, 1, 8, W - 2, 2, () => shadeRGB(wood, 0.9));
  rectf(pb, 3, 16, W - 6, 2, () => shadeRGB(wood, 0.85));
  for (const x of [2, 8, W - 9, W - 3]) rectf(pb, x, 6, 1, 2, () => hex('#d8d0c0'));
  return pb;
}

export function buildDesert(): Theme {
  const pal = new Palette();
  const rng = new Rng(4004);
  const lt: Lt = { dir: [0.3, -0.5] }; // sun ahead, slightly right: backlit
  const roadC = '#5a5054';
  const [line1, line2, line3] = lineTex(pal, '#f8f0e8', roadC);
  const hardpan = makeTex(pal, 64, 64, ramp(['#8a5434', '#b07448', '#c88e5a', '#dca870'], 6), PF_GROUND, 1.4, (x, y) => {
    // cracked dry lakebed: cell borders darker
    const n = tfbm(x / 16, y / 16, 4, 4, 3, 91);
    const c = tnoise(x / 6, y / 6, 64 / 6, 64 / 6, 92);
    const crack = Math.abs(c - 0.5) < 0.035 ? -0.35 : 0;
    return 0.55 + (n - 0.5) * 0.5 + crack;
  });
  const tex = {
    road: asphalt(pal, '#463e42', '#6e6266', { patches: 0.7, cracks: 0.5, seed: 31 }),
    rumbleA: rumbleTex(pal, '#e84a2a'),
    rumbleB: rumbleTex(pal, '#f8ece0'),
    line: line1,
    line2,
    line3,
    sand: sandTex(pal, ['#b0663a', '#d8905a', '#f0b878'], 25, 1.2, 0.45),
    dune: sandTex(pal, ['#a05a34', '#c8804e', '#e8a86a'], 27, 0.6, 0.6),
    hardpan,
    shoulder: gravelTex(pal, ['#6a4a3a', '#8a6650', '#aa8668']),
    redrock: gravelTex(pal, ['#5a2a1e', '#7e3c28', '#a85a3a'], 57, 1.2),
    tunnelWall: gravelTex(pal, ['#2a1a16', '#3a241e', '#4a3026'], 7, 1),
  };

  const sky = skyStrip(
    [
      [0, '#1e1648'],
      [0.35, '#4a2a78'],
      [0.6, '#a03a78'],
      [0.8, '#f0604a'],
      [0.93, '#ffa04a'],
      [1, '#ffd890'],
    ],
    240,
    36
  );
  const W = 1024;
  const layers = [
    { img: cloudLayer({ w: W, h: 46, seed: 41, cover: 0.34, lit: hex('#ffc890'), mid: hex('#e87a6a'), shade: hex('#7a3a6a'), scaleX: 3, stratus: true, alpha: 0.95 }), parallax: 0.45, y: -92, drift: 2 },
    { img: cloudLayer({ w: W, h: 40, seed: 42, cover: 0.3, lit: hex('#ffe0a0'), mid: hex('#f08a5a'), shade: hex('#9a4a6a'), scaleX: 2.4, stratus: true, alpha: 0.9 }), parallax: 0.55, y: -48, drift: 3 },
    {
      img: mountainLayer({ w: W * 2, h: 64, seed: 43, base: 0.35, amp: 0.4, freq: 3, ramp: R(['#5a2a5a', '#7a3a6a', '#a05a78'], 5), haze: hex('#ff9a6a'), hazeAmt: 0.65, light: 1, sharp: 0.2, mesa: true }),
      parallax: 0.85,
      y: 1,
    },
    {
      img: mountainLayer({ w: W * 2, h: 84, seed: 44, base: 0.3, amp: 0.55, freq: 5, ramp: R(['#3a1a2a', '#6a2a2a', '#9a4a34', '#c86a40'], 6), haze: hex('#e88a5a'), hazeAmt: 0.35, light: 1, sharp: 0.1, mesa: true, strata: true }),
      parallax: 1.15,
      y: 3,
    },
  ];

  // ---- props ----
  const P = (id: string, img: HTMLCanvasElement, w: number, o: Partial<PropDef> = {}) => makeProp(id, img, w, o);
  const props: Record<string, PropDef> = {};
  const cactR = R(['#1e3a22', '#2e5a30', '#4a7a3a', '#7a9a4a'], 6);
  for (let i = 0; i < 4; i++) {
    const h = rng.range(3.5, 7);
    props['cactus' + i] = P('cactus' + i, cactus(rng, { h, ramp: cactR, lt }).toCanvas(), 3.2 * (h / 5.5), { collide: 0.4, shadow: 1.5 });
  }
  props.weed = P('weed', bush(rng, { w: 1.6, h: 1.1, leaf: R(['#5a4028', '#8a6a3a', '#b89a5a'], 5), lt, leafSize: 0.6 }).toCanvas(), 1.7, { collide: 0.5, soft: true });
  props.scrub = P('scrub', bush(rng, { w: 2.6, h: 1.2, leaf: R(['#4a4a2a', '#6a6a3a', '#8a8a4a'], 5), lt }).toCanvas(), 2.8, { collide: 0.6, soft: true });
  props.tuft = P('tuft', grassTuft(rng, { w: 1.4, h: 0.8, leaf: R(['#7a6a3a', '#a89a5a', '#d8c88a'], 5), lt }).toCanvas(), 1.5);
  const redR = R(['#4a1e18', '#7a3224', '#a84e30', '#d07444', '#e8a060'], 8);
  props.rock = P('rock', rock(rng, { w: 3.2, h: 2.2, ramp: redR, lt }).toCanvas(), 3.4, { collide: 1.4 });
  props.rockBig = P('rockBig', rock(rng, { w: 10, h: 8, ramp: redR, lt, strata: true }).toCanvas(), 11, { collide: 5 });
  props.spire = P('spire', rock(rng, { w: 9, h: 30, ramp: redR, lt, strata: true }).toCanvas(), 10, { collide: 4 });
  props.wall = P('wall', rock(rng, { w: 30, h: 24, ramp: R(['#3a1814', '#6a2c20', '#94462c', '#c0683c', '#e09058'], 8), lt, strata: true }).toCanvas(), 32, { collide: 15 });
  props.mesa = P('mesa', rock(rng, { w: 60, h: 26, ramp: R(['#4a2028', '#7a3a34', '#a8583c', '#d07c4a'], 7), lt, strata: true }).toCanvas(), 70, { collide: 30 });
  // natural rock arch spanning the road: a big faceted rock with the opening carved out
  {
    const aw = 48, ah = 27;
    const pb = rock(rng, { w: aw, h: ah, ramp: R(['#3a1814', '#6a2c20', '#94462c', '#c0683c', '#e09058'], 8), lt, strata: true });
    const cx = pb.w / 2, by = pb.h - 1;
    const rx = 12.5 * PPM, ry = 15 * PPM;
    for (let y = 0; y < pb.h; y++)
      for (let x = 0; x < pb.w; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (by - y) / ry;
        const d = dx * dx + dy * dy;
        if (d < 1) pb.set(x, y, 0);
        else if (d < 1.12 && pb.get(x, y) >>> 24) {
          // shadowed inner rim
          const c = pb.get(x, y);
          pb.setRGB(x, y, [(c & 255) * 0.55, ((c >>> 8) & 255) * 0.5, ((c >>> 16) & 255) * 0.5]);
        }
      }
    props.arch = P('arch', pb.toCanvas(), aw, { span: true });
  }
  props.pole = P('pole', telePole().toCanvas(), 2.4, { collide: 0.2 });
  props.chevL = P('chevL', chevronSign(-1, hex('#1a1414'), hex('#ffb020')).toCanvas(), 2.4, { collide: 0.3 });
  props.chevR = P('chevR', chevronSign(1, hex('#1a1414'), hex('#ffb020')).toCanvas(), 2.4, { collide: 0.3 });
  props.gas = P(
    'gas',
    building(rng, { w: 18, h: 6, wall: hex('#e8d8c0'), trim: hex('#d84a2a'), win: hex('#3a4a5a'), style: 'shop', lt, side: 4, sign: { text: 'MIRAGE GAS', bg: hex('#d8402a'), fg: hex('#fff4d8') }, awning: hex('#d8402a') }).toCanvas(),
    20,
    { collide: 9 }
  );
  props.motel = P(
    'motel',
    building(rng, { w: 26, h: 7, wall: hex('#e0a88a'), trim: hex('#f4e8d8'), win: hex('#3a5a6a'), style: 'motel', lt, side: 5, sign: { text: 'SUNSET MOTEL', bg: hex('#2a6a8a'), fg: hex('#ffe0a0') } }).toCanvas(),
    28,
    { collide: 12 }
  );
  props.bb1 = P('bb1', billboard(rng, { w: 10, h: 4.4, text: 'APEX COLA', text2: 'ICE COLD', bg: hex('#d8282e'), bg2: hex('#a81820'), fg: hex('#ffffff'), post: 4, lt }).toCanvas(), 10, { collide: 0.5 });
  props.bb2 = P('bb2', billboard(rng, { w: 10, h: 4.4, text: 'LAST GAS', text2: '80 KM', bg: hex('#f8d040'), bg2: hex('#e8a020'), fg: hex('#2a1a10'), post: 4, lt }).toCanvas(), 10, { collide: 0.5 });
  props.bb3 = P('bb3', billboard(rng, { w: 10, h: 4.4, text: 'MIRAGE', text2: 'TIRES', bg: hex('#1f3f8f'), bg2: hex('#122a66'), fg: hex('#ffe040'), post: 4, lt }).toCanvas(), 10, { collide: 0.5 });
  props.town = P(
    'town',
    signPost({
      w: 4.4,
      h: 1.8,
      post: 1.6,
      postColor: hex('#6a6a70'),
      legs: 2,
      draw: (pb, x, y, w, h) => {
        rectf(pb, x, y, w, h, () => hex('#1e5a32'));
        rectf(pb, x + 1, y + 1, w - 2, 1, () => hex('#e8f0e8'));
        drawTextPix(pb, 'DUSTWATER 42', x + 3, y + 5, hex('#ffffff'), 1);
      },
    }).toCanvas(),
    4.6,
    { collide: 0.3 }
  );
  props.warn = P(
    'warn',
    signPost({
      w: 2.6,
      h: 2.6,
      post: 1.6,
      postColor: hex('#6a6a70'),
      draw: (pb, x, y, w, h) => {
        const cx = x + w / 2;
        for (let j = 0; j < h; j++) {
          const hw = (h / 2) - Math.abs(j - h / 2);
          for (let i = -hw; i <= hw; i++) pb.setRGB(Math.round(cx + i), y + j, Math.abs(Math.abs(i) - hw) < 1.2 || j === 0 || j === h - 1 ? hex('#1a1414') : hex('#ffc020'));
        }
        drawTextPix(pb, 'DUST', Math.round(cx - 9), Math.round(y + h / 2 - 3), hex('#1a1414'), 1);
      },
    }).toCanvas(),
    2.6,
    { collide: 0.3 }
  );
  props.gantry = P('gantry', startGantry({ w: 22, color: hex('#c8b8a8'), text: 'MIRAGE CANYON', banner: hex('#d8402a'), fg: hex('#fff0c8') }).toCanvas(), 22);
  void line;

  return {
    id: 'desert',
    name: 'MIRAGE CANYON',
    pal,
    tex,
    layers,
    sky,
    skyHorizonFrac: 1,
    sun: { img: sunImg({ r: 30, core: '#fff6b0', edge: '#ff5a5a', glow: '#ff9a5a', glowR: 80, stripes: 7 }), x: 60, y: -40, parallax: 1 },
    fogColor: hex('#f0906a'),
    fogDensity: 0.0009,
    ambient: [1.05, 0.88, 0.82],
    lampColor: [0, 0, 0],
    tunnelLight: [0.5, 0.36, 0.28],
    wet: 0,
    wetColor: [0, 0, 0],
    night: false,
    carLight: SUNSET_LIGHT,
    props,
    tunnel: { wall: hex('#7a5a4a'), wall2: hex('#6a4a3c'), ceil: hex('#3a2a24'), lamp: hex('#ffc080'), portal: rockPortal(hex('#6a2c20'), hex('#c0683c'), 12), portalTint: hex('#2a1410'), stripe: hex('#c07040'), mottle: 0.06 },
    weather: 'dust',
    grade: { tint: [255, 120, 90], a: 0.1, mode: 'soft-light' },
    vignette: 0.35,
    music: 'desert',
    ui: { a: '#ff6a3a', b: '#ffd890' },
  };
}
