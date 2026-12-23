import { describe, expect, it } from 'vitest';
import { extensionOf, toRemove } from './takes';

const t = (id: string, date: number, size: number, keep = false) => ({ id, date, size, keep });

describe('making room for recordings', () => {
  it('removes nothing while there is space', () => expect(toRemove([t('a', 1, 40), t('b', 2, 40)], 100)).toEqual([]));
  it('removes the oldest first, and only as many as needed', () => {
    expect(toRemove([t('c', 3, 40), t('a', 1, 40), t('b', 2, 40)], 100)).toEqual(['a']);
    expect(toRemove([t('c', 3, 40), t('a', 1, 40), t('b', 2, 40)], 50)).toEqual(['a', 'b']);
  });
  it('never removes what is marked to keep, or the one being saved', () => {
    expect(toRemove([t('a', 1, 40, true), t('b', 2, 40), t('c', 3, 40)], 50, 'c')).toEqual(['b']);
  });
  it('names files by their format', () => expect([extensionOf('audio/webm;codecs=opus'), extensionOf('audio/mp4')]).toEqual(['webm', 'm4a']));
});
