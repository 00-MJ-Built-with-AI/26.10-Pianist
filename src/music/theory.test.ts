import { describe, expect, it } from 'vitest';
import { seededRng } from './ear';
import { barClicks, bpmAt, DEFAULT_METRO, silentBar, tapTempo } from './metronome';
import { chordAnswer, LESSONS, quiz, QUIZ_LENGTH, spellScale, MAJOR_STEPS, MINOR_STEPS } from './theory';

describe('theory', () => {
  it('spells scales with every letter once', () => {
    expect(spellScale('F', MAJOR_STEPS).join(' ')).toBe('F G A B♭ C D E');
    expect(spellScale('E♭', MAJOR_STEPS).join(' ')).toBe('E♭ F G A♭ B♭ C D');
    expect(spellScale('E', MAJOR_STEPS).join(' ')).toBe('E F♯ G♯ A B C♯ D♯');
    expect(spellScale('C', MINOR_STEPS).join(' ')).toBe('C D E♭ F G A♭ B♭');
    expect(spellScale('D', [0, 2, 3, 5, 7, 8, 11])[6]).toBe('C♯');
  });
  it('asks fair questions: one right option, no doubles, and playable answers', () => {
    for (const lesson of LESSONS)
      for (let seed = 1; seed <= 60; seed++) {
        const qs = quiz(lesson, seededRng(seed));
        expect(qs, lesson.id).toHaveLength(QUIZ_LENGTH);
        for (const q of qs) {
          const at = `${lesson.id}: ${q.prompt} ${q.options} = ${q.answer}`;
          expect(`${q.prompt}${q.answer}${q.why}${q.options ?? ""}`, at).not.toMatch(/undefined|NaN|𝄪|𝄫/);
          if (q.options) {
            expect(q.options.filter((o) => o === q.answer), at).toHaveLength(1);
            expect(new Set(q.options).size, at).toBe(q.options.length);
            expect(q.options.length, at).toBeGreaterThan(1);
          } else expect(!!q.notes || !!q.chord, at).toBe(true);
          for (const g of q.sound ?? []) for (const p of g) expect(p > 35 && p < 96, at).toBe(true);
        }
      }
  });
  it('puts the right answer in every place equally often', () => {
    const at = [0, 0, 0, 0];
    const fifths = LESSONS.find((l) => l.id === 'fifths')!;
    for (let seed = 1; seed <= 200; seed++) for (const q of quiz(fifths, seededRng(seed))) at[q.options!.indexOf(q.answer)]++;
    for (const n of at) expect(n / 1600).toBeCloseTo(0.25, 1);
  });
  it('checks chords played as answers', () => {
    const q = { prompt: '', answer: '', why: '', chord: { root: 0, quality: '' as const } };
    expect(chordAnswer(q, [60, 64, 67])).toBe(true);
    expect(chordAnswer(q, [48, 64, 67, 72])).toBe(true);
    expect(chordAnswer(q, [60, 63, 67])).toBe(false);
    expect(chordAnswer(q, [60, 64, 67, 70])).toBe(false);
    expect(chordAnswer({ ...q, bass: 4 }, [60, 64, 67])).toBe(false);
    expect(chordAnswer({ ...q, bass: 4 }, [64, 67, 72])).toBe(true);
  });
});

describe('metronome', () => {
  it('finds the tempo of taps and starts over after a pause', () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0, 500, 1000, 6000, 7000, 8000])).toBe(60);
    expect(tapTempo([0, 505, 995, 1500, 2004])).toBe(120);
  });
  it('speeds up in steps and stops at the goal, in either direction', () => {
    const m = { ...DEFAULT_METRO, bpm: 80, climb: { on: true, by: 10, every: 2, to: 105 } };
    expect([0, 1, 2, 4, 6, 20].map((b) => bpmAt(m, b))).toEqual([80, 80, 90, 100, 105, 105]);
    expect(bpmAt({ ...m, climb: { ...m.climb, to: 60 } }, 4)).toBe(60);
  });
  it('puts clicks inside beats and leaves bars silent', () => {
    expect(barClicks({ ...DEFAULT_METRO, beats: ['accent', 'off', 'beat'], sub: 2 }).map((c) => c.at)).toEqual([0, 0.5, 2, 2.5]);
    const gap = { ...DEFAULT_METRO, gap: { on: true, play: 2, rest: 1 } };
    expect([0, 1, 2, 3, 5].map((b) => silentBar(gap, b))).toEqual([false, false, true, false, true]);
  });
});
