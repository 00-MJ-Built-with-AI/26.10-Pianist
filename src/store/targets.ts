import type { ModeKind, Report } from '../engine/types';
import type { Hand, Song } from '../music/types';
import { listPrefs, loadPref, removePref, savePref } from './settings';

/** Goals for one piece, to be reached together in a single run from start to finish. */
export interface Target {
  songId: string;
  title: string;
  score?: number; // 0–100
  accuracy?: number; // % right notes
  tempo?: number; // % of the written tempo
  /** Every hand the piece has, not just one. */
  bothHands: boolean;
  setAt: number;
  reachedAt?: number;
}

export type GoalKind = 'score' | 'accuracy' | 'tempo';
export interface Goal {
  kind: GoalKind;
  label: string;
  want: number;
  got: number | null; // null: this run couldn't measure it
  met: boolean;
}

/** Modes that are a performance; Learn waits for you and Listen plays by itself. */
const COUNTS: ModeKind[] = ['practice', 'audition', 'roll'];
export const GOAL_LABELS: Record<GoalKind, string> = { score: 'Score', accuracy: 'Right notes', tempo: 'Tempo' };
/** The tempo may be this many points under: nobody plays like a metronome. */
const TEMPO_SLACK = 2;

export const showGoal = (kind: GoalKind, v: number) => (kind === 'score' ? String(v) : `${v}%`);
export const goalsText = (t: Target) =>
  (['score', 'accuracy', 'tempo'] as const).flatMap((k) => (t[k] ? [`${GOAL_LABELS[k].toLowerCase()} ${showGoal(k, t[k])}`] : [])).join(', ');

export const getTarget = (songId: string) => loadPref<Target | null>(`target.${songId}`, null);
export const saveTarget = (t: Target) => savePref(`target.${t.songId}`, t);
export const removeTarget = (songId: string) => removePref(`target.${songId}`);
export const listTargets = () => listPrefs<Target>('target.').sort((a, b) => b.setAt - a.setAt);

/** How fast it was really played, as a share of the written tempo. */
export function playedTempo(r: Report): number | null {
  if (r.playedBpm === null || !r.targetBpm || !r.rate) return null;
  return Math.round((r.playedBpm / (r.targetBpm / r.rate)) * 100);
}

/** Why a run can't reach the target, or null when it counts. */
export function whyNot(t: Target, r: Report, song: Song | null): string | null {
  if (!COUNTS.includes(r.mode)) return 'Targets count in Practice, Audition and Piano Roll.';
  if (r.judging && r.judging !== 'both') return `This run was judged on ${r.judging} only.`;
  if (t.bothHands && song) {
    const needed = [...new Set(song.notes.map((n) => n.hand))];
    if (!needed.every((h: Hand) => r.hands.includes(h))) return 'This target needs both hands.';
  }
  const played = new Set(r.measures.filter((m) => m.expected > 0).map((m) => m.index));
  const whole = r.completed && (song ? song.notes.every((n) => !r.hands.includes(n.hand) || played.has(n.measure)) : !r.passes.length);
  return whole ? null : 'Targets need the whole piece, from start to finish.';
}

export function goalsOf(t: Target, r: Report): Goal[] {
  const got: Record<GoalKind, number | null> = { score: r.score, accuracy: Math.round(r.accuracy * 100), tempo: playedTempo(r) };
  return (['score', 'accuracy', 'tempo'] as const).flatMap((kind) => {
    const want = t[kind];
    if (!want) return [];
    const g = got[kind];
    return [{ kind, label: GOAL_LABELS[kind], want, got: g, met: g !== null && g >= want - (kind === 'tempo' ? TEMPO_SLACK : 0) }];
  });
}

export function reached(t: Target, r: Report, song: Song | null): boolean {
  const goals = goalsOf(t, r);
  return goals.length > 0 && whyNot(t, r, song) === null && goals.every((g) => g.met);
}

/** The run that came closest: most goals met, then nearest to the rest. */
export function closestRun(t: Target, sessions: Report[], song: Song | null): Report | null {
  let best: { r: Report; value: number } | null = null;
  for (const r of sessions) {
    if (r.songId !== t.songId || whyNot(t, r, song)) continue;
    const goals = goalsOf(t, r);
    const value = goals.reduce((a, g) => a + (g.met ? 10 : Math.min(1, (g.got ?? 0) / g.want)), 0);
    if (!best || value > best.value) best = { r, value };
  }
  return best?.r ?? null;
}
