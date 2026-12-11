// Procedural audio: engine synthesis, environment, SFX, buses and reverb (Web Audio API).
import type { EngineVoice } from '../game/cars';

export interface EngineParams {
  rpm: number;
  throttle: number;
  load: number; // 0..1 accel effort
  speed: number; // m/s
  nitro: boolean;
  gear: number;
}

function noiseBuffer(ctx: BaseAudioContext, sec = 2, color: 'white' | 'pink' | 'brown' = 'white') {
  const len = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (color === 'white') d[i] = w;
    else if (color === 'brown') {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
  }
  return b;
}

function shaperCurve(k: number) {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return c;
}

export class EngineSynth {
  ctx: AudioContext;
  out: GainNode;
  pan: StereoPannerNode;
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  oscSub: OscillatorNode;
  whine: OscillatorNode | null = null;
  whineG: GainNode | null = null;
  gA: GainNode;
  gB: GainNode;
  gSub: GainNode;
  noise: AudioBufferSourceNode;
  noiseBP: BiquadFilterNode;
  noiseG: GainNode;
  shaper: WaveShaperNode;
  lp: BiquadFilterNode;
  lp2: BiquadFilterNode;
  am: GainNode;
  amOsc: OscillatorNode;
  amDepth: GainNode;
  v: EngineVoice;
  lastThrottle = 0;
  popTimer = 0;
  sfx: AudioSys;

  constructor(sys: AudioSys, v: EngineVoice, dest: AudioNode, vol = 1) {
    const ctx = sys.ctx;
    this.sfx = sys;
    this.ctx = ctx;
    this.v = v;
    const t = ctx.currentTime;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.out.connect(this.pan).connect(dest);
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.Q.value = 2.5;
    this.lp2 = ctx.createBiquadFilter();
    this.lp2.type = 'lowpass';
    this.lp2.frequency.value = 6000;
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = shaperCurve(1.5 + v.rough * 3);
    this.shaper.oversample = '2x';
    this.am = ctx.createGain();
    this.am.gain.value = 1;
    const pre = ctx.createGain();
    pre.gain.value = 0.55;
    // harmonic waves
    const mkWave = (harm: number[]) => {
      const re = new Float32Array(harm.length + 1), im = new Float32Array(harm.length + 1);
      harm.forEach((a, i) => (im[i + 1] = a));
      return ctx.createPeriodicWave(re, im);
    };
    const h1 = v.cyl >= 10 ? [1, 0.7, 0.55, 0.42, 0.3, 0.26, 0.2, 0.14, 0.1, 0.08] : v.cyl === 8 ? [1, 0.9, 0.4, 0.55, 0.22, 0.3, 0.12, 0.15] : [1, 0.5, 0.65, 0.3, 0.45, 0.2, 0.3, 0.1, 0.15];
    this.oscA = ctx.createOscillator();
    this.oscA.setPeriodicWave(mkWave(h1));
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'sawtooth';
    this.oscB.detune.value = 7;
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'triangle';
    this.gA = ctx.createGain();
    this.gA.gain.value = 0.6;
    this.gB = ctx.createGain();
    this.gB.gain.value = 0.22 + v.rough * 0.15;
    this.gSub = ctx.createGain();
    this.gSub.gain.value = 0.25 + (v.cyl === 8 ? 0.35 : 0);
    this.oscA.connect(this.gA).connect(pre);
    this.oscB.connect(this.gB).connect(pre);
    this.oscSub.connect(this.gSub).connect(pre);
    // lumpy AM (cylinder imbalance)
    this.amOsc = ctx.createOscillator();
    this.amOsc.type = 'sine';
    this.amDepth = ctx.createGain();
    this.amDepth.gain.value = 0.12 + v.rough * 0.25;
    this.amOsc.connect(this.amDepth).connect(this.am.gain);
    pre.connect(this.am).connect(this.shaper).connect(this.lp).connect(this.lp2).connect(this.out);
    // intake noise
    this.noise = ctx.createBufferSource();
    this.noise.buffer = sys.noiseW;
    this.noise.loop = true;
    this.noiseBP = ctx.createBiquadFilter();
    this.noiseBP.type = 'bandpass';
    this.noiseBP.Q.value = 0.9;
    this.noiseG = ctx.createGain();
    this.noiseG.gain.value = 0;
    this.noise.connect(this.noiseBP).connect(this.noiseG).connect(this.out);
    if (v.whine || v.turbo) {
      this.whine = ctx.createOscillator();
      this.whine.type = 'sine';
      this.whineG = ctx.createGain();
      this.whineG.gain.value = 0;
      this.whine.connect(this.whineG).connect(this.out);
      this.whine.start(t);
    }
    for (const o of [this.oscA, this.oscB, this.oscSub, this.amOsc]) o.start(t);
    this.noise.start(t);
    this.out.gain.setTargetAtTime(0.5 * vol, t, 0.3);
  }

  set(p: EngineParams, vol = 1, dt = 1 / 60) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this.v;
    const fire = (p.rpm / 60) * (v.cyl / 2) * 0.5 * v.base; // perceived fundamental
    const f = Math.max(20, fire);
    const tc = 0.03;
    this.oscA.frequency.setTargetAtTime(f, t, tc);
    this.oscB.frequency.setTargetAtTime(f * 2.0, t, tc);
    this.oscSub.frequency.setTargetAtTime(f * 0.5, t, tc);
    this.amOsc.frequency.setTargetAtTime(f / (v.cyl >= 10 ? 4 : 2), t, tc);
    const rn = Math.min(1.1, (p.rpm - v.idle) / (v.redline - v.idle));
    const thr = p.throttle;
    const cutoff = 280 + rn * (1800 + v.bright * 2600) + thr * (700 + v.bright * 900) + (p.nitro ? 1200 : 0);
    this.lp.frequency.setTargetAtTime(cutoff, t, 0.05);
    this.noiseBP.frequency.setTargetAtTime(f * 3.2 + 300, t, tc);
    this.noiseG.gain.setTargetAtTime((0.04 + thr * 0.16 * (0.4 + rn)) * (0.6 + v.rough), t, 0.05);
    const load = thr > 0.1 ? 1 : 0.55;
    this.out.gain.setTargetAtTime((0.26 + rn * 0.2) * load * vol * (p.nitro ? 1.15 : 1), t, 0.06);
    if (this.whine && this.whineG) {
      this.whine.frequency.setTargetAtTime(f * (v.turbo ? 9 : 5.5), t, 0.1);
      this.whineG.gain.setTargetAtTime((v.whine ?? 0.18) * 0.05 * rn * (v.turbo ? thr : 1) * vol, t, 0.1);
    }
    // lift-off crackle
    if (this.lastThrottle > 0.5 && thr < 0.2 && rn > 0.5) this.popTimer = 0.6;
    if (this.popTimer > 0) {
      this.popTimer -= dt;
      if (Math.random() < dt * 14) this.sfx.pop(vol * 0.6);
    }
    if (v.turbo && this.lastThrottle > 0.6 && thr < 0.2 && rn > 0.45) this.sfx.blowoff(vol);
    this.lastThrottle = thr;
  }

  shift() {
    const t = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(g.value * 0.35, t + 0.04);
    g.linearRampToValueAtTime(g.value, t + 0.16);
  }

  stop() {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.08);
    const all = [this.oscA, this.oscB, this.oscSub, this.amOsc, this.noise, this.whine].filter(Boolean) as AudioScheduledSourceNode[];
    setTimeout(() => {
      for (const o of all) {
        try {
          o.stop();
        } catch {}
      }
      this.pan.disconnect();
    }, 400);
  }
}

export class AudioSys {
  ctx!: AudioContext;
  ready = false;
  master!: GainNode;
  sfxBus!: GainNode;
  musicBus!: GainNode;
  engineBus!: GainNode;
  reverb!: ConvolverNode;
  revSend!: GainNode;
  noiseW!: AudioBuffer;
  noiseP!: AudioBuffer;
  noiseB!: AudioBuffer;
  // continuous voices
  wind!: { src: AudioBufferSourceNode; lp: BiquadFilterNode; g: GainNode };
  skid!: { g: GainNode; bp: BiquadFilterNode; o1: OscillatorNode; o2: OscillatorNode; lfo: OscillatorNode };
  rumble!: { g: GainNode; o: OscillatorNode };
  offroad!: { g: GainNode; lp: BiquadFilterNode };
  scrape!: { g: GainNode };
  nitroLoop!: { g: GainNode; bp: BiquadFilterNode };
  vol = { master: 0.8, music: 0.55, sfx: 0.9 };
  /** when true, one-shot sfx are dropped (attract mode) */
  suppress = false;
  lastPop = 0;
  lastBlow = 0;

  unlock() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    this.noiseW = noiseBuffer(ctx, 2, 'white');
    this.noiseP = noiseBuffer(ctx, 2, 'pink');
    this.noiseB = noiseBuffer(ctx, 2, 'brown');
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = this.vol.master;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.vol.sfx;
    this.sfxBus.connect(this.master);
    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = 1;
    this.engineBus.connect(this.sfxBus);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.vol.music;
    this.musicBus.connect(this.master);
    // reverb
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 600 ? i / 600 : 1);
    }
    this.reverb.buffer = ir;
    this.revSend = ctx.createGain();
    this.revSend.gain.value = 0.05;
    this.engineBus.connect(this.revSend);
    this.revSend.connect(this.reverb).connect(this.sfxBus);
    this.buildContinuous();
    this.ready = true;
  }

  setVolumes(v: { master: number; music: number; sfx: number }) {
    this.vol = v;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(v.music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
  }

  private loopNoise(buf: AudioBuffer) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start();
    return s;
  }

  private buildContinuous() {
    const ctx = this.ctx;
    // wind
    {
      const src = this.loopNoise(this.noiseP);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 180;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(hp).connect(lp).connect(g).connect(this.sfxBus);
      this.wind = { src, lp, g };
    }
    // tire squeal
    {
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.value = 980;
      o2.frequency.value = 1012;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 7;
      const lg = ctx.createGain();
      lg.gain.value = 40;
      lfo.connect(lg);
      lg.connect(o1.frequency);
      lg.connect(o2.frequency);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1300;
      bp.Q.value = 3;
      const nz = this.loopNoise(this.noiseW);
      const nbp = ctx.createBiquadFilter();
      nbp.type = 'bandpass';
      nbp.frequency.value = 2200;
      nbp.Q.value = 1.5;
      const ng = ctx.createGain();
      ng.gain.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      const mix = ctx.createGain();
      mix.gain.value = 0.18;
      o1.connect(mix);
      o2.connect(mix);
      mix.connect(bp);
      nz.connect(nbp).connect(ng).connect(bp);
      bp.connect(g).connect(this.sfxBus);
      o1.start();
      o2.start();
      lfo.start();
      this.skid = { g, bp, o1, o2, lfo };
    }
    // rumble strip buzz
    {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 90;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 400;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(lp).connect(g).connect(this.sfxBus);
      o.start();
      this.rumble = { g, o };
    }
    // offroad gravel
    {
      const src = this.loopNoise(this.noiseB);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(lp).connect(g).connect(this.sfxBus);
      const src2 = this.loopNoise(this.noiseW);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3000;
      bp.Q.value = 0.7;
      const g2 = ctx.createGain();
      g2.gain.value = 0.12;
      src2.connect(bp).connect(g2).connect(g);
      this.offroad = { g, lp };
    }
    // wall scrape
    {
      const src = this.loopNoise(this.noiseW);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2600;
      bp.Q.value = 4;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.sfxBus);
      this.scrape = { g };
    }
    // nitro roar
    {
      const src = this.loopNoise(this.noiseP);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.sfxBus);
      this.nitroLoop = { g, bp };
    }
  }

  /** per-frame environment update */
  env(o: { speed: number; vmax: number; skid: number; rumble: number; offroad: number; scrape: number; nitro: boolean; tunnel: boolean; paused?: boolean }) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const sp = Math.min(1.3, o.speed / o.vmax);
    const mute = o.paused ? 0 : 1;
    this.wind.g.gain.setTargetAtTime(mute * (sp * sp * 0.24 + (o.nitro ? 0.08 : 0)), t, 0.1);
    this.wind.lp.frequency.setTargetAtTime(400 + sp * 2600 + (o.nitro ? 1500 : 0), t, 0.1);
    this.skid.g.gain.setTargetAtTime(mute * o.skid * 0.22, t, 0.04);
    this.skid.bp.frequency.setTargetAtTime(1100 + o.speed * 4, t, 0.1);
    this.rumble.g.gain.setTargetAtTime(mute * o.rumble * 0.1, t, 0.03);
    this.rumble.o.frequency.setTargetAtTime(40 + o.speed * 1.6, t, 0.05);
    this.offroad.g.gain.setTargetAtTime(mute * o.offroad * Math.min(1, o.speed / 20) * 0.5, t, 0.05);
    this.offroad.lp.frequency.setTargetAtTime(300 + o.speed * 8, t, 0.1);
    this.scrape.g.gain.setTargetAtTime(mute * Math.min(1, o.scrape) * 0.3, t, 0.03);
    this.nitroLoop.g.gain.setTargetAtTime(mute * (o.nitro ? 0.22 : 0), t, 0.08);
    this.nitroLoop.bp.frequency.setTargetAtTime(600 + sp * 900, t, 0.1);
    this.revSend.gain.setTargetAtTime(o.tunnel ? 0.65 : 0.04, t, 0.15);
  }

  silenceEnv() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (const g of [this.wind.g, this.skid.g, this.rumble.g, this.offroad.g, this.scrape.g, this.nitroLoop.g]) g.gain.setTargetAtTime(0, t, 0.05);
    this.revSend.gain.setTargetAtTime(0.04, t, 0.1);
  }

  // ---------------- one-shots ----------------
  private env1(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.2, when = 0, slide = 0, dest?: AudioNode) {
    if (!this.ready || this.suppress) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = ctx.createGain();
    this.env1(g, t, 0.005, vol, dur);
    o.connect(g).connect(dest ?? this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noiseHit(dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'bandpass', when = 0, sweepTo = 0, pan = 0) {
    if (!this.ready || this.suppress) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseW;
    s.loopStart = Math.random();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    this.env1(g, t, Math.min(0.02, dur * 0.2), vol, dur);
    let node: AudioNode = s.connect(f).connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(this.sfxBus);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  crash(intensity: number, pan = 0) {
    if (!this.ready) return;
    const k = Math.min(1, intensity);
    this.noiseHit(0.25 + k * 0.5, 900, 0.8, 0.35 + k * 0.5, 'lowpass', 0, 200, pan);
    this.tone(70 + Math.random() * 20, 0.25 + k * 0.3, 'sine', 0.5 * (0.4 + k), 0, 0.4);
    // metallic ringing partials
    const n = 3 + Math.floor(k * 4);
    for (let i = 0; i < n; i++) this.noiseHit(0.15 + k * 0.6 * Math.random(), 500 + Math.random() * 3200, 25 + Math.random() * 30, 0.25 + k * 0.6, 'bandpass', Math.random() * 0.05, 0, pan);
    if (k > 0.5) this.noiseHit(0.6, 5000, 1, 0.12, 'highpass', 0.05); // glass/debris
  }

  bump(k = 0.3) {
    this.noiseHit(0.12, 300, 1, 0.2 * k + 0.05, 'lowpass');
    this.tone(90, 0.1, 'sine', 0.2 * k + 0.05, 0, 0.6);
  }

  pop(vol = 0.5) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPop < 0.05) return;
    this.lastPop = now;
    this.noiseHit(0.05 + Math.random() * 0.05, 700 + Math.random() * 900, 2, vol * (0.25 + Math.random() * 0.3), 'bandpass');
  }

  blowoff(vol = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBlow < 0.6) return;
    this.lastBlow = now;
    this.noiseHit(0.35, 5000, 2, 0.12 * vol, 'bandpass', 0, 1800);
  }

  whoosh(pan = 0, vol = 0.35) {
    this.noiseHit(0.45, 2600, 2.5, vol, 'bandpass', 0, 350, pan);
  }

  nitroStart() {
    this.tone(55, 0.6, 'sine', 0.6, 0, 0.5);
    this.noiseHit(0.5, 400, 0.8, 0.45, 'lowpass', 0, 3000);
    this.noiseHit(0.8, 1500, 1, 0.25, 'bandpass', 0.05, 5000);
  }

  boost(level: number) {
    const f = level === 2 ? 660 : 520;
    this.tone(f, 0.22, 'triangle', 0.2, 0, 2);
    this.noiseHit(0.4, 800, 1, 0.3, 'lowpass', 0, 4000);
  }

  driftLevel(level: number) {
    this.tone(level === 2 ? 1320 : 990, 0.08, 'square', 0.07);
    this.tone(level === 2 ? 1760 : 1320, 0.1, 'square', 0.06, 0.06);
  }

  beep(go = false) {
    if (go) {
      this.tone(880, 0.6, 'square', 0.16);
      this.tone(1320, 0.6, 'square', 0.1);
      this.tone(1760, 0.5, 'sine', 0.12);
    } else {
      this.tone(440, 0.28, 'square', 0.16);
      this.tone(440, 0.28, 'sine', 0.14);
    }
  }

  ui(kind: 'move' | 'ok' | 'back' | 'deny' | 'start') {
    if (kind === 'move') this.tone(1200, 0.04, 'square', 0.05);
    else if (kind === 'ok') {
      this.tone(880, 0.07, 'square', 0.08);
      this.tone(1320, 0.12, 'square', 0.08, 0.06);
    } else if (kind === 'back') this.tone(600, 0.08, 'square', 0.07, 0, 0.6);
    else if (kind === 'deny') this.tone(160, 0.15, 'square', 0.1);
    else if (kind === 'start') {
      [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'square', 0.08, i * 0.07));
      this.noiseHit(0.8, 600, 0.7, 0.3, 'lowpass', 0, 6000);
    }
  }

  chime(kind: 'lap' | 'final' | 'best' | 'pass' | 'near' | 'checkpoint' | 'perfect' | 'fuel') {
    const seqs: Record<string, number[]> = {
      lap: [784, 988, 1175],
      final: [659, 784, 988, 1319],
      best: [1047, 1319, 1568, 2093],
      pass: [1568],
      near: [1175, 1760],
      checkpoint: [880, 1175, 1480, 1760],
      perfect: [1319, 1568, 1976],
      fuel: [660, 880],
    };
    const s = seqs[kind];
    s.forEach((f, i) => this.tone(f, 0.14, kind === 'pass' ? 'sine' : 'square', kind === 'pass' ? 0.08 : 0.07, i * 0.07));
  }

  fanfare(win: boolean) {
    const notes = win ? [523, 659, 784, 1047, 784, 1047, 1319] : [392, 494, 587, 523];
    notes.forEach((f, i) => {
      this.tone(f, 0.22, 'square', 0.09, i * 0.13);
      this.tone(f / 2, 0.22, 'triangle', 0.1, i * 0.13);
    });
  }

  ignition() {
    this.noiseHit(0.35, 300, 1, 0.3, 'lowpass', 0, 1200);
    this.tone(60, 0.5, 'sawtooth', 0.15, 0.1, 2.5);
  }
}

export const audio = new AudioSys();
