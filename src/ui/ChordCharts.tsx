import { useEffect, useMemo, useRef, useState } from 'react';
import { resumeAudio } from '../audio/audio';
import { stopBand } from '../audio/band';
import { piano } from '../audio/piano';
import { Clock } from '../engine/clock';
import { BandScheduler, buildClicks, ClickScheduler, NoteScheduler } from '../engine/scheduler';
import { inputHub } from '../input/hub';
import { bandEvents, suggestStyle } from '../music/band';
import { bassNote, chartSong, chartSpans, chordsOf, chordSymbol, judgeChord, parseChart, prefersFlats, QUALITIES, splitAtBars, transposeChord, voice, type ChordSpan } from '../music/chords';
import { songToMusicXml } from '../music/musicxml';
import { buildMeasures, measureIndexAt } from '../music/song';
import type { Song } from '../music/types';
import { addPracticeTime } from '../store/db';
import { getSettings, loadPref, savePref, useSettings } from '../store/settings';
import { BandControls } from './BandMenu';
import { Keys, Pick, Popover, ToolHead, useFrame, useNotes } from './bits';
import { celebrate } from './feedback';
import type { ToolProps } from './tools';

interface Chart {
  id: string;
  title: string;
  text: string;
  timeSig: [number, number];
  bpm: number;
}

const EXAMPLES: Chart[] = [
  { id: 'ex-pop', title: 'Four chords', text: 'C | G | Am | F\nC | G | Am F | C', timeSig: [4, 4], bpm: 92 },
  { id: 'ex-blues', title: '12-bar blues in C', text: 'C7 | F7 | C7 | C7\nF7 | F7 | C7 | C7\nG7 | F7 | C7 | G7', timeSig: [4, 4], bpm: 104 },
  { id: 'ex-jazz', title: 'Two-five-ones', text: 'Dm7 | G7 | Cmaj7 | %\nBm7b5 | E7 | Am7 | %\nDm7 | G7 | Em7 | A7\nDm7 | G7 | C6 | %', timeSig: [4, 4], bpm: 120 },
  { id: 'ex-waltz', title: 'Minor waltz', text: 'Am | Dm | E7 | Am\nF | C | E7 | Am', timeSig: [3, 4], bpm: 108 },
];

type Verdict = 'good' | 'ok' | 'missed';

export function ChordCharts({ songs, onExit, onSave, onPlay }: ToolProps) {
  const settings = useSettings();
  const [charts, setCharts] = useState<Chart[]>(() => loadPref<Chart[]>('charts', []));
  const [chart, setChart] = useState<Chart>(() => ({ ...EXAMPLES[0], ...loadPref<Partial<Chart>>('chartOpen', {}) }));
  const [songId, setSongId] = useState<string | null>(null);
  const [shift, setShift] = useState(0);
  const [mode, setMode] = useState<'wait' | 'band'>(() => loadPref('chartMode', 'wait'));
  const [showKeys, setShowKeys] = useState<boolean>(() => loadPref('chartKeys', true));
  const [melody, setMelody] = useState(true);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState({ index: -1, beat: 0 });
  const [verdicts, setVerdicts] = useState<Record<number, Verdict>>({});
  const [done, setDone] = useState<number | null>(null);

  const song = songId ? (songs.find((s) => s.id === songId) ?? null) : null;
  const edit = (patch: Partial<Chart>) => {
    const next = { ...chart, ...patch };
    setChart(next);
    savePref('chartOpen', next);
  };
  const parsed = useMemo(() => parseChart(chart.text), [chart.text]);
  const timeSig = song?.timeSig ?? chart.timeSig;
  const bar = (timeSig[0] * 4) / timeSig[1];
  const measures = useMemo(() => song?.measures ?? buildMeasures(Math.max(1, parsed.bars.length) * bar, timeSig, 0), [song, parsed, bar, timeSig]);
  const spans = useMemo<ChordSpan[]>(
    () => (song ? splitAtBars(chordsOf(song), song.measures) : chartSpans(parsed, bar)).map((c) => transposeChord(c, shift)),
    [song, parsed, bar, shift],
  );
  const flats = prefersFlats(spans);
  const bpm = song ? song.bpm : chart.bpm;
  const [rate, setRate] = useState(1);
  const voicings = useMemo(() => {
    let prev: number[] | null = null;
    return spans.map((s) => [bassNote(s, 36), ...(prev = voice(s, prev))]);
  }, [spans]);

  /* ---- playing */
  const run = useRef<{ clock: Clock; band: BandScheduler | null; clicks: ClickScheduler; tune: NoteScheduler | null; index: number; played: number[]; started: number; end: number } | null>(null);
  const verdictsRef = useRef<Record<number, Verdict>>({});

  const stop = () => {
    const r = run.current;
    if (r) void addPracticeTime((performance.now() - r.started) / 1000).catch(() => {});
    run.current = null;
    stopBand();
    piano.stopAll('accomp');
    setRunning(false);
  };
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => () => stopRef.current(), []);

  const finish = () => {
    stop();
    const all = Object.values(verdictsRef.current);
    const score = Math.round((all.reduce((a, v) => a + (v === 'good' ? 1 : v === 'ok' ? 0.5 : 0), 0) / Math.max(1, spans.length)) * 100);
    setDone(score);
    if (score >= 90) celebrate();
  };

  const start = async () => {
    if (!spans.length) return;
    await resumeAudio();
    void piano.load();
    setDone(null);
    verdictsRef.current = {};
    setVerdicts({});
    const clock = new Clock();
    clock.bps = (bpm * rate) / 60;
    const s = getSettings();
    const fake = { measures, timeSig, notes: [] } as unknown as Song;
    const parts = { drums: s.band.drums, bass: s.band.bass, chords: s.band.chords };
    const events = bandEvents({ spans, measures, timeSig, style: s.band.style === 'auto' ? suggestStyle({ timeSig, bpm }) : s.band.style, parts });
    const last = spans[spans.length - 1].end;
    run.current = {
      clock,
      band: new BandScheduler(events),
      clicks: new ClickScheduler(buildClicks(fake, 0, bar), s.clickSound),
      tune: song && melody ? new NoteScheduler(song.notes.filter((n) => n.hand === 'R').map((n) => ({ ...n, pitch: n.pitch + shift }))) : null,
      index: 0,
      played: [],
      started: performance.now(),
      end: last,
    };
    if (mode === 'band') {
      const lead = measures[0].number === 0 ? bar - measures[0].length : bar;
      clock.start(-lead, performance.now() + 150);
    }
    run.current.band!.reset(0);
    run.current.tune?.reset(0);
    run.current.clicks.reset(-bar);
    setNow({ index: mode === 'wait' ? 0 : -1, beat: -bar });
    setRunning(true);
  };

  const judge = (i: number, v: Verdict) => {
    verdictsRef.current = { ...verdictsRef.current, [i]: v };
    setVerdicts(verdictsRef.current);
  };

  useNotes(running, (n) => {
    const r = run.current;
    if (!r) return;
    if (mode === 'band') {
      const beat = r.clock.beatAt(n.time);
      // A chord played just before the change belongs to the next one.
      const next = spans[r.index + 1];
      if (next && beat > next.start - 0.3 && beat >= (spans[r.index]?.start ?? -9) + 0.3) advance(r.index + 1);
      r.played.push(n.pitch);
      return;
    }
    const held = [...inputHub.held.keys()];
    if (judgeChord(spans[r.index], held) !== 'good') return;
    judge(r.index, 'good');
    if (r.index >= spans.length - 1) finish();
    else {
      r.index++;
      setNow({ index: r.index, beat: spans[r.index].start });
    }
  });

  const advance = (to: number) => {
    const r = run.current!;
    if (r.index >= 0 && r.index < spans.length && verdictsRef.current[r.index] === undefined && r.started) {
      // Keys still held from the chord before count when nothing new was played (the same chord again).
      const same = r.index > 0 && spans[r.index - 1].root === spans[r.index].root && spans[r.index - 1].quality === spans[r.index].quality;
      judge(r.index, judgeChord(spans[r.index], r.played.length ? r.played : same ? [...inputHub.held.keys()] : []));
    }
    r.index = to;
    r.played = [];
  };

  useFrame(running && mode === 'band', (t) => {
    const r = run.current;
    if (!r) return;
    r.clicks.run(r.clock, t, Infinity, settings.metronomeFade === 'off' && !settings.band.drums, Math.max(0, measures[0].number === 0 ? measures[0].length : 0));
    r.band?.run(r.clock, t, Infinity, r.end);
    r.tune?.run(r.clock, t, Infinity, r.end);
    const beat = r.clock.beatAt(t);
    const next = spans[r.index + 1];
    if (next && beat >= next.start + 0.35 && beat < r.end) advance(r.index + 1);
    if (beat >= r.end + 0.2) {
      advance(r.index);
      finish();
      return;
    }
    const at = spans.findIndex((s) => beat >= s.start && beat < s.end);
    if (at !== now.index) setNow({ index: at, beat });
  });

  const current = spans[now.index] ?? null;
  const upcoming = spans[now.index + 1] ?? null;
  const rows = measures.map((m) => ({ m, chords: spans.map((s, i) => ({ s, i })).filter(({ s }) => measureIndexAt(measures, s.start) === m.index) }));
  const saved = charts.find((c) => c.id === chart.id);

  const saveChart = () => {
    const c = { ...chart, id: chart.id.startsWith('ex-') ? `chart-${Date.now().toString(36)}` : chart.id, title: chart.title.trim() || 'My chart' };
    const next = [c, ...charts.filter((x) => x.id !== c.id)];
    setCharts(next);
    savePref('charts', next);
    edit(c);
  };
  const toPiece = async () => {
    const s = chartSong({ id: `chart-${Date.now().toString(36)}`, title: chart.title || 'My chart', spans, timeSig, bpm, bars: measures.length });
    s.scoreXml = songToMusicXml(s);
    await onSave(s);
    onPlay(s, { mode: 'learn' });
  };

  return (
    <div className="ear tool">
      <ToolHead title="Chord charts" onExit={onExit} />
      <p className="muted">Play from chord names, like a band does. Any position and any octave counts, with one hand or two.</p>
      <section className="ex-card">
        <div className="form">
          <label>
            Chart
            <select
              value={song ? `song:${song.id}` : chart.id}
              disabled={running}
              onChange={(e) => {
                const v = e.target.value;
                setVerdicts({});
                setDone(null);
                setShift(0);
                setNow({ index: -1, beat: 0 });
                if (v.startsWith('song:')) setSongId(v.slice(5));
                else {
                  setSongId(null);
                  edit([...charts, ...EXAMPLES].find((c) => c.id === v) ?? EXAMPLES[0]);
                }
              }}
            >
              {!charts.some((c) => c.id === chart.id) && !EXAMPLES.some((c) => c.id === chart.id) && <option value={chart.id}>{chart.title}</option>}
              {charts.length > 0 && (
                <optgroup label="My charts">
                  {charts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Examples">
                {EXAMPLES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Lead sheet of a piece (you play the chords, Pianist the tune)">
                {songs.map((s) => (
                  <option key={s.id} value={`song:${s.id}`}>
                    {s.title}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            Key
            <span className="pick">
              <button className="seg" disabled={running} onClick={() => setShift(shift - 1)} aria-label="Transpose down">
                −
              </button>
              <span className="value">{shift > 0 ? `+${shift}` : shift}</span>
              <button className="seg" disabled={running} onClick={() => setShift(shift + 1)} aria-label="Transpose up">
                +
              </button>
            </span>
          </label>
          <label>
            Tempo
            <span className="pick">
              <input type="range" min={0.4} max={1.4} step={0.05} value={rate} disabled={running} onChange={(e) => setRate(Number(e.target.value))} />
              <span className="value">{Math.round(bpm * rate)}</span>
            </span>
          </label>
        </div>
        {!song && !running && (
          <details open={!chart.id.startsWith('ex-')} className="chart-edit">
            <summary>Write your own chart</summary>
            <div className="form">
              <label className="wide">
                Name
                <input value={chart.title} maxLength={60} onChange={(e) => edit({ title: e.target.value })} />
              </label>
              <label>
                Time
                <select value={chart.timeSig.join('/')} onChange={(e) => edit({ timeSig: e.target.value.split('/').map(Number) as [number, number] })}>
                  {['4/4', '3/4', '2/4', '6/8'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Beats a minute
                <input type="number" min={40} max={220} value={chart.bpm} onChange={(e) => edit({ bpm: Math.max(30, Math.min(260, Number(e.target.value) || 90)) })} />
              </label>
            </div>
            <textarea value={chart.text} rows={4} spellCheck={false} aria-label="Chords" onChange={(e) => edit({ text: e.target.value, id: chart.id.startsWith('ex-') ? `chart-${Date.now().toString(36)}` : chart.id })} />
            <div className="muted small">
              Separate bars with | or a new line. Two chords in a bar: <b>Am F</b>. The same bar again: <b>%</b>. A longer chord: <b>G . . C</b>. Known endings: {Object.values(QUALITIES).map((q) => q.symbol).filter(Boolean).join(', ')}, and basses such as C/E.
            </div>
            {parsed.errors.length > 0 && <div className="small error">Not a chord I know: {parsed.errors.join(', ')}</div>}
            <div className="rec-controls">
              <button className="btn" onClick={saveChart}>
                Save chart
              </button>
              <button className="btn" onClick={() => void toPiece()} title="Adds it to your library as sheet music with block chords">
                Make it a piece
              </button>
              {saved && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    if (!window.confirm(`Delete the chart “${saved.title}”?`)) return;
                    const next = charts.filter((c) => c.id !== saved.id);
                    setCharts(next);
                    savePref('charts', next);
                    edit(EXAMPLES[0]);
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </details>
        )}
        <div className="rec-controls">
          {running ? (
            <button className="btn stop" onClick={stop}>
              ■ Stop
            </button>
          ) : (
            <button className="btn primary" disabled={!spans.length} onClick={() => void start()}>
              {done === null ? '▶ Start' : '↻ Again'}
            </button>
          )}
          <Pick
            value={mode}
            disabled={running}
            options={[
              ['wait', 'Wait for me'],
              ['band', 'Play with the band'],
            ]}
            onChange={(v) => {
              setMode(v);
              savePref('chartMode', v);
            }}
          />
          {mode === 'band' && (
            <Popover label="🥁 Band" title="Backing band" disabled={running}>
              <BandControls suggested={suggestStyle({ timeSig, bpm })} />
            </Popover>
          )}
          {song && mode === 'band' && (
            <label className="check">
              <input type="checkbox" checked={melody} disabled={running} onChange={(e) => setMelody(e.target.checked)} /> Pianist plays the tune
            </label>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={showKeys}
              onChange={(e) => {
                setShowKeys(e.target.checked);
                savePref('chartKeys', e.target.checked);
              }}
            />{' '}
            Show me the keys
          </label>
        </div>

        <div className="chart-now" aria-live="polite">
          {running && now.index < 0 && <span className="muted">Get ready… first chord {spans[0] && chordSymbol(spans[0], flats)}</span>}
          {current && running && (
            <>
              <b>{chordSymbol(current, flats)}</b>
              <span className="muted">
                {QUALITIES[current.quality].name}
                {upcoming && ` · next ${chordSymbol(upcoming, flats)}`}
              </span>
            </>
          )}
          {!running && done !== null && (
            <span>
              <b>{done}</b> points: {Object.values(verdicts).filter((v) => v === 'good').length} of {spans.length} chords right.
            </span>
          )}
          {!running && done === null && <span className="muted">{mode === 'wait' ? 'Take your time: the chart moves on when you hold the right chord.' : 'One bar of count-in, then play each chord as it comes up.'}</span>}
        </div>
        <div className="chart-grid">
          {rows.map(({ m, chords }) => (
            <div key={m.index} className={`chart-bar ${chords.some(({ i }) => i === now.index) && running ? 'now' : ''}`}>
              <span className="muted small">{m.number || ''}</span>
              {chords.map(({ s, i }) => (
                <span key={i} className={`chart-chord ${i === now.index && running ? 'on' : ''} ${verdicts[i] ?? ''}`} style={{ flexGrow: s.end - s.start }}>
                  {chordSymbol(s, flats)}
                  {verdicts[i] && <i aria-label={verdicts[i]}>{verdicts[i] === 'good' ? '✓' : verdicts[i] === 'ok' ? '~' : '✕'}</i>}
                </span>
              ))}
            </div>
          ))}
        </div>
        <Keys from={36} to={84} flats={flats} targets={showKeys ? (voicings[Math.max(0, now.index)] ?? []) : []} />
        {showKeys && <div className="muted small">The lit keys are one good way to play it. Yours can be different.</div>}
      </section>
    </div>
  );
}
