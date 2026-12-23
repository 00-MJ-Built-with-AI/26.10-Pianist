import { describe, expect, it } from 'vitest';
import type { Report } from '../engine/types';
import { barBoxes, eraseAt, inkSvg, NO_INK, noteAt, strokeRuns, toBar, type BarBox, type Ink } from '../music/ink';
import { builtinSongs } from '../music/library';
import { itemResult, readShare, songsFor, writeShare, type Lesson, type LessonItem, type Shared } from './share';

const songs = builtinSongs();
const song = { ...songs[0], id: 'mine-1', source: 'recording' as const, composer: 'Me' };
const report = (o: Partial<Report> = {}): Report => ({ id: 'r1', songId: 'mine-1', songTitle: song.title, mode: 'practice', date: 1e12, durationSec: 60, rate: 1, hands: ['R', 'L'], source: 'midi', completed: true, score: 88, stars: 2, accuracy: 0.9, notesExpected: 10, notesHit: 9, notesMissed: 1, extraNotes: 0, targetBpm: 90, playedBpm: 88, tempoStability: 3, measures: song.measures.map((m) => ({ index: m.index, number: m.number, expected: 4, hit: 4, missed: 0, extra: 0, hesitations: 0, tempoRatio: 1, meanAbsDevMs: 12, score: 0.9 })), timing: [{ beat: 1, devMs: -20, measure: 0 }], tempoCurve: [], velocities: [], dynamicsRange: null, evenness: null, balance: null, chordSpreadMs: null, passes: [], tips: ['Nice'], weakRange: null, recording: [{ t: 0, type: 'on', pitch: 60, velocity: 70, beat: 0 }], ...o });
const item: LessonItem = { id: 'a', songId: 'mine-1', title: song.title, mode: 'practice', hands: ['R'], range: null, rate: 0.8, goal: 85, note: 'Curved fingers' };
const lesson: Lesson = { id: 'l1', title: 'Week 1', from: 'Ms Lee', message: 'Have fun', due: '2027-01-05', made: 5, items: [item] };

describe('shared files', () => {
  it('come back the same', () => {
    const p = readShare(writeShare({ kind: 'performance', from: 'Sara', made: 7, message: 'Listen!', song, report: report() }));
    expect(p).toMatchObject({ kind: 'performance', from: 'Sara', message: 'Listen!', report: report() });
    if (p.kind !== 'performance') return;
    expect(p.song!.notes.map((n) => [n.pitch, n.start, n.dur, n.hand, n.measure])).toEqual(song.notes.map((n) => [n.pitch, n.start, n.dur, n.hand, n.measure]));
    expect(p.song!.measures).toEqual(song.measures);
    expect(p.song!.scoreXml).toContain('<score-partwise');
    const h: Shared = { kind: 'homework', from: 'Sara', made: 9, message: '', lesson, results: [{ item: 'a', runs: 3, best: 88, met: true, report: report() }], songs: [] };
    expect(readShare(writeShare(h))).toEqual(h);
    const f: Shared = { kind: 'feedback', from: 'Ms Lee', made: 9, lessonId: 'l1', title: 'Week 1', message: 'Great', items: [{ item: 'a', text: 'Softer', stars: 3 }] };
    expect(readShare(writeShare(f))).toEqual(f);
  });
  it('refuse what isn’t a Pianist file', () => {
    for (const bad of ['', '{', '[]', '{"format":"x"}', '{"format":"pianist-share","version":9}', '{"format":"pianist-share","version":1,"kind":"lesson"}', '{"format":"pianist-share","version":1,"kind":"performance","report":{}}']) expect(() => readShare(bad), bad).toThrow();
  });
  it('survive nonsense inside', () => {
    const raw = JSON.parse(writeShare({ kind: 'performance', from: 'x', made: 1, message: '', song: { ...song, credit: { text: 'a', url: 'javascript:alert(1)' } }, report: report() }));
    raw.song.notes[0] = ['x', -5, 1e99, null, 900, 3];
    raw.song.timeSig = [0, 7];
    raw.report.measures = [{ score: 55 }, null, 'x'];
    raw.report.weakRange = { from: -4, to: 99 };
    raw.report.recording = [{ t: 'a', type: 'boom' }];
    const p = readShare(JSON.stringify(raw));
    if (p.kind !== 'performance') throw new Error();
    expect(p.song!.credit).toBeUndefined();
    expect(p.song!.timeSig).toEqual([1, 4]);
    for (const n of p.song!.notes) expect(n.pitch >= 21 && n.pitch <= 108 && n.dur <= 500).toBe(true);
    expect(p.report.measures.map((m) => m.score)).toEqual([1, null, null]);
    expect(p.report.weakRange).toEqual({ from: 0, to: 2 });
    expect(p.report.recording[0]).toMatchObject({ t: 0, type: 'off' });
  });
  it('carry only the pieces the other side lacks', () => {
    expect(songsFor(['mine-1', songs[1].id, 'mine-1'], [song, ...songs])).toEqual([song]);
  });
});

describe('lesson results', () => {
  it('tick a task off when score and tempo are reached', () => {
    expect(itemResult(item, [], 0)).toMatchObject({ runs: 0, best: null, met: false });
    expect(itemResult(item, [report({ score: 90, rate: 0.6 })], 0)).toMatchObject({ runs: 1, best: 90, met: false });
    expect(itemResult(item, [report({ score: 90, rate: 0.6 }), report({ score: 86, rate: 0.8 })], 0)).toMatchObject({ runs: 2, best: 90, met: true });
    expect(itemResult(item, [report()], 2e12).runs).toBe(0);
    expect(itemResult({ ...item, goal: 0 }, [report({ completed: false })], 0)).toMatchObject({ met: true, best: null });
  });
  it('judge only the bars that were set', () => {
    const ms = report().measures.map((m) => ({ ...m, score: m.index < 2 ? 1 : 0.2 }));
    expect(itemResult({ ...item, range: { from: 0, to: 1 } }, [report({ measures: ms, completed: false })], 0)).toMatchObject({ best: 100, met: true });
    expect(itemResult({ ...item, range: { from: 0, to: 1 } }, [report({ measures: ms.slice(1) })], 0).best).toBe(100);
    expect(itemResult({ ...item, range: { from: 0, to: 3 } }, [report({ measures: ms })], 0)).toMatchObject({ best: 60, met: false });
  });
});

describe('pencil marks', () => {
  const box = (x: number, y: number, page = 0): BarBox => ({ x, w: 100, y, h: 120, page });
  const line = [box(0, 0), box(100, 0), box(200, 0), box(300, 0)];
  const two = [box(0, 0), box(100, 0), box(0, 200), box(100, 200, 1)];
  const at = (xs: number[][], boxes: BarBox[], scale = 10) => xs.flatMap(([x, y]) => toBar(boxes, scale, x, y)!);
  it('stay on their bars when the sheet is laid out differently', () => {
    const s = { c: 'red' as const, p: at([[150, 58], [190, 58], [210, 58], [350, 58]], line) };
    expect(strokeRuns(s, line, 10).map((r) => r.points.map((p) => p.x))).toEqual([[150, 190, 210, 350]]);
    const runs = strokeRuns(s, two, 20);
    expect(runs.map((r) => [r.page, r.points.map((p) => [Math.round(p.x), Math.round(p.y)])])).toEqual([[0, [[150, 98], [190, 98]]], [0, [[10, 298]]], [1, [[150, 298]]]]);
  });
  it('can be erased, one by one', () => {
    const ink: Ink = { strokes: [{ c: 'red', p: at([[10, 50], [90, 50]], line) }, { c: 'blue', p: at([[10, 100], [90, 100]], line) }], notes: [{ c: 'red', m: 1, x: 0.1, y: 2, t: 'softly' }] };
    expect(eraseAt(ink, line, 10, 50, 52).strokes.map((s) => s.c)).toEqual(['blue']);
    expect(eraseAt(ink, line, 10, 50, 75)).toBe(ink);
    const n = noteAt(ink.notes[0], line, 10)!;
    expect(eraseAt(ink, line, 10, n.x + 20, n.y).notes).toHaveLength(0);
  });
  it('print on the right page, with safe text', () => {
    const ink: Ink = { strokes: [{ c: 'mark', p: at([[150, 260]], two) }], notes: [{ c: 'red', m: 0, x: 0, y: 0, t: '<b>&' }] };
    expect(inkSvg(ink, two, 10, 0)).toContain('&lt;b&gt;&amp;');
    expect(inkSvg(ink, two, 10, 0)).not.toContain('<path');
    expect(inkSvg(ink, two, 10, 1)).toContain('<path');
    expect(inkSvg(NO_INK, two, 10, 0)).toBe('<g></g>');
  });
  it('reads the notation library’s layout', () => {
    const pages = [{}, {}];
    const m = (x: number, y: number, p: object) => ({ PositionAndShape: { AbsolutePosition: { x, y }, Size: { width: 8 } }, ParentMusicSystem: { Parent: p } });
    expect(barBoxes([[m(1, 2, pages[1]), m(1, 12, pages[1])], []], pages, 10)).toEqual([{ x: 10, w: 80, y: 2, h: 176, page: 1 }, { x: 0, w: 0, y: 0, h: 0, page: 0 }]);
  });
});
