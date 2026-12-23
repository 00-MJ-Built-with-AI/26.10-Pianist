import { lazy, Suspense, useState } from 'react';
import { describeLevel, nextLevel, readingLevel, READING_LEVELS, specOf, TEST_PIECES, type SightItem } from '../engine/sightTest';
import type { Report } from '../engine/types';
import { SIGHT_LEVELS, sightReading } from '../music/exercises';
import type { Song } from '../music/types';
import { loadPref, savePref } from '../store/settings';
import { ToolHead } from './bits';
import { newSeed } from './Exercises';
import { celebrate } from './feedback';
import type { ToolProps } from './tools';

const Player = lazy(() => import('./Player').then((m) => ({ default: m.Player })));

export interface SightResult {
  date: number;
  level: number;
  items: SightItem[];
}

/** A graded sight-reading test: five new pieces that get harder or easier as you go. */
export function SightTest({ onExit }: ToolProps) {
  const [history, setHistory] = useState<SightResult[]>(() => loadPref('sightTests', []));
  const [items, setItems] = useState<SightItem[]>([]);
  const [now, setNow] = useState<{ level: number; song: Song; score: number | null } | null>(null);
  const [result, setResult] = useState<SightResult | null>(null);
  const last = history[0];

  const piece = (level: number) => ({ level, song: { ...sightReading(specOf(level).piece, 8, newSeed()), title: 'Sight-reading' }, score: null });
  const begin = () => {
    setItems([]);
    setResult(null);
    setNow(piece(last ? Math.max(1, Math.round(last.level)) : 2));
  };
  const finish = (all: SightItem[]) => {
    setNow(null);
    if (all.length < 3) return; // too little to judge
    const r: SightResult = { date: Date.now(), level: readingLevel(all), items: all };
    const best = Math.max(0, ...history.map((h) => h.level));
    const next = [r, ...history].slice(0, 40);
    setHistory(next);
    savePref('sightTests', next);
    setResult(r);
    if (r.level > best) celebrate();
  };
  const done = now && now.score !== null ? [...items, { level: now.level, score: now.score }] : items;

  if (now) {
    const lastOne = items.length + 1 >= TEST_PIECES;
    return (
      <div className="exam-run">
        <div className="exam-bar">
          <b>👁 Sight-reading test</b>
          <span className="muted small">
            Piece {items.length + 1} of {TEST_PIECES} · level {now.level} · look it over, then press Start and keep going, whatever happens
          </span>
          <span className="spacer" />
          {now.score !== null && <span className="small">Mark: {now.score}</span>}
          <button className="btn ghost" onClick={() => finish(done)}>
            End test
          </button>
        </div>
        <Suspense fallback={<div className="empty muted">Loading…</div>}>
          <Player
            key={now.song.id}
            song={now.song}
            test="sight"
            preset={{ mode: 'audition', hands: now.song.notes.some((n) => n.hand === 'L') ? ['R', 'L'] : ['R'], rate: specOf(now.level).rate, loop: null, transpose: 0 }}
            nextAction={{
              label: lastOne ? 'See my level ›' : 'Next piece ›',
              run: () => {
                if (lastOne) return finish(done);
                setItems(done);
                setNow(piece(nextLevel(done, now.level)));
              },
            }}
            onReport={(r: Report) =>
              // Only the first reading counts: after that it is no longer sight-reading.
              setNow((n) => (n && n.score === null ? { ...n, score: r.completed ? r.score : Math.round(r.score * Math.min(1, r.notesHit / Math.max(1, n.song.notes.length))) } : n))
            }
            onExit={() => finish(done)}
          />
        </Suspense>
      </div>
    );
  }

  const shown = result ?? last;
  const points = [...history].reverse().slice(-12);
  return (
    <div className="ear tool">
      <ToolHead title="Sight-reading test" onExit={onExit} />
      <section className="ex-card">
        <p className="muted">
          {TEST_PIECES} short pieces you’ve never seen, about 6 minutes. Each one is a little harder or easier than the last, depending on how it went. Only your first try at each piece counts.
        </p>
        {shown && (
          <div className="game-result">
            <b className="big">{shown.level.toFixed(1)}</b>
            <span>
              {result ? 'Your reading level' : `Your reading level on ${new Date(shown.date).toLocaleDateString()}`}, out of {READING_LEVELS}.<br />
              <span className="muted">{describeLevel(shown.level)}</span>
            </span>
          </div>
        )}
        {result && (
          <table className="exam-table">
            <tbody>
              {result.items.map((it, i) => (
                <tr key={i}>
                  <td className="muted small">Piece {i + 1}</td>
                  <td>
                    Level {it.level} · {SIGHT_LEVELS[specOf(it.level).piece].description}
                    {specOf(it.level).rate < 1 && ', slower'}
                  </td>
                  <td className="num">{it.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {points.length >= 2 && (
          <div>
            <div className="muted small">Your tests, oldest to newest</div>
            <div className="mini-bars" role="img" aria-label={`Reading levels: ${points.map((p) => p.level).join(', ')}`}>
              {points.map((p) => (
                <span key={p.date} title={`${new Date(p.date).toLocaleDateString()}: ${p.level}`}>
                  <i style={{ height: `${Math.max(3, (p.level / READING_LEVELS) * 100)}%` }} />
                  <em>{p.level}</em>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="rec-controls">
          <button className="btn primary" onClick={begin}>
            {history.length ? 'Take the test again' : 'Start the test'}
          </button>
          <span className="muted small">Once a month shows your progress best.</span>
        </div>
      </section>
    </div>
  );
}
