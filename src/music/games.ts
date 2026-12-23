import type { Rng } from './ear';
import { isBlackKey, noteLabel } from './pitch';
import { keyName } from './transpose';

/** Timed note-reading games. */
export type GameKind = 'name' | 'find' | 'letter' | 'keysig';

export const GAMES: Record<GameKind, { name: string; how: string; levels: string[] }> = {
  name: {
    name: 'Name the note',
    how: 'A note appears on the staff. Press its letter.',
    levels: ['Treble clef, C to G', 'Treble clef, C4 to A5', 'Bass clef, F2 to C4', 'Both clefs with ledger lines', 'Both clefs with sharps and flats'],
  },
  find: {
    name: 'Find the key',
    how: 'A note appears on the staff. Play it on your piano, in the right octave.',
    levels: ['Treble clef, C to G', 'Treble clef, C4 to A5', 'Bass clef, F2 to C4', 'Both clefs with ledger lines', 'Both clefs with sharps and flats'],
  },
  letter: {
    name: 'Letter to key',
    how: 'You see a note name. Play that key anywhere on the piano.',
    levels: ['C D E F G', 'All white keys', 'Black keys too', 'All keys, sharps and flats'],
  },
  keysig: {
    name: 'Key signatures',
    how: 'You see a key signature. Choose the major key it belongs to.',
    levels: ['Up to 2 sharps or flats', 'Up to 4 sharps or flats', 'All of them', 'All of them, minor keys'],
  },
};

export interface Card {
  kind: GameKind;
  /** Notes on a staff. */
  pitch?: number;
  spell?: 'sharp' | 'flat';
  clef?: 'treble' | 'bass';
  keyFifths?: number;
  prompt: string;
  /** Buttons to choose from; empty when the piano answers. */
  options: string[];
  answer: string;
}

const pick = <T,>(rnd: Rng, xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const range = (a: number, b: number, white = true) => Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((p) => !white || !isBlackKey(p));
const MINOR = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
const pretty = (s: string) => s.replace('#', '♯').replace('b', '♭');

export function makeCard(kind: GameKind, level: number, rnd: Rng, last?: Card): Card {
  for (let i = 0; ; i++) {
    const c = draw(kind, Math.max(1, Math.min(GAMES[kind].levels.length, level)), rnd);
    // Never the same card twice in a row.
    if (!last || c.pitch !== last.pitch || c.answer !== last.answer || c.keyFifths !== last.keyFifths || i > 20) return c;
  }
}

function draw(kind: GameKind, level: number, rnd: Rng): Card {
  if (kind === 'keysig') {
    const max = [2, 4, 7, 7][level - 1];
    const f = Math.floor(rnd() * (2 * max + 1)) - max;
    const names = (x: number) => (level === 4 ? `${MINOR[x + 7]} minor` : `${pretty(keyName(x))} major`);
    const near = Array.from({ length: 2 * max + 1 }, (_, i) => i - max).filter((x) => x !== f).sort((a, b) => Math.abs(a - f) - Math.abs(b - f));
    const wrong = new Set<number>();
    while (wrong.size < 3 && wrong.size < near.length) wrong.add(near[Math.floor(rnd() * Math.min(5, near.length))]);
    return { kind, keyFifths: f, clef: 'treble', prompt: level === 4 ? 'Which minor key?' : 'Which major key?', answer: names(f), options: [f, ...wrong].sort((a, b) => a - b).map(names) };
  }
  if (kind === 'letter') {
    const flats = rnd() < 0.5;
    const p = pick(rnd, level === 1 ? [60, 62, 64, 65, 67] : level === 2 ? range(60, 71) : level === 3 ? range(60, 71, false).filter(isBlackKey).concat([60, 64, 65, 71]) : range(60, 71, false));
    const label = noteLabel(p, 'letter', flats);
    return { kind, pitch: p, prompt: label, answer: String(p % 12), options: [] };
  }
  const clef = level === 3 ? 'bass' : level >= 4 ? pick(rnd, ['treble', 'bass'] as const) : 'treble';
  const pool = level === 1 ? range(60, 67) : level === 2 ? range(60, 81) : level === 3 ? range(41, 60) : clef === 'treble' ? range(55, 88) : range(33, 65);
  let pitch = pick(rnd, pool);
  let spell: Card['spell'];
  if (level === 5 && rnd() < 0.6) {
    const black = range(pool[0], pool[pool.length - 1], false).filter(isBlackKey);
    pitch = pick(rnd, black);
    spell = rnd() < 0.5 ? 'sharp' : 'flat';
  }
  const name = noteLabel(pitch, 'letter', spell === 'flat');
  if (kind === 'find') return { kind, pitch, spell, clef, prompt: 'Play this note', answer: String(pitch), options: [] };
  // With accidentals the letter is still the question; the sign is part of the name.
  const options = level === 5 && spell ? ['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((l) => l + (spell === 'sharp' ? '♯' : '♭')) : ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  return { kind, pitch, spell, clef, prompt: 'Which note?', answer: name, options };
}

/** Is a key press the right answer? Null when this card isn't answered on the piano. */
export function keyAnswers(card: Card, pitch: number): boolean | null {
  if (card.kind === 'find') return pitch === card.pitch;
  if (card.kind === 'letter') return pitch % 12 === Number(card.answer);
  if (card.kind === 'name') return pitch % 12 === card.pitch! % 12;
  return null;
}
