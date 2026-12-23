import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Report } from '../engine/types';
import { dayKey, listDays, listSessions, type Day } from '../store/db';
import { buildJournal, listNotes, MOODS, saveNote, type JournalDay, type JournalNote, type Mood } from '../store/journal';
import { activeProfile, DEFAULT_PROFILE } from '../store/profiles';
import { minutesText } from '../store/week';
import { ToolHead } from './bits';
import { printPage } from './print';
import type { ToolProps } from './tools';

const dateText = (key: string) => new Date(`${key}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function DayFacts({ day }: { day: JournalDay }) {
  return (
    <>
      {day.played.length > 0 && (
        <ul className="journal-played">
          {day.played.map((p) => (
            <li key={p.title}>
              {p.title} <span className="muted small">
                {p.modes} · {minutesText(p.seconds)}
                {p.best !== null && ` · best ${p.best}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {day.bests.length > 0 && (
        <div className="small">
          ★ New best: {day.bests.map((b) => `${b.title} ${b.from !== null ? `${b.from} → ` : ''}${b.to}`).join(', ')}
        </div>
      )}
    </>
  );
}

/** The practice journal: each day fills in by itself, and there is room for your own words. */
export function Journal({ onExit }: ToolProps) {
  const [data, setData] = useState<{ sessions: Report[]; days: Day[] } | null>(null);
  const [notes, setNotes] = useState<JournalNote[]>(listNotes);
  const [open, setOpen] = useState<string>(dayKey());
  const [limit, setLimit] = useState(14);
  const [printing, setPrinting] = useState(false);
  const today = dayKey();
  useEffect(() => {
    Promise.all([listSessions(Infinity), listDays()])
      .then(([sessions, days]) => setData({ sessions, days }))
      .catch(() => setData({ sessions: [], days: [] }));
  }, []);
  const journal = useMemo(() => {
    const j = buildJournal(data?.sessions ?? [], data?.days ?? [], notes);
    return j[0]?.date === today ? j : [{ date: today, seconds: 0, played: [], bests: [], note: null }, ...j];
  }, [data, notes, today]);
  const write = (date: string, patch: Partial<JournalNote>) => {
    const n = { ...(notes.find((x) => x.date === date) ?? { date }), ...patch };
    saveNote(n);
    setNotes([...notes.filter((x) => x.date !== date), n]);
  };
  const goals = notes.filter((n) => n.goal?.trim() && !n.goalDone).sort((a, b) => (a.date < b.date ? -1 : 1));
  useEffect(() => {
    if (printing) printPage('Practice journal', () => setPrinting(false));
  }, [printing]);
  const me = activeProfile();
  return (
    <div className="ear tool">
      <ToolHead title="Practice journal" onExit={onExit}>
        <span className="spacer" />
        <button className="btn" onClick={() => setPrinting(true)}>
          Print / PDF
        </button>
      </ToolHead>
      {goals.length > 0 && (
        <section className="ex-card">
          <h3>Goals</h3>
          {goals.map((n) => (
            <label key={n.date} className="check">
              <input type="checkbox" checked={false} onChange={() => write(n.date, { goalDone: true })} /> {n.goal} <span className="muted small">({new Date(`${n.date}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})</span>
            </label>
          ))}
        </section>
      )}
      {data &&
        journal.slice(0, limit).map((d) => {
          const editing = open === d.date;
          return (
            <section key={d.date} className="ex-card journal-day">
              <div className="journal-head">
                <h3>{d.date === today ? 'Today' : dateText(d.date)}</h3>
                {d.note?.mood && !editing && <span title={MOODS[d.note.mood][1]}>{MOODS[d.note.mood][0]}</span>}
                <span className="muted small">{d.seconds ? minutesText(d.seconds) : 'No practice'}</span>
                <span className="spacer" />
                <button className="btn ghost" onClick={() => setOpen(editing ? '' : d.date)}>
                  {editing ? 'Done' : d.note ? 'Edit' : 'Add a note'}
                </button>
              </div>
              <DayFacts day={d} />
              {editing ? (
                <div className="journal-edit">
                  <div className="moods" role="group" aria-label="How did it feel?">
                    {(Object.entries(MOODS) as unknown as Array<[string, [string, string]]>).map(([m, [icon, name]]) => {
                      const mood = Number(m) as Mood;
                      return (
                        <button key={m} className={d.note?.mood === mood ? 'on' : ''} aria-pressed={d.note?.mood === mood} aria-label={name} title={name} onClick={() => write(d.date, { mood: d.note?.mood === mood ? undefined : mood })}>
                          {icon}
                        </button>
                      );
                    })}
                  </div>
                  <textarea rows={3} aria-label="Notes" placeholder="What went well? What was hard?" value={d.note?.text ?? ''} onChange={(e) => write(d.date, { text: e.target.value })} />
                  <input aria-label="Goal" placeholder="Next goal, for example: bars 9–12 hands together" value={d.note?.goal ?? ''} maxLength={160} onChange={(e) => write(d.date, { goal: e.target.value, goalDone: false })} />
                </div>
              ) : (
                <>
                  {d.note?.text && <p className="journal-text">{d.note.text}</p>}
                  {d.note?.goal && (
                    <label className="check">
                      <input type="checkbox" checked={!!d.note.goalDone} onChange={(e) => write(d.date, { goalDone: e.target.checked })} /> Goal: {d.note.goal}
                    </label>
                  )}
                </>
              )}
            </section>
          );
        })}
      {journal.length > limit && (
        <button className="btn" onClick={() => setLimit(limit + 30)}>
          Show earlier days
        </button>
      )}
      {printing &&
        createPortal(
          <div className="print-sheet report" aria-hidden="true">
            <header className="report-head">
              <div>
                <div className="eyebrow">{me.name === DEFAULT_PROFILE.name ? 'Practice journal' : `Practice journal · ${me.name}`}</div>
                <h2>
                  {new Date(`${journal[Math.min(limit, journal.length) - 1].date}T12:00`).toLocaleDateString()} – {new Date(`${journal[0].date}T12:00`).toLocaleDateString()}
                </h2>
              </div>
            </header>
            {journal.slice(0, limit).map((d) => (
              <section key={d.date}>
                <h4>
                  {dateText(d.date)} · {d.seconds ? minutesText(d.seconds) : 'no practice'} {d.note?.mood && MOODS[d.note.mood][0]}
                </h4>
                <DayFacts day={d} />
                {d.note?.text && <p className="journal-text">{d.note.text}</p>}
                {d.note?.goal && (
                  <div>
                    {d.note.goalDone ? '☑' : '☐'} {d.note.goal}
                  </div>
                )}
              </section>
            ))}
            <div className="print-foot">Made with Pianist</div>
          </div>,
          document.body,
        )}
    </div>
  );
}
