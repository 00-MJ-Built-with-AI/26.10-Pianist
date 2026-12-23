import { useEffect, useState } from 'react';
import { currentTotals, loadReached, NEWS_EVENT, type History, type News } from '../store/achievements';
import { challengeText, type Challenge, type ChallengePick } from '../store/challenge';
import { trackStates } from '../store/milestones';
import { celebrate, sfx } from './feedback';

export interface ChallengeState {
  challenge: Challenge;
  value: number;
}

/** Where a challenge's button leads; null when there is nothing special to open. */
const actionFor = (p: ChallengePick): string | null => (p.kind === 'raise' ? 'Practise it' : p.kind === 'sight' || p.kind === 'scales' ? 'Open exercises' : null);

export function ChallengeCard({ state, onAct, onSwap }: { state: ChallengeState; onAct: (p: ChallengePick) => void; onSwap: () => void }) {
  const { challenge, value } = state;
  const { pick, doneAt } = challenge;
  const text = challengeText(pick);
  const shown = doneAt ? Math.max(value, pick.goal) : value;
  const action = actionFor(pick);
  return (
    <section className={`challenge ${doneAt ? 'done' : ''}`}>
      <div className="challenge-text">
        <span className="eyebrow">Weekly challenge</span>
        <b>{text.title}</b>
        <span className="muted small">{doneAt ? 'Done! A new one comes on Monday.' : text.detail}</span>
      </div>
      <div className={`challenge-bar target-goal ${doneAt ? 'met' : ''}`}>
        <span className="target-goal-bar">
          <span style={{ width: `${Math.min(100, (shown / pick.goal) * 100)}%` }} />
        </span>
        <span className="target-goal-value">
          {doneAt ? (
            <>
              ✓ <b>{shown}</b> {text.unit}, goal {pick.goal}
            </>
          ) : (
            <>
              <b>{shown}</b> of {pick.goal} {text.unit}
            </>
          )}
        </span>
      </div>
      {!doneAt && (
        <div className="challenge-actions">
          {action && (
            <button className="btn" onClick={() => onAct(pick)}>
              {action}
            </button>
          )}
          <button className="btn ghost" onClick={onSwap} title="Get a different challenge for this week">
            Swap
          </button>
        </div>
      )}
    </section>
  );
}

export function Milestones({ history }: { history: History }) {
  const states = trackStates(currentTotals(history), loadReached());
  const done = states.reduce((a, s) => a + s.done.length, 0);
  return (
    <section>
      <h2>
        Milestones <span className="muted small">{done} reached</span>
      </h2>
      <div className="milestones">
        {states.map(({ track, value, done, next, latest }) => (
          <div key={track.id} className={`milestone ${done.length ? 'on' : ''}`}>
            <div className="milestone-head">
              <span className="milestone-icon" aria-hidden>
                {track.icon}
              </span>
              <div>
                <b>{track.name}</b>
                <span className="muted small">{track.what}</span>
              </div>
            </div>
            <div className="milestone-value">{track.show(value)}</div>
            <span className="target-goal-bar">
              <span style={{ width: `${next === null ? 100 : Math.min(100, (value / next) * 100)}%` }} />
            </span>
            <div className="muted small">
              {next === null ? 'Every step reached' : `Next: ${track.show(next)}`}
              {latest ? ` · last step ${new Date(latest).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Tells the player about new milestones and finished challenges, on any screen. */
export function NewsToast() {
  const [news, setNews] = useState<News[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      setNews((e as CustomEvent<News[]>).detail);
      celebrate();
      sfx('levelup');
    };
    window.addEventListener(NEWS_EVENT, on);
    return () => window.removeEventListener(NEWS_EVENT, on);
  }, []);
  useEffect(() => {
    if (!news.length) return;
    const t = window.setTimeout(() => setNews([]), 9000);
    return () => window.clearTimeout(t);
  }, [news]);
  if (!news.length) return null;
  return (
    <div className="news" role="status">
      <span aria-hidden>🏅</span>
      <div>
        {news.slice(0, 3).map((n) => (
          <div key={n.title + n.detail}>
            <b>{n.title}</b> <span className="muted small">{n.detail}</span>
          </div>
        ))}
        {news.length > 3 && <div className="muted small">and {news.length - 3} more on the Progress page</div>}
      </div>
      <button className="icon-btn" onClick={() => setNews([])} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
