// localStorage persistence for settings, records, ghosts and unlocks.
const KEY = 'apexmirage.v1';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  difficulty: 0 | 1 | 2; // easy normal hard
  autoAccel: boolean;
  showFps: boolean;
  traffic: boolean;
  laps: number; // single race laps (0 = track default)
  quality: 0 | 1; // 0 low (mobile) 1 high
}

export interface Save {
  settings: Settings;
  bestLap: Record<string, number>; // track -> seconds
  bestRace: Record<string, number>;
  bestLapCar: Record<string, string>;
  wins: Record<string, number>; // track -> best place
  gpBest: number; // best gp place (0 none)
  gpTrophies: number;
  endlessBest: number;
  endlessDist: number;
  races: number;
  lastCar: string;
  lastTrack: string;
}

const defaults: Save = {
  settings: { master: 0.8, music: 0.5, sfx: 0.9, difficulty: 1, autoAccel: true, showFps: false, traffic: true, laps: 0, quality: 1 },
  bestLap: {},
  bestRace: {},
  bestLapCar: {},
  wins: {},
  gpBest: 0,
  gpTrophies: 0,
  endlessBest: 0,
  endlessDist: 0,
  races: 0,
  lastCar: 'vela',
  lastTrack: 'coast',
};

export const save: Save = load();

function load(): Save {
  try {
    const s = localStorage.getItem(KEY);
    if (s) {
      const o = JSON.parse(s);
      return { ...defaults, ...o, settings: { ...defaults.settings, ...(o.settings || {}) } };
    }
  } catch {}
  return JSON.parse(JSON.stringify(defaults));
}

export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {}
}

export function ghostKey(track: string) {
  return KEY + '.ghost.' + track;
}
export function loadGhost(track: string): any | null {
  try {
    const s = localStorage.getItem(ghostKey(track));
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}
export function storeGhost(track: string, g: any) {
  try {
    localStorage.setItem(ghostKey(track), JSON.stringify(g));
  } catch {}
}
