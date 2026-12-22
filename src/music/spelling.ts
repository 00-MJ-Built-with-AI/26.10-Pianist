import type { Hand, Note } from './types';

type Spelled = Pick<Note, 'pitch' | 'start' | 'hand' | 'spell'>;

const BLACK = new Set([1, 3, 6, 8, 10]);
/** How many of the hand's following (or preceding) onsets to look at. */
const REACH = 4;

/**
 * Guesses how black-key notes outside the key are written, from where the line goes: a note that
 * moves up a half step is a sharp (D♯ to E), one that moves down is a flat (E♭ to D). Returns copies
 * with `spell` set where it could tell; notes that already have a spelling keep it.
 */
export function spellByMotion<T extends Spelled>(notes: T[], keyFifths: number): T[] {
  const inKey = new Set(Array.from({ length: 7 }, (_, i) => (((keyFifths - 1 + i) * 7) % 12 + 12) % 12));
  const out = notes.map((n) => ({ ...n }));
  for (const hand of ['R', 'L'] as Hand[]) {
    const byStart = new Map<number, T[]>();
    for (const n of out) {
      if (n.hand !== hand) continue;
      const at = byStart.get(n.start);
      if (at) at.push(n);
      else byStart.set(n.start, [n]);
    }
    const groups = [...byStart.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g);
    const unsure: Array<[number, T]> = [];
    groups.forEach((g, i) => {
      for (const n of g) {
        const pc = n.pitch % 12;
        if (n.spell || !BLACK.has(pc) || inKey.has(pc)) continue;
        const look = (step: 1 | -1): 'sharp' | 'flat' | undefined => {
          for (let d = 1; d <= REACH; d++) {
            const other = groups[i + d * step];
            if (!other) return undefined;
            const up = other.some((o) => o.pitch === n.pitch + 1);
            const down = other.some((o) => o.pitch === n.pitch - 1);
            if (up !== down) return up ? 'sharp' : 'flat';
          }
          return undefined;
        };
        n.spell = look(1) ?? look(-1);
        if (!n.spell) unsure.push([i, n]);
      }
    });
    // Otherwise write it like the nearest same note close by.
    for (const [i, n] of unsure) {
      for (let d = 0; d <= REACH * 3 && !n.spell; d++) {
        for (const g of [groups[i - d], groups[i + d]]) {
          const like = g?.find((o) => o.spell && o.pitch % 12 === n.pitch % 12);
          if (like) {
            n.spell = like.spell;
            break;
          }
        }
      }
    }
  }
  return out;
}
