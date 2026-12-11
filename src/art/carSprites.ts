import { renderModel } from '../gfx/raster3d';
import { RGB, hex } from '../gfx/color';
import { halfSize } from '../gfx/pixbuf';
import { CarDef, Paint, MODELS } from './carModels';

export interface Lighting {
  light: [number, number, number];
  ambient: RGB;
  sun: RGB;
  skyTop: RGB;
  skyHorizon: RGB;
  ground: RGB;
  outline: RGB;
  night: boolean;
}

export const YAW_STEPS = 9; // frames each side
export const YAW_MAX = 0.75; // radians at last frame

export interface CarFrame {
  img: HTMLCanvasElement;
  half: HTMLCanvasElement;
  quarter: HTMLCanvasElement;
  ax: number; // anchor x (ground center) in img pixels
  ay: number;
}
export interface CarSpriteSet {
  def: CarDef;
  scale: number; // px per meter at full size
  /** frames[yawIdx][brake?1:0][phase] ; yawIdx 0..2*YAW_STEPS */
  frames: CarFrame[][][];
  frame(yaw: number, brake: boolean, phase: number): CarFrame;
}

export function buildCarSprites(modelId: string, paint: Paint, lit: Lighting, scale: number, opts: { phases?: number; steps?: number } = {}): CarSpriteSet {
  const def = MODELS[modelId];
  const phases = opts.phases ?? 2;
  const steps = opts.steps ?? YAW_STEPS;
  const w = Math.ceil(scale * Math.max(5.2, def.length * 1.05)) + 4;
  const h = Math.ceil(scale * (modelId === 'truck' ? 4.6 : 2.7)) + 4;
  const frames: CarFrame[][][] = [];
  for (let yi = -steps; yi <= steps; yi++) {
    const yaw = (yi / steps) * YAW_MAX;
    const byBrake: CarFrame[][] = [];
    for (const brake of [false, true]) {
      const byPhase: CarFrame[] = [];
      for (let ph = 0; ph < phases; ph++) {
        const model = def.build(paint, { brake, lights: lit.night, phase: ph });
        const cy = Math.round(h - 3 - scale * 0.15);
        const buf = renderModel(model, {
          w,
          h,
          scale,
          yaw,
          pitch: 0.24,
          roll: -yaw * 0.06,
          cx: w / 2,
          cy,
          light: lit.light,
          ambient: lit.ambient,
          sun: lit.sun,
          skyTop: lit.skyTop,
          skyHorizon: lit.skyHorizon,
          ground: lit.ground,
          outline: lit.outline,
        });
        const img = buf.toCanvas();
        const half = halfSize(img);
        byPhase.push({ img, half, quarter: halfSize(half), ax: w / 2, ay: cy + scale * 0.15 });
      }
      byBrake.push(byPhase);
    }
    frames.push(byBrake);
  }
  return {
    def,
    scale,
    frames,
    frame(yaw: number, brake: boolean, phase: number) {
      let yi = Math.round((yaw / YAW_MAX) * steps);
      if (yi < -steps) yi = -steps;
      if (yi > steps) yi = steps;
      return frames[yi + steps][brake ? 1 : 0][phase % phases];
    },
  };
}

export const DAY_LIGHT: Lighting = {
  light: [-0.5, 0.9, -0.4],
  ambient: hex('#5a6070'),
  sun: hex('#fff4e0'),
  skyTop: hex('#4a90e0'),
  skyHorizon: hex('#cfe8ff'),
  ground: hex('#605848'),
  outline: hex('#121018'),
  night: false,
};
