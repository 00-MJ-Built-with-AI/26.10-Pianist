/** Computer-keyboard shortcuts of the practice screen. Keys are identified by position (KeyboardEvent.code). */

export type ShortcutAction =
  | 'startStop' | 'restart' | 'prevBar' | 'nextBar' | 'skip' | 'slower' | 'faster'
  | 'left' | 'both' | 'right' | 'loop' | 'metronome' | 'wait' | 'memorize' | 'score' | 'keyDown' | 'keyUp'
  | 'learn' | 'practice' | 'audition' | 'roll' | 'listen';

/** The player's own choices; null = no key, missing = the default. */
export type Shortcuts = Partial<Record<ShortcutAction, string | null>>;

export const SHORTCUTS: Array<{ action: ShortcutAction; label: string; group: string; key: string | null }> = [
  { action: 'startStop', label: 'Start / stop', group: 'Playing', key: 'Space' },
  { action: 'restart', label: 'Start again', group: 'Playing', key: 'KeyR' },
  { action: 'prevBar', label: 'Previous bar', group: 'Playing', key: 'ArrowLeft' },
  { action: 'nextBar', label: 'Next bar', group: 'Playing', key: 'ArrowRight' },
  { action: 'skip', label: 'Skip the note I’m stuck on', group: 'Playing', key: 'Enter' },
  { action: 'slower', label: 'Slower (5%)', group: 'Tempo & hands', key: 'ArrowDown' },
  { action: 'faster', label: 'Faster (5%)', group: 'Tempo & hands', key: 'ArrowUp' },
  { action: 'left', label: 'Left hand', group: 'Tempo & hands', key: 'Digit1' },
  { action: 'both', label: 'Both hands', group: 'Tempo & hands', key: 'Digit2' },
  { action: 'right', label: 'Right hand', group: 'Tempo & hands', key: 'Digit3' },
  { action: 'loop', label: 'Loop on / off', group: 'Tools', key: 'KeyB' },
  { action: 'metronome', label: 'Metronome on / off', group: 'Tools', key: 'KeyM' },
  { action: 'score', label: 'Show / hide the sheet music', group: 'Tools', key: 'KeyV' },
  { action: 'wait', label: 'Wait for me / Keep going', group: 'Tools', key: null },
  { action: 'memorize', label: 'Memorize on / off', group: 'Tools', key: null },
  { action: 'keyDown', label: 'Transpose down', group: 'Tools', key: null },
  { action: 'keyUp', label: 'Transpose up', group: 'Tools', key: null },
  { action: 'learn', label: 'Learn', group: 'Modes', key: null },
  { action: 'practice', label: 'Practice', group: 'Modes', key: null },
  { action: 'audition', label: 'Audition', group: 'Modes', key: null },
  { action: 'roll', label: 'Piano Roll', group: 'Modes', key: null },
  { action: 'listen', label: 'Listen', group: 'Modes', key: null },
];

const DEFAULT_KEY = new Map(SHORTCUTS.map((s) => [s.action, s.key]));

export function keyOf(action: ShortcutAction, own: Shortcuts): string | null {
  const k = own[action];
  return k === undefined ? (DEFAULT_KEY.get(action) ?? null) : k;
}

export function actionFor(code: string, own: Shortcuts): ShortcutAction | null {
  return SHORTCUTS.find((s) => keyOf(s.action, own) === code)?.action ?? null;
}

/** Gives an action a key. A key does one thing, so whatever had it before loses it. */
export function assign(own: Shortcuts, action: ShortcutAction, code: string | null): Shortcuts {
  const next: Shortcuts = { ...own };
  if (code) for (const s of SHORTCUTS) if (s.action !== action && keyOf(s.action, own) === code) next[s.action] = null;
  next[action] = code;
  // Choices equal to the default needn't be stored.
  for (const s of SHORTCUTS) if (next[s.action] === s.key) delete next[s.action];
  return next;
}

const NAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backspace: 'Backspace', Delete: 'Delete',
  Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', IntlBackslash: '\\ (left)',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
};

/** What's printed on the key. */
export function keyName(code: string | null): string {
  if (!code) return 'Not set';
  return NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}

/** Why a key can't be a shortcut, or null when it can. */
export function refusal(code: string): string | null {
  if (!code) return 'That key can’t be recognised. Try another one.';
  if (code === 'Escape') return 'Escape always stops, or closes the report.';
  if (/^(Shift|Control|Alt|Meta)/.test(code)) return 'Shift, Ctrl, Alt and the Windows key can’t be used on their own.';
  if (['Tab', 'CapsLock', 'NumLock', 'ScrollLock', 'ContextMenu', 'PrintScreen', 'Pause', 'F5', 'F6', 'F11', 'F12'].includes(code)) return 'The browser or Windows needs that key. Try another one.';
  return null;
}

/** True when the key press belongs to the control in focus: typing text, choosing from a list, moving a slider. */
export function forControl(target: EventTarget | null, code: string): boolean {
  const el = target as (HTMLElement & { type?: string }) | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  if (el.type === 'range') return /^(Arrow|Page|Home|End)/.test(code);
  if (el.type === 'checkbox' || el.type === 'radio') return code === 'Space';
  return true;
}
