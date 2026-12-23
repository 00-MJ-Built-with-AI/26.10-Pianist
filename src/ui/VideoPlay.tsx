import { useEffect, useRef, useState } from 'react';
import { chordSymbol, nameChord } from '../music/chords';
import { clock, parseVideoLink } from '../music/videoLink';
import { inputHub } from '../input/hub';
import { loadPref, savePref } from '../store/settings';
import { Keys, ToolHead, useFrame, useToolTime } from './bits';
import type { ToolProps } from './tools';

interface Saved {
  id: string;
  title: string;
  a: number | null;
  b: number | null;
  rate: number;
}

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, ahead: boolean): void;
  setPlaybackRate(r: number): void;
  getAvailablePlaybackRates(): number[];
  getCurrentTime(): number;
  getDuration(): number;
  getVideoData(): { title?: string };
  destroy(): void;
}
interface YTApi {
  Player: new (el: HTMLElement, o: object) => YTPlayer;
}
type YTWindow = Window & { YT?: YTApi & { loaded?: number }; onYouTubeIframeAPIReady?: () => void };

let api: Promise<YTApi> | null = null;
/** YouTube's official player code, loaded only when a video is opened. */
function loadApi(): Promise<YTApi> {
  api ??= new Promise((resolve, reject) => {
    const w = window as YTWindow;
    if (w.YT?.Player) return resolve(w.YT);
    w.onYouTubeIframeAPIReady = () => resolve(w.YT!);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      api = null;
      s.remove();
      reject(new Error('YouTube could not be reached. Check your internet connection.'));
    };
    document.head.append(s);
  });
  return api;
}

const ERRORS: Record<number, string> = {
  2: 'That link doesn’t work.',
  5: 'This video can’t be played here.',
  100: 'This video was removed or is private.',
  101: 'The owner of this video doesn’t allow it to be played outside YouTube. Try another version of it.',
  150: 'The owner of this video doesn’t allow it to be played outside YouTube. Try another version of it.',
};

/** Play along with a YouTube video: slower, and with a part of it repeating. */
export function VideoPlay({ onExit }: ToolProps) {
  const [list, setList] = useState<Saved[]>(() => loadPref('videos', []));
  const [link, setLink] = useState('');
  const [open, setOpen] = useState<Saved | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [rates, setRates] = useState([0.25, 0.5, 0.75, 1]);
  const [time, setTime] = useState({ now: 0, all: 0 });
  const [chord, setChord] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const now = useRef(open);
  now.current = open;
  useToolTime(playing);

  const keep = (v: Saved) => {
    setOpen(v);
    setList((l) => {
      const next = [v, ...l.filter((x) => x.id !== v.id)].slice(0, 30);
      savePref('videos', next);
      return next;
    });
  };
  const id = open?.id ?? null;
  const start = useRef(0);
  useEffect(() => {
    if (!id || !box.current) return;
    let alive = true;
    const holder = document.createElement('div');
    box.current.replaceChildren(holder);
    setReady(false);
    setError('');
    loadApi()
      .then((YT) => {
        if (!alive) return;
        player.current = new YT.Player(holder, {
          videoId: id,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, start: Math.floor(now.current?.a ?? start.current), origin: location.origin },
          events: {
            onReady: () => {
              const p = player.current;
              if (!alive || !p) return;
              setReady(true);
              const r = p.getAvailablePlaybackRates();
              if (r?.length) setRates(r);
              p.setPlaybackRate(now.current?.rate ?? 1);
              const title = p.getVideoData?.().title;
              if (title && now.current) keep({ ...now.current, title });
            },
            onStateChange: (e: { data: number }) => alive && setPlaying(e.data === 1),
            onError: (e: { data: number }) => {
              if (!alive) return;
              setError(ERRORS[e.data] ?? 'This video can’t be played here.');
              setPlaying(false);
            },
          },
        });
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
      setPlaying(false);
      try {
        player.current?.destroy();
      } catch {
        // already gone
      }
      player.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const shown = useRef('');
  useFrame(!!open, () => {
    const held = [...inputHub.held.keys()];
    const c = held.length >= 2 ? nameChord(held) : null;
    const text = c ? chordSymbol(c) : '';
    if (text !== shown.current) setChord((shown.current = text));
    const p = player.current;
    if (!p || !ready) return;
    const t = p.getCurrentTime() || 0;
    const o = now.current;
    if (playing && o && o.a !== null && o.b !== null && o.b > o.a && (t >= o.b || t < o.a - 1)) p.seekTo(o.a, true);
    if (Math.abs(t - time.now) > 0.09) setTime({ now: t, all: p.getDuration() || 0 });
  });

  const load = () => {
    const v = parseVideoLink(link);
    if (!v) return setError('Paste a YouTube link, for example https://youtu.be/…');
    start.current = v.start;
    setLink('');
    keep(list.find((x) => x.id === v.id) ?? { id: v.id, title: 'YouTube video', a: null, b: null, rate: 1 });
  };
  const set = (patch: Partial<Saved>) => open && keep({ ...open, ...patch });
  const seek = (t: number) => player.current?.seekTo(Math.max(0, t), true);
  const mark = (which: 'a' | 'b') => {
    if (!open) return;
    const t = Math.round((player.current?.getCurrentTime() ?? 0) * 10) / 10;
    const next = { ...open, [which]: t };
    // The other end moves out of the way when it no longer makes sense.
    if (next.a !== null && next.b !== null && next.b - next.a < 0.5) next[which === 'a' ? 'b' : 'a'] = null;
    keep(next);
  };
  const nudge = (which: 'a' | 'b', by: number) => {
    if (!open || open[which] === null) return;
    const t = Math.max(0, Math.round((open[which]! + by) * 10) / 10);
    const next = { ...open, [which]: t };
    if (next.a !== null && next.b !== null && next.b - next.a < 0.5) return;
    keep(next);
    if (which === 'a') seek(t);
  };

  return (
    <div className="ear tool">
      <ToolHead title="Play along with YouTube" onExit={onExit} />
      <section className="ex-card">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
        >
          <label className="grow">
            YouTube link
            <input value={link} placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => setLink(e.target.value)} />
          </label>
          <button className="btn primary" disabled={!link.trim()}>
            Open
          </button>
        </form>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {open && (
          <>
            <div className="video" ref={box} />
            <div className="video-tools">
              <button className="btn primary" disabled={!ready} onClick={() => (playing ? player.current?.pauseVideo() : player.current?.playVideo())}>
                {playing ? '❚❚ Pause' : '▶ Play'}
              </button>
              <button className="btn" disabled={!ready} onClick={() => seek(time.now - 5)} title="Back 5 seconds">
                −5 s
              </button>
              <button className="btn" disabled={!ready} onClick={() => seek(time.now + 5)} title="Forward 5 seconds">
                +5 s
              </button>
              <span className="muted">
                {clock(time.now)} / {clock(time.all)}
              </span>
              <span className="spacer" />
              <label className="opt">
                Speed{' '}
                <select
                  value={open.rate}
                  onChange={(e) => {
                    const rate = Number(e.target.value);
                    player.current?.setPlaybackRate(rate);
                    set({ rate });
                  }}
                >
                  {rates.map((r) => (
                    <option key={r} value={r}>
                      {Math.round(r * 100)}%
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="video-tools" role="group" aria-label="Repeat a part">
              {(['a', 'b'] as const).map((k) => (
                <span key={k} className="video-mark">
                  <button className={`btn ${open[k] !== null ? 'on' : ''}`} disabled={!ready} onClick={() => mark(k)}>
                    {k === 'a' ? 'Repeat from here' : 'Repeat to here'}
                  </button>
                  {open[k] !== null && (
                    <>
                      <button className="icon-btn" aria-label={`${k === 'a' ? 'Start' : 'End'} a little earlier`} onClick={() => nudge(k, -0.2)}>
                        −
                      </button>
                      <b>{clock(open[k]!)}</b>
                      <button className="icon-btn" aria-label={`${k === 'a' ? 'Start' : 'End'} a little later`} onClick={() => nudge(k, 0.2)}>
                        +
                      </button>
                    </>
                  )}
                </span>
              ))}
              {(open.a !== null || open.b !== null) && (
                <button className="btn ghost" onClick={() => set({ a: null, b: null })}>
                  Play it all
                </button>
              )}
            </div>
            <div className="chord-now" aria-live="off">
              {chord || ' '}
            </div>
            <Keys from={36} to={96} height={120} />
          </>
        )}
        <p className="muted small">Videos play in YouTube’s own player, so they need the internet, and YouTube may show ads. Use headphones when Pianist listens through the microphone.</p>
      </section>
      {list.length > 0 && (
        <section>
          <h3>Your videos</h3>
          <ul className="catalog-list">
            {list.map((v) => (
              <li key={v.id}>
                <button className="catalog-open" onClick={() => setOpen(v)}>
                  <span className="catalog-title">
                    <b>{v.title}</b>
                    <span className="muted small">
                      {Math.round(v.rate * 100)}%{v.a !== null && v.b !== null && ` · repeats ${clock(v.a)}–${clock(v.b)}`}
                    </span>
                  </span>
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Remove ${v.title}`}
                  onClick={() => {
                    const next = list.filter((x) => x.id !== v.id);
                    setList(next);
                    savePref('videos', next);
                    if (open?.id === v.id) setOpen(null);
                  }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
