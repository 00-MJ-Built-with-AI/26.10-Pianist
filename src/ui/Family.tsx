import { useEffect, useState } from 'react';
import type { Report } from '../engine/types';
import { dayKey, readAll, streak, type Best, type Day } from '../store/db';
import { activeProfileId, listProfiles, profileDbName, settingsKey, switchProfile, type Profile } from '../store/profiles';
import { minutesText, weekKey } from '../store/week';
import { ToolHead } from './bits';
import type { ToolProps } from './tools';

interface Row {
  profile: Profile;
  streak: number;
  today: number;
  week: number[]; // seconds, Monday first
  goalMin: number;
  stars: Array<{ title: string; stars: number }>;
  last: number | null;
}

async function read(profile: Profile): Promise<Row> {
  const db = profileDbName(profile.id);
  const [days, bests, sessions] = await Promise.all([readAll<Day>(db, 'days'), readAll<Best>(db, 'bests'), readAll<Report>(db, 'sessions')]);
  const monday = new Date(`${weekKey(new Date())}T12:00`);
  const byDate = new Map(days.map((d) => [d.date, d.seconds]));
  let goalMin = 15;
  try {
    goalMin = (JSON.parse(localStorage.getItem(settingsKey(profile.id)) ?? '{}') as { dailyGoalMin?: number }).dailyGoalMin ?? 15;
  } catch {
    // the usual goal
  }
  const titles = new Map(sessions.map((s) => [s.songId, s.songTitle]));
  return {
    profile,
    streak: streak(days),
    today: byDate.get(dayKey()) ?? 0,
    week: Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      return byDate.get(dayKey(d)) ?? 0;
    }),
    goalMin,
    stars: bests
      .filter((b) => b.stars > 0 && !b.songId.startsWith('ex-') && titles.has(b.songId))
      .sort((a, b) => b.date - a.date)
      .slice(0, 3)
      .map((b) => ({ title: titles.get(b.songId)!, stars: b.stars })),
    last: sessions.length ? Math.max(...sessions.map((s) => s.date)) : null,
  };
}

/** Every player on this device, side by side. */
export function Family({ onExit }: ToolProps) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const me = activeProfileId();
  useEffect(() => {
    Promise.all(listProfiles().map(read))
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  return (
    <div className="ear tool">
      <ToolHead title="Family dashboard" onExit={onExit} />
      <p className="muted">Everyone who plays on this device. Green bars are days that reached the daily goal. {rows?.length === 1 && 'Add more players from the player menu at the top right.'}</p>
      <div className="family">
        {rows?.map((r) => (
          <section key={r.profile.id} className="ex-card">
            <div className="journal-head">
              <span className="avatar-big" aria-hidden>
                {r.profile.avatar}
              </span>
              <h3>{r.profile.name}</h3>
              <span className="spacer" />
              {r.profile.id === me ? (
                <span className="muted small">playing now</span>
              ) : (
                <button className="btn" onClick={() => switchProfile(r.profile.id)}>
                  Switch
                </button>
              )}
            </div>
            <div className="stat-row">
              <div className="stat">
                <b>{r.streak}</b>day streak
              </div>
              <div className="stat">
                <b>{minutesText(r.today)}</b>today
              </div>
              <div className="stat">
                <b>{minutesText(r.week.reduce((a, b) => a + b, 0))}</b>this week
              </div>
            </div>
            <div className="mini-bars fam-week" role="img" aria-label={`Minutes this week: ${r.week.map((s) => Math.round(s / 60)).join(', ')}`}>
              {r.week.map((s, i) => (
                <span key={i} title={minutesText(s)}>
                  <i className={s / 60 >= r.goalMin ? 'full' : ''} style={{ height: `${Math.min(100, (s / 60 / Math.max(r.goalMin * 1.5, ...r.week.map((x) => x / 60))) * 78)}%` }} />
                  <em>{'MTWTFSS'[i]}</em>
                </span>
              ))}
            </div>
            <div>
              {r.stars.length ? (
                r.stars.map((s, i) => (
                  <div key={i} className="family-star">
                    <span className="gold" aria-label={`${s.stars} stars`}>
                      {'★'.repeat(s.stars)}
                    </span>{' '}
                    {s.title}
                  </div>
                ))
              ) : (
                <span className="muted small">No stars yet</span>
              )}
            </div>
            <div className="muted small">{r.last ? `Last played ${new Date(r.last).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` : 'Hasn’t played yet'}</div>
          </section>
        ))}
      </div>
    </div>
  );
}
