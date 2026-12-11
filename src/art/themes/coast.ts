import { Theme } from '../theme';
import { Palette, asphalt, concrete, lineTex, grassTex, sandTex, waterTex, foamTex, rumbleTex, gravelTex, tileTex, C } from '../common';
import { skyStrip, sunImg, cloudLayer, mountainLayer, seaLayer, hillsLayer } from '../sky';
import { palm, broadleaf, bush, grassTuft, rock, Lt } from '../flora';
import { building, chevronSign, billboard, streetLamp, guardRail, bridgeTower, lifeguard, umbrella, lighthouse, sailboat, startGantry } from '../structures';
import { makeProp, PropDef } from '../props';
import { R, Rng } from '../paint';
import { hex, ramp } from '../../gfx/color';
import { DAY_LIGHT } from '../carSprites';
import { makeCanvas } from '../../gfx/pixbuf';
import { rockPortal } from './shared';

export function buildCoast(): Theme {
  const pal = new Palette();
  const rng = new Rng(1001);
  const lt: Lt = { dir: [-0.6, -0.8] };
  const roadC = '#5d6470';
  const [line, line2, line3] = lineTex(pal, '#f4f4ee', roadC);
  const tex = {
    road: asphalt(pal, '#4a505b', '#757c88', { patches: 0.6 }),
    bridgeRoad: concrete(pal, '#7d828a', '#a7abb1', '#4b4f56'),
    rumbleA: rumbleTex(pal, '#d83a34'),
    rumbleB: rumbleTex(pal, '#f2f0ea'),
    line,
    line2,
    line3,
    grass: grassTex(pal, ['#2f6b2a', '#4a8f34', '#76b043'], 11, 1.2, ['#f4e06a', '#f08aa0']),
    sand: sandTex(pal, ['#c9a46a', '#e8cf96', '#f6e6be']),
    wetsand: sandTex(pal, ['#9c8458', '#bca476', '#cdb88c'], 23, 1.6, 0.1),
    water: waterTex(pal, ['#0b4f8a', '#1672b4', '#2a9ad0', '#6cc8e6'], '#f2fbff'),
    foam: foamTex(pal, '#3aa6d4', '#f2f8f6'),
    shoulder: gravelTex(pal, ['#6d6660', '#9a928a', '#bdb5aa']),
    walk: tileTex(pal, '#cdbfae', '#e4d8c6', '#9d9184'),
    tunnelWall: gravelTex(pal, ['#1e1e22', '#2c2c32', '#3a3a40'], 7, 1),
  };

  const sky = skyStrip(
    [
      [0, '#1f5fc0'],
      [0.45, '#3f8ce0'],
      [0.8, '#8cc8f0'],
      [0.97, '#cdeaf6'],
      [1, '#e4f4f8'],
    ],
    240,
    28
  );
  const W = 1024;
  const layers = [
    { img: cloudLayer({ w: W, h: 90, seed: 7, cover: 0.62, lit: hex('#ffffff'), mid: hex('#e4eef8'), shade: hex('#a8bed6'), scaleX: 1.2 }), parallax: 0.5, y: -70, drift: 3 },
    { img: cloudLayer({ w: W, h: 36, seed: 12, cover: 0.32, lit: hex('#f6fbff'), mid: hex('#e2eef8'), shade: hex('#bcd0e2'), scaleX: 2, stratus: true, alpha: 0.9 }), parallax: 0.6, y: -16, drift: 5 },
    { img: seaLayer({ w: W, h: 40, seed: 3, ramp: ramp(['#155a96', '#2a86c0', '#6cbde0'], 6), sparkle: hex('#ffffff'), horizonGlow: hex('#cfeaf6') }), parallax: 1, y: 40 },
    {
      img: mountainLayer({ w: W * 2, h: 70, seed: 4, base: 0.35, amp: 0.45, freq: 5, ramp: R(['#3e6a7e', '#5a8ea0', '#7fb0c0'], 6), haze: hex('#bfe2f0'), hazeAmt: 0.75, light: -1, sharp: 0.3 }),
      parallax: 1,
      y: 1,
    },
    {
      img: hillsLayer({ w: W * 2, h: 46, seed: 9, base: 0.32, amp: 0.3, freq: 7, ramp: R(['#2d5a3a', '#4b7d48', '#6f9d58'], 6), treeRamp: R(['#1f4a2c', '#3a6e3a', '#5b9046'], 5), treeDensity: 1.4, haze: hex('#b6dce8'), hazeAmt: 0.55, treeShape: 'palm' }),
      parallax: 1.25,
      y: 2,
    },
  ];

  // ---- props ----
  const P = (id: string, img: HTMLCanvasElement, w: number, o: Partial<PropDef> = {}) => makeProp(id, img, w, o);
  const trunk = R(['#5a4030', '#8a6a4a', '#b99a72'], 5);
  const frond = R(['#1f5a2a', '#3c8a34', '#78b848', '#b6d870'], 7);
  const props: Record<string, PropDef> = {};
  for (let i = 0; i < 4; i++) {
    const h = rng.range(9, 13.5);
    const img = palm(rng, { h, lean: rng.range(-1.6, 1.6), trunk, frond, lt, nuts: hex('#6a4a2a') }).toCanvas();
    props['palm' + i] = P('palm' + i, img, 9, { collide: 0.45, shadow: 4 });
  }
  const leaf = R(['#1e4d26', '#2f7034', '#4f9440', '#86c060'], 6);
  props.tree = P('tree', broadleaf(rng, { h: 8, w: 7, leaf, trunk, lt }).toCanvas(), 7.6, { collide: 0.5, shadow: 6 });
  props.bush = P('bush', bush(rng, { w: 3.2, h: 1.6, leaf, lt, flowers: [hex('#f05a7a'), hex('#ffd0e0'), hex('#f8e060')] }).toCanvas(), 3.6, { collide: 0.8, soft: true });
  props.bush2 = P('bush2', bush(rng, { w: 2.4, h: 1.3, leaf: R(['#2a5a28', '#4a8a3c', '#8ac25a'], 6), lt }).toCanvas(), 2.8, { collide: 0.6, soft: true });
  props.tuft = P('tuft', grassTuft(rng, { w: 1.6, h: 0.9, leaf: R(['#3e7a30', '#7ab050', '#c8d890'], 5), lt }).toCanvas(), 1.8);
  props.dune = P('dune', grassTuft(rng, { w: 2, h: 1.1, leaf: R(['#8a8a50', '#b8b070', '#e0d8a0'], 5), lt }).toCanvas(), 2.2);
  const rockR = R(['#4a4648', '#6e6a68', '#98928a', '#c0b8aa'], 6);
  props.rock = P('rock', rock(rng, { w: 3.5, h: 2.4, ramp: rockR, lt }).toCanvas(), 3.8, { collide: 1.5 });
  props.rockBig = P('rockBig', rock(rng, { w: 12, h: 9, ramp: rockR, lt, strata: true }).toCanvas(), 13, { collide: 6 });
  props.cliff = P('cliff', rock(rng, { w: 26, h: 22, ramp: R(['#5a4e46', '#7e6e60', '#a8947c', '#cbb898'], 7), lt, strata: true }).toCanvas(), 28, { collide: 13 });
  const pastel = ['#f2b8a0', '#f6e2a6', '#a8d8d0', '#f4f0e6', '#c8b8e8', '#f2c4cc'];
  for (let i = 0; i < 5; i++) {
    const style = (['resort', 'house', 'shop', 'resort', 'house'] as const)[i];
    const img = building(rng, {
      w: style === 'resort' ? rng.range(16, 22) : rng.range(9, 13),
      h: style === 'resort' ? rng.range(14, 24) : rng.range(6, 9),
      wall: hex(pastel[i]),
      trim: hex('#f8f6f0'),
      roof: hex(i % 2 ? '#c0503c' : '#3a7aa8'),
      win: hex('#3a5a78'),
      style,
      awning: style === 'shop' ? hex('#2a8ac0') : undefined,
      sign: style === 'shop' ? { text: rng.pick(['SURF', 'CAFE', 'GELATO']), bg: hex('#1a3a5a'), fg: hex('#ffe070') } : undefined,
      lt,
      side: i % 2 ? -3 : 3,
    }).toCanvas();
    props['bld' + i] = P('bld' + i, img, img.width / 6, { collide: img.width / 12 });
  }
  props.hotel = P('hotel', building(rng, { w: 30, h: 38, wall: hex('#f4f0e8'), trim: hex('#d8d2c6'), win: hex('#3d6c94'), style: 'resort', lt, side: 6, sign: { text: 'HOTEL AZUL', bg: hex('#1d4f80'), fg: hex('#ffffff') } }).toCanvas(), 36, { collide: 18 });
  props.chevL = P('chevL', chevronSign(-1, hex('#1a1a22'), hex('#ffd23c')).toCanvas(), 2.4, { collide: 0.3 });
  props.chevR = P('chevR', chevronSign(1, hex('#1a1a22'), hex('#ffd23c')).toCanvas(), 2.4, { collide: 0.3 });
  props.bb1 = P('bb1', billboard(rng, { w: 9, h: 4.2, text: 'APEX COLA', text2: 'ICE COLD', bg: hex('#d8282e'), bg2: hex('#a81820'), fg: hex('#ffffff'), post: 3, lt }).toCanvas(), 9, { collide: 0.5 });
  props.bb2 = P('bb2', billboard(rng, { w: 9, h: 4.2, text: 'SUN FM', text2: '88.6 MHZ', bg: hex('#ffb020'), bg2: hex('#f07818'), fg: hex('#1a1a40'), post: 3, lt }).toCanvas(), 9, { collide: 0.5 });
  props.bb3 = P('bb3', billboard(rng, { w: 9, h: 4.2, text: 'MIRAGE', text2: 'TIRES', bg: hex('#1f3f8f'), bg2: hex('#122a66'), fg: hex('#ffe040'), post: 3, lt }).toCanvas(), 9, { collide: 0.5 });
  props.lampL = P('lampL', streetLamp({ h: 8, dir: 1, pole: hex('#8c929a'), head: hex('#d8dce0'), lit: false, lightC: hex('#ffe0a0') }).toCanvas(), 3.2, { collide: 0.2 });
  props.lampR = P('lampR', streetLamp({ h: 8, dir: -1, pole: hex('#8c929a'), head: hex('#d8dce0'), lit: false, lightC: hex('#ffe0a0') }).toCanvas(), 3.2, { collide: 0.2 });
  props.rail = P('rail', guardRail({ len: 5, post: hex('#8a8e94'), rail: hex('#c4c8cc') }).toCanvas(), 5.2);
  props.railC = P('railC', guardRail({ len: 5, post: hex('#9a9a96'), rail: hex('#d8d4cc'), style: 'concrete' }).toCanvas(), 5.2);
  props.towerL = P('towerL', bridgeTower({ h: 48, color: hex('#d84a32'), cable: hex('#e8e0d8'), dir: 1 }).toCanvas(), 14, { collide: 1.2 });
  props.towerR = P('towerR', bridgeTower({ h: 48, color: hex('#d84a32'), cable: hex('#e8e0d8'), dir: -1 }).toCanvas(), 14, { collide: 1.2 });
  props.guard = P('guard', lifeguard({ color: hex('#f0c040'), roof: hex('#e04838'), lt }).toCanvas(), 3.4);
  props.umb1 = P('umb1', umbrella(rng, { c1: hex('#e83a3a'), c2: hex('#f8f4ec') }).toCanvas(), 2.6);
  props.umb2 = P('umb2', umbrella(rng, { c1: hex('#2a8ad0'), c2: hex('#f8e060') }).toCanvas(), 2.6);
  props.light = P('light', lighthouse({ lt }).toCanvas(), 8);
  props.boat = P('boat', sailboat({ hull: hex('#f4f4f0'), sail: hex('#fafaf6') }).toCanvas(), 6);
  props.boat2 = P('boat2', sailboat({ hull: hex('#2a4a8a'), sail: hex('#f8e8d0') }).toCanvas(), 6);
  props.gantry = P('gantry', startGantry({ w: 22, color: hex('#e0e0e6'), text: 'SAPPHIRE COAST', banner: hex('#1a3a7a'), fg: hex('#ffffff') }).toCanvas(), 22);

  return {
    id: 'coast',
    name: 'SAPPHIRE COAST',
    pal,
    tex,
    layers,
    sky,
    skyHorizonFrac: 1,
    sun: { img: sunImg({ r: 9, core: '#fffef6', edge: '#fff4c8', glow: '#fff6d8', glowR: 40 }), x: -260, y: -150, parallax: 1 },
    fogColor: hex('#c6e4f0'),
    fogDensity: 0.0011,
    ambient: [1, 1, 1],
    lampColor: [0, 0, 0],
    tunnelLight: [0.42, 0.38, 0.3],
    wet: 0,
    wetColor: [0, 0, 0],
    night: false,
    carLight: DAY_LIGHT,
    props,
    tunnel: { wall: hex('#7a746c'), wall2: hex('#66615a'), ceil: hex('#4a4744'), lamp: hex('#ffd890'), portal: rockPortal(hex('#7e6e60'), hex('#a8947c'), 5), portalTint: hex('#2a2420'), stripe: hex('#c8a040'), mottle: 0.05 },
    weather: 'none',
    grade: null,
    vignette: 0.25,
    music: 'coast',
    ui: { a: '#2a9ad0', b: '#f6e6be' },
  };
}
