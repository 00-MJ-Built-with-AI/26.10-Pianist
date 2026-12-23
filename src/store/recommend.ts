import type { Report } from '../engine/types';
import type { CatalogEntry } from '../music/catalog';
import type { Song } from '../music/types';
import type { Best } from './db';

/** What to learn next: pieces that fit the level and taste, and the exercise that would help most. */
export interface Suggestion {
  id: string;
  title: string;
  composer: string;
  level: number;
  why: string;
  from: 'mine' | 'catalog';
}

export interface TrainingTip {
  tool: 'rhythm' | 'touch' | 'games' | 'theory' | 'sight';
  title: string;
  why: string;
}

const isExercise = (id: string) => id.startsWith('ex-');
const nameOf = (composer: string) => composer.split(' · ')[0].trim();

/** Where the player stands: the highest level with solid results, and whether it is time to move up. */
export function playerLevel(levels: Map<string, number>, bests: Best[]): { level: number; ready: boolean } {
  const top = new Map<string, number>();
  for (const b of bests) if (b.mode !== 'learn' && levels.has(b.songId) && !isExercise(b.songId)) top.set(b.songId, Math.max(top.get(b.songId) ?? 0, b.score));
  let level = 1;
  for (const [id, score] of top) if (score >= 75) level = Math.max(level, levels.get(id)!);
  const strong = [...top].filter(([id, score]) => levels.get(id) === level && score >= 88).length;
  return { level: Math.min(5, level), ready: strong >= 2 };
}

export function suggestPieces(o: { songs: Song[]; catalog: CatalogEntry[]; bests: Best[]; sessions: Report[]; skip?: string[]; count?: number; day?: number }): Suggestion[] {
  const { songs, catalog, bests, sessions, skip = [], count = 3, day = 0 } = o;
  const pool: Suggestion[] = [
    ...songs.filter((s) => !isExercise(s.id)).map((s) => ({ id: s.id, title: s.title, composer: s.composer, level: s.level, why: '', from: 'mine' as const })),
    ...catalog.filter((c) => !songs.some((s) => s.id === c.id)).map((c) => ({ id: c.id, title: c.title, composer: c.composer, level: c.level, why: '', from: 'catalog' as const })),
  ];
  const levels = new Map(pool.map((p) => [p.id, p.level]));
  const { level, ready } = playerLevel(levels, bests);
  const played = new Map<string, number>();
  for (const r of sessions) if (r.mode !== 'listen' && !isExercise(r.songId)) played.set(r.songId, (played.get(r.songId) ?? 0) + 1);
  const best = new Map<string, number>();
  for (const b of bests) best.set(b.songId, Math.max(best.get(b.songId) ?? 0, b.score));
  // Composers the player keeps coming back to.
  const liked = new Map<string, number>();
  for (const p of pool) {
    const n = played.get(p.id);
    if (n && p.composer) liked.set(nameOf(p.composer), (liked.get(nameOf(p.composer)) ?? 0) + n);
  }
  const favourite = [...liked].sort((a, b) => b[1] - a[1])[0];
  const aim = Math.min(5, level + (ready ? 1 : 0));
  const scored = pool
    .filter((p) => !skip.includes(p.id) && !((best.get(p.id) ?? 0) >= 85))
    .map((p, i) => {
      const s = best.get(p.id);
      const tries = played.get(p.id) ?? 0;
      let points = 10 - Math.abs(p.level - aim) * 6 - (p.level > aim ? 4 : 0);
      let why = ready && p.level === aim ? 'One step up: you play your current level well' : p.level === aim ? 'Right for your level' : p.level < aim ? 'A quick win' : 'A challenge';
      if (s !== undefined && s >= 65) {
        points += 5;
        why = `Nearly there: your best is ${s}`;
      } else if (tries >= 3) points -= 3; // tried and left
      else if (favourite && favourite[1] >= 3 && nameOf(p.composer) === favourite[0] && !tries) {
        points += 3;
        why = `More by ${favourite[0]}, whom you play most`;
      }
      // A different choice among equals every day.
      return { p: { ...p, why }, points: points + (((i * 7919 + day * 104729) % 97) / 97) * 1.5 };
    })
    .sort((a, b) => b.points - a.points);
  // Not three pieces by the same composer.
  const out: Suggestion[] = [];
  for (const { p } of scored) {
    if (out.length >= count) break;
    if (p.composer && out.filter((x) => nameOf(x.composer) === nameOf(p.composer)).length >= 2) continue;
    out.push(p);
  }
  return out;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The training tool that answers the weakest point of the last runs. */
export function suggestTraining(o: { sessions: Report[]; reading: number | null; level: number; lessonsLeft: string | null }): TrainingTip | null {
  const runs = o.sessions.filter((r) => r.mode !== 'listen' && r.notesExpected >= 20).slice(0, 12);
  const out: Array<TrainingTip & { need: number }> = [];
  if (runs.length >= 3) {
    const devs = runs.flatMap((r) => (r.timing.length >= 8 ? [avg(r.timing.map((t) => Math.abs(t.devMs)))] : []));
    if (devs.length >= 3 && avg(devs) > 55) out.push({ tool: 'rhythm', title: 'Rhythm trainer', why: `Your notes land about ${Math.round(avg(devs))} ms off the beat on average`, need: avg(devs) / 55 });
    const even = runs.flatMap((r) => (r.evenness !== null ? [r.evenness] : []));
    if (even.length >= 3 && avg(even) > 14) out.push({ tool: 'touch', title: 'Touch and evenness', why: 'Loudness jumps from note to note in your runs', need: avg(even) / 14 });
    const wrong = avg(runs.map((r) => (r.extraNotes + r.notesMissed) / r.notesExpected));
    if (wrong > 0.2) out.push({ tool: 'games', title: 'Note-reading games', why: `About ${Math.round(wrong * 100)} of every 100 notes are missed or wrong`, need: wrong / 0.2 });
  }
  if (o.reading !== null && o.reading / 2 < o.level - 1) out.push({ tool: 'sight', title: 'Sight-reading', why: 'You read below the level you play', need: 1.2 });
  if (out.length) {
    const { need: _need, ...best } = out.sort((a, b) => b.need - a.need)[0];
    return best;
  }
  if (o.lessonsLeft) return { tool: 'theory', title: `Lesson: ${o.lessonsLeft}`, why: 'Your next theory lesson' };
  if (o.reading === null) return { tool: 'sight', title: 'Sight-reading test', why: 'Find out your reading level' };
  return null;
}
