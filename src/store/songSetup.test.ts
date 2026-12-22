import { beforeEach, describe, expect, it, vi } from 'vitest';

const data = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => void data.set(k, v),
  removeItem: (k: string) => void data.delete(k),
});
const { describeSetup, forgetSetup, loadSetup, loadSongMode, saveSetup, saveSongMode, validLoop } = await import('./songSetup');

const setup = { hands: { R: true, L: false }, otherHand: 'app' as const, rate: 0.8, metronome: false, loopOn: true, loop: { from: 4, to: 7 }, autoSpeed: true, wait: false };

describe('song setup', () => {
  beforeEach(() => data.clear());

  it('keeps pieces and modes apart', () => {
    saveSetup('a', 'practice', true, setup);
    expect(loadSetup('a', 'practice', true)).toEqual(setup);
    expect(loadSetup('b', 'practice', true)).toBeNull();
    // Another mode starts with the hands and tempo, not with the loop.
    expect(loadSetup('a', 'learn', true)).toEqual({ hands: setup.hands, rate: 0.8 });
  });
  it('shares one setup between modes, loop included, when modes are not kept apart', () => {
    saveSetup('a', 'practice', false, setup);
    expect(loadSetup('a', 'learn', false)).toEqual(setup);
  });
  it('remembers the mode and ignores one that no longer exists', () => {
    saveSongMode('a', 'roll');
    expect(loadSongMode('a')).toBe('roll');
    expect(loadSongMode('b')).toBeNull();
    data.set('pianist.pref.songMode.b', '"gone"');
    expect(loadSongMode('b')).toBeNull();
  });
  it('forgets one piece only', () => {
    saveSetup('a', 'practice', true, setup);
    saveSetup('a', 'practice', false, setup);
    saveSongMode('a', 'practice');
    saveSetup('b', 'practice', true, setup);
    forgetSetup('a');
    expect([...data.keys()].every((k) => k.includes('.b'))).toBe(true);
    expect(loadSetup('b', 'practice', true)).toEqual(setup);
  });
  it('drops a loop that no longer fits the piece', () => {
    expect(validLoop({ from: 4, to: 7 }, 8)).toEqual({ from: 4, to: 7 });
    expect(validLoop({ from: 4, to: 8 }, 8)).toBeNull();
    expect(validLoop(undefined, 8)).toBeNull();
  });
  it('says what differs from a plain start', () => {
    const name = (i: number) => String(i + 1);
    expect(describeSetup({ ...setup, transpose: 2 }, name)).toEqual(['right hand', '80% tempo', 'bars 5–8', 'key +2']);
    expect(describeSetup({ hands: { R: true, L: true }, rate: 1, loopOn: false, loop: { from: 0, to: 3 }, metronome: false, transpose: 0 }, name)).toEqual([]);
  });
});
