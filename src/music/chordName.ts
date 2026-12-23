import { noteLabel } from './pitch';

const SHAPES: Array<[string, number[]]> = [
  ['', [0, 4, 7]],
  ['m', [0, 3, 7]],
  ['dim', [0, 3, 6]],
  ['aug', [0, 4, 8]],
];

/** The name of a triad in any position, such as "F" or "Am"; its lowest note's name when it isn't one. */
export function chordName(pitches: number[], flats = false): string {
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  const low = Math.min(...pitches);
  // Try the lowest note as the root first.
  for (const root of [low % 12, ...pcs]) {
    const shape = SHAPES.find(([, tones]) => tones.length === pcs.length && tones.every((t) => pcs.includes((root + t) % 12)));
    if (shape) return noteLabel(60 + root, 'letter', flats) + shape[0];
  }
  return noteLabel(low, 'letter', flats);
}
