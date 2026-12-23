import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import type { Best, Day } from './db';
import type { Target } from './targets';

/** Long-term milestones. Each track has steps; a step once reached stays reached. */

export type TrackId = 'time' | 'streak' | 'mastered' | 'level' | 'performed' | 'heart' | 'notes' | 'scales' | 'targets' | 'exams' | 'challenges';

export interface Track {
  id: TrackId;
  icon: string;
  name: string;
  what: string;
  steps: number[];
  show: (n: number) => string;
}

const LEVEL_NAMES = ['', 'First steps', 'Beginner', 'Elementary', 'Intermediate', 'Advanced'];
const count = (one: string, many = `${one}s`) => (n: number) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export const TRACKS: Track[] = [
  { id: 'time', icon: '⏱', name: 'Practice time', what: 'Hours at the piano', steps: [1, 5, 10, 25, 50, 100, 250, 500, 1000], show: count('hour') },
  { id: 'streak', icon: '🔥', name: 'Longest streak', what: 'Days in a row', steps: [3, 7, 14, 30, 60, 100, 200, 365], show: count('day') },
  { id: 'mastered', icon: '★', name: 'Pieces mastered', what: 'Three stars in any mode', steps: [1, 3, 5, 10, 20, 35, 50, 100], show: count('piece') },
  { id: 'level', icon: '📈', name: 'Hardest piece', what: 'Two stars or more on a piece of this level', steps: [1, 2, 3, 4, 5], show: (n) => LEVEL_NAMES[n] || 'None yet' },
  { id: 'performed', icon: '🎹', name: 'Performances', what: 'Whole pieces in Audition scoring 85 or more', steps: [1, 5, 10, 25, 50, 100], show: count('performance') },
  { id: 'heart', icon: '♥', name: 'By heart', what: 'Pieces learned with Memorize, all hands', steps: [1, 3, 5, 10, 20], show: count('piece') },
  { id: 'notes', icon: '♪', name: 'Right notes', what: 'Notes played correctly', steps: [1000, 5000, 10_000, 50_000, 100_000, 500_000, 1_000_000], show: count('note') },
  { id: 'scales', icon: '🎼', name: 'Scales', what: 'Keys with a scale at 90 or better', steps: [1, 3, 6, 9, 12], show: count('key') },
  { id: 'targets', icon: '🎯', name: 'Targets', what: 'Targets you set and reached', steps: [1, 3, 5, 10, 25, 50], show: count('target') },
  { id: 'exams', icon: '🎓', name: 'Mock exams', what: 'Exams passed', steps: [1, 3, 5, 10], show: count('exam') },
  { id: 'challenges', icon: '🏁', name: 'Weekly challenges', what: 'Challenges finished', steps: [1, 4, 10, 25, 52], show: count('challenge') },
];

const isExercise = (id: string) => id.startsWith('ex-');

export function longestStreak(days: Day[]): number {
  const list = days
    .filter((d) => d.seconds >= 60)
    .map((d) => {
      const [y, m, day] = d.date.split('-').map(Number);
      return Date.UTC(y, m - 1, day) / 86_400_000;
    })
    .sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  list.forEach((d, i) => {
    run = i > 0 && d === list[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

export interface MilestoneInput {
  sessions: Report[];
  days: Day[];
  bests: Best[];
  songs: Song[];
  targets: Target[];
  exams: Array<{ total: number }>;
  byHeart: number;
  challenges: number;
}

export type Totals = Record<TrackId, number>;

export function totals({ sessions, days, bests, songs, targets, exams, byHeart, challenges }: MilestoneInput): Totals {
  const levelOf = new Map(songs.map((s) => [s.id, s.level]));
  const played = sessions.filter((r) => r.mode !== 'listen');
  const scaleKeys = new Set(
    played.flatMap((r) => {
      const m = /^ex-scale-(\d+)-/.exec(r.songId);
      return m && r.completed && r.score >= 90 ? [m[1]] : [];
    }),
  );
  return {
    time: Math.floor(days.reduce((a, d) => a + d.seconds, 0) / 3600),
    streak: longestStreak(days),
    mastered: new Set(bests.filter((b) => b.stars === 3 && !isExercise(b.songId)).map((b) => b.songId)).size,
    level: Math.max(0, ...bests.filter((b) => b.stars >= 2 && !isExercise(b.songId)).map((b) => Math.min(5, levelOf.get(b.songId) ?? 0))),
    performed: played.filter((r) => r.mode === 'audition' && r.completed && r.score >= 85 && !isExercise(r.songId)).length,
    heart: byHeart,
    notes: played.reduce((a, r) => a + r.notesHit, 0),
    scales: scaleKeys.size,
    targets: targets.filter((t) => t.reachedAt).length,
    exams: exams.filter((e) => e.total >= 60).length,
    challenges,
  };
}

/** When each step was reached, by "track.step"; 0 for steps from before milestones existed. */
export type Reached = Record<string, number>;

/** The steps that are newly reached. */
export function newSteps(t: Totals, have: Reached): Array<{ track: Track; step: number }> {
  return TRACKS.flatMap((track) => track.steps.filter((s) => t[track.id] >= s && have[`${track.id}.${s}`] === undefined).map((step) => ({ track, step })));
}

export interface TrackState {
  track: Track;
  value: number;
  done: number[]; // steps reached
  next: number | null;
  latest: number | null; // when the highest step was reached
}

export function trackStates(t: Totals, have: Reached): TrackState[] {
  return TRACKS.map((track) => {
    const done = track.steps.filter((s) => have[`${track.id}.${s}`] !== undefined || t[track.id] >= s);
    const top = done[done.length - 1];
    return { track, value: t[track.id], done, next: track.steps.find((s) => !done.includes(s)) ?? null, latest: (top !== undefined && have[`${track.id}.${top}`]) || null };
  });
}
