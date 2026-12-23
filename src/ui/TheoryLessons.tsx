import { useEffect, useRef, useState } from 'react';
import { perfToAudio, resumeAudio } from '../audio/audio';
import { piano } from '../audio/piano';
import { inputHub } from '../input/hub';
import { seededRng } from '../music/ear';
import { chordAnswer, heardName, LESSONS, PASS, quiz, QUIZ_LENGTH, type Example, type Lesson, type Question } from '../music/theory';
import { noteLabel } from '../music/pitch';
import { loadPref, savePref } from '../store/settings';
import { Keys, ToolHead, useNotes, useToolTime } from './bits';
import { newSeed } from './Exercises';
import { celebrate, sfx } from './feedback';
import { StaffCard } from './MusicSvg';
import type { ToolProps } from './tools';

type Done = Record<string, { best: number; date: number }>;

let playing = 0;
/** Plays groups of notes one after another. */
async function hear(groups: number[][], onStep?: (notes: number[]) => void): Promise<void> {
  const mine = ++playing;
  await resumeAudio();
  await piano.load();
  if (mine !== playing) return;
  piano.stopAll('accomp');
  const gap = groups.length > 5 ? 330 : groups.some((g) => g.length > 2) ? 950 : 600;
  const t0 = performance.now() + 60;
  groups.forEach((g, i) => {
    for (const p of g) piano.noteOn(p, 76, { when: perfToAudio(t0 + i * gap), duration: (gap / 1000) * 0.95, bus: 'accomp' });
    if (onStep) window.setTimeout(() => mine === playing && onStep(g), 60 + i * gap);
  });
  if (onStep) window.setTimeout(() => mine === playing && onStep([]), 60 + groups.length * gap);
}
const hush = () => {
  playing++;
  piano.stopAll('accomp');
};

export function TheoryLessons({ onExit }: ToolProps) {
  const [done, setDone] = useState<Done>(() => loadPref('theory', {}));
  const [open, setOpen] = useState<Lesson | null>(null);
  useEffect(() => hush, []);
  useToolTime(open !== null);
  const next = LESSONS.find((l) => (done[l.id]?.best ?? 0) < PASS);
  if (open)
    return (
      <OneLesson
        key={open.id}
        lesson={open}
        following={LESSONS[LESSONS.indexOf(open) + 1]}
        onOpen={setOpen}
        onBack={() => {
          hush();
          setOpen(null);
        }}
        onScore={(score) => {
          const d = { ...done, [open.id]: { best: Math.max(score, done[open.id]?.best ?? 0), date: Date.now() } };
          setDone(d);
          savePref('theory', d);
        }}
      />
    );
  return (
    <div className="ear tool">
      <ToolHead title="Theory lessons" onExit={onExit}>
        <span className="muted small">
          {LESSONS.filter((l) => (done[l.id]?.best ?? 0) >= PASS).length} of {LESSONS.length} passed
        </span>
      </ToolHead>
      {(['Beginner', 'Intermediate'] as const).map((level) => (
        <section key={level} className="ex-card">
          <h3>{level}</h3>
          <ol className="lesson-list">
            {LESSONS.filter((l) => l.level === level).map((l) => {
              const best = done[l.id]?.best;
              return (
                <li key={l.id}>
                  <button className={`lesson ${l === next ? 'next' : ''}`} onClick={() => setOpen(l)}>
                    <span className={`mark ${best !== undefined && best >= PASS ? 'ok' : ''}`} aria-hidden>
                      {best !== undefined && best >= PASS ? '✓' : LESSONS.indexOf(l) + 1}
                    </span>
                    <b>{l.title}</b>
                    <span className="muted small">{best !== undefined ? `best ${best} of ${QUIZ_LENGTH}` : l === next ? 'start here' : ''}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

function OneLesson({ lesson, following, onOpen, onBack, onScore }: { lesson: Lesson; following?: Lesson; onOpen: (l: Lesson) => void; onBack: () => void; onScore: (n: number) => void }) {
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [verdict, setVerdict] = useState<{ good: boolean; said: string } | null>(null);
  const [lit, setLit] = useState<{ notes: number[]; flats: boolean }>({ notes: [], flats: false });
  const [so, setSo] = useState<number[]>([]); // notes played so far, for tunes
  const q = questions?.[index];
  const over = questions !== null && index >= questions.length;
  const onPiano = !!q && !q.options;
  const wait = useRef(0);
  useEffect(() => () => window.clearTimeout(wait.current), []);

  const begin = () => {
    hush();
    setLit({ notes: [], flats: false });
    const list = quiz(lesson, seededRng(newSeed()));
    setQuestions(list);
    setIndex(0);
    setScore(0);
    setVerdict(null);
    setSo([]);
    if (list[0].sound) void hear(list[0].sound);
  };
  const answer = (good: boolean, said: string) => {
    if (verdict) return;
    setVerdict({ good, said });
    if (good) setScore((s) => s + 1);
    else sfx('miss');
  };
  const goOn = () => {
    hush();
    const i = index + 1;
    setIndex(i);
    setVerdict(null);
    setSo([]);
    const list = questions!;
    if (i >= list.length) {
      onScore(score);
      if (score >= PASS) celebrate();
    } else if (list[i].sound) void hear(list[i].sound!);
  };

  useNotes(onPiano && !verdict, (n) => {
    if (!q) return;
    if (q.notes) {
      const i = so.length;
      const next = [...so, n.pitch];
      const rightNote = n.pitch % 12 === q.notes[i];
      // Going up means the next higher one, not the same name an octave away.
      const upwards = i === 0 || (n.pitch > so[i - 1] && n.pitch - so[i - 1] <= 12);
      setSo(next);
      if (!rightNote || !upwards) answer(false, next.map((p) => noteLabel(p, 'letter')).join(' '));
      else if (next.length === q.notes.length) answer(true, '');
      return;
    }
    // A chord: wait until the hand has settled.
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => {
      const held = [...inputHub.held.keys()];
      if (!q.chord || held.length < 3) return;
      if (chordAnswer(q, held)) answer(true, '');
      else if (new Set(held.map((p) => p % 12)).size >= 3) answer(false, heardName(held) + (q.bass !== undefined ? ` with ${noteLabel(Math.min(...held), 'letter')} lowest` : ''));
    }, 350);
  });

  const example = (e: Example) => void hear(e.play, (notes) => setLit({ notes, flats: !!e.flats }));
  return (
    <div className="ear tool">
      <ToolHead title={lesson.title} back="← All lessons" onExit={onBack} />
      {!questions && (
        <section className="ex-card lesson-text">
          {lesson.text.map((t, i) =>
            typeof t === 'string' ? (
              <p key={i}>{t}</p>
            ) : (
              <button key={i} className="btn example" onClick={() => example(t)}>
                ▶ {t.label}
              </button>
            ),
          )}
          <Keys from={48} to={84} targets={lit.notes} flats={lit.flats} />
          <div className="rec-controls">
            <button className="btn primary" onClick={begin}>
              Practise with {QUIZ_LENGTH} questions
            </button>
          </div>
        </section>
      )}
      {q && (
        <section className="ex-card">
          <div className="muted small">
            Question {index + 1} of {questions!.length} · {score} right
          </div>
          <h3 className="ask">{q.prompt}</h3>
          {q.staff && <StaffCard {...q.staff} />}
          {q.sound && (
            <button className="btn" onClick={() => void hear(q.sound!)}>
              ↻ Hear it again
            </button>
          )}
          {q.options ? (
            <div className="game-options">
              {q.options.map((o) => (
                <button key={o} className={`btn ${verdict ? (o === q.answer ? 'right' : o === verdict.said ? 'wrong' : '') : ''}`} disabled={!!verdict} onClick={() => answer(o === q.answer, o)}>
                  {o}
                </button>
              ))}
            </div>
          ) : (
            <Keys from={48} to={84} />
          )}
          <div aria-live="polite" className="verdict">
            {verdict && (
              <>
                <b className={verdict.good ? 'good' : 'bad'}>{verdict.good ? '✓ Right.' : `✕ ${onPiano ? `You played ${verdict.said}. The answer: ${q.answer}.` : `It’s ${q.answer}.`}`}</b> {q.why}
              </>
            )}
          </div>
          <div className="rec-controls">
            {verdict ? (
              <button className="btn primary" autoFocus onClick={goOn}>
                {index + 1 < questions!.length ? 'Next ›' : 'See the result ›'}
              </button>
            ) : (
              onPiano && (
                <button className="btn ghost" onClick={() => answer(false, 'nothing')}>
                  I don’t know
                </button>
              )
            )}
          </div>
        </section>
      )}
      {over && (
        <section className="ex-card">
          <div className="game-result" role="status">
            <b className="big">
              {score}/{questions!.length}
            </b>
            <span>{score >= PASS ? 'Passed. Well done!' : `${PASS} are needed to pass. Read it once more, then try again.`}</span>
          </div>
          <div className="rec-controls">
            {score >= PASS && following && (
              <button className="btn primary" onClick={() => onOpen(following)}>
                Next: {following.title} ›
              </button>
            )}
            <button className="btn" onClick={() => setQuestions(null)}>
              Read the lesson
            </button>
            <button className="btn" onClick={begin}>
              ↻ New questions
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
