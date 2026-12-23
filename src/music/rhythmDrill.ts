import type { Rng } from './ear';

/** Rhythm training: short rhythms to tap from the page, or to clap back after hearing them. */
export interface Hit {
  start: number; // beats
  dur: number;
  rest?: boolean;
  /** Part of a triplet. */
  triplet?: boolean;
}

export interface RhythmLine {
  timeSig: [number, number];
  bars: number;
  hits: Hit[];
}

export const RHYTHM_LEVELS = [
  'Quarter and half notes',
  'With quarter rests',
  'Eighth notes',
  'Dotted quarters and eighth rests, 3/4 too',
  'Sixteenth notes',
  'Syncopation and triplets',
];

/** Cells: beats of notes (negative = a rest). 't' marks a triplet. */
type Cell = number[] | { t: number[] };
const CELLS: Cell[][] = [
  [[1], [1], [2]],
  [[1], [1], [2], [-1]],
  [[1], [0.5, 0.5], [0.5, 0.5], [2], [-1]],
  [[1], [0.5, 0.5], [1.5, 0.5], [1.5, 0.5], [-0.5, 0.5], [2]],
  [[1], [0.5, 0.5], [0.25, 0.25, 0.25, 0.25], [0.5, 0.25, 0.25], [0.25, 0.25, 0.5], [0.75, 0.25]],
  [[1], [0.5, 1, 0.5], [0.5, 1, 0.5], { t: [1 / 3, 1 / 3, 1 / 3] }, [0.75, 0.25], [0.25, 0.5, 0.25], [1.5, 0.5]],
];

const len = (c: Cell) => Math.round((Array.isArray(c) ? c : c.t).reduce((a, d) => a + Math.abs(d), 0) * 1000) / 1000;

export function makeRhythm(level: number, bars: number, rnd: Rng): RhythmLine {
  const cells = CELLS[Math.max(0, Math.min(CELLS.length - 1, level - 1))];
  const beats = level >= 4 && rnd() < 0.35 ? 3 : 4;
  const hits: Hit[] = [];
  for (let b = 0; b < bars; b++) {
    let at = 0;
    while (at < beats) {
      const fits = cells.filter((c) => len(c) <= beats - at + 1e-6);
      let c = fits[Math.floor(rnd() * fits.length)];
      // Start with a sound, and finish on one that lasts.
      if (b === 0 && at === 0 && Array.isArray(c) && c[0] < 0) c = [1];
      if (b === bars - 1 && beats - at <= 1) c = [1];
      const triplet = !Array.isArray(c);
      let t = at;
      for (const d of Array.isArray(c) ? c : c.t) {
        hits.push({ start: b * beats + t, dur: Math.abs(d), ...(d < 0 && { rest: true }), ...(triplet && { triplet: true }) });
        t += Math.abs(d);
      }
      at += len(c);
    }
  }
  return { timeSig: [beats, 4], bars, hits };
}

export interface TapResult {
  /** For each sounding note: how far off the tap was in ms (late is positive), or null when missed. */
  devs: Array<number | null>;
  extra: number;
  score: number; // 0–100
}

/** Matches taps to the notes. All times are ms from the first beat. */
export function judgeTaps(line: RhythmLine, bpm: number, taps: number[]): TapResult {
  const ms = 60000 / bpm;
  const due = line.hits.filter((h) => !h.rest).map((h) => h.start * ms);
  const gaps = due.slice(1).map((t, i) => t - due[i]);
  const window = Math.min(220, Math.max(90, Math.min(...gaps, ms) * 0.48));
  const used = new Set<number>();
  const devs = due.map((t) => {
    let best = -1;
    taps.forEach((x, i) => {
      if (!used.has(i) && Math.abs(x - t) <= window && (best < 0 || Math.abs(x - t) < Math.abs(taps[best] - t))) best = i;
    });
    if (best < 0) return null;
    used.add(best);
    return taps[best] - t;
  });
  const extra = taps.filter((x, i) => !used.has(i) && x > -window).length;
  const points = devs.reduce<number>((a, d) => a + (d === null ? 0 : Math.abs(d) <= 50 ? 1 : Math.abs(d) <= 90 ? 0.8 : 0.5), 0);
  return { devs, extra, score: Math.max(0, Math.round((100 * (points - extra * 0.5)) / Math.max(1, due.length))) };
}

/** Allows for a steady delay in the tapping (headphones, Bluetooth, reaction): the middle deviation, up to 120 ms. */
export function steadyDelay(line: RhythmLine, bpm: number, taps: number[]): number {
  const d = judgeTaps(line, bpm, taps).devs.filter((x): x is number => x !== null).sort((a, b) => a - b);
  return d.length < 3 ? 0 : Math.max(-120, Math.min(120, d[d.length >> 1]));
}
