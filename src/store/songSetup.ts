import type { ModeKind } from '../engine/types';
import type { Hand } from '../music/types';
import { loadPref, removePref, savePref } from './settings';

/*
 * How each piece was last practised: mode, tempo, hands, loop, key and so on. With "Each mode
 * remembers its own setup" on there is one setup per mode; otherwise the modes share one.
 */

export type OtherHand = 'app' | 'mute' | 'hide';

export interface SongSetup {
  hands: Record<Hand, boolean>;
  otherHand: OtherHand;
  rate: number;
  metronome: boolean;
  loopOn: boolean;
  loop: { from: number; to: number };
  autoSpeed: boolean;
  /** Wait for me / Keep going (missing in setups saved before it was remembered per piece). */
  wait?: boolean;
}

const ALL_MODES: ModeKind[] = ['learn', 'practice', 'audition', 'roll', 'listen'];
const keyFor = (id: string, mode: ModeKind, perMode: boolean) => `setup.${id}.${perMode ? mode : 'all'}`;

export function validLoop(l: { from: number; to: number } | undefined | null, bars: number): { from: number; to: number } | null {
  return l && l.from >= 0 && l.to < bars && l.from <= l.to ? l : null;
}

/** The saved setup, if any. A piece last practised before setups existed still has its hands and tempo. */
export function loadSetup(id: string, mode: ModeKind, perMode: boolean): Partial<SongSetup> | null {
  const saved = loadPref<SongSetup | null>(keyFor(id, mode, perMode), null);
  if (saved) return saved;
  const hands = loadPref<SongSetup['hands'] | null>(`hands.${id}`, null);
  const rate = loadPref<number | null>(`rate.${id}`, null);
  if (!hands && rate === null) return null;
  return { ...(hands && { hands }), ...(rate !== null && { rate }) };
}

export function saveSetup(id: string, mode: ModeKind, perMode: boolean, setup: SongSetup): void {
  savePref(keyFor(id, mode, perMode), setup);
  // What a mode that hasn't been used for this piece yet starts with.
  savePref(`hands.${id}`, setup.hands);
  savePref(`rate.${id}`, setup.rate);
}

/** The mode this piece was last practised in. */
export function loadSongMode(id: string): ModeKind | null {
  const m = loadPref<ModeKind | null>(`songMode.${id}`, null);
  return m && ALL_MODES.includes(m) ? m : null;
}

export function saveSongMode(id: string, mode: ModeKind): void {
  savePref(`songMode.${id}`, mode);
}

/** Forgets everything about how this piece was practised (not its progress). */
export function forgetSetup(id: string): void {
  for (const m of ALL_MODES) removePref(keyFor(id, m, true));
  removePref(keyFor(id, 'learn', false));
  for (const k of ['hands', 'rate', 'transpose', 'songMode']) removePref(`${k}.${id}`);
}

/** What differs from a plain start, in words: ["Right hand", "80%", "bars 5–8"]. */
export function describeSetup(
  s: Pick<SongSetup, 'hands' | 'rate' | 'loopOn' | 'loop' | 'metronome'> & { transpose: number },
  barName: (index: number) => string,
): string[] {
  const out: string[] = [];
  if (!s.hands.L || !s.hands.R) out.push(s.hands.R ? 'right hand' : 'left hand');
  if (Math.abs(s.rate - 1) > 1e-6) out.push(`${Math.round(s.rate * 100)}% tempo`);
  if (s.loopOn) out.push(s.loop.from === s.loop.to ? `bar ${barName(s.loop.from)}` : `bars ${barName(s.loop.from)}–${barName(s.loop.to)}`);
  if (s.transpose) out.push(`key ${s.transpose > 0 ? '+' : '−'}${Math.abs(s.transpose)}`);
  if (s.metronome) out.push('metronome');
  return out;
}
