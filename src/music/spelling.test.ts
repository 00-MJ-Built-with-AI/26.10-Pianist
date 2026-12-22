import { describe, expect, it } from 'vitest';
import { spellByMotion } from './spelling';

const line = (pitches: number[]) => pitches.map((pitch, i) => ({ pitch, start: i, hand: 'R' as const, spell: undefined as 'sharp' | 'flat' | undefined }));

describe('spellByMotion', () => {
  it('writes a note that rises a half step as a sharp and one that falls as a flat', () => {
    expect(spellByMotion(line([76, 75, 76]), 0)[1].spell).toBe('sharp'); // Für Elise: E D♯ E
    expect(spellByMotion(line([72, 75, 74]), 0)[1].spell).toBe('flat'); // C E♭ D
  });
  it('leaves notes of the key alone', () => {
    expect(spellByMotion(line([67, 66, 67]), 1)[1].spell).toBeUndefined();
  });
  it('keeps a spelling that is already there', () => {
    const notes = line([72, 75, 74]);
    notes[1].spell = 'sharp';
    expect(spellByMotion(notes, 0)[1].spell).toBe('sharp');
  });
});
