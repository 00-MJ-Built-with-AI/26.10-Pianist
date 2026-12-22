import type { Song } from '../music/types';
import { KNOWN } from '../store/memorize';

const LEVEL_TEXT = ['fully shown', 'half faded', 'almost gone', 'by heart'];

/** Progress of Memorize: one cell per bar, a peek button and a way to start over. */
export function MemorizeStrip({
  song,
  levels,
  playable,
  peeking,
  running,
  onPeek,
  onBar,
  onReset,
}: {
  song: Song;
  levels: number[];
  /** Bars the chosen hands play in. */
  playable: boolean[];
  peeking: boolean;
  running: boolean;
  onPeek: (on: boolean) => void;
  onBar: (index: number) => void;
  onReset: () => void;
}) {
  const total = playable.filter(Boolean).length;
  const known = levels.filter((l, i) => playable[i] && l >= KNOWN).length;
  return (
    <div className="memo-strip">
      <span className="memo-count">
        🧠 <b>{known}</b> of {total} bars by heart
      </span>
      <div className="memo-bars" role="group" aria-label="Bars">
        {song.measures.map((m, i) =>
          playable[i] ? (
            <button
              key={i}
              className={`memo-bar m${levels[i]}`}
              title={`${m.number ? `Bar ${m.number}` : 'Pickup'}: ${LEVEL_TEXT[levels[i]]}`}
              aria-label={`${m.number ? `Bar ${m.number}` : 'Pickup'}: ${LEVEL_TEXT[levels[i]]}`}
              onClick={() => onBar(i)}
            />
          ) : null,
        )}
      </div>
      <button
        className={`btn small ${peeking ? 'on' : ''}`}
        title="Hold to see the hidden notes (or hold Shift). A bar you peek at doesn't fade further."
        onPointerDown={() => onPeek(true)}
        onPointerUp={() => onPeek(false)}
        onPointerLeave={() => onPeek(false)}
        onPointerCancel={() => onPeek(false)}
      >
        👁 Hold to peek
      </button>
      <button className="btn ghost small" disabled={running || !levels.some((l) => l > 0)} onClick={onReset}>
        Show all again
      </button>
    </div>
  );
}
