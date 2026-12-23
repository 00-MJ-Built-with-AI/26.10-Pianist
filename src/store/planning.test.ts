import { describe, expect, it } from 'vitest';
import type { Report } from '../engine/types';
import { arrange, difficulty, lacksLeftHand, PRESETS } from '../music/arrange';
import { ACCOMP_LABEL, type AccompStyle } from '../music/chords';
import { builtinSongs } from '../music/library';
import type { Song } from '../music/types';
import { certificates } from './certificates';
import type { Best } from './db';
import { buildJournal } from './journal';
import { playerLevel, suggestPieces, suggestTraining } from './recommend';
import { daysBetween, readiness, recitalDays, recitalItems, sections } from './recital';

const songs = builtinSongs();
const byTitle = (t: string) => songs.find((s) => s.title.includes(t))!;
const inside = (s: Song, base: Song) => {
  for (const n of s.notes) {
    expect(n.dur).toBeGreaterThan(0);
    expect(n.start).toBeGreaterThanOrEqual(0);
    expect(n.start + n.dur).toBeLessThanOrEqual(base.totalBeats + 1e-6);
  }
};
const clash = (s: Song, hand: 'R' | 'L') => {
  const ns = s.notes.filter((n) => n.hand === hand);
  return ns.some((a) => ns.some((b) => a !== b && a.start < b.start - 1e-6 && a.start + a.dur > b.start + 1e-4));
};

describe('arranging', () => {
  it('makes every piece playable and no harder, with each preset', () => {
    for (const s of songs)
      for (const p of Object.values(PRESETS)) {
        const a = arrange(s, p.a);
        inside(a, s);
        expect(a.measures.length).toBe(s.measures.length);
        expect(a.scoreXml).toContain('<score-partwise');
        if (p !== PRESETS.easy) expect(a.notes.length, `${s.title} ${p.name}`).toBeLessThanOrEqual(s.notes.length);
        expect(difficulty(a), `${s.title} ${p.name}`).toBeLessThanOrEqual(difficulty(s) + (lacksLeftHand(s) ? 1.6 : 0.05));
      }
  });
  it('keeps one note at a time in a melody', () => {
    for (const s of songs) {
      const a = arrange(s, PRESETS.tune.a);
      expect(clash(a, 'R'), s.title).toBe(false);
      expect(new Set(a.notes.map((n) => n.start)).size).toBe(a.notes.length);
      expect(a.notes.some((n) => n.hand === 'L')).toBe(false);
    }
  });
  it('keeps the tune of Ode to Joy untouched', () => {
    const s = byTitle('Ode');
    const tune = (x: Song) => x.notes.filter((n) => n.hand === 'R').map((n) => n.pitch).join();
    const top = arrange(s, PRESETS.tune.a);
    if (new Set(s.notes.filter((n) => n.hand === 'R').map((n) => n.start)).size === s.notes.filter((n) => n.hand === 'R').length) expect(tune(top)).toBe(tune(s));
  });
  it('leaves nothing faster than asked', () => {
    for (const s of songs) {
      const a = arrange(s, { right: 'melody', left: 'single', rhythm: 'quarters' });
      const starts = [...new Set(a.notes.filter((n) => n.hand === 'R').map((n) => n.start))];
      for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1], s.title).toBeGreaterThan(0.49);
    }
  });
  it('writes a left hand below the tune in every style', () => {
    const s = arrange(byTitle('Twinkle'), PRESETS.tune.a);
    expect(lacksLeftHand(s)).toBe(true);
    for (const style of Object.keys(ACCOMP_LABEL).filter((x) => x !== 'comp') as AccompStyle[]) {
      const a = arrange(s, { right: 'keep', left: style, rhythm: 'keep' });
      inside(a, s);
      const L = a.notes.filter((n) => n.hand === 'L');
      const R = a.notes.filter((n) => n.hand === 'R');
      expect(L.length, style).toBeGreaterThan(s.measures.length - 1);
      for (const l of L) for (const r of R) if (l.start < r.start + r.dur - 1e-6 && r.start < l.start + l.dur - 1e-6) expect(l.pitch, `${style} at ${l.start}`).toBeLessThan(r.pitch);
    }
  });
});

const run = (o: Partial<Report>): Report => ({ id: 'x', songId: 's', songTitle: 'S', mode: 'practice', date: Date.now(), durationSec: 60, rate: 1, hands: ['R', 'L'], source: 'midi', completed: true, score: 80, stars: 2, accuracy: 0.9, notesExpected: 100, notesHit: 90, notesMissed: 10, extraNotes: 2, targetBpm: 90, playedBpm: 90, tempoStability: null, measures: [], timing: [], tempoCurve: [], velocities: [], dynamicsRange: null, evenness: null, balance: null, chordSpreadMs: null, passes: [], tips: [], weakRange: null, recording: [], ...o });
const best = (songId: string, score: number, mode: Best['mode'] = 'practice', stars = 2): Best => ({ key: `${songId}|${mode}`, songId, mode, score, stars, accuracy: 1, date: 1 });

describe('the recital planner', () => {
  const s = byTitle('Minuet');
  const plan = (created: string, date: string) => recitalDays({ id: 'r', songId: s.id, title: s.title, created, date }, s);
  it('fills every day, in order, and covers the whole piece while learning', () => {
    for (const [a, b] of [['2026-12-24', '2027-01-20'], ['2026-12-24', '2026-12-27'], ['2026-12-24', '2026-12-25'], ['2026-10-01', '2027-02-01'], ['2026-03-20', '2026-04-05']]) {
      const days = plan(a, b);
      expect(days).toHaveLength(daysBetween(a, b));
      expect(days[0].key).toBe(a);
      expect(new Set(days.map((d) => d.key)).size).toBe(days.length);
      expect(days[days.length - 1].phase).toBe('perform');
      const order = days.map((d) => ['learn', 'join', 'polish', 'perform'].indexOf(d.phase));
      expect([...order].sort()).toEqual(order);
      const seen = new Set(days.filter((d) => d.phase === 'learn').flatMap((d) => Array.from({ length: d.preset.loop!.to - d.preset.loop!.from + 1 }, (_, i) => d.preset.loop!.from + i)));
      if (days.length > 5) expect(seen.size).toBe(s.measures.length);
    }
  });
  it('cuts a piece into sections without gaps', () => {
    for (const x of songs) {
      const p = sections(x);
      expect(p[0].from).toBe(0);
      expect(p[p.length - 1].to).toBe(x.measures.length - 1);
      p.slice(1).forEach((q, i) => expect(q.from).toBe(p[i].to + 1));
    }
  });
  it('offers today’s goal, and stops after the day', () => {
    const r = { id: 'r', songId: s.id, title: s.title, created: '2026-12-20', date: '2026-12-30' };
    expect(recitalItems([r], songs, [], new Date(2026, 11, 24))[0].detail).toContain('in 6 days');
    expect(recitalItems([r], songs, [], new Date(2026, 11, 30))[0].detail).toContain('today');
    expect(recitalItems([r], songs, [], new Date(2026, 11, 31))).toHaveLength(0);
  });
  it('measures readiness from bars and performances', () => {
    const now = new Date();
    expect(readiness(s, [], now).score).toBe(0);
    const measures = s.measures.map((m) => ({ index: m.index, number: m.number, expected: 4, hit: 4, missed: 0, extra: 0, hesitations: 0, tempoRatio: 1, meanAbsDevMs: 10, score: 1 }));
    expect(readiness(s, [run({ songId: s.id, measures })], now).score).toBe(60);
    expect(readiness(s, [run({ songId: s.id, measures, mode: 'audition', score: 95 })], now).score).toBe(98);
  });
});

describe('what to learn next', () => {
  const levels = new Map(songs.map((s) => [s.id, s.level]));
  it('knows when a player is ready to move up', () => {
    expect(playerLevel(levels, [])).toEqual({ level: 1, ready: false });
    const two = songs.filter((s) => s.level === 2).slice(0, 2);
    expect(playerLevel(levels, two.map((s) => best(s.id, 92)))).toEqual({ level: 2, ready: true });
  });
  it('suggests new pieces near the level, and leaves out mastered ones', () => {
    const two = songs.filter((s) => s.level === 2).slice(0, 2);
    const got = suggestPieces({ songs, catalog: [], bests: two.map((s) => best(s.id, 92)), sessions: [] });
    expect(got).toHaveLength(3);
    for (const g of got) {
      expect(two.some((t) => t.id === g.id)).toBe(false);
      expect(Math.abs(g.level - 3)).toBeLessThanOrEqual(1);
    }
    const near = suggestPieces({ songs, catalog: [], bests: [best(songs[3].id, 78)], sessions: [] });
    expect(near.find((x) => x.id === songs[3].id)?.why).toContain('78');
  });
  it('picks the training that answers the weakest point', () => {
    const o = { reading: null, level: 1, lessonsLeft: 'Intervals' };
    expect(suggestTraining({ ...o, sessions: [] })?.tool).toBe('theory');
    const timing = Array.from({ length: 20 }, (_, i) => ({ beat: i, devMs: i % 2 ? 120 : -120, measure: 0 }));
    expect(suggestTraining({ ...o, sessions: [1, 2, 3].map(() => run({ timing })) })?.tool).toBe('rhythm');
    expect(suggestTraining({ ...o, sessions: [1, 2, 3].map(() => run({ notesMissed: 40 })) })?.tool).toBe('games');
  });
});

describe('the journal and certificates', () => {
  it('collects each day, with new bests', () => {
    const d = (n: number) => new Date(2026, 11, n, 18).getTime();
    const j = buildJournal([run({ date: d(20), score: 70 }), run({ date: d(21), score: 85 }), run({ date: d(21), score: 88, mode: 'practice' })], [{ date: '2026-12-21', seconds: 900, sessions: 2 }], [{ date: '2026-12-22', text: 'Tired' }]);
    expect(j.map((x) => x.date)).toEqual(['2026-12-22', '2026-12-21', '2026-12-20']);
    expect(j[1]).toMatchObject({ seconds: 900, bests: [{ title: 'S (Practice)', from: 70, to: 88 }], played: [{ best: 88 }] });
    expect(j[0].note?.text).toBe('Tired');
  });
  it('awards exams passed, three stars once per piece, and streaks', () => {
    const days = Array.from({ length: 16 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, seconds: 600, sessions: 1 }));
    const id = songs[0].id;
    const c = certificates({ exams: [{ date: 5, total: 80, grade: 'Merit' }, { date: 6, total: 40, grade: 'Not yet' }], bests: [best(id, 97, 'learn', 3), best(id, 95, 'audition', 3), best(songs[1].id, 80)], songs, days });
    expect(c.map((x) => x.kind).sort()).toEqual(['exam', 'stars', 'streak']);
    expect(c.find((x) => x.kind === 'stars')!.text).toContain('a full performance');
    expect(c.find((x) => x.kind === 'streak')!.id).toBe('streak-14');
  });
});
