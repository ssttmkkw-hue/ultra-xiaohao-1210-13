import { TRACKS, getTheme, getTrack } from './tracks/index';
import { Renderer } from './gfx/renderer';
const W = 640, H = 360;
const cv = document.getElementById('c') as HTMLCanvasElement;
cv.width = W; cv.height = H;
cv.style.width = W * 2 + 'px'; cv.style.height = H * 2 + 'px'; cv.style.imageRendering = 'pixelated';
const ctx = cv.getContext('2d')!;
ctx.imageSmoothingEnabled = false;
const t0 = performance.now();
const q0 = new URLSearchParams(location.search);
const info = TRACKS.find((t) => t.id === (q0.get('t') || 'coast'))!;
const th = getTheme(info);
const tr = getTrack(info);
console.log('build ms', performance.now() - t0, 'segs', tr.segs.length, 'pal', th.pal.n);
const r = new Renderer(ctx, W, H);
const q = new URLSearchParams(location.search);
let z = +(q.get('z') || 100);
const cam = { x: +(q.get('x') || 0), y: 0, z, f: W / 2 / Math.tan((100 / 2) * Math.PI / 180), horizon: H * 0.42, heading: 0, lateral: 0, drawDist: 300, headlights: q0.get('hl') ? +q0.get('hl')! : th.night ? 1 : 0 };
let heading = 0;
function frame() {
  const t = performance.now();
  cam.y = tr.heightAt(cam.z + 5) + 2.4;
  r.render(tr, th, cam, t / 1000);
  r.drawSprites();
  (window as any).ms = performance.now() - t;
}
frame();
(window as any).done = true;
console.log('frame ms', (window as any).ms);
