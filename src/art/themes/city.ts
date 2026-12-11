// MIDNIGHT METRO: rain-soaked downtown at night. Neon, lamp pools, wet reflections,
// an underpass and an elevated expressway above a glowing street grid.
import { Theme } from '../theme';
import { Palette, asphalt, lineTex, rumbleTex, gravelTex, tileTex, waterTex, concrete } from '../common';
import { makeTex, PF_GROUND, PF_EMISSIVE, PF_WALL } from '../../gfx/texture';
import { skyStrip, sunImg, cloudLayer, skylineLayer } from '../sky';
import { broadleaf, Lt } from '../flora';
import { building, billboard, streetLamp, startGantry, signPost } from '../structures';
import { makeProp, PropDef, Glow } from '../props';
import { R, Rng, rectf } from '../paint';
import { RGB, hex, mixRGB, ramp } from '../../gfx/color';
import { PixBuf, makeCanvas } from '../../gfx/pixbuf';
import { Lighting } from '../carSprites';
import { concretePortal } from './shared';
import { drawTextPix, glyphWidth } from '../../ui/fontpix';
import { tnoise } from '../../core/math';
import { PPM } from '../flora';

export const NIGHT_LIGHT: Lighting = {
  light: [-0.3, 0.9, -0.5],
  ambient: hex('#2a2c4a'),
  sun: hex('#9aa8d8'),
  skyTop: hex('#0c0e24'),
  skyHorizon: hex('#7a3a8a'),
  ground: hex('#1a1820'),
  outline: hex('#06060c'),
  night: true,
};

const NEON: Record<string, RGB> = {
  pink: hex('#ff3aa8'),
  cyan: hex('#3ae8ff'),
  yellow: hex('#ffe03a'),
  green: hex('#5aff8a'),
  violet: hex('#a85aff'),
  orange: hex('#ff8a3a'),
};

/** vertical neon blade sign on a pole */
function neonBlade(text: string, c: RGB, poleH: number): { img: HTMLCanvasElement; glows: Glow[]; w: number } {
  const chars = text.split('');
  const cw = 9, ch = 10;
  const pw = cw + 6, ph = chars.length * ch + 6;
  const W = pw + 4, H = ph + Math.round(poleH * PPM * 0.5);
  const pb = new PixBuf(W, H);
  const px = Math.round(W / 2);
  rectf(pb, px - 1, ph, 2, H - ph, () => [40, 40, 50]);
  rectf(pb, 2, 0, pw, ph, (x, y) => (x === 2 || y === 0 || x === pw + 1 || y === ph - 1 ? mixRGB(c, [255, 255, 255], 0.3) : [18, 14, 28]));
  for (let i = 0; i < chars.length; i++) {
    const g = chars[i];
    const gx = 2 + Math.round((pw - glyphWidth(g)) / 2);
    drawTextPix(pb, g, gx, 4 + i * ch, mixRGB(c, [255, 255, 255], 0.55), 1);
  }
  // emulate the glow halo inside the sprite (bright 1px rim)
  const wM = W / (PPM * 0.5);
  return { img: pb.toCanvas(), w: wM, glows: [{ x: 0, y: (H - ph / 2) / (PPM * 0.5), r: (ph / (PPM * 0.5)) * 0.75, color: c, reflect: true }] };
}

function starLayer(w: number, h: number, seed: number): HTMLCanvasElement {
  const pb = new PixBuf(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = tnoise(x * 1.7, y * 1.7, w * 1.7, h * 1.7, seed);
      if (n > 0.93) pb.setRGB(x, y, n > 0.975 ? [255, 255, 255] : [150, 160, 210], Math.round(255 * (1 - y / h)));
    }
  return pb.toCanvas();
}

export function buildCity(): Theme {
  const pal = new Palette();
  const rng = new Rng(3003);
  const lt: Lt = { dir: [-0.3, -0.9] };
  const roadC = '#2e3038';
  const [line, line2, line3] = lineTex(pal, '#e8e8f4', roadC);
  // street grid seen from the expressway: dark blocks, emissive lamps and windows
  const cityBelow = makeTex(
    pal,
    64,
    64,
    ramp(['#08080e', '#12121c', '#1c1c2a'], 3),
    PF_GROUND,
    0.5,
    (x, y) => {
      const sx = x % 32, sy = y % 32;
      if (sx < 3 || sy < 3) return (x + y) % 4 === 0 ? -1 : 0.6; // streets with lamps
      const n = tnoise(x * 0.9, y * 0.9, 57.6, 57.6, 5);
      if (n > 0.86) return -2; // lit windows warm
      if (n < 0.06) return -3; // cool lit
      return 0.2 + n * 0.25;
    },
    [
      { c: hex('#ffb04a'), f: PF_EMISSIVE | PF_GROUND },
      { c: hex('#ffe0a0'), f: PF_EMISSIVE | PF_GROUND },
      { c: hex('#8ad8ff'), f: PF_EMISSIVE | PF_GROUND },
    ]
  );
  const tex = {
    road: asphalt(pal, '#22242c', '#40424e', { patches: 0.5, seed: 17 }),
    bridgeRoad: concrete(pal, '#34363e', '#4a4c56', '#1e1e24', 6),
    tunnelRoad: asphalt(pal, '#26262c', '#3e3e46', { seed: 18 }),
    rumbleA: rumbleTex(pal, '#7a7a84'),
    rumbleB: rumbleTex(pal, '#4e4e58'),
    line,
    line2,
    line3,
    walk: tileTex(pal, '#2e2e3a', '#3c3c4a', '#1a1a22', 64, 1.6),
    plaza: gravelTex(pal, ['#1e1e26', '#2a2a34', '#383844'], 52, 1.5),
    cityBelow,
    water: waterTex(pal, ['#05060e', '#0c0e20', '#1a1a3a', '#3a2a5a'], '#ff6ac0', 35, 0.7),
    tunnelWall: makeTex(pal, 32, 32, ramp(['#2a2a30', '#4a4a52'], 4), PF_GROUND | PF_WALL, 1, (x, y) => (y % 16 < 1 ? 0 : 0.5 + (tnoise(x, y, 32, 32, 3) - 0.5) * 0.4)),
  };

  const sky = skyStrip(
    [
      [0, '#04050c'],
      [0.45, '#0e0e2a'],
      [0.75, '#2a1648'],
      [0.92, '#6a2a6a'],
      [1, '#b04a7a'],
    ],
    240,
    32
  );
  const W = 1024;
  const layers = [
    { img: starLayer(W, 140, 9), parallax: 0.3, y: -150 },
    { img: cloudLayer({ w: W, h: 50, seed: 31, cover: 0.4, lit: hex('#6a3a6a'), mid: hex('#3a2448'), shade: hex('#1a1430'), scaleX: 2.4, stratus: true, alpha: 0.85 }), parallax: 0.5, y: -60, drift: 2 },
    {
      img: skylineLayer({ w: W * 2, h: 110, seed: 32, wall: R(['#0a0a16', '#141428', '#1e1e3a'], 5), win: hex('#14142a'), winLit: hex('#ffcf7a'), litChance: 0.22, minH: 0.35, maxH: 0.9, haze: hex('#5a2a6a'), hazeAmt: 0.55, night: true, antenna: hex('#ff3a3a'), spacing: 2 }),
      parallax: 0.85,
      y: 2,
    },
    {
      img: skylineLayer({ w: W * 2, h: 150, seed: 33, wall: R(['#06060e', '#0e0e1e', '#18182e'], 5), win: hex('#101024'), winLit: hex('#ffe0a0'), litChance: 0.3, minH: 0.25, maxH: 0.85, haze: hex('#3a1a4a'), hazeAmt: 0.3, night: true, antenna: hex('#ff4a4a'), edgeLight: hex('#8a5aff') }),
      parallax: 1.1,
      y: 3,
    },
  ];

  // ---- props ----
  const P = (id: string, img: HTMLCanvasElement, w: number, o: Partial<PropDef> = {}) => makeProp(id, img, w, o);
  const props: Record<string, PropDef> = {};
  const walls = ['#1a1c2a', '#222034', '#1c2428', '#2a2230', '#181a22', '#242a36'];
  for (let i = 0; i < 6; i++) {
    const w = rng.range(14, 24), h = rng.range(28, 62);
    props['tower' + i] = P(
      'tower' + i,
      building(rng, { w, h, wall: hex(walls[i]), trim: hex('#3a3a4a'), win: hex('#121628'), winLit: hex(i % 2 ? '#ffd890' : '#d8f0ff'), litChance: rng.range(0.25, 0.5), style: i % 2 ? 'office' : 'tower', lt, night: true, side: i % 2 ? 5 : -5 }).toCanvas(),
      w + 5,
      { collide: w / 2 }
    );
  }
  const shopSigns: [string, RGB][] = [
    ['RAMEN', NEON.pink],
    ['ARCADE', NEON.cyan],
    ['24H', NEON.yellow],
    ['KARAOKE', NEON.violet],
  ];
  for (let i = 0; i < 4; i++) {
    const w = rng.range(12, 16);
    const [text, c] = shopSigns[i];
    props['shop' + i] = P(
      'shop' + i,
      building(rng, { w, h: rng.range(10, 16), wall: hex(walls[(i + 2) % 6]), trim: hex('#4a4a5a'), win: hex('#1a1e30'), winLit: hex('#ffe8b0'), litChance: 0.6, style: 'shop', lt, night: true, side: 3, sign: { text, bg: [16, 12, 24], fg: mixRGB(c, [255, 255, 255], 0.4) }, awning: c }).toCanvas(),
      w + 3,
      { collide: w / 2, glows: [{ x: -1.5, y: 7, r: 4, color: c, reflect: true }] }
    );
  }
  const blades: [string, RGB][] = [
    ['HOTEL', NEON.pink],
    ['BAR', NEON.cyan],
    ['NOODLE', NEON.orange],
    ['NEON', NEON.green],
    ['CLUB', NEON.violet],
  ];
  blades.forEach(([text, c], i) => {
    const b = neonBlade(text, c, 5);
    props['blade' + i] = P('blade' + i, b.img, b.w, { collide: 0.3, glows: b.glows });
  });
  const lampGlow = (dir: number): Glow[] => [{ x: dir * 1.75, y: 9, r: 2.6, color: hex('#ffc070'), reflect: true }];
  props.lampL = P('lampL', streetLamp({ h: 9, dir: 1, pole: hex('#3a3a46'), head: hex('#5a5a66'), lit: true, lightC: hex('#ffd090') }).toCanvas(), 3.2, { collide: 0.2, glows: lampGlow(1) });
  props.lampR = P('lampR', streetLamp({ h: 9, dir: -1, pole: hex('#3a3a46'), head: hex('#5a5a66'), lit: true, lightC: hex('#ffd090') }).toCanvas(), 3.2, { collide: 0.2, glows: lampGlow(-1) });
  const bbs: [string, string, RGB][] = [
    ['APEX COLA', 'ICE COLD', NEON.pink],
    ['NITRO FM', '99.1', NEON.cyan],
    ['MIRAGE', 'TIRES', NEON.yellow],
  ];
  bbs.forEach(([t1, t2, c], i) => {
    props['bb' + (i + 1)] = P(
      'bb' + (i + 1),
      billboard(rng, { w: 10, h: 4.6, text: t1, text2: t2, bg: mixRGB(c, [10, 10, 20], 0.55), bg2: mixRGB(c, [10, 10, 20], 0.75), fg: mixRGB(c, [255, 255, 255], 0.6), post: 4, lt, frame: c }).toCanvas(),
      10,
      { collide: 0.5, glows: [{ x: 0, y: 6.5, r: 6, color: c, reflect: true }] }
    );
  });
  const treeLeaf = R(['#06100c', '#0e1e16', '#1a3022', '#2a4a30'], 5);
  for (let i = 0; i < 2; i++) props['tree' + i] = P('tree' + i, broadleaf(rng, { h: 7, w: 5, leaf: treeLeaf, trunk: R(['#0a0808', '#1a1414', '#2a2020'], 3), lt }).toCanvas(), 5.4, { collide: 0.4 });
  // warehouse for the harbor
  for (let i = 0; i < 2; i++) {
    props['ware' + i] = P(
      'ware' + i,
      building(rng, { w: 26, h: 10, wall: hex(i ? '#26303a' : '#30262a'), trim: hex('#4a4a50'), win: hex('#101018'), winLit: hex('#ffd890'), litChance: 0.15, floors: 2, style: 'office', lt, night: true, side: 8 }).toCanvas(),
      34,
      { collide: 14 }
    );
  }
  // harbor crane light / buoy lights
  const buoy = makeCanvas(6, 10);
  {
    const x = buoy.getContext('2d')!;
    x.fillStyle = '#3a2020';
    x.fillRect(2, 3, 2, 7);
    x.fillStyle = '#ff4a3a';
    x.fillRect(1, 0, 4, 3);
  }
  props.buoy = P('buoy', buoy, 0.8, { glows: [{ x: 0, y: 1.2, r: 2.5, color: hex('#ff4a3a'), reflect: true }] });
  props.gantry = P('gantry', startGantry({ w: 24, color: hex('#2a2a36'), text: 'MIDNIGHT METRO', banner: hex('#1a0a2a'), fg: hex('#ff5ac0'), night: true }).toCanvas(), 24, {
    glows: [
      { x: -8, y: 7.4, r: 3, color: NEON.pink },
      { x: 8, y: 7.4, r: 3, color: NEON.pink },
    ],
  });
  props.exit = P(
    'exit',
    signPost({
      w: 6,
      h: 2.2,
      post: 5,
      postColor: hex('#3a3a46'),
      legs: 2,
      draw: (pb, x, y, w, h) => {
        rectf(pb, x, y, w, h, () => hex('#0e5a32'));
        rectf(pb, x + 1, y + 1, w - 2, 1, () => hex('#e8f0e8'));
        drawTextPix(pb, 'HARBOR', x + 4, y + 4, hex('#ffffff'), 1);
        drawTextPix(pb, 'EXIT 7 >', x + 4, y + 13, hex('#ffffff'), 1);
      },
    }).toCanvas(),
    6,
    { collide: 0.3, glows: [{ x: 0, y: 6.6, r: 2.5, color: hex('#5aff9a') }] }
  );

  return {
    id: 'city',
    name: 'MIDNIGHT METRO',
    pal,
    tex,
    layers,
    sky,
    skyHorizonFrac: 1,
    sun: { img: sunImg({ r: 7, core: '#f8f8ff', edge: '#d8dcf0', glow: '#8a90d0', glowR: 30 }), x: -190, y: -128, parallax: 1 },
    fogColor: hex('#2a1a3a'),
    fogDensity: 0.0042,
    ambient: [0.36, 0.38, 0.55],
    lampColor: [0.75, 0.55, 0.3],
    tunnelLight: [0.5, 0.42, 0.3],
    wet: 0.62,
    wetColor: [120, 60, 130],
    night: true,
    carLight: NIGHT_LIGHT,
    props,
    tunnel: { wall: hex('#4a4a54'), wall2: hex('#3a3a44'), ceil: hex('#26262e'), lamp: hex('#ffd890'), portal: concretePortal(hex('#3a3a44'), hex('#22222a'), 4), portalTint: hex('#0a0a12'), stripe: hex('#d8b040'), mottle: 0.04 },
    weather: 'rain',
    bridge: { deck: hex('#2a2a32'), side: hex('#1a1a22') },
    grade: { tint: [90, 40, 160], a: 0.1, mode: 'soft-light' },
    vignette: 0.45,
    music: 'city',
    ui: { a: '#ff3aa8', b: '#3ae8ff' },
  };
}
