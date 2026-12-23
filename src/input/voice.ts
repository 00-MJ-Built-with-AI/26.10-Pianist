import { useEffect, useRef, useState } from 'react';
import type { ShortcutAction } from './shortcuts';

/** Spoken commands for the practice screen, using the browser's own speech recognition. */
export type VoiceCommand = { do: 'start' | 'stop' } | { do: 'action'; action: ShortcutAction } | { do: 'bar'; bar: number } | { do: 'tempo'; percent: number };

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** "24", "twenty four" or "a hundred and ten" as a number. */
export function spokenNumber(text: string): number | null {
  const digits = text.match(/\d+/);
  if (digits) return Number(digits[0]);
  let n: number | null = null;
  for (const w of text.toLowerCase().split(/[\s-]+/)) {
    const one = ONES.indexOf(w);
    const ten = TENS.indexOf(w);
    if (one >= 0) n = (n ?? 0) + one;
    else if (ten >= 2) n = (n ?? 0) + ten * 10;
    else if (w === 'hundred') n = (n || 1) * 100;
  }
  return n;
}

const WORDS: Array<[RegExp, VoiceCommand]> = [
  [/\b(stop|pause|wait a (second|minute|moment))\b/, { do: 'stop' }],
  [/\b(again|repeat|restart|start over|from the (top|beginning|start)|once more)\b/, { do: 'action', action: 'restart' }],
  [/\b(slower|slow down|too fast)\b/, { do: 'action', action: 'slower' }],
  [/\b(faster|speed up|too slow)\b/, { do: 'action', action: 'faster' }],
  [/\b(previous|go back|back|last) ?(bar|measure)?\b/, { do: 'action', action: 'prevBar' }],
  [/\bnext\b/, { do: 'action', action: 'nextBar' }],
  [/\bskip\b/, { do: 'action', action: 'skip' }],
  [/\bleft hand\b|^left$/, { do: 'action', action: 'left' }],
  [/\bright hand\b|^right$/, { do: 'action', action: 'right' }],
  [/\bboth( hands)?\b|\bhands together\b/, { do: 'action', action: 'both' }],
  [/\bloop\b/, { do: 'action', action: 'loop' }],
  [/\bmetronome\b/, { do: 'action', action: 'metronome' }],
  [/\b(start|play|go|begin|ready)\b/, { do: 'start' }],
];

export function parseVoice(said: string): VoiceCommand | null {
  const text = said.toLowerCase().trim();
  // Long sentences are talk, not commands.
  if (!text || text.split(/\s+/).length > 7) return null;
  const bar = text.match(/\b(?:bar|measure|bars)\s+(?:number\s+)?(.+)$/);
  if (bar) {
    const n = spokenNumber(bar[1]);
    if (n !== null) return { do: 'bar', bar: n };
  }
  if (/\b(tempo|speed|percent)\b|%/.test(text)) {
    const n = spokenNumber(text);
    if (n !== null && n >= 20 && n <= 200) return { do: 'tempo', percent: n };
  }
  return WORDS.find(([re]) => re.test(text))?.[1] ?? null;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

const maker = () => {
  const w = globalThis as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const voiceSupported = () => !!maker();

const PROBLEM: Record<string, string> = {
  'not-allowed': 'The microphone is blocked for this site',
  'service-not-allowed': 'Speech recognition is switched off in this browser',
  'audio-capture': 'No microphone found',
  network: 'Voice commands need the internet',
};

/** Listens while `on`; `heard` is the last thing understood, or what went wrong. */
export function useVoice(on: boolean, onCommand: (c: VoiceCommand) => void): { listening: boolean; heard: string; problem: string } {
  const [state, setState] = useState({ listening: false, heard: '', problem: '' });
  const ref = useRef(onCommand);
  ref.current = onCommand;
  useEffect(() => {
    const Maker = maker();
    if (!on || !Maker) return;
    let alive = true;
    let timer = 0;
    let failed = false;
    const rec = new Maker();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    let done = -1; // results already acted on
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (i <= done) continue;
        const said = e.results[i][0].transcript;
        const c = parseVoice(said);
        // "Stop" shouldn't wait for the end of the sentence; anything else could still grow ("start" … "bar five").
        if (!e.results[i].isFinal && c?.do !== 'stop') continue;
        done = i;
        setState({ listening: true, heard: c ? said.trim() : '', problem: '' });
        if (c) ref.current(c);
      }
    };
    rec.onerror = (e) => {
      if (!PROBLEM[e.error]) return; // silence, or stopped on purpose
      failed = true;
      if (alive) setState({ listening: false, heard: '', problem: PROBLEM[e.error] });
    };
    const start = () => {
      done = -1;
      try {
        rec.start();
        setState((s) => ({ ...s, listening: true, problem: '' }));
      } catch {
        // already running
      }
    };
    // The browser ends the session after a silence: carry on.
    rec.onend = () => {
      if (alive && !failed) timer = window.setTimeout(start, 250);
    };
    start();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      rec.onend = null;
      rec.abort();
      setState({ listening: false, heard: '', problem: '' });
    };
  }, [on]);
  return state;
}
