import { noteLabel } from './pitch';
import { clickUnit, finalizeSong } from './song';
import type { Hand, Measure, Note, Song } from './types';

/** Chord symbols: naming, reading them from text, and finding them in a piece. */

export type Quality = '' | 'm' | '7' | 'maj7' | 'm7' | 'dim' | 'dim7' | 'm7b5' | 'aug' | 'sus4' | 'sus2' | '6' | 'm6' | '9';

export const QUALITIES: Record<Quality, { tones: number[]; symbol: string; name: string }> = {
  '': { tones: [0, 4, 7], symbol: '', name: 'major' },
  m: { tones: [0, 3, 7], symbol: 'm', name: 'minor' },
  '7': { tones: [0, 4, 7, 10], symbol: '7', name: 'dominant 7th' },
  maj7: { tones: [0, 4, 7, 11], symbol: 'maj7', name: 'major 7th' },
  m7: { tones: [0, 3, 7, 10], symbol: 'm7', name: 'minor 7th' },
  dim: { tones: [0, 3, 6], symbol: 'dim', name: 'diminished' },
  dim7: { tones: [0, 3, 6, 9], symbol: 'dim7', name: 'diminished 7th' },
  m7b5: { tones: [0, 3, 6, 10], symbol: 'm7♭5', name: 'half-diminished' },
  aug: { tones: [0, 4, 8], symbol: 'aug', name: 'augmented' },
  sus4: { tones: [0, 5, 7], symbol: 'sus4', name: 'suspended 4th' },
  sus2: { tones: [0, 2, 7], symbol: 'sus2', name: 'suspended 2nd' },
  '6': { tones: [0, 4, 7, 9], symbol: '6', name: 'major 6th' },
  m6: { tones: [0, 3, 7, 9], symbol: 'm6', name: 'minor 6th' },
  '9': { tones: [0, 4, 7, 10, 2], symbol: '9', name: 'dominant 9th' },
};

export interface Chord {
  root: number; // pitch class
  quality: Quality;
  bass?: number; // pitch class of the lowest note when it isn't the root
}

export interface ChordSpan extends Chord {
  start: number; // beats
  end: number;
}

export const chordTones = (c: Chord): number[] => QUALITIES[c.quality].tones.map((t) => (c.root + t) % 12);

export function chordSymbol(c: Chord, flats = false): string {
  const n = (pc: number) => noteLabel(60 + pc, 'letter', flats);
  return n(c.root) + QUALITIES[c.quality].symbol + (c.bass !== undefined && c.bass !== c.root ? `/${n(c.bass)}` : '');
}

export function transposeChord<T extends Chord>(c: T, semitones: number): T {
  const move = (pc: number) => (((pc + semitones) % 12) + 12) % 12;
  return { ...c, root: move(c.root), ...(c.bass !== undefined && { bass: move(c.bass) }) };
}

const found = new WeakMap<Song, ChordSpan[]>();

/** A piece's chords: the ones it came with, or the ones Pianist hears in it. */
export function chordsOf(song: Song): ChordSpan[] {
  if (song.chords?.length) return song.chords;
  let c = found.get(song);
  if (!c) {
    // A tune with next to no accompaniment gets chords from its key.
    const left = song.notes.filter((n) => n.hand === 'L').length;
    c = findChords(song, { diatonic: left < song.measures.length / 2 && song.notes.length === new Set(song.notes.map((n) => n.start)).size });
    found.set(song, c);
  }
  return c;
}

/** The chord played by these keys, when they make one: the lowest note is tried as the root first. */
export function nameChord(pitches: number[]): Chord | null {
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  if (pcs.length < 3) return null;
  const low = Math.min(...pitches) % 12;
  const order: Quality[] = ['', 'm', '7', 'maj7', 'm7', 'dim', 'dim7', 'm7b5', 'aug', '9', 'sus4', 'sus2', '6', 'm6'];
  const roots = [low, ...pcs.filter((p) => p !== low)];
  const has = (root: number, q: Quality, drop5: boolean) => {
    const tones = QUALITIES[q].tones.filter((t) => !(drop5 && t === 7));
    return tones.length === pcs.length && tones.every((t) => pcs.includes((root + t) % 12));
  };
  for (const drop5 of [false, true]) {
    for (const root of roots) {
      // Without its fifth only a seventh chord is still clear.
      const q = order.find((x) => (!drop5 || ['7', 'maj7', 'm7', '9'].includes(x)) && has(root, x, drop5));
      if (q !== undefined) return { root, quality: q, ...(low !== root && { bass: low }) };
    }
  }
  return null;
}

/** How well the keys someone played make a chord, in any position. */
export function judgeChord(c: Chord, pitches: number[]): 'good' | 'ok' | 'missed' {
  const pcs = new Set(pitches.map((p) => p % 12));
  if (!pcs.size) return 'missed';
  const tones = chordTones(c);
  const fifth = QUALITIES[c.quality].tones.indexOf(7);
  const need = tones.filter((_, i) => i !== fifth && i < 4);
  const foreign = [...pcs].filter((p) => !tones.includes(p) && p !== c.bass).length;
  const hit = need.filter((t) => pcs.has(t)).length;
  if (hit === need.length && foreign === 0) return 'good';
  return hit >= Math.max(1, need.length - 1) && foreign <= 1 && pcs.size >= 2 ? 'ok' : 'missed';
}

/* ---------------------------------------------------------------- reading symbols */

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ALIASES: Record<string, Quality> = {
  '': '', maj: '', M: '', major: '',
  m: 'm', min: 'm', '-': 'm', minor: 'm',
  '7': '7', dom7: '7', '13': '7', '11': '7',
  maj7: 'maj7', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', j7: 'maj7', maj9: 'maj7',
  m7: 'm7', min7: 'm7', '-7': 'm7', m9: 'm7',
  dim: 'dim', '°': 'dim', o: 'dim', dim7: 'dim7', '°7': 'dim7', o7: 'dim7',
  m7b5: 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5', '-7b5': 'm7b5',
  aug: 'aug', '+': 'aug', sus4: 'sus4', sus: 'sus4', sus2: 'sus2', '6': '6', m6: 'm6', '9': '9', add9: '',
};

/** Reads a symbol such as "F#m7" or "C/E"; null when it isn't one. */
export function parseChord(text: string): Chord | null {
  const s = text.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = /^([A-G])(#|b)?([^/]*)(?:\/([A-G])(#|b)?)?$/.exec(s);
  if (!m) return null;
  const pc = (l: string, a?: string) => (LETTER[l] + (a === '#' ? 1 : a === 'b' ? 11 : 0)) % 12;
  const quality = ALIASES[m[3].trim()];
  if (quality === undefined) return null;
  const root = pc(m[1], m[2]);
  const bass = m[4] ? pc(m[4], m[5]) : undefined;
  return { root, quality, ...(bass !== undefined && bass !== root && { bass }) };
}

export interface ChordChart {
  bars: Array<Array<{ chord: Chord | null; share: number }>>; // share of the bar; null = no chord
  errors: string[];
}

/** Reads a chart such as "C | Am F | G7 | %": bars divided by lines or new lines, "%" repeats the bar before, "." or "/" holds. */
export function parseChart(text: string): ChordChart {
  const bars: ChordChart['bars'] = [];
  const errors: string[] = [];
  for (const raw of text.split(/[|\n]+/)) {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    if (words.length === 1 && (words[0] === '%' || words[0] === '-')) {
      if (bars.length) bars.push(bars[bars.length - 1].map((x) => ({ ...x })));
      continue;
    }
    const bar: ChordChart['bars'][number] = [];
    for (const w of words) {
      if ((w === '.' || w === '/') && bar.length) {
        bar[bar.length - 1].share++;
        continue;
      }
      const chord = w === 'N.C.' || w === 'NC' ? null : parseChord(w);
      if (!chord && w !== 'N.C.' && w !== 'NC') {
        errors.push(w);
        continue;
      }
      bar.push({ chord, share: 1 });
    }
    const total = bar.reduce((a, b) => a + b.share, 0);
    if (total) bars.push(bar.map((b) => ({ ...b, share: b.share / total })));
  }
  return { bars, errors };
}

export function chartSpans(chart: ChordChart, barBeats: number): ChordSpan[] {
  const out: ChordSpan[] = [];
  chart.bars.forEach((bar, i) => {
    let at = i * barBeats;
    for (const { chord, share } of bar) {
      const end = at + share * barBeats;
      if (chord) out.push({ ...chord, start: at, end });
      at = end;
    }
  });
  return out;
}

/* ---------------------------------------------------------------- finding chords in a piece */

const SEARCH: Quality[] = ['', 'm', '7', 'maj7', 'm7', 'dim', 'dim7', 'm7b5', 'aug', 'sus4'];
const COST: Partial<Record<Quality, number>> = { '7': 0.07, maj7: 0.2, m7: 0.2, dim: 0.1, dim7: 0.16, m7b5: 0.18, aug: 0.25, sus4: 0.34 };

export interface FindOptions {
  /** Only chords of the key, for harmonising a tune that has no accompaniment. */
  diatonic?: boolean;
  /** Shortest chord in beats; the metre decides when it isn't given. */
  unit?: number;
}

/** The harmony of a piece: one chord after another, changing on beats and staying put when in doubt. */
export function findChords(song: Song, opts: FindOptions = {}): ChordSpan[] {
  if (!song.notes.length) return [];
  const beat = opts.unit ?? clickUnit(song.timeSig);
  // Time cells: beats of each bar.
  const cells: Array<{ start: number; end: number; strong: number }> = [];
  for (const m of song.measures) {
    const n = Math.max(1, Math.round(m.length / beat));
    for (let i = 0; i < n; i++) {
      const strong = i === 0 ? 2 : n % 2 === 0 && i === n / 2 ? 1 : 0;
      cells.push({ start: m.start + (i * m.length) / n, end: m.start + ((i + 1) * m.length) / n, strong });
    }
  }
  const candidates: Chord[] = [];
  if (opts.diatonic) {
    const tonic = (((song.keyFifths * 7) % 12) + 12) % 12;
    const minor = seemsMinor(song, tonic);
    const home = minor ? (tonic + 9) % 12 : tonic;
    const set: Array<[number, Quality]> = minor
      ? [[0, 'm'], [5, 'm'], [7, '7'], [8, ''], [3, ''], [10, '']]
      : [[0, ''], [5, ''], [7, ''], [9, 'm'], [2, 'm'], [4, 'm']];
    for (const [d, q] of set) candidates.push({ root: (home + d) % 12, quality: q });
  } else for (const q of SEARCH) for (let root = 0; root < 12; root++) candidates.push({ root, quality: q });

  const scale = new Set([0, 2, 4, 5, 7, 9, 11].map((d) => (((song.keyFifths * 7 + d) % 12) + 12) % 12));
  const fit = cells.map((c) => {
    const w = new Array<number>(12).fill(0);
    let low = Infinity;
    let total = 0;
    for (const n of song.notes) {
      if (n.start >= c.end - 1e-6) break;
      const len = Math.min(c.end, n.start + n.dur) - Math.max(c.start, n.start);
      if (len <= 1e-6) continue;
      // Struck notes and the bass say more about the harmony than held ones.
      const x = len * (n.start >= c.start - 1e-6 ? 1.2 : 0.8) * (n.hand === 'L' ? 1.25 : 1);
      w[n.pitch % 12] += x;
      total += x;
      low = Math.min(low, n.pitch);
    }
    if (!total) return null;
    return candidates.map((ch, i) => {
      const tones = chordTones(ch);
      const inside = tones.reduce((a, t) => a + w[t], 0) / total;
      const third = tones[1] !== undefined && w[tones[1]] > 0 ? 0.08 : 0;
      const missing = tones.filter((t) => w[t] === 0).length / tones.length;
      const bass = Number.isFinite(low) && low % 12 === ch.root ? 0.24 : 0;
      const home = opts.diatonic ? [0.14, 0.05, 0.12, 0, -0.06, -0.12][i] : tones.every((t) => scale.has(t)) ? 0.08 : 0;
      return inside - (1 - inside) * 0.6 - missing * 0.35 + third + bass - (COST[ch.quality] ?? 0) + home;
    });
  });

  // Best path: changing costs something, less on strong beats.
  const K = candidates.length;
  let score = new Array<number>(K).fill(0);
  const from: Int16Array[] = [];
  cells.forEach((c, i) => {
    const change = i === 0 ? 0 : opts.diatonic ? [1.5, 0.45, 0.12][c.strong] : [0.55, 0.32, 0.16][c.strong];
    let best = 0;
    for (let k = 1; k < K; k++) if (score[k] > score[best]) best = k;
    const back = new Int16Array(K);
    const next = score.map((s, k) => {
      const stay = s >= score[best] - change;
      back[k] = stay ? k : best;
      return (stay ? s : score[best] - change) + (fit[i]?.[k] ?? 0);
    });
    from.push(back);
    score = next;
  });
  if (opts.diatonic) score[0] += 0.6; // tunes come home
  let k = score.indexOf(Math.max(...score));
  const path = new Array<number>(cells.length);
  for (let i = cells.length - 1; i >= 0; i--) {
    path[i] = k;
    k = from[i][k];
  }

  const spans: ChordSpan[] = [];
  cells.forEach((c, i) => {
    const last = spans[spans.length - 1];
    if (last && path[i] === path[i - 1]) last.end = c.end;
    else spans.push({ ...candidates[path[i]], start: c.start, end: c.end });
  });
  // The bass note under each chord, when it is one of its other tones.
  for (const s of spans) {
    let low: Note | null = null;
    for (const n of song.notes) {
      if (n.start >= Math.min(s.end, s.start + beat) - 1e-6) break;
      if (n.start + n.dur > s.start + 1e-6 && (!low || n.pitch < low.pitch)) low = n;
    }
    if (!opts.diatonic && low && low.hand === 'L' && low.pitch % 12 !== s.root && chordTones(s).includes(low.pitch % 12)) s.bass = low.pitch % 12;
  }
  // Silence at the very start or end has no chord.
  const firstNote = song.notes[0].start;
  return spans.filter((s) => s.end > firstNote + 1e-6);
}

/** Does the piece sit in the relative minor? Judged by where it ends and its lowest closing note. */
export function seemsMinor(song: Song, tonic = (((song.keyFifths * 7) % 12) + 12) % 12): boolean {
  if (!song.notes.length) return false;
  const lastStart = song.notes[song.notes.length - 1].start;
  const closing = song.notes.filter((n) => n.start + n.dur > lastStart - 1e-6 && n.start >= lastStart - 4);
  const low = Math.min(...closing.map((n) => n.pitch)) % 12;
  const relative = (tonic + 9) % 12;
  if (low === relative) return true;
  if (low === tonic) return false;
  const count = (pc: number) => song.notes.filter((n) => n.pitch % 12 === pc).reduce((a, n) => a + n.dur, 0);
  return count(relative) > count(tonic) * 1.3;
}

export function chordAt(spans: ChordSpan[], beat: number): ChordSpan | null {
  return spans.find((s) => beat >= s.start - 1e-6 && beat < s.end - 1e-6) ?? null;
}

/* ---------------------------------------------------------------- playing them */

/** Right-hand voicing close to the one before (or around middle C). */
export function voice(c: Chord, prev: number[] | null, lo = 55, hi = 79): number[] {
  const tones = chordTones(c);
  // Four notes at most: a 9th drops its 5th.
  const pcs = tones.length > 4 ? tones.filter((_, i) => i !== 2) : tones;
  const options: number[][] = [];
  for (let start = lo; start < lo + 12; start++) {
    const at = pcs.indexOf(start % 12);
    if (at < 0) continue;
    const v = [start];
    const rest = pcs.filter((_, i) => i !== at);
    for (let p = start + 1; v.length < pcs.length && p < start + 12; p++) if (rest.includes(p % 12)) v.push(p);
    if (v[v.length - 1] <= hi) options.push(v);
  }
  const centre = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const want = prev ? centre(prev) : 65;
  const common = (v: number[]) => (prev ? v.filter((p) => prev.includes(p)).length : 0);
  return options.sort((a, b) => Math.abs(centre(a) - want) - common(a) * 1.5 - (Math.abs(centre(b) - want) - common(b) * 1.5))[0] ?? tones.map((t) => 60 + t);
}

/** The bass note of a chord in the octave around C2–B2 (or higher for small keyboards). */
export const bassNote = (c: Chord, lo = 40): number => {
  const pc = c.bass ?? c.root;
  return lo + ((((pc - lo) % 12) + 12) % 12);
};

export type AccompStyle = 'block' | 'broken' | 'alberti' | 'waltz' | 'roots' | 'octaves' | 'comp';

export const ACCOMP_LABEL: Record<AccompStyle, string> = {
  roots: 'Single bass notes',
  block: 'Block chords',
  broken: 'Broken chords',
  alberti: 'Alberti bass',
  waltz: 'Bass and chords',
  octaves: 'Octaves',
  comp: 'Bass with right-hand chords',
};

/** A left-hand part for a row of chords, kept below `ceiling` so it stays out of the tune's way. */
export function leftHandPart(spans: ChordSpan[], style: AccompStyle, timeSig: [number, number], ceiling: (from: number, to: number) => number = () => 60): Array<Omit<Note, 'id' | 'measure'>> {
  const out: Array<Omit<Note, 'id' | 'measure'>> = [];
  const add = (pitch: number, start: number, dur: number, velocity = 56, hand: Hand = 'L') => dur > 1e-6 && out.push({ pitch, start, dur, hand, velocity });
  const unit = clickUnit(timeSig);
  for (const s of spans) {
    const len = s.end - s.start;
    const top = Math.min(62, ceiling(s.start, s.end) - 1);
    const root = bassNote(s, style === 'roots' || style === 'octaves' ? 40 : 45);
    const tones = chordTones(s).slice(0, 3);
    // Close position, moved down until it clears the tune.
    let chord = tones.map((t) => t + 48 + (t < 5 ? 0 : 0)).sort((a, b) => a - b);
    while (chord[chord.length - 1] > top && chord[0] > 40) {
      chord = [chord[chord.length - 1] - 12, ...chord.slice(0, -1)];
    }
    const steps = Math.max(1, Math.round(len / unit));
    if (style === 'roots') add(root, s.start, len, 60);
    else if (style === 'octaves') {
      add(root - 12 >= 28 ? root - 12 : root + 12, s.start, len, 58);
      add(root, s.start, len, 58);
    } else if (style === 'block') for (const p of chord) add(p, s.start, len);
    else if (style === 'waltz') {
      add(root > chord[0] ? root - 12 : root, s.start, unit, 62);
      for (let i = 1; i < steps; i++) for (const p of chord) add(p, s.start + i * unit, unit * 0.9, 46);
    } else {
      // Broken and Alberti run in eighths (or the metre's eighth notes).
      const eighth = unit === 1.5 ? 0.5 : unit / 2;
      const pattern = style === 'alberti' ? [0, 2, 1, 2] : unit === 1.5 ? [0, 1, 2] : timeSig[0] % 3 === 0 ? [0, 1, 2, 2, 1, 1] : [0, 1, 2, 1];
      const n = Math.round(len / eighth);
      for (let i = 0; i < n; i++) add(chord[pattern[i % pattern.length]], s.start + i * eighth, eighth, i % pattern.length === 0 ? 60 : 50);
    }
  }
  return out;
}

/** Long chords cut at the bar lines, so each bar has its own. */
export function splitAtBars(spans: ChordSpan[], measures: Measure[]): ChordSpan[] {
  return spans.flatMap((s) =>
    measures
      .filter((m) => m.start < s.end - 1e-6 && m.start + m.length > s.start + 1e-6)
      .map((m) => ({ ...s, start: Math.max(s.start, m.start), end: Math.min(s.end, m.start + m.length) })),
  );
}

/** Keys with flats read better with flat names. */
export const prefersFlats = (spans: Chord[]): boolean => {
  const first = spans[0];
  if (!first) return false;
  const major = QUALITIES[first.quality].tones.includes(3) ? (first.root + 3) % 12 : first.root;
  return [5, 10, 3, 8, 1].includes(major);
};

/** A playable piece from a chord chart: chords in the right hand, bass in the left. */
export function chartSong(o: { id: string; title: string; spans: ChordSpan[]; timeSig: [number, number]; bpm: number; bars: number }): Song {
  const notes: Array<Omit<Note, 'id' | 'measure'>> = [];
  let prev: number[] | null = null;
  for (const s of o.spans) {
    prev = voice(s, prev);
    for (const pitch of prev) notes.push({ pitch, start: s.start, dur: s.end - s.start, hand: 'R', velocity: 64 });
    notes.push({ pitch: bassNote(s, 36), start: s.start, dur: s.end - s.start, hand: 'L', velocity: 70 });
  }
  const major = o.spans[0] ? (QUALITIES[o.spans[0].quality].tones.includes(3) ? (o.spans[0].root + 3) % 12 : o.spans[0].root) : 0;
  let keyFifths = (major * 7) % 12;
  if (keyFifths > 6) keyFifths -= 12;
  const song = finalizeSong({
    id: o.id,
    title: o.title,
    composer: 'Chord chart',
    level: 2,
    bpm: o.bpm,
    timeSig: o.timeSig,
    keyFifths,
    notes,
    totalBeats: (o.bars * o.timeSig[0] * 4) / o.timeSig[1],
    source: 'recording',
    createdAt: Date.now(),
  });
  return { ...song, chords: o.spans };
}
