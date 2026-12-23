/** The stand-alone metronome: tap tempo, beat patterns, and gradual speed-up. */

export type BeatKind = 'accent' | 'beat' | 'off';

export interface Metro {
  bpm: number;
  beats: BeatKind[]; // one per beat of the bar
  /** Clicks inside each beat: 1 none, 2 eighths, 3 triplets, 4 sixteenths, or a swing. */
  sub: 1 | 2 | 3 | 4 | 'swing';
  sound: 'beep' | 'wood' | 'cowbell' | 'drums';
  /** Speed up by `by` every `every` bars, until `to`. */
  climb: { on: boolean; by: number; every: number; to: number };
  /** Bars with clicks, then bars in silence, to test your inner beat. */
  gap: { on: boolean; play: number; rest: number };
}

export const DEFAULT_METRO: Metro = {
  bpm: 90,
  beats: ['accent', 'beat', 'beat', 'beat'],
  sub: 1,
  sound: 'beep',
  climb: { on: false, by: 4, every: 4, to: 120 },
  gap: { on: false, play: 3, rest: 1 },
};

export const MIN_BPM = 20;
export const MAX_BPM = 300;
export const clampBpm = (n: number) => Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(n)));

/** The tempo in a given bar (0 = the first). */
export function bpmAt(m: Metro, bar: number): number {
  if (!m.climb.on) return m.bpm;
  const up = Math.floor(bar / Math.max(1, m.climb.every)) * m.climb.by;
  return m.climb.to >= m.bpm ? Math.min(m.climb.to, m.bpm + up) : Math.max(m.climb.to, m.bpm - up);
}

export const silentBar = (m: Metro, bar: number): boolean => m.gap.on && bar % (m.gap.play + m.gap.rest) >= m.gap.play;

export interface MetroClick {
  at: number; // beats into the bar
  level: 'accent' | 'beat' | 'sub';
}

export function barClicks(m: Metro): MetroClick[] {
  const inside = m.sub === 'swing' ? [2 / 3] : Array.from({ length: m.sub - 1 }, (_, i) => (i + 1) / (m.sub as number));
  return m.beats.flatMap((k, b) => (k === 'off' ? [] : [{ at: b, level: k }, ...inside.map((x) => ({ at: b + x, level: 'sub' as const }))]));
}

/** Tempo from taps (ms timestamps): the recent, steady ones; null until there are two. */
export function tapTempo(taps: number[]): number | null {
  const gaps: number[] = [];
  for (let i = taps.length - 1; i > 0 && gaps.length < 7; i--) {
    const g = taps[i] - taps[i - 1];
    if (g > 2000 || g <= 0) break; // a pause starts a new tempo
    gaps.push(g);
  }
  if (!gaps.length) return null;
  const mid = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  const steady = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25);
  return clampBpm(60000 / (steady.reduce((a, b) => a + b, 0) / steady.length));
}

export function tempoWord(bpm: number): string {
  if (bpm < 60) return 'Largo';
  if (bpm < 76) return 'Adagio';
  if (bpm < 108) return 'Andante';
  if (bpm < 120) return 'Moderato';
  if (bpm < 156) return 'Allegro';
  if (bpm < 176) return 'Vivace';
  return 'Presto';
}
