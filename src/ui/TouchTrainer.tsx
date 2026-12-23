import { useRef, useState } from 'react';
import { judgeTouch, TOUCH_DRILLS, type Stroke, type TouchKind, type TouchResult } from '../engine/touch';
import { noteLabel } from '../music/pitch';
import { loadPref, savePref } from '../store/settings';
import { Keys, ToolHead, useNotes, useToolTime } from './bits';
import { celebrate } from './feedback';
import type { ToolProps } from './tools';

type Log = Partial<Record<TouchKind, number[]>>; // the latest scores, oldest first

const MARKS: Array<[number, string]> = [
  [30, 'pp'],
  [45, 'p'],
  [62, 'mp'],
  [76, 'mf'],
  [98, 'f'],
  [116, 'ff'],
];

/** How loud each note was, as bars; the ones that missed the aim are marked. */
function Bars({ id, played, ok }: { id: TouchKind; played: Stroke[][]; ok?: boolean[] }) {
  const drill = TOUCH_DRILLS.find((d) => d.id === id)!;
  const n = drill.steps.length;
  const W = 640;
  const H = 170;
  const left = 30;
  const w = (W - left) / n;
  const y = (v: number) => H - 22 - (v / 127) * (H - 34);
  return (
    <svg className="touch-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Loudness of each note">
      {MARKS.filter(([, m]) => ['p', 'mf', 'f'].includes(m)).map(([v, m]) => (
        <g key={m}>
          <line x1={left} x2={W} y1={y(v)} y2={y(v)} />
          <text x={left - 8} y={y(v) + 4} textAnchor="end">
            {m}
          </text>
        </g>
      ))}
      {drill.steps.map((step, i) => {
        const x = left + i * w;
        const s = played[i];
        const aim = drill.aim?.[i];
        const bw = Math.min(26, w * 0.6);
        return (
          <g key={i}>
            {aim && <rect className="aim" x={x + 2} width={w - 4} y={y(aim.hi)} height={y(aim.lo) - y(aim.hi)} rx={4} />}
            {s &&
              [...s]
                .sort((a, b) => a.pitch - b.pitch)
                .map((k, j) => {
                  const each = (step.length > 1 ? bw / step.length : bw) - (step.length > 1 ? 2 : 0);
                  const top = step.length > 1 && j === s.length - 1;
                  return (
                    <rect key={j} className={`${ok && !ok[i] ? 'off' : ''} ${step.length > 1 && !top ? 'under' : ''}`} x={x + (w - bw) / 2 + j * (each + 2)} width={each} y={y(k.velocity)} height={H - 22 - y(k.velocity)} rx={Math.min(4, each / 2)}>
                      <title>{`${noteLabel(k.pitch, 'octave')}: ${k.velocity}`}</title>
                    </rect>
                  );
                })}
            <text x={x + w / 2} y={H - 6} textAnchor="middle" className={ok && !ok[i] ? 'off' : ''}>
              {aim ? aim.mark : step.length > 1 ? i + 1 : noteLabel(step[0], 'letter')}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Loud and soft on cue, even scales and a singing top note. */
export function TouchTrainer({ onExit }: ToolProps) {
  const [id, setId] = useState<TouchKind>(() => loadPref('touchKind', 'even'));
  const [log, setLog] = useState<Log>(() => loadPref<Log>('touchLog', {}));
  const [played, setPlayed] = useState<Stroke[][]>([]);
  const [result, setResult] = useState<TouchResult | null>(null);
  const [going, setGoing] = useState(false);
  const [note, setNote] = useState('');
  const [flat, setFlat] = useState(false);
  const drill = TOUCH_DRILLS.find((d) => d.id === id)!;
  const group = useRef<Stroke[]>([]);
  useToolTime(going);

  const reset = (run: boolean) => {
    group.current = [];
    setPlayed([]);
    setResult(null);
    setNote('');
    setGoing(run);
  };

  useNotes(going, (n) => {
    if (n.source !== 'midi') setFlat(true);
    const step = drill.steps[played.length];
    if (!step) return;
    if (!step.includes(n.pitch)) {
      setNote(`That was ${noteLabel(n.pitch, 'octave')}. Next: ${step.map((p) => noteLabel(p, 'octave')).join(' + ')}`);
      return;
    }
    setNote('');
    // The notes of a chord belong together when they land within a moment of each other.
    group.current = [...group.current.filter((s) => s.pitch !== n.pitch && n.time - s.t < 1200), { pitch: n.pitch, velocity: n.velocity, t: n.time }];
    if (group.current.length < step.length) return;
    const next = [...played, group.current];
    group.current = [];
    setPlayed(next);
    if (next.length < drill.steps.length) return;
    const r = judgeTouch(drill, next);
    setResult(r);
    setGoing(false);
    const scores = [...(log[id] ?? []), r.score].slice(-20);
    if (r.score >= 90 && r.score > Math.max(0, ...(log[id] ?? []))) celebrate();
    const nextLog = { ...log, [id]: scores };
    setLog(nextLog);
    savePref('touchLog', nextLog);
  });

  const step = drill.steps[played.length];
  const aim = drill.aim?.[played.length];
  const recent = log[id] ?? [];
  return (
    <div className="ear tool">
      <ToolHead title="Touch and evenness" onExit={onExit} />
      <div className="shelf">
        {TOUCH_DRILLS.map((d) => (
          <button
            key={d.id}
            className={`shelf-chip ${d.id === id ? 'active' : ''}`}
            aria-pressed={d.id === id}
            onClick={() => {
              setId(d.id);
              savePref('touchKind', d.id);
              reset(false);
            }}
          >
            {d.name}
          </button>
        ))}
      </div>
      <section className="ex-card">
        <p className="muted">{drill.how}</p>
        {flat && (
          <div className="small warn-text" role="status">
            Loudness can only be measured from a piano connected by MIDI (USB or Bluetooth). Computer keys and the screen always play equally loudly, and the microphone only gives an estimate.
          </div>
        )}
        <div className="chart-now" aria-live="polite">
          {going && step && (
            <>
              <b>{aim ? aim.mark : step.map((p) => noteLabel(p, 'letter')).join(' ')}</b>
              <span className="muted">{note || (aim ? { p: 'soft', mf: 'medium', f: 'loud' }[aim.mark] : `${played.length + 1} of ${drill.steps.length}`)}</span>
            </>
          )}
          {!going && !result && <span className="muted">Press Start, then play at a comfortable speed.</span>}
          {result && (
            <>
              <b>{result.score}</b>
              <span>{result.facts.join(' · ')}</span>
            </>
          )}
        </div>
        <Bars id={id} played={played} ok={result?.ok} />
        {result && <p>{result.tip}</p>}
        <div className="rec-controls">
          <button className={`btn ${going ? 'stop' : 'primary'}`} onClick={() => reset(!going)}>
            {going ? '■ Stop' : result ? '↻ Again' : '▶ Start'}
          </button>
          {recent.length > 0 && (
            <span className="muted small">
              Best {Math.max(...recent)} · last tries {recent.slice(-5).join(', ')}
            </span>
          )}
        </div>
        <Keys from={48} to={84} targets={going && step ? step : []} />
      </section>
    </div>
  );
}
