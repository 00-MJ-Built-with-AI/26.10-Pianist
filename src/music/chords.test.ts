import { describe, expect, it } from 'vitest';
import { judgeChord, nameChord, transposeChord, chartSpans, chordSymbol, chordTones, findChords, leftHandPart, parseChart, parseChord, voice, type ChordSpan } from './chords';
import { progressionExercise } from './exercises';
import { builtinSongs } from './library';
import { finalizeSong } from './song';

const names = (s: ChordSpan[], flats = false) => s.map((x) => chordSymbol(x, flats).replace(/\/.*/, '')).join(' ');

describe('chord symbols', () => {
  it('reads and writes them', () => {
    for (const s of ['C', 'Am', 'G7', 'Fmaj7', 'Dm7', 'Bdim', 'Eaug', 'Asus4', 'C/E']) expect(chordSymbol(parseChord(s)!)).toBe(s);
    expect(chordSymbol(parseChord('Bbm7')!, true)).toBe('B♭m7');
    expect(parseChord('F#ø')).toEqual({ root: 6, quality: 'm7b5' });
    expect(parseChord('H')).toBeNull();
    expect(parseChord('Cxyz')).toBeNull();
  });
  it('reads charts', () => {
    const c = parseChart('C | Am F | G7 / / C\n% | wat');
    expect(c.bars).toHaveLength(4);
    expect(c.errors).toEqual(['wat']);
    expect(chartSpans(c, 4).map((s) => [chordSymbol(s), s.start, s.end])).toEqual([
      ['C', 0, 4], ['Am', 4, 6], ['F', 6, 8], ['G7', 8, 11], ['C', 11, 12], ['G7', 12, 15], ['C', 15, 16],
    ]);
  });
});

describe('finding chords', () => {
  it('hears a chord progression in every key', () => {
    for (const pc of [0, 3, 7, 10]) {
      const song = progressionExercise({ pc, minor: false, progression: 'I-vi-IV-V', beatsPerChord: 4, bpm: 80 });
      const roots = findChords(song).map((s) => `${(s.root - pc + 12) % 12}${s.quality}`);
      expect(roots.slice(0, 4)).toEqual(['0', '9m', '5', '7']);
    }
  });
  it('hears broken chords and half-bar changes', () => {
    const spans = chartSpans(parseChart('C | Am F | Dm G7 | C'), 4);
    const melody = [76, 72, 69, 74].map((pitch, i) => ({ pitch, start: i * 4, dur: 2, hand: 'R' as const, velocity: 80 }));
    const song = finalizeSong({ id: 'x', title: '', composer: '', level: 1, bpm: 90, timeSig: [4, 4], keyFifths: 0, source: 'midi', notes: [...melody.slice(0, 3), ...leftHandPart(spans, 'alberti', [4, 4])] });
    expect(names(findChords(song))).toMatch(/^C Am F Dm G7? C$/);
  });
  it('gives a tune with no accompaniment chords from its key, ending at home', () => {
    const ode = builtinSongs().find((s) => s.id === 'ode-to-joy')!;
    const tune = finalizeSong({ ...ode, notes: ode.notes.filter((n) => n.hand === 'R'), measures: undefined });
    const spans = findChords(tune, { diatonic: true });
    const home = (((tune.keyFifths * 7) % 12) + 12) % 12;
    expect(spans.at(-1)).toMatchObject({ root: home, quality: '' });
    expect(spans.length).toBeGreaterThan(3);
    // Most of the tune fits its chords.
    const inside = tune.notes.filter((n) => Number.isInteger(n.start) && chordTones(spans.find((s) => n.start >= s.start && n.start < s.end)!).includes(n.pitch % 12)).length;
    expect(inside / tune.notes.filter((n) => Number.isInteger(n.start)).length).toBeGreaterThan(0.6);
  });
});

describe('naming what is played', () => {
  const name = (...p: number[]) => {
    const c = nameChord(p);
    return c && chordSymbol(c);
  };
  it('names chords in any position', () => {
    expect([name(60, 64, 67), name(64, 67, 72), name(57, 60, 64), name(55, 59, 62, 65), name(55, 65, 71), name(60, 64), name(60, 61, 62)]).toEqual(['C', 'C/E', 'Am', 'G7', 'G7', null, null]);
    expect(name(57, 60, 64, 67)).toBe('Am7');
    expect(name(60, 65, 67)).toBe('Csus4');
  });
  it('judges a chord in any voicing, fifth or not', () => {
    const g7 = parseChord('G7')!;
    expect(judgeChord(g7, [55, 59, 62, 65])).toBe('good');
    expect(judgeChord(g7, [43, 65, 71])).toBe('good');
    expect(judgeChord(g7, [55, 59, 62])).toBe('ok');
    expect(judgeChord(g7, [55, 59, 65, 60])).toBe('ok');
    expect(judgeChord(g7, [60, 64, 67])).toBe('missed');
    expect(judgeChord(g7, [])).toBe('missed');
    expect(judgeChord(parseChord('C/D')!, [50, 60, 64, 67])).toBe('good');
  });
  it('transposes', () => expect(chordSymbol(transposeChord(parseChord('C/E')!, -1))).toBe('B/D♯'));
});

describe('playing chords', () => {
  it('moves the hand as little as possible', () => {
    const c = voice(parseChord('C')!, null);
    const f = voice(parseChord('F')!, c);
    expect(f.filter((p) => c.includes(p)).length).toBeGreaterThan(0);
    expect(Math.max(...f.map((p, i) => Math.abs(p - c[i])))).toBeLessThanOrEqual(4);
    expect(voice(parseChord('G9')!, null)).toHaveLength(4);
  });
  it('keeps the left hand below the tune and inside its chord', () => {
    const spans = chartSpans(parseChart('C | F | G | C'), 3);
    for (const style of ['block', 'broken', 'alberti', 'waltz', 'roots', 'octaves'] as const) {
      const notes = leftHandPart(spans, style, [3, 4], () => 58);
      for (const n of notes) {
        const s = spans.find((x) => n.start >= x.start - 1e-6 && n.start < x.end - 1e-6)!;
        expect(chordTones(s)).toContain(n.pitch % 12);
        expect(n.pitch).toBeLessThan(58);
        expect(n.start + n.dur).toBeLessThanOrEqual(s.end + 1e-6);
      }
      expect(new Set(notes.map((n) => Math.floor(n.start / 3))).size).toBe(4);
    }
  });
});
