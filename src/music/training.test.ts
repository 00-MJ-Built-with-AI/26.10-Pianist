import { describe, expect, it } from 'vitest';
import { nextLevel, readingLevel, specOf } from '../engine/sightTest';
import { judgeTouch, TOUCH_DRILLS, type Stroke } from '../engine/touch';
import { seededRng } from './ear';
import { GAMES, keyAnswers, makeCard, type GameKind } from './games';
import { guessKey, scaleOf } from './key';
import { judgeTaps, makeRhythm, RHYTHM_LEVELS, steadyDelay } from './rhythmDrill';

describe('note games', () => {
  it('always offers the right answer, once, and never repeats a card', () => {
    const rnd = seededRng(3);
    for (const kind of Object.keys(GAMES) as GameKind[])
      for (let level = 1; level <= GAMES[kind].levels.length; level++) {
        let last;
        for (let i = 0; i < 120; i++) {
          const c = makeCard(kind, level, rnd, last);
          if (c.options.length) {
            expect(c.options.filter((o) => o === c.answer), `${kind} ${level} ${c.answer} ${c.options}`).toHaveLength(1);
            expect(new Set(c.options).size).toBe(c.options.length);
          } else expect(keyAnswers(c, c.pitch!)).toBe(true);
          if (last) expect(JSON.stringify(c)).not.toBe(JSON.stringify(last));
          last = c;
        }
      }
  });
  it('wants the right octave only when finding a written note', () => {
    expect(keyAnswers({ kind: 'find', pitch: 60, prompt: '', options: [], answer: '60' }, 72)).toBe(false);
    expect(keyAnswers({ kind: 'letter', pitch: 60, prompt: '', options: [], answer: '0' }, 72)).toBe(true);
  });
});

describe('rhythms', () => {
  it('fills its bars exactly at every level', () => {
    const rnd = seededRng(9);
    for (let level = 1; level <= RHYTHM_LEVELS.length; level++)
      for (let i = 0; i < 40; i++) {
        const r = makeRhythm(level, 2, rnd);
        let at = 0;
        for (const h of r.hits) {
          expect(h.start).toBeCloseTo(at, 5);
          at += h.dur;
        }
        expect(at).toBeCloseTo(2 * r.timeSig[0], 5);
        expect(r.hits[0].rest).toBeFalsy();
        for (let b = 1; b < 2; b++) expect(r.hits.some((h) => Math.abs(h.start - b * r.timeSig[0]) < 1e-6)).toBe(true);
      }
  });
  const line = { timeSig: [4, 4] as [number, number], bars: 1, hits: [{ start: 0, dur: 1 }, { start: 1, dur: 0.5 }, { start: 1.5, dur: 0.5 }, { start: 2, dur: 1, rest: true }, { start: 3, dur: 1 }] };
  it('scores exact, late, missed and extra taps', () => {
    expect(judgeTaps(line, 60, [0, 1000, 1500, 3000])).toMatchObject({ score: 100, extra: 0 });
    expect(judgeTaps(line, 60, [70, 1000, 1500, 3000]).score).toBe(95);
    expect(judgeTaps(line, 60, [0, 1000, 3000]).devs).toEqual([0, 0, null, 0]);
    expect(judgeTaps(line, 60, [0, 1000, 1500, 2000, 3000])).toMatchObject({ extra: 1, score: 88 });
    expect(judgeTaps(line, 60, []).score).toBe(0);
  });
  it('allows for a steady delay', () => {
    const late = [80, 1080, 1580, 3080];
    expect(steadyDelay(line, 60, late)).toBe(80);
  });
});

describe('guessing the key', () => {
  it('finds major and minor keys', () => {
    const w = (pcs: number[], strong: number[]) => Array.from({ length: 12 }, (_, i) => (strong.includes(i) ? 3 : pcs.includes(i) ? 1 : 0));
    expect(guessKey(w(scaleOf(0, false), [0, 4, 7]))).toMatchObject({ tonic: 0, minor: false, fifths: 0 });
    expect(guessKey(w(scaleOf(10, false), [10, 2, 5]))).toMatchObject({ tonic: 10, minor: false, fifths: -2 });
    expect(guessKey(w(scaleOf(9, true), [9, 0, 4]))).toMatchObject({ tonic: 9, minor: true, fifths: 0 });
    expect(guessKey(w([], [0, 4]))).toBeNull();
  });
});

describe('touch', () => {
  const play = (id: string, vel: (i: number, k: number) => number, gap = (i: number) => i * 300): Stroke[][] =>
    TOUCH_DRILLS.find((d) => d.id === id)!.steps.map((s, i) => s.map((pitch, k) => ({ pitch, velocity: vel(i, k), t: gap(i) })));
  const judge = (id: string, p: Stroke[][]) => judgeTouch(TOUCH_DRILLS.find((d) => d.id === id)!, p);
  it('rewards evenness and notices a heavy thumb', () => {
    expect(judge('even', play('even', () => 70)).score).toBe(100);
    const steps = TOUCH_DRILLS[0].steps;
    const heavy = judge('even', play('even', (i) => (steps[i][0] === 60 ? 95 : 65)));
    expect(heavy.score).toBeLessThan(75);
    expect(heavy.tip).toContain('thumb');
    expect(judge('even', play('even', () => 70, (i) => i * 300 + (i % 2) * 90)).tip).toContain('metronome');
  });
  it('checks that a crescendo keeps growing', () => {
    expect(judge('cresc', play('cresc', (i) => 35 + i * 9)).score).toBe(100);
    const r = judge('cresc', play('cresc', (i) => (i === 4 ? 30 : 35 + i * 9)));
    expect(r.ok[4]).toBe(false);
    expect(r.score).toBeLessThan(90);
    expect(judge('dim', play('dim', (i) => 100 - i * 9)).score).toBe(100);
  });
  it('checks loudness on cue and the top note of chords', () => {
    const aim = TOUCH_DRILLS[4].aim!;
    expect(judge('levels', play('levels', (i) => (aim[i].lo + aim[i].hi) / 2)).score).toBe(100);
    expect(judge('levels', play('levels', () => 70)).score).toBe(30);
    expect(judge('voicing', play('voicing', (_, k) => (k === 2 ? 85 : 60))).score).toBe(100);
    expect(judge('voicing', play('voicing', () => 70)).score).toBe(0);
  });
});

describe('the reading test', () => {
  it('moves up after good readings and down after hard ones', () => {
    expect(nextLevel([], 3)).toBe(3);
    expect(nextLevel([{ level: 3, score: 95 }], 3)).toBe(5);
    expect(nextLevel([{ level: 3, score: 80 }, { level: 4, score: 40 }], 3)).toBe(3);
    expect(nextLevel([{ level: 8, score: 99 }], 3)).toBe(8);
  });
  it('estimates a level between what went well and what did not', () => {
    const x = readingLevel([{ level: 3, score: 90 }, { level: 4, score: 80 }, { level: 5, score: 60 }, { level: 5, score: 62 }, { level: 5, score: 70 }]);
    expect(x).toBeGreaterThan(4);
    expect(x).toBeLessThan(5);
    expect(specOf(5)).toEqual({ piece: 3, rate: 0.75 });
    expect(specOf(8)).toEqual({ piece: 4, rate: 1 });
  });
});
