import { useCallback, useEffect, useRef, useState } from 'react';
import { perfToAudio, resumeAudio } from '../audio/audio';
import { playDrum, stopBand } from '../audio/band';
import { metronomeClick } from '../audio/piano';
import { barClicks, bpmAt, clampBpm, DEFAULT_METRO, MAX_BPM, MIN_BPM, silentBar, tapTempo, tempoWord, type BeatKind, type Metro } from '../music/metronome';
import { loadPref, savePref } from '../store/settings';
import { Pick, ToolHead, useFrame, useToolTime } from './bits';
import type { ToolProps } from './tools';

const NEXT: Record<BeatKind, BeatKind> = { accent: 'beat', beat: 'off', off: 'accent' };
const beatsOf = (n: number): BeatKind[] => Array.from({ length: n }, (_, i) => (i === 0 || (n === 6 && i === 3) ? 'accent' : 'beat'));

interface Saved {
  name: string;
  metro: Metro;
}

/** A full metronome, for practising from paper books. */
export function MetronomePage({ onExit }: ToolProps) {
  const [m, setM] = useState<Metro>(() => ({ ...DEFAULT_METRO, ...loadPref<Partial<Metro>>('metro', {}) }));
  const [saved, setSaved] = useState<Saved[]>(() => loadPref('metros', []));
  const [on, setOn] = useState(false);
  const [now, setNow] = useState({ beat: -1, bar: 0, bpm: 0, quiet: false });
  const [secs, setSecs] = useState(0);
  const taps = useRef<number[]>([]);
  const live = useRef(m);
  live.current = m;
  useToolTime(on);

  const set = (patch: Partial<Metro>) => {
    const next = { ...m, ...patch };
    setM(next);
    savePref('metro', next);
  };

  /* Clicks are scheduled beat by beat, a little ahead, so changes apply from the next beat. A hidden page wakes only once a second, so it looks further. */
  const engine = useRef<{ bar: number; beat: number; t: number; queue: Array<{ t: number; beat: number; bar: number; bpm: number; quiet: boolean }>; started: number } | null>(null);
  useEffect(() => {
    if (!on) return;
    const e = { bar: 0, beat: 0, t: performance.now() + 120, queue: [] as Array<{ t: number; beat: number; bar: number; bpm: number; quiet: boolean }>, started: performance.now() };
    engine.current = e;
    const tick = () => {
      const ahead = performance.now() + (document.hidden ? 2200 : 160);
      while (e.t < ahead) {
        const cur = live.current;
        if (e.beat >= cur.beats.length) {
          e.beat = 0;
          e.bar++;
        }
        const bpm = bpmAt(cur, e.bar);
        const ms = 60000 / bpm;
        const quiet = silentBar(cur, e.bar);
        if (!quiet)
          for (const c of barClicks(cur)) {
            if (Math.floor(c.at + 1e-6) !== e.beat) continue;
            const when = perfToAudio(e.t + (c.at - e.beat) * ms);
            if (cur.sound === 'drums') playDrum(c.level === 'accent' ? 'kick' : c.level === 'beat' ? 'snare' : 'hat', when, c.level === 'sub' ? 60 : 95);
            else metronomeClick(when, c.level, cur.sound);
          }
        e.queue.push({ t: e.t, beat: e.beat, bar: e.bar, bpm, quiet });
        e.t += ms;
        e.beat++;
      }
    };
    tick();
    const timer = window.setInterval(tick, 25);
    return () => {
      window.clearInterval(timer);
      stopBand();
      engine.current = null;
      setNow({ beat: -1, bar: 0, bpm: 0, quiet: false });
    };
  }, [on]);

  useFrame(on, (t) => {
    const e = engine.current;
    if (!e) return;
    let last = null;
    while (e.queue.length && e.queue[0].t <= t) last = e.queue.shift()!;
    if (last) setNow({ beat: last.beat, bar: last.bar, bpm: last.bpm, quiet: last.quiet });
    const s = Math.floor((t - e.started) / 1000);
    if (s !== secs) setSecs(s);
  });

  const toggle = useCallback(async () => {
    await resumeAudio();
    setSecs(0);
    setOn((v) => !v);
  }, []);
  const tap = (t: number) => {
    taps.current = [...taps.current, t].slice(-9);
    const bpm = tapTempo(taps.current);
    if (bpm) set({ bpm });
  };
  const keys = useRef({ toggle, tap, m, set });
  keys.current = { toggle, tap, m, set };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
      const k = keys.current;
      if (e.code === 'Space') void k.toggle();
      else if (e.code === 'KeyT') k.tap(e.timeStamp);
      else if (e.code === 'ArrowUp') k.set({ bpm: clampBpm(k.m.bpm + 1) });
      else if (e.code === 'ArrowDown') k.set({ bpm: clampBpm(k.m.bpm - 1) });
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && (e.target as HTMLElement).tagName === 'BUTTON' && e.preventDefault();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const bpm = on && now.bpm ? now.bpm : m.bpm;
  const num = (value: number, min: number, max: number, label: string, fn: (v: number) => void) => (
    <input type="number" className="num-in" min={min} max={max} value={value} aria-label={label} onChange={(e) => e.target.value && fn(Math.max(min, Math.min(max, Number(e.target.value))))} />
  );
  return (
    <div className="ear tool">
      <ToolHead title="Metronome" onExit={onExit} />
      <section className="ex-card metro">
        <div className="metro-top">
          <button className="btn" onClick={() => set({ bpm: clampBpm(m.bpm - 1) })} aria-label="One slower">
            −
          </button>
          <div className="metro-bpm">
            <b>{bpm}</b>
            <span className="muted">
              {tempoWord(bpm)}
              {on && m.climb.on && bpm !== m.climb.to && ` · heading for ${m.climb.to}`}
            </span>
          </div>
          <button className="btn" onClick={() => set({ bpm: clampBpm(m.bpm + 1) })} aria-label="One faster">
            +
          </button>
        </div>
        <input type="range" min={MIN_BPM} max={MAX_BPM} value={m.bpm} aria-label="Tempo" onChange={(e) => set({ bpm: Number(e.target.value) })} />
        <div className={`metro-beats ${now.quiet && on ? 'quiet' : ''}`}>
          {m.beats.map((k, i) => (
            <button key={i} className={`${k} ${on && now.beat === i ? 'now' : ''}`} title="Press to change: strong, normal, silent" aria-label={`Beat ${i + 1}: ${k === 'accent' ? 'strong' : k === 'beat' ? 'normal' : 'silent'}`} onClick={() => set({ beats: m.beats.map((x, j) => (j === i ? NEXT[x] : x)) })}>
              {i + 1}
            </button>
          ))}
        </div>
        <div className="rec-controls">
          <button className={`btn ${on ? 'stop' : 'primary'}`} onClick={() => void toggle()}>
            {on ? '■ Stop' : '▶ Start'}
          </button>
          <button className="btn" onPointerDown={(e) => tap(e.timeStamp)} title="Tap at least twice, or press T">
            👆 Tap tempo
          </button>
          {on && (
            <span className="muted small">
              Bar {now.bar + 1} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
              {now.quiet && ' · keep counting…'}
            </span>
          )}
        </div>
        <div className="form">
          <label>
            Beats in a bar
            <select value={m.beats.length} onChange={(e) => set({ beats: beatsOf(Number(e.target.value)) })}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Inside each beat
            <select value={String(m.sub)} onChange={(e) => set({ sub: e.target.value === 'swing' ? 'swing' : (Number(e.target.value) as Metro['sub']) })}>
              <option value="1">Nothing</option>
              <option value="2">Eighths</option>
              <option value="3">Triplets</option>
              <option value="4">Sixteenths</option>
              <option value="swing">Swing</option>
            </select>
          </label>
          <label>
            Sound
            <select value={m.sound} onChange={(e) => set({ sound: e.target.value as Metro['sound'] })}>
              <option value="beep">Beep</option>
              <option value="wood">Wood block</option>
              <option value="cowbell">Cowbell</option>
              <option value="drums">Drum kit</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={m.climb.on} onChange={(e) => set({ climb: { ...m.climb, on: e.target.checked } })} /> Change speed gradually
        </label>
        {m.climb.on && (
          <div className="sentence">
            by {num(m.climb.by, 1, 40, 'Step', (by) => set({ climb: { ...m.climb, by } }))} every {num(m.climb.every, 1, 64, 'Bars', (every) => set({ climb: { ...m.climb, every } }))} bars, until{' '}
            {num(m.climb.to, MIN_BPM, MAX_BPM, 'Final tempo', (to) => set({ climb: { ...m.climb, to } }))}
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={m.gap.on} onChange={(e) => set({ gap: { ...m.gap, on: e.target.checked } })} /> Leave bars silent, to test your inner beat
        </label>
        {m.gap.on && (
          <div className="sentence">
            {num(m.gap.play, 1, 16, 'Bars with clicks', (play) => set({ gap: { ...m.gap, play } }))} with clicks, then {num(m.gap.rest, 1, 16, 'Silent bars', (rest) => set({ gap: { ...m.gap, rest } }))} silent
          </div>
        )}
        <div className="pick">
          <Pick value={-1} options={saved.map((s, i) => [i, s.name] as [number, string])} onChange={(i) => set(saved[i].metro)} />
          <button
            className="seg"
            onClick={() => {
              const name = window.prompt('A name for this setting', `${m.bpm} · ${m.beats.length} beats`)?.trim();
              if (!name) return;
              const next = [...saved.filter((s) => s.name !== name), { name, metro: m }].slice(-12);
              setSaved(next);
              savePref('metros', next);
            }}
          >
            ＋ Save this setting
          </button>
          {saved.length > 0 && (
            <button
              className="seg"
              onClick={() => {
                const name = window.prompt(`Which one should go? ${saved.map((s) => s.name).join(', ')}`)?.trim();
                const next = saved.filter((s) => s.name !== name);
                setSaved(next);
                savePref('metros', next);
              }}
            >
              Remove one
            </button>
          )}
        </div>
        <div className="muted small">Space starts and stops, T taps the tempo, ↑ and ↓ change it. Press a beat to make it strong, normal or silent.</div>
      </section>
    </div>
  );
}
