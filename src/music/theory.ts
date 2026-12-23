import { judgeChord, nameChord, QUALITIES, type Chord, type Quality } from './chords';
import { intervalName, type Rng } from './ear';
import { majorFifths, minorFifths } from './exercises';
import { keyName } from './transpose';

/** Theory lessons, beginner to intermediate: short explanations with sounds, then questions. */

export interface Example {
  label: string;
  /** Groups of notes, one after another. */
  play: number[][];
  flats?: boolean;
}

export interface Question {
  prompt: string;
  options?: string[];
  answer: string;
  /** Answered on the piano instead: these notes one by one (any octave), or a chord. */
  notes?: number[]; // pitch classes in order
  chord?: Chord;
  /** For chords: the note that has to be lowest. */
  bass?: number;
  /** Heard with the question. */
  sound?: number[][];
  staff?: { keyFifths?: number; clef?: 'treble' | 'bass'; pitch?: number; hint?: 'sharp' | 'flat' };
  why: string;
}

export interface Lesson {
  id: string;
  level: 'Beginner' | 'Intermediate';
  title: string;
  text: Array<string | Example>;
  ask: (rnd: Rng) => Question;
}

const pick = <T,>(rnd: Rng, xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const pretty = (s: string) => s.replace('#', '♯').replace(/b$/, '♭');
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];

/** Seven notes on seven different letters, from a tonic name. */
export function spellScale(tonic: string, steps: number[]): string[] {
  const l0 = LETTERS.indexOf(tonic[0]);
  const alter = tonic.includes('♯') ? 1 : tonic.includes('♭') ? -1 : 0;
  const pc0 = NATURAL[l0] + alter;
  return steps.map((s, i) => {
    const l = (l0 + i) % 7;
    const d = (((pc0 + s - NATURAL[l]) % 12) + 18) % 12 - 6;
    return LETTERS[l] + (d === 0 ? '' : d === 1 ? '♯' : d === -1 ? '♭' : d === 2 ? '𝄪' : '𝄫');
  });
}
export const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
export const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const MAJORS = ['C', 'G', 'D', 'A', 'E', 'F', 'B♭', 'E♭', 'A♭'];
const MINORS = ['A', 'E', 'B', 'F♯', 'D', 'G', 'C', 'F'];
const pcOf = (n: string) => (NATURAL[LETTERS.indexOf(n[0])] + (n.includes('♯') ? 1 : n.includes('♭') ? -1 : 0) + 12) % 12;
const mid = (pc: number) => 60 + pc - (pc > 7 ? 12 : 0);

/** The right answer among wrong ones, shuffled. */
function choices(rnd: Rng, answer: string, pool: readonly string[], n = 4): string[] {
  const wrong = [...new Set(pool)].filter((x) => x !== answer);
  const out = [answer];
  while (out.length < n && wrong.length) out.push(...wrong.splice(Math.floor(rnd() * wrong.length), 1));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const scale = (pc: number, steps: number[]) => [...steps, 12].map((s) => [mid(pc) + s]);
const triad = (pc: number, q: Quality) => QUALITIES[q].tones.map((t) => mid(pc) + t);
const ROMAN = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
const DEGREE_Q: Quality[] = ['', 'm', 'm', '', '', 'm', 'dim'];
const chordWord = (name: string, q: Quality) => `${name} ${QUALITIES[q].name}`;

export const LESSONS: Lesson[] = [
  {
    id: 'keyboard',
    level: 'Beginner',
    title: 'The names of the keys',
    text: [
      'Music uses seven letters: A B C D E F G. After G it starts again at A.',
      'The black keys come in groups of two and three. C is the white key just left of every group of two. F is just left of every group of three.',
      { label: 'The white keys from C to C', play: scale(0, MAJOR_STEPS) },
      'The distance from one C to the next is an octave. Notes an octave apart share a name because they sound so alike.',
      { label: 'Three Cs, an octave apart', play: [[48], [60], [72]] },
    ],
    ask: (r) => {
      const l = Math.floor(r() * 7);
      if (r() < 0.5) return { prompt: `Play any ${LETTERS[l]}.`, notes: [NATURAL[l]], answer: LETTERS[l], why: `${LETTERS[l]} is ${['left of the two black keys', 'between the two black keys', 'right of the two black keys', 'left of the three black keys', 'between the first two of the three black keys', 'between the last two of the three black keys', 'right of the three black keys'][l]}.` };
      const up = r() < 0.5;
      const a = LETTERS[(l + (up ? 1 : 6)) % 7];
      return { prompt: `Which white key comes just ${up ? 'after' : 'before'} ${LETTERS[l]}, going up the keyboard?`, options: choices(r, a, [...LETTERS]), answer: a, why: `The letters run A B C D E F G and start again, so ${up ? `after ${LETTERS[l]} comes ${a}` : `${a} comes before ${LETTERS[l]}`}.` };
    },
  },
  {
    id: 'steps',
    level: 'Beginner',
    title: 'Half steps, whole steps, sharps and flats',
    text: [
      'A half step is the distance to the very next key, black or white. Two half steps make a whole step.',
      { label: 'Half step: E to F', play: [[64], [65]] },
      { label: 'Whole step: C to D', play: [[60], [62]] },
      'A sharp (♯) raises a note by a half step. A flat (♭) lowers it by a half step.',
      'So one black key has two names: the key between F and G is F♯ and also G♭.',
      { label: 'F♯, which is also G♭', play: [[66]] },
      'E to F and B to C are half steps with no black key between them.',
    ],
    ask: (r) => {
      const k = r();
      const l = Math.floor(r() * 7);
      if (k < 0.35) {
        const sharp = r() < 0.5;
        const ls = sharp ? [0, 1, 3, 4, 5] : [1, 2, 4, 5, 6];
        const x = pick(r, ls);
        const name = LETTERS[x] + (sharp ? '♯' : '♭');
        return { prompt: `Play ${name}.`, notes: [pcOf(name)], answer: name, why: `${name} is one half step ${sharp ? 'above' : 'below'} ${LETTERS[x]}.` };
      }
      if (k < 0.65) {
        const pc = pick(r, [1, 3, 6, 8, 10]);
        return { prompt: `Which other name does ${SHARP[pc]} have?`, options: choices(r, FLAT[pc], [1, 3, 6, 8, 10].map((x) => FLAT[x])), answer: FLAT[pc], why: `The key a half step above ${SHARP[pc][0]} is also a half step below ${FLAT[pc][0]}.` };
      }
      const a = NATURAL[l];
      const half = l === 2 || l === 6;
      return { prompt: `From ${LETTERS[l]} up to ${LETTERS[(l + 1) % 7]}: a half step or a whole step?`, options: ['Half step', 'Whole step'], answer: half ? 'Half step' : 'Whole step', sound: [[60 + a], [60 + a + (half ? 1 : 2)]], why: half ? 'There is no black key between them.' : 'There is a black key between them.' };
    },
  },
  {
    id: 'rhythm',
    level: 'Beginner',
    title: 'Note lengths and time signatures',
    text: [
      'A whole note lasts four beats, a half note two, a quarter note one, an eighth note half a beat and a sixteenth a quarter of a beat.',
      'A dot after a note makes it half as long again. A dotted half note lasts 2 + 1 = 3 beats.',
      'The time signature stands at the start of a piece. The top number says how many beats are in a bar. The bottom number says which note is one beat: 4 means a quarter note, 8 an eighth note.',
      'So 3/4 has three quarter-note beats in a bar, like a waltz. 6/8 has six eighths, felt as two groups of three.',
    ],
    ask: (r) => {
      const LEN: Array<[string, number]> = [['whole note', 4], ['dotted half note', 3], ['half note', 2], ['dotted quarter note', 1.5], ['quarter note', 1], ['eighth note', 0.5], ['sixteenth note', 0.25]];
      const say = (x: number) => (x === 1.5 ? '1½' : x === 0.5 ? '½' : x === 0.25 ? '¼' : String(x));
      if (r() < 0.6) {
        const [n, d] = pick(r, LEN);
        return { prompt: `In 4/4, how many beats does ${n[0] === 'e' ? 'an' : 'a'} ${n} last?`, options: choices(r, say(d), LEN.map((x) => say(x[1]))), answer: say(d), why: `${n[0] === 'e' ? 'An' : 'A'} ${n} lasts ${say(d)} beat${d > 1 ? 's' : ''}${n.startsWith('dotted') ? ', because the dot adds half of its length' : ''}.` };
      }
      const [t, a, why] = pick(r, [
        ['3/4', '3 quarter notes', 'The top number counts, and 4 stands for quarter notes.'],
        ['4/4', '4 quarter notes', 'The top number counts, and 4 stands for quarter notes.'],
        ['2/4', '2 quarter notes', 'The top number counts, and 4 stands for quarter notes.'],
        ['6/8', '6 eighth notes', 'The top number counts, and 8 stands for eighth notes.'],
      ] as const);
      return { prompt: `What fits in one bar of ${t}?`, options: choices(r, a, ['3 quarter notes', '4 quarter notes', '2 quarter notes', '6 eighth notes', '6 quarter notes', '3 eighth notes']), answer: a, why };
    },
  },
  {
    id: 'major',
    level: 'Beginner',
    title: 'The major scale',
    text: [
      'A major scale has seven notes. Its pattern of steps is always the same: whole, whole, half, whole, whole, whole, half.',
      { label: 'C major', play: scale(0, MAJOR_STEPS) },
      'Start the same pattern on G and you need one black key: F♯.',
      { label: 'G major', play: scale(7, MAJOR_STEPS) },
      'Each letter is used exactly once. That’s why F major has a B♭ and not an A♯.',
      { label: 'F major', play: scale(5, MAJOR_STEPS), flats: true },
    ],
    ask: (r) => {
      const t = pick(r, MAJORS.slice(0, 8));
      const s = spellScale(t, MAJOR_STEPS);
      if (r() < 0.4) return { prompt: `Play the first five notes of ${t} major, going up.`, notes: MAJOR_STEPS.slice(0, 5).map((x) => (pcOf(t) + x) % 12), answer: s.slice(0, 5).join(' '), why: 'Whole, whole, half, whole.' };
      const i = 1 + Math.floor(r() * 6);
      const others = [...spellScale(t, MINOR_STEPS), ...s, ...SHARP];
      return { prompt: `What is note number ${i + 1} of ${t} major?`, options: choices(r, s[i], others.filter((x) => x === s[i] || pcOf(x) !== pcOf(s[i]))), answer: s[i], sound: scale(pcOf(t), MAJOR_STEPS), why: `${t} major: ${s.join(' ')}.` };
    },
  },
  {
    id: 'intervals',
    level: 'Beginner',
    title: 'Intervals',
    text: [
      'An interval is the distance between two notes. Count the letters, including both ends: C to E is C D E, so a third.',
      { label: 'Major third: C to E (4 half steps)', play: [[60], [64], [60, 64]] },
      { label: 'Minor third: C to E♭ (3 half steps)', play: [[60], [63], [60, 63]], flats: true },
      'Seconds, thirds, sixths and sevenths come in major and minor. The minor one is a half step smaller.',
      'Fourths, fifths and octaves are called perfect.',
      { label: 'Perfect fourth: C to F', play: [[60], [65]] },
      { label: 'Perfect fifth: C to G', play: [[60], [67]] },
    ],
    ask: (r) => {
      const semis = pick(r, [1, 2, 3, 4, 5, 7, 8, 9, 12]);
      const pool = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12].map(intervalName);
      const from = pick(r, [0, 2, 4, 5, 7]);
      if (r() < 0.4 && semis < 12) {
        const name = intervalName(semis);
        return { prompt: `Play ${LETTERS[NATURAL.indexOf(from)]}, then the note a ${name} above it.`, notes: [from, (from + semis) % 12], answer: name, why: `A ${name} is ${semis} half step${semis > 1 ? 's' : ''}.` };
      }
      return { prompt: 'Which interval do you hear? (The first two notes are one by one, then together.)', options: choices(r, intervalName(semis), pool), answer: intervalName(semis), sound: [[60 + from], [60 + from + semis], [60 + from, 60 + from + semis]], why: `It is ${semis} half steps, a ${intervalName(semis)}.` };
    },
  },
  {
    id: 'triads',
    level: 'Beginner',
    title: 'Major and minor chords',
    text: [
      'A triad is three notes stacked in thirds: the root, the third and the fifth.',
      { label: 'C major: C E G', play: [[60], [64], [67], [60, 64, 67]] },
      { label: 'C minor: C E♭ G', play: [[60], [63], [67], [60, 63, 67]], flats: true },
      'Major is 4 half steps, then 3. Minor is 3, then 4. Only the middle note changes, and yet the whole mood does.',
      { label: 'A minor: A C E', play: [[57, 60, 64]] },
    ],
    ask: (r) => {
      const t = pick(r, ['C', 'D', 'E', 'F', 'G', 'A']);
      const q = pick(r, ['', 'm'] as Quality[]);
      const name = chordWord(t, q);
      const notes = spellScale(t, q ? MINOR_STEPS : MAJOR_STEPS);
      const spelled = [notes[0], notes[2], notes[4]].join(' ');
      const k = r();
      if (k < 0.45) return { prompt: `Play ${/^[AE]/.test(name) ? 'an' : 'a'} ${name} chord.`, chord: { root: pcOf(t), quality: q }, answer: name, why: `${name}: ${spelled}.` };
      if (k < 0.75) return { prompt: 'Major or minor?', options: ['Major', 'Minor'], answer: q ? 'Minor' : 'Major', sound: [triad(pcOf(t), q)], why: `That was ${name}: ${spelled}.` };
      const other = spellScale(t, q ? MAJOR_STEPS : MINOR_STEPS);
      const wrong = [[other[0], other[2], other[4]], [notes[0], notes[3], notes[5]], [notes[0], notes[1], notes[4]]].map((x) => x.join(' '));
      return { prompt: `Which notes make ${name}?`, options: choices(r, spelled, wrong), answer: spelled, why: `The root, the ${q ? 'minor' : 'major'} third and the fifth.` };
    },
  },
  {
    id: 'keysig',
    level: 'Beginner',
    title: 'Key signatures',
    text: [
      'Instead of writing ♯ or ♭ in front of every note, the ones that belong to the key stand at the start of each line.',
      'Sharps always come in the same order: F C G D A E B. Flats come in the reverse order: B E A D G C F.',
      'With sharps, the key is a half step above the last sharp. One sharp (F♯): G major.',
      'With flats, the key is the second-last flat. Three flats (B E A): E♭ major. One flat is F major; just remember that one.',
      { label: 'E♭ major', play: scale(3, MAJOR_STEPS), flats: true },
    ],
    ask: (r) => {
      const f = pick(r, [-4, -3, -2, -1, 1, 2, 3, 4]);
      const name = pretty(keyName(f));
      if (r() < 0.6) return { prompt: 'Which major key is this?', staff: { keyFifths: f }, options: choices(r, `${name} major`, [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((x) => `${pretty(keyName(x))} major`)), answer: `${name} major`, why: f > 0 ? `The last sharp is ${'FCGDAEB'[f - 1]}♯. A half step higher is ${name}.` : f === -1 ? 'One flat is F major.' : `The second-last flat is ${name}.` };
      const say = (x: number) => `${Math.abs(x)} ${x > 0 ? 'sharp' : 'flat'}${Math.abs(x) > 1 ? 's' : ''}`;
      return { prompt: `How many sharps or flats does ${name} major have?`, options: choices(r, say(f), [-4, -3, -2, -1, 1, 2, 3, 4].map(say)), answer: say(f), why: `${name} major: ${spellScale(name, MAJOR_STEPS).join(' ')}.` };
    },
  },
  {
    id: 'minor',
    level: 'Beginner',
    title: 'Minor scales',
    text: [
      'Every major key has a relative minor that uses the same notes. It starts three half steps lower: C major and A minor.',
      { label: 'A natural minor', play: scale(9, MINOR_STEPS) },
      'In the harmonic minor, the seventh note is raised. That pulls strongly back to the tonic.',
      { label: 'A harmonic minor: with G♯', play: scale(9, [0, 2, 3, 5, 7, 8, 11]) },
      'The melodic minor raises the sixth and seventh going up, and drops them again coming down.',
      { label: 'A melodic minor, going up', play: scale(9, [0, 2, 3, 5, 7, 9, 11]) },
    ],
    ask: (r) => {
      const f = pick(r, [-4, -3, -2, -1, 0, 1, 2, 3]);
      const maj = pretty(keyName(f));
      const min = spellScale(maj, MAJOR_STEPS)[5];
      const k = r();
      if (k < 0.4) return { prompt: `What is the relative minor of ${maj} major?`, options: choices(r, `${min} minor`, MINORS.map((x) => `${x} minor`)), answer: `${min} minor`, why: `Three half steps below ${maj} is ${min}. Both keys have the same signature.` };
      if (k < 0.7) {
        const t = pick(r, ['A', 'E', 'D', 'G', 'C']);
        const s = spellScale(t, [0, 2, 3, 5, 7, 8, 11]);
        const nat = spellScale(t, MINOR_STEPS)[6];
        return { prompt: `What is the raised seventh note of ${t} harmonic minor?`, options: choices(r, s[6], [nat, s[5], s[1], spellScale(t, MAJOR_STEPS)[2]]), answer: s[6], sound: scale(pcOf(t), [0, 2, 3, 5, 7, 8, 11]), why: `${t} harmonic minor: ${s.join(' ')}. It is a half step below ${t}.` };
      }
      const t = pick(r, ['A', 'E', 'D', 'C']);
      return { prompt: `Play the first five notes of ${t} minor, going up.`, notes: MINOR_STEPS.slice(0, 5).map((x) => (pcOf(t) + x) % 12), answer: spellScale(t, MINOR_STEPS).slice(0, 5).join(' '), why: 'Whole, half, whole, whole.' };
    },
  },
  {
    id: 'degrees',
    level: 'Intermediate',
    title: 'The chords of a key',
    text: [
      'Build a triad on every note of a major scale, using only notes of the scale. You always get the same kinds of chord.',
      'They are numbered with Roman numerals. Capitals are major, small ones minor: I ii iii IV V vi vii°.',
      { label: 'All seven in C major', play: DEGREE_Q.map((q, i) => QUALITIES[q].tones.map((t) => 60 + MAJOR_STEPS[i] + t)) },
      'I, IV and V are the main chords. Thousands of songs need nothing else.',
      { label: 'I IV V I in C', play: [[60, 64, 67], [60, 65, 69], [59, 62, 67], [60, 64, 67]] },
    ],
    ask: (r) => {
      const t = pick(r, ['C', 'G', 'D', 'F', 'B♭', 'A']);
      const d = pick(r, [0, 1, 2, 3, 4, 5]);
      const s = spellScale(t, MAJOR_STEPS);
      const name = chordWord(s[d], DEGREE_Q[d]);
      const all = s.slice(0, 6).map((n, i) => chordWord(n, DEGREE_Q[i]));
      const why = `${t} major: ${s.map((n, i) => `${ROMAN[i]} ${n}${DEGREE_Q[i] === 'dim' ? 'dim' : DEGREE_Q[i]}`).join(', ')}.`;
      const k = r();
      if (k < 0.4) return { prompt: `In ${t} major, play the ${ROMAN[d]} chord.`, chord: { root: pcOf(s[d]), quality: DEGREE_Q[d] }, answer: name, why };
      if (k < 0.7) return { prompt: `Which chord is ${ROMAN[d]} in ${t} major?`, options: choices(r, name, all), answer: name, why };
      return { prompt: `In ${t} major, which number is ${name}?`, options: choices(r, ROMAN[d], ROMAN), answer: ROMAN[d], why };
    },
  },
  {
    id: 'inversions',
    level: 'Intermediate',
    title: 'Inversions',
    text: [
      'A chord keeps its name whichever of its notes is lowest. With the root lowest it is in root position.',
      { label: 'C major, root position: C E G', play: [[60, 64, 67]] },
      { label: 'First inversion: E G C (the third is lowest)', play: [[64, 67, 72]] },
      { label: 'Second inversion: G C E (the fifth is lowest)', play: [[67, 72, 76]] },
      'Inversions let your hand move to the nearest position instead of jumping. Compare:',
      { label: 'C to F with a jump', play: [[60, 64, 67], [65, 69, 72]] },
      { label: 'C to F with an inversion', play: [[60, 64, 67], [60, 65, 69]] },
      'A slash names the lowest note: C/E is C major with E at the bottom.',
    ],
    ask: (r) => {
      const t = pick(r, ['C', 'F', 'G', 'D', 'A']);
      const q = pick(r, ['', 'm'] as Quality[]);
      const s = spellScale(t, q ? MINOR_STEPS : MAJOR_STEPS);
      const tones = [s[0], s[2], s[4]];
      const i = pick(r, [0, 1, 2]);
      const names = ['Root position', 'First inversion', 'Second inversion'];
      const order = [...tones.slice(i), ...tones.slice(0, i)];
      const why = `${chordWord(t, q)} is ${tones.join(' ')}; in ${names[i].toLowerCase()} the ${['root', 'third', 'fifth'][i]} (${tones[i]}) is lowest.`;
      if (r() < 0.5) return { prompt: `Play ${chordWord(t, q)} in ${names[i].toLowerCase()}.`, chord: { root: pcOf(t), quality: q }, bass: pcOf(tones[i]), answer: order.join(' '), why };
      return { prompt: `From the bottom: ${order.join(' ')}. Which position is this?`, options: names, answer: names[i], why };
    },
  },
  {
    id: 'fifths',
    level: 'Intermediate',
    title: 'The circle of fifths',
    text: [
      'Go up a fifth from C and you reach G, which has one sharp. Another fifth: D, two sharps. Every fifth up adds one sharp.',
      'Go down a fifth from C and you reach F, which has one flat. Every fifth down adds one flat.',
      { label: 'Fifths up from C: C G D A E B', play: [[48], [55], [62], [69], [76], [83]] },
      'After twelve fifths you are back where you started, so it makes a circle: C G D A E B F♯ D♭ A♭ E♭ B♭ F.',
      'Neighbours on the circle differ by one note only. That’s why songs like to move between them.',
    ],
    ask: (r) => {
      const ring = ['D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯'];
      const i = 1 + Math.floor(r() * 10);
      const up = r() < 0.5;
      const a = ring[i + (up ? 1 : -1)];
      if (r() < 0.6) return { prompt: `What is a fifth ${up ? 'above' : 'below'} ${ring[i]}?`, options: choices(r, a, ring), answer: a, why: `On the circle: … ${ring[i - 1]}, ${ring[i]}, ${ring[i + 1]} …` };
      const f = i - 5;
      const say = (x: number) => (x === 0 ? 'no sharps or flats' : `${Math.abs(x)} ${x > 0 ? 'sharp' : 'flat'}${Math.abs(x) > 1 ? 's' : ''}`);
      return { prompt: `${ring[i]} major has ${say(f)}. What does ${a} major have?`, options: choices(r, say(f + (up ? 1 : -1)), [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map(say)), answer: say(f + (up ? 1 : -1)), why: up ? 'One fifth up: one sharp more (or one flat fewer).' : 'One fifth down: one flat more (or one sharp fewer).' };
    },
  },
  {
    id: 'sevenths',
    level: 'Intermediate',
    title: 'Seventh chords',
    text: [
      'Add one more third on top of a triad and you get a seventh chord. Three kinds are used all the time.',
      { label: 'C7, the dominant seventh: C E G B♭. Restless, it wants to move on', play: [[60, 64, 67, 70]], flats: true },
      { label: 'Cmaj7, the major seventh: C E G B. Soft and dreamy', play: [[60, 64, 67, 71]] },
      { label: 'Cm7, the minor seventh: C E♭ G B♭. Mellow', play: [[60, 63, 67, 70]], flats: true },
      'The dominant seventh is built on the fifth note of a key. In C major that is G7, and it leads home to C.',
      { label: 'G7 to C', play: [[55, 59, 62, 65], [60, 64, 67]] },
    ],
    ask: (r) => {
      const t = pick(r, ['C', 'G', 'D', 'F', 'A']);
      const q = pick(r, ['7', 'maj7', 'm7'] as Quality[]);
      const k = r();
      const name = `${t}${q}`;
      const s = spellScale(t, q === 'maj7' ? MAJOR_STEPS : q === 'm7' ? MINOR_STEPS : [0, 2, 4, 5, 7, 9, 10]);
      const why = `${name}: ${[s[0], s[2], s[4], s[6]].join(' ')}.`;
      if (k < 0.45) return { prompt: `Play ${name}.`, chord: { root: pcOf(t), quality: q }, answer: name, why };
      if (k < 0.75) {
        const w: Record<string, string> = { '7': 'Dominant seventh', maj7: 'Major seventh', m7: 'Minor seventh' };
        return { prompt: 'Which seventh chord do you hear?', options: Object.values(w), answer: w[q], sound: [triad(pcOf(t), q)], why: `That was ${name}. ${why}` };
      }
      const key = pick(r, ['C', 'G', 'D', 'F', 'B♭', 'A']);
      const five = spellScale(key, MAJOR_STEPS)[4];
      return { prompt: `Which dominant seventh leads home to ${key} major?`, options: choices(r, `${five}7`, spellScale(key, MAJOR_STEPS).slice(0, 6).map((n) => `${n}7`)), answer: `${five}7`, why: `It stands on the fifth note of ${key} major: ${five}.` };
    },
  },
  {
    id: 'cadences',
    level: 'Intermediate',
    title: 'Cadences: how phrases end',
    text: [
      'A cadence is the pair of chords at the end of a phrase, like punctuation in a sentence.',
      { label: 'Perfect cadence, V to I: a full stop', play: [[53, 60, 65, 69], [55, 59, 62, 67], [48, 60, 64, 67]] },
      { label: 'Plagal cadence, IV to I: the “Amen”', play: [[48, 60, 64, 67], [53, 60, 65, 69], [48, 60, 64, 67]] },
      { label: 'Half cadence, ending on V: a comma, more to come', play: [[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 67]] },
      { label: 'Deceptive cadence, V to vi: a surprise', play: [[53, 60, 65, 69], [55, 59, 62, 67], [57, 60, 64, 69]] },
    ],
    ask: (r) => {
      const all = [
        { n: 'Perfect (V to I)', seq: [3, 4, 0] },
        { n: 'Plagal (IV to I)', seq: [0, 3, 0] },
        { n: 'Half (ends on V)', seq: [0, 3, 4] },
        { n: 'Deceptive (V to vi)', seq: [3, 4, 5] },
      ];
      const c = pick(r, all);
      const V: Record<number, number[]> = { 0: [48, 60, 64, 67], 3: [53, 60, 65, 69], 4: [55, 59, 62, 67], 5: [57, 60, 64, 69] };
      const up = pick(r, [0, 2, -2, 5, -5]);
      if (r() < 0.65) return { prompt: 'Which cadence do you hear at the end?', options: all.map((x) => x.n), answer: c.n, sound: c.seq.map((d) => V[d].map((p) => p + up)), why: `The chords were ${c.seq.map((d) => ROMAN[d]).join(', ')}.` };
      const t = pick(r, ['C', 'G', 'F', 'D']);
      const s = spellScale(t, MAJOR_STEPS);
      const [a, b] = c.seq.slice(-2);
      const n = (d: number) => s[d] + DEGREE_Q[d];
      return { prompt: `In ${t} major, a phrase ends ${n(a)} to ${n(b)}. Which cadence is it?`, options: all.map((x) => x.n), answer: c.n, why: `${n(a)} is ${ROMAN[a]} and ${n(b)} is ${ROMAN[b]}.` };
    },
  },
  {
    id: 'colours',
    level: 'Intermediate',
    title: 'Diminished, augmented and suspended',
    text: [
      { label: 'Diminished: two minor thirds. Tense', play: [[60, 63, 66]], flats: true },
      { label: 'Augmented: two major thirds. Floating', play: [[60, 64, 68]] },
      'In a suspended chord the third is replaced by the fourth (sus4) or the second (sus2). It sounds open, neither major nor minor.',
      { label: 'Csus4, then C', play: [[60, 65, 67], [60, 64, 67]] },
      { label: 'Csus2, then C', play: [[60, 62, 67], [60, 64, 67]] },
    ],
    ask: (r) => {
      const q = pick(r, ['dim', 'aug', 'sus4', ''] as Quality[]);
      const t = pick(r, ['C', 'D', 'G', 'A']);
      const w: Record<string, string> = { dim: 'Diminished', aug: 'Augmented', sus4: 'Suspended', '': 'Major' };
      const how: Record<string, string> = { dim: '3 and 3 half steps', aug: '4 and 4 half steps', sus4: 'the fourth instead of the third', '': '4 and 3 half steps' };
      if (r() < 0.5) return { prompt: 'Which kind of chord do you hear?', options: Object.values(w), answer: w[q], sound: [triad(pcOf(t), q)], why: `${w[q]}: ${how[q]}.` };
      return { prompt: `Play ${t}${QUALITIES[q].symbol || ' major'}.`, chord: { root: pcOf(t), quality: q }, answer: `${t}${QUALITIES[q].symbol}`, why: `${w[q]}: ${how[q]}.` };
    },
  },
  {
    id: 'transpose',
    level: 'Intermediate',
    title: 'Moving songs to another key',
    text: [
      'Because the numbers stay the same, Roman numerals let you move any song to any key.',
      'I V vi IV in C major is C G Am F. In G major the same numbers give G D Em C.',
      { label: 'In C', play: [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]] },
      { label: 'In G', play: [[59, 62, 67], [57, 62, 66], [59, 64, 67], [60, 64, 67]] },
      'Singers ask for this all the time: “Can we do it a bit lower?”',
    ],
    ask: (r) => {
      const [a, b] = choices(r, pick(r, ['C', 'G', 'D', 'F', 'A']), ['C', 'G', 'D', 'F', 'A'], 2);
      const d = pick(r, [1, 2, 3, 4, 5]);
      const from = spellScale(a, MAJOR_STEPS)[d] + DEGREE_Q[d];
      const s = spellScale(b, MAJOR_STEPS);
      const to = s[d] + DEGREE_Q[d];
      if (r() < 0.4) return { prompt: `A song in ${a} major uses ${from}. You move it to ${b} major. Play the chord that replaces it.`, chord: { root: pcOf(s[d]), quality: DEGREE_Q[d] }, answer: to, why: `${from} is ${ROMAN[d]} in ${a}. ${ROMAN[d]} in ${b} is ${to}.` };
      return { prompt: `A song in ${a} major uses ${from}. In ${b} major, which chord replaces it?`, options: choices(r, to, s.slice(0, 6).map((n, i) => n + DEGREE_Q[i])), answer: to, why: `${from} is ${ROMAN[d]} in ${a}. ${ROMAN[d]} in ${b} is ${to}.` };
    },
  },
];

export const QUIZ_LENGTH = 8;
export const PASS = 6;

/** Questions for one round, avoiding repeats where the lesson has enough of them. */
export function quiz(lesson: Lesson, rnd: Rng): Question[] {
  const out: Question[] = [];
  for (let i = 0; out.length < QUIZ_LENGTH && i < 200; i++) {
    const q = lesson.ask(rnd);
    if (i > 150 || !out.some((x) => x.prompt === q.prompt && x.answer === q.answer)) out.push(q);
  }
  return out;
}

/** Checks a chord answer: the right notes, nothing else, and the right note at the bottom when asked. */
export function chordAnswer(q: Question, held: number[]): boolean {
  if (!q.chord) return false;
  const pcs = new Set(held.map((p) => p % 12));
  const want = new Set(QUALITIES[q.chord.quality].tones.map((t) => (q.chord!.root + t) % 12));
  const same = pcs.size === want.size && [...pcs].every((p) => want.has(p));
  return same && judgeChord(q.chord, held) === 'good' && (q.bass === undefined || Math.min(...held) % 12 === q.bass);
}

/** What was played instead, for the explanation. */
export const heardName = (held: number[]): string => {
  const c = nameChord(held);
  return c ? `${SHARP[c.root]}${QUALITIES[c.quality].symbol}` : held.map((p) => SHARP[p % 12]).join(' ');
};

export const keyFifthsOf = (tonicPc: number, minor: boolean) => (minor ? minorFifths(tonicPc) : majorFifths(tonicPc));
