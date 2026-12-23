import { MODE_LABELS, type ModeKind, type Report } from '../engine/types';
import { dayKey, type Day } from './db';
import type { Target } from './targets';

/** One week of practice, Monday to Sunday, worked out from the history on this device. */
export interface WeekReport {
  key: string; // the Monday, YYYY-MM-DD
  from: Date;
  to: Date; // the Sunday
  current: boolean; // the week isn't over yet
  seconds: number;
  before: number; // seconds in the week before
  days: Array<{ key: string; seconds: number; future: boolean }>;
  daysPractised: number;
  goalDays: number;
  sessions: number;
  pieces: WeekPiece[]; // most practised first
  bests: WeekBest[];
  targets: Target[]; // reached this week
  exams: WeekExam[];
  challenge: string | null;
  next: { songId: string; title: string; from: number; to: number; bars: string; score: number; run: Report } | null;
}

export interface WeekPiece {
  songId: string;
  title: string;
  seconds: number;
  runs: number;
  best: number | null; // best score of a completed run
  stars: number;
  isNew: boolean; // never played before this week
}

export interface WeekBest {
  songId: string;
  title: string;
  mode: ModeKind;
  from: number;
  to: number;
}

export interface WeekExam {
  date: number;
  total: number;
  grade: string;
}

/** A day counts as practised after a minute, like the streak. */
const DAY_COUNTS_SEC = 60;

/** Midnight on the Monday of the week, moved by a number of weeks. */
export function mondayOf(d: Date, weeks = 0): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + weeks * 7);
}

export const weekKey = (d: Date, weeks = 0) => dayKey(mondayOf(d, weeks));

const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const isExercise = (id: string) => id.startsWith('ex-');

export interface WeekInput {
  now: Date;
  weeksAgo: number;
  sessions: Report[];
  days: Day[];
  targets: Target[];
  exams: WeekExam[];
  goalMin: number;
  /** The weekly challenge, when it was finished. */
  challenge?: string;
}

export function weekReport({ now, weeksAgo, sessions, days, targets, exams, goalMin, challenge }: WeekInput): WeekReport {
  const from = mondayOf(now, -weeksAgo);
  const end = plusDays(from, 7);
  const inWeek = (t: number) => t >= from.getTime() && t < end.getTime();
  const secondsOn = new Map(days.map((d) => [d.date, d.seconds]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = plusDays(from, i);
    return { key: dayKey(d), seconds: secondsOn.get(dayKey(d)) ?? 0, future: d > now };
  });
  const before = Array.from({ length: 7 }, (_, i) => secondsOn.get(dayKey(plusDays(from, i - 7))) ?? 0);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  const played = sessions.filter((r) => r.mode !== 'listen');
  const mine = played.filter((r) => inWeek(r.date)).sort((a, b) => b.date - a.date);
  const earlier = played.filter((r) => r.date < from.getTime());
  const knownBefore = new Set(earlier.map((r) => r.songId));

  const pieces = new Map<string, WeekPiece>();
  for (const r of mine) {
    const p = pieces.get(r.songId) ?? { songId: r.songId, title: r.songTitle, seconds: 0, runs: 0, best: null, stars: 0, isNew: !knownBefore.has(r.songId) && !isExercise(r.songId) };
    p.seconds += r.durationSec;
    p.runs++;
    if (r.completed && r.notesExpected > 0 && (p.best === null || r.score > p.best)) {
      p.best = r.score;
      p.stars = r.stars;
    }
    pieces.set(r.songId, p);
  }

  // Personal bests: only pieces that already had a score in that mode, so a first run isn't one.
  const top = (list: Report[]) => {
    const m = new Map<string, Report>();
    for (const r of list) {
      if (!r.completed || r.notesExpected === 0) continue;
      const k = `${r.songId}|${r.mode}`;
      if (!m.has(k) || m.get(k)!.score < r.score) m.set(k, r);
    }
    return m;
  };
  const was = top(earlier);
  const bests: WeekBest[] = [];
  for (const [k, r] of top(mine)) {
    const old = was.get(k);
    if (old && r.score > old.score) bests.push({ songId: r.songId, title: r.songTitle, mode: r.mode, from: old.score, to: r.score });
  }
  bests.sort((a, b) => b.to - b.from - (a.to - a.from));

  // What to work on: the weakest bars of the lowest latest run of a real piece.
  const latest = new Map<string, Report>();
  for (const r of mine) if (!isExercise(r.songId) && !latest.has(r.songId)) latest.set(r.songId, r);
  const weak = [...latest.values()].filter((r) => r.weakRange && r.score < 90).sort((a, b) => a.score - b.score)[0];
  let next: WeekReport['next'] = null;
  if (weak?.weakRange) {
    const number = (i: number) => weak.measures.find((m) => m.index === i)?.number ?? i + 1;
    const a = number(weak.weakRange.from);
    const b = number(weak.weakRange.to);
    next = { songId: weak.songId, title: weak.songTitle, ...weak.weakRange, bars: a === b ? `bar ${a}` : `bars ${a}–${b}`, score: weak.score, run: weak };
  }

  return {
    key: dayKey(from),
    from,
    to: plusDays(from, 6),
    current: inWeek(now.getTime()),
    seconds: sum(week.map((d) => d.seconds)),
    before: sum(before),
    days: week,
    daysPractised: week.filter((d) => d.seconds >= DAY_COUNTS_SEC).length,
    goalDays: week.filter((d) => d.seconds >= goalMin * 60).length,
    sessions: mine.length,
    pieces: [...pieces.values()].sort((a, b) => b.seconds - a.seconds),
    bests,
    targets: targets.filter((t) => t.reachedAt && inWeek(t.reachedAt)),
    exams: exams.filter((e) => inWeek(e.date)),
    challenge: challenge ?? null,
    next,
  };
}

export function minutesText(sec: number): string {
  if (sec > 0 && sec < 60) return `${Math.round(sec)} s`;
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** The week in a few plain sentences. */
export function weekNotes(w: WeekReport): string[] {
  const out: string[] = [];
  const min = (s: number) => Math.round(s / 60);
  if (!w.seconds && !w.sessions) return [w.current ? 'No practice yet this week. Even five minutes counts.' : 'No practice this week.'];
  if (w.current) {
    if (w.before > 0) out.push(min(w.seconds) >= min(w.before) ? `Already as much as last week (${minutesText(w.before)}).` : `Last week you practised ${minutesText(w.before)} in total.`);
  } else if (w.before > 0) {
    const diff = min(w.seconds) - min(w.before);
    out.push(diff === 0 ? 'The same practice time as the week before.' : `${minutesText(Math.abs(diff) * 60)} ${diff > 0 ? 'more' : 'less'} than the week before.`);
  }
  if (w.goalDays) out.push(`You reached your daily goal on ${w.goalDays} ${w.goalDays === 1 ? 'day' : 'days'}.`);
  const best = w.bests[0];
  if (best) out.push(`Biggest improvement: ${best.title} in ${MODE_LABELS[best.mode]}, from ${best.from} to ${best.to}.`);
  const fresh = w.pieces.filter((p) => p.isNew);
  if (fresh.length) out.push(`New: ${fresh.slice(0, 3).map((p) => p.title).join(', ')}${fresh.length > 3 ? ` and ${fresh.length - 3} more` : ''}.`);
  if (w.challenge) out.push(`Weekly challenge done: ${w.challenge}.`);
  for (const t of w.targets) out.push(`Target reached: ${t.title}.`);
  for (const e of w.exams) out.push(`Mock exam: ${e.total} (${e.grade}).`);
  return out;
}
