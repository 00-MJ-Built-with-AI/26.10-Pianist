import { useState } from 'react';
import type { Report } from '../engine/types';
import { downloadFile, safeFileName } from '../music/export';
import type { Song } from '../music/types';
import { activeProfile, DEFAULT_PROFILE } from '../store/profiles';
import { loadPref, savePref } from '../store/settings';
import { SHARE_EXT, songsFor, writeShare, type Shared } from '../store/share';
import { Dialog } from './bits';

/** The name the other person sees. */
export function shareName(): string {
  const me = activeProfile();
  return loadPref('shareName', me.name === DEFAULT_PROFILE.name ? '' : me.name);
}

/** Hands the file to the device's share sheet where that works, and saves it otherwise. */
export async function sendShared(s: Shared, fileName: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const name = `${safeFileName(fileName)}.${SHARE_EXT}`;
  const content = writeShare(s);
  const file = new File([content], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // not allowed for this kind of file: save it instead
    }
  }
  downloadFile(content, name, 'application/json');
  return 'saved';
}

export function ShareDialog({ report, song, onClose }: { report: Report; song: Song | null; onClose: () => void }) {
  const [name, setName] = useState(shareName);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const carries = song ? songsFor([song.id], [song])[0] ?? null : null;
  return (
    <Dialog title="Share this performance" onClose={onClose}>
      {done ? (
        <p>The file is in your downloads. Send it by e-mail or in a chat. The other person opens it with Import on Pianist’s Library page.</p>
      ) : (
        <div className="form column">
          <p className="muted small">Makes one file with everything you played, the report{carries ? ' and the piece itself' : ''}. It opens in anyone’s Pianist.</p>
          <label>
            Your name
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Message (optional)
            <textarea rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
        </div>
      )}
      <div className="report-actions">
        <span className="spacer" />
        <button className="btn" onClick={onClose}>
          {done ? 'Close' : 'Cancel'}
        </button>
        {!done && (
          <button
            className="btn primary"
            onClick={async () => {
              savePref('shareName', name.trim());
              const r = await sendShared({ kind: 'performance', from: name.trim(), made: Date.now(), message: message.trim(), song: carries, report }, `${report.songTitle}${name.trim() ? ` - ${name.trim()}` : ''}`);
              if (r === 'saved') setDone(true);
              else if (r === 'shared') onClose();
            }}
          >
            Make the file
          </button>
        )}
      </div>
    </Dialog>
  );
}
