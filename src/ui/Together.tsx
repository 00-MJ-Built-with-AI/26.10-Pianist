import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { perfToAudio, resumeAudio } from '../audio/audio';
import { metronomeClick, piano } from '../audio/piano';
import type { KeyKind } from '../engine/controllers';
import { inputHub } from '../input/hub';
import type { Hand, Song } from '../music/types';
import { Link, type LinkState } from '../online/link';
import { beatMs, countIn, Joiner, judge, mineOf, split, type Msg, type PartResult, type Round, type Together as RoundKind } from '../online/protocol';
import { savePref } from '../store/settings';
import { songFromText, songToText } from '../store/share';
import { Keys, Pick, ToolHead, useFrame, useNotes, useToolTime } from './bits';
import { ScoreView, type ScoreHandle } from './ScoreView';
import { shareName } from './ShareRun';
import type { ToolProps } from './tools';

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const handsName = (h: Hand[]) => (h.length === 2 ? 'both hands' : h[0] === 'R' ? 'the right hand' : 'the left hand');

function CodeBox({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="code-box">
      <textarea ref={box} readOnly rows={3} value={code} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        className="btn primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
          } catch {
            box.current?.select();
            document.execCommand('copy');
          }
          setCopied(true);
        }}
      >
        {copied ? '✓ Copied' : 'Copy'}
      </button>
    </div>
  );
}

function PasteBox({ label, action, onCode }: { label: string; action: string; onCode: (code: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="code-box">
        <textarea rows={3} value={text} aria-label={label} placeholder={label} onChange={(e) => setText(e.target.value)} />
        <button
          className="btn primary"
          disabled={!text.trim() || busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await onCode(text);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
            setBusy(false);
          }}
        >
          {busy ? 'One moment…' : action}
        </button>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </>
  );
}

interface Playing {
  round: Round;
  song: Song;
  hands: Hand[];
  /** When beat 0 sounds, on this computer's clock. */
  start: number;
}

/** The piece both are playing, on a shared clock. */
function RoundView({ play, onDone, onStop }: { play: Playing; onDone: (r: PartResult) => void; onStop: () => void }) {
  const { song, hands, round, start } = play;
  const score = useRef<ScoreHandle>(null);
  const ms = beatMs(song, round.rate);
  const click = 4 / song.timeSig[1];
  const lead = countIn(song);
  const nextClick = useRef(-lead);
  const played = useRef<Array<{ pitch: number; at: number }>>([]);
  const ended = useRef(false);
  const [count, setCount] = useState<number | null>(null);
  const [targets, setTargets] = useState<number[]>([]);
  const onsets = useMemo(() => {
    const by = new Map<number, number[]>();
    for (const n of song.notes) if (hands.includes(n.hand)) by.set(n.start, [...(by.get(n.start) ?? []), n.pitch]);
    return [...by].sort((a, b) => a[0] - b[0]);
  }, [song, hands]);
  useNotes(true, (n) => played.current.push({ pitch: n.pitch, at: n.time - start }));
  useFrame(true, (now) => {
    if (ended.current) return;
    const beat = (now - start) / ms;
    while (nextClick.current < song.totalBeats - 1e-6 && nextClick.current * ms + start < now + 150) {
      const at = nextClick.current * ms + start;
      const m = song.measures.find((x) => Math.abs(x.start - nextClick.current) < 1e-3);
      if (at > now - 60) metronomeClick(perfToAudio(at), nextClick.current === -lead || m ? 'accent' : 'beat');
      nextClick.current += click;
    }
    score.current?.setBeat(Math.max(0, beat));
    const c = beat < 0 ? Math.min(Math.round(lead / click), Math.ceil(-beat / click)) : null;
    if (c !== count) setCount(c);
    const next = onsets.find(([s]) => s > beat - 0.15)?.[1] ?? [];
    if (next.join() !== targets.join()) setTargets(next);
    if (beat > song.totalBeats + 0.5) {
      ended.current = true;
      onDone(judge(song, hands, round.rate, played.current));
    }
  });
  const range = useMemo(() => {
    const p = song.notes.map((n) => n.pitch);
    return [Math.min(48, Math.floor(Math.min(...p) / 12) * 12), Math.max(84, Math.ceil(Math.max(...p) / 12) * 12)];
  }, [song]);
  return (
    <section className="ex-card shared-card">
      <div className="journal-head">
        <h3>{song.title}</h3>
        <span className="muted small">you play {handsName(hands)}</span>
        <span className="spacer" />
        <b className="gold" role="status">
          {count !== null ? count : ''}
        </b>
        <button className="btn" onClick={onStop}>
          ■ Stop
        </button>
      </div>
      <div className="together-score">
        <ScoreView ref={score} song={song} heat={null} loop={null} showPlayhead />
      </div>
      <RoundKeys range={range} targets={targets} />
    </section>
  );
}

let friendKeys = new Map<number, KeyKind>();
function RoundKeys({ range, targets }: { range: number[]; targets?: number[] }) {
  // The map changes in place of a render for every note the friend plays.
  const [marks, setMarks] = useState(friendKeys);
  useFrame(true, () => {
    if (marks !== friendKeys) setMarks(friendKeys);
  });
  return <Keys from={range[0]} to={range[1]} targets={targets} marks={marks} height={130} />;
}

/** Two people, two pianos, one direct connection. */
export function Together({ songs, onExit, onSave }: ToolProps) {
  const link = useRef<Link | null>(null);
  const [step, setStep] = useState<'start' | 'invite' | 'join' | 'open'>('start');
  const [code, setCode] = useState('');
  const [name, setName] = useState(shareName);
  const [friend, setFriend] = useState('');
  const [end, setEnd] = useState('');
  const [delay, setDelay] = useState<number | null>(null);
  const [hear, setHear] = useState(true);
  const [chat, setChat] = useState<Array<{ me: boolean; text: string }>>([]);
  const [draft, setDraft] = useState('');
  const [songId, setSongId] = useState('');
  const [kind, setKind] = useState<RoundKind>('duet');
  const [hand, setHand] = useState<Hand>('R');
  const [rate, setRate] = useState(0.75);
  const [asked, setAsked] = useState<Round | null>(null); // waiting for the friend
  const [offer, setOffer] = useState<Round | null>(null); // the friend is waiting for me
  const [fetching, setFetching] = useState(false);
  const [play, setPlay] = useState<Playing | null>(null);
  const [results, setResults] = useState<{ round: Round; mine?: PartResult; theirs?: PartResult } | null>(null);
  const [received, setReceived] = useState<Song | null>(null);
  const joiner = useRef(new Joiner());
  const friendPedal = useRef<Set<number> | null>(null);
  const accepted = useRef<{ round: Round; song: Song } | null>(null);
  const you = friend || 'Your friend';
  useToolTime(step === 'open');

  const setKey = (p: number, on: boolean) => {
    const next = new Map(friendKeys);
    if (on) next.set(p, 'neutral');
    else next.delete(p);
    friendKeys = next;
  };
  const quiet = useCallback(() => {
    friendKeys = new Map();
    friendPedal.current = null;
    piano.stopAll('accomp');
  }, []);

  const begin = (round: Round, song: Song, proposed: boolean, start: number) => {
    setAsked(null);
    setOffer(null);
    setResults({ round });
    setPlay({ round, song, hands: mineOf(round, proposed), start });
  };
  const muted = !hear || (play?.round.kind === 'challenge');
  const ready = (round: Round, song: Song) => {
    accepted.current = { round, song };
    link.current?.send({ k: 'ready', id: round.id });
  };
  const receive = (m: Msg) => {
    const l = link.current;
    if (!l) return;
    switch (m.k) {
      case 'hi':
        return setFriend(m.name);
      case 'on':
        setKey(m.p, true);
        friendPedal.current?.delete(m.p);
        if (!muted) piano.noteOn(m.p, m.v, { bus: 'accomp' });
        return;
      case 'off':
        setKey(m.p, false);
        if (friendPedal.current) friendPedal.current.add(m.p);
        else piano.noteOff(m.p, { bus: 'accomp' });
        return;
      case 'ped':
        if (m.d) friendPedal.current ??= new Set();
        else {
          friendPedal.current?.forEach((p) => piano.noteOff(p, { bus: 'accomp' }));
          friendPedal.current = null;
        }
        return;
      case 'chat':
        return setChat((c) => [...c.slice(-99), { me: false, text: m.text }]);
      case 'round':
        if (!play) {
          setAsked(null);
          setFetching(false);
          setOffer(m.round);
        }
        return;
      case 'need': {
        const s = asked?.songId === m.songId ? songs.find((x) => x.id === m.songId) : null;
        if (s) split(uid(), songToText(s)).forEach((p) => l.send(p));
        return;
      }
      case 'part': {
        const all = offer && fetching ? joiner.current.add(m) : null;
        if (!all || !offer) return;
        setFetching(false);
        try {
          const s = songFromText(all);
          if (s.id !== offer.songId) return;
          setReceived(songs.some((x) => x.id === s.id) ? null : s);
          ready(offer, s);
        } catch {
          setOffer(null);
          l.send({ k: 'stop' });
        }
        return;
      }
      case 'ready': {
        const s = asked?.id === m.id ? songs.find((x) => x.id === asked.songId) : null;
        if (!s || !asked) return;
        // One second to get ready, then a bar of counting in.
        const start = performance.now() + 1200 + countIn(s) * beatMs(s, asked.rate);
        l.send({ k: 'go', id: asked.id, at: start });
        return begin(asked, s, true, start);
      }
      case 'go': {
        const a = accepted.current;
        if (a?.round.id === m.id) begin(a.round, a.song, false, l.clock.toMine(m.at));
        return;
      }
      case 'stop':
        setPlay(null);
        setAsked(null);
        setOffer(null);
        setFetching(false);
        return;
      case 'result':
        return setResults((r) => (r?.round.id === m.id ? { ...r, theirs: m.r } : r));
    }
  };
  const latest = useRef(receive);
  latest.current = receive;

  const connect = () => {
    link.current?.close();
    const l = new Link();
    link.current = l;
    setEnd('');
    l.onMsg = (m) => latest.current(m);
    l.onState = (s: LinkState) => {
      if (link.current !== l) return;
      if (s === 'open') {
        void resumeAudio();
        void piano.load();
        l.send({ k: 'hi', name: name.trim() });
        savePref('shareName', name.trim());
        setStep('open');
        return;
      }
      quiet();
      link.current = null;
      setPlay(null);
      setAsked(null);
      setOffer(null);
      setStep('start');
      setEnd(s === 'failed' ? 'The two devices couldn’t reach each other. Check that your friend’s page is still open, and start again with new codes. Some work, school and mobile networks block direct connections; another Wi-Fi or a phone hotspot often helps.' : 'The connection has ended.');
    };
    return l;
  };
  useEffect(
    () => () => {
      const l = link.current;
      link.current = null;
      l?.close();
      quiet();
    },
    [quiet],
  );

  // Everything played here goes to the friend.
  useEffect(() => {
    if (step !== 'open') return;
    const offs = [inputHub.onNote((n) => link.current?.send({ k: 'on', p: n.pitch, v: Math.max(1, Math.min(127, Math.round(n.velocity))) })), inputHub.onNoteOff((p) => link.current?.send({ k: 'off', p })), inputHub.onPedal((d) => link.current?.send({ k: 'ped', d }))];
    const t = window.setInterval(() => setDelay(link.current?.clock.delay ?? null), 1000);
    return () => {
      offs.forEach((f) => f());
      window.clearInterval(t);
    };
  }, [step]);

  const leave = () => {
    if (step === 'open' && !window.confirm('Leave and end the connection with your friend?')) return;
    onExit();
  };
  const accept = (r: Round) => {
    // Built-in pieces are the same everywhere; anything else comes from the friend.
    const s = songs.find((x) => x.id === r.songId && x.source === 'builtin');
    if (s) return ready(r, s);
    setFetching(true);
    link.current?.send({ k: 'need', songId: r.songId });
  };
  const cancel = () => {
    link.current?.send({ k: 'stop' });
    accepted.current = null;
    setPlay(null);
    setAsked(null);
    setOffer(null);
    setFetching(false);
  };
  const propose = (r: Round) => {
    setResults(null);
    setAsked(r);
    link.current?.send({ k: 'round', round: r });
  };
  const theirPart = (r: Round) => (r.kind === 'challenge' ? 'you both play both hands, and the best score wins' : `you play ${handsName(mineOf(r, false))}, ${friend || 'your friend'} plays ${handsName(r.hands)}`);

  return (
    <div className="ear tool">
      <ToolHead title="Play with a friend online" onExit={leave}>
        {step === 'open' && (
          <span className="muted small" role="status">
            ● Connected with {friend || 'your friend'}
            {delay !== null && ` · ${Math.max(1, Math.round(delay))} ms away`}
          </span>
        )}
      </ToolHead>
      {end && (
        <div className="error" role="alert">
          {end}
        </div>
      )}

      {step === 'start' && (
        <section className="ex-card shared-card">
          <p>Play for each other live, share a piece hand by hand, or see who plays it best. You connect with two codes that you send each other in any chat.</p>
          <div className="form">
            <label>
              Your name
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          <div className="row-actions">
            <button
              className="btn primary"
              onClick={async () => {
                setStep('invite');
                setCode('');
                try {
                  setCode(await connect().invite());
                } catch (e) {
                  setStep('start');
                  setEnd(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              Invite a friend
            </button>
            <button
              className="btn"
              onClick={() => {
                setCode('');
                setEnd('');
                setStep('join');
              }}
            >
              I have an invite code
            </button>
          </div>
          <p className="muted small">The two devices talk to each other directly; what you play and write isn’t stored anywhere. A code contains your internet address, so send it only to someone you know. To find that address, the browser asks a public server from Google or Cloudflare.</p>
        </section>
      )}

      {step === 'invite' && (
        <section className="ex-card shared-card">
          <h3>1. Send this code to your friend</h3>
          {code ? <CodeBox code={code} label="Invite code" /> : <p className="muted">Making the code…</p>}
          <p className="muted small">They open this page, choose “I have an invite code”, and send you an answer code. Keep this page open.</p>
          <h3>2. Paste their answer</h3>
          <PasteBox label="Answer code" action="Connect" onCode={async (t) => link.current?.accept(t)} />
          <div className="row-actions">
            <button className="btn" onClick={() => { link.current?.close(); setEnd(''); setStep('start'); }}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {step === 'join' && (
        <section className="ex-card shared-card">
          <h3>1. Paste the code your friend sent</h3>
          <PasteBox label="Invite code" action="Make my answer" onCode={async (t) => setCode(await connect().join(t))} />
          {code && (
            <>
              <h3>2. Send this answer back</h3>
              <CodeBox code={code} label="Answer code" />
              <p className="muted" role="status">
                Waiting for your friend to paste it. Keep this page open.
              </p>
            </>
          )}
          <div className="row-actions">
            <button className="btn" onClick={() => { link.current?.close(); setEnd(''); setStep('start'); }}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {step === 'open' && (
        <>
          {play ? (
            <RoundView
              key={play.round.id}
              play={play}
              onStop={cancel}
              onDone={(r) => {
                link.current?.send({ k: 'result', id: play.round.id, r });
                setResults((x) => ({ round: play.round, theirs: x?.theirs, mine: r }));
                setPlay(null);
              }}
            />
          ) : (
            <>
              {results?.mine && <Results r={results} you={you} received={received?.id === results.round.songId ? received : null} onKeep={async (s) => { await onSave(s); setReceived(null); }} onAgain={asked || offer || !songs.some((s) => s.id === results.round.songId) ? undefined : () => propose({ ...results.round, id: uid(), hands: [hand] })} />}
              {offer ? (
                <section className="ex-card shared-card" role="alert">
                  <h3>
                    {you} wants to play “{offer.title}”
                  </h3>
                  <p>
                    {offer.kind === 'duet' ? 'A duet' : 'A challenge'} at {Math.round(offer.rate * 100)}% tempo: {theirPart(offer)}.
                  </p>
                  <div className="row-actions">
                    <button className="btn primary" disabled={fetching} onClick={() => accept(offer)}>
                      {fetching ? 'Getting the piece…' : 'Play'}
                    </button>
                    <button className="btn" onClick={cancel}>
                      Not now
                    </button>
                  </div>
                </section>
              ) : asked ? (
                <section className="ex-card shared-card">
                  <p role="status">
                    Asking {friend || 'your friend'} to play “{asked.title}”…
                  </p>
                  <div className="row-actions">
                    <button className="btn" onClick={cancel}>
                      Cancel
                    </button>
                  </div>
                </section>
              ) : (
                <section className="ex-card shared-card">
                  <h3>Play a piece together</h3>
                  <div className="form">
                    <label className="grow">
                      Piece
                      <select value={songId} onChange={(e) => setSongId(e.target.value)}>
                        <option value="">Choose…</option>
                        {songs.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="row-actions">
                    <Pick
                      value={kind}
                      options={[
                        ['duet', 'Duet'],
                        ['challenge', 'Challenge'],
                      ]}
                      onChange={setKind}
                    />
                    {kind === 'duet' && (
                      <Pick
                        label="I play"
                        value={hand}
                        options={[
                          ['R', 'Right hand'],
                          ['L', 'Left hand'],
                        ]}
                        onChange={setHand}
                      />
                    )}
                    <Pick
                      label="Tempo"
                      value={rate}
                      options={[
                        [0.5, '50%'],
                        [0.75, '75%'],
                        [1, '100%'],
                      ]}
                      onChange={setRate}
                    />
                    <button
                      className="btn primary"
                      disabled={!songId}
                      onClick={() => {
                        const s = songs.find((x) => x.id === songId);
                        if (s) propose({ id: uid(), songId, title: s.title, kind, hands: kind === 'duet' ? [hand] : ['R', 'L'], rate });
                      }}
                    >
                      Ask {friend || 'my friend'}
                    </button>
                  </div>
                  <p className="muted small">{kind === 'duet' ? 'Each plays one hand to the same count. Sound needs a moment to travel, so follow the metronome, not each other.' : 'Both play the whole piece at the same time without hearing each other. The best score wins.'}</p>
                </section>
              )}
              <section className="ex-card shared-card">
                <div className="journal-head">
                  <h3>Play freely</h3>
                  <span className="spacer" />
                  <label className="check">
                    <input type="checkbox" checked={hear} onChange={(e) => { setHear(e.target.checked); if (!e.target.checked) piano.stopAll('accomp'); }} /> Hear {friend || 'my friend'}
                  </label>
                </div>
                <RoundKeys range={[36, 96]} />
                <p className="muted small">Your keys and {friend ? `${friend}’s` : 'your friend’s'} keys light up in different colours. With a microphone, wear headphones.</p>
              </section>
            </>
          )}
          <section className="ex-card shared-card">
            <h3>Messages</h3>
            {chat.length > 0 && (
              <div className="chat" role="log">
                {chat.slice(-30).map((c, i) => (
                  <div key={i} className={c.me ? 'me' : ''}>
                    <b>{c.me ? 'You' : friend || 'Friend'}</b> {c.text}
                  </div>
                ))}
              </div>
            )}
            <form
              className="feedback-row"
              onSubmit={(e) => {
                e.preventDefault();
                const text = draft.trim();
                if (!text) return;
                link.current?.send({ k: 'chat', text });
                setChat((c) => [...c.slice(-99), { me: true, text }]);
                setDraft('');
              }}
            >
              <input value={draft} maxLength={500} aria-label="Message" placeholder="Write a message" onChange={(e) => setDraft(e.target.value)} />
              <button className="btn" disabled={!draft.trim()}>
                Send
              </button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}

function Results({ r, you, received, onKeep, onAgain }: { r: { round: Round; mine?: PartResult; theirs?: PartResult }; you: string; received: Song | null; onKeep: (s: Song) => Promise<void>; onAgain?: () => void }) {
  const { mine, theirs, round } = r;
  if (!mine) return null;
  const line = (p: PartResult) => `${p.hit} of ${p.total} notes${p.extra ? `, ${p.extra} extra` : ''}${p.hit ? `, ${p.off} ms from the beat` : ''}`;
  const verdict = !theirs ? `Waiting for ${you === 'Your friend' ? 'your friend' : you}’s score…` : round.kind === 'duet' ? `Together: ${Math.round((mine.hit + theirs.hit) / Math.max(1, mine.total + theirs.total) * 100)}% of the notes` : mine.score === theirs.score ? 'A tie!' : mine.score > theirs.score ? 'You win! 🎉' : `${you} wins this one`;
  return (
    <section className="ex-card shared-card">
      <h3>{round.title}</h3>
      <b role="status">{verdict}</b>
      <div className="stat-row">
        <div className="stat">
          <b>{mine.score}</b>you · {line(mine)}
        </div>
        <div className="stat">
          <b>{theirs?.score ?? '–'}</b>
          {you}
          {theirs && ` · ${line(theirs)}`}
        </div>
      </div>
      <div className="row-actions">
        {onAgain && (
          <button className="btn primary" onClick={onAgain}>
            Again
          </button>
        )}
        {received && (
          <button className="btn" onClick={() => void onKeep(received)}>
            Keep this piece in my library
          </button>
        )}
      </div>
    </section>
  );
}
