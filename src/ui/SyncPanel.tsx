import { useEffect, useState } from 'react';
import { loadGoogle } from '../sync/google';
import { disconnect, syncNow, useSync } from '../sync/sync';

function ago(t: number): string {
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Settings: connect this device to the copy in the player's own Google Drive. */
export function SyncPanel() {
  const s = useSync();
  const [msg, setMsg] = useState<string | null>(null);
  // Have Google's script ready, so the click can open its window straight away.
  useEffect(() => void loadGoogle().catch(() => {}), []);

  const stop = async (erase: boolean) => {
    if (erase && !window.confirm('Delete the copy in your Google Drive? This can’t be undone. What is on this device stays.')) return;
    setMsg(null);
    try {
      await disconnect(erase);
      setMsg(erase ? 'The copy in Drive is deleted and syncing is off.' : 'Syncing is off on this device. The copy in Drive is still there.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="sync-panel">
      <p className="muted small">
        Use the same songs, lists, progress and settings on every device. They are kept in a hidden folder in your own Google Drive that only Pianist can
        open; it can’t see your other files. Microphone and piano settings stay separate on each device.
      </p>
      <div className="rec-controls">
        <button className="btn primary" disabled={s.busy} onClick={() => void syncNow()}>
          {s.busy ? 'Syncing…' : !s.on ? '☁ Connect Google Drive' : s.needsSignIn ? '☁ Sign in and sync' : '☁ Sync now'}
        </button>
        {s.on && (
          <>
            <button className="btn" disabled={s.busy} onClick={() => void stop(false)}>
              Stop syncing here
            </button>
            <button className="btn ghost danger" disabled={s.busy} onClick={() => void stop(true)}>
              Delete the copy in Drive
            </button>
          </>
        )}
      </div>
      {s.on && !s.error && (
        <p className="muted small">
          {s.lastAt ? `Last synced ${ago(s.lastAt)}.` : 'Not synced yet.'}{' '}
          {s.lastResult && (s.lastResult.received || s.lastResult.sent) ? `${s.lastResult.received} changes received, ${s.lastResult.sent} sent. ` : ''}
          Pianist syncs after each practice run. Google asks for a new sign-in about once an hour; the ☁ button at the top does it in one click.
        </p>
      )}
      {s.error && <div className="error">{s.error}</div>}
      {msg && <div className="notice">{msg}</div>}
    </div>
  );
}

/** Header: shows that syncing is on, and signs in again when Google asks for it. */
export function SyncButton() {
  const s = useSync();
  if (!s.on) return null;
  const attention = s.needsSignIn || !!s.error;
  const title = s.busy ? 'Syncing with Google Drive…' : s.error ? s.error : s.needsSignIn ? 'Click to sign in to Google and sync' : `Synced ${s.lastAt ? ago(s.lastAt) : ''}. Click to sync now.`;
  return (
    <button className={`chip-btn sync-btn ${attention ? 'attention' : ''}`} disabled={s.busy} onClick={() => void syncNow()} title={title}>
      ☁ {s.busy ? 'Syncing…' : attention ? 'Sync' : 'Synced'}
    </button>
  );
}
