import { describe, expect, it } from 'vitest';
import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import { closestRun, goalsOf, playedTempo, reached, whyNot, type Target } from './targets';

const song = { notes: [{ hand: 'R', measure: 0 }, { hand: 'L', measure: 1 }, { hand: 'R', measure: 2 }] } as unknown as Song;
const bar = (index: number, expected = 1) => ({ index, expected });
const run = (o: Partial<Report> = {}) =>
  ({
    id: 'r', songId: 'a', mode: 'practice', completed: true, score: 91, accuracy: 0.96, rate: 1, targetBpm: 100, playedBpm: 99,
    hands: ['R', 'L'], measures: [bar(0), bar(1), bar(2)], passes: [], ...o,
  }) as unknown as Report;
const target: Target = { songId: 'a', title: 'A', score: 90, accuracy: 95, tempo: 100, bothHands: true, setAt: 1 };

describe('targets', () => {
  it('is reached when one whole run meets every goal', () => {
    expect(reached(target, run(), song)).toBe(true);
    expect(reached(target, run({ score: 89 }), song)).toBe(false);
    expect(reached(target, run({ accuracy: 0.9 }), song)).toBe(false);
  });
  it('measures the tempo that was played, not the one that was set', () => {
    expect(playedTempo(run({ rate: 0.8, targetBpm: 80, playedBpm: 80 }))).toBe(80);
    expect(reached(target, run({ playedBpm: 90 }), song)).toBe(false);
    expect(goalsOf(target, run({ playedBpm: null })).find((g) => g.kind === 'tempo')).toMatchObject({ got: null, met: false });
  });
  it('needs the whole piece, the right mode and the right hands', () => {
    expect(whyNot(target, run(), song)).toBeNull();
    expect(whyNot(target, run({ completed: false }), song)).toMatch(/whole piece/);
    expect(whyNot(target, run({ measures: [bar(1), bar(2)] as Report['measures'] }), song)).toMatch(/whole piece/);
    expect(whyNot(target, run({ mode: 'learn' }), song)).toMatch(/Practice/);
    expect(whyNot(target, run({ judging: 'rhythm' }), song)).toMatch(/rhythm only/);
    expect(whyNot(target, run({ hands: ['R'] }), song)).toMatch(/both hands/);
    expect(whyNot({ ...target, bothHands: false }, run({ hands: ['R'], measures: [bar(0), bar(1, 0), bar(2)] as Report['measures'] }), song)).toBeNull();
  });
  it('needs only the hands the piece has', () => {
    const melody = { notes: [{ hand: 'R', measure: 0 }] } as unknown as Song;
    expect(whyNot(target, run({ hands: ['R'], measures: [bar(0)] as Report['measures'] }), melody)).toBeNull();
  });
  it('finds the closest run and ignores the ones that do not count', () => {
    const runs = [run({ id: 'close', score: 85 }), run({ id: 'far', score: 40, accuracy: 0.5 }), run({ id: 'loop', completed: false }), run({ id: 'other', songId: 'b' })];
    expect(closestRun(target, runs, song)?.id).toBe('close');
    expect(closestRun(target, runs.slice(2), song)).toBeNull();
  });
  it('is never reached without a goal', () => {
    expect(reached({ songId: 'a', title: 'A', bothHands: true, setAt: 1 }, run(), song)).toBe(false);
  });
});
