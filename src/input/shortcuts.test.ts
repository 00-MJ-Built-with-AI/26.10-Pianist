import { describe, expect, it } from 'vitest';
import { actionFor, assign, forControl, keyName, keyOf, refusal, SHORTCUTS } from './shortcuts';

describe('keyboard shortcuts', () => {
  it('has defaults that do one thing each and leave the piano keys alone', () => {
    const keys = SHORTCUTS.flatMap((s) => (s.key ? [s.key] : []));
    expect(new Set(keys).size).toBe(keys.length);
    const piano = 'AWSEDFTGYHUJKOLPZX'.split('').map((c) => `Key${c}`);
    expect(keys.filter((k) => piano.includes(k))).toEqual([]);
    expect(keys.every((k) => refusal(k) === null)).toBe(true);
  });
  it('moves a key from one action to another', () => {
    const own = assign({}, 'metronome', 'Space');
    expect(actionFor('Space', own)).toBe('metronome');
    expect(keyOf('startStop', own)).toBeNull();
    expect(actionFor('KeyM', own)).toBeNull();
  });
  it('can clear a key, and stores nothing once everything is back to normal', () => {
    let own = assign({}, 'loop', null);
    expect(actionFor('KeyB', own)).toBeNull();
    own = assign(own, 'loop', 'KeyB');
    expect(own).toEqual({});
  });
  it('names keys the way they are printed', () => {
    expect(['KeyQ', 'Digit1', 'ArrowLeft', 'Numpad5', 'F2', null].map(keyName)).toEqual(['Q', '1', '←', 'Num 5', 'F2', 'Not set']);
  });
  it('refuses keys that are needed elsewhere', () => {
    expect(['Escape', 'ShiftLeft', 'Tab', 'F5'].every((k) => refusal(k))).toBe(true);
    expect(refusal('KeyQ')).toBeNull();
  });
  it('leaves typing, lists and sliders their keys, but not more than that', () => {
    const el = (tagName: string, type?: string) => ({ tagName, type }) as unknown as EventTarget;
    expect(forControl(el('INPUT', 'text'), 'KeyM')).toBe(true);
    expect(forControl(el('SELECT'), 'KeyM')).toBe(true);
    expect(forControl(el('INPUT', 'range'), 'ArrowLeft')).toBe(true);
    expect(forControl(el('INPUT', 'range'), 'Space')).toBe(false);
    expect(forControl(el('INPUT', 'checkbox'), 'Space')).toBe(true);
    expect(forControl(el('BUTTON'), 'Space')).toBe(false);
  });
});
