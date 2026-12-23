import { useEffect, useState } from 'react';
import type { Report } from '../engine/types';
import { dayKey, listSessions } from '../store/db';
import { daysBetween, PHASES, readiness, recitalDays, type Recital } from '../store/recital';
import { loadPref, savePref } from '../store/settings';
import { ToolHead } from './bits';
import type { ToolProps } from './tools';

const show = (key: string, long = false) => new Date(`${key}T12:00`).toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });

/** A date for a piece: a goal for every day until then, and a countdown. */
export function RecitalPlanner({ songs, onExit, onPlay }: ToolProps) {
  const [list, setList] = useState<Recital[]>(() => loadPref('recitals', []));
  const [sessions, setSessions] = useState<Report[]>([]);
  const today = dayKey();
  const later = new Date();
  later.setDate(later.getDate() + 28);
  const [form, setForm] = useState({ songId: '', date: dayKey(later), event: '' });
  const [all, setAll] = useState<string | null>(null);
  useEffect(() => {
    listSessions(Infinity)
      .then(setSessions)
      .catch(() => {});
  }, []);
  const store = (next: Recital[]) => {
    const sorted = [...next].sort((a, b) => (a.date < b.date ? -1 : 1));
    setList(sorted);
    savePref('recitals', sorted);
  };
  const add = () => {
    const song = songs.find((s) => s.id === form.songId);
    if (!song || form.date <= today) return;
    store([...list, { id: `rc-${Date.now().toString(36)}`, songId: song.id, title: song.title, date: form.date, created: today, ...(form.event.trim() && { event: form.event.trim() }) }]);
    setForm({ ...form, songId: '', event: '' });
  };
  return (
    <div className="ear tool">
      <ToolHead title="Recital planner" onExit={onExit} />
      <section className="ex-card">
        <p className="muted">Choose a piece and the day you want to play it for people. Pianist splits the time into learning, joining hands, polishing and performing, and puts today’s goal on your Library page.</p>
        <div className="form">
          <label>
            Piece
            <select value={form.songId} onChange={(e) => setForm({ ...form, songId: e.target.value })}>
              <option value="">Choose…</option>
              {songs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input type="date" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label>
            Occasion (optional)
            <input value={form.event} maxLength={50} placeholder="Grandma’s birthday" onChange={(e) => setForm({ ...form, event: e.target.value })} />
          </label>
          <button className="btn primary" disabled={!form.songId || !form.date || form.date <= today} onClick={add}>
            Make the plan
          </button>
        </div>
      </section>
      {!list.length && <div className="empty muted">No recital planned yet.</div>}
      {list.map((r) => {
        const song = songs.find((s) => s.id === r.songId);
        const left = daysBetween(today, r.date);
        const days = song ? recitalDays(r, song) : [];
        const now = days.find((d) => d.key === today);
        const ready = song ? readiness(song, sessions, new Date()) : null;
        return (
          <section key={r.id} className="ex-card recital">
            <div className="recital-head">
              <div className="days-left">
                <b>{Math.max(0, left)}</b>
                <span className="muted small">{left === 1 ? 'day to go' : left > 1 ? 'days to go' : left === 0 ? 'today!' : 'it’s over'}</span>
              </div>
              <div>
                <h3>{r.title}</h3>
                <div className="muted small">
                  {r.event && `${r.event} · `}
                  {show(r.date, true)}
                </div>
              </div>
              <span className="spacer" />
              <button className="icon-btn" aria-label={`Delete the plan for ${r.title}`} onClick={() => window.confirm(`Delete the plan for “${r.title}”?`) && store(list.filter((x) => x.id !== r.id))}>
                ✕
              </button>
            </div>
            {!song && <div className="muted">This piece is no longer in your library.</div>}
            {song && left >= 0 && (
              <>
                {ready && (
                  <div>
                    <div className="goal-bar" role="img" aria-label={`${ready.score}% ready`}>
                      <span style={{ width: `${ready.score}%` }} />
                    </div>
                    <div className="muted small">
                      {ready.score}% ready · {Math.round(ready.coverage * 100)}% of the bars go well{ready.best !== null ? ` · best performance ${ready.best}` : ' · not performed yet'} (last two weeks)
                    </div>
                  </div>
                )}
                {now && (
                  <div className="recital-today">
                    <div>
                      <div className="muted small">Today · {PHASES[now.phase].name}</div>
                      <b>{now.title}</b>
                      <div className="muted small">{now.detail}</div>
                    </div>
                    <span className="spacer" />
                    <button className="btn primary" onClick={() => onPlay(song, now.preset)}>
                      ▶ Practise
                    </button>
                  </div>
                )}
                {left === 0 && <div>Play it once calmly, then enjoy it. Good luck!</div>}
                <button className="btn ghost" aria-expanded={all === r.id} onClick={() => setAll(all === r.id ? null : r.id)}>
                  {all === r.id ? 'Hide the whole plan' : 'Show the whole plan'}
                </button>
                {all === r.id && (
                  <ol className="recital-days">
                    {days.map((d) => (
                      <li key={d.key} className={d.key === today ? 'now' : d.key < today ? 'past' : ''}>
                        <span className="muted small">{show(d.key)}</span>
                        <span className={`phase ${d.phase}`}>{PHASES[d.phase].name}</span>
                        <span>{d.title}</span>
                        <span className="muted small">{d.detail}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
