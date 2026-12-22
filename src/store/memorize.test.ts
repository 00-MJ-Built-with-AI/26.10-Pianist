import { describe, expect, it } from 'vitest';
import { KNOWN, nextLevel, visibilityOf } from './memorize';

const clean = { clean: true, peeked: false };

describe('memorize', () => {
  it('fades a bar a step per clean pass until it is gone', () => {
    let level = 0;
    const seen = [visibilityOf(level)];
    for (let i = 0; i < 5; i++) seen.push(visibilityOf((level = nextLevel(level, clean))));
    expect(level).toBe(KNOWN);
    expect(seen).toEqual([1, 0.5, 0.2, 0, 0, 0]);
  });
  it('brings a bar back a step after a mistake, peek or not', () => {
    expect(nextLevel(3, { clean: false, peeked: false })).toBe(2);
    expect(nextLevel(0, { clean: false, peeked: true })).toBe(0);
  });
  it('does not fade a bar that was peeked at', () => {
    expect(nextLevel(1, { clean: true, peeked: true })).toBe(1);
  });
});
