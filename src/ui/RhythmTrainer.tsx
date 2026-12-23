import { useCallback, useEffect, useRef, useState } from 'react';
import { perfToAudio, resumeAudio } from '../audio/audio';
import { playDrum } from '../audio/band';
import { listenForClaps } from '../audio/claps';
import { metronomeClick } from '../audio/piano';
import { seededRng } from '../music/ear';
import { judgeTaps, makeRhythm, RHYTHM_LEVELS, steadyDelay, type RhythmLine, type TapResult } from '../music/rhythmDrill';
import { getSettings, loadPref, savePref } from '../store/settings';
import { Pick, ToolHead, useFrame, useNotes, useToolTime } from './bits';
import { newSeed } from './Exercises';
import { celebrate } from './feedback';
import { RhythmStaff } from './MusicSvg';
import type { ToolProps } from './tools';

type Kind = 'read' | 'echo';
type Phase = 'idle' | 'count' | 'listen' | 'tap';
interface Stats {
  level: number;
  streak: number;
  best: Record<string, number>;
}

/** Tap rhythms from the page, or clap back rhythms you hear. */
export function RhythmTrainer({ onExit }: ToolProps) {
  const [kind, setKind] = useState<Kind>(() => loadPref('rhythmKind', 'read'));
  const [stats, setStats] = useState<Stats>(() => ({ level: 1, streak: 0, best: {}, ...loadPref<Partial<Stats>>('rhythmStats', {}) }));
  const [bars, setBars] = useState<number>(() => loadPref('rhythmBars', 2));
  const [bpm, setBpm] = useState<number>(() => loadPref('rhythmBpm', 80));
  const [claps, setClaps] = useState(false);
  const [click, setClick] = useState<boolean>(() => loadPref('rhythmClick', true));
  const [line, setLine] = useState<RhythmLine>(() => makeRhythm(stats.level, bars, seededRng(newSeed())));
  const [phase, setPhase] = useState<Phase>('idle');
  const [at, setAt] = useState<number | null>(null);
  const [result, setResult] = useState<(TapResult & { delay: number }) | null>(null);
  const [error, setError] = useState('');
  const [pulse, setPulse] = useState(0);
  const run = useRef<{ t0: number; tapFrom: number; taps: number[]; stopMic?: () => void } | null>(null);
  const timers = useRef<number[]>([]);
  const running = phase !== 'idle';
  useToolTime(running);

  const save = (patch: Partial<Stats>) => {
    const next = { ...stats, ...patch };
    setStats(next);
    savePref('rhythmStats', next);
    return next;
  };
  const fresh = (level = stats.level, b = bars) => {
    setLine(makeRhythm(level, b, seededRng(newSeed())));
    setResult(null);
  };
  const halt = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    run.current?.stopMic?.();
    run.current = null;
    setPhase('idle');
    setAt(null);
  }, []);
  useEffect(() => halt, [halt]);

  const start = async (which = line) => {
    halt();
    setResult(null);
    setError('');
    await resumeAudio();
    const beatMs = 60000 / bpm;
    const beats = which.timeSig[0];
    const length = which.bars * beats;
    const sound = getSettings().clickSound;
    let stopMic: (() => void) | undefined;
    if (claps) {
      try {
        stopMic = await listenForClaps((t) => tap(t));
      } catch {
        setError('Pianist isn’t allowed to use the microphone. Tap with a key, the Space bar or the big button instead.');
        setClaps(false);
      }
    }
    const t0 = performance.now() + 250;
    // Count-in, the rhythm (echo only), another count-in, then you.
    const listenFrom = t0 + beats * beatMs;
    const tapFrom = kind === 'echo' ? listenFrom + (length + beats) * beatMs : listenFrom;
    run.current = { t0, tapFrom, taps: [], stopMic };
    const last = Math.round((tapFrom - t0) / beatMs) + length;
    for (let i = 0; i < last; i++) {
      const t = t0 + i * beatMs;
      const mine = t >= tapFrom - 1;
      if (mine && (!click || stopMic)) continue; // clicks from the speakers would count as claps
      metronomeClick(perfToAudio(t), i % beats === 0 ? 'accent' : 'beat', sound);
    }
    if (kind === 'echo') for (const h of which.hits) if (!h.rest) playDrum('snare', perfToAudio(listenFrom + h.start * beatMs), 95);
    const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms - performance.now()));
    setPhase('count');
    if (kind === 'echo') {
      later(listenFrom, () => setPhase('listen'));
      later(listenFrom + length * beatMs, () => setPhase('count'));
    }
    later(tapFrom - beatMs * 0.4, () => setPhase('tap'));
    later(tapFrom + length * beatMs + 350, () => finish(which));
  };

  const tap = (t: number) => {
    const r = run.current;
    if (!r || t < r.tapFrom - 60000 / bpm / 2) return;
    r.taps.push(t - r.tapFrom);
    setPulse((p) => p + 1);
  };
  useNotes(running, (n) => tap(n.time));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).tagName === 'INPUT') return;
      e.preventDefault();
      if (e.repeat) return;
      if (running) tapRef.current(e.timeStamp);
      else void startRef.current();
    };
    // Stop the browser from also pressing a focused button.
    const onUp = (e: KeyboardEvent) => e.code === 'Space' && e.preventDefault();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  }, [running]);
  const tapRef = useRef(tap);
  tapRef.current = tap;
  const startRef = useRef(start);
  startRef.current = start;

  const finish = (which: RhythmLine) => {
    const taps = run.current?.taps ?? [];
    halt();
    const delay = steadyDelay(which, bpm, taps);
    const r = judgeTaps(which, bpm, taps.map((x) => x - delay));
    setResult({ ...r, delay });
    const key = `${kind}.${stats.level}`;
    const best = { ...stats.best, [key]: Math.max(stats.best[key] ?? 0, r.score) };
    const streak = r.score >= 90 ? stats.streak + 1 : 0;
    if (streak >= 3 && stats.level < RHYTHM_LEVELS.length) {
      save({ best, streak: 0, level: stats.level + 1 });
      celebrate();
    } else save({ best, streak });
  };

  useFrame(phase === 'tap' || phase === 'listen', (t) => {
    const r = run.current;
    if (!r) return;
    const from = phase === 'listen' ? r.t0 + line.timeSig[0] * (60000 / bpm) : r.tapFrom;
    setAt(((t - from) / 60000) * bpm);
  });

  const colors = result?.devs.map((d) => (d === null ? 'bad' : Math.abs(d) <= 50 ? 'good' : 'ok') as 'good' | 'ok' | 'bad');
  const showStaff = kind === 'read' || !!result;
  const change = (fn: () => void) => {
    halt();
    fn();
  };

  return (
    <div className="ear tool">
      <ToolHead title="Rhythm trainer" onExit={onExit} />
      <div className="shelf">
        {(
          [
            ['read', 'Tap what you see'],
            ['echo', 'Clap back what you hear'],
          ] as Array<[Kind, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            className={`shelf-chip ${kind === k ? 'active' : ''}`}
            aria-pressed={kind === k}
            onClick={() =>
              change(() => {
                setKind(k);
                savePref('rhythmKind', k);
                fresh();
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      <section className="ex-card">
        <div className="form">
          <label>
            Level
            <select
              value={stats.level}
              disabled={running}
              onChange={(e) => {
                const level = Number(e.target.value);
                save({ level, streak: 0 });
                fresh(level);
              }}
            >
              {RHYTHM_LEVELS.map((l, i) => (
                <option key={l} value={i + 1}>
                  {i + 1}. {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tempo
            <span className="pick">
              <input
                type="range"
                min={50}
                max={140}
                step={2}
                value={bpm}
                disabled={running}
                onChange={(e) => {
                  setBpm(Number(e.target.value));
                  savePref('rhythmBpm', Number(e.target.value));
                }}
              />
              <span className="value">{bpm}</span>
            </span>
          </label>
        </div>
        <div className="rec-controls">
          <Pick
            label="Length"
            value={bars}
            disabled={running}
            options={[
              [1, '1 bar'],
              [2, '2 bars'],
              [4, '4 bars'],
            ]}
            onChange={(b) => {
              setBars(b);
              savePref('rhythmBars', b);
              fresh(stats.level, b);
            }}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={click}
              disabled={running || claps}
              onChange={(e) => {
                setClick(e.target.checked);
                savePref('rhythmClick', e.target.checked);
              }}
            />{' '}
            Keep the click going
          </label>
          <label className="check">
            <input type="checkbox" checked={claps} disabled={running} onChange={(e) => setClaps(e.target.checked)} /> 👏 Listen for claps (microphone)
          </label>
        </div>
        {error && <div className="error small">{error}</div>}
        <div className="rhythm-box">
          {showStaff ? <RhythmStaff line={line} colors={colors} at={at} /> : <div className="empty muted">{phase === 'idle' ? 'Press Start, listen, then clap or tap it back.' : phase === 'listen' ? '👂 Listen…' : phase === 'tap' ? '👏 Your turn' : 'Get ready…'}</div>}
        </div>
        <button key={pulse} className={`tap-pad ${phase} ${pulse && running ? 'hit' : ''}`} onPointerDown={(e) => (running ? tap(e.timeStamp) : void start())}>
          {phase === 'idle' ? '▶ Start (or press Space)' : phase === 'count' ? 'Count-in…' : phase === 'listen' ? 'Listen…' : 'Tap here, any piano key, or Space'}
        </button>
        {result && (
          <div className="game-result" role="status">
            <b className="big">{result.score}</b>
            <span>
              {result.devs.filter((d) => d !== null).length} of {result.devs.length} notes
              {result.extra > 0 && `, ${result.extra} extra tap${result.extra === 1 ? '' : 's'}`}.{' '}
              {result.score >= 90 ? 'Spot on.' : result.devs.some((d) => d === null) ? 'The red notes were missed.' : 'The amber notes were a little early or late.'}
              {Math.abs(result.delay) >= 30 && ` You were steadily about ${Math.round(Math.abs(result.delay))} ms ${result.delay > 0 ? 'late' : 'early'}; that doesn’t cost points.`}
            </span>
          </div>
        )}
        <div className="rec-controls">
          {running ? (
            <button className="btn stop" onClick={halt}>
              ■ Stop
            </button>
          ) : (
            <>
              <button className="btn" onClick={() => fresh()}>
                New rhythm
              </button>
              {result && (
                <button className="btn" onClick={() => void start()}>
                  ↻ Same again
                </button>
              )}
              {result && (
                <button
                  className="btn primary"
                  onClick={() => {
                    const next = makeRhythm(stats.level, bars, seededRng(newSeed()));
                    setLine(next);
                    void start(next);
                  }}
                >
                  Next ›
                </button>
              )}
            </>
          )}
          <span className="muted small">Three in a row at 90 or more moves you up a level.</span>
        </div>
      </section>
    </div>
  );
}
