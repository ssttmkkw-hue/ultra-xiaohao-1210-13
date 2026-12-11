// Entry: canvas setup, resolution, main loop and scene management.
import { Input } from './core/input';
import { audio } from './audio/audio';
import { Renderer } from './gfx/renderer';
import { makeCanvas } from './gfx/pixbuf';
import { Game } from './ui/game';
import './style.css';

const H = 360;
function calcW() {
  const a = window.innerWidth / Math.max(1, window.innerHeight);
  let w = Math.round((H * a) / 2) * 2;
  return Math.max(540, Math.min(820, w));
}

const canvas = document.getElementById('game') as HTMLCanvasElement;
let W = calcW();
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d', { alpha: false })!;
ctx.imageSmoothingEnabled = false;
const scene = makeCanvas(W, H);
const sctx = scene.getContext('2d')!;
sctx.imageSmoothingEnabled = false;
const renderer = new Renderer(sctx, W, H);
const input = new Input(canvas);

function fit() {
  const nw = calcW();
  if (nw !== W) {
    W = nw;
    canvas.width = W;
    scene.width = W;
    sctx.imageSmoothingEnabled = false;
    ctx.imageSmoothingEnabled = false;
    renderer.resize(W, H);
    game.resize(W, H);
  }
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
}
input.toGame = (cx, cy) => {
  const r = canvas.getBoundingClientRect();
  return { x: ((cx - r.left) / r.width) * W, y: ((cy - r.top) / r.height) * H };
};

const game = new Game({ ctx, scene, sctx, renderer, input, W, H });
window.addEventListener('resize', fit);
fit();

const unlock = () => {
  audio.unlock();
};
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);
window.addEventListener('touchstart', unlock);

let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now: number) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt <= 0) dt = 0.001;
  input.pollPad();
  game.update(dt);
  game.render();
  input.endFrame();
  fpsAcc += dt;
  fpsN++;
  if (fpsAcc > 1) {
    game.fps = fpsN / fpsAcc;
    fpsAcc = 0;
    fpsN = 0;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as any).__game = game;
