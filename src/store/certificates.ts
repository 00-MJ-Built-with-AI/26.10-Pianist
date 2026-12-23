import type { Song } from '../music/types';
import type { Best, Day } from './db';
import { longestStreak } from './milestones';

export interface Certificate {
  id: string;
  kind: 'exam' | 'stars' | 'streak' | 'reading';
  /** "…has passed the mock exam with Merit" */
  headline: string;
  text: string;
  date: number | null;
}

const STREAKS = [7, 14, 30, 60, 100, 200, 365];
const MODE: Record<string, string> = { learn: 'Learn', practice: 'Practice', audition: 'a full performance', roll: 'Piano Roll' };

/** Everything worth a certificate, newest first. */
export function certificates(o: { exams: Array<{ date: number; total: number; grade: string }>; bests: Best[]; songs: Song[]; days: Day[]; titles?: Map<string, string>; reading?: Array<{ date: number; level: number }> }): Certificate[] {
  const out: Certificate[] = [];
  for (const e of o.exams) if (e.total >= 60) out.push({ id: `exam-${e.date}`, kind: 'exam', headline: `Mock exam: ${e.grade}`, text: `passed a mock exam of scales, pieces and sight-reading with ${e.total} marks out of 100`, date: e.date });
  // One per piece: a performance counts more than the other modes.
  const rank = ['audition', 'practice', 'roll', 'learn'];
  const stars = new Map<string, Best>();
  for (const b of o.bests) {
    if (b.stars < 3 || b.songId.startsWith('ex-')) continue;
    const have = stars.get(b.songId);
    if (!have || rank.indexOf(b.mode) < rank.indexOf(have.mode)) stars.set(b.songId, b);
  }
  for (const b of stars.values()) {
    const song = o.songs.find((s) => s.id === b.songId);
    const title = song?.title ?? o.titles?.get(b.songId);
    if (!title) continue;
    out.push({ id: `stars-${b.songId}`, kind: 'stars', headline: title, text: `earned three stars for “${title}”${song?.composer ? ` by ${song.composer}` : ''}, scoring ${b.score} out of 100 in ${MODE[b.mode] ?? b.mode}`, date: b.date });
  }
  const streak = longestStreak(o.days);
  const reached = STREAKS.filter((s) => streak >= s).pop();
  if (reached) out.push({ id: `streak-${reached}`, kind: 'streak', headline: `${reached} days in a row`, text: `practised the piano for ${streak} days in a row without missing one`, date: null });
  const top = [...(o.reading ?? [])].sort((a, b) => b.level - a.level)[0];
  if (top && top.level >= 2) out.push({ id: `reading-${top.date}`, kind: 'reading', headline: `Reading level ${top.level.toFixed(1)}`, text: `reached level ${top.level.toFixed(1)} of 8 in the sight-reading test`, date: top.date });
  return out.sort((a, b) => (b.date ?? Infinity) - (a.date ?? Infinity));
}
