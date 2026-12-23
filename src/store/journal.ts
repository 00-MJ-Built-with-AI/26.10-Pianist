import { MODE_LABELS, type Report } from '../engine/types';
import { dayKey, type Day } from './db';
import { listPrefs, loadPref, removePref, savePref } from './settings';

/** The practice journal: what the app knows about each day, plus the player's own words. */
export type Mood = 1 | 2 | 3 | 4 | 5;
export const MOODS: Record<Mood, [string, string]> = { 1: ['😩', 'Hard going'], 2: ['😕', 'So-so'], 3: ['🙂', 'Fine'], 4: ['😊', 'Good'], 5: ['🤩', 'Wonderful'] };

export interface JournalNote {
  date: string;
  mood?: Mood;
  text?: string;
  /** What to work on next, ticked off when done. */
  goal?: string;
  goalDone?: boolean;
}

export interface JournalDay {
  date: string;
  seconds: number;
  /** What was played, most time first. */
  played: Array<{ title: string; modes: string; best: number | null; seconds: number }>;
  bests: Array<{ title: string; from: number | null; to: number }>;
  note: JournalNote | null;
}

const keyOf = (date: string) => `journal.${date}`;
export const listNotes = () => listPrefs<JournalNote>('journal.');
export const getNote = (date: string) => loadPref<JournalNote | null>(keyOf(date), null);
export function saveNote(n: JournalNote): void {
  if (!n.mood && !n.text?.trim() && !n.goal?.trim()) removePref(keyOf(n.date));
  else savePref(keyOf(n.date), n);
}

export function buildJournal(sessions: Report[], days: Day[], notes: JournalNote[]): JournalDay[] {
  const map = new Map<string, JournalDay>();
  const day = (date: string) => {
    if (!map.has(date)) map.set(date, { date, seconds: 0, played: [], bests: [], note: null });
    return map.get(date)!;
  };
  for (const d of days) if (d.seconds >= 60) day(d.date).seconds = d.seconds;
  for (const n of notes) day(n.date).note = n;
  const top = new Map<string, number>(); // best so far per piece and mode
  const pieces = new Map<string, Map<string, { title: string; modes: Set<string>; best: number | null; seconds: number }>>();
  for (const r of [...sessions].sort((a, b) => a.date - b.date)) {
    const date = dayKey(new Date(r.date));
    const list = pieces.get(date) ?? new Map();
    pieces.set(date, list);
    const p = list.get(r.songId) ?? { title: r.songTitle, modes: new Set<string>(), best: null, seconds: 0 };
    p.seconds += r.durationSec;
    p.modes.add(MODE_LABELS[r.mode]);
    if (r.completed && r.mode !== 'listen') {
      p.best = Math.max(p.best ?? 0, r.score);
      const k = `${r.songId}|${r.mode}`;
      const before = top.get(k);
      if (before === undefined ? r.score >= 80 : r.score > before) {
        const d = day(date);
        const same = d.bests.find((b) => b.title === `${r.songTitle} (${MODE_LABELS[r.mode]})`);
        if (same) same.to = r.score;
        else d.bests.push({ title: `${r.songTitle} (${MODE_LABELS[r.mode]})`, from: before ?? null, to: r.score });
      }
      top.set(k, Math.max(before ?? 0, r.score));
    }
    list.set(r.songId, p);
    day(date);
  }
  for (const [date, list] of pieces) {
    const d = day(date);
    d.played = [...list.values()].sort((a, b) => b.seconds - a.seconds).map((p) => ({ ...p, modes: [...p.modes].join(', ') }));
    if (!d.seconds) d.seconds = d.played.reduce((a, p) => a + p.seconds, 0);
  }
  return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}
