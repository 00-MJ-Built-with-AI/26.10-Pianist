import { useEffect, useMemo, useRef, useState } from 'react';
import { canCapture, type CaptureSource } from '../audio/capture';
import { downloadFile, safeFileName } from '../music/export';
import { deleteTake, extensionOf, getTake, listTakes, setKeep, TAKES_EVENT, type Take } from '../store/takes';
import { updateSettings, useSettings } from '../store/settings';
import { Pick, Popover } from './bits';

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${`${Math.round(sec) % 60}`.padStart(2, '0')}`;

export async function saveTakeAsFile(t: Take): Promise<void> {
  const day = new Date(t.date).toISOString().slice(0, 10);
  downloadFile(new Uint8Array(await t.blob.arrayBuffer()), `${safeFileName(t.title)} ${day}.${extensionOf(t.type)}`, t.type);
}

/** One recording: play it, keep it, save it as a file or delete it. */
export function TakeRow({ take, showTitle }: { take: Take; showTitle?: boolean }) {
  const url = useMemo(() => URL.createObjectURL(take.blob), [take.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const audio = useRef<HTMLAudioElement>(null);
  return (
    <div className="take">
      {showTitle && (
        <div className="take-title">
          <b>{take.title}</b>
          <span className="muted small">
            {new Date(take.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {clock(take.durationSec)} · {mb(take.size)}
          </span>
        </div>
      )}
      <audio
        ref={audio}
        controls
        preload="metadata"
        src={url}
        aria-label={`Recording of ${take.title}`}
        onLoadedMetadata={() => {
          // Browser recordings don't carry their length; jumping to the end makes the browser work it out.
          const a = audio.current;
          if (!a || a.duration !== Infinity) return;
          const back = () => {
            a.currentTime = 0;
            a.removeEventListener('timeupdate', back);
          };
          a.addEventListener('timeupdate', back);
          a.currentTime = 1e7;
        }}
      />
      <div className="take-actions">
        <button className="btn small-btn" onClick={() => void saveTakeAsFile(take)}>
          ⤓ Save as file
        </button>
        <button className={`btn small-btn toggle ${take.keep ? 'on' : ''}`} aria-pressed={take.keep} onClick={() => void setKeep(take.id, !take.keep)} title="Kept recordings are never removed to make room">
          {take.keep ? '📌 Kept' : '📌 Keep'}
        </button>
        <button
          className="icon-btn"
          aria-label={`Delete the recording of ${take.title}`}
          title="Delete this recording"
          onClick={() => window.confirm('Delete this recording? It can’t be brought back.') && void deleteTake(take.id)}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

/** The sound recording that goes with a report, if there is one. */
export function TakeForReport({ id }: { id: string }) {
  const [take, setTake] = useState<Take | null>(null);
  useEffect(() => {
    const load = () => void getTake(id).then((t) => setTake(t ?? null), () => {});
    load();
    window.addEventListener(TAKES_EVENT, load);
    return () => window.removeEventListener(TAKES_EVENT, load);
  }, [id]);
  if (!take) return null;
  return (
    <section>
      <h4>
        Sound recording <span className="muted">{clock(take.durationSec)} · {mb(take.size)}</span>
      </h4>
      <TakeRow take={take} />
    </section>
  );
}

/** Every recording, on the Progress page. */
export function TakeList() {
  const s = useSettings();
  const [takes, setTakes] = useState<Take[]>([]);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const load = () => void listTakes().then(setTakes, () => {});
    load();
    window.addEventListener(TAKES_EVENT, load);
    return () => window.removeEventListener(TAKES_EVENT, load);
  }, []);
  const used = takes.reduce((a, t) => a + t.size, 0);
  return (
    <section>
      <h2>
        Recordings {takes.length > 0 && <span className="muted small">{takes.length} · {mb(used)} of {s.audioLimitMB} MB</span>}
      </h2>
      {!takes.length && <div className="empty muted">No recordings yet. Open a piece and press ⏺ Record sound to record your piano while you play.</div>}
      {(more ? takes : takes.slice(0, 5)).map((t) => (
        <TakeRow key={t.id} take={t} showTitle />
      ))}
      {takes.length > 5 && (
        <button className="btn ghost" onClick={() => setMore(!more)}>
          {more ? 'Show fewer' : `Show all ${takes.length}`}
        </button>
      )}
      {takes.length > 0 && <div className="muted small">They stay on this device only. When space runs low the oldest are removed; recordings marked 📌 Keep never are.</div>}
    </section>
  );
}

export function RecordMenu({ disabled }: { disabled?: boolean }) {
  const s = useSettings();
  if (!canCapture()) return null;
  return (
    <Popover label="⏺ Record sound" title="Record the sound" on={s.recordAudio !== 'off'} disabled={disabled}>
      <Pick<'off' | CaptureSource>
        value={s.recordAudio}
        options={[
          ['off', 'Off'],
          ['mic', 'My piano'],
          ['app', 'Pianist'],
          ['both', 'Both'],
        ]}
        onChange={(v) => updateSettings({ recordAudio: v })}
      />
      <div className="muted small">
        {s.recordAudio === 'off' && 'Records the real sound of every run, next to the notes Pianist already remembers.'}
        {s.recordAudio === 'mic' && 'Uses the microphone, so it records your real piano (and the room). Best for an acoustic piano, or a digital one playing through its own speakers.'}
        {s.recordAudio === 'app' && 'Records what Pianist plays: your notes when they sound through Pianist, the other hand and the band.'}
        {s.recordAudio === 'both' && 'The microphone together with everything Pianist plays. Use headphones, or Pianist is heard twice.'}
      </div>
      <div className="muted small">Find your recordings in each report and on the Progress page. They stay on this device.</div>
    </Popover>
  );
}
