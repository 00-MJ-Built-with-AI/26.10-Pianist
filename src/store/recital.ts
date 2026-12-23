import type { Report } from '../engine/types';
import type { Hand, Song } from '../music/types';
import { dayKey } from './db';
import type { PlanItem } from './plan';

/** Getting a piece ready for a date: learn it section by section, join the hands, polish, then perform. */
export interface Recital {
  id: string;
  songId: string;
  title: string;
  date: string; // YYYY-MM-DD
  created: string; // YYYY-MM-DD
  event?: string;
}

export type Phase = 'learn' | 'join' | 'polish' | 'perform';
export const PHASES: Record<Phase, { name: string; what: string }> = {
  learn: { name: 'Learn the notes', what: 'A few bars a day, hands apart, slowly' },
  join: { name: 'Hands together', what: 'Section by section, building up the tempo' },
  polish: { name: 'Polish', what: 'Whole piece, weak bars and full tempo' },
  perform: { name: 'Perform', what: 'Start to finish, no stopping' },
};

export interface RecitalDay {
  key: string;
  phase: Phase;
  title: string;
  detail: string;
  preset: PlanItem['preset'];
}

const at = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const daysBetween = (a: string, b: string) => Math.round((at(b).getTime() - at(a).getTime()) / 86_400_000);
const addDays = (key: string, n: number) => {
  const d = at(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

const barName = (song: Song, i: number) => song.measures[i].number || 'pickup';
const bars = (song: Song, from: number, to: number) => (from === to ? `bar ${barName(song, from)}` : `bars ${barName(song, from)}–${barName(song, to)}`);

/** Sections of about 4 to 8 bars. */
export function sections(song: Song): Array<{ from: number; to: number }> {
  const n = song.measures.length;
  const size = n <= 12 ? 4 : n <= 40 ? 8 : Math.min(16, Math.ceil(n / 6));
  const count = Math.max(1, Math.round(n / size));
  return Array.from({ length: count }, (_, i) => ({ from: Math.round((i * n) / count), to: Math.round(((i + 1) * n) / count) - 1 }));
}

/** One goal for every day from the start until the day before; the day itself is for enjoying it. */
export function recitalDays(r: Recital, song: Song): RecitalDay[] {
  const total = Math.max(1, daysBetween(r.created, r.date));
  const twoHands = song.notes.some((n) => n.hand === 'L') && song.notes.some((n) => n.hand === 'R');
  // With little time there is no learning phase left over: performing always gets its share.
  const perform = Math.max(1, Math.min(7, Math.round(total * 0.15)));
  const polish = Math.min(total - perform, Math.round(total * 0.2));
  const join = twoHands ? Math.min(total - perform - polish, Math.round(total * 0.3)) : 0;
  const learn = total - perform - polish - join;
  const parts = sections(song);
  const spread = <T,>(xs: T[], days: number, day: number): T[] => {
    if (days >= xs.length) return [xs[Math.min(xs.length - 1, Math.floor((day * xs.length) / days))]];
    return xs.slice(Math.floor((day * xs.length) / days), Math.floor(((day + 1) * xs.length) / days));
  };
  const span = (xs: Array<{ from: number; to: number }>) => ({ from: xs[0].from, to: xs[xs.length - 1].to });
  return Array.from({ length: total }, (_, d) => {
    const key = addDays(r.created, d);
    if (d < learn) {
      const s = span(spread(parts, learn, d));
      // Several days on one section: each hand, then both, then both a little faster every day.
      let nth = 0;
      while (nth < d && learn > parts.length && span(spread(parts, learn, d - nth - 1)).from === s.from) nth++;
      const only: Hand[] = song.notes[0]?.hand === 'L' ? ['L'] : ['R'];
      const step = twoHands ? nth : nth + 3;
      const rate = step < 3 ? 0.7 : Math.min(0.9, 0.7 + 0.05 * (step - 2));
      const hands: Hand[] = !twoHands ? only : step === 0 ? ['R'] : step === 1 ? ['L'] : ['R', 'L'];
      const oneDay = twoHands && (learn <= parts.length || span(spread(parts, learn, Math.min(learn - 1, d + 1))).from !== s.from) && nth === 0;
      const detail = !twoHands
        ? 'Slowly, until it feels easy'
        : oneDay
          ? 'Right hand, then left hand, then both slowly'
          : step === 0
            ? 'Right hand alone'
            : step === 1
              ? 'Left hand alone'
              : `Both hands at ${Math.round(rate * 100)}% tempo`;
      return { key, phase: 'learn', title: `${step >= 3 && twoHands ? 'Settle' : 'Learn'} ${bars(song, s.from, s.to)}`, detail, preset: { mode: step >= 3 && twoHands ? 'practice' : 'learn', loop: s, rate, hands } };
    }
    if (d < learn + join) {
      const i = d - learn;
      const s = span(spread(parts, join, i));
      const rate = join > 1 ? Math.round((0.6 + 0.25 * (i / (join - 1))) * 20) / 20 : 0.7;
      return { key, phase: 'join', title: `Hands together: ${bars(song, s.from, s.to)}`, detail: `At ${Math.round(rate * 100)}% tempo, until two passes are clean`, preset: { mode: 'practice', loop: s, rate, hands: ['R', 'L'] } };
    }
    if (d < learn + join + polish) {
      const i = d - learn - join;
      const rate = polish > 1 ? Math.round((0.85 + 0.15 * (i / (polish - 1))) * 20) / 20 : 0.95;
      return { key, phase: 'polish', title: 'The whole piece', detail: `At ${Math.round(rate * 100)}% tempo, then loop the red bars from the report`, preset: { mode: 'practice', loop: null, rate, hands: twoHands ? ['R', 'L'] : undefined } };
    }
    return { key, phase: 'perform', title: 'Perform it', detail: 'One Audition without stopping, as if people were listening', preset: { mode: 'audition', loop: null, rate: 1, hands: twoHands ? ['R', 'L'] : undefined } };
  });
}

/** How ready the piece is, 0–100, from the last two weeks: bars played well, and whole performances. */
export function readiness(song: Song, sessions: Report[], now: Date): { score: number; coverage: number; best: number | null } {
  const recent = sessions.filter((r) => r.songId === song.id && r.mode !== 'listen' && now.getTime() - r.date < 14 * 86_400_000);
  const playable = song.measures.filter((m) => song.notes.some((n) => n.measure === m.index)).map((m) => m.index);
  const twoHands = song.notes.some((n) => n.hand === 'L') && song.notes.some((n) => n.hand === 'R');
  const good = new Map<number, number>();
  for (const r of recent) for (const m of r.measures) if (m.score !== null) good.set(m.index, Math.max(good.get(m.index) ?? 0, m.score * (twoHands && r.hands.length < 2 ? 0.6 : 1) * Math.min(1, 0.4 + 0.6 * r.rate)));
  const coverage = playable.length ? playable.reduce((a, i) => a + (good.get(i) ?? 0), 0) / playable.length : 0;
  const whole = recent.filter((r) => r.mode === 'audition' && r.completed && r.rate >= 0.95).map((r) => r.score);
  const best = whole.length ? Math.max(...whole) : null;
  return { score: Math.round(100 * coverage * 0.6 + (best ?? 0) * 0.4), coverage, best };
}

/** Today's goals for the plan on the Library page. */
export function recitalItems(list: Recital[], songs: Song[], sessions: Report[], today: Date): PlanItem[] {
  const key = dayKey(today);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return list.flatMap((r) => {
    const song = songs.find((s) => s.id === r.songId);
    const left = daysBetween(key, r.date);
    if (!song || left < 0) return [];
    const day = recitalDays(r, song).find((d) => d.key === key);
    const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`;
    const goal = day ?? { title: 'Play it once, then enjoy it', detail: 'A calm run-through', preset: { mode: 'audition' as const, loop: null } };
    return [
      {
        key: `recital-${r.id}`,
        kind: 'recital' as const,
        title: `${song.title}: ${goal.title[0].toLowerCase()}${goal.title.slice(1)}`,
        detail: `${r.event || 'Recital'} ${when} · ${goal.detail}`,
        minutes: 10,
        songId: song.id,
        launch: { type: 'song' as const, songId: song.id },
        preset: goal.preset,
        done: sessions.some((s) => s.songId === song.id && s.date >= midnight && s.mode === goal.preset.mode),
      },
    ];
  });
}
