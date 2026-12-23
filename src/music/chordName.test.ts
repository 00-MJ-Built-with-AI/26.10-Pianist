import { describe, expect, it } from 'vitest';
import { chordName } from './chordName';

describe('chord names', () => {
  it('names triads in any position', () => {
    expect(chordName([60, 64, 67])).toBe('C');
    expect(chordName([41, 60, 65, 69])).toBe('F');
    expect(chordName([60, 64, 69])).toBe('Am');
    expect(chordName([59, 62, 65])).toBe('Bdim');
    expect(chordName([58, 62, 65], true)).toMatch(/^B(♭|b)$/);
  });
});
