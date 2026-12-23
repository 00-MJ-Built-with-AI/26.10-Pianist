/**
 * Sustain-pedal training. The player goes through a row of chords; the tracker collects when keys and
 * pedal moved, and every change is judged. All times are performance.now() milliseconds.
 *
 *   legato: strike the new chord, lift the pedal right after it, press it again while the keys are still held
 *   direct: pedal down with the chord, up with the hands
 */

export type PedalStyle = 'legato' | 'direct';
export type Quality = 'good' | 'ok' | 'bad';

export interface ChordTimes {
  t: number; // the first key of the chord
  released: number | null; // the last key let go; null while any is still down
}

export interface PedalMove {
  t: number;
  down: boolean;
}

export type Fault = 'none' | 'notLifted' | 'liftLate' | 'gapBefore' | 'tooShort' | 'notPressed' | 'gapAfter' | 'pressEarly' | 'pressLate' | 'upEarly' | 'upLate';

export interface Verdict {
  quality: Quality;
  fault: Fault | null;
  text: string;
  /** Milliseconds after the chord, for the summary. */
  lift: number | null;
  press: number | null;
}

/* What counts as clean. Hands and feet are never exact, so there is a wider "nearly" zone too. */
const LIFT_GOOD = 200;
const LIFT_OK = 320;
const GAP_OK = 60; // a break this short isn't heard
const CLEAR_MIN = 60; // the dampers need this long to stop the strings
const DIRECT_GOOD = 100;
const DIRECT_OK = 190;
const UP_GOOD = 160;
const UP_OK = 300;
/** After this long the last chord is judged with what there is. */
const PATIENCE = 2600;

const ms = (x: number) => `${Math.round(x)} ms`;

/** Was the pedal down just before a moment? */
export function downAt(pedal: PedalMove[], t: number, start = false): boolean {
  let down = start;
  for (const p of pedal) {
    if (p.t >= t) break;
    down = p.down;
  }
  return down;
}

/** Judges chord i, or returns null while it can't be decided yet. `over` means no more is coming for it. */
export function judge(style: PedalStyle, chords: ChordTimes[], i: number, pedal: PedalMove[], now: number): Verdict | null {
  const chord = chords[i];
  if (!chord) return null;
  const next = chords[i + 1];
  const over = !!next || now - chord.t > PATIENCE;
  return style === 'legato' ? judgeLegato(chords, i, pedal, over) : judgeDirect(chords, i, pedal, over);
}

function judgeLegato(chords: ChordTimes[], i: number, pedal: PedalMove[], over: boolean): Verdict | null {
  const { t, released } = chords[i];
  const prev = chords[i - 1];
  const end = chords[i + 1]?.t ?? Infinity;
  // A lift can belong to this chord from halfway through the one before.
  const from = prev ? t - Math.min(1000, (t - prev.t) / 2) : -Infinity;
  const to = Number.isFinite(end) ? t + (end - t) / 2 : Infinity;
  // Down as the chord is struck: the lift is still to come. Up: it was the last one before the chord.
  // (A late change of the chord before can fall in this window too, and must not count here.)
  const wasDown = downAt(pedal, t);
  const lift = !prev ? undefined : wasDown ? pedal.find((p) => !p.down && p.t >= t && p.t < to) : pedal.filter((p) => !p.down && p.t >= from && p.t < t).at(-1);
  const press = pedal.find((p) => p.down && p.t >= (lift ? lift.t : prev ? t : -Infinity) && p.t < end);
  const verdict = (quality: Quality, fault: Fault | null, text: string): Verdict => ({
    quality,
    fault,
    text,
    lift: lift ? lift.t - t : null,
    press: press ? press.t - t : null,
  });

  // The first chord only has to be caught.
  if (!prev) {
    if (press) {
      const gap = released === null ? 0 : press.t - released;
      if (gap > GAP_OK) return verdict('bad', 'gapAfter', `You let go ${ms(gap)} before the pedal was down. Keep the keys until the pedal has the sound.`);
      return verdict('good', null, 'Caught: the pedal has the sound.');
    }
    return over ? verdict('bad', 'none', 'No pedal. Press it while you hold the chord.') : null;
  }

  if (!lift) {
    if (wasDown) return over ? verdict('bad', 'notLifted', 'The pedal stayed down, so the two chords blur together.') : null;
    if (press) {
      const gap = released === null ? 0 : press.t - released;
      if (gap > GAP_OK) return verdict('bad', 'gapAfter', `You let go ${ms(gap)} before the pedal was down.`);
      return verdict('ok', null, 'The pedal has this chord, but it was up during the one before.');
    }
    return over ? verdict('bad', 'none', 'No pedal on this chord.') : null;
  }
  if (!press) return over ? verdict('bad', 'notPressed', 'You lifted the pedal but didn’t press it again.') : null;

  // The old chord stops when both the pedal and the fingers have let go of it.
  const oldEnds = Math.max(lift.t, prev.released ?? t);
  const before = t - oldEnds;
  const late = lift.t - t;
  const after = released === null ? 0 : press.t - released;
  const clear = press.t - Math.max(lift.t, t);
  if (after > GAP_OK) return verdict('bad', 'gapAfter', `The chord broke off: you let go ${ms(after)} before the pedal was down again.`);
  if (before > GAP_OK) return verdict(before > 180 ? 'bad' : 'ok', 'gapBefore', `A gap of ${ms(before)}: you lifted before the new chord. Wait for the chord, then lift.`);
  if (late > LIFT_GOOD) return verdict(late > LIFT_OK ? 'bad' : 'ok', 'liftLate', `Lifted ${ms(late)} after the chord, so the chords mixed. Lift as the keys go down.`);
  if (clear < CLEAR_MIN) return verdict('ok', 'tooShort', `The pedal was only up for ${ms(Math.max(0, clear))}. Let it come up fully so the old chord stops.`);
  return verdict('good', null, 'Clean change.');
}

function judgeDirect(chords: ChordTimes[], i: number, pedal: PedalMove[], over: boolean): Verdict | null {
  const { t, released } = chords[i];
  const prev = chords[i - 1];
  const end = chords[i + 1]?.t ?? Infinity;
  const from = prev ? t - Math.min(400, (t - prev.t) / 2) : t - 400;
  const press = pedal.find((p) => p.down && p.t >= from && p.t < end);
  const lift = press && pedal.find((p) => !p.down && p.t > press.t && p.t < end);
  const verdict = (quality: Quality, fault: Fault | null, text: string): Verdict => ({
    quality,
    fault,
    text,
    lift: lift ? lift.t - (released ?? lift.t) : null,
    press: press ? press.t - t : null,
  });
  if (!press) {
    if (!over) return null;
    return downAt(pedal, from) ? verdict('bad', 'notLifted', 'The pedal stayed down from the chord before. Lift it with your hands.') : verdict('bad', 'none', 'No pedal on this chord.');
  }
  const off = press.t - t;
  if (Math.abs(off) > DIRECT_OK) {
    return verdict('bad', off < 0 ? 'pressEarly' : 'pressLate', `Pedal ${ms(Math.abs(off))} ${off < 0 ? 'before' : 'after'} the chord. Hand and foot go down together.`);
  }
  if (!over && (!lift || released === null)) return null;
  if (!lift) return verdict('bad', 'upLate', 'The pedal stayed down. Lift it together with your hands.');
  const up = released === null ? 0 : lift.t - released;
  if (Math.abs(up) > UP_GOOD) {
    return verdict(Math.abs(up) > UP_OK ? 'bad' : 'ok', up < 0 ? 'upEarly' : 'upLate', `Pedal up ${ms(Math.abs(up))} ${up < 0 ? 'before' : 'after'} your hands. Lift them together.`);
  }
  if (Math.abs(off) > DIRECT_GOOD) return verdict('ok', off < 0 ? 'pressEarly' : 'pressLate', `Nearly: the pedal was ${ms(Math.abs(off))} ${off < 0 ? 'early' : 'late'}.`);
  return verdict('good', null, 'Together, down and up.');
}

/** Follows a row of chords as they are played. Other keys are ignored. */
export class PedalTracker {
  readonly chords: Array<ChordTimes & { down: Set<number> }> = [];
  readonly pedal: PedalMove[] = [];
  readonly verdicts: Array<Verdict | null>;
  private struck = new Set<number>();
  private first: number | null = null;

  constructor(
    readonly style: PedalStyle,
    readonly target: number[][],
    pedalDown: boolean,
    start: number,
  ) {
    this.verdicts = target.map(() => null);
    if (pedalDown) this.pedal.push({ t: start, down: true });
  }

  /** The chord to play now. */
  get index(): number {
    return this.chords.length;
  }

  /** Keys of the current chord that were already struck. */
  get have(): ReadonlySet<number> {
    return this.struck;
  }

  get done(): boolean {
    return this.verdicts.every((v) => v !== null);
  }

  noteOn(pitch: number, t: number): boolean {
    const want = this.target[this.index];
    if (!want?.includes(pitch)) return false;
    // A chord whose first key was struck long ago was a false start.
    if (this.first === null || t - this.first > 1500) {
      this.struck.clear();
      this.first = t;
    }
    this.struck.add(pitch);
    if (want.every((p) => this.struck.has(p))) {
      this.chords.push({ t: this.first, released: null, down: new Set(want) });
      this.struck = new Set();
      this.first = null;
    }
    return true;
  }

  noteOff(pitch: number, t: number): void {
    for (const c of this.chords) {
      if (c.down.delete(pitch) && c.down.size === 0) c.released = t;
    }
  }

  setPedal(down: boolean, t: number): void {
    this.pedal.push({ t, down });
  }

  /** Judges what can be judged; returns the newest change that was just decided. */
  update(now: number): number | null {
    let last: number | null = null;
    this.chords.forEach((_, i) => {
      if (this.verdicts[i]) return;
      this.verdicts[i] = judge(this.style, this.chords, i, this.pedal, now);
      if (this.verdicts[i]) last = i;
    });
    return last;
  }
}

export interface PedalSummary {
  score: number; // 0–100
  clean: number;
  total: number;
  lift: number | null; // typical milliseconds after the chord
  press: number | null;
  tip: string;
}

const TIPS: Record<Fault, string> = {
  none: 'Keep your heel on the floor and the ball of your foot on the pedal the whole time, so it is always ready.',
  notLifted: 'Say it aloud: “play, up, down”. The pedal comes up with every new chord.',
  liftLate: 'Think of a see-saw: as the hand goes down, the foot comes up.',
  gapBefore: 'Don’t lift in advance. Let the new chord be the signal for your foot.',
  tooShort: 'Give the pedal a little more time at the top. A clean change is up and down, not a twitch.',
  notPressed: 'Press the pedal again while your fingers still hold the chord.',
  gapAfter: 'Hold the keys a little longer. Let go only when the pedal is down.',
  pressEarly: 'Wait for your hand: the foot goes down with the chord, not before it.',
  pressLate: 'Let hand and foot drop together, like one movement.',
  upEarly: 'Keep the pedal down for as long as you hold the keys.',
  upLate: 'Lift the foot when the hands leave the keys, so the rest is silent.',
};

export function summarise(verdicts: Array<Verdict | null>): PedalSummary {
  const list = verdicts.filter((v): v is Verdict => v !== null);
  const worth: Record<Quality, number> = { good: 1, ok: 0.6, bad: 0 };
  const middle = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
  const faults = new Map<Fault, number>();
  for (const v of list) if (v.fault) faults.set(v.fault, (faults.get(v.fault) ?? 0) + (v.quality === 'bad' ? 2 : 1));
  const worst = [...faults].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    score: list.length ? Math.round((list.reduce((a, v) => a + worth[v.quality], 0) / verdicts.length) * 100) : 0,
    clean: list.filter((v) => v.quality === 'good').length,
    total: verdicts.length,
    lift: middle(list.flatMap((v) => (v.lift === null ? [] : [v.lift]))),
    press: middle(list.flatMap((v) => (v.press === null ? [] : [v.press]))),
    tip: worst ? TIPS[worst] : 'Every change was clean. Try a faster drill or another key.',
  };
}
