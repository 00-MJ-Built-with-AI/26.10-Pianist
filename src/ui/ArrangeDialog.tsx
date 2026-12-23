import { useMemo, useRef, useState } from 'react';
import { arrange, difficulty, lacksLeftHand, PRESETS, type Arrangement } from '../music/arrange';
import { ACCOMP_LABEL, type AccompStyle } from '../music/chords';
import type { Song } from '../music/types';
import { Dialog, Pick } from './bits';
import type { ScoreHandle } from './ScoreView';
import { useSongPreview } from './usePreview';

const STYLES = Object.entries(ACCOMP_LABEL).filter(([k]) => k !== 'comp') as Array<[AccompStyle, string]>;
const same = (a: Arrangement, b: Arrangement) => a.left === b.left && a.right === b.right && a.rhythm === b.rhythm;

/** Makes an easier version of a piece, or writes a left hand for it. The original is never changed. */
export function ArrangeDialog({ song, onClose, onMake }: { song: Song; onClose: () => void; onMake: (s: Song) => void }) {
  const bare = lacksLeftHand(song);
  const [a, setA] = useState<Arrangement>(bare ? { right: 'keep', left: song.timeSig[0] % 3 === 0 ? 'waltz' : 'broken', rhythm: 'keep' } : PRESETS.light.a);
  const made = useMemo(() => arrange(song, a), [song, a]);
  const noScore = useRef<ScoreHandle | null>(null);
  const { playing, toggle, stop } = useSongPreview(noScore);
  const set = (patch: Partial<Arrangement>) => {
    stop();
    setA({ ...a, ...patch });
  };
  const easier = difficulty(song) - difficulty(made);
  const count = (s: Song, h: 'R' | 'L') => s.notes.filter((n) => n.hand === h).length;
  const preset = Object.values(PRESETS).find((p) => same(p.a, a));
  const suffix = bare && a.right === 'keep' ? 'with left hand' : a.left === 'none' ? 'tune' : easier > 0.05 ? 'easier' : 'my version';
  const [title, setTitle] = useState<string | null>(null);
  const name = title ?? `${song.title} (${suffix})`;
  return (
    <Dialog title="Make your own version" className="arrange" onClose={onClose}>
      <div className="display-form">
        <p className="muted small">
          A new copy goes into your library; “{song.title}” stays as it is.
        </p>
        {!bare && (
          <div className="tool-grid">
            {Object.values(PRESETS).map((p) => (
              <button key={p.name} className={`tool-tile plain ${same(p.a, a) ? 'on' : ''}`} aria-pressed={same(p.a, a)} onClick={() => set(p.a)}>
                <b>{p.name}</b>
                <span className="muted small">{p.what}</span>
              </button>
            ))}
          </div>
        )}
        <Pick
          label="Right hand"
          value={a.right}
          options={[
            ['keep', 'As written'],
            ['two', 'Thinner chords'],
            ['melody', 'Only the tune'],
          ]}
          onChange={(right) => set({ right })}
        />
        <label className="opt">
          Left hand
          <select value={a.left} onChange={(e) => set({ left: e.target.value as Arrangement['left'] })}>
            {!bare && <option value="keep">As written</option>}
            {!bare && <option value="single">One note at a time</option>}
            <option value="none">None</option>
            <optgroup label="Newly written from the harmony">
              {STYLES.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <Pick
          label="Rhythm"
          value={a.rhythm}
          options={[
            ['keep', 'As written'],
            ['eighths', 'Eighths at most'],
            ['quarters', 'Quarters at most'],
          ]}
          onChange={(rhythm) => set({ rhythm })}
        />
        <div className="muted small">
          Right hand {count(song, 'R')} → {count(made, 'R')} notes, left hand {count(song, 'L')} → {count(made, 'L')}.{' '}
          {preset || easier > 0.05 ? (easier > 1 ? 'Much easier than the original.' : easier > 0.05 ? 'A little easier than the original.' : '') : ''}
        </div>
        <label className="opt">
          Name
          <input value={name} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      <div className="report-actions">
        <button className="btn" onClick={() => void toggle(made)}>
          {playing ? '■ Stop' : '▶ Listen'}
        </button>
        <span className="spacer" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => onMake({ ...made, title: name.trim() || song.title })}>
          Save and open
        </button>
      </div>
    </Dialog>
  );
}
