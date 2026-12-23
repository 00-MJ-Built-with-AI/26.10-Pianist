import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioCtx, resumeAudio } from '../audio/audio';
import { metronomeClick, piano } from '../audio/piano';
import type { KeyKind } from '../engine/controllers';
import { PedalTracker, summarise, type ChordTimes, type PedalMove, type PedalStyle, type Quality } from '../engine/pedal';
import { inputHub } from '../input/hub';
import { chordName } from '../music/chordName';
import { majorFifths, PROGRESSIONS, progressionExercise, TONICS } from '../music/exercises';
import { addPracticeTime } from '../store/db';
import { loadPref, savePref, useSettings } from '../store/settings';
import { celebrate, sfx } from './feedback';
import { Stage } from './stage';

interface Drill {
  id: string;
  name: string;
  style: PedalStyle;
  both: boolean; // left-hand roots too
  beats: 4 | 2;
  bpm: number;
  click: boolean;
  how: string;
}

const DRILLS: Drill[] = [
  { id: 'catch', name: 'Catch the chord', style: 'legato', both: false, beats: 4, bpm: 60, click: false, how: 'Right hand only, as slowly as you like. Play a chord, and lift the pedal as the keys go down. Press it again while you still hold the chord, then move your hand to the next one.' },
  { id: 'change', name: 'Clean changes', style: 'legato', both: true, beats: 4, bpm: 66, click: false, how: 'The same with both hands. The old chord should stop exactly when the new one starts: no blur and no gap.' },
  { id: 'quick', name: 'Quick changes', style: 'legato', both: true, beats: 2, bpm: 72, click: true, how: 'A new chord every two beats, with the metronome. Play, up, down; play, up, down.' },
  { id: 'direct', name: 'With the beat', style: 'direct', both: true, beats: 2, bpm: 80, click: true, how: 'For waltzes, marches and accents. Hand and foot go down together and come up together, with a short silence before the next chord.' },
];

interface Prefs {
  pc: number;
  progression: string;
  drill: string;
  best: Record<string, number>;
  bpm: Record<string, number>;
  click: Record<string, boolean>;
}

/** Keys and pedal around one chord, on a time line. */
function Timeline({ title, before, chord, pedal, now }: { title: string; before: ChordTimes | null; chord: ChordTimes; pedal: PedalMove[]; now: number }) {
  const FROM = -500;
  const TO = 900;
  const x = (t: number) => ((Math.max(FROM, Math.min(TO, t - chord.t)) - FROM) / (TO - FROM)) * 100;
  const bar = (a: number, b: number) => ({ left: `${x(a)}%`, width: `${Math.max(0, x(b) - x(a))}%` });
  const downs = pedal.flatMap((p, i) => (p.down ? [{ a: p.t, b: pedal.slice(i + 1).find((q) => !q.down)?.t ?? now }] : []));
  return (
    <figure className="pedal-line">
      <figcaption>{title}</figcaption>
      <div className="pedal-row">
        <span className="muted small">Keys</span>
        <div className="pedal-track">
          {before && <i className="old" style={bar(before.t, before.released ?? now)} title="The chord before" />}
          <i className="new" style={bar(chord.t, chord.released ?? now)} title="The new chord" />
        </div>
      </div>
      <div className="pedal-row">
        <span className="muted small">Pedal</span>
        <div className="pedal-track">
          {downs.map((d) => (
            <i key={d.a} className="foot" style={bar(d.a, d.b)} title="Pedal down" />
          ))}
          <u style={{ left: `${x(chord.t)}%` }} />
        </div>
      </div>
    </figure>
  );
}

const IDEAL: Record<PedalStyle, { before: ChordTimes; chord: ChordTimes; pedal: PedalMove[] }> = {
  legato: { before: { t: -900, released: -120 }, chord: { t: 0, released: 760 }, pedal: [{ t: -800, down: true }, { t: 60, down: false }, { t: 260, down: true }] },
  direct: { before: { t: -900, released: -330 }, chord: { t: 0, released: 560 }, pedal: [{ t: -900, down: true }, { t: -330, down: false }, { t: 0, down: true }, { t: 560, down: false }] },
};

const MARK: Record<Quality, string> = { good: '✓', ok: '~', bad: '✗' };

export function PedalTraining({ onExit }: { onExit: () => void }) {
  const settings = useSettings();
  const [prefs, setPrefs] = useState<Prefs>(() => ({ pc: 0, progression: 'I-IV-V-I', drill: 'catch', best: {}, bpm: {}, click: {}, ...loadPref<Partial<Prefs>>('pedal', {}) }));
  const update = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePref('pedal', next);
  };
  const drill = DRILLS.find((d) => d.id === prefs.drill) ?? DRILLS[0];
  const bpm = prefs.bpm[drill.id] ?? drill.bpm;
  const click = prefs.click[drill.id] ?? drill.click;
  const flats = majorFifths(prefs.pc) < 0;

  const chords = useMemo(() => {
    const song = progressionExercise({ pc: prefs.pc, minor: false, progression: prefs.progression, beatsPerChord: 4, bpm: 60 });
    const at = new Map<number, number[]>();
    for (const n of song.notes) if (drill.both || n.hand === 'R') at.set(n.start, [...(at.get(n.start) ?? []), n.pitch]);
    return [...at].sort((a, b) => a[0] - b[0]).map(([, pitches]) => pitches.sort((a, b) => a - b));
  }, [prefs.pc, prefs.progression, drill.both]);
  const names = useMemo(() => chords.map((c) => chordName(c, flats)), [chords, flats]);

  const [phase, setPhase] = useState<'idle' | 'demo' | 'run' | 'done'>('idle');
  const tracker = useRef<PedalTracker | null>(null);
  const [, redraw] = useState(0);
  const [last, setLast] = useState<number | null>(null); // the change shown below the chords
  const [demo, setDemo] = useState({ index: 0, pedal: false });
  const [pedal, setPedal] = useState(inputHub.pedal);
  const [isBest, setIsBest] = useState(false);
  const timers = useRef<number[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  if (import.meta.env.DEV) Object.assign(window, { __pianistPedal: tracker });

  const stop = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    piano.stopAll('accomp');
    tracker.current = null;
    setLast(null);
    setPhase('idle');
  }, []);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Time spent here counts as practice.
  useEffect(() => {
    const started = performance.now();
    return () => {
      const sec = (performance.now() - started) / 1000;
      if (sec >= 20) void addPracticeTime(sec).catch(() => {});
    };
  }, []);

  /** Pianist plays the chords, with the pedal lamp showing what the foot does. */
  const hear = async () => {
    stop();
    await resumeAudio();
    await piano.load();
    setPhase('demo');
    const step = (60 / bpm) * drill.beats;
    const t0 = audioCtx().currentTime + 0.2;
    const later = (sec: number, run: () => void) => timers.current.push(window.setTimeout(run, sec * 1000));
    chords.forEach((c, i) => {
      const t = i * step;
      const hold = drill.style === 'legato' ? step + 0.06 : step * 0.55;
      for (const p of c) piano.noteOn(p, 74, { when: t0 + t, duration: hold, bus: 'accomp' });
      const at = t + 0.2;
      if (drill.style === 'legato') {
        later(at, () => setDemo({ index: i, pedal: i === 0 }));
        later(at + 0.06, () => setDemo({ index: i, pedal: false }));
        later(at + 0.28, () => setDemo({ index: i, pedal: true }));
      } else {
        later(at, () => setDemo({ index: i, pedal: true }));
        later(at + hold, () => setDemo({ index: i, pedal: false }));
      }
    });
    later(chords.length * step + 0.6, () => setPhase('idle'));
  };

  const begin = useCallback(async () => {
    stop();
    await resumeAudio();
    void piano.load();
    tracker.current = new PedalTracker(drill.style, chords, inputHub.pedal, performance.now());
    setIsBest(false);
    setPhase('run');
  }, [stop, drill.style, chords]);

  // A steady click while playing.
  useEffect(() => {
    if (phase !== 'run' || !click) return;
    const beat = 60 / bpm;
    let next = audioCtx().currentTime + 0.4;
    let n = 0;
    const t = window.setInterval(() => {
      while (next < audioCtx().currentTime + 0.25) {
        metronomeClick(next, n++ % drill.beats === 0, settings.clickSound);
        next += beat;
      }
    }, 50);
    return () => window.clearInterval(t);
  }, [phase, click, bpm, drill.beats, settings.clickSound]);

  const bestRef = useRef(update);
  bestRef.current = update;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    const offPedalLamp = inputHub.onPedal((down) => setPedal(down));
    if (phase !== 'run') return offPedalLamp;
    // Note times are corrected for latency but key releases and pedals aren't: put them on one clock.
    const settle = () => {
      const tr = tracker.current;
      if (!tr) return;
      const i = tr.update(performance.now());
      if (i !== null) {
        setLast(i);
        if (tr.verdicts[i]?.quality === 'bad') sfx('miss');
      }
      redraw((n) => n + 1);
      if (tr.done) {
        const s = summarise(tr.verdicts);
        const old = prefsRef.current.best[drill.id] ?? 0;
        if (s.score > old) {
          bestRef.current({ best: { ...prefsRef.current.best, [drill.id]: s.score } });
          setIsBest(old > 0);
        }
        if (s.score >= 90) {
          celebrate();
          sfx('success');
        }
        setPhase('done');
      }
    };
    const offs = [
      offPedalLamp,
      inputHub.onNote((n) => {
        tracker.current?.noteOn(n.pitch, n.source === 'midi' ? n.time + inputHub.midiLatency : n.time);
        settle();
      }),
      inputHub.onNoteOff((pitch, time) => {
        tracker.current?.noteOff(pitch, time);
        settle();
      }),
      inputHub.onPedal((down, time) => {
        tracker.current?.setPedal(down, time);
        settle();
      }),
    ];
    // The last chord is judged a moment after it, even if nothing more happens.
    const t = window.setInterval(() => tracker.current && tracker.current.index >= tracker.current.target.length && settle(), 300);
    return () => {
      offs.forEach((off) => off());
      window.clearInterval(t);
    };
  }, [phase, drill.id]);

  // Space starts and stops. Shift is the pedal on a computer keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || /^(SELECT|INPUT|BUTTON)$/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault();
      if (phase === 'run' || phase === 'demo') stop();
      else void begin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, begin, stop]);

  const tr = tracker.current;
  const current = phase === 'demo' ? demo.index : phase === 'run' ? (tr?.index ?? 0) : -1;
  const targets = useRef<number[]>([]);
  targets.current = phase === 'demo' || phase === 'run' ? (chords[current] ?? []) : (chords[0] ?? []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stage = new Stage(canvas);
    stage.setSong(null, false);
    stage.setRange(36, 84);
    stage.resize();
    const ro = new ResizeObserver(() => stage.resize());
    ro.observe(canvas);
    let raf = 0;
    const tick = () => {
      const held = new Map<number, KeyKind>();
      for (const p of inputHub.held.keys()) held.set(p, targets.current.includes(p) || tracker.current?.chords.at(-1)?.down.has(p) ? 'good' : 'neutral');
      stage.draw({
        beat: 0,
        now: performance.now(),
        bps: 1,
        marks: null,
        userHands: ['R', 'L'],
        showFalling: false,
        targets: targets.current,
        held,
        flashes: [],
        waiting: false,
        loop: null,
        hideCues: false,
        display: { ...settings, showTargets: true },
        preferFlats: flats,
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [settings, flats]);

  const lamp = phase === 'demo' ? demo.pedal : pedal;
  const verdict = last !== null ? tr?.verdicts[last] : null;
  const sum = phase === 'done' && tr ? summarise(tr.verdicts) : null;
  const ideal = IDEAL[drill.style];
  const busy = phase === 'run' || phase === 'demo';

  return (
    <div className="ear">
      <div className="section-head">
        <button className="btn ghost" onClick={onExit}>
          ← Exercises
        </button>
        <h2>Pedal training</h2>
      </div>
      <nav className="shelf">
        {DRILLS.map((d) => (
          <button
            key={d.id}
            className={`shelf-chip ${drill.id === d.id ? 'active' : ''}`}
            onClick={() => {
              stop();
              update({ drill: d.id });
            }}
          >
            {d.name} {prefs.best[d.id] !== undefined && <span className="count">{prefs.best[d.id]}</span>}
          </button>
        ))}
      </nav>

      <section className="ex-card ear-card">
        <p className="pedal-how">{drill.how}</p>
        <div className="form">
          <label>
            Key
            <select
              value={prefs.pc}
              disabled={busy}
              onChange={(e) => {
                stop();
                update({ pc: Number(e.target.value) });
              }}
            >
              {TONICS.map((t) => (
                <option key={t.pc} value={t.pc}>
                  {t.major} major
                </option>
              ))}
            </select>
          </label>
          <label>
            Chords
            <select
              value={prefs.progression}
              disabled={busy}
              onChange={(e) => {
                stop();
                update({ progression: e.target.value });
              }}
            >
              {PROGRESSIONS.major.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tempo
            <input
              type="number"
              min={40}
              max={160}
              value={bpm}
              disabled={busy}
              onChange={(e) => update({ bpm: { ...prefs.bpm, [drill.id]: Math.max(30, Math.min(200, Number(e.target.value) || drill.bpm)) } })}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={click} disabled={busy} onChange={(e) => update({ click: { ...prefs.click, [drill.id]: e.target.checked } })} />
            Metronome
          </label>
        </div>

        <ol className="pedal-chords">
          {names.map((n, i) => {
            const v = tr?.verdicts[i];
            return (
              <li key={i}>
                <button className={`pedal-chord ${i === current ? 'now' : ''} ${v ? v.quality : ''} ${i === last ? 'picked' : ''}`} disabled={!v} onClick={() => setLast(i)}>
                  {n}
                  <span aria-label={v?.text}>{v ? MARK[v.quality] : ''}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="pedal-now">
          <span className={`pedal-lamp ${lamp ? 'down' : ''}`}>Pedal {lamp ? 'down' : 'up'}</span>
          <div className="ear-status">
            {phase === 'idle' && <span className="muted">Press Start (or Space), then play {names[0]}.</span>}
            {phase === 'demo' && <span>Listen, and watch the pedal light.</span>}
            {phase === 'run' && !verdict && <span>Play {names[current] ?? 'on'}{drill.beats === 2 && click ? ' on the first click of every two' : ''}.</span>}
            {phase !== 'done' && verdict && <span className={verdict.quality === 'good' ? 'ok' : verdict.quality === 'bad' ? 'bad' : ''}>{verdict.text}</span>}
            {sum && (
              <span>
                <b>{sum.score}</b> points, {sum.clean} of {sum.total} clean{isBest ? '. Your best so far!' : '.'}
              </span>
            )}
          </div>
        </div>

        {sum && (
          <div className="pedal-sum">
            <b>Tip:</b> {sum.tip}
            {drill.style === 'legato' && sum.lift !== null && sum.press !== null && (
              <div className="muted small">
                Your usual change: up {Math.round(sum.lift)} ms and down again {Math.round(sum.press)} ms after the chord. Press a chord above to see what happened there.
              </div>
            )}
          </div>
        )}

        <div className="rec-controls">
          {busy ? (
            <button className="btn" onClick={stop}>
              ■ Stop
            </button>
          ) : (
            <>
              <button className="btn primary" onClick={() => void begin()}>
                {phase === 'done' ? '↻ Again' : '▶ Start'}
              </button>
              <button className="btn" onClick={() => void hear()}>
                Hear it first
              </button>
            </>
          )}
        </div>

        <div className="pedal-lines">
          <Timeline title="How it should look" {...ideal} now={900} />
          {tr && last !== null && tr.chords[last] && (
            <Timeline title={`You, on ${names[last]}`} before={tr.chords[last - 1] ?? null} chord={tr.chords[last]} pedal={tr.pedal} now={performance.now()} />
          )}
        </div>
        {phase === 'done' && last !== null && verdict && <div className="small">{verdict.text}</div>}
        <canvas ref={canvasRef} className="ear-keys" />
        <div className="muted small">Needs a piano connected by MIDI, with its pedal plugged in; the microphone can't hear the pedal. To try it on a computer keyboard, hold Shift as the pedal.</div>
      </section>
    </div>
  );
}
