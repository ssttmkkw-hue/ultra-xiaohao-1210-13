// Game shell: scenes (title, menus, selection, loading, race, results, GP standings, options).
import { Input } from '../core/input';
import { Renderer } from '../gfx/renderer';
import { audio } from '../audio/audio';
import { music } from '../audio/music';
import { Race, RaceConfig, Mode, GhostData } from '../game/race';
import { TRACKS, loadRace, Loaded, getTheme, getTrack, carSprites, TrackInfo } from '../tracks/index';
import { CARS } from '../game/cars';
import { drawHUD, slantPanel, TOUCH_LAYOUT } from './hud';
import { drawText, textWidth, fmtTime, ordinal } from './text';
import { save, persist, loadGhost, storeGhost } from '../core/storage';
import { clamp, lerp } from '../core/math';
import { makeCanvas } from '../gfx/pixbuf';
import { drawLogo } from './logo';
import { makeEndlessTrack, extendEndless } from '../tracks/endless';
import { CarSpriteSet } from '../art/carSprites';

type SceneId = 'title' | 'menu' | 'car' | 'track' | 'loading' | 'race' | 'results' | 'standings' | 'options' | 'howto';

interface Ctx {
  ctx: CanvasRenderingContext2D;
  scene: HTMLCanvasElement;
  sctx: CanvasRenderingContext2D;
  renderer: Renderer;
  input: Input;
  W: number;
  H: number;
}

const OUT = '#0a0c18';
const DIFF = [0.86, 0.93, 1.0];
const GP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

export class Game {
  c: Ctx;
  W: number;
  H: number;
  scene: SceneId = 'title';
  t = 0;
  st = 0; // scene time
  fps = 60;
  /** adaptive quality: set once sustained low frame rate is seen in a race (persists for the session) */
  lowQ = false;
  private lowT = 0;
  race: Race | null = null;
  attract: Race | null = null;
  attractLoading = false;
  sel = 0;
  mode: Mode = 'single';
  carIdx = 0;
  trackIdx = 0;
  loadP = 0;
  loadLabel = '';
  loaded: Loaded | null = null;
  paused = false;
  pauseSel = 0;
  resSel = 0;
  prev: HTMLCanvasElement;
  prevOk = false;
  gp: { round: number; points: Map<string, number>; names: Map<string, string>; results: { place: number }[] } | null = null;
  fade = 0;
  pending: (() => void) | null = null;
  previews = new Map<string, HTMLCanvasElement>();
  turn = 0;
  optSel = 0;
  lastResult: any = null;
  transition = 0;
  carSets = new Map<string, CarSpriteSet>();

  constructor(c: Ctx) {
    this.c = c;
    this.W = c.W;
    this.H = c.H;
    this.prev = makeCanvas(c.W, c.H);
    this.carIdx = Math.max(0, CARS.findIndex((x) => x.id === save.lastCar));
    this.trackIdx = Math.max(0, TRACKS.findIndex((x) => x.id === save.lastTrack));
    audio.setVolumes({ master: save.settings.master, music: save.settings.music, sfx: save.settings.sfx });
    this.startAttract();
  }

  resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.c.W = W;
    this.c.H = H;
    this.prev = makeCanvas(W, H);
  }

  go(s: SceneId) {
    this.scene = s;
    this.st = 0;
    this.sel = 0;
  }

  /** fade out, run fn, fade in */
  goFade(fn: () => void) {
    if (this.pending) return;
    this.pending = fn;
    this.fade = 0.0001;
  }

  // ---------------- attract mode ----------------
  async startAttract() {
    if (this.attractLoading) return;
    this.attractLoading = true;
    const info = TRACKS[Math.floor(Math.random() * TRACKS.length)];
    const ld = await loadRace(info.id, CARS[Math.floor(Math.random() * CARS.length)].id, 5, true, () => {}, undefined, 3);
    const cfg: RaceConfig = { mode: 'single', trackId: info.id, carId: CARS[0].id, laps: 99, difficulty: 1, rivals: 5, traffic: info.traffic * 0.6 };
    const r = new Race(cfg, ld.theme, ld.track, ld.sprites);
    r.silent = true;
    r.player.ai = null;
    r.phase = 'race';
    r.started = true;
    r.player.dist = 400 + Math.random() * 1500;
    for (const c of r.cars) if (c !== r.player) c.dist = r.player.dist + (Math.random() * 150 - 30);
    this.attract = r;
    this.attractLoading = false;
  }

  updateAttract(dt: number) {
    const r = this.attract;
    if (!r) return;
    // autopilot player using AI
    const P = r.player;
    if (!P.ai) {
      const { makeAI } = aiMod;
      P.ai = makeAI('cornerer', 1, 5);
    }
    const fakeInput = { controls: () => aiMod.aiDrive(P, P.ai, r.track, r.all, dt, r.gripTheme, true) } as any;
    audio.suppress = true;
    r.update(dt, fakeInput);
    audio.suppress = false;
  }

  renderAttract(dim: number) {
    const r = this.attract;
    const { sctx, renderer } = this.c;
    if (r) {
      r.render(renderer);
      r.weather.draw(sctx, r.cam, this.W, r.player.v);
      this.post(r);
    } else {
      sctx.fillStyle = '#0a0c18';
      sctx.fillRect(0, 0, this.W, this.H);
    }
    if (dim > 0) {
      sctx.fillStyle = `rgba(6,8,20,${dim})`;
      sctx.fillRect(0, 0, this.W, this.H);
    }
  }

  // ---------------- main update ----------------
  update(dt: number) {
    this.t += dt;
    this.st += dt;
    const inp = this.c.input;
    if (this.fade > 0 && !this.fadeIn) {
      this.fade += dt * 4;
      if (this.fade >= 1 && this.pending) {
        const f = this.pending;
        this.pending = null;
        f();
        this.fade = 1;
        this.fadeIn = true;
      }
    }
    if (this.fadeIn) {
      this.fade -= dt * 3;
      if (this.fade <= 0) {
        this.fade = 0;
        this.fadeIn = false;
      }
    }
    music.update();
    switch (this.scene) {
      case 'title':
        this.updateAttract(dt);
        if (!music.playing) music.play('title');
        if (this.st > 0.4 && (inp.wasPressed('ok') || inp.wasPressed('accel') || inp.taps.length || inp.wasPressed('drift'))) {
          audio.unlock();
          music.play('title');
          audio.ui('start');
          this.go('menu');
        }
        break;
      case 'menu':
      case 'options':
      case 'howto':
      case 'car':
      case 'track':
        this.updateAttract(dt);
        this.updateMenus(dt);
        break;
      case 'loading':
        break;
      case 'race':
        this.updateRace(dt);
        break;
      case 'results':
      case 'standings':
        if (this.race) {
          this.race.update(dt, inp);
        }
        this.updateResults(dt);
        break;
    }
  }
  fadeIn = false;

  // ---------------- menus ----------------
  menuItems() {
    return [
      { id: 'gp', label: 'ARCADE GRAND PRIX', sub: 'RACE ALL TRACKS. SCORE POINTS. TAKE THE CUP.' },
      { id: 'single', label: 'QUICK RACE', sub: 'PICK A CAR AND A TRACK. 8 CAR FIELD.' },
      { id: 'tt', label: 'TIME TRIAL', sub: 'CHASE YOUR GHOST. BEAT YOUR BEST LAP.' },
      { id: 'endless', label: 'ENDLESS HIGHWAY', sub: 'CLASSIC FUEL RUN. DODGE TRAFFIC. GO FAR.' },
      { id: 'options', label: 'OPTIONS', sub: 'SOUND, DIFFICULTY, CONTROLS' },
      { id: 'howto', label: 'HOW TO DRIVE', sub: 'CONTROLS AND TECHNIQUES' },
    ];
  }

  nav(n: number, delta: number) {
    audio.ui('move');
    return (n + delta + 1000) % 1000;
  }

  updateMenus(dt: number) {
    const inp = this.c.input;
    const up = inp.wasPressed('up'), down = inp.wasPressed('down'), left = inp.wasPressed('left'), right = inp.wasPressed('right');
    const ok = inp.wasPressed('ok') || inp.wasPressed('drift') && this.scene !== 'options';
    const back = inp.wasPressed('back');
    const tap = inp.taps[0];
    if (this.scene === 'menu') {
      const items = this.menuItems();
      if (up) this.sel = (this.nav(this.sel, -1)) % items.length;
      if (down) this.sel = (this.nav(this.sel, 1)) % items.length;
      let choose = ok;
      if (tap) {
        const i = this.menuHit(tap, items.length);
        if (i >= 0) {
          if (i === this.sel) choose = true;
          else {
            this.sel = i;
            audio.ui('move');
          }
        }
      }
      if (back) {
        audio.ui('back');
        this.go('title');
      }
      if (choose) {
        const id = items[this.sel].id;
        audio.ui('ok');
        if (id === 'options') {
          this.go('options');
        } else if (id === 'howto') this.go('howto');
        else {
          this.mode = id as Mode;
          this.go('car');
        }
      }
    } else if (this.scene === 'car') {
      if (left) {
        this.carIdx = (this.carIdx + CARS.length - 1) % CARS.length;
        audio.ui('move');
        this.turn = 0;
      }
      if (right) {
        this.carIdx = (this.carIdx + 1) % CARS.length;
        audio.ui('move');
        this.turn = 0;
      }
      this.turn += dt;
      let choose = ok;
      if (tap) {
        if (tap.x < this.W * 0.22) {
          this.carIdx = (this.carIdx + CARS.length - 1) % CARS.length;
          audio.ui('move');
        } else if (tap.x > this.W * 0.78 && tap.y < this.H - 50) {
          this.carIdx = (this.carIdx + 1) % CARS.length;
          audio.ui('move');
        } else if (tap.y > this.H - 50) {
          if (tap.x < 110) {
            audio.ui('back');
            this.go('menu');
            return;
          }
          choose = true;
        } else choose = true;
      }
      if (back) {
        audio.ui('back');
        this.go('menu');
      } else if (choose) {
        audio.ui('ok');
        save.lastCar = CARS[this.carIdx].id;
        persist();
        if (this.mode === 'gp') this.startGP();
        else this.go('track');
      }
    } else if (this.scene === 'track') {
      const n = TRACKS.length;
      if (left || up) {
        this.trackIdx = (this.trackIdx + n - 1) % n;
        audio.ui('move');
      }
      if (right || down) {
        this.trackIdx = (this.trackIdx + 1) % n;
        audio.ui('move');
      }
      let choose = ok;
      if (tap) {
        if (tap.y > this.H - 50) {
          if (tap.x < 110) {
            audio.ui('back');
            this.go('car');
            return;
          }
          choose = true;
        } else if (tap.x < this.W * 0.2) {
          this.trackIdx = (this.trackIdx + n - 1) % n;
          audio.ui('move');
        } else if (tap.x > this.W * 0.8) {
          this.trackIdx = (this.trackIdx + 1) % n;
          audio.ui('move');
        } else choose = true;
      }
      if (back) {
        audio.ui('back');
        this.go('car');
      } else if (choose) {
        audio.ui('ok');
        save.lastTrack = TRACKS[this.trackIdx].id;
        persist();
        this.startRace(this.mode, TRACKS[this.trackIdx].id);
      }
    } else if (this.scene === 'options') {
      const N = 8;
      if (up) this.optSel = (this.optSel + N - 1) % N;
      if (down) this.optSel = (this.optSel + 1) % N;
      if (up || down) audio.ui('move');
      let d = left ? -1 : right ? 1 : 0;
      if (tap) {
        const i = Math.floor((tap.y - 70) / 26);
        if (i >= 0 && i < N) {
          this.optSel = i;
          d = tap.x > this.W / 2 + 60 ? 1 : tap.x > this.W / 2 - 60 ? 1 : -1;
          if (i === N - 1) d = 1;
        } else if (tap.y > this.H - 50) {
          audio.ui('back');
          this.go('menu');
          return;
        }
      }
      if (ok && this.optSel === N - 1) d = 1;
      if (d) this.changeOpt(this.optSel, d);
      if (back) {
        audio.ui('back');
        persist();
        this.go('menu');
      }
    } else if (this.scene === 'howto') {
      if (back || ok || tap) {
        audio.ui('back');
        this.go('menu');
      }
    }
  }

  menuHit(p: { x: number; y: number }, n: number) {
    const y0 = 150;
    for (let i = 0; i < n; i++) {
      const y = y0 + i * 24;
      if (p.y >= y - 4 && p.y < y + 20 && p.x > this.W / 2 - 160 && p.x < this.W / 2 + 160) return i;
    }
    return -1;
  }

  changeOpt(i: number, d: number) {
    const s = save.settings;
    const step = (v: number) => clamp(Math.round((v + d * 0.1) * 10) / 10, 0, 1);
    if (i === 0) s.master = step(s.master);
    if (i === 1) s.music = step(s.music);
    if (i === 2) s.sfx = step(s.sfx);
    if (i === 3) s.difficulty = clamp(s.difficulty + d, 0, 2) as 0 | 1 | 2;
    if (i === 4) s.laps = clamp(s.laps + d, 0, 7);
    if (i === 5) s.traffic = !s.traffic;
    if (i === 6) s.autoAccel = !s.autoAccel;
    if (i === 7) s.showFps = !s.showFps;
    audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
    audio.ui('move');
    persist();
  }

  // ---------------- race lifecycle ----------------
  startGP() {
    this.gp = { round: 0, points: new Map(), names: new Map(), results: [] };
    this.startRace('gp', TRACKS[0].id);
  }

  startRace(mode: Mode, trackId: string) {
    this.mode = mode;
    this.goFade(async () => {
      this.go('loading');
      this.loadP = 0;
      music.stop();
      const info = TRACKS.find((t) => t.id === trackId)!;
      const carId = CARS[this.carIdx].id;
      const rivals = mode === 'tt' || mode === 'endless' ? 0 : 7;
      let override = undefined;
      let gen = undefined;
      if (mode === 'endless') {
        override = makeEndlessTrack(getTheme(info), info.id);
        gen = (t: any, upto: number) => extendEndless(t, getTheme(info), upto);
      }
      const ld = await loadRace(trackId, carId, rivals, (save.settings.traffic && info.traffic > 0) || mode === 'endless', (p, l) => {
        this.loadP = p;
        this.loadLabel = l;
      }, override, this.gp ? this.gp.round + 1 : 1);
      this.loaded = ld;
      this.trackId = trackId;
      this.endlessGen = gen;
      this.newRace();
    });
  }
  trackId = 'coast';
  endlessGen: any;

  newRace() {
    const ld = this.loaded!;
    const info = TRACKS.find((t) => t.id === this.trackId)!;
    const mode = this.mode;
    const laps = mode === 'gp' ? info.laps : mode === 'tt' ? 3 : mode === 'endless' ? 999 : save.settings.laps || info.laps;
    let ghost: GhostData | null = null;
    if (mode === 'tt') ghost = loadGhost(this.trackId);
    let track = ld.track;
    if (mode === 'endless') {
      track = makeEndlessTrack(ld.theme, info.id);
    }
    const cfg: RaceConfig = {
      mode,
      trackId: this.trackId,
      carId: CARS[this.carIdx].id,
      laps,
      difficulty: DIFF[save.settings.difficulty],
      rivals: mode === 'tt' || mode === 'endless' ? 0 : 7,
      traffic: mode === 'tt' ? 0 : mode === 'endless' ? 1 : save.settings.traffic ? info.traffic : 0,
      ghost,
      gpRound: this.gp?.round,
    };
    this.race?.stopAudio();
    this.race = new Race(cfg, ld.theme, track, ld.sprites, this.endlessGen ?? undefined);
    this.c.input.autoAccel = save.settings.autoAccel;
    this.paused = false;
    this.go('race');
    music.play(ld.theme.music);
    audio.ignition();
  }

  updateRace(dt: number) {
    const inp = this.c.input;
    const r = this.race!;
    // adaptive quality governor
    if (!this.lowQ && !this.paused && r.phase === 'race') {
      this.lowT = this.fps < 45 ? this.lowT + dt : Math.max(0, this.lowT - dt);
      if (this.lowT > 3) this.lowQ = true;
    }
    r.drawDistMax = this.lowQ ? 190 : 300;
    if (inp.usingTouch) inp.zones = TOUCH_LAYOUT(this.W, this.H);
    if (inp.wasPressed('pause') || inp.tapped('pause')) {
      this.paused = !this.paused;
      this.pauseSel = 0;
      audio.ui(this.paused ? 'back' : 'ok');
      if (this.paused) music.duck(true);
      else music.duck(false);
    }
    if (this.paused) {
      r.paused = true;
      r.audioUpdate(dt);
      const items = 3;
      if (inp.wasPressed('up')) this.pauseSel = (this.pauseSel + items - 1) % items;
      if (inp.wasPressed('down')) this.pauseSel = (this.pauseSel + 1) % items;
      if (inp.wasPressed('up') || inp.wasPressed('down')) audio.ui('move');
      let ok = inp.wasPressed('ok') || inp.wasPressed('drift');
      const tap = inp.taps[0];
      if (tap) {
        const i = Math.floor((tap.y - (this.H / 2 - 30)) / 22);
        if (i >= 0 && i < items) {
          this.pauseSel = i;
          ok = true;
        }
      }
      if (ok) {
        audio.ui('ok');
        if (this.pauseSel === 0) {
          this.paused = false;
          music.duck(false);
        } else if (this.pauseSel === 1) this.retry();
        else this.quitToMenu();
      }
      return;
    }
    r.paused = false;
    r.update(dt, inp);
    // finish -> results
    if ((r.phase === 'finish' && r.phaseT > 3.2) || (r.phase === 'over' && r.phaseT > 2.5)) {
      this.finishRace();
    }
  }

  retry() {
    this.paused = false;
    music.duck(false);
    this.goFade(() => this.newRace());
  }

  quitToMenu() {
    this.paused = false;
    music.duck(false);
    this.goFade(() => {
      this.race?.stopAudio();
      this.race = null;
      this.gp = null;
      music.play('title');
      this.go('menu');
    });
  }

  finishRace() {
    const r = this.race!;
    const P = r.player;
    const tid = this.trackId;
    save.races++;
    const res: any = { place: P.place, time: P.finishTime || r.time, bestLap: r.bestLap, laps: r.laps.slice(), newBestLap: false, newBestRace: false, mode: r.cfg.mode, score: r.stats.score, dist: P.dist };
    if (isFinite(r.bestLap) && (!(tid in save.bestLap) || r.bestLap < save.bestLap[tid])) {
      save.bestLap[tid] = r.bestLap;
      save.bestLapCar[tid] = r.cfg.carId;
      res.newBestLap = true;
    }
    if (r.cfg.mode !== 'endless' && P.finished && (r.cfg.mode === 'tt' || r.cfg.laps === TRACKS.find((t) => t.id === tid)!.laps)) {
      if (!(tid in save.bestRace) || P.finishTime < save.bestRace[tid]) {
        save.bestRace[tid] = P.finishTime;
        res.newBestRace = true;
      }
    }
    if (r.cfg.mode === 'tt' && r.bestGhost) {
      const old = loadGhost(tid);
      if (!old || r.bestGhost.lap < old.lap) storeGhost(tid, r.bestGhost);
    }
    if (r.cfg.mode === 'single' || r.cfg.mode === 'gp') {
      if (!save.wins[tid] || P.place < save.wins[tid]) save.wins[tid] = P.place;
    }
    if (r.cfg.mode === 'endless') {
      res.newBest = r.stats.score > save.endlessBest;
      save.endlessBest = Math.max(save.endlessBest, r.stats.score);
      save.endlessDist = Math.max(save.endlessDist, P.dist);
    }
    // standings
    const order = [...r.cars].sort((a, b) => a.place - b.place);
    res.standings = order.map((c) => ({ name: c.name, car: c.spec.name, place: c.place, time: c.finished ? c.finishTime : NaN, isPlayer: c.isPlayer, gap: c.finished ? c.finishTime - (order[0].finishTime || 0) : NaN, dist: c.dist }));
    res.stats = { ...r.stats };
    if (this.gp && r.cfg.mode === 'gp') {
      for (const c of r.cars) {
        const pts = GP_POINTS[c.place - 1] ?? 0;
        const key = c.isPlayer ? 'YOU' : c.name;
        this.gp.points.set(key, (this.gp.points.get(key) ?? 0) + pts);
        this.gp.names.set(key, c.spec.name);
      }
      res.gpPoints = GP_POINTS[P.place - 1] ?? 0;
    }
    persist();
    this.lastResult = res;
    this.resSel = 0;
    this.go('results');
  }

  updateResults(dt: number) {
    const inp = this.c.input;
    if (this.st < 0.8) return;
    const isGP = !!this.gp;
    const items = this.resultItems();
    if (inp.wasPressed('up') || inp.wasPressed('left')) {
      this.resSel = (this.resSel + items.length - 1) % items.length;
      audio.ui('move');
    }
    if (inp.wasPressed('down') || inp.wasPressed('right')) {
      this.resSel = (this.resSel + 1) % items.length;
      audio.ui('move');
    }
    let ok = inp.wasPressed('ok') || inp.wasPressed('drift') || inp.wasPressed('accel');
    const tap = inp.taps[0];
    if (tap && tap.y > this.H - 46) {
      const i = Math.floor(((tap.x - (this.W / 2 - (items.length * 120) / 2)) / 120));
      if (i >= 0 && i < items.length) {
        this.resSel = i;
        ok = true;
      }
    }
    if (!ok) return;
    audio.ui('ok');
    const id = items[this.resSel];
    if (this.scene === 'standings') {
      if (id === 'NEXT RACE') {
        this.gp!.round++;
        this.startRace('gp', TRACKS[this.gp!.round].id);
      } else this.quitToMenu();
      return;
    }
    if (id === 'RETRY') this.retry();
    else if (id === 'MENU') this.quitToMenu();
    else if (id === 'CONTINUE') {
      this.go('standings');
      this.resSel = 0;
    }
    void isGP;
  }

  resultItems(): string[] {
    if (this.scene === 'standings') {
      const last = this.gp!.round >= TRACKS.length - 1;
      return last ? ['FINISH'] : ['NEXT RACE', 'QUIT'];
    }
    if (this.gp) return ['CONTINUE', 'RETRY'];
    return ['RETRY', 'MENU'];
  }

  // ---------------- rendering ----------------
  render() {
    const { ctx, sctx, scene } = this.c;
    const W = this.W, H = this.H;
    sctx.imageSmoothingEnabled = false;
    switch (this.scene) {
      case 'title':
        this.renderAttract(0.15);
        this.drawTitle(sctx);
        break;
      case 'menu':
        this.renderAttract(0.55);
        this.drawMenu(sctx);
        break;
      case 'options':
        this.renderAttract(0.7);
        this.drawOptions(sctx);
        break;
      case 'howto':
        this.renderAttract(0.75);
        this.drawHowto(sctx);
        break;
      case 'car':
        this.renderAttract(0.7);
        this.drawCarSelect(sctx);
        break;
      case 'track':
        this.renderAttract(0.7);
        this.drawTrackSelect(sctx);
        break;
      case 'loading':
        this.drawLoading(sctx);
        break;
      case 'race':
        this.drawRace(sctx);
        break;
      case 'results':
        this.drawRace(sctx, true);
        this.drawResults(sctx);
        break;
      case 'standings':
        this.drawRace(sctx, true);
        this.drawStandings(sctx);
        break;
    }
    if (save.settings.showFps) drawText(sctx, Math.round(this.fps) + ' FPS', W - 4, H - 10, { align: 'right', color: '#7dff6a', shadow: OUT });
    if (this.fade > 0) {
      sctx.fillStyle = `rgba(5,6,12,${clamp(this.fade, 0, 1)})`;
      sctx.fillRect(0, 0, W, H);
    }
    if (ctx.canvas !== scene) ctx.drawImage(scene, 0, 0);
  }

  post(r: Race) {
    const { sctx } = this.c;
    const W = this.W, H = this.H;
    const th = r.theme;
    const P = r.player;
    // nitro zoom blur using previous frame
    const blur = (P.nitroOn || r.boostFlash > 0) && !this.lowQ;
    if (blur && this.prevOk) {
      const k = P.nitroOn ? 0.3 : r.boostFlash * 0.25;
      const z = P.nitroOn ? 14 : 8;
      sctx.globalAlpha = k;
      sctx.drawImage(this.prev, -z, -z * (H / W), W + 2 * z, H + 2 * z * (H / W));
      sctx.globalAlpha = 1;
    }
    // color grade
    if (th.grade) {
      sctx.globalCompositeOperation = th.grade.mode;
      sctx.fillStyle = `rgba(${th.grade.tint[0]},${th.grade.tint[1]},${th.grade.tint[2]},${th.grade.a})`;
      sctx.fillRect(0, 0, W, H);
      sctx.globalCompositeOperation = 'source-over';
    }
    // tunnel exit exposure bloom
    if (r.exposure > 0) {
      sctx.globalCompositeOperation = 'lighter';
      sctx.fillStyle = `rgba(255,250,235,${r.exposure * 0.55})`;
      sctx.fillRect(0, 0, W, H);
      sctx.globalCompositeOperation = 'source-over';
    }
    if (r.flash > 0) {
      sctx.fillStyle = `rgba(255,255,255,${r.flash * 0.5})`;
      sctx.fillRect(0, 0, W, H);
    }
    // vignette
    if (!this.lowQ) sctx.drawImage(this.vignette(th.vignette), 0, 0);
    // copy for blur next frame
    // (only while the blur is in use: a full-screen copy is not free on software-rendered canvases)
    if (blur) this.prev.getContext('2d')!.drawImage(this.c.scene, 0, 0);
    this.prevOk = blur;
  }
  private vig: HTMLCanvasElement | null = null;
  private vigK = -1;
  vignette(k: number) {
    if (this.vig && this.vigK === k && this.vig.width === this.W) return this.vig;
    const c = makeCanvas(this.W, this.H);
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(this.W / 2, this.H * 0.45, this.H * 0.35, this.W / 2, this.H * 0.45, this.W * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,10,${k})`);
    x.fillStyle = g;
    x.fillRect(0, 0, this.W, this.H);
    this.vig = c;
    this.vigK = k;
    return c;
  }

  drawRace(ctx: CanvasRenderingContext2D, noHud = false) {
    const r = this.race;
    if (!r) return;
    r.render(this.c.renderer);
    const lf = r.track.seg(r.player.dist).fog;
    r.weather.draw(ctx, r.cam, this.W, r.player.v, r.theme.weather === 'dust' ? lf - 0.6 : Math.max(1, lf * 0.7));
    this.post(r);
    if (!noHud) drawHUD(ctx, r, this.W, this.H, this.c.input, this.c.input.usingTouch);
    if (this.paused) this.drawPause(ctx);
  }

  drawPause(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    ctx.fillStyle = 'rgba(5,6,14,0.7)';
    ctx.fillRect(0, 0, W, H);
    drawText(ctx, 'PAUSED', W / 2, H / 2 - 70, { scale: 3, align: 'center', color: 'grad:#ffffff,#ffe27a,#ff9a3c', outline: OUT, italic: true });
    const items = ['RESUME', 'RESTART', 'QUIT TO MENU'];
    items.forEach((s, i) => {
      const y = H / 2 - 30 + i * 22;
      if (i === this.pauseSel) slantPanel(ctx, W / 2 - 90, y - 4, 180, 18, 8, 'rgba(255,90,60,0.85)', null);
      drawText(ctx, s, W / 2, y + 1, { scale: 1, align: 'center', color: '#ffffff', shadow: OUT });
    });
    drawText(ctx, 'ESC / P  RESUME', W / 2, H / 2 + 50, { align: 'center', color: '#8a94b8' });
  }

  drawTitle(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    drawLogo(ctx, W / 2, H * 0.3, this.t);
    if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, this.c.input.usingTouch ? 'TAP TO START' : 'PRESS ENTER', W / 2, H * 0.68, { scale: 2, align: 'center', color: '#ffffff', outline: OUT });
    drawText(ctx, 'ARROWS/WASD DRIVE   SPACE DRIFT   SHIFT NITRO', W / 2, H - 34, { align: 'center', color: '#c8d0f0', shadow: OUT });
    drawText(ctx, '(C) 2026 APEX MIRAGE TEAM  -  ORIGINAL GAME', W / 2, H - 18, { align: 'center', color: '#7a84a8', shadow: OUT });
  }

  drawHeader(ctx: CanvasRenderingContext2D, title: string, sub?: string) {
    slantPanel(ctx, -10, 14, textWidth(title, 3) + 60, 30, 12, 'rgba(255,80,50,0.9)', null);
    drawText(ctx, title, 18, 20, { scale: 3, color: '#ffffff', shadow: '#7a1a10', italic: true });
    if (sub) drawText(ctx, sub, 20, 50, { color: '#c8d0f0', shadow: OUT });
  }

  drawFooter(ctx: CanvasRenderingContext2D, left: string, right: string) {
    const W = this.W, H = this.H;
    if (this.c.input.usingTouch) {
      const tr = (t: string) => t.replace('ENTER SELECT   ESC BACK', 'TAP TWICE TO SELECT').replace('◄ ► CHOOSE   ESC BACK', '◄ BACK     TAP SIDES TO CHOOSE')
        .replace('ESC BACK', '◄ BACK').replace('LEFT/RIGHT CHANGE', 'TAP TO CHANGE').replace('ENTER CONFIRM', 'TAP CENTER TO CONFIRM').replace('ENTER RACE', 'TAP CENTER TO RACE');
      left = tr(left);
      right = tr(right);
    }
    ctx.fillStyle = 'rgba(5,6,14,0.75)';
    ctx.fillRect(0, H - 26, W, 26);
    ctx.fillStyle = 'rgba(255,90,60,0.9)';
    ctx.fillRect(0, H - 26, W, 1);
    drawText(ctx, left, 14, H - 17, { color: '#9fb4ff' });
    drawText(ctx, right, W - 14, H - 17, { color: '#ffffff', align: 'right' });
  }

  drawMenu(ctx: CanvasRenderingContext2D) {
    const W = this.W;
    drawLogo(ctx, W / 2, 70, this.t, 0.55);
    const items = this.menuItems();
    items.forEach((it, i) => {
      const y = 150 + i * 24;
      const on = i === this.sel;
      if (on) {
        const pulse = 0.85 + 0.15 * Math.sin(this.t * 6);
        slantPanel(ctx, W / 2 - 150, y - 5, 300, 20, 10, `rgba(255,${Math.round(80 * pulse)},50,0.92)`, null);
        drawText(ctx, '►', W / 2 - 138, y + 1, { color: '#ffffff' });
      }
      drawText(ctx, it.label, W / 2, y, { scale: on ? 2 : 1, align: 'center', color: on ? '#ffffff' : '#b8c0e0', shadow: OUT, italic: on });
    });
    const it = items[this.sel];
    drawText(ctx, it.sub, W / 2, 150 + items.length * 24 + 8, { align: 'center', color: '#ffe27a', shadow: OUT });
    const rec = save.endlessBest ? `ENDLESS BEST ${save.endlessBest}` : '';
    this.drawFooter(ctx, rec || `RACES ${save.races}`, 'ENTER SELECT   ESC BACK');
  }

  drawOptions(ctx: CanvasRenderingContext2D) {
    const W = this.W;
    this.drawHeader(ctx, 'OPTIONS');
    const s = save.settings;
    const bar = (v: number) => '[' + '#'.repeat(Math.round(v * 10)).padEnd(10, '-') + ']';
    const rows: [string, string][] = [
      ['MASTER VOLUME', bar(s.master)],
      ['MUSIC VOLUME', bar(s.music)],
      ['SFX VOLUME', bar(s.sfx)],
      ['DIFFICULTY', ['EASY', 'NORMAL', 'HARD'][s.difficulty]],
      ['QUICK RACE LAPS', s.laps ? String(s.laps) : 'AUTO'],
      ['TRAFFIC', s.traffic ? 'ON' : 'OFF'],
      ['TOUCH AUTO-GAS', s.autoAccel ? 'ON' : 'OFF'],
      ['SHOW FPS', s.showFps ? 'ON' : 'OFF'],
    ];
    rows.forEach(([k, v], i) => {
      const y = 76 + i * 26;
      const on = i === this.optSel;
      if (on) slantPanel(ctx, W / 2 - 200, y - 6, 400, 20, 8, 'rgba(255,90,60,0.85)', null);
      drawText(ctx, k, W / 2 - 180, y, { color: on ? '#ffffff' : '#b8c0e0', shadow: OUT });
      drawText(ctx, (on ? '< ' : '') + v + (on ? ' >' : ''), W / 2 + 180, y, { color: on ? '#ffffff' : '#ffe27a', align: 'right', shadow: OUT });
    });
    this.drawFooter(ctx, 'ESC BACK', 'LEFT/RIGHT CHANGE');
  }

  drawHowto(ctx: CanvasRenderingContext2D) {
    const W = this.W;
    this.drawHeader(ctx, 'HOW TO DRIVE');
    const lines: [string, string][] = [
      ['UP / W', 'ACCELERATE'],
      ['DOWN / S', 'BRAKE'],
      ['LEFT RIGHT / A D', 'STEER'],
      ['SPACE (HOLD) + STEER', 'DRIFT - RELEASE FOR A TURBO BOOST'],
      ['SHIFT / X (HOLD)', 'NITRO'],
      ['ESC / P', 'PAUSE'],
      ['GAMEPAD', 'RT GAS  LT BRAKE  X/RB DRIFT  Y/LB NITRO'],
    ];
    lines.forEach(([k, v], i) => {
      drawText(ctx, k, W / 2 - 20, 72 + i * 16, { align: 'right', color: '#ffe27a', shadow: OUT });
      drawText(ctx, v, W / 2, 72 + i * 16, { color: '#ffffff', shadow: OUT });
    });
    const tips = [
      'STEER THROUGH BENDS - SPEED PUSHES YOU WIDE.',
      'BRAKE BEFORE SHARP CORNERS, NOT IN THEM.',
      'HOLD A DRIFT UNTIL SPARKS TURN ORANGE FOR A BIG BOOST.',
      'DRAFT BEHIND CARS, PASS CLOSE AND DRIFT TO EARN NITRO.',
      'HOLD GAS AS THE LAST LIGHT TURNS ON FOR A PERFECT START.',
    ];
    tips.forEach((s, i) => drawText(ctx, '♦ ' + s, W / 2, 200 + i * 15, { align: 'center', color: '#c8d0f0', shadow: OUT }));
    this.drawFooter(ctx, 'ESC BACK', '');
  }

  getCarSet(i: number) {
    const spec = CARS[i];
    let s = this.carSets.get(spec.id);
    if (!s) {
      const th = this.attract?.theme ?? getTheme(TRACKS[0]);
      s = carSprites(spec.model, spec.paint, th, 84, 1, 12);
      this.carSets.set(spec.id, s);
    }
    return s;
  }

  drawCarSelect(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    const spec = CARS[this.carIdx];
    this.drawHeader(ctx, 'SELECT CAR', this.mode === 'gp' ? 'ARCADE GRAND PRIX' : this.mode === 'tt' ? 'TIME TRIAL' : this.mode === 'endless' ? 'ENDLESS HIGHWAY' : 'QUICK RACE');
    // turntable
    const set = this.getCarSet(this.carIdx);
    const steps = (set.frames.length - 1) / 2;
    const yaw = Math.sin(this.t * 0.8) * 0.7;
    const fr = set.frame(yaw, Math.floor(this.t * 1.2) % 4 === 0, 0);
    const cx = W * 0.36, cy = H * 0.62;
    // podium
    ctx.fillStyle = 'rgba(255,90,60,0.25)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 130, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,120,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 64, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const k = 1;
    ctx.drawImage(fr.img, Math.round(cx - fr.ax * k), Math.round(cy - fr.ay * k), fr.img.width * k, fr.img.height * k);
    void steps;
    // info
    const x = W * 0.62;
    drawText(ctx, spec.name, x, 70, { scale: 3, color: 'grad:#ffffff,#ffe27a,#ff9a3c', shadow: OUT, italic: true });
    drawText(ctx, spec.tagline, x, 96, { color: '#9fb4ff', shadow: OUT });
    const words = spec.desc.toUpperCase().split(' ');
    let line = '', ly = 112;
    for (const w of words) {
      if (textWidth(line + w + ' ') > W - x - 14) {
        drawText(ctx, line, x, ly, { color: '#d8e0ff', shadow: OUT });
        line = '';
        ly += 11;
      }
      line += w + ' ';
    }
    drawText(ctx, line, x, ly, { color: '#d8e0ff', shadow: OUT });
    const stats: [string, number][] = [
      ['TOP SPEED', spec.stats.speed],
      ['ACCEL', spec.stats.accel],
      ['HANDLING', spec.stats.handling],
      ['GRIP', spec.stats.grip],
      ['WEIGHT', spec.stats.weight],
    ];
    stats.forEach(([n, v], i) => {
      const y = 150 + i * 18;
      drawText(ctx, n, x, y, { color: '#c8d0f0', shadow: OUT });
      for (let b = 0; b < 10; b++) {
        ctx.fillStyle = b < v ? (b < 4 ? '#5aff8a' : b < 7 ? '#ffd23c' : '#ff5a3a') : 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + 80 + b * 9, y - 1, 7, 8);
      }
    });
    drawText(ctx, Math.round(spec.vmax * 3.6) + ' KM/H', x, 245, { scale: 2, color: '#ffffff', shadow: OUT });
    // arrows
    const a = Math.sin(this.t * 6) * 3;
    drawText(ctx, '◄', 16 - a, H / 2, { scale: 3, color: '#ffffff', shadow: OUT });
    drawText(ctx, '►', W - 32 + a, H / 2, { scale: 3, color: '#ffffff', shadow: OUT });
    // dots
    CARS.forEach((_, i) => {
      ctx.fillStyle = i === this.carIdx ? '#ff5a3a' : 'rgba(255,255,255,0.3)';
      ctx.fillRect(cx - CARS.length * 6 + i * 12, cy + 40, 8, 4);
    });
    this.drawFooter(ctx, '◄ ► CHOOSE   ESC BACK', 'ENTER CONFIRM');
  }

  trackPreview(info: TrackInfo): HTMLCanvasElement | null {
    let c = this.previews.get(info.id);
    if (c) return c;
    if (this.previewBusy) return null;
    this.previewBusy = true;
    setTimeout(() => {
      const th = getTheme(info);
      const tr = getTrack(info);
      const cv = makeCanvas(this.W, this.H);
      const x = cv.getContext('2d')!;
      x.imageSmoothingEnabled = false;
      const rr = new Renderer(x, this.W, this.H);
      const z = previewZ[info.id] ?? 600;
      const f = this.W / 2 / Math.tan((50 * Math.PI) / 180);
      const cam = { x: 0, y: tr.heightAt(z + 5) + 3.2, z, f, horizon: this.H * 0.42, heading: 0.4, lateral: 0, drawDist: 300, headlights: th.night ? 1 : 0 };
      for (const s of tr.segs) s.cars.length = 0;
      rr.render(tr, th, cam, 3);
      rr.drawSprites();
      this.previews.set(info.id, cv);
      this.previewBusy = false;
    }, 30);
    return null;
  }
  previewBusy = false;

  drawTrackSelect(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    const info = TRACKS[this.trackIdx];
    this.drawHeader(ctx, 'SELECT TRACK', this.mode === 'tt' ? 'TIME TRIAL' : this.mode === 'endless' ? 'ENDLESS HIGHWAY - SCENERY' : 'QUICK RACE');
    const pv = this.trackPreview(info);
    const pw = Math.round(W * 0.56), ph = Math.round(pw * (H / W));
    const px = 24, py = 64;
    ctx.fillStyle = '#000';
    ctx.fillRect(px - 2, py - 2, pw + 4, ph + 4);
    if (pv) ctx.drawImage(pv, px, py, pw, ph);
    else drawText(ctx, 'LOADING...', px + pw / 2, py + ph / 2, { align: 'center', color: '#ffffff' });
    ctx.strokeStyle = '#ff5a3a';
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 1, py - 1, pw + 2, ph + 2);
    const x = px + pw + 16;
    drawText(ctx, `${this.trackIdx + 1}/${TRACKS.length}`, x, 66, { color: '#9fb4ff', shadow: OUT });
    const nm = info.name.split(' ');
    drawText(ctx, nm[0], x, 80, { scale: 2, color: 'grad:#ffffff,#ffe27a,#ff9a3c', shadow: OUT, italic: true });
    drawText(ctx, nm.slice(1).join(' '), x, 98, { scale: 2, color: 'grad:#ffffff,#ffe27a,#ff9a3c', shadow: OUT, italic: true });
    drawText(ctx, info.sub, x, 120, { color: '#9fb4ff', shadow: OUT });
    const words = info.desc.toUpperCase().split(' ');
    let line = '', ly = 136;
    for (const w of words) {
      if (textWidth(line + w + ' ') > W - x - 10) {
        drawText(ctx, line, x, ly, { color: '#d8e0ff', shadow: OUT });
        line = '';
        ly += 11;
      }
      line += w + ' ';
    }
    drawText(ctx, line, x, ly, { color: '#d8e0ff', shadow: OUT });
    drawText(ctx, 'DIFFICULTY', x, ly + 22, { color: '#c8d0f0', shadow: OUT });
    for (let i = 0; i < 5; i++) drawText(ctx, '♦', x + 70 + i * 9, ly + 22, { color: i < info.difficulty ? '#ffd23c' : '#4a4e68' });
    const tr = getTrack(info);
    drawText(ctx, `LENGTH ${(tr.length / 1000).toFixed(2)} KM`, x, ly + 36, { color: '#c8d0f0', shadow: OUT });
    const bl = save.bestLap[info.id];
    drawText(ctx, 'BEST LAP ' + (bl ? fmtTime(bl, 2) : '-:--.--'), x, ly + 50, { color: '#ffe27a', shadow: OUT });
    const bp = save.wins[info.id];
    if (bp) drawText(ctx, 'BEST FINISH ' + ordinal(bp), x, ly + 64, { color: '#7dff6a', shadow: OUT });
    this.drawFooter(ctx, '◄ ► CHOOSE   ESC BACK', 'ENTER RACE');
  }

  drawLoading(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    ctx.fillStyle = '#07080f';
    ctx.fillRect(0, 0, W, H);
    drawLogo(ctx, W / 2, H * 0.32, this.t, 0.6);
    const bw = 240;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(W / 2 - bw / 2, H * 0.62, bw, 6);
    ctx.fillStyle = '#ff5a3a';
    ctx.fillRect(W / 2 - bw / 2, H * 0.62, Math.round(bw * this.loadP), 6);
    drawText(ctx, this.loadLabel, W / 2, H * 0.62 + 14, { align: 'center', color: '#9fb4ff' });
    const info = TRACKS.find((t) => t.id === this.trackId);
    void info;
  }

  drawResults(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    const res = this.lastResult;
    const a = clamp(this.st * 3, 0, 1);
    ctx.fillStyle = `rgba(5,6,14,${0.72 * a})`;
    ctx.fillRect(0, 0, W, H);
    if (this.st < 0.25) return;
    const mode = res.mode as Mode;
    if (mode === 'endless') {
      drawText(ctx, 'RUN OVER', W / 2, 30, { scale: 3, align: 'center', color: 'grad:#ffffff,#ffe27a,#ff9a3c', outline: OUT, italic: true });
      const rows: [string, string][] = [
        ['SCORE', String(res.score)],
        ['DISTANCE', (Math.max(0, res.dist - 45) / 1000).toFixed(2) + ' KM'],
        ['OVERTAKES', String(res.stats.overtakes)],
        ['NEAR MISSES', String(res.stats.nearMiss)],
        ['BEST COMBO', 'X' + res.stats.topCombo],
        ['TOP SPEED', Math.round(res.stats.maxSpeed) + ' KM/H'],
        ['HIGH SCORE', String(save.endlessBest)],
      ];
      rows.forEach(([k, v], i) => {
        drawText(ctx, k, W / 2 - 10, 80 + i * 22, { align: 'right', color: '#9fb4ff', shadow: OUT });
        drawText(ctx, v, W / 2 + 10, 76 + i * 22, { scale: 2, color: '#ffffff', shadow: OUT });
      });
      if (res.newBest) drawText(ctx, 'NEW HIGH SCORE!', W / 2, 250, { scale: 2, align: 'center', color: Math.floor(this.t * 4) % 2 ? '#ffe27a' : '#ff7a3a', outline: OUT });
    } else {
      const title = mode === 'tt' ? 'TIME TRIAL' : res.place === 1 ? 'YOU WIN!' : `${ordinal(res.place)} PLACE`;
      drawText(ctx, title, W / 2, 22, { scale: 3, align: 'center', color: res.place === 1 || mode === 'tt' ? 'grad:#ffffff,#ffe27a,#ff9a3c' : 'grad:#ffffff,#c8d0f0,#8a94b8', outline: OUT, italic: true });
      // left: standings
      if (mode !== 'tt') {
        const x0 = 24;
        slantPanel(ctx, x0 - 10, 52, 270, 176, 10, 'rgba(10,12,30,0.75)');
        res.standings.forEach((s: any, i: number) => {
          const y = 60 + i * 20;
          if (s.isPlayer) {
            ctx.fillStyle = 'rgba(255,90,60,0.8)';
            ctx.fillRect(x0 - 4, y - 4, 260, 16);
          }
          drawText(ctx, ordinal(s.place), x0, y, { color: s.place <= 3 ? '#ffe27a' : '#ffffff', shadow: OUT });
          drawText(ctx, s.name, x0 + 34, y, { color: '#ffffff', shadow: OUT });
          drawText(ctx, s.car, x0 + 118, y, { color: '#9fb4ff', shadow: OUT });
          const tt = isNaN(s.time) ? '--' : i === 0 ? fmtTime(s.time, 2) : '+' + (s.gap as number).toFixed(2);
          drawText(ctx, tt, x0 + 250, y, { color: '#d8e0ff', align: 'right', shadow: OUT });
        });
      }
      const x = mode === 'tt' ? W / 2 - 110 : W - 230;
      const rows: [string, string, boolean?][] = [
        ['TOTAL TIME', fmtTime(res.time, 3), res.newBestRace],
        ['BEST LAP', fmtTime(res.bestLap, 3), res.newBestLap],
        ...res.laps.map((l: number, i: number) => [`LAP ${i + 1}`, fmtTime(l, 3)] as [string, string]),
        ['OVERTAKES', String(res.stats.overtakes)],
        ['NEAR MISSES', String(res.stats.nearMiss)],
        ['DRIFT BOOSTS', String(res.stats.drifts)],
        ['TOP SPEED', Math.round(res.stats.maxSpeed) + ' KM/H'],
      ];
      if (res.gpPoints !== undefined) rows.push(['GP POINTS', '+' + res.gpPoints]);
      rows.forEach(([k, v, nb], i) => {
        const y = 60 + i * 15;
        drawText(ctx, k, x, y, { color: '#9fb4ff', shadow: OUT });
        drawText(ctx, v, x + 200, y, { color: nb ? (Math.floor(this.t * 4) % 2 ? '#ffe27a' : '#ff9a3c') : '#ffffff', align: 'right', shadow: OUT });
        if (nb) drawText(ctx, 'NEW!', x + 96, y, { color: Math.floor(this.t * 4) % 2 ? '#ffe27a' : '#ff7a3a', shadow: OUT });
      });
    }
    // buttons
    const items = this.resultItems();
    const bw = 120;
    const bx = W / 2 - (items.length * bw) / 2;
    items.forEach((s, i) => {
      const on = i === this.resSel;
      slantPanel(ctx, bx + i * bw + 6, H - 40, bw - 12, 22, 8, on ? 'rgba(255,90,60,0.95)' : 'rgba(20,24,50,0.85)', null);
      drawText(ctx, s, bx + i * bw + bw / 2, H - 33, { align: 'center', color: '#ffffff', shadow: OUT });
    });
  }

  drawStandings(ctx: CanvasRenderingContext2D) {
    const W = this.W, H = this.H;
    const gp = this.gp!;
    ctx.fillStyle = 'rgba(5,6,14,0.82)';
    ctx.fillRect(0, 0, W, H);
    const last = gp.round >= TRACKS.length - 1;
    drawText(ctx, last ? 'FINAL STANDINGS' : `GP STANDINGS - ROUND ${gp.round + 1}/${TRACKS.length}`, W / 2, 22, { scale: 2, align: 'center', color: 'grad:#ffffff,#ffe27a,#ff9a3c', outline: OUT, italic: true });
    const rows = [...gp.points.entries()].sort((a, b) => b[1] - a[1]);
    rows.forEach(([name, pts], i) => {
      const y = 56 + i * 20;
      const me = name === 'YOU';
      if (me) {
        ctx.fillStyle = 'rgba(255,90,60,0.8)';
        ctx.fillRect(W / 2 - 150, y - 4, 300, 16);
      }
      drawText(ctx, ordinal(i + 1), W / 2 - 140, y, { color: i < 3 ? '#ffe27a' : '#ffffff', shadow: OUT });
      drawText(ctx, name, W / 2 - 100, y, { color: '#ffffff', shadow: OUT });
      drawText(ctx, gp.names.get(name) ?? '', W / 2, y, { color: '#9fb4ff', shadow: OUT });
      drawText(ctx, pts + ' PTS', W / 2 + 140, y, { color: '#ffffff', align: 'right', shadow: OUT });
    });
    if (last) {
      const place = rows.findIndex((r) => r[0] === 'YOU') + 1;
      if (!this.gpSaved) {
        this.gpSaved = true;
        if (!save.gpBest || place < save.gpBest) save.gpBest = place;
        if (place === 1) save.gpTrophies++;
        persist();
      }
      const cup = place === 1 ? 'GOLD CUP!' : place === 2 ? 'SILVER CUP' : place === 3 ? 'BRONZE CUP' : 'NO TROPHY - TRY AGAIN';
      drawText(ctx, cup, W / 2, 230, { scale: 2, align: 'center', color: place <= 3 ? (Math.floor(this.t * 4) % 2 ? '#ffe27a' : '#ffffff') : '#c8d0f0', outline: OUT });
    }
    const items = this.resultItems();
    const bw = 120;
    const bx = W / 2 - (items.length * bw) / 2;
    items.forEach((s, i) => {
      const on = i === this.resSel;
      slantPanel(ctx, bx + i * bw + 6, H - 40, bw - 12, 22, 8, on ? 'rgba(255,90,60,0.95)' : 'rgba(20,24,50,0.85)', null);
      drawText(ctx, s, bx + i * bw + bw / 2, H - 33, { align: 'center', color: '#ffffff', shadow: OUT });
    });
  }
  gpSaved = false;
}

const previewZ: Record<string, number> = { coast: 2580, autumn: 1200, city: 900, desert: 1500, snow: 1560 };

import * as aiMod from '../game/ai';
void lerp;
