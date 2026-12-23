/** Touch training: how evenly, how loudly and in what shape notes are struck (needs MIDI velocities). */

export type TouchKind = 'even' | 'scale' | 'cresc' | 'dim' | 'levels' | 'voicing';

export interface Stroke {
  pitch: number;
  velocity: number;
  t: number; // ms
}

export interface TouchDrill {
  id: TouchKind;
  name: string;
  how: string;
  /** What to play: groups of keys struck together. */
  steps: number[][];
  /** Loudness asked for at each step, when the drill sets one. */
  aim?: Array<{ lo: number; hi: number; mark: string }>;
}

const P = { lo: 20, hi: 55, mark: 'p' };
const MF = { lo: 56, hi: 84, mark: 'mf' };
const F = { lo: 85, hi: 127, mark: 'f' };
const five = [60, 62, 64, 65, 67, 65, 64, 62];
const scale = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60];

export const TOUCH_DRILLS: TouchDrill[] = [
  { id: 'even', name: 'Even fingers', how: 'Five fingers, C to G and back, twice. Every note equally loud and equally spaced.', steps: [...five, ...five, 60].map((p) => [p]) },
  { id: 'scale', name: 'Even scale', how: 'One octave of C major up and down. Listen for the thumb: it likes to be louder.', steps: scale.map((p) => [p]) },
  { id: 'cresc', name: 'Getting louder', how: 'Start as softly as you can and get a little louder on every note.', steps: scale.slice(0, 8).map((p) => [p]) },
  { id: 'dim', name: 'Getting softer', how: 'Start strongly and get a little softer on every note, without any note disappearing.', steps: scale.slice(7).map((p) => [p]) },
  { id: 'levels', name: 'Loud and soft on cue', how: 'Play the same note soft (p), medium (mf) or loud (f), as asked.', steps: Array.from({ length: 10 }, () => [60]), aim: [P, F, P, MF, F, MF, P, F, MF, P] },
  { id: 'voicing', name: 'Sing the top note', how: 'Play each chord with the top note clearly louder than the rest.', steps: [[60, 64, 67], [60, 65, 69], [59, 62, 67], [60, 64, 67], [57, 60, 65], [60, 64, 67]] },
];

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => (xs.length < 2 ? 0 : Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2))));
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

export interface TouchResult {
  score: number;
  facts: string[];
  tip: string;
  /** Per step, for the chart: did it do what was asked? */
  ok: boolean[];
}

export function judgeTouch(drill: TouchDrill, played: Stroke[][]): TouchResult {
  const loud = played.map((s) => (s.length ? Math.max(...s.map((x) => x.velocity)) : 0));
  const times = played.map((s) => (s.length ? Math.min(...s.map((x) => x.t)) : 0));
  if (drill.id === 'even' || drill.id === 'scale') {
    const v = sd(loud);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    const rhythm = (100 * sd(gaps)) / mean(gaps);
    const m = mean(loud);
    const ok = loud.map((x) => Math.abs(x - m) <= Math.max(8, v * 1.2));
    // Thumb: C (and F, passing under, in the scale).
    const thumbs = loud.filter((_, i) => drill.steps[i][0] === 60 || (drill.id === 'scale' && [65, 72].includes(drill.steps[i][0])));
    const rest = loud.filter((_, i) => !(drill.steps[i][0] === 60 || (drill.id === 'scale' && [65, 72].includes(drill.steps[i][0]))));
    const thumb = mean(thumbs) - mean(rest);
    const worst = loud.reduce((a, x, i) => (Math.abs(x - m) > Math.abs(loud[a] - m) ? i : a), 0);
    return {
      score: clamp(100 - Math.max(0, v - 3) * 4 - Math.max(0, rhythm - 4) * 1.6),
      facts: [`Loudness varies by ±${Math.round(v)}`, `Spacing varies by ±${Math.round(rhythm)}%`],
      tip:
        v <= 4 && rhythm <= 7
          ? 'Beautifully even. Try it faster, or as softly as you can.'
          : rhythm > 12 && rhythm / 3 > v / 2
            ? 'The spacing wobbles more than the loudness. Slow down and use a metronome.'
            : thumb > 8
              ? 'Your thumb is heavier than the other fingers. Let it drop lightly, from the wrist.'
              : `Note ${worst + 1} stands out most: it was ${loud[worst] > m ? 'louder' : 'softer'} than the rest.`,
      ok,
    };
  }
  if (drill.id === 'cresc' || drill.id === 'dim') {
    const dir = drill.id === 'cresc' ? 1 : -1;
    const steps = loud.slice(1).map((x, i) => (x - loud[i]) * dir);
    const ok = [true, ...steps.map((s) => s > 0)];
    const range = (loud[loud.length - 1] - loud[0]) * dir;
    const right = ok.slice(1).filter(Boolean).length / steps.length;
    const jump = Math.max(...steps);
    return {
      score: clamp(right * 60 + Math.min(1, Math.max(0, range) / 55) * 40 - Math.max(0, jump - 24)),
      facts: [`${ok.slice(1).filter(Boolean).length} of ${steps.length} steps in the right direction`, `Range ${Math.max(0, Math.round(range))}`],
      tip: right < 1 ? `Watch the marked notes: they went the wrong way.` : range < 45 ? `Every step is right. Now ${dir > 0 ? 'start softer, or end stronger' : 'start stronger'} for a bigger change.` : jump > 24 ? 'One step was a big jump. Spread the change over all the notes.' : 'A smooth, wide change. Lovely.',
      ok,
    };
  }
  if (drill.id === 'levels') {
    const aim = drill.aim!;
    const ok = loud.map((x, i) => x >= aim[i].lo && x <= aim[i].hi);
    const avg = (mark: string) => {
      const xs = loud.filter((_, i) => aim[i].mark === mark);
      return Math.round(mean(xs));
    };
    const [p, mf, f] = [avg('p'), avg('mf'), avg('f')];
    return {
      score: clamp((100 * ok.filter(Boolean).length) / ok.length),
      facts: [`p ${p} · mf ${mf} · f ${f}`],
      tip: f - p < 35 ? 'Your loud and soft are close together. Exaggerate: drop your arm for loud, only fingertips for soft.' : p > 55 ? 'Soft can be softer: press the key slowly, all the way down.' : f < 85 ? 'Loud can be bigger: use the weight of your arm.' : 'Three clear levels.',
      ok,
    };
  }
  const lead = played.map((s) => {
    const top = Math.max(...s.map((x) => x.pitch));
    const t = s.find((x) => x.pitch === top)!;
    const others = s.filter((x) => x.pitch !== top);
    return t.velocity - (others.length ? Math.max(...others.map((x) => x.velocity)) : 0);
  });
  const ok = lead.map((d) => d >= 8);
  return {
    score: clamp(mean(lead.map((d) => Math.max(0, Math.min(1, d / 14)))) * 100),
    facts: [`Top note ahead by ${Math.round(mean(lead))} on average`],
    tip: mean(lead) >= 14 ? 'The tune sings out. Now keep the lower notes even softer.' : 'Lean your hand towards the little finger, and let the lower notes only just touch the bottom of the keys.',
    ok,
  };
}
