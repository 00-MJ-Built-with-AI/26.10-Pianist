/*
 * Builds public/catalog from Mutopia Project MIDI files (public-domain pieces only).
 *
 *   node tools/build-catalog.mjs <folder with <id>.mid and <id>.ly files>           (writes public/catalog)
 *   node tools/build-catalog.mjs <folder> --report                      (checks every file)
 *
 * Which pieces go in, with their titles and levels, is in tools/catalog-picks.txt.
 */
import pkg from '@tonejs/midi';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { Midi } = pkg;
const FIFTHS = { Cb: -7, Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7 };

/** Length of a LilyPond \partial in quarter notes, or null when there are several different ones. */
function pickupOf(ly) {
  const found = [...ly.replace(/%.*$/gm, '').matchAll(/\\partial\s+(\d+)(\.*)(?:\*(\d+)(?:\/(\d+))?)?/g)].map((m) => {
    let d = 4 / Number(m[1]);
    if (m[2].length === 1) d *= 1.5;
    if (m[2].length === 2) d *= 1.75;
    if (m[3]) d *= Number(m[3]) / Number(m[4] ?? 1);
    return d;
  });
  const kinds = [...new Set(found)];
  return kinds.length === 0 ? 0 : kinds.length === 1 ? kinds[0] : null;
}

/** Plays the given bars (or beats) of the file in order: files hold first and second endings back to back. */
function reorder(notes, keep, bar, pickup) {
  const inBeats = keep.startsWith('beats ');
  const spans = keep.replace('beats ', '').split(',').map((p) => {
    const [a, b] = p.split('-').map(Number);
    if (inBeats) return [a * 24, b * 24];
    return [a === 1 ? 0 : pickup + (a - 1) * bar, pickup + b * bar];
  });
  const out = [];
  let at = 0;
  for (const [a, b] of spans) {
    for (const n of notes) if (n[1] >= a && n[1] < b) out.push([n[0], n[1] - a + at, Math.min(n[2], b - n[1]), n[3], n[4]]);
    at += b - a;
  }
  notes.splice(0, notes.length, ...out);
}

export function convert(id, dir, keep = '') {
  const midi = new Midi(readFileSync(join(dir, `${id}.mid`)));
  const ly = existsSync(join(dir, `${id}.ly`)) ? readFileSync(join(dir, `${id}.ly`), 'latin1') : '';
  const ppq = midi.header.ppq;
  const problems = [];
  const tracks = midi.tracks.filter((t) => t.notes.length);
  if (tracks.length !== 2) problems.push(`${tracks.length} tracks`);
  const avg = (t) => t.notes.reduce((a, n) => a + n.midi, 0) / t.notes.length;
  const hands = [...tracks].sort((a, b) => avg(b) - avg(a));
  const pickup = pickupOf(ly);
  if (pickup === null) problems.push('several pickups');
  if (/\\alternative/.test(ly) && !keep && !/unfold-?repeats/i.test(ly)) problems.push('volta');
  if (/measurePosition|cadenzaOn/.test(ly)) problems.push('free bars');

  // Notes on a grid of 1/24 beat. Grace notes (very short, off the beat grid) are left out.
  let graces = 0;
  let off = 0;
  const notes = [];
  const seen = new Set();
  hands.forEach((t, h) => {
    for (const n of t.notes) {
      const start = n.ticks / ppq;
      const dur = n.durationTicks / ppq;
      if (dur < 0.115) {
        graces++;
        continue;
      }
      const s = Math.round(start * 24);
      const fits = [6, 8, 4, 3].some((g) => Math.abs(start * 24 - Math.round((start * 24) / g) * g) < 0.6);
      if (!fits) off++;
      const key = `${s}|${n.midi}`;
      if (seen.has(key)) continue;
      seen.add(key);
      notes.push([n.midi, s, Math.max(2, Math.round(dur * 24)), h === 0 ? 1 : 0, Math.round(n.velocity * 127)]);
    }
  });
  const sig0 = midi.header.timeSignatures[0]?.timeSignature ?? [4, 4];
  if (keep) reorder(notes, keep, ((sig0[0] * 4) / sig0[1]) * 24, (pickup ?? 0) * 24);
  notes.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (!notes.length) return { id, problems: ['empty'] };

  // Bars from the time signatures.
  const end = Math.max(...notes.map((n) => n[1] + n[2])) / 24;
  const sigs = midi.header.timeSignatures.map((t) => ({ at: t.ticks / ppq, sig: t.timeSignature }));
  if (!sigs.length || sigs[0].at > 0) sigs.unshift({ at: 0, sig: [4, 4] });
  const len = (s) => (s[0] * 4) / s[1];
  const measures = [];
  const changes = [];
  let at = 0;
  let sig = sigs[0].sig;
  if (pickup) {
    measures.push(pickup);
    at = pickup;
  }
  let si = 1;
  while (at < end - 0.02 && measures.length < 2000) {
    while (si < sigs.length && sigs[si].at <= at + 0.02) {
      const next = sigs[si++].sig;
      if (next[0] !== sig[0] || next[1] !== sig[1]) changes.push([measures.length, next]);
      sig = next;
    }
    measures.push(len(sig));
    at += len(sig);
  }
  if (si < sigs.length && sigs[si].at < end - 0.02) problems.push('time change inside a bar');
  const starts = [];
  measures.reduce((a, l) => (starts.push(a), a + l), 0);
  const onsets = new Set(notes.map((n) => n[1]));
  const hit = starts.slice(pickup ? 1 : 0).filter((b) => onsets.has(Math.round(b * 24))).length / Math.max(1, starts.length - (pickup ? 1 : 0));
  // Bar lines in the wrong place cut through many notes.
  const cut = notes.filter(([, s, d]) => starts.some((b) => s / 24 < b - 0.05 && (s + d) / 24 > b + 0.05)).length / notes.length;
  if (hit < 0.85) problems.push(`bar starts ${Math.round(hit * 100)}%`);
  if (cut > 0.08) problems.push(`notes over bar lines ${Math.round(cut * 100)}%`);
  if (off / notes.length > 0.01) problems.push(`off grid ${Math.round((100 * off) / notes.length)}%`);

  const ks = midi.header.keySignatures[0];
  const key = ks ? (FIFTHS[ks.key] ?? 0) /* minor keys are named by their relative major */ : 0;
  const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 100);
  const minutes = end / bpm;

  // A rough difficulty: speed, thickness, stretches, leaps and accidentals.
  const steps = new Map();
  for (const n of notes) steps.set(`${n[1]}|${n[3]}`, [...(steps.get(`${n[1]}|${n[3]}`) ?? []), n[0]]);
  const chords = [...steps.values()];
  const speed = steps.size / Math.max(0.1, minutes * 60);
  const thick = notes.length / steps.size;
  const wide = chords.filter((c) => Math.max(...c) - Math.min(...c) >= 11).length / chords.length;
  let leap = 0;
  for (const h of [0, 1]) {
    const seq = [...steps].filter(([k]) => k.endsWith(`|${h}`)).map(([, c]) => c[0]);
    leap += seq.slice(1).reduce((a, p, i) => a + (Math.abs(p - seq[i]) > 9 ? 1 : 0), 0);
  }
  const score = speed * 0.55 + (thick - 1) * 1.4 + wide * 5 + (leap / steps.size) * 4 + Math.abs(key) * 0.12 + graces / 60;
  return { id, problems, notes, measures, changes, timeSig: sigs[0].sig, pickup, key, bpm, minutes, graces, score, hit, cut, bars: measures.length - (pickup ? 1 : 0) };
}

const [dir, flag] = process.argv.slice(2);
if (dir && flag === '--report') {
  for (const id of readdirSync(dir).filter((f) => f.endsWith('.mid')).map((f) => f.slice(0, -4))) {
    const c = convert(id, dir);
    console.log([id, c.score?.toFixed(1), `${c.bars} bars`, `${c.minutes?.toFixed(1)} min`, c.bpm, c.timeSig?.join('/'), `key ${c.key}`, `pickup ${c.pickup}`, `graces ${c.graces}`, c.problems.join(', ') || 'OK'].join(' | '));
  }
} else if (dir) {
  const out = 'public/catalog';
  if (existsSync(out)) rmSync(out, { recursive: true });
  mkdirSync(out, { recursive: true });
  const index = [];
  let size = 0;
  for (const line of readFileSync('tools/catalog-picks.txt', 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [id, level, title, composer, opus, tempo, keep] = line.split('|');
    const c = convert(id, dir, keep);
    if (c.problems.length) console.log(`check ${id} ${title}: ${c.problems.join(', ')}`);
    const bpm = Number(tempo) || c.bpm;
    const meta = { id: `cat-${id}`, title, composer, opus, level: Number(level), key: c.key, timeSig: c.timeSig, bpm, bars: c.bars, seconds: Math.round((c.measures.reduce((a, l) => a + l, 0) / bpm) * 60), url: `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${id}` };
    index.push(meta);
    // Each note: pitch, 1/24 beats since the note before, length, velocity * 2 + 1 for the right hand.
    let prev = 0;
    const notes = c.notes.map(([p, s, d, h, v]) => {
      const row = [p, s - prev, d, v * 2 + h];
      prev = s;
      return row;
    });
    const json = JSON.stringify({ ...meta, pickup: c.pickup, bars: c.measures.length, changes: c.changes, notes: notes.flat() });
    size += json.length;
    writeFileSync(join(out, `${meta.id}.json`), json);
  }
  writeFileSync(join(out, 'index.json'), JSON.stringify(index));
  console.log(`${index.length} pieces, ${(size / 1e6).toFixed(1)} MB; by level ${[1, 2, 3, 4, 5].map((l) => index.filter((x) => x.level === l).length)}`);
}
