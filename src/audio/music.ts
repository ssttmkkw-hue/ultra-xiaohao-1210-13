// Procedural synthwave / eurobeat music. Each song is a small arrangement (intro, groove, lead,
// breakdown, climax) generated deterministically from a seed, so every track has a fixed tune.
import { audio } from './audio';
import { Rng } from '../core/math';

type Bass = 'octave' | 'offbeat' | 'drive' | 'pulse';
type Drums = 'four' | 'half' | 'euro' | 'break';

interface Song {
  bpm: number;
  key: number; // midi note of tonic (octave 3)
  scale: number[];
  prog: number[]; // diatonic chord root per bar
  bass: Bass;
  drums: Drums;
  lead: 'saw' | 'square' | 'bell';
  arp: 'up' | 'updown' | 'off';
  pad: number; // pad lowpass
  seed: number;
  gain: number;
}

const MAJ = [0, 2, 4, 5, 7, 9, 11];
const MIN = [0, 2, 3, 5, 7, 8, 10];
const DOR = [0, 2, 3, 5, 7, 9, 10];
const MIX = [0, 2, 4, 5, 7, 9, 10];

export const SONGS: Record<string, Song> = {
  title: { bpm: 108, key: 57, scale: MIN, prog: [0, 5, 2, 6], bass: 'octave', drums: 'half', lead: 'square', arp: 'up', pad: 1400, seed: 11, gain: 0.9 },
  coast: { bpm: 124, key: 52, scale: MAJ, prog: [0, 4, 5, 3, 0, 4, 3, 4], bass: 'octave', drums: 'four', lead: 'saw', arp: 'updown', pad: 1800, seed: 23, gain: 0.85 },
  autumn: { bpm: 150, key: 50, scale: MIN, prog: [5, 6, 0, 0, 5, 6, 4, 4], bass: 'offbeat', drums: 'euro', lead: 'saw', arp: 'up', pad: 1600, seed: 37, gain: 0.8 },
  city: { bpm: 96, key: 54, scale: DOR, prog: [0, 3, 0, 6, 0, 3, 5, 4], bass: 'pulse', drums: 'half', lead: 'square', arp: 'up', pad: 1100, seed: 41, gain: 0.9 },
  desert: { bpm: 132, key: 55, scale: MIX, prog: [0, 6, 3, 0, 0, 6, 4, 3], bass: 'drive', drums: 'four', lead: 'saw', arp: 'off', pad: 1500, seed: 53, gain: 0.82 },
  snow: { bpm: 116, key: 49, scale: MIN, prog: [5, 3, 0, 4, 5, 3, 6, 4], bass: 'octave', drums: 'break', lead: 'bell', arp: 'updown', pad: 2200, seed: 67, gain: 0.85 },
};

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Note {
  step: number; // 0..31 inside 2-bar motif
  off: number; // diatonic offset relative to chord root
  len: number; // steps
}

/** arrangement: section per bar index (loops after intro) */
type Sec = 'intro' | 'groove' | 'lead' | 'break' | 'climax';
const ARR: [Sec, number][] = [
  ['groove', 8],
  ['lead', 8],
  ['break', 4],
  ['climax', 8],
];

class Music {
  playing: string | null = null;
  song: Song | null = null;
  private out: GainNode | null = null;
  private delay: DelayNode | null = null;
  private rev: ConvolverNode | null = null;
  private step = 0;
  private next = 0;
  private motifs: Note[][] = [];
  private duckG = 1;
  private pulse: PeriodicWave | null = null;

  play(id: string) {
    if (!audio.ready) {
      this.playing = null;
      return;
    }
    if (this.playing === id) return;
    const s = SONGS[id] ?? SONGS.coast;
    this.stop(0.3);
    const ctx = audio.ctx;
    this.song = s;
    this.playing = id;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.gain.setTargetAtTime(s.gain * 0.62 * this.duckG, ctx.currentTime, 0.4);
    out.connect(audio.musicBus);
    // dotted-eighth delay
    const stepDur = 60 / s.bpm / 4;
    const dl = ctx.createDelay(1);
    dl.delayTime.value = stepDur * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    dl.connect(lp).connect(fb).connect(dl);
    lp.connect(wet).connect(out);
    // small hall
    const rev = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8) * 0.6;
    }
    rev.buffer = ir;
    const rg = ctx.createGain();
    rg.gain.value = 0.28;
    rev.connect(rg).connect(out);
    this.out = out;
    this.delay = dl;
    this.rev = rev;
    if (!this.pulse) {
      // 25% pulse wave
      const n = 32;
      const re = new Float32Array(n), im = new Float32Array(n);
      for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25) * 1.0;
      this.pulse = ctx.createPeriodicWave(re, im);
    }
    this.genMotifs(s);
    this.step = 0;
    this.next = ctx.currentTime + 0.1;
  }

  stop(fade = 0.5) {
    if (this.out && audio.ready) {
      const o = this.out;
      const t = audio.ctx.currentTime;
      o.gain.cancelScheduledValues(t);
      o.gain.setTargetAtTime(0.0001, t, fade / 3);
      setTimeout(() => o.disconnect(), fade * 1000 + 600);
    }
    this.out = null;
    this.playing = null;
    this.song = null;
  }

  duck(on: boolean) {
    this.duckG = on ? 0.35 : 1;
    if (this.out && this.song) this.out.gain.setTargetAtTime(this.song.gain * 0.62 * this.duckG, audio.ctx.currentTime, 0.2);
  }

  private genMotifs(s: Song) {
    const rng = new Rng(s.seed);
    const motif = (density: number, range: number): Note[] => {
      const notes: Note[] = [];
      let off = rng.pick([0, 2, 4]);
      for (let st = 0; st < 32; st++) {
        const strong = st % 4 === 0;
        const p = strong ? density : st % 2 === 0 ? density * 0.55 : density * 0.25;
        if (st > 28 && notes.length) break; // breathe at phrase end
        if (!rng.chance(p)) continue;
        // move: chord tones on strong beats, steps otherwise
        if (strong) off = rng.pick([0, 2, 4, 4, 7, 2]);
        else off = Math.max(-2, Math.min(range, off + rng.pick([-1, 1, 1, -2, 2])));
        notes.push({ step: st, off, len: 1 });
      }
      for (let i = 0; i < notes.length; i++) {
        const nx = i + 1 < notes.length ? notes[i + 1].step : 32;
        notes[i].len = Math.min(nx - notes[i].step, rng.chance(0.5) ? 6 : 3);
      }
      if (!notes.length) notes.push({ step: 0, off: 0, len: 8 });
      return notes;
    };
    const d = s.bpm > 140 ? 0.55 : s.bpm < 100 ? 0.4 : 0.5;
    const a = motif(d, 7);
    const b = motif(d * 0.9, 9);
    const c = motif(d * 1.1, 7);
    // answer phrase: a with a different ending
    const a2 = a.filter((n) => n.step < 16).concat(c.filter((n) => n.step >= 16));
    this.motifs = [a, b, a2, c];
  }

  update() {
    if (!audio.ready || !this.song || !this.out) return;
    const ctx = audio.ctx;
    const s = this.song;
    const sd = 60 / s.bpm / 4;
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05; // tab was suspended
    while (this.next < ctx.currentTime + 0.15) {
      this.sched(this.step, this.next, sd);
      this.step++;
      this.next += sd;
    }
  }

  private sectionAt(bar: number): [Sec, number] {
    if (bar < 4) return ['intro', bar];
    let b = (bar - 4) % 28;
    for (const [sec, n] of ARR) {
      if (b < n) return [sec, b];
      b -= n;
    }
    return ['groove', 0];
  }

  private deg(d: number, oct = 0) {
    const s = this.song!;
    const n = s.scale.length;
    const o = Math.floor(d / n);
    const i = ((d % n) + n) % n;
    return s.key + s.scale[i] + 12 * (o + oct);
  }

  private sched(step: number, t: number, sd: number) {
    const s = this.song!;
    const bar = Math.floor(step / 16);
    const st = step % 16;
    const [sec, inSec] = this.sectionAt(bar);
    const root = s.prog[bar % s.prog.length];
    const chord = [root, root + 2, root + 4];
    const full = sec === 'groove' || sec === 'lead' || sec === 'climax';
    const fillBar = full && (inSec % 4 === 3);
    // ---- drums ----
    if (sec !== 'intro' && sec !== 'break') this.drums(s.drums, st, t, sd, fillBar, sec === 'climax');
    if (sec === 'break' && st === 0 && inSec === 0) this.crash(t);
    if (sec === 'break' && inSec === 3 && st >= 8 && st % 2 === 0) this.snare(t, 0.12 + (st - 8) * 0.03);
    if ((sec === 'groove' || sec === 'climax') && inSec === 0 && st === 0) this.crash(t);
    if (sec === 'intro' && st % 4 === 2 && bar >= 2) this.hat(t, false, 0.5);
    // ---- bass ----
    if (sec !== 'intro' && sec !== 'break') this.bassStep(s.bass, st, t, sd, this.deg(root, -1));
    if (sec === 'break' && st === 0) this.bass(t, this.deg(root, -1), sd * 14, 0.6);
    // ---- pad ----
    if (st === 0) this.pad(t, chord.map((d) => this.deg(d, 1)), sd * 16, sec === 'break' ? 1.2 : sec === 'intro' ? 0.9 : 0.7);
    // ---- arp ----
    if (s.arp !== 'off' && (sec !== 'climax' || st % 2 === 0)) {
      const seq = s.arp === 'up' ? [0, 1, 2, 3] : [0, 1, 2, 3, 2, 1];
      const k = seq[st % seq.length];
      const d = k === 3 ? root + 7 : chord[k];
      const vol = sec === 'intro' ? 0.5 + bar * 0.12 : sec === 'lead' || sec === 'climax' ? 0.45 : 0.75;
      this.arp(t, this.deg(d, 2), sd, vol);
    }
    // ---- lead ----
    if (sec === 'lead' || sec === 'climax' || (sec === 'break' && inSec >= 2)) {
      const phrase = Math.floor(inSec / 2) % 4;
      const m = this.motifs[sec === 'break' ? 1 : phrase];
      const ms = (inSec % 2) * 16 + st;
      for (const n of m) {
        if (n.step === ms) {
          const oct = sec === 'climax' ? 2 : 1;
          this.lead(t, this.deg(root + n.off, oct), n.len * sd, s.lead, sec === 'break' ? 0.6 : 1);
          if (sec === 'climax') this.lead(t, this.deg(root + n.off - 2, oct), n.len * sd, s.lead, 0.35); // harmony a third below
        }
      }
    }
  }

  // ---------------- instruments ----------------
  private g(t: number, a: number, peak: number, d: number, dest: AudioNode) {
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
    return g;
  }

  private noise(t: number, dur: number, type: BiquadFilterType, f: number, q: number, peak: number, dest: AudioNode, a = 0.002) {
    const ctx = audio.ctx;
    const src = ctx.createBufferSource();
    src.buffer = audio.noiseW;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const g = this.g(t, a, peak, dur, dest);
    src.connect(fl).connect(g);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.05);
  }

  private drums(kind: Drums, st: number, t: number, sd: number, fill: boolean, big: boolean) {
    if (fill && st >= 12) {
      this.snare(t, 0.22 + (st - 12) * 0.05);
      if (st === 12) this.kick(t);
      return;
    }
    switch (kind) {
      case 'four':
        if (st % 4 === 0) this.kick(t);
        if (st === 4 || st === 12) this.snare(t, 0.42);
        if (st % 4 === 2) this.hat(t, true, 0.7);
        else if (st % 2 === 1) this.hat(t, false, 0.4);
        break;
      case 'euro':
        if (st % 4 === 0) this.kick(t);
        if (st === 4 || st === 12) this.clap(t);
        if (st % 4 === 2) this.hat(t, true, 0.8);
        else this.hat(t, false, st % 2 ? 0.35 : 0.5);
        break;
      case 'half':
        if (st === 0 || st === 10 || (big && st === 8)) this.kick(t);
        if (st === 8) this.snare(t, 0.5);
        if (st % 2 === 0) this.hat(t, false, 0.55);
        break;
      case 'break':
        if (st === 0 || st === 6 || st === 10) this.kick(t);
        if (st === 4 || st === 12) this.snare(t, 0.4);
        if (st % 2 === 0) this.hat(t, st % 4 === 2, 0.5);
        break;
    }
    void sd;
  }

  private kick(t: number) {
    const ctx = audio.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    const g = this.g(t, 0.002, 0.85, 0.3, this.out!);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.4);
    this.noise(t, 0.012, 'highpass', 2000, 0.7, 0.18, this.out!);
  }
  private snare(t: number, v: number) {
    const ctx = audio.ctx;
    this.noise(t, 0.17, 'bandpass', 1900, 0.7, v * 0.9, this.out!);
    this.noise(t, 0.22, 'bandpass', 2400, 0.6, v * 0.35, this.rev!);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    o.connect(this.g(t, 0.002, v * 0.5, 0.09, this.out!));
    o.start(t);
    o.stop(t + 0.15);
  }
  private clap(t: number) {
    for (let i = 0; i < 3; i++) this.noise(t + i * 0.011, 0.03, 'bandpass', 1300, 1.2, 0.35, this.out!);
    this.noise(t + 0.033, 0.16, 'bandpass', 1300, 1, 0.38, this.out!);
    this.noise(t, 0.25, 'bandpass', 1500, 0.8, 0.2, this.rev!);
  }
  private hat(t: number, open: boolean, v: number) {
    this.noise(t, open ? 0.14 : 0.03, 'highpass', 7800, 0.6, 0.16 * v, this.out!);
  }
  private crash(t: number) {
    this.noise(t, 1.4, 'highpass', 5200, 0.4, 0.12, this.out!);
    this.noise(t, 1.6, 'highpass', 6000, 0.4, 0.08, this.rev!);
  }

  private bassStep(kind: Bass, st: number, t: number, sd: number, m: number) {
    switch (kind) {
      case 'octave':
        if (st % 2 === 0) this.bass(t, st % 4 === 2 ? m + 12 : m, sd * 1.6, 0.8);
        break;
      case 'offbeat':
        if (st % 4 === 2) this.bass(t, m + 12, sd * 1.6, 0.95);
        else if (st % 4 === 0) this.bass(t, m, sd * 1.2, 0.6);
        break;
      case 'drive':
        if (st % 2 === 0) this.bass(t, m, sd * 1.7, st % 4 === 0 ? 0.95 : 0.7);
        break;
      case 'pulse':
        this.bass(t, m, sd * 0.9, st % 4 === 0 ? 0.9 : 0.55);
        break;
    }
  }

  private bass(t: number, m: number, dur: number, v: number) {
    const ctx = audio.ctx;
    const f = midiHz(m);
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = f / 2;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6;
    lp.frequency.setValueAtTime(1600, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur * 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * v, t + 0.005);
    g.gain.setValueAtTime(0.22 * v, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.5;
    o1.connect(lp);
    o2.connect(g2).connect(lp);
    lp.connect(g).connect(this.out!);
    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  private pad(t: number, ms: number[], dur: number, v: number) {
    const ctx = audio.ctx;
    const s = this.song!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(s.pad * 0.6, t);
    lp.frequency.linearRampToValueAtTime(s.pad, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(s.pad * 0.7, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.035 * v, t + 0.25);
    g.gain.setValueAtTime(0.035 * v, t + dur - 0.05);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.35);
    lp.connect(g);
    g.connect(this.out!);
    g.connect(this.rev!);
    for (const m of ms) {
      for (const det of [-9, 8]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiHz(m);
        o.detune.value = det;
        o.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.4);
      }
    }
  }

  private arp(t: number, m: number, sd: number, v: number) {
    const ctx = audio.ctx;
    const o = ctx.createOscillator();
    o.setPeriodicWave(this.pulse!);
    o.frequency.value = midiHz(m);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + sd * 1.5);
    const g = this.g(t, 0.003, 0.05 * v, sd * 1.6, this.out!);
    o.connect(lp).connect(g);
    g.connect(this.delay!);
    o.start(t);
    o.stop(t + sd * 2);
  }

  private lead(t: number, m: number, dur: number, kind: Song['lead'], v: number) {
    const ctx = audio.ctx;
    const f = midiHz(m);
    const g = ctx.createGain();
    const peak = (kind === 'bell' ? 0.09 : 0.075) * v;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
    if (kind === 'bell') g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.5, dur * 1.5));
    else {
      g.gain.exponentialRampToValueAtTime(peak * 0.7, t + 0.12);
      g.gain.setValueAtTime(peak * 0.7, t + Math.max(0.12, dur - 0.03));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(kind === 'bell' ? 6000 : 3600, t);
    lp.frequency.exponentialRampToValueAtTime(kind === 'bell' ? 1800 : 2000, t + 0.3);
    lp.connect(g);
    g.connect(this.out!);
    g.connect(this.delay!);
    g.connect(this.rev!);
    const end = t + dur + (kind === 'bell' ? 1.2 : 0.2);
    // vibrato after onset
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(dur > 0.25 ? 9 : 0, t + Math.min(0.35, dur));
    vib.connect(vg);
    vib.start(t);
    vib.stop(end);
    const oscs: OscillatorNode[] = [];
    if (kind === 'bell') {
      for (const [r, a] of [[1, 1], [2.01, 0.4], [3.99, 0.15]] as [number, number][]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * r;
        const og = ctx.createGain();
        og.gain.value = a;
        o.connect(og).connect(lp);
        oscs.push(o);
      }
    } else {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        if (kind === 'square') o.setPeriodicWave(this.pulse!);
        else o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        vg.connect(o.detune);
        o.connect(lp);
        oscs.push(o);
      }
    }
    for (const o of oscs) {
      o.start(t);
      o.stop(end);
    }
  }
}

export const music = new Music();
