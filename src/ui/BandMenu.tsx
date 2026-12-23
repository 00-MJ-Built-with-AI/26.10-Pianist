import { BAND_STYLES, type BandStyle, type DuetPart } from '../music/band';
import { micState } from '../input/mic/mic';
import { updateSettings, useSettings } from '../store/settings';
import { Pick, Popover } from './bits';

/** The backing band's controls: style, instruments and volume. */
export function BandControls({ suggested }: { suggested: BandStyle }) {
  const s = useSettings();
  const b = s.band;
  const set = (patch: Partial<typeof b>) => updateSettings({ band: { ...b, ...patch } });
  const style = b.style === 'auto' ? suggested : b.style;
  return (
    <>
      <label className="opt">
        <span>Style</span>
        <select value={b.style} onChange={(e) => set({ style: e.target.value as BandStyle | 'auto' })}>
          <option value="auto">Suits the piece ({BAND_STYLES[suggested].label})</option>
          {(Object.keys(BAND_STYLES) as BandStyle[]).map((k) => (
            <option key={k} value={k}>
              {BAND_STYLES[k].label}
            </option>
          ))}
        </select>
      </label>
      <div className="muted small">{BAND_STYLES[style].hint}.</div>
      {(['drums', 'bass', 'chords'] as const).map((p) => (
        <label key={p} className="opt check">
          <input type="checkbox" checked={b[p]} onChange={(e) => set({ [p]: e.target.checked })} />
          <span>{p[0].toUpperCase() + p.slice(1)}</span>
        </label>
      ))}
      <label className="opt">
        <span>Band volume</span>
        <input type="range" min={0} max={1} step={0.05} value={s.bandVolume} onChange={(e) => updateSettings({ bandVolume: Number(e.target.value) })} />
      </label>
      {micState().state === 'on' && !s.headphones && <div className="small warn-text">With the microphone on, use headphones so it hears only your piano.</div>}
    </>
  );
}

export function BandMenu({ suggested, disabled }: { suggested: BandStyle; disabled?: boolean }) {
  const s = useSettings();
  const on = s.band.on || s.duet !== 'off';
  return (
    <Popover label="🥁 Play along" title="Band & duet partner" on={on} disabled={disabled}>
      <label className="opt check">
        <input type="checkbox" checked={s.band.on} onChange={(e) => updateSettings({ band: { ...s.band, on: e.target.checked } })} />
        <b>Backing band</b>
      </label>
      {s.band.on && <BandControls suggested={suggested} />}
      <hr />
      <b>Duet partner</b>
      <div className="muted small">Pianist sits next to you and adds a second player's part. It follows your tempo in Practice and waits with you in Learn.</div>
      <Pick<DuetPart>
        value={s.duet}
        options={[
          ['off', 'Off'],
          ['bass', 'Low notes'],
          ['chords', 'High chords'],
          ['both', 'Both'],
        ]}
        onChange={(v) => updateSettings({ duet: v })}
      />
      <div className="muted small">To have Pianist play one of your own hands instead, choose Left or Right under “You play”.</div>
    </Popover>
  );
}
