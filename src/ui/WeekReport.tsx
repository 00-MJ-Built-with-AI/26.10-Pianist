import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import { type Day } from '../store/db';
import { getChallenge } from '../store/achievements';
import { challengeText } from '../store/challenge';
import { activeProfile, DEFAULT_PROFILE } from '../store/profiles';
import { loadPref, savePref, useSettings } from '../store/settings';
import type { Target } from '../store/targets';
import { minutesText, weekKey, weekNotes, weekReport, type WeekExam, type WeekReport } from '../store/week';
import type { PlayerPreset } from './Player';
import { printPage } from './print';

const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The week's challenge, if it was finished. */
function challengeDone(weeksAgo: number): string | undefined {
  const c = getChallenge(new Date(), -weeksAgo);
  return c?.doneAt ? challengeText(c.pick).title : undefined;
}

function range(w: WeekReport): string {
  const day = (d: Date, year = false) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  return `${day(w.from)} – ${day(w.to, true)}`;
}

/** Minutes per day, with the daily goal as a line. */
function DayBars({ week, goalMin }: { week: WeekReport; goalMin: number }) {
  const top = Math.max(goalMin * 1.25, ...week.days.map((d) => d.seconds / 60), 1);
  return (
    <div className="week-chart">
      <div className="week-bars">
        <span className="week-goal" style={{ bottom: `${(goalMin / top) * 100}%` }}>
          <span>Goal {goalMin} min</span>
        </span>
        {week.days.map((d, i) => (
          <div key={d.key} className="week-bar" title={`${NAMES[i]}: ${d.future ? 'still to come' : d.seconds ? minutesText(d.seconds) : 'no practice'}`}>
            {d.seconds > 0 && <b>{Math.max(1, Math.round(d.seconds / 60))}</b>}
            <span style={{ height: `${(d.seconds / 60 / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="week-names">
        {week.days.map((d, i) => (
          <span key={d.key} className={d.future ? 'future' : ''}>
            {NAMES[i]}
          </span>
        ))}
      </div>
    </div>
  );
}

function Body({ week, goalMin }: { week: WeekReport; goalMin: number }) {
  const shown = week.pieces.slice(0, 6);
  return (
    <>
      <div className="stat-row">
        <div className="stat">
          <b>{minutesText(week.seconds)}</b>Practice
        </div>
        <div className="stat">
          <b>{week.daysPractised} of 7</b>Days
        </div>
        <div className="stat">
          <b>{week.sessions}</b>Sessions
        </div>
        <div className="stat">
          <b>{week.bests.length}</b>New bests
        </div>
      </div>
      <section>
        <h4>Minutes per day</h4>
        <DayBars week={week} goalMin={goalMin} />
      </section>
      <section className="tips">
        <h4>In short</h4>
        <ul>
          {weekNotes(week).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
      {shown.length > 0 && (
        <section>
          <h4>What you played</h4>
          <ul className="week-pieces">
            {shown.map((p) => (
              <li key={p.songId}>
                <span className="week-piece-name">{p.title}</span>
                <span className="muted small">
                  {minutesText(p.seconds)} · {p.runs} {p.runs === 1 ? 'session' : 'sessions'}
                </span>
                <span className="week-piece-best">
                  {p.best === null ? <span className="muted small">not finished yet</span> : <><b>{p.best}</b> <span className="gold">{'★'.repeat(p.stars)}</span></>}
                </span>
              </li>
            ))}
          </ul>
          {week.pieces.length > shown.length && <div className="muted small">and {week.pieces.length - shown.length} more</div>}
        </section>
      )}
    </>
  );
}

export function WeekSection({ sessions, days, targets, songs, weeksAgo, onOpenSong }: { sessions: Report[]; days: Day[]; targets: Target[]; songs: Song[]; weeksAgo: number; onOpenSong: (s: Song, preset?: PlayerPreset) => void }) {
  const goalMin = useSettings().dailyGoalMin;
  const [ago, setAgo] = useState(weeksAgo);
  const [printing, setPrinting] = useState(false);
  const week = useMemo(
    () => weekReport({ now: new Date(), weeksAgo: ago, sessions, days, targets, exams: loadPref<WeekExam[]>('exams', []), goalMin, challenge: challengeDone(ago) }),
    [ago, sessions, days, targets, goalMin],
  );
  const first = [...days.map((d) => d.date)].sort()[0];
  const hasEarlier = !!first && first < week.key;

  // The paper version only exists while it prints, so it never mixes with a session report.
  useEffect(() => {
    if (printing) printPage(`Pianist week ${week.key}`, () => setPrinting(false));
  }, [printing, week.key]);

  const nextSong = week.next && songs.find((s) => s.id === week.next!.songId);
  const me = activeProfile();
  return (
    <section className="week">
      <div className="week-head">
        <h2>{week.current ? 'This week' : ago === 1 ? 'Last week' : 'Weekly report'}</h2>
        <span className="muted small">{range(week)}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => setAgo(ago + 1)} disabled={!hasEarlier} aria-label="Week before" title="Week before">
          ‹
        </button>
        <button className="icon-btn" onClick={() => setAgo(ago - 1)} disabled={ago === 0} aria-label="Week after" title="Week after">
          ›
        </button>
        <button className="btn ghost" onClick={() => setPrinting(true)} title="Print this week, or save it as a PDF">
          🖨 Print / PDF
        </button>
      </div>
      <Body week={week} goalMin={goalMin} />
      {week.next && nextSong && (
        <div className="week-next">
          <span>
            <b>Next step:</b> {week.next.bars} of {week.next.title} <span className="muted small">(scored {week.next.score} last time)</span>
          </span>
          <button
            className="btn primary"
            onClick={() =>
              onOpenSong(nextSong, {
                mode: 'practice',
                hands: week.next!.run.hands,
                rate: Math.max(0.5, Math.min(1, Math.round(week.next!.run.rate * 0.8 * 20) / 20)),
                loop: { from: week.next!.from, to: week.next!.to },
              })
            }
          >
            Practise it
          </button>
        </div>
      )}
      {printing &&
        createPortal(
          <div className="print-sheet report" aria-hidden="true">
            <header className="report-head">
              <div>
                <div className="eyebrow">{me.name === DEFAULT_PROFILE.name ? 'Weekly report' : `Weekly report · ${me.name}`}</div>
                <h2>{range(week)}</h2>
              </div>
            </header>
            <Body week={week} goalMin={goalMin} />
            {week.next && (
              <section>
                <h4>Next step</h4>
                {week.next.title}, {week.next.bars}: scored {week.next.score} last time.
              </section>
            )}
            <div className="print-foot">Made with Pianist</div>
          </div>,
          document.body,
        )}
    </section>
  );
}

/** Once a week, when there was practice last week: a line that offers last week's report. */
export function WeekNotice({ days, onOpen }: { days: Day[]; onOpen: () => void }) {
  const on = useSettings().weeklyReport;
  const last = weekKey(new Date(), -1);
  const [seen, setSeen] = useState(() => loadPref('weekSeen', ''));
  const total = days.filter((d) => d.date >= last && d.date < weekKey(new Date())).reduce((a, d) => a + d.seconds, 0);
  if (!on || seen === last || total < 60) return null;
  const done = () => {
    savePref('weekSeen', last);
    setSeen(last);
  };
  return (
    <div className="reminder-banner">
      📅 Last week you practised {minutesText(total)}.
      <button
        className="btn"
        onClick={() => {
          done();
          onOpen();
        }}
      >
        See the report
      </button>
      <button className="icon-btn" onClick={done} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
