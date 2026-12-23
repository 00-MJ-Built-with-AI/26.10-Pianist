import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import { challengeProgress, challengeText, pickChallenge, type Challenge, type ChallengeInput } from './challenge';
import type { Best, Day } from './db';
import { newSteps, totals, type Reached, type Totals } from './milestones';
import { getSettings, listPrefs, loadPref, savePref } from './settings';
import { listTargets } from './targets';
import { weekKey } from './week';

/** Keeps milestones and the weekly challenge up to date with the history, and tells the player what's new. */

export const NEWS_EVENT = 'pianist-news';
export interface News {
  title: string;
  detail: string;
}

export interface History {
  sessions: Report[];
  days: Day[];
  bests: Best[];
  songs: Song[];
}

const keyOf = (week: string) => `challenge.${week}`;
export const getChallenge = (now = new Date(), weeks = 0) => loadPref<Challenge | null>(keyOf(weekKey(now, weeks)), null);
export const loadReached = () => loadPref<Reached>('milestones', {});

/** Remembers that a whole piece was played by heart. */
export function rememberByHeart(songId: string): void {
  savePref(`byHeart.${songId}`, { songId, date: Date.now() });
}

export function currentTotals(h: History): Totals {
  return totals({
    ...h,
    targets: listTargets(),
    exams: loadPref<Array<{ total: number }>>('exams', []),
    byHeart: listPrefs('byHeart.').length,
    challenges: listPrefs<Challenge | null>('challenge.').filter((c) => c?.doneAt).length,
  });
}

/** This week's challenge, picking one when the week has none yet. */
function ensureChallenge(input: ChallengeInput): Challenge | null {
  const have = getChallenge(input.now);
  if (have) return have;
  const c = pickChallenge(input, getChallenge(input.now, -1)?.pick.kind ?? null);
  if (c) savePref(keyOf(c.week), c);
  return c;
}

export function swapChallenge(h: History, now = new Date()): Challenge | null {
  const have = getChallenge(now);
  if (!have || have.doneAt) return have;
  const c = pickChallenge({ ...h, now }, null, have.pick.kind);
  if (c) savePref(keyOf(c.week), c);
  return c ?? have;
}

/** Call after the history changed. Returns what the player just achieved. */
export function checkAchievements(h: History, now = new Date()): News[] {
  const news: News[] = [];
  if (getSettings().weeklyChallenge) {
    const c = ensureChallenge({ ...h, now });
    if (c && !c.doneAt && challengeProgress(c.pick, { ...h, now }) >= c.pick.goal) {
      savePref(keyOf(c.week), { ...c, doneAt: now.getTime() });
      news.push({ title: 'Weekly challenge done!', detail: challengeText(c.pick).title });
    }
  }
  const first = loadPref<Reached | null>('milestones', null) === null;
  const have = loadReached();
  const fresh = newSteps(currentTotals(h), have);
  if (first || fresh.length) {
    // What was reached before milestones existed is counted quietly.
    savePref('milestones', { ...have, ...Object.fromEntries(fresh.map((f) => [`${f.track.id}.${f.step}`, first ? 0 : now.getTime()])) });
  }
  if (!first) for (const f of fresh) news.push({ title: `Milestone: ${f.track.show(f.step)}`, detail: f.track.name });
  return news;
}

export function announce(news: News[]): void {
  if (news.length) window.dispatchEvent(new CustomEvent<News[]>(NEWS_EVENT, { detail: news }));
}
