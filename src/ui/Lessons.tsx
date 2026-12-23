import { useEffect, useMemo, useRef, useState } from 'react';
import { MODE_LABELS, type ModeKind, type Report } from '../engine/types';
import type { Hand, Song } from '../music/types';
import { listSessions } from '../store/db';
import { loadPref, savePref } from '../store/settings';
import { itemResult, readShare, songsFor, type ItemResult, type Lesson, type LessonItem, type Shared } from '../store/share';
import { Pick, ToolHead } from './bits';
import { ReportView } from './Report';
import { replayRecording } from './replay';
import { sendShared, shareName } from './ShareRun';
import type { ToolProps } from './tools';

interface MyLesson {
  lesson: Lesson;
  got: number;
  sent?: number;
  feedback?: Extract<Shared, { kind: 'feedback' }>;
}

const HANDS: Array<[string, string]> = [
  ['RL', 'Both'],
  ['R', 'Right'],
  ['L', 'Left'],
];
const handsText = (h: Hand[]) => (h.length === 2 ? 'both hands' : h[0] === 'R' ? 'right hand' : 'left hand');
const day = (d: string | number) => new Date(typeof d === 'number' ? d : `${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

function barsText(it: LessonItem, songs: Song[]): string {
  if (!it.range) return 'whole piece';
  const m = songs.find((s) => s.id === it.songId)?.measures;
  const n = (i: number) => m?.[i]?.number || i + 1;
  return it.range.from === it.range.to ? `bar ${n(it.range.from)}` : `bars ${n(it.range.from)}–${n(it.range.to)}`;
}
const taskText = (it: LessonItem, songs: Song[]) => [MODE_LABELS[it.mode], barsText(it, songs), handsText(it.hands), `${Math.round(it.rate * 100)}% tempo`, it.goal ? `reach ${it.goal}` : ''].filter(Boolean).join(' · ');

function Stars({ n, onPick }: { n: number; onPick?: (n: number) => void }) {
  return onPick ? (
    <span className="rate-stars" role="group" aria-label="Stars">
      {[1, 2, 3].map((i) => (
        <button key={i} className={i <= n ? 'on' : ''} aria-pressed={i <= n} aria-label={`${i} star${i > 1 ? 's' : ''}`} onClick={() => onPick(i === n ? i - 1 : i)}>
          ★
        </button>
      ))}
    </span>
  ) : n ? (
    <span className="gold" aria-label={`${n} of 3 stars`}>
      {'★'.repeat(n)}
    </span>
  ) : null;
}

/** Listen to a run someone sent, and open its report. */
function RunButtons({ report, song }: { report: Report; song: Song | null }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (
    <>
      {report.recording.some((e) => e.type === 'on') && (
        <button
          className="btn"
          onClick={async () => {
            if (stop.current) return stop.current();
            setPlaying(true);
            const end = () => {
              setPlaying(false);
              stop.current = null;
            };
            stop.current = (await replayRecording(report.recording, end)).stop;
          }}
        >
          {playing ? '■ Stop' : '▶ Listen'}
        </button>
      )}
      <button className="btn" onClick={() => setOpen(true)}>
        See the report
      </button>
      {open && <ReportView report={report} song={song} shared onClose={() => setOpen(false)} />}
    </>
  );
}

function Performance({ s, songs, onSave, onPlay }: { s: Extract<Shared, { kind: 'performance' }>; songs: Song[]; onSave: ToolProps['onSave']; onPlay: ToolProps['onPlay'] }) {
  const have = songs.find((x) => x.id === s.report.songId) ?? null;
  const song = have ?? s.song;
  return (
    <section className="ex-card shared-card">
      <div className="eyebrow">{s.from ? `${s.from} played for you` : 'A performance for you'}</div>
      <h3>{s.report.songTitle}</h3>
      {s.message && <blockquote>{s.message}</blockquote>}
      <div className="stat-row">
        <div className="stat">
          <b>{s.report.score}</b>score
        </div>
        <div className="stat">
          <b>
            <Stars n={s.report.stars} /> {!s.report.stars && '–'}
          </b>
          stars
        </div>
        <div className="stat">
          <b>{Math.round(s.report.accuracy * 100)}%</b>right notes
        </div>
      </div>
      <div className="row-actions">
        <RunButtons report={s.report} song={song} />
        {song && (
          <button
            className="btn"
            onClick={async () => {
              if (!have) await onSave(song);
              onPlay(song);
            }}
          >
            {have ? 'Play it yourself' : 'Keep the piece and play it'}
          </button>
        )}
      </div>
    </section>
  );
}

/** A student's results, as the teacher sees them, with room for feedback. */
function Homework({ s, songs }: { s: Extract<Shared, { kind: 'homework' }>; songs: Song[] }) {
  const [text, setText] = useState<Record<string, string>>({});
  const [stars, setStars] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [name, setName] = useState(() => s.lesson.from || shareName());
  const [done, setDone] = useState(false);
  const all = [...songs, ...s.songs];
  return (
    <section className="ex-card shared-card">
      <div className="eyebrow">{s.from || 'Your student'} sent results · {day(s.made)}</div>
      <h3>{s.lesson.title}</h3>
      {s.message && <blockquote>{s.message}</blockquote>}
      {s.lesson.items.map((it) => {
        const r = s.results.find((x) => x.item === it.id);
        return (
          <div key={it.id} className="lesson-item">
            <div className="lesson-main">
              <b>
                {r?.met ? '✓ ' : ''}
                {it.title}
              </b>
              <div className="muted small">{taskText(it, all)}</div>
              <div className="small">{r?.runs ? `${r.runs} run${r.runs > 1 ? 's' : ''}${r.best !== null ? `, best ${Math.round(r.best)}` : ''}` : 'Not played'}</div>
            </div>
            <div className="row-actions">{r?.report && <RunButtons report={r.report} song={all.find((x) => x.id === it.songId) ?? null} />}</div>
            <div className="feedback-row">
              <Stars n={stars[it.id] ?? 0} onPick={(n) => setStars({ ...stars, [it.id]: n })} />
              <input aria-label={`Feedback on ${it.title}`} placeholder="Feedback on this task" maxLength={1000} value={text[it.id] ?? ''} onChange={(e) => setText({ ...text, [it.id]: e.target.value })} />
            </div>
          </div>
        );
      })}
      <div className="form column">
        <label>
          Message to your student
          <textarea rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <label>
          Your name
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <div className="row-actions">
        <button
          className="btn primary"
          onClick={async () => {
            const r = await sendShared({ kind: 'feedback', from: name.trim(), made: Date.now(), lessonId: s.lesson.id, title: s.lesson.title, message: message.trim(), items: s.lesson.items.map((it) => ({ item: it.id, text: (text[it.id] ?? '').trim(), stars: stars[it.id] ?? 0 })) }, `Feedback - ${s.lesson.title}${s.from ? ` - ${s.from}` : ''}`);
            setDone(r === 'saved');
          }}
        >
          Make the feedback file
        </button>
        {done && <span role="status">Saved in your downloads. Send it to {s.from || 'your student'}.</span>}
      </div>
    </section>
  );
}

function Feedback({ f, lesson }: { f: Extract<Shared, { kind: 'feedback' }>; lesson: Lesson | null }) {
  return (
    <div className="feedback">
      <div className="eyebrow">Feedback{f.from && ` from ${f.from}`} · {day(f.made)}</div>
      {f.message && <blockquote>{f.message}</blockquote>}
      {f.items
        .filter((i) => i.text || i.stars)
        .map((i) => (
          <div key={i.item}>
            <Stars n={i.stars} /> <b>{lesson?.items.find((x) => x.id === i.item)?.title ?? ''}</b> {i.text}
          </div>
        ))}
    </div>
  );
}

function StudentLesson({ m, songs, sessions, onPlay, onChange, onRemove }: { m: MyLesson; songs: Song[]; sessions: Report[]; onPlay: ToolProps['onPlay']; onChange: (m: MyLesson) => void; onRemove: () => void }) {
  const results = useMemo(() => new Map<string, ItemResult>(m.lesson.items.map((i) => [i.id, itemResult(i, sessions, m.got)])), [m, sessions]);
  const met = [...results.values()].filter((r) => r.met).length;
  const [sending, setSending] = useState(false);
  const [name, setName] = useState(shareName);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const send = async () => {
    savePref('shareName', name.trim());
    const r = await sendShared({ kind: 'homework', from: name.trim(), made: Date.now(), message: message.trim(), lesson: m.lesson, results: [...results.values()], songs: [] }, `${m.lesson.title}${name.trim() ? ` - ${name.trim()}` : ''}`);
    if (r === 'cancelled') return;
    setSending(false);
    setNote(r === 'saved' ? 'Saved in your downloads. Send it to your teacher.' : '');
    onChange({ ...m, sent: Date.now() });
  };
  return (
    <section className="ex-card shared-card">
      <div className="journal-head">
        <h3>{m.lesson.title}</h3>
        <span className="muted small">
          {m.lesson.from && `from ${m.lesson.from} · `}
          {met} of {m.lesson.items.length} done{m.lesson.due && ` · for ${day(m.lesson.due)}`}
        </span>
        <span className="spacer" />
        <button className="icon-btn" aria-label={`Remove ${m.lesson.title}`} onClick={() => window.confirm(`Remove the lesson “${m.lesson.title}”? Your practice history stays.`) && onRemove()}>
          ✕
        </button>
      </div>
      {m.lesson.message && <blockquote>{m.lesson.message}</blockquote>}
      {m.lesson.items.map((it) => {
        const r = results.get(it.id)!;
        const song = songs.find((s) => s.id === it.songId);
        const last = song ? song.measures.length - 1 : 0;
        return (
          <div key={it.id} className={`lesson-item ${r.met ? 'met' : ''}`}>
            <div className="lesson-main">
              <b>
                {r.met ? '✓ ' : ''}
                {it.title}
              </b>
              <div className="muted small">{taskText(it, songs)}</div>
              {it.note && <div className="small">“{it.note}”</div>}
              {r.runs > 0 && (
                <div className="small">
                  {r.runs} run{r.runs > 1 ? 's' : ''}
                  {r.best !== null && `, best ${Math.round(r.best)}`}
                  {it.goal > 0 && r.best !== null && r.best >= it.goal && !r.met && ', now at the full tempo your teacher set'}
                </div>
              )}
            </div>
            <div className="row-actions">
              {song ? (
                <button className={`btn ${r.met ? '' : 'primary'}`} onClick={() => onPlay(song, { mode: it.mode, hands: it.hands, rate: it.rate, loop: it.range && { from: Math.min(it.range.from, last), to: Math.min(it.range.to, last) } })}>
                  ▶ {r.runs ? 'Again' : 'Start'}
                </button>
              ) : (
                <span className="muted small">The piece is no longer in your library</span>
              )}
            </div>
          </div>
        );
      })}
      {m.feedback && <Feedback f={m.feedback} lesson={m.lesson} />}
      {sending ? (
        <div className="form column">
          <label>
            Your name
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Message to your teacher (optional)
            <textarea rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <div className="row-actions">
            <button className="btn primary" onClick={() => void send()}>
              Make the file
            </button>
            <button className="btn" onClick={() => setSending(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          <button className="btn" disabled={![...results.values()].some((r) => r.runs)} onClick={() => setSending(true)}>
            Send my results to my teacher
          </button>
          <span className="muted small" role="status">
            {note || (m.sent ? `Last sent ${day(m.sent)}` : 'Your best run of each task goes with it.')}
          </span>
        </div>
      )}
    </section>
  );
}

const EMPTY = { songId: '', mode: 'practice' as ModeKind, hands: 'RL', whole: true, from: 1, to: 4, rate: 80, goal: 80, note: '' };

function Teach({ songs }: { songs: Song[] }) {
  const [given, setGiven] = useState<Lesson[]>(() => loadPref('lessonsGiven', []));
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [due, setDue] = useState('');
  const [from, setFrom] = useState(shareName);
  const [items, setItems] = useState<LessonItem[]>([]);
  const [it, setIt] = useState(EMPTY);
  const [note, setNote] = useState('');
  const song = songs.find((s) => s.id === it.songId);
  const bars = song?.measures ?? [];
  const add = () => {
    if (!song) return;
    const at = (n: number) => Math.max(0, bars.findIndex((m) => m.number === n));
    const a = at(Math.min(it.from, it.to));
    const b = at(Math.max(it.from, it.to));
    setItems([...items, { id: `i${Date.now().toString(36)}${items.length}`, songId: song.id, title: song.title, mode: it.mode, hands: it.hands.split('') as Hand[], range: it.whole ? null : { from: a, to: Math.max(a, b) }, rate: it.rate / 100, goal: it.goal, note: it.note.trim() }]);
    setIt({ ...EMPTY, mode: it.mode, rate: it.rate, goal: it.goal });
  };
  const send = async () => {
    const lesson: Lesson = { id: `ls-${Date.now().toString(36)}`, title: title.trim() || 'Lesson', from: from.trim(), message: message.trim(), due: due || null, made: Date.now(), items };
    savePref('shareName', from.trim());
    const r = await sendShared({ kind: 'lesson', lesson, songs: songsFor(items.map((x) => x.songId), songs) }, `Lesson - ${lesson.title}`);
    if (r === 'cancelled') return;
    const next = [lesson, ...given].slice(0, 40);
    setGiven(next);
    savePref('lessonsGiven', next);
    setNote('The lesson file is ready. Send it to your student: they open it with Import on the Library page.');
  };
  return (
    <>
      <section className="ex-card shared-card">
        <h3>New lesson</h3>
        <div className="form">
          <label className="grow">
            Title
            <input value={title} maxLength={80} placeholder="Week 3" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            For
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label>
            Your name
            <input value={from} maxLength={60} onChange={(e) => setFrom(e.target.value)} />
          </label>
        </div>
        {items.map((x) => (
          <div key={x.id} className="lesson-item">
            <div className="lesson-main">
              <b>{x.title}</b>
              <div className="muted small">{taskText(x, songs)}</div>
              {x.note && <div className="small">“{x.note}”</div>}
            </div>
            <button className="icon-btn" aria-label={`Remove ${x.title}`} onClick={() => setItems(items.filter((y) => y !== x))}>
              ✕
            </button>
          </div>
        ))}
        <fieldset className="add-task">
          <legend>Add a task</legend>
          <div className="form">
            <label className="grow">
              Piece
              <select value={it.songId} onChange={(e) => setIt({ ...it, songId: e.target.value, from: 1, to: Math.min(4, songs.find((s) => s.id === e.target.value)?.measures.length ?? 4) })}>
                <option value="">Choose…</option>
                {songs.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mode
              <select value={it.mode} onChange={(e) => setIt({ ...it, mode: e.target.value as ModeKind })}>
                {(Object.entries(MODE_LABELS) as Array<[ModeKind, string]>).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tempo %
              <input type="number" min={25} max={150} step={5} value={it.rate} onChange={(e) => setIt({ ...it, rate: Math.max(25, Math.min(150, Number(e.target.value) || 100)) })} />
            </label>
            <label>
              Score to reach
              <input type="number" min={0} max={100} step={5} value={it.goal} onChange={(e) => setIt({ ...it, goal: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
            </label>
          </div>
          <div className="row-actions">
            <Pick label="Hands" value={it.hands} options={HANDS} onChange={(hands) => setIt({ ...it, hands })} />
            <Pick
              label="Bars"
              value={it.whole}
              options={[
                [true, 'Whole piece'],
                [false, 'Some bars'],
              ]}
              onChange={(whole) => setIt({ ...it, whole })}
            />
            {!it.whole && (
              <span className="bars-pick">
                <input type="number" aria-label="From bar" min={1} max={bars.length || 999} value={it.from} onChange={(e) => setIt({ ...it, from: Number(e.target.value) || 1 })} /> to{' '}
                <input type="number" aria-label="To bar" min={1} max={bars.length || 999} value={it.to} onChange={(e) => setIt({ ...it, to: Number(e.target.value) || 1 })} />
              </span>
            )}
          </div>
          <div className="form">
            <label className="grow">
              Note (optional)
              <input value={it.note} maxLength={300} placeholder="Keep the left hand soft" onChange={(e) => setIt({ ...it, note: e.target.value })} />
            </label>
            <button className="btn" disabled={!song} onClick={add}>
              ＋ Add task
            </button>
          </div>
        </fieldset>
        <div className="form column">
          <label>
            Message (optional)
            <textarea rows={2} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
        </div>
        <div className="row-actions">
          <button className="btn primary" disabled={!items.length} onClick={() => void send()}>
            Make the lesson file
          </button>
          {note && <span role="status">{note}</span>}
        </div>
        <p className="muted small">Pieces from your own library travel inside the file. Only send music you are allowed to share.</p>
      </section>
      {given.length > 0 && (
        <section className="ex-card">
          <h3>Lessons you made</h3>
          {given.map((l) => (
            <div key={l.id} className="lesson-item">
              <div className="lesson-main">
                <b>{l.title}</b>
                <div className="muted small">
                  {day(l.made)} · {l.items.length} task{l.items.length > 1 ? 's' : ''}
                </div>
              </div>
              <button
                className="btn"
                onClick={() => {
                  setTitle(l.title);
                  setMessage(l.message);
                  setItems(l.items.filter((x) => songs.some((s) => s.id === x.songId)));
                  setNote('');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Use again
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/** Lessons between a teacher and a student, and performances from friends, all sent as files. */
export function Lessons({ songs, file, onExit, onPlay, onSave }: ToolProps) {
  const [mine, setMine] = useState<MyLesson[]>(() => loadPref('lessons', []));
  const [sessions, setSessions] = useState<Report[]>([]);
  const [opened, setOpened] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const [tab, showTab] = useState<'learn' | 'teach'>(() => loadPref('lessonTab', 'learn'));
  const setTab = (t: 'learn' | 'teach') => {
    showTab(t);
    savePref('lessonTab', t);
  };
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    listSessions(Infinity)
      .then(setSessions)
      .catch(() => {});
  }, []);
  const store = (next: MyLesson[]) => {
    setMine(next);
    savePref('lessons', next);
  };
  const receive = (s: Shared) => {
    setError('');
    if (s.kind === 'lesson' && mine.some((m) => m.lesson.id === s.lesson.id)) return setTab('learn'); // already here
    if (s.kind === 'feedback' && mine.some((m) => m.lesson.id === s.lessonId)) {
      store(mine.map((m) => (m.lesson.id === s.lessonId ? { ...m, feedback: s } : m)));
      return setTab('learn');
    }
    setOpened(s);
  };
  const first = useRef(file as Shared | undefined);
  useEffect(() => {
    if (first.current) receive(first.current);
    first.current = undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const open = async (f: File | undefined) => {
    if (!f) return;
    try {
      receive(readShare(await f.text()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const accept = async (s: Extract<Shared, { kind: 'lesson' }>) => {
    for (const x of s.songs) if (!songs.some((y) => y.id === x.id)) await onSave(x);
    store([{ lesson: s.lesson, got: Date.now() }, ...mine]);
    setOpened(null);
    setTab('learn');
  };
  return (
    <div className="ear tool">
      <ToolHead title="Lessons and sharing" onExit={onExit}>
        <span className="spacer" />
        <button className="btn" onClick={() => input.current?.click()}>
          Open a file
        </button>
        <input ref={input} type="file" accept=".pianist" hidden onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
      </ToolHead>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {opened && (
        <>
          <button className="btn ghost" onClick={() => setOpened(null)}>
            ✕ Close this file
          </button>
          {opened.kind === 'performance' && <Performance s={opened} songs={songs} onSave={onSave} onPlay={onPlay} />}
          {opened.kind === 'homework' && <Homework key={opened.made} s={opened} songs={songs} />}
          {opened.kind === 'feedback' && (
            <section className="ex-card shared-card">
              <h3>{opened.title}</h3>
              <Feedback f={opened} lesson={null} />
              <p className="muted small">This feedback belongs to a lesson that isn’t on this device.</p>
            </section>
          )}
          {opened.kind === 'lesson' && (
            <section className="ex-card shared-card">
              <div className="eyebrow">A lesson{opened.lesson.from && ` from ${opened.lesson.from}`}</div>
              <h3>{opened.lesson.title}</h3>
              {opened.lesson.message && <blockquote>{opened.lesson.message}</blockquote>}
              {opened.lesson.items.map((x) => (
                <div key={x.id} className="lesson-item">
                  <div className="lesson-main">
                    <b>{x.title}</b>
                    <div className="muted small">{taskText(x, [...songs, ...opened.songs])}</div>
                    {x.note && <div className="small">“{x.note}”</div>}
                  </div>
                </div>
              ))}
              <button className="btn primary" onClick={() => void accept(opened)}>
                Add to my lessons
              </button>
            </section>
          )}
        </>
      )}
      {!opened && (
        <>
          <Pick
            value={tab}
            options={[
              ['learn', 'My lessons'],
              ['teach', 'I’m the teacher'],
            ]}
            onChange={setTab}
          />
          {tab === 'teach' ? (
            <Teach songs={songs} />
          ) : (
            <>
              {!mine.length && <div className="empty muted">No lessons yet. When your teacher sends you a .pianist file, open it here. You can also open a performance a friend shared with you.</div>}
              {mine.map((m) => (
                <StudentLesson key={m.lesson.id} m={m} songs={songs} sessions={sessions} onPlay={onPlay} onChange={(n) => store(mine.map((x) => (x === m ? n : x)))} onRemove={() => store(mine.filter((x) => x !== m))} />
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
