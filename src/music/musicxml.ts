import type { Chord, ChordSpan, Quality } from './chords';
import { spell } from './pitch';
import type { Hand, Song } from './types';

/**
 * Divisions per quarter note: fine enough for thirty-seconds and triplets. Each beat of each hand is
 * written on the simplest grid its notes fit: sixteenths, triplets (or sextuplets), or thirty-seconds.
 */
export const DIVISIONS = 24;

const NOTE_TYPES: Array<[units: number, type: string, dots: number]> = [
  [96, 'whole', 0],
  [72, 'half', 1],
  [48, 'half', 0],
  [36, 'quarter', 1],
  [24, 'quarter', 0],
  [18, 'eighth', 1],
  [12, 'eighth', 0],
  [9, '16th', 1],
  [6, '16th', 0],
  [3, '32nd', 0],
];

/** Written inside a triplet (three in the time of two). */
const TRIPLET_TYPES: Array<[units: number, type: string, dots: number]> = [
  [16, 'quarter', 0],
  [12, 'eighth', 1],
  [8, 'eighth', 0],
  [4, '16th', 0],
];

function decompose(units: number, types = NOTE_TYPES): Array<[number, string, number]> {
  const parts: Array<[number, string, number]> = [];
  let left = units;
  while (left > 0) {
    const t = types.find(([u]) => u <= left);
    if (!t) break;
    parts.push(t);
    left -= t[0];
  }
  return parts;
}

interface Bar {
  start: number; // units
  end: number;
  number: number;
}

/** How each beat of one hand is subdivided. */
class BeatGrid {
  private steps = new Map<string, number>();

  constructor(
    private bars: Bar[],
    onsets: number[], // exact, in units
  ) {
    const inside = new Map<string, number[]>();
    for (const x of onsets) {
      const c = this.cell(x);
      const at = x - c.start;
      const list = inside.get(c.key);
      if (list) list.push(at);
      else inside.set(c.key, [at]);
    }
    const fits = (xs: number[], step: number) => xs.every((x) => Math.abs(x - Math.round(x / step) * step) <= 0.75);
    for (const [key, xs] of inside) this.steps.set(key, [6, 8, 4, 3].find((step) => fits(xs, step)) ?? 6);
  }

  /** The beat a position is in. Beats of a pickup bar are counted from its end. */
  cell(x: number): { key: string; start: number; end: number } {
    let lo = 0;
    let hi = this.bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.bars[mid].start <= x + 0.75) lo = mid;
      else hi = mid - 1;
    }
    const bar = this.bars[lo];
    const origin = bar.number === 0 ? bar.end - Math.ceil((bar.end - bar.start) / DIVISIONS) * DIVISIONS : bar.start;
    const i = Math.floor((x - origin + 0.75) / DIVISIONS);
    return { key: `${lo}|${i}`, start: origin + i * DIVISIONS, end: origin + (i + 1) * DIVISIONS };
  }

  stepAt(x: number): number {
    return this.steps.get(this.cell(x).key) ?? 6;
  }

  snap(x: number): number {
    const c = this.cell(x);
    const step = this.stepAt(x);
    return c.start + Math.round((x - c.start) / step) * step;
  }

  isTriplet(x: number): boolean {
    return this.stepAt(x) === 8 || this.stepAt(x) === 4;
  }
}

interface ChordEvent {
  start: number; // units
  end: number;
  pitches: number[];
  hints: Map<number, 'sharp' | 'flat'>;
}

interface Piece extends ChordEvent {
  tieFrom: boolean;
  tieTo: boolean;
}

/** Turns one hand's notes into a single-voice chord sequence (later onsets cut earlier chords short). */
function chordEvents(song: Song, hand: Hand, grid: BeatGrid): ChordEvent[] {
  const groups = new Map<number, { pitches: Set<number>; end: number; hints: Map<number, 'sharp' | 'flat'> }>();
  for (const n of song.notes) {
    if (n.hand !== hand) continue;
    const start = grid.snap(n.start * DIVISIONS);
    const end = Math.max(start + grid.stepAt(start), grid.snap((n.start + n.dur) * DIVISIONS));
    let g = groups.get(start);
    if (g) {
      g.pitches.add(n.pitch);
      g.end = Math.max(g.end, end);
    } else {
      g = { pitches: new Set([n.pitch]), end, hints: new Map() };
      groups.set(start, g);
    }
    if (n.spell) g.hints.set(n.pitch, n.spell);
  }
  const starts = [...groups.keys()].sort((a, b) => a - b);
  return starts.map((start, i) => {
    const g = groups.get(start)!;
    const next = starts[i + 1] ?? Infinity;
    return { start, end: Math.min(g.end, next), pitches: [...g.pitches].sort((a, b) => a - b), hints: g.hints };
  });
}

/** One written note or rest length; in a triplet, `cell` is the beat it belongs to. */
interface Written {
  units: number;
  type: string;
  dots: number;
  at: number;
  cell?: { start: number; end: number };
}

/** Splits a span into written lengths: whole beats of triplets on their own, everything else merged. */
function writtenSpan(start: number, end: number, grid: BeatGrid): Written[] {
  const out: Written[] = [];
  const plain = (a: number, b: number) => {
    let at = a;
    for (const [units, type, dots] of decompose(b - a)) {
      out.push({ units, type, dots, at });
      at += units;
    }
  };
  let from = start;
  let x = start;
  while (x < end) {
    const c = grid.cell(x);
    const to = Math.min(end, c.end);
    if (grid.isTriplet(x)) {
      if (x > from) plain(from, x);
      let at = x;
      for (const [units, type, dots] of decompose(to - x, TRIPLET_TYPES)) {
        out.push({ units, type, dots, at, cell: c });
        at += units;
      }
      from = to;
    }
    x = to;
  }
  if (end > from) plain(from, end);
  return out;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface XmlOptions {
  /** Finger numbers (1–5) by note id, printed above the right hand and below the left. */
  fingering?: Map<number, number>;
  /** Chord symbols, printed above the right hand. */
  chords?: ChordSpan[];
}

const KIND: Record<Quality, string> = {
  '': 'major', m: 'minor', '7': 'dominant', maj7: 'major-seventh', m7: 'minor-seventh', dim: 'diminished', dim7: 'diminished-seventh',
  m7b5: 'half-diminished', aug: 'augmented', sus4: 'suspended-fourth', sus2: 'suspended-second', '6': 'major-sixth', m6: 'minor-sixth', '9': 'dominant-ninth',
};

function harmonyXml(c: Chord, flats: boolean): string {
  const part = (tag: string, pc: number) => {
    const sp = spell(60 + pc, 0, flats ? 'flat' : 'sharp');
    return `<${tag}><${tag}-step>${sp.step}</${tag}-step>${sp.alter ? `<${tag}-alter>${sp.alter}</${tag}-alter>` : ''}</${tag}>`;
  };
  return `<harmony>${part('root', c.root)}<kind>${KIND[c.quality]}</kind>${c.bass !== undefined ? part('bass', c.bass) : ''}</harmony>`;
}

export function songToMusicXml(song: Song, opts: XmlOptions = {}): string {
  const bars: Bar[] = song.measures.map((m) => ({
    start: Math.round(m.start * DIVISIONS),
    end: Math.round((m.start + m.length) * DIVISIONS),
    number: m.number,
  }));
  const grids = (['R', 'L'] as Hand[]).map((h) => new BeatGrid(bars, song.notes.filter((n) => n.hand === h).map((n) => n.start * DIVISIONS)));
  const fingerAt = new Map<string, number>();
  if (opts.fingering) {
    for (const n of song.notes) {
      const f = opts.fingering.get(n.id);
      if (f) fingerAt.set(`${n.hand}|${grids[n.hand === 'R' ? 0 : 1].snap(n.start * DIVISIONS)}|${n.pitch}`, f);
    }
  }

  const piecesByStaff = (['R', 'L'] as Hand[]).map((hand, hi) => {
    const perBar: Piece[][] = bars.map(() => []);
    let bi = 0;
    for (const ev of chordEvents(song, hand, grids[hi])) {
      while (bi < bars.length - 1 && bars[bi].end <= ev.start) bi++;
      let s = ev.start;
      let b = bi;
      while (s < ev.end && b < bars.length) {
        const e = Math.min(ev.end, bars[b].end);
        perBar[b].push({ start: s, end: e, pitches: ev.pitches, hints: ev.hints, tieFrom: s > ev.start, tieTo: e < ev.end });
        s = e;
        b++;
      }
    }
    return perBar;
  });

  const dynamicsByStaff = (['R', 'L'] as Hand[]).map((hand) =>
    song.dynamics
      .filter((d) => d.hand === hand)
      .map((d) => ({ unit: Math.round(d.beat * DIVISIONS), mark: d.mark })),
  );

  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push(
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
  );
  out.push('<score-partwise version="4.0">');
  out.push(`<work><work-title>${esc(song.title)}</work-title></work>`);
  out.push(`<identification><creator type="composer">${esc(song.composer)}</creator></identification>`);
  out.push('<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>');
  out.push('<part id="P1">');

  const times = new Map((song.timeChanges ?? []).map((t) => [t.measure, t.timeSig]));
  bars.forEach((bar, bi) => {
    const implicit = bar.number === 0 ? ' implicit="yes"' : '';
    out.push(`<measure number="${bar.number}"${implicit}>`);
    if (bi === 0) {
      out.push(
        `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${song.keyFifths}</fifths></key>` +
          `<time><beats>${song.timeSig[0]}</beats><beat-type>${song.timeSig[1]}</beat-type></time>` +
          '<staves>2</staves>' +
          '<clef number="1"><sign>G</sign><line>2</line></clef>' +
          '<clef number="2"><sign>F</sign><line>4</line></clef></attributes>',
      );
      out.push(
        '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
          `<per-minute>${Math.round(song.bpm)}</per-minute></metronome></direction-type>` +
          `<sound tempo="${Math.round(song.bpm)}"/></direction>`,
      );
    }
    const change = bi > 0 ? times.get(bi) : undefined;
    if (change) out.push(`<attributes><time><beats>${change[0]}</beats><beat-type>${change[1]}</beat-type></time></attributes>`);
    [0, 1].forEach((si) => {
      const staff = si + 1;
      const grid = grids[si];
      const tupletTags = (w: Written) => ({
        mod: w.cell ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : '',
        mark: !w.cell
          ? ''
          : w.at === w.cell.start
            ? '<tuplet type="start" bracket="yes"/>'
            : w.at + w.units === w.cell.end
              ? '<tuplet type="stop"/>'
              : '',
      });
      const voice = si === 0 ? 1 : 5;
      if (si === 1) out.push(`<backup><duration>${bar.end - bar.start}</duration></backup>`);
      const pieces = piecesByStaff[si][bi];
      const marks = dynamicsByStaff[si].filter((d) => d.unit >= bar.start && d.unit < bar.end);
      const chords = si === 0 ? (opts.chords ?? []).map((c) => ({ c, unit: Math.round(c.start * DIVISIONS) })).filter((c) => c.unit >= bar.start && c.unit < bar.end) : [];
      const emitMarks = (upTo: number) => {
        while (chords.length && chords[0].unit <= upTo) out.push(harmonyXml(chords.shift()!.c, song.keyFifths < 0));
        while (marks.length && marks[0].unit <= upTo) {
          const d = marks.shift()!;
          out.push(
            `<direction placement="below"><direction-type><dynamics><${d.mark}/></dynamics></direction-type>` +
              `<staff>${staff}</staff></direction>`,
          );
        }
      };
      const rest = (from: number, to: number, measureRest: boolean) => {
        const units = to - from;
        if (measureRest) {
          out.push(
            `<note><rest measure="yes"/><duration>${units}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`,
          );
          return;
        }
        for (const w of writtenSpan(from, to, grid)) {
          const t = tupletTags(w);
          out.push(
            `<note><rest/><duration>${w.units}</duration><voice>${voice}</voice><type>${w.type}</type>` +
              `${'<dot/>'.repeat(w.dots)}${t.mod}<staff>${staff}</staff>${t.mark ? `<notations>${t.mark}</notations>` : ''}</note>`,
          );
        }
      };
      if (pieces.length === 0) {
        emitMarks(bar.end);
        rest(bar.start, bar.end, true);
        return;
      }
      let cursor = bar.start;
      for (const p of pieces) {
        if (p.start > cursor) {
          emitMarks(cursor);
          rest(cursor, p.start, false);
          cursor = p.start;
        }
        emitMarks(p.start);
        const parts = writtenSpan(p.start, p.end, grid);
        parts.forEach((w, k) => {
          const { units: u, type, dots } = w;
          const tuplet = tupletTags(w);
          const tieStop = k > 0 || p.tieFrom;
          const tieStart = k < parts.length - 1 || p.tieTo;
          p.pitches.forEach((pitch, ci) => {
            const sp = spell(pitch, song.keyFifths, p.hints.get(pitch));
            const alter = sp.alter ? `<alter>${sp.alter}</alter>` : '';
            const ties = (tieStop ? '<tie type="stop"/>' : '') + (tieStart ? '<tie type="start"/>' : '');
            const tied = (tieStop ? '<tied type="stop"/>' : '') + (tieStart ? '<tied type="start"/>' : '');
            const finger = !p.tieFrom && k === 0 ? fingerAt.get(`${si === 0 ? 'R' : 'L'}|${p.start}|${pitch}`) : undefined;
            const technical = finger
              ? `<technical><fingering placement="${si === 0 ? 'above' : 'below'}">${finger}</fingering></technical>`
              : '';
            out.push(
              `<note>${ci > 0 ? '<chord/>' : ''}<pitch><step>${sp.step}</step>${alter}<octave>${sp.octave}</octave></pitch>` +
                `<duration>${u}</duration>${ties}<voice>${voice}</voice><type>${type}</type>${'<dot/>'.repeat(dots)}${tuplet.mod}` +
                `<staff>${staff}</staff>${tied || technical || (tuplet.mark && ci === 0) ? `<notations>${tied}${ci === 0 ? tuplet.mark : ''}${technical}</notations>` : ''}</note>`,
            );
          });
        });
        cursor = p.end;
      }
      if (cursor < bar.end) {
        emitMarks(cursor);
        rest(cursor, bar.end, false);
      }
      emitMarks(bar.end);
    });
    if (bi === bars.length - 1) {
      out.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
    }
    out.push('</measure>');
  });

  out.push('</part>');
  out.push('</score-partwise>');
  return out.join('\n');
}
