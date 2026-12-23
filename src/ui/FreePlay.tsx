import { useEffect, useMemo, useRef, useState } from 'react';
import { bus, perfToAudio, resumeAudio } from '../audio/audio';
import { stopBand } from '../audio/band';
import { metronomeClick, piano } from '../audio/piano';
import { Clock } from '../engine/clock';
import { BandScheduler } from '../engine/scheduler';
import { inputHub } from '../input/hub';
import { bandEvents, suggestStyle } from '../music/band';
import { chordAt, chordSymbol, nameChord, parseChart, chartSpans, prefersFlats, transposeChord, type Chord, type ChordSpan } from '../music/chords';
import { TONICS } from '../music/exercises';
import { guessKey, scaleOf, type KeyGuess } from '../music/key';
import { noteLabel } from '../music/pitch';
import { buildRecordedSong, type RecordedNoteEvent } from '../music/recording';
import { buildMeasures } from '../music/song';
import { getSettings, loadPref, savePref, useSettings } from '../store/settings';
import { BandControls } from './BandMenu';
import { Keys, Popover, ToolHead, useFrame, useNotes, useToolTime } from './bits';
import type { ToolProps } from './tools';

/** An idea worth keeping: note by note, [start ms, pitch, loudness, length ms]. */
interface Idea {
  id: string;
  name: string;
  date: number;
  key?: string;
  bpm?: number;
  notes: Array<[number, number, number, number]>;
}

const LOOPS: Record<string, { name: string; chart: string; minor?: boolean }> = {
  pop: { name: 'Four chords (I V vi IV)', chart: 'C | G | Am | F' },
  fifties: { name: 'Fifties (I vi IV V)', chart: 'C | Am | F | G' },
  blues: { name: '12-bar blues', chart: 'C7 | F7 | C7 | C7 | F7 | F7 | C7 | C7 | G7 | F7 | C7 | G7' },
  jazz: { name: 'Jazz (ii V I)', chart: 'Dm7 | G7 | Cmaj7 | Am7' },
  minor: { name: 'Minor (i VI III VII)', chart: 'Am | F | C | G', minor: true },
  sad: { name: 'Minor, slow (i iv V i)', chart: 'Am | Dm | E7 | Am', minor: true },
  one: { name: 'One chord', chart: 'Cmaj7 | %' },
};
const CYCLES = 40;
const KEEP_MS = 10 * 60_000;

export function FreePlay({ onExit, onSave, onPlay }: ToolProps) {
  const settings = useSettings();
  const [chord, setChord] = useState<Chord | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [key, setKey] = useState<KeyGuess | null>(null);
  const [ideas, setIdeas] = useState<Idea[]>(() => loadPref('ideas', []));
  const [played, setPlayed] = useState(0);
  const [replay, setReplay] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [jam, setJam] = useState<{ loop: string; root: number; bpm: number }>(() => ({ loop: 'pop', root: 0, bpm: 92, ...loadPref('jam', {}) }));
  const [jamming, setJamming] = useState(false);
  const [showScale, setShowScale] = useState<boolean>(() => loadPref('jamScale', true));
  const [now, setNow] = useState<{ chord: ChordSpan | null; next: ChordSpan | null }>({ chord: null, next: null });
  useToolTime(played > 0);

  const events = useRef<RecordedNoteEvent[]>([]);
  const weights = useRef<number[]>(Array(12).fill(0));
  const flats = key ? key.fifths < 0 : false;

  useNotes(true, (n) => {
    events.current.push({ type: 'on', pitch: n.pitch, velocity: n.velocity, t: n.time });
    if (events.current[0].t < n.time - KEEP_MS) events.current = events.current.filter((e) => e.t >= n.time - KEEP_MS);
    setPlayed((x) => x + 1);
  });
  useEffect(
    () =>
      inputHub.onNoteOff((pitch, t) => {
        const on = [...events.current].reverse().find((e) => e.type === 'on' && e.pitch === pitch);
        events.current.push({ type: 'off', pitch, velocity: 0, t });
        const w = weights.current.map((x) => x * 0.985); // older notes slowly count for less
        w[pitch % 12] += 0.3 + Math.min(2, on ? (t - on.t) / 1000 : 0.3);
        weights.current = w;
        setKey(guessKey(w));
      }),
    [],
  );
  // Name the chord once the hand has settled.
  const settle = useRef({ sig: '', since: 0 });
  useFrame(true, (t) => {
    const held = [...inputHub.held.keys()].sort((a, b) => a - b);
    const sig = held.join();
    if (sig !== settle.current.sig) settle.current = { sig, since: t };
    else if (held.length >= 3 && t - settle.current.since > 60) {
      const c = nameChord(held);
      if (c && (!chord || c.root !== chord.root || c.quality !== chord.quality || c.bass !== chord.bass)) {
        setChord(c);
        setTrail((x) => [...x, chordSymbol(c, flats)].slice(-12));
      }
    }
    if (jamRef.current) {
      const { clock, band, spans, end } = jamRef.current;
      band.run(clock, t, Infinity, end);
      const beat = clock.beatAt(t);
      const c = chordAt(spans, Math.max(0, beat));
      const next = c ? (spans[spans.indexOf(c) + 1] ?? null) : null;
      if (c !== now.chord) setNow({ chord: c, next });
      if (beat > end) stopJam();
    }
  });

  /* ---- ideas */
  const savedFrom = useRef(0);
  const keep = (ms: number | null) => {
    const all = events.current;
    const lastOn = [...all].reverse().find((e) => e.type === 'on');
    if (!lastOn) return;
    const from = ms === null ? savedFrom.current : lastOn.t - ms;
    const notes: Idea['notes'] = [];
    const open = new Map<number, RecordedNoteEvent>();
    for (const e of all) {
      if (e.type === 'on') open.set(e.pitch, e);
      else {
        const on = open.get(e.pitch);
        if (on && on.t >= from) notes.push([Math.round(on.t), e.pitch, on.velocity, Math.round(e.t - on.t)]);
        open.delete(e.pitch);
      }
    }
    for (const on of open.values()) if (on.t >= from) notes.push([Math.round(on.t), on.pitch, on.velocity, Math.round(performance.now() - on.t)]);
    if (!notes.length) {
      setToast('Nothing new to keep yet. Play something first.');
      return;
    }
    notes.sort((a, b) => a[0] - b[0]);
    const t0 = notes[0][0];
    savedFrom.current = lastOn.t + 1;
    const idea: Idea = {
      id: `idea-${Date.now().toString(36)}`,
      name: `Idea ${ideas.length + 1}`,
      date: Date.now(),
      ...(key && { key: `${noteLabel(key.tonic + 60, 'letter', key.fifths < 0)} ${key.minor ? 'minor' : 'major'}` }),
      ...(jamming && { bpm: jam.bpm }),
      notes: notes.slice(-3000).map(([t, p, v, d]) => [t - t0, p, v, d]),
    };
    store([idea, ...ideas].slice(0, 30));
    setToast(`Kept as “${idea.name}”`);
  };
  const store = (list: Idea[]) => {
    setIdeas(list);
    savePref('ideas', list);
  };
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const stopReplay = useRef(0);
  const listen = async (i: Idea) => {
    window.clearTimeout(stopReplay.current);
    piano.stopAll('accomp');
    if (replay === i.id) return setReplay(null);
    await resumeAudio();
    await piano.load();
    const t0 = performance.now() + 100;
    for (const [t, p, v, d] of i.notes) piano.noteOn(p, v, { when: perfToAudio(t0 + t), duration: d / 1000, bus: 'accomp' });
    setReplay(i.id);
    const last = i.notes[i.notes.length - 1];
    stopReplay.current = window.setTimeout(() => setReplay(null), last[0] + last[3] + 200);
  };
  useEffect(
    () => () => {
      window.clearTimeout(stopReplay.current);
      piano.stopAll('accomp');
    },
    [],
  );
  const toSheet = async (i: Idea) => {
    const ask = window.prompt('How fast is it, in beats a minute? This decides how the rhythm is written.', String(i.bpm ?? 90));
    const bpm = Number(ask);
    if (!ask || !(bpm >= 20 && bpm <= 300)) return;
    const ev: RecordedNoteEvent[] = i.notes.flatMap(([t, pitch, velocity, d]) => [
      { type: 'on' as const, pitch, velocity, t },
      { type: 'off' as const, pitch, velocity: 0, t: t + d },
    ]);
    ev.sort((a, b) => a.t - b.t || (a.type === 'off' ? -1 : 1));
    const song = buildRecordedSong(ev, { t0: 0, stopAt: ev[ev.length - 1].t, bpm, timeSig: [4, 4], split: 60, grid: 4, title: i.name });
    if (!song) return;
    await onSave(song);
    onPlay(song, { mode: 'learn' });
  };

  /* ---- jamming */
  const jamRef = useRef<{ clock: Clock; band: BandScheduler; spans: ChordSpan[]; end: number } | null>(null);
  const loop = LOOPS[jam.loop] ?? LOOPS.pop;
  // The charts are written in C major or A minor.
  const shift = (jam.root - (loop.minor ? 9 : 0) + 12) % 12;
  const jamChords = useMemo(() => {
    const parsed = parseChart(loop.chart);
    const one = chartSpans(parsed, 4).map((c) => transposeChord(c, shift));
    const len = parsed.bars.length * 4;
    return { one, len, spans: Array.from({ length: CYCLES }, (_, k) => one.map((c) => ({ ...c, start: c.start + k * len, end: c.end + k * len }))).flat() };
  }, [loop, shift]);
  const jamFlats = prefersFlats(jamChords.one.map((c) => (loop.minor ? { ...c } : c)));
  const setJamOpt = (patch: Partial<typeof jam>) => {
    const next = { ...jam, ...patch };
    setJam(next);
    savePref('jam', next);
  };
  const startJam = async () => {
    await resumeAudio();
    void piano.load();
    const s = getSettings();
    const measures = buildMeasures(jamChords.len * CYCLES, [4, 4], 0);
    const band = new BandScheduler(
      bandEvents({ spans: jamChords.spans, measures, timeSig: [4, 4], style: s.band.style === 'auto' ? suggestStyle({ timeSig: [4, 4], bpm: jam.bpm }) : s.band.style, parts: { drums: s.band.drums, bass: s.band.bass, chords: s.band.chords } }),
    );
    const clock = new Clock();
    clock.bps = jam.bpm / 60;
    const t0 = performance.now() + 150;
    clock.start(-4, t0);
    for (let i = 0; i < 4; i++) metronomeClick(perfToAudio(t0 + (i * 60000) / jam.bpm), i === 0 ? 'accent' : 'beat', s.clickSound);
    band.reset(0);
    jamRef.current = { clock, band, spans: jamChords.spans, end: jamChords.len * CYCLES };
    setJamming(true);
  };
  const stopJam = () => {
    jamRef.current = null;
    stopBand();
    setJamming(false);
    setNow({ chord: null, next: null });
  };
  useEffect(
    () => () => {
      jamRef.current = null;
      stopBand();
    },
    [],
  );
  useEffect(() => {
    bus('band').gain.value = settings.bandVolume;
  }, [settings.bandVolume]);

  const scale = scaleOf(jam.root, !!loop.minor);
  const lit = jamming && showScale ? Array.from({ length: 49 }, (_, i) => 36 + i).filter((p) => scale.includes(p % 12)) : [];
  return (
    <div className="ear tool">
      <ToolHead title="Free play and jam" onExit={onExit} />
      <section className="ex-card">
        <div className="free-now">
          <div>
            <div className="muted small">Chord</div>
            <b>{chord ? chordSymbol(chord, flats) : '–'}</b>
          </div>
          <div>
            <div className="muted small">Key</div>
            <b className="mid">{key ? `${noteLabel(key.tonic + 60, 'letter', key.fifths < 0)} ${key.minor ? 'minor' : 'major'}` : '–'}</b>
            {key && <div className="muted small">{key.sure > 0.5 ? 'clear' : key.sure > 0.15 ? 'probably' : 'a guess'}</div>}
          </div>
          <div className="trail">
            <div className="muted small">Your chords</div>
            {trail.length ? trail.map((c, i) => <span key={i}>{c}</span>) : <span className="muted">Play three or more notes together</span>}
          </div>
        </div>
        <Keys from={36} to={84} flats={jamming ? jamFlats : flats} targets={lit} />
        <div className="rec-controls">
          <button className="btn primary" disabled={!played} onClick={() => keep(null)} title="Everything since the last idea you kept (up to 10 minutes)">
            💡 Keep what I just played
          </button>
          <button className="btn" disabled={!played} onClick={() => keep(30_000)}>
            Only the last 30 seconds
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              weights.current = Array(12).fill(0);
              setKey(null);
              setChord(null);
              setTrail([]);
            }}
          >
            Clear
          </button>
          {toast && <span role="status">{toast}</span>}
        </div>
        <div className="muted small">Pianist always listens here, so a good moment is never lost: press Keep after you’ve played it.</div>
      </section>

      <section className="ex-card">
        <h3>Jam with a band</h3>
        <div className="form">
          <label>
            Chords
            <select value={jam.loop} disabled={jamming} onChange={(e) => setJamOpt({ loop: e.target.value })}>
              {Object.entries(LOOPS).map(([id, l]) => (
                <option key={id} value={id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Key
            <select value={jam.root} disabled={jamming} onChange={(e) => setJamOpt({ root: Number(e.target.value) })}>
              {TONICS.map((t) => (
                <option key={t.pc} value={t.pc}>
                  {loop.minor ? `${t.minor} minor` : `${t.major} major`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tempo
            <span className="pick">
              <input type="range" min={50} max={180} step={2} value={jam.bpm} disabled={jamming} onChange={(e) => setJamOpt({ bpm: Number(e.target.value) })} />
              <span className="value">{jam.bpm}</span>
            </span>
          </label>
        </div>
        <div className="rec-controls">
          <button className={`btn ${jamming ? 'stop' : 'primary'}`} onClick={() => (jamming ? stopJam() : void startJam())}>
            {jamming ? '■ Stop' : '▶ Start the band'}
          </button>
          <Popover label="🥁 Band" title="Backing band" disabled={jamming}>
            <BandControls suggested={suggestStyle({ timeSig: [4, 4], bpm: jam.bpm })} />
          </Popover>
          <label className="check">
            <input
              type="checkbox"
              checked={showScale}
              onChange={(e) => {
                setShowScale(e.target.checked);
                savePref('jamScale', e.target.checked);
              }}
            />{' '}
            Light up the notes that fit
          </label>
        </div>
        <div className="chart-now">
          {jamming && now.chord ? (
            <>
              <b>{chordSymbol(now.chord, jamFlats)}</b>
              <span className="muted">{now.next && `next ${chordSymbol(now.next, jamFlats)}`}</span>
            </>
          ) : (
            <span className="muted">{jamChords.one.map((c) => chordSymbol(c, jamFlats)).join(' · ')}</span>
          )}
        </div>
      </section>

      {ideas.length > 0 && (
        <section className="ex-card">
          <h3>Your ideas</h3>
          {ideas.map((i) => (
            <div key={i.id} className="idea">
              <button className="btn" onClick={() => void listen(i)} aria-label={replay === i.id ? `Stop ${i.name}` : `Play ${i.name}`}>
                {replay === i.id ? '■' : '▶'}
              </button>
              <div>
                <b>{i.name}</b>
                <div className="muted small">
                  {new Date(i.date).toLocaleDateString()} · {i.notes.length} notes{i.key && ` · ${i.key}`}
                </div>
              </div>
              <span className="spacer" />
              <button
                className="btn ghost"
                onClick={() => {
                  const name = window.prompt('Name', i.name)?.trim();
                  if (name) store(ideas.map((x) => (x.id === i.id ? { ...x, name: name.slice(0, 60) } : x)));
                }}
              >
                Rename
              </button>
              <button className="btn ghost" onClick={() => void toSheet(i)}>
                Make sheet music
              </button>
              <button className="icon-btn" aria-label={`Delete ${i.name}`} onClick={() => window.confirm(`Delete “${i.name}”?`) && store(ideas.filter((x) => x.id !== i.id))}>
                ✕
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
