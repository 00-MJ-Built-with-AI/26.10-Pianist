import { describe, expect, it } from 'vitest';
import { PedalTracker, summarise, type PedalStyle } from './pedal';

const CHORDS = [[60, 64, 67], [60, 65, 69], [59, 62, 67]];

/** Plays chords every 1000 ms. `at(i)`: when the pedal lifts and presses, and when the keys are let go, all relative to the chord. */
function play(style: PedalStyle, at: (i: number) => { lift?: number; press?: number; release: number }) {
  const tr = new PedalTracker(style, CHORDS, false, 0);
  const ev: Array<[number, () => void]> = [];
  CHORDS.forEach((c, i) => {
    const t = 1000 + i * 1000;
    const a = at(i);
    c.forEach((p, k) => ev.push([t + k * 8, () => tr.noteOn(p, t + k * 8)]));
    c.forEach((p) => ev.push([t + a.release, () => tr.noteOff(p, t + a.release)]));
    if (a.lift !== undefined) ev.push([t + a.lift, () => tr.setPedal(false, t + a.lift!)]);
    if (a.press !== undefined) ev.push([t + a.press, () => tr.setPedal(true, t + a.press!)]);
  });
  ev.sort((a, b) => a[0] - b[0]).forEach(([t, f]) => {
    f();
    tr.update(t);
  });
  tr.update(20_000);
  return tr.verdicts.map((v) => [v?.quality, v?.fault]);
}
const good = ['good', null];

describe('legato pedalling', () => {
  it('accepts a clean change', () => {
    expect(play('legato', (i) => ({ lift: i ? 60 : undefined, press: 260, release: 700 }))).toEqual([good, good, good]);
  });
  it('accepts fingers that hold on until the next chord', () => {
    expect(play('legato', (i) => ({ lift: i ? 20 : undefined, press: 200, release: 960 }))).toEqual([good, good, good]);
  });
  it('hears blur when the pedal stays down or lifts late', () => {
    expect(play('legato', (i) => ({ press: i ? undefined : 200, release: 700 })).slice(1)).toEqual([['bad', 'notLifted'], ['bad', 'notLifted']]);
    expect(play('legato', (i) => ({ lift: i ? 400 : undefined, press: 480, release: 700 }))[1]).toEqual(['bad', 'liftLate']);
    expect(play('legato', (i) => ({ lift: i ? 260 : undefined, press: 400, release: 700 }))[1]).toEqual(['ok', 'liftLate']);
  });
  it('hears a gap when the pedal lifts too soon or the keys are let go too soon', () => {
    expect(play('legato', (i) => ({ lift: i ? -250 : undefined, press: 200, release: 700 }))[1]).toEqual(['bad', 'gapBefore']);
    expect(play('legato', (i) => ({ lift: i ? 50 : undefined, press: 450, release: 300 }))[1]).toEqual(['bad', 'gapAfter']);
  });
  it('does not blame a clean change for the late one before it', () => {
    for (const late of [380, 420, 480, 560]) {
      expect(play('legato', (i) => ({ lift: i === 1 ? late : i ? 60 : undefined, press: i === 1 ? late + 100 : 260, release: 750 })).slice(1)).toEqual([expect.arrayContaining(['bad']), good]);
    }
  });
  it('is not fooled when fingers bridge an early lift', () => {
    expect(play('legato', (i) => ({ lift: i ? -100 : undefined, press: 200, release: 1005 }))[1]).toEqual(good);
  });
  it('notices no pedal, a twitch, and a pedal that never comes back', () => {
    expect(play('legato', () => ({ release: 700 }))).toEqual([['bad', 'none'], ['bad', 'none'], ['bad', 'none']]);
    expect(play('legato', (i) => ({ lift: i ? 100 : undefined, press: 130, release: 700 }))[1]).toEqual(['ok', 'tooShort']);
    expect(play('legato', (i) => ({ lift: i === 1 ? 50 : undefined, press: i ? undefined : 200, release: 700 }))[1]).toEqual(['bad', 'notPressed']);
  });
});

describe('direct pedalling', () => {
  it('wants hand and foot together, down and up', () => {
    expect(play('direct', () => ({ press: 20, lift: 620, release: 600 }))).toEqual([good, good, good]);
    expect(play('direct', () => ({ press: -30, lift: 580, release: 600 }))).toEqual([good, good, good]);
    expect(play('direct', () => ({ press: 300, lift: 620, release: 600 }))[0]).toEqual(['bad', 'pressLate']);
    expect(play('direct', () => ({ press: 10, lift: 250, release: 700 }))[0]).toEqual(['bad', 'upEarly']);
    expect(play('direct', (i) => ({ press: i ? undefined : 10, release: 600 }))[1]).toEqual(['bad', 'notLifted']);
  });
});

describe('pedal summary', () => {
  it('scores the run and names the most common problem', () => {
    const tr = new PedalTracker('legato', CHORDS, false, 0);
    expect(tr.noteOn(61, 900)).toBe(false);
    expect(summarise(tr.verdicts)).toMatchObject({ score: 0, clean: 0, total: 3 });
    const v = (quality: 'good' | 'ok' | 'bad', fault: 'liftLate' | null, lift: number) => ({ quality, fault, text: '', lift, press: 300 });
    expect(summarise([v('good', null, 50), v('ok', 'liftLate', 250), v('bad', 'liftLate', 400)])).toMatchObject({ score: 53, clean: 1, lift: 250, tip: expect.stringMatching(/see-saw/) });
  });
});
