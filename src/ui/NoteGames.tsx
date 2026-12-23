import { useEffect, useRef, useState } from 'react';
import { seededRng } from '../music/ear';
import { GAMES, keyAnswers, makeCard, type Card, type GameKind } from '../music/games';
import { noteLabel } from '../music/pitch';
import { loadPref, savePref } from '../store/settings';
import { Keys, Pick, ToolHead, useNotes, useToolTime } from './bits';
import { newSeed } from './Exercises';
import { celebrate, sfx } from './feedback';
import { StaffCard } from './MusicSvg';
import type { ToolProps } from './tools';

interface Scores {
  [key: string]: { best: number; plays: number };
}
/** Per card name: how often it was right first time, and the usual time. */
type Weak = Record<string, { right: number; wrong: number; ms: number }>;

const cardName = (c: Card) => (c.kind === 'keysig' ? c.answer : c.kind === 'letter' ? c.prompt : noteLabel(c.pitch!, 'octave', c.spell === 'flat') + (c.clef === 'bass' ? ' (bass clef)' : ''));

/** Timed games for reading notes and keys quickly. */
export function NoteGames({ onExit }: ToolProps) {
  const [kind, setKind] = useState<GameKind>(() => loadPref('gameKind', 'name'));
  const [levels, setLevels] = useState<Record<string, number>>(() => loadPref('gameLevels', {}));
  const [seconds, setSeconds] = useState<number>(() => loadPref('gameSeconds', 60));
  const [scores, setScores] = useState<Scores>(() => loadPref('gameScores', {}));
  const [card, setCard] = useState<Card | null>(null);
  const [left, setLeft] = useState(0);
  const [tally, setTally] = useState({ right: 0, wrong: 0, combo: 0 });
  const [flash, setFlash] = useState<{ good: boolean; text: string } | null>(null);
  const [result, setResult] = useState<{ right: number; wrong: number; record: boolean } | null>(null);
  const level = Math.min(levels[kind] ?? 1, GAMES[kind].levels.length);
  const key = `${kind}.${level}.${seconds}`;
  const running = card !== null;
  useToolTime(running);

  const rnd = useRef(seededRng(1));
  const game = useRef({ end: 0, shown: 0, slipped: false, right: 0, wrong: 0, combo: 0, over: false });

  const show = (last?: Card) => {
    setCard(makeCard(kind, level, rnd.current, last));
    game.current.shown = performance.now();
    game.current.slipped = false;
  };
  const start = () => {
    rnd.current = seededRng(newSeed());
    game.current = { end: performance.now() + seconds * 1000, shown: 0, slipped: false, right: 0, wrong: 0, combo: 0, over: false };
    setTally({ right: 0, wrong: 0, combo: 0 });
    setResult(null);
    setFlash(null);
    setLeft(seconds);
    show();
  };
  const finish = () => {
    if (game.current.over) return;
    game.current.over = true;
    const { right, wrong } = game.current;
    const old = scores[key];
    const record = right > (old?.best ?? 0);
    const next = { ...scores, [key]: { best: Math.max(right, old?.best ?? 0), plays: (old?.plays ?? 0) + 1 } };
    setScores(next);
    savePref('gameScores', next);
    setCard(null);
    setResult({ right, wrong, record });
    if (record && right >= 5) celebrate();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      const s = (game.current.end - performance.now()) / 1000;
      setLeft(Math.max(0, Math.ceil(s)));
      if (s <= 0) finishRef.current();
    }, 200);
    return () => window.clearInterval(t);
  }, [running]);

  const answer = (good: boolean, given: string) => {
    if (!card || game.current.over) return;
    const g = game.current;
    if (!g.slipped) {
      // The first try at each card is what counts for the weak spots.
      const weak = loadPref<Weak>('gameWeak', {});
      const id = `${kind}:${cardName(card)}`;
      const w = weak[id] ?? { right: 0, wrong: 0, ms: 0 };
      const ms = Math.min(15000, performance.now() - g.shown);
      weak[id] = { right: w.right + (good ? 1 : 0), wrong: w.wrong + (good ? 0 : 1), ms: Math.round(w.ms ? w.ms * 0.7 + ms * 0.3 : ms) };
      savePref('gameWeak', weak);
    }
    if (good) {
      if (!g.slipped) {
        g.right++;
        g.combo++;
      }
      setFlash({ good: true, text: `✓ ${cardName(card)}` });
      show(card);
    } else {
      if (!g.slipped) g.wrong++;
      g.slipped = true;
      g.combo = 0;
      sfx('miss');
      setFlash({ good: false, text: `✕ Not ${given}. Try again.` });
    }
    setTally({ right: g.right, wrong: g.wrong, combo: g.combo });
  };
  useNotes(running, (n) => {
    const ok = card && keyAnswers(card, n.pitch);
    if (ok !== null && card) answer(!!ok, noteLabel(n.pitch, card.kind === 'find' ? 'octave' : 'letter', card.spell === 'flat'));
  });

  const weak = Object.entries(loadPref<Weak>('gameWeak', {}))
    .filter(([id, w]) => id.startsWith(`${kind}:`) && w.right + w.wrong >= 2)
    .map(([id, w]) => ({ name: id.slice(kind.length + 1), miss: w.wrong / (w.right + w.wrong), ms: w.ms }))
    .sort((a, b) => b.miss - a.miss || b.ms - a.ms)
    .filter((w) => w.miss > 0.15 || w.ms > 3500)
    .slice(0, 5);

  return (
    <div className="ear tool">
      <ToolHead title="Note-reading games" onExit={onExit} />
      <div className="shelf">
        {(Object.keys(GAMES) as GameKind[]).map((k) => (
          <button
            key={k}
            className={`shelf-chip ${kind === k ? 'active' : ''}`}
            aria-pressed={kind === k}
            disabled={running}
            onClick={() => {
              setKind(k);
              savePref('gameKind', k);
              setResult(null);
              setFlash(null);
            }}
          >
            {GAMES[k].name}
          </button>
        ))}
      </div>
      <section className="ex-card game">
        <p className="muted">{GAMES[kind].how}</p>
        {!running && (
          <>
            <div className="form">
              <label>
                Level
                <select
                  value={level}
                  onChange={(e) => {
                    const next = { ...levels, [kind]: Number(e.target.value) };
                    setLevels(next);
                    savePref('gameLevels', next);
                    setResult(null);
                  }}
                >
                  {GAMES[kind].levels.map((l, i) => (
                    <option key={l} value={i + 1}>
                      {i + 1}. {l}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Pick
              label="Time"
              value={seconds}
              options={[
                [30, '30 s'],
                [60, '1 min'],
                [120, '2 min'],
              ]}
              onChange={(v) => {
                setSeconds(v);
                savePref('gameSeconds', v);
              }}
            />
          </>
        )}
        {result && (
          <div className="game-result" role="status">
            <b className="big">{result.right}</b>
            <span>
              right first time{result.wrong > 0 && `, ${result.wrong} slip${result.wrong === 1 ? '' : 's'}`}. {result.record ? 'A new record!' : `Your record is ${scores[key]?.best ?? 0}.`}
              {result.wrong === 0 && result.right >= seconds / 3 && level < GAMES[kind].levels.length && ' No slips and quick: try the next level.'}
            </span>
          </div>
        )}
        {running && card && (
          <>
            <div className="game-bar">
              <span>
                ⏱ <b>{left}</b> s
              </span>
              <span>
                ✓ <b>{tally.right}</b>
              </span>
              <span className="muted">✕ {tally.wrong}</span>
              {tally.combo >= 3 && <span className="combo">{tally.combo} in a row</span>}
              <span className="spacer" />
              <button className="btn ghost" onClick={finish}>
                Stop
              </button>
            </div>
            <div className="game-card">
              {card.kind === 'letter' ? <div className="letter">{card.prompt}</div> : <StaffCard clef={card.clef} pitch={card.pitch} hint={card.spell} keyFifths={card.keyFifths} label="The note to read" />}
            </div>
            <div className={`game-flash ${flash ? (flash.good ? 'good' : 'bad') : ''}`} aria-live="polite">
              {flash?.text ?? card.prompt}
            </div>
            {card.options.length > 0 && (
              <div className="game-options">
                {card.options.map((o) => (
                  <button key={o} className="btn" onClick={() => answer(o === card.answer, o)}>
                    {o}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {!running && (
          <div className="rec-controls">
            <button className="btn primary" onClick={start}>
              {result ? '↻ Again' : '▶ Start'}
            </button>
            {scores[key] && !result && <span className="muted">Record: {scores[key].best}</span>}
          </div>
        )}
        {kind !== 'keysig' && <Keys from={36} to={84} />}
        {!running && weak.length > 0 && (
          <div className="small muted">
            Worth a closer look: <b>{weak.map((w) => w.name).join(', ')}</b>
          </div>
        )}
      </section>
    </div>
  );
}
