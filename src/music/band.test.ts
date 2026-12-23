import { describe, expect, it } from 'vitest';
import { BAND_STYLES, bandEvents, duetPart, suggestStyle, type BandStyle } from './band';
import { chartSpans, chordAt, chordTones, findChords, parseChart } from './chords';
import { builtinSongs } from './library';
import { buildMeasures } from './song';

const parts = { drums: true, bass: true, chords: true };

describe('the band', () => {
  it('plays every style in every metre, on the chords and inside the bars', () => {
    for (const timeSig of [[4, 4], [3, 4], [2, 4], [6, 8], [5, 4], [3, 8]] as Array<[number, number]>) {
      const bar = (timeSig[0] * 4) / timeSig[1];
      const spans = chartSpans(parseChart('C | Am F | G7 | Bdim'), bar);
      const measures = buildMeasures(bar * 4, timeSig, 0);
      for (const style of Object.keys(BAND_STYLES) as BandStyle[]) {
        const ev = bandEvents({ spans, measures, timeSig, style, parts });
        expect(ev.every((e) => e.start >= 0 && e.start < bar * 4)).toBe(true);
        for (const e of ev) if (e.kind === 'chord') expect(chordTones(chordAt(spans, e.start)!)).toContain(e.pitch % 12);
        // The bass plays the root where each chord starts.
        for (const s of spans) expect(ev.some((e) => e.kind === 'bass' && Math.abs(e.start - s.start) < 1e-6 && e.pitch % 12 === s.root)).toBe(true);
        expect(new Set(ev.map((e) => e.kind)).size).toBe(3);
      }
    }
  });
  it('leaves out the parts that are switched off', () => {
    const spans = chartSpans(parseChart('C | G'), 4);
    const ev = bandEvents({ spans, measures: buildMeasures(8, [4, 4], 0), timeSig: [4, 4], style: 'rock', parts: { drums: true, bass: false, chords: false } });
    expect(ev.every((e) => e.kind === 'drum')).toBe(true);
  });
  it('waits through a pickup bar', () => {
    const spans = chartSpans(parseChart('C | G'), 4).map((s) => ({ ...s, start: s.start + 1, end: s.end + 1 }));
    const ev = bandEvents({ spans, measures: buildMeasures(9, [4, 4], 1), timeSig: [4, 4], style: 'pop', parts });
    expect(Math.min(...ev.map((e) => e.start))).toBe(1);
  });
  it('suggests a waltz in three', () => expect(suggestStyle({ timeSig: [3, 4], bpm: 120 })).toBe('waltz'));
});

describe('the duet partner', () => {
  it('fits the harmony and stays out of the way of every built-in piece', () => {
    for (const song of builtinSongs()) {
      const spans = findChords(song);
      const p = duetPart(song, spans, 'both');
      expect(p.length).toBeGreaterThan(0);
      for (const n of p) {
        const s = chordAt(spans, n.start)!;
        expect(chordTones(s)).toContain(n.pitch % 12);
        const clash = song.notes.some((m) => m.pitch === n.pitch && m.start < n.start + n.dur - 0.01 && m.start + m.dur > n.start + 0.01);
        expect(clash, `${song.id} ${n.pitch}@${n.start}`).toBe(false);
      }
    }
  });
});
