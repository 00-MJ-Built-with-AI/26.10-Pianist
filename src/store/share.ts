import { MODE_LABELS, type MeasureStat, type ModeKind, type RecordedEvent, type Report } from '../engine/types';
import { QUALITIES, type ChordSpan, type Quality } from '../music/chords';
import { songToMusicXml } from '../music/musicxml';
import { finalizeSong } from '../music/song';
import type { Hand, Song, SongSource } from '../music/types';

/**
 * Files that people send each other (.pianist): a performance, a lesson from a teacher, a student's
 * results, and the teacher's feedback. Everything read from a file is checked and rebuilt, because it
 * comes from someone else.
 */
export interface LessonItem {
  id: string;
  songId: string;
  title: string;
  mode: ModeKind;
  hands: Hand[];
  /** Bar indexes, or null for the whole piece. */
  range: { from: number; to: number } | null;
  rate: number;
  /** Score to reach, or 0 for "just practise it". */
  goal: number;
  note: string;
}

export interface Lesson {
  id: string;
  title: string;
  from: string;
  message: string;
  due: string | null; // YYYY-MM-DD
  made: number;
  items: LessonItem[];
}

export interface ItemResult {
  item: string;
  runs: number;
  best: number | null;
  met: boolean;
  report: Report | null;
}

export type Shared =
  | { kind: 'performance'; from: string; made: number; message: string; song: Song | null; report: Report }
  | { kind: 'lesson'; lesson: Lesson; songs: Song[] }
  | { kind: 'homework'; from: string; made: number; message: string; lesson: Lesson; results: ItemResult[]; songs: Song[] }
  | { kind: 'feedback'; from: string; made: number; lessonId: string; title: string; message: string; items: Array<{ item: string; text: string; stars: number }> };

const FORMAT = 'pianist-share';
export const SHARE_EXT = 'pianist';
export const isShareFile = (name: string) => name.toLowerCase().endsWith(`.${SHARE_EXT}`);

/* ---------------------------------------------------------------- writing */

/** A song without what can be worked out again. */
function packSong(s: Song): object {
  return {
    id: s.id, title: s.title, composer: s.composer, level: s.level, bpm: s.bpm, timeSig: s.timeSig, keyFifths: s.keyFifths, pickup: s.pickup, source: s.source,
    totalBeats: s.totalBeats,
    notes: s.notes.map((n) => [n.pitch, r4(n.start), r4(n.dur), n.hand === 'R' ? 1 : 0, n.velocity, n.spell === 'sharp' ? 1 : n.spell === 'flat' ? -1 : 0]),
    measures: s.measures.map((m) => [m.number, r4(m.start), r4(m.length)]),
    ...(s.timeChanges && { timeChanges: s.timeChanges }),
    ...(s.chords && { chords: s.chords }),
    ...(s.credit && { credit: s.credit }),
    ...(s.dynamics.length && { dynamics: s.dynamics }),
    ...(s.source === 'musicxml' && s.scoreXml && { scoreXml: s.scoreXml }),
  };
}
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function writeShare(s: Shared): string {
  const body = 'songs' in s ? { ...s, songs: s.songs.map(packSong) } : s.kind === 'performance' ? { ...s, song: s.song && packSong(s.song) } : s;
  return JSON.stringify({ format: FORMAT, version: 1, ...body });
}

/* ---------------------------------------------------------------- reading */

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown, most = 200_000): unknown[] => (Array.isArray(v) ? v.slice(0, most) : []);
const text = (v: unknown, most = 200) => (typeof v === 'string' ? v.slice(0, most) : '');
const num = (v: unknown, lo: number, hi: number, other: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : other);
const maybe = (v: unknown, lo = -1e6, hi = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const pick = <T extends string>(v: unknown, of: readonly T[], other: T) => (of.includes(v as T) ? (v as T) : other);
const pc = (v: number) => ((Math.round(num(v, -1e6, 1e6, 0)) % 12) + 12) % 12;
const id = (v: unknown) => text(v, 120).replace(/[^\w.:-]/g, '_');
const hands = (v: unknown): Hand[] => {
  const h = (['R', 'L'] as const).filter((x) => arr(v).includes(x));
  return h.length ? h : ['R', 'L'];
};
const MODES = Object.keys(MODE_LABELS) as ModeKind[];
const SOURCES: SongSource[] = ['catalog', 'midi', 'musicxml', 'recording', 'audio', 'builtin'];

function readSong(v: unknown): Song {
  const o = obj(v);
  const notes = arr(o.notes, 60_000).map((n) => {
    const [pitch, start, dur, right, velocity, spell] = arr(n);
    return {
      pitch: Math.round(num(pitch, 21, 108, 60)),
      start: num(start, 0, 50_000, 0),
      dur: num(dur, 0.01, 500, 1),
      hand: (right ? 'R' : 'L') as Hand,
      velocity: Math.round(num(velocity, 1, 127, 64)),
      ...(spell === 1 ? { spell: 'sharp' as const } : spell === -1 ? { spell: 'flat' as const } : {}),
    };
  });
  const songId = id(o.id);
  if (!notes.length || !songId) throw new Error('This file has a piece without notes.');
  const sig = arr(o.timeSig);
  let at = 0;
  // Bars must follow each other without gaps.
  const measures = arr(o.measures, 5000).map((m, index) => {
    const [number, , length] = arr(m);
    const bar = { index, number: Math.round(num(number, 0, 9999, index + 1)), start: at, length: num(length, 0.125, 64, 4) };
    at += bar.length;
    return bar;
  });
  const end = notes.reduce((a, n) => Math.max(a, n.start), 0);
  const credit = obj(o.credit);
  const source = pick(o.source, SOURCES, 'midi');
  const xml = text(o.scoreXml, 20_000_000);
  const den = num(sig[1], 1, 32, 4);
  const song = finalizeSong({
    id: songId,
    title: text(o.title) || 'Untitled',
    composer: text(o.composer),
    level: Math.round(num(o.level, 1, 5, 2)),
    bpm: num(o.bpm, 10, 400, 100),
    timeSig: [Math.round(num(sig[0], 1, 32, 4)), [1, 2, 4, 8, 16, 32].includes(den) ? den : 4],
    keyFifths: Math.round(num(o.keyFifths, -7, 7, 0)),
    pickup: num(o.pickup, 0, 16, 0),
    notes,
    measures: measures.length && at > end ? measures : undefined,
    dynamics: arr(o.dynamics, 5000).map((d) => ({ beat: num(obj(d).beat, 0, 50_000, 0), hand: pick(obj(d).hand, ['R', 'L'] as const, 'R'), mark: text(obj(d).mark, 4).replace(/[^pmf]/g, '') || 'mf' })),
    // Built-in pieces are found by their id; anything else becomes a piece of one's own.
    source: source === 'builtin' ? 'midi' : source === 'musicxml' && !xml ? 'midi' : source,
    createdAt: Date.now(),
  });
  const changes = arr(o.timeChanges, 500).flatMap((c) => {
    const [n, d] = arr(obj(c).timeSig);
    const measure = num(obj(c).measure, 0, 5000, -1);
    return measure >= 0 && typeof n === 'number' && typeof d === 'number' && [1, 2, 4, 8, 16, 32].includes(d) ? [{ measure, timeSig: [Math.round(num(n, 1, 32, 4)), d] as [number, number] }] : [];
  });
  if (changes.length) song.timeChanges = changes;
  const chords = arr(o.chords, 5000).flatMap((c) => {
    const x = obj(c);
    return typeof x.root === 'number' && typeof x.start === 'number' && typeof x.end === 'number' && typeof x.quality === 'string' && Object.hasOwn(QUALITIES, x.quality)
      ? [{ root: pc(x.root), quality: x.quality as Quality, start: num(x.start, 0, 50_000, 0), end: num(x.end, 0, 50_000, 0), ...(typeof x.bass === 'number' && { bass: pc(x.bass) }) } satisfies ChordSpan]
      : [];
  });
  if (chords.length) song.chords = chords;
  if (/^https:\/\//.test(text(credit.url, 500))) song.credit = { text: text(credit.text), url: text(credit.url, 500) };
  song.scoreXml = song.source === 'musicxml' ? xml : songToMusicXml(song);
  return song;
}

function readReport(v: unknown): Report {
  const o = obj(v);
  const songId = id(o.songId);
  if (!songId || typeof o.score !== 'number') throw new Error('This file has no readable report.');
  const measures: MeasureStat[] = arr(o.measures, 5000).map((x, i) => {
    const m = obj(x);
    return {
      index: Math.round(num(m.index, 0, 5000, i)), number: Math.round(num(m.number, 0, 9999, i + 1)),
      expected: num(m.expected, 0, 999, 0), hit: num(m.hit, 0, 999, 0), missed: num(m.missed, 0, 999, 0), extra: num(m.extra, 0, 999, 0), hesitations: num(m.hesitations, 0, 999, 0),
      tempoRatio: maybe(m.tempoRatio, 0, 20), meanAbsDevMs: maybe(m.meanAbsDevMs, 0, 5000), score: maybe(m.score, 0, 1),
    };
  });
  const weak = obj(o.weakRange);
  const j = obj(o.judgments);
  const n = (k: string) => num(j[k], 0, 1e7, 0);
  return {
    id: id(o.id) || `shared-${Date.now().toString(36)}`,
    songId,
    songTitle: text(o.songTitle) || 'Untitled',
    mode: pick(o.mode, MODES, 'practice'),
    date: num(o.date, 0, 4e12, Date.now()),
    durationSec: num(o.durationSec, 0, 36_000, 0),
    rate: num(o.rate, 0.1, 3, 1),
    hands: hands(o.hands),
    source: pick(o.source, ['midi', 'mic', 'keyboard', 'screen', 'none'] as const, 'none') as Report['source'],
    completed: o.completed === true,
    score: Math.round(num(o.score, 0, 100, 0)),
    stars: Math.round(num(o.stars, 0, 3, 0)),
    accuracy: num(o.accuracy, 0, 1, 0),
    notesExpected: num(o.notesExpected, 0, 1e6, 0), notesHit: num(o.notesHit, 0, 1e6, 0), notesMissed: num(o.notesMissed, 0, 1e6, 0), extraNotes: num(o.extraNotes, 0, 1e6, 0),
    targetBpm: num(o.targetBpm, 1, 1000, 100),
    playedBpm: maybe(o.playedBpm, 1, 1000),
    tempoStability: maybe(o.tempoStability, 0, 1000),
    measures,
    timing: arr(o.timing, 60_000).map((t) => ({ beat: num(obj(t).beat, 0, 50_000, 0), devMs: num(obj(t).devMs, -5000, 5000, 0), measure: Math.round(num(obj(t).measure, 0, 5000, 0)) })),
    tempoCurve: arr(o.tempoCurve, 60_000).map((t) => ({ beat: num(obj(t).beat, 0, 50_000, 0), bpm: num(obj(t).bpm, 1, 2000, 100) })),
    velocities: arr(o.velocities, 60_000).map((t) => ({ beat: num(obj(t).beat, 0, 50_000, 0), velocity: num(obj(t).velocity, 1, 127, 64), expected: num(obj(t).expected, 1, 127, 64), hand: pick(obj(t).hand, ['R', 'L'] as const, 'R') })),
    dynamicsRange: maybe(o.dynamicsRange), evenness: maybe(o.evenness), balance: maybe(o.balance), chordSpreadMs: maybe(o.chordSpreadMs),
    ...(o.judgments ? { judgments: { perfect: n('perfect'), good: n('good'), miss: n('miss'), wrong: n('wrong'), maxCombo: n('maxCombo'), points: n('points') } } : {}),
    passes: arr(o.passes, 500).map((p) => ({ accuracy: num(obj(p).accuracy, 0, 1, 0), rate: num(obj(p).rate, 0.1, 3, 1), durationSec: num(obj(p).durationSec, 0, 36_000, 0), clean: obj(p).clean === true })),
    tips: arr(o.tips, 20).map((t) => text(t, 400)),
    weakRange: o.weakRange && measures.length ? { from: Math.round(num(weak.from, 0, measures.length - 1, 0)), to: Math.round(num(weak.to, 0, measures.length - 1, 0)) } : null,
    recording: arr(o.recording, 120_000).map((e): RecordedEvent => {
      const x = obj(e);
      return { t: num(x.t, 0, 4e7, 0), type: pick(x.type, ['on', 'off', 'pedal'] as const, 'off'), pitch: Math.round(num(x.pitch, 0, 127, 60)), velocity: Math.round(num(x.velocity, 0, 127, 64)), beat: num(x.beat, 0, 50_000, 0) };
    }),
  };
}

function readLesson(v: unknown): Lesson {
  const o = obj(v);
  const items = arr(o.items, 100).flatMap((x, i): LessonItem[] => {
    const it = obj(x);
    const songId = id(it.songId);
    if (!songId) return [];
    const r = obj(it.range);
    const from = Math.round(num(r.from, 0, 5000, 0));
    return [{
      id: id(it.id) || `i${i}`, songId, title: text(it.title) || 'Untitled', mode: pick(it.mode, MODES, 'practice'), hands: hands(it.hands),
      range: it.range ? { from, to: Math.max(from, Math.round(num(r.to, 0, 5000, from))) } : null,
      rate: num(it.rate, 0.25, 1.5, 1), goal: Math.round(num(it.goal, 0, 100, 0)), note: text(it.note, 1000),
    }];
  });
  const due = text(o.due, 10);
  return { id: id(o.id) || `ls-${Date.now().toString(36)}`, title: text(o.title) || 'Lesson', from: text(o.from, 60), message: text(o.message, 4000), due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null, made: num(o.made, 0, 4e12, Date.now()), items };
}

export function readShare(content: string): Shared {
  let o: Raw;
  try {
    o = obj(JSON.parse(content));
  } catch {
    throw new Error('This isn’t a Pianist file, or it is damaged.');
  }
  if (o.format !== FORMAT) throw new Error('This isn’t a Pianist file.');
  if (num(o.version, 0, 999, 0) > 1) throw new Error('This file was made with a newer Pianist. Update the app and try again.');
  const from = text(o.from, 60);
  const made = num(o.made, 0, 4e12, Date.now());
  const message = text(o.message, 4000);
  const songs = () => arr(o.songs, 100).map(readSong);
  switch (o.kind) {
    case 'performance':
      return { kind: 'performance', from, made, message, song: o.song ? readSong(o.song) : null, report: readReport(o.report) };
    case 'lesson': {
      const lesson = readLesson(o.lesson);
      if (!lesson.items.length) throw new Error('This lesson is empty.');
      return { kind: 'lesson', lesson, songs: songs() };
    }
    case 'homework':
      return {
        kind: 'homework', from, made, message, lesson: readLesson(o.lesson), songs: songs(),
        results: arr(o.results, 100).map((x) => {
          const r = obj(x);
          return { item: id(r.item), runs: Math.round(num(r.runs, 0, 1e5, 0)), best: maybe(r.best, 0, 100), met: r.met === true, report: r.report ? readReport(r.report) : null };
        }),
      };
    case 'feedback':
      return { kind: 'feedback', from, made, lessonId: id(o.lessonId), title: text(o.title), message, items: arr(o.items, 100).map((x) => ({ item: id(obj(x).item), text: text(obj(x).text, 2000), stars: Math.round(num(obj(x).stars, 0, 3, 0)) })) };
    default:
      throw new Error('This Pianist file holds something this version doesn’t know.');
  }
}

export const songToText = (s: Song) => JSON.stringify(packSong(s));
export function songFromText(content: string): Song {
  return readSong(JSON.parse(content));
}

/* ---------------------------------------------------------------- lessons */

/** How a task went, from the runs since the lesson arrived. */
export function itemResult(item: LessonItem, sessions: Report[], since: number): ItemResult {
  const runs = sessions.filter((r) => r.songId === item.songId && r.date >= since && r.mode === item.mode && item.hands.every((h) => r.hands.includes(h)));
  let best: { score: number; report: Report } | null = null;
  let met = item.goal === 0 && runs.length > 0;
  for (const r of runs) {
    let score: number | null = null;
    if (!item.range) score = r.completed || r.mode === 'listen' ? r.score : null;
    else {
      const bars = r.measures.filter((m) => m.index >= item.range!.from && m.index <= item.range!.to && m.expected > 0);
      if (bars.length && bars.every((m) => m.score !== null)) score = Math.round((bars.reduce((a, m) => a + m.score!, 0) / bars.length) * 100);
    }
    if (score === null) continue;
    // A slower run than asked for still shows, but doesn't tick the task off.
    if (item.goal && score >= item.goal && r.rate >= item.rate - 0.011) met = true;
    if (!best || score > best.score) best = { score, report: r };
  }
  return { item: item.id, runs: runs.length, best: best?.score ?? null, met, report: best?.report ?? null };
}

/** The songs a file must carry: everything the other person's app doesn't have by itself. */
export function songsFor(ids: string[], songs: Song[]): Song[] {
  return [...new Set(ids)].flatMap((x) => songs.filter((s) => s.id === x && s.source !== 'builtin'));
}
