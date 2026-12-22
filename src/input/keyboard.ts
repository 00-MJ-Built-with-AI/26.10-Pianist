import { getSettings } from '../store/settings';
import { inputHub } from './hub';
import { actionFor, forControl } from './shortcuts';

// Two rows of the computer keyboard laid out like piano keys (DAW style). Z / X shift octaves.
const KEY_OFFSETS: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};

const KEY_LETTERS: Record<string, string> = { Semicolon: ';', Quote: "'" };
const PC_KEYS = Object.entries(KEY_OFFSETS).map(([code, off]) => ({ code, off, letter: KEY_LETTERS[code] ?? code.slice(3) }));

/** The computer key that plays this pitch right now (with the current octave), if any. */
export function pcKeyFor(pitch: number): string | null {
  const key = PC_KEYS.find((k) => k.off === pitch - baseOctaveC);
  return key && !isShortcut(key.code) ? key.letter : null;
}

/** A key the player made a shortcut no longer plays a note. */
const isShortcut = (code: string) => actionFor(code, getSettings().shortcuts) !== null;

/** Does this computer key play the piano (or change its octave)? */
export function isPianoKey(code: string): boolean {
  return code in KEY_OFFSETS || code === 'KeyZ' || code === 'KeyX';
}

let baseOctaveC = 60;
const down = new Map<string, number>();
const listeners = new Set<(base: number) => void>();

export function keyboardBase(): number {
  return baseOctaveC;
}

export function onKeyboardBase(l: (base: number) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function installComputerKeyboard(): () => void {
  const onDown = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || forControl(e.target, e.code) || (isPianoKey(e.code) && isShortcut(e.code))) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      baseOctaveC = Math.max(24, Math.min(96, baseOctaveC + (e.code === 'KeyZ' ? -12 : 12)));
      listeners.forEach((l) => l(baseOctaveC));
      return;
    }
    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (e.code !== 'Space') inputHub.setPedal(true, e.timeStamp);
      return;
    }
    const off = KEY_OFFSETS[e.code];
    if (off === undefined) return;
    e.preventDefault();
    const pitch = baseOctaveC + off;
    down.set(e.code, pitch);
    inputHub.noteOn({ pitch, velocity: 80, time: e.timeStamp, source: 'keyboard' });
  };
  const onUp = (e: KeyboardEvent) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      inputHub.setPedal(false, e.timeStamp);
      return;
    }
    const pitch = down.get(e.code);
    if (pitch === undefined) return;
    down.delete(e.code);
    inputHub.noteOff(pitch, e.timeStamp, 'keyboard');
  };
  const onBlur = () => {
    down.clear();
    inputHub.releaseAll('keyboard');
  };
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', onBlur);
  };
}
