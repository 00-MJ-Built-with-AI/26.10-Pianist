import { useEffect, useState, type ComponentProps } from 'react';
import { MODE_LABELS, type Report } from '../engine/types';
import type { Song } from '../music/types';
import { dayKey, deleteSession, listBests, listDays, listSessions, streak, type Best, type Day } from '../store/db';
import { closestRun, goalsOf, goalsText, listTargets, type Target } from '../store/targets';
import { minutesText as minutes } from '../store/week';
import type { PlayerPreset } from './Player';
import { ChallengeCard, Milestones } from './Achievements';
import { ReportView } from './Report';
import { GoalBars, TargetDialog } from './Targets';
import { deleteTake, getTake } from '../store/takes';
import { TakeList } from './Takes';
import { WeekSection } from './WeekReport';

const WEEKS = 15;

export function Progress({ songs, weeksAgo = 0, challenge, onOpenSong }: { songs: Song[]; weeksAgo?: number; challenge: ComponentProps<typeof ChallengeCard> | null; onOpenSong: (s: Song, preset?: PlayerPreset) => void }) {
  const [sessions, setSessions] = useState<Report[] | null>(null);
  const [days, setDays] = useState<Day[]>([]);
  const [bests, setBests] = useState<Best[]>([]);
  const [open, setOpen] = useState<Report | null>(null);
  const [targets, setTargets] = useState<Target[]>(listTargets);
  const [editing, setEditing] = useState<Target | null>(null);

  const load = () => {
    setTargets(listTargets());
    Promise.all([listSessions(Infinity), listDays(), listBests()])
      .then(([s, d, b]) => {
        setBests(b);
        setSessions(s);
        setDays(d);
      })
      .catch(() => setSessions([]));
  };
  useEffect(load, []);

  const byDate = new Map(days.map((d) => [d.date, d]));
  const today = byDate.get(dayKey())?.seconds ?? 0;
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 6);
  const week = days.filter((d) => d.date >= dayKey(weekAgo)).reduce((a, d) => a + d.seconds, 0);

  // Calendar: columns are weeks (oldest first), rows Monday–Sunday.
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - ((end.getDay() + 6) % 7) - (WEEKS - 1) * 7);
  const cells: Array<{ key: string; sec: number; future: boolean }> = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = dayKey(d);
    cells.push({ key, sec: byDate.get(key)?.seconds ?? 0, future: d > end });
  }
  const level = (sec: number) => (sec <= 0 ? 0 : sec < 300 ? 1 : sec < 900 ? 2 : sec < 1800 ? 3 : 4);

  return (
    <div className="progress">
      <div className="tiles">
        <div className="tile">
          <b>{streak(days)}</b>
          <span>day streak</span>
        </div>
        <div className="tile">
          <b>{minutes(today)}</b>
          <span>today</span>
        </div>
        <div className="tile">
          <b>{minutes(week)}</b>
          <span>last 7 days</span>
        </div>
        <div className="tile">
          <b>{sessions?.length ?? '…'}</b>
          <span>sessions</span>
        </div>
      </div>

      {challenge && <ChallengeCard {...challenge} />}

      {sessions && <WeekSection sessions={sessions} days={days} targets={targets} songs={songs} weeksAgo={weeksAgo} onOpenSong={onOpenSong} />}

      <section>
        <h2>Practice calendar</h2>
        <div className="calendar" style={{ gridTemplateColumns: `repeat(${WEEKS}, 1fr)` }}>
          {cells.map((c) => (
            <span
              key={c.key}
              className={`cal l${level(c.sec)} ${c.future ? 'future' : ''}`}
              title={`${c.key}: ${c.sec ? minutes(c.sec) : 'no practice'}`}
            />
          ))}
        </div>
        <div className="muted small">A day counts towards the streak after one minute of practice.</div>
      </section>

      {sessions && <Milestones history={{ sessions, days, bests, songs }} />}

      <section>
        <h2>Targets</h2>
        {!targets.length && <div className="empty muted">No targets yet. Open a piece and press 🎯 Target to set a score, accuracy or tempo to aim for.</div>}
        {targets.map((t) => {
          const song = songs.find((s) => s.id === t.songId) ?? null;
          const best = closestRun(t, sessions ?? [], song);
          return (
            <div key={t.songId} className="target-item">
              <div className="target-item-head">
                <b>{song?.title ?? t.title}</b>
                <span className={t.reachedAt ? 'chip chip-good' : 'chip'}>
                  {t.reachedAt ? `🎯 Reached ${new Date(t.reachedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'In progress'}
                </span>
                <span className="spacer" />
                {song && (
                  <>
                    <button className="btn" onClick={() => setEditing(t)}>
                      Change
                    </button>
                    <button className="btn primary" onClick={() => onOpenSong(song)}>
                      Practise
                    </button>
                  </>
                )}
              </div>
              {best ? <GoalBars goals={goalsOf(t, best)} /> : <div className="muted small">Aim: {goalsText(t)}. No run of the whole piece yet.</div>}
            </div>
          );
        })}
        {targets.length > 0 && <div className="muted small">The bars show your closest run so far.</div>}
      </section>

      <TakeList />

      <section>
        <h2>Session history</h2>
        {sessions === null ? (
          <div className="muted">Loading…</div>
        ) : sessions.length === 0 ? (
          <div className="empty muted">No sessions yet. Open a song and press Start.</div>
        ) : (
          <table className="history">
            <thead>
              <tr>
                <th>When</th>
                <th>Song</th>
                <th>Mode</th>
                <th>Tempo</th>
                <th>Score</th>
                <th>Time</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sessions.slice(0, 200).map((r) => (
                <tr key={r.id} onClick={() => setOpen(r)}>
                  <td>{new Date(r.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td>{r.songTitle}</td>
                  <td>
                    {MODE_LABELS[r.mode]}
                    <span className="muted small"> · {r.hands.length === 2 ? 'both' : r.hands[0] === 'R' ? 'RH' : 'LH'}</span>
                  </td>
                  <td>{Math.round(r.rate * 100)}%</td>
                  <td>
                    <b>{r.score}</b> <span className="gold">{'★'.repeat(r.stars)}</span>
                    {!r.completed && <span className="muted small"> (partial)</span>}
                  </td>
                  <td>{minutes(r.durationSec)}</td>
                  <td>
                    <button
                      className="icon-btn"
                      title="Delete"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await deleteSession(r.id);
                        const take = await getTake(r.id).catch(() => undefined);
                        if (take && !take.keep) await deleteTake(r.id);
                        load();
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {editing && (
        <TargetDialog
          song={songs.find((s) => s.id === editing.songId)!}
          target={editing}
          onClose={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {open && <ReportView report={open} song={songs.find((s) => s.id === open.songId) ?? null} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}
