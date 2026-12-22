import type { Hand } from '../music/types';
import { loadPref, savePref } from './settings';

/**
 * Memorizing: each bar has a level for how well it is known. A bar played cleanly fades one step on
 * the sheet and in the falling notes; a mistake brings it back one step.
 */
export const KNOWN = 3;
const VISIBILITY = [1, 0.5, 0.2, 0];

/** How visible a bar is at a level (1 = printed as usual, 0 = gone). */
export const visibilityOf = (level: number) => VISIBILITY[Math.max(0, Math.min(KNOWN, level))];

/** Below this visibility the piano keys to play no longer light up. */
export const LIGHTS_FROM = 0.4;

export function nextLevel(level: number, result: { clean: boolean; peeked: boolean }): number {
  if (!result.clean) return Math.max(0, level - 1);
  // A bar played with a peek stays where it is.
  return result.peeked ? level : Math.min(KNOWN, level + 1);
}

const key = (songId: string, hands: Hand[]) => `memorize.${songId}.${[...hands].sort().join('')}`;

/** Levels for every bar (hands are learned separately). */
export function loadLevels(songId: string, hands: Hand[], bars: number): number[] {
  const saved = loadPref<number[]>(key(songId, hands), []);
  return Array.from({ length: bars }, (_, i) => Math.max(0, Math.min(KNOWN, saved[i] ?? 0)));
}

export function saveLevels(songId: string, hands: Hand[], levels: number[]): void {
  savePref(key(songId, hands), levels);
}
