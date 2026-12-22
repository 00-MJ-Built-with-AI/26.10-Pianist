import { useEffect, useState } from 'react';
import type { Report } from '../engine/types';
import type { Song } from '../music/types';
import { listSessions } from '../store/db';
import { closestRun, GOAL_LABELS, goalsOf, playedTempo, removeTarget, saveTarget, showGoal, whyNot, type Goal, type GoalKind, type Target } from '../store/targets';

const KINDS: GoalKind[] = ['score', 'accuracy', 'tempo'];
const LIMITS: Record<GoalKind, { min: number; max: number; start: number }> = {
  score: { min: 50, max: 100, start: 85 },
  accuracy: { min: 50, max: 100, start: 95 },
  tempo: { min: 30, max: 150, start: 100 },
};

/** One line per goal: how far this run got. */
export function GoalBars({ goals }: { goals: Goal[] }) {
  return (
    <div className="target-goals">
      {goals.map((g) => (
        <div key={g.kind} className={`target-goal ${g.met ? 'met' : ''}`}>
          <span className="target-goal-name">
            {g.met ? '✓' : '○'} {g.label}
          </span>
          <span className="target-goal-bar">
            <span style={{ width: `${Math.round(Math.min(1, (g.got ?? 0) / g.want) * 100)}%` }} />
          </span>
          <span className="target-goal-value">
            <b>{g.got === null ? '–' : showGoal(g.kind, g.got)}</b> of {showGoal(g.kind, g.want)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The report's target section (also printed). */
export function TargetResult({ target, report, song }: { target: Target; report: Report; song: Song | null }) {
  const why = whyNot(target, report, song);
  const goals = goalsOf(target, report);
  const done = !why && goals.every((g) => g.met);
  return (
    <>
      <GoalBars goals={goals} />
      <p className={done ? 'target-done' : 'muted small'}>
        {done ? '🎯 Target reached!' : why ? `This run doesn’t count. ${why}` : `${goals.filter((g) => g.met).length} of ${goals.length} goals met. They need to come together in one run.`}
      </p>
    </>
  );
}

/** Set, change or remove a piece's target. */
export function TargetDialog({ song, target, onClose }: { song: Song; target: Target | null; onClose: () => void }) {
  const twoHands = new Set(song.notes.map((n) => n.hand)).size > 1;
  const [on, setOn] = useState<Record<GoalKind, boolean>>({ score: !target || !!target.score, accuracy: !!target?.accuracy, tempo: !target || !!target.tempo });
  const [want, setWant] = useState<Record<GoalKind, number>>({
    score: target?.score ?? LIMITS.score.start,
    accuracy: target?.accuracy ?? LIMITS.accuracy.start,
    tempo: target?.tempo ?? LIMITS.tempo.start,
  });
  const [bothHands, setBothHands] = useState(target?.bothHands ?? true);
  const [sessions, setSessions] = useState<Report[]>([]);
  useEffect(() => {
    listSessions(Infinity)
      .then(setSessions)
      .catch(() => {});
  }, []);

  const goals = Object.fromEntries(KINDS.filter((k) => on[k]).map((k) => [k, want[k]])) as Partial<Record<GoalKind, number>>;
  const draft: Target = { songId: song.id, title: song.title, ...goals, bothHands, setAt: Date.now() };
  const any = KINDS.some((k) => on[k]);
  const best = any ? closestRun(draft, sessions, song) : null;
  const already = !!best && goalsOf(draft, best).every((g) => g.met);

  const save = () => {
    const same = target && KINDS.every((k) => target[k] === goals[k]) && target.bothHands === bothHands;
    if (!same) saveTarget(draft);
    onClose();
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal target-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Target">
        <h2>🎯 Target for {song.title}</h2>
        <p className="muted small">Reach every goal in one run from start to finish, in Practice, Audition or Piano Roll.</p>
        {KINDS.map((k) => (
          <div key={k} className={`target-row ${on[k] ? '' : 'off'}`}>
            <label className="check">
              <input type="checkbox" checked={on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />
              {GOAL_LABELS[k]}
            </label>
            <input
              type="range"
              min={LIMITS[k].min}
              max={LIMITS[k].max}
              step={k === 'tempo' ? 5 : 1}
              value={want[k]}
              disabled={!on[k]}
              aria-label={`${GOAL_LABELS[k]} to reach`}
              onChange={(e) => setWant({ ...want, [k]: Number(e.target.value) })}
            />
            <b className="value">{showGoal(k, want[k])}</b>
            {k === 'tempo' && <span className="muted small">{Math.round((song.bpm * want.tempo) / 100)} bpm</span>}
          </div>
        ))}
        {twoHands && (
          <label className="check">
            <input type="checkbox" checked={bothHands} onChange={(e) => setBothHands(e.target.checked)} />
            With both hands
          </label>
        )}
        <p className="muted small">
          {!any
            ? 'Choose at least one goal.'
            : !best
              ? 'You haven’t played the whole piece this way yet.'
              : `${already ? 'You already reached this' : 'Your closest run so far'} on ${new Date(best.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: score ${best.score}, ${Math.round(best.accuracy * 100)}% right notes${playedTempo(best) === null ? '' : `, ${playedTempo(best)}% tempo`}.${already ? ' Aim a little higher?' : ''}`}
        </p>
        <footer className="report-actions">
          {target && (
            <button
              className="btn ghost danger"
              onClick={() => {
                removeTarget(song.id);
                onClose();
              }}
            >
              Remove target
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!any} onClick={save}>
            Save target
          </button>
        </footer>
      </div>
    </div>
  );
}
