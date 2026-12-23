/** The graded sight-reading test: each piece is a little harder or easier than the last, depending on how it went. */

export const READING_LEVELS = 8;
export const TEST_PIECES = 5;

/** What a reading level means: which kind of piece, and how fast. */
export function specOf(level: number): { piece: number; rate: number } {
  const l = Math.max(1, Math.min(READING_LEVELS, Math.round(level)));
  return { piece: Math.ceil(l / 2), rate: l % 2 ? 0.75 : 1 };
}

export interface SightItem {
  level: number;
  score: number;
}

export function nextLevel(items: SightItem[], start: number): number {
  let l = start;
  for (const it of items) l = it.level + (it.score >= 92 ? 2 : it.score >= 75 ? 1 : it.score >= 55 ? 0 : -1);
  return Math.max(1, Math.min(READING_LEVELS, l));
}

/** The level read reliably: the average of the pieces' levels, moved by how well each went. One decimal. */
export function readingLevel(items: SightItem[]): number {
  if (!items.length) return 0;
  const est = items.map((it) => it.level + (it.score - 75) / 25);
  // Later pieces are closer to the right level, so they count more.
  const w = items.map((_, i) => i + 1);
  const x = est.reduce((a, e, i) => a + Math.max(0, Math.min(READING_LEVELS, e)) * w[i], 0) / w.reduce((a, b) => a + b, 0);
  return Math.round(x * 10) / 10;
}

export function describeLevel(x: number): string {
  if (x < 1) return 'Just starting: single notes with one hand';
  if (x < 2.5) return 'Easy tunes in one hand';
  if (x < 4.5) return 'Simple pieces with both hands';
  if (x < 6.5) return 'Dotted rhythms, new keys and a moving left hand';
  return 'Broken chords and wide ranges at full speed';
}
