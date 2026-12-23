import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { listBests, listDays, listSessions, type Best, type Day } from '../store/db';
import { certificates, type Certificate } from '../store/certificates';
import { activeProfile, DEFAULT_PROFILE } from '../store/profiles';
import { loadPref, savePref } from '../store/settings';
import { ToolHead } from './bits';
import { printPage } from './print';
import type { ToolProps } from './tools';

const ICON: Record<Certificate['kind'], string> = { exam: '🎓', stars: '★★★', streak: '🔥', reading: '📖' };

function Paper({ c, name }: { c: Certificate; name: string }) {
  return (
    <div className="cert">
      <div className="cert-in">
        <div className="cert-top">Certificate</div>
        <div className="cert-icon" aria-hidden>
          {ICON[c.kind]}
        </div>
        <div className="cert-line">This certifies that</div>
        <div className="cert-name">{name}</div>
        <div className="cert-line">{c.text}.</div>
        <div className="cert-foot">
          <span>
            <b>{new Date(c.date ?? Date.now()).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</b>
            Date
          </span>
          <span>
            <b>&nbsp;</b>
            Teacher or parent
          </span>
        </div>
      </div>
    </div>
  );
}

/** Printable certificates for exams, three stars, long streaks and reading levels. */
export function Certificates({ songs, onExit }: ToolProps) {
  const me = activeProfile();
  const [data, setData] = useState<{ bests: Best[]; days: Day[]; titles: Map<string, string> } | null>(null);
  const [name, setName] = useState<string>(() => loadPref('certName', me.name === DEFAULT_PROFILE.name ? '' : me.name));
  const [open, setOpen] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    Promise.all([listBests(), listDays(), listSessions(Infinity)])
      .then(([bests, days, s]) => setData({ bests, days, titles: new Map(s.map((r) => [r.songId, r.songTitle])) }))
      .catch(() => setData({ bests: [], days: [], titles: new Map() }));
  }, []);
  const list = useMemo(() => (data ? certificates({ ...data, songs, exams: loadPref('exams', []), reading: loadPref('sightTests', []) }) : []), [data, songs]);
  const shown = list.find((c) => c.id === open) ?? list[0];
  useEffect(() => {
    if (printing) printPage(`Certificate ${shown?.headline ?? ''}`, () => setPrinting(false));
  }, [printing, shown]);
  return (
    <div className="ear tool">
      <ToolHead title="Certificates" onExit={onExit} />
      {data && !list.length && (
        <div className="empty muted">Nothing to print yet. You get a certificate for passing a mock exam, three stars on a piece, seven days in a row, or a reading level of 2 or more.</div>
      )}
      {shown && (
        <section className="ex-card">
          <div className="form">
            <label>
              Certificate
              <select value={shown.id} onChange={(e) => setOpen(e.target.value)}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.headline}
                    {c.date ? ` (${new Date(c.date).toLocaleDateString()})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Name on it
              <input
                value={name}
                maxLength={40}
                placeholder="Your name"
                onChange={(e) => {
                  setName(e.target.value);
                  savePref('certName', e.target.value);
                }}
              />
            </label>
            <button className="btn primary" disabled={!name.trim()} onClick={() => setPrinting(true)}>
              Print / PDF
            </button>
          </div>
          <Paper c={shown} name={name.trim() || '…'} />
        </section>
      )}
      {printing &&
        shown &&
        createPortal(
          <div className="print-sheet certificate" aria-hidden="true">
            <Paper c={shown} name={name.trim()} />
          </div>,
          document.body,
        )}
    </div>
  );
}
