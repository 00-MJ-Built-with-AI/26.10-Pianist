import { Fragment, useEffect, useState } from 'react';
import { isPianoKey } from '../input/keyboard';
import { assign, keyName, keyOf, refusal, SHORTCUTS, type ShortcutAction } from '../input/shortcuts';
import { updateSettings, useSettings } from '../store/settings';

const GROUPS = [...new Set(SHORTCUTS.map((s) => s.group))];

/** Settings: choose the computer key for each action. */
export function ShortcutSettings() {
  const own = useSettings().shortcuts;
  const [learning, setLearning] = useState<ShortcutAction | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!learning) return;
    const onKey = (e: KeyboardEvent) => {
      // The key is being chosen: it must not also play a note or press a button.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') {
        setLearning(null);
        setNote(null);
        return;
      }
      const no = refusal(e.code);
      if (no) {
        setNote(no);
        return;
      }
      const before = SHORTCUTS.find((s) => s.action !== learning && keyOf(s.action, own) === e.code);
      updateSettings({ shortcuts: assign(own, learning, e.code) });
      setNote(
        before
          ? `${keyName(e.code)} was “${before.label}”, which has no key now.`
          : isPianoKey(e.code)
            ? `${keyName(e.code)} no longer plays a piano note.`
            : null,
      );
      setLearning(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [learning, own]);

  return (
    <>
      <p className="muted small">
        For the practice screen. Press <kbd>?</kbd> there to see your keys. Escape always stops. A to P play the piano, and Z and X change the octave;
        a key you choose here stops doing that.
      </p>
      {note && <div className="notice" role="status">{note}</div>}
      {GROUPS.map((g) => (
        <Fragment key={g}>
          <h3>{g}</h3>
          <div className="shortcut-grid">
            {SHORTCUTS.filter((s) => s.group === g).map((s) => {
              const key = keyOf(s.action, own);
              return (
                <div key={s.action} className="shortcut-row">
                  <span>{s.label}</span>
                  <button
                    className={`key-btn ${learning === s.action ? 'learning' : ''} ${key ? '' : 'unset'}`}
                    onClick={() => {
                      setNote(null);
                      setLearning(learning === s.action ? null : s.action);
                    }}
                    aria-label={`${s.label}: ${keyName(key)}. Change`}
                  >
                    {learning === s.action ? 'Press a key…' : keyName(key)}
                  </button>
                  <button
                    className="icon-btn"
                    style={{ visibility: key ? 'visible' : 'hidden' }}
                    onClick={() => updateSettings({ shortcuts: assign(own, s.action, null) })}
                    title="No key for this"
                    aria-label={`No key for ${s.label}`}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </Fragment>
      ))}
      {Object.keys(own).length > 0 && (
        <button
          className="btn"
          onClick={() => {
            updateSettings({ shortcuts: {} });
            setNote(null);
          }}
        >
          Back to the original keys
        </button>
      )}
    </>
  );
}

/** Practice screen: the keys that are set, at a glance. */
export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const own = useSettings().shortcuts;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
        <h2>Keyboard shortcuts</h2>
        <div className="shortcut-help">
          {SHORTCUTS.filter((s) => keyOf(s.action, own)).map((s) => (
            <div key={s.action} className="shortcut-row">
              <span>{s.label}</span>
              <kbd>{keyName(keyOf(s.action, own))}</kbd>
            </div>
          ))}
          <div className="shortcut-row">
            <span>Stop, or close the report</span>
            <kbd>Esc</kbd>
          </div>
        </div>
        <p className="muted small">Change them in Settings → Keyboard shortcuts.</p>
        <footer className="report-actions">
          <span className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
