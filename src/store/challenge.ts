import type { Report } from '../engine/types';
import { dayKey, type Best, type Day } from './db';
import { mondayOf, weekKey, weekReport } from './week';

/** One challenge a week, picked from the player's own history. It stays the same all week unless it's swapped. */

export type ChallengeKind = 'days' | 'minutes' | 'bests' | 'raise' | 'sight' | 'scales' | 'perform' | 'new';

export interface ChallengePick {
  kind: ChallengeKind;
  goal: number;
  songId?: string;
  title?: string;
}

export interface Challenge {
  week: string; // its Monday
  pick: ChallengePick;
  doneAt?: number;
}

export interface ChallengeInput {
  now: Date;
  sessions: Report[];
  days: Day[];
  bests: Best[];
}

const SCALE_SCORE = 85;

export function challengeText(p: ChallengePick): { title: string; detail: string; unit: string } {
  switch (p.kind) {
    case 'days':
      return { title: `Practise on ${p.goal} ${p.goal === 1 ? 'day' : 'days'} this week`, detail: 'A day counts after one minute.', unit: 'days' };
    case 'minutes':
      return { title: `Practise ${p.goal} minutes this week`, detail: 'All your practice adds up, ear training too.', unit: 'min' };
    case 'bests':
      return { title: `Beat ${p.goal} of your best scores`, detail: 'Any piece or exercise you have finished before.', unit: 'beaten' };
    case 'raise':
      return { title: `Score ${p.goal} on ${p.title}`, detail: 'One complete run in Practice, Audition or Piano Roll.', unit: 'points' };
    case 'sight':
      return { title: `Sight-read ${p.goal} new pieces`, detail: 'Play each one through to the end.', unit: 'pieces' };
    case 'scales':
      return { title: `Play scales in ${p.goal} different keys`, detail: `A score of ${SCALE_SCORE} or more counts.`, unit: 'keys' };
    case 'perform':
      return { title: `Perform ${p.goal} different pieces`, detail: 'Complete runs in Audition.', unit: 'pieces' };
    case 'new':
      return { title: "Finish a piece you've never played before", detail: 'Any piece, in any mode except Listen.', unit: 'piece' };
  }
}

/** How far along a challenge is this week, in the units of its goal. */
export function challengeProgress(p: ChallengePick, { now, sessions, days }: ChallengeInput): number {
  const from = mondayOf(now).getTime();
  const to = mondayOf(now, 1).getTime();
  const runs = sessions.filter((r) => r.mode !== 'listen' && r.completed && r.date >= from && r.date < to);
  const kinds = (ids: string[]) => new Set(ids).size;
  const week = () => weekReport({ now, weeksAgo: 0, sessions, days, targets: [], exams: [], goalMin: 1 });
  switch (p.kind) {
    case 'days':
      return week().daysPractised;
    case 'minutes':
      return Math.floor(week().seconds / 60);
    case 'bests':
      return week().bests.length;
    case 'raise':
      return Math.max(0, ...runs.filter((r) => r.songId === p.songId && r.mode !== 'learn').map((r) => r.score));
    case 'sight':
      return kinds(runs.filter((r) => r.songId.startsWith('ex-sight-')).map((r) => r.songId));
    case 'scales':
      return kinds(runs.filter((r) => r.score >= SCALE_SCORE).flatMap((r) => /^ex-scale-(\d+)-/.exec(r.songId)?.[1] ?? []));
    case 'perform':
      return kinds(runs.filter((r) => r.mode === 'audition' && !r.songId.startsWith('ex-')).map((r) => r.songId));
    case 'new':
      return week().pieces.filter((x) => x.isNew && x.best !== null).length;
  }
}

/** Every challenge that suits this player right now and isn't already done. */
export function candidates(input: ChallengeInput): ChallengePick[] {
  const { now, sessions, days, bests } = input;
  const from = mondayOf(now).getTime();
  // The last three weeks say what a normal week looks like.
  const past = [1, 2, 3].map((n) => weekReport({ now, weeksAgo: n, sessions: [], days, targets: [], exams: [], goalMin: 1 })).filter((w) => w.seconds > 0);
  const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const daysLeft = 7 - ((now.getDay() + 6) % 7); // today included
  const sofar = challengeProgress({ kind: 'days', goal: 0 }, input);
  const practisedToday = days.some((d) => d.date === dayKey(now) && d.seconds >= 60);
  const dayGoal = Math.min(Math.max(3, Math.min(6, Math.round(mean(past.map((w) => w.daysPractised))) + 1)), sofar + daysLeft - (practisedToday ? 1 : 0));
  const minuteGoal = Math.max(30, Math.min(600, Math.round((mean(past.map((w) => w.seconds)) / 60) * 0.12) * 10));

  const out: ChallengePick[] = [
    { kind: 'days', goal: dayGoal },
    { kind: 'scales', goal: 4 },
    { kind: 'new', goal: 1 },
    { kind: 'minutes', goal: minuteGoal },
    { kind: 'sight', goal: 5 },
  ];
  // Raise the weakest piece played in the last month.
  const latest = new Map<string, Report>();
  for (const r of [...sessions].sort((a, b) => b.date - a.date)) if (!r.songId.startsWith('ex-') && !latest.has(r.songId)) latest.set(r.songId, r);
  const best = (id: string) => Math.max(0, ...bests.filter((b) => b.songId === id && b.mode !== 'learn').map((b) => b.score));
  const weak = [...latest.values()]
    .filter((r) => from - r.date < 30 * 86_400_000 && best(r.songId) > 0 && best(r.songId) < 90)
    .sort((a, b) => best(a.songId) - best(b.songId))[0];
  if (weak) out.splice(1, 0, { kind: 'raise', goal: Math.min(95, best(weak.songId) + 8), songId: weak.songId, title: weak.songTitle });
  if (bests.filter((b) => b.score < 97).length >= 3) out.push({ kind: 'bests', goal: 2 });
  if (new Set(bests.filter((b) => b.score >= 80 && !b.songId.startsWith('ex-')).map((b) => b.songId)).size >= 2) out.push({ kind: 'perform', goal: 2 });
  return out.filter((p) => p.goal > 0 && challengeProgress(p, input) < p.goal);
}

/** This week's challenge: a different kind from last week's, or the next one in line when swapping. */
export function pickChallenge(input: ChallengeInput, avoid: ChallengeKind | null, swapFrom: ChallengeKind | null = null): Challenge | null {
  const all = candidates(input);
  const ok = all.filter((p) => p.kind !== avoid && p.kind !== swapFrom);
  const list = ok.length ? ok : all;
  if (!list.length) return null;
  const order: ChallengeKind[] = ['days', 'raise', 'scales', 'new', 'minutes', 'sight', 'bests', 'perform'];
  const start = swapFrom ? order.indexOf(swapFrom) + 1 : Math.round(mondayOf(input.now).getTime() / (7 * 86_400_000));
  for (let i = 0; i < order.length; i++) {
    const p = list.find((x) => x.kind === order[(start + i) % order.length]);
    if (p) return { week: weekKey(input.now), pick: p };
  }
  return null;
}
