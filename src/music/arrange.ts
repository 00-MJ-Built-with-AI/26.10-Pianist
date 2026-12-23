import { chordsOf, leftHandPart, type AccompStyle } from './chords';
import { songToMusicXml } from './musicxml';
import { finalizeSong } from './song';
import type { Hand, Note, Song } from './types';

/** Easier versions of a piece, and left-hand parts for pieces that have none. */
export interface Arrangement {
  /** Right hand as written, at most two notes at once, or only the tune. */
  right: 'keep' | 'two' | 'melody';
  /** Left hand as written, one note at a time, none, or a new part made from the harmony. */
  left: 'keep' | 'single' | 'none' | AccompStyle;
  /** Shortest note values that stay. */
  rhythm: 'keep' | 'eighths' | 'quarters';
}

export const PRESETS: Record<'light' | 'easy' | 'tune', { name: string; what: string; a: Arrangement }> = {
  light: { name: 'A little easier', what: 'Thinner chords, one left-hand note at a time', a: { right: 'two', left: 'single', rhythm: 'keep' } },
  easy: { name: 'Much easier', what: 'The tune, long bass notes, nothing faster than eighths', a: { right: 'melody', left: 'roots', rhythm: 'eighths' } },
  tune: { name: 'Only the tune', what: 'One hand, one note at a time', a: { right: 'melody', left: 'none', rhythm: 'keep' } },
};

type Raw = Omit<Note, 'id' | 'measure'>;
const EPS = 1e-4;
const onsetsOf = (notes: Raw[]) => {
  const map = new Map<number, Raw[]>();
  for (const n of notes) {
    const k = Math.round(n.start * 1e4) / 1e4;
    map.set(k, [...(map.get(k) ?? []), n]);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
};

/** One voice: the highest (or lowest) note at each moment, leaving out what sounds underneath a held tune note. */
function line(notes: Raw[], top: boolean): Raw[] {
  const out: Raw[] = [];
  for (const [start, group] of onsetsOf(notes)) {
    const n = group.reduce((a, b) => ((top ? b.pitch > a.pitch : b.pitch < a.pitch) ? b : a));
    const prev = out[out.length - 1];
    if (prev && prev.start + prev.dur > start + EPS) {
      // Something still rings: an inner note moving under a held tune is not the tune.
      const inner = top ? n.pitch < prev.pitch - 2 : n.pitch > prev.pitch + 2;
      if (inner && prev.start + prev.dur >= start + n.dur - EPS) continue;
      out[out.length - 1] = { ...prev, dur: start - prev.start };
    }
    out.push({ ...n });
  }
  return out;
}

const thin = (notes: Raw[], most: number): Raw[] =>
  onsetsOf(notes).flatMap(([, g]) => {
    if (g.length <= most) return g;
    const s = [...g].sort((a, b) => b.pitch - a.pitch);
    // The tune, and the note under it that is easiest to hold with it.
    return [s[0], ...s.slice(1).filter((n) => s[0].pitch - n.pitch <= 9).slice(0, most - 1)];
  });

/** Keeps the notes that matter on a coarser grid; each lasts until the next. */
function slower(notes: Raw[], grid: number, barStart: (beat: number) => number): Raw[] {
  const cells = new Map<number, Raw[]>();
  for (const n of notes) {
    const b0 = barStart(n.start);
    const cell = Math.round((b0 + Math.floor((n.start - b0) / grid + EPS) * grid) * 1e4) / 1e4;
    const have = cells.get(cell);
    // The first moment in each cell wins: it is on the beat, or closest to it.
    if (!have) cells.set(cell, [n]);
    else if (Math.abs(have[0].start - n.start) < EPS) have.push(n);
  }
  const starts = [...cells.keys()].sort((a, b) => a - b);
  return starts.flatMap((s, i) =>
    cells.get(s)!.map((n) => {
      const end = Math.max(s + grid, Math.round((n.start + n.dur) / grid) * grid);
      return { ...n, start: s, dur: Math.max(grid, Math.min(starts[i + 1] ?? Infinity, end) - s) };
    }),
  );
}

export function arrange(song: Song, a: Arrangement): Song {
  const of = (h: Hand): Raw[] => song.notes.filter((n) => n.hand === h).map(({ pitch, start, dur, velocity, hand, spell }) => ({ pitch, start, dur, velocity, hand, ...(spell && { spell }) }));
  const barStart = (beat: number) => {
    let s = 0;
    for (const m of song.measures) {
      if (m.start > beat + EPS) break;
      s = m.start;
    }
    return s;
  };
  let right = of('R');
  if (a.right === 'melody') right = line(right, true);
  else if (a.right === 'two') right = thin(right, 2);
  const grid = a.rhythm === 'eighths' ? 0.5 : a.rhythm === 'quarters' ? 1 : 0;
  if (grid) right = slower(right, grid, barStart);

  let left: Raw[];
  if (a.left === 'none') left = [];
  else if (a.left === 'keep' || a.left === 'single') {
    left = of('L');
    if (a.left === 'single') left = line(left, false);
    if (grid) left = slower(left, grid, barStart);
  } else {
    // Kept under the tune, wherever that goes.
    const ceiling = (from: number, to: number) => Math.min(...right.filter((n) => n.start < to - EPS && n.start + n.dur > from + EPS).map((n) => n.pitch), 64);
    const chords = chordsOf(song);
    const own = line(of('L'), false);
    // A left hand that already moves less than the harmony is easier than anything new.
    left = a.left === 'roots' && !lacksLeftHand(song) && own.length <= chords.length ? own : leftHandPart(chords, a.left, song.timeSig, ceiling);
  }
  const notes = [...right, ...left];
  const out = finalizeSong({
    id: `arr-${Date.now().toString(36)}`,
    title: song.title,
    composer: song.composer,
    level: song.level,
    bpm: song.bpm,
    timeSig: song.timeSig,
    keyFifths: song.keyFifths,
    pickup: song.pickup,
    notes,
    measures: song.measures,
    totalBeats: song.totalBeats,
    source: song.source === 'musicxml' ? 'midi' : song.source,
    createdAt: Date.now(),
  });
  out.level = Math.max(1, Math.min(5, Math.round(song.level + Math.min(0, difficulty(out) - difficulty(song)) + (of('L').length < right.length / 12 && left.length ? 0.6 : 0))));
  if (song.timeChanges) out.timeChanges = song.timeChanges;
  if (song.credit) out.credit = song.credit;
  if (song.chords) out.chords = song.chords;
  out.scoreXml = songToMusicXml(out);
  return out;
}

/** A rough effort score: notes per second, how many at once, and whether both hands play. */
export function difficulty(song: Song): number {
  if (!song.notes.length) return 0;
  const seconds = (song.totalBeats / song.bpm) * 60;
  const moments = new Set(song.notes.map((n) => Math.round(n.start * 1e3))).size;
  const both = song.notes.some((n) => n.hand === 'R') && song.notes.some((n) => n.hand === 'L');
  return Math.min(4, moments / seconds) * 0.7 + (song.notes.length / moments - 1) * 0.8 + (both ? 0.6 : 0);
}

/** True when there is no left hand worth speaking of. */
export function lacksLeftHand(song: Song): boolean {
  const left = song.notes.filter((n) => n.hand === 'L').length;
  return left * 12 < song.notes.length;
}
