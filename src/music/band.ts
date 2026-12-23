import { chordAt, chordTones, voice, type ChordSpan } from './chords';
import type { Measure, Note, Song } from './types';

/** Backing tracks: what the drums, bass and chords play over a row of chords. */

export type BandStyle = 'pop' | 'rock' | 'ballad' | 'waltz' | 'swing' | 'bossa';
export type DrumKind = 'kick' | 'snare' | 'hat' | 'ride' | 'rim' | 'brush' | 'crash';

export const BAND_STYLES: Record<BandStyle, { label: string; hint: string }> = {
  pop: { label: 'Pop', hint: 'Steady eighth notes and a soft backbeat' },
  rock: { label: 'Rock', hint: 'Strong backbeat, driving bass' },
  ballad: { label: 'Ballad', hint: 'Slow and spacious, broken chords' },
  waltz: { label: 'Waltz', hint: 'Bass on 1, chords on 2 and 3' },
  swing: { label: 'Jazz swing', hint: 'Walking bass and ride cymbal' },
  bossa: { label: 'Bossa nova', hint: 'Gentle Latin rhythm' },
};

export interface BandParts {
  drums: boolean;
  bass: boolean;
  chords: boolean;
}

export type BandEvent = { start: number; velocity: number } & (
  | { kind: 'drum'; drum: DrumKind }
  | { kind: 'bass' | 'chord'; pitch: number; dur: number }
);

type Rows = Partial<Record<DrumKind, string>>;
/** One character per sixteenth: x = strong, o = soft, . = nothing. */
const FOUR: Record<BandStyle, { drums: Rows; bass: string; chords: string }> = {
  pop: { drums: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.' }, bass: 'x.....x.x.....o.', chords: 'x.........x.....' },
  rock: { drums: { kick: 'x.....x.x.x.....', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.' }, bass: 'x.o.x.o.x.o.x.o.', chords: 'x.......x.......' },
  ballad: { drums: { kick: 'x.........o.....', rim: '....o.......o...', hat: 'o...o...o...o...' }, bass: 'x.........o.....', chords: 'arp' },
  waltz: { drums: { kick: 'x.......o.......', brush: '....o.......o...' }, bass: 'x.......x.......', chords: '....o.......o...' },
  swing: { drums: { ride: 'x...x.o.x...x.o.', brush: '....o.......o...' }, bass: 'walk', chords: 'x.....o.........' },
  bossa: { drums: { kick: 'x.....oxx.....o.', rim: 'x..x..x...x..x..', hat: 'o.o.o.o.o.o.o.o.' }, bass: 'x.....ox......o.', chords: 'x..x..x...x..x..' },
};
const THREE: Record<BandStyle, { drums: Rows; bass: string; chords: string }> = {
  pop: { drums: { kick: 'x...........', snare: '....o...x...', hat: 'o.o.o.o.o.o.' }, bass: 'x.......o...', chords: 'x...........' },
  rock: { drums: { kick: 'x.....x.....', snare: '....x...x...', hat: 'x.o.x.o.x.o.' }, bass: 'x...x...x...', chords: 'x...........' },
  ballad: { drums: { kick: 'x...........', rim: '........o...', hat: 'o...o...o...' }, bass: 'x...........', chords: 'arp' },
  waltz: { drums: { kick: 'x...........', brush: '....o...o...' }, bass: 'x...........', chords: '....o...o...' },
  swing: { drums: { ride: 'x...x.o.x...', brush: '....o...o...' }, bass: 'walk', chords: 'x.....o.....' },
  bossa: { drums: { kick: 'x.....o.....', rim: '...x..x..x..', hat: 'o.o.o.o.o.o.' }, bass: 'x.....o.....', chords: 'x..x..x.....' },
};
/** Six eighths: two groups of three. */
const SIX: { drums: Rows; bass: string } = { drums: { kick: 'x.........o.', snare: '......x.....', hat: 'o.o.o.o.o.o.' }, bass: 'x.....x.....' };

const STEP = 0.25;

function rowsFor(style: BandStyle, m: Measure, timeSig: [number, number]): { drums: Rows; bass: string; chords: string } {
  const steps = Math.round(m.length / STEP);
  const compound = timeSig[1] === 8 && timeSig[0] % 3 === 0;
  if (compound) {
    const reps = Math.ceil(steps / 12);
    const drums: Rows = {};
    for (const [k, row] of Object.entries(SIX.drums)) drums[k as DrumKind] = row.repeat(reps).slice(0, steps);
    if (style === 'ballad' || style === 'waltz') {
      drums.rim = drums.snare;
      delete drums.snare;
    }
    return { drums, bass: style === 'swing' ? 'x.....x.....' .repeat(reps).slice(0, steps) : SIX.bass.repeat(reps).slice(0, steps), chords: style === 'rock' ? 'x.....x.....'.repeat(reps).slice(0, steps) : 'arp' };
  }
  const src = steps === 12 ? THREE[style] : FOUR[style];
  const n = steps === 12 ? 12 : 16;
  if (steps === n) return src;
  // Other metres: whole patterns as far as they go, then plain beats.
  const fit = (row: string) => {
    if (row === 'arp' || row === 'walk') return row;
    let out = '';
    while (steps - out.length >= n) out += row;
    const left = steps - out.length;
    return out + (left === 8 ? row.slice(0, 8) : row.slice(0, 4).repeat(Math.ceil(left / 4)).slice(0, left));
  };
  const drums: Rows = {};
  for (const [k, row] of Object.entries(src.drums)) drums[k as DrumKind] = fit(row);
  return { drums, bass: fit(src.bass), chords: fit(src.chords) };
}

const lowBass = (pc: number) => 28 + ((((pc - 28) % 12) + 12) % 12); // E1 … D#2

export function bandEvents(opts: { spans: ChordSpan[]; measures: Measure[]; timeSig: [number, number]; style: BandStyle; parts: BandParts }): BandEvent[] {
  const { spans, measures, timeSig, style, parts } = opts;
  const out: BandEvent[] = [];
  const swing = style === 'swing';
  // In swing the second eighth of each beat comes on the last third.
  const at = (m: Measure, step: number) => {
    const beat = Math.floor(step / 4);
    const inBeat = (step % 4) / 4;
    return m.start + beat + (swing && step % 4 === 2 ? 2 / 3 : inBeat);
  };
  let prev: number[] | null = null;
  const voicing = new Map<ChordSpan, number[]>();
  for (const s of spans) voicing.set(s, (prev = voice(s, prev, 52, 76)));
  const full = measures.filter((m) => m.number !== 0);
  full.forEach((m, bi) => {
    const rows = rowsFor(style, m, timeSig);
    const steps = Math.round(m.length / STEP);
    if (parts.drums) {
      if (bi === 0 && style !== 'waltz' && style !== 'ballad') out.push({ start: m.start, velocity: 60, kind: 'drum', drum: 'crash' });
      const fill = bi % 8 === 7 && steps >= 12 && !['waltz', 'swing', 'ballad'].includes(style);
      for (const [drum, row] of Object.entries(rows.drums) as Array<[DrumKind, string]>) {
        for (let i = 0; i < Math.min(steps, row.length); i++) {
          if (row[i] === '.') continue;
          out.push({ start: at(m, i), velocity: row[i] === 'x' ? 100 : 62, kind: 'drum', drum });
        }
      }
      if (fill) for (const i of [2, 3]) out.push({ start: at(m, steps - 4 + i), velocity: 70 + i * 8, kind: 'drum', drum: 'snare' });
    }
    const spanAt = (b: number) => chordAt(spans, b);
    // Where the harmony changes, the bass and the chords play too, whatever the pattern says.
    const changes = spans.filter((s) => s.start >= m.start - 1e-6 && s.start < m.start + m.length - 1e-6).map((s) => s.start);
    const hits = (row: string) => {
      const list = new Map<number, number>();
      for (let i = 0; i < Math.min(steps, row.length); i++) if (row[i] !== '.') list.set(at(m, i), row[i] === 'x' ? 88 : 66);
      for (const c of changes) if (![...list.keys()].some((t) => Math.abs(t - c) < 1e-6)) list.set(c, 80);
      return [...list].sort((a, b) => a[0] - b[0]);
    };
    const end = m.start + m.length;
    if (parts.bass) {
      if (rows.bass === 'walk') {
        const times = Array.from({ length: Math.ceil(m.length - 1e-6) }, (_, b) => m.start + b);
        for (const c of changes) if (!times.some((t) => Math.abs(t - c) < 1e-6)) times.push(c);
        times.sort((a, b) => a - b);
        for (const [b, t] of times.entries()) {
          const s = spanAt(t);
          if (!s) continue;
          const root = lowBass(s.bass ?? s.root);
          const until = times[b + 1] ?? end;
          const next = spanAt(until);
          const tones = chordTones(s);
          const into = Math.round(t - s.start);
          let pitch = into === 0 ? root : lowBass(tones[[0, 1, 2, 1][into % 4] % tones.length]);
          if (into > 0 && next && next !== s) {
            // Lead into the next chord from a half step away.
            const goal = lowBass(next.bass ?? next.root);
            pitch = goal > 29 ? goal - 1 : goal + 1;
          }
          out.push({ start: t, velocity: b === 0 ? 92 : 80, kind: 'bass', pitch, dur: (until - t) * 0.92 });
        }
      } else {
        const list = hits(rows.bass);
        list.forEach(([t, velocity], i) => {
          const s = spanAt(t);
          if (!s) return;
          const root = lowBass(s.bass ?? s.root);
          const fifth = lowBass((s.root + QUINT(s)) % 12);
          const first = Math.abs(t - s.start) < 1e-6 || Math.abs(t - m.start) < 1e-6;
          const useFifth = !first && i % 2 === 1 && (style === 'bossa' || style === 'waltz' || style === 'ballad');
          const until = Math.min(list[i + 1]?.[0] ?? end, s.end);
          out.push({ start: t, velocity, kind: 'bass', pitch: useFifth ? fifth : root, dur: Math.max(0.2, (until - t) * 0.92) });
        });
      }
    }
    if (parts.chords) {
      if (rows.chords === 'arp') {
        for (let t = m.start, k = 0; t < end - 1e-6; t += 0.5, k++) {
          const s = spanAt(t);
          if (!s) continue;
          const v = voicing.get(s)!;
          const order = [...v, ...[...v].reverse().slice(1, -1)];
          const into = Math.round((t - Math.max(s.start, m.start)) * 2);
          out.push({ start: t, velocity: into === 0 ? 72 : 54, kind: 'chord', pitch: order[into % order.length], dur: Math.min(1, s.end - t) });
        }
      } else {
        const list = hits(rows.chords);
        const short = style === 'waltz' || style === 'swing' || style === 'bossa';
        list.forEach(([t, velocity], i) => {
          const s = spanAt(t);
          if (!s) return;
          const until = Math.min(list[i + 1]?.[0] ?? end, s.end);
          const dur = short ? Math.min(0.6, until - t) : (until - t) * 0.95;
          for (const pitch of voicing.get(s)!) out.push({ start: t, velocity: velocity - 14, kind: 'chord', pitch, dur });
        });
      }
    }
  });
  return out.sort((a, b) => a.start - b.start);
}

const QUINT = (s: ChordSpan): number => {
  const t = chordTones(s).map((x) => (x - s.root + 12) % 12);
  return t.includes(7) ? 7 : t.includes(6) ? 6 : t.includes(8) ? 8 : 0;
};

/** The style that suits a piece when nothing was chosen. */
export function suggestStyle(song: Pick<Song, 'timeSig' | 'bpm'>): BandStyle {
  if (song.timeSig[0] === 3 && song.timeSig[1] === 4) return 'waltz';
  return song.bpm < 76 ? 'ballad' : 'pop';
}

/* ---------------------------------------------------------------- a duet partner */

export type DuetPart = 'off' | 'bass' | 'chords' | 'both';
type PartNote = Omit<Note, 'id' | 'measure'>;

/**
 * A second player's part: low octaves below your notes, and gentle chords where you aren't playing.
 * It stays out of the range you play so the two parts don't trip over each other.
 */
export function duetPart(song: Song, spans: ChordSpan[], part: DuetPart): PartNote[] {
  if (part === 'off' || !song.notes.length) return [];
  const out: PartNote[] = [];
  const unit = song.timeSig[1] === 8 && song.timeSig[0] % 3 === 0 ? 1.5 : 1;
  let prev: number[] | null = null;
  for (const s of spans) {
    const near = song.notes.filter((n) => n.start < s.end + 4 && n.start + n.dur > s.start - 4);
    const low = Math.min(72, ...near.map((n) => n.pitch));
    const high = Math.max(48, ...near.map((n) => n.pitch));
    if (part !== 'chords') {
      let root = 36 + (((s.bass ?? s.root) - 36 + 48) % 12);
      if (root >= low) root -= 12;
      // Once on each bar it lasts through, as an octave when there is room below.
      for (const m of song.measures) {
        const a = Math.max(m.start, s.start);
        const b = Math.min(m.start + m.length, s.end);
        if (b - a < 0.24) continue;
        const pair = root - 12 >= 24 ? [root - 12, root] : [root];
        for (const pitch of pair) if (pitch < low) out.push({ pitch, start: a, dur: b - a, hand: 'L', velocity: 58 });
      }
    }
    if (part !== 'bass') {
      // Above the player when their notes sit low enough; otherwise between their hands or just below.
      const base = high <= 79 ? high + 1 : Math.max(48, low - 13);
      const v: number[] = voice(s, prev, base, base + 23);
      prev = v;
      const steps = Math.max(1, Math.round((s.end - s.start) / unit));
      const perStep = unit === 1.5 ? 3 : 2;
      for (let i = 0; i < steps * perStep; i++) {
        const t = s.start + i * 0.5;
        if (t < s.end - 0.24) out.push({ pitch: v[i % v.length], start: t, dur: Math.min(unit === 1.5 ? 0.5 : 0.9, s.end - t), hand: 'R', velocity: 42 });
      }
    }
  }
  // Never the same key the player needs at that moment.
  const clash = (n: PartNote) => song.notes.some((m) => m.pitch === n.pitch && m.start < n.start + n.dur - 0.01 && m.start + m.dur > n.start + 0.01);
  return out.filter((n) => n.pitch >= 21 && n.pitch <= 108 && !clash(n)).sort((a, b) => a.start - b.start);
}
