import { RGB } from '../gfx/color';
import { Palette, Tex } from '../gfx/texture';
import { PropDef } from './props';
import { Lighting } from './carSprites';

export interface BgLayer {
  img: HTMLCanvasElement;
  parallax: number; // horizontal factor relative to heading rotation
  y: number; // image bottom offset relative to horizon (px, positive = below horizon)
  drift?: number; // px per second auto scroll (clouds)
  vpar?: number; // vertical parallax with pitch
  additive?: boolean;
}

export interface Theme {
  id: string;
  name: string;
  pal: Palette;
  tex: Record<string, Tex>;
  layers: BgLayer[];
  sky: HTMLCanvasElement; // vertical gradient strip (1 x N), N covers top..horizon+something
  skyHorizonFrac: number; // where in the sky strip the horizon sits (0..1)
  sun?: { img: HTMLCanvasElement; x: number; y: number; parallax: number }; // y relative to horizon
  fogColor: RGB;
  fogDensity: number; // per meter
  ambient: RGB; // road light multiplier (0..1.x)
  lampColor: RGB;
  tunnelLight: RGB;
  wet: number; // 0..1 reflective road
  wetColor: RGB; // reflection color near horizon
  night: boolean;
  carLight: Lighting;
  props: Record<string, PropDef>;
  tunnel: { wall: RGB; wall2: RGB; ceil: RGB; lamp: RGB; portal: HTMLCanvasElement; portalTint: RGB; stripe?: RGB; mottle?: number };
  weather: 'none' | 'leaves' | 'snow' | 'dust' | 'rain' | 'spray';
  bridge?: { deck: RGB; side: RGB };
  grade: { tint: RGB; a: number; mode: GlobalCompositeOperation } | null;
  vignette: number;
  music: string;
  /** colors used in UI previews */
  ui: { a: string; b: string };
}
