/** Guesses the key of what was played, from how long each note sounded (Krumhansl's key profiles). */
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const corr = (a: number[], b: number[]) => {
  const ma = a.reduce((x, y) => x + y, 0) / 12;
  const mb = b.reduce((x, y) => x + y, 0) / 12;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < 12; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
};

export interface KeyGuess {
  tonic: number;
  minor: boolean;
  fifths: number;
  /** 0–1: how clearly it beats every other key. */
  sure: number;
}

export function guessKey(weights: number[]): KeyGuess | null {
  if (weights.filter((w) => w > 0).length < 4) return null;
  const all: Array<{ tonic: number; minor: boolean; r: number }> = [];
  for (let t = 0; t < 12; t++) {
    const rot = weights.map((_, i) => weights[(i + t) % 12]);
    all.push({ tonic: t, minor: false, r: corr(rot, MAJOR) }, { tonic: t, minor: true, r: corr(rot, MINOR) });
  }
  all.sort((a, b) => b.r - a.r);
  const { tonic, minor, r } = all[0];
  let fifths = (((minor ? tonic + 3 : tonic) % 12) * 7) % 12;
  if (fifths > 6) fifths -= 12;
  return { tonic, minor, fifths, sure: Math.max(0, Math.min(1, (r - all[1].r) * 8)) };
}

/** Pitch classes of a key's scale. */
export const scaleOf = (tonic: number, minor: boolean): number[] => (minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((s) => (tonic + s) % 12);
