import { describe, expect, it } from 'vitest';
import type { Report } from '../engine/types';
import { mondayOf, weekKey, weekNotes, weekReport, type WeekInput } from './week';

const now = new Date(2026, 11, 23, 18, 0); // a Wednesday
const at = (day: number, h = 12) => new Date(2026, 11, day, h).getTime();
const run = (o: Partial<Report>) =>
  ({ songId: 'a', songTitle: 'A', mode: 'practice', completed: true, notesExpected: 10, score: 80, stars: 1, durationSec: 60, measures: [], weakRange: null, ...o }) as unknown as Report;
const input = (o: Partial<WeekInput> = {}): WeekInput => ({ now, weeksAgo: 0, sessions: [], days: [], targets: [], exams: [], goalMin: 10, ...o });

describe('weekly report', () => {
  it('runs from Monday to Sunday', () => {
    expect(weekKey(now)).toBe('2026-12-21');
    expect(weekKey(new Date(2026, 11, 27, 23, 59))).toBe('2026-12-21');
    expect(weekKey(new Date(2026, 11, 28))).toBe('2026-12-28');
    expect(weekKey(now, -1)).toBe('2026-12-14');
    expect(mondayOf(new Date(2027, 0, 1)).getDate()).toBe(28);
  });

  it('adds up time, days and goals, and compares with the week before', () => {
    const days = [
      { date: '2026-12-13', seconds: 5000, sessions: 1 },
      { date: '2026-12-15', seconds: 1200, sessions: 1 },
      { date: '2026-12-21', seconds: 900, sessions: 1 },
      { date: '2026-12-22', seconds: 30, sessions: 1 },
    ];
    const w = weekReport(input({ days }));
    expect(w).toMatchObject({ seconds: 930, before: 1200, daysPractised: 1, goalDays: 1, current: true });
    expect(w.days.filter((d) => d.future)).toHaveLength(4);
    const last = weekReport(input({ days, weeksAgo: 1 }));
    expect(last).toMatchObject({ seconds: 1200, before: 5000, current: false });
    expect(weekNotes(last)[0]).toBe('1 h 3 min less than the week before.');
  });

  it('finds improvements, new pieces and what to work on', () => {
    const sessions = [
      run({ date: at(10), score: 70 }),
      run({ date: at(21), score: 85, durationSec: 100 }),
      run({ date: at(22), score: 99, completed: false }),
      run({ date: at(22), songId: 'b', songTitle: 'B', score: 60, weakRange: { from: 2, to: 3 }, measures: [{ index: 2, number: 3 }, { index: 3, number: 4 }] as Report['measures'] }),
      run({ date: at(22), songId: 'ex-1', songTitle: 'Scale', score: 40, weakRange: { from: 0, to: 0 } }),
      run({ date: at(22), songId: 'c', mode: 'listen' }),
    ];
    const w = weekReport(input({ sessions }));
    expect(w.bests).toEqual([{ songId: 'a', title: 'A', mode: 'practice', from: 70, to: 85 }]);
    expect(w.pieces.map((p) => [p.songId, p.runs, p.best, p.isNew])).toEqual([['a', 2, 85, false], ['b', 1, 60, true], ['ex-1', 1, 40, false]]);
    expect(w.next).toMatchObject({ songId: 'b', bars: 'bars 3–4', score: 60 });
  });

  it('says so when there was no practice', () => {
    expect(weekNotes(weekReport(input({ weeksAgo: 1 })))).toEqual(['No practice this week.']);
  });
});
