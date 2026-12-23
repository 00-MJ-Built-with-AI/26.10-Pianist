import { describe, expect, it } from 'vitest';
import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import { candidates, challengeProgress, pickChallenge, type ChallengeInput } from './challenge';
import type { Best } from './db';
import { longestStreak, newSteps, totals, trackStates } from './milestones';

const now = new Date(2026, 11, 23, 18); // a Wednesday
const at = (day: number) => new Date(2026, 11, day, 12).getTime();
const run = (o: Partial<Report>) =>
  ({ songId: 'a', songTitle: 'A', mode: 'practice', completed: true, notesExpected: 10, notesHit: 9, score: 80, stars: 1, durationSec: 60, date: at(22), measures: [], weakRange: null, ...o }) as unknown as Report;
const day = (d: number, seconds = 600) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, seconds, sessions: 1 });
const best = (songId: string, score: number, stars: number, mode = 'practice') => ({ key: `${songId}|${mode}`, songId, mode, score, stars, accuracy: 1, date: 1 }) as Best;

describe('milestones', () => {
  it('finds the longest streak, not just the current one', () => {
    expect(longestStreak([day(1), day(2), day(3), day(5), day(6), day(8, 20)])).toBe(3);
    expect(longestStreak([])).toBe(0);
    expect(longestStreak([{ date: '2026-12-31', seconds: 90, sessions: 1 }, { date: '2027-01-01', seconds: 90, sessions: 1 }])).toBe(2);
  });

  const t = totals({
    sessions: [run({ songId: 'ex-scale-0-major-1-R-1', score: 95 }), run({ songId: 'ex-scale-0-minor-2-R-1', score: 92 }), run({ mode: 'audition', score: 90 }), run({ mode: 'audition', score: 90, completed: false })],
    days: [day(1, 4000)],
    bests: [best('a', 96, 3), best('a', 97, 3, 'roll'), best('b', 88, 2), best('ex-1', 99, 3)],
    songs: [{ id: 'a', level: 1 }, { id: 'b', level: 3 }] as Song[],
    targets: [], exams: [{ total: 70 }, { total: 40 }], byHeart: 0, challenges: 0,
  });
  it('counts pieces, scales, performances and exams', () => {
    expect(t).toMatchObject({ time: 1, mastered: 1, level: 3, performed: 1, scales: 1, exams: 1, notes: 36 });
  });
  it('gives each step once and never takes one back', () => {
    const fresh = newSteps(t, { 'level.1': 5 }).map((f) => `${f.track.id}.${f.step}`);
    expect(fresh).toEqual(['time.1', 'mastered.1', 'level.2', 'level.3', 'performed.1', 'scales.1', 'exams.1']);
    const s = trackStates({ ...t, mastered: 0 }, { 'mastered.1': 7 }).find((x) => x.track.id === 'mastered')!;
    expect(s).toMatchObject({ value: 0, done: [1], next: 3, latest: 7 });
  });
});

describe('weekly challenge', () => {
  const input = (o: Partial<ChallengeInput> = {}): ChallengeInput => ({ now, sessions: [], days: [], bests: [], ...o });

  it('suits the player: a normal week plus a little', () => {
    const days = [day(14), day(15), day(16), day(17, 3000), day(7), day(8), day(9), day(10, 3000)];
    const list = candidates(input({ days }));
    expect(list.find((p) => p.kind === 'days')?.goal).toBe(5);
    expect(list.find((p) => p.kind === 'minutes')?.goal).toBe(100);
    expect(list.some((p) => p.kind === 'perform' || p.kind === 'raise')).toBe(false);
  });
  it('never asks for more days than are left', () => {
    const sunday = new Date(2026, 11, 27, 10);
    expect(candidates(input({ now: sunday })).find((p) => p.kind === 'days')?.goal).toBe(1);
    expect(candidates(input({ now: sunday, days: [day(27)] })).some((p) => p.kind === 'days')).toBe(false);
  });
  it('measures this week only', () => {
    const sessions = [run({ songId: 'ex-sight-1-4-1' }), run({ songId: 'ex-sight-1-4-1' }), run({ songId: 'ex-sight-1-4-2' }), run({ songId: 'ex-sight-1-4-3', date: at(20) }), run({ score: 88 }), run({ score: 95, mode: 'learn' })];
    expect(challengeProgress({ kind: 'sight', goal: 5 }, input({ sessions }))).toBe(2);
    expect(challengeProgress({ kind: 'raise', goal: 90, songId: 'a' }, input({ sessions }))).toBe(88);
  });
  it('avoids last week’s kind, and swapping gives another one every time', () => {
    const first = pickChallenge(input(), null)!;
    expect(first.week).toBe('2026-12-21');
    expect(pickChallenge(input(), first.pick.kind)!.pick.kind).not.toBe(first.pick.kind);
    const seen = new Set<string>();
    let kind = first.pick.kind;
    for (let i = 0; i < 5; i++) seen.add((kind = pickChallenge(input(), null, kind)!.pick.kind));
    expect(seen.size).toBe(5);
  });
});
