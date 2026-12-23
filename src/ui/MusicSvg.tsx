import { spell } from '../music/pitch';
import type { Hit, RhythmLine } from '../music/rhythmDrill';
import { GLYPHS } from './glyphs';

/** Small pieces of notation, drawn directly. */

const S = 10; // staff space, px
const K = S / 356; // glyph units to px

const Glyph = ({ name, x, y, flip }: { name: keyof typeof GLYPHS; x: number; y: number; flip?: boolean }) => <path d={GLYPHS[name]} transform={`translate(${x} ${y}) scale(${K} ${flip ? -K : K})`} />;

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SHARPS = [38, 35, 39, 36, 33, 37, 34];
const FLATS = [34, 37, 33, 36, 32, 35, 31];

/** One staff with a clef, and a key signature, a note, or both. */
export function StaffCard({ clef = 'treble', pitch, hint, keyFifths = 0, label }: { clef?: 'treble' | 'bass'; pitch?: number; hint?: 'sharp' | 'flat'; keyFifths?: number; label?: string }) {
  const bottomLine = clef === 'treble' ? 30 : 18; // E4 or G2, as letters counted from C0
  const base = 90;
  const yOf = (d: number) => base - ((d - bottomLine) * S) / 2;
  const signs = (keyFifths > 0 ? SHARPS.slice(0, keyFifths) : FLATS.slice(0, -keyFifths)).map((d) => (clef === 'bass' ? d - 14 : d));
  const noteX = 60 + signs.length * 9 + 38;
  let note = null;
  if (pitch !== undefined) {
    const sp = spell(pitch, keyFifths, hint);
    const d = sp.octave * 7 + LETTERS.indexOf(sp.step);
    const y = yOf(d);
    const lines: number[] = [];
    for (let l = bottomLine - 2; l >= d; l -= 2) lines.push(l);
    for (let l = bottomLine + 10; l <= d; l += 2) lines.push(l);
    const up = d < bottomLine + 4;
    note = (
      <g>
        {lines.map((l) => (
          <line key={l} x1={noteX - 5} x2={noteX + 17} y1={yOf(l)} y2={yOf(l)} />
        ))}
        {sp.alter !== 0 && <Glyph name={sp.alter > 0 ? 'sharp' : 'flat'} x={noteX - 14} y={y} />}
        <Glyph name="headBlack" x={noteX} y={y} />
        <line className="stem" x1={up ? noteX + 11.4 : noteX + 0.7} x2={up ? noteX + 11.4 : noteX + 0.7} y1={y} y2={y + (up ? -35 : 35)} />
      </g>
    );
  }
  const width = Math.max(170, noteX + 40);
  return (
    <svg className="staff-card" viewBox={`0 0 ${width} 150`} role="img" aria-label={label ?? 'Music notation'}>
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1={8} x2={width - 8} y1={base - i * S} y2={base - i * S} />
      ))}
      <Glyph name={clef === 'treble' ? 'gClef' : 'fClef'} x={14} y={clef === 'treble' ? base - S : base - 3 * S} />
      {signs.map((d, i) => (
        <Glyph key={i} name={keyFifths > 0 ? 'sharp' : 'flat'} x={48 + i * 10} y={yOf(d)} />
      ))}
      {note}
    </svg>
  );
}

const BEAT_W = 66;

/** How a length is written: the note head or rest, dots and flags. */
function shape(h: Hit): { head: 'headBlack' | 'headHalf' | 'headWhole'; flags: number; dot: boolean; stem: boolean } {
  if (h.triplet) return { head: 'headBlack', flags: 1, dot: false, stem: true };
  const d = h.dur;
  return { head: d >= 4 ? 'headWhole' : d >= 2 ? 'headHalf' : 'headBlack', flags: d < 0.5 ? 2 : d < 1 ? 1 : 0, dot: [0.75, 1.5, 3].some((x) => Math.abs(x - d) < 1e-6), stem: d < 4 };
}

/** Rhythm on a single line. `colors` tints each sounding note (after a try); `at` moves a cursor (beats). */
export function RhythmStaff({ line, colors, at, perRow }: { line: RhythmLine; colors?: Array<'good' | 'ok' | 'bad' | null>; at?: number | null; perRow?: number }) {
  const beats = line.timeSig[0];
  const barsPerRow = perRow ?? (typeof window !== 'undefined' && window.innerWidth < 620 ? 1 : 2);
  let sounding = -1;
  const all = line.hits.map((h) => ({ h, note: h.rest ? -1 : ++sounding }));
  const rows = Math.ceil(line.bars / barsPerRow);
  return (
    <div className="rhythm-staff">
      {Array.from({ length: rows }, (_, r) => {
        const from = r * barsPerRow * beats;
        const to = Math.min(line.bars, (r + 1) * barsPerRow) * beats;
        const left = 44;
        const x = (b: number) => left + 12 + (b - from) * BEAT_W + Math.floor((b - from + 1e-6) / beats) * 20;
        const width = x(to - 1e-3) + 20;
        const y = 62;
        const mine = all.filter(({ h }) => h.start >= from - 1e-6 && h.start < to - 1e-6);
        // Eighths and sixteenths inside one beat share a beam.
        const groups: Array<typeof mine> = [];
        for (const n of mine) {
          const g = groups[groups.length - 1];
          const prev = g?.[g.length - 1];
          const beamed = !n.h.rest && shape(n.h).flags > 0;
          if (g && prev && beamed && !prev.h.rest && shape(prev.h).flags > 0 && Math.floor(prev.h.start + 1e-6) === Math.floor(n.h.start + 1e-6)) g.push(n);
          else groups.push([n]);
        }
        const cls = (i: number) => (colors?.[i] ? `n-${colors[i]}` : undefined);
        return (
          <svg key={r} viewBox={`0 0 ${width} 96`} style={{ maxWidth: width * 1.25 }} role="img" aria-label="Rhythm">
            <line x1={6} x2={width - 6} y1={y} y2={y} />
            {r === 0 && (
              <text x={18} y={y - 3} className="time">
                {line.timeSig[0]}
              </text>
            )}
            {r === 0 && (
              <text x={18} y={y + 19} className="time">
                {line.timeSig[1]}
              </text>
            )}
            {Array.from({ length: Math.round((to - from) / beats) }, (_, b) => {
              const bx = b * beats + beats + from >= to - 1e-6 ? width - 7 : x(from + (b + 1) * beats) - 13;
              return <line key={b} x1={bx} x2={bx} y1={y - 16} y2={y + 16} className="bar" />;
            })}
            {groups.map((g, gi) => {
              if (g[0].h.rest) {
                const h = g[0].h;
                return h.dur >= 1 ? <Glyph key={gi} name="restQuarter" x={x(h.start)} y={y} /> : <Glyph key={gi} name="rest8" x={x(h.start)} y={y} />;
              }
              const beam = g.length > 1;
              const topY = y - 36;
              const sx = (n: (typeof g)[number]) => x(n.h.start) + 11.4;
              return (
                <g key={gi}>
                  {g.map((n) => {
                    const s = shape(n.h);
                    const nx = x(n.h.start);
                    return (
                      <g key={n.note} className={cls(n.note)}>
                        <Glyph name={s.head} x={nx} y={y} />
                        {s.dot && <circle cx={nx + 18} cy={y - 5} r={1.8} />}
                        {s.stem && <line className="stem" x1={nx + 11.4} x2={nx + 11.4} y1={y - 1} y2={topY} />}
                        {!beam && s.flags > 0 && <Glyph name={s.flags > 1 ? 'flag16Up' : 'flagUp'} x={nx + 11.4} y={topY} />}
                      </g>
                    );
                  })}
                  {beam && <rect x={sx(g[0]) - 0.7} y={topY - 1} width={sx(g[g.length - 1]) - sx(g[0]) + 1.4} height={4.6} />}
                  {beam &&
                    g.map((n, i) => {
                      if (shape(n.h).flags < 2) return null;
                      const next = g[i + 1];
                      if (next && shape(next.h).flags > 1) return <rect key={i} x={sx(n) - 0.7} y={topY + 6} width={sx(next) - sx(n) + 1.4} height={4.6} />;
                      if (i > 0 && shape(g[i - 1].h).flags > 1) return null;
                      // A sixteenth on its own: a short stub towards the longer note.
                      return <rect key={i} x={i > 0 ? sx(n) - 8 : sx(n) - 0.7} y={topY + 6} width={8.7} height={4.6} />;
                    })}
                  {g[0].h.triplet && (
                    <text x={(sx(g[0]) + sx(g[g.length - 1])) / 2} y={topY - 5} className="tuplet">
                      3
                    </text>
                  )}
                </g>
              );
            })}
            {at !== null && at !== undefined && at >= from && at < to && <line className="cursor" x1={x(at) + 6} x2={x(at) + 6} y1={10} y2={88} />}
          </svg>
        );
      })}
    </div>
  );
}
